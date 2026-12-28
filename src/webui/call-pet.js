// 复用 Coo 的形象沙箱。只读已保存的装扮，单独驱动画面，不控制桌面上的那一只。
const callPets = {
  whale: { factory: 'createWhaleBody', name: '大肥鱼' },
  kitten: { factory: 'createKittenBody', name: '哈基米' },
  coo: { factory: 'createCooBody', name: 'Coo' },
};

async function readCallPet(win, signal) {
  if (!['127.0.0.1','localhost'].includes(win.location.hostname)) return null;
  const response = await win.fetch('/api/webui/providers/world:desktop-pet/panels/pet/state', {
    method: 'POST', redirect: 'error', mode: 'same-origin', cache: 'no-store', signal,
    headers: { 'Content-Type':'application/json' }, body: '{"args":[]}',
  });
  if (!response.ok) return null;
  const { url, skin } = await response.json();
  const port = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/pet$/.exec(url)?.[1];
  if (!port || Number(port)<1024 || Number(port)>65535 || !skin || typeof skin!=='object' || Array.isArray(skin)) return null;
  const id = skin.figure ?? 'coo';
  if (typeof id!=='string' || !Object.hasOwn(callPets,id)) return null;
  return { id, skin, origin: 'http://127.0.0.1:' + port };
}

async function openCallPet({ctx, stage, win, doc, mouth, signal:loading, onDress}, {id, skin, origin}) {
  const { factory, name } = callPets[id];
  const { model } = await ctx.invoke('petModel', [id]);
  loading.throwIfAborted();
  const base = origin + '/web/' + id + '/';
  const frame = doc.createElement('iframe');
  frame.className = 'fcall-pet';
  frame.tabIndex = -1;
  frame.setAttribute('aria-hidden','true');
  frame.setAttribute('sandbox','allow-scripts');
  frame.setAttribute('allow',"camera 'none'; microphone 'none'; display-capture 'none'");
  // 普通屏按默认半身构图的分辨率绘制，避免放大低分辨率画布。高分屏复用原像素密度。
  const ratio = win.devicePixelRatio >= 1.4 ? 1 : 1.4;
  frame.style.width = frame.style.height = ratio*100+'%';
  frame.style.top = frame.style.left = (1-ratio)*50+'%';
  frame.style.visibility = 'hidden';
  frame.src = origin + '/figure-frame?pack=' + id;

  // 沙箱是 opaque origin。仅传绘制参数、装扮、口型与原生动作，不传音视频或聊天。
  const post = message => frame.contentWindow?.postMessage(message, '*');
  let phase = 'load', waiting = false, elapsed = 0, x, y, words;
  let look = JSON.stringify(skin), seq = 0, pending, applied = 0, drawing = 0;
  function bounds() {
    const W = Math.max(1,frame.clientWidth), H = Math.max(1,frame.clientHeight);
    const side = Math.min(H, W*1.2) * (id==='coo' ? .75 : .91);
    return { W, H, S:side/256, floorY:(H+side)/2-H*.05 };
  }
  let accept, fail;
  const ready = new Promise((resolve,reject) => { accept=resolve; fail=reject; });
  function abort() { fail(Error('桌宠载入超时，请确认桌宠正在运行。')); }
  function receive(event) {
    if (event.source!==frame.contentWindow || event.origin!=='null') return;
    const msg = event.data;
    if (msg?.t==='loaded' && phase==='load') {
      phase = 'init';
      const size=bounds();
      post({ t:'init', base, entry:base+'figure.js', export:factory, model, scheme:skin.scheme,
        start:{x:size.W/2,facing:1,skin}, bounds:size, theme:'light', language:'zh' });
    } else if (msg?.t==='ready' && phase==='init') {
      phase = 'draw';
      if (Array.isArray(msg.words)) words = new Set(msg.words);
      post({ t:'set', state:{roam:'off',motion:win.matchMedia('(prefers-reduced-motion: reduce)').matches?'low':'system'} });
      post({ t:'draw', dt:1/30 });
    } else if (msg?.t==='settled' && phase==='draw') {
      post({ t:'draw', dt:1/30 });
    } else if (msg?.t==='drawn' && !msg.loading && phase==='draw') {
      phase = 'active';
      accept();
    } else if (msg?.t==='scheme' && msg.seq===seq && pending) {
      applied = seq;
    } else if (msg?.t==='frame') {
      waiting = false;
      // 贴图切换是异步的。只在新装扮真正画出一帧后更新角色认知。
      if (pending && drawing===seq && phase==='active') {
        const shown = pending;
        pending = null;
        onDress(shown);
      }
    } else if (msg?.t==='error') {
      phase = 'failed';
      fail(Error('桌宠未能加载，请检查本机版本或改用默认头像。'));
    }
  }
  const view = {
    attend(state, reduced) {
      post({ t:'set', state:{listening:state==='listening', thinking:state==='thinking', thoughtShown:reduced} });
    },
    word(word) {
      if (!words || words.has(word)) post({ t:'do', word });
    },
    dress(next) {
      if (next.id !== id || next.origin !== origin || phase !== 'active') return false;
      const value = JSON.stringify(next.skin);
      if (value !== look) {
        // 上一次换装还在异步载入时，重建到最新一套，避免旧贴图在之后覆盖新装扮。
        if (pending) return false;
        pending = next;
        seq++;
        // 与桌宠窗口一致，Coo 读取整份配饰，大肥鱼和哈基米还要切换配色及服装贴图。
        post({ t:'set', state:{skin:next.skin} });
        if (id === 'coo') applied = seq;
        else post({ t:'scheme', id:next.skin.scheme,
          fade:win.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : .45, seq });
        look = value;
      } else if (!pending) onDress(next);
      return true;
    },
    advance(dt) {
      if (phase==='failed') throw Error('桌宠绘制失败');
      elapsed+=dt;
      if (waiting) {
        if (elapsed>4) throw Error('桌宠绘制超时');
        return;
      }
      if (mouth()>.08) post({ t:'talk' });
      drawing = applied;
      post({ t:'tick', dt:Math.min(.1,elapsed), draw:true });
      elapsed=0;
      waiting=true;
    },
    position(crop) {
      const size=bounds();
      if (x!==size.W || y!==size.H) {
        x=size.W; y=size.H;
        post({ t:'set',state:{bounds:size} });
        post({ t:'place',x:x/2,facing:1 });
      }
      const zoom=crop.zoom/(100*ratio);
      const unit=Math.min(x,y)*zoom/100;
      frame.style.transform='translate('+crop.x*unit+'px,'+crop.y*unit+'px) scale('+zoom+')';
    },
    dispose() {
      win.removeEventListener('message',receive);
      frame.remove();
    },
  };
  win.addEventListener('message',receive);
  loading.addEventListener('abort',abort,{once:true});
  stage.prepend(frame);
  try {
    await ready;
    return { canvas:frame, view, name };
  } catch (error) {
    view.dispose();
    throw error;
  } finally {
    loading.removeEventListener('abort',abort);
  }
}
