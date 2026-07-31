/**
 * W4-39: UI 审计 A10/A6/A12/A5/A7 - 内联字号/z-index 清理断言。
 *
 * 断言项:
 *   1. index.html 无内联 font-size:28px 标题(8 处已移除,依赖 CSS 响应式)
 *   2. #ui-overlay z-index 收敛:index.html 内联 30 与 ui.js 30 一致,CSS 无死声明 z-index:10
 *   3. #fusion-screen 无内联 z-index:45(由 ui.js zIndex=9000 覆盖)
 *   4. .hud-wave-progress 合并重复 background(仅剩单个)
 *   5. .fs-toggle 有基础规则(position/z-index 统一),无 z-index:90 残留
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(join(root, p), 'utf8');

const indexHtml = read('index.html');
const mainCss = read('src/styles/main.css');
const uiJs = read('src/legacy/ui.js');

let failures = 0;
function assert(cond, msg) {
  if (!cond) { failures++; console.log('  FAIL: ' + msg); }
  else { console.log('  PASS: ' + msg); }
}

// ---- 1. 无内联 28px 标题 ----
console.log('\n[1] 内联字号清理 (A10)');
const inline28 = indexHtml.match(/<h1[^>]*style="[^"]*font-size:28px[^"]*"/g);
assert(!inline28 || inline28.length === 0, `index.html 无内联 font-size:28px 的 h1 (实际: ${inline28 ? inline28.length : 0} 处)`);

// 确认 .menu-screen h1 响应式媒体规则存在(桌面 42px / 移动 28px)
assert(/\.menu-screen h1 \{\s*font-size: 28px;?\s*\}/.test(mainCss), `移动端 .menu-screen h1 font-size:28px 规则保留`);
assert(/\.menu-screen h1 \{\s*font-size: 42px;?\s*\}/.test(mainCss), `桌面端 .menu-screen h1 font-size:42px 规则保留`);

// ---- 2. #ui-overlay z-index 收敛 (A12) ----
console.log('\n[2] #ui-overlay z-index 收敛 (A12)');
assert(/id="ui-overlay"[^>]*z-index:\s*30/.test(indexHtml), `index.html #ui-overlay 内联 z-index:30`);
assert(/cssText\s*=\s*'[^']*z-index:\s*30/.test(uiJs), `ui.js 创建 #ui-overlay 时 z-index:30`);
const uiOverlayBlock = mainCss.match(/#ui-overlay\s*\{([^}]*)\}/);
assert(uiOverlayBlock && !/z-index/.test(uiOverlayBlock[1]), `main.css #ui-overlay 规则无 z-index 死声明`);

// ---- 3. #fusion-screen 无内联 z-index:45 (A6) ----
console.log('\n[3] #fusion-screen z-index 收敛 (A6)');
assert(/<div class="menu-screen" id="fusion-screen"[^>]*style="[^"]*display:none"[^>]*>/.test(indexHtml), `index.html #fusion-screen 仅保留 display:none,无 z-index`);
assert(!/id="fusion-screen"[^>]*z-index/.test(indexHtml), `index.html #fusion-screen 无内联 z-index`);
const z9000 = (uiJs.match(/zIndex\s*=\s*'9000'/g) || []).length;
assert(z9000 >= 2, `ui.js 以 zIndex=9000 控制 fusion/backpack 弹窗 (${z9000} 处)`);

// ---- 4. .hud-wave-progress 合并重复 background (A5) ----
console.log('\n[4] .hud-wave-progress 合并重复 background (A5)');
const waveBlock = mainCss.match(/\.hud-wave-progress\s*\{([^}]*)\}/);
assert(waveBlock !== null, `.hud-wave-progress 规则存在`);
if (waveBlock) {
  const bgs = (waveBlock[1].match(/background:/g) || []).length;
  assert(bgs === 1, `.hud-wave-progress 仅单个 background (实际 ${bgs} 处)`);
  assert(/background:\s*rgba\(0,0,0,0\.5\)/.test(waveBlock[1]), `.hud-wave-progress background 为最终生效值 rgba(0,0,0,0.5)`);
}

// ---- 5. .fs-toggle 基础规则 + z-index 收敛 (A7) ----
console.log('\n[5] .fs-toggle 基础规则 (A7)');
const fsBase = mainCss.match(/\/\* Fullscreen toggle - 基础规则[\s\S]*?\.fs-toggle\s*\{([^}]*)\}/);
assert(fsBase !== null, `.fs-toggle 存在基础规则`);
if (fsBase) {
  assert(/position:\s*absolute/.test(fsBase[1]) && /z-index:\s*30/.test(fsBase[1]), `.fs-toggle 基础规则含 position:absolute + z-index:30`);
}
const z90Remain = mainCss.match(/\.fs-toggle[\s\S]{0,200}?z-index:\s*90(?!\d)/g);
assert(!z90Remain || z90Remain.length === 0, `.fs-toggle 无 z-index:90 残留 (实际 ${z90Remain ? z90Remain.length : 0} 处)`);
// 媒体块只负责重定位/缩放,不应重复声明 position/z-index
const fsMediaConflicts = (mainCss.match(/\.fs-toggle\s*\{[^}]*position:\s*absolute[^}]*\}/g) || []).length;
assert(fsMediaConflicts === 1, `position:absolute 仅出现在 .fs-toggle 基础规则 (实际 ${fsMediaConflicts} 处)`);

console.log('');
if (failures > 0) {
  console.error(`RESULT: FAIL (${failures} assertion(s) failed)`);
  process.exit(1);
}
console.log('RESULT: PASS - 无内联 28px 标题, z-index 收敛, 样式冲突已清理');
