/**
 * 流派选择界面(角色卡)UI 修复验证(TDD 先行脚本,初始红态)。
 *
 * 断言项(对应本次修复的验收标准):
 *   1. #char-select-screen 覆盖 .menu-screen 的居中与整屏滚动:
 *      justify-content:flex-start + height:100% + overflow:hidden
 *      → #char-select flex:1 真正占满剩余高度,滚动只发生在 .faction-scroll
 *   2. .faction-char-row 使用响应式 auto-fill minmax() 网格(替代固定宽 flex wrap),
 *      三断点覆盖:≤480 / 481-1023 / ≥1024
 *   3. .faction-char-card 无固定像素宽(宽度完全由 grid track 决定 → 320px 不重叠)
 *   4. 数值模拟:320px 视口下列数 ≥2 且每列宽 ≥44px(触控目标,不重叠)
 *   5. .shop-item-btn.unaffordable 红字样式已删除(T9 价格统一黄色,买不起走 .flash-red 爆红)
 *   6. .shop-item-btn.inflated 不再无条件标红(死代码,移除或中性化)
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
function load(p) {
  try { return readFileSync(join(root, p), 'utf8'); }
  catch (e) { console.error(`FATAL: 无法读取 ${p} — ${e.message}`); process.exit(1); }
}

const mainCss = load('src/styles/main.css');

let failures = 0;
function assert(cond, msg) {
  if (!cond) { failures++; console.log('  FAIL: ' + msg); }
  else { console.log('  PASS: ' + msg); }
}

// ---- 工具: @media 块解析(花括号配平,支持组合条件) ----
function mediaBlocks(css) {
  const blocks = [];
  const re = /@media\s+([^{]+)\{/g;
  let m;
  while ((m = re.exec(css)) !== null) {
    const start = m.index;
    let depth = 1, i = re.lastIndex;
    while (depth > 0 && i < css.length) {
      if (css[i] === '{') depth++;
      else if (css[i] === '}') depth--;
      i++;
    }
    blocks.push({ cond: m[1].trim(), body: css.slice(re.lastIndex, i - 1), start, end: i });
    re.lastIndex = i;
  }
  return blocks;
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// 含指定选择器的 CSS 规则块列表(整词匹配,避免 #char-select 命中 #char-select-screen)
function rulesFor(css, sel) {
  return css.match(new RegExp(escapeRe(sel) + '(?![\\w-])[^{]*\\{[^}]*\\}', 'g')) || [];
}
// 去掉全部 @media 块后的基础样式
function stripMedia(css) {
  let out = '', last = 0;
  for (const b of mediaBlocks(css)) { out += css.slice(last, b.start); last = b.end; }
  return out + css.slice(last);
}
// 从规则块提取 auto-fill minmax(m, 1fr) 的最小值 m(像素)
function minmaxMin(rule) {
  const mm = rule.match(/grid-template-columns:\s*repeat\(\s*auto-fill\s*,\s*minmax\(\s*(\d+(?:\.\d+)?)px\s*,\s*1fr\s*\)/);
  return mm ? parseFloat(mm[1]) : null;
}
// 从规则块提取 gap 像素值
function gapVal(rule) {
  const g = rule.match(/(?:^|;)\s*gap:\s*(\d+(?:\.\d+)?)px/);
  return g ? parseFloat(g[1]) : null;
}
// 找指定断点 media 块中 .faction-char-row 的第一个 grid 规则
function rowGridIn(blocks) {
  for (const b of blocks) {
    const r = rulesFor(b.body, '.faction-char-row').find((x) => /grid-template-columns/.test(x));
    if (r) return r;
  }
  return null;
}

const base = stripMedia(mainCss);

// ---- 1. #char-select-screen 布局修正(覆盖 .menu-screen 的 center + overflow-y:auto) ----
console.log('\n[1] #char-select-screen 布局修正');
const screenBase = (rulesFor(base, '#char-select-screen') || [''])[0];
assert(/justify-content:\s*flex-start/.test(screenBase),
  `#char-select-screen justify-content:flex-start (覆盖 .menu-screen 的 center)`);
assert(/height:\s*100%/.test(screenBase),
  `#char-select-screen height:100% (与 .menu-screen 高度链一致)`);
assert(/overflow:\s*hidden/.test(screenBase),
  `#char-select-screen overflow:hidden (关闭 .menu-screen 的整屏 overflow-y:auto)`);

// ---- 2. #char-select flex:1 真正占满剩余高度 ----
console.log('\n[2] #char-select 占满剩余高度');
const selBase = (rulesFor(base, '#char-select') || [''])[0];
assert(/flex:\s*1(\s|;)/.test(selBase) && /min-height:\s*0/.test(selBase),
  `#char-select flex:1 + min-height:0 (flex 项撑满视口剩余高度,内层 .faction-scroll 滚动)`);

// ---- 3. .faction-char-row 三断点 auto-fill minmax() 网格 ----
console.log('\n[3] .faction-char-row 响应式网格');
const rowBase = (rulesFor(base, '.faction-char-row') || [''])[0];
assert(/display:\s*grid/.test(rowBase), `.faction-char-row 基础规则 display:grid (替代 flex wrap)`);
assert(!/display:\s*flex/.test(rowBase), `.faction-char-row 基础规则不再用 flex (flex 固定宽卡片导致窄屏重叠)`);
assert(/grid-template-columns:\s*repeat\(\s*auto-fill\s*,\s*minmax\(/.test(rowBase),
  `.faction-char-row 基础规则 grid-template-columns:repeat(auto-fill,minmax(...,1fr))`);

const allBlocks = mediaBlocks(mainCss);
const b480 = allBlocks.filter((b) => /max-width:\s*480px/.test(b.cond));
const b481 = allBlocks.filter((b) => /min-width:\s*481px/.test(b.cond) && /max-width:\s*1023px/.test(b.cond));
const b1024 = allBlocks.filter((b) => /min-width:\s*1024px/.test(b.cond));

const g480 = rowGridIn(b480), g481 = rowGridIn(b481), g1024 = rowGridIn(b1024);
const m480 = g480 && minmaxMin(g480), m481 = g481 && minmaxMin(g481), m1024 = g1024 && minmaxMin(g1024);

assert(b480.length >= 1 && g480 && m480 !== null,
  `≤480px 断点 .faction-char-row 有 auto-fill minmax() (min:${m480 ?? '无'})`);
assert(b481.length >= 1 && g481 && m481 !== null,
  `481-1023px 断点 .faction-char-row 有 auto-fill minmax() (min:${m481 ?? '无'})`);
assert(b1024.length >= 1 && g1024 && m1024 !== null,
  `≥1024px 断点 .faction-char-row 有 auto-fill minmax() (min:${m1024 ?? '无'})`);

// ---- 4. 卡片无固定像素宽 + 320px 数值模拟(不重叠) ----
console.log('\n[4] 卡片宽度与 320px 不重叠');
const cardRules = rulesFor(mainCss, '.faction-char-card');
// 仅匹配显式 width(排除 min-width/max-width)
const fixedW = cardRules.filter((r) => /(?:^|[^-a-z])width:\s*\d+px/.test(r));
assert(fixedW.length === 0,
  `.faction-char-card 无固定像素宽 (共 ${cardRules.length} 条规则; 固定宽: ${fixedW.length ? fixedW.join(' | ') : '无'})`);

if (m480 !== null) {
  const gap = (g480 && gapVal(g480)) ?? 10;
  // 320px 视口下 #char-select 水平 padding 左右各 8px + .faction-scroll padding-right 4px
  const available = 320 - 8 * 2 - 4;
  const cols = Math.floor((available + gap) / (m480 + gap));
  const trackW = cols > 0 ? (available - (cols - 1) * gap) / cols : 0;
  assert(cols >= 2, `320px 下 auto-fill 至少 2 列 (实际 ${cols} 列, minmax ${m480}px, gap ${gap}px)`);
  assert(trackW >= 44, `320px 下每列宽 ≥44px 触控目标 (实际 ${trackW.toFixed(1)}px)`);
} else {
  assert(false, '320px 数值模拟需要 ≤480px 断点的 minmax 值');
}

// ---- 5. 商店买不起按钮: unaffordable 红已删 + flash-red 爆红替代 + inflated 不再无条件红 ----
console.log('\n[5] 商店买不起按钮样式');
const unaff = rulesFor(mainCss, '.shop-item-btn.unaffordable');
assert(unaff.length === 0,
  `.shop-item-btn.unaffordable 红色样式已删除 (T9 价格统一黄色,买不起点击爆红提示)`);
const flashRed = rulesFor(mainCss, '.shop-item-btn.flash-red');
assert(flashRed.length >= 1 && /@keyframes flash-red/.test(mainCss),
  `.shop-item-btn.flash-red 爆红样式与动画存在 (替代 unaffordable 红字)`);
const inflated = rulesFor(mainCss, '.shop-item-btn.inflated');
assert(inflated.every((r) => !/#ff5555|#ff6666/.test(r)),
  `.shop-item-btn.inflated 不再无条件标红 (死代码已移除或中性化; 现存 ${inflated.length} 条规则)`);

console.log('');
if (failures > 0) {
  console.error(`RESULT: FAIL (${failures} assertion(s) failed)`);
  process.exit(1);
}
console.log('RESULT: PASS - 流派选择界面卡片重叠/滚动不满屏已修复');
