/**
 * verify-multifaction.mjs — 多流派附加系统校验 (T36)
 *
 * 断言 src/legacy/secondary-factions.js / ui.js / main.js:
 *  1. secondary-factions.js 存在且含核心 API:
 *     canUnlock / unlock / applyEffects / notifyBossKilled / reset;
 *  2. 平衡常量: PASSIVE_SCALE = 0.5(附加流派被动衰减),
 *     MAX_SECONDARY_FACTIONS >= 3(本局最多附加流派数);
 *  3. 双解锁代价常量: UNLOCK_GOLD_COSTS(2 万/4 万/8 万金币)
 *     与 UNLOCK_BOSS_THRESHOLDS(3/6/9 Boss 击杀);
 *  4. ui.js 含「流派附加」UI: btn-pause-factions 或 _showFactionAttachView;
 *  5. main.js 含 notifyBossKilled 钩子调用(击杀 Boss 时累计)
 *     与 window.addInRunGold 暴露(金币直给函数全局挂载)。
 *
 * 用法: node tools/verify-multifaction.mjs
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

// secondary-factions 已迁到 src/engine/secondary-factions.ts（v3.1.26）。
// 本门禁全是文本断言（常量值、方法名），迁移不改内容形态，只需换路径。
const sec = read('src/engine/secondary-factions.ts');
if (!sec) {
  console.error('FAIL: src/engine/secondary-factions.ts 不存在');
  process.exit(1);
}

// --- 1. 核心 API 存在性 ---
console.log('[1] 核心 API:');
for (const fn of ['canUnlock', 'unlock', 'applyEffects', 'notifyBossKilled', 'reset']) {
  if (new RegExp(`\\b${fn}\\s*=\\s*function`).test(sec)) ok(`SecondaryFactionSystem.${fn} 存在`);
  else fail(`SecondaryFactionSystem.${fn} 缺失`);
}

// --- 2. 平衡常量 ---
console.log('[2] 平衡常量:');
const scale = sec.match(/var\s+PASSIVE_SCALE\s*=\s*([0-9.]+)/);
if (scale && Number(scale[1]) === 0.5) ok(`PASSIVE_SCALE = ${scale[1]}(附加流派被动 ×0.5 衰减)`);
else fail(`PASSIVE_SCALE 缺失或非 0.5(${scale ? scale[1] : '未找到'})`);

const maxSec = sec.match(/var\s+MAX_SECONDARY_FACTIONS\s*=\s*(\d+)/);
if (maxSec && Number(maxSec[1]) >= 3) ok(`MAX_SECONDARY_FACTIONS = ${maxSec[1]}(>= 3)`);
else fail(`MAX_SECONDARY_FACTIONS 缺失或 < 3(${maxSec ? maxSec[1] : '未找到'})`);

// --- 3. 双解锁代价常量 ---
console.log('[3] 双解锁代价常量:');
const goldCosts = sec.match(/var\s+UNLOCK_GOLD_COSTS\s*=\s*\[([^\]]*)\]/);
if (goldCosts) ok(`UNLOCK_GOLD_COSTS = [${goldCosts[1]}](金币解锁)`);
else fail('UNLOCK_GOLD_COSTS 常量缺失');

const bossThr = sec.match(/var\s+UNLOCK_BOSS_THRESHOLDS\s*=\s*\[([^\]]*)\]/);
if (bossThr) ok(`UNLOCK_BOSS_THRESHOLDS = [${bossThr[1]}](Boss 击杀解锁)`);
else fail('UNLOCK_BOSS_THRESHOLDS 常量缺失');

// --- 4. ui.js「流派附加」UI ---
console.log('[4] ui.js 流派附加 UI:');
const ui = read('src/legacy/ui.js');
if (!ui) {
  fail('src/legacy/ui.js 不存在');
} else {
  const hasBtn = ui.includes('btn-pause-factions');
  const hasView = ui.includes('_showFactionAttachView');
  if (hasBtn) ok('ui.js 含 btn-pause-factions 入口');
  else if (hasView) ok('ui.js 含 _showFactionAttachView 视图(无独立按钮)');
  else fail('ui.js 缺少流派附加 UI(btn-pause-factions / _showFactionAttachView 均未找到)');
}

// --- 5. main.js 钩子与金币暴露 ---
console.log('[5] main.js 钩子与暴露:');
const main = read('src/legacy/main.js');
if (!main) {
  fail('src/legacy/main.js 不存在');
} else {
  if (/SecondaryFactionSystem\.notifyBossKilled\s*\(\)/.test(main)) ok('main.js 含 notifyBossKilled 钩子调用');
  else fail('main.js 缺少 SecondaryFactionSystem.notifyBossKilled() 调用');
  if (/window\.addInRunGold\s*=\s*addInRunGold/.test(main)) ok('main.js 暴露 window.addInRunGold');
  else fail('main.js 缺少 window.addInRunGold 暴露');
}

// --- 汇总 ---
console.log('----------------------------------------');
if (errors === 0) {
  console.log('RESULT: PASS — 多流派附加系统 API / 常量 / UI / 钩子完整');
  process.exit(0);
} else {
  console.log(`RESULT: FAIL — ${errors} 项断言未通过`);
  process.exit(1);
}
