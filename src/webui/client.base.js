/**
 * Coopanion 浏览器端入口。
 *
 * 各面板的实现分别放在同名模块。tools/build-webui.mjs 会把它们
 * 分别包进 IIFE 内联进 client.js（宿主只发 manifest 声明的这一个 JS 文件）。
 */
import settings from './settings.js';
import life from './life.js';
import gomoku from './gomoku.js';
import qq from './qq.js';
import bili from './bili.js';

export default {
  panels: {
    ...settings.panels,
    ...life.panels,
    ...gomoku.panels,
    ...qq.panels,
    ...bili.panels,
  },
};
