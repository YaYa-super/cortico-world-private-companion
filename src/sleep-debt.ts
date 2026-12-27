/** 睡眠债只描述角色。清醒由真人对话佐证，补觉由实际进行过的休息佐证。 */
import type { CompanionConfig } from './config.ts';
import type { CompanionState } from './state.ts';
import { inWindow, localParts } from './time.ts';

const MINUTE = 60_000;

/** 仅处理短暂的对话与打盹区间。按真实分钟边界切分，覆盖跨午夜和非整点作息。 */
function scheduledSleep(start: number, end: number, tz: string, cfg: CompanionConfig): number {
  let total = 0;
  for (let at = start; at < end;) {
    const next = Math.min(end, (Math.floor(at / MINUTE) + 1) * MINUTE);
    if (inWindow(localParts(new Date(at), tz).minutes, cfg.sleepStart, cfg.sleepEnd)) total += next - at;
    at = next;
  }
  return total;
}

export function sleepDebtHint(minutes: number): string {
  if (minutes >= 60) return '你之前睡得少，今天明显犯困，有空可以补觉。';
  if (minutes >= 10) return '你之前少睡了一会儿，空闲时可以补觉。';
  return '';
}

/** 一个入站只结算一次。短间隔的连续对话合并，不在最后一条后预扣时间。 */
export function noteSleepInteraction(
  state: CompanionState, input: number, now: Date, tz: string, cfg: CompanionConfig,
): void {
  if (!Number.isFinite(input) || input > +now || +now - input > 10 * MINUTE
    || input <= (state.sleepInteractionAt ?? 0)) return;
  const previous = state.sleepConversationEnd ?? 0;
  const start = previous <= +now && input - previous <= 5 * MINUTE ? previous : input;
  state.sleepInteractionAt = input;
  state.sleepConversationEnd = +now;
  const lost = scheduledSleep(start, +now, tz, cfg);
  if (!lost) return;
  state.sleepDebtMinutes = (Math.round((state.sleepDebtMinutes || 0) * MINUTE) + lost) / MINUTE;
  // 基础作息把这段时间当作睡眠，扣回相应恢复并按清醒消耗处理。
  state.energy = Math.max(0, state.energy - (8 + Math.max(0, cfg.energyDecayPerHour || 0)) * lost / 3_600_000);
}

export function beginRest(state: CompanionState, now: Date, recoveryMinutes?: number): void {
  if (Date.parse(state.restUntil) > +now) return;
  state.activity = recoveryMinutes != null ? '补觉' : '打盹';
  state.location = '床';
  state.restStartedAt = now.toISOString();
  const minutes = recoveryMinutes != null ? Math.min(30, state.sleepDebtMinutes, recoveryMinutes) : 30;
  state.restUntil = new Date(+now + minutes * MINUTE).toISOString();
  if (recoveryMinutes != null) state.lastRecoveryDay = state.day;
}

/** 只抵扣锁定的补觉区间，开始、末尾、最近状态检查和真实打断共同界定时长。 */
export function recoverRest(
  state: CompanionState, now: Date, tz: string, cfg: CompanionConfig, latestInput: number | null,
): number {
  const until = Date.parse(state.restUntil);
  if (!Number.isFinite(until)) return 0;
  const last = Date.parse(state.updatedAt);
  const began = Date.parse(state.restStartedAt ?? '') || last;
  const interrupted = latestInput != null && latestInput >= began && latestInput <= +now && latestInput < until;
  const end = Math.min(+now, interrupted ? latestInput : until);
  if (interrupted) state.restUntil = new Date(end).toISOString();
  const start = Math.max(last, began, end - 30 * MINUTE);
  if (!(start < end)) return 0;
  // 正常夜间睡眠由原有作息恢复精力，不能再抵一次白天补觉。
  const extra = end - start - scheduledSleep(start, end, tz, cfg);
  state.sleepDebtMinutes = Math.max(0, Math.round(state.sleepDebtMinutes * MINUTE) - extra) / MINUTE;
  return extra;
}
