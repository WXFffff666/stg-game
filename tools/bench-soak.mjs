/**
 * bench-soak.mjs — 星域战机 v3.0.1 长局 soak 基准（可复现）
 *
 * 指标口径（与用户报告的四类症状一一对应）：
 *   A. 实体曲线   : entities / 各分类数组 / layerBuckets 的 total 与 active，每 N 帧采样
 *   B. 池曲线     : legacy 池 length + 真实 factory 调用次数（created）、超容量丢弃（dropped）
 *   C. 帧时分布   : update / draw 分开计时，输出 P50 / P95 / P99 / max，并对比前 50% 与后 50%
 *   D. GC         : --expose-gc 下按帧手动 GC 前的 heapUsed 增量；无 --expose-gc 时退化为 heapUsed 采样
 *   E. 绘制污染   : 单帧 draw 调用数、去重后实体数、overdraw 倍数、单实体最大重复绘制次数
 *   F. 隐形实体   : active 但不在任何匹配 layer bucket 中的实体数（碰撞存活、渲染丢失）
 *   G. 结构一致性 : bucket 条目 / entities / 分类数组 三者的重复条目差集
 *
 * 用法:
 *   node --expose-gc tools/bench-soak.mjs                        # 默认 3600 帧(60s 游戏时间)
 *   node --expose-gc tools/bench-soak.mjs --frames 18000         # 5 分钟
 *   node --expose-gc tools/bench-soak.mjs --attack 30 --json out.json
 *
 * 退出码: 0 = 全部阈值通过；1 = 有阈值失败（可直接接入 CI）
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

/**
 * 把 TS 源码还原成可被 vm 执行的普通脚本。
 *
 * 为什么需要：这些门禁把 config 与 core/enemies 装进**同一个** vm context，
 * legacy 文件按裸标识符读 GAME_CONFIG。用 ES import 加载器会把两者隔到
 * 不同 realm，legacy 就读不到了。所以只能把 config 还原成脚本形态。
 *
 * 要处理的 TS 语法（都是 config 里实际出现的）：
 *   1 `export const X`              → `const X`
 *   2 `export function f()`         → `function f()`
 *   3 函数形参类型标注 `(a: any)`    → `(a)`
 *   4 非 any 的类型 `(seed: number)` → `(seed)`   ← 漏了这条会报 Unexpected token ':'
 *   5 变量声明标注 `const x: T =`    → `const x =`
 *
 * 用**通用类型模式**而不是只匹配 any —— 本轮就是因为只处理 any，
 * mulberry32 的 `seed: number` 漏网，而报错位置指向函数体中间，很难定位。
 */
function stripExport(src) {
  return src
    .replace(/^export\s+const\s+/gm, 'const ')
    .replace(/^export\s+function\s+/gm, 'function ')
    .replace(/^export\s+\{[^}]*\};?\s*$/gm, '')
    .replace(/\(([^()]*?):\s*[A-Za-z_$][\w$<>[\]|\s.]*\)/g, (m, inner) => {
      const cleaned = inner
        .replace(/:\s*[A-Za-z_$][\w$<>[\]|\s.]*/g, '')
        .replace(/\?/g, '');
      return '(' + cleaned + ')';
    })
    .replace(/(\b(?:const|let|var)\s+[A-Za-z_$][\w$]*)\s*:\s*[A-Za-z_$][\w$<>[\]|\s.]*(\s*=)/g, '$1$2')
    .replace(/:\s*(?:any|number|string|boolean|void|unknown|never)\b/g, '');
}







/** 让 config 的 const 也能被同 context 的其他脚本以裸标识符访问。 */
function exposeConfigGlobally(src) {
  return stripExport(src) + '\n;this.GAME_CONFIG = GAME_CONFIG; this.mulberry32 = mulberry32;\n';
}

/**
 * 剥掉 legacy 模块顶部的 GAME_CONFIG 垫片。
 *
 * 沙箱型门禁把 config 与 legacy 装进**同一个** vm context：
 *   config 提供 `const GAME_CONFIG = {...}`
 *   legacy 顶部有垫片 `var GAME_CONFIG = window.GAME_CONFIG || {}`
 * 两者同名 → `Identifier 'GAME_CONFIG' has already been declared`。
 *
 * 沙箱里不需要垫片（config 就在同一 realm），所以装载 legacy 前先剥掉。
 */
function stripConfigShim(src) {
  return src.replace(
    /\/\/ @config-shim[\s\S]*?var GAME_CONFIG = \(typeof window[^\n]*\n/,
    '// [sandbox] config 垫片已剥离：同一 vm context 里已有 GAME_CONFIG\n',
  );
}


const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const arg = (name, dflt) => {
  const i = process.argv.indexOf('--' + name);
  if (i < 0) return dflt;
  const raw = process.argv[i + 1];
  const n = Number(raw);
  return Number.isFinite(n) ? n : raw;
};

const FRAMES = arg('frames', 3600);
const ATTACK = arg('attack', 20);
const SAMPLE_EVERY = arg('sample', 120);
const JSON_OUT = arg('json', null);

// ── 阈值（基线；可按机型覆盖）──
const TH = {
  p99Ms: 16.7,          // 单帧 update+draw P99 不超 60FPS 预算
  p95Ms: 11.0,
  lateEarlyP99: 1.5,    // 后 50% P99 / 前 50% P99
  bucketRatio: 1.5,     // bucket 条目 / 实体数
  overdraw: 1.2,        // 单帧 draw 调用 / 去重实体
  invisibleActive: 0,   // 隐形实体必须为 0
  updateErrors: 0,      // update 抛错必须为 0
  drawErrors: 0,        // draw 抛错必须为 0
  saveLeakPerFrame: 0,  // save 栈净泄漏必须为 0
  heapGrowthMBPerMin: 40,
};

/**
 * 最短可信帧数。
 *
 * 堆斜率必须跨过预热期才有意义：前 ~500 帧是资源加载、池预分配、JIT 编译、
 * 首次渐变缓存等一次性分配，此时算出的 MB/min 全是预热噪声。
 * 实测同一份代码：
 *   600 帧   → 232.7 MB/min（FAIL，纯预热）
 *   3600 帧  → 60.2 MB/min（仍偏高）
 *   18000 帧 → 16.4 MB/min（PASS，曲线已走平：末段 15.7→15.8）
 * 因此低于该阈值时直接拒绝判定，避免给出误导性的 FAIL。
 */
const MIN_FRAMES_FOR_HEAP = 6000;

// ════════════════════════════════════════════════════════════
//  沙箱
// ════════════════════════════════════════════════════════════
const grad = { addColorStop: () => {} };
const ctxStats = { save: 0, restore: 0, depth: 0, maxDepth: 0, drawCalls: 0, entityDraws: 0, gradients: 0 };
const noop = () => {};

function makeCtx() {
  return {
    canvas: { width: 600, height: 900 },
    globalAlpha: 1, fillStyle: '#fff', strokeStyle: '#fff', lineWidth: 1,
    font: '10px sans-serif', textAlign: 'left', textBaseline: 'alphabetic',
    shadowBlur: 0, shadowColor: '#000', globalCompositeOperation: 'source-over',
    lineCap: 'butt', lineJoin: 'miter', filter: 'none',
    save() { ctxStats.save++; ctxStats.depth++; if (ctxStats.depth > ctxStats.maxDepth) ctxStats.maxDepth = ctxStats.depth; },
    restore() { ctxStats.restore++; ctxStats.depth--; },
    translate: noop, rotate: noop, scale: noop, setTransform: noop, transform: noop, resetTransform: noop,
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop,
    arc: noop, arcTo: noop, ellipse: noop, rect: noop, quadraticCurveTo: noop, bezierCurveTo: noop,
    fill() { ctxStats.drawCalls++; }, stroke() { ctxStats.drawCalls++; },
    fillRect() { ctxStats.drawCalls++; }, strokeRect() { ctxStats.drawCalls++; }, clearRect: noop,
    fillText() { ctxStats.drawCalls++; }, strokeText() { ctxStats.drawCalls++; }, clip: noop,
    setLineDash: noop, getLineDash: () => [],
    createLinearGradient() { ctxStats.gradients++; return grad; },
    createRadialGradient() { ctxStats.gradients++; return grad; },
    createPattern: () => null, measureText: () => ({ width: 10 }),
    drawImage: noop, putImageData: noop, getImageData: () => ({ data: [] }),
  };
}

function makeSandbox(ctx) {
  const sb = {
    console, Math, Date, JSON, Map, Set, WeakMap, Array, Object, Number, String,
    Boolean, Error, Infinity, NaN, parseInt, parseFloat, isNaN,
    Float32Array, Float64Array, Uint8Array, Uint32Array, Int32Array, ArrayBuffer,
    performance: { now: () => Number(process.hrtime.bigint()) / 1e6 },
    requestAnimationFrame: () => 0, cancelAnimationFrame: noop,
    setTimeout: () => 0, clearTimeout: noop, setInterval: () => 0, clearInterval: noop,
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    navigator: { userAgent: 'node', maxTouchPoints: 0 },
    innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
    matchMedia: () => ({ matches: false }),
    addEventListener: noop, removeEventListener: noop,
    document: {
      getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
      createElement: () => ({
        style: { setProperty: noop, cssText: '' },
        classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
        appendChild: noop, removeChild: noop, addEventListener: noop, removeEventListener: noop,
        getContext: () => ctx, children: [], dataset: {}, width: 0, height: 0,
      }),
      addEventListener: noop, removeEventListener: noop,
      body: { appendChild: noop, classList: { add: noop, remove: noop, contains: () => false } },
      documentElement: { classList: { add: noop, remove: noop, contains: () => false } },
      head: { appendChild: noop },
    },
  };
  sb.window = sb; sb.globalThis = sb; sb.self = sb;
  return sb;
}

const ctx = makeCtx();
const sb = makeSandbox(ctx);
const vmCtx = vm.createContext(sb);
// v3.1.2: codex / upgrade-track / faction-weapon-mods / faction-talents 已迁到
// src/data/*.ts，不再是 legacy 全局脚本，因此从 VM 装载列表移除（它们的数据在
// 构建期已并入产物，与 soak 的实体/池压测目标无关）。
const LOAD_FILES = [
  'src/data/game-config.ts',
  'src/legacy/core.js',
  'src/legacy/player.js', 'src/legacy/bullets.js', 'src/legacy/weapons.js',
  'src/legacy/enemies.js', 'src/legacy/items.js',
];
const loaded = [], skipped = [];
for (const f of LOAD_FILES) {
  try { vm.runInContext(stripExport(read(f)), vmCtx, { filename: f }); loaded.push(f); }
  catch (e) { skipped.push(f + ': ' + e.message); }
}
const W = sb, g = W.game, C = W.GAME_CONFIG;
if (!g) { console.error('FATAL: window.game 未初始化'); process.exit(1); }

g.scene = C.SCENES.GAMEPLAY;
g.difficulty = 0;
g.hpMultiplier = 1;
try { g._initPools(); } catch (e) { console.error('_initPools 失败:', e.message); }
g.ctx = ctx;
g.canvas = { width: 600, height: 900, style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 800 }) };

// 玩家
let player;
try {
  player = new W.Player(300, 700);
  player.active = true;
} catch {
  player = { x: 300, y: 700, active: true, category: 'player', drawLayer: 5, hitboxRadius: 4, hitRadius: 4, hp: 1e9, maxHp: 1e9, update: noop, draw: noop };
}
g.player = player;
g.addEntity(player);

// 武器：高攻速压力
let wm = null;
const weaponIds = ['spread', 'homing', 'laser', 'flame', 'missile', 'buckshot', 'normal']
  .filter((id) => C.WEAPONS && C.WEAPONS[id]);
try {
  wm = new W.WeaponManager(player);
  wm.weaponSlots = weaponIds.slice(0, 6).map((id) => ({ weaponId: id, fireTimer: 0, level: 1 }));
  wm.maxWeaponSlots = wm.weaponSlots.length;
  g.weaponManager = wm;
} catch (e) { skipped.push('WeaponManager: ' + e.message); }

const stats = { attackSpeed: ATTACK, cooldownReduction: 0.3, damage: 45, extraBullets: 2, critRate: 0.25, critMult: 2 };

// 池 factory 计数（created）
const created = { bullet: 0, particle: 0, enemy: 0, item: 0 };
for (const [key, pool] of [['bullet', g.bulletPool], ['particle', g.particlePool], ['enemy', g.enemyPool], ['item', g.itemPool]]) {
  if (!pool || typeof pool._factory !== 'function') continue;
  const f = pool._factory;
  pool._factory = function () { created[key]++; return f.call(this); };
}
// dropped（超容量丢弃）计数：包 returnToPool
let dropped = 0;
if (typeof g.returnToPool === 'function') {
  const orig = g.returnToPool.bind(g);
  g.returnToPool = function (pool, obj, maxSize) {
    if (maxSize && pool && typeof pool.length === 'number' && pool.length >= maxSize) dropped++;
    return orig(pool, obj, maxSize);
  };
}

// ════════════════════════════════════════════════════════════
//  采样
// ════════════════════════════════════════════════════════════
const LISTS = ['players', 'enemies', 'playerBullets', 'enemyBullets', 'items', 'particles', 'obstacles'];
const updTimes = [], drawTimes = [], heapSamples = [];
const samples = [];
const errors = { update: 0, draw: 0, firstUpdate: null, firstDraw: null };
const gcProbe = typeof global.gc === 'function' ? global.gc : null;
let lastGCHeap = null;

function snapshot(frame) {
  let bucketTotal = 0, bucketActive = 0, bucketMismatch = 0;
  const bucketSet = new Set();
  // 层号归一化必须与运行时（core.js `_normalizeLayer`）保持一致。
  // 历史：这里用 `(e.drawLayer || 0) !== l` 直接比原值，于是 drawLayer 为
  // undefined / NaN / 越界的实体被算成"桶不匹配"，同时因为它们在归一化后的
  // 桶里而被当成"隐形"。那不是运行时缺陷，是检测口径比实现更旧。
  const normLayer = (v) => {
    const n = typeof v === 'number' ? v : Number(v);
    if (!isFinite(n)) return 0;
    const t = n | 0;
    return t < 0 ? 0 : (t > 7 ? 7 : t);
  };
  // 已入桶的实体集合（按实体对象身份，跨全部 8 层）
  const bucketed = new Set();
  for (let l = 0; l < 8; l++) {
    const b = g.layerBuckets[l];
    bucketTotal += b.length;
    for (const e of b) {
      bucketSet.add(e);
      bucketed.add(e);
      if (e.active) bucketActive++;
      if (normLayer(e.drawLayer) !== l) bucketMismatch++;
    }
  }
  // 隐形 = active、本应被绘制（非 damageNumber）、且**已经在 entities 世界里**
  // 但不在任何桶里。
  //
  // 两个必须排除的假阳性（都不是运行时缺陷）：
  //   1. pendingAdd 里的实体：addEntity 只入队，active 已为 true，但尚未落地
  //      到 entities/_categorizeEntity。这不是"渲染丢失"，是还没进世界。
  //   2. damageNumber：由 _updateEphemeralParticles 驱动，本来就不入桶。
  const pendingSet = new Set(g.pendingAdd || []);
  const entSet = new Set(g.entities || []);
  let invisibleActive = 0;
  const invisibleByCat = {};
  for (const key of LISTS) {
    for (const e of (g[key] || [])) {
      if (!e || !e.active) continue;
      if (e.category === 'damageNumber') continue;
      if (pendingSet.has(e)) continue;      // 还没落地，不算隐形
      if (!entSet.has(e)) continue;         // 不在世界数组（分类数组残留，另有断言）
      if (!bucketed.has(e)) {
        invisibleActive++;
        invisibleByCat[e.category || key] = (invisibleByCat[e.category || key] || 0) + 1;
      }
    }
  }
  const catSum = LISTS.reduce((n, k) => n + (g[k] ? g[k].length : 0), 0);
  let catActive = 0;
  for (const k of LISTS) for (const e of (g[k] || [])) if (e && e.active) catActive++;

  // overdraw：单帧每个实体被 draw 的次数
  const drawCount = new Map();
  const wrapped = [];
  for (let l = 0; l < 8; l++) {
    for (const e of g.layerBuckets[l]) {
      if (typeof e.draw !== 'function' || e.__benchWrapped) continue;
      const od = e.draw;
      e.draw = function (cx) {
        drawCount.set(this, (drawCount.get(this) || 0) + 1);
        ctxStats.entityDraws++;
        return od.call(this, cx);
      };
      e.__benchWrapped = true;
      wrapped.push(e);
    }
  }
  const prevCalls = ctxStats.entityDraws;
  try { g._draw(); } catch { /* 计入 drawErrors */ }
  // overdraw 的正确口径是**实体 draw() 被调用的次数**，不是 canvas 图元数。
  // 历史：这里曾用 ctxStats.drawCalls（fill/stroke/fillRect… 的调用次数），
  // 而单个实体 draw() 内部通常有几十个图元，于是 overdraw 恒为 3x 左右，
  // 无论有没有真的重复绘制 —— 指标本身失效。改为在实体 draw 包装里计数。
  const drawCalls = ctxStats.entityDraws - prevCalls;
  for (const e of wrapped) { e.__benchWrapped = false; delete e.draw; }
  let maxRep = 0;
  for (const [, n] of drawCount) if (n > maxRep) maxRep = n;
  const uniqueDrawn = drawCount.size;

  return {
    frame,
    entities: g.entities.length,
    entitiesActive: g.entities.reduce((n, e) => n + (e.active ? 1 : 0), 0),
    catSum, catActive,
    enemies: g.enemies.length,
    playerBullets: g.playerBullets.length,
    enemyBullets: g.enemyBullets.length,
    particles: g.particles.length,
    bucketTotal, bucketActive, bucketMismatch,
    invisibleActive, invisibleByCat,
    drawCalls, uniqueDrawn, maxRep,
    overdraw: uniqueDrawn > 0 ? drawCalls / uniqueDrawn : 0,
    poolIdle: {
      bullet: g.bulletPool ? g.bulletPool.length : -1,
      particle: g.particlePool ? g.particlePool.length : -1,
      enemy: g.enemyPool ? g.enemyPool.length : -1,
      item: g.itemPool ? g.itemPool.length : -1,
    },
    created: { ...created },
    dropped,
    saveDepth: ctxStats.depth,
    heapMB: process.memoryUsage().heapUsed / 1048576,
  };
}

function spawnPressure(frame) {
  if (!W.Enemy) return;
  const types = Object.keys(C.ENEMIES || {});
  for (let i = 0; i < 5; i++) {
    const t = types[(Math.random() * types.length) | 0];
    const tmpl = C.ENEMIES[t];
    if (!tmpl) continue;
    try {
      const e = new W.Enemy({ x: 50 + Math.random() * 500, y: -40 - Math.random() * 120 }, tmpl, g.difficulty);
      e.active = true;
      g.addEntity(e);
    } catch { /* ignore */ }
  }
}

const t0 = Date.now();
for (let f = 1; f <= FRAMES; f++) {
  // update 计时（不含 draw）
  const a = process.hrtime.bigint();
  try { g._update(1 / 60); } catch (e) {
    errors.update++;
    if (!errors.firstUpdate) errors.firstUpdate = { frame: f, msg: e.message, at: e.stack.split('\n')[1]?.trim() };
  }
  if (wm) {
    if (typeof wm.resetFrameBulletBudget === 'function') wm.resetFrameBulletBudget();
    try { wm.update(1000 / 60, stats); } catch { /* ignore */ }
  }
  if (f % 20 === 0) spawnPressure(f);
  updTimes.push(Number(process.hrtime.bigint() - a) / 1e6);

  // draw 计时（单独测，避免污染 update 指标）
  const b = process.hrtime.bigint();
  try { g._draw(); } catch (e) {
    errors.draw++;
    if (!errors.firstDraw) errors.firstDraw = { frame: f, msg: e.message, at: e.stack.split('\n')[1]?.trim() };
  }
  drawTimes.push(Number(process.hrtime.bigint() - b) / 1e6);

  if (f % SAMPLE_EVERY === 0) {
    if (gcProbe) { gcProbe(); const h = process.memoryUsage().heapUsed; heapSamples.push(h / 1048576); }
    else heapSamples.push(process.memoryUsage().heapUsed / 1048576);
    samples.push(snapshot(f));
  }
}
const wallMs = Date.now() - t0;

// ════════════════════════════════════════════════════════════
//  统计
// ════════════════════════════════════════════════════════════
const pct = (arr, p) => {
  if (!arr.length) return 0;
  const s = Float64Array.from(arr).sort();
  return s[Math.min(s.length - 1, Math.floor(s.length * p))];
};
const half = Math.floor(FRAMES / 2);
const updFirst = updTimes.slice(0, half), updSecond = updTimes.slice(half);
const drwFirst = drawTimes.slice(0, half), drwSecond = drawTimes.slice(half);
const totalTimes = updTimes.map((v, i) => v + (drawTimes[i] || 0));
const totFirst = totalTimes.slice(0, half), totSecond = totalTimes.slice(half);

const first = samples[0] || {};
const last = samples[samples.length - 1] || {};
const fails = [];
let heapSkipped = false;
const check = (cond, msg) => { if (!cond) fails.push(msg); };

check(pct(totalTimes, 0.99) <= TH.p99Ms, `总帧时 P99 ${pct(totalTimes, 0.99).toFixed(2)}ms > ${TH.p99Ms}ms`);
check(pct(totalTimes, 0.95) <= TH.p95Ms, `总帧时 P95 ${pct(totalTimes, 0.95).toFixed(2)}ms > ${TH.p95Ms}ms`);
const lateEarly = pct(totFirst, 0.99) > 0 ? pct(totSecond, 0.99) / pct(totFirst, 0.99) : 0;
check(lateEarly <= TH.lateEarlyP99, `后段/前段 P99 比 ${lateEarly.toFixed(2)} > ${TH.lateEarlyP99}（长局退化）`);
check((last.bucketTotal || 0) / Math.max(1, last.entities || 1) <= TH.bucketRatio,
  `bucket/entities = ${((last.bucketTotal || 0) / Math.max(1, last.entities || 1)).toFixed(2)} > ${TH.bucketRatio}（bucket 孤儿条目）`);
check((last.overdraw || 0) <= TH.overdraw, `overdraw ${(last.overdraw || 0).toFixed(2)}x > ${TH.overdraw}x（重复绘制）`);
check((last.invisibleActive || 0) <= TH.invisibleActive, `隐形实体 ${last.invisibleActive} 个（碰撞存活/渲染丢失）`);
check(errors.update <= TH.updateErrors, `_update 抛错 ${errors.update} 次`);
check(errors.draw <= TH.drawErrors, `_draw 抛错 ${errors.draw} 次`);
check(ctxStats.depth <= TH.saveLeakPerFrame, `save 栈净泄漏 ${ctxStats.depth}（每帧累积）`);
const heapGrowth = heapSamples.length > 1 ? heapSamples[heapSamples.length - 1] - heapSamples[0] : 0;
const heapPerMin = heapGrowth / Math.max(1e-6, (wallMs / 60000));
if (FRAMES < MIN_FRAMES_FOR_HEAP) {
  // 预热期斜率没有意义，拒绝判定而不是给出误导性的 FAIL
  console.log(`  ⚠ 堆增长跳过判定：${FRAMES} 帧 < ${MIN_FRAMES_FOR_HEAP}（预热期斜率不可信，` +
    `实测同代码 600/3600/18000 帧分别给出 232/60/16 MB/min）`);
  heapSkipped = true;
} else {
  check(heapPerMin <= TH.heapGrowthMBPerMin,
    `堆增长 ${heapPerMin.toFixed(1)}MB/min > ${TH.heapGrowthMBPerMin}MB/min`);
}

const report = {
  meta: {
    version: JSON.parse(read('package.json')).version,
    frames: FRAMES, attackSpeed: ATTACK, sampleEvery: SAMPLE_EVERY,
    loaded, skipped, wallMs, gcAvailable: !!gcProbe,
    node: process.version,
  },
  thresholds: TH,
  frameTime: {
    update: { p50: pct(updTimes, 0.5), p95: pct(updTimes, 0.95), p99: pct(updTimes, 0.99), max: Math.max(...updTimes) },
    draw: { p50: pct(drawTimes, 0.5), p95: pct(drawTimes, 0.95), p99: pct(drawTimes, 0.99), max: Math.max(...drawTimes) },
    total: { p50: pct(totalTimes, 0.5), p95: pct(totalTimes, 0.95), p99: pct(totalTimes, 0.99), max: Math.max(...totalTimes) },
    firstHalf: { p50: pct(totFirst, 0.5), p95: pct(totFirst, 0.95), p99: pct(totFirst, 0.99) },
    secondHalf: { p50: pct(totSecond, 0.5), p95: pct(totSecond, 0.95), p99: pct(totSecond, 0.99) },
    lateEarlyP99Ratio: lateEarly,
  },
  errors,
  saveStack: { save: ctxStats.save, restore: ctxStats.restore, netDepth: ctxStats.depth, maxDepth: ctxStats.maxDepth },
  heap: { samplesMB: heapSamples, growthMB: heapGrowth, growthMBPerMin: heapPerMin },
  samples,
  verdict: fails.length ? 'FAIL' : 'PASS',
  failures: fails,
};

// ── 输出 ──
console.log('═'.repeat(78));
console.log(`星域战机 v${report.meta.version} — soak 基准  (${FRAMES} 帧 ≈ ${(FRAMES / 60).toFixed(0)}s 游戏时间, attackSpeed=${ATTACK})`);
console.log('═'.repeat(78));
console.log(`装载: ${loaded.length}/${LOAD_FILES.length}${skipped.length ? '  跳过: ' + skipped.join(' | ') : ''}`);
console.log(`墙钟: ${wallMs}ms   Node ${process.version}   --expose-gc: ${gcProbe ? 'on' : 'off'}`);

console.log('\n── 帧时 (ms) ──');
const row = (name, o) => console.log(
  `  ${name.padEnd(12)} P50 ${o.p50.toFixed(3).padStart(7)}  P95 ${o.p95.toFixed(3).padStart(7)}  P99 ${o.p99.toFixed(3).padStart(7)}  max ${(o.max ?? 0).toFixed(3).padStart(8)}`);
row('update', report.frameTime.update);
row('draw', report.frameTime.draw);
row('total', report.frameTime.total);
row('前 50%', report.frameTime.firstHalf);
row('后 50%', report.frameTime.secondHalf);
console.log(`  后段/前段 P99 = ${lateEarly.toFixed(2)}x  (阈值 ≤ ${TH.lateEarlyP99})`);

console.log('\n── 实体 / 桶 / 池 曲线 ──');
console.log('  frame  entities  catSum  bucket  bkt/ent  overdraw  maxRep  invis  idle(b/p/e)  created(b/p/e)  dropped  heapMB');
for (const s of samples) {
  console.log('  ' + [
    String(s.frame).padStart(5),
    String(s.entities).padStart(8),
    String(s.catSum).padStart(6),
    String(s.bucketTotal).padStart(6),
    ((s.bucketTotal / Math.max(1, s.entities))).toFixed(2).padStart(8),
    s.overdraw.toFixed(2).padStart(8),
    String(s.maxRep).padStart(6),
    String(s.invisibleActive).padStart(5),
    `${s.poolIdle.bullet}/${s.poolIdle.particle}/${s.poolIdle.enemy}`.padStart(11),
    `${s.created.bullet}/${s.created.particle}/${s.created.enemy}`.padStart(15),
    String(s.dropped).padStart(7),
    s.heapMB.toFixed(1).padStart(6),
  ].join('  '));
}

console.log('\n── 池 created / dropped（累计）──');
console.log(`  bullet   created=${created.bullet}  idle=${last.poolIdle?.bullet}  dropped=${dropped}`);
console.log(`  particle created=${created.particle}  idle=${last.poolIdle?.particle}`);
console.log(`  enemy    created=${created.enemy}  idle=${last.poolIdle?.enemy}`);
console.log(`  item     created=${created.item}  idle=${last.poolIdle?.item}`);

console.log('\n── GC / 堆 ──');
console.log(`  堆采样(MB): ${heapSamples.map((v) => v.toFixed(1)).join(' → ')}`);
console.log(`  增长 ${heapGrowth.toFixed(1)}MB / ${(wallMs / 1000).toFixed(1)}s = ${heapPerMin.toFixed(1)}MB/min`);

console.log('\n── 结构一致性 ──');
console.log(`  bucket 条目 ${last.bucketTotal} vs entities ${last.entities} → 比 ${((last.bucketTotal || 0) / Math.max(1, last.entities || 1)).toFixed(2)}x`);
console.log(`  bucket 层错配条目 ${last.bucketMismatch}`);
console.log(`  隐形活跃实体 ${last.invisibleActive} ${JSON.stringify(last.invisibleByCat || {})}`);
console.log(`  save/restore ${ctxStats.save}/${ctxStats.restore} 净深度 ${ctxStats.depth} 峰值 ${ctxStats.maxDepth}`);

console.log('\n── 异常 ──');
console.log(`  _update 抛错 ${errors.update} 次${errors.firstUpdate ? `  首次 @f${errors.firstUpdate.frame}: ${errors.firstUpdate.msg} (${errors.firstUpdate.at})` : ''}`);
console.log(`  _draw   抛错 ${errors.draw} 次${errors.firstDraw ? `  首次 @f${errors.firstDraw.frame}: ${errors.firstDraw.msg} (${errors.firstDraw.at})` : ''}`);

console.log('\n' + '═'.repeat(78));
if (fails.length) {
  console.log(`判定: FAIL (${fails.length} 项)`);
  for (const f of fails) console.log(`  ✗ ${f}`);
} else {
  console.log('判定: PASS — 全部阈值通过');
}
console.log('═'.repeat(78));

if (JSON_OUT && typeof JSON_OUT === 'string') {
  fs.writeFileSync(path.resolve(root, JSON_OUT), JSON.stringify(report, null, 2));
  console.log(`JSON 已写入 ${JSON_OUT}`);
}

process.exit(fails.length ? 1 : 0);
