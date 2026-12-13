#!/usr/bin/env node
/**
 * probe-invisible-bullets.mjs — 定位 bench-soak 报的"隐形 playerBullet"
 *
 * bench-soak 在 Node VM 里跑，报告有 2 个 active 的 playerBullet 不在任何
 * layer bucket 中。可能原因：
 *   A. 真实缺陷：addEntity 后实体进了 entities 数组但 _categorizeEntity 没入桶
 *   B. 检测口径：实体在 pendingAdd 里还没 flush（未进世界，但 active 已为 true）
 *   C. VM 装载不完整（缺某些 legacy 模块导致初始化路径不同）
 *
 * 本探针逐帧检查，把"隐形子弹"的来源分类打出来，用于判断是 A/B/C 哪一类。
 *
 * 用法: node --expose-gc tools/probe-invisible-bullets.mjs --frames 600 --attack 10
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


const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const argv = process.argv.slice(2);
const arg = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? Number(argv[i + 1]) : d; };
const FRAMES = arg('frames', 600);
const ATTACK = arg('attack', 10);

// ---- 极简 canvas 假上下文（只满足初始化所需） ----
function makeCtx() {
  const noop = () => {};
  const grad = { addColorStop: noop };
  return {
    canvas: { width: 600, height: 900 },
    globalAlpha: 1, fillStyle: '#fff', strokeStyle: '#fff', lineWidth: 1,
    font: '', textAlign: 'left', textBaseline: 'alphabetic', shadowBlur: 0,
    filter: 'none', globalCompositeOperation: 'source-over',
    save: noop, restore: noop, translate: noop, rotate: noop, scale: noop,
    setTransform: noop, resetTransform: noop, transform: noop,
    beginPath: noop, closePath: noop, moveTo: noop, lineTo: noop,
    quadraticCurveTo: noop, bezierCurveTo: noop, arc: noop, arcTo: noop,
    ellipse: noop, rect: noop, fill: noop, stroke: noop, clip: noop,
    fillRect: noop, strokeRect: noop, clearRect: noop, fillText: noop,
    strokeText: noop, setLineDash: noop, measureText: () => ({ width: 10 }),
    createLinearGradient: () => grad, createRadialGradient: () => grad,
    createPattern: () => null, drawImage: noop, putImageData: noop,
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
  };
}

function makeSandbox(ctx) {
  const sb = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    Math, Date, JSON, Map, Set, WeakMap, WeakSet, Array, Object, Number, String,
    Boolean, Error, TypeError, Promise, Symbol, BigInt,
    parseInt, parseFloat, isNaN, isFinite, Infinity, NaN,
    performance: { now: () => Date.now() },
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { userAgent: 'node', language: 'zh-CN' },
    document: {
      getElementById: () => null,
      querySelector: () => null, querySelectorAll: () => [],
      createElement: () => ({
        style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
        appendChild() {}, addEventListener() {}, setAttribute() {}, getContext: () => ctx,
      }),
      addEventListener() {}, body: { appendChild() {}, classList: { add() {}, remove() {} } },
      head: { appendChild() {} }, documentElement: { style: {} },
    },
    innerWidth: 600, innerHeight: 900, devicePixelRatio: 1,
    AudioContext: function () {
      return { createOscillator: () => ({ connect() {}, start() {}, stop() {}, frequency: { value: 0 } }),
        createGain: () => ({ connect() {}, gain: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {} } }),
        destination: {}, currentTime: 0, state: 'running', resume() {} };
    },
  };
  sb.window = sb; sb.globalThis = sb; sb.self = sb;
  return sb;
}

const ctx2d = makeCtx();
const sb = makeSandbox(ctx2d);
const vmCtx = vm.createContext(sb);
// 用假的 game-canvas 让 core.js 能初始化
sb.document.getElementById = (id) => {
  if (id === 'game-canvas') {
    return {
      width: 600, height: 900, style: {},
      getContext: () => ctx2d, addEventListener() {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 600, height: 900 }),
      parentElement: null, classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    };
  }
  return null;
};

const LOAD_FILES = [
  'src/data/game-config.ts',
  'src/legacy/homing.js', 'src/legacy/core.js', 'src/legacy/particles.js',
  'src/legacy/player.js', 'src/legacy/bullets.js', 'src/legacy/weapons.js',
  'src/legacy/enemies.js', 'src/legacy/obstacles.js', 'src/legacy/items.js',
];
const skipped = [];
for (const f of LOAD_FILES) {
  try { vm.runInContext(stripExport(read(f)), vmCtx, { filename: f }); }
  catch (e) { skipped.push(f + ': ' + e.message); }
}
if (skipped.length) console.log('跳过:', skipped.join(' | '));

const g = sb.game;
const C = sb.GAME_CONFIG;
if (!g) { console.error('FATAL: window.game 未初始化'); process.exit(1); }

g.scene = C.SCENES.GAMEPLAY;
g.difficulty = 0;
g.hpMultiplier = 1;
g.resume && g.resume();
g.isPaused = false;

console.log(`=== 逐帧检查隐形 playerBullet（${FRAMES} 帧，每帧攻击 ${ATTACK}）===`);

const LISTS = ['players', 'enemies', 'playerBullets', 'enemyBullets', 'items', 'particles', 'obstacles'];
let totalInvisible = 0;
const byReason = {};
let pendingAddPeak = 0;

function bucketedSet() {
  const s = new Set();
  for (let l = 0; l < 8; l++) for (const e of g.layerBuckets[l]) s.add(e);
  return s;
}

for (let f = 0; f < FRAMES; f++) {
  // 制造子弹：直接走 Bullet 构造 + addEntity（与真实武器路径同构）
  for (let i = 0; i < ATTACK; i++) {
    try {
      const B = sb.Bullet;
      if (!B) break;
      const b = new B({
        x: 300, y: 800,
        vx: (Math.random() - 0.5) * 400, vy: -600,
        damage: 10, speed: 600, size: 3,
        color: '#ffff00', trailColor: '#ffaa00',
        category: 'playerBullet', lifetime: 3,
      });
      b.active = true;
      g.addEntity(b);
    } catch (e) { /* ignore */ }
  }

  try { g._update(0.0167); } catch (e) { /* ignore */ }

  pendingAddPeak = Math.max(pendingAddPeak, (g.pendingAdd || []).length);
  const bucketed = bucketedSet();
  const entSet = new Set(g.entities || []);
  const pending = new Set(g.pendingAdd || []);

  for (const key of LISTS) {
    for (const e of (g[key] || [])) {
      if (!e || !e.active) continue;
      if (e.category === 'damageNumber') continue;
      if (bucketed.has(e)) continue;
      totalInvisible++;
      let reason;
      if (pending.has(e)) reason = 'still-in-pendingAdd(未落地)';
      else if (!entSet.has(e)) reason = 'not-in-entities(不在世界数组)';
      else reason = 'in-entities-but-not-bucketed(真实入桶缺陷)';
      byReason[reason] = (byReason[reason] || 0) + 1;
      if (f < 3 || byReason[reason] === 1) {
        console.log(`  f=${f} cat=${e.category} reason=${reason} ` +
          `pointer=${g.playerBullets.indexOf(e)} _catIdx=${e._catIdx} _layerIdx=${e._layerIdx} ` +
          `_layerBucket=${e._layerBucket} drawLayer=${e.drawLayer}`);
      }
    }
  }
}

console.log('\n=== 汇总 ===');
console.log('隐形样本合计（逐帧累计）:', totalInvisible);
for (const [r, n] of Object.entries(byReason)) console.log(`  ${r}: ${n}`);
console.log('pendingAdd 峰值:', pendingAddPeak);
console.log('最终 entities:', (g.entities || []).length, ' bucketTotal:',
  g.layerBuckets.reduce((n, b) => n + b.length, 0));
