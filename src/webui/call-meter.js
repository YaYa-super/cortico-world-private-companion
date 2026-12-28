// 声音检测跟着音频时钟走。最小化后即使页面的 setInterval 降频，仍可按 70 ms 一段判定人声。
let callMeterId = 0;
async function startCallMeter(win, audioContext, source, onLevel) {
  if (!win.AudioWorkletNode || !audioContext.audioWorklet?.addModule || audioContext.state !== 'running') {
    throw Error('当前环境无法在音频线程检测人声');
  }
  const name = 'companion-call-meter-' + (++callMeterId);
  // 由浏览器混成单声道。只累计能量和采样数，不保存样本或向页面传送音频。
  const code = `
    registerProcessor('${name}', class extends AudioWorkletProcessor {
      constructor() {
        super();
        this.size = Math.max(1, Math.round(sampleRate * .07));
        this.sum = this.count = 0;
        this.port.onmessage = () => { this.stopped = true; };
      }
      process(inputs) {
        if (this.stopped) return false;
        const samples = inputs[0]?.[0];
        if (!samples) return true;
        for (let i = 0; i < samples.length; i++) {
          this.sum += samples[i] * samples[i];
          if (++this.count === this.size) {
            this.port.postMessage(Math.sqrt(this.sum / this.count));
            this.sum = this.count = 0;
          }
        }
        return true;
      }
    });`;
  const url = win.URL.createObjectURL(new win.Blob([code], {type:'text/javascript'}));
  try {
    await audioContext.audioWorklet.addModule(url);
  } finally {
    win.URL.revokeObjectURL(url);
  }
  if (audioContext.state !== 'running') throw Error('音频输入已停止');
  // 纯分析节点不提供输出端口，麦克风不会回放到扬声器。
  const meter = new win.AudioWorkletNode(audioContext, name, {
    numberOfInputs:1, numberOfOutputs:0, channelCount:1, channelCountMode:'explicit',
  });
  let stopped = false, timer;
  function stop() {
    if (stopped) return;
    stopped = true;
    meter.port.onmessage = meter.onprocessorerror = null;
    try { source.disconnect(meter); } catch { /* 已断开，保留其它录音连接 */ }
    meter.port.postMessage('stop');
    meter.port.close();
  }
  try {
    // 只有收到第一段有效电平才算启动成功。未运行的音频图交还给页面的备用检测。
    await new Promise((resolve, reject) => {
      timer = win.setTimeout(() => reject(Error('麦克风电平检测启动超时')), 1500);
      meter.onprocessorerror = () => reject(Error('无法启动麦克风电平检测'));
      meter.port.onmessage = ({data}) => {
        if (stopped || !Number.isFinite(data)) return;
        resolve();
        onLevel(data);
      };
      source.connect(meter);
    });
  } catch (err) {
    stop();
    throw err;
  } finally {
    win.clearTimeout(timer);
  }
  return stop;
}
