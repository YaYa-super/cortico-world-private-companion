/**
 * Coopanion 浏览器端入口。
 *
 * 各面板的实现分别放在同名模块。tools/build-webui.mjs 会把它们
 * 分别包进 IIFE 内联进 client.js（宿主只发 manifest 声明的这一个 JS 文件）。
 */
import settings from './settings.js';
import life from './life.js';
import call from './call.js';
import chess from './chess.js';
import qq from './qq.js';
import bili from './bili.js';

export default {
  panels: call.withCallBar({
    ...settings.panels,
    ...life.panels,
    ...call.panels,
    ...chess.panels,
    ...qq.panels,
    ...bili.panels,
  }),
};
