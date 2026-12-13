/**
 * migrate-player.mjs — 把 src/legacy/player.js 转成 TS
 *
 * 与 audio / particles / bullets / weapons / items 同一策略：
 * **程序化转换，不手写**。
 *
 * player.js 结构（2161 行）：
 *   ShipDesigns   1540 行 —— 飞船美术数据表（逐笔绘制指令）
 *   class Player   747 行 —— 玩家实体（移动/受击/技能触发/每帧 update+draw）
 *
 * ShipDesigns 是纯数据（但含大量坐标数组），手抄必错且难以验证；
 * Player 方法体涉及移动手感、无敌帧、受伤结算，改写风险高。
 * 脚本只做类型声明与导出，**数据与方法体都不动**。
 *
 * 运行时依赖只有 14 处，收敛到 __deps()。
 *
 * 用法: node tools/migrate-player.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'src/legacy/player.js');
const OUT = path.join(root, 'src/engine/player.ts');
const DRY = process.argv.includes('--dry');

const src = fs.readFileSync(SRC, 'utf8');

const designsStart = src.indexOf('var ShipDesigns = {');
const classStart = src.indexOf('class Player {');
const exportStart = src.indexOf('window.Player = Player;');
if (designsStart < 0 || classStart < 0 || exportStart < 0) {
  console.error('无法定位 ShipDesigns / Player / 导出');
  process.exit(1);
}

/** 平衡大括号。 */
function balancedEnd(text, from) {
  let i = text.indexOf('{', from);
  let depth = 0;
  for (; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') { depth--; if (depth === 0) return i + 1; }
  }
  return -1;
}

// ---- ShipDesigns（纯数据，原样保留）----
const designsEnd = balancedEnd(src, designsStart);
if (designsEnd < 0) { console.error('ShipDesigns 括号不配平'); process.exit(1); }
let designsBody = src.slice(designsStart, designsEnd)
  .replace(/^var ShipDesigns = \{/, '')
  .replace(/\}\s*$/, '')
  .trimEnd();

// ---- Player 类 ----
const classEnd = balancedEnd(src, classStart);
if (classEnd < 0) { console.error('Player 类括号不配平'); process.exit(1); }
let classBody = src.slice(classStart, classEnd)
  .replace(/^class Player \{/, '')
  .replace(/\}\s*$/, '')
  .trimEnd();

// ------------------------------------------------------------------
//  类型收窄
// ------------------------------------------------------------------
function narrow(text, opts = {}) {
  let out = text;

  /*
   * 全局依赖收敛。
   *
   * ⚠️ 顺序：具体模式必须在通用 `window.\w+` 之前。
   * （items 那轮把顺序写反，产出过 `window.(__deps().config)` 这种非法语法）
   */
  out = out.replace(/window\.GAME_CONFIG/g, '(__deps().config)');
  out = out.replace(/window\.__layerBinding/g, '(__deps().layerBinding)');
  out = out.replace(/window\.ParticleSystem/g, '(__deps().particles)');
  out = out.replace(/window\.player/g, '(__deps().player)');
  out = out.replace(/window\.game/g, '(__deps().game)');
  out = out.replace(/window\.DEBUG/g, '(__deps().debug)');
  out = out.replace(/\bGAME_CONFIG\b/g, '(__deps().config)');
  // 其余 window.X 按 any 取
  out = out.replace(/\bwindow\.([A-Za-z_$][\w$]*)/g, (m, name) => {
    if (name === 'performance' || name === 'setTimeout' || name === 'clearTimeout'
        || name === 'requestAnimationFrame' || name === 'innerWidth' || name === 'innerHeight'
        || name === 'addEventListener' || name === 'removeEventListener'
        || name === 'devicePixelRatio' || name === 'AudioContext') return m;
    return `((window as any).${name})`;
  });

  // 裸全局标识符（原文件靠 legacy 共享全局作用域，ES 模块里不存在）
  out = out.replace(/(?<![.\w$])game(?=\s*[.\[;,)\]])/g, '(__deps().game)');
  out = out.replace(/(?<![.\w$])game(?=\s*(?:\|\||&&|\?|\s*\)))/g, '(__deps().game)');
  out = out.replace(/(?<![.\w$])ParticleSystem(?=\s*[.\[;,)\]])/g, '(__deps().particles)');

  // function 形参补 any（含匿名）
  out = out.replace(/(\bfunction\s*[\w$]*\s*)\(([^)]*)\)/g, (m, head, args) => {
    if (args.includes(':')) return m;
    const typed = args.split(',').map((a) => a.trim()).filter(Boolean).map((a) => `${a}: any`).join(', ');
    return `${head}(${typed})`;
  });

  // 对象/类方法补 any（2 空格缩进）
  out = out.replace(/^(\s{2})([A-Za-z_$][\w$]*)\(([^)]*)\)\s*\{/gm, (m, indent, name, args) => {
    if (args.includes(':')) return m;
    const typed = args.split(',').map((a) => a.trim()).filter(Boolean).map((a) => `${a}: any`).join(', ');
    return `${indent}${name}(${typed}) {`;
  });

  // 箭头函数
  out = out.replace(/\((\w+),\s*(\w+)\)\s*=>/g, (m, a, b) => (m.includes(':') ? m : `(${a}: any, ${b}: any) =>`));
  out = out.replace(/\(([A-Za-z_$][\w$]*)\)\s*=>/g, (m, a) => (m.includes(':') ? m : `(${a}: any) =>`));

  // getContext 非空断言
  out = out.replace(/\.getContext\('2d'\)/g, ".getContext('2d')!");

  if (opts.arrays !== false) {
    out = out.replace(/^(\s*)(var|let|const) (\w+) = \[\];/gm, '$1$2 $3: any[] = [];');
    out = out.replace(/^(\s*)(var|const) (\w+) = \{ (small|normal|big):/gm, '$1var $3: Record<string, any> = { $4:');
  }

  return out;
}

designsBody = narrow(designsBody);
classBody = narrow(classBody);

// Player 类字段在 constructor 里动态赋值 → 索引签名放行
const CLASS_OPEN = `export class Player {
  /*
   * 字段在 constructor 里动态赋值（x / y / vx / vy / stats / weapons /
   * invincible / _modifiers …）。TS 要求先声明，逐个补会漏，且与 legacy
   * 的"随手挂字段"风格冲突。用索引签名一次性放行 —— 精确建模留给后续
   * 按功能收窄；本轮判据是"行为不变"。
   */
  [k: string]: any;
`;

const header = `/**
 * 玩家实体与飞船美术数据。
 *
 * TS 化说明（v3.1.23）：原先在 src/legacy/player.js（2161 行）。
 *
 * 迁移方式：**程序化转换，不手写**（见 tools/migrate-player.mjs）。
 *
 *   ShipDesigns  1540 行 —— 飞船美术数据表（逐笔绘制指令与坐标数组）
 *   Player        747 行 —— 玩家实体（移动 / 受击 / 无敌帧 / 每帧 update+draw）
 *
 * 两者都不可手抄：美术数据里一个坐标错了外观就变形且难以定位，
 * Player 方法体涉及移动手感与受伤结算，改写风险高。
 * 脚本只做类型声明与导出，**数据与方法体都没动**。
 *
 * 运行时依赖（config / layerBinding / particles / game / player / DEBUG）
 * 全部收敛到 __deps() 这一个取用点，便于换心阶段统一替换。
 */

/**
 * 运行时依赖的单一取用点。
 *
 * 收敛而非内联：这些是 legacy 注入的全局（window.*），TS 的 Window 类型里
 * 没有它们。包一层既满足类型检查，也把"全局耦合"集中到可搜索、可替换的点。
 */
function __deps(): {
  config: any;
  layerBinding: any;
  particles: any;
  game: any;
  player: any;
  debug: any;
} {
  const w = window as unknown as Record<string, any>;
  return {
    config: w.GAME_CONFIG,
    layerBinding: w.__layerBinding,
    particles: w.ParticleSystem,
    game: w.game,
    player: w.player,
    debug: w.DEBUG,
  };
}

/**
 * 飞船外观设计表（逐笔绘制指令）。
 *
 * 刻意标 Record<string, any>：每个设计是不同形状的数据结构
 * （有的带 wings 数组、有的带 cockpit 对象），精确建模会产生大量
 * 联合作与可选字段，而消费方（Player.draw）本就是按字段存在性分支。
 */
export const ShipDesigns: Record<string, any> = {
${designsBody}
};

`;

const footer = `
`;

const out = header + CLASS_OPEN + classBody + '\n}\n' + footer;

if (DRY) {
  console.log(`[dry] 将写出 ${OUT}`);
  console.log(`  ShipDesigns ${designsBody.split('\n').length} 行`);
  console.log(`  Player ${classBody.split('\n').length} 行`);
  console.log(`  合计 ${out.split('\n').length} 行`);
  process.exit(0);
}

fs.writeFileSync(OUT, out);
console.log(`written ${OUT}`);
console.log(`  合计 ${out.split('\n').length} 行`);
