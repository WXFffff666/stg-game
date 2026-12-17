/**
 * verify-v34-overhaul.mjs — v3.4.0 平衡重构、Bug 修复与多 Boss/进化系统门禁
 *
 * 校验项：
 *   1. combat-scaling.ts 行为验证（esbuild + vm 真实求值）：伤害阶梯、Boss 单击上限、波次护甲、敌机进化、多 Boss 数量、NaN/Infinity 防护
 *   2. 升级暂停修复：ui.js updatePause 与 core.js _syncPauseOverlay 在升级/商店/融合/背包弹窗时抑制手动暂停覆盖层
 *   3. 商店锁定与防重复购买修复：_waveShopContinue 保留未售锁定项、_purchaseShopItem 强制 item.sold = true 并清理锁定
 *   4. 默认击杀回血与吸血上限削弱：不再无条件每杀回 2%，改 0.2%+2.5s 冷却；每秒吸血上限收紧至 6%
 *   5. 融合与主动道具修复：executeSkillFusion 刷新属性；items.ts 使用提示与全屏炸弹击杀结算
 *   6. v3.4 新内容与敌机/Boss 进化：3 新战机、3 新敌机、2 新 Boss、4 新技能、敌机主动技能与多 Boss 机制
 *
 * 用法: node tools/verify-v34-overhaul.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let errors = 0;
const ok = (m) => console.log('OK: ' + m);
const bad = (m) => { console.error('FAIL: ' + m); errors++; };
const assert = (cond, m) => (cond ? ok(m) : bad(m));
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// 1. 行为验证：combat-scaling.ts
{
  const src = read('src/data/combat-scaling.ts');
  const out = transformSync(src, { loader: 'ts', format: 'cjs', target: 'es2020' });
  const mod = { exports: {} };
  const sandbox = { console, Math, Number, Object, Array, isFinite, isNaN, Infinity, NaN, module: mod, exports: mod.exports };
  vm.createContext(sandbox);
  vm.runInContext(out.code, sandbox);
  const cs = mod.exports;

  assert(cs.applyDamageSoftCap(200) === 200, '伤害阶梯 Tier1(200) 保持 100% 原始伤害');
  const d1 = cs.applyDamageSoftCap(1000);
  const d2 = cs.applyDamageSoftCap(5000);
  const d3 = cs.applyDamageSoftCap(20000);
  assert(d1 < 1000 && d1 > 400, `伤害阶梯 Tier2 软衰减生效（1000 → ${d1}）`);
  assert(d2 > d1 && d2 < 3000, `伤害阶梯 Tier3 保持单调且防膨胀（5000 → ${d2}）`);
  assert(d3 > d2 && d3 < 6000, `伤害阶梯 Tier4 高额输入受控（20000 → ${d3}）`);
  assert(Number.isFinite(cs.applyDamageSoftCap(NaN)) && Number.isFinite(cs.applyDamageSoftCap(Infinity)), '伤害阶梯对 NaN/Infinity 数值稳定');

  const capped = cs.applyBossHitCap(50000, 10000);
  assert(capped === 750, `Boss 单击上限生效（50000 on 10000HP → ${capped}）`);
  assert(cs.applyBossHitCap(50000, 10000, { isExecute: true }) === 50000, '处决效果可穿透 Boss 单击上限');

  assert(cs.computeEnemyWaveArmor(2) === 0, '前期波次护甲为 0');
  const a20 = cs.computeEnemyWaveArmor(20);
  const a200 = cs.computeEnemyWaveArmor(200);
  assert(a20 > 0.1 && a200 <= 0.38, `后期波次护甲平滑收敛至 38% 上限（W20=${a20.toFixed(2)}, W200=${a200.toFixed(2)}）`);

  assert(cs.computeEnemyEvolution(1).rank === 1 && !cs.computeEnemyEvolution(1).skillUnlock, 'W1 敌机为 Lv.1 且未解锁技能');
  assert(cs.computeEnemyEvolution(6).rank === 2 && cs.computeEnemyEvolution(6).skillUnlock, 'W6 敌机进化 Lv.2 并解锁主动技能');
  assert(cs.computeEnemyEvolution(25).rank === 5, 'W25 敌机达到 Lv.5 巅峰进化');

  assert(cs.getMultiBossCount(10) === 1 && cs.getMultiBossCount(20) === 2 && cs.getMultiBossCount(40) === 3, '多 Boss 波次阶梯正确（1/2/3）');
}

// 2. 升级暂停与模态抑制
{
  const uiSrc = read('src/legacy/ui.js');
  const coreSrc = read('src/legacy/core.js');
  assert(/_isModalPauseSuppressed\s*\(\)/.test(uiSrc) && /!this\._isModalPauseSuppressed\(\)/.test(uiSrc), 'ui.js updatePause 在升级/商店/融合弹窗期间抑制手动暂停层');
  assert(/fusion-screen/.test(coreSrc) && /backpack-screen/.test(coreSrc), 'core.js _syncPauseOverlay 覆盖所有模态窗口');
}

// 3. 商店锁定与限购修复 + 吸血削弱
{
  const mainSrc = read('src/legacy/main.js');
  assert(!/st\.lockedIndices = \[\];\s*st\.lockSlots/.test(mainSrc), '_waveShopContinue 不再清空跨波次商店锁定状态');
  assert(/item\.sold = true;[\s\S]{0,160}item\.locked = false;/.test(mainSrc), '_purchaseShopItem 强制标记售罄并解除已购商品锁定');
  assert(!/maxHp \* 0\.02/.test(mainSrc) && /maxHp \* 0\.002/.test(mainSrc), '默认击杀回血已由 2% 削减至 0.2% 并加冷却');
  assert(/maxHp \* 0\.06/.test(mainSrc) && !/maxHp \* 0\.2\)/.test(mainSrc), '每秒吸血上限已收紧至 6% maxHp/s');
  assert(/CombatScaling\.applyDamageSoftCap/.test(mainSrc), 'main.js 命中伤害已接入伤害阶梯软上限');
}

// 4. 融合与主动道具修复
{
  const skillsSrc = read('src/legacy/skills.js');
  const itemsSrc = read('src/engine/items.ts');
  assert(/executeSkillFusion[\s\S]{0,1500}recalculateStats/.test(skillsSrc), 'executeSkillFusion 融合后立即刷新玩家属性');
  assert(/已使用:/.test(itemsSrc) && /handleEnemyKilled/.test(itemsSrc), 'items.ts 主动道具提供使用提示且全屏炸弹触发击杀结算');
}

// 5. v3.4 内容扩展与敌机/Boss 进化系统
{
  const expSrc = read('src/engine/v34-expansion.ts');
  const enemiesSrc = read('src/legacy/enemies.js');
  const bootSrc = read('src/engine/bootstrap.ts');
  for (const id of ['hyperion', 'specter', 'seraphim', 'aegisCommander', 'prismLancer', 'novaWeaver', 'boss_voidEmperor', 'boss_solarSeraph', 'armorBreaker', 'tacticalOverclock', 'aegisCounter', 'bossHunter']) {
    assert(expSrc.includes(id), `v34-expansion.ts 注册了 ${id}`);
  }
  assert(/installV34Expansion/.test(bootSrc) && /installCombatScaling/.test(bootSrc), 'bootstrap.ts 已接入 v3.4 扩展与伤害阶梯');
  assert(/_updateEnemyActiveSkill/.test(enemiesSrc) && /_updateBossSpecialSkills/.test(enemiesSrc), 'enemies.js 已接入进化敌机主动技能与 Boss 强力演出技能');
  assert(/getMultiBossCount/.test(enemiesSrc) && /applyBossHitCap/.test(enemiesSrc), 'enemies.js 已接入多 Boss 波次与 Boss 单击上限');
}

if (errors > 0) {
  console.error(`\nFAILED: ${errors} v3.4 check(s) failed`);
  process.exit(1);
}
console.log('\nALL v3.4 overhaul checks PASSED');
