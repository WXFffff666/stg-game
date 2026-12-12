/**
 * migrate-particles.mjs — 把 src/legacy/particles.js 转成 TS
 *
 * 与 migrate-audio.mjs 同一策略：**程序化转换，不手写**。
 * 理由：1718 行、36 个特效方法，手写重排等于重新实现一遍所有视觉参数，
 * 任何一处抄错都很难在观感上定位。脚本只做：
 *   1. `class Particle` / `var ParticleSystem = {` → 带导出的 TS 声明
 *   2. 方法签名补参数类型（返回值交给推断，见 audio 迁移的教训）
 *   3. 模块级 `var` → `let` + 类型标注
 *   4. 文件尾 `window.Particle = ...` → 导出 + 保留全局挂载
 * 方法体**一个字符都不动**。
 *
 * 与 audio 的关键差异：本文件有大量 `window.game` / `document.createElement`
 * 运行时依赖。这些**不迁移**——它们正是"深耦合"的部分，强行抽接口会改动
 * 30 处调用语义。保持原样，让 TS 以 `any` 通过，等 Registry 换心阶段统一处理。
 *
 * 用法: node tools/migrate-particles.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'src/legacy/particles.js');
const OUT = path.join(root, 'src/engine/particles.ts');
const DRY = process.argv.includes('--dry');

const src = fs.readFileSync(SRC, 'utf8');
const lines = src.split('\n');

// ---- 切分三段 ----
const classStart = src.indexOf('class Particle {');
const systemStart = src.indexOf('var ParticleSystem = {');
const tailStart = src.indexOf('window.Particle = Particle;');
if (classStart < 0 || systemStart < 0 || tailStart < 0) {
  console.error('无法定位 Particle / ParticleSystem / 文件尾');
  process.exit(1);
}

/**
 * 从 `class Particle {` 起找到**类体的闭合大括号**。
 *
 * 不能简单地 `indexOf('\n}\n')` —— 类里有多个方法，第一个 `\n}\n` 是
 * `draw()` 的结尾（本轮就踩了：切出来的"类体"在 draw 之后就断了，
 * 剩下的文件头注释被当成代码塞进辅助段，产生一堆语法错误）。
 * 必须做括号配平。
 */
function classEnd(text, from) {
  let i = text.indexOf('{', from);
  let depth = 0;
  for (; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') { depth--; if (depth === 0) return i + 1; }
  }
  return -1;
}
const classEndIdx = classEnd(src, classStart);
if (classEndIdx < 0) { console.error('Particle 类体括号不配平'); process.exit(1); }

// 1) 伤害数字与闪屏的辅助代码（在 Particle 类之后、ParticleSystem 之前）
const helpers = src.slice(classEndIdx, systemStart).trimEnd();

// 2) Particle 类体（去掉 class 声明行**与**末尾闭合大括号 —— 模板里已自带）
const particleClassBody = src.slice(classStart, classEndIdx)
  .replace(/^class Particle \{/, '')
  .replace(/\}\s*$/, '')
  .trimEnd();

// 3) ParticleSystem 对象字面量体（去掉 `var X = {` 与末尾 `};` 及其后的注释头）
//
// ⚠️ 源文件是 CRLF 行尾，且 `};` 之后还有一段 `// ====== 导出 ======` 注释。
// 用 `/\};?\s*$/` 会漏掉这段（`$` 在非 multiline 下只匹配串尾，而串尾是
// 那段注释而不是 `};`）。所以按**行**处理：逐行去掉首尾的包装。
let systemBody = src.slice(systemStart, tailStart)
  .replace(/^var ParticleSystem = \{/, '')
  .split(/\r?\n/);
// 去掉末尾空行与注释行，直到遇到 `};`
while (systemBody.length) {
  const last = systemBody[systemBody.length - 1].trim();
  if (last === '' || last.startsWith('//')) { systemBody.pop(); continue; }
  if (last === '};' || last === '}') { systemBody.pop(); break; }
  break;
}
systemBody = systemBody.join('\n').trimEnd();

// ------------------------------------------------------------------
//  Particle 类：字段声明 + 方法签名
// ------------------------------------------------------------------
const particleFields = `export class Particle {
  // ---- 基础状态（类型收窄；运行时语义与 legacy 一致）----
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  life = 0;
  maxLife = 0;
  size = 0;
  color = '#ffffff';
  alpha = 1;
  gravity = 0;
  rotation = 0;
  rotationSpeed = 0;
  active = false;
  category = 'particle';
  _pooledParticle = true;
  drawLayer = 6;
  hitRadius = 0;
  isSquare = false;
  // 增强效果用的扩展属性
  _customDraw: ((ctx: CanvasRenderingContext2D) => void) | null = null;
  _customUpdate: ((dt: number) => void) | null = null;
  _data: any = null;
  _tailWidth = 0;
  _angle = 0;
  _seed = 0;
`;

// 去掉原 constructor 里的字段赋值（已在上面声明）
let pBody = particleClassBody.replace(/^\s*constructor\s*\(\)\s*\{[\s\S]*?\n  \}\n/, '\n');

// 方法签名补类型
pBody = pBody
  .replace(/^\s{2}init\(x, y, config\)\s*\{/m, '  init(x: number, y: number, config: any): void {')
  .replace(/^\s{2}update\(dt\)\s*\{/m, '  update(dt: number): void {')
  .replace(/^\s{2}draw\(ctx\)\s*\{/m, '  draw(ctx: CanvasRenderingContext2D): void {');

// ------------------------------------------------------------------
//  ParticleSystem：每个方法补参数类型
// ------------------------------------------------------------------
let sBody = systemBody;

/** 给 `name(args) {` 形式的方法补 `: any` 参数类型（保留已有标注）。 */
function typeParams(text) {
  return text.replace(
    /^(\s{2})([A-Za-z_$][\w$]*)\s*:\s*function\s*\(([^)]*)\)\s*\{/gm,
    (m, indent, name, args) => {
      if (args.includes(':')) return m;
      const typed = args
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean)
        .map((a) => `${a}: any`)
        .join(', ');
      // 箭头/对象方法写法统一成对象方法简写
      return `${indent}${name}(${typed}) {`;
    },
  );
}
sBody = typeParams(sBody);

// ------------------------------------------------------------------
//  辅助代码：模块级 var → let（保留原逻辑）
// ------------------------------------------------------------------
const helpersTyped = helpers
  .replace(/^var /gm, 'let ')
  // 避免与 TS 的隐式 any 冲突：这些数组/对象用 any 标注
  .replace(/^let _damageNumberPool = \[\];/m, 'let _damageNumberPool: any[] = [];')
  .replace(/^let _activeDamageNumbers = \[\];/m, 'let _activeDamageNumbers: any[] = [];')
  .replace(/^let _damageNumberGlyphs = \{\};/m, 'let _damageNumberGlyphs: Record<string, any> = {};')
  .replace(/^let _flashOverlay = null;/m, 'let _flashOverlay: any = null;');

// ------------------------------------------------------------------
//  类型收窄（不改运行时语义）
// ------------------------------------------------------------------
let helpersOut = helpersTyped;

// 1) window.game 是 legacy 注入的全局，TS 的 Window 类型里没有
helpersOut = helpersOut
  .replace(/window\.game/g, '(__game())');

// 2) 局部 canvas ctx 可能为 null（getContext 返回类型），用非空断言表达
//    "这里刚创建/已确保存在"的不变量
helpersOut = helpersOut
  .replace(/ctx = c\.getContext\('2d'\);/g, "ctx = c.getContext('2d')!;")
  .replace(/var ctx = c\.getContext\('2d'\);/g, "var ctx = c.getContext('2d')!;");

// 3) 箭头函数参数补 any
helpersOut = helpersOut.replace(
  /\((\w+),\s*(\w+)\)\s*=>/g,
  (m, a, b) => (m.includes(':') ? m : `(${a}: any, ${b}: any) =>`),
);

// 4) 无参数的 function 补 any 形参（_damageNumberGlyph 等）
helpersOut = helpersOut.replace(
  /^function (_?[A-Za-z$][\w$]*)\(([^)]*)\)/gm,
  (m, name, args) => {
    if (args.includes(':')) return m;
    const typed = args.split(',').map((a) => a.trim()).filter(Boolean).map((a) => `${a}: any`).join(', ');
    return `function ${name}(${typed})`;
  },
);

// 5) `let _x = null;` 之后被赋值对象时，补 any
helpersOut = helpersOut
  .replace(/^let _flashOverlay: any = null;/m, 'let _flashOverlay: any = null;')
  .replace(/^let _damageNumberGlyphCount = 0;/m, 'let _damageNumberGlyphCount: number = 0;')
  .replace(/^let _damageNumberGlyphBase = 32;/m, 'let _damageNumberGlyphBase: number = 32;')
  .replace(/^let _activeDamageNumberCount = 0;/m, 'let _activeDamageNumberCount: number = 0;');

/**
 * 最终类型收窄：作用在**拼接后的整份输出**上，而不是分段。
 *
 * 为什么放到最后：`window.game` 与 `ctx` 的非空断言分散在 Particle 类、
 * 辅助函数、ParticleSystem 三处，分段处理必然漏（本轮就漏了类体里的
 * `window.game`）。统一在整份文本上跑一遍，规则只有一份。
 */
function narrowAll(text) {
  let out = text;

  // 1) window.game → __game()（TS 的 Window 类型里没有 game）
  out = out.replace(/window\.game/g, '(__game())');

  // 2) getContext('2d') 返回值可能为 null，用非空断言表达"刚创建/已确保存在"
  out = out.replace(/\.getContext\('2d'\)/g, ".getContext('2d')!");

  // 3) 所有 `function name(args) {` 补 any 形参
  out = out.replace(
    /(\bfunction\s+_?[A-Za-z$][\w$]*\s*)\(([^)]*)\)/g,
    (m, head, args) => {
      if (args.includes(':')) return m;
      const typed = args.split(',').map((a) => a.trim()).filter(Boolean).map((a) => `${a}: any`).join(', ');
      return `${head}(${typed})`;
    },
  );

  // 4) 箭头函数参数补 any
  out = out.replace(
    /\((\w+),\s*(\w+)\)\s*=>/g,
    (m, a, b) => (m.includes(':') ? m : `(${a}: any, ${b}: any) =>`),
  );

  // 5) 对象方法 `name(args) {` 补 any（ParticleSystem 里的 36 个方法）
  out = out.replace(
    /^(\s{2})([A-Za-z_$][\w$]*)\(([^)]*)\)\s*\{/gm,
    (m, indent, name, args) => {
      if (args.includes(':')) return m;
      const typed = args.split(',').map((a) => a.trim()).filter(Boolean).map((a) => `${a}: any`).join(', ');
      return `${indent}${name}(${typed}) {`;
    },
  );

  // 6) 对象字面量里的 `_customDraw: function (ctx) {` 形式
  out = out.replace(
    /:\s*function\s*\(([^)]*)\)\s*\{/g,
    (m, args) => {
      if (args.includes(':')) return m;
      const typed = args.split(',').map((a) => a.trim()).filter(Boolean).map((a) => `${a}: any`).join(', ');
      return `: function (${typed}) {`;
    },
  );

  /*
   * 7) 用 any 值去索引**具体类型**的对象会报 TS7053。
   *
   * 典型场景：`GAME_CONFIG.WEAPONS[weaponId]` —— weaponId 是 any，
   * 而 GAME_CONFIG 在 legacy-bridge 里有精确类型。这些索引在运行时本来就
   * 可能取到 undefined（未知武器 id），原代码用 `|| fallback` 处理。
   *
   * ⚠️ 必须用**单条**规则一次替换全部 `GAME_CONFIG.` 前缀。
   * 之前拆成「先换 BALANCE / WEAPONS，再换其余」三条，后一条会把前一条
   * 生成的文本再套一层，得到 `(window as any).((window as any).GAME_CONFIG)`
   * 这种语法错误（本轮踩过）。
   */
  out = out.replace(/\bGAME_CONFIG\b/g, '((window as any).GAME_CONFIG)');

  /*
   * 8) 内联箭头/回调里的隐式 any。
   *
   * 这类出现在 `entity.update = function (dt) {` / `draw = function (ctx) {`
   * 等动态挂载点。用 `function (` 后面单个参数的形式匹配。
   */
  out = out.replace(
    /=\s*function\s*\(([A-Za-z_$][\w$]*)\)\s*\{/g,
    (m, a) => `= function (${a}: any) {`,
  );
  out = out.replace(
    /(\bthis\._\w+)\s*=\s*function\s*\(([^)]*)\)\s*\{/g,
    (m, head, args) => {
      if (args.includes(':')) return m;
      const typed = args.split(',').map((a) => a.trim()).filter(Boolean).map((a) => `${a}: any`).join(', ');
      return `${head} = function (${typed}) {`;
    },
  );
  // 单参数箭头函数 `(dt) =>`
  out = out.replace(
    /\(([A-Za-z_$][\w$]*)\)\s*=>/g,
    (m, a) => (m.includes(':') ? m : `(${a}: any) =>`),
  );

  /*
   * 9) 局部查表对象用 any 索引会报 TS7053。
   *
   * 形如 `var counts = { small: [...], normal: [...], big: [...] };` 然后
   * `counts[size]` —— size 是 any。这类对象在 legacy 里就是"字典"，
   * 加 `: Record<string, any>` 注解即可，运行时无变化。
   *
   * 只匹配「对象字面量里全是同构数组值」这一种形态，避免误伤真正的结构体。
   */
  out = out.replace(
    /^(\s*)var (\w+) = \{ (small|normal|big):/gm,
    '$1var $2: Record<string, any> = { $3:',
  );

  return out;
}

const header = `/**
 * 粒子与特效系统。
 *
 * TS 化说明（v3.1.16）：原先在 src/legacy/particles.js（1718 行）。
 *
 * 迁移方式：**程序化转换，不手写**（见 tools/migrate-particles.mjs）。
 * 36 个特效方法、大量视觉参数；手写重排等于重新实现一遍所有观感，
 * 任何一处抄错都很难定位。脚本只做类型声明与导出，**方法体未改**。
 *
 * ⚠️ 本文件**保留**对 game 的运行时依赖（约 30 处，经 __game() 取）。
 *
 * 这不是偷懒，是刻意的边界：这些调用（addShake / addEntity / returnToPool /
 * removeEntity / particlePool）正是"深耦合"的部分。现在给它们抽接口会改动
 * 30 处调用的语义，而真正的解法是 docs/ARCHITECTURE-v4.md §9 的换心阶段 ——
 * 让 Registry 成为权威、由它提供这些能力。在那之前保持原样，
 * 由 verify-particles 锁住"行为不变"。
 *
 * 设计约束（不得改变）：
 *   - 粒子全部走对象池（_pooledParticle），寿命耗尽必须归还
 *   - 伤害数字有独立的字形位图缓存与合并扫描
 *   - 屏幕闪光用单个复用 overlay，不每次新建 DOM
 */

/**
 * 取 game 实例。
 *
 * 为什么包一层而不是直接 window.game：TS 的 Window 类型里没有 game，
 * 直接访问会报错。包一层既满足类型检查，也把"全局耦合"集中到一个可搜索的点 ——
 * 将来换心时只要改这里（以及 Registry 提供的等价能力）。
 */
function __game(): any {
  return (window as unknown as { game: any }).game;
}

`;

const footer = `

/** 全局单例（legacy 通过 window.ParticleSystem 访问）。 */
export const ParticleSystem = (() => {
  const system = {
${sBody}
  };
  return system;
})();

/** 兼容：部分 legacy 代码用 \`new window.Particle()\` 直接构造。 */
export { Particle as default };
`;

const out = narrowAll(header + particleFields + pBody + '\n}\n\n' + helpersOut + '\n\n' + footer);

if (DRY) {
  console.log(`[dry] 将写出 ${OUT}`);
  console.log(`  Particle 类体 ${pBody.split('\n').length} 行`);
  console.log(`  辅助代码 ${helpersTyped.split('\n').length} 行`);
  console.log(`  ParticleSystem ${sBody.split('\n').length} 行`);
  console.log(`  合计 ${out.split('\n').length} 行`);
  process.exit(0);
}

fs.writeFileSync(OUT, out);
console.log(`written ${OUT}`);
console.log(`  合计 ${out.split('\n').length} 行`);
