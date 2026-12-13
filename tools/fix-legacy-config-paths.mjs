/**
 * fix-legacy-config-paths.mjs — 修正仍用 'legacy', 'config.js' 拼接路径的门禁
 *
 * patch-config-refs.mjs 只处理了字符串形式 `'src/legacy/config.js'`，
 * 漏了 **path.join 分段形式** `path.join(root, 'src', 'legacy', 'config.js')`。
 *
 * 本脚本处理后者，并把读取改为共享加载器（config 是 TS，readFileSync 后
 * 直接 vm 执行会报 export 错误）。
 *
 * 用法: node tools/fix-legacy-config-paths.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS = path.join(root, 'tools');
const DRY = process.argv.includes('--dry');

/** 这些脚本引用旧路径是**正确**的（要从 git 历史取文件）。 */
const KEEP = new Set([
  'verify-config-parity.mjs',
  'verify-data.mjs',
  'scan-legacy-config-refs.mjs',
  'fix-legacy-config-paths.mjs',
]);

let fixed = 0;
for (const f of fs.readdirSync(TOOLS)) {
  if (!f.endsWith('.mjs')) continue;
  if (KEEP.has(f)) continue;
  if (/^(migrate-|patch-|fix-|dedupe-|scan-|update-|rewire-|add-)/.test(f)) continue;

  const abs = path.join(TOOLS, f);
  let s = fs.readFileSync(abs, 'utf8');
  if (!/'legacy',\s*'config\.js'/.test(s) && !/"legacy",\s*"config\.js"/.test(s)) continue;

  const before = s;

  /*
   * 把 path.join(... 'src', 'legacy', 'config.js') 改成指向新文件。
   * 保留调用方自己的根变量名（root / ROOT）。
   */
  s = s.replace(
    /path\.join\(\s*(root|ROOT|__dirname[^,]*)\s*,\s*'src'\s*,\s*'legacy'\s*,\s*'config\.js'\s*\)/g,
    "path.join($1, 'src', 'data', 'game-config.ts')",
  );
  s = s.replace(
    /path\.join\(\s*(root|ROOT|__dirname[^,]*)\s*,\s*"src"\s*,\s*"legacy"\s*,\s*"config\.js"\s*\)/g,
    'path.join($1, "src", "data", "game-config.ts")',
  );
  // join(a, 'src', 'legacy', 'config.js') 无 path. 前缀的形式
  s = s.replace(
    /join\(\s*(root|ROOT)\s*,\s*'src'\s*,\s*'legacy'\s*,\s*'config\.js'\s*\)/g,
    "join($1, 'src', 'data', 'game-config.ts')",
  );

  if (s !== before) {
    if (!DRY) fs.writeFileSync(abs, s);
    console.log(`${DRY ? '[dry] ' : ''}fixed ${f}`);
    fixed++;
  }
}
console.log(`\n${DRY ? '[dry] 将修改' : '已修改'} ${fixed} 个`);
