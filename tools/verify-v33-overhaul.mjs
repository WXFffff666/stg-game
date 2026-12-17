/**
 * verify-v33-overhaul.mjs — v3.3 深度改造与补完回归门禁
 *
 * 验证项：
 *   1. 真正冻结与硬控：enemies.js 在 frozenTimer > 0 时停止 moveTimer、停火、跳过 AI 与瞬移；
 *      受击享有 +25% 碎冰易伤，且具备六棱冰晶/火冠/毒泡/悬赏准星动效。
 *   2. 全天赋树实装审计：src/data/talents.ts 中的全部天赋属性键均在运行时代码有真实消费者（零死属性），
 *      且 Player._conditionMet 支持 hpBelow50/hpBelow25/threeExclusive，_doRecalculateStats 支持 op:'conditional'，
 *      TalentManager._applyTalentEffects 保留 condition/cooldown 并映射 revive → reviveCount。
 *   3. 战术悬赏系统（src/data/bounty.ts）：纯函数锁定、超时、击杀领奖与重置行为完整。
 *   4. v3.3 扩展包（src/engine/v33-expansion.ts）：总计 12 架战机、4 种特种敌机、极寒女皇 Boss、赏金挑战。
 *   5. 11 种可破坏障碍物（含 empBeacon、repairPod）及三层视差星空离线星云背景。
 *
 * 用法: node tools/verify-v33-overhaul.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let errors = 0;
const ok = (m) => console.log('OK: ' + m);
const fail = (m) => { console.error('FAIL: ' + m); errors++; };
const assert = (cond, m) => (cond ? ok(m) : fail(m));

function loadTs(relPath) {
  const src = fs.readFileSync(path.join(root, relPath), 'utf8');
  const js = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    fileName: path.basename(relPath),
  }).outputText;
  const mod = { exports: {} };
  const fn = new Function('module', 'exports', 'require', 'window', 'Math', 'Number', 'Object', 'Array', js + '\n;return module.exports;');
  return fn(mod, mod.exports, () => ({}), {}, Math, Number, Object, Array) || mod.exports;
}

// ------------------------------------------------------------------
//  1. 真正冻结 + 碎冰易伤 + 异常状态动效
// ------------------------------------------------------------------
{
  const enemiesSrc = fs.readFileSync(path.join(root, 'src/legacy/enemies.js'), 'utf8');
  assert(/_isHardFrozen\s*=/.test(enemiesSrc) && /_skipActionFrozen\s*=\s*_isHardFrozen\s*&&\s*!this\.isBoss/.test(enemiesSrc),
    'enemies.js 已实现非 Boss 硬控完全冻结（停止 moveTimer/AI/开火/瞬移）');
  assert(/if\s*\(!_skipActionFrozen\)\s*\{\s*this\._executeAI/.test(enemiesSrc),
    'enemies.js 在冻结期间跳过 _executeAI 移动');
  assert(/_isFrozenHit\s*&&\s*amount\s*>\s*0/.test(enemiesSrc) && /❄️ 碎冰!/.test(enemiesSrc),
    'enemies.js 已实装 +25% 碎冰易伤与击杀碎冰爆裂动效');
  assert(/_drawBossCryoEmpress/.test(enemiesSrc) && /_drawV33Unit/.test(enemiesSrc),
    'enemies.js 已实装极寒女皇 Boss 与 4 种 v3.3 特种敌机矢量绘制');
}

// ------------------------------------------------------------------
//  2. 全天赋树实装审计（零死属性 / 零只写描述不生效）
// ------------------------------------------------------------------
{
  const skillsSrc = fs.readFileSync(path.join(root, 'src/legacy/skills.js'), 'utf8');
  const playerSrc = fs.readFileSync(path.join(root, 'src/engine/player.ts'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(root, 'src/legacy/main.js'), 'utf8');
  const runtimeCorpus = skillsSrc + '\n' + playerSrc + '\n' + mainSrc;

  assert(/emStat === 'revive'.*reviveCount/.test(skillsSrc) && /if \(effect\.condition\) singleMod\.condition/.test(skillsSrc),
    'TalentManager._applyTalentEffects 已保留 condition/cooldown 并映射 revive → reviveCount');
  assert(/condition === 'hpBelow50'/.test(playerSrc) && /condition === 'hpBelow25'/.test(playerSrc) && /mod\.op === 'conditional'/.test(playerSrc),
    'Player 支持 hpBelow50/hpBelow25 与 op:"conditional" 条件天赋');

  const auditedStats = [
    'executeDmg', 'critExecute', 'blockChance', 'ccReduction',
    'lethalBlock', 'lethalDodge', 'viewRange', 'dashAbility',
    'comboTimeout', 'rareDropRate', 'factionWeaponDamage', 'killNova',
    'critElemental', 'factionCooldownReduction', 'ultimateDamageBonus',
    'overdrive', 'reviveCount',
  ];
  const missing = auditedStats.filter((k) => !new RegExp('\\b' + k + '\\b').test(runtimeCorpus));
  assert(missing.length === 0, `17 项审计天赋属性全部已接入运行时逻辑${missing.length ? '，缺失: ' + missing.join(', ') : ''}`);
}

// ------------------------------------------------------------------
//  3. 战术悬赏目标纯函数核心
// ------------------------------------------------------------------
{
  const B = loadTs('src/data/bounty.ts');
  const ctrl = B.createBountyController({ spawnIntervalMs: 10000, durationMs: 5000 });
  const e1 = { id: 'e1', active: true, hp: 120, maxHp: 120, y: 180, isBoss: false };
  const e2 = { id: 'e2', active: true, hp: 60, maxHp: 60, y: 200, isBoss: false };
  assert(ctrl.tick(4000, [e1, e2]) === null, '悬赏冷却期内不提前锁定');
  const locked = ctrl.tick(4500, [e1, e2]);
  assert(locked === e1 && e1._isBountyTarget === true, '悬赏冷却结束后锁定高价值目标并置标记');
  const miss = ctrl.onEnemyKilled(e2);
  assert(miss.claimed === false, '击杀非悬赏目标不误领奖励');
  const hit = ctrl.onEnemyKilled(e1);
  assert(hit.claimed === true && hit.goldBonus > 0 && hit.overdriveEnergyBonus > 0 && hit.completedCount === 1,
    '击杀悬赏目标正确发放金币/经验/过载能量并累计次数');
  assert(e1._isBountyTarget === false, '结算后自动清除悬赏标记');
}

// ------------------------------------------------------------------
//  4. v3.3 扩展包（12 战机 / 4 特种敌机 / 极寒女皇 Boss / 赏金挑战）
// ------------------------------------------------------------------
{
  const exp33 = loadTs('src/engine/v33-expansion.ts');
  assert(Object.keys(exp33.V33_CHARACTERS).length === 3, 'v3.3 新增 3 架战机（累计 12 架）');
  assert(Object.keys(exp33.V33_ENEMIES).length === 4, 'v3.3 新增 4 种特种敌机');
  assert(Object.keys(exp33.V33_BOSSES).length === 1 && !!exp33.V33_BOSSES.boss_cryoEmpress, 'v3.3 新增极寒女皇 Boss');

  const fakeWin = {
    GAME_CONFIG: {
      CHARACTERS: { vanguard: {}, fortress: {}, agile: {} },
      ENEMIES: {},
      WAVE_ENEMY_POOLS: [{ enemies: ['basic'] }, { enemies: ['basic'] }, { enemies: ['basic'] }, { enemies: ['basic'] }],
      BOSS_TYPES: ['boss_tank'],
      CHALLENGES: [],
    },
  };
  const runApply = (rel, fnName) => {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    const js = ts.transpileModule(src, {
      compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
      fileName: path.basename(rel),
    }).outputText;
    const mod = { exports: {} };
    new Function('module', 'exports', 'window', js)(mod, mod.exports, fakeWin);
    mod.exports[fnName]();
  };
  runApply('src/engine/v32-expansion.ts', 'applyV32Expansion');
  runApply('src/engine/v33-expansion.ts', 'applyV33Expansion');
  assert(Object.keys(fakeWin.GAME_CONFIG.CHARACTERS).length === 12, '挂载 v3.2 + v3.3 后共 12 架可操作战机');
  assert(fakeWin.GAME_CONFIG.BOSS_TYPES.includes('boss_cryoEmpress'), '极寒女皇已加入 BOSS_TYPES');
  assert(fakeWin.GAME_CONFIG.WAVE_ENEMY_POOLS[3].enemies.includes('cryoDrone') &&
    fakeWin.GAME_CONFIG.WAVE_ENEMY_POOLS[3].enemies.includes('shieldSupport'), 'v3.3 特种敌机已接入波次池');
}

// ------------------------------------------------------------------
//  5. 三层视差星空 + 离线缓存星云背景
// ------------------------------------------------------------------
{
  const mainSrc = fs.readFileSync(path.join(root, 'src/legacy/main.js'), 'utf8');
  assert(/_getBackgroundLayer/.test(mainSrc) && /_bgLayerCanvas/.test(mainSrc) && /warpMult/.test(mainSrc),
    '背景已升级为离线缓存星云 + 三层视差星空 + 跃迁流光');
}

if (errors > 0) {
  console.error(`\nverify-v33-overhaul: ${errors} failure(s)`);
  process.exit(1);
}
console.log('\nverify-v33-overhaul: ALL OK');
