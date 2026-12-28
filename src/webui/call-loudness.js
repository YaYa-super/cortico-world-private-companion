// 从播报音频直接计算 25 ms 的音量包络，不打开麦克风，也不按声道复制全部采样。
function callLoudness(wav, win) {
  if (typeof wav !== 'string' || !wav || wav.length > 16 * 1024 * 1024) return;
  let bytes;
  try { bytes = win.atob(wav); } catch { return; }
  if (bytes.length < 44 || !bytes.startsWith('RIFF') || !bytes.startsWith('WAVE', 8)) return;
  const u16 = i => bytes.charCodeAt(i) | bytes.charCodeAt(i + 1) << 8;
  const u32 = i => u16(i) + u16(i + 2) * 65536;
  // 管道生成的 WAV 可能以 0xffffffff 标记未知长度，始终以实际收到的数据为上限。
  const end = Math.min(bytes.length, 8 + u32(4));
  let rate, width, frameSize;
  for (let pos = 12; pos + 8 <= end;) {
    const tag = bytes.slice(pos, pos + 4);
    const start = pos + 8, size = u32(pos + 4);
    pos = start + size + (size & 1);
    if (tag === 'fmt ') {
      if (size < 16 || start + size > end || u16(start) !== 1) return;
      rate = u32(start + 4);
      width = u16(start + 14) / 8;
      frameSize = u16(start + 12);
      if (!rate || ![1, 2, 3].includes(width) || !frameSize || frameSize !== width * u16(start + 2)) return;
    } else if (tag === 'data') {
      if (!frameSize || (size !== 0xffffffff && start + size > end)) return;
      const length = Math.min(size, end - start);
      if (!length || length % frameSize) return;
      const step = Math.max(1, Math.round(rate / 40)) * frameSize;
      const count = Math.ceil(length / step);
      if (count > 1024 * 1024) return; // 异常低采样率不能把包络放大到数十 MB。
      const levels = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const from = start + i * step, to = Math.min(from + step, start + length);
        let power = 0;
        for (let p = from; p < to; p += width) {
          // 8 位为无符号，16/24 位用算术右移扩展符号位。
          const sample = width === 1 ? (bytes.charCodeAt(p) - 128) / 128
            : width === 2 ? (u16(p) << 16 >> 16) / 32768
            : ((u16(p) << 8 | bytes.charCodeAt(p + 2) << 24) >> 8) / 8388608;
          power += sample * sample;
        }
        const rms = Math.sqrt(power / ((to - from) / width));
        levels[i] = Math.min(1, Math.max(0, rms - .008) * 6);
      }
      return levels;
    }
  }
}
