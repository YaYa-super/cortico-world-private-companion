import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { callFaces, callGestures } from '../src/call-reactions.js';

const code = readFileSync(new URL('../src/webui/call-presence.js', import.meta.url), 'utf8');
const create = runInNewContext(code + '\ncreateCallPresence', { callFaces, callGestures });

function fixture() {
  const sent = [];
  const makeView = () => ({
    attend(mode, reduced) { sent.push(mode + (reduced ? ':low' : '')); },
    word(word) { sent.push(word); },
  });
  const act = create();
  const view = makeView();
  const at = (time, mode, reply, ending, reduced = false) => {
    act.update(mode === 'off' ? '' : 'call-1', mode === 'off' ? 'idle' : mode, time, reply, ending);
    act.paint(view, time, reduced);
    return sent.splice(0);
  };
  return {act, at, view, sent, makeView};
}

test('接通只挥手一次，听说交替，短暂等待不闪思考气泡，换模型不重播手势', () => {
  const {act,at,sent,makeView}=fixture();
  assert.deepEqual(at(0,'idle'),['wave']);
  assert.deepEqual(at(80,'idle'),[]);
  assert.deepEqual(at(1000,'listening'),['stand','listening']);
  assert.deepEqual(at(1200,'listening'),[]);
  assert.deepEqual(at(2000,'thinking'),['idle']);
  assert.deepEqual(at(2250,'thinking'),[]);
  assert.deepEqual(at(2450,'thinking'),['thinking']);
  const second=makeView();
  act.replaced();
  act.paint(second,2700,false);
  act.paint(second,2800,false);
  assert.deepEqual(sent,['thinking']);
  act.update('call-1','idle',3000);
  act.paint(second,3000,false);
  assert.deepEqual(sent,['thinking','idle']);
});

test('同句语音只做一次动作，先手势再表情，打断立即倾听，后续句不重复点头', () => {
  const {at}=fixture();
  const reply={id:'1',face:'shy',gesture:'nod'};
  assert.deepEqual(at(0,'preparing',reply),['nod','shy']);
  assert.deepEqual(at(300,'speaking',reply),[]);
  assert.deepEqual(at(800,'preparing',reply),[]);
  assert.deepEqual(at(1000,'speaking',reply),[]);
  assert.deepEqual(at(1100,'listening'),['stand','listening']);
  assert.deepEqual(at(2000,'preparing',{...reply,id:'2'}),['idle']);
  assert.deepEqual(at(2100,'speaking'),['shy']);
  assert.deepEqual(at(2230,'interrupt'),['stand']);
  assert.deepEqual(at(2300,'idle'),[]);
  assert.deepEqual(at(8400,'preparing',{...reply,id:'3'}),[]);
  assert.deepEqual(at(8900,'preparing'),['nod','shy']);
});

test('接通、准备语音、挂机的边界不补演，低动态模式不挥手，任意词和字幕不能控制桌宠', () => {
  const {act,at,sent,view}=fixture();
  assert.deepEqual(at(0,'idle',undefined,false,true),[]);
  assert.deepEqual(at(100,'thinking',undefined,false,true),[]);
  assert.deepEqual(at(700,'thinking',undefined,false,true),['thinking:low']);
  assert.deepEqual(at(800,'preparing',{id:'x',gesture:'run',face:'__proto__',text:'wave'}),['idle']);
  assert.deepEqual(at(950,'speaking'),[]);
  assert.deepEqual(at(1000,'preparing',{id:'y',gesture:'nod'}),[]);
  assert.deepEqual(at(1100,'interrupt'),[]);
  assert.deepEqual(at(1700,'idle'),[]);
  assert.deepEqual(at(2000,'off'),[]);
  act.goodbye(2010);
  act.paint(view,2120,false);
  assert.deepEqual(sent,['wave']);
  act.update('new','idle',2300);
  act.paint(view,5000,false);
  assert.deepEqual(sent,['wave','stand']);
});

test('告别尊重模型表情，默认挥手，无声播放完立刻断线也能展示一次', () => {
  const {act,at,sent,view}=fixture();
  at(0,'idle');
  at(2000,'thinking');
  assert.deepEqual(at(2500,'preparing',{id:'a',face:'sad'},true),['sad']);
  assert.deepEqual(at(2520,'off',undefined,true),[]);
  at(6000,'idle');
  act.update('call-1','preparing',9000,{id:'b'},true);
  act.update('','idle',9001,undefined,true);
  act.paint(view,9050,false);
  act.paint(view,9100,false);
  assert.deepEqual(sent,['stand','wave']);
});
