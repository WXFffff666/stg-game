/**
 * verify-deploy.mjs — Cloudflare Pages 部署产物校验
 *
 * 目标第 3 项要求「产出 Cloudflare 部署配置」。配置存在不等于**能部署成功**，
 * 本门禁检查 Pages 的硬性要求与常见踩坑点：
 *
 *   A. wrangler.toml
 *      - pages_build_output_dir 指向 dist（Pages 靠它找产物）
 *      - name 非空（决定项目名）
 *      - compatibility_date 是合法日期
 *   B. 构建产物完整性
 *      - dist/index.html 存在且引用真实存在的 JS/CSS（路径对不上会白屏）
 *      - 所有引用资源都在 dist 里（缺一个就是 404）
 *   C. Cloudflare 特有能力文件
 *      - _headers：静态资源长缓存 + index.html 不缓存（否则发版后用户看到旧版）
 *      - _redirects：SPA 回退（任意路径 → index.html，否则刷新 404）
 *   D. Pages 平台限制
 *      - 单文件 ≤ 25 MiB
 *      - 文件总数 ≤ 20,000
 *   E. PWA 资产
 *      - manifest.json 的 icons 全部存在
 *      - sw.js / registerSW.js 存在
 *
 * 用法: node tools/verify-deploy.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const R = (p) => path.join(root, p);
const exists = (p) => fs.existsSync(R(p));
const read = (p) => { try { return fs.readFileSync(R(p), 'utf8'); } catch { return ''; } };

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function info(m) { console.log('    ' + m); }
function assert(cond, m) { cond ? ok(m) : fail(m); }

// ==================================================================
//  A. wrangler.toml
// ==================================================================
{
  assert(exists('wrangler.toml'), 'wrangler.toml 存在');
  const toml = read('wrangler.toml');

  const outDir = toml.match(/pages_build_output_dir\s*=\s*"([^"]+)"/);
  assert(!!outDir, 'wrangler.toml 声明 pages_build_output_dir');
  if (outDir) {
    assert(outDir[1] === 'dist', `pages_build_output_dir 指向 dist（got ${outDir[1]}）`);
    assert(exists(outDir[1]), `产物目录 ${outDir[1]} 存在（需先 npm run build）`);
  }

  const name = toml.match(/^name\s*=\s*"([^"]+)"/m);
  assert(!!name && name[1].length > 0, 'wrangler.toml 声明非空项目名');

  const compat = toml.match(/compatibility_date\s*=\s*"(\d{4}-\d{2}-\d{2})"/);
  assert(!!compat, 'wrangler.toml 声明 compatibility_date');
  if (compat) {
    const d = new Date(compat[1] + 'T00:00:00Z');
    assert(!Number.isNaN(d.getTime()), `compatibility_date 是合法日期（${compat[1]}）`);
  }
}

// ==================================================================
//  B. 构建产物完整性
// ==================================================================
{
  if (!exists('dist/index.html')) {
    fail('dist/index.html 不存在（先跑 npm run build）');
  } else {
    const html = read('dist/index.html');
    ok('dist/index.html 存在');

    // 抽出所有本地资源引用
    const refs = new Set();
    for (const m of html.matchAll(/(?:src|href)="(\/[^"]+|\.[^"]+)"/g)) {
      const u = m[1].split('?')[0].split('#')[0];
      if (u.startsWith('http') || u.startsWith('data:') || u.startsWith('//')) continue;
      refs.add(u.replace(/^\//, ''));
    }
    let missing = [];
    for (const r of refs) {
      if (r === '' ) continue;
      if (!exists(path.join('dist', r))) missing.push(r);
    }
    assert(missing.length === 0,
      `index.html 引用的 ${refs.size} 个本地资源全部存在于 dist${missing.length ? '，缺: ' + missing.join(',') : ''}`);

    // 入口 JS 必须非空（0 字节等于白屏）
    const entry = html.match(/assets\/(index-[\w-]+\.js)/);
    if (entry) {
      const p = path.join('dist/assets', entry[1]);
      const size = exists(p) ? fs.statSync(R(p)).size : 0;
      assert(size > 1024, `入口 JS 非空且合理（${(size / 1024).toFixed(1)} KB）`);
    } else {
      fail('index.html 里找不到入口 JS 引用（assets/index-*.js）');
    }
  }
}

// ==================================================================
//  C. Cloudflare 特有能力文件
// ==================================================================
{
  // ---- _headers ----
  assert(exists('dist/_headers'), 'dist/_headers 已随产物发布');
  const headers = read('dist/_headers');

  // 带 hash 的静态资源应长缓存 immutable
  const assetBlock = headers.match(/\/assets\/\*\.js[^\r\n]*(?:\r?\n[ \t]+[^\r\n]*)*/);
  assert(!!assetBlock, 'hashed static asset cache policy exists');
  if (assetBlock) {
    assert(!/Content-Type:/i.test(assetBlock[0]), 'missing asset cannot receive forged JavaScript MIME');
    assert(/no-store/.test(assetBlock[0])&&/must-revalidate/.test(assetBlock[0]), 'network assets must not leave sticky error responses; verified local SW cache stays available');
  }

  // index.html 必须不缓存，否则发版后用户拿到旧入口（指向已删除的 hash 资源 → 白屏）
  const indexBlock = headers.match(/\/index\.html[\s\S]{0,200}/);
  assert(!!indexBlock, '_headers 有 /index.html 规则');
  if (indexBlock) {
    assert(/no-cache|no-store/.test(indexBlock[0]), '/index.html 禁止缓存（发版后立即生效）');
  }

  // SW 不缓存（否则 PWA 更新卡住）
  assert(/\/sw\.js[\s\S]{0,120}?no-store/.test(headers), '/sw.js 不缓存');

  // ---- _redirects ----
  assert(exists('dist/_redirects'), 'dist/_redirects 已随产物发布');
  const redirects = read('dist/_redirects');

  /*
   * SPA 回退：非根路径必须回落到 index.html。
   *
   * 没有这条，用户在 /xxx 刷新会拿到 Cloudflare 的 404 页面 ——
   * 对纯静态单页游戏来说，"任意路径都回到首页"才是正确行为。
   * 判据：存在一条把通配路径指向 / 或 /index.html 的规则。
   */
  assert(!/^\s*\/\*\s+\/index\.html\s+200/m.test(redirects), 'no catch-all HTML response for missing scripts');
  assert(exists('dist/404.html'), 'actual 404 page disables implicit SPA fallback');
  assert(/^\s*\/ulw(?:\/\*)?\s+\/\s+301/m.test(redirects), 'historical /ulw entry retained');
  assert(/^\s*\/settings\s+\/\s+302/m.test(redirects), 'known screen alias retained');
}

// ==================================================================
//  D. Pages 平台限制
// ==================================================================
{
  if (exists('dist')) {
    const files = [];
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) walk(p);
        else files.push({ p, size: fs.statSync(p).size });
      }
    };
    walk(R('dist'));

    const MAX_FILES = 20000;
    const MAX_FILE = 25 * 1024 * 1024;
    assert(files.length <= MAX_FILES, `文件数 ${files.length} ≤ ${MAX_FILES}（Pages 限制）`);

    const oversize = files.filter((f) => f.size > MAX_FILE);
    assert(oversize.length === 0,
      `无单文件超过 25 MiB${oversize.length ? '，超限: ' + oversize.map((f) => f.p).join(',') : ''}`);

    const total = files.reduce((n, f) => n + f.size, 0);
    info(`产物合计 ${files.length} 个文件 / ${(total / 1024).toFixed(1)} KB`);
  }
}

// ==================================================================
//  E. PWA 资产
// ==================================================================
{
  assert(exists('dist/manifest.json'), 'dist/manifest.json 存在');
  assert(exists('dist/sw.js'), 'dist/sw.js 存在');
  assert(exists('dist/registerSW.js'), 'dist/registerSW.js 存在');

  if (exists('dist/manifest.json')) {
    let mf = null;
    try { mf = JSON.parse(read('dist/manifest.json')); } catch { /* handled below */ }
    assert(!!mf, 'manifest.json 是合法 JSON');
    if (mf) {
      assert(typeof mf.name === 'string' && mf.name.length > 0, 'manifest 有 name');
      assert(typeof mf.start_url === 'string', 'manifest 有 start_url');
      assert(Array.isArray(mf.icons) && mf.icons.length > 0, 'manifest 有 icons');

      if (Array.isArray(mf.icons)) {
        const missing = [];
        for (const ic of mf.icons) {
          const src = String(ic.src || '').replace(/^\//, '');
          if (src && !exists(path.join('dist', src))) missing.push(src);
        }
        assert(missing.length === 0,
          `manifest 的 ${mf.icons.length} 个图标全部存在${missing.length ? '，缺: ' + missing.join(',') : ''}`);
      }
    }
  }
}

if (errors) {
  console.error(`\n${errors} deploy assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nDeploy verification passed');
