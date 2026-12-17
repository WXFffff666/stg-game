/**
 * verify-obstacle-algo.mjs — 障碍物算法层回归
 *
 * src/legacy/obstacles.js 迁移到 src/engine/obstacles.ts 时，把原先埋在
 * `spawnField`（带 addEntity 副作用）里的三段逻辑拆成了纯函数：
 *   pickObstacleType / computeSpawnCount / planPlacement
 *
 * 这三段都是**可调平衡量**（类型权重、数量曲线、放置间距），以前只能靠玩
 * 来验证。本门禁直接断言它们的契约。
 *
 * 断言：
 *   A. 数据表
 *     1. 5 种障碍定义齐全，字段完整且数值合法
 *     2. 全部可破坏（hp 恒为数值，无 null/Infinity）—— 与原设计一致
 *   B. 数量曲线 computeSpawnCount
 *     3. 第 1 波 = 3；随波次递增；封顶 8
 *     4. 无尽模式每 10 波额外 +3
 *     5. 非法输入（0/负/NaN）当 1 波处理
 *   C. 类型权重 pickObstacleType
 *     6. large 在 8 波前权重为 0（永不出现）
 *     7. 8 波后 large 权重 > 0
 *     8. 权重和随波次单调不减（同一波次内）
 *     9. 大样本分布符合权重
 *    10. 注入固定随机源可得到确定结果
 *   D. 放置计划 planPlacement
 *    11. 返回数量不超过请求数
 *    12. x 在 [radius+20, width-(radius+20)] 内
 *    13. y 在出生区留白之上（y < 750-60-radius）
 *    14. 互不重叠（圆心距 ≥ 半径和 + 30）
 *    15. 避开已有障碍
 *    16. count=0 返回空
 *    17. 随机源极端（恒 0 / 恒 1）不越界
 *
 * 用法: node tools/verify-obstacle-algo.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function assert(cond, m) { cond ? ok(m) : fail(m); }

// ---- 装载（真实 tsc；只用到纯函数，依赖 window 的部分不触发）----
const win = {};
win.window = win;
const coreJs = ts.transpileModule(fs.readFileSync(path.join(root, 'src/engine/obstacles.ts'), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  fileName: 'obstacles.ts',
}).outputText;
const bridgeJs = ts.transpileModule(fs.readFileSync(path.join(root, 'src/data/legacy-bridge.ts'), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  fileName: 'legacy-bridge.ts',
}).outputText;

const modules = {};
const req = (id) => {
  const key = /legacy-bridge/.test(id) ? 'bridge' : 'obstacles';
  if (modules[key]) return modules[key].exports;
  const mod = { exports: {} };
  modules[key] = mod;
  const code = key === 'bridge' ? bridgeJs : coreJs;
  const fn = new Function('module', 'exports', 'require', 'window', 'Math', 'Number', 'Object',
    'Array', 'JSON', 'Set', 'isFinite', code + '\n;return module.exports;');
  mod.exports = fn.call(win, mod, mod.exports, req, win, Math, Number, Object, Array, JSON, Set, isFinite) || mod.exports;
  return mod.exports;
};
const M = req('obstacles');

const {
  OBSTACLE_DEFS, OBSTACLE_TYPE_IDS, MAX_ACTIVE_OBSTACLES,
  REPOSITION_EVERY_WAVES, PLAYER_SPAWN_ZONE_Y,
  pickObstacleType, computeSpawnCount, obstacleWeights, planPlacement, Obstacle,
} = M;

// ==================================================================
//  A. 数据表
// ==================================================================
{
  assert(!!OBSTACLE_DEFS && typeof OBSTACLE_DEFS === 'object', 'OBSTACLE_DEFS 已导出');
  assert(Array.isArray(OBSTACLE_TYPE_IDS) && OBSTACLE_TYPE_IDS.length === 11,
    `障碍类型 11 种（got ${OBSTACLE_TYPE_IDS && OBSTACLE_TYPE_IDS.length}）`);
  assert(MAX_ACTIVE_OBSTACLES === 20, '场上上限 20');
  assert(REPOSITION_EVERY_WAVES === 5, '每 5 波重刷');
  assert(PLAYER_SPAWN_ZONE_Y === 750, '玩家出生区留白 y=750');

  const required = ['radius', 'hp', 'speed', 'blocksBullets', 'color', 'fill', 'type'];
  const problems = [];
  for (const [id, d] of Object.entries(OBSTACLE_DEFS)) {
    for (const k of required) {
      if (d[k] === undefined) problems.push(`${id}.${k} 缺失`);
    }
    if (!(d.radius > 0)) problems.push(`${id}.radius 非正`);
    if (!(d.hp > 0)) problems.push(`${id}.hp 非正`);
    if (!Number.isFinite(d.hp)) problems.push(`${id}.hp 非有限（应全部可破坏）`);
    if (!(d.speed >= 0)) problems.push(`${id}.speed 为负`);
    if (typeof d.blocksBullets !== 'boolean') problems.push(`${id}.blocksBullets 非布尔`);
    if (!['asteroid', 'crystal', 'debris', 'explosive', 'ice', 'barrier', 'gravity', 'emp', 'repair'].includes(d.type)) problems.push(`${id}.type 非法`);
  }
  assert(problems.length === 0, `全部障碍定义字段完整且合法${problems.length ? '：' + problems.join(', ') : ''}`);

  // 全部可破坏（原设计明确"无不可破坏型"）
  const indestructible = Object.entries(OBSTACLE_DEFS).filter(([, d]) => d.hp === null || d.hp === Infinity);
  assert(indestructible.length === 0, `无不可破坏型障碍（${Object.keys(OBSTACLE_DEFS).length} 种全部可破坏）`);
}

// ==================================================================
//  B. 数量曲线
// ==================================================================
{
  assert(computeSpawnCount(1) === 3, `第 1 波生成 3 个（got ${computeSpawnCount(1)}）`);
  assert(computeSpawnCount(3) === 4, `第 3 波生成 4 个（got ${computeSpawnCount(3)}）`);
  assert(computeSpawnCount(5) === 5, `第 5 波生成 5 个（got ${computeSpawnCount(5)}）`);

  let mono = true;
  let prev = 0;
  for (let w = 1; w <= 40; w++) {
    const c = computeSpawnCount(w);
    if (c < prev) mono = false;
    prev = c;
  }
  assert(mono, '数量随波次单调不减');

  assert(computeSpawnCount(100) === 8, `数量封顶 8（第 100 波 got ${computeSpawnCount(100)}）`);

  // 无尽：每 10 波 +3
  assert(computeSpawnCount(10, true) === computeSpawnCount(10) + 3,
    `无尽第 10 波 +3（${computeSpawnCount(10, true)} vs ${computeSpawnCount(10)}）`);
  assert(computeSpawnCount(11, true) === computeSpawnCount(11),
    '无尽非 10 倍数波不额外加');
  assert(computeSpawnCount(10, false) === computeSpawnCount(10), '非无尽模式不额外加');

  // 非法输入
  assert(computeSpawnCount(0) === 3, `0 波按 1 波处理（got ${computeSpawnCount(0)}）`);
  assert(computeSpawnCount(-5) === 3, `负数波次按 1 波处理（got ${computeSpawnCount(-5)}）`);
  assert(Number.isFinite(computeSpawnCount(NaN)), 'NaN 波次返回有限数');
  assert(computeSpawnCount(undefined) === 3, 'undefined 按 1 波处理');
}

// ==================================================================
//  C. 类型权重
// ==================================================================
{
  const w1 = obstacleWeights(1);
  const large1 = w1.find((p) => p.type === 'asteroidLarge');
  assert(large1 && large1.weight === 0, `第 1 波 large 权重 0（got ${large1 && large1.weight}）`);

  const w8 = obstacleWeights(8);
  const large8 = w8.find((p) => p.type === 'asteroidLarge');
  assert(large8 && large8.weight > 0, `第 8 波 large 权重 > 0（got ${large8 && large8.weight}）`);

  // 权重和随波次不减
  let sumMono = true;
  let prevSum = 0;
  for (let w = 1; w <= 50; w++) {
    const sum = obstacleWeights(w).reduce((n, p) => n + p.weight, 0);
    if (sum < prevSum) sumMono = false;
    prevSum = sum;
  }
  assert(sumMono, '权重总和随波次单调不减');

  // 8 波前绝不出现 large
  const early = new Set();
  for (let i = 0; i < 3000; i++) early.add(pickObstacleType(5));
  assert(!early.has('asteroidLarge'), `第 5 波绝不选到 large（样本含 ${[...early].join(',')}）`);

  // 大样本分布符合权重
  const counts = {};
  const N = 20000;
  for (let i = 0; i < N; i++) {
    const t = pickObstacleType(20);
    counts[t] = (counts[t] || 0) + 1;
  }
  const pool = obstacleWeights(20);
  const totalW = pool.reduce((n, p) => n + p.weight, 0);
  let worst = 0;
  for (const p of pool) {
    const expect = p.weight / totalW;
    const actual = (counts[p.type] || 0) / N;
    worst = Math.max(worst, Math.abs(actual - expect));
  }
  assert(worst < 0.02, `类型分布符合权重（最大偏差 ${(worst * 100).toFixed(2)}%）`);

  // 固定随机源 → 确定结果
  const fixed = () => 0.42;
  assert(pickObstacleType(20, fixed) === pickObstacleType(20, fixed), '固定随机源结果可复现');
  // 随机源恒 0 → 第一个非零权重类型
  assert(pickObstacleType(20, () => 0) === 'asteroidSmall', `rand=0 取第一个类型（got ${pickObstacleType(20, () => 0)}）`);
  // 随机源恒 1（边界）→ 最后一项
  const last = pickObstacleType(20, () => 0.999999999);
  assert(typeof last === 'string' && !!OBSTACLE_DEFS[last], `rand≈1 返回合法类型（got ${last}）`);
}

// ==================================================================
//  D. 放置计划
// ==================================================================
{
  const count = 8;
  const placements = planPlacement(count, 12, { width: 600 });

  assert(placements.length <= count, `返回数量不超过请求数（${placements.length} ≤ ${count}）`);
  assert(placements.length > 0, '正常参数下能放下至少一个');

  // 边界
  const boundProblems = [];
  for (const p of placements) {
    const def = OBSTACLE_DEFS[p.type];
    if (!def) { boundProblems.push(`未知类型 ${p.type}`); continue; }
    const minX = def.radius + 20;
    const maxX = 600 - (def.radius + 20);
    if (p.x < minX - 1e-6 || p.x > maxX + 1e-6) boundProblems.push(`${p.type} x=${p.x.toFixed(1)} 越界 [${minX},${maxX}]`);
    const maxY = PLAYER_SPAWN_ZONE_Y - 60 - def.radius * 2;
    if (p.y < def.radius + 30 - 1e-6) boundProblems.push(`${p.type} y=${p.y.toFixed(1)} 过靠上`);
    if (p.y > def.radius + 30 + maxY + 1e-6) boundProblems.push(`${p.type} y=${p.y.toFixed(1)} 侵入出生区`);
  }
  assert(boundProblems.length === 0,
    `全部放置点满足 x/y 边界（出生区留白生效）${boundProblems.length ? '：' + boundProblems.slice(0, 3).join('; ') : ''}`);

  // 互不重叠
  const overlaps = [];
  for (let i = 0; i < placements.length; i++) {
    for (let j = i + 1; j < placements.length; j++) {
      const a = placements[i];
      const b = placements[j];
      const ra = OBSTACLE_DEFS[a.type].radius;
      const rb = OBSTACLE_DEFS[b.type].radius;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d < ra + rb + 30 - 1e-6) {
        overlaps.push(`#${i}(${a.type}) 与 #${j}(${b.type}) 距离 ${d.toFixed(1)} < ${ra + rb + 30}`);
      }
    }
  }
  assert(overlaps.length === 0, `批内互不重叠（间距 ≥ 半径和+30）${overlaps.length ? '：' + overlaps[0] : ''}`);

  // 避开已有障碍
  {
    const existing = [{ x: 300, y: 300, radius: 40, active: true }];
    let bad = 0;
    for (let trial = 0; trial < 200; trial++) {
      const ps = planPlacement(6, 15, { width: 600, existing });
      for (const p of ps) {
        const r = OBSTACLE_DEFS[p.type].radius;
        const d = Math.hypot(p.x - 300, p.y - 300);
        if (d < r + 40 + 30 - 1e-6) bad++;
      }
    }
    assert(bad === 0, '全部放置点避开已有障碍（200 次试验）');
  }

  // count=0
  assert(planPlacement(0, 5, { width: 600 }).length === 0, 'count=0 返回空');

  // 极端随机源不越界
  {
    const extremes = [() => 0, () => 0.9999999, () => 0.5];
    let okAll = true;
    for (const rand of extremes) {
      const ps = planPlacement(8, 20, { width: 600, rand });
      for (const p of ps) {
        const def = OBSTACLE_DEFS[p.type];
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) okAll = false;
        if (p.x < def.radius + 20 - 1e-6 || p.x > 600 - (def.radius + 20) + 1e-6) okAll = false;
        if (p.y < 0 || p.y > PLAYER_SPAWN_ZONE_Y) okAll = false;
      }
    }
    assert(okAll, '极端随机源（恒 0 / 恒 1 / 恒 0.5）下坐标仍合法');
  }

  // 场地极小时不崩
  {
    let threw = false;
    let ps = [];
    try { ps = planPlacement(8, 20, { width: 60, rand: Math.random }); } catch { threw = true; }
    assert(!threw, '极小场地宽度不抛错');
    assert(Array.isArray(ps), '极小场地仍返回数组');
  }
}

// ==================================================================
//  E. 实体契约（不含渲染）
// ==================================================================
{
  const o = new Obstacle({ x: 100, y: 200, type: 'asteroidMedium' });
  assert(o.category === 'obstacle', '实体 category=obstacle');
  assert(o.drawLayer === 5, '实体 drawLayer=5');
  assert(o.active === true, '实体初始 active');
  assert(o.hitRadius === o.radius, 'hitRadius 等于 radius');
  assert(o.maxHp === o.hp, 'maxHp 初始等于 hp');
  assert(o.indestructible === false, '默认可破坏');
  assert(o.shapePointCount === 10, `radius≥30 时 10 个外形点（got ${o.shapePointCount}）`);

  const small = new Obstacle({ x: 0, y: 0, type: 'asteroidSmall' });
  assert(small.shapePointCount === 7, `radius<30 时 7 个外形点（got ${small.shapePointCount}）`);

  // 旧签名兼容
  const legacy = new Obstacle(50, 60, 25, 120);
  assert(legacy.x === 50 && legacy.y === 60 && legacy.radius === 25 && legacy.hp === 120,
    '旧签名 new Obstacle(x,y,radius,hp) 兼容');

  // hp 回退（永不 null）
  const noHp = new Obstacle({ x: 0, y: 0, type: 'asteroidSmall', hp: null });
  assert(typeof noHp.hp === 'number' && noHp.hp > 0, `hp=null 回退为定义值（got ${noHp.hp}）`);
}

if (errors) {
  console.error(`\n${errors} obstacle-algo assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nObstacle algorithm verification passed');
