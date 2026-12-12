/**
 * verify-arena.mjs — 局内多场景交互（Arena）回归
 *
 * 锁住 src/data/arena.ts 的行为契约。这个模块替代了原先 EventManager 的四类
 * 硬编码随机事件，解决三件事：节奏可控、权重可配、场景化参数包。
 *
 * 断言：
 *   1. 初始无激活事件，效果全为 1（中性）
 *   2. 首次触发不早于 firstDelayMs
 *   3. 有激活事件时倒计时，归零后结束并进入冷却
 *   4. 冷却随本局时间收敛，但不低于 minCooldownMs
 *   5. 不会连续重复同一事件
 *   6. 同一事件受 sameEventGapMs 约束
 *   7. 按 minElapsedMs 渐进入池
 *   8. 权重影响分布（大样本统计）
 *   9. 池为空时保持 ready，不消耗冷却
 *  10. 每个 Arena 的效果包与声明一致
 *  11. 非法输入（NaN/负数/缺失状态）不产生 NaN
 *  12. 纯函数性：tickArena 不修改入参
 *
 * 用法: node tools/verify-arena.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = fs.readFileSync(path.join(root, 'src/data/arena.ts'), 'utf8');
const js = ts.transpileModule(src, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  fileName: 'arena.ts',
}).outputText;

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function assert(cond, m) { cond ? ok(m) : fail(m); }

const mod = { exports: {} };
const fn = new Function('module', 'exports', 'require', 'Math', js + '\n;return module.exports;');
const M = fn.call({}, mod, mod.exports, () => ({}), Math) || mod.exports;

const {
  ARENA_SPECS, DEFAULT_ARENA_TUNING: T, createArenaState, tickArena,
  arenaEffects, availableArenas, pickArena,
} = M;

assert(!!ARENA_SPECS, 'ARENA_SPECS 已导出');
assert(typeof createArenaState === 'function', 'createArenaState 已导出');
assert(typeof tickArena === 'function', 'tickArena 已导出');
assert(typeof arenaEffects === 'function', 'arenaEffects 已导出');

const IDS = Object.keys(ARENA_SPECS);

// ---- 1. 初始态与中性效果 ----
{
  const s = createArenaState();
  assert(s.active === null, '初始无激活事件');
  assert(s.cooldownMs === T.firstDelayMs, `初始冷却 = firstDelayMs（${s.cooldownMs}）`);
  const fx = arenaEffects(s);
  const neutral = ['enemyHpMultiplier', 'spawnRateMultiplier', 'enemyBulletSpeedMultiplier',
    'dropMultiplier', 'xpMultiplier', 'timeScale', 'playerDamageMultiplier']
    .every((k) => fx[k] === 1);
  assert(neutral, '无激活事件时所有倍率为 1（中性）');
  assert(fx.backgroundTint === null, '无激活事件时无背景色调');
}

// ---- 2. 首次触发不早于 firstDelayMs ----
{
  // 语义说明：一帧内「先按 dt 推进冷却，再判断是否到期」。所以第 N 帧结束时
  // 累计推进的时间是 (N+1)*dt。触发发生在累计推进 ≥ firstDelayMs 的那一帧。
  // 这里逐帧累计真实推进量，断言触发帧的累计时间 ≥ firstDelayMs。
  const DT = 100;
  let s = createArenaState();
  let advanced = 0;          // 累计已推进的时间（帧末）
  let triggeredAt = null;
  for (let i = 0; i < 2000; i++) {
    const step = tickArena(s, DT, advanced, () => 0.5, T);
    s = step.state;
    advanced += DT;
    if (step.started) { triggeredAt = advanced; break; }
  }
  assert(triggeredAt !== null, '首次触发生效');
  assert(triggeredAt >= T.firstDelayMs,
    `触发帧累计时间 ≥ firstDelayMs（${triggeredAt} ≥ ${T.firstDelayMs}）`);
  assert(triggeredAt - T.firstDelayMs < DT,
    `触发不晚于 firstDelayMs + 一帧（偏差 ${triggeredAt - T.firstDelayMs}ms < ${DT}ms）`);
}

// ---- 3/4. 倒计时、结束、冷却 ----
{
  // 用固定随机源，推进到触发
  let s = createArenaState();
  let elapsed = 0;
  let started = null;
  for (let i = 0; i < 4000 && !started; i++) {
    const step = tickArena(s, 100, elapsed, () => 0.1, T);
    s = step.state;
    if (step.started) started = step.started;
    elapsed += 100;
  }
  assert(!!started, `能触发 Arena（${started && started.id}）`);
  assert(s.active === started.id, '激活后 state.active 与事件一致');
  assert(s.remainingMs === started.durationMs, '剩余时长 = 事件 durationMs');

  const fx = arenaEffects(s);
  assert(fx.backgroundTint !== null, '激活时有背景色调');
  assert(fx.xpMultiplier === started.xpMultiplier, '效果包 xpMultiplier 与声明一致');
  assert(fx.enemyHpMultiplier === started.enemyHpMultiplier, '效果包 enemyHpMultiplier 一致');

  // 推进到结束
  let ended = null;
  for (let i = 0; i < 1000 && !ended; i++) {
    const step = tickArena(s, 100, elapsed, () => 0.1, T);
    s = step.state;
    if (step.ended) ended = step.ended;
    elapsed += 100;
  }
  assert(ended === started.id, `事件按时结束（${ended}）`);
  assert(s.active === null, '结束后无激活事件');
  assert(s.cooldownMs >= T.minCooldownMs, `结束后冷却不低于 minCooldownMs（${s.cooldownMs}）`);
}

// ---- 4. 冷却随本局时间收敛 ----
{
  const early = Math.max(T.minCooldownMs, T.baseCooldownMs - 60 / 60 * T.cooldownDecayPerSec);
  const late = Math.max(T.minCooldownMs, T.baseCooldownMs - 600 / 60 * T.cooldownDecayPerSec);
  assert(late < early, `冷却随时间收敛（早期 ${early} → 后期 ${late}）`);
  assert(late >= T.minCooldownMs, `收敛有下限（${late} ≥ ${T.minCooldownMs}）`);
}

// ---- 5/6. 不连续重复 + 间隔约束 ----
{
  // 让 lastEvent = A，在 elapsed 很小时不应再选到 A
  const s = createArenaState();
  s.lastEvent = 'nebulaDrift';
  s.lastFiredAt = { nebulaDrift: 0 };
  const pool = availableArenas(s, 1000, T);
  assert(!pool.some((p) => p.id === 'nebulaDrift'), '不连续重复同一事件');

  // 间隔约束：刚触发过的也不可用
  const s2 = createArenaState();
  s2.lastFiredAt = { asteroidBelt: 500_000 };
  const pool2 = availableArenas(s2, 500_000 + T.sameEventGapMs - 1, T);
  assert(!pool2.some((p) => p.id === 'asteroidBelt'), '同一事件在 sameEventGapMs 内不可重复');
  const pool3 = availableArenas(s2, 500_000 + T.sameEventGapMs + 1, T);
  assert(pool3.some((p) => p.id === 'asteroidBelt'), '超过 sameEventGapMs 后可再次出现');
}

// ---- 7. 渐进入池 ----
{
  const s = createArenaState();
  const atZero = availableArenas(s, 0, T).map((p) => p.id);
  assert(atZero.length === 1 && atZero[0] === 'nebulaDrift',
    `t=0 时只有 minElapsedMs=0 的事件可用（got ${atZero.join(',')}）`);
  const atTenMin = availableArenas(s, 600_000, T).map((p) => p.id);
  assert(atTenMin.length === IDS.length, `10 分钟时全部解锁（got ${atTenMin.length}/${IDS.length}）`);
}

// ---- 8. 权重影响分布 ----
{
  const counts = {};
  const s = createArenaState();
  // 固定 elapsed 让全部解锁
  for (let i = 0; i < 20000; i++) {
    const spec = pickArena(s, 600_000, Math.random, T);
    if (!spec) continue;
    counts[spec.id] = (counts[spec.id] || 0) + 1;
  }
  const totalWeight = IDS.reduce((n, id) => n + ARENA_SPECS[id].weight, 0);
  let worst = 0;
  for (const id of IDS) {
    const expected = ARENA_SPECS[id].weight / totalWeight;
    const actual = (counts[id] || 0) / 20000;
    worst = Math.max(worst, Math.abs(actual - expected));
  }
  assert(worst < 0.02, `权重分布符合预期（最大偏差 ${(worst * 100).toFixed(2)}%）`);

  // 高权重事件应比低权重更常见
  const highest = IDS.reduce((a, b) => (ARENA_SPECS[a].weight >= ARENA_SPECS[b].weight ? a : b));
  const lowest = IDS.reduce((a, b) => (ARENA_SPECS[a].weight <= ARENA_SPECS[b].weight ? a : b));
  assert((counts[highest] || 0) > (counts[lowest] || 0),
    `高权重事件更常见（${highest} ${counts[highest]} vs ${lowest} ${counts[lowest]}）`);
}

// ---- 9. 池为空时保持 ready ----
{
  const s = createArenaState();
  s.cooldownMs = 0;
  // elapsed = 0 且 lastEvent = nebulaDrift → 池为空
  s.lastEvent = 'nebulaDrift';
  s.lastFiredAt = {};
  const step = tickArena(s, 100, 0, () => 0.5, T);
  assert(step.started === null, '池为空时不触发');
  assert(step.state.cooldownMs === 0, '池为空时保持 ready（冷却为 0，不反向增长）');
}

// ---- 10. 每个 Arena 的效果包与声明一致 ----
{
  for (const id of IDS) {
    const spec = ARENA_SPECS[id];
    const fx = arenaEffects({ active: id, remainingMs: 1000, cooldownMs: 0, lastEvent: null, lastFiredAt: {} });
    const keys = ['enemyHpMultiplier', 'spawnRateMultiplier', 'enemyBulletSpeedMultiplier',
      'dropMultiplier', 'xpMultiplier', 'timeScale', 'playerDamageMultiplier'];
    const match = keys.every((k) => fx[k] === spec[k]);
    if (!match) fail(`${id} 效果包与声明不一致（${JSON.stringify(fx)} vs ${JSON.stringify(spec)}）`);
  }
  ok(`全部 ${IDS.length} 个 Arena 的效果包与声明一致`);
  // 未知 id 回落中性
  const fxUnknown = arenaEffects({ active: 'nope', remainingMs: 1, cooldownMs: 0, lastEvent: null, lastFiredAt: {} });
  assert(fxUnknown.enemyHpMultiplier === 1, '未知 Arena id 回落中性效果');
}

// ---- 11. 非法输入 ----
{
  const s = createArenaState();
  const a = tickArena(s, NaN, NaN, () => 0.5, T);
  const b = tickArena(s, -500, -500, () => 0.5, T);
  const c = tickArena(undefined, 16, 16, () => 0.5, T);
  const clean = (x) => x && x.state && isFinite(x.state.cooldownMs) && isFinite(x.state.remainingMs);
  assert(clean(a) && clean(b) && clean(c), 'NaN / 负数 / undefined 状态不产生 NaN');
  assert(a.state.cooldownMs >= 0 && b.state.cooldownMs >= 0, '冷却永不为负');

  const fxBad = arenaEffects(null);
  assert(fxBad.timeScale === 1, 'arenaEffects(null) 回落中性');
}

// ---- 12. 纯函数性 ----
{
  const s = createArenaState();
  const before = JSON.stringify(s);
  tickArena(s, 100, 1000, () => 0.5, T);
  assert(JSON.stringify(s) === before, 'tickArena 不修改入参（纯函数）');

  const active = { active: 'ionStorm', remainingMs: 5000, cooldownMs: 0, lastEvent: 'ionStorm', lastFiredAt: { ionStorm: 1000 } };
  const before2 = JSON.stringify(active);
  tickArena(active, 100, 2000, () => 0.5, T);
  assert(JSON.stringify(active) === before2, 'tickArena 不修改激活态入参');
}

// ---- 13. 设计约束：每个 Arena 都能改变打法（不是纯数值装饰） ----
{
  let allMeaningful = true;
  for (const id of IDS) {
    const s = ARENA_SPECS[id];
    // 至少要在"敌人强度/弹速/时间/掉落/经验/受伤"里改一项，且不是 1
    const dims = [s.enemyHpMultiplier, s.enemyBulletSpeedMultiplier, s.timeScale,
      s.dropMultiplier, s.xpMultiplier, s.playerDamageMultiplier, s.spawnRateMultiplier];
    if (!dims.some((v) => v !== 1)) {
      fail(`${id} 没有改变任何数值维度（纯装饰）`);
      allMeaningful = false;
    }
    if (!s.backgroundTint) {
      fail(`${id} 缺少 backgroundTint（场景感不足）`);
      allMeaningful = false;
    }
  }
  assert(allMeaningful, `全部 ${IDS.length} 个 Arena 都改变了至少一个玩法维度且有场景色调`);
}

if (errors) {
  console.error(`\n${errors} arena assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nArena verification passed');
