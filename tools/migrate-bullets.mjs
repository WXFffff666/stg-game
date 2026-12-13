/**
 * migrate-bullets.mjs — 把 src/legacy/bullets.js 转成 TS
 *
 * 与 audio / particles 同一策略：**程序化转换，不手写**。
 *
 * bullets.js 是 3595 行：`Bullet` 类（约 1030 行，含每帧 update/draw）
 * + `BulletPatterns`（102 个弹道生成函数，约 2750 行）。手写重排等于
 * 重写全部弹道行为，任何参数抄错都会让某个武器手感变样且难以定位。
 *
 * 脚本只做：类型声明 + 导出 + 全局耦合点收敛，**方法体不改**。
 *
 * 与 particles 相同，保留对 game / ParticleSystem / homingTargets 的运行时
 * 依赖，但全部收敛到 `__deps()` 取用点，便于将来换心阶段统一替换。
 *
 * 用法: node tools/migrate-bullets.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'src/legacy/bullets.js');
const OUT = path.join(root, 'src/engine/bullets.ts');
const DRY = process.argv.includes('--dry');

const src = fs.readFileSync(SRC, 'utf8');

const classStart = src.indexOf('class Bullet {');
const classEnd = src.indexOf('window.Bullet = Bullet;');
const patternsStart = src.indexOf('var BulletPatterns = {');
const patternsEnd = src.indexOf('window.BulletPatterns = BulletPatterns;');
if (classStart < 0 || classEnd < 0 || patternsStart < 0 || patternsEnd < 0) {
  console.error('无法定位 Bullet / BulletPatterns');
  process.exit(1);
}

/** 从 `X = {` 起找平衡大括号。 */
function balancedEnd(text, from) {
  let i = text.indexOf('{', from);
  let depth = 0;
  for (; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') { depth--; if (depth === 0) return i + 1; }
  }
  return -1;
}

// ---- Bullet 类 ----
const clsEndIdx = balancedEnd(src, classStart);
let classBody = src.slice(classStart, clsEndIdx)
  .replace(/^class Bullet \{/, '')
  .replace(/\}\s*$/, '')
  .trimEnd();

// ---- BulletPatterns ----
const patEndIdx = balancedEnd(src, patternsStart);
let patternsBody = src.slice(patternsStart, patEndIdx)
  .replace(/^var BulletPatterns = \{/, '')
  .split(/\r?\n/);
// 去掉末尾的 `};`
while (patternsBody.length) {
  const last = patternsBody[patternsBody.length - 1].trim();
  if (last === '' || last.startsWith('//')) { patternsBody.pop(); continue; }
  if (last === '};' || last === '}') { patternsBody.pop(); break; }
  break;
}
patternsBody = patternsBody.join('\n').trimEnd();

// ------------------------------------------------------------------
//  类型收窄（只加标注，不改逻辑）
// ------------------------------------------------------------------
function narrow(text) {
  let out = text;

  // window.game / ParticleSystem / homingTargets / GAME_CONFIG 收敛
  out = out.replace(/window\.game/g, '(__deps().game)');
  out = out.replace(/window\.ParticleSystem/g, '(__deps().particles)');
  out = out.replace(/window\.homingTargets/g, '(__deps().homing)');
  out = out.replace(/\bGAME_CONFIG\b/g, '(__deps().config)');
  // 上面的替换会把 __deps().config 再套一次，先保护
  out = out.replace(/\(__deps\(\)\.config\)\s*=\s*\(__deps\(\)\.config\)/g, '(__deps().config)');

  /*
   * 形参补 any。要同时覆盖两种形态：
   *   具名：function foo(a, b)      —— 正则要求函数名
   *   匿名：function (a, b) / function(a, b)   ← BulletPatterns 全是这种
   *
   * 第一版只写了具名形态，导致 102 个弹道函数的形参全是隐式 any
   * （952 个错误），而错误信息指向函数体内部，很难定位到是正则漏了。
   */
  out = out.replace(/(\bfunction\s*[\w$]*\s*)\(([^)]*)\)/g, (m, head, args) => {
    if (args.includes(':')) return m;
    const typed = args.split(',').map((a) => a.trim()).filter(Boolean).map((a) => `${a}: any`).join(', ');
    return `${head}(${typed})`;
  });

  // 对象方法 `name(args) {` 补 any
  out = out.replace(/^(\s{2})([A-Za-z_$][\w$]*)\(([^)]*)\)\s*\{/gm, (m, indent, name, args) => {
    if (args.includes(':')) return m;
    const typed = args.split(',').map((a) => a.trim()).filter(Boolean).map((a) => `${a}: any`).join(', ');
    return `${indent}${name}(${typed}) {`;
  });

  /*
   * 类构造器：参数必须可选。
   *
   * 原代码里有 `existing || new Bullet()` 这种无参构造（对象池工厂），
   * 但 constructor 声明了 props 形参。原 JS 允许少传（props 为 undefined，
   * constructor 内部 `props || {}` 兜底），TS 不允许 —— 标成 `props?: any`
   * 就能保留原语义。
   */
  out = out.replace(/^(\s{2})constructor\s*\(\s*([A-Za-z_$][\w$]*)\s*:\s*any\s*\)\s*\{/gm,
    (_m, indent, name) => `${indent}constructor(${name}?: any) {`);
  out = out.replace(/^(\s{2})constructor\s*\(\s*([A-Za-z_$][\w$]*)\s*\)\s*\{/gm,
    (_m, indent, name) => `${indent}constructor(${name}?: any) {`);

  // 箭头函数
  out = out.replace(/\((\w+),\s*(\w+)\)\s*=>/g, (m, a, b) => (m.includes(':') ? m : `(${a}: any, ${b}: any) =>`));
  out = out.replace(/\(([A-Za-z_$][\w$]*)\)\s*=>/g, (m, a) => (m.includes(':') ? m : `(${a}: any) =>`));

  // getContext 非空断言
  out = out.replace(/\.getContext\('2d'\)/g, ".getContext('2d')!");

  // 裸 Particle 引用 → 依赖取用点（构造拖尾粒子时用）
  out = out.replace(/\bnew Particle\(\)/g, 'new (__deps().Particle)()');

  // 局部查表对象加索引签名
  out = out.replace(/^(\s*)var (\w+) = \{ (small|normal|big):/gm, '$1var $2: Record<string, any> = { $3:');
  /*
   * 空数组字面量在"先声明、后按需 push、再返回"的模式下无法推断元素类型，
   * TS 报 TS7034/TS7005。显式标 any[] 即可 —— 这些数组装的是 Bullet 实例
   * 或命中记录，精确类型留给后续按方法收窄。
   */
  out = out.replace(/^(\s*)var (\w+) = \[\];/gm, '$1var $2: any[] = [];');

  return out;
}

classBody = narrow(classBody);
patternsBody = narrow(patternsBody);

const header = `/**
 * 子弹与弹道系统。
 *
 * TS 化说明（v3.1.20）：原先在 src/legacy/bullets.js（3595 行）。
 *
 * 迁移方式：**程序化转换，不手写**（见 tools/migrate-bullets.mjs）。
 * 含 \`Bullet\` 类（每帧 update/draw）与 \`BulletPatterns\`（102 个弹道生成
 * 函数）。手写重排等于重写全部弹道行为，参数抄错会让某个武器手感变样且
 * 难以定位。脚本只做类型声明与导出，**方法体未改**。
 *
 * 运行时依赖（game / ParticleSystem / homingTargets / GAME_CONFIG）全部收敛到
 * \`__deps()\` 这一个取用点。这不是偷懒 —— 这些调用正是"深耦合"的部分，
 * 现在抽接口会改动 30 多处调用语义；真正的解法是 ARCHITECTURE-v4 §9 的
 * 换心阶段。收敛到单点后，那次替换只需改一处。
 *
 * 设计约束（不得改变）：
 *   - 子弹走对象池，\`_deactivate()\` 开头有 \`if (!this.active) return\`
 *   - enemyBullet 与 playerBullet 的绘制层不同（见 layer-table）
 *   - 拖尾粒子由 ParticleSystem 产生，不在本模块维护生命周期
 */

/**
 * 运行时依赖的单一取用点。
 *
 * 为什么包一层：这些是 legacy 注入的全局（window.*），TS 的 Window 类型里
 * 没有它们，直接访问会报错。包一层既满足类型检查，也把"全局耦合"集中到
 * 一个可搜索、可替换的点。
 */
function __deps(): {
  game: any;
  particles: any;
  homing: any;
  config: any;
  Particle: any;
} {
  const w = window as unknown as Record<string, any>;
  return {
    game: w.game,
    particles: w.ParticleSystem,
    homing: w.homingTargets,
    config: w.GAME_CONFIG,
    // Bullet 构造拖尾时会直接 new Particle()，同属运行时依赖
    Particle: w.Particle,
  };
}

`;

// ---- Bullet 类的字段声明（从原 constructor 推导，保持默认值一致）----
const bulletFields = `export class Bullet {
  // ---- 基础状态 ----
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  damage = 0;
  speed = 0;
  size = 0;
  color = '#ffffff';
  trailColor = '#88aaff';
  lifetime = 0;
  active = false;
  category = 'playerBullet';
  hitRadius = 0;
  pierceCount = 0;
  homingTarget: any = null;
  homingStrength = 0;
  // T18 seek-field
  _seekVec = { x: 0, y: 0 };
  _retargetTimer = 0;
  drawLayer = 4;
  // 回旋镖
  originX = 0;
  originY = 0;
  range = -1;
  // 其余字段由 setup() 动态写入
  [k: string]: any;
`;

const footer = `

/**
 * 弹道生成器集合（102 个函数）。
 *
 * ⚠️ 刻意标注为 \`Record<string, any>\` 而不是让它推断：
 *   这些方法互相调用（\`this._create()\` / \`this._bulletCtx\`），并会往
 *   \`this\` 上挂临时状态。让 TS 推断会产生 900+ 个 "Property does not exist"
 *   与隐式 any 错误 —— 那些不是真缺陷，而是这套 legacy 代码的固有形态。
 *
 *   本轮目标是"迁移且行为不变"，精确建模留给后续按方法逐个收窄
 *   （届时每个方法可以有自己的入参/返回类型，而对象本身仍是宽松容器）。
 */
export const BulletPatterns: Record<string, any> = {
${patternsBody}
};
`;

const out = header + bulletFields + classBody + '\n}\n' + footer;

if (DRY) {
  console.log(`[dry] 将写出 ${OUT}`);
  console.log(`  Bullet 类体 ${classBody.split('\n').length} 行`);
  console.log(`  BulletPatterns ${patternsBody.split('\n').length} 行`);
  console.log(`  合计 ${out.split('\n').length} 行`);
  process.exit(0);
}

fs.writeFileSync(OUT, out);
console.log(`written ${OUT}`);
console.log(`  合计 ${out.split('\n').length} 行`);
