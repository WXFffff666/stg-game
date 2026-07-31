/**
 * 性能静态断言校验 (W5-48)
 * 断言:
 *   1. core.js 无 indexOf 热路径 — 每个 `.indexOf(` 必须带 fallback 回退注释(允许回退路径)
 *   2. items.js 无每帧渐变创建 — 每个 createRadialGradient 必须走 _gradientCache 缓存守卫;且无 shadowBlur
 *   3. 全局无 window._pending* 残留
 * Usage: node tools/verify-perf.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const read = (p) => {
  try { return fs.readFileSync(path.join(root, p), 'utf8'); }
  catch { return ''; }
};

let errors = 0;
function fail(msg) { console.error('FAIL:', msg); errors++; }
function ok(msg) { console.log('OK:', msg); }

// --- 1. core.js indexOf 热路径 ---
{
  const src = read('src/legacy/core.js');
  const lines = src.split('\n');
  let hot = 0;
  lines.forEach((l, i) => {
    if (l.includes('.indexOf(') && !l.includes('// fallback:')) {
      fail(`core.js:${i + 1} indexOf 热路径缺少 fallback 注释: ${l.trim()}`);
      hot++;
    }
  });
  const total = lines.filter((l) => l.includes('.indexOf(')).length;
  if (hot === 0 && total > 0) ok(`core.js ${total} 处 indexOf 均带 fallback 回退注释`);
  if (total === 0) ok('core.js 无 indexOf 调用');
}

// --- 2. items.js 每帧渐变 / shadowBlur ---
{
  const src = read('src/legacy/items.js');
  // 2a. createRadialGradient 必须被 _gradientCache 缓存守卫包裹
  const grads = [...src.matchAll(/createRadialGradient\s*\(/g)];
  let unguarded = 0;
  for (const g of grads) {
    const before = src.slice(Math.max(0, g.index - 400), g.index);
    const after = src.slice(g.index, g.index + 400);
    const hasRead = /_gradientCache\.\w+\s*;/.test(before);   // var grad = _gradientCache.coin;
    const hasGuard = /if\s*\(!grad\)/.test(before);            // if (!grad) { ... createRadialGradient
    const hasWrite = /_gradientCache\.\w+\s*=\s*grad/.test(after); // _gradientCache.coin = grad;
    if (!(hasRead && hasGuard && hasWrite)) {
      fail(`items.js 每帧渐变未被 _gradientCache 缓存守卫 (字符 ${g.index}): read=${hasRead} guard=${hasGuard} write=${hasWrite}`);
      unguarded++;
    }
  }
  if (unguarded === 0) ok(`items.js ${grads.length} 处 createRadialGradient 均缓存(每帧不重建)`);
  // 2b. shadowBlur
  const blurs = src.match(/shadowBlur/g);
  if (blurs) fail(`items.js 存在 ${blurs.length} 处 shadowBlur`);
  else ok('items.js 无 shadowBlur');
}

// --- 3. 无 window._pending* 全局 ---
{
  const walk = (dir, acc = []) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, acc);
      else if (/\.(js|ts)$/.test(e.name)) acc.push(p);
    }
    return acc;
  };
  const files = walk(path.join(root, 'src'));
  const re = /window\._pending|window\[['"]_pending/g;
  let found = 0;
  for (const f of files) {
    const lines = read(path.relative(root, f).replace(/\\/g, '/')).split('\n');
    lines.forEach((l, i) => {
      if (re.test(l)) { fail(`${path.basename(f)}:${i + 1} window._pending* 全局残留: ${l.trim()}`); found++; }
    });
  }
  if (found === 0) ok('无 window._pending* 全局残留');
}

console.log(errors ? `\n${errors} perf verification error(s)` : '\nPerf verification passed');
process.exit(errors ? 1 : 0);
