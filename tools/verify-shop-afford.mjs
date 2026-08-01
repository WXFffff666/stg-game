/**
 * 验证商店按钮红字语义修复(买得起不再显示红字):
 *   1. _renderShopItems 不再用 inflated 表示红(已删除 inflated 变量与类拼接)
 *   2. 按钮 class 由 !canAfford 推导(unaffordable),与通胀无关
 *   3. 按钮 disabled 恰好在 !canAfford 时(保持现状)
 *   4. 通胀仅通过顶部 #shop-inflation-display 提示(原显示逻辑保留)
 *   5. getInflationMultiplier / applyInflation 未改动
 * 运行: node tools/verify-shop-afford.mjs
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const mainSrc = readFileSync(path.join(ROOT, 'src', 'legacy', 'main.js'), 'utf8');

let failures = 0;
function check(name, cond, detail = '') {
  if (cond) {
    console.log('  ✔ ' + name);
  } else {
    failures++;
    console.error('  ✘ ' + name + (detail ? ' — ' + detail : ''));
  }
}

console.log('== 1. 红字不再由通胀决定 ==');
check('_renderShopItems 不再计算 inflated 变量', !/var inflated = getInflationMultiplier\(\) > 1\.001/.test(mainSrc), '仍存在 inflated 变量');
check('按钮 class 不再拼接 inflated 类', !/\+\s*\(inflated \? ' inflated' : ''\)/.test(mainSrc), '按钮仍按 inflated 标红');

console.log('== 2. 按钮 class 由可买性推导 ==');
check('按钮 class 按 !canAfford 推导 unaffordable', /shop-item-btn' \+ \(!canAfford \? ' unaffordable' : ''\)/.test(mainSrc), '未按可买性推导 class');
const unaffordableLine = mainSrc.split('\n').find((l) => l.includes('unaffordable')) || '';
check('新增 unaffordable 行无英文注释', !/\/\/\s*[A-Za-z]/.test(unaffordableLine), '该行注释需为中文');

console.log('== 3. 按钮 disabled 恰好在 !canAfford 时 ==');
check('disabled 条件保持 (canAfford ? \'\' : \'disabled\')', /\(canAfford \? '' : 'disabled'\)/.test(mainSrc), 'disabled 条件被改动');

console.log('== 4. 通胀仅通过顶部提示展示 ==');
check('#shop-inflation-display 提示保留', /shop-inflation-display/.test(mainSrc), '通胀顶部提示丢失');
check('提示仍显示通胀百分比', /getInflationMultiplier\(\) - 1\) \* 100/.test(mainSrc), '通胀百分比计算丢失');

console.log('== 5. 通胀机制未改动 ==');
check('getInflationMultiplier 定义保留', /function getInflationMultiplier\(\)/.test(mainSrc), 'getInflationMultiplier 被改动');
check('applyInflation 定义保留', /function applyInflation\(basePrice\)/.test(mainSrc), 'applyInflation 被改动');
check('applyInflation 仍返回按通胀计算的整数价格', /Math\.floor\(basePrice \* getInflationMultiplier\(\)\)/.test(mainSrc), 'applyInflation 逻辑被改动');

console.log('');
if (failures > 0) {
  console.error(`FAILED: ${failures} check(s) failed`);
  process.exit(1);
}
console.log('ALL PASS — 商店按钮红字语义已修复:红=买不起,通胀仅顶部提示');
