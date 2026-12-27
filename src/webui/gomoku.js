/** 五子棋独立面板。棋局和话语均来自主进程，浏览器只提交玩家操作。 */
const CSS = `
.gm-app{container-type:inline-size;--pine:#286256;--ink:#302f26;--soft:#6e705f;--edge:#e4decd;color:var(--ink);
 background:radial-gradient(ellipse at 10% 0,#fffaf0,transparent 62%),#f3efe3;padding:clamp(10px,2vw,24px);
 border-radius:18px;font:14px/1.55 'Microsoft YaHei','PingFang SC',sans-serif;overflow-wrap:anywhere}
.gm-app *{box-sizing:border-box}.gm-app [hidden]{display:none!important}
.gm-app button,.gm-app textarea{font:inherit;color:inherit}
.gm-app button{cursor:pointer;border:none;margin:0}.gm-app button:disabled{cursor:default}
.gm-app button:focus-visible,.gm-app textarea:focus-visible{outline:3px solid #36877d;outline-offset:2px}
.gm-app .gm-btn{padding:8px 12px;border-radius:10px;background:#f7f4ea;border:1px solid var(--edge);font-size:13px}
.gm-btn:hover:not(:disabled){color:var(--pine);border-color:#699286;background:#edf3ea}
.gm-app .gm-btn.gm-primary{color:#fffcf5;background:var(--pine);border-color:var(--pine);font-weight:600}
.gm-app .gm-primary:hover:not(:disabled){background:#367868}.gm-app .gm-btn:disabled{opacity:.48}
.gm-head,.gm-actions,.gm-footer,.gm-seats,.gm-cluster{display:flex;align-items:center;gap:9px;flex-wrap:wrap}
.gm-head,.gm-seats,.gm-footer{justify-content:space-between}.gm-head{margin:0 0 16px}
.gm-mark{display:grid;place-items:center;width:40px;height:40px;border-radius:12px;background:var(--pine);color:#fff9e7;
 font:600 24px/1 'STKaiti','KaiTi',serif;transform:rotate(-5deg);box-shadow:inset 0 0 0 3px var(--pine),inset 0 0 0 4px #fff9e777}
.gm-app h2,.gm-app h3{font-family:'Songti SC','SimSun',serif;color:var(--ink);font-weight:700;margin:0}
.gm-app h2{font-size:23px;letter-spacing:2px;line-height:1.25}.gm-app h3{font-size:19px}
.gm-help,.gm-footer,.gm-badge{font-size:12px;color:var(--soft)}
.gm-wrap{display:grid;grid-template-columns:minmax(0,1fr) minmax(224px,32%);gap:16px;max-width:1080px;margin:auto}
.gm-head{max-width:1080px;margin-inline:auto}
.gm-left{align-self:start;min-width:0}.gm-seats{margin:0 2px 12px;gap:5px;font-weight:600}
.gm-seat{display:flex;align-items:center;gap:6px;min-width:0}
.gm-badge{background:#e2ebdf;color:#315d50;padding:4px 10px;border-radius:99px}
.gm-board{position:relative;width:100%;aspect-ratio:1;padding:5% 1.8% 1.8% 5%;border-radius:14px;
 border:1px solid #c29453;box-shadow:inset 0 1px 3px #fff3ce,0 3px 0 #b48b54,0 11px 22px #67440e1c;
 background:repeating-linear-gradient(4deg,#7a561108 0 1px,transparent 2px 7px),radial-gradient(ellipse at 52% 28%,#f6dca5,#e4b876)}
.gm-net{position:relative;width:100%;height:100%;display:grid;grid-template-columns:repeat(15,minmax(0,1fr));
 grid-template-rows:repeat(15,minmax(0,1fr));font:500 clamp(8px,1.6cqw,12px)/1 system-ui;color:#70491f;user-select:none}
.gm-net:before{content:"";position:absolute;inset:calc(100% / 30);pointer-events:none;
 background:linear-gradient(90deg,#785529 1px,transparent 1px),linear-gradient(#785529 1px,transparent 1px);
 background-size:calc(100% / 14) calc(100% / 14);box-shadow:1px 1px 0 #785529}
.gm-app .gm-cell{position:relative;display:grid;place-items:center;min-width:0;min-height:0;padding:0;
 border-radius:50%;background:transparent;touch-action:manipulation;opacity:1}
.gm-col,.gm-row{position:absolute;display:grid;place-items:center;pointer-events:none}
.gm-col{top:-57%;height:60%;width:100%}.gm-row{left:-65%;width:68%;height:100%}
.gm-star:before{content:"";position:absolute;background:#67451f;width:18%;aspect-ratio:1;border-radius:50%}
.gm-stone{width:84%;aspect-ratio:1;border-radius:50%;position:relative;box-shadow:1px 2px 3px #49321377,inset 0 -2px 2px #0002}
.gm-seat .gm-stone{width:16px;flex:none}.gm-black{background:radial-gradient(circle at 34% 24%,#59615e,#212522 43%,#10140f 88%)}
.gm-white{background:radial-gradient(circle at 34% 24%,#fff,#fffcf0 48%,#dad3c5 87%)}
.gm-last:after{content:"";position:absolute;inset:36%;border-radius:50%;background:#e6714e;box-shadow:0 0 0 1px #fff9}
.gm-auto:before{content:"";position:absolute;right:2%;bottom:2%;width:22%;aspect-ratio:1;border-radius:2px;background:#287a6d;box-shadow:0 0 0 1px #fff}
.gm-win .gm-stone{outline:2px solid #c65632;outline-offset:1px}
@media(hover:hover){.gm-cell:not(:disabled):hover:after{content:"";position:absolute;inset:10%;border:1.5px solid #2d6858;border-radius:50%;background:#48857444}}
.gm-footer{margin:13px 0 0;gap:4px}.gm-side{display:flex;flex-direction:column;gap:12px;min-width:0}
.gm-card{background:#fffdf7;border:1px solid var(--edge);border-radius:15px;padding:16px;box-shadow:0 6px 18px #46381805}
.gm-caption{color:var(--pine);font-size:12px;letter-spacing:1px;margin-bottom:5px}
.gm-card .gm-help{margin-top:8px}.gm-actions{margin-top:13px}.gm-actions .gm-btn{flex:1}
.gm-actions .gm-primary{flex-basis:100%}.gm-app .gm-selected{color:var(--pine);border-color:#659d8a;background:#e2efe7;font-weight:600}
.gm-avatar{flex:none;width:32px;height:32px;border-radius:10px;background:#e7ede9 url('../../assets/icon.png') center/cover}
.gm-room{display:flex;flex-direction:column;flex:1;gap:10px}
/* 消息不参与外层网格的高度计算，标题与输入框始终留在滚动区外。 */
.gm-room:not(.gm-intro) .gm-chat{contain:size;min-height:135px;flex:1 1 0px;overflow:auto;overscroll-behavior:contain}
.gm-room.gm-intro{min-height:0;flex:none}
.gm-bubble{background:#f3eee1;border-radius:3px 12px 12px 12px;padding:7px 10px;margin:8px 3px;width:fit-content;max-width:91%;white-space:pre-wrap}
.gm-me{background:#deece2;border-radius:12px 3px 12px 12px;margin-left:auto}
.gm-compose{display:flex;align-items:end;gap:7px}.gm-compose textarea{resize:none;min-width:0;flex:1;outline:0;
 border:1px solid var(--edge);border-radius:9px;background:#f9f7ef;padding:8px;font-size:13px}
.gm-note{font-size:13px;padding:9px 0;color:#9c442f}.gm-note:empty{display:none}
@container(max-width:680px){.gm-wrap{grid-template-columns:1fr;gap:12px}.gm-side{gap:9px}.gm-card{padding:12px}
 .gm-head{margin-bottom:10px}.gm-app h2{font-size:19px}.gm-app h3{font-size:17px}.gm-seat{font-size:13px}
 .gm-head .gm-help{display:none}.gm-actions .gm-primary{flex-basis:auto}.gm-room{min-height:265px}.gm-app .gm-btn{padding:7px 9px}}
`;

export default {
  panels: {
    gomoku: {
      async mount(ctx) {
        const { root } = ctx, doc = root.ownerDocument;
        const el = (tag, cls = '', text = '') => {
          const node = doc.createElement(tag);
          node.className = cls;
          node.textContent = text;
          return node;
        };
        const div = (cls, text) => el('div', cls, text);
        const button = (text, click, cls = '') => {
          const b = el('button', 'gm-btn ' + cls, text);
          b.type = 'button';
          b.addEventListener('click', click);
          return b;
        };
        const app = div('gm-app'), head = div('gm-head'), brand = div('gm-cluster'), title = div('');
        title.append(el('h2', '', '五子棋'), div('gm-help', '15 路棋盘 · 自由规则'));
        brand.append(div('gm-mark', '棋'), title);
        const controls = div('gm-cluster');
        head.append(brand, controls);
        const wrap = div('gm-wrap'), left = div('gm-left'), side = div('gm-side'), seats = div('gm-seats');
        const board = div('gm-board'), net = div('gm-net'), footer = div('gm-footer');
        const info = div('gm-card'), room = div('gm-card gm-room'), note = div('gm-note');
        note.setAttribute('role', 'alert');
        info.setAttribute('aria-live', 'polite');
        const chatTitle = div('gm-cluster'), chatLabel = el('strong'), chat = div('gm-chat'), form = el('form', 'gm-compose');
        chatTitle.append(div('gm-avatar'), chatLabel);
        chat.setAttribute('role', 'log');
        const input = el('textarea'), send = el('button', 'gm-btn gm-primary', '发送');
        input.placeholder = '说点什么…';
        input.setAttribute('aria-label', '棋局聊天');
        input.rows = 2;
        input.maxLength = 240;
        send.type = 'submit';
        form.append(input, send);
        room.append(chatTitle, chat, form);
        board.append(net);
        left.append(seats, board, footer);
        side.append(info, room);
        wrap.append(left, side);
        app.append(el('style', '', CSS), head, note, wrap);
        root.replaceChildren(app);
        let s, first = 'player', busy = false, polling = false, disposed = false, exitPending = false;
        let lastPoll = 0, waitChatUntil = 0;
        ctx.own({ dispose() { disposed = true; } });

        const cols = 'ABCDEFGHIJKLMNO';
        const cells = new Map();
        for (let y = 0; y < 15; y++) for (let x = 0; x < 15; x++) {
          const at = cols[x] + (y + 1), cell = el('button', 'gm-cell');
          cell.type = 'button';
          cell.dataset.at = at;
          cell.disabled = true;
          cell.setAttribute('aria-label', at);
          if (y === 0) cell.append(el('span', 'gm-col', cols[x]));
          if (x === 0) cell.append(el('span', 'gm-row', String(y + 1)));
          if (['D4', 'D12', 'H8', 'L4', 'L12'].includes(at)) cell.classList.add('gm-star');
          cell.addEventListener('click', () => void act('move', { at }));
          cell.addEventListener('keydown', e => {
            const step = { ArrowLeft: [-1,0], ArrowRight: [1,0], ArrowUp: [0,-1], ArrowDown: [0,1] }[e.key];
            if (!step) return;
            e.preventDefault();
            for (let n = 1; n < 15; n++) {
              const next = cells.get(cols[x + n * step[0]] + String(y + 1 + n * step[1]));
              if (next && !next.disabled) { next.focus(); break; }
            }
          });
          cells.set(at, cell);
          net.append(cell);
        }

        function render(previous = s, sent = false) {
          // 上翻时保留阅读位置。满 40 条后旧消息会从头部移除，按首条保留消息的位置校正。
          let readingTop = null;
          if (!sent && previous?.id === s.id && chat.scrollHeight - chat.clientHeight - chat.scrollTop > 16) {
            const kept = previous.chat.findIndex((_, i) => previous.chat.slice(i).every((m, j) =>
              m.by === s.chat[j]?.by && m.text === s.chat[j].text));
            const anchor = chat.children[kept];
            if (anchor) readingTop = anchor.getBoundingClientRect().top - chat.getBoundingClientRect().top;
          }
          const live = s.status === 'playing', ended = s.status === 'finished', invited = s.status === 'invited';
          const enabled = s.modelEnabled !== false, name = s.name || '鱼鱼', opponent = enabled ? name : '电脑';
          const playing = live || ended, black = (playing ? s.first : first) === 'player';
          const last = s.moves.at(-1), lastBy = last?.by === 'computer' ? '电脑代下' : last?.by === 'player' ? '你' : name;
          const seat = (text, dark) => {
            const node = div('gm-seat');
            node.append(div('gm-stone ' + (dark ? 'gm-black' : 'gm-white')), doc.createTextNode(text));
            return node;
          };
          seats.replaceChildren(seat('你', black), div('gm-badge', !enabled ? '本地练习' : last ?
            '第 ' + s.moves.length + ' 手' : '黑棋先行'), seat(opponent, !black));
          const moves = new Map(s.moves.map(m => [m.at, m]));
          let focusCell = null;
          for (const [at, cell] of cells) {
            const m = moves.get(at);
            cell.disabled = !!m || !live || s.turn !== 'player';
            cell.tabIndex = -1;
            if (!cell.disabled && (!focusCell || at === 'H8')) focusCell = cell;
            cell.classList.toggle('gm-win', s.line.includes(at));
            cell.querySelector('.gm-stone')?.remove();
            cell.setAttribute('aria-label', at);
            cell.title = at;
            if (!m) continue;
            const dark = (m.by === 'player') === black;
            cell.append(div('gm-stone ' + (dark ? 'gm-black' : 'gm-white') + (at === last.at ? ' gm-last' : '') +
              (m.by === 'computer' ? ' gm-auto' : '')));
            const label = at + ' ' + (dark ? '黑棋' : '白棋') + ' · ' + (m.by === 'player' ? '你' : m.by === 'computer' ? '电脑代下' : name);
            cell.setAttribute('aria-label', label);
            cell.title = label;
          }
          if (focusCell) focusCell.tabIndex = 0;
          const assisted = s.moves.filter(m => m.by === 'computer').length;
          footer.replaceChildren(el('span', '', last ? '上一手 · ' + lastBy + ' ' + last.at : '横、竖、斜连成五子即胜'),
            el('span', '', assisted ? '电脑代下 ' + assisted + ' 手' : last ? '朱点标记最近一手' : '离开面板自动保存'));

          controls.replaceChildren();
          if (exitPending) {
            controls.append(button('取消', () => { exitPending = false; render(); }),
              button('确认退出', () => void act('exit')));
          } else if (s.status !== 'idle') {
            controls.append(button(invited ? '婉拒邀请' : '退出棋局', () => {
              if (live) { exitPending = true; render(); }
              else void act('exit');
            }));
          }
          const actions = div('gm-actions'), heading = el('h3'), help = div('gm-help');
          const caption = div('gm-caption', enabled ? (live ? '对局中' : ended ? '本局结束' : '新对局') : '本地练习');
          info.replaceChildren(caption, heading, help, actions);
          if (!live) {
            heading.textContent = invited ? name + ' 邀你下棋' : ended ?
              (s.winner === 'player' ? '你赢了' : s.winner === 'draw' ? '和棋' : lastBy + '获胜') : '这盘谁先来？';
            help.textContent = !enabled ? '回合工具未开启，可由本地电脑代下。' : invited && s.chat.length ?
              s.chat.at(-1).text : '执黑先行，执白后行。选好棋色就可以开始。';
            for (const [id, text] of [['player', '执黑'], ['assistant', '执白']]) {
              const b = button(text, () => { first = id; render(); }, first === id ? 'gm-selected' : '');
              b.setAttribute('aria-pressed', String(first === id));
              actions.append(b);
            }
            actions.append(button(invited ? '接受邀请' : ended ? '再来一局' : '开始对局', () => void act('start', { first }), 'gm-primary'));
          } else if (s.turn === 'player') {
            heading.textContent = '轮到你了';
            help.textContent = '在空白交叉点落子。你执' + (black ? '黑' : '白') + '棋。';
            actions.hidden = true;
          } else {
            heading.textContent = enabled ? '轮到' + name + '了' : '轮到电脑了';
            help.textContent = enabled ? '若未收到回应，可请本地电脑代下这一步。' : '电脑只在你点击时落子。';
            if (enabled) actions.append(button('请' + name + '接着下', () => void act('ask')));
            actions.append(button('电脑代下一手', () => void act('computer'), enabled ? '' : 'gm-primary'));
          }
          room.hidden = !enabled;
          room.classList.toggle('gm-intro', !playing);
          form.hidden = !playing;
          chatLabel.textContent = playing ? '和' + name + '聊棋' : '与' + name + '对弈';
          chat.replaceChildren();
          if (!playing) {
            chat.append(div('gm-help', '轮流在交叉点落子。下棋时可以直接在这里聊天。'),
              div('gm-help', '如果对方暂时不在，点击「电脑代下一手」就能继续。代下的棋子会单独标记。'));
          } else if (!s.chat.length) chat.append(div('gm-help', '这里的消息只聊这一局。'));
          for (const m of playing ? s.chat : []) {
            const bubble = div('gm-bubble' + (m.by === 'player' ? ' gm-me' : ''), m.text);
            bubble.setAttribute('aria-label', (m.by === 'player' ? '你' : name) + '说 ' + m.text);
            chat.append(bubble);
          }
          if (readingTop === null || !chat.firstElementChild) chat.scrollTop = chat.scrollHeight;
          else chat.scrollTop += chat.firstElementChild.getBoundingClientRect().top - chat.getBoundingClientRect().top - readingTop;
        }

        function update(next, sent = false) {
          if (!next || disposed || (s && next.rev <= s.rev)) return;
          if (next.id !== s?.id) {
            first = next.status === 'playing' ? next.first : 'player';
            input.value = '';
            exitPending = false;
          }
          const previous = s;
          s = next;
          render(previous, sent);
        }

        async function poll() {
          if (disposed || busy || polling || doc.visibilityState === 'hidden') return;
          const rev = s?.rev;
          polling = true;
          try {
            const next = await ctx.invoke('gomoku', [{ action: 'get', rev }]);
            if (!busy && s?.rev === rev && !disposed) {
              note.textContent = '';
              update(next);
            }
          } catch {
            if (!disposed) note.textContent = '暂时无法读取棋局，稍后会重连。';
          } finally { polling = false; }
        }

        async function act(action, data = {}) {
          if (busy || disposed || !s) return;
          busy = true;
          app.setAttribute('aria-busy', 'true');
          note.textContent = '';
          try {
            const next = await ctx.invoke('gomoku', [{ action, gameId: s.id, rev: s.rev, ...data }]);
            if (action === 'chat') {
              if (input.value === data.text) input.value = '';
              waitChatUntil = Date.now() + 30000;
            }
            update(next, action === 'chat');
          } catch {
            if (!disposed) note.textContent = '操作未成功，请确认最新局面后再试。';
            lastPoll = 0;
          } finally {
            busy = false;
            app.removeAttribute('aria-busy');
          }
        }
        form.addEventListener('submit', e => {
          e.preventDefault();
          if (input.value.trim()) void act('chat', { text: input.value });
        });
        input.addEventListener('keydown', e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
            e.preventDefault();
            form.requestSubmit();
          }
        });
        await poll();
        ctx.interval(() => {
          const now = Date.now();
          const delay = !s || s.turn === 'assistant' || now < waitChatUntil ? 1500 : s.status === 'playing' ? 6000 : 15000;
          if (now - lastPoll < delay || doc.visibilityState === 'hidden') return;
          lastPoll = now;
          return poll();
        }, 1500);
      },
    },
  },
};
