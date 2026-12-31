// 只比较本机 32×24 缩略图。允许各方向偏移一像素，避免轻微晃动反复触发。
function callSceneChanged(reference, current) {
  const width = 32, height = 24;
  if (current?.length !== width * height * 4) return false;
  if (reference?.length !== current.length) return true;
  // 忽略边缘及轻微曝光变化。若任意一种对齐后变化不足 5%，仍视作同一画面。
  const threshold = (width - 2) * (height - 2) * 0.05;
  for (const dy of [0, -1, 1]) {
    for (const dx of [0, -1, 1]) {
      const offset = (dy * width + dx) * 4;
      let count = 0;
      for (let y = 1; y < height - 1 && count < threshold; y++) {
        for (let x = 1; x < width - 1; x++) {
          const i = (y * width + x) * 4, j = i + offset;
          const delta = Math.abs(current[i] - reference[j]) + Math.abs(current[i + 1] - reference[j + 1])
            + Math.abs(current[i + 2] - reference[j + 2]);
          if (delta >= 3 * 28) count++;
        }
      }
      if (count < threshold) return false;
    }
  }
  return true;
}

const CSS = `
.fcall{--mint:#8de1cc;--fog:#d3e1e9;color:#f3f9fb;background:#172a3d;
  font:14px/1.55 "Microsoft YaHei","PingFang SC",system-ui,sans-serif;border-radius:20px;overflow:hidden;container-type:inline-size}
.fcall *{box-sizing:border-box}.fcall [hidden]{display:none!important}
.fcall button,.fcall input{font:inherit;font-size:13px;color:inherit;border:1px solid #ffffff24;border-radius:18px;padding:8px 15px;background:#ffffff0c;min-width:0}
.fcall button{display:inline-flex;gap:6px;align-items:center;justify-content:center;cursor:pointer;line-height:1.4}
.fcall button:not(:disabled):hover{filter:brightness(1.12);box-shadow:0 0 0 2px #aee9de70}
.fcall button:disabled{opacity:.48;cursor:default}.fcall :focus-visible{outline:2px solid #e9c682;outline-offset:2px}
.fcall button.yes{background:var(--mint);color:#153f3a;font-weight:600}.fcall button.no{background:#ce5556;color:white}
.fcall svg{width:17px;height:17px;flex:none}
.fcall-stage{background:var(--fcall-bg,url('../../assets/call-dusk.webp')) center/cover no-repeat;
  padding:15px 18px 10px;position:relative;isolation:isolate;display:flex;flex-direction:column;
  min-height:clamp(380px,58cqi,535px);overflow:hidden}
.fcall-stage.winter{--fcall-bg:url('../../assets/call-winter.webp')}
.fcall-stage:before{content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;
  background:linear-gradient(#122339b8,transparent 23%,transparent 58%,#172a3d99 83%,#172a3d)}
.fcall-stage .fcall-pet{position:absolute;inset:0;width:100%;height:100%;z-index:-2}
.fcall-pet{border:none;pointer-events:none;background:transparent}
.fcall-stage.live .fcall-person{visibility:hidden;pointer-events:none;padding:10px 0}
.fcall-stage.live .fcall-state:after{content:attr(data-name);font-weight:600;max-width:11em;
  white-space:nowrap;text-overflow:ellipsis;overflow:hidden;border-left:1px solid #ffffff70;padding-left:8px}
.fcall-head,.fcall-controls,.fcall-form{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
.fcall-head{justify-content:space-between;color:white;font-size:12px;text-shadow:0 1px 4px #132339}
.fcall button.fcall-edit{background:#1022347d;backdrop-filter:blur(8px);padding:6px 12px;font-size:12px}
.fcall-edit[aria-expanded=true]{box-shadow:0 0 0 2px var(--mint)}
.fcall-settings{margin:0 14px 14px;border-radius:16px;background:#102235;padding:12px 16px}
.fcall-setting{display:flex;align-items:center;flex-wrap:wrap;gap:7px;margin-bottom:8px}
.fcall-setting strong{margin-right:5px;font-size:13px;color:var(--mint)}
.fcall-setting button{padding:6px 12px;font-size:12px}
.fcall-setting button[aria-pressed=true]{background:#8de1cc26;border-color:var(--mint)}
.fcall-setting label{display:flex;align-items:center;gap:6px;flex:1 1 120px;font-size:12px}
.fcall-setting input[type=range]{width:100px;min-width:52px;padding:0;accent-color:var(--mint)}
.fcall-files,.fcall-help,.fcall-result{font-size:12px;color:var(--fog);overflow-wrap:anywhere}
.fcall-result{color:#ffdb98}.fcall-head .fcall-clock:empty,.fcall-timing:empty{display:none}
.fcall-clock{font-variant-numeric:tabular-nums;letter-spacing:.09em}
.fcall-timing{font-variant-numeric:tabular-nums;font-size:11px;color:#bed4df}
.fcall-state{display:flex;align-items:center;gap:7px}.fcall-state:before{content:"";width:7px;height:7px;border-radius:50%;background:#e9c682}
.fcall.online .fcall-state:before{background:var(--mint);box-shadow:0 0 0 4px #8de1cc20}
.fcall-person{display:grid;justify-items:center;gap:10px;margin:auto 0;padding:30px 0 18px;text-shadow:0 1px 7px #132538}
.fcall-portrait{width:clamp(95px,25cqi,156px);aspect-ratio:1;background:#fff url('../../assets/icon.png') center/cover;
  border:3px solid #ffffffdf;border-radius:50%;box-shadow:0 0 0 9px #c9faf414,0 0 0 21px #c9faf409;position:relative}
.fcall.speaking .fcall-portrait:after{content:"";border:2px solid var(--mint);border-radius:50%;position:absolute;inset:-3px;animation:fcall-wave 1.4s ease-out infinite}
@keyframes fcall-wave{to{transform:scale(1.4);opacity:0}}
@media(prefers-reduced-motion:reduce){.fcall.speaking .fcall-portrait:after{animation:none}}
.fcall-name{font-size:21px;letter-spacing:.04em;margin:0;overflow-wrap:anywhere;max-width:100%}
.fcall-video{position:absolute;right:14px;top:50px;width:24%;max-width:190px;aspect-ratio:4/3;border:1px solid #ffffff55;
  box-shadow:0 4px 16px #14284066;border-radius:12px;background:#122438;transform:scaleX(-1);object-fit:contain}
.fcall-captions{margin:0 auto;max-width:min(680px,100%);max-height:125px;overflow:auto;overflow-wrap:anywhere;text-align:center;
  border-radius:14px;background:#102234ad;backdrop-filter:blur(8px);padding:9px 16px;font-size:15px;white-space:pre-wrap}
.fcall-captions .mine{font-size:12px;color:var(--fog);margin-bottom:4px}
.fcall-note{text-align:center;color:var(--mint);font-size:12px;min-height:19px;margin-top:8px;overflow-wrap:anywhere}
.fcall-controls{justify-content:center;padding:9px 15px 15px}
.fcall-controls .yes{padding-inline:27px}
.fcall-form{max-width:690px;margin:auto;padding:0 16px 14px;flex-wrap:nowrap}
.fcall input{flex:1;background:#0e1f33aa}.fcall input::placeholder{color:#aebdc8}
.fcall-privacy{font-size:12px;line-height:1.65;color:var(--fog);border-top:1px solid #ffffff18;padding:12px 18px;background:#132637}
@container(max-width:510px){.fcall-stage{padding:12px}.fcall button{padding:8px 11px;font-size:12px}
  .fcall-timing:not(:empty){order:3;flex-basis:100%;text-align:center}
  .fcall-controls{gap:7px;padding-inline:8px}.fcall-video{right:9px}.fcall-form{padding-inline:10px}}
`;

const marks = {
  phone: 'M6 3h3l2 5-2.5 2.5a14 14 0 005 5L16 13l5 2v3a3 3 0 01-3 3A18 18 0 013 6a3 3 0 013-3Z',
  end: 'M2 15v-3q10-9 20 0v3l-5 1-1-4q-4-2-8 0l-1 4Z',
  mic: 'M9 5a3 3 0 016 0v6a3 3 0 01-6 0ZM5 10a7 7 0 0014 0M12 17v5M8 22h8',
  camera: 'M3 5h12v14H3ZM15 10l6-4v12l-6-4',
  stop: 'M6 6h12v12H6Z',
};

export default { withCallBar, panels: { call: { async mount(ctx) {
  const doc = ctx.root.ownerDocument, win = doc.defaultView;
  const current = callSessions.get(win);
  if (current) return current.attach(ctx);
  const lifetime = new win.AbortController();
  const bridge = callBridge(ctx, win, lifetime.signal);
  const persistent = bridge !== ctx;
  let detached = false, collapsed = false, obscured = false, ownerPanel = ctx;
  let pollTimer, stripHost, scene;
  const background = () => detached || collapsed || obscured || doc.hidden;
  const el = (tag, cls, text) => {
    const node = doc.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    return node;
  };
  const app = el('section', 'fcall');
  const stage = el('div', 'fcall-stage'), head = el('div', 'fcall-head');
  const status = el('span', 'fcall-state'), clock = el('time', 'fcall-clock');
  const timing = el('span', 'fcall-timing');
  timing.title = '从发出文字或录音到看到字幕、首次开始播放的用时，包含转写和等待时间。';
  const person = el('div', 'fcall-person'), name = el('h2', 'fcall-name');
  const video = el('video', 'fcall-video');
  video.autoplay = video.muted = video.playsInline = true;
  video.hidden = true;
  const captions = el('div', 'fcall-captions'), note = el('div', 'fcall-note');
  captions.setAttribute('aria-live', 'polite');
  note.setAttribute('role', 'status');
  head.append(status, timing, clock);
  person.append(el('div', 'fcall-portrait'), name);
  stage.append(head, person, video, captions, note);
  const controls = el('div', 'fcall-controls'), form = el('form', 'fcall-form');
  const input = el('input');
  input.placeholder = '输入文字…';
  input.maxLength = 500;
  input.autocomplete = 'off';
  input.setAttribute('aria-label', '通话文字');
  form.append(input);
  const button = (label, fn, mark, cls = '') => {
    const b = el('button', cls);
    b.type = 'button';
    if (mark) {
      const svg = doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
      const path = doc.createElementNS(svg.namespaceURI, 'path');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      path.setAttribute('d', marks[mark]);
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', '2');
      path.setAttribute('stroke-linejoin', 'round');
      svg.append(path);
      b.append(svg);
    }
    b.append(doc.createTextNode(label));
    b.onclick = fn;
    controls.append(b);
    return b;
  };
  const start = button('呼叫', () => control('start'), 'phone', 'yes');
  const accept = button('接听', () => control('accept'), 'phone', 'yes');
  const decline = button('拒绝', () => control('decline'), 'end', 'no');
  const micButton = button('开启麦克风', () => device('mic'), 'mic');
  const record = button('开始录音', () => mic?.rec ? finishRecording(mic, true) : listen(true));
  const camButton = button('开启摄像头', () => device('camera'), 'camera');
  const look = button('看看现在', () => say({ text: '看看我现在的画面。', pictureOnly: true }, true));
  const watch = button('开启主动观察', () => control('watch', { turn: room.turn, enabled: !room.watch }));
  const light = button('轻度思考', () => control('light', {turn:room.turn,enabled:!room.light,source:'host'}));
  light.title = '使用当前模型的轻度档，仅本次通话生效。需要工具或记忆时转回主会话。';
  const cut = button('打断', () => control('interrupt'), 'stop');
  const shrink = button('缩小', () => {
    if (!room.mine) return;
    collapsed = true;
    app.hidden = true;
    ownerPanel.root.prepend(strip.bar);
    syncVisibility();
  });
  const end = button('挂断', () => {
    const wave = connected() && !room.ending;
    disconnect('通话已结束。');
    if (wave) scene?.goodbye();
  }, 'end', 'no');
  const send = button('发送', null, null, 'yes');
  send.type = 'submit';
  form.append(send);
  form.onsubmit = event => {
    event.preventDefault();
    if (input.value.trim() && connected() && !send.disabled) {
      say({ text: input.value.trim() });
      input.value = '';
    }
  };
  const privacy = el('div', 'fcall-privacy',
    '缩小、切页或最小化后，已开启的麦克风和语音播放继续，摄像头与主动观察暂停。回到通话页恢复画面。关闭窗口、刷新或挂断会结束通话。开镜发言或点「看看现在」会附图。「主动观察」开启时先发一帧，之后画面明显变化才会再发，至少间隔 20 秒。文字和图片会交给角色模型，可能留在会话中。开启记忆捕获后，你的文字和转写也会写入本地记忆。');
  app.append(el('style', '', CSS), stage, controls, form, privacy);
  ctx.root.append(app);
  const mountScene = () => mountCallScene({ ctx:bridge, stage, head, form, el, win, doc });
  scene = mountScene();

  const clientId = win.crypto.randomUUID?.() ||
    Array.from(win.crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('');
  const idle = { status: 'idle', callId: '', rev: -1, lines: [] };
  let room = idle, epoch = 0, disposed = false, message = '', lastLine = '', lastCaption = '';
  let mic, camera, openingMic, openingCamera, playback, talking, changing, pollTask;
  let lightAttempt='';
  const transcription = mountCallTranscription({ctx:bridge, el, win, privacy, onChange(info) {
    if (disposed) return;
    if (info) room.officialAsr = info;
    if (info?.verified) lightAttempt='';
    message = '';
    draw();
    syncLightSource();
  }});
  const strip = callStrip(doc, () => {
    if (detached) win.location.hash = returnHash;
    else restore();
  }, () => { stopMic(); draw(); }, () => disconnect('通话已结束。'));
  let returnHash = win.location.hash;
  let measurement;
  const elapsedSeconds = at => ((win.performance.now() - at) / 1000).toFixed(1) + 's';
  let reference, candidate, lastActivity = Date.now(), retryAfter = 0;
  input.addEventListener('input', () => { lastActivity = Date.now(); });
  const connected = () => !disposed && room.status === 'connected' && room.mine;
  const invoke = (action, extra) => bridge.invoke('call', [{ action, clientId,
    ...(action === 'get' && background() ? { minimized:true } : {}),
    ...(action === 'get' || action === 'start' ? {} : { callId: room.callId }), ...extra }]);

  function draw(reply, farewell = false) {
    const live = connected(), invite = room.status === 'invited', ringing = room.status === 'ringing' && room.mine;
    const foreign = !room.mine && !invite && room.status !== 'idle';
    const waiting = room.busy || talking;
    privacy.hidden = !!live || foreign;
    const mode = !live ? 'idle' : mic?.rec?.detected || mic?.reading ? 'listening'
      : changing?.switching ? 'interrupt' : playback ? (playback.speaking ? 'speaking' : 'preparing')
      : waiting ? 'thinking' : 'idle';
    scene?.react(live ? room.callId : '', mode, reply, room.ending || farewell);
    transcription.update(room, !!(openingMic || mic || talking || changing || room.busy || room.background || room.ending));
    const direct=transcription.lightSource()==='deepseek';
    // 切回当前模型后，要等服务端确认关闭直连才能继续发送。
    const leavingDirect=!direct && room.lightSource==='deepseek';
    app.classList.toggle('online', !!live);
    app.classList.toggle('speaking', !!playback?.speaking);
    name.textContent = room.name || '鱼鱼';
    status.dataset.name = name.textContent;
    status.textContent = foreign ? '已在其他窗口通话' : invite ? '来电邀请' : ringing ? '正在呼叫'
      : live ? (playback?.speaking ? '正在说话' : waiting ? '等待回复' : '已接通') : '视频通话';
    const startMs = Date.parse(room.startedAt);
    const elapsed = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
    clock.textContent = live && Number.isFinite(elapsed)
      ? String(Math.floor(elapsed / 60)).padStart(2, '0') + ':' + String(elapsed % 60).padStart(2, '0') : '';
    if (collapsed || detached) {
      const state = ringing ? '正在呼叫' : playback?.speaking ? '正在说话' : waiting ? '等待回复' : '通话中';
      strip.update([name.textContent, state, clock.textContent, mic ? '麦克风已开' : '已静音',
        camera && '画面已暂停'].filter(Boolean).join(' · '), !!mic);
    }
    shrink.hidden = !live && !ringing;
    start.hidden = room.status !== 'idle';
    accept.hidden = decline.hidden = !invite;
    decline.disabled = !!changing || room.rev < 0;
    start.disabled = accept.disabled = decline.disabled || !!room.dialBlock;
    end.hidden = !live && !ringing;
    camButton.hidden = micButton.hidden = cut.hidden = form.hidden = !live;
    cut.disabled = !(waiting || playback) || !!changing;
    micButton.disabled = !mic && !openingMic && (!transcription.ready(room) || transcription.checking() || !!changing || leavingDirect);
    camButton.disabled = (!room.vision && !camera) || !!changing;
    micButton.lastChild.data = openingMic ? '取消开麦' : mic ? '静音' : '开启麦克风';
    micButton.classList.toggle('yes', !!mic);
    camButton.lastChild.data = openingCamera ? '取消开镜' : camera ? '关闭摄像头' : '开启摄像头';
    camButton.classList.toggle('yes', !!camera);
    look.hidden = !live || !camera || !room.camera;
    watch.hidden = look.hidden;
    watch.textContent = room.watch ? '关闭主动观察' : '开启主动观察';
    watch.classList.toggle('yes', !!room.watch);
    watch.setAttribute('aria-pressed', String(!!room.watch));
    watch.disabled = !!changing || !!talking;
    light.hidden = !live || direct;
    light.disabled = !!(changing || waiting || room.background || room.ending || transcription.checking());
    light.classList.toggle('yes', !!room.light);
    light.setAttribute('aria-pressed', String(!!room.light));
    look.disabled = send.disabled = !!(waiting || changing || leavingDirect);
    record.hidden = !live || !mic?.manual;
    record.textContent = mic?.rec ? '说完了' : '开始录音';
    record.disabled = !!(waiting || playback || changing);
    const lines = live ? room.lines.slice(-2) : [];
    const captionKey = JSON.stringify([room.status, foreign, lines]);
    if (captionKey !== lastCaption) {
      lastCaption = captionKey;
      captions.replaceChildren();
      if (lines.length) {
        for (const line of lines) captions.append(el('div', line.who === 'me' ? 'mine' : '', line.text));
        captions.scrollTop = captions.scrollHeight;
      } else captions.textContent = foreign ? '请在原窗口继续通话。' : invite ? name.textContent + ' 想和你通话。'
        : ringing ? '等待对方接听…' : live ? '接通了，说点什么吧。' : '呼叫后等待对方接听。';
    }
    const limits = live && [!transcription.ready(room) && (transcription.mode()==='deepseek' ? '请检查 DeepSeek 转写设置' : '本地转写不可用'), !room.vision && '当前模型不支持画面'].filter(Boolean).join(' · ');
    note.textContent = room.dialBlock || (leavingDirect && !changing && '直连尚未关闭，请点「轻度思考」重试。') ||
      message || (!room.asrRefused && room.notice) || (live && transcription.problem()) ||
      (waiting ? '可先打断，再说下一句。' : mic?.rec?.detected ? '正在录音…' :
      playback ? (playback.speaking ? (mic && !mic.manual ? '直接开口就能打断' : '可点「打断」') : '正在准备语音…') :
      room.light ? (room.lightSource==='deepseek' ? 'DeepSeek 直连 · 轻度思考已开' : '轻度思考已开 · 仅本次通话') :
      room.watch ? '主动观察已开 · 明显变化时分享单帧' : limits || (mic && !mic.manual ? '麦克风已开，停顿后自动发送。' : ''));
  }

  // 接听回执、外呼后的轮询和通话中修改设置共用同一入口。失败时不随心跳重试。
  function syncLightSource() {
    if (!connected() || changing || talking || room.busy || room.background || room.ending || transcription.checking()) return;
    const source=transcription.lightSource(), key=room.callId+'/'+source;
    if (lightAttempt===key) return;
    lightAttempt=key;
    const direct=source==='deepseek';
    if (direct===(room.lightSource==='deepseek')) return;
    void control('light',{turn:room.turn,enabled:direct,source});
  }

  // 请求可以乱序返回。rev 保护服务端状态，epoch 保护本地已挂断或卸载的窗口。
  let retired = '';
  function release() {
    measurement = null;
    timing.textContent = '';
    reference = candidate = null;
    retryAfter = 0;
    stopMic();
    stopCamera();
    silence();
    talking = changing = null;
    input.value = lastLine = '';
  }
  function disconnect(reason, notify = true) {
    const before = room;
    epoch++;
    pollTask = null;
    release();
    if (before.mine && before.callId) {
      retired = before.callId;
      if (notify) void invoke('hangup').catch(() => {});
    }
    room = { ...idle, name: before.name, rev: before.rev, asr:before.asr, tinyReady:before.tinyReady, officialAsr:before.officialAsr };
    message = reason;
    draw();
    settlePanel();
  }
  function apply(next) {
    if (next.rev < room.rev || (retired && next.callId === retired && next.mine)) return;
    const farewell = connected() && room.ending && next.status === 'idle';
    if (next.callId !== room.callId || next.status !== room.status) message = '';
    if (connected() && (next.callId !== room.callId || next.status !== 'connected' || !next.mine)) release();
    if (next.callId !== room.callId || next.status !== room.status) lastActivity = Date.now();
    if (!next.watch || !next.camera) reference = candidate = null;
    room = next;
    if (connected()) {
      if (!room.vision || (camera && !room.camera && !changing)) stopCamera();
      if (!transcription.ready(room)) {
        if ((mic || openingMic) && transcription.problem() && !background()) transcription.show();
        stopMic();
      }
      if (room.busy && mic?.manual) finishRecording(mic, false);
      const line = room.lines.at(-1);
      if (line?.who === 'fish' && line.id !== lastLine && !room.busy) {
        lastLine = line.id;
        if (line.route && measurement && room.turn > measurement.turn && !measurement.id) {
          measurement.id = line.id;
          const route = { normal: '普通', light: '轻度', main: '转主会话' }[line.route];
          timing.textContent = route + ' · 字幕 ' + elapsedSeconds(measurement.at);
        }
        if (!changing?.switching && !mic?.rec?.detected && !mic?.reading) void speak(line);
      }
      listen();
    }
    draw(undefined, farewell);
    settlePanel();
    syncLightSource();
  }
  async function poll() {
    if (disposed || (background() && !room.mine && !changing?.opening) || pollTask) return;
    const task = pollTask = {};
    const previous = room.rev, generation = epoch;
    const timeout = win.setTimeout(() => {
      if (pollTask === task) disconnect('连接超时，已释放设备。');
    }, background() ? 75_000 : 6000);
    try {
      const next = await invoke('get');
      if (generation !== epoch || disposed) return;
      if (next.rev < previous && room.rev === previous) {
        disconnect('连接已重置，已释放设备。', false);
        room = idle;
      }
      apply(next);
      await attend();
    } catch {
      if (generation === epoch) disconnect('连接中断，已释放设备。');
    } finally {
      win.clearTimeout(timeout);
      if (pollTask === task) pollTask = null;
    }
  }
  async function control(action, extra = {}, capture = null) {
    if (disposed || changing) return;
    const switching = action === 'camera' || action === 'interrupt';
    if (switching && !connected()) return;
    const generation = epoch, task = changing = { switching, opening: action === 'start' || action === 'accept' };
    const pending = talking;
    message = '';
    if (switching) {
      measurement = null;
      talking = null;
      silence();
      // 自动插话已经录下开头，打断上一轮时保留这段录音。
      if (!capture) finishRecording(mic, false);
    }
    draw();
    try {
      // 转写尚未返回时，后端可能已经接受了新回合。
      if (pending) {
        const latest = await invoke('get');
        if (generation !== epoch || changing !== task || latest.callId !== room.callId) return;
        apply(latest);
        if (!connected()) return;
      }
      const result = await invoke(action, switching ? { turn: room.turn, ...extra } : extra);
      if (generation !== epoch || disposed) {
        if ((action === 'start' || action === 'accept') && result.mine) {
          void invoke('hangup', { callId: result.callId }).catch(() => {});
        }
        return;
      }
      apply(result);
      return true;
    } catch {
      if (generation !== epoch) return;
      if ((action === 'camera' || action === 'watch') && !extra.enabled) {
        disconnect('关闭画面时连接异常，通话已结束。');
      } else {
        if (action === 'camera') stopCamera();
        message = '操作未生效，正在核对通话状态。';
        void poll();
      }
    } finally {
      if (changing === task) {
        changing = null;
        listen();
        draw();
        settlePanel();
        syncLightSource();
      }
    }
  }

  // 只在已同意的本次通话中比较缩略图。两次取样都变化且彼此接近，才编码一张图。
  function thumbnail() {
    if (!room.watch || !room.camera || !camera || !room.vision || !video.videoWidth || video.readyState < 2) return null;
    const sample = el('canvas');
    sample.width = 32;
    sample.height = 24;
    const context = sample.getContext('2d', { willReadFrequently: true });
    context.drawImage(video, 0, 0, 32, 24);
    return context.getImageData(0, 0, 32, 24).data;
  }
  async function attend() {
    if (!connected() || changing || room.busy || room.background || room.ending ||
        playback || talking || mic?.reading || mic?.rec?.detected || mic?.rec?.voiced || input.value.trim()) {
      candidate = null;
      return;
    }
    const elapsed = Date.now() - lastActivity;
    if (elapsed < 6000 || Date.now() < retryAfter) return;
    const generation = epoch, id = room.callId;
    try {
      let image, current;
      if (!background() && room.lookIn === 0 && room.watch && camera) {
        current = thumbnail();
        if (!callSceneChanged(reference, current)) candidate = null;
        else if (callSceneChanged(candidate, current)) {
          candidate = current;
          return;
        } else image = frame();
      }
      if (!image && (room.quietIn !== 0 || elapsed < 45000)) return;
      const next = await invoke(image ? 'observe' : 'quiet', { turn: room.turn, ...(image ? { image } : {}) });
      if (generation !== epoch || !connected() || id !== room.callId || next.rev < room.rev) return;
      if (image && room.watch && camera) reference = current;
      candidate = null;
      apply(next);
    } catch {
      // 自动判断失败不影响人工发言，也不每次心跳重试。
      if (generation === epoch) retryAfter = Date.now() + 20000;
    }
  }

  function frame() {
    if (background() || !camera || !room.camera || !room.vision || !video.videoWidth || !video.videoHeight) return;
    const canvas = el('canvas');
    const scale = Math.min(1, 768 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.8, 0.6, 0.4]) {
      const jpeg = canvas.toDataURL('image/jpeg', quality);
      if (jpeg.length <= 500000 * 4 / 3) return jpeg;
    }
  }
  async function say(body, requirePicture = false) {
    if (!connected() || changing || talking || room.busy) return;
    let image;
    try { image = frame(); } catch { /* 摄像头切换期间不复用旧图 */ }
    if (requirePicture && !image) {
      message = '当前画面还没准备好，请稍后再试。';
      draw();
      return;
    }
    message = camera && !image ? '画面暂不可用，这次未附图。' : '';
    const task = talking = {};
    measurement = { at: win.performance.now(), turn: room.turn };
    timing.textContent = '';
    lastActivity = Date.now();
    if (image && room.watch) {
      try { reference = thumbnail(); } catch { reference = null; }
      candidate = null;
    }
    silence();
    finishRecording(mic, false);
    listen();
    draw();
    try {
      const next = await invoke('say', { turn: room.turn, ...body, ...(image ? { image } : {}) });
      if (talking === task) apply(next);
    } catch {
      if (talking === task) {
        message = body.audio ? '' : '这次发送失败，请稍后再试。';
        void poll();
      }
    } finally {
      if (talking === task) {
        talking = null;
        listen();
        draw();
      }
    }
  }

  // 预取最多领先一段，打断或离开后丢弃尚未到达的音频。
  function silence() {
    scene?.quiet();
    const active = playback;
    playback = null;
    active?.finish?.(false);
    if (active?.audio) {
      active.audio.onended = active.audio.onerror = null;
      active.audio.pause();
      active.audio.removeAttribute('src');
    }
    if (active?.speech) win.speechSynthesis.cancel();
  }
  async function speak(line) {
    silence();
    const voice = playback = {};
    // 每条角色字幕只交付一次动作，各分句的播放、重试和轮询只更新口型。
    draw({ id:line.id, face:line.face, gesture:line.gesture });
    listen();
    const parts = line.parts?.length ? line.parts : [line.text];
    const fetchPart = index => invoke('voice', { id: line.id, index }).catch(() => '');
    const firstSound = () => {
      if (voice !== playback || !measurement || measurement.id !== line.id) return;
      timing.textContent += ' · 开口 ' + elapsedSeconds(measurement.at);
      measurement = null;
    };
    function play(wav, text) {
      return new Promise(resolve => {
        let settled = false;
        const finish = ok => {
          if (settled) return;
          settled = true;
          voice.finish = null;
          voice.speaking = false;
          if (voice === playback) scene?.quiet();
          resolve(ok);
        };
        const started = () => {
          if (settled || voice !== playback) return;
          voice.speaking = true;
          voice.wav = wav;
          if (wav) scene?.speaking(voice.audio, wav);
          draw();
        };
        voice.finish = finish;
        try {
          if (wav) {
            const audio = voice.audio = new win.Audio('data:audio/wav;base64,' + wav);
            audio.onended = () => finish(true);
            audio.onerror = () => finish(false);
            audio.play().then(() => { started(); firstSound(); }, () => finish(false));
          } else {
            const local = win.speechSynthesis?.getVoices().find(v => v.localService && /^zh/i.test(v.lang));
            if (!local) { finish(false); return; }
            const speech = voice.speech = new win.SpeechSynthesisUtterance(text);
            speech.voice = local;
            speech.lang = local.lang;
            speech.onstart = () => {
              if (!settled && voice === playback) scene?.speaking();
              firstSound();
            };
            speech.onend = () => finish(true);
            speech.onerror = () => finish(false);
            started();
            win.speechSynthesis.speak(speech);
          }
        } catch { finish(false); }
      });
    }
    let pending = fetchPart(0);
    for (let i = 0; i < parts.length; i++) {
      const wav = await pending;
      if (voice !== playback) return;
      const playing = play(wav, parts[i]);
      if (i + 1 < parts.length) pending = fetchPart(i + 1);
      const ok = await playing;
      if (voice !== playback) return;
      if (!ok && wav) await play('', parts[i]);
      if (voice !== playback) return;
      voice.audio = voice.speech = null;
      draw();
    }
    playback = null;
    lastActivity = Date.now();
    draw();
    listen();
    if (room.ending && connected() && !mic?.rec?.detected && !mic?.reading && !talking && !input.value.trim()) {
      const generation = epoch;
      try {
        const next = await invoke('played', { turn: room.turn, id: line.id });
        if (epoch === generation) apply(next);
      } catch { /* 用户已经重新开口，或通话已结束。 */ }
    }
  }

  const stopTracks = stream => stream?.getTracks().forEach(track => track.stop());
  function stopCamera() {
    reference = candidate = null;
    openingCamera = null;
    const stream = camera;
    camera = null;
    video.srcObject = null;
    video.hidden = true;
    stopTracks(stream);
  }
  function stopMic() {
    openingMic = null;
    const old = mic;
    mic = null;
    if (!old) return;
    finishRecording(old, false);
    stopTracks(old.stream);
    old.stopMeter?.();
    void old.context?.close().catch(() => {});
  }
  async function device(kind) {
    const videoMode = kind === 'camera';
    if (!connected() || (videoMode ? !room.vision : !transcription.ready(room) && !mic)) return;
    message = '';
    if (videoMode && (camera || openingCamera)) {
      const on = !!camera;
      stopCamera();
      if (on) void control('camera', { enabled: false });
      draw();
      return;
    }
    if (!videoMode && (mic || openingMic)) {
      stopMic();
      draw();
      return;
    }
    const token = {};
    if (videoMode) openingCamera = token;
    else openingMic = token;
    const current = () => connected() && token === (videoMode ? openingCamera : openingMic);
    draw();
    let stream;
    try {
      if (!videoMode && transcription.mode()==='deepseek' && !room.officialAsr.verified) {
        const verified = await transcription.verifyCurrent();
        if (!current()) return;
        if (!verified || !transcription.ready(room)) {
          openingMic = null;
          transcription.show();
          if (!transcription.problem()) message = '未能验证 DeepSeek 密钥，麦克风未开启。请重试或切换到本地转写。';
          draw();
          return;
        }
      }
      stream = await win.navigator.mediaDevices.getUserMedia(videoMode
        ? { video: { facingMode: 'user' }, audio: false }
        : { audio: { echoCancellation: true, noiseSuppression: true }, video: false });
      if (!current()) { stopTracks(stream); return; }
      for (const track of stream.getTracks()) track.addEventListener('ended', () => {
        if (stream === camera || stream === mic?.stream) void device(kind);
      }, { once: true });
      if (videoMode) {
        openingCamera = null;
        camera = stream;
        video.srcObject = stream;
        video.hidden = false;
        void control('camera', { enabled: true });
      } else {
        openingMic = null;
        const owner = mic = { stream, manual: true, asrMode:transcription.mode() };
        try {
          const audio = mic.context = new win.AudioContext();
          const meter = mic.meter = audio.createAnalyser();
          meter.fftSize = 1024;
          mic.buffer = new Float32Array(meter.fftSize);
          const source = audio.createMediaStreamSource(stream);
          source.connect(meter);
          mic.manual = audio.state !== 'running' || !meter.getFloatTimeDomainData;
          if (!owner.manual) {
            // 先按原方式录下起音，音频线程就绪才接管，不同时用两份采样判定插话。
            void startCallMeter(win, audio, source, rms => {
              if (owner === mic && owner.stopMeter) owner.rec?.sample?.(rms);
            }).then(stop => {
              if (owner !== mic) return stop();
              owner.stopMeter = stop;
            }).catch(() => { /* 无 AudioWorklet 时保留前台分析器。 */ });
          }
        } catch { mic.manual = true; }
        listen();
      }
    } catch {
      if (!current() && (!stream || (stream !== camera && stream !== mic?.stream))) return;
      if (videoMode) stopCamera();
      else stopMic();
      message = '设备不可用或未授权，可以继续打字。';
    }
    draw();
  }

  function restoreVolume(rec) {
    const duck = rec.duck;
    if (!duck) return;
    rec.duck = null;
    try { duck.audio.volume = duck.volume; } catch { /* 部分移动浏览器不支持调节媒体元素音量 */ }
  }

  // 自动模式在等待和播放时继续本机监听。无声片段就地丢弃，插话保留同一个录音器的起音。
  function listen(manual = false) {
    const owner = mic;
    if (!connected() || !owner || owner.rec || owner.reading || manual !== owner.manual
        || changing || (manual && (room.busy || playback || talking))) return;
    try {
      const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/ogg']
        .find(type => win.MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error();
      const recorder = new win.MediaRecorder(owner.stream, { mimeType, audioBitsPerSecond: 48000 });
      const rec = owner.rec = { recorder, detected: manual, start: Date.now(), voiced: 0, chunks: [] };
      recorder.ondataavailable = e => { if (e.data.size) rec.chunks.push(e.data); };
      recorder.onstop = () => {
        if (owner !== mic || owner.reading !== rec) return;
        const blob = new win.Blob(rec.chunks, { type: mimeType });
        if (!blob.size || blob.size > 3 * 1024 * 1024) {
          message = '录音为空或过大，请重新说一小段。';
          owner.reading = null;
          listen();
          draw();
          return;
        }
        const reader = new win.FileReader();
        reader.onloadend = async () => {
          // 断句可能早于打断回执。等到旧轮作废，再用新 turn 提交。
          const ready = !rec.interrupt || await rec.interrupt;
          if (owner !== mic || owner.reading !== rec) return;
          owner.reading = null;
          if (ready && reader.result && !playback && !room.busy && !talking && !changing) {
            void say({ audio: reader.result, asrMode: owner.asrMode });
          }
          else listen();
        };
        reader.readAsDataURL(blob);
      };
      recorder.onerror = () => {
        if (owner.rec !== rec) return;
        stopMic();
        message = '录音中断，请重新开麦或改用文字。';
        draw();
      };
      recorder.start();
      rec.sample = rms => {
        if (owner !== mic || owner.rec !== rec) return;
        const now = Date.now(), age = now - rec.start;
        if (age >= 22000) { finishRecording(owner, rec.detected && age <= 25000); return; }
        if (manual) return;
        // 浏览器已请求回声消除。扬声器发声及其尾音期间再抬高启动门槛，弱回声和短响不打断。
        if (playback?.speaking) owner.echoUntil = now + 320;
        const overlap = !!(room.busy || talking || playback);
        const threshold = !rec.detected && owner.echoUntil > now
          ? (owner.raisedUntil > now ? owner.echoFloor : 0.045) : 0.022;
        if (rms > threshold) {
          rec.last = now;
          rec.voiced++;
          // 先只压低通话播放器。若麦克风音量也随之回落，恢复播放并短暂提高回声门槛。
          const audio = playback?.audio;
          if (!rec.detected && rec.voiced === 2 && playback?.speaking && audio?.volume > 0) {
            try {
              const volume = audio.volume;
              audio.volume = volume * 0.2;
              if (audio.volume < volume) rec.duck = { audio, volume, rms };
            } catch { /* 设备不支持时沿用人声时长和振幅判断 */ }
          }
          if (!rec.detected && rec.voiced >= (overlap ? 5 : 3)) {
            rec.detected = true;
            if (overlap) rec.interrupt = control('interrupt', {}, rec);
            restoreVolume(rec);
            draw();
          }
        } else if (!rec.detected) {
          if (rec.duck && rms < rec.duck.rms * 0.45) {
            owner.echoFloor = Math.min(0.12, rec.duck.rms * 1.3);
            owner.raisedUntil = now + 1100;
          }
          restoreVolume(rec);
          rec.voiced = 0;
        }
        if (rec.detected && now - rec.last > 750) finishRecording(owner, true);
        else if (!rec.detected && age > 900 && (!rec.last || now - rec.last > 250)) {
          finishRecording(owner, false);
          listen();
        }
      };
      rec.timer = win.setInterval(() => {
        if (manual || Date.now()-rec.start >= 22000) return rec.sample(0);
        if (owner.stopMeter) return;
        owner.meter.getFloatTimeDomainData(owner.buffer);
        let sum = 0;
        for (const sample of owner.buffer) sum += sample * sample;
        rec.sample(Math.sqrt(sum / owner.buffer.length));
      }, manual || owner.stopMeter ? 1000 : 70);
      draw();
    } catch {
      stopMic();
      message = '浏览器不支持此录音格式，请改用文字。';
      draw();
    }
  }
  function finishRecording(owner, submit) {
    if (!owner) return;
    if (!submit) owner.reading = null;
    const rec = owner.rec;
    if (!rec) return;
    restoreVolume(rec);
    owner.rec = null;
    win.clearInterval(rec.timer);
    if (submit) owner.reading = rec;
    if (rec.recorder.state !== 'inactive') rec.recorder.stop();
    draw();
  }

  function leaveWindow() {
    if (room.mine || changing) disconnect('窗口关闭或连接已断开，已释放设备。');
  }
  function ongoing() {
    return (room.mine && (room.status === 'connected' || room.status === 'ringing')) || changing?.opening;
  }
  function settlePanel() {
    if (disposed || ongoing()) return;
    if (detached) dispose();
    else if (collapsed) restore();
  }
  function syncVisibility() {
    if (disposed) return;
    const paused = background();
    if (paused) {
      openingCamera = openingMic = reference = candidate = null;
      transcription.hide();
    }
    // 后台不采集新画面，不取消正在等待的语音回复。恢复时不重新申请任何权限。
    if (camera) for (const track of camera.getTracks()) track.enabled = !paused;
    if (!paused) {
      if (camera) void video.play().catch(()=>{});
      if (mic?.context?.state === 'suspended') void mic.context.resume?.().catch(()=>{});
    }
    draw();
    if (room.mine && pollTask) void invoke('get').catch(()=>{});
    else void poll();
  }
  function restore() {
    strip.bar.remove();
    collapsed = obscured = false;
    app.hidden = false;
    syncVisibility();
  }
  const resized = new win.ResizeObserver(() => {
    if (detached || collapsed || disposed) return;
    const hidden = !app.getClientRects().length;
    if (hidden !== obscured) { obscured = hidden; syncVisibility(); }
  });
  resized.observe(app);
  doc.addEventListener('visibilitychange', syncVisibility);
  win.addEventListener('offline', leaveWindow);
  win.addEventListener('pagehide', leaveWindow);
  function dispose() {
    if (disposed) return;
    disposed = true;
    callSessions.delete(win);
    if (room.mine || changing || mic || camera || playback) disconnect('');
    scene?.dispose();
    strip.bar.remove();
    win.clearInterval(pollTimer);
    lifetime.abort();
    resized.disconnect();
    doc.removeEventListener('visibilitychange', syncVisibility);
    win.removeEventListener('offline', leaveWindow);
    win.removeEventListener('pagehide', leaveWindow);
  }
  function bind(panel) {
    ownerPanel = panel;
    returnHash = win.location.hash;
    function leave() {
      if (disposed || detached || panel !== ownerPanel) return;
      if (!persistent || !ongoing()) return dispose();
      detached = true;
      ownerPanel = null;
      strip.bar.remove();
      scene?.dispose();
      scene = null;
      app.remove();
      syncVisibility();
    }
    panel.signal.addEventListener('abort', leave, {once:true});
    panel.own({dispose:leave});
  }
  if (persistent) {
    callSessions.set(win,{
      attach(panel) {
        if (disposed) return;
        bind(panel);
        detached = false;
        panel.root.append(app);
        if (!scene) scene = mountScene();
        if (playback?.speaking) scene.speaking(playback.audio, playback.wav);
        restore();
      },
      bar(panel) {
        if (!detached || disposed) return;
        stripHost = panel;
        panel.root.prepend(strip.bar);
        panel.signal.addEventListener('abort', () => {
          if (stripHost === panel && detached) { strip.bar.remove(); stripHost = null; }
        },{once:true});
      },
    });
    pollTimer = win.setInterval(poll,1500);
  } else ctx.interval(poll,1500);
  bind(ctx);
  draw();
  await poll();
} } } };
