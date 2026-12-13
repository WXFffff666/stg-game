/**
 * migrate-pool-adapters.mjs — 把 src/legacy/pool-adapters.js 转成 TS
 *
 * 这个模块是**纯桥接层**：把 legacy 的对象池包装成新架构 ObjectPool 的
 * 兼容视图，注册进 poolRegistry 供性能面板读取。没有每帧调用、不产生实体、
 * 不碰 canvas —— 是整批迁移里风险最低的一个。
 *
 * 迁移方式：程序化转换。它只有一个 IIFE（内含若干纯函数与一个工厂），
 * 结构简单到可以只做"去 IIFE + 加类型 + 导出"，逻辑一行不动。
 *
 * 与前面几个模块的关键差异：**它没有求值期副作用**。
 * 唯一的对外行为是 `registerLegacyPoolAdapters()`，由调用方在
 * window.game / window.poolRegistry 就绪后显式调用 —— 这正好符合我们
 * 在 weapons 那轮定下的原则（副作用显式化），所以直接导出函数即可，
 * 不需要 globals 里做特殊时序处理。
 *
 * 用法: node tools/migrate-pool-adapters.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'src/legacy/pool-adapters.js');
const OUT = path.join(root, 'src/engine/pool-adapters.ts');
const DRY = process.argv.includes('--dry');

const src = fs.readFileSync(SRC, 'utf8');

// 取 IIFE 体（从 `(function () {` 到文件末的 `})();`）
const iifeStart = src.indexOf('(function () {');
if (iifeStart < 0) { console.error('找不到 IIFE'); process.exit(1); }
const bodyStart = src.indexOf('{', iifeStart);
let depth = 0;
let bodyEnd = bodyStart;
for (let i = bodyStart; i < src.length; i++) {
  if (src[i] === '{') depth++;
  else if (src[i] === '}') { depth--; if (depth === 0) { bodyEnd = i; break; } }
}
let body = src.slice(bodyStart + 1, bodyEnd).trimEnd();

// 去掉 'use strict'
body = body.replace(/^\s*'use strict';\s*/m, '');

// ------------------------------------------------------------------
//  类型收窄
// ------------------------------------------------------------------
function narrow(text) {
  let out = text;

  /*
   * 全局依赖收敛。顺序：具体模式在通用 window.\w+ 之前
   * （items 那轮把顺序写反过，产出 window.(__deps().config) 这种非法语法）。
   */
  out = out.replace(/window\.GAME_CONFIG/g, '(__deps().config)');
  out = out.replace(/window\.ParticleSystem/g, '(__deps().particles)');
  out = out.replace(/window\.poolRegistry/g, '(__deps().poolRegistry)');
  out = out.replace(/window\.game/g, '(__deps().game)');
  out = out.replace(/\bGAME_CONFIG\b/g, '(__deps().config)');
  // 其余 window.X 按 any 取
  out = out.replace(/\bwindow\.([A-Za-z_$][\w$]*)/g, (m, name) => {
    if (name === 'performance' || name === 'setTimeout' || name === 'clearTimeout') return m;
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

  // getter/setter 也要补返回/参数类型（TS 里 get name() 需要推断，这里显式 any）
  out = out.replace(/^(\s{2})get ([A-Za-z_$][\w$]*)\(\)\s*\{/gm, '$1get $2(): any {');

  // 箭头函数
  out = out.replace(/\((\w+),\s*(\w+)\)\s*=>/g, (m, a, b) => (m.includes(':') ? m : `(${a}: any, ${b}: any) =>`));
  out = out.replace(/\(([A-Za-z_$][\w$]*)\)\s*=>/g, (m, a) => (m.includes(':') ? m : `(${a}: any) =>`));

  // 局部变量声明上的类型标注（var x = [] 之类）
  out = out.replace(/^(\s*)var (\w+) = \[\];/gm, '$1var $2: any[] = [];');

  return out;
}

body = narrow(body);

/*
 * 把 `window.registerLegacyPoolAdapters = function () {...}` 改成
 * `export function registerLegacyPoolAdapters() {...}`。
 *
 * 注意要从**原始 src** 重新取体（而不是复用上面 narrow 过的 body）——
 * 因为 narrow 已经把 window.X 改写成 ((window as any).X) 了，
 * 那时再匹配 `window.registerLegacyPoolAdapters =` 会失配。
 * 正确顺序是：先做导出改写，再 narrow。
 */
body = src.slice(bodyStart + 1, bodyEnd).trimEnd()
  .replace(/^\s*'use strict';\s*/m, '')
  .replace(
    /window\.registerLegacyPoolAdapters\s*=\s*function\s*\(([^)]*)\)\s*\{/,
    'export function registerLegacyPoolAdapters($1): boolean {',
  );

body = narrow(body);

// 收尾：IIFE 末尾的 `};` 属于函数表达式赋值，改成函数声明后要变成 `}`
body = body.replace(/\n\s*\};\s*$/, '\n}');

const header = `/**
 * 新架构池注册表的 legacy 桥接。
 *
 * TS 化说明（v3.1.25）：原先在 src/legacy/pool-adapters.js（153 行）。
 *
 * 职责：把 legacy 的对象池（bulletPool / particlePool / enemyPool /
 * itemPool / damageNumberPool）包装成新架构 ObjectPool 的兼容视图，
 * 注册进 poolRegistry，使性能面板能读到真实数据。
 *
 * 数值口径与旧回退分支完全一致（不造假）：
 *   idle     = 池内空闲对象数（game.<pool>.length）
 *   active   = 对应分类的活跃实体数（子弹 = 玩家弹 + 敌方弹）
 *   capacity = GAME_CONFIG.BALANCE.POOL_* 上限（移动端取 *_MOBILE 档）
 *
 * 池数组在 _initPools 前是普通数组、之后被替换为 legacy ObjectPool 实例，
 * 因此视图始终**动态读取** game.<pool>，不在注册时做快照。
 *
 * ⚠️ 本模块**没有求值期副作用** —— 唯一的对外行为是
 * registerLegacyPoolAdapters()，由调用方在 window.game / window.poolRegistry
 * 就绪后显式调用。这符合 weapons 那轮定下的原则（副作用显式化），
 * 所以不需要在 globals.ts 里做特殊时序处理。
 */

/**
 * 运行时依赖的单一取用点。
 *
 * 这些是 legacy 注入的全局（window.*），TS 的 Window 类型里没有它们。
 * 包一层既满足类型检查，也把"全局耦合"集中到可搜索、可替换的点。
 */
function __deps(): {
  config: any;
  particles: any;
  poolRegistry: any;
  game: any;
} {
  const w = window as unknown as Record<string, any>;
  return {
    config: w.GAME_CONFIG,
    particles: w.ParticleSystem,
    poolRegistry: w.poolRegistry,
    game: w.game,
  };
}

`;

const out = header + body.trimEnd() + '\n';

if (DRY) {
  console.log(`[dry] 将写出 ${OUT}`);
  console.log(`  合计 ${out.split('\n').length} 行`);
  process.exit(0);
}

fs.writeFileSync(OUT, out);
console.log(`written ${OUT}`);
console.log(`  合计 ${out.split('\n').length} 行`);
