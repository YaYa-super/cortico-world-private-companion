import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LLMProviderEntry, ModelSpec, WorldHost } from 'cortico/core/types.ts';

import type { Request } from 'cortico/protocol/open-responses/index.ts';

type Tiers = readonly {thinking:boolean;effort?:string}[];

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
    async respond(request:Request, signal:AbortSignal, label:string, withImage=false){
      signal.throwIfAborted();
      checkCurrent();
      if (withImage && (!host.modelFacts.accepts('image/jpeg')
          || !(provider.accepts?.(local,spec,'image/jpeg') ?? local.multimodal===true))) throw new Error('无法接收画面');
      // Responses 从请求读取预算和强度，原生适配器还会读取 nativeSpec。
      const result=await registry.bind(name).respond(request,{signal,nativeSpec:spec,onEvent:()=>{}});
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
      if (response.status!=='completed') throw new Error('模型回复未完成');
      return response.output.flatMap(item=>item.type==='message'
        ? item.content.flatMap(part=>part.type==='output_text'?[part.text]:[]) : []).join('');
    },
  };
}
