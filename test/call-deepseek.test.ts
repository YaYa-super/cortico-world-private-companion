import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DeepSeekLightError, requestDeepSeekLight } from '../src/channels/call-deepseek.ts';

const key='fixture-private-key';
const text={type:'input_text' as const,text:'{"本句":"在吗","语音转写":true}'};
const frame={type:'input_image' as const,image_url:'data:image/jpeg;base64,/9j/4AAQSkZJRgD/2Q=='};
const input={instructions:'只输出 JSON',input:[{content:[text]}]};
const answer='{"action":"reply","text":"在呀"}';
const choice={finish_reason:'stop',message:{content:answer,reasoning_content:'private-reasoning'}};
const signal=new AbortController().signal;
function rejected(code:DeepSeekLightError['code']) {
  return (error:unknown)=>{
    assert.ok(error instanceof DeepSeekLightError);
    assert.equal(error.code,code);
    assert.doesNotMatch(error.message+JSON.stringify(error),/fixture|在吗|private-|server/);
    return true;
  };
}

test('官方轻度直连只发本句文本和指定参数，用量不含服务原文或思考内容',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json({
    choices:[choice,{message:{content:'private-second-choice'}}],
    usage:{prompt_tokens:105,completion_tokens:31,prompt_cache_hit_tokens:100,prompt_cache_miss_tokens:5,
      completion_tokens_details:{reasoning_tokens:10},note:'private-usage'},
  }));
  const source={...input,audio:'private-recording',model:'not-used',tools:['not-used']};
  const result=await requestDeepSeekLight(' '+key+' ',source,signal);
  assert.deepEqual(result,{text:answer,usage:{promptTokens:105,completionTokens:31,
    reasoningTokens:10,cacheHitTokens:100,cacheMissTokens:5}});
  assert.equal(fetch.mock.callCount(),1);
  const [url,opt]=fetch.mock.calls[0].arguments;
  assert.equal(url,'https://api.deepseek.com/chat/completions');
  assert.equal(opt?.method,'POST');
  assert.equal(opt?.redirect,'error');
  assert.equal(opt?.signal,signal);
  const headers=new Headers(opt?.headers);
  assert.equal(headers.get('authorization'),'Bearer '+key);
  assert.equal(headers.get('content-type'),'application/json');
  assert.deepEqual(JSON.parse(String(opt?.body)),{
    model:'deepseek-flash',stream:false,max_tokens:1024,thinking:{type:'enabled'},reasoning_effort:'low',
    response_format:{type:'json_object'},
    messages:[{role:'system',content:input.instructions},{role:'user',content:text.text}],
  });
});

test('图文仅附当前 JPEG，下一句不会沿用，非法用量不影响已完成的答复',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json({
    choices:[choice],usage:{prompt_tokens:-1,completion_tokens:'private-usage'},
  }));
  const result=await requestDeepSeekLight(key,{...input,input:[{content:[text,frame]}]},signal);
  assert.deepEqual(result,{text:answer});
  await requestDeepSeekLight(key,input,signal);
  const [first,second]=fetch.mock.calls.map(c=>JSON.parse(String(c.arguments[1]?.body)));
  assert.deepEqual(first.messages[1],{role:'user',content:[
    {type:'text',text:text.text},{type:'image_url',image_url:{url:frame.image_url}},
  ]});
  assert.equal(second.messages[1].content,text.text);
});

test('缺少密钥、音频、外部链接、多帧和额外消息一律不上传',async t=>{
  const fetch=t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[choice]}));
  await assert.rejects(requestDeepSeekLight(' ',input,signal),rejected('auth'));
  for (const content of [[frame],[text,frame,frame],[text,{...frame,image_url:'https://example.invalid/frame'}],
    [text,{...frame,image_url:'data:audio/webm;base64,QQ=='}],[text,{...frame,image_url:'data:image/jpeg;base64,QQ=='}]]) {
    await assert.rejects(requestDeepSeekLight(key,{...input,input:[{content}]},signal),rejected('input'));
  }
  await assert.rejects(requestDeepSeekLight(key,{...input,input:[...input.input,...input.input]},signal),rejected('input'));
  assert.equal(fetch.mock.callCount(),0);
});

test('拒绝、限流、网络错误、截断及异常格式均只返回固定错误且不重试',async t=>{
  let response:Response|undefined;
  const fetch=t.mock.method(globalThis,'fetch',async()=>{
    if (!response) throw new Error('private-network '+key);
    return response;
  });
  await assert.rejects(requestDeepSeekLight(key,input,signal),rejected('network'));
  const statuses=[[401,'auth'],[403,'permission'],[402,'balance'],[429,'rate'],[400,'input'],[503,'network']] as const;
  for (const [status,code] of statuses) {
    response=Response.json({error:'server '+key+text.text},{status});
    await assert.rejects(requestDeepSeekLight(key,input,signal),rejected(code));
  }
  const failures=[
    [new Response('private-invalid-json'),'format'],
    [Response.json({choices:[]}),'format'],
    [Response.json({choices:[{...choice,finish_reason:'length'}]}),'incomplete'],
    [Response.json({choices:[{finish_reason:'stop',message:{reasoning_content:'private-reasoning'}}]}),'format'],
    [Response.json({choices:[{finish_reason:'stop',message:{content:' '}}]}),'format'],
  ] as const;
  for (const [bad,code] of failures) {
    response=bad;
    await assert.rejects(requestDeepSeekLight(key,input,signal),rejected(code));
  }
  assert.equal(fetch.mock.callCount(),1+statuses.length+failures.length);
});

test('已挂断时不发送，读响应时被打断也不返回迟到内容',async t=>{
  const controller=new AbortController();
  const fetch=t.mock.method(globalThis,'fetch',async()=>{
    const res=Response.json({choices:[choice]});
    res.json=async()=>{controller.abort(); return {choices:[choice]};};
    return res;
  });
  await assert.rejects(requestDeepSeekLight(key,input,AbortSignal.abort()),{name:'AbortError'});
  assert.equal(fetch.mock.callCount(),0);
  await assert.rejects(requestDeepSeekLight(key,input,controller.signal),{name:'AbortError'});
  assert.equal(fetch.mock.callCount(),1);
});
