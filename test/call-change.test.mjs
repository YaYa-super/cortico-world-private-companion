import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

// 与面板打包方式保持一致，复用浏览器端函数，无需摄像头或额外导出。
const source = readFileSync(new URL('../src/webui/call.js', import.meta.url), 'utf8');
const changed = runInNewContext(source.split('export default')[0] + '\ncallSceneChanged');

function frame(pixel) {
  const data = new Uint8ClampedArray(32 * 24 * 4);
  for (let i = 0; i < 32 * 24; i++) data.set([...pixel(i % 32, Math.floor(i / 32)), 255], i * 4);
  return data;
}

const wall = frame(() => [110, 110, 110]);

test('通话观察只接收有效首帧，静态画面、轻微曝光变化和稀疏噪点不触发', () => {
  assert.equal(changed(null, wall), true);
  assert.equal(changed(wall, new Uint8ClampedArray(0)), false);
  assert.equal(changed(wall, wall.slice()), false);
  assert.equal(changed(wall, frame((x, y) => (x + y * 32) % 43 === 0
    ? [240, 30, 200] : [122 + x % 5, 124, 126 - y % 4])), false);
});

test('画面轻微平移不触发，切换场景和展示新物件会触发', () => {
  const pattern = (x, y) => [x % 4 < 2 ? 210 : 60, y % 6 < 2 ? 210 : 60, 90];
  const scene = frame(pattern);
  assert.equal(changed(scene, frame((x, y) => pattern(x + 1, y + 1))), false);
  assert.equal(changed(scene, wall), true);
  const object = frame((x, y) => x >= 12 && x < 19 && y >= 9 && y < 15
    ? [220, 65, 45] : [110, 110, 110]);
  assert.equal(changed(wall, object), true);
  assert.equal(changed(object, wall), true);
});
