/**
 * verify-economy.mjs — 局内商店/经济系统校验 (T40)
 *
 * 断言 src/legacy/main.js:
 *  1. IN_RUN_SHOP_ITEMS: 无 pickupRange 掉落字段项; 每项含 costGrowth(几何递增);
 *  2. getInRunUpgradeCost 含 Math.pow(costGrowth, level) 几何递增公式;
 *  3. KILL_GOLD_WAVE_GROWTH 击杀直给波次增长常量存在;
 *  4. 无效果递减映射: fireRate 效果为线性乘算(-level * 0.12),
 *     无 0.85^ 之类衰减公式(整段商店块与全局均无 0.85 衰减)。
 *
 * 用法: node tools/verify-economy.mjs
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

const main = read('src/legacy/main.js');
if (!main) {
  console.error('FAIL: src/legacy/main.js 不存在');
  process.exit(1);
}

// --- 1. IN_RUN_SHOP_ITEMS 块 ---
const blockStart = main.indexOf('const IN_RUN_SHOP_ITEMS');
const blockEnd = main.indexOf('\n  ];', blockStart);
if (blockStart === -1 || blockEnd === -1) {
  fail('main.js 未找到 IN_RUN_SHOP_ITEMS 数组');
} else {
  const block = main.slice(blockStart, blockEnd);
  // 1a. 无 pickupRange(纯直给/商店, 无掉落拾取半径)
  if (block.includes('pickupRange')) fail('IN_RUN_SHOP_ITEMS 含 pickupRange(不应有掉落拾取项)');
  else ok('IN_RUN_SHOP_ITEMS 无 pickupRange 掉落字段');
  // 1b. costGrowth 项
  const cgCount = (block.match(/costGrowth\s*:/g) || []).length;
  const itemCount = (block.match(/\{ id: '/g) || []).length;
  if (cgCount > 0 && cgCount >= itemCount) ok(`IN_RUN_SHOP_ITEMS ${itemCount} 项均含 costGrowth(${cgCount} 处)`);
  else fail(`IN_RUN_SHOP_ITEMS costGrowth 覆盖不足: ${cgCount}/${itemCount}`);
  // 1c. fireRate 效果为线性乘算(无 0.85 衰减)
  if (/stat: 'attackSpeed', op: 'multiply', value: -level \* 0\.12/.test(block)) {
    ok('fireRate 效果为线性乘算(-level * 0.12, 无衰减)');
  } else {
    fail('fireRate 效果公式异常(应为 attackSpeed multiply -level * 0.12)');
  }
  // 1d. 块内无 0.85 衰减常数
  if (block.includes('0.85')) fail('IN_RUN_SHOP_ITEMS 含 0.85 衰减常数');
  else ok('IN_RUN_SHOP_ITEMS 无 0.85 衰减常数');
}

// --- 2. getInRunUpgradeCost 几何递增 ---
const costFn = main.indexOf('function getInRunUpgradeCost');
if (costFn === -1) {
  fail('main.js 未找到 getInRunUpgradeCost');
} else {
  const body = main.slice(costFn, costFn + 1600);
  if (/Math\.pow\s*\(\s*item\.costGrowth/.test(body)) ok('getInRunUpgradeCost 含 Math.pow(costGrowth, level) 几何递增');
  else fail('getInRunUpgradeCost 缺少 Math.pow(costGrowth, level)');
}

// --- 3. KILL_GOLD_WAVE_GROWTH 常量 ---
const kgm = main.match(/const\s+KILL_GOLD_WAVE_GROWTH\s*=\s*([0-9.]+)/);
if (kgm) ok(`KILL_GOLD_WAVE_GROWTH 常量存在(= ${kgm[1]})`);
else fail('main.js 缺少 KILL_GOLD_WAVE_GROWTH 常量');

// --- 4. 全局无效果递减映射(0.85^ 之类) ---
const decayPats = [
    [/Math\.pow\s*\(\s*0\.85/g, 'Math.pow(0.85)'],
  [/0\.85\s*\^/g, '0.85 ^'],
  [/0\.85\s*\*\*/g, '0.85 **'],
];
let decayFound = 0;
for (const [re, label] of decayPats) {
  const n = (main.match(re) || []).length;
  if (n > 0) { fail(`main.js 存在效果递减公式(${label}) ×${n}`); decayFound += n; }
}
if (decayFound === 0) ok('main.js 无 0.85^ 效果递减映射(fireRate 等效果线性叠加)');

console.log(errors ? `\n${errors} economy verification error(s)` : '\nEconomy verification passed');
process.exit(errors ? 1 : 0);
