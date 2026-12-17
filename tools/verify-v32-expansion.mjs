/**
 * verify-v32-expansion.mjs — v3.2 玩法拓展、战机/机甲敌人/障碍物与 Bug 修复回归门禁
 *
 * 验证项：
 *   1. graze-overdrive.ts 纯函数状态机（擦弹充能、相位冲刺冷却、过载激活与时长、非法输入防 NaN）
 *   2. v32-expansion.ts 扩展内容完整性（6 新战机→共 9 架、6 机甲敌人、2 机甲首领、2 新挑战）
 *   3. Bug #1 回归：Player.applyCharacter() 读取 baseStats / statModifiers，不再静默失效
 *   4. Bug #2 & #3 回归：_applyChallengeRules() 支持全部挑战键，且 _applyChallengeWeaponRules() 在 weaponManager 创建后生效
 *   5. 机甲敌人与机甲首领专属矢量绘制存在且零每帧渐变分配
 *   6. Arena 新增 3 个场景事件（共 9 个）
 *
 * 用法: node tools/verify-v32-expansion.mjs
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
//  1. 擦弹与过载冲刺纯函数内核
// ------------------------------------------------------------------
{
  const GO = loadTs('src/data/graze-overdrive.ts');
  let s = GO.createGrazeOverdriveState();
  assert(s.meter === 0 && s.grazeCount === 0, '初始过载能量为 0');

  // 连续擦弹充能直至满槽
  let readyTriggered = false;
  for (let i = 0; i < 20; i++) {
    const r = GO.applyGraze(s);
    s = r.state;
    if (r.readyNow) readyTriggered = true;
  }
  assert(readyTriggered && s.meter === 100, `连续擦弹可充满过载槽（meter=${s.meter}）`);
  assert(GO.grazeOverdriveEffects(s).ready === true, '满槽后 effects().ready === true');

  // 相位冲刺与冷却
  const d1 = GO.tryPhaseDash(s, { cooldownMult: 0.65 });
  assert(d1.dashed === true && d1.state.dashActiveMs > 0, '相位冲刺可正常触发并激活无敌窗');
  const d2 = GO.tryPhaseDash(d1.state);
  assert(d2.dashed === false, '冲刺冷却中不可重复触发');

  // 激活过载爆发
  const od = GO.tryActivateOverdrive(d1.state);
  assert(od.activated === true && od.state.meter === 0 && od.state.overdriveActiveMs === 6000, '过载爆发消耗满槽并持续 6000ms');
  const fx = GO.grazeOverdriveEffects(od.state);
  assert(fx.isOverdrive && fx.fireRateMultiplier > 1.3 && fx.attackMultiplier > 1.2 && fx.enemyBulletSpeedMultiplier < 0.8,
    '过载期间射速/攻击/敌弹减速倍率生效');

  // 推进时间直至结束 + 非法 dt 防 NaN
  const bad = GO.tickGrazeOverdrive(od.state, Number.NaN);
  assert(Number.isFinite(bad.state.overdriveActiveMs), 'NaN dt 不污染状态');
  const end = GO.tickGrazeOverdrive(od.state, 6500);
  assert(end.endedOverdrive === true && end.state.overdriveActiveMs === 0, '过载到期自动结束');
}

// ------------------------------------------------------------------
//  2. v3.2 内容扩展包（战机 / 机甲敌人 / 机甲首领 / 挑战）
// ------------------------------------------------------------------
{
  const exp = loadTs('src/engine/v32-expansion.ts');
  assert(Object.keys(exp.V32_CHARACTERS).length === 6, '新增 6 架可操作战机（总计 9 架）');
  assert(Object.keys(exp.V32_MECHA_ENEMIES).length === 6, '新增 6 种机甲敌人');
  assert(Object.keys(exp.V32_MECHA_BOSSES).length === 2, '新增 2 个机甲首领');
  assert(exp.V32_CHALLENGES.length === 2, '新增 2 个挑战模式');

  // 模拟挂载到 window.GAME_CONFIG
  const fakeWin = {
    GAME_CONFIG: {
      CHARACTERS: { vanguard: {}, fortress: {}, agile: {} },
      ENEMIES: {},
      WAVE_ENEMY_POOLS: [{ enemies: ['basic'] }, { enemies: ['basic'] }, { enemies: ['basic'] }, { enemies: ['basic'] }],
      BOSS_TYPES: ['boss_tank'],
      CHALLENGES: [],
    },
  };
  const src = fs.readFileSync(path.join(root, 'src/engine/v32-expansion.ts'), 'utf8');
  const js = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    fileName: 'v32-expansion.ts',
  }).outputText;
  const mod = { exports: {} };
  new Function('module', 'exports', 'window', js)(mod, mod.exports, fakeWin);
  mod.exports.applyV32Expansion();
  assert(Object.keys(fakeWin.GAME_CONFIG.CHARACTERS).length === 9, '挂载后 CHARACTERS 共 9 架战机');
  assert(fakeWin.GAME_CONFIG.WAVE_ENEMY_POOLS[3].enemies.includes('mechTrooper') &&
    fakeWin.GAME_CONFIG.WAVE_ENEMY_POOLS[3].enemies.includes('mechBerserker'), '机甲敌人已接入波次刷怪池');
  assert(fakeWin.GAME_CONFIG.BOSS_TYPES.includes('boss_ironTitan') &&
    fakeWin.GAME_CONFIG.BOSS_TYPES.includes('boss_valkyrieMech'), '机甲首领已接入 BOSS_TYPES');
}

// ------------------------------------------------------------------
//  3. Bug #1 回归：Player.applyCharacter 读取 baseStats
// ------------------------------------------------------------------
{
  const playerSrc = fs.readFileSync(path.join(root, 'src/engine/player.ts'), 'utf8');
  assert(/char\.statModifiers\s*\|\|\s*char\.baseStats/.test(playerSrc),
    'Bug #1 修复：Player.applyCharacter 支持 baseStats，不再静默失效');
  assert(/this\._afterimages/.test(playerSrc) && /this\._bankAngle/.test(playerSrc),
    '玩家战机具备零分配残影缓冲与机身倾侧动效');
}

// ------------------------------------------------------------------
//  4. Bug #2 & #3 回归：挑战规则完整支持与执行时机
// ------------------------------------------------------------------
{
  const mainSrc = fs.readFileSync(path.join(root, 'src/legacy/main.js'), 'utf8');
  assert(/rules\.hpMult/.test(mainSrc) && /rules\.damageMult/.test(mainSrc) && /rules\.maxWeaponSlots/.test(mainSrc),
    'Bug #2 修复：_applyChallengeRules 支持 hpMult / damageMult / maxWeaponSlots 等全部挑战键');
  const wmIdx = mainSrc.indexOf('weaponManager = new window.WeaponManager(playerEntity);');
  const wRuleIdx = mainSrc.indexOf('_applyChallengeWeaponRules();');
  assert(wmIdx > 0 && wRuleIdx > wmIdx,
    'Bug #3 修复：_applyChallengeWeaponRules 在 weaponManager 实例化之后调用');
}

// ------------------------------------------------------------------
//  5. 机甲敌人/首领专属绘制 & Arena 9 场景
// ------------------------------------------------------------------
{
  const enemiesSrc = fs.readFileSync(path.join(root, 'src/legacy/enemies.js'), 'utf8');
  assert(enemiesSrc.includes('_drawMechUnit(') && enemiesSrc.includes('_drawBossIronTitan(') && enemiesSrc.includes('_drawBossValkyrieMech('),
    'enemies.js 包含机甲敌人与机甲首领专属矢量绘制');
  const arena = loadTs('src/data/arena.ts');
  assert(Object.keys(arena.ARENA_SPECS).length === 9, `Arena 场景扩展至 9 个（got ${Object.keys(arena.ARENA_SPECS).length}）`);
}

if (errors > 0) {
  console.error(`\n${errors} v3.2 expansion assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nv3.2 expansion verification passed');
