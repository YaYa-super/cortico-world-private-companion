import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { createServer, type RequestListener } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { generateSelfie, selfieSetupReason, type SelfieRequest } from '../src/selfie-image.ts';

const opts: SelfieRequest = {
  baseUrl: 'https://example.invalid/v1', model: 'image-model', apiKey: 'test-only-secret',
  referencePath: '', outfit: '蓝围巾', activity: '整理唱片', scene: '靠窗，近景',
};
const icon = readFileSync(new URL('../assets/icon.png', import.meta.url));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

async function mockApi(t: TestContext, handler: RequestListener) {
  let calls = 0;
  const server = createServer((req, res) => {
    calls++;
    handler(req, res);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  return { baseUrl: 'http://127.0.0.1:' + address.port + '/proxy/v1/', calls: () => calls };
}

function scratch(t: TestContext) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'coo-selfie-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('自拍配置接受带前缀的 HTTPS 和本机 HTTP，拒绝明文外发、凭据 URL 和残缺配置', async () => {
  for (const baseUrl of [opts.baseUrl, 'http://localhost:5000/v1/', 'http://[::1]/v1']) {
    assert.equal(selfieSetupReason({ ...opts, baseUrl }), '');
  }
  for (const baseUrl of ['', 'https://example.invalid/', 'http://localhost.invalid/v1', 'http://192.168.1.1/v1',
    'file:///v1', 'https://user:test-only-secret@example.invalid/v1', 'https://example.invalid/v1?key=test-only-secret',
    'https://example.invalid/v1#frag', 'not-a-url']) {
    const reason = selfieSetupReason({ ...opts, baseUrl });
    assert.match(reason, /地址|接口/);
    assert.doesNotMatch(reason, /test-only-secret/);
  }
  assert.match(selfieSetupReason({ ...opts, model: '  ' }), /模型/);
  assert.match(selfieSetupReason(opts, '   '), /密钥/);
  assert.equal(selfieSetupReason(opts, opts.apiKey), '');
  assert.equal(selfieSetupReason({ ...opts, baseUrl: 'http://localhost:8080/v1' }, ''), '');
  await assert.rejects(generateSelfie({ ...opts, apiKey: '' }), /密钥|Key/i);
});

test('通过软链接安装的扩展仍可使用自带图标，手动填写同一链接则不读取', t => {
  const dir = join(scratch(t), 'installed');
  symlinkSync(fileURLToPath(new URL('..', import.meta.url)), dir, process.platform === 'win32' ? 'junction' : 'dir');
  const moduleUrl = pathToFileURL(join(dir, 'src', 'selfie-image.ts')).href;
  const child = spawnSync(process.execPath, ['--preserve-symlinks', '--input-type=module', '-e',
    'import {selfieSetupReason} from ' + JSON.stringify(moduleUrl) + ';' +
    'console.log(selfieSetupReason({baseUrl:"https://example.invalid/v1", model:"demo", referencePath:""}));',
  ], { encoding: 'utf8' });
  assert.equal(child.status, 0, child.stderr);
  assert.equal(child.stdout.trim(), '');
  assert.match(selfieSetupReason({ ...opts, referencePath: join(dir, 'assets', 'icon.png') }), /参考图/);
});

test('自拍参考图拒绝共享目录、非图片、目录、超限文件、链接和伪装图片，校验失败不发请求', async t => {
  const dir = scratch(t);
  const bad = join(dir, 'private-name.png');
  const large = join(dir, 'large.png');
  writeFileSync(bad, 'not image');
  writeFileSync(large, png);
  truncateSync(large, 8 * 1024 * 1024 + 1);
  const invalid = ['ref.png', '//example.invalid/share/img.png', 'https://example.invalid/x.png',
    join(dir, 'missing.png'), join(dir, 'file.txt'), dir, large];
  if (process.platform !== 'win32') {
    const link = join(dir, 'link.png');
    symlinkSync(bad, link);
    invalid.push(link);
  }
  for (const referencePath of invalid) {
    assert.match(selfieSetupReason({ ...opts, referencePath }), /参考图/);
  }
  const api = await mockApi(t, (_req, res) => res.end());
  await assert.rejects(generateSelfie({ ...opts, baseUrl: api.baseUrl, referencePath: bad }), (error: Error) => {
    assert.match(error.message, /参考图/);
    assert.doesNotMatch(error.message, /private-name/);
    return true;
  });
  assert.equal(api.calls(), 0);
});

test('自拍按默认格式上传角色图，默认使用图标，自定义图不泄露文件名，本机可免密', async t => {
  const uploads: { url?: string; method?: string; auth?: string; form: FormData }[] = [];
  const api = await mockApi(t, async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const form = await new Response(Buffer.concat(chunks), { headers: { 'content-type': req.headers['content-type']! } }).formData();
    uploads.push({ url: req.url, method: req.method, auth: req.headers.authorization, form });
    res.end(JSON.stringify({ data: [{ b64_json: png.toString('base64'), url: '/ignored' }] }));
  });
  const custom = join(scratch(t), 'private-name.png');
  writeFileSync(custom, png);
  for (const referencePath of ['', custom]) {
    const input = { ...opts, baseUrl: api.baseUrl, apiKey: referencePath ? '' : opts.apiKey, referencePath, chat: 'private-chat' };
    const result = await generateSelfie(input);
    assert.deepEqual(result, { bytes: png, mime: 'image/png' });
    const { url, method, auth, form } = uploads.at(-1)!;
    assert.equal(url, '/proxy/v1/images/edits');
    assert.equal(method, 'POST');
    assert.equal(auth, referencePath ? undefined : 'Bearer test-only-secret');
    assert.deepEqual([...form.keys()].sort(), ['image', 'model', 'prompt', 'response_format']);
    assert.equal(form.get('response_format'), 'b64_json');
    assert.equal(form.has('size'), false);
    assert.equal(form.get('model'), opts.model);
    const file = form.get('image') as File;
    assert.equal(file.type, 'image/png');
    assert.doesNotMatch(file.name, /private-name/);
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), referencePath ? png : icon);
    const prompt = String(form.get('prompt'));
    for (const part of ['二次元', '全龄', '自拍', opts.outfit, opts.activity, opts.scene]) assert.ok(prompt.includes(part));
    assert.doesNotMatch(prompt, /private-chat|private-name|test-only-secret/);
  }
  assert.equal(api.calls(), 2);
});

test('自拍拒绝外链、重定向、无效编码、损坏图片和超限响应，错误不泄密且不重试', async t => {
  let body: unknown;
  let status = 200;
  const api = await mockApi(t, (_req, res) => {
    res.statusCode = status;
    if (status === 307) res.setHeader('Location', '/redirect');
    if (status === 201) res.setHeader('Content-Length', 30_000_000);
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  });
  const encoded = png.toString('base64');
  const failures: [number, unknown][] = [
    [200, { data: [{ url: api.baseUrl + 'image.png' }] }],
    [200, { data: [{ b64_json: encoded + '!!!!' }] }],
    [200, { data: [{ b64_json: png.subarray(0, 20).toString('base64') }] }],
    [200, { data: [{ b64_json: Buffer.from('<svg></svg>').toString('base64') }] }],
    [200, 'invalid response ' + opts.apiKey], [429, { error: opts.apiKey }], [307, ''], [201, ''],
  ];
  for (const [i, failure] of failures.entries()) {
    [status, body] = failure;
    await assert.rejects(generateSelfie({ ...opts, baseUrl: api.baseUrl }), (error: Error) => {
      assert.match(error.message, /自拍|生图/);
      assert.doesNotMatch(error.message, /test-only-secret|127\.0\.0\.1/);
      return true;
    });
    assert.equal(api.calls(), i + 1);
  }
});

test('自拍支持发送前取消与接收过程中取消，不暴露调用方传入的错误内容', async t => {
  const controller = new AbortController();
  const api = await mockApi(t, (_req, res) => {
    res.write('{"data":');
    controller.abort(new Error(opts.apiKey));
  });
  const request = { ...opts, baseUrl: api.baseUrl };
  await assert.rejects(generateSelfie(request, AbortSignal.abort(opts.apiKey)), /取消/);
  assert.equal(api.calls(), 0);
  await assert.rejects(generateSelfie(request, controller.signal), /取消/);
  assert.equal(api.calls(), 1);
});

test('自拍按图片内容识别 WebP，拒绝把改名成 PNG 的 WebP 当参考图上传', async t => {
  const src = fileURLToPath(new URL('../assets/qq.webp', import.meta.url));
  const bytes = readFileSync(src);
  const api = await mockApi(t, (_req, res) => res.end(JSON.stringify({ data: [{ b64_json: bytes.toString('base64') }] })));
  const input = { ...opts, baseUrl: api.baseUrl, referencePath: src };
  assert.deepEqual(await generateSelfie(input), { bytes, mime: 'image/webp' });
  const bad = join(scratch(t), 'spoof.png');
  writeFileSync(bad, bytes);
  await assert.rejects(generateSelfie({ ...input, referencePath: bad }), /参考图/);
  assert.equal(api.calls(), 1);
});

test('自拍无 Content-Length 时仍限制分块传输字节数', async t => {
  const api = await mockApi(t, (_req, res) => {
    res.write('{"padding":"');
    res.write(Buffer.alloc(12 * 1024 * 1024, 0x20));
    res.end('","data":[{"b64_json":"' + png.toString('base64') + '"}]}');
  });
  await assert.rejects(generateSelfie({ ...opts, baseUrl: api.baseUrl }), /过大/);
});

test('中转默认返回外链，自动请求 b64_json 即可得到原图，尺寸独立可选，全程只提交一次', async t => {
  const uploads:FormData[]=[];
  const api=await mockApi(t,async(req,res)=>{
    const chunks:Buffer[]=[];
    for await (const chunk of req) chunks.push(chunk);
    const form=await new Response(Buffer.concat(chunks), {headers:{'content-type':req.headers['content-type']!}}).formData();
    uploads.push(form);
    res.end(JSON.stringify({data:[form.get('response_format')==='b64_json'
      ? {b64_json:png.toString('base64')} : {url:'https://example.invalid/image?token=secret'}]}));
  });
  const input={...opts,baseUrl:api.baseUrl};
  assert.deepEqual((await generateSelfie({...input,size:'1536x1024'})).bytes,png);
  assert.equal(api.calls(),1);
  assert.equal(uploads[0].get('size'),'1536x1024');
  await assert.rejects(generateSelfie({...input,responseFormat:'default'}),/HTTP 200.*链接/);
  assert.equal(api.calls(),2);
  assert.equal(uploads[1].has('response_format'),false);
  assert.equal(uploads[1].has('size'),false);
});

test('官方接口自动省略 response_format，显式设置可覆盖；只发送允许的尺寸',async t=>{
  const requests:FormData[]=[];
  t.mock.method(globalThis,'fetch',async (_url:unknown,init:RequestInit)=>{
    requests.push(init.body as FormData);
    return Response.json({data:[{b64_json:png.toString('base64')}]});
  });
  const input={...opts,baseUrl:'https://api.openai.com/v1'};
  await generateSelfie(input);
  assert.deepEqual([...requests[0].keys()].sort(),['image','model','prompt']);
  await generateSelfie({...input,responseFormat:'b64_json',size:'1024x1536'});
  assert.equal(requests[1].get('response_format'),'b64_json');
  assert.equal(requests[1].get('size'),'1024x1536');
  await generateSelfie({...input,baseUrl:'https://api.openai.com.example.invalid/v1',size:'1024x1024'});
  assert.equal(requests[2].get('response_format'),'b64_json');
  assert.equal(requests[2].get('size'),'1024x1024');
  await assert.rejects(generateSelfie({...input,size:'bad' as never}),/尺寸/);
  await assert.rejects(generateSelfie({...input,responseFormat:'url' as never}),/格式/);
  assert.equal(requests.length,3);
});
