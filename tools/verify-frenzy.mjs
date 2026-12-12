/**
 * verify-frenzy.mjs — 杀潮（割草手感层）曲线回归
 *
 * 锁住 src/data/frenzy.ts 的行为契约：
 *   1. 初始为 idle，无加成、无爆裂
 *   2. 击杀蓄能，跨过阈值升档，tierUp 只在升档时为 true
 *   3. 档位加成单调递增，且绝对上限受控（射速 ≤ +45%，爆裂半径 ≤ 70px）
 *   4. 精英/Boss 击杀蓄能多于普通击杀
 *   5. 宽限期内不衰减（避免杀完立刻掉档）
 *   6. 宽限期后衰减，最终归零回到 idle
 *   7. 蓄能不会超过上限，也不会为负
 *   8. 非法输入（NaN / 负数 / 缺失）不产生 NaN 输出
 *   9. BALANCE 覆盖生效，缺字段保留默认
 *
 * 用法: node tools/verify-frenzy.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const tsSrc = fs.readFileSync(path.join(root, 'src/data/frenzy.ts'), 'utf8');

let errors = 0;
function fail(msg) { console.error('FAIL:', msg); errors++; }
function ok(msg) { console.log('OK:', msg); }
function assert(cond, msg) { cond ? ok(msg) : fail(msg); }

const jsSrc = ts.transpileModule(tsSrc, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  fileName: 'frenzy.ts',
}).outputText;

const sandbox = { console, Math, Number, Object, Array, JSON, isFinite, NaN, Infinity };
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
sandbox.exports = {};
sandbox.module = { exports: sandbox.exports };
vm.createContext(sandbox);

let loaded = false;
try {
  vm.runInContext(jsSrc, sandbox, { filename: 'frenzy.js' });
  loaded = true;
} catch (e) {
  fail('frenzy.ts 转译后无法在 vm 中装载: ' + e.message);
}

if (loaded) {
  const M = sandbox.module.exports;
  const {
    createFrenzyState, applyKill, tickFrenzy,
    DEFAULT_FRENZY_TUNING: T, frenzyTuningFromBalance,
  } = M;

  assert(typeof createFrenzyState === 'function', 'createFrenzyState 已导出');
  assert(typeof applyKill === 'function', 'applyKill 已导出');
  assert(typeof tickFrenzy === 'function', 'tickFrenzy 已导出');
  assert(!!T, 'DEFAULT_FRENZY_TUNING 已导出');

  // ---- 1. 初始态 ----
  {
    const s = createFrenzyState();
    assert(s.tier === 'idle', '初始档位 idle');
    assert(s.fireRateMultiplier === 1, '初始射速倍率 1');
    assert(s.killBlastRadius === 0, '初始无爆裂半径');
    assert(s.meter === 0, '初始蓄能 0');
  }

  // ---- 2. 蓄能升档 ----
  {
    let s = createFrenzyState();
    const ups = [];
    // 普通击杀每次 +4，maxMeter 100 → warm(24) 需 6 杀，hot(52) 需 13，blazing(80) 需 20
    for (let i = 0; i < 20; i++) {
      const r = applyKill(s, { kind: 'normal' }, T);
      s = r.state;
      if (r.tierUp) ups.push(s.tier);
    }
    assert(ups.length === 3, `20 连杀恰好升档 3 次（got ${ups.length}: ${ups.join(',')}）`);
    assert(ups[0] === 'warm' && ups[1] === 'hot' && ups[2] === 'blazing',
      `升档顺序 warm→hot→blazing（got ${ups.join('→')}）`);
    assert(s.tier === 'blazing', '20 连杀到达 blazing');
    assert(s.killBlastRadius > 0, 'blazing 档有击杀爆裂');
  }

  // ---- 3. 上限受控 ----
  {
    const maxFire = 1 + T.blazingFireRate;
    const s = createFrenzyState();
    // 灌满
    let cur = s;
    for (let i = 0; i < 100; i++) cur = applyKill(cur, { kind: 'boss' }, T).state;
    assert(cur.meter <= T.maxMeter, `蓄能不超过上限（${cur.meter} ≤ ${T.maxMeter}）`);
    assert(cur.fireRateMultiplier <= maxFire + 1e-9,
      `射速倍率封顶 ${maxFire.toFixed(2)}（got ${cur.fireRateMultiplier.toFixed(2)}）`);
    assert(cur.killBlastRadius <= T.blazingBlastRadius,
      `爆裂半径封顶 ${T.blazingBlastRadius}px（got ${cur.killBlastRadius}）`);
    assert(cur.fireRateMultiplier < 1.5, '射速加成低于 +50%（不会替代 build）');
  }

  // ---- 4. 精英/Boss 权重 ----
  {
    const base = createFrenzyState();
    const afterNormal = applyKill(base, { kind: 'normal' }, T).state;
    const afterElite = applyKill(base, { kind: 'elite' }, T).state;
    const afterBoss = applyKill(base, { kind: 'boss' }, T).state;
    assert(afterElite.meter > afterNormal.meter, '精英击杀蓄能 > 普通击杀');
    assert(afterBoss.meter > afterElite.meter, 'Boss 击杀蓄能 > 精英击杀');
  }

  // ---- 5. 宽限期不衰减 ----
  {
    let s = createFrenzyState();
    for (let i = 0; i < 10; i++) s = applyKill(s, { kind: 'normal' }, T).state;
    const before = s.meter;
    // 宽限期内（小于 decayDelayMs）推进
    let cur = s;
    for (let t = 0; t < T.decayDelayMs; t += 100) {
      cur = tickFrenzy(cur, 100, t, T);
    }
    assert(Math.abs(cur.meter - before) < 1e-6,
      `宽限期内不衰减（${before} → ${cur.meter}）`);
  }

  // ---- 6. 衰减归零 ----
  {
    let s = createFrenzyState();
    for (let i = 0; i < 10; i++) s = applyKill(s, { kind: 'normal' }, T).state;
    let cur = s;
    let since = 0;
    for (let i = 0; i < 400; i++) {
      since += 100;
      cur = tickFrenzy(cur, 100, since, T);
    }
    assert(cur.meter === 0, `长时间无击杀后蓄能归零（got ${cur.meter}）`);
    assert(cur.tier === 'idle', '长时间无击杀后回到 idle');
    assert(cur.fireRateMultiplier === 1, '归零后射速倍率回到 1');
  }

  // ---- 7. 单调性与非负 ----
  {
    let s = createFrenzyState();
    let prevMeter = 0;
    let mono = true;
    for (let i = 0; i < 50; i++) {
      s = applyKill(s, { kind: 'normal' }, T).state;
      if (s.meter < prevMeter) mono = false;
      prevMeter = s.meter;
    }
    assert(mono, '连续击杀期间蓄能单调不减');

    // 衰减期间单调不增且非负
    let cur = s, since = 0, decMono = true, nonNeg = true;
    for (let i = 0; i < 400; i++) {
      const before = cur.meter;
      since += 100;
      cur = tickFrenzy(cur, 100, since, T);
      if (cur.meter > before) decMono = false;
      if (cur.meter < 0) nonNeg = false;
    }
    assert(decMono, '衰减期间蓄能单调不增');
    assert(nonNeg, '蓄能永不为负');
  }

  // ---- 8. 非法输入 ----
  {
    const s = createFrenzyState();
    const bad1 = tickFrenzy(s, NaN, NaN, T);
    const bad2 = tickFrenzy(s, -500, -500, T);
    const bad3 = tickFrenzy(undefined, 16, 16, T);
    const clean = (x) => isFinite(x.meter) && x.meter >= 0 && isFinite(x.fireRateMultiplier) && !!x.tier;
    assert(clean(bad1) && clean(bad2) && clean(bad3), 'NaN / 负数 / undefined 状态不产生 NaN 输出');

    const k = applyKill(s, {}, T);
    assert(isFinite(k.state.meter) && k.state.meter >= 0, '空击杀事件按普通击杀处理且非负');
  }

  // ---- 9. BALANCE 覆盖 ----
  {
    const tuned = frenzyTuningFromBalance({ FRENZY_MAX: 50, FRENZY_GAIN_PER_KILL: 10 });
    assert(tuned.maxMeter === 50, 'BALANCE.FRENZY_MAX 覆盖生效');
    assert(tuned.gainPerKill === 10, 'BALANCE.FRENZY_GAIN_PER_KILL 覆盖生效');
    const partial = frenzyTuningFromBalance({ FRENZY_MAX: 80 });
    assert(partial.gainPerKill === T.gainPerKill, '缺字段保留默认值');

    // 覆盖后灌满不会超新上限
    let cur = createFrenzyState(tuned);
    for (let i = 0; i < 50; i++) cur = applyKill(cur, { kind: 'boss' }, tuned).state;
    assert(cur.meter <= 50, `覆盖后蓄能不超过新上限（got ${cur.meter}）`);
  }

  // ---- 10. 纯函数性：不修改入参 ----
  {
    const s = createFrenzyState();
    const filled = applyKill(s, { kind: 'normal' }, T).state;
    const snapshot = JSON.stringify(filled);
    applyKill(filled, { kind: 'boss' }, T);
    tickFrenzy(filled, 100, 5000, T);
    assert(JSON.stringify(filled) === snapshot, 'applyKill / tickFrenzy 不修改入参（纯函数）');
  }
}

if (errors) {
  console.error(`\n${errors} frenzy assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nFrenzy curve verification passed');
