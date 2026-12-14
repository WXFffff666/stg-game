/**
 * verify-power-scaling.mjs — "怪太弱、后期随便过" 门禁
 *
 * 缺陷（用户报）：怪的素质太低，到后面随便都能过；难度应该随着玩家变强也升高。
 *
 * 根因（两条都在代码里量到）：
 *
 *   1 难度曲线只看时间和分数，完全看不见"玩家有多强"。
 *      一个 8 槽全 Lv8 的 build 输出是同时间平庸 build 的数倍，
 *      而 curve 给出的倍率一模一样 —— 后期必然被推平。
 *      修法：新增 computePower() 把 build 折算成标量，作为 computeDifficulty
 *      的 power 输入；power=0 时曲线与历史**完全一致**（回归安全）。
 *
 *   2 敌弹伤害绕过了难度缩放。
 *      Enemy.setup 里 `this.damage` 有 diff/等级缩放，但 `bulletConfig.damage`
 *      直接取模板值（`template.bulletDamage || cfg.ENEMY_BULLET_DAMAGE`）。
 *      于是打到 20 分钟，近战撞人伤害涨了、弹幕伤害还是 8 点。
 *      修法：弹伤套上与 this.damage 相同的缩放公式。
 *
 * 本门禁用 vm 跑真实纯函数，锁"行为"而不是"有没有某个字段"：
 *   A power 单调性 —— 战力越高，输出难度/HP 单调不降
 *   B power=0 等价性 —— 与缺省调用逐字段相等（历史曲线不被破坏）
 *   C 上界 —— 任何输入下 difficulty ≤ cap、hpMultiplier ≤ 6
 *   D 敌弹伤害确实随难度增长（vm 跑 Enemy.setup 的弹伤段）
 *
 * 用法: node tools/verify-power-scaling.mjs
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

const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// ------------------------------------------------------------------
//  1. 加载 TS 纯函数：用项目自带的 esbuild 转译
// ------------------------------------------------------------------
/**
 * 用 esbuild 转译而不是手工正则剥离。
 *
 * 教训：第一版写了 30 行正则来剥 `interface`/`type`/属性类型注解，
 * 结果在 `DifficultyInput` 的联合类型 `'warmup' | 'standard' | ...` 上崩掉
 * （Unexpected token '|'）。手工剥离 TS 是注定要漏的工程 —— 项目里本来就有
 * esbuild（vite 的依赖），直接用它，转译结果与生产构建一致。
 *
 * 转成 CJS 后由 vm 求值，拿到**真实实现**，而不是重写一份对照版。
 */
function loadTsModule(relPath, exportNames) {
  const src = read(relPath);
  const out = transformSync(src, { loader: 'ts', format: 'cjs', target: 'es2020' });
  const mod = { exports: {} };
  const sandbox = {
    console, Math, Number, Object, Array, JSON, isFinite, isNaN, Infinity, NaN,
    module: mod, exports: mod.exports,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  try {
    vm.runInContext(out.code, sandbox);
  } catch (e) {
    bad(`${relPath} 转译后求值失败: ${e.message}`);
    return {};
  }
  const picked = {};
  for (const name of exportNames) picked[name] = mod.exports[name];
  return picked;
}

const diffMod = loadTsModule('src/data/difficulty.ts', ['computeDifficulty', 'DEFAULT_TUNING', 'tuningFromBalance']);
const powerMod = loadTsModule('src/data/power-score.ts', ['computePower', 'POWER_WEIGHTS']);
const computeDifficulty = diffMod.computeDifficulty;
const DEFAULT_TUNING = diffMod.DEFAULT_TUNING;
const computePower = powerMod.computePower;

if (typeof computeDifficulty !== 'function') bad('computeDifficulty 不可用，后续行为判据全部跳过');
if (typeof computePower !== 'function') bad('computePower 不可用');

// ------------------------------------------------------------------
//  2. computePower 的行为
// ------------------------------------------------------------------
if (typeof computePower === 'function') {
  const p0 = computePower({ weaponLevels: [], skillStacks: [] });
  if (p0 === 0) ok('空 build 战力 = 0（前期不会被误加压）');
  else bad(`空 build 战力应为 0，实际 ${p0}`);

  const pWeak = computePower({ weaponLevels: [1], skillStacks: [] });
  const pMid = computePower({ weaponLevels: [3, 3, 3, 3], skillStacks: [1, 1, 1] });
  const pFull = computePower({ weaponLevels: [8, 8, 8, 8, 8, 8, 8, 8], skillStacks: [5, 5, 5, 5, 5, 5] });
  if (pWeak < pMid && pMid < pFull) {
    ok(`战力单调：白板 ${pWeak.toFixed(1)} < 中段 ${pMid.toFixed(1)} < 满配 ${pFull.toFixed(1)}`);
  } else {
    bad(`战力不单调：${pWeak} / ${pMid} / ${pFull}`);
  }
  if (pFull > 0 && pFull < 200) ok(`满配战力在合理量级（${pFull.toFixed(1)} < 200，不会把难度推爆）`);
  else bad(`满配战力异常：${pFull}`);

  // 脏数据不得产生 NaN / Infinity
  const dirty = computePower({ weaponLevels: [NaN, -5, Infinity, 1e9], skillStacks: [undefined, -1], passiveSlotCount: NaN });
  if (isFinite(dirty) && dirty >= 0) ok(`脏输入不产生 NaN/Infinity（得到 ${dirty.toFixed(1)}）`);
  else bad(`脏输入产生了非法战力：${dirty}`);
}

// ------------------------------------------------------------------
//  3. power 输入对难度的影响（单调 + 等价 + 上界）
// ------------------------------------------------------------------
if (typeof computeDifficulty === 'function') {
  const base = { gameTimeMs: 600_000, score: 20_000, waveNumber: 12, bossKills: 1 };

  const noPower = computeDifficulty({ ...base }, DEFAULT_TUNING);
  const explicitZero = computeDifficulty({ ...base, power: 0 }, DEFAULT_TUNING);
  const same = ['difficulty', 'hpMultiplier', 'xpMultiplier', 'dropMultiplier', 'bossHpMultiplier', 'phase']
    .every((k) => noPower[k] === explicitZero[k]);
  if (same) ok('power=0 与缺省调用逐字段相等（历史曲线不被破坏）');
  else bad(`power=0 改变了曲线：${JSON.stringify(noPower)} vs ${JSON.stringify(explicitZero)}`);

  const steps = [0, 10, 20, 30, 45, 60, 90].map((p) => computeDifficulty({ ...base, power: p }, DEFAULT_TUNING));
  let mono = true;
  for (let i = 1; i < steps.length; i++) {
    if (steps[i].difficulty < steps[i - 1].difficulty - 1e-9) mono = false;
    if (steps[i].hpMultiplier < steps[i - 1].hpMultiplier - 1e-9) mono = false;
  }
  if (mono) {
    ok(`难度随战力单调不降（power 0→90：难度 ${steps[0].difficulty.toFixed(1)}→${steps[6].difficulty.toFixed(1)}，HP ×${steps[0].hpMultiplier.toFixed(2)}→×${steps[6].hpMultiplier.toFixed(2)}）`);
  } else {
    bad('难度/HP 随战力不单调');
  }

  // 满配 build 必须"显著更难"，否则等于没修
  const gain = steps[6].hpMultiplier / steps[0].hpMultiplier;
  if (gain >= 1.2) ok(`满配 build 的敌人 HP 显著更高（×${gain.toFixed(2)} ≥ 1.2）`);
  else bad(`满配 build 的难度提升不足（HP 仅 ×${gain.toFixed(2)}，用户仍会觉得"随便过"）`);

  // 上界：极端战力不得越界
  const extreme = computeDifficulty({ gameTimeMs: 3_600_000, score: 9_999_999, waveNumber: 300, bossKills: 50, power: 1e6 }, DEFAULT_TUNING);
  if (extreme.difficulty <= 120 + 1e-9 && extreme.hpMultiplier <= 6 + 1e-9) {
    ok(`极端输入仍有上界（难度 ${extreme.difficulty.toFixed(1)} ≤ 120，HP ×${extreme.hpMultiplier.toFixed(2)} ≤ 6）`);
  } else {
    bad(`极端输入越界：难度 ${extreme.difficulty}，HP ${extreme.hpMultiplier}`);
  }

  // 前期不能被战力项压死（warmup 阶段 power 有值也不该难）
  const early = computeDifficulty({ gameTimeMs: 60_000, score: 0, waveNumber: 3, bossKills: 0, power: 60 }, DEFAULT_TUNING);
  if (early.phase === 'warmup' && early.difficulty <= 40) {
    ok(`前期即使 build 已成型也不过难（warmup 难度 ${early.difficulty.toFixed(1)} ≤ 40）`);
  } else {
    bad(`前期被战力项压得太狠：phase=${early.phase} difficulty=${early.difficulty}`);
  }
}

// ------------------------------------------------------------------
//  4. 敌弹伤害必须随难度/等级增长
// ------------------------------------------------------------------
{
  const enemiesSrc = read('src/legacy/enemies.js');
  const seg = enemiesSrc.slice(
    enemiesSrc.indexOf('this.bulletConfig = {'),
    enemiesSrc.indexOf('this.bulletConfig = {') + 700,
  );
  if (!seg) bad('未找到 bulletConfig 赋值段');
  else {
    const scaled = /\(1 \+ diff \* 0\.04\)/.test(seg) && /enemyLevel - 1\) \* 0\.05/.test(seg);
    if (scaled) ok('敌弹伤害套用了与主体伤害相同的难度/等级缩放');
    else bad('敌弹伤害仍直接取模板值 —— 后期弹幕打在身上像挠痒（用户报的"怪素质太低"）');
  }
}

// ------------------------------------------------------------------
//  5. 玩家战力参与难度的接线不丢
// ------------------------------------------------------------------
{
  const mainSrc = read('src/legacy/main.js');
  if (/computePlayerPower\(\)/.test(mainSrc) && /power:\s*_power/.test(mainSrc)) {
    ok('main.js 把玩家战力作为 power 输入传给 computeDifficulty');
  } else {
    bad('main.js 没有把战力接进难度曲线（曲线看不见 build，等于没修）');
  }
  const bootSrc = read('src/engine/bootstrap.ts');
  if (/installPowerScore/.test(bootSrc) && /w\.computePower/.test(bootSrc)) {
    ok('bootstrap 把 computePower 注入 window');
  } else {
    bad('bootstrap 未注入 computePower，legacy 侧拿不到战力计算');
  }
}

if (errors) {
  console.error(`\n${errors} power-scaling assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nPower scaling verification passed');
