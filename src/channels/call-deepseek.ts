type Failure = 'auth'|'permission'|'balance'|'rate'|'incomplete'|'network'|'format'|'input';
type LightRequest = {
  instructions:string;
  input:ReadonlyArray<{content:ReadonlyArray<
    {type:'input_text';text:string} | {type:'input_image';image_url:string}
  >}>;
};
type Usage = {
  promptTokens:number; completionTokens:number;
  reasoningTokens?:number; cacheHitTokens?:number; cacheMissTokens?:number;
};

/** 只向上层传递固定错误码，不带原始响应、请求头、提示或异常链。 */
export class DeepSeekLightError extends Error {
  readonly code:Failure;
  constructor(code:Failure) {
    super('DeepSeek 轻度回复失败');
    this.code=code;
  }
}

function failure(status:number):Failure {
  switch (status) {
    case 401: return 'auth';
    case 403: return 'permission';
    case 402: return 'balance';
    case 429: return 'rate';
    case 400: case 413: case 415: case 422: return 'input';
    default: return 'network';
  }
}

// 本句与最近字幕已经由 lightRequest 合并为一个文本块。只转换这一个块和可选的当前帧。
function messages(request:LightRequest) {
  const parts=request.input?.[0]?.content, text=parts?.[0], frame=parts?.[1];
  if (typeof request.instructions!=='string' || !request.instructions.trim() ||
      request.input?.length!==1 || !parts || parts.length>2 ||
      text?.type!=='input_text' || typeof text.text!=='string' || !text.text.trim()) {
    throw new DeepSeekLightError('input');
  }
  const system={role:'system',content:request.instructions};
  if (parts.length===1) return [system,{role:'user',content:text.text}];
  if (frame?.type!=='input_image' || typeof frame.image_url!=='string' ||
      frame.image_url.length>Math.ceil(512_000/3)*4+23 ||
      !/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+={0,2}$/.test(frame.image_url)) {
    throw new DeepSeekLightError('input');
  }
  return [system,{role:'user',content:[
    {type:'text',text:text.text},
    {type:'image_url',image_url:{url:frame.image_url}},
  ]}];
}

function count(value:unknown):value is number {
  return typeof value==='number' && Number.isSafeInteger(value) && value>=0;
}

function usageOf(raw?:{
  prompt_tokens?:unknown; completion_tokens?:unknown; prompt_cache_hit_tokens?:unknown;
  prompt_cache_miss_tokens?:unknown; completion_tokens_details?:{reasoning_tokens?:unknown};
  prompt_tokens_details?:{cached_tokens?:unknown};
}):Usage|undefined {
  if (!count(raw?.prompt_tokens) || !count(raw?.completion_tokens)) return;
  const usage:Usage={promptTokens:raw.prompt_tokens,completionTokens:raw.completion_tokens};
  const reasoning=raw.completion_tokens_details?.reasoning_tokens;
  if (count(reasoning) && reasoning<=usage.completionTokens) usage.reasoningTokens=reasoning;
  const hit=raw.prompt_cache_hit_tokens ?? raw.prompt_tokens_details?.cached_tokens;
  const miss=raw.prompt_cache_miss_tokens;
  if (count(hit) && hit<=usage.promptTokens) {
    usage.cacheHitTokens=hit;
    usage.cacheMissTokens=usage.promptTokens-hit;
  } else if (count(miss) && miss<=usage.promptTokens) {
    usage.cacheMissTokens=miss;
    usage.cacheHitTokens=usage.promptTokens-miss;
  }
  return usage;
}

/** 每句只请求一次。超时与挂断信号由通话管理，账号与转写共用，原始录音不进入对话请求。 */
export async function requestDeepSeekLight(key:string,request:LightRequest,signal:AbortSignal):
    Promise<{text:string;usage?:Usage}> {
  signal.throwIfAborted();
  if (!key.trim()) throw new DeepSeekLightError('auth');
  const body=JSON.stringify({
    model:'deepseek-flash',stream:false,max_tokens:1024,
    thinking:{type:'enabled'},reasoning_effort:'low',response_format:{type:'json_object'},
    messages:messages(request),
  });
  try {
    const response=await fetch('https://api.deepseek.com/chat/completions',{
      method:'POST',redirect:'error',signal,
      headers:{authorization:'Bearer '+key.trim(),'content-type':'application/json'},body,
    });
    signal.throwIfAborted();
    if (!response.ok) {
      void response.body?.cancel().catch(()=>{});
      throw new DeepSeekLightError(failure(response.status));
    }
    const result=await response.json().catch(()=>null);
    signal.throwIfAborted();
    const choice=Array.isArray(result?.choices) ? result.choices[0] : undefined;
    if (!choice) throw new DeepSeekLightError('format');
    if (choice.finish_reason!=='stop') throw new DeepSeekLightError('incomplete');
    const text=choice.message?.content;
    if (typeof text!=='string' || !text.trim() || text.length>8192) throw new DeepSeekLightError('format');
    const usage=usageOf(result.usage);
    return {text:text.trim(),...(usage && {usage})};
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof DeepSeekLightError) throw error;
    throw new DeepSeekLightError('network');
  }
}
