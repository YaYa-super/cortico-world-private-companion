// 仅记住本机面板选择。密钥只随用户主动保存提交给通话服务。
function mountCallTranscription({ ctx, el, win, privacy, onChange }) {
  const secure = win.location.protocol === 'https:' || ['localhost','127.0.0.1'].includes(win.location.hostname);
  const root = el('details', 'fcall-asr');
  root.hidden = true;
  const summary = el('summary');
  const selected = el('span'), status = el('span', 'fcall-asr-status');
  status.setAttribute('role', 'status');
  summary.append(el('strong', '', '通话设置'), selected, status);
  const box = el('div', 'fcall-asr-box');
  const choices = el('div', 'fcall-asr-choices');
  choices.setAttribute('role', 'group');
  choices.setAttribute('aria-label', '转写方式');
  const local = el('button', '', '本地'), official = el('button', '', 'DeepSeek 官方');
  const tiny = el('button', '', 'TinyASR');
  const language = el('select');
  language.setAttribute('aria-label','TinyASR 转写语言');
  const languages = {'tiny-auto':'自动识别中日英','tiny-zh':'中文','tiny-ja':'日语','tiny-en':'英语'};
  for (const [value,label] of Object.entries(languages)) {
    const option = el('option','',label);
    option.value = value;
    language.append(option);
  }
  choices.append(local, tiny, official);
  const sources = el('div', 'fcall-asr-choices fcall-light-sources');
  sources.setAttribute('role','group');
  sources.setAttribute('aria-label','轻度回复来源');
  const host = el('button', '', '当前模型'), direct = el('button', '', 'DeepSeek 直连');
  const sourceHelp = el('div');
  sources.append(host,direct);
  const help = el('div'), lock = el('div', 'fcall-asr-warn'), keyInfo = el('div');
  const credentials = el('div', 'fcall-asr-key');
  const field = el('input');
  field.type = 'password';
  field.autocomplete = 'new-password';
  field.spellcheck = false;
  field.setAttribute('aria-label', 'DeepSeek 通话专用 API Key');
  const save = el('button', 'yes', '验证并保存'), check = el('button', '', '验证已存密钥');
  for (const button of [local, official, host, direct, save, check]) button.type = 'button';
  credentials.append(field, save, check);
  const notice = el('div', 'fcall-asr-warn');
  notice.setAttribute('role', 'status');
  box.append(el('strong','','语音转写'),choices,language,help,el('strong','','轻度回复'),sources,sourceHelp,
    lock,keyInfo,credentials,notice);
  root.append(summary, box, el('style', '', `
.fcall-asr{margin:0 14px 12px;background:#112538;border-radius:15px;color:var(--fog);font-size:12px;overflow-wrap:anywhere}
.fcall-asr summary{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;cursor:pointer;list-style:none;padding:10px 14px;border-radius:15px}
.fcall-asr summary::-webkit-details-marker{display:none}
.fcall-asr summary:after{content:"";width:6px;height:6px;border:solid currentColor;border-width:0 1.5px 1.5px 0;transform:translateY(-2px) rotate(45deg)}
.fcall-asr[open] summary:after{transform:translateY(2px) rotate(225deg)}
.fcall-asr strong{font-size:13px;color:#f3f9fb}
.fcall-asr-status{margin-left:auto;color:var(--mint)}
.fcall-asr-status[data-ready=false],.fcall-asr-warn{color:#ffdb98}
.fcall-asr-box{padding:0 14px 12px;display:grid;grid-template-columns:minmax(0,1fr);gap:7px}
.fcall-asr-box div:empty{display:none}
.fcall-asr-box strong:not(:first-child){border-top:1px solid #ffffff18;padding-top:10px;margin-top:4px}
.fcall-asr-choices,.fcall-asr-key{display:flex;flex-wrap:wrap;align-items:center;gap:7px}
.fcall-asr select{border:1px solid #ffffff36;border-radius:10px;color:#ecf8ff;background:#22394d;padding:7px;font-size:13px}
.fcall-asr button,.fcall-asr input{font-size:12px;padding:7px 12px}
.fcall-asr button[aria-pressed=true]{border-color:var(--mint);background:#8de1cc22;color:var(--mint)}
.fcall-asr input{flex:1 1 126px}
@container(max-width:365px){.fcall-asr{margin-inline:9px}.fcall-asr summary{gap:6px;padding-inline:10px}.fcall-asr-box{padding-inline:10px}}
`));
  privacy.before(root);

  let choice = 'local', source = 'host', room, locked = false, saving = false, rendered;
  try {
    const saved = ctx.memo?.get('call-asr','local');
    if (saved === 'deepseek' || Object.hasOwn(languages,saved)) choice = saved;
  } catch { /* 默认本地 */ }
  try { if (ctx.memo?.get('call-light-source','host') === 'deepseek') source = 'deepseek'; } catch { /* 默认当前模型 */ }
  const mode = () => room?.officialAsr ? choice : 'local';
  const lightSource = () => room?.officialAsr ? source : 'host';
  const usesKey = () => mode()==='deepseek' || lightSource()==='deepseek';
  const ready = state => Object.hasOwn(languages,choice) ? state?.tinyReady === true : choice === 'deepseek' && state?.officialAsr
    ? state.officialAsr.ready === true : state?.asr === true;
  const reasons = {
    auth: ['密钥无效', 'DeepSeek 认证失败（401），请填写开放平台的完整 API Key，或切换到本地转写。'],
    permission: ['权限不足', 'DeepSeek 拒绝了请求（403），请检查权限或切换到本地转写。'],
    balance: ['余额不足', 'DeepSeek 余额不足（402），充值后可以重新验证，或切换到本地转写。'],
    network: ['验证未完成', '暂时无法验证密钥，请检查网络后重试。'],
    changed: ['配置已更改', '转写设置已经更改，请重新确认。'],
  };
  const problem = () => mode()==='deepseek' ? reasons[room?.officialAsr?.reason]?.[1] : '';
  function clear() {
    field.value = '';
    save.disabled = true;
    check.disabled = field.disabled;
    notice.textContent = '';
  }
  function hide() {
    root.open = false;
    clear();
  }
  function draw() {
    const info = room?.officialAsr;
    if (!info) {
      if (!root.hidden) { root.hidden = true; hide(); }
      rendered = undefined;
      return;
    }
    const online = choice === 'deepseek';
    const offline = Object.hasOwn(languages,choice);
    const useDirect = lightSource()==='deepseek';
    const canUse = ready(room);
    // 通话轮询和音频状态更新很频繁，避免反复写入同一份 DOM 和屏幕阅读器状态。
    const activeDirect=room.lightSource==='deepseek';
    const signature = [choice,room.tinyReady, useDirect, activeDirect, room.status, canUse, info.configured, info.dedicated, info.verified, info.reason, locked, saving].join('/');
    if (signature === rendered) return;
    rendered = signature;
    root.hidden = false;
    selected.textContent = (online ? 'DeepSeek 转写' : offline ? 'TinyASR · ' + languages[choice] : '本地转写') + (useDirect
      ? (room.status==='connected' && !activeDirect ? ' · 直连未开启' : ' · 自动轻度') : '');
    status.dataset.ready = String(canUse && (!online || !!info.verified));
    status.textContent = !online ? (canUse ? '可用' : '不可用') : saving ? '验证中…'
      : !info.configured ? '待填密钥' : !canUse ? reasons[info.reason]?.[0] || '不可用'
      : info.verified ? '密钥已验证' : '待验证';
    local.setAttribute('aria-pressed', String(choice==='local'));
    tiny.hidden = room.tinyReady === undefined;
    tiny.setAttribute('aria-pressed', String(offline));
    language.hidden = !offline;
    if (offline) language.value = choice;
    official.setAttribute('aria-pressed', String(online));
    language.disabled = tiny.disabled = local.disabled = official.disabled = locked || saving;
    help.textContent = offline
      ? (canUse ? '本机转写，不上传音频。自动识别每句话的主语言，短句可手动指定。'
        : '请在「配置 → QQ」或「配置 → B 站」下载 TinyASR 三语包，并确认 FFmpeg 可用。')
      : online
      ? '每段语音会发送给 DeepSeek 官方转写，按音频时长收费。' + (problem() ||
        (info.configured && !canUse ? '请检查本机 FFmpeg 是否可用。' : '验证密钥不发送录音。'))
      : '录音在本机转写，不上传音频。' + (canUse ? '' : '请先安装本地转写模型和 FFmpeg，或选择官方转写。');
    host.setAttribute('aria-pressed', String(!useDirect));
    direct.setAttribute('aria-pressed', String(useDirect));
    host.disabled = direct.disabled = locked || saving;
    sourceHelp.textContent = useDirect
      ? '接通后自动使用轻度思考，切回「当前模型」即可关闭直连。角色设定、最近 8 条字幕、本句和当次附图会发给 DeepSeek Flash，另按模型用量收费。'
      : '接通后可手动开启「轻度思考」。选「DeepSeek 直连」会复用转写密钥，接通后自动启用轻度思考，另按模型用量收费。';
    lock.textContent = locked ? '请先静音并等当前操作完成。' : '';
    keyInfo.hidden = !usesKey();
    keyInfo.textContent = (info.dedicated ? '已保存通话专用密钥。' : info.configured
      ? '当前使用本扩展的通用密钥。' : '请填写 DeepSeek API Key。')
      + (secure ? '新密钥仅用于通话，不影响 QQ。' : '请从本机或 HTTPS 页面设置密钥。');
    credentials.hidden = !usesKey() || !secure;
    field.placeholder = info.dedicated ? '输入新密钥以替换' : '通话专用 API Key';
    field.disabled = credentials.hidden || locked || saving || activeDirect;
    save.disabled = field.disabled || !field.value.trim();
    check.hidden = !info.configured || !!info.verified;
    check.disabled = field.disabled || !!field.value.trim();
  }
  function select(value) {
    if (root.hidden || locked || saving || choice === value) return;
    clear();
    choice = value;
    try { ctx.memo?.set('call-asr', choice); } catch { notice.textContent = '偏好未保存，仅本次生效。'; }
    draw();
    onChange();
  }
  local.onclick = () => select('local');
  tiny.onclick = () => select(language.value || 'tiny-auto');
  language.onchange = () => select(language.value);
  official.onclick = () => select('deepseek');
  function chooseSource(value) {
    if (root.hidden || locked || saving || source===value) return;
    clear();
    source=value;
    try { ctx.memo?.set('call-light-source', value); } catch { notice.textContent='偏好仅本次生效。'; }
    onChange();
  }
  host.onclick=()=>chooseSource('host');
  direct.onclick=()=>chooseSource('deepseek');
  root.ontoggle = () => { if (!root.open) clear(); };
  field.oninput = () => {
    notice.textContent = '';
    save.disabled = field.disabled || !field.value.trim();
    check.disabled = field.disabled || !!field.value.trim();
  };
  field.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      save.click();
    }
  };
  async function verify(current) {
    if (saving) return false;
    saving = true;
    const key = field.value.trim();
    clear();
    onChange();
    try {
      const result = await ctx.invoke('speechKey', [current ? {check:true} : {key}]);
      if (ctx.signal?.aborted) return false;
      if (result?.error) {
        const reason = result.error;
        if (current && ['auth','permission','balance'].includes(reason)) {
          onChange({...room.officialAsr,ready:false,verified:false,reason});
        }
        if (root.open) notice.textContent = (current ? '' : '新密钥未保存。') +
          (reasons[reason]?.[1] || '请稍后重试。');
        return false;
      }
      if (!result?.verified || !result.configured || (!current && !result.dedicated)) throw Error();
      if (root.open) notice.textContent = current ? '密钥已验证。' : '通话专用密钥已验证并保存。';
      onChange(result);
      return result.ready === true;
    } catch {
      // 服务端异常可能含请求内容，不能直接显示。
      if (root.open) notice.textContent = current ? '验证未完成，请重试。' : '密钥未保存，请检查后重试。';
      return false;
    } finally {
      saving = false;
      if (!ctx.signal?.aborted) onChange();
    }
  }
  save.onclick = () => {
    if (!root.hidden && root.open && secure && !field.disabled && usesKey() && field.value.trim()) void verify(false);
  };
  check.onclick = () => {
    if (!root.hidden && root.open && secure && !field.disabled && usesKey() && !field.value.trim()) void verify(true);
  };
  ctx.signal?.addEventListener('abort', hide, { once:true });
  return {
    mode, ready, hide, problem, lightSource, checking:()=>saving,
    verifyCurrent:()=>verify(true),
    show() { if (!root.hidden) root.open = true; },
    update(next, busy) {
      room = next;
      locked = !!busy;
      if (locked && field.value) clear();
      draw();
    },
  };
}
