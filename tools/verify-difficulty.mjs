/**
 * verify-difficulty.mjs — 难度曲线单一事实源回归
 *
 * 锁住 src/data/difficulty.ts 的行为契约：
 *   1. 相位边界正确（warmup / standard / hardening / endless）
 *   2. 前中后期倍率与旧实现等价（不改变已发布的平衡手感）
 *   3. 单调性：同一相位内，时间越久难度不降
 *   4. 有界性：任何输入下难度、HP 倍率、Boss 倍率都不超过上限
 *   5. 无尽 30 波后抬升，但 HP 倍率封顶 6、难度封顶 120
 *   6. 非法输入（NaN / 负数 / 缺失）不产生 NaN 输出
 *   7. 曲线参数从 BALANCE 覆盖生效
 *
 * 用法: node tools/verify-difficulty.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tsPath = path.join(root, 'src/data/difficulty.ts');
const tsSrc = fs.readFileSync(tsPath, 'utf8');

let errors = 0;
function fail(msg) { console.error('FAIL:', msg); errors++; }
function ok(msg) { console.log('OK:', msg); }
function assert(cond, msg) { cond ? ok(msg) : fail(msg); }

// 用真实 TS 编译器转译（比正则剥类型可靠，且与构建产物一致）
const jsSrc = ts.transpileModule(tsSrc, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  fileName: 'difficulty.ts',
}).outputText;

const sandbox = { console, Math, Number, Object, Array, JSON, isFinite, NaN, Infinity };
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
sandbox.exports = {};
sandbox.module = { exports: sandbox.exports };
vm.createContext(sandbox);
let loaded = false;
try {
  vm.runInContext(jsSrc, sandbox, { filename: 'difficulty.js' });
  loaded = true;
} catch (e) {
  fail('difficulty.ts 转译后无法在 vm 中装载: ' + e.message);
}

if (loaded) {
  const M = sandbox.module.exports;
  const { computeDifficulty, tuningFromBalance, DEFAULT_TUNING } = M;
  assert(typeof computeDifficulty === 'function', 'computeDifficulty 已导出');
  assert(typeof tuningFromBalance === 'function', 'tuningFromBalance 已导出');
  assert(!!DEFAULT_TUNING, 'DEFAULT_TUNING 已导出');

  const T = DEFAULT_TUNING;

  // ---- 1. 相位边界 ----
  {
    const at = (ms, extra = {}) => computeDifficulty({ gameTimeMs: ms, score: 0, waveNumber: 0, bossKills: 0, ...extra }, T);
    assert(at(0).phase === 'warmup', 't=0 为 warmup');
    assert(at(T.earlyPhaseEndMs - 1).phase === 'warmup', 't=earlyPhaseEnd-1 仍为 warmup');
    assert(at(T.earlyPhaseEndMs).phase === 'standard', 't=earlyPhaseEnd 进入 standard');
    assert(at(T.midPhaseEndMs - 1).phase === 'standard', 't=midPhaseEnd-1 仍为 standard');
    assert(at(T.midPhaseEndMs).phase === 'hardening', 't=midPhaseEnd 进入 hardening');
    assert(at(T.midPhaseEndMs, { waveNumber: 31 }).phase === 'endless', 'wave>30 进入 endless');
  }

  // ---- 2. 与旧实现等价 ----
  {
    // warmup: 难度 max(0, base-1)，HP×0.8，XP×1.2，掉落×1.5
    const r1 = computeDifficulty({ gameTimeMs: 60_000, score: 0, waveNumber: 5, bossKills: 0 }, T);
    const base1 = Math.floor(0 / 5000) + Math.floor(60_000 / T.difficultyIntervalMs);
    assert(r1.difficulty === Math.max(0, base1 - 1), `warmup 难度 = base-1 (${r1.difficulty})`);
    assert(r1.hpMultiplier === T.earlyHpMultiplier, `warmup HP×${T.earlyHpMultiplier}`);
    assert(r1.xpMultiplier === T.earlyXpMultiplier, `warmup XP×${T.earlyXpMultiplier}`);
    assert(r1.dropMultiplier === T.earlyDropMultiplier, `warmup 掉落×${T.earlyDropMultiplier}`);

    // standard: 全部倍率 1
    const r2 = computeDifficulty({ gameTimeMs: 600_000, score: 12_000, waveNumber: 12, bossKills: 1 }, T);
    assert(r2.phase === 'standard', '10 分钟为 standard');
    assert(r2.hpMultiplier === 1 && r2.xpMultiplier === 1 && r2.dropMultiplier === 1,
      'standard 三个倍率均为 1');
    assert(r2.difficulty === Math.floor(12_000 / 5000) + Math.floor(600_000 / T.difficultyIntervalMs),
      `standard 难度 = 分/5000 + 时/间隔 (${r2.difficulty})`);

    // Boss: 首个 ×0.7，之后线性递增
    const b0 = computeDifficulty({ gameTimeMs: 0, score: 0, waveNumber: 1, bossKills: 0 }, T);
    const b1 = computeDifficulty({ gameTimeMs: 0, score: 0, waveNumber: 1, bossKills: 1 }, T);
    const b3 = computeDifficulty({ gameTimeMs: 0, score: 0, waveNumber: 1, bossKills: 3 }, T);
    assert(b0.bossHpMultiplier === T.bossFirstHpScale, `首个 Boss HP×${T.bossFirstHpScale}`);
    assert(Math.abs(b1.bossHpMultiplier - (1 + T.bossScalingPerKill)) < 1e-9, '第 2 个 Boss = 1+perKill');
    assert(b3.bossHpMultiplier > b1.bossHpMultiplier, 'Boss 倍率随击杀数递增');
  }

  // ---- 3. 单调性 ----
  {
    let prev = -1, mono = true;
    for (let m = 0; m <= 60; m += 1) {
      const r = computeDifficulty({ gameTimeMs: m * 60_000, score: 0, waveNumber: 10, bossKills: 0 }, T);
      if (r.difficulty < prev) mono = false;
      prev = r.difficulty;
    }
    assert(mono, '同相位内难度随时间单调不降（0→60 分钟）');
  }

  // ---- 4. 有界性 ----
  {
    const extremes = [
      { gameTimeMs: 0, score: 0, waveNumber: 0, bossKills: 0 },
      { gameTimeMs: 10 * 3600_000, score: 10_000_000, waveNumber: 500, bossKills: 100 },
      { gameTimeMs: 1e12, score: 1e12, waveNumber: 1e6, bossKills: 1e6 },
    ];
    let bounded = true;
    for (const e of extremes) {
      const r = computeDifficulty(e, T);
      if (!isFinite(r.difficulty) || r.difficulty > 120) bounded = false;
      if (!isFinite(r.hpMultiplier) || r.hpMultiplier > 6) bounded = false;
      if (!isFinite(r.bossHpMultiplier) || r.bossHpMultiplier > T.maxBossHpMultiplier) bounded = false;
    }
    assert(bounded, '任何输入下难度≤120、HP≤6、Boss≤maxBossHpMultiplier');
  }

  // ---- 5. 无尽抬升 ----
  {
    const w30 = computeDifficulty({ gameTimeMs: 1_800_000, score: 0, waveNumber: 30, bossKills: 0 }, T);
    const w60 = computeDifficulty({ gameTimeMs: 1_800_000, score: 0, waveNumber: 60, bossKills: 0 }, T);
    assert(w60.difficulty > w30.difficulty, '无尽 60 波难度高于 30 波');
    assert(w60.hpMultiplier > w30.hpMultiplier, '无尽 60 波 HP 倍率高于 30 波');
    assert(w60.hpMultiplier <= 6, '无尽 HP 倍率封顶 6');
  }

  // ---- 6. 非法输入 ----
  {
    const bad = [
      { gameTimeMs: NaN, score: NaN, waveNumber: NaN, bossKills: NaN },
      { gameTimeMs: -1000, score: -5000, waveNumber: -3, bossKills: -1 },
      {},
    ];
    let clean = true;
    for (const b of bad) {
      const r = computeDifficulty(b, T);
      for (const k of ['difficulty', 'hpMultiplier', 'xpMultiplier', 'dropMultiplier', 'bossHpMultiplier']) {
        if (!isFinite(r[k]) || r[k] < 0) clean = false;
      }
      if (!r.phase) clean = false;
    }
    assert(clean, 'NaN / 负数 / 空输入不产生 NaN 或负值输出');
  }

  // ---- 7. 参数覆盖 ----
  {
    const tuned = tuningFromBalance({ EARLY_PHASE_END: 60_000, MAX_DIFFICULTY: 20 });
    assert(tuned.earlyPhaseEndMs === 60_000, 'BALANCE.EARLY_PHASE_END 覆盖生效');
    assert(tuned.maxDifficulty === 20, 'BALANCE.MAX_DIFFICULTY 覆盖生效');
    const r = computeDifficulty(
      { gameTimeMs: 120_000, score: 500_000, waveNumber: 5, bossKills: 0 },
      tuned,
    );
    assert(r.difficulty <= 20, `覆盖后难度封顶 20（got ${r.difficulty}）`);

    // 缺字段保留默认
    const partial = tuningFromBalance({ MAX_DIFFICULTY: 50 });
    assert(partial.earlyPhaseEndMs === DEFAULT_TUNING.earlyPhaseEndMs, '缺字段保留默认值');
  }
}

if (errors) {
  console.error(`\n${errors} difficulty assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nDifficulty curve verification passed');
