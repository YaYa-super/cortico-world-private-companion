const CSS = `.fish-settings{--ink:#2c2a25;--muted:#8a8478;--accent:#427f77;--paper:#f4efe4;--line:#e7dfd0;--card:#fffdf8;--gold:#c89a4b;--teal-soft:#dcebe7;container-type:inline-size;color:var(--ink);font:14px/1.52 "Microsoft YaHei","PingFang SC",system-ui,sans-serif;background:var(--paper);border:1px solid var(--line);border-radius:18px;overflow:hidden}
.fs-row.fs-secret{background:#f6f9f4;flex-wrap:wrap}.fs-secret .fs-copy{flex:1 1 172px;overflow-wrap:anywhere}.fs-secret .fs-control{flex:1 1 190px;max-width:100%;flex-wrap:wrap}.fs-secret .fs-control input[type=password]{width:100%;background:var(--card)}
.fish-settings *{box-sizing:border-box}.fish-settings [hidden]{display:none!important}
.fs-head{display:flex;align-items:center;gap:13px;padding:20px 24px;color:#fffdf3;background:linear-gradient(110deg,#3a6b61,#427f77 72%,#5d8a7e);border-bottom:3px solid #c89a4b}
.fs-head img{width:48px;height:48px;border-radius:15px;object-fit:cover;background:#f3e7cc}.fs-head h2,.fs-body h3{margin:0;color:inherit;line-height:1.3}.fs-head h2{font-size:22px;font-weight:650;letter-spacing:.04em}.fs-search{margin-left:auto;width:min(38%,300px);border:1px solid #ffffff50;border-radius:9px;padding:9px 12px;background:#ffffff14;color:white;font:inherit}.fs-search::placeholder{color:#f1e8d6}
.fs-layout{display:grid;grid-template-columns:155px minmax(0,1fr)}.fs-nav{background:#faf5ea;padding:15px 10px;display:flex;flex-direction:column;gap:4px;border-right:1px solid var(--line)}.fs-nav button{display:flex;align-items:center;gap:10px;text-align:left;padding:8px 12px;border:1px solid transparent;border-radius:8px;color:#6e685c;background:transparent;font:inherit;cursor:pointer}.fs-nav button:hover{background:#f1e9db}.fs-nav button[aria-pressed=true]{background:#dcebe7;color:#2f625b;font-weight:700;border-color:#cfe0d8}.fs-nav i{width:7px;height:7px;border-radius:50%;background:var(--dot);flex:none}
.fs-body{min-width:0;padding:21px 23px;max-height:clamp(290px,58vh,610px);overflow:auto;overscroll-behavior:contain;scrollbar-gutter:stable}.fs-body h3{font-size:19px;margin-bottom:14px}.fs-body h4{font-size:13px;color:var(--muted);margin:14px 0 7px}
.fs-list{border:1px solid var(--line);background:var(--card);border-radius:12px;overflow:hidden}.fs-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:11px 14px}.fs-row+.fs-row{border-top:1px solid #efe7d7}.fs-row label{font-size:13px;font-weight:600;cursor:pointer;overflow-wrap:anywhere}.fs-row small{display:block;font-size:12px;color:var(--muted);margin-top:3px;line-height:1.55}.fs-copy{min-width:0}.fs-control{display:flex;align-items:center;gap:6px;flex-shrink:0;max-width:51%}
.fs-control :is(input:not([type=checkbox]),select,textarea){font:inherit;font-size:13px;color:var(--ink);padding:6px 8px;border-radius:7px;border:1px solid #d8cbb5;background:#faf5ea;width:175px;max-width:100%;min-width:0}.fs-control input[type=number]{width:78px}.fs-control input[type=time]{width:110px}.fs-control textarea{resize:vertical}.fish-settings button,.fish-settings summary{cursor:pointer}.fish-settings :focus-visible{outline:3px solid #c89a4b;outline-offset:2px}.fs-control input[type=checkbox]{appearance:none;width:39px;height:23px;border-radius:20px;border:1px solid #a89f90;background:#c9c2b4;cursor:pointer;margin:0;position:relative}
.fs-control :disabled{opacity:.58;cursor:not-allowed}
.fs-control input[type=checkbox]:before{content:"";position:absolute;top:2px;left:2px;width:17px;height:17px;border-radius:50%;background:white;box-shadow:0 1px 3px #203f3230}.fs-control input[type=checkbox]:checked{background:var(--accent);border-color:var(--accent)}.fs-control input[type=checkbox]:checked:before{left:18px}.fs-unit{color:var(--muted);white-space:nowrap;font-size:12px}
.fs-quick{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.fs-quick .fs-row{background:var(--card);border:1px solid var(--line);border-radius:11px;align-items:flex-start;padding:13px;min-height:78px}.fs-quick .fs-row label{font-size:14px}.fs-quick .fs-control{margin-top:1px}.fs-advanced{margin-top:13px}.fs-advanced>summary{font-weight:600;padding:8px 0;color:var(--accent)}.fs-foot{border-top:1px solid var(--line);padding:10px 20px;display:flex;align-items:center;gap:9px;background:#f8f2e7}.fs-note{flex:1;color:var(--muted);font-size:12px}.fs-note.bad{color:#903d31}.fs-btn{font:inherit;font-size:13px;color:var(--ink);border:1px solid #cdbfa7;border-radius:8px;background:var(--card);padding:6px 12px}.fs-btn.primary{background:var(--accent);border-color:var(--accent);color:white}.fs-btn:disabled{opacity:.55;cursor:default}
@container(max-width:760px){.fs-layout{grid-template-columns:1fr}.fs-nav{flex-direction:row;flex-wrap:wrap;padding:9px 12px;border-right:0;border-bottom:1px solid var(--line);gap:3px}.fs-nav button{padding:5px 9px;font-size:13px;gap:6px}.fs-nav i{width:5px;height:5px}.fs-head,.fs-body{padding:14px}.fs-quick{gap:7px}}
@container(max-width:490px){.fs-head{flex-wrap:wrap}.fs-search{margin:0;width:100%}.fs-quick{grid-template-columns:1fr}.fs-quick .fs-row{min-height:0}.fs-row{flex-wrap:wrap;padding:10px}.fs-row:has(input[type=checkbox]){flex-wrap:nowrap}.fs-control:has(:not(input[type=checkbox])){max-width:100%}.fs-foot{padding:10px}.fs-body h3{font-size:17px}}`;

const sections = [
  { id: 'quick', name: '常用', color: '#52866d', keys: 'idleActivitiesEnabled proactiveEnabled biliSelfWatchEnabled idleQzoneEnabled qqChannelEnabled biliChannelEnabled' },
  { id: 'life', name: '生活与联系', color: '#b28245', keys: 'displayName idleActivitiesEnabled proactiveEnabled proactiveDailyCap quietStart quietEnd', more: 'idleWritingEnabled styleNote agendaEnabled sleepStart sleepEnd energyDecayPerHour proactiveDecision proactiveClinginess idleGateMin weatherEnabled weatherCity holidayEnabled' },
  { id: 'memory', name: '记忆', color: '#8c789c', keys: 'memoryEnabled memoryCapture memoryRetentionDays journalInPrompt', more: 'memoryNotesInPrompt userModelInPrompt workingMemoryInPrompt emotionEchoEnabled musingEnabled musingIdleHours musingDailyCap mergeEnabled mergeSimilarity mindLogLevel gitmemWorkspace gitmemReadThrough' },
  { id: 'sharing', name: '表达与自拍', color: '#b67955', keys: 'expressionLearningEnabled companionOwnerQq codexImageEnabled selfieEnabled selfieShareEnabled', more: 'selfieReferencePath selfieOutfit selfieDailyLimit selfiePreviewEnabled selfieBaseUrl selfieModel selfieResponseFormat selfieSize' },
  { id: 'bili', name: 'B 站', color: '#b57487', keys: 'biliChannelEnabled biliSpeechTranscription biliAsr biliBurnedSubtitleOcr biliSelfWatchEnabled biliSelfWatchTopics biliSelfWatchEveryMinutes biliSelfWatchTextDailyLimit biliSelfWatchFramesDailyLimit', more: 'biliReplyEnabled biliInteractEnabled biliOwnerUid biliDailyComments biliSelfWatchFramesCount biliSelfWatchMinMinutes biliMaxVideoMinutes biliInboxPushEnabled biliInboxPollMinutes biliTogetherLookahead biliLookaheadSec biliCaptureIntervalSec biliObserveIntervalSec biliObserveCells biliBrowserPath biliCookieFile' },
  { id: 'qq', name: 'QQ', color: '#6388aa', keys: 'qqChannelEnabled idleQzoneEnabled qqTranscribeVoice qqAsr qqImageDirectory qqGroupListenEnabled qqGroupListenIds', more: 'qqGroupListenCooldownMinutes qqGroupListenDailyLimit qqGroupListenQuietHours' },
  { id: 'media', name: '感知与联网', color: '#6d9389', keys: 'screenEnabled webSearchEnabled preferLocalMediaVision mediaAutoCaptionEnabled', more: 'screenProbeAfterMinutes screenProbeSalience screenProbeIdleLimitSeconds webSearchModel webSearchMaxSearches webSearchMaxTokens mediaCaptionBaseUrl mediaCaptionModel mediaCaptionCommand' },
  { id: 'lab', name: '实验功能', color: '#877d70', keys: 'cognitionMode heartbeatEnabled', more: 'cognitionIntervalMin cognitionContactMode heartbeatMinIdleMinutes heartbeatChancePercent' },
];
const quickCopy = {
  idleActivitiesEnabled: ['闲时主动做事', '看视频、写手记、写作品，或歇一会儿'],
  idleWritingEnabled: ['闲时独立创作', '允许写作和考虑分享，关闭后书架仍保留'],
  proactiveEnabled: ['主动联系', '有想分享的事时来找你'],
  biliSelfWatchEnabled: ['自己看 B 站', '从新片和旧片里自己选'],
  idleQzoneEnabled: ['发 QQ 动态', '允许发好友可见的说说'],
  qqChannelEnabled: ['QQ 通道', '接入 QQ 消息和空间功能'],
  biliChannelEnabled: ['B 站通道', '接入视频、账号和互动功能'],
};
const labels = { off: '关闭', summary: '摘要', shadow: '只记录', act: '允许行动', hold: '只保留意图', send: '允许联系' };
const selfieApiFields = new Set(['selfieBaseUrl', 'selfieModel', 'selfieResponseFormat', 'selfieSize']);
const asrOptions = { deepseek: 'DeepSeek 官方', whisper: 'Whisper 本地', 'tiny-auto':'TinyASR · 自动识别',
  'tiny-zh':'TinyASR · 中文', 'tiny-ja':'TinyASR · 日语', 'tiny-en':'TinyASR · 英语' };
const fieldOptions = {
  qqAsr: asrOptions, biliAsr: asrOptions,
  selfieResponseFormat: { auto: '自动适配', b64_json: '指定 Base64', default: '接口默认' },
  selfieSize: { auto: '自动', '1024x1024': '方形 1024 × 1024', '1536x1024': '横图 1536 × 1024', '1024x1536': '竖图 1024 × 1536' },
};
const words = (s = '') => s.split(' ').filter(Boolean);
const timeKeys = new Set(['quietStart', 'quietEnd', 'sleepStart', 'sleepEnd']);
// 旧定时抽片参数仍保留在 config 里做兼容，但不再出现在设置页，避免误以为还在定时。
const hiddenKeys = new Set(['biliSelfWatchEveryMinutes']);

export default { panels: { settings: { async mount(ctx) {
  const doc = ctx.root.ownerDocument;
  const el = (tag, cls, text) => {
    const n = doc.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const button = (text, fn, cls = 'fs-btn') => {
    const b = el('button', cls, text);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  };
  const app = el('div', 'fish-settings');
  const style = el('style', '', CSS);
  const head = el('header', 'fs-head');
  const avatar = el('img');
  avatar.src = '/api/extensions/icon?name=cortico-world-private-companion';
  avatar.alt = '';
  avatar.addEventListener('error', () => { avatar.hidden = true; });
  const search = el('input', 'fs-search');
  search.type = 'search';
  search.placeholder = '搜索设置，如「投币」';
  search.setAttribute('aria-label', '搜索全部设置');
  head.append(avatar, el('h2', '', '配置'), search);
  const layout = el('div', 'fs-layout');
  const nav = el('nav', 'fs-nav');
  nav.setAttribute('aria-label', '设置分类');
  const body = el('section', 'fs-body');
  layout.append(nav, body);
  const foot = el('footer', 'fs-foot');
  const note = el('span', 'fs-note');
  note.setAttribute('role', 'status');
  const draft = new Map();
  let fields = new Map(), busy = false;
  let current = sections[0];
  let autoSaveTimer = 0;
  let syncSelfieKey, keyWrite;
  const navButtons = new Map();
  const undo = button('撤销修改', () => { draft.clear(); render(); status(); });
  const save = button('保存修改', () => persist(), 'fs-btn primary');
  foot.append(note, undo, save);
  app.append(style, head, layout, foot);
  ctx.root.append(app);
  for (const section of sections) {
    const b = button('', () => { current = section; search.value = ''; render(); }, '');
    const dot = el('i');
    dot.style.setProperty('--dot', section.color);
    b.append(dot, doc.createTextNode(section.name));
    nav.append(b); navButtons.set(section.id, b);
  }
  function status(message, failed = false) {
    note.textContent = message ?? (draft.has('qqImageDirectory') ? '请核对图片授权目录后点击「保存修改」' : draft.has('qqGroupListenIds') ? '请核对群号后点击「保存修改」'
      : draft.size ? draft.size + ' 项待保存' : '当前设置已同步');
    note.classList.toggle('bad', failed);
    save.disabled = busy || !draft.size;
    undo.hidden = !draft.size;
    undo.disabled = busy;
  }
  function validate(field, value) {
    const s = field.schema;
    if (s.type === 'integer' || s.type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '请输入有效数字';
      if (s.type === 'integer' && !Number.isInteger(value)) return '请输入整数';
      if (s.minimum != null && value < s.minimum) return '最小值为 ' + s.minimum;
      if (s.maximum != null && value > s.maximum) return '最大值为 ' + s.maximum;
      const step = s.multipleOf || s.step;
      if (step && Math.abs(value / step - Math.round(value / step)) > 1e-7) return '步长为 ' + step;
    }
    if (s.pattern && !new RegExp(s.pattern).test(value.trim())) return s['x-error'] || '格式不正确';
    if (timeKeys.has(field.key) && !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return '请输入有效时间';
    return '';
  }
  const useCodex = () => draft.get('codexImageEnabled') ?? fields.get('codexImageEnabled')?.value;
  function row(field, quick) {
    const { key, schema: s } = field;
    const value = draft.has(key) ? draft.get(key) : field.value;
    const r = el('div', 'fs-row');
    const copy = el('div', 'fs-copy'), control = el('div', 'fs-control');
    const [name, hint] = quick && quickCopy[key] ? quickCopy[key] : [s.title, s.description];
    const label = el('label', '', name);
    label.htmlFor = 'fs-' + key;
    const hintNode = el('small', '', hint);
    hintNode.id = label.htmlFor + '-help';
    copy.append(label);
    if (hint) copy.append(hintNode);
    let input;
    if (s.enum) {
      input = el('select');
      for (const v of new Set([...s.enum, value])) {
        if (v == null) continue;
        const option = el('option', '', fieldOptions[key]?.[v] || labels[v] || v);
        option.value = v; input.append(option);
      }
      input.value = value;
    } else if (s.type === 'boolean') {
      input = el('input');
      input.type = 'checkbox'; input.setAttribute('role', 'switch'); input.checked = value === true;
    } else {
      input = el(key === 'styleNote' || key === 'qqGroupListenIds' ? 'textarea' : 'input');
      const numeric = s.type === 'number' || s.type === 'integer';
      if (input.tagName === 'INPUT') input.type = numeric ? 'number' : timeKeys.has(key) ? 'time' : 'text';
      if (numeric) {
        if (s.minimum != null) input.min = s.minimum;
        if (s.maximum != null) input.max = s.maximum;
        input.step = s.multipleOf || s.step || (s.type === 'integer' ? 1 : 'any');
      }
      if (s['x-placeholder']) input.placeholder = s['x-placeholder'];
      input.value = value ?? '';
    }
    input.id = label.htmlFor;
    if (selfieApiFields.has(key)) input.disabled = !!useCodex();
    if (hint) input.setAttribute('aria-describedby', hintNode.id);
    const change = () => {
      const v = input.type === 'checkbox' ? input.checked : input.type === 'number' && input.value !== '' ? input.valueAsNumber : input.value;
      if (Object.is(v, field.value)) draft.delete(key); else draft.set(key, v);
      if (key === 'codexImageEnabled') {
        for (const field of selfieApiFields) {
          const target = body.querySelector('#fs-' + field);
          if (target) target.disabled = v;
        }
      }
      if (key === 'selfieBaseUrl' || key === 'codexImageEnabled') syncSelfieKey?.(false);
      const error = validate(field, v);
      input.setAttribute('aria-invalid', String(Boolean(error)));
      status(error ? name + ' · ' + error : undefined, Boolean(error));
      window.clearTimeout(autoSaveTimer);
      if (!error) autoSaveTimer = window.setTimeout(() => { if (draft.size && !busy) void persist(true); }, 700);
    };
    input.addEventListener(input.type === 'checkbox' || s.enum ? 'change' : 'input', change);
    control.append(input);
    if (s['x-suffix']) control.append(el('span', 'fs-unit', s['x-suffix']));
    if (s['x-path']) control.append(button('浏览', async () => {
      try {
        const selected = await ctx.pickPath({ ...s['x-path'], title: name, currentPath: input.value || undefined });
        if (selected && !ctx.signal.aborted) { input.value = selected; change(); }
      } catch (e) { status(String(e.message || e), true); }
    }));
    r.append(copy, control);
    return r;
  }
  // 密钥只在用户点击保存时单独提交，不进入 fields、draft 和普通设置的自动保存流程。
  function selfieKeyRow() {
    const wrap = el('div', 'fs-row fs-secret');
    const copy = el('div', 'fs-copy'), controls = el('div', 'fs-control');
    const label = el('label', '', '生图服务密钥');
    const hint = el('small');
    hint.id = 'fs-key-status';
    hint.setAttribute('role', 'status');
    const input = el('input');
    input.id = label.htmlFor = 'fs-selfieKey';
    input.type = 'password';
    input.autocomplete = 'new-password';
    input.placeholder = '输入新密钥';
    input.setAttribute('aria-describedby', hint.id);
    const submit = button('保存密钥', () => apply(false), 'fs-btn primary');
    const clear = button('清除密钥', () => apply(true));
    copy.append(label, hint, el('small', '', '仅点击「保存密钥」才会保存，切换分类会清空输入。'));
    controls.append(input, submit, clear);
    wrap.append(copy, controls);
    let revision = 0, configured = false, loading = false, message = '';
    const baseUrl = () => fields.get('selfieBaseUrl').value || '';
    function draw() {
      if (useCodex()) {
        input.value = '';
        input.disabled = submit.disabled = clear.disabled = true;
        hint.textContent = '使用本机 Codex 登录，接口地址、密钥、模型、返回格式和尺寸暂不生效。';
        return;
      }
      const changed = draft.has('selfieBaseUrl');
      if (changed) input.value = '';
      hint.textContent = changed ? '请先保存新地址，再为此地址重新设置密钥。'
        : message || (configured ? '当前地址已配置密钥。' : baseUrl() ? '当前地址未配置密钥。' : '请先填写并保存生图服务地址。');
      input.disabled = changed || loading || !baseUrl().trim();
      submit.disabled = input.disabled || !input.value.trim();
      clear.disabled = changed || loading || !configured;
    }
    async function request(payload, switched = false) {
      const version = ++revision;
      loading = true;
      input.value = '';
      message = payload ? '正在更新密钥…' : '正在读取密钥状态…';
      draw();
      try {
        if (keyWrite) await keyWrite.catch(() => {});
        if (ctx.signal.aborted || version !== revision) return;
        const result = payload ? await (keyWrite = ctx.invoke('selfieKey', [payload])) : await ctx.invoke('selfieKey');
        if (version !== revision) return;
        configured = result.configured;
        message = switched && !configured && baseUrl() ? '服务地址已变更，请为此地址重新设置密钥。' : '';
      } catch {
        // 不直接显示可能带请求参数的错误文本。
        if (version === revision) message = payload ? '密钥未更新，请检查已保存的服务地址后重试。' : '读取密钥状态失败，请重新打开本页。';
      } finally {
        if (payload) keyWrite = null;
        if (version === revision) { loading = false; draw(); }
      }
    }
    function apply(remove) {
      if (busy || loading || keyWrite || draft.has('selfieBaseUrl') || (remove ? clear : submit).disabled) return;
      void request(remove ? { clear: true } : { key: input.value.trim(), baseUrl: baseUrl() });
    }
    input.addEventListener('input', draw);
    syncSelfieKey = saved => saved ? request(undefined, true) : draw();
    void request();
    return wrap;
  }
  function tinyInstaller() {
    const wrap = el('div', 'fs-row');
    const copy = el('div','fs-copy'), status = el('small');
    status.setAttribute('role','status');
    copy.append(el('strong','','TinyASR 三语包'), status);
    const install = button('下载', () => update(true));
    wrap.append(copy,install);
    async function update(start = false) {
      install.disabled = true;
      try {
        const state = await ctx.invoke('tinyAsr',start ? ['install'] : []);
        if (ctx.signal.aborted || !wrap.isConnected) return;
        status.textContent = state.downloading ? '下载和校验中 · ' + state.progress + '/6'
          : state.error || (state.ready ? '已安装 · QQ、B 站和视频通话共用'
            : '中、日、英约 111 MiB，从 GitHub 下载。音频仅在本机转写。');
        install.textContent = state.downloading ? '下载中' : state.ready ? '重新校验' : '下载';
        install.disabled = state.downloading;
        if (state.downloading) window.setTimeout(() => {
          if (!ctx.signal.aborted && wrap.isConnected) void update();
        },1200);
      } catch { status.textContent = '读取状态失败，请重新打开配置。'; install.disabled = false; }
    }
    void update();
    return wrap;
  }
  function list(keys, quick = false) {
    const wrap = el('div', quick ? 'fs-quick' : 'fs-list');
    for (const key of keys) if (fields.has(key)) {
      wrap.append(row(fields.get(key), quick));
      if (key === 'selfieBaseUrl') wrap.append(selfieKeyRow());
      if (key === 'qqAsr' || key === 'biliAsr') wrap.append(tinyInstaller());
    }
    return wrap;
  }
  function render() {
    syncSelfieKey = null;
    const q = search.value.trim().toLowerCase();
    for (const [id, b] of navButtons) b.setAttribute('aria-pressed', String(!q && current.id === id));
    body.scrollTop = 0;
    body.replaceChildren(el('h3', '', q ? '搜索结果' : current.name === '常用' ? '常用开关' : current.name));
    if (q) {
      let hits = 0;
      for (const section of sections.slice(1)) {
        const keys = categoryKeys(section).filter((k) => {
          const f = fields.get(k);
          const extra = k === 'selfieBaseUrl' ? '生图服务密钥 自拍密钥 API Key selfieKey' : '';
          return f && [section.name, k, f.schema.title, f.schema.description, extra, ...Object.values(fieldOptions[k] || {}), ...(quickCopy[k] || [])].join(' ').toLowerCase().includes(q);
        });
        if (keys.length) { hits += keys.length; body.append(el('h4', '', section.name), list(keys)); }
      }
      if (!hits) body.append(el('p', 'fs-note', '没有找到「' + search.value.trim() + '」相关的设置。'));
      return;
    }
    body.append(list(words(current.keys), current.id === 'quick'));
    const more = categoryKeys(current).filter((key) => !words(current.keys).includes(key));
    if (more.length && current.id === 'qq') {
      const details = el('details', 'fs-advanced');
      details.append(el('summary', '', '旁听频率与静默时段'), list(more));
      body.append(details);
    } else if (more.length) {
      body.append(el('h4', '', current.id === 'sharing' ? '生图服务' : '更多设置'), list(more));
    }
  }
  function categoryKeys(section) {
    const keys = [...words(section.keys), ...words(section.more)];
    if (section.id === 'lab') {
      const assigned = new Set(sections.flatMap((s) => [...words(s.keys), ...words(s.more)]));
      for (const key of fields.keys()) if (!assigned.has(key)) keys.push(key);
    }
    return keys.filter((k) => fields.has(k));
  }
  async function persist(auto = false) {
    // 输入到一半的群号也可能属于真实群，需等用户核对完整列表后再生效。
    if (busy || !draft.size || (auto && (draft.has('qqGroupListenIds') || draft.has('qqImageDirectory')))) return;
    const changes = new Map();
    for (const [k, value] of draft) {
      const f = fields.get(k), problem = validate(f, value);
      if (problem) {
        search.value = k; render(); body.querySelector('input, textarea, select')?.focus();
        status(f.schema.title + ' · ' + problem, true); return;
      }
      if (!changes.has(f.group)) changes.set(f.group, {});
      changes.get(f.group)[f.path] = value;
    }
    const payload = [...changes].map(([group, values]) => ({ group, values }));
    busy = true; app.inert = true; status(auto ? '自动保存中…' : '正在保存…');
    let needsRestart = false;
    try {
      await ctx.invoke('save', [payload]);
      for (const values of changes.values()) {
        for (const path of Object.keys(values)) {
          const k = path.split('.').pop();
          fields.get(k).value = values[path]; draft.delete(k);
          if (k === 'selfieBaseUrl') syncSelfieKey?.(true);
          if (['biliCookieFile','biliBrowserPath','biliOwnerUid'].includes(k)) needsRestart = true;
        }
      }
      status(needsRestart ? '已保存，重启扩展后应用账号或浏览器设置' : '修改已保存');
      await ctx.refresh();
    } catch (e) { status((draft.size ? '还有 ' + draft.size + ' 项未保存 · ' : '设置已保存，刷新失败 · ') + (e.message || e), true); }
    finally { busy = false; app.inert = false; save.disabled = !draft.size; undo.disabled = false; }
  }
  ctx.guardLeave(() => draft.size ? '还有未保存的设置，确定离开吗？' : null);
  search.addEventListener('input', render);
  async function load() {
    status('正在读取设置…');
    try {
      const data = await ctx.invoke('fields');
      if (ctx.signal.aborted) return;
      fields = new Map(data.filter((f) => !hiddenKeys.has(f.key)).map((f) => [f.key, f]));
      render(); status();
    } catch (e) {
      if (!ctx.signal.aborted) { status('读取失败 · ' + (e.message || e), true); body.replaceChildren(button('重新读取', load)); }
    }
  }
  await load();
} } } };
