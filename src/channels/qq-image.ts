import { open, realpath, stat } from 'node:fs/promises';
import { isAbsolute, parse, relative, resolve, sep } from 'node:path';

const limit = 12 * 1024 * 1024;
type Attachment = {bytes: Uint8Array} | undefined | null;
type Reader = (handle: string) => Attachment | Promise<Attachment>;

function inside(root: string, file: string) {
  const rel = relative(root, file);
  return !!rel && rel !== '..' && !rel.startsWith('..' + sep) && !isAbsolute(rel);
}

async function fromDirectory(path: string, dir: string) {
  if (!dir || !isAbsolute(dir) || !isAbsolute(path)
    || !/\.(png|jpe?g|webp|gif)$/i.test(path) || !inside(resolve(dir),resolve(path))
    || /^[/\\]{2}/.test(path) || path.slice(parse(path).root.length).includes(':')) return;
  const root = await realpath(dir);
  if (root === parse(root).root) return;
  const file = await realpath(path);
  if (!inside(root,file) || !/\.(png|jpe?g|webp|gif)$/i.test(file)) return;
  const info = await stat(file);
  if (!info.isFile() || info.size <= 0 || info.size > limit) return;
  const handle = await open(file,'r');
  try {
    const current = await handle.stat();
    if (!current.isFile() || current.dev !== info.dev || current.ino !== info.ino || current.size !== info.size) return;
    const bytes = Buffer.alloc(info.size);
    let offset = 0;
    while (offset < bytes.length) {
      const {bytesRead} = await handle.read(bytes,offset,bytes.length-offset,offset);
      if (!bytesRead) return;
      offset += bytesRead;
    }
    return bytes;
  } finally { await handle.close(); }
}

export async function qqImage(input: unknown, dir: string, blob: Reader): Promise<Buffer | undefined> {
  if (typeof input !== 'string' || input.length > 2048 || /\p{Cc}/u.test(input)) return;
  const ref = input.trim();
  try {
    let data: Uint8Array | undefined;
    if (/^log:[A-Za-z0-9][A-Za-z0-9._-]*$/.test(ref)
      || (/^mem:[^\\%:]+$/.test(ref) && ref.slice(4).split('/').every(p => p && p !== '.' && p !== '..'))) {
      data = (await blob(ref))?.bytes;
    } else data = await fromDirectory(ref,dir);
    if (!(data instanceof Uint8Array) || data.byteLength < 12 || data.byteLength > limit) return;
    const b = Buffer.from(data);
    if (b.subarray(0,8).toString('hex') === '89504e470d0a1a0a'
      || b.subarray(0,3).toString('hex') === 'ffd8ff'
      || /^GIF8[79]a$/.test(b.toString('latin1',0,6))
      || (b.toString('latin1',0,4) === 'RIFF' && b.toString('latin1',8,12) === 'WEBP')) return b;
  } catch { /* 不把本机路径或附件数据交给模型 */ }
}
