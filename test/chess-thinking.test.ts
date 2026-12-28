import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hardSpec, hardRequest, parseChoice} from '../src/chess-thinking.ts';

test('提高本次棋室的输出额度，尊重小上下文和已有的更高额度',()=>{
  const cfg=Object.freeze({model:'test',thinking:true,reasoningEffort:'high',maxTokens:8192});
  const spec=hardSpec(cfg,1_000_000);
  assert.equal(spec.maxTokens,32768);
  assert.equal(cfg.maxTokens,8192);
  assert.equal(hardSpec({...cfg,maxTokens:65536}).maxTokens,65536);
  assert.equal(hardSpec(cfg,24576).maxTokens,16384);
  assert.equal(hardSpec({...cfg,contextWindow:24576},1_000_000).maxTokens,16384);
  assert.throws(()=>hardSpec(cfg,8192));
  const input={kind:'xiangqi' as const,prompt:'你执黑，正在被将军\n全部合法走法 #1:h9g7',
    chat:Array.from({length:7},(_,i)=>({by:'player',text:'对话'+i,ply:i}))};
  const req=hardRequest(spec,'你是鱼鱼',input);
  assert.equal(req.max_output_tokens,32768);
  assert.equal(req.reasoning?.effort,'high');
  assert.equal(req.store,false);
  assert.equal('tools' in req,false);
  assert.match(JSON.stringify(req.input),/h9g7/);
  assert.match(JSON.stringify(req.input),/你执黑/);
  assert.match(JSON.stringify(req.input),/对话6/);
  assert.doesNotMatch(JSON.stringify(req.input),/companion_chess|对话0/);
  assert.equal(hardRequest({...spec,thinking:false},'',input).reasoning?.effort,'none');
});

test('模型只可指定走法与附言，局号和棋种由程序提供，非法、多个或不完整的决定会被拦截',()=>{
  assert.deepEqual(parseChoice('{"action":"move","gameId":"wrong","ply":22,"at":" #2 ","text":" 到你啦 "}','chess'),
    {at:'#2',text:'到你啦'});
  assert.deepEqual(parseChoice('{"at":"H15","text":" "}','gomoku'),{at:'H15'});
  assert.deepEqual(parseChoice('{"at":"h9g7"}','xiangqi'),{at:'h9g7'});
  assert.deepEqual(parseChoice('{"at":"a7a8q"}','chess'),{at:'a7a8q'});
  for(const [kind,at] of [['chess','f9f7'],['gomoku','#1'],['gomoku','B16'],['xiangqi','a7a8q']] as const)
    assert.throws(()=>parseChoice(JSON.stringify({at}),kind));
  for(const bad of ['{"action":"chat","at":"H8"}','{"at":"H8"','[{"at":"H8"}]','{"at":null}'])
    assert.throws(()=>parseChoice(bad,'gomoku'));
});
