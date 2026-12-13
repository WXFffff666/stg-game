/**
 * probe-player-ctor.mjs — 诊断 Player 构造后的真实字段
 *
 * 门禁假设了若干字段名（hp / invincible / vx），但实测拿到 NaN 与 undefined。
 * 本探针打印构造后的完整字段清单，用于把门禁断言对齐真实实现
 * （而不是反过来改代码去迎合门禁）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const js = ts.transpileModule(fs.readFileSync(path.join(root, 'src/engine/player.ts'), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  fileName: 'player.ts',
}).outputText;

function makeCtx() {
  const rec = () => () => {};
  return {
    save: rec(), restore: rec(), translate: rec(), rotate: rec(), scale: rec(),
    beginPath: rec(), arc: rec(), fill: rec(), fillRect: rec(), stroke: rec(),
    moveTo: rec(), lineTo: rec(), closePath: rec(), quadraticCurveTo: rec(),
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    measureText: () => ({ width: 10 }), fillText: rec(),
    globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1,
  };
}

const win = {
  innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
  performance: { now: () => 0 },
  setTimeout: () => 0, clearTimeout: () => {}, requestAnimationFrame: () => 0,
  addEventListener: () => {}, removeEventListener: () => {},
  DEBUG: false,
  GAME_CONFIG: {
    BALANCE: {
      CANVAS_WIDTH: 1280, CANVAS_HEIGHT: 720,
      PLAYER_SPEED: 260, PLAYER_BASE_SPEED: 260,
      PLAYER_INVINCIBLE_MS: 900, PLAYER_MAX_HP: 100, PLAYER_RADIUS: 14,
      MAX_PARTICLES: 250, PLAYER_POINTER_LERP: 0.62,
    },
  },
  __layerBinding: { layerFor: () => 3, bind() {}, verify: () => true },
  ParticleSystem: new Proxy({}, { get: () => () => {} }),
};
win.window = win;
win.game = {
  entities: [], particles: [], enemies: [], width: 1280, height: 720,
  keys: {}, isMobile: false, mouseX: 640, mouseY: 600,
  addEntity() {}, removeEntity() {}, addShake() {},
  getFromPool(p, f) { return f ? f(null) : {}; }, returnToPool() {},
};
win.ParticleSystem = win.game; // Player 通过 __deps().particles 取

const mod = { exports: {} };
const fn = new Function('module', 'exports', 'require', 'window', 'document', 'console',
  'Math', 'Object', 'Array', 'JSON', 'Number', 'String', 'Boolean', 'Date',
  'Set', 'Map', 'Error', 'parseInt', 'parseFloat', 'isFinite', 'isNaN', 'Infinity',
  'Float32Array', 'Uint8Array',
  js + '\n;return module.exports;');
const M = fn.call(win, mod, mod.exports, () => ({}), win,
  { createElement: () => ({ getContext: () => makeCtx(), style: {} }) },
  console, Math, Object, Array, JSON, Number, String, Boolean, Date,
  Set, Map, Error, parseInt, parseFloat, isFinite, isNaN, Infinity,
  Float32Array, Uint8Array) || mod.exports;

const p = new M.Player();

console.log('=== 构造后字段（数值型优先）===');
const fields = Object.keys(p);
const numeric = [];
const others = [];
for (const k of fields) {
  const v = p[k];
  if (typeof v === 'number') numeric.push(`${k}=${v}`);
  else if (typeof v === 'boolean') numeric.push(`${k}=${v}`);
  else others.push(`${k}:${typeof v}`);
}
console.log('--- 数值/布尔字段 ---');
console.log(numeric.join('\n'));
console.log('\n--- 其它字段（类型）---');
console.log(others.slice(0, 40).join('\n'));

console.log('\n=== 关键字段探测 ===');
for (const k of ['x', 'y', 'vx', 'vy', 'hp', 'maxHp', 'health', 'invincible',
  '_invincible', '_invincibleTimer', 'invincibleUntil', 'stats', 'speed',
  'hitboxRadius', 'drawLayer', 'active', 'category', 'input']) {
  const v = p[k];
  const desc = v === undefined ? 'undefined'
    : typeof v === 'object' && v !== null ? `{${Object.keys(v).slice(0, 6).join(',')}}`
      : String(v);
  console.log(`  ${k} = ${desc}`);
}

console.log('\n=== 移动相关方法 ===');
console.log(Object.getOwnPropertyNames(M.Player.prototype).filter((k) => {
  if (k === 'constructor') return false;
  const d = Object.getOwnPropertyDescriptor(M.Player.prototype, k);
  return d && typeof d.value === 'function';
}).join(', '));
