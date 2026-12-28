// 只在通话窗口驱动桌宠。持续状态跟随麦克风和当前话轮，短动作只播一次。
function createCallPresence() {
  let session = '', mode = 'idle', since = 0, lastLine = '';
  let shown = 'idle', pending, held = false, clear = false;
  let lastGesture = '', lastGestureAt = -Infinity;

  function reset() {
    pending = null;
    clear = held;
  }

  function update(id, next, now, reply, ending) {
    const connected = id && id !== session;
    if (id !== session) {
      session = id;
      lastLine = lastGesture = '';
      if (id || !ending) reset();
    }
    if (mode !== next) {
      mode = next;
      since = now;
      if (mode === 'listening' || mode === 'thinking' || mode === 'interrupt') reset();
    }
    if (!id || mode === 'listening' || mode === 'interrupt') return;
    if (reply?.id && reply.id !== lastLine) {
      lastLine = reply.id;
      const face = callFaces.includes(reply.face) ? reply.face : '';
      const gesture = callGestures.includes(reply.gesture) ? reply.gesture : '';
      // 接通和告别默认挥手。明确的神态优先，例如难过时告别不强制笑。
      const greet = (connected || ending) && !face && !gesture;
      pending = { face, gesture: greet ? 'wave' : gesture, at: now, greeting: connected || ending };
    } else if (connected && mode === 'idle') {
      pending = { face:'', gesture:'wave', at:now, greeting:true };
    }
  }

  function replaced() {
    shown = 'idle';
    held = clear = false;
  }

  function paint(view, now, reduced) {
    // 快速回复不闪一下思考气泡。自动观察和静默判断始终不切到思考状态。
    const state = mode === 'listening' ? 'listening'
      : mode === 'thinking' && now - since >= 420 ? 'thinking' : 'idle';
    if (clear && held) {
      view.word('stand');
      held = clear = false;
    }
    if (state !== shown) {
      view.attend(state, reduced);
      shown = state;
    }
    if (!pending) return;
    const {face, gesture, at, greeting} = pending;
    // 先等语音首帧，合成慢或只有字幕时也能及时看到表情。迟到的模型加载不补演。
    if (!greeting && mode === 'preparing' && now-at < 450) return;
    pending = null;
    if (now-at > 2200) return;
    if (held) {
      view.word('stand');
      held = false;
    }
    // 原生动作会清掉旧表情，先做动作再叠表情。wave 自带微笑，bow 自带闭眼。
    if (gesture && !reduced && (greeting || gesture !== lastGesture || now-lastGestureAt > 5000)) {
      view.word(gesture);
      lastGesture = gesture;
      lastGestureAt = now;
      held = true;
    }
    if (face && face !== 'neutral') {
      view.word(face);
      held = true;
    }
  }

  // 手动结束先释放设备，在仍可见的本机预览上道别，不等待动画也不发消息。
  function goodbye(now) {
    if (!session) pending = { face:'', gesture:'wave', at:now, greeting:true };
  }
  return { update, paint, goodbye, replaced };
}
