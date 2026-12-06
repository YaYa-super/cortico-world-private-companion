import type { BiliReadClient } from './channels/bili.ts';
import type { BiliWatchLedger } from './channels/bili-watch.ts';

export type IdleVideo = { bvid: string; title: string; duration: number; subtitles?: string };
export type IdleVideoMenu = { discover: IdleVideo[]; rewatch: IdleVideo[] };
export type WatchInterest = { watchId: string; at: string; title: string; text: string };

export interface IdleOpportunity {
  id: string;
  at: number;
  videos: IdleVideoMenu;
  account: BiliReadClient;
  modes: string[];
  qqAccount: string;
  watchInterest?: WatchInterest;
}

export interface IdleHistory {
  at?: number;
  day?: string;
  cues?: string[];
  lastWatch?: { bvid: string; title: string; choice: 'discover' | 'rewatch'; reason: string };
  watchInterest?: WatchInterest;
  qzoneDay?: string;
  qzoneText?: string;
}

export function shortlist(items: IdleVideo[], min: number, max: number): IdleVideo[] {
  const unique = new Map<string, IdleVideo>();
  for (const { bvid, title, duration } of items) {
    if (!bvid || !title || unique.has(bvid) || (duration && (duration < min || duration > max))) continue;
    unique.set(bvid, { bvid, title: title.slice(0, 120), duration });
    if (unique.size >= 8) break;
  }
  return [...unique.values()];
}

function searchChoices(hits: Awaited<ReturnType<BiliReadClient['search']>>): IdleVideo[] {
  return hits.map((item) => {
    const time = String(item.duration ?? '').split(':');
    const duration = time.every((part) => /^\d+$/.test(part)) ? time.reduce((s, part) => s * 60 + Number(part), 0) : 0;
    return { ...item, duration };
  });
}

export async function idleVideoMenu(account: BiliReadClient, ledger: BiliWatchLedger, topics: string,
  min: number, max: number, popularFallback = true): Promise<IdleVideoMenu> {
  const [history, hits] = await Promise.all([
    account.history(30).catch(() => []),
    topics ? account.search(topics, 16).catch(() => []) : [],
  ]);
  const seen = new Set(history.map((item) => item.bvid));
  const fresh = (items: IdleVideo[]) => shortlist(items.filter((item) => !seen.has(item.bvid) && !ledger.find(item)), min, max);
  const fromSearch = fresh(searchChoices(hits));
  const discover = fromSearch.length || !popularFallback ? fromSearch : fresh(await account.popular(24).catch(() => []));
  const own = ledger.list(200).map((item) => ({ ...item, duration: item.duration ?? 0 }));
  return { discover, rewatch: shortlist([...own, ...history], min, max) };
}


export async function preferSubtitles(account: BiliReadClient, items: IdleVideo[], allowVisual: boolean): Promise<IdleVideo[]> {
  const confirmed: IdleVideo[] = [], unknown: IdleVideo[] = [], visual: IdleVideo[] = [];
  for (const [i, item] of items.entries()) {
    try {
      if (await account.hasSubtitleTrack(item.bvid)) {
        confirmed.push({ ...item, subtitles: '有字幕轨' });
        if (confirmed.length >= 3) break;
      } else if (allowVisual && !visual.length) visual.push({ ...item, subtitles: '未发现字幕轨' });
    } catch {
      // A temporarily unavailable player endpoint is not evidence of missing captions.
      unknown.push(...items.slice(i, i + 2).map(v => ({ ...v, subtitles: '字幕待确认' })));
      break;
    }
  }
  return confirmed.length ? confirmed : unknown.length ? unknown : visual;
}
