// 由 build-webui.mjs 与 call.js 一起打包。背景图和桌宠画面不进入摄像头截帧，只同步内置装扮编号。
const MiB = 1024 * 1024;

// 只读写背景和构图，不取出或删除旧版的独立模型。
function openCallStore(win, page) {
  return new Promise((resolve, reject) => {
    const request = win.indexedDB.open('private-companion.call.' + page, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('scene');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => db.close();
      resolve({
        close: () => db.close(),
        read: key => new Promise((ok, fail) => {
          const q = db.transaction('scene').objectStore('scene').get(key);
          q.onsuccess = () => ok(q.result);
          q.onerror = () => fail(q.error);
        }),
        write: values => new Promise((ok, fail) => {
          const tx = db.transaction('scene', 'readwrite');
          tx.oncomplete = ok;
          tx.onabort = () => fail(tx.error);
          const store = tx.objectStore('scene');
          for (const [name, value] of Object.entries(values)) {
            if (value == null) store.delete(name);
            else store.put(value, name);
          }
        }),
      });
    };
  });
}

async function callBackground(file, win) {
  if (!file.size || file.size > 16 * MiB) throw Error('背景图片最大为 16 MB。');
  const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const tag = String.fromCharCode(...header);
  const type = tag.startsWith('\x89PNG\r\n\x1a\n') ? 'image/png' : tag.startsWith('\xff\xd8\xff')
    ? 'image/jpeg' : tag.startsWith('RIFF') && tag.endsWith('WEBP') ? 'image/webp' : '';
  if (!type) throw Error('请选用 PNG、JPG 或 WebP 图片。');
  const blob = new win.Blob([await file.arrayBuffer()], { type });
  const url = win.URL.createObjectURL(blob);
  try {
    const img = new win.Image();
    img.src = url;
    await img.decode();
    if (!img.naturalWidth || img.naturalWidth * img.naturalHeight > 32000000) throw Error('图片尺寸过大，请缩小到 3200 万像素以内。');
    return blob;
  } finally { win.URL.revokeObjectURL(url); }
}

function mountCallScene({ ctx, stage, head, form, el, win, doc }) {
  let store, gone = false, busy = false, backgroundUrl, active, voice, raf, previous;
  const presence = createCallPresence();
  const reduced = win.matchMedia('(prefers-reduced-motion: reduce)');
  const life = new win.AbortController();
  const panel = el('div', 'fcall-settings');
  const note = el('div', 'fcall-result'), current = el('div', 'fcall-files');
  note.setAttribute('role', 'status');
  const action = (parent, text, fn, cls) => {
    const button = el('button', cls, text);
    button.type = 'button';
    button.onclick = fn;
    parent.append(button);
    return button;
  };
  const title = '场景与桌宠';
  const toggle = action(head, title, () => {
    show(panel.hidden);
    // 窗口较矮时，设置区在呼叫按钮下方，展开后要能直接看到构图和背景选项。
    if (!panel.hidden) panel.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, 'fcall-edit');
  function show(open) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? '收起设置' : title;
  }
  show(false);
  form.after(panel);
  const group = label => {
    const row = el('div', 'fcall-setting');
    if (label) row.append(el('strong', '', label));
    panel.append(row);
    return row;
  };
  const framing = group('构图'), place = group('场景');
  const picker = (parent, label, type, apply) => {
    const input = el('input');
    input.type = 'file';
    input.hidden = true;
    input.accept = type;
    input.setAttribute('aria-label', label);
    input.onchange = async () => {
      const files = Array.from(input.files);
      input.value = '';
      if (files.length) await run(() => apply(files));
    };
    parent.append(input);
    return action(parent, label, () => input.click());
  };
  const settings = { place: 'dusk', petCrop: { zoom: 140, x: 0, y: 11 } };
  const fields = {};
  const slider = (label, key, min, max) => {
    const field = el('label', '', label);
    const input = fields[key] = el('input');
    input.type = 'range';
    input.min = min;
    input.max = max;
    input.value = settings.petCrop[key];
    input.oninput = () => { settings.petCrop[key] = input.valueAsNumber; position(); };
    input.onchange = () => save();
    field.append(input);
    framing.append(field);
  };
  const preset = (label, id) => action(place, label, () => {
    settings.place = id;
    update();
    void save();
  });
  const dusk = preset('海边傍晚', 'dusk'), winter = preset('雪夜窗边', 'winter'), own = preset('我的背景', 'image');
  picker(place, '导入图片', 'image/png,image/jpeg,image/webp', async files => {
    const next = await callBackground(files[0], win);
    if (gone) return;
    setImage(next);
    settings.place = 'image';
    await save({ image: next });
  });
  const removeImage = action(place, '移除图片', () => run(async () => {
    setImage(null);
    if (settings.place === 'image') settings.place = 'dusk';
    await save({ image: null });
  }));
  slider('大小', 'zoom', 50, 400);
  slider('左右', 'x', -60, 60);
  slider('上下', 'y', -60, 60);
  action(framing, '半身', () => {
    Object.assign(settings.petCrop, { zoom: 155, x: 0, y: 14 });
    update(); void save();
  });
  action(framing, '复位', () => { Object.assign(settings.petCrop, { zoom: 100, x: 0, y: 0 }); update(); void save(); });
  panel.append(current, note, el('div', 'fcall-help',
    '背景支持 JPG、PNG 和 WebP，仅保存在当前客户端。'));

  function setImage(blob) {
    if (backgroundUrl) win.URL.revokeObjectURL(backgroundUrl);
    backgroundUrl = blob ? win.URL.createObjectURL(blob) : null;
  }
  function update() {
    if (gone) return;
    const image = backgroundUrl && settings.place === 'image';
    const snowy = settings.place === 'winter';
    stage.classList.toggle('winter', snowy);
    if (image) stage.style.setProperty('--fcall-bg', 'url("' + backgroundUrl + '")');
    else stage.style.removeProperty('--fcall-bg');
    stage.classList.toggle('live', !!active);
    own.hidden = removeImage.hidden = !backgroundUrl;
    framing.hidden = !active;
    current.textContent = active ? '桌宠 · ' + active.name + ' · 自动同步已保存的装扮'
      : syncing ? '正在连接桌宠…' : '暂用默认头像。请在本机启用桌宠并选择内置形象。';
    for (const [btn, on] of [[own, image], [winter, snowy], [dusk, !image && !snowy]])
      btn.setAttribute('aria-pressed', String(!!on));
    for (const [key, field] of Object.entries(fields)) field.value = settings.petCrop[key];
    panel.setAttribute('aria-busy', String(busy));
    for (const control of panel.querySelectorAll('button,input')) control.disabled = busy;
    position();
  }
  async function run(fn) {
    if (busy || gone) return;
    busy = true;
    note.textContent = '正在准备…';
    update();
    try {
      await fn();
      if (note.textContent === '正在准备…') note.textContent = '';
    } catch (err) {
      if (gone) return;
      show(true);
      note.textContent = '载入失败。' + String(err.message || err).slice(0, 160);
    } finally { busy = false; update(); }
  }
  async function save(values = {}) {
    if (gone) return;
    try {
      if (!store) throw Error();
      await store.write({ settings, ...values });
    } catch { note.textContent = '本机存储不可用或空间不足，设置只对当前页面生效。'; }
  }

  // 面板可见时只读外观。相同形象原地换装，换角色时等新帧画好再替换。
  let syncing = false, timer, visible = true;
  const local = ['127.0.0.1','localhost'].includes(win.location.hostname);
  const source = win.crypto.randomUUID?.() || Math.random().toString(36).slice(2);
  let published = '', publishedAt = 0;
  async function reportLook(look) {
    if (!local) return;
    const data = { source };
    if (look && !gone && visible && !doc.hidden) {
      data.figure = look.id;
      const fields = look.id==='coo' ? ['palette','head','side','glasses','neck'] : ['scheme'];
      for (const key of fields) {
        const value = look.skin[key];
        if (typeof value==='string' && /^[a-z0-9-]{1,32}$/.test(value)) data[key] = value;
      }
    }
    const key = data.figure ? JSON.stringify(data) : '';
    const now = win.performance.now();
    // 相同装扮三分钟保鲜一次，普通同步轮询不触发额外调用。
    if (published===key && (!key || now-publishedAt<180000)) return;
    published = key;
    publishedAt = now;
    try { await ctx.invoke('petLook',[data]); }
    catch {
      // 提示同步独立于桌宠加载和通话音视频，连接恢复后重试。
      if (published===key && publishedAt===now) publishedAt = -Infinity;
    }
  }
  function clearLook() { void reportLook(null); }
  function position() { active?.view.position(settings.petCrop); }
  function watch() {
    win.clearTimeout(timer);
    if (!gone && local && visible && !doc.hidden)
      timer = win.setTimeout(syncPet, active ? 5000 : 15000);
  }
  async function syncPet() {
    if (gone || syncing || !local || !visible || doc.hidden) return;
    syncing = true;
    win.clearTimeout(timer);
    const before = active;
    if (!active) update();
    try {
      const signal = win.AbortSignal.any([life.signal, win.AbortSignal.timeout(12000)]);
      const look = await readCallPet(win, signal);
      if (gone) return;
      if (!look) { stopPet(); return; }
      if (active?.view.dress(look)) return;
      const next = await openCallPet({ctx, stage, win, doc, mouth, signal, onDress:reportLook}, look);
      if (gone) return next.view.dispose();
      stopPet(false);
      active = next;
      presence.replaced();
      position();
      next.canvas.style.visibility = '';
      void reportLook(look);
      resume();
    } catch {
      // 短暂断连时保留可用画面，首次加载失败则显示头像，不打断呼叫。
      clearLook();
    } finally {
      syncing = false;
      if (!active || active !== before) update();
      watch();
    }
  }
  function refresh() {
    if (gone || doc.hidden || !visible) {
      clearLook();
      return win.clearTimeout(timer);
    }
    resume();
    void syncPet();
  }
  function mouth() {
    if (!voice) return 0;
    const { audio, levels, at } = voice;
    if (audio?.paused || audio?.ended) return 0;
    if (levels && Number.isFinite(audio?.currentTime)) return levels[Math.floor(audio.currentTime * 40)] ?? 0;
    const t = audio?.currentTime ?? (win.performance.now() - at) / 1000;
    return .1 + .65 * Math.abs(Math.sin(t * 14) * Math.cos(t * 5));
  }
  function resume() {
    if (raf || gone || !active || !visible || doc.hidden) return;
    raf = win.requestAnimationFrame(frame);
  }
  function frame(now) {
    raf = null;
    if (!active || gone || doc.hidden || !visible) return;
    const delta = now - previous;
    if (!previous || delta >= (voice ? 32 : 49)) {
      try {
        const dt = previous ? Math.min(delta / 1000, .075) : .016;
        presence.paint(active.view, now, reduced.matches);
        active.view.advance(dt);
        previous = now;
      } catch {
        stopPet();
        update(); watch();
      }
    }
    resume();
  }
  function stopPet(clear = true) {
    if (clear) clearLook();
    if (raf) win.cancelAnimationFrame(raf);
    raf = previous = null;
    if (!active) return;
    active.view.dispose();
    active = null;
  }
  const observer = new win.IntersectionObserver(entries => {
    const next = entries.at(-1).isIntersecting;
    if (visible === next) return;
    visible = next;
    refresh();
  });
  observer.observe(stage);
  const resize = new win.ResizeObserver(position);
  resize.observe(stage);
  doc.addEventListener('visibilitychange', refresh);
  win.addEventListener('focus', refresh);
  win.addEventListener('pagehide', clearLook);
  void run(async () => {
    try {
      store = await openCallStore(win, ctx.pageId || 'world:companion');
      if (gone) return store.close();
      const [config, image] = await Promise.all(['settings', 'image'].map(store.read));
      if (gone) return;
      if (image) setImage(image);
      if (config?.place) settings.place = config.place === 'blue' ? 'winter' : config.place;
      if (config?.petCrop) Object.assign(settings.petCrop, config.petCrop);
    } catch { /* 站点数据不可用时仍允许当次设置及桌宠同步 */ }
  });
  void syncPet();
  return {
    react(id, mode, reply, ending) {
      presence.update(id, mode, win.performance.now(), reply, ending);
    },
    goodbye() { presence.goodbye(win.performance.now()); },
    speaking(audio, wav) {
      if (!gone) voice = { audio, at: win.performance.now(), levels: callLoudness(wav, win) };
    },
    quiet() { voice = null; },
    dispose() {
      gone = true;
      life.abort();
      observer.disconnect();
      resize.disconnect();
      doc.removeEventListener('visibilitychange', refresh);
      win.removeEventListener('focus', refresh);
      win.removeEventListener('pagehide', clearLook);
      win.clearTimeout(timer);
      stopPet();
      store?.close();
      panel.remove();
      toggle.remove();
      setImage(null);
      voice = null;
    },
  };
}
