/**
 * migrate-weapons.mjs — 把 src/legacy/weapons.js 转成 TS
 *
 * 与 audio / particles / bullets 同一策略：**程序化转换，不手写**。
 *
 * weapons.js 结构：
 *   · registerFusedWeapons IIFE  —— **模块求值期**往 GAME_CONFIG.WEAPONS 写融合武器
 *   · repairWeaponConfigDrift IIFE —— 修正历史上被写坏的武器属性
 *   · resolvePlayerBulletSpeed()  —— 纯函数
 *   · WeaponManager 类（约 1249 行）—— 主逻辑
 *   · OrbitalDrone / ArcParticle  —— 两个构造函数（+ ArcParticle 对象池）
 *
 * ⚠️ 关键约束：两个 IIFE 必须在**模块求值期**执行，且顺序不能变
 *   （先注册融合武器，再修复漂移 —— 后者要处理前者可能引入的字段）。
 *   它们的副作用直接改 GAME_CONFIG，而 GAME_CONFIG 现在来自 globals 注入，
 *   所以本模块必须晚于 globals 求值（runtime.ts 的 import 顺序已保证）。
 *
 * 用法: node tools/migrate-weapons.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'src/legacy/weapons.js');
const OUT = path.join(root, 'src/engine/weapons.ts');
const DRY = process.argv.includes('--dry');

const src = fs.readFileSync(SRC, 'utf8');

// 各段起点
const fusedStart = src.indexOf('(function registerFusedWeapons()');
const repairStart = src.indexOf('(function repairWeaponConfigDrift()');
const speedStart = src.indexOf('function resolvePlayerBulletSpeed(');
const wmStart = src.indexOf('class WeaponManager {');
const droneStart = src.indexOf('function OrbitalDrone(');
const poolStart = src.indexOf('var _arcParticlePool = [];');
const windowStart = src.indexOf('window.WeaponManager = WeaponManager;');

for (const [name, v] of [
  ['registerFusedWeapons', fusedStart], ['repairWeaponConfigDrift', repairStart],
  ['resolvePlayerBulletSpeed', speedStart], ['WeaponManager', wmStart],
  ['OrbitalDrone', droneStart], ['_arcParticlePool', poolStart],
]) {
  if (v < 0) { console.error(`无法定位 ${name}`); process.exit(1); }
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

const fusedEnd = src.indexOf('})();', fusedStart) + 5;
const repairEnd = src.indexOf('})();', repairStart) + 5;
const speedEnd = balancedEnd(src, speedStart);

// ---- 各段原文 ----
const fusedBody = src.slice(fusedStart, fusedEnd);
const repairBody = src.slice(repairStart, repairEnd);
const speedBody = src.slice(speedStart, speedEnd);

/*
 * WeaponManager 类：用**平衡大括号**精确定位类的结束位置。
 *
 * 不能简单地按 droneStart 切 —— 那会把 OrbitalDrone 前面的注释块
 * （轨道无人机实体分隔符与文档注释）也包含进来，于是模板里 append 的
 * 闭合括号与注释之间出现孤立大括号（语法错误）。
 */
const wmClassEnd = balancedEnd(src, wmStart);
if (wmClassEnd < 0) { console.error('WeaponManager 类括号不配平'); process.exit(1); }
let wmBody = src.slice(wmStart, wmClassEnd)
  .replace(/^class WeaponManager \{/, '')
  .replace(/\}\s*$/, '')
  .trimEnd();

// OrbitalDrone 段：从函数定义开始（跳过前面的注释块）
const tailBody = src.slice(droneStart, windowStart).trimEnd();

// ------------------------------------------------------------------
//  类型收窄
// ------------------------------------------------------------------
function narrow(text) {
  let out = text;

  // 全局依赖收敛到 __deps()
  out = out.replace(/window\.game/g, '(__deps().game)');
  out = out.replace(/window\.BulletPatterns/g, '(__deps().bulletPatterns)');
  out = out.replace(/window\.ParticleSystem/g, '(__deps().particles)');
  out = out.replace(/window\.FACTION_BULLET_MODS/g, '(__deps().factionMods)');
  out = out.replace(/window\.frenzy/g, '(__deps().frenzy)');
  out = out.replace(/window\._skillManagerRef/g, '(__deps().skillManager)');
  out = out.replace(/window\.__layerBinding/g, '(__deps().layerBinding)');
  out = out.replace(/window\.tryExpandWeaponSlots/g, '(__deps().tryExpandWeaponSlots)');
  out = out.replace(/window\.getWeaponSlotCap/g, '(__deps().getWeaponSlotCap)');
  out = out.replace(/window\.homingTargets/g, '(__deps().homing)');
  out = out.replace(/window\.OrbitalDrone/g, 'OrbitalDrone');
  out = out.replace(/window\.ArcParticle/g, 'ArcParticle');
  out = out.replace(/window\.performance/g, 'window.performance');
  /*
   * 剩余的裸 window.X（TS 的 Window 类型里没有）统一按 any 取。
   * 这一步放在最后，避免把前面已经替换成 __deps() 的再套一层。
   */
  out = out.replace(/\bwindow\.([A-Za-z_$][\w$]*)/g, (m, name) => {
    if (name === 'performance' || name === 'setTimeout' || name === 'clearTimeout'
        || name === 'requestAnimationFrame' || name === 'innerWidth' || name === 'innerHeight'
        || name === 'addEventListener' || name === 'removeEventListener') return m;
    return `((window as any).${name})`;
  });
  // GAME_CONFIG 单独处理：它可能出现 __deps().config 已经嵌套的情况
  out = out.replace(/\bGAME_CONFIG\b/g, '(__deps().config)');

  // 匿名/具名 function 形参补 any
  out = out.replace(/(\bfunction\s*[\w$]*\s*)\(([^)]*)\)/g, (m, head, args) => {
    if (args.includes(':')) return m;
    const typed = args.split(',').map((a) => a.trim()).filter(Boolean).map((a) => `${a}: any`).join(', ');
    return `${head}(${typed})`;
  });

  // 对象方法 / 类方法补 any（2 空格缩进）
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
  out = out.replace(/^(\s*)const (\w+) = \[\];/gm, '$1const $2: any[] = [];');

  // 局部查表对象
  out = out.replace(/^(\s*)(?:var|const) (\w+) = \{ (small|normal|big):/gm, '$1var $2: Record<string, any> = { $3:');

  /*
   * 裸 `game` 标识符。
   *
   * OrbitalDrone / ArcParticle 里直接用了 `game.addEntity(...)` —— 原文件
   * 顶部有 `var game = window.game` 之类的局部绑定吗？没有；它依赖 legacy
   * 脚本共享全局作用域（config.js 的 `var GAME_CONFIG` 就是这样可见的）。
   * ES 模块没有共享全局作用域，所以这些裸引用会报 "Cannot find name 'game'"。
   * 统一改走 __deps()。
   */
  out = out.replace(/(?<![.\w$])game(?=\s*[.\[;,)\]])/g, '(__deps().game)');
  // 裸 `game` 出现在 `if (!game || ...)` 这类布尔位置（后面不是 . 或 ;）
  out = out.replace(/(?<![.\w$])game(?=\s*(?:\|\||&&|\?|\s*\)))/g, '(__deps().game)');

  /*
   * 局部查表对象里带字符串键的映射（如 _patternElements）用 any 索引会报
   * TS7053。这类对象在 legacy 里就是"字典"，加索引签名即可。
   */
  out = out.replace(
    /^(\s*)(var|const) (_[A-Za-z]\w*) = \{/gm,
    (m, indent, kw, name) => (new RegExp(`${name}\\[`).test(out)
      ? `${indent}${kw} ${name}: Record<string, any> = {`
      : m),
  );

  return out;
}

const fusedN = narrow(fusedBody);
const repairN = narrow(repairBody);
const speedN = narrow(speedBody);
const wmN = narrow(wmBody);
let tailN = narrow(tailBody);

/*
 * 函数构造器（OrbitalDrone / ArcParticle）需要两处特殊处理：
 *
 *   1 函数体里的 `this.xxx = ...` 要能通过 —— 加 `this: any` 参数
 *     （TS 允许在函数签名里声明 this 类型）。
 *   2 `new X()` 需要可构造签名 —— 把 `function X(...)` 声明改成
 *     `const X: any = function (...)`，any 带构造签名。
 *
 * 保留函数构造器形态是刻意的：它们用 `X.prototype = { ... }` 挂方法，
 * 改写成 class 会改变原型链结构，而外部按属性访问这些方法。
 */
tailN = tailN
  .replace(
    /^function (OrbitalDrone|ArcParticle)\(([^)]*)\)\s*\{/gm,
    (_m, name, args) => {
      const typed = args.split(',').map((a) => a.trim()).filter(Boolean)
        .map((a) => `${a.split(':')[0].trim()}: any`).join(', ');
      const withThis = typed ? `this: any, ${typed}` : 'this: any';
      return `const ${name}: any = function (${withThis}) {`;
    },
  );

const header = `/**
 * 武器系统：融合武器注册、弹道配置修复、武器管理器与环绕/电弧武器。
 *
 * TS 化说明（v3.1.21）：原先在 src/legacy/weapons.js（1722 行）。
 *
 * 迁移方式：**程序化转换，不手写**（见 tools/migrate-weapons.mjs）。
 * WeaponManager 有 1200+ 行、涉及射速/散射/追踪/连锁/元素等大量逻辑，
 * 手写重排等于重写全部射击手感。脚本只做类型声明与导出，**方法体未改**。
 *
 * ⚠️ 两个 IIFE 在**模块求值期**执行，且顺序不能变：
 *   1 registerFusedWeapons     往 GAME_CONFIG.WEAPONS 追加融合武器
 *   2 repairWeaponConfigDrift  修正历史上被写坏的属性（如 chainDamage 累积）
 * 它们的副作用直接改 GAME_CONFIG —— 与 config 迁移时 RARITY_WEIGHTS 的模式相同：
 * 数据并非全在字面量里，还有求值期追加。所以本模块必须晚于 globals 注入求值
 * （runtime.ts 的 import 顺序已保证这一点）。
 *
 * 运行时依赖全部收敛到 __deps()（见下），便于换心阶段统一替换。
 */

/**
 * 运行时依赖的单一取用点。
 *
 * 收敛而非内联的理由：这些是 legacy 注入的全局（window.*），TS 的 Window
 * 类型里没有它们。包一层既满足类型检查，也把"全局耦合"集中到一个可搜索、
 * 可替换的点。实测把 30+ 处分散引用收成一处。
 */
function __deps(): {
  game: any;
  bulletPatterns: any;
  particles: any;
  factionMods: any;
  frenzy: any;
  skillManager: any;
  layerBinding: any;
  tryExpandWeaponSlots: any;
  getWeaponSlotCap: any;
  homing: any;
  config: any;
} {
  const w = window as unknown as Record<string, any>;
  return {
    game: w.game,
    bulletPatterns: w.BulletPatterns,
    particles: w.ParticleSystem,
    factionMods: w.FACTION_BULLET_MODS,
    frenzy: w.frenzy,
    skillManager: w._skillManagerRef,
    layerBinding: w.__layerBinding,
    tryExpandWeaponSlots: w.tryExpandWeaponSlots,
    getWeaponSlotCap: w.getWeaponSlotCap,
    homing: w.homingTargets,
    config: w.GAME_CONFIG,
  };
}

`;

const footer = `

/**
 * 环绕无人机 / 电弧粒子 / 其对象池。
 *
 * ⚠️ 这两个是**函数构造器**（function OrbitalDrone(...) { this.x = ... }），
 * 不是 class，且用 \`X.prototype = { ... }\` 挂方法。TS 对它们要求显式
 * this 标注与可构造签名，否则 \`new X()\` 会报 "lacks a construct signature"。
 *
 * 处理方式：**整体按 any 声明**，函数体与 prototype 赋值原样保留。
 * 不改写成 class 是刻意的 —— 那会改变原型链结构，而外部按属性访问它们。
 * 本轮判据是"行为不变"，精确建模留给后续。
 */
${tailN}
`;

/*
 * WeaponManager 的字段在 constructor 里动态赋值（约 30 个：player /
 * weaponSlots / passiveSlots / orbitals / _dpsData …）。TS 要求先声明，
 * 逐个补声明会漏、且与 legacy 的"随手挂字段"风格冲突。
 *
 * 用**索引签名**一次性放行：`[k: string]: any`。
 * 代价是失去字段名拼写检查 —— 但这套代码的字段本来就是运行时动态挂的，
 * 精确建模留给后续按功能收窄。本轮目标是"迁移且行为不变"。
 */
const CLASS_OPEN = `export class WeaponManager {
  // 字段在 constructor 里动态赋值（约 30 个），先放行索引签名。
  // 精确声明留给后续按功能收窄；本轮的判据是"行为不变"。
  [k: string]: any;
`;

/*
 * 两个 IIFE 改成**导出函数**，由 globals.ts 在注入完成后显式调用。
 *
 * 为什么不再用 IIFE：它们需要 GAME_CONFIG 已就位。而 ES 模块的求值顺序由
 * import 图决定 —— weapons.ts 被 globals.ts import 时，其模块体会先于
 * globals 的顶层代码执行，此时 window.GAME_CONFIG 还没赋值。
 * （实测直接白屏：Cannot read properties of undefined (reading 'WEAPONS')）
 *
 * 改成显式函数后，调用时机完全由 globals 控制，不再依赖 import 顺序。
 * 这是"把隐式的求值期副作用变成显式的初始化步骤"。
 */
function iifeToExport(body) {
  return 'export ' + body
    .replace(/^\(function /, 'function ')
    .replace(/\}\)\(\);\s*$/, '}\n');
}

const out = header
  + '// ===== 融合武器注册（由 globals.ts 在 GAME_CONFIG 就位后调用）=====\n'
  + iifeToExport(fusedN) + '\n\n'
  + '// ===== 配置漂移修复（必须在注册之后调用）=====\n'
  + iifeToExport(repairN) + '\n\n'
  + '// ===== 纯函数：子弹速度解析 =====\n' + 'export ' + speedN + '\n\n'
  + '// ===== 武器管理器 =====\n' + CLASS_OPEN + wmN + '\n}\n'
  + footer;

if (DRY) {
  console.log(`[dry] 将写出 ${OUT}`);
  console.log(`  fused ${fusedN.split('\n').length} 行`);
  console.log(`  repair ${repairN.split('\n').length} 行`);
  console.log(`  WeaponManager ${wmN.split('\n').length} 行`);
  console.log(`  tail ${tailN.split('\n').length} 行`);
  console.log(`  合计 ${out.split('\n').length} 行`);
  process.exit(0);
}

fs.writeFileSync(OUT, out);
console.log(`written ${OUT}`);
console.log(`  合计 ${out.split('\n').length} 行`);
