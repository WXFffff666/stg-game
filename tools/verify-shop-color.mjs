/**
 * verify-shop-color.mjs — 局内商店价格/不可购视觉校验 (T40, T9)
 *
 * 断言:
 *  1. src/legacy/main.js:
 *     - 无 unaffordable 类引用(注释除外; 应已废弃灰化模式);
 *     - 含 flash-red(买不起时爆红闪烁反馈);
 *     - 商店按钮无 disabled 模式: `(canAfford ? '' : 'disabled')` 不存在
 *       (价格统一黄色, 点击时爆红提示)。
 *  2. src/styles/main.css: 含 .flash-red 规则与 @keyframes flash-red 动画。
 *
 * 用法: node tools/verify-shop-color.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => {
  try { return fs.readFileSync(path.join(root, p), 'utf8'); }
  catch { return ''; }
};

let errors = 0;
function fail(msg) { console.error('FAIL:', msg); errors++; }
function ok(msg) { console.log('OK:', msg); }

// 注释剥离(与 verify-nodrops.mjs 一致的"注释除外"语义)
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\r\n]*/g, '');
}

const main = read('src/legacy/main.js');
if (!main) {
  console.error('FAIL: src/legacy/main.js 不存在');
  process.exit(1);
}

// --- 1a. 无 unaffordable 类引用(注释除外) ---
{
  const code = stripComments(main);
  const n = (code.match(/unaffordable/g) || []).length;
  if (n === 0) ok('main.js 无 unaffordable 类引用(注释除外)');
  else fail(`main.js 存在 ${n} 处 unaffordable 引用(应废弃)`);
}

// --- 1b. flash-red 爆红反馈 ---
{
  if (main.includes('flash-red')) ok('main.js 含 flash-red(购买失败爆红)');
  else fail('main.js 缺少 flash-red');
  if (/classList\.add\s*\(\s*'flash-red'\s*\)/.test(main)) ok('main.js 购买失败时 classList.add(flash-red)');
  else fail('main.js 缺少 classList.add(flash-red)');
  if (/classList\.remove\s*\(\s*'flash-red'\s*\)/.test(main)) ok('main.js 爆红后自动移除(classList.remove)');
  else fail('main.js 缺少 flash-red 移除逻辑');
}

// --- 1c. 无 disabled 模式 ---
{
  const disabledTernary = /canAfford\s*\?\s*['"]\s*['"]\s*:\s*['"]disabled['"]/;
  const m = main.match(disabledTernary);
  if (m) fail(`main.js 商店按钮仍用 disabled 模式: ${m[0].slice(0, 60)}`);
  else ok('main.js 无 `(canAfford ? \'\' : \'disabled\')` 模式(按钮不 disabled)');
  // 佐证: 商店按钮模板为 `shop-item-btn` 且绑定点击, 不因买不起禁用
  if (/class="shop-item-btn"/.test(main)) ok('局内商店按钮使用 shop-item-btn(统一可点击)');
  else fail('main.js 未找到 shop-item-btn 商店按钮模板');
}

// --- 2. main.css 爆红样式与动画 ---
{
  const css = read('src/styles/main.css');
  if (!css) {
    fail('src/styles/main.css 不存在');
  } else {
    if (/\.flash-red\s*\{/.test(css) || /\.shop-item-btn\.flash-red\s*\{/.test(css)) ok('main.css 含 .flash-red 规则');
    else fail('main.css 缺少 .flash-red 规则');
    if (/@keyframes\s+flash-red\s*\{/.test(css)) ok('main.css 含 @keyframes flash-red 动画');
    else fail('main.css 缺少 @keyframes flash-red');
  }
}

console.log(errors ? `\n${errors} shop-color verification error(s)` : '\nShop-color verification passed');
process.exit(errors ? 1 : 0);
