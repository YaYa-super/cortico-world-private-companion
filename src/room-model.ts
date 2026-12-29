import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LLMProviderEntry, ModelSpec, WorldHost } from 'cortico/core/types.ts';

import type { Request, Response, Schemas } from 'cortico/protocol/open-responses/index.ts';

type Tiers = readonly {thinking:boolean;effort?:string}[];

// 仅保留宿主给出的标准终止原因，不能把模型正文或提供方错误体带进日志。
export class RoomResponseError extends Error {
  readonly reason:string;
  constructor(response:Pick<Response,'status'|'incomplete_details'>) {
    super('模型回复未完成');
    const detail=response.incomplete_details?.reason;
    this.reason=detail==='max_output_tokens'?'模型回复截断（达到输出上限）'
      : detail==='content_filter'?'模型回复被过滤'
      : response.status==='incomplete'?'模型回复不完整':'模型请求失败';
  }
}

// 只发活动信号，不缓存或转发模型返回的内容。宿主已将 reasoning_text 规范为 reasoning。
export function roomActivity(signal:AbortSignal,onProgress?:()=>void) {
  return (event:{type:string;delta?:string})=>{
    if (!onProgress || signal.aborted || !event.delta) return;
    if (event.type==='response.output_text.delta' || event.type==='response.reasoning.delta' ||
        event.type==='response.reasoning_summary_text.delta') onProgress();
  };
}

/** 互动房间使用独立请求，鉴权、模型校验、用量和费用通过宿主连接器处理。
 * 只在内存里拷贝本轮的 spec，不改主会话的配置、上下文或工具。 */
export async function openRoomModel<T extends ModelSpec>(
  botDir:string, host:WorldHost, configure:(spec:ModelSpec,tiers:Tiers)=>T,
) {
  const [{providersRoot},{ProviderRegistry,providerModule},{validateProviderName},{validateSpec}]=await Promise.all([
    import('cortico/paths.ts'),import('cortico/providers/registry.ts'),
    import('cortico/providers/name.ts'),import('cortico/providers/configuration.ts'),
  ]);
  const root=providersRoot();
  const active=()=>JSON.parse(readFileSync(join(botDir,'config.json'),'utf8')).activeProvider;
  const name=active();
  if (typeof name!=='string' || validateProviderName(name)!==null) throw new Error('模型未配置');
  const file=join(root,name,'config.json');
  const original=readFileSync(file,'utf8');
  const entry:LLMProviderEntry=JSON.parse(original);
  const provider=providerModule(entry.kind);
  if (!entry.spec?.model || entry.spec.model!==host.modelFacts.model()) throw new Error('模型已变更');
  const spec=configure(entry.spec,provider.reasoningTiers);
  const local={...entry,spec};
  validateSpec(provider,local,spec);
  const registry=new ProviderRegistry(()=>({[name]:local}),{
    stateRoot:root,readBlob:()=>null,keepThinking:()=>false,log:host.log,
  });
  const checkCurrent=()=>{
    if (active()!==name || host.modelFacts.model()!==spec.model || readFileSync(file,'utf8')!==original
        || providerModule(entry.kind)!==provider) throw new Error('模型已变更');
  };
  return {
    spec,
    close(){ void registry.stopAll().catch(()=>{}); },
    async respond(request:Request, signal:AbortSignal, label:string, withImage=false, onProgress?:()=>void){
      signal.throwIfAborted();
      checkCurrent();
      if (withImage && (!host.modelFacts.accepts('image/jpeg')
          || !(provider.accepts?.(local,spec,'image/jpeg') ?? local.multimodal===true))) throw new Error('无法接收画面');
      // Responses 从请求读取预算和强度，原生适配器还会读取 nativeSpec。
      const result=await registry.bind(name).respond(request,{signal,nativeSpec:spec,onEvent:roomActivity(signal,onProgress)});
      const {response}=result;
      const usage=response.usage;
      if (usage) {
        const hit=usage.input_tokens_details?.cached_tokens ?? 0;
        try {
          host.reportUsage({promptTokens:usage.input_tokens,completionTokens:usage.output_tokens,
            reasoningTokens:usage.output_tokens_details?.reasoning_tokens,
            cacheHitTokens:hit,cacheMissTokens:usage.input_tokens-hit},
            {model:spec.model,label,charges:result.attempts.flatMap(a=>a.charges ?? [])});
        } catch { host.log?.warn?.('[companion] 互动房间用量上报失败'); }
      }
      signal.throwIfAborted();
      checkCurrent();
      if (response.status!=='completed') throw new RoomResponseError(response);
      return response.output.flatMap(item=>item.type==='message'
        ? item.content.flatMap(part=>part.type==='output_text'?[part.text]:[]) : []).join('');
    },
  };
}

export function shortDialogueSpec(spec: ModelSpec, context?: number,
  tiers:readonly {thinking:boolean;effort?:string}[]=[], purpose:'chat'|'undo'|'brief'='brief') {
  const ceiling = Math.min(context ?? Infinity, spec.contextWindow ?? Infinity) - 8192;
  const budget = Math.min(768, ceiling);
  if (budget <= 0) throw new Error('当前模型上下文不足');
  const local={...spec,maxTokens:budget};
  if (!spec.thinking) return local;
  // 聊棋优先轻度推理，群聊判断和悔棋短答优先免思考。不开启用户已关掉的思考。
  const low=tiers.some(t=>t.thinking && t.effort==='low');
  if (purpose==='chat' && low) return {...local,reasoningEffort:'low' as const};
  if (tiers.some(t=>!t.thinking)) return {...local,thinking:false,reasoningEffort:undefined};
  if (low) return {...local,reasoningEffort:'low' as const};
  return local;
}

export function roomTextRequest(spec:ModelSpec, instructions:string, text:string):Request {
  return {
    model:spec.model, store:false, max_output_tokens:spec.maxTokens,
    reasoning:spec.thinking
      ? (spec.reasoningEffort ? {effort:spec.reasoningEffort as Schemas['ReasoningEffortEnum']} : {})
      : {effort:'none'},
    ...(spec.temperature===undefined ? {} : {temperature:spec.temperature}),
    instructions,
    input:[{type:'message',role:'user',content:[{type:'input_text',text}]}],
  };
}
