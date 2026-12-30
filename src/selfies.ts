import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CompanionConfig } from './config.ts';
import { generateSelfie, SelfieError, selfieSetupReason } from './selfie-image.ts';
import { imageForVision } from './channels/image-view.ts';
import { readJson, writeJsonAtomic } from './store.ts';

type Status = 'saved' | 'pending' | 'sent' | 'failed' | 'uncertain';
type Target = { owner: string; account: string };
type Plan = Target & { dueAt: string; message: string };
type Photo = {
  id: string; at: string; caption: string; mime: string; status: Status; plan?: Plan;
};
type Index = { day: string; attempts: number; items: Photo[] };
type Session = {
  cfg: CompanionConfig;
  secret: (name: string) => string;
  storeSecret: (name: string, value: string) => void;
};
const CREDENTIAL = 'COMPANION_SELFIE_CREDENTIAL';
const types: Record<string,string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const idPattern = /^[a-f0-9]{32}$/;
const qq = /^[1-9]\d{4,11}$/;
const base = (s: string) => s.trim().replace(/\/+$/, '');
const clean = (s: unknown) => typeof s === 'string' ? s.trim().replace(/\s+/g, ' ') : '';

function goodPhoto(p: Photo) {
  return typeof p?.id === 'string' && idPattern.test(p.id) && Object.hasOwn(types, p.mime)
    && typeof p.caption === 'string' && Number.isFinite(Date.parse(p.at))
    && ['saved','pending','sent','failed','uncertain'].includes(p.status)
    && (p.status !== 'pending' || (p.plan && qq.test(p.plan.owner) && qq.test(p.plan.account)
      && typeof p.plan.message === 'string' && Number.isFinite(Date.parse(p.plan.dueAt))));
}

/** 图像仅存本地，编号由扩展创建。模型不接触文件路径、密钥、接收人的号码。 */
export class SelfieAlbum {
  private dir: string;
  private file: string;
  private ctx: Session;
  private index: Index = {day:'', attempts:0, items:[]};
  private damaged = false;
  private sending = '';
  private generating = false;
  generate = generateSelfie;

  constructor(dir: string, ctx: Session) {
    this.ctx = ctx;
    this.dir = join(dir, 'selfies');
    this.file = join(this.dir, 'index.json');
    if (!existsSync(this.file)) return;
    const data = readJson<Index | null>(this.file, null);
    if (!data || typeof data.day !== 'string' || !Number.isInteger(data.attempts) || data.attempts < 0
      || !Array.isArray(data.items) || !data.items.every(goodPhoto)) this.damaged = true;
    else this.index = data;
  }

  private commit(next: Index) {
    if (this.damaged) throw new Error('自拍相册索引异常，已保留原文件。');
    writeJsonAtomic(this.file, next);
    this.index = next;
  }

  private replace(photo: Photo, status: Status, plan?: Plan) {
    const items = this.index.items.map(p => p.id === photo.id ? { ...p, status, plan } : p);
    this.commit({ ...this.index, items });
  }

  private find(id: unknown) {
    const photo = this.index.items.find(item => item.id === id);
    if (!photo) throw new Error('照片不存在，请重新查看相册。');
    return photo;
  }

  private path(p: Photo) { return join(this.dir, p.id + '.' + types[p.mime]); }

  private bytes(p: Photo) {
    const path = this.path(p);
    const attr = lstatSync(path);
    if (!attr.isFile() || !attr.size || attr.size > 8 * 1024 * 1024) throw new Error('照片不可用。');
    return readFileSync(path);
  }

  image(id: unknown) {
    const p = this.find(id);
    return 'data:' + p.mime + ';base64,' + this.bytes(p).toString('base64');
  }

  preview(id: string) {
    const path = this.path(this.find(id));
    if (!lstatSync(path).isFile()) return null;
    return imageForVision(path, 512);
  }

  update(value: unknown) {
    const {id, action} = (value ?? {}) as Record<string,unknown>;
    const photo = this.find(id);
    if (this.sending === id) throw new Error('照片正在发送，请等待回执。');
    if (action === 'cancel' && photo.status === 'pending') {
      this.replace(photo, 'saved');
    } else if (action === 'delete') {
      const path = this.path(photo);
      if (existsSync(path)) unlinkSync(path);
      this.commit({ ...this.index, items: this.index.items.filter(p => p.id !== id) });
    } else throw new Error('照片状态已变化，请刷新相册。');
    return true;
  }

  /** 换服务时不把原服务的密钥带过去。宿主 secret 不接受空值，以禁用标记覆盖旧值。 */
  private key() {
    const secret = this.ctx.secret?.(CREDENTIAL);
    if (!secret || secret === '-') return '';
    try {
      const auth = JSON.parse(Buffer.from(secret,'base64url').toString('utf8'));
      return auth.base === base(this.ctx.cfg.selfieBaseUrl || '') && typeof auth.key === 'string' ? auth.key : '';
    } catch { return ''; }
  }

  credential(input?: unknown) {
    const cfg = this.ctx.cfg;
    if (input !== undefined) {
      const { key, baseUrl, clear } = (input ?? {}) as Record<string, unknown>;
      if (clear === true) this.ctx.storeSecret(CREDENTIAL,'-');
      else {
        if (typeof baseUrl !== 'string' || !base(baseUrl) || base(baseUrl) !== base(cfg.selfieBaseUrl || ''))
          throw new Error('请先保存生图服务地址。');
        if (typeof key !== 'string' || !key || /\s/.test(key) || key.length > 2048) throw new Error('请检查密钥格式。');
        const auth = JSON.stringify({ base:base(baseUrl), key });
        this.ctx.storeSecret(CREDENTIAL, Buffer.from(auth).toString('base64url'));
      }
    }
    return { configured:Boolean(this.key()) };
  }

  private options() {
    const cfg = this.ctx.cfg;
    return { codex:!!cfg.codexImageEnabled, baseUrl:cfg.selfieBaseUrl || '', model:cfg.selfieModel || '', apiKey:cfg.codexImageEnabled ? '' : this.key(),
      responseFormat:cfg.selfieResponseFormat, size:cfg.selfieSize,
      referencePath:cfg.selfieReferencePath || '', outfit:cfg.selfieOutfit || '' };
  }

  reason() {
    const cfg = this.ctx.cfg;
    if (this.damaged) return '相册索引损坏，已停止生图和分享。';
    if (!cfg.selfieEnabled) return '自拍默认关闭，可在「配置 → 表达与自拍」开启。';
    if (!cfg.idleActivitiesEnabled) return '请先开启「闲时主动做事」。';
    const opts = this.options();
    return selfieSetupReason(opts, opts.apiKey);
  }

  list() {
    const reason = this.reason();
    const items = this.index.items.map(({id,at,caption,status,plan}) =>
      ({id,at,caption,status,...(plan && status === 'pending' ? {dueAt:plan.dueAt} : {})}));
    return {enabled:!!this.ctx.cfg.selfieEnabled, ready:!reason, reason, items};
  }

  canTake(day: string) {
    const limit = Math.min(5, Math.max(1, Math.trunc(this.ctx.cfg.selfieDailyLimit) || 1));
    return !this.generating && !this.reason() && (this.index.day !== day || this.index.attempts < limit);
  }

  saved() { return this.index.items.filter(p => p.status === 'saved').slice(0,5).map(({id,caption})=>({id,caption})); }

  hasPending() { return this.index.items.some(p => p.status === 'pending'); }

  async take(day: string, activity: string, scene: string, signal: AbortSignal, recentLook = '') {
    if (!this.canTake(day)) throw new SelfieError('本次不能生图。');
    this.generating = true;
    let counted = false;
    let saving = false;
    try {
      const opts = this.options();
      // 完成本地校验后、提交前持久化。请求一旦发出，即使超时或进程退出也不退还次数。
      const beforeSubmit = () => {
        if (signal.aborted || !this.ctx.cfg.selfieEnabled) throw new SelfieError('自拍已取消');
        try {
          this.commit({...this.index, day, attempts: (this.index.day === day ? this.index.attempts : 0) + 1});
        } catch { throw new SelfieError('自拍次数写入失败，未提交生图请求'); }
        counted = true;
      };
      const {bytes,mime} = await this.generate({...opts, outfit:opts.outfit.trim() || recentLook, activity, scene}, signal, beforeSubmit);
      if (signal.aborted || !this.ctx.cfg.selfieEnabled) throw new SelfieError('自拍已取消');
      if (!Object.hasOwn(types,mime) || !bytes.length) throw new SelfieError('自拍生图未返回有效图片');
      saving = true;
      const p:Photo = {id:randomUUID().replaceAll('-',''), at:new Date().toISOString(), caption:scene, mime, status:'saved'};
      writeFileSync(this.path(p),bytes,{flag:'wx',mode:0o600});
      try { this.commit({...this.index, items:[p,...this.index.items]}); }
      catch (err) { unlinkSync(this.path(p)); throw err; }
      return p.id;
    } catch (error) {
      const reason = error instanceof SelfieError ? error.message
        : saving ? '自拍生成后未能保存，请检查相册目录和磁盘空间' : '自拍生图失败';
      throw new SelfieError(reason, counted);
    } finally { this.generating = false; }
  }

  target(account: string): Target | null {
    const cfg = this.ctx.cfg;
    const owner = String(cfg.companionOwnerQq || '').trim();
    return !this.damaged && cfg.selfieEnabled && cfg.selfieShareEnabled && cfg.idleActivitiesEnabled
      && cfg.proactiveEnabled && cfg.qqChannelEnabled && qq.test(owner) && qq.test(account) && account !== owner
      ? { owner,account } : null;
  }

  schedule(id: string, target: Target, args: Record<string,unknown>) {
    const p = this.find(id);
    if (p.status !== 'saved') throw new Error('该照片不再可分享，请勿重发。');
    const message = clean(args.caption);
    const delay = args.delay_minutes ?? 0;
    if (typeof delay !== 'number' || !Number.isInteger(delay) || delay < 0 || delay > 1440
      || message.length > 120 || /\[CQ:/i.test(message)) throw new Error('请检查延迟时间或分享文字。');
    this.replace(p,'pending',{...target,message,dueAt:new Date(Date.now()+delay*60000).toISOString()});
  }

  /** 断线时先保留预约；用户关闭、换号或过期就撤下，绝不重新定向。 */
  due(now: Date, account: string) {
    if (this.damaged || this.sending) return;
    let due: Photo | undefined;
    let changed = false;
    const items = this.index.items.map(p => {
      if (p.status !== 'pending' || !p.plan) return p;
      const target = this.target(account || p.plan.account);
      const age = +now - Date.parse(p.plan.dueAt);
      if (!target || target.owner !== p.plan.owner || target.account !== p.plan.account || age > 12*3600000) {
        changed = true;
        return {...p,status:'saved' as const,plan:undefined};
      }
      if (account && age >= 0) due = p;
      return p;
    });
    if (changed) this.commit({...this.index,items});
    if (due) return {id:due.id,caption:due.caption,message:due.plan!.message};
  }

  async send(id: string, account: string, call: (params:Record<string,unknown>) => Promise<unknown>): Promise<Status> {
    const p = this.find(id);
    if (this.sending || !account || p.status !== 'pending' || !p.plan || this.due(new Date(),account)?.id !== id)
      throw new Error('分享预约已变化。');
    let data:Buffer;
    try { data = this.bytes(p); }
    catch { this.replace(p,'failed'); return 'failed'; }
    const message:unknown[] = [{ type:'image',data:{file:'base64://'+data.toString('base64')} }];
    if (p.plan.message) message.push({type:'text',data:{text:p.plan.message}});
    // 先关闭重发入口。若交给 OneBot 后进程崩溃，无法区分回执丢失和未发送。
    this.replace(p,'uncertain');
    this.sending = id;
    try {
      const response = await call({user_id:p.plan.owner,message}) as
        {status?:string;retcode?:number;data?:{message_id?:unknown}};
      if (response?.status === 'failed' || response?.retcode) {
        this.replace(p,'failed');
        return 'failed';
      }
      if (response?.status !== 'ok' || response?.retcode !== 0 || !/^-?\d+$/.test(String(response.data?.message_id))) return 'uncertain';
      this.replace(p,'sent');
      return 'sent';
    } catch (error) {
      if ((error as Error)?.name === 'OneBotRejected') {
        this.replace(p,'failed');
        return 'failed';
      }
      return 'uncertain';
    } finally { this.sending = ''; }
  }
}
