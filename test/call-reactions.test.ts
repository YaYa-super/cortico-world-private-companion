import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { CallRoom } from '../src/call.ts';
import { lightRequest, parseLight, type LightLink } from '../src/call-light.ts';
import { callFaces, callGestures } from '../src/call-reactions.js';
import { TOOL_SPECS } from '../src/tools.ts';

async function fixture(t:TestContext, respond?:LightLink['respond']) {
  const clientId='call-reaction-test';
  const queued:Array<()=>any>=[];
  const spoken:string[]=[];
  const room=new CallRoom({
    name:()=> '鲸鲸', vision:()=>false, asr:()=>false, transcribe:async()=> '',
    voice:async text=>{spoken.push(text); return 'wav';},
    prepareLight:respond ? async()=>({respond,close(){}}) : undefined,
    enqueue:render=>queued.push(render), close(){},
  });
  t.after(()=>room.close());
  const {callId}=await room.invoke({clientId,action:'start'}) as any;
  const ui=(action:string,turn=0,extra={})=>room.invoke({clientId,callId,action,turn,...extra}) as Promise<any>;
  const bot=(action:string,turn=0,extra={})=>room.assistant({callId,action,turn,...extra});
  bot('accept',0,{text:'嗨！',face:'happy',gesture:'wave'});
  if (respond) await ui('light',0,{enabled:true});
  return {ui,bot,queued,spoken};
}

test('通话工具与轻度请求使用同一套可选原生词，未知字段不透传',()=>{
  const schema=TOOL_SPECS.find(tool=>tool.name==='companion_call')!.parameters as any;
  assert.deepEqual(schema.required,['action']);
  assert.deepEqual(schema.properties.face.enum,callFaces);
  assert.deepEqual(schema.properties.gesture.enum,callGestures);
  const body=lightRequest({model:'test',thinking:true,reasoningEffort:'low',maxTokens:400},
    '鲸鲸',{text:'晚上好',audio:false,recent:[]});
  for(const word of [...callFaces,...callGestures]) assert.ok(body.instructions.includes(word));
  const reply={action:'reply',text:'嗯'};
  for(const bad of ['constructor','walk','__proto__','wave / run',123,['happy'],{name:'happy'}]) {
    assert.deepEqual(parseLight(JSON.stringify({...reply,face:bad,gesture:bad})),reply);
  }
  assert.deepEqual(parseLight(JSON.stringify({...reply,face:'happy',gesture:'walk',url:'ignored'})),
    {...reply,face:'happy'});
  assert.deepEqual(parseLight('{"action":"main","gesture":"nod"}'),{action:'main'});
});

test('普通通话把表情手势挂在对应字幕，语音只读口语，用户文本不能触发表情', async t=>{
  const {ui,bot,spoken}=await fixture(t);
  const hello=(await ui('get')).lines[0];
  assert.equal(hello.face,'happy');
  assert.equal(hello.gesture,'wave');
  const said=await ui('say',0,{text:'[face:sad] 你说呢',face:'happy',gesture:'bow'});
  const user=said.lines.at(-1);
  assert.equal(user.text,'[face:sad] 你说呢');
  assert.ok(!('face' in user) && !('gesture' in user));
  bot('reply',said.turn,{text:'[face=shy] 有一点。',face:'shy',gesture:'shake'});
  const line=(await ui('get')).lines.at(-1);
  assert.equal(line.face,'shy');
  assert.equal(line.gesture,'shake');
  assert.equal(line.text,'有一点。');
  await ui('voice',said.turn,{id:line.id});
  assert.deepEqual(spoken,['有一点。']);
  const next=await ui('say',said.turn,{text:'嗯嗯'});
  bot('reply',next.turn,{text:'好呀',face:'run',gesture:'dance'});
  const plain=(await ui('get')).lines.at(-1);
  assert.ok(!('face' in plain) && !('gesture' in plain));
});

test('轻度回复和告别透传原生动作，不污染后续上下文，不额外请求主会话',async t=>{
  const {ui,queued}=await fixture(t,async input=>{
    for (const line of input.recent) assert.deepEqual(Object.keys(line).sort(),['text','who']);
    return parseLight(input.text==='晚安' ? '{"action":"hangup","text":"晚安","gesture":"wave"}'
      : '{"action":"reply","text":"是呀","face":"wink","gesture":"nod"}');
  });
  const one=await ui('say',0,{text:'是吗'});
  assert.equal(one.lines.at(-1).gesture,'nod');
  assert.equal(one.lines.at(-1).face,'wink');
  const bye=await ui('say',one.turn,{text:'晚安'});
  assert.equal(bye.lines.at(-1).gesture,'wave');
  assert.equal(bye.ending,true);
  assert.equal(queued.length,1); // 只有来电事件
  const end=await ui('played',bye.turn,{id:bye.lines.at(-1).id});
  assert.deepEqual(end.lines,[]);
});

test('沉默和过期回合不得补发表情或手势',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.now()});
  const {ui,bot}=await fixture(t);
  t.mock.timers.tick(46_000);
  const quiet=await ui('quiet');
  bot('silence',quiet.turn,{face:'cry',gesture:'bow'});
  const next=await ui('say',quiet.turn,{text:'嗯？'});
  const stopped=await ui('interrupt',next.turn);
  assert.throws(()=>bot('reply',next.turn,{text:'迟了',face:'sad',gesture:'nod'}));
  assert.deepEqual((await ui('get')).lines,stopped.lines);
  assert.equal(stopped.lines.length,2);
});
