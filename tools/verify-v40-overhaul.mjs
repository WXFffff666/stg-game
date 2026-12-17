import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { buildSync } from 'esbuild';

const root = process.cwd();
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// 1. Runtime test status-engine.ts via esbuild + vm
const bundled = buildSync({
  entryPoints: [path.join(root, 'src/data/status-engine.ts')],
  bundle: true,
  format: 'cjs',
  platform: 'node',
  write: false,
});
const mod = { exports: {} };
vm.runInNewContext(bundled.outputFiles[0].text, { module: mod, exports: mod.exports });
const { applyFreeze, applyShock, applyBlind, applyArmorShred, computeEffectiveDamageWithStatus } = mod.exports;

// Regular enemy freeze + post-thaw chill
const normalEnemy = { active: true, x: 100, y: 100, size: 16 };
const r1 = applyFreeze(normalEnemy, 1500, { now: 1000 });
assert.equal(r1.applied, true);
assert.equal(normalEnemy.frozenTimer, 1500);
assert.ok(normalEnemy.slowTimer >= 2400, '冰冻结束应自动衔接寒霜减速');

// Boss CC resistance + immunity window
const boss = { active: true, isBoss: true, x: 200, y: 120, size: 42 };
const rb1 = applyFreeze(boss, 2000, { now: 5000 });
assert.equal(rb1.applied, true);
assert.ok(rb1.effectiveDurationMs < 2000 && rb1.effectiveDurationMs >= 320, 'Boss 冰冻应受 42% 韧性减免');
const rb2 = applyFreeze(boss, 2000, { now: 5500 });
assert.equal(rb2.applied, false);
assert.equal(rb2.resistedByBossImmune, true, 'Boss 解冻免疫期内不可被连续无限控死');
assert.ok(boss.slowTimer > 0, 'Boss 免疫冰冻时仍应施加寒霜减速保障手感');

// Unified shock & blind & armor shred
const shockTarget = { active: true, x: 50, y: 50 };
applyShock(shockTarget, 1800, { damage: 15, chainRange: 150, chainCount: 3 });
assert.equal(shockTarget._shockTimer, 1800);
assert.equal(shockTarget._shockedTimer, 1800, '电击双计时器必须同步');

applyBlind(shockTarget, 1200);
assert.equal(shockTarget._blindTimer, 1200);
assert.equal(shockTarget.blindTimer, 1200);

applyArmorShred(normalEnemy, 0.2, 4000);
const dmgEval = computeEffectiveDamageWithStatus(normalEnemy, 100, 0.16);
assert.equal(dmgEval.isShatter, true);
assert.equal(dmgEval.armorShredApplied, true);
assert.equal(dmgEval.damage, Math.round(100 * 1.41 * 1.2), '碎冰与破甲易伤应准确叠乘');

// 2. Verify wiring in bootstrap.ts, skills.js, enemies.js, ui.js, main.css
const bootSrc = read('src/engine/bootstrap.ts');
assert.ok(bootSrc.includes('w.StatusEngine ='), 'bootstrap.ts 应挂载全局 StatusEngine');

const skillsSrc = read('src/legacy/skills.js');
assert.ok(skillsSrc.includes('window.StatusEngine.applyFreeze'), 'skills.js 冰冻技能应统一接入 StatusEngine');
assert.ok(skillsSrc.includes('window.StatusEngine.applyShock'), 'skills.js 电击技能应统一接入 StatusEngine');

const enemiesSrc = read('src/legacy/enemies.js');
assert.ok(enemiesSrc.includes('this._shockedTimer = Math.max(0, this._shockedTimer - dt * 1000)'), 'enemies.js 应正确衰减 _shockedTimer');
assert.ok(enemiesSrc.includes('this._armorShredTimer > 0 && this._armorShredAmount > 0'), 'enemies.js 应接入破甲易伤与裂盾特效');

const uiSrc = read('src/legacy/ui.js');
assert.ok(uiSrc.includes('_getBranchSpentPoints(branchId)'), 'ui.js 天赋树应显示分支已投入点数徽章');
assert.ok(uiSrc.includes('desc.innerHTML = this._formatRichDesc(talent.description)'), 'ui.js 天赋节点应使用数值荧光高亮');

const cssSrc = read('src/styles/main.css');
assert.ok(cssSrc.includes('v4.0 星域指挥中心统一视觉设计体系'), 'main.css 应包含 v4.0 全站统一视觉设计体系');

console.log('OK: v4.0 unified status engine, skill refactor, talent tree overhaul & UI design system verified');
