/** 棋室。三种棋共用交互与聊天布局，分别保留进度。 */
const CSS = /*css*/`
.cc-shell{container-type:inline-size;--ink:#254363;--muted:#627990;--line:#dce8f2;--accent:#1078af;--tint:#e3f5ff;
  --action:#168fd2;--shadow:#0875b7;--sans:ui-rounded,"Nunito","Microsoft YaHei","PingFang SC",system-ui,sans-serif;
  background:linear-gradient(#f4fbff,#edf5fb);color:var(--ink);border-radius:22px;padding:clamp(10px,1.7vw,20px);
  font:14px/1.55 var(--sans);overflow-wrap:anywhere}
.cc-shell *{box-sizing:border-box}.cc-shell [hidden]{display:none!important}.cc-shell :focus-visible{outline:3px solid #0099d5;outline-offset:1px;z-index:3}
.cc-shell :is(button,textarea){font:inherit;color:inherit}.cc-shell button{margin:0;background:none;border:0;cursor:pointer;touch-action:manipulation}
.cc-shell button:disabled{cursor:default;opacity:1}
.cc-shell .cc-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:8px 12px;font-size:13px;line-height:1.5;
  border-radius:13px;font-weight:700;box-shadow:0 3px 0 var(--line);border:2px solid var(--line);background:white;color:var(--ink);
  transition:background .15s;min-height:38px}
.cc-shell .cc-btn:disabled{opacity:.5}
.cc-shell .cc-btn:not(:disabled):hover{filter:brightness(.97)}
.cc-shell .cc-btn:not(:disabled):active{transform:translateY(2px);box-shadow:none}
.cc-shell .cc-primary{color:white;background:var(--action);box-shadow:0 4px 0 var(--shadow);border-color:var(--action);text-shadow:0 1px 1px #11543344}
.cc-shell .cc-chosen{background:var(--tint);border-color:var(--action);color:var(--accent);box-shadow:0 3px 0 var(--action)}
.cc-shell .cc-warn{color:#b74538;border-color:#ffc8b7;box-shadow:0 3px 0 #ffc8b7;background:#fff3eb}

.cc-head,.cc-wrap{max-width:1030px;margin:0 auto}
.cc-flex,.cc-seats,.cc-foot,.cc-actions,.cc-compose,.cc-seat,.cc-title,.cc-result{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.cc-head{margin-bottom:16px}
.cc-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;padding:5px;background:#dfeef8;border-radius:20px}
.cc-tabs button{display:flex;align-items:center;justify-content:center;gap:10px;position:relative;min-height:49px;border-radius:15px;
  padding:7px 10px;line-height:1.4;font-size:16px;font-weight:750;color:#516e87;white-space:nowrap}
.cc-tabs button:hover{background:#edf8fe}
.cc-tabs button[aria-pressed=true]{background:#fff;color:#096fae;box-shadow:0 3px 1px #c2d9e9,0 4px 10px #6e9eba33}
.cc-tabs button[data-active=true]:after{content:"";width:7px;height:7px;background:#19b091;border-radius:50%;position:absolute;top:8px;right:9px}
.cc-tabs button[data-offer=true]:after{background:#ff922e;box-shadow:0 0 0 2px white}
.cc-tabs .cc-symbol{width:34px;height:34px;display:inline-grid;place-items:center;flex:none}
.cc-symbol .cc-piece{width:100%;height:100%;position:static}
.cc-wrap{display:grid;grid-template-columns:minmax(0,1fr) minmax(276px,34%);gap:clamp(14px,2cqw,22px)}
.cc-left,.cc-side{min-width:0}.cc-left{align-self:start}.cc-side{display:flex;flex-direction:column;gap:15px}
.cc-hero{display:flex;align-items:center;gap:clamp(14px,2cqw,28px);isolation:isolate;position:relative;height:clamp(96px,11.8cqw,122px);
  padding:0 3%;border-radius:20px 20px 0 0;overflow:hidden;background:linear-gradient(116deg,white 13%,#f5fcff 42%,#cdf0ff)}
.cc-harbor{position:absolute;inset:auto 0 0 auto;z-index:-1;max-height:100%;height:auto;width:72%;pointer-events:none}
.cc-friend{align-self:end;flex:none;height:93%;aspect-ratio:1;background:#fff url('../../assets/icon.png') center/cover;
  border-radius:50% 50% 23% 23%;mix-blend-mode:multiply}
.cc-friend:is(.cc-joy,.cc-surprise){background-image:url('../../assets/chess-reactions.webp');background-size:200% 100%;background-position:left center}
.cc-friend.cc-surprise{background-position:right center}
.cc-speech{background:#fff;position:relative;padding:10px 15px;max-width:56%;min-width:0;color:#365774;border:1.5px solid #d6e9f6;
  box-shadow:0 3px 0 #aacfe54a;border-radius:17px;font-size:clamp(14px,1.7cqw,17px);line-height:1.45}
.cc-speech span{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden;white-space:pre-wrap}
.cc-speech:before{content:'';position:absolute;width:13px;height:13px;top:45%;left:-8px;transform:rotate(45deg);
  border:1.5px solid #d6e9f6;border-width:0 0 1.5px 1.5px;background:white;border-radius:0 0 0 4px}
.cc-seats,.cc-foot{justify-content:space-between}
.cc-seats{gap:3px;font-size:14px;font-weight:700;padding-bottom:14px;border-bottom:1px solid #e5edf4;margin-bottom:15px}
.cc-seat{gap:6px;min-width:0;max-width:39%;flex-wrap:nowrap}
.cc-seat span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cc-chip{border-radius:100px;color:#10789f;background:#e8f7ff;font-size:12px;line-height:1.7;padding:4px 10px}
.cc-chip.cc-check{background:#ffede5;color:#bc4432}
.cc-frame{position:relative;border-radius:16px;padding:2.9%;border:2px solid #d8e3ea;
  font:700 clamp(9px,1.4cqw,12px)/1 var(--sans);color:#647b8c;user-select:none;isolation:isolate}
.cc-west .cc-frame{background:white;padding:0;border:2px solid #d6e3e9;box-shadow:0 4px 0 #cadde8,0 7px 18px #648fba12;border-radius:0 0 15px 15px}
.cc-grid{display:grid;position:relative;grid-template-columns:repeat(8,minmax(0,1fr));grid-template-rows:repeat(8,minmax(0,1fr));aspect-ratio:1;
  border-radius:0 0 13px 13px}
.cc-shell .cc-cell{display:grid;place-items:center;position:relative;padding:0;min-width:0;min-height:0;width:auto;height:auto;border-radius:0;line-height:1;
  background:#fff;box-shadow:none}
.cc-shell .cc-cell.cc-dark{background:#eef0f2}
.cc-shell .cc-cell.cc-origin{cursor:grab;touch-action:none}
.cc-shell .cc-cell.cc-lift{z-index:5;cursor:grabbing;overflow:visible}
.cc-shell .cc-cell.cc-lift :is(.cc-disc,.cc-piece){transform:translate(var(--dx),var(--dy)) scale(1.12);
  filter:drop-shadow(0 6px 3px #14244840);transition:none}
.cc-west .cc-cell:nth-child(57){border-bottom-left-radius:12px}
.cc-west .cc-cell:last-child{border-bottom-right-radius:12px}
.cc-shell .cc-cell.cc-target.cc-over{outline:3px solid #76a6c3;outline-offset:-3px;background:#cce6fb}
.cc-west .cc-cell.cc-last{background:#f0f6f8}
.cc-west .cc-cell.cc-last.cc-dark{background:#dee7ec}
.cc-west .cc-grid .cc-cell.cc-danger{background:#ffd2c8}
.cc-west .cc-grid .cc-cell.cc-selected{background:#d1e0e8;box-shadow:none}
.cc-cell.cc-selected .cc-piece{transform:translateY(-4%) scale(1.07);filter:drop-shadow(0 3px 0 #2981ab4d)}
.cc-target:after{content:'';position:absolute;inset:40%;background:#afbec9;border-radius:50%;pointer-events:none}
.cc-west .cc-target.cc-capture{background:#d5e1e7}
.cc-west .cc-target.cc-capture:after{inset:3%;background:none;box-shadow:inset 0 0 0 clamp(2px,.3cqw,4px) #889eab80}
.cc-rank,.cc-file{position:absolute;display:grid;place-items:center;color:inherit;font-size:inherit;pointer-events:none}
.cc-east .cc-rank{right:100%;height:100%}.cc-east .cc-file{top:100%;width:100%}
.cc-west :is(.cc-rank,.cc-file){font:700 clamp(9px,1.2cqw,11px)/1 Arial,sans-serif;color:#929ca5}
.cc-west .cc-rank{top:4%;left:4%}.cc-west .cc-file{bottom:4%;right:4%}
.cc-piece{display:block;position:absolute;width:94%;height:94%;overflow:visible;pointer-events:none;
  --outline:#9caeb8;--base:#d8e5eb;--body:#fff;--glint:#fff;--eye:#96aab5}
.cc-piece.cc-black{--outline:#59595a;--base:#606061;--body:#3d3d3e;--glint:#8c8c8d;--eye:#3d3d3e}
.cc-seat .cc-piece,.cc-btn .cc-piece{position:static;width:28px;height:28px;flex:none}
.cc-shell .cc-btn .cc-piece{height:33px;width:33px}
.cc-piece path{stroke-linecap:round;stroke-linejoin:round}
.cc-piece .cc-base{fill:var(--base);stroke:var(--outline);stroke-width:3}
.cc-piece .cc-body{fill:var(--body)}.cc-piece .cc-shade{fill:var(--base)}.cc-piece .cc-gloss{fill:var(--glint)}
.cc-piece .cc-eye{fill:var(--eye)}
.cc-piece .cc-shine{fill:none;stroke:var(--glint);stroke-width:5.5}
.cc-piece .cc-edge{fill:none;stroke:var(--outline);stroke-width:2.8}

.cc-east .cc-frame{border-color:#bc8649;background:
  repeating-linear-gradient(2deg,#9163300b 0 1px,transparent 1.5px 6px),linear-gradient(115deg,#ffeaba,#f7d898 66%,#ecc184);
  box-shadow:inset 0 0 0 3px #ffedc4ad,inset 0 0 0 4px #97541a38,0 4px 0 #a7682e,0 8px 20px #78481715;color:#7a471d}
.cc-east .cc-grid{aspect-ratio:9/10;grid-template-columns:repeat(9,minmax(0,1fr));grid-template-rows:repeat(10,minmax(0,1fr));box-shadow:none}
.cc-east .cc-grid .cc-cell{background:transparent;border-radius:50%}
.cc-east .cc-rank{width:28%}.cc-east .cc-file{height:28%}
.cc-lines{position:absolute;width:100%;height:100%;inset:0;pointer-events:none}
.cc-east .cc-grid .cc-last{box-shadow:inset 0 0 0 3px #348f55;background:#82c98570}
.cc-east .cc-grid .cc-danger{background:#e75a46;box-shadow:0 0 0 2px #e75a46}
.cc-east .cc-grid .cc-selected{background:#26a5ec;box-shadow:0 0 0 2px #26a5ec}
.cc-east .cc-target:after{background:#23704d;box-shadow:0 0 0 2px #fffbdc88}
.cc-east .cc-target.cc-capture:after{inset:0;background:none;border-radius:50%;box-shadow:inset 0 0 0 3px #e64826}

.cc-disc{position:absolute;display:grid;place-items:center;width:85%;height:85%;border-radius:50%;pointer-events:none;
  font:900 1em/1 "STKaiti","KaiTi","Songti SC","SimSun",serif;color:#b43721;
  background:radial-gradient(ellipse at 37% 20%,#fff8dc,#ffe5ad 70%,#f5cc7b);border:1px solid #ac7843;
  box-shadow:0 3px 0 #b07944,0 5px 5px #692d1266,inset 0 1.5px 0 #fffbe8,inset 0 -2px 3px #cb772e46}
.cc-disc:before{content:attr(data-glyph);position:absolute;inset:7%;border:1.5px solid currentColor;border-radius:50%;
  display:grid;place-items:center;text-shadow:0 1px 0 #fff9dd}
.cc-disc.cc-black{color:#294448}.cc-grid .cc-disc{font-size:clamp(14px,3.8cqw,41px)}
:is(.cc-seat,.cc-btn,.cc-symbol) .cc-disc{position:relative;flex:none;width:26px;height:26px;font-size:16px;box-shadow:0 2px 0 #b07944}
:is(.cc-btn,.cc-seat,.cc-symbol) .cc-disc:before{border-width:1px}
.cc-symbol .cc-disc{width:30px;height:30px;font-size:18px}
.cc-promote{position:absolute;inset:0;background:#1225354d;display:grid;place-items:center;z-index:4;border-radius:14px}
.cc-prompt{width:min(94%,318px);padding:14px;text-align:center;border-radius:15px;background:#fff;color:var(--ink);
  box-shadow:0 10px 22px #19314c33;font:14px/1.4 var(--sans)}
.cc-choices{display:flex;gap:7px;margin:12px 0;justify-content:center}.cc-choices .cc-btn{flex-direction:column;padding:6px;flex:1}
.cc-choices .cc-btn .cc-piece{width:37px;height:37px}
.cc-foot{margin-top:14px;gap:7px;font-size:12px;color:var(--muted)}.cc-foot .cc-btn{padding:4px 10px;font-size:12px;min-height:31px}
.cc-undo-wait{position:absolute;z-index:8;inset:0;display:grid;place-items:center;border-radius:inherit;
  background:#102d4b60;backdrop-filter:blur(2px);padding:10px;overflow:auto;overscroll-behavior:contain}
.cc-undo-card{position:relative;text-align:center;color:var(--ink);font:14px/1.5 var(--sans);padding:16px;
  width:min(100%,310px);border:2px solid white;border-radius:21px;background:linear-gradient(#e9f7ff,#fff 64%);
  box-shadow:0 4px 0 #c9dfed,0 12px 32px #102d4b38}
.cc-undo-card strong{display:block;font-size:16px}
.cc-undo-card .cc-friend{width:52px;height:52px;border-radius:50%;margin:0 auto 8px;mix-blend-mode:normal;
  box-shadow:0 0 0 3px #fff,0 4px 12px #4285a333}
.cc-undo-card small{display:block;color:var(--muted);font-size:12px;margin-top:6px}
.cc-undo-quote{margin:9px 0;font-weight:500;white-space:pre-wrap;max-height:6em;overflow:auto;user-select:text}
.cc-undo-actions{display:flex;justify-content:center;gap:10px;margin-top:13px}
.cc-undo-actions button{flex:1}
.cc-undo-dots{display:flex;gap:6px;justify-content:center;margin:14px 0 2px}
.cc-undo-dots i{border-radius:50%;width:7px;height:7px;background:var(--action)}
@keyframes cc-undo-light{0%,100%{opacity:.22}50%{opacity:1}}
@keyframes cc-undo-fade{0%,100%{opacity:0}5%,92%{opacity:1}}
@media(prefers-reduced-motion:no-preference){
  .cc-undo-dots i{animation:cc-undo-light 1.2s ease-in-out infinite}
  .cc-undo-dots i:nth-child(2){animation-delay:.16s}
  .cc-undo-dots i:last-child{animation-delay:.32s}
  .cc-undo-status:not(:empty){animation:cc-undo-fade var(--stay) ease-in-out both}
}
.cc-undo-status{position:absolute;z-index:9;bottom:9%;left:50%;transform:translateX(-50%);pointer-events:none;
  display:flex;align-items:baseline;gap:9px;padding:12px 16px;width:max-content;max-width:min(92%,360px);
  box-shadow:0 6px 24px #102d4b38;border:2px solid #ffffffc9;border-radius:16px;font:14px/1.5 var(--sans)}
.cc-undo-status:empty{display:none}.cc-undo-status:before{content:'…';align-self:flex-start;flex:none;display:grid;place-items:center;
  width:20px;height:20px;border-radius:50%;font:800 14px/1 var(--sans);background:#fff}
.cc-undo-status[data-status=accepted]{background:#dff6ed;color:#13674e}
.cc-undo-status[data-status=accepted]:before{content:'✓'}
.cc-undo-status[data-status=declined]{background:#fff0d5;color:#855516}
.cc-undo-status[data-status=declined]:before{content:'–'}
.cc-undo-status[data-status=failed]{background:#ffeae4;color:#a13928}
.cc-undo-status[data-status=failed]:before{content:'!'}
.cc-undo-status span{display:block;margin-top:2px;white-space:pre-wrap}
.cc-shell .cc-hard:disabled,.cc-compose textarea:disabled{opacity:.6}
.cc-card{background:#fff;box-shadow:0 3px 0 #dce8f284;border:2px solid var(--line);border-radius:18px;padding:15px;min-width:0}
.cc-heading{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:5px}
.cc-status h3{font:800 19px/1.45 var(--sans);margin:0;color:var(--ink);overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.cc-shell .cc-hard{flex:none;position:relative;min-height:26px;padding:0 38px 0 0;font-size:13px;font-weight:700;
  border-radius:7px;color:var(--muted)}
.cc-hard:before,.cc-hard:after{content:'';position:absolute;top:50%;border-radius:20px}
.cc-hard:before{right:0;width:32px;height:18px;margin-top:-9px;background:#aabccc;box-shadow:inset 0 1px 2px #284f711f}
.cc-hard:after{right:17px;width:13px;height:13px;margin-top:-6.5px;background:#fff;box-shadow:0 1px 2px #24456540}
.cc-shell .cc-hard[aria-checked=true]{color:var(--accent)}
.cc-hard[aria-checked=true]:before{background:var(--action)}.cc-hard[aria-checked=true]:after{transform:translateX(14px)}
@media (prefers-reduced-motion:no-preference){.cc-hard:before{transition:background .16s}.cc-hard:after{transition:transform .16s}}
.cc-status .cc-waiting{display:flex;align-items:baseline;white-space:nowrap}
.cc-waiting>span:first-child{overflow:hidden;text-overflow:ellipsis}
.cc-waiting [role=timer]{flex:none;white-space:pre;font-variant-numeric:tabular-nums}
.cc-status .cc-waiting[data-phase]{color:var(--accent)}
.cc-status .cc-waiting[data-phase=recovering]{color:#966013}
.cc-status .cc-waiting[data-phase=stalled]{color:#af4537}
.cc-sub{color:var(--muted);font-size:13px}.cc-actions{margin-top:14px;gap:10px;padding-bottom:3px}
.cc-actions .cc-btn{flex:1 1 80px;padding:7px;overflow-wrap:anywhere}.cc-actions .cc-primary{flex-basis:100%;font-size:15px;min-height:48px}
.cc-actions:empty{display:none}.cc-note{color:#b44534;background:#fff0ea;padding:10px;border-radius:12px;margin-bottom:10px}
.cc-note:empty{display:none}.cc-help{background:#dff4ff;border-color:transparent;color:#30658a}
.cc-help strong{color:var(--accent)}.cc-help p{font-size:13px;margin:6px 0 0}
.cc-tiles{display:flex;gap:4px;margin:12px 0 14px;flex-wrap:wrap}
.cc-tiles .cc-btn{position:relative;min-width:30px;padding:0;min-height:42px;flex:1;border-radius:10px}
.cc-guide .cc-btn .cc-piece{width:30px;height:30px}.cc-guide .cc-sub{min-height:3.1em}

.cc-history>div:first-child{justify-content:space-between;margin-bottom:6px}
.cc-sheet{overflow:auto;overscroll-behavior:contain;height:96px;font:600 13px/1.5 var(--sans);font-variant-numeric:tabular-nums}
.cc-move{display:grid;grid-template-columns:2em 1fr 1fr;gap:4px;align-items:baseline;padding:4px;color:var(--muted);border-radius:7px}
.cc-move:nth-child(odd){background:#7b8ea611}.cc-played{color:var(--ink)}.cc-current{color:var(--accent);font-weight:800}
.cc-room{display:flex;flex:1 1 auto;flex-direction:column;gap:9px}
.cc-chat-head{flex-wrap:nowrap;gap:5px}
.cc-chat-head strong{min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cc-chat-hint{margin-left:auto;color:var(--accent);font-size:12px}
.cc-chat-hint:empty{display:none}
.cc-log{flex:1 1 0;contain:size;min-height:100px;max-height:450px;overscroll-behavior:contain;overflow:auto}
.cc-bubble{white-space:pre-wrap;width:fit-content;padding:7px 10px;background:#eef3f6;margin:5px 0;max-width:90%;border-radius:4px 13px 13px}
.cc-bubble.cc-me{margin-left:auto;background:var(--tint);border-radius:13px 4px 13px 13px}
.cc-compose{align-items:flex-end;flex-wrap:nowrap}.cc-compose textarea{border:2px solid var(--line);background:#ffffff;
  font:13px/1.5 var(--sans);border-radius:11px;flex:1;min-width:0;padding:6px;resize:none}
.cc-compose .cc-btn{margin-bottom:3px}
@media (hover:hover){.cc-shell .cc-cell:is(.cc-origin,.cc-target):not(:disabled):hover{box-shadow:inset 0 0 0 2px #3facd6}}
@media (prefers-reduced-motion:no-preference){.cc-grid .cc-piece{transition:transform .14s ease-out}.cc-target:after{animation:cc-pop .16s ease-out}}
@keyframes cc-pop{from{transform:scale(.65);opacity:.4}to{transform:scale(1);opacity:1}}
.cc-result{display:flex;align-items:center;gap:10px;margin:12px 0 0;padding:12px 16px;border-radius:15px;
  background:#fff3ce;color:#975700;font-size:14px}
.cc-result strong{font-size:18px}
.cc-result.cc-win{background:#e6ffc4;color:#468604}
.cc-result.cc-loss{background:#ffe6e6;color:#bb3333}

.cc-shell.cc-gomoku .cc-frame{margin-inline:0;padding:5.1% 1.8% 1.8% 5.1%;border:2px solid #cb9957;border-radius:16px;
  color:#774921;background:repeating-linear-gradient(3deg,#8d51110b 0 1px,transparent 2px 7px),
  radial-gradient(ellipse at 36% 22%,#ffedc2,#edbf7a);box-shadow:inset 0 2px 3px #fff5d9b3,0 4px 0 #b98543,0 9px 18px #6b48121a}
.cc-shell.cc-gomoku .cc-grid{aspect-ratio:1;grid-template-columns:repeat(15,minmax(0,1fr));grid-template-rows:repeat(15,minmax(0,1fr));
  font:600 clamp(8px,1.45cqw,12px)/1 system-ui,sans-serif;border-radius:0;box-shadow:none}
.cc-shell.cc-gomoku .cc-grid:before{content:'';position:absolute;inset:calc(100% / 30);pointer-events:none;
  background:linear-gradient(90deg,#885827 1px,transparent 1px),linear-gradient(#885827 1px,transparent 1px);
  background-size:calc(100% / 14) calc(100% / 14);box-shadow:1px 1px 0 #885827}
.cc-shell.cc-gomoku .cc-grid .gm-cell{background:transparent;border-radius:50%;box-shadow:none;touch-action:manipulation}
.cc-gomoku .gm-col,.cc-gomoku .gm-row{position:absolute;display:grid;place-items:center;pointer-events:none}
.cc-gomoku .gm-col{top:-65%;height:67%;width:100%}.cc-gomoku .gm-row{left:-76%;width:77%;height:100%}
.cc-gomoku .gm-star:before{content:'';position:absolute;width:19%;aspect-ratio:1;border-radius:50%;background:#70411f}
.cc-shell .gm-stone{position:relative;flex:none;width:20px;aspect-ratio:1;border-radius:50%;pointer-events:none;
  box-shadow:0 2px 3px #663b135e,inset 0 -2px 2px #331c0f24,inset 0 1px 1px #ffffff55}
.cc-gomoku .gm-cell .gm-stone{width:87%}
.cc-shell .gm-black{background:radial-gradient(ellipse at 32% 23%,#727778,#3d4345 23%,#202527 52%,#0e1113 85%)}
.cc-shell .gm-white{background:radial-gradient(ellipse at 32% 23%,#fff,#fffdf5 43%,#ece8da 70%,#c8c1b3)}
.cc-gomoku .gm-last:after{content:'';position:absolute;inset:36%;background:#e55a35;border-radius:50%;box-shadow:0 0 0 1px #fffc}
.cc-gomoku .gm-auto:before{content:'';position:absolute;right:2%;bottom:2%;width:23%;aspect-ratio:1;border-radius:2px;
  background:#237767;box-shadow:0 0 0 1px white}
.cc-gomoku .gm-win .gm-stone{outline:clamp(1.5px,.24cqw,3px) solid #c24d25;outline-offset:1px}
@media (hover:hover){.cc-gomoku .gm-cell:not(:disabled):hover:after{content:'';position:absolute;inset:8%;border-radius:50%;
  border:1.5px solid #26614c;background:#39846940;pointer-events:none}}

.cc-shell .cc-hero:not([hidden])~.cc-frame{border-top-left-radius:0;border-top-right-radius:0}
.cc-tabs .cc-symbol .gm-stone{position:absolute;width:59%;top:8%;left:3%}
.cc-tabs .cc-symbol .gm-white{left:39%;top:32%;border:1px solid #b9ccdd}
.cc-symbol{position:relative}
.cc-side .cc-btn .gm-stone{width:25px}
.cc-guide .gm-example{display:flex;align-items:center;gap:6px;justify-content:center;margin:13px 0;padding:14px 0;border-radius:12px;
  background:linear-gradient(transparent 49%,#bf904b 49% 51%,transparent 51%),#ffe6b3}
.gm-example .gm-stone{width:clamp(20px,3.4cqw,33px)}
.cc-grid .cc-cell.cc-impact{z-index:2}
.cc-impact:before,.cc-shatter{position:absolute;inset:0;pointer-events:none}
.cc-impact:before{content:'';border-radius:50%;border:clamp(2px,.43cqw,5px) solid #69c2e7;opacity:0;animation:cc-ring .42s .12s ease-out}
.cc-danger.cc-impact:before{border-color:#fb6754;animation-duration:.55s}
.cc-shatter{z-index:5}
.cc-shatter i{position:absolute;left:50%;top:50%;width:var(--size);aspect-ratio:1;
  box-shadow:inset -1px -2px 0 #181f2936,0 2px 2px #273e5540;border-radius:50%;background:var(--chip);
  animation:cc-burst 1.17s var(--start) ease-out both}
.cc-shatter i:nth-child(3n){border-radius:28% 32% 50% 22%}
.cc-grid .cc-cell.cc-mate{z-index:5}
.cc-shatter .cc-crown{border-radius:0;clip-path:polygon(32% 0,68% 0,68% 29%,100% 29%,100% 66%,68% 66%,68% 100%,32% 100%,32% 66%,0 66%,0 29%,32% 29%)}
.cc-mate:before{animation-delay:.3s}
.cc-broken .cc-king-body{opacity:0}
.cc-mate .cc-king-body{transform-origin:40px 49px;animation:cc-break .38s ease-in-out both}
@keyframes cc-ring{from{opacity:1;transform:scale(.54)}to{opacity:0;transform:scale(1.56)}}
@keyframes cc-break{0%,45%{transform:none;opacity:1}72%{transform:scale(1.19) rotate(-5deg)}
  86%{transform:scale(1.15) rotate(4deg);opacity:1}100%{transform:translateY(-9px) scale(.12);opacity:0}}
@keyframes cc-burst{
  0%{opacity:0;transform:translate(-50%,-50%) scale(.45)}
  4%{opacity:1}
  15%{transform:translate(var(--dx),var(--dy)) rotate(110deg);animation-timing-function:ease-in}
  35%,49%,84%{opacity:1;transform:translate(var(--end-x),var(--end-y)) rotate(213deg)}
  41%{transform:translate(var(--end-x),calc(var(--end-y) - 46%)) rotate(196deg)}
  100%{opacity:0;transform:translate(var(--end-x),var(--end-y)) rotate(222deg) scale(.45)}}
@container (max-width:700px){
 .cc-wrap{grid-template-columns:minmax(0,1fr);gap:16px}.cc-side{gap:12px}
 .cc-card{padding:13px}.cc-room{min-height:278px}.cc-head{margin-bottom:12px}
 .cc-grid .cc-disc{font-size:clamp(15px,5.65cqw,37px)}.cc-status h3{font-size:18px}
 .cc-actions .cc-btn{padding:6px 8px}.cc-seat{font-size:13px}
 .cc-tabs button{font-size:14px;gap:6px;padding:5px;min-height:42px}
 .cc-tabs .cc-symbol{width:27px;height:27px}.cc-symbol .cc-disc{width:23px;height:23px;font-size:14px}
}
@container (max-width:480px){
 .cc-tabs{gap:3px;padding:4px;border-radius:16px}.cc-tabs button{border-radius:12px;gap:4px;font-size:13px;padding:3px}
 .cc-tabs button[data-active=true]:after{width:5px;height:5px;right:4px;top:6px}
 .cc-speech{font-size:14px;padding:7px 10px;border-radius:14px;max-width:57%}
 .cc-hero{padding:0 2%;gap:13px}.cc-friend{height:auto;width:25%}
 .cc-west :is(.cc-rank,.cc-file){display:none}
 .cc-foot{gap:8px}.cc-foot .cc-btn{padding:5px 9px}.cc-seat{gap:3px}
 .cc-chip{padding:2px 6px}.cc-seat .cc-disc,.cc-seat .cc-piece{width:22px;height:22px}
 .cc-choices .cc-btn .cc-piece{width:32px;height:32px}
}
@container (max-width:345px){.cc-tabs .cc-symbol{display:none}.cc-seat{font-size:12px}.cc-foot .cc-btn{padding:4px 7px}}
`;

// 圆底、受光面、嵌线和高光分层绘制，全程使用棋盘坐标，不加载棋子字体。
// 王身遮住底座的断面。被将死时仅击碎上层，底部的轮廓和阴影始终留在原格。
const kingBase = [
  ['base','M24 50L31 45L38 49L46 44L56 50V56C56 74 24 74 24 56Z'],
  ['eye','M24 54H56V60Q40 70 24 60Z'],
  ['body','M26 50L31 47L39 51L46 46L54 50L47 55L40 53L34 57Z'],
  ['edge','M24 51L34 58L40 54L47 56L56 50']
];
const marks = {
  p: [
    ['base','M31 37L23 51C17 62 27 70 40 70S63 62 57 51L49 37Z'],
    ['eye','M29 40Q40 49 51 40L48 35H32Z'],
    ['base','M40 12A13.6 13.6 0 1 0 40 39.2A13.6 13.6 0 1 0 40 12Z'],
    ['gloss','M36 17A5.3 5.3 0 1 1 36 27.6A5.3 5.3 0 1 1 36 17Z']
  ],
  n: [
    ['base','M23 20V9Q23 1 29 6L35 11Q41 8 52 9C62 9 67 15 67 25V55C69 75 25 76 26 56Q26 48 31 43C16 51 6 37 13 30Z'],
    ['gloss','M27 10L34 15Q40 11 52 12C60 12 64 16 64 24C60 19 53 19 47 19Q38 18 34 22Z'],
    ['shine','M25 24L16 32'],
    ['eye','M35 27Q37.5 25 40 27V32Q37.5 35 35 32ZM29 42Q31 39 34 40Q42 46 54 38Q58 37 57 41Q43 52 32 44Z']
  ],
  r: [
    ['base','M23 34H57L59 56C61 75 19 75 21 56Z'],
    ['eye','M22 39H58L58.5 47Q40 56 21.5 47Z'],
    ['base','M16 23Q16 15 22 14H25Q28 14 28 18V21L31 20V13Q31 8 36 8H44Q49 8 49 13V20L52 21V18Q52 14 55 14H58Q64 15 64 23V32C64 52 16 52 16 32Z'],
    ['gloss','M18 24Q19 17 24 17L28 24L34 21V13Q40 11 46 13V21L52 24L56 17Q61 17 62 24Q62 38 40 38Q18 38 18 24Z'],
    ['eye','M27 28Q27 21 40 21Q53 21 53 28Q53 34 40 34Q27 34 27 28Z']
  ],
  b: [
    ['base','M24 48H56V56C56 75 24 75 24 56Z'],
    ['eye','M24 52H56V58Q40 70 24 58Z'],
    ['base','M35 12Q40 9 45 12L54 24L46 38L60 29C77 48 57 60 40 60C21 60 8 46 19 31Z'],
    ['shine','M25 35L36 21'],
    ['base','M40 2A7 6 0 1 0 40 14A7 6 0 1 0 40 2Z'],
    ['gloss','M39 4A3 2.5 0 1 0 39 9A3 2.5 0 1 0 39 4Z']
  ],
  q: [
    ['base','M25 43H55V57C55 74 25 74 25 57Z'],
    ['eye','M25 50H55V59Q40 70 25 59Z'],
    ['base','M25 52Q23 39 8 26Q3 19 11 19L21 20L20 12Q20 7 26 10L33 14L37 8Q40 3 43 8L47 14L54 10Q60 7 60 12L59 20L69 19Q77 19 72 26Q57 39 55 52Q40 63 25 52Z'],
    ['gloss','M12 23L24 24L23 12L34 18L40 10L46 18L57 12L56 24L68 23L56 35Q40 21 24 35Z'],
    ['eye','M22 30Q40 13 58 30L51 37Q40 27 29 37Z'],
    ['gloss','M40 45L45 49V54L40 57L35 54V49Z']
  ],
  k: [
    ['base','M40 23C12 8 0 28 12 42L24 55Q40 67 56 55L68 42C80 28 68 8 40 23Z'],
    ['gloss','M26 52Q20 42 31 42L40 46L49 42Q60 42 54 52Q40 65 26 52Z'],
    ['gloss','M28 21Q40 26 52 21Q57 33 40 33Q23 33 28 21Z'],
    ['eye','M35 7Q35 5 38 5H42Q45 5 45 7V12H50Q53 12 53 15V19Q53 22 50 22H45V27Q45 30 42 30H38Q35 30 35 27V22H30Q27 22 27 19V15Q27 12 30 12H35Z'],
    ['body','M38 8H42V15H50V19H42V27H38V19H30V15H38Z']
  ]
};
const footprint = {p:22,n:23,r:22,b:19,q:18,k:19};
const western = {p:'兵',r:'车',n:'马',b:'象',q:'后',k:'王'};
const eastern = {K:'帅',A:'仕',B:'相',N:'马',R:'车',C:'炮',P:'兵',k:'将',a:'士',b:'象',n:'马',r:'车',c:'砲',p:'卒'};
const guides = {
  chess: {
    p:'向前走一格，首次可走两格。吃子走斜前方，抵达底线后升变。',
    n:'沿一个方向走两格再拐一格。可以跳过其他棋子。',
    b:'沿斜线走任意格，始终停留在同色格上。',
    r:'沿横线或竖线走任意格，不能越过其他棋子。',
    q:'横、竖、斜都能走，距离不限，不能越过其他棋子。',
    k:'通常向周围走一格，不能走进对手的攻击范围。易位时选王，再点王的终点。',
  },
  xiangqi: {
    p:'每次向前一步。过河后还能横走一步，不能后退。',
    n:'走日字，直走一步的方向若紧挨其他棋子，就会被蹩住马腿。',
    b:'走田字，田字中心不能有棋子。不能过河。',
    r:'沿横线或竖线走，路上不能有其他棋子。',
    c:'平时像车一样走，吃子时必须隔着一枚棋子。',
    a:'留在九宫内，每次沿斜线走一步。',
    k:'留在九宫内，每次横走或竖走一步。将帅不能照面。',
  },
};
function preview(east) {
  const pieces = {};
  const row = (rank, text) => [...text].forEach((piece,file) => {
    if (piece !== '.') pieces['abcdefghi'[file] + rank] = piece;
  });
  if (east) {
    row(0,'RNBAKABNR'); row(2,'.C.....C.'); row(3,'P.P.P.P.P');
    row(9,'rnbakabnr'); row(7,'.c.....c.'); row(6,'p.p.p.p.p');
  } else {
    row(1,'RNBQKBNR'); row(2,'PPPPPPPP'); row(7,'pppppppp'); row(8,'rnbqkbnr');
  }
  return pieces;
}

export default { panels: { chess: { async mount(ctx) {
  const {root} = ctx, doc = root.ownerDocument;
  function el(tag, cls = '', text = '') {
    const node = doc.createElement(tag);
    node.className = cls;
    node.textContent = text;
    return node;
  }
  const div = (cls, text) => el('div', cls, text);
  const span = text => el('span', '', text);
  function button(label, fn, cls = '') {
    const b = el('button', 'cc-btn ' + cls, label);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }
  function svg(tag, attrs) {
    const node = doc.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key,value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  }
  // 窗外只占棋盘右上角，给角色和长句留出空间。
  function harbor() {
    const scene = svg('svg',{class:'cc-harbor',viewBox:'0 0 440 124','aria-hidden':'true',preserveAspectRatio:'xMaxYMax meet'});
    const path = (fill,d) => scene.append(svg('path',{fill,d}));
    scene.append(svg('circle',{cx:389,cy:35,r:24,fill:'#ffe6a3'}));
    path('#ffffff','M280 39q0-9 14-10c4-17 29-18 34 1q12-1 14 9z M381 48q0-9 16-10c4-18 27-15 29-2q12 0 17 12z');
    path('#b7dfef','M221 102Q274 78 329 93Q344 98 374 91Q412 77 440 84V124H221Z');
    path('#94d6ef','M73 124Q170 116 214 101T352 98Q411 102 440 94V124Z');
    path('#ffffff','M299 97h42q-11-23-11-38z M338 59l2 35h19z');
    path('#f39e77','M338 59v-9l15 4z M296 100h68l-8 9h-50z');
    path('#64b8dc','M92 124Q145 98 265 108T440 103V124Z');
    path('#8fd6ed','M169 124Q253 105 321 115T440 112V124Z');
    scene.append(svg('path',{d:'M351 110h18m-56 6h17m69-13h13m-177 10h27',fill:'none',stroke:'white','stroke-width':2,'stroke-linecap':'round'}));
    scene.append(svg('path',{d:'M347 26q7 0 10 6q3-7 10-8m-51 -6q5 0 7 4q1-5 7-5',fill:'none',stroke:'#6aa3c2','stroke-width':2.5,'stroke-linecap':'round'}));
    return scene;
  }
  const app = div('cc-shell'), head = div('cc-head'), tabs = div('cc-tabs');
  tabs.setAttribute('role','group');
  tabs.setAttribute('aria-label','选择棋种');
  head.append(tabs);
  const wrap = div('cc-wrap'), left = div('cc-left'), side = div('cc-side'), seats = div('cc-seats');
  const frame = div('cc-frame'), grid = div('cc-grid'), foot = div('cc-foot'), promote = div('cc-promote');
  frame.append(grid, promote);
  promote.hidden = true;
  promote.setAttribute('role','dialog');
  promote.setAttribute('aria-label','选择升变棋子');
  const status = div('cc-card cc-status'), history = div('cc-card cc-history'), sheet = div('cc-sheet');
  const note = div('cc-note'), heading = el('h3'), hint = div('cc-sub'), actions = div('cc-actions');
  const headingRow = div('cc-heading');
  const difficultyInfo='困难模式下，鱼鱼会想得更久，可能消耗更多 token。只对本局生效，不影响普通聊天。\n[哦鲸鲸开始雷霆大思考吧！]';
  const difficulty=button('困难模式',()=>{
    if (busy || disposed || !state || state.modelEnabled===false) return;
    if (state.status==='playing') return void act('difficulty',{hard:!state.hard});
    startHard=!startHard;
    updateOptions();
  });
  difficulty.className='cc-hard';
  difficulty.setAttribute('role','switch');
  difficulty.setAttribute('aria-description',difficultyInfo);
  difficulty.title=difficultyInfo;
  headingRow.append(heading,difficulty);
  note.setAttribute('role','alert');
  heading.setAttribute('aria-live','polite');
  hint.setAttribute('aria-live','polite');
  const moveLabel=span(''), moveTime=span('');
  moveTime.setAttribute('role','timer');
  moveTime.setAttribute('aria-live','off');
  status.append(headingRow,hint,actions);
  const help = div('cc-card cc-help'), guide = div('cc-card cc-guide'), room = div('cc-card cc-room'), log = div('cc-log');
  const label = el('strong'), title = div('cc-flex cc-chat-head'), form = el('form','cc-compose');
  const input = el('textarea'), submit = el('button','cc-btn cc-primary','发送');
  const chatHint=el('span','cc-chat-hint');
  chatHint.setAttribute('role','status');
  title.append(label,chatHint);
  input.rows = 2;
  input.placeholder = '说点什么…';
  input.maxLength = 240;
  input.setAttribute('aria-label','棋局聊天');
  submit.type = 'submit';
  log.setAttribute('role','log');
  form.append(input,submit);
  room.append(title,log,form);
  const hero = div('cc-hero'), speech = div('cc-speech'), talk = span(''), friend = div('cc-friend');
  const result = div('cc-result');
  const undoWait=div('cc-undo-wait'), undoStatus=div('cc-undo-status');
  undoWait.setAttribute('role','dialog');
  undoWait.setAttribute('aria-live','polite');
  undoWait.hidden=true;
  frame.append(undoWait,undoStatus);
  undoStatus.setAttribute('role','status');
  undoStatus.setAttribute('aria-atomic','true');
  speech.append(talk);
  hero.append(harbor(),friend,speech);
  left.append(note,hero,seats,frame,result,foot);
  side.append(status,help,guide,history,room);
  wrap.append(left,side);
  app.append(el('style','',CSS),head,wrap);
  root.replaceChildren(app);
  let state, kind = '', east = false, gomoku = false, first = 'player', reversed = false, selected = '', confirming = '';
  let startHard = false, statusRev = 0, writeEpoch = 0;
  let drag, ignoreClick = false, dropped = '';
  let busy = false, disposed = false, polling = false, lastPoll = 0, waitUntil = 0;
  const cells = new Map();
  const name = () => state.modelEnabled === false ? '电脑' : state.name || '鱼鱼';
  const color = light => gomoku ? (light ? '黑' : '白') : light ? (east ? '红' : '白') : '黑';
  const light = code => code.toUpperCase() === code;
  const titleOf = code => color(light(code)) + (east ? eastern[code] : western[code.toLowerCase()]);
  const pendingUndo = s => s?.undoRequest?.status==='pending';
  const myTurn = () => state.status === 'playing' && state.turn === 'player' && !pendingUndo(state);
  const files = 'abcdefghi';
  const win = doc.defaultView;
  const undoResults=new Map();
  let reactionTimer, impactTimer, toastTimer;
  ctx.own({dispose(){
    disposed=true;
    win.clearTimeout(toastTimer);
    cancelDrag();
    win.clearTimeout(reactionTimer);
    win.clearTimeout(impactTimer);
  }});

  const checkmate = () => kind==='chess' && state.status==='finished' && state.reason==='将死';

  // 只在新走的一手播放。清理特效时不改变由终局决定的底座和王身。
  function impact(cell, mate, white) {
    if (!cell) return;
    cell.classList.add('cc-impact');
    let burst;
    if (mate) {
      cell.classList.add('cc-mate');
      burst=div('cc-shatter');
      burst.setAttribute('aria-hidden','true');
      const colors=white ? ['#fff','#dce9ed','#b3c7d2','#f6ffff'] : ['#353537','#4c4c50','#29292d','#71717b'];
      const size=cell.clientWidth;
      for (let i=1;i<16;i++) {
        const chip=el('i',i===1?'cc-crown':'');
        const x=Math.cos(i*2.4)*size*(.31+i%5*.07);
        const y=-.31-((i*7)%11)*.044;
        const landing=Math.sin(i*2.4)*(.21+i%4*.066);
        for (const [key,val] of Object.entries({
          chip:colors[i%4], size:(i===1 ? 29 : 8+i*5%16)+'%', start:(310+i*17%56)+'ms',
          dx:'calc(-50% + '+x*.63+'px)', dy:'calc(-50% + '+y*size+'px)',
          'end-x':'calc(-50% + '+x+'px)', 'end-y':'calc(-50% + '+landing*size+'px)',
        })) chip.style.setProperty('--'+key,val);
        burst.append(chip);
      }
      cell.append(burst);
    }
    win.clearTimeout(impactTimer);
    impactTimer=win.setTimeout(()=>{
      cell.classList.remove('cc-mate','cc-impact');
      burst?.remove();
    },mate ? 1750 : 700);
  }
  function matchFeedback(prev) {
    const s=state, move=s.moves.at(-1);
    const fresh=prev && prev.id===s.id && prev.moves.length+1===s.moves.length;
    if (prev?.id!==s.id || fresh || prev?.status!==s.status) {
      win.clearTimeout(reactionTimer);
      friend.classList.remove('cc-joy','cc-surprise');
    }
    if (!fresh) return;
    const capture=!!move.captured;
    const mate=checkmate();
    if (!win.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (mate || (s.check && s.status==='playing')) {
        const white=s.moves.length%2===0;
        const king=Object.keys(s.board).find(at=>s.board[at]===(white?'K':'k'));
        impact(cells.get(king),mate,white);
      } else if (capture && s.status==='playing') impact(cells.get(move.at.slice(2,4)),false);
    }
    if (move.by==='computer' || s.winner==='draw' || !(capture || s.check || s.winner)) return;
    const happy=s.winner ? s.winner==='assistant' : move.by==='assistant';
    friend.classList.add(happy?'cc-joy':'cc-surprise');
    reactionTimer=win.setTimeout(()=>friend.classList.remove('cc-joy','cc-surprise'),1900);
  }

  function piece(code,type=kind) {
    if (type==='gomoku') return div('gm-stone '+(light(code)?'gm-black':'gm-white'));
    const cls = light(code) ? '' : ' cc-black';
    if (type==='xiangqi') {
      const disc = div('cc-disc' + cls);
      disc.dataset.glyph = eastern[code];
      disc.setAttribute('aria-hidden','true');
      return disc;
    }
    const kind = code.toLowerCase();
    const icon = svg('svg',{viewBox:'0 0 80 80',class:'cc-piece' + cls,'aria-hidden':'true'});
    icon.append(svg('ellipse',{cx:kind==='n'?46:40,cy:64,rx:footprint[kind],ry:13,fill:'#353538',opacity:.13}));
    let body=icon;
    if (kind==='k') {
      const base=svg('g',{class:'cc-king-base'});
      for (const [part,d] of kingBase) base.append(svg('path',{class:'cc-' + part,d}));
      body=svg('g',{class:'cc-king-body'});
      icon.append(base,body);
    }
    for (const [part,d] of marks[kind]) body.append(svg('path',{class:'cc-' + part,d}));
    return icon;
  }

  function riverBoard() {
    const lines = svg('svg',{class:'cc-lines',viewBox:'0 0 900 1000','aria-hidden':'true'});
    let net = 'M50 50V950M850 50V950M350 50L550 250M550 50L350 250M350 750L550 950M550 750L350 950';
    for (let y=50;y<=950;y+=100) net += 'M50 ' + y + 'H850';
    for (let x=150;x<=750;x+=100) net += 'M' + x + ' 50V450M' + x + ' 550V950';
    for (const y of [250,350,650,750]) for (const x of (y===250 || y===750 ? [150,750] : [50,250,450,650,850])) {
      for (const dx of [-1,1]) for (const dy of [-1,1]) {
        if (x+dx < 50 || x+dx > 850) continue;
        net += 'M' + (x+dx*23) + ' ' + (y+dy*7) + 'h' + (-dx*16) + 'v' + (dy*16);
      }
    }
    lines.append(svg('rect',{x:42,y:42,width:816,height:916,fill:'none',stroke:'#a86d32','stroke-width':4}));
    const ripples = 'M365 496q12 -10 24 0t24 0t24 0t24 0t24 0t24 0t24 0 M389 510q12 -10 24 0t24 0t24 0t24 0t24 0';
    lines.append(svg('path',{d:ripples,stroke:'#ba8143',opacity:.55,'stroke-width':3,fill:'none','stroke-linecap':'round'}));
    lines.append(svg('path',{d:net,stroke:'#895524','stroke-width':2.1,fill:'none'}));
    for (const [x,legend] of [[250,'楚 河'],[650,'汉 界']]) {
      const text = svg('text',{x,y:520,'text-anchor':'middle',fill:'#895524','font-family':'STKaiti,KaiTi,SimSun,serif','font-size':57,'font-weight':700});
      text.textContent = legend;
      lines.append(text);
    }
    return lines;
  }

  function highlight() {
    const valid = new Set(selected ? state.legal.filter(at=>at.startsWith(selected)).map(at=>at.slice(2,4)) : []);
    for (const [at,cell] of cells) {
      cell.classList.toggle('cc-target',valid.has(at));
      cell.classList.toggle('cc-capture',valid.has(at) && !!state.board[at]);
      cell.classList.toggle('cc-selected',selected===at);
      cell.setAttribute('aria-pressed',String(selected===at));
      cell.setAttribute('aria-label',cell.title + (valid.has(at) ? ' 可落子' : ''));
    }
    if (myTurn() && !confirming) hint.textContent = selected ? titleOf(state.board[selected]) + ' · ' + selected + ' 可走 ' + valid.size + ' 处' :
      '点选或拖动己方棋子，走到标记的位置。';
  }
  function cancelPromotion() {
    dropped = '';
    promote.hidden = true;
    grid.inert = false;
    cells.get(selected)?.focus({preventScroll:true});
  }
  function pick(at) {
    if (disposed || busy || !myTurn() || !promote.hidden || confirming) return;
    if (selected && selected !== at) {
      const choices = state.legal.filter(uci=>uci.startsWith(selected + at));
      if (choices.length === 1) return void act('move',{at:choices[0]});
      if (choices.length > 1) {
        const card = div('cc-prompt'), buttons = div('cc-choices');
        card.append(el('strong','','选择升变棋子'),buttons,button('取消',cancelPromotion));
        for (const dest of choices) {
          const b = button(western[dest[4]],()=>{ cancelPromotion(); void act('move',{at:dest}); });
          b.prepend(piece(first==='player' ? dest[4].toUpperCase() : dest[4]));
          buttons.append(b);
        }
        promote.replaceChildren(card);
        promote.hidden = false;
        grid.inert = true;
        buttons.firstElementChild.focus({preventScroll:true});
        return;
      }
    }
    if (selected===at) selected='';
    else if (state.legal.some(uci=>uci.startsWith(at))) selected=at;
    highlight();
  }
  app.addEventListener('keydown',event=>{
    if (event.key === 'Escape') {
      cancelDrag();
      if (!promote.hidden) cancelPromotion();
      else if (confirming) { confirming=''; render(); }
      else if (selected) { selected=''; highlight(); }
    }
  });

  // 只捕获可动棋子。用当前视角下实际命中的格子判定落点，翻转后无需转换坐标。
  const hit = event => {
    const cell = grid.getRootNode().elementFromPoint(event.clientX,event.clientY)?.closest('.cc-cell');
    return cell && grid.contains(cell) && cell.classList.contains('cc-target') ? cell : null;
  };
  function cancelDrag() {
    if (!drag) return;
    const {node,id,over} = drag;
    drag = null;
    over?.classList.remove('cc-over');
    node.classList.remove('cc-lift');
    node.style.removeProperty('--dx');
    node.style.removeProperty('--dy');
    if (node.hasPointerCapture(id)) node.releasePointerCapture(id);
  }
  grid.addEventListener('pointerdown',event=>{
    if (!event.isPrimary || event.button!==0) return;
    ignoreClick = false;
    const node = event.target.closest('.cc-origin');
    if (!node || busy || disposed || confirming || !promote.hidden || !myTurn()) return;
    const id = event.pointerId;
    node.setPointerCapture(id);
    drag = {node,id,x:event.clientX,y:event.clientY};
  });
  grid.addEventListener('pointermove',event=>{
    if (event.pointerId!==drag?.id) return;
    const {node,x,y} = drag;
    if (!ignoreClick) {
      if (Math.hypot(event.clientX-x,event.clientY-y)<6) return;
      ignoreClick = true;
      selected = node.dataset.at;
      highlight();
      node.classList.add('cc-lift');
    }
    const r = node.getBoundingClientRect();
    node.style.setProperty('--dx',(event.clientX-r.left-r.width/2)+'px');
    node.style.setProperty('--dy',(event.clientY-r.top-r.height/2)+'px');
    drag.over?.classList.remove('cc-over');
    drag.over = hit(event);
    drag.over?.classList.add('cc-over');
  });
  grid.addEventListener('pointerup',event=>{
    if (event.pointerId!==drag?.id) return;
    const dest = ignoreClick && hit(event);
    cancelDrag();
    if (dest) {
      dropped = selected + dest.dataset.at;
      pick(dest.dataset.at);
    }
  });
  for (const type of ['pointercancel','lostpointercapture']) grid.addEventListener(type,event=>{
    if (event.pointerId===drag?.id) cancelDrag();
  });

  function drawGomoku() {
    const cols = 'ABCDEFGHIJKLMNO';
    const coord = (x,y) => cols[reversed ? 14-x : x] + String(reversed ? 15-y : y+1);
    const stones = new Map(state.moves.map(m => [m.at,m]));
    const wins = new Set(state.line || []);
    const stars = new Set(['D4','D12','H8','L4','L12']);
    const last = state.moves.at(-1)?.at;
    const black = (state.first || first)==='player';
    const active = grid.getRootNode().activeElement;
    const restore = grid.contains(active) ? active.dataset.at : '';
    const playable = myTurn() && !confirming;
    const fragment = doc.createDocumentFragment();
    let focus;
    cells.clear();
    for (let y=0;y<15;y++) for (let x=0;x<15;x++) {
      const at = coord(x,y), move = stones.get(at);
      const cell = el('button','cc-cell gm-cell');
      cell.type='button';
      cell.dataset.at=at;
      cell.disabled=!!move || !playable;
      cell.tabIndex=-1;
      if (y===0) cell.append(el('span','gm-col',at[0]));
      if (x===0) cell.append(el('span','gm-row',at.slice(1)));
      if (stars.has(at)) cell.classList.add('gm-star');
      if (wins.has(at)) cell.classList.add('gm-win');
      let label = at;
      if (move) {
        const dark = (move.by==='player')===black;
        const auto = move.by==='computer';
        const who = auto ? '电脑代下' : move.by==='player' ? '你' : name();
        cell.append(div('gm-stone ' + (dark ? 'gm-black' : 'gm-white') +
          (at===last ? ' gm-last' : '') + (auto ? ' gm-auto' : '')));
        label += (dark ? ' 黑棋' : ' 白棋') + ' · ' + who +
          (at===last ? ' · 上一手' : '') + (wins.has(at) ? ' · 连五' : '');
      } else if (playable) {
        if (!focus || at==='H8') focus=cell;
        cell.addEventListener('click',()=>{
          if (!busy && !disposed && !confirming && myTurn()) void act('move',{at});
        });
        cell.addEventListener('keydown',event=>{
          const step = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
          if (!step) return;
          event.preventDefault();
          for (let i=1;i<15;i++) {
            const nx=x+i*step[0], ny=y+i*step[1];
            if (nx<0 || nx>14 || ny<0 || ny>14) break;
            const next=cells.get(coord(nx,ny));
            if (next.disabled) continue;
            next.focus();
            break;
          }
        });
        cell.addEventListener('focus',()=>{
          if (focus) focus.tabIndex=-1;
          focus=cell;
          cell.tabIndex=0;
        });
      }
      cell.title=label;
      cell.setAttribute('aria-label',label);
      cells.set(at,cell);
      fragment.append(cell);
    }
    grid.replaceChildren(fragment);
    if (focus) focus.tabIndex=0;
    if (restore) cells.get(restore)?.focus({preventScroll:true});
  }

  function drawBoard() {
    cancelDrag();
    if (gomoku) return drawGomoku();
    const size = east ? 9 : 8, height = east ? 10 : 8, offset = east ? 0 : 1;
    const started = state.status === 'playing' || state.status === 'finished';
    const pieces = started ? state.board : preview(east);
    const previous = state.moves.at(-1)?.at;
    const flip = ((started ? state.first : first) === 'assistant') !== reversed;
    const last = doc.activeElement?.dataset?.at;
    const inCheck = state.moves.length % 2 === 0 ? 'K' : 'k';
    const brokenKing = checkmate() ? inCheck : null;
    cells.clear();
    grid.replaceChildren();
    if (east) grid.append(riverBoard());
    let focus;
    const xAt = col => files[flip ? size-1-col : col];
    const yAt = row => (flip ? row : height-1-row) + offset;
    const origins = new Set(state.legal.map(move=>move.slice(0,2)));
    for (let y=0;y<height;y++) for (let x=0;x<size;x++) {
      const at = xAt(x)+yAt(y), code = pieces[at];
      const node = el('button','cc-cell');
      node.type = 'button';
      node.title = at + (code ? ' ' + titleOf(code) : '');
      node.dataset.at = at;
      node.tabIndex = -1;
      node.disabled = !myTurn();
      if (myTurn() && origins.has(at)) node.classList.add('cc-origin');
      if (x === 0) node.append(el('span','cc-rank',String(yAt(y))));
      if (y === height-1) node.append(el('span','cc-file',xAt(x)));
      if (!east && (x+y)%2) node.classList.add('cc-dark');
      if (previous && (previous.slice(0,2)===at || previous.slice(2,4)===at)) node.classList.add('cc-last');
      if (code) node.append(piece(code));
      if (code && code===brokenKing) {
        node.classList.add('cc-broken');
        node.title+='（已将死，保留底座）';
      }
      if (state.check && code===inCheck) node.classList.add('cc-danger');
      if (myTurn() && ((!focus && origins.has(at)) || at===last)) focus=node;
      node.addEventListener('click',event=>{
        if (ignoreClick && event.detail) return;
        dropped='';
        pick(at);
      });
      node.addEventListener('keydown',event=>{
        const step = {ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[event.key];
        if (!step) return;
        event.preventDefault();
        const dest = cells.get(xAt(x+step[0])+yAt(y+step[1]));
        if (dest) { node.tabIndex=-1; dest.tabIndex=0; dest.focus(); }
      });
      cells.set(at,node);
      grid.append(node);
    }
    if (focus) focus.tabIndex=0;
    if (last) cells.get(last)?.focus({preventScroll:true});
    highlight();
  }

  // 以当前视角下的棋格实测位置为准。首次进入、悔棋、旧谱重载和聊天刷新都不补播。
  function animateMove(prev) {
    if (east || gomoku || !prev || prev.id!==state.id || state.moves.length!==prev.moves.length+1 ||
        doc.defaultView.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const move = state.moves.at(-1).at;
    const from = move.slice(0,2), to = move.slice(2,4);
    const glide = (a,b) => {
      const origin = cells.get(a)?.getBoundingClientRect();
      const cell = cells.get(b), unit = cell?.querySelector('.cc-piece');
      if (!origin || !unit?.animate) return;
      const end = cell.getBoundingClientRect();
      const dx = origin.left - end.left, dy = origin.top - end.top;
      cell.style.zIndex = '1';
      const effect = unit.animate([
        {transform:'translate('+dx+'px,'+dy+'px)'},
        {transform:'translate('+(dx*.44)+'px,'+(dy*.44-7)+'px) scale(1.08)',offset:.48},
        {transform:'translateY(1px) scale(.96)',offset:.88},
        {transform:'none'},
      ], {duration:240,easing:'cubic-bezier(.22,.6,.5,1)'});
      effect.onfinish = effect.oncancel = () => { cell.style.zIndex=''; };
    };
    if (dropped!==from+to) glide(from,to);
    dropped='';
    if (prev.board[from]?.toLowerCase()==='k' && from[0]==='e' && ['c','g'].includes(to[0])) {
      glide((to[0]==='c'?'a':'h')+to[1], (to[0]==='c'?'d':'f')+to[1]);
    }
  }

  function drawGuide() {
    if (gomoku) {
      const example = div('gm-example');
      example.setAttribute('aria-hidden','true');
      for (let i=0;i<5;i++) example.append(piece('P'));
      guide.replaceChildren(el('strong','','怎样连成五子？'),example,
        div('cc-sub','黑先白后，交替在交叉点落子。横、竖或斜向先连成五颗或更多就赢了。没有禁手。'));
      return;
    }
    const tips = east ? guides.xiangqi : guides.chess;
    const tiles = div('cc-tiles'), info = div('cc-sub');
    info.setAttribute('aria-live','polite');
    const show = key => {
      const glyph = east ? eastern[key.toUpperCase()] : western[key];
      info.textContent = glyph + ' · ' + tips[key];
      for (const item of tiles.children) {
        item.classList.toggle('cc-chosen',item.dataset.piece===key);
        item.setAttribute('aria-pressed',String(item.dataset.piece===key));
      }
    };
    for (const key of Object.keys(tips)) {
      const b = button('',()=>show(key));
      b.dataset.piece=key;
      b.setAttribute('aria-label',(east ? eastern[key.toUpperCase()] : western[key]) + '的走法');
      b.append(piece(east ? key.toUpperCase() : key));
      tiles.append(b);
    }
    guide.replaceChildren(el('strong','','棋子怎么走？'),tiles,info);
    show('p');
  }
  function drawHistory(prev) {
    if (history.hidden) return;
    const oldTop = sheet.scrollTop;
    const reading = prev?.id === state.id && sheet.scrollHeight - sheet.clientHeight - oldTop > 10;
    const cap = div('cc-flex'), assisted = state.moves.filter(m=>m.by==='computer').length;
    cap.append(el('strong','','棋谱'),div('cc-sub', assisted ? '电脑代下 ' + assisted + ' 手' : '已走 ' + state.moves.length + ' 手'));
    history.replaceChildren(cap,sheet);
    sheet.replaceChildren();
    if (!state.moves.length) sheet.append(div('cc-sub','落子后会在这里自动记谱。'));
    // 走棋记录只在变更时重建。焦点留在最新一步，上翻时保持位置。
    for (let i=0;i<state.moves.length;i+=2) {
      const row = div('cc-move');
      row.append(span((i/2+1)+'.'));
      for (const m of state.moves.slice(i,i+2)) {
        const item = span((m.by==='computer' ? '✦ ' : '') + (m.label || m.at));
        item.className = m===state.moves.at(-1) ? 'cc-current' : 'cc-played';
        item.title = (m.by==='computer' ? '电脑代下' : m.by==='assistant' ? name() : '你') + ' · ' + m.at;
        row.append(item);
      }
      sheet.append(row);
    }
    sheet.scrollTop = reading ? oldTop : sheet.scrollHeight;
  }
  function drawChat(prev, sent) {
    if (room.hidden) return;
    const messages = state.chat;
    let top;
    if (!sent && prev?.id===state.id && log.scrollHeight - log.clientHeight - log.scrollTop > 12) {
      const kept = prev.chat.findIndex((_,i)=>prev.chat.slice(i).every((m,j)=>m.by===messages[j]?.by && m.text===messages[j].text));
      const anchor = log.children[kept];
      if (anchor) top = anchor.getBoundingClientRect().top - log.getBoundingClientRect().top;
    }
    label.textContent = '和' + name() + '聊棋';
    log.replaceChildren();
    if (!messages.length) log.append(div('cc-sub','边下边聊吧。'));
    for (const msg of messages) {
      const bubble = div('cc-bubble' + (msg.by==='player' ? ' cc-me' : ''),msg.text);
      bubble.setAttribute('aria-label',(msg.by==='player' ? '你' : name()) + '说 ' + msg.text);
      log.append(bubble);
    }
    if (top==null) log.scrollTop = log.scrollHeight;
    else log.scrollTop += log.firstElementChild.getBoundingClientRect().top - log.getBoundingClientRect().top - top;
  }
  function hideToast() {
    win.clearTimeout(toastTimer);
    undoStatus.replaceChildren();
    delete undoStatus.dataset.status;
  }
  function toastUndo(request) {
    hideToast();
    const theirs=request.by==='assistant';
    const messages={
      accepted:theirs?'你同意了，轮到'+name()+'重新走棋':name()+'同意了，已收回上一步',
      declined:theirs?'你拒绝了悔棋，棋局照旧':name()+'没有同意，棋局照旧',
      failed:'悔棋申请未完成',
    };
    if (!Object.hasOwn(messages,request.status)) return;
    const body=div('');
    body.append(el('strong','',messages[request.status]));
    if (request.text) body.append(span(request.text));
    const ms=Math.max(3500,Math.min(9000,(request.text?.length||0)*110));
    undoStatus.style.setProperty('--stay',ms+'ms');
    undoStatus.dataset.status=request.status;
    undoStatus.replaceChildren(body);
    toastTimer=win.setTimeout(hideToast,ms);
  }
  function drawUndo(request) {
    if (request?.status!=='pending') {
      undoWait.hidden=true;
      undoWait.replaceChildren();
      if (undoResults.has(kind)) {
        toastUndo(undoResults.get(kind));
        undoResults.delete(kind);
      } else if (!request) hideToast();
      return;
    }
    hideToast();
    const theirs=request.by==='assistant';
    const title=theirs?name()+'想悔棋':'已向'+name()+'申请悔棋';
    const card=div('cc-undo-card');
    card.append(div('cc-friend'),el('strong','',title));
    if (theirs) {
      const [own,reply]=request.moves || [];
      const detail=reply ? '同意后撤回'+name()+'的 '+own+' 和你的 '+reply :
        '同意后只撤回'+name()+'的 '+(own || '上一手');
      card.append(div('cc-undo-quote',request.text),el('small','',detail));
      const choices=div('cc-undo-actions');
      const answer=agree=>void act('answerUndo',{requestId:request.requestId,agree});
      choices.append(button('拒绝',()=>answer(false)),button('同意',()=>answer(true),'cc-primary'));
      card.append(choices);
    } else {
      const dots=div('cc-undo-dots');
      dots.setAttribute('aria-hidden','true');
      dots.append(el('i'),el('i'),el('i'));
      card.append(el('small','','棋局已暂停，正在等待答复'),dots);
    }
    undoWait.setAttribute('aria-label',title);
    undoWait.replaceChildren(card);
    undoWait.hidden=false;
  }
  // 计时只看本手开始时间，不随聊天、切桌和自动重试重置，也不为计时发网络请求。
  function tickMoveClock(now) {
    if (moveTime.hidden || moveTime.parentNode!==hint) return;
    const seconds=at=>Math.max(0,Math.floor((now-at)/1000));
    const elapsed=' · '+seconds(state.moveStartedAt)+' 秒';
    if (moveTime.textContent!==elapsed) moveTime.textContent=elapsed;
    const last=state.moveLastActivityAt;
    const detail=Number.isFinite(last) && last>=state.moveStartedAt
      ? '，最近收到模型输出是在 '+seconds(last)+' 秒前' : '';
    const titleText=moveLabel.textContent+detail;
    if (hint.title!==titleText) hint.title=titleText;
  }
  // 进度变化只更新文字，保留盘面、聊天滚动位置和未发出的文字。
  function updateOptions() {
    const live=state.status==='playing', model=state.modelEnabled!==false;
    const progress=state.chatHint || '';
    if (chatHint.textContent!==progress) chatHint.textContent=progress;
    difficulty.hidden=!model || !!confirming;
    difficulty.setAttribute('aria-checked',String(live ? !!state.hard : startHard));
    const waiting=live && model && !confirming && !pendingUndo(state) && state.turn==='assistant';
    hint.classList.toggle('cc-waiting',waiting);
    if (!waiting) {
      moveTime.hidden=true;
      delete hint.dataset.phase;
      hint.removeAttribute('title');
      return;
    }
    const phases={thinking:state.hard?'正在雷霆大思考中':'正在思考这一步…',
      recovering:state.hard?'困难模式重试中':'正在重新确认棋局…',stalled:'这步还没走成，可请对方接着下。'};
    const phase=state.moveStatus;
    const ask=actions.querySelector('.cc-ask');
    const active=phase==='thinking' || phase==='recovering';
    if (ask) ask.disabled=active;
    if (Object.hasOwn(phases,phase)) hint.dataset.phase=phase;
    else delete hint.dataset.phase;
    const message=state.moveHint || phases[hint.dataset.phase] || '可以等对方落子，或请电脑代下这一步。';
    if (hint.firstChild!==moveLabel) hint.replaceChildren(moveLabel,moveTime);
    if (moveLabel.textContent!==message) moveLabel.textContent=message;
    moveTime.hidden=!active || !Number.isFinite(state.moveStartedAt);
    if (moveTime.hidden) {
      moveTime.textContent='';
      hint.title=message;
    } else tickMoveClock(Date.now());
  }
  function render(prev = state, sent = false) {
    const s = state, live = s.status==='playing', ended = s.status==='finished', invited = s.status==='invited';
    const active = live || ended, model = s.modelEnabled!==false, mine = (active ? s.first : first)==='player';
    const pending=pendingUndo(s);
    difficulty.disabled=input.disabled=submit.disabled=pending;
    if (pending) {
      cancelDrag();
      selected=dropped='';
      promote.hidden=true;
      if (confirming!=='exit') confirming='';
    }
    grid.inert=pending || !promote.hidden;
    drawUndo(s.undoRequest);
    app.classList.toggle('cc-east',east);
    app.classList.toggle('cc-west',!east&&!gomoku);
    app.classList.toggle('cc-gomoku',gomoku);
    hero.hidden=!model;
    status.prepend(seats);
    drawTabs();
    const seat = (who,white) => {
      const node = div('cc-seat');
      node.append(piece(white?'K':'k'),span(who + ' · ' + color(white)));
      return node;
    };
    const next = myTurn() ? '轮到你了' : '轮到' + name() + '了';
    const won = s.winner==='draw' ? '和棋' : s.winner==='player' ? '你赢了' : name()+'获胜';
    result.hidden = !ended;
    if (!result.hidden) {
      result.className='cc-result'+(s.winner==='draw'?'':s.winner==='player'?' cc-win':' cc-loss');
      result.replaceChildren(el('strong','',won),span(s.reason+' · 共 '+s.moves.length+' 手'));
    }
    const badge = !active ? color(true)+'方先行' : ended ? s.reason || '已结束' : s.check ? '将军' :
      !model ? '本地练习' : '第 ' + (s.moves.length + 1) + ' 手';
    seats.replaceChildren(seat('你',mine), div('cc-chip ' + (live && s.check ? 'cc-check' : 'cc-on'),badge),seat(name(),!mine));
    foot.replaceChildren();
    const last = s.moves.at(-1);
    const tools = div('cc-flex');
    foot.append(span(last ? '上一手 · ' + (last.by==='computer' ? '电脑代下' : last.by==='player' ? '你' : name()) +
      ' ' + (gomoku ? last.at : last.at.slice(0,2) + ' → ' + last.at.slice(2)) : '对局自动保存'),tools);
    tools.append(button('翻转',()=>{ reversed=!reversed; drawBoard(); }));
    const confirm = action => { if (!promote.hidden) cancelPromotion(); confirming=action; render(); };
    if (active) {
      if (model) {
        const undo = button(pending ? (s.undoRequest.by==='assistant'?'待答复':'已申请') : '申请悔棋',()=>void act('undo'));
        undo.disabled=pending || !s.canUndo || !!confirming;
        undo.title=pending && s.undoRequest.by==='assistant' ? '请先答复'+name()+'的申请' : name()+'同意后，收回你上一步和对方的应手';
        tools.append(undo);
      }
      if (live && !pending) tools.append(button('认输',()=>confirm('resign')));
      tools.append(button('退出棋局',()=>live ? confirm('exit') : void act('exit')));
    } else if (invited) tools.append(button('婉拒邀请',()=>void act('exit')));
    actions.replaceChildren();
    help.hidden = guide.hidden = active;
    history.hidden = !active;
    room.hidden = !active || !model;
    if (!active) {
      drawGuide();
      const info = div('cc-flex');
      info.append(el('strong','',model?'和'+name()+'对弈':'本地练习'));
      help.replaceChildren(info,el('p','', model ?
        '可以边下边聊。对方没来得及走时，也可以请电脑代下一手。' : '电脑只会在你点击「电脑代下一手」后走棋。'));
      if (model) help.append(el('p','',difficultyInfo));
    }
    if (confirming) {
      const quit = confirming==='exit';
      heading.textContent=quit ? '要退出棋局吗？' : '确认认输吗？';
      hint.textContent=quit ? '退出会清除这盘棋。切换面板则会保留进度。' : '认输会结束本局，无法悔棋。';
      actions.append(button('取消',()=>confirm('')),button(quit ? '确认退出' : '确认认输',()=>void act(confirming),'cc-warn'));
    } else if (pending) {
      const theirs=s.undoRequest.by==='assistant';
      heading.textContent=theirs?'等待你的答复':'等待'+name()+'答复';
      hint.textContent=theirs?'90 秒内未答复就按原棋局继续。':'棋局已暂停，可以先切换棋桌。';
    } else if (live) {
      heading.textContent = (s.check?'将军！':'') + next;
      if (myTurn() || !model) hint.textContent = myTurn() ? '' : '本地练习，点下方按钮让电脑走棋。';
      if (!myTurn()) {
        if (model) actions.append(button('请' + name() + '接着下',()=>void act('ask'),'cc-ask'));
        actions.append(button('电脑代下一手',()=>void act('computer'),model?'':'cc-primary'));
      }
    } else {
      heading.textContent = ended ? won : invited ? name()+'邀你下棋' : '这盘执哪一方？';
      hint.textContent = ended ? s.reason+' · 共 '+s.moves.length+' 手' : invited && s.chat.length ? s.chat.at(-1).text :
        color(true)+'方先行，'+color(false)+'方后行。';
      for (const [by,white] of [['player',true],['assistant',false]]) {
        const choose = button('执'+color(white),()=>{
          first=by;
          if (!ended) reversed=false;
          render();
        }, first===by?'cc-chosen':'');
        choose.setAttribute('aria-pressed',String(first===by));
        choose.prepend(piece(white?'K':'k'));
        actions.append(choose);
      }
      actions.append(button(ended?'再来一局':invited?'接受邀请':'开始对局',
        ()=>void act('start',{first,hard:model && startHard}),'cc-primary'));
    }
    if (model) {
      const latest = s.chat.at(-1);
      const lastText = latest?.by==='assistant' && (invited || latest.ply===s.moves.length) ? latest.text : '';
      const activeColor = color(mine);
      const message = pending ? '…' : ended && s.reason==='逼和' ? '没有合法走法，王也没被将军。这局和棋！' :
        lastText || (ended ? won : invited ? name()+'邀你下棋。' :
        !live ? '选个棋色吧，'+color(true)+'方先走！' : s.check ? (myTurn()?(east?'小心被将军！':'小心你的王！'):'要想办法解将了。') :
        myTurn() ? (gomoku ? '你执'+activeColor+'，想落在哪里？' : '你执'+activeColor+'，点一下棋子就能看到落点。') : '轮到'+name()+'走棋了。');
      if (talk.textContent!==message) {
        talk.textContent = message;
        talk.title = message;
      }
    }
    if (gomoku && myTurn() && !confirming) hint.textContent='点空白交叉点落子，红点标记上一手。';
    heading.title=heading.textContent;
    updateOptions();
    // 同一手的聊天更新只改消息。保留拖动、升变选项和正在播放的将杀效果。
    const chatOnly = prev && prev!==s && prev.id===s.id && prev.status===s.status &&
      prev.moves.length===s.moves.length && pendingUndo(prev)===pending;
    if (!chatOnly) {
      drawBoard();
      animateMove(prev);
      matchFeedback(prev);
    } else if (!gomoku) highlight();
    if (!history.childElementCount || prev?.id!==s.id || prev?.moves.length!==s.moves.length) drawHistory(prev);
    drawChat(prev,sent);
  }

  const games = {chess:'国际象棋',xiangqi:'中国象棋',gomoku:'五子棋'};
  const tables = {}, drafts = {}, switches = {};
  for (const [key,title] of Object.entries(games)) {
    const tab=button(title,()=>{ if (kind!==key && !busy && tables[key]) selectKind(key); });
    tab.className='';
    const symbol=div('cc-symbol');
    symbol.setAttribute('aria-hidden','true');
    symbol.append(piece(key==='chess'?'n':'N',key));
    if (key==='gomoku') symbol.append(piece('n',key));
    tab.prepend(symbol);
    switches[key]=tab;
    tabs.append(tab);
  }
  function drawTabs() {
    for (const [key,tab] of Object.entries(switches)) {
      const status=tables[key]?.status;
      tab.setAttribute('aria-pressed',String(kind===key));
      tab.dataset.active=String(kind!==key && ['invited','playing'].includes(status));
      const offer=pendingUndo(tables[key]) && tables[key].undoRequest.by==='assistant';
      tab.dataset.offer=String(offer);
      tab.title=games[key]+(offer?' · 请答复悔棋申请':{invited:' · 有邀请',playing:' · 对局中',finished:' · 已结束'}[status] || '');
    }
  }
  function selectKind(key) {
    hideToast();
    if (state) drafts[kind]={id:state.id,text:input.value,reversed,first,startHard,status:state.status};
    const next=tables[key], draft=drafts[key]?.id===next.id ? drafts[key] : null;
    kind=key;
    east=kind==='xiangqi';
    gomoku=kind==='gomoku';
    ctx.memo?.set('chess-kind',key);
    selected=confirming=dropped='';
    note.textContent='';
    promote.hidden=true;
    grid.inert=false;
    reversed=draft?.reversed ?? false;
    first=draft?.first || next.first;
    startHard=draft?.status===next.status && draft.startHard;
    input.value=draft?.text || '';
    state=next;
    render(null);
  }
  function apply(key,next,action='') {
    if (disposed || !next || next.rev<tables[key]?.rev) return;
    // 结果只在等待结束时入队。切到别桌时先保留，返回后展示一次。
    const request=next.undoRequest;
    if (!request || pendingUndo(next)) undoResults.delete(key);
    else if (pendingUndo(tables[key]) || action==='undo' || action==='answerUndo') undoResults.set(key,request);
    const undone=action==='undo' || request?.status==='accepted';
    if (undone && drafts[key] && drafts[key].id===tables[key]?.id) drafts[key].id=next.id;
    tables[key]={...next,kind:key};
    if (key!==kind || !state) return;
    const prev = state;
    if (prev.rev===next.rev && prev.id===next.id && prev.modelEnabled===next.modelEnabled && prev.name===next.name &&
        prev.undoRequest?.requestId===request?.requestId && prev.undoRequest?.status===request?.status && prev.undoRequest?.text===next.undoRequest?.text) {
      state=tables[key];
      updateOptions();
      return;
    }
    if (next.id!==prev.id || next.status!==prev.status) startHard=false;
    if (next.id!==prev.id || next.status!==prev.status || next.moves.length!==prev.moves.length) {
      selected=''; confirming=''; promote.hidden=true; grid.inert=false;
    }
    if (next.id!==prev.id && !undone) {
      first=next.first;
      reversed=false;
      input.value='';
    }
    if (undone) first=next.first;
    state=tables[key];
    render(prev,action==='chat');
  }
  async function act(action,data={}) {
    if (busy || disposed || !state || (pendingUndo(state) && action!=='exit' && action!=='answerUndo')) return;
    if (ctx.root.querySelector('.fcall-mini')) {
      note.textContent='棋局已保留，挂断后可以接着下。';
      return;
    }
    writeEpoch++;
    busy=true; note.textContent='';
    app.setAttribute('aria-busy','true');
    try {
      const result=await ctx.invoke(gomoku?'gomoku':'chess',[{action,kind,gameId:state.id,rev:state.rev,...data}]);
      if (disposed) return;
      if (action==='chat') {
        if (input.value===data.text) input.value='';
        waitUntil=Date.now()+30000;
      }
      apply(kind,result,action);
    } catch {
      if (disposed) return;
      if (action==='undo' || action==='answerUndo') toastUndo({status:'failed',text:'未能确认申请状态，请等棋局刷新后再试。'});
      else note.textContent='操作未完成，请检查棋局是否更新，或其他互动是否仍在进行。';
      lastPoll=0;
    } finally {
      busy=false;
      app.removeAttribute('aria-busy');
    }
  }
  async function poll() {
    if (busy || disposed || polling || doc.hidden) return;
    const revs=Object.fromEntries(Object.entries(tables).map(([key,s])=>[key,s.rev]));
    revs.statusRev=statusRev;
    const epoch=writeEpoch;
    polling=true;
    try {
      const updates=await ctx.invoke('tables',[revs]);
      // 本次轮询在写操作之前发起时，旧提示不能覆盖已返回的新状态。
      if (disposed || busy || epoch!==writeEpoch) return;
      for (const key of Object.keys(games)) apply(key,updates[key]);
      if (Number.isSafeInteger(updates.statusRev)) statusRev=updates.statusRev;
      if (!state) {
        const last=ctx.memo?.get('chess-kind','');
        const recent=Object.values(tables).sort((a,b)=>b.updatedAt-a.updatedAt);
        selectKind(recent.find(s=>s.status==='invited')?.kind ||
          (Object.hasOwn(games,last) && last) || recent.find(s=>s.status==='playing')?.kind ||
          recent.find(s=>s.status==='finished')?.kind || 'chess');
      } else drawTabs();
      if (note.dataset.offline || updates[kind]) {
        note.textContent='';
        delete note.dataset.offline;
      }
    } catch {
      if (!disposed && epoch===writeEpoch) {
        note.dataset.offline='true';
        note.textContent='暂时无法读取棋局，稍后会重连。';
      }
    } finally { polling=false; }
  }
  form.addEventListener('submit',event=>{
    event.preventDefault();
    if (input.value.trim()) void act('chat',{text:input.value,ply:state.moves.length});
  });
  input.addEventListener('keydown',event=>{
    if (event.key==='Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  await poll();
  ctx.interval(()=>{
    const delay=!state || state.turn==='assistant' || Object.values(tables).some(pendingUndo) || Date.now()<waitUntil
      ? 1500 : state.status==='playing' ? 6000 : 15000;
    if (disposed || doc.hidden) return;
    const now=Date.now();
    if (state) tickMoveClock(now);
    if (now-lastPoll<delay) return;
    lastPoll=now;
    return poll();
  },500);
} } } };
