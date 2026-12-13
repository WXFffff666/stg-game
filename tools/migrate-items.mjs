/**
 * migrate-items.mjs — 把 src/legacy/items.js 转成 TS
 *
 * 与 audio / particles / bullets / weapons 同一策略：**程序化转换，不手写**。
 *
 * items.js 结构（6 个函数构造器 + 4 个绘制函数 + 池）：
 *   _drawCross / _drawStar / _drawDiamond / _drawCircle  图形绘制
 *   _SHAPE_DRAWERS                                      形状分派表
 *   BuffManager(player)         增益管理
 *   Item(x, y, config)          掉落物实体
 *   ItemSpawner()               掉落生成
 *   ActiveItemManager()         主动道具
 *   _WingmanDrone(player, ms)   僚机
 *   _getItemFromPool / createItem  对象池
 *
 * 它们全是 `var X = function (...)` 形态（不是 class），且用
 * `X.prototype = {...}` 挂方法。TS 对函数构造器要求可构造签名，
 * 所以统一标 `const X: any = function (...)`（保留原型链结构，不改写 class）。
 *
 * 运行时依赖（game / ParticleSystem / skillManager / __layerBinding /
 * GAME_CONFIG / createItem / 其它构造器）收敛到 `__deps()`。
 *
 * 用法: node tools/migrate-items.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'src/legacy/items.js');
const OUT = path.join(root, 'src/engine/items.ts');
const DRY = process.argv.includes('--dry');

const src = fs.readFileSync(SRC, 'utf8');

// 主体：从第一个绘制函数开始，到 window.* 导出之前
const bodyStart = src.indexOf('function _drawCross(');
const exportStart = src.indexOf('window.createItem = function');
const exportEnd = src.indexOf('window.ItemSpawner = ItemSpawner;');
if (bodyStart < 0 || exportStart < 0) {
  console.error('无法定位主体或导出段');
  process.exit(1);
}

/*
 * 主体到 window.BuffManager 赋值之前（那之后是导出）。
 *
 * 注意 createItem 的写法是 `window.createItem = function (x, y, cfg) {...}`，
 * 迁移时改成 `export function createItem(...)` —— 这是唯一需要改结构的地方
 * （其余 `window.X = X` 都由 globals.ts 统一挂载）。
 */
const mainEnd = src.indexOf('window.BuffManager = BuffManager;');
const body = src.slice(bodyStart, mainEnd).trimEnd();

// 把 `window.createItem = function(...)` 改成 `export function createItem(...)`
const fullBody = body
  .replace(/window\.createItem = function\s*\(([^)]*)\)\s*\{/, (_m, args) => {
    const typed = args.split(',').map((a) => a.trim()).filter(Boolean).map((a) => `${a}: any`).join(', ');
    return `export function createItem(${typed}) {`;
  })
  .trimEnd();

// ------------------------------------------------------------------
//  类型收窄
// ------------------------------------------------------------------
function narrow(text) {
  let out = text;

  // 全局依赖收敛
  //
  // ⚠️ 顺序敏感：`window.GAME_CONFIG` 必须在通用 `window.\w+` 替换**之前**处理，
  // 否则会先被改写成 `window.X`（X 变成 any 取用），再被 GAME_CONFIG 规则
  // 二次处理，产出一堆 `window.(__deps().config)` 这种非法语法。
  // 本轮就是这么踩的（TS1003: Identifier expected）。
  out = out.replace(/window\.GAME_CONFIG/g, '(__deps().config)');
  out = out.replace(/window\.__layerBinding/g, '(__deps().layerBinding)');
  out = out.replace(/window\.createItem/g, '(__deps().createItem)');
  out = out.replace(/window\.BuffManager/g, 'BuffManager');
  out = out.replace(/window\.ActiveItemManager/g, 'ActiveItemManager');
  out = out.replace(/window\.game/g, '(__deps().game)');
  out = out.replace(/window\.ParticleSystem/g, '(__deps().particles)');
  out = out.replace(/window\.skillManager/g, '(__deps().skillManager)');
  out = out.replace(/\bGAME_CONFIG\b/g, '(__deps().config)');
  // 其余 window.X 按 any 取
  out = out.replace(/\bwindow\.([A-Za-z_$][\w$]*)/g, (m, name) => {
    if (name === 'performance' || name === 'setTimeout' || name === 'clearTimeout'
        || name === 'requestAnimationFrame' || name === 'innerWidth' || name === 'innerHeight') return m;
    return `((window as any).${name})`;
  });

  // function 形参补 any（含匿名）
  out = out.replace(/(\bfunction\s*[\w$]*\s*)\(([^)]*)\)/g, (m, head, args) => {
    if (args.includes(':')) return m;
    const typed = args.split(',').map((a) => a.trim()).filter(Boolean).map((a) => `${a}: any`).join(', ');
    return `${head}(${typed})`;
  });

  // 对象方法补 any
  out = out.replace(/^(\s{2})([A-Za-z_$][\w$]*)\(([^)]*)\)\s*\{/gm, (m, indent, name, args) => {
    if (args.includes(':')) return m;
    const typed = args.split(',').map((a) => a.trim()).filter(Boolean).map((a) => `${a}: any`).join(', ');
    return `${indent}${name}(${typed}) {`;
  });

  // 箭头函数
  out = out.replace(/\((\w+),\s*(\w+)\)\s*=>/g, (m, a, b) => (m.includes(':') ? m : `(${a}: any, ${b}: any) =>`));
  out = out.replace(/\(([A-Za-z_$][\w$]*)\)\s*=>/g, (m, a) => (m.includes(':') ? m : `(${a}: any) =>`));

  // 空数组显式标注
  out = out.replace(/^(\s*)(var|let|const) (\w+) = \[\];/gm, '$1$2 $3: any[] = [];');
  // 局部查表对象
  out = out.replace(/^(\s*)(var|const) (\w+) = \{ (small|normal|big):/gm, '$1var $3: Record<string, any> = { $4:');

  return out;
}

let narrowed = narrow(fullBody);

/*
 * 函数构造器需要两处处理：
 *   1 函数体里的 `this.xxx` —— 加 `this: any` 形参
 *   2 `new X()` 需要可构造签名 —— 声明改成 `const X: any = function (...)`
 */
const CTORS = ['BuffManager', 'Item', 'ItemSpawner', 'ActiveItemManager', '_WingmanDrone'];
for (const name of CTORS) {
  narrowed = narrowed.replace(
    new RegExp(`^var ${name} = function\\s*\\(([^)]*)\\)\\s*\\{`, 'm'),
    (_m, args) => {
      const typed = args.split(',').map((a) => a.trim()).filter(Boolean)
        .map((a) => `${a.split(':')[0].trim()}: any`).join(', ');
      const withThis = typed ? `this: any, ${typed}` : 'this: any';
      return `export const ${name}: any = function (${withThis}) {`;
    },
  );
}

// _SHAPE_DRAWERS 是查表对象，用 any 索引
narrowed = narrowed.replace(/^var _SHAPE_DRAWERS = \{/m, 'const _SHAPE_DRAWERS: Record<string, any> = {');

const header = `/**
 * 掉落物、增益、主动道具与僚机。
 *
 * TS 化说明（v3.1.22）：原先在 src/legacy/items.js（1110 行）。
 *
 * 迁移方式：**程序化转换，不手写**（见 tools/migrate-items.mjs）。
 * 含 6 个函数构造器（BuffManager / Item / ItemSpawner / ActiveItemManager /
 * _WingmanDrone）+ 4 个图形绘制函数 + 对象池。手写重排会改动手感与观感，
 * 脚本只做类型声明与导出，**方法体未改**。
 *
 * ⚠️ 这些是**函数构造器**（\`var X = function() { this.y = ... }\`），
 * 用 \`X.prototype = { ... }\` 挂方法，不是 class。TS 对它们要求可构造签名，
 * 所以统一标 \`const X: any = function (this: any, ...)\`。
 * 不改写成 class 是刻意的 —— 那会改变原型链结构，而外部按属性访问它们。
 *
 * 运行时依赖收敛到 __deps()（game / ParticleSystem / skillManager /
 * __layerBinding / GAME_CONFIG / createItem），便于换心阶段统一替换。
 */

/**
 * 运行时依赖的单一取用点。
 *
 * 收敛而非内联的理由：这些是 legacy 注入的全局（window.*），TS 的 Window
 * 类型里没有它们。包一层既满足类型检查，也把"全局耦合"集中到一个可搜索、
 * 可替换的点。
 */
function __deps(): {
  game: any;
  particles: any;
  skillManager: any;
  layerBinding: any;
  createItem: any;
  config: any;
} {
  const w = window as unknown as Record<string, any>;
  return {
    game: w.game,
    particles: w.ParticleSystem,
    skillManager: w.skillManager,
    layerBinding: w.__layerBinding,
    createItem: w.createItem,
    config: w.GAME_CONFIG,
  };
}

`;

const footer = `

/** 池化工厂：供外部按需直接调用（legacy 走 window.createItem）。 */
export { _getItemFromPool };
`;

const out = header + narrowed + footer;

if (DRY) {
  console.log(`[dry] 将写出 ${OUT}`);
  console.log(`  主体 ${narrowed.split('\n').length} 行`);
  console.log(`  合计 ${out.split('\n').length} 行`);
  process.exit(0);
}

fs.writeFileSync(OUT, out);
console.log(`written ${OUT}`);
console.log(`  合计 ${out.split('\n').length} 行`);
