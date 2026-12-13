/**
 * migrate-secondary-factions.mjs — 把 src/legacy/secondary-factions.js 转成 TS
 *
 * 341 行，结构：一组模块常量 + 9 个工具函数 + 1 个构造器
 * SecondaryFactionSystem（闭包内状态机），最后导出为单例。
 *
 * 程序化转换（与前面几个模块同一策略）：只加类型声明与导出，逻辑不动。
 *
 * 与 pool-adapters 的差异：它**有求值期副作用**（IIFE 末尾
 * `window.SecondaryFactionSystem = _instance`），但副作用只是"挂一个对象"，
 * 不读写 GAME_CONFIG。所以可以安全地静态 import，只要 globals 里把
 * 导出的单例挂回 window 即可。
 *
 * 依赖（GAME_CONFIG / game / FACTION_SYSTEM / 金币访问器 / _selectedFaction）
 * 全部收敛到 __deps()。
 *
 * 用法: node tools/migrate-secondary-factions.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'src/legacy/secondary-factions.js');
const OUT = path.join(root, 'src/engine/secondary-factions.ts');
const DRY = process.argv.includes('--dry');

const src = fs.readFileSync(SRC, 'utf8');

// 取 IIFE 体
const iifeStart = src.indexOf('(function () {');
if (iifeStart < 0) { console.error('找不到 IIFE'); process.exit(1); }
const bodyStart = src.indexOf('{', iifeStart);
let depth = 0;
let bodyEnd = bodyStart;
for (let i = bodyStart; i < src.length; i++) {
  if (src[i] === '{') depth++;
  else if (src[i] === '}') { depth--; if (depth === 0) { bodyEnd = i; break; } }
}
let body = src.slice(bodyStart + 1, bodyEnd);

// 去掉 'use strict'
body = body.replace(/^\s*'use strict';\s*/m, '');

/*
 * 导出改写：`window.SecondaryFactionSystem = _instance;` → 去掉这行，
 * 改为在**IIFE 外**追加 `export const SecondaryFactionSystem = _instance;`
 *
 * 为什么不能在 IIFE 内写 export：`export` 只能出现在模块顶层，
 * 放进 IIFE 体内是语法错误（本轮生成物里出现过，位置在第 381 行）。
 */
body = body.replace(
  /\n\s*window\.SecondaryFactionSystem\s*=\s*_instance;\s*/,
  '\n',
);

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
  out = out.replace(/window\.FACTION_SYSTEM/g, '(__deps().factionSystem)');
  out = out.replace(/window\.game/g, '(__deps().game)');
  out = out.replace(/window\._selectedFaction/g, '(__deps().selectedFaction)');
  out = out.replace(/window\._getInRunGold/g, '(__deps().getInRunGold)');
  out = out.replace(/window\._addInRunGold/g, '(__deps().addInRunGold)');
  out = out.replace(/window\.addInRunGold/g, '(__deps().addInRunGold)');
  out = out.replace(/window\._spendInRunGold/g, '(__deps().spendInRunGold)');
  out = out.replace(/window\.playerEntity/g, '(__deps().playerEntity)');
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

  // 对象/原型方法补 any（2 空格缩进）
  out = out.replace(/^(\s{2})([A-Za-z_$][\w$]*)\(([^)]*)\)\s*\{/gm, (m, indent, name, args) => {
    if (args.includes(':')) return m;
    const typed = args.split(',').map((a) => a.trim()).filter(Boolean).map((a) => `${a}: any`).join(', ');
    return `${indent}${name}(${typed}) {`;
  });

  // 箭头函数
  out = out.replace(/\((\w+),\s*(\w+)\)\s*=>/g, (m, a, b) => (m.includes(':') ? m : `(${a}: any, ${b}: any) =>`));
  out = out.replace(/\(([A-Za-z_$][\w$]*)\)\s*=>/g, (m, a) => (m.includes(':') ? m : `(${a}: any) =>`));

  // 空数组显式标注
  out = out.replace(/^(\s*)var (\w+) = \[\];/gm, '$1var $2: any[] = [];');
  // 查表对象加索引签名
  out = out.replace(/^(\s*)var (MULTIPLIER_STATS) = \{/gm, '$1var $2: Record<string, any> = {');

  return out;
}

/*
 * 构造器处理：只需让它"可 new"，**不改名**。
 *
 * 命名冲突换个方向解决：内部构造器保留原名 SecondaryFactionSystem，
 * 导出的单例改名 SecondaryFactionSystemInstance（对外仍通过
 * window.SecondaryFactionSystem 访问，legacy 调用方无感）。
 *
 * `function F(this: any)` 在 TS 里是普通函数，`new F()` 会报
 * "lacks a construct signature"，所以用 `const F: any = function (this: any)`。
 *
 * ⚠️ 必须在 narrow **之前**执行 —— narrow 会把 `()` 补成 `(this: any)`，
 * 之后再用要求 `()` 的正则就匹配不到了（本轮踩过：生成物里构造器仍是
 * function 声明，new 处报 TS7009）。
 */
body = body.replace(
  /^(\s{2})function SecondaryFactionSystem\(\)\s*\{/m,
  '$1const SecondaryFactionSystem: any = function (this: any) {',
);

body = narrow(body);


const header = `/**
 * 附加流派系统（本局可叠加最多 3 个副流派）。
 *
 * TS 化说明（v3.1.26）：原先在 src/legacy/secondary-factions.js（341 行）。
 *
 * 迁移方式：**程序化转换，不手写**（见 tools/migrate-secondary-factions.mjs）。
 * 含模块常量（数量上限 / 被动衰减 / 解锁代价与阈值）+ 9 个工具函数 +
 * 1 个构造器 SecondaryFactionSystem，逻辑一行未改。
 *
 * 设计要点（原实现如此，迁移不改）：
 *   · 副流派被动按 PASSIVE_SCALE(0.5) 衰减 —— 只获得一半数值
 *   · 解锁有**双路径**：金币（20000/40000/80000）或 Boss 击杀数（3/6/9）
 *   · 乘数型字段（attack/attackSpeed/critMult/bulletSize/spreadMult）
 *     要转成 multiply 增量 ((v-1)*scale)，不能直接当 add
 *
 * 运行时依赖（config / game / factionSystem / 金币访问器 / 选中的主流派）
 * 全部收敛到 __deps()。
 */

/**
 * 运行时依赖的单一取用点。
 *
 * 这些是 legacy 注入的全局（window.*），TS 的 Window 类型里没有它们。
 * 包一层既满足类型检查，也把"全局耦合"集中到可搜索、可替换的点。
 *
 * 注意金币访问器有多个别名（addInRunGold / _addInRunGold），
 * 它们在 main.js 里是闭包内函数，需要被显式暴露到 window —— 这里按
 * 优先级取第一个可用的，取不到时下游会走"金币路径失败、Boss 路径不受影响"。
 */
function __deps(): {
  config: any;
  game: any;
  factionSystem: any;
  selectedFaction: any;
  playerEntity: any;
  getInRunGold: any;
  addInRunGold: any;
  spendInRunGold: any;
} {
  const w = window as unknown as Record<string, any>;
  return {
    config: w.GAME_CONFIG,
    game: w.game,
    factionSystem: w.FACTION_SYSTEM,
    selectedFaction: w._selectedFaction,
    playerEntity: w.playerEntity,
    getInRunGold: w._getInRunGold,
    addInRunGold: w.addInRunGold || w._addInRunGold,
    spendInRunGold: w._spendInRunGold,
  };
}

`;

const out = header + body.trimEnd() + `

/**
 * 附加流派系统单例。
 *
 * 命名说明：内部构造器保留原名 SecondaryFactionSystem（它用 prototype 挂方法，
 * 改名要连带改三处，容易互相踩），**导出的单例**用 SecondaryFactionSystemInstance
 * 避开同名冲突。对外仍通过 window.SecondaryFactionSystem 访问（globals.ts 挂载），
 * legacy 调用方无感。
 *
 * 原实现在 IIFE 末尾做 \`window.SecondaryFactionSystem = _instance\`，
 * 迁移后改为模块级导出 —— 因为 \`export\` 只能出现在模块顶层。
 */
export const SecondaryFactionSystemInstance = _instance;
`;

if (DRY) {
  console.log(`[dry] 将写出 ${OUT}`);
  console.log(`  合计 ${out.split('\n').length} 行`);
  process.exit(0);
}

fs.writeFileSync(OUT, out);
console.log(`written ${OUT}`);
console.log(`  合计 ${out.split('\n').length} 行`);
