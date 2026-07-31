// W4b-46 UI 审计 (b20-b25) 静态断言：无障碍 / 触控目标 / PWA / meta 标签
// 运行：node tools/verify-w4b46.mjs
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => readFileSync(join(ROOT, p), 'utf8');

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`);
};

const css = read('src/styles/main.css');
const html = read('index.html');
const manifest = JSON.parse(read('public/manifest.json'));
const uiJs = read('src/legacy/ui.js');
const loadingTs = read('src/loading.ts');
const mainJs = read('src/legacy/main.js');

// ---- b20: 全局 focus-visible ----
check(
  'focus-visible: 全局 outline var(--gold)',
  /:focus-visible\s*\{[^}]*outline:\s*2px\s+solid\s+var\(--gold\)/.test(css)
);

// ---- b21: 触控目标 ≥44px ----
check(
  '触控目标: season-claim-btn / tutorial-skip-btn / shop-lock-btn min-height 44px',
  /\.season-claim-btn,\s*\.tutorial-skip-btn,\s*\.shop-lock-btn\s*\{[^}]*min-height:\s*44px/.test(css)
);
check(
  '触控目标: faction-char-card @max-width:480px min-height 44px',
  /@media \(max-width:\s*480px\)\s*\{[^}]*\.faction-char-card\s*\{[^}]*min-height:\s*44px/.test(css)
);

// ---- b22: loading 发光圆粒 + 平滑进度 ----
check(
  'loading.ts: 发光圆粒 (lighter + arc) 替代 fillRect',
  loadingTs.includes('globalCompositeOperation') && loadingTs.includes('ctx.arc(') && !/fillRect\(s\.x,\s*s\.y,\s*s\.size,\s*s\.size\)/.test(loadingTs)
);
check(
  'loading.ts: 平滑进度 (target + eased 逼近)',
  loadingTs.includes('let target = 0') && loadingTs.includes('progress += (target - progress)')
);
check(
  'main.css: loading-bar ::after 扫光',
  /\.loading-bar::after\s*\{[^}]*animation:\s*loadingSweep/.test(css)
);

// ---- b23: 主菜单版本脚注 ----
check(
  'index.html: menu-footer 存在',
  /class="menu-footer"[\s\S]*id="menu-version-info"/.test(html)
);
check(
  'main.js: 填充 menu-version-info',
  mainJs.includes("getElementById('menu-version-info')")
);

// ---- b24: 结算分数 count-up ----
check(
  'ui.js: final-score count-up 动画',
  /showGameOver[\s\S]{0,900}scoreEase[\s\S]{0,400}requestAnimationFrame\(scoreStep\)/.test(uiJs)
);

// ---- b25: icon 按钮 aria-label ----
const iconBtnLabels = ['fs-toggle', 'tb-backpack', 'tb-status', 'tb-fusion', 'tb-shop', 'tb-pause'];
check(
  'index.html: 6 个 icon 按钮 aria-label',
  iconBtnLabels.every((id) => new RegExp(`id="${id}"[^>]*aria-label=`).test(html))
);
check(
  'main.js: shop-lock-btn aria-label',
  /shop-lock-btn[^>]*aria-label=/.test(mainJs)
);

// ---- PWA: manifest 图标 + 颜色 ----
const pngIcons = manifest.icons.filter((i) => i.type === 'image/png');
check(
  'manifest: 192 PNG 图标',
  pngIcons.some((i) => i.sizes === '192x192' && i.purpose === 'any')
);
check(
  'manifest: 512 PNG 图标',
  pngIcons.some((i) => i.sizes === '512x512' && i.purpose === 'any')
);
check(
  'manifest: maskable 512 图标',
  pngIcons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')
);
check(
  'manifest: theme/background #050515',
  manifest.theme_color === '#050515' && manifest.background_color === '#050515'
);
const pngFiles = ['icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];
for (const f of pngFiles) {
  const p = join(ROOT, 'public', f);
  const ok = existsSync(p) && readFileSync(p).subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  check(`public/${f}: 存在且为合法 PNG`, ok);
}

// ---- index.html meta / favicon ----
check('index.html: meta description', /<meta name="description" content=/.test(html));
check('index.html: og:title / og:description / og:image', /og:title/.test(html) && /og:description/.test(html) && /og:image/.test(html));
check('index.html: favicon link', /<link rel="icon"[^>]*href="\/icon\.svg"/.test(html));
check('index.html: apple-touch-icon', /<link rel="apple-touch-icon"[^>]*href="\/icon-192\.png"/.test(html));

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} 断言通过`);
process.exit(failed.length === 0 ? 0 : 1);
