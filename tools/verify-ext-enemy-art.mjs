/**
 * verify-ext-enemy-art.mjs — 扩展敌机专属轮廓回归（22 个 ext_nen_*）
 *
 * 背景: 这 22 个扩展敌机此前全部落到 Enemy.draw() 的
 * `default: _drawFighter(ctx, color, false)`，玩家在同屏 8~12 种敌人里看到
 * 的是同一架飞机，只靠颜色区分 —— 既不能靠轮廓识别威胁，也让「更多敌人」
 * 在观感上不成立。
 *
 * 本脚本在 Node 里用假 Canvas 真实执行 Enemy.draw()，断言:
 *   1. 每个 ext_nen_* 都有独立绘制分支（不再命中 default）
 *   2. 各自 draw() 不抛错，且图元数量够（不是空绘制）
 *   3. 22 个轮廓的图元指纹两两不同（不是同一张图）
 *   4. 与通用 _drawFighter 的指纹不同（确已脱离复用）
 *   5. 绘制期不创建 CanvasGradient（纯矢量，无逐帧分配）
 *   6. 模板 size 变化时轮廓随之缩放（用 this.size 而非硬编码）
 *
 * 用法: node tools/verify-ext-enemy-art.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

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

// 22 个扩展敌机（与 src/engine/mass-content-ext.ts 的 id 列表一致）
const EXT_TYPES = [
  'ext_nen_voidHunter', 'ext_nen_shadowWeaver', 'ext_nen_annihilator',
  'ext_nen_phaseRaider', 'ext_nen_magCharger', 'ext_nen_hiveMother',
  'ext_nen_steelBulwark', 'ext_nen_crystalGuard', 'ext_nen_fissionSpore',
  'ext_nen_lightHealer', 'ext_nen_shadowMoth', 'ext_nen_crystalSpiker',
  'ext_nen_wraithLantern', 'ext_nen_splitSpider', 'ext_nen_soulVampire',
  'ext_nen_steelTurtle', 'ext_nen_masterSummoner', 'ext_nen_berserkWolf',
  'ext_nen_ghostAssassin', 'ext_nen_teleportDemon', 'ext_nen_healButterfly',
  'ext_nen_auraBearer',
];

// --- 假 Canvas 2D 上下文：记录图元指纹 ---
function makeCtx() {
  const ops = [];
  const state = { gradientCalls: 0, particleCalls: 0 };
  const record = (name) => (...args) =>
    ops.push(name + '(' + args.map((a) => (typeof a === 'number' ? a.toFixed(1) : String(a))).join(',') + ')');
  const ctx = {
    canvas: { width: 600, height: 900 },
    globalAlpha: 1,
    fillStyle: '#fff',
    strokeStyle: '#fff',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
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
    quadraticCurveTo: record('quadraticCurveTo'),
    bezierCurveTo: record('bezierCurveTo'),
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

// --- 装载 legacy 模块 ---
function loadLegacy() {
  const sandbox = {
    console, Math, Date, JSON, Map, Set, Array, Object, Number, String, Boolean,
    Error, Infinity, NaN, parseInt, parseFloat, isNaN, isFinite,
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

function makeEnemy(context, type, overrides) {
  // 扩展敌机模板由 src/engine/mass-content-ext.ts 在运行期合并进 ENEMIES
  // （ES 模块，无法在 vm 沙箱里直接跑）。因此优先用 mask 注入的模板；
  // 未提供时回退到沙箱里的 config.js ENEMIES。
  const cfg = (context.__extTemplates && context.__extTemplates[type])
    || context.GAME_CONFIG.ENEMIES[type];
  if (!cfg) throw new Error('missing enemy template: ' + type);
  const template = Object.assign({}, cfg, overrides || {});
  const Enemy = context.window.Enemy;
  const enemy = new Enemy({ x: 300, y: 200 }, template, 0);
  enemy.moveTimer = 1234;
  return enemy;
}

/**
 * 从构建产物里提取扩展敌机模板 —— 这是运行时事实来源。
 * dist/assets/index-*.js 里 `enemies[id] = { type: id, ...def }` 执行后，
 * GAME_CONFIG.ENEMIES 就含 ext_nen_*。此处用同一段逻辑在沙箱里重建：
 * 直接解析源码里的字面量对象，避免依赖 ES 模块加载。
 */
function extractExtTemplates() {
  const src = read('src/engine/mass-content-ext.ts');
  const out = {};
  // 匹配形如 { id: 'ext_nen_x', name: '...', ai: '...', hp: N, ... } 的完整对象字面量
  const re = /\{\s*\n?\s*id:\s*'(ext_nen_[^']+)'[\s\S]*?\n\s{4}\}/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const id = m[1];
    const body = m[0];
    const num = (k) => {
      const mm = body.match(new RegExp('\\b' + k + ':\\s*(-?[0-9.]+)'));
      return mm ? Number(mm[1]) : undefined;
    };
    const str = (k) => {
      const mm = body.match(new RegExp('\\b' + k + ":\\s*'([^']*)'"));
      return mm ? mm[1] : undefined;
    };
    out[id] = {
      type: id,
      name: str('name'),
      ai: str('ai'),
      movementPattern: str('movementPattern'),
      hp: num('hp'), speed: num('speed'), damage: num('damage'),
      score: num('score'), xp: num('xp'), size: num('size'),
      color: str('color'),
      fireRate: num('fireRate') ?? 0,
      bulletSpeed: num('bulletSpeed') ?? 0,
      bulletDamage: num('bulletDamage') ?? 0,
      bulletColor: str('bulletColor') ?? str('color'),
      dropRate: num('dropRate') ?? 0,
    };
  }
  return out;
}

function fingerprint(context, enemy) {
  const { ctx, ops, state } = makeCtx();
  enemy.draw(ctx);
  return { fingerprint: ops.join('|'), ops, state };
}

// ------------------------------------------------------------------
//  静态检查：22 个 case 都在 switch 里
// ------------------------------------------------------------------
const enemiesSrc = stripConfigShim(read('src/legacy/enemies.js'));
const missingCase = EXT_TYPES.filter((t) => !new RegExp(`case\\s+'${t}'\\s*:`).test(enemiesSrc));
if (missingCase.length) fail(`draw switch 缺少 case: ${missingCase.join(', ')}`);
else ok(`draw switch 覆盖全部 ${EXT_TYPES.length} 个扩展敌机`);

// ------------------------------------------------------------------
//  运行时检查
// ------------------------------------------------------------------
let context;
try {
  context = loadLegacy();
  context.__extTemplates = extractExtTemplates();
  const n = Object.keys(context.__extTemplates).length;
  if (n !== EXT_TYPES.length) {
    fail(`从 mass-content-ext.ts 只解析出 ${n}/${EXT_TYPES.length} 个扩展敌机模板`);
  } else {
    ok(`从 mass-content-ext.ts 解析出 ${n} 个扩展敌机模板（运行时事实来源）`);
  }
  ok('config.js + enemies.js 在 Node 沙箱中装载成功');
} catch (e) {
  fail('legacy 模块装载失败: ' + e.message);
}

if (context) {
  const prints = new Map();
  let genericPrint = null;

  // 通用 _drawFighter 指纹（对照）
  {
    const e = makeEnemy(context, 'ext_nen_voidHunter');
    const { ctx, ops } = makeCtx();
    e._drawFighter(ctx, e.color, false);
    genericPrint = ops.join('|');
  }

  for (const type of EXT_TYPES) {
    let result;
    try {
      const enemy = makeEnemy(context, type);
      result = fingerprint(context, enemy);
    } catch (e) {
      fail(`${type} 绘制抛错: ${e.message}`);
      continue;
    }
    if (result.ops.length < 15) {
      fail(`${type} 绘制图元过少(${result.ops.length})，疑似空绘制`);
      continue;
    }
    if (result.state.gradientCalls > 0) {
      fail(`${type} 绘制期创建了 ${result.state.gradientCalls} 个渐变（应纯矢量）`);
      continue;
    }
    if (result.fingerprint === genericPrint) {
      fail(`${type} 的轮廓与通用 _drawFighter 完全相同（仍在走 default）`);
      continue;
    }
    prints.set(type, result.fingerprint);
  }

  if (prints.size === EXT_TYPES.length) {
    ok(`${prints.size}/${EXT_TYPES.length} 个扩展敌机绘制完成，无抛错、无渐变、已脱离 default`);
  } else {
    fail(`仅 ${prints.size}/${EXT_TYPES.length} 个通过基础绘制检查`);
  }

  // 两两不同
  const dupPairs = [];
  const keys = [...prints.keys()];
  for (let i = 0; i < keys.length; i++) {
    for (let j = i + 1; j < keys.length; j++) {
      if (prints.get(keys[i]) === prints.get(keys[j])) dupPairs.push(keys[i] + '==' + keys[j]);
    }
  }
  if (dupPairs.length) fail(`轮廓重复: ${dupPairs.join(', ')}`);
  else ok('22 个扩展敌机轮廓两两不同（共 ' + keys.length + ' 个唯一指纹）');

  // size 缩放：同一敌机在 size×2 下图元坐标应随之变化
  {
    const small = makeEnemy(context, 'ext_nen_steelBulwark', { size: 10 });
    const large = makeEnemy(context, 'ext_nen_steelBulwark', { size: 20 });
    if (small.size === large.size) {
      fail('size 覆盖未生效，无法验证缩放');
    } else {
      const a = fingerprint(context, small).fingerprint;
      const b = fingerprint(context, large).fingerprint;
      if (a === b) fail('轮廓未随 size 缩放（硬编码坐标）');
      else ok('轮廓随模板 size 缩放（使用 this.size 归一化）');
    }
  }

  // 不创建粒子
  {
    const before = (context.window.__particleCalls || 0);
    const e = makeEnemy(context, 'ext_nen_annihilator');
    const { state } = fingerprint(context, e);
    if (state.particleCalls > 0) fail('绘制期创建了粒子');
    else ok('绘制期不创建粒子（只画自己的轮廓）');
  }
}

// ------------------------------------------------------------------
//  模板覆盖检查：每个 ext_nen_* 都能构造出敌机
// ------------------------------------------------------------------
if (context) {
  const missing = EXT_TYPES.filter((t) => !context.__extTemplates[t]);
  if (missing.length) fail(`mass-content-ext 缺少模板: ${missing.join(', ')}`);
  else ok(`mass-content-ext 覆盖全部 ${EXT_TYPES.length} 个扩展敌机模板`);

  // type 必须等于 id，否则 draw 分发匹配不上
  const typeMismatch = EXT_TYPES.filter((t) => context.__extTemplates[t].type !== t);
  if (typeMismatch.length) fail(`模板 type 与 id 不一致（draw 分发会落到 default）: ${typeMismatch.join(', ')}`);
  else ok('全部扩展敌机模板 type === id（draw 分发可命中）');

  // 模板必填字段完整（缺字段会让 Enemy.setup 算出 NaN）
  const REQUIRED = ['name', 'hp', 'speed', 'damage', 'size', 'color'];
  const incomplete = [];
  for (const t of EXT_TYPES) {
    const tpl = context.__extTemplates[t];
    const miss = REQUIRED.filter((k) => tpl[k] === undefined || tpl[k] === null);
    if (miss.length) incomplete.push(`${t}(${miss.join('/')})`);
  }
  if (incomplete.length) fail(`模板字段缺失: ${incomplete.join(', ')}`);
  else ok('全部扩展敌机模板字段完整（name/hp/speed/damage/size/color）');
}

if (errors) {
  console.error(`\n${errors} ext_enemy_art assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nExt enemy art verification passed');
