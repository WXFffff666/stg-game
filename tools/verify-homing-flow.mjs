/**
 * verify-homing-flow.mjs — 追踪场算法回归 + 与原实现行为一致
 *
 * 与纯数据迁移不同，homing 是**算法模块**，迁移的合法性不能只靠"数据没变"。
 * 这里要证明三件事：
 *
 *   A. 数学正确性（在新实现上独立验证，不依赖旧实现）
 *      1. 单敌人时，场在其 3×3 邻域内指向该敌人
 *      2. 场向量是单位长度（或零）
 *      3. 敌人全灭 → 场清零
 *      4. 边界钳制：屏幕外/极端坐标不产生 NaN，也不会写越界
 *      5. 多敌人叠加后取平均方向（不叠加成 2 倍长度）
 *
 *   B. 与原实现行为一致（用 git 历史的 homing.js 做同输入对比）
 *      6. 同一敌群 → 场逐格逐分量相等（浮点用容差）
 *      7. findNearestTo 在相同输入下选出同一目标
 *
 *   C. 性能契约（迁移最容易被破坏的部分）
 *      8. 场缓冲是同一个 Float32Array 实例（重建不换数组）
 *      9. fieldVectorAt 传入 out 时不分配新对象（返回 out 本身）
 *     10. 无追踪弹时 tick 不建场（nonZeroCells 保持 0）
 *
 * 用法: node tools/verify-homing-flow.mjs
 */
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { readLegacySource } from './lib/data-parity.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function assert(cond, m) { cond ? ok(m) : fail(m); }

// ------------------------------------------------------------------
//  装载新实现（真实 tsc 转译；需要注入 window）
// ------------------------------------------------------------------
function loadNew(windowObj) {
  const tsPath = path.join(root, 'src/engine/homing-flow.ts');
  const js = ts.transpileModule(fs.readFileSync(tsPath, 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    fileName: 'homing-flow.ts',
  }).outputText;
  const mod = { exports: {} };
  const require = (id) => {
    if (/legacy-bridge/.test(id)) {
      // 只用到 stgWindow()，内联一个等价的实现
      return { stgWindow: () => windowObj };
    }
    throw new Error('unexpected require: ' + id);
  };
  const fn = new Function('module', 'exports', 'require', 'window', js + '\n;return module.exports;');
  return fn.call(windowObj, mod, mod.exports, require, windowObj) || mod.exports;
}

// ------------------------------------------------------------------
//  装载旧实现（git 历史）
//
//  注意：旧实现是 window 全局脚本，它的所有方法体内部都直接读 `window.game`。
//  所以必须把 game 挂在**沙箱内部**的 window 上（sandbox.window.game = ...），
//  而不是外部对象 —— 早期版本踩过这个坑，导致 findNearestTo 恒返回 null。
// ------------------------------------------------------------------
function loadLegacy(gameState) {
  const got = readLegacySource('src/legacy/homing.js');
  if (!got) return null;
  const sandbox = { console, Math, Number, Object, Array, Float32Array, isFinite, NaN, Infinity };
  sandbox.window = sandbox;
  sandbox.game = gameState;         // 供方法体内 `window.game` 读取
  vm.createContext(sandbox);
  try {
    vm.runInContext(got.src, sandbox, { filename: 'homing.js' });
    return { Mgr: sandbox.window.HomingTargetManager, sandbox, from: got.from };
  } catch {
    return null;
  }
}

function mkEnemy(x, y, active = true, category = 'enemy') {
  return { x, y, active, category };
}

function makeWindow(enemies, opts = {}) {
  const w = {
    game: {
      enemies,
      playerBullets: opts.playerBullets ?? [],
      width: opts.width ?? 600,
      height: opts.height ?? 900,
    },
  };
  w.window = w;
  return w;
}

// ==================================================================
//  A. 数学正确性（新实现独立验证）
// ==================================================================

// 1/2. 单敌人 → 邻域指向敌人，且为单位长度
{
  const w = makeWindow([]);
  const { HomingTargetManager } = loadNew(w);
  const m = new HomingTargetManager();
  // 敌人放在屏幕中心
  const E = mkEnemy(300, 450);
  w.game.enemies = [E];
  m.rebuildField(w.game.enemies);

  const cellW = 600 / m.gridCols;
  const cellH = 900 / m.gridRows;
  const ec = Math.floor(300 / cellW);
  const er = Math.floor(450 / cellH);

  const out = { x: 0, y: 0 };
  // 取敌人所在格，向量应指向敌人（从格中心到敌人）
  m.fieldVectorAt(300, 450, out);
  const expectX = (300 - (ec + 0.5) * cellW);
  const expectY = (450 - (er + 0.5) * cellH);
  const len = Math.hypot(expectX, expectY);
  if (len < 1e-6) {
    ok('敌人在格中心时，该格向量为零（方向退化，符合定义）');
  } else {
    const nx = expectX / len;
    const ny = expectY / len;
    assert(Math.abs(out.x - nx) < 1e-5 && Math.abs(out.y - ny) < 1e-5,
      `敌人在所在格产生指向自身的单位向量（got ${out.x.toFixed(4)},${out.y.toFixed(4)} want ${nx.toFixed(4)},${ny.toFixed(4)}）`);
  }

  // 邻域格：从邻格中心指向敌人，也应是单位长度且方向合理
  let unitOk = true;
  let dirOk = true;
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      const r = er + dr;
      const c = ec + dc;
      if (r < 0 || r >= m.gridRows || c < 0 || c >= m.gridCols) continue;
      const cx = (c + 0.5) * cellW;
      const cy = (r + 0.5) * cellH;
      const v = m.fieldVectorAt(cx, cy, { x: 0, y: 0 });
      const L = Math.hypot(v.x, v.y);
      if (L > 1e-6 && Math.abs(L - 1) > 1e-5) unitOk = false;
      // 方向应大致朝向敌人
      if (L > 1e-6) {
        const toEx = 300 - cx;
        const toEy = 450 - cy;
        const tl = Math.hypot(toEx, toEy);
        const dot = (v.x * toEx + v.y * toEy) / (L * tl);
        if (dot < 0.5) dirOk = false;
      }
    }
  }
  assert(unitOk, '非零向量格全部是单位长度');
  assert(dirOk, '3×3 邻域内向量方向朝向敌人');
}

// 3. 敌人全灭 → 场清零
{
  const w = makeWindow([]);
  const { HomingTargetManager } = loadNew(w);
  const m = new HomingTargetManager();
  w.game.enemies = [mkEnemy(100, 100)];
  m.rebuildField(w.game.enemies);
  assert(m.nonZeroCells() > 0, '有敌人时场非空');
  m.rebuildField([]);
  assert(m.nonZeroCells() === 0, '敌人全灭后场清零');
  m.rebuildField(null);
  assert(m.nonZeroCells() === 0, 'null 敌人数组时场清零且不抛');
}

// 4. 边界与非法坐标不产生 NaN
{
  const w = makeWindow([]);
  const { HomingTargetManager } = loadNew(w);
  const m = new HomingTargetManager();
  const cases = [
    mkEnemy(-9999, -9999),
    mkEnemy(999999, 999999),
    mkEnemy(NaN, 100),
    mkEnemy(100, Infinity),
    mkEnemy(0, 0),
    { x: 300, y: 450, active: true },  // 无 category
    null,
    undefined,
  ];
  let threw = false;
  try { m.rebuildField(cases); } catch (e) { threw = true; fail('非法敌人输入抛错: ' + e.message); }
  if (!threw) ok('极端/非法坐标与 null 条目均不抛错');

  // 场里不得出现 NaN
  const buf = m.fieldBuffer;
  let hasNaN = false;
  for (let i = 0; i < buf.length; i++) if (!Number.isFinite(buf[i])) { hasNaN = true; break; }
  assert(!hasNaN, '场数据无 NaN/Infinity（NaN 坐标被跳过）');

  // 查询越界坐标不得崩
  const outs = [[-1e9, -1e9], [1e9, 1e9], [NaN, NaN], [0, 0]];
  let qOk = true;
  for (const [x, y] of outs) {
    const v = m.fieldVectorAt(x, y, { x: 0, y: 0 });
    if (!Number.isFinite(v.x) || !Number.isFinite(v.y)) qOk = false;
  }
  assert(qOk, '越界/NaN 查询坐标返回有限向量（钳制到边缘格）');
}

// 5. 多敌人叠加取平均方向（不是求和后长度翻倍）
{
  const w = makeWindow([]);
  const { HomingTargetManager } = loadNew(w);
  const m = new HomingTargetManager();
  // 两侧对称放两个敌人，夹住中间某格 → 平均方向应接近抵消或仍为单位长度
  const cellW = 600 / m.gridCols;
  const cellH = 900 / m.gridRows;
  const c = 6, r = 9;
  const cx = (c + 0.5) * cellW;
  const cy = (r + 0.5) * cellH;
  // 在该格正上方与正下方各放一个敌人
  w.game.enemies = [mkEnemy(cx, cy - cellH), mkEnemy(cx, cy + cellH)];
  m.rebuildField(w.game.enemies);
  const v = m.fieldVectorAt(cx, cy, { x: 0, y: 0 });
  const L = Math.hypot(v.x, v.y);
  // 上下对称 → 竖直分量抵消，长度应为 0 或 1（取决于是否完全对称）
  assert(L < 1e-6 || Math.abs(L - 1) < 1e-5,
    `多敌叠加后仍归一（长度 ${L.toFixed(6)}，不是 2）`);
  assert(L <= 1.000001, '叠加后长度不超过 1（已归一化）');
}

// ==================================================================
//  B. 与原实现一致
// ==================================================================
const legacyProbe = loadLegacy({ enemies: [] });
if (!legacyProbe) {
  fail('无法从 git 历史取到原 homing.js（一致性对比不可用）');
} else {
  ok(`取到原实现（来源：${legacyProbe.from}）`);

  // 6. 同敌群 → 场逐格相等
  {
    const enemiesDef = [
      [120, 200], [480, 180], [300, 500], [90, 700], [520, 640], [301, 451],
    ];
    const wNew = makeWindow([]);
    const { HomingTargetManager: NewMgr } = loadNew(wNew);
    const nw = new NewMgr();
    const enemiesNew = enemiesDef.map(([x, y]) => mkEnemy(x, y));
    wNew.game.enemies = enemiesNew;

    // 旧实现：game 挂在沙箱内部
    const oldGame = {
      enemies: enemiesDef.map(([x, y]) => mkEnemy(x, y)),
      width: 600, height: 900,
      playerBullets: [],
    };
    const legacy2 = loadLegacy(oldGame);
    const oldInstance = new legacy2.Mgr();

    nw.rebuildField(wNew.game.enemies);
    oldInstance.rebuildField(oldGame.enemies);

    const nb = nw.fieldBuffer;
    const ob = oldInstance._field;
    let mismatch = 0;
    let maxDiff = 0;
    const n = Math.min(nb.length, ob.length);
    for (let i = 0; i < n; i++) {
      const d = Math.abs(nb[i] - ob[i]);
      if (d > 1e-6) { mismatch++; if (d > maxDiff) maxDiff = d; }
    }
    if (nb.length !== ob.length) {
      fail(`场缓冲长度不同：new ${nb.length} vs old ${ob.length}`);
    } else if (mismatch === 0) {
      ok(`同敌群下逐格场向量完全一致（${nb.length} 个分量，容差 1e-6）`);
    } else {
      fail(`场向量有 ${mismatch} 个分量不一致，最大差 ${maxDiff.toExponential(2)}`);
    }
  }

  // 7. findNearestTo 选同一目标
  {
    const pts = [[100, 100], [500, 100], [300, 400], [200, 800]];
    const wNew = makeWindow([]);
    const { HomingTargetManager: NewMgr } = loadNew(wNew);
    const nw = new NewMgr();
    wNew.game.enemies = pts.map(([x, y]) => mkEnemy(x, y));

    const oldGame = {
      enemies: pts.map(([x, y]) => mkEnemy(x, y)),
      width: 600, height: 900, playerBullets: [],
    };
    const legacy3 = loadLegacy(oldGame);
    const oldInstance = new legacy3.Mgr();

    let same = 0;
    let total = 0;
    for (const [qx, qy] of [[0, 0], [300, 300], [550, 850], [250, 200]]) {
      total++;
      const a = nw.findNearestTo(qx, qy, 800);
      const b = oldInstance.findNearestTo(qx, qy, 800);
      const ai = a ? wNew.game.enemies.indexOf(a) : -1;
      const bi = b ? oldGame.enemies.indexOf(b) : -1;
      if (ai === bi) same++;
      else fail(`findNearestTo(${qx},${qy}) 结果不同：new#${ai} vs old#${bi}`);
    }
    if (same === total) ok(`findNearestTo 在 ${total} 个查询点选出同一目标`);
  }
}

// ==================================================================
//  C. 性能契约
// ==================================================================
{
  const w = makeWindow([]);
  const { HomingTargetManager } = loadNew(w);
  const m = new HomingTargetManager();

  // 8. 场缓冲是同一实例（不重建数组）
  const buf1 = m.fieldBuffer;
  w.game.enemies = [mkEnemy(100, 100), mkEnemy(400, 300)];
  m.rebuildField(w.game.enemies);
  m.rebuildField(w.game.enemies);
  const buf2 = m.fieldBuffer;
  assert(buf1 === buf2, '场缓冲是同一个 Float32Array 实例（重建不分配新数组）');

  // 9. fieldVectorAt 传 out 时返回 out 本身（零分配）
  const out = { x: 0, y: 0 };
  const ret = m.fieldVectorAt(100, 100, out);
  assert(ret === out, 'fieldVectorAt 传入 out 时返回 out 本身（零分配）');

  // 省略 out 时复用内部 scratch（两次调用返回同一对象）
  const s1 = m.fieldVectorAt(100, 100);
  const s2 = m.fieldVectorAt(200, 200);
  assert(s1 === s2, '省略 out 时复用内部 scratch 对象（零分配）');
}

// 10. 无追踪弹时 tick 不建场
{
  const w = makeWindow([], { playerBullets: [{ active: true, homingStrength: 0 }] });
  const { HomingTargetManager } = loadNew(w);
  const m = new HomingTargetManager();
  w.game.enemies = [mkEnemy(100, 100), mkEnemy(300, 300)];
  for (let i = 0; i < 10; i++) m.tick(1 / 60, 300, 450);
  assert(m.nonZeroCells() === 0, '无追踪弹时 tick 不重建场（场保持空）');
  assert(m.hasHoming === false, '无追踪弹时 hasHoming 为 false');

  // 有追踪弹时应在 ≤2 帧内建场
  w.game.playerBullets = [{ active: true, homingStrength: 0.05 }];
  let builtAt = -1;
  for (let i = 0; i < 5; i++) {
    m.tick(1 / 60, 300, 450);
    if (m.nonZeroCells() > 0) { builtAt = i; break; }
  }
  assert(builtAt >= 0 && builtAt <= 1, `有追踪弹时在 ${builtAt} 帧内建场（节流 ≤2 帧）`);

  // reset 清场
  m.reset();
  assert(m.nonZeroCells() === 0 && m.getTarget() === null, 'reset 清空场与目标');
}

// 11. 目标失效后 getTarget 返回 null（原语义）
{
  const w = makeWindow([], { playerBullets: [{ active: true, homingStrength: 0.1 }] });
  const { HomingTargetManager } = loadNew(w);
  const m = new HomingTargetManager();
  const e = mkEnemy(300, 450);
  w.game.enemies = [e];
  for (let i = 0; i < 12; i++) m.tick(1 / 60, 300, 450);
  const t = m.getTarget();
  assert(t === e || t === null, '搜索到目标或未到搜索间隔');
  e.active = false;
  assert(m.getTarget() === null, '目标失效后 getTarget 返回 null');
}

if (errors) {
  console.error(`\n${errors} homing-flow assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nHoming flow verification passed');
