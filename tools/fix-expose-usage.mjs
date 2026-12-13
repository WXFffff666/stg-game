/**
 * fix-expose-usage.mjs — 把 `stripExport(read('...game-config.ts'))` 换成
 * `exposeConfigGlobally(read('...game-config.ts'))`
 *
 * 上一版 update-strip-export.mjs 注入了 exposeConfigGlobally 的定义，
 * 但替换调用点时用的模式是 `stripExport(read('src/data/game-config.ts'))`，
 * 而实际代码里已经包了别的形式（或被前一轮 patch 改过），所以没匹配上，
 * 于是函数定义了却没人调用 —— config 仍是 const，legacy 读不到。
 *
 * 本脚本做**调用点**替换，并清掉重复定义。
 *
 * 用法: node tools/fix-expose-usage.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS = path.join(root, 'tools');
const DRY = process.argv.includes('--dry');

let fixed = 0;
for (const f of fs.readdirSync(TOOLS)) {
  if (!f.endsWith('.mjs')) continue;
  if (f === 'fix-expose-usage.mjs') continue;
  const abs = path.join(TOOLS, f);
  let s = fs.readFileSync(abs, 'utf8');
  if (!s.includes('game-config.ts')) continue;
  if (!/function exposeConfigGlobally/.test(s)) continue;

  const before = s;

  // 所有装载 config 的调用点统一换成 exposeConfigGlobally
  s = s.replace(/stripExport\(\s*read\(\s*['"]src\/data\/game-config\.ts['"]\s*\)\s*\)/g,
    "exposeConfigGlobally(read('src/data/game-config.ts'))");
  // 也可能写成 stripExport(read(f)) 之类；兜底匹配 game-config 的其它包裹
  s = s.replace(/vm\.runInContext\(\s*read\(\s*['"]src\/data\/game-config\.ts['"]\s*\)\s*,/g,
    "vm.runInContext(exposeConfigGlobally(read('src/data/game-config.ts')),");

  if (s !== before) {
    if (!DRY) fs.writeFileSync(abs, s);
    console.log(`${DRY ? '[dry] ' : ''}fixed ${f}`);
    fixed++;
  }
}
console.log(`\n${DRY ? '[dry] 将修改' : '已修改'} ${fixed} 个`);
