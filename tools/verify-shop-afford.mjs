/**
 * 验证商店按钮 T9 配色规范落地(价格统一黄色,买不起不再禁用/标红):
 *   1. _renderShopItems 不再用 inflated 表示红(已删除 inflated 变量与类拼接)
 *   2. 按钮不再带 unaffordable 类(价格统一黄色,红字规则已删除)
 *   3. 按钮不再 disabled((canAfford ? '' : 'disabled') 模式不存在)
 *   4. 买不起仍可点击:点击失败统一 .flash-red 爆红闪烁 + 「金币不足」toast
 *   5. 商店按钮可买状态无绿色(.shop-item-btn.max-level 已改黄色)
 *   6. 通胀仅通过顶部 #shop-inflation-display 提示(原显示逻辑保留)
 *   7. getInflationMultiplier / applyInflation 未改动
 * 运行: node tools/verify-shop-afford.mjs
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const mainSrc = readFileSync(path.join(ROOT, 'src', 'legacy', 'main.js'), 'utf8');
const cssSrc = readFileSync(path.join(ROOT, 'src', 'styles', 'main.css'), 'utf8');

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

console.log('== 2. 价格统一黄色(unaffordable 类已移除) ==');
check('main.js 商店渲染无 unaffordable 类引用', !/unaffordable/.test(mainSrc), '仍引用 unaffordable 类');
check('main.css 无 .unaffordable 红字规则', !/\.unaffordable/.test(cssSrc), '仍存在 .unaffordable 样式规则');

console.log('== 3. 按钮不再 disabled ==');
check('购买按钮不再使用 (canAfford ? \'\' : \'disabled\') 模式', !/\(canAfford \? '' : 'disabled'\)/.test(mainSrc), 'disabled 条件模式仍存在');

console.log('== 4. 买不起仍可点击 + 爆红提示 ==');
check('点击失败绑定 .flash-red 爆红', /classList\.add\('flash-red'\)/.test(mainSrc), '未使用 classList.add(\'flash-red\')');
check('.flash-red 500ms 后移除', /classList\.remove\('flash-red'\)\s*;\s*}\s*,\s*500/.test(mainSrc), '缺少 500ms 定时移除');
check('「金币不足」toast 在购买失败路径', /ui\.showToast\('金币不足/.test(mainSrc), '缺少金币不足 toast');
check('CSS 定义 .shop-item-btn.flash-red 与 @keyframes flash-red', /\.shop-item-btn\.flash-red/.test(cssSrc) && /@keyframes flash-red/.test(cssSrc), '缺少 flash-red 样式/动画');

console.log('== 5. 可买状态无绿色 ==');
const maxLevelBlock = (cssSrc.match(/\.shop-item-btn\.max-level\s*\{[^}]*\}/) || [''])[0];
check('.shop-item-btn.max-level 不再用绿色(#44dd44/green)', !/#44dd44|green/i.test(maxLevelBlock), maxLevelBlock || '未找到 .shop-item-btn.max-level 规则');

console.log('== 6. 通胀仅通过顶部提示展示 ==');
check('#shop-inflation-display 提示保留', /shop-inflation-display/.test(mainSrc), '通胀顶部提示丢失');
check('提示仍显示通胀百分比', /getInflationMultiplier\(\) - 1\) \* 100/.test(mainSrc), '通胀百分比计算丢失');

console.log('== 7. 通胀机制未改动 ==');
check('getInflationMultiplier 定义保留', /function getInflationMultiplier\(\)/.test(mainSrc), 'getInflationMultiplier 被改动');
check('applyInflation 定义保留', /function applyInflation\(basePrice\)/.test(mainSrc), 'applyInflation 被改动');
check('applyInflation 仍返回按通胀计算的整数价格', /Math\.floor\(basePrice \* getInflationMultiplier\(\)\)/.test(mainSrc), 'applyInflation 逻辑被改动');

console.log('');
if (failures > 0) {
  console.error(`FAILED: ${failures} check(s) failed`);
  process.exit(1);
}
console.log('ALL PASS — 商店按钮 T9 配色规范已落地:价格统一黄色,不可买可点击+爆红提示,无绿色');
