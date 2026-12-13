/**
 * migrate-faction-effects.mjs — 把 src/legacy/faction-effects.js 转成 TS
 *
 * 1924 行，结构：
 *   8 个工具函数（stat / distSq / nearestEnemy / enemiesInRadius /
 *   pullEnemyToward / pushEnemyFrom / chainFrom / spawnBurst）
 *   + 一张 HANDLERS 表（按流派 id → { onBulletHit, onKill, tick }）
 *   + 导出对象 window.FactionEffects（含 _call / wireEvents）
 *
 * 程序化转换（与前面几个模块同一策略）：只加类型声明与导出，逻辑不动。
 *
 * ⚠️ 这张表是**玩法核心**：每个流派的命中/击杀/持续效果都在这里。
 * 手抄必然出错（1900 行里有大量数值与条件），所以只做机械包装。
 *
 * 求值期副作用：文件末尾有 `if (window.eventBus) window.FactionEffects.wireEvents()`
 * —— 这是"自动接线"，依赖 eventBus 已就绪。迁移后改成**显式调用**
 * （由 globals 在注入完成后调），符合 weapons 那轮定下的原则。
 *
 * 用法: node tools/migrate-faction-effects.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRC = path.join(root, 'src/legacy/faction-effects.js');
const OUT = path.join(root, 'src/engine/faction-effects.ts');
const DRY = process.argv.includes('--dry');

const src = fs.readFileSync(SRC, 'utf8');

// 取 IIFE 体
const iifeStart = src.indexOf('(function() {');
if (iifeStart < 0) { console.error('找不到 IIFE'); process.exit(1); }
const bodyStart = src.indexOf('{', iifeStart);
let depth = 0;
let bodyEnd = bodyStart;
for (let i = bodyStart; i < src.length; i++) {
  if (src[i] === '{') depth++;
  else if (src[i] === '}') { depth--; if (depth === 0) { bodyEnd = i; break; } }
}
let body = src.slice(bodyStart + 1, bodyEnd);

// 去掉 'use strict'（如果有）
body = body.replace(/^\s*'use strict';\s*/m, '');

/*
 * 移除末尾的"自动接线" IIFE。
 *
 * 原文件末尾是这段（形态比我最初假设的更复杂，带 setTimeout 重试）：
 *     (function _deferWire() {
 *       if (FactionEffects._wired) return;
 *       if (window.eventBus) FactionEffects.wireEvents();
 *       else setTimeout(_deferWire, 50);
 *     })();
 *
 * 第一版的正则只匹配"注释 + if (window.eventBus) wireEvents()"这种简单形态，
 * 漏掉了这个 IIFE —— 结果迁移后的模块**仍在求值期跑自动接线**，
 * 在 vm 里报 "setTimeout is not defined"，在浏览器里则是时序不可控。
 * 这是门禁抓到的真实缺陷（不是门禁写错）。
 *
 * 做法：直接定位 `(function _deferWire` 到它闭合的 `})();`，整段删除。
 */
{
  const at = body.indexOf('(function _deferWire');
  if (at >= 0) {
    // 从 IIFE 起始找平衡大括号
    let i = body.indexOf('{', at);
    let depth = 0;
    let end = i;
    for (; end < body.length; end++) {
      if (body[end] === '{') depth++;
      else if (body[end] === '}') { depth--; if (depth === 0) break; }
    }
    /*
     * 吃掉 IIFE 的尾巴。
     *
     * 原文形态是 `})();`。大括号闭合在 end，之后依次是 `)` `(` `)` `;`。
     * 第一版的 tail 扫描用 /[);\s]/ 逐字符吃，结果把 `)` `(` `)` 里的
     * `(` 也当成可吃字符（不在字符类里）—— 实际是吃掉了 `)` 后停下，
     * 留下 `();` 这种残片（TS1109: Expression expected）。
     *
     * 正确做法：从 end+1 起，只吃**成对**的 `)` 与 `(` 以及空白/分号，
     * 且必须吃掉整组 —— 直接匹配 `)` 后跟可选的 `(` `)` 与 `;`。
     */
    let tail = end + 1;
    // 吃连续的 `)` `(` `;` 与空白，直到遇到真正的语句边界
    const rest = body.slice(tail);
    const m = rest.match(/^\s*\)\s*\(\s*\)\s*;?\s*/);
    if (m) {
      tail += m[0].length;
    } else {
      // 兜底：至少吃掉 `)` 与分号
      while (tail < body.length && /[);\s]/.test(body[tail])) tail++;
    }
    body = body.slice(0, at) + body.slice(tail);
  } else {
    console.warn('  警告：未找到 _deferWire IIFE（可能形态已变）');
  }
}

/*
 * 导出改写：
 *   window.FactionEffects = { ... };
 * → export const FactionEffects = { ... };
 *
 * 要在 narrow 之前做（narrow 会把 window.X 改成 ((window as any).X)）。
 */
body = body.replace(/window\.FactionEffects\s*=\s*\{/, 'export const FactionEffects: Record<string, any> = {');

// ------------------------------------------------------------------
//  类型收窄
// ------------------------------------------------------------------
function narrow(text) {
  let out = text;

  /*
   * 全局依赖收敛。顺序：具体模式在通用 window.\w+ 之前。
   */
  out = out.replace(/window\.GAME_CONFIG/g, '(__deps().config)');
  out = out.replace(/window\.ParticleSystem/g, '(__deps().particles)');
  out = out.replace(/window\.eventBus/g, '(__deps().eventBus)');
  out = out.replace(/window\.game/g, '(__deps().game)');
  out = out.replace(/window\.FactionEffects/g, 'FactionEffects');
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

  // 对象方法补 any（2 空格缩进）
  out = out.replace(/^(\s{2})([A-Za-z_$][\w$]*)\(([^)]*)\)\s*\{/gm, (m, indent, name, args) => {
    if (args.includes(':')) return m;
    const typed = args.split(',').map((a) => a.trim()).filter(Boolean).map((a) => `${a}: any`).join(', ');
    return `${indent}${name}(${typed}) {`;
  });

  // 箭头函数
  out = out.replace(/\((\w+),\s*(\w+)\)\s*=>/g, (m, a, b) => (m.includes(':') ? m : `(${a}: any, ${b}: any) =>`));
  out = out.replace(/\(([A-Za-z_$][\w$]*)\)\s*=>/g, (m, a) => (m.includes(':') ? m : `(${a}: any) =>`));

  // 空数组显式标注（含 `var out = [], r2 = ...` 这种多变量声明）
  out = out.replace(/^(\s*)(var|let|const) (\w+) = \[\];/gm, '$1$2 $3: any[] = [];');
  out = out.replace(/^(\s*)(var|let|const) (\w+) = \[\],/gm, '$1$2 $3: any[] = [],');
  // 空对象（HANDLERS 这类查表）加索引签名
  out = out.replace(/^(\s*)var (HANDLERS) = \{\};/gm, '$1var $2: Record<string, any> = {};');

  return out;
}

body = narrow(body);

const header = `/**
 * 流派效果处理器（每个流派的命中 / 击杀 / 持续效果）。
 *
 * TS 化说明（v3.1.28）：原先在 src/legacy/faction-effects.js（1924 行）。
 *
 * 迁移方式：**程序化转换，不手写**（见 tools/migrate-faction-effects.mjs）。
 * 这张表是玩法核心 —— 1900 行里是各流派的数值与条件判断，手抄必然出错，
 * 所以只做机械包装，逻辑一行未改。
 *
 * 结构：
 *   8 个工具函数（stat / distSq / nearestEnemy / enemiesInRadius /
 *   pullEnemyToward / pushEnemyFrom / chainFrom / spawnBurst）
 *   + HANDLERS 表（流派 id → { onBulletHit, onKill, tick }，接收 ctx 对象）
 *   + 导出对象 FactionEffects（含 _call / wireEvents）
 *
 * ⚠️ 原文件末尾有"自动接线"（\`if (window.eventBus) wireEvents()\`），
 * 依赖 eventBus 已就绪。迁移后改成**显式调用** initFactionEffects()
 * （由 globals 在注入完成后调），符合 weapons 那轮定下的原则：
 * 求值期副作用改为可控制时机的初始化步骤。
 *
 * 运行时依赖（config / particles / eventBus / game）收敛到 __deps()。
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
  eventBus: any;
  game: any;
} {
  const w = window as unknown as Record<string, any>;
  return {
    config: w.GAME_CONFIG,
    particles: w.ParticleSystem,
    eventBus: w.eventBus,
    game: w.game,
  };
}

`;

const footer = `

/**
 * 接线事件总线（原文件末尾的"自动接线"改成显式调用）。
 *
 * 为什么改：原实现是 IIFE 末尾的
 *   if (window.FactionEffects._wired) return;
 *   if (window.eventBus) window.FactionEffects.wireEvents();
 * 依赖 eventBus 已就绪 —— 这是求值期副作用，时序不可控。
 * 改成显式函数后由 globals.ts 在注入完成后调用，且幂等（_wired 守卫仍在）。
 */
export function initFactionEffects(): boolean {
  if (FactionEffects._wired) return true;
  const eb = (__deps().eventBus);
  if (!eb) return false;
  try {
    FactionEffects.wireEvents();
    return true;
  } catch (e) {
    console.warn('[faction-effects] wireEvents 失败:', e);
    return false;
  }
}
`;

const out = header + body.trimEnd() + '\n' + footer;

if (DRY) {
  console.log(`[dry] 将写出 ${OUT}`);
  console.log(`  合计 ${out.split('\n').length} 行`);
  process.exit(0);
}

fs.writeFileSync(OUT, out);
console.log(`written ${OUT}`);
console.log(`  合计 ${out.split('\n').length} 行`);
