import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BiliWatchLedger } from '../src/channels/bili-watch.ts';

test('Bili 观看账本命中同标题重投', () => {
  const ledger = new BiliWatchLedger(join(mkdtempSync(join(tmpdir(), 'bili-ledger-')), 'watch.jsonl'));
  ledger.record({
    at: '2026-11-08T12:00:00.000Z',
    bvid: 'BV1Lr4e64E1G',
    title: '666，史上最抠门的大肥鱼，别人养鱼它养豆包，为了怕消耗token还严词拒绝“宠物不准上桌吃饭”',
    via: 'self',
  });
  assert.ok(ledger.find({ bvid: 'BV1Lr4e64E1G' }));
  assert.ok(ledger.find({ title: '666史上最抠门大肥鱼，别人养鱼他养豆包，为了怕消耗token还严词拒绝“宠物不准上桌吃饭”。' }));
});

test('旧 watched / fingerprints 会被导入', () => {
  const ledger = new BiliWatchLedger(join(mkdtempSync(join(tmpdir(), 'bili-legacy-')), 'watch.jsonl'));
  ledger.importLegacy(['BV1Lr4e64E1G'], ['666史上最抠门大肥鱼别人养鱼他养豆包']);
  assert.ok(ledger.find({ bvid: 'BV1Lr4e64E1G' }));
  assert.ok(ledger.find({ title: '666史上最抠门大肥鱼，别人养鱼他养豆包' }));
});

test('有明确 BV 时不同集与同名投稿均独立，只有标题时仍能匹配重投', () => {
  const ledger = new BiliWatchLedger(join(mkdtempSync(join(tmpdir(), 'bili-series-')), 'watch.jsonl'));
  const title = '鲸鲸和主人的日常生活记录特别篇今天又发生了什么有趣的事情第';
  ledger.record({ at: new Date().toISOString(), bvid: 'BV1Lr4e64E1G', title: title + '1集', via: 'self' });
  assert.equal(ledger.find({ bvid: 'BV1xx411c7mD', title: title + '2集' }), null);
  assert.equal(ledger.find({ bvid: 'BV1xx411c7mD', title: title + '1集' }), null);
  assert.ok(ledger.find({ title: title + '1集' }));
});
