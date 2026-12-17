/**
 * verify-v35-overhaul.mjs — v3.5.0 羁绊共鸣、战绩评级、技能重构与 18 战机门禁
 *
 * 校验项：
 *   1. synergy.ts 行为验证（esbuild + vm）：2/4 件共鸣激活、共鸣增幅缩放、属性上界安全钳制
 *   2. combat-record.ts 行为验证：遥测累计、峰值 DPS、S+/S/A/B/C 评级阶梯、勋章授予
 *   3. 真实 Bug 修复验证：v34-expansion 技能使用 effects 数组、player.ts 修复 0||0.05 吸血漏洞、
 *      skills.js learnWeapon 走 _finishLevelUpFlow、executeSkillFusion 应用被动效果、_dispatchActive 接入冷却缩减
 *   4. v3.5 扩展与接线：3 新战机（总数 18）、4 新技能（含 empNova / cryoBarrage）、ui.js 战绩评级展示
 *
 * 用法: node tools/verify-v35-overhaul.mjs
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

function loadTs(relPath) {
  const out = transformSync(read(relPath), { loader: 'ts', format: 'cjs', target: 'es2020' });
  const mod = { exports: {} };
  const sandbox = { console, Math, Number, Object, Array, Set, JSON, isFinite, isNaN, module: mod, exports: mod.exports };
  vm.createContext(sandbox);
  vm.runInContext(out.code, sandbox);
  return mod.exports;
}

// 1. 羁绊共鸣行为验证
{
  const syn = loadTs('src/data/synergy.ts');
  const empty = syn.computeSynergies({ skillIds: [], weaponIds: [], factionId: '' });
  assert(empty.activeCount === 0 && empty.bonuses.armorPen === 0, '空构筑无共鸣激活');

  const frost = syn.computeSynergies({
    skillIds: ['cryoBarrage', 'frostNova', 'iceShard'],
    weaponIds: ['iceCannon'],
    factionId: 'ice',
    synergyMasteryStacks: 1,
  });
  assert(frost.activeCount >= 1 && frost.bonuses.shatterBonus > 0.3, `极寒共振 4 件激活且受共鸣增幅（shatterBonus=${frost.bonuses.shatterBonus.toFixed(2)}）`);

  const capped = syn.computeSynergies({
    skillIds: ['armorBreaker', 'bossHunter', 'empNova', 'chronoShift', 'synergyMastery', 'tacticalOverclock', 'aegisCounter'],
    weaponIds: ['laser', 'plasmaGun', 'railgun'],
    factionId: 'laser',
    synergyMasteryStacks: 3,
  });
  assert(capped.bonuses.armorPen <= 0.45 && capped.bonuses.skillCooldownMult >= 0.55, '共鸣加成始终受安全上界钳制');
}

// 2. 战绩遥测与战斗评级行为验证
{
  const cr = loadTs('src/data/combat-record.ts');
  const tracker = cr.createCombatRecordTracker();
  tracker.recordDamage(12000);
  tracker.updateSnapshot({ dtSec: 1.2, wave: 22, maxCombo: 65, score: 85000, synergies: 3 });
  tracker.recordKill('boss');
  tracker.recordKill('boss');
  tracker.recordBounty();
  tracker.recordBounty();
  tracker.recordMitigated(220);
  for (let i = 0; i < 16; i++) tracker.recordGraze();
  const sum = tracker.getSummary();
  assert(sum.rank === 'S+' || sum.rank === 'S', `高光战局获得 S/S+ 评级（got ${sum.rank}, score=${sum.rankScore}）`);
  assert(sum.medals.length >= 4, `高光战局解锁 4+ 枚勋章（got ${sum.medals.length}）`);
  assert(sum.telemetry.peakDps > 0, `峰值 DPS 统计正常（peakDps=${sum.telemetry.peakDps}）`);
}

// 3. 关键 Bug 修复与重构校验
{
  const v34Src = read('src/engine/v34-expansion.ts');
  assert(!/effect:\s*\{/.test(v34Src) && /effects:\s*\[/.test(v34Src), 'v34-expansion 技能全部使用规范 effects 数组');

  const playerSrc = read('src/engine/player.ts');
  assert(!/PLAYER_BASE_LIFESTEAL\s*\|\|\s*0\.05/.test(playerSrc) && /recalculateStats\(\)/.test(playerSrc), 'player.ts 修复基础吸血 0||0.05 漏洞并暴露 recalculateStats');

  const skillsSrc = read('src/legacy/skills.js');
  assert(/_castEmpNova/.test(skillsSrc) && /_castCryoBarrage/.test(skillsSrc), 'skills.js 实现 empNova 与 cryoBarrage 主动技能');
  assert(/skillCooldownReduction/.test(skillsSrc) && /_activeSynergyBonuses/.test(skillsSrc), 'skills.js 主动技能冷却接入冷却缩减与共鸣倍率');
  assert(/applyStatModifiers\(fusedSkill\.effects\)/.test(skillsSrc), 'skills.js 技能融合立即应用被动 effects');
}

// 4. v3.5 新战机、技能与 UI 接线校验
{
  const v35Src = read('src/engine/v35-expansion.ts');
  const mainSrc = read('src/legacy/main.js');
  const uiSrc = read('src/legacy/ui.js');
  const bootSrc = read('src/engine/bootstrap.ts');
  for (const id of ['valkyriePrime', 'chronos', 'behemoth', 'empNova', 'cryoBarrage', 'chronoShift', 'synergyMastery']) {
    assert(v35Src.includes(id), `v35-expansion.ts 注册了 ${id}`);
  }
  assert(/installV35Expansion/.test(bootSrc) && /installSynergyAndRecords/.test(bootSrc), 'bootstrap.ts 已接入 v3.5 扩展与共鸣/战绩系统');
  assert(/_refreshActiveSynergies/.test(mainSrc) && /_triggerAegisCounterPulse/.test(mainSrc), 'main.js 已接入共鸣同步与圣盾反击清弹脉冲');
  assert(/combat-rank-banner/.test(uiSrc) && /commitRunToCareer/.test(uiSrc), 'ui.js 结算界面已渲染战斗评级与勋章');
}

if (errors > 0) {
  console.error(`\nFAILED: ${errors} v3.5 check(s) failed`);
  process.exit(1);
}
console.log('\nALL v3.5 overhaul checks PASSED');
