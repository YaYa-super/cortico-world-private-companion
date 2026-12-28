// Coo 只在当前面板挂载期间保留 ctx.invoke。通话使用同一窗口内自己的生命周期，
// 固定调用本扩展的通话 RPC，防止切页时录音、等待回复或正在合成的分句被撤销。
const callSessions = new WeakMap();
function callBridge(ctx, win, signal) {
  if (ctx.panelId !== 'call' || !ctx.pageId || !/^https?:$/.test(win.location.protocol)) return ctx;
  const base = '/api/webui/providers/' + encodeURIComponent(ctx.pageId) + '/panels/call/';
  return {
    pageId:ctx.pageId, memo:ctx.memo, signal,
    async invoke(method, args) {
      if (!['call','petModel','petLook','speechKey'].includes(method)) throw Error('无效的通话请求');
      const leaving = method === 'call' && args[0]?.action === 'hangup';
      const res = await win.fetch(base + method, {
        method:'POST', mode:'same-origin', cache:'no-store', redirect:'error',
        headers:{'Content-Type':'application/json'}, body:JSON.stringify({args}),
        ...(leaving ? {keepalive:true} : {signal}),
      });
      if (!res.ok) throw Error('通话请求失败');
      return res.status === 204 ? null : res.json();
    },
  };
}

// 只在扩展自己的面板根节点显示通话条，不修改宿主或其他插件的 UI。
function withCallBar(panels) {
  return Object.fromEntries(Object.entries(panels).map(([id,panel]) => {
    if (id === 'call') return [id,panel];
    return [id, { ...panel, async mount(ctx) {
      const mounted = panel.mount(ctx);
      const call = callSessions.get(ctx.root.ownerDocument?.defaultView);
      if (call && !ctx.signal.aborted) call.bar(ctx);
      return mounted;
    } }];
  }));
}

function callStrip(doc, restore, mute, end) {
  const bar=doc.createElement('div');
  bar.className='fcall-mini';
  const style=doc.createElement('style');
  style.textContent=`
    .fcall-mini {position:sticky;top:6px;z-index:20;margin:4px 0 12px;display:flex;align-items:center;
      flex-wrap:wrap;gap:7px;padding:10px 12px;background:#172d42;color:#f3fbff;border-radius:17px;
      box-shadow:0 5px 18px #16233626;font:13px/1.45 system-ui,sans-serif}
    .fcall-mini span{flex:1 1 150px;overflow-wrap:anywhere}
    .fcall-mini span:before{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;
      background:#91e7c9;margin-right:8px;box-shadow:0 0 0 3px #91e7c91a}
    .fcall-mini button{margin:0;border:0;padding:7px 12px;cursor:pointer;font:inherit;line-height:1.3;
      color:white;background:#ffffff20;border-radius:16px}
    .fcall-mini button:hover{filter:brightness(1.18)}
    .fcall-mini button:last-child{background:#bb414b}
    .fcall-mini button[hidden]{display:none}
  `;
  const main=doc.createElement('span');
  bar.append(style,main);
  function button(text, action) {
    const b=doc.createElement('button');
    b.type='button';
    b.textContent=text;
    b.onclick=action;
    bar.append(b);
    return b;
  }
  button('返回通话',restore);
  const silent=button('静音',mute);
  button('挂断',end);
  return {bar, update(status,mic) {
    main.textContent=status;
    silent.hidden=!mic;
  }};
}
