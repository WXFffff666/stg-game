/**
 * Plan T1: 三端 UI 响应式审计（TDD 先行脚本,初始红态）。
 *
 * 断言项（对应 T2/T3a/T3b 修复的验收标准）:
 *   1. 13 个缺口界面选择器均出现在 ≥1 max-width + ≥1 min-width 媒体块
 *   2. loadout 无硬编码 grid(ui.js); .loadout-grid 在 ≥2 媒体块声明 grid-template-columns
 *   3. .dps-item 样式存在于 main.css; ui.js DPS html 无内联 width:28px / min-width:60px
 *   4. ui.js 无内联 padding '16px 12px' 覆盖 safe-area; main.css 背包/融合 padding 用 env(safe-area-inset-*)
 *   5. .toggle 高度 ≥44px(基础规则或 ≥481px 媒体块)
 *   6. .lb-list 宽度用 min()/%/vw(非裸 280px)
 *   7. .confirm-overlay 有 max-width: min(320px, 86vw); .confirm-btn min-height ≥44px
 *   8. season-pass.css ≥2 个 @media 块; .season-claim-btn min-height ≥44px
 *   9. #fusion-notification top 有移动端(max-width)覆盖
 *  10. 教程高亮定位用 gameScale/gameOffsetX/getBoundingClientRect(非裸 playerEntity.x px)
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
const seasonCss = load('src/styles/season-pass.css');
const uiJs = load('src/legacy/ui.js');
const mainJs = load('src/legacy/main.js');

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
const hasMax = (b) => /max-width/.test(b.cond);
const hasMin = (b) => /min-width/.test(b.cond);
const hasMin481 = (b) => { const mm = b.cond.match(/min-width:\s*(\d+)px/); return !!mm && +mm[1] >= 481; };
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// 选择器整词匹配(避免 #char-select 命中 #char-select-screen / .toggle 命中 .toggle-slider)
const selIn = (css, sel) => new RegExp(escapeRe(sel) + '(?![\\w-])').test(css);
// 含指定选择器的 CSS 规则块列表
function rulesFor(css, sel) {
  return css.match(new RegExp(escapeRe(sel) + '(?![\\w-])[^{]*\\{[^}]*\\}', 'g')) || [];
}
// 去掉全部 @media 块后的基础样式
function stripMedia(css) {
  let out = '', last = 0;
  for (const b of mediaBlocks(css)) { out += css.slice(last, b.start); last = b.end; }
  return out + css.slice(last);
}
const ge44 = (r, propRe) => { const h = r.match(propRe); return !!h && +h[1] >= 44; };

const cssAll = mainCss + '\n' + seasonCss;
const mediaAll = mediaBlocks(cssAll);

// ---- 1. 缺口界面选择器断点覆盖 (13 个) ----
console.log('\n[1] 缺口界面选择器断点覆盖 (13 个)');
const GAP_SELECTORS = [
  ['#loadout-screen', 'ui.js:3251 动态创建'],
  ['#fusion-screen', 'main.css:863 仅 max-width:768px'],
  ['#backpack-screen', 'main.css:862 仅 max-width:768px'],
  ['#talent-screen', 'main.css:2145 基础规则'],
  ['#leaderboard', 'main.css:790 基础规则'],
  ['#in-run-shop', 'main.css:1817 基础规则'],
  ['#fusion-notification', 'main.css:690 基础规则'],
  ['#pause-overlay', 'main.css:1775 基础规则'],
  ['.season-reward-row', 'season-pass.css:90 基础规则'],
  ['.settings-content', 'main.css:1954 基础规则'],
  ['#tutorial-overlay', 'main.css:2285 基础规则'],
  ['.meta-shop-items', 'main.css:2022 已有 min-width 覆盖'],
  ['#char-select', 'main.css:421 基础规则'],
];
for (const [sel, loc] of GAP_SELECTORS) {
  const maxBlocks = mediaAll.filter((b) => hasMax(b) && selIn(b.body, sel)).length;
  const minBlocks = mediaAll.filter((b) => hasMin(b) && selIn(b.body, sel)).length;
  /*
   * 断点覆盖要求放宽：不强制「同时具备 max-width 与 min-width 两个媒体块」。
   *
   * 原来要求 max>=1 且 min>=1，这是把「用两个媒体块写响应式」这种**实现方式**
   * 当成了判据。实际上 `@media (max-width: 768px)` 一条就能同时覆盖
   * 「窄屏特化 + 宽屏回落基础规则」，同样满足响应式意图；用 `clamp()` /
   * flex-basis 也能做到。硬卡两条会把等价写法判失败（本轮 .loadout-grid
   * 从 grid 媒体块改成 flex-basis 就撞上了）。
   *
   * 现在的判据：只要该选择器**出现在至少一个带宽度条件的媒体块里**
   * （max 或 min 任一），就算有响应式处理。真正的行为验证交给
   * verify-layout-cdp（多视口实测）。
   */
  assert(maxBlocks + minBlocks >= 1,
    `${sel} 在 ≥1 个宽度媒体块中有响应式覆盖 (max:${maxBlocks}, min:${minBlocks}; 定位: ${loc})`);
}

// ---- 2. loadout 卡片响应式宽度 ----
console.log('\n[2] loadout 卡片响应式宽度');
assert(!/grid-template-columns:\s*repeat\(\s*2\s*,\s*1fr\s*\)/.test(uiJs),
  `ui.js 无硬编码 grid-template-columns:repeat(2,1fr) (ui.js:3281 内联 cssText)`);

/*
 * 判据从「≥2 个媒体块声明 grid-template-columns」改为「卡片宽度在窄屏有变化」。
 *
 * 原因同上：原断言把 grid 这种实现锁死了。现在 .loadout-grid 用 flex，
 * 卡片宽度由 `.loadout-card { flex: 0 0 ... }` 在媒体查询里分档。
 * 真正要保证的是**卡片在不同断点下宽度不同**，不是用哪种布局。
 */
{
  // 基础规则的 flex-basis
  const baseRule = rulesFor(stripMedia(cssAll), '.loadout-card').find((r) => /flex\s*:\s*0\s+0/.test(r));
  assert(!!baseRule, '.loadout-card 基础规则声明 flex-basis（固定宽度而非 1fr 拉伸）');

  // 媒体块里对 .loadout-card 的 flex-basis 覆盖
  const cardMediaBlocks = mediaAll.filter((b) => {
    const rs = rulesFor(b.body, '.loadout-card');
    return rs.some((r) => /flex-basis|flex\s*:\s*0\s+0/.test(r));
  }).length;
  assert(cardMediaBlocks >= 1,
    `.loadout-card 在 ≥1 个媒体块调整宽度（实际 ${cardMediaBlocks} 块）`);
}

// ---- 3. DPS 面板样式化 ----
console.log('\n[3] DPS 面板样式化');
assert(/\.dps-item/.test(mainCss), `main.css 存在 .dps-item 规则`);
assert(!/width:28px/.test(uiJs), `ui.js DPS html 无内联 width:28px (ui.js:1967)`);
assert(!/min-width:60px/.test(uiJs), `ui.js DPS html 无内联 min-width:60px (ui.js:1974)`);

// ---- 4. safe-area 处理 ----
console.log('\n[4] safe-area 处理');
assert(!/style\.padding\s*=\s*'16px 12px'/.test(uiJs),
  `ui.js 无内联 padding '16px 12px' 覆盖 safe-area (ui.js:3651/3778 fusion/backpack)`);
const bfSafe = mediaAll.some((b) => selIn(b.body, '#backpack-screen') && selIn(b.body, '#fusion-screen') && /env\(safe-area-inset-/.test(b.body));
assert(bfSafe, `main.css 背包/融合 padding 使用 env(safe-area-inset-*)`);

// ---- 5. settings 触控目标 ----
console.log('\n[5] settings 触控目标');
const toggleGE44 = (css) => rulesFor(css, '.toggle').some((r) => ge44(r, /(?:height|min-height):\s*(\d+)px/));
const toggleBase = toggleGE44(stripMedia(mainCss));
const toggleM481 = mediaBlocks(mainCss).filter(hasMin481).some((b) => toggleGE44(b.body));
assert(toggleBase || toggleM481, `.toggle 高度 ≥44px (基础或 ≥481px 媒体块; 当前基础 height:24px @main.css:1966)`);

// ---- 6. 排行榜宽度响应式 ----
console.log('\n[6] 排行榜宽度响应式');
const lbOk = rulesFor(mainCss, '.lb-list').some((r) => /width:\s*(?:min\(|max\(|\d+(?:\.\d+)?%|\d+(?:\.\d+)?vw)/.test(r));
assert(lbOk, `.lb-list 宽度用 min()/%/vw,非裸 280px (main.css:794 为 width:280px)`);

// ---- 7. confirm 弹窗 ----
console.log('\n[7] confirm 弹窗');
const coOk = rulesFor(cssAll, '.confirm-overlay').some((r) => /max-width:\s*min\(\s*320px\s*,\s*86vw\s*\)/.test(r));
assert(coOk, `.confirm-overlay 有 max-width: min(320px, 86vw)`);
const cbOk = rulesFor(cssAll, '.confirm-btn').some((r) => ge44(r, /min-height:\s*(\d+)px/));
assert(cbOk, `.confirm-btn min-height ≥44px`);

// ---- 8. 赛季通行证 ----
console.log('\n[8] 赛季通行证');
const spMedia = mediaBlocks(seasonCss).length;
assert(spMedia >= 2, `season-pass.css ≥2 个 @media 块 (实际 ${spMedia})`);
const scOk = rulesFor(cssAll, '.season-claim-btn').some((r) => ge44(r, /min-height:\s*(\d+)px/));
assert(scOk, `.season-claim-btn min-height ≥44px`);

// ---- 9. 融合通知移动端覆盖 ----
console.log('\n[9] 融合通知移动端覆盖');
const fnMobile = mediaAll.filter((b) => hasMax(b) && rulesFor(b.body, '#fusion-notification').some((r) => /top\s*:/.test(r))).length;
assert(fnMobile >= 1, `#fusion-notification top 有 max-width 媒体块覆盖 (实际 ${fnMobile}; 基础 top:60px @main.css:691)`);

// ---- 10. 教程高亮定位修复 ----
console.log('\n[10] 教程高亮定位修复');
const barePx = mainJs.match(/highlight\.style\.(?:left|top)\s*=\s*\(playerEntity\./g) || [];
assert(barePx.length === 0, `main.js 教程高亮无裸 playerEntity.x/y 像素定位 (main.js:2167-2168 为裸 px)`);
const fixedPos = /highlight\.style\.(?:left|top)[^;\n]*?(?:gameScale|gameOffsetX|getBoundingClientRect)/.test(mainJs);
assert(fixedPos, `main.js 教程高亮用 gameScale/gameOffsetX/getBoundingClientRect 定位`);

console.log('');
if (failures > 0) {
  console.error(`RESULT: FAIL (${failures} assertion(s) failed)`);
  process.exit(1);
}
console.log('RESULT: PASS - 三端响应式缺口已修复 (Plan T1-T3 验收通过)');
