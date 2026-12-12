/**
 * verify-bundle-budget.mjs — 构建产物资源预算门禁
 *
 * 为什么需要它: v3 的 Vite 从很久前就在警告
 *   "Some chunks are larger than 500 kB after minification"
 * 连续 6 个版本没人处理，最后单 chunk 到 1.3 MB（gzip 320 KB）。
 * 后果不是 CF 的限额（Pages 允许 20000 文件 / 单文件 25 MiB，都远未触及），
 * 而是**首帧成本**: 浏览器必须先下载并解析整个 1.3 MB 才显示菜单。
 *
 * 拆包后语义: 入口 chunk(index-*.js) 只含加载屏 + 设备检测 + 错误处理，
 * 必须极小；游戏体放在 runtime-*.js，允许大但要有上限。因此分别设预算。
 *
 * 本门禁把"首帧成本"变成构建期可失败的数值:
 *   1. 存在 index-*.js 入口 chunk，且它是一个"薄"入口
 *   2. 入口 chunk gzip ≤ ENTRY_BUDGET_KB（默认 30 KB —— 首帧硬成本）
 *   3. 任一 chunk gzip ≤ CHUNK_BUDGET_KB（默认 400 KB）
 *   4. CSS gzip ≤ CSS_BUDGET_KB（默认 40 KB）
 *   5. 产物总 gzip ≤ TOTAL_BUDGET_KB（默认 420 KB）
 *
 * 预算是"超了就失败"，不是"超了就警告" —— 警告在 6 个版本里被无视过。
 *
 * 用法:
 *   node tools/verify-bundle-budget.mjs                 # 用默认预算检查 dist/
 *   node tools/verify-bundle-budget.mjs --entry 40      # 覆盖入口预算
 *   node tools/verify-bundle-budget.mjs --report-only   # 只报告不失败（本地调试用）
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

function arg(name, fallback) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 && process.argv[i + 1] ? Number(process.argv[i + 1]) : fallback;
}
const REPORT_ONLY = process.argv.includes('--report-only');

const BUDGET = {
  entry: arg('entry', 30) * 1024,
  chunk: arg('chunk', 400) * 1024,
  css: arg('css', 40) * 1024,
  total: arg('total', 420) * 1024,
};

let errors = 0;
function fail(msg) { console.error('FAIL:', msg); errors++; }
function ok(msg) { console.log('OK:', msg); }

if (!fs.existsSync(dist)) {
  console.error('FAIL: dist/ 不存在，请先 npm run build');
  process.exit(1);
}

function gzipSize(buf) {
  return zlib.gzipSync(buf, { level: 9 }).length;
}

function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

const files = walk(dist).filter((p) => !p.endsWith('.map'));
const assets = files.filter((p) => p.includes(path.sep + 'assets' + path.sep));

const jsChunks = assets.filter((p) => p.endsWith('.js'));
const cssChunks = assets.filter((p) => p.endsWith('.css'));

if (!jsChunks.length) fail('dist/assets 下没有任何 JS chunk');
if (!cssChunks.length) fail('dist/assets 下没有任何 CSS（样式未打包？）');

// 入口 chunk：名为 index-*.js 的那个
const entryChunk = jsChunks.find((p) => /(^|\/)index-[\w-]+\.js$/.test(p.replace(/\\/g, '/')));

const fmt = (n) => (n / 1024).toFixed(1) + ' KB';

console.log('--- JS chunks ---');
let totalGzip = 0;
for (const p of jsChunks) {
  const buf = fs.readFileSync(p);
  const gz = gzipSize(buf);
  totalGzip += gz;
  const isEntry = p === entryChunk;
  const label = path.basename(p) + (isEntry ? '  [entry]' : '');
  console.log(`  ${label.padEnd(34)} raw ${fmt(buf.length).padStart(10)}  gzip ${fmt(gz).padStart(9)}`);
  if (isEntry && gz > BUDGET.entry) {
    fail(`入口 chunk gzip ${fmt(gz)} 超过预算 ${fmt(BUDGET.entry)}（首帧要先解析这么多）`);
  }
  if (gz > BUDGET.chunk) {
    fail(`${path.basename(p)} gzip ${fmt(gz)} 超过单 chunk 预算 ${fmt(BUDGET.chunk)}`);
  }
}

console.log('--- CSS chunks ---');
for (const p of cssChunks) {
  const buf = fs.readFileSync(p);
  const gz = gzipSize(buf);
  totalGzip += gz;
  console.log(`  ${path.basename(p).padEnd(34)} raw ${fmt(buf.length).padStart(10)}  gzip ${fmt(gz).padStart(9)}`);
  if (gz > BUDGET.css) {
    fail(`${path.basename(p)} gzip ${fmt(gz)} 超过 CSS 预算 ${fmt(BUDGET.css)}`);
  }
}

// HTML 与其它资源也算进总量
for (const p of files) {
  if (assets.includes(p)) continue;
  if (!/\.(html|json|js|css|svg)$/.test(p)) continue;
  const gz = gzipSize(fs.readFileSync(p));
  totalGzip += gz;
}

console.log('--- 汇总 ---');
console.log(`  产物文件数 ${files.length}（CF Pages 上限 20000）`);
console.log(`  总 gzip  ${fmt(totalGzip)}  预算 ${fmt(BUDGET.total)}`);

if (entryChunk) {
  const gz = gzipSize(fs.readFileSync(entryChunk));
  if (gz <= BUDGET.entry) ok(`入口 chunk gzip ${fmt(gz)} ≤ 预算 ${fmt(BUDGET.entry)}`);
  else fail(`入口 chunk gzip ${fmt(gz)} 超过预算 ${fmt(BUDGET.entry)}`);
} else {
  fail('未找到入口 chunk（index-*.js）');
}

if (totalGzip > BUDGET.total) {
  fail(`总 gzip ${fmt(totalGzip)} 超过预算 ${fmt(BUDGET.total)}`);
} else {
  ok(`总 gzip ${fmt(totalGzip)} ≤ ${fmt(BUDGET.total)}`);
}

// CF 单文件上限
const tooBig = files.filter((p) => fs.statSync(p).size > 25 * 1024 * 1024);
if (tooBig.length) fail(`有文件超过 CF 单文件 25 MiB 上限: ${tooBig.map((p) => path.basename(p)).join(', ')}`);
else ok('无文件触及 CF 单文件 25 MiB 上限');

if (errors && !REPORT_ONLY) {
  console.error(`\n${errors} bundle budget violation(s) — 构建产物超出首帧预算`);
  console.error('提示: 按环拆 chunk（见 docs/ARCHITECTURE-v4.md §10.2），或用 --report-only 先看分布');
  process.exit(1);
}
if (errors && REPORT_ONLY) {
  console.log(`\n[report-only] ${errors} 项超预算（未按失败处理）`);
  process.exit(0);
}
console.log('\nBundle budget passed');
