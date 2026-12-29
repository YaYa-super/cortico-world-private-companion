import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RoomResponseError, roomActivity} from '../src/room-model.ts';
import {chessFailureReason, dialogueSpec, hardSpec, hardRequest, parseChoice} from '../src/chess-thinking.ts';
import {TOOL_SPECS} from '../src/tools.ts';

test('提高本次棋室的输出额度，尊重小上下文和已有的更高额度',()=>{
  const cfg=Object.freeze({model:'test',thinking:true,reasoningEffort:'high',maxTokens:8192});
  const spec=hardSpec(cfg,1_000_000);
  assert.equal(spec.maxTokens,32768);
  assert.equal(cfg.maxTokens,8192);
  assert.equal(hardSpec({...cfg,maxTokens:65536}).maxTokens,65536);
  assert.equal(hardSpec(cfg,24576).maxTokens,16384);
  assert.equal(hardSpec({...cfg,contextWindow:24576},1_000_000).maxTokens,16384);
  const quick=dialogueSpec(cfg,65536,[{thinking:false}]);
  assert.equal(quick.maxTokens,768);
  assert.equal(quick.thinking,false);
  const tiers=[{thinking:false},{thinking:true,effort:'low'},{thinking:true,effort:'high'}];
  const chat=dialogueSpec(cfg,65536,tiers,'chat');
  assert.equal(chat.thinking,true);
  assert.equal(chat.reasoningEffort,'low');
  assert.equal(chat.maxTokens,768);
  assert.equal(dialogueSpec(cfg,65536,tiers,'undo').thinking,false);
  assert.equal(dialogueSpec({...cfg,thinking:false,reasoningEffort:undefined},65536,tiers,'chat').thinking,false);
  assert.equal(spec.reasoningEffort,'high');
  assert.equal(dialogueSpec(cfg,65536,[{thinking:true,effort:'low'}]).reasoningEffort,'low');
  assert.equal(cfg.reasoningEffort,'high');
  assert.throws(()=>hardSpec(cfg,8192));
  const input={kind:'xiangqi' as const,prompt:'你执黑，正在被将军\n全部合法走法 #1:h9g7',
    chat:Array.from({length:7},(_,i)=>({by:'player',text:'对话'+i,ply:i}))};
  const req=hardRequest(spec,'你是鱼鱼',input);
  assert.equal(req.max_output_tokens,32768);
  assert.equal(req.reasoning?.effort,'high');
  assert.equal(req.store,false);
  assert.match(String(req.instructions),/最强应手和你的后续选择/);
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

test('两种棋室工具说明棋室聊天也可申请悔棋、必填参数和提交后等待',()=>{
  for (const name of ['companion_chess','companion_gomoku']) {
    const tool=TOOL_SPECS.find(t=>t.name===name)!;
    const schema=(tool.parameters as any).properties;
    assert.ok(schema.action.enum.includes('request_undo'));
    for (const field of ['gameId','ply','text']) assert.match(schema[field].description,/request_undo/);
    assert.match(tool.description,/明确允许.*回顾自己上一手.*轮到玩家.*棋室聊天.*等待玩家决定/);
  }
});

test('困难模式仅本手允许时能在落子与主动申请悔棋之间二选一',()=>{
  const spec=hardSpec({model:'test',thinking:true,maxTokens:8192});
  const request={action:'request_undo',text:'刚才看漏了，能让我重走一步吗？'};
  for (const kind of ['gomoku','chess','xiangqi'] as const) {
    const input={kind,prompt:'当前棋盘',chat:[]};
    assert.doesNotMatch(String(hardRequest(spec,'',input).instructions),/request_undo|先回顾自己上一手/);
    const req=hardRequest(spec,'',{...input,canRequestUndo:true});
    const instructions=String(req.instructions);
    assert.match(instructions,/先回顾自己上一手.*威胁.*性格.*心情.*胜负欲.*关系.*主动.*request_undo/s);
    assert.doesNotMatch(instructions,/通常直接落子|仅在你确实后悔/);
    assert.match(instructions,/request_undo.*80 字.*等待玩家决定/);
    assert.equal(req.max_output_tokens,32768);
    assert.throws(()=>parseChoice(JSON.stringify(request),kind));
    assert.deepEqual(parseChoice(JSON.stringify(request),kind,true),request);
    const at=kind==='gomoku'?'H8':'#3';
    assert.deepEqual(parseChoice(JSON.stringify({at}),kind,true),{at});
    for (const extra of [{at},{agree:true},{ply:3},{gameId:'fake'},{text:' '},{text:123},
      {text:'换\n行'},{text:'<think>推理</think>'},{text:'🐟'.repeat(81)}])
      assert.throws(()=>parseChoice(JSON.stringify({...request,...extra}),kind,true));
    assert.throws(()=>parseChoice('{"action":"request_undo","text":"a","text":"b"}',kind,true));
    assert.throws(()=>parseChoice('{"action":"request_undo"}',kind,true));
    assert.throws(()=>parseChoice('{"action":"request_undo","action":"move","at":"'+at+'"}',kind,true));
    assert.equal(parseChoice(JSON.stringify({...request,text:'🐟'.repeat(80)}),kind,true).text,'🐟'.repeat(80));
  }
});

test('把困难走棋的空回复、非 JSON、格式错误和悔棋错误分别归类，不写入模型正文',()=>{
  for (const [raw,reason] of [
    [' \n ', '模型回复为空'],
    ['{"at":"私人内容"', '走棋回复不是合法 JSON'],
    ['{"at":"Z99","text":"私人内容"}', '走法格式错误'],
    ['{"action":"move","action":"request_undo","at":"H8"}', '走法格式错误'],
    ['{"action":"request_undo","text":"私人内容"}', '悔棋申请无效'],
  ]) {
    assert.throws(()=>parseChoice(raw,'gomoku'), (error:unknown)=>{
      assert.equal(chessFailureReason(error),reason);
      assert.doesNotMatch(String(error),/私人内容/);
      return true;
    });
  }
});

test('根据宿主终止原因和请求错误分类，第三方错误细节不能进入棋局日志',()=>{
  const incomplete=(reason:string)=>new RoomResponseError({status:'incomplete',incomplete_details:{reason}});
  assert.equal(chessFailureReason(incomplete('max_output_tokens')),'模型回复截断（达到输出上限）');
  assert.equal(chessFailureReason(incomplete('content_filter')),'模型回复被过滤');
  assert.equal(chessFailureReason(incomplete('私人内容')),'模型回复不完整');
  const cause=Object.assign(new Error('私人内容'),{code:'ECONNRESET'});
  const wrapped=new Error('Provider 私人内容',{cause});
  assert.equal(chessFailureReason(wrapped),'网络连接中断');
  const timeout=Object.assign(new Error('私人内容'),{code:'UND_ERR_CONNECT_TIMEOUT'});
  assert.equal(chessFailureReason(new Error('fetch failed',{cause:timeout})),'模型请求超时');
  assert.equal(chessFailureReason(new Error('Transport ended before a terminal response')),'模型响应流中断');
  assert.equal(chessFailureReason(new Error('Provider stream content idle timeout [req=私人内容]')),'模型请求超时');
  assert.equal(chessFailureReason(new Error('Chat transport ended without finish_reason')),'模型响应流中断');
  assert.equal(chessFailureReason(new Error('模型已变更')),'模型不可用或配置已变更');
  assert.equal(chessFailureReason(Object.assign(new Error('私人内容'),{status:429})),'模型服务限流');
  assert.equal(chessFailureReason(new Error('私人内容')),'模型请求失败');
  assert.equal(chessFailureReason(null),'模型请求失败');
});

test('走棋仅使用非空文本和推理增量标记进度，不透出正文或把空事件当作进展',()=>{
  const controller=new AbortController();
  const activities:unknown[][]=[];
  const onEvent=roomActivity(controller.signal,(...args:unknown[])=>activities.push(args));
  for (const type of ['response.reasoning.delta','response.reasoning_summary_text.delta','response.output_text.delta']) {
    onEvent({type,delta:'私人内容'});
    onEvent({type,delta:''});
  }
  onEvent({type:'response.created'});
  onEvent({type:'response.function_call_arguments.delta',delta:'私人内容'});
  controller.abort();
  onEvent({type:'response.output_text.delta',delta:'迟到的消息'});
  assert.deepEqual(activities,[[],[],[]]);
});
