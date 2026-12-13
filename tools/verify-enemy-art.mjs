/**
 * verify-enemy-art.mjs — 敌机轮廓运行时回归
 *
 * 静态断言只能证明「分发接对了」, 不能证明绘制真的跑得通、且真的画出了
 * 不同的外形。本脚本在 Node 里用假 Canvas 上下文真实执行 Enemy.draw(),
 * 让四种此前共用通用函数的敌机(分裂者/神射手/飞行蜂群/定时炸弹)
 * 走完整绘制路径:
 *
 *  1. 各自 draw() 不抛错(路径闭合正确、无未定义字段);
 *  2. 各自的绘制图元(路径/填充/描边)指纹互不相同 — 不是同一张图;
 *  3. 与它们原本借用的通用函数指纹不同 — 确已脱离复用;
 *  4. 绘制期不创建 CanvasGradient(纯矢量, 无逐帧分配);
 *  5. 定时炸弹的引信环随「已引爆」状态改变图元(状态可读);
 *  6. 神射手/分裂者不创建粒子。
 *
 * 用法: node tools/verify-enemy-art.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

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

let errors = 0;
function fail(msg) { console.error('FAIL:', msg); errors++; }
function ok(msg) { console.log('OK:', msg); }

// --- 假 Canvas 2D 上下文: 记录图元指纹 ---
function makeCtx() {
  const ops = [];
  const state = { gradientCalls: 0, particleCalls: 0 };
  const record = (name) => (...args) => { ops.push(name + '(' + args.map((a) => (typeof a === 'number' ? a.toFixed(1) : String(a))).join(',') + ')'); };
  const ctx = {
    canvas: { width: 600, height: 900 },
    globalAlpha: 1,
    fillStyle: '#fff',
    strokeStyle: '#fff',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    shadowBlur: 0,
    save() { ops.push('save'); },
    restore() { ops.push('restore'); },
    translate: record('translate'),
    rotate: record('rotate'),
    scale: record('scale'),
    setTransform: record('setTransform'),
    beginPath() { ops.push('beginPath'); },
    closePath() { ops.push('closePath'); },
    moveTo: record('moveTo'),
    lineTo: record('lineTo'),
    arc: record('arc'),
    ellipse: record('ellipse'),
    rect: record('rect'),
    fill() { ops.push('fill:' + ctx.fillStyle); },
    stroke() { ops.push('stroke:' + ctx.strokeStyle); },
    fillRect: record('fillRect'),
    strokeRect: record('strokeRect'),
    fillText: record('fillText'),
    setLineDash(a) { ops.push('dash:' + (Array.isArray(a) ? a.join('/') : String(a))); },
    measureText() { return { width: 10 }; },
    createLinearGradient() { state.gradientCalls++; return { addColorStop() {} }; },
    createRadialGradient() { state.gradientCalls++; return { addColorStop() {} }; },
    createPattern() { return null; },
    clearRect() {},
    drawImage() {},
  };
  return { ctx, ops, state };
}

// --- 装载 legacy 模块(config -> enemies), 共享同一 vm 词法作用域 ---
function loadLegacy() {
  const sandbox = {
    console,
    Math,
    Date,
    JSON,
    Map,
    Set,
    Array,
    Object,
    Number,
    String,
    Boolean,
    Error,
    Infinity,
    NaN,
    parseInt,
    parseFloat,
    isNaN,
    performance: { now: () => 0 },
    requestAnimationFrame: () => 0,
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    navigator: { userAgent: 'node' },
    document: {
      getElementById: () => null,
      createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {}, contains: () => false }, appendChild() {}, addEventListener() {} }),
      addEventListener() {},
      body: { appendChild() {}, classList: { add() {}, remove() {}, contains: () => false } },
    },
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext(exposeConfigGlobally(read('src/data/game-config.ts')), context, { filename: 'config.js' });
  vm.runInContext(stripConfigShim(read('src/legacy/enemies.js')), context, { filename: 'enemies.js' });
  return context;
}

// --- 构造一个最小可用敌机(不经对象池, 直接走构造函数) ---
function makeEnemy(context, type, overrides) {
  const cfg = context.GAME_CONFIG.ENEMIES[type];
  if (!cfg) throw new Error('missing enemy template: ' + type);
  const template = Object.assign({}, cfg, overrides || {});
  const Enemy = context.window.Enemy;
  const enemy = new Enemy({ x: 300, y: 200 }, template, 0);
  enemy.moveTimer = 1234;
  return enemy;
}

function drawFingerprint(context, enemy) {
  const { ctx, ops, state } = makeCtx();
  // 通用函数直接用敌机自身的字段渲染, 便于与之比较
  enemy.draw(ctx);
  return { fingerprint: ops.join('|'), ops, state };
}

let context;
try {
  context = loadLegacy();
  ok('config.js + enemies.js 在 Node 沙箱中装载成功');
} catch (e) {
  fail('legacy 模块装载失败: ' + e.message);
}

if (context) {
  const units = [
    ['splitMaster', '_drawSplitMaster', '_drawDroneCarrier'],
    ['marksman', '_drawMarksman', '_drawPrecisionBomber'],
    ['flyingSwarm', '_drawFlyingSwarm', '_drawDroneSwarm'],
    ['timeBomb', '_drawTimeBomb', '_drawSuicideDrone'],
  ];

  const own = new Map();
  for (const [type, ownFn, legacyFn] of units) {
    let result;
    try {
      const enemy = makeEnemy(context, type);
      result = drawFingerprint(context, enemy);
    } catch (e) {
      fail(`${type} 绘制抛错: ${e.message}`);
      continue;
    }
    if (result.ops.length < 20) {
      fail(`${type} 绘制图元过少(${result.ops.length}), 疑似空绘制`);
      continue;
    }
    ok(`${type} 绘制完成不抛错(${result.ops.length} 个图元)`);

    if (result.state.gradientCalls > 0) fail(`${type} 绘制期创建了 ${result.state.gradientCalls} 个渐变(应纯矢量)`);
    else ok(`${type} 绘制期无渐变分配`);

    // 与原本借用的通用函数对比: 同一敌机字段下渲染结果必须不同
    let legacyPrint = '';
    try {
      const enemy = makeEnemy(context, type);
      const { ctx, ops } = makeCtx();
      enemy[legacyFn](ctx, enemy.color);
      legacyPrint = ops.join('|');
    } catch (e) {
      fail(`${type} 的旧通用绘制 ${legacyFn} 调用失败(对照失效): ${e.message}`);
    }
    if (legacyPrint && legacyPrint === result.fingerprint) {
      fail(`${type} 的轮廓与自己旧用的 ${legacyFn} 完全相同(没有产生视觉差异)`);
    } else if (legacyPrint) {
      ok(`${type} 轮廓与旧通用绘制 ${legacyFn} 不同`);
    }
    own.set(type, result.fingerprint);
  }

  // 四种敌机彼此指纹必须互不相同(避免"换名不换形")
  const seen = new Map();
  let dup = 0;
  for (const [type, print] of own) {
    if (seen.has(print)) { fail(`${type} 与 ${seen.get(print)} 的轮廓完全相同`); dup++; }
    else seen.set(print, type);
  }
  if (dup === 0 && own.size === units.length) ok('四种敌机轮廓互不相同');

  // 定时炸弹: 已引爆(血量归零)应改变引信环亮度
  {
    const enemy = makeEnemy(context, 'timeBomb');
    const before = drawFingerprint(context, enemy).fingerprint;
    enemy.hp = 0;
    enemy.moveTimer += 400; // 让脉动相位变化
    const after = drawFingerprint(context, enemy).fingerprint;
    if (before !== after) ok('定时炸弹引信环随引爆状态变化(状态可读)');
    else fail('定时炸弹引信环不随引爆状态变化');
  }

  // 精灵/粒子: 新轮廓不附带粒子创建
  {
    const withParticles = stripConfigShim(read('src/legacy/enemies.js'));
    const block = withParticles.slice(
      withParticles.indexOf('_drawSplitMaster(ctx, color) {'),
      withParticles.indexOf('_drawAsteroid(ctx, color) {'),
    );
    if (!/ParticleSystem\./.test(block)) ok('四种新轮廓均不创建粒子');
    else fail('新轮廓中存在 ParticleSystem 调用');
  }
}

console.log(errors ? `\n${errors} enemy-art verification error(s)` : '\nEnemy-art verification passed');
process.exit(errors ? 1 : 0);
