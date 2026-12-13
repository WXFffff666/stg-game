/**
 * fix-root-var.mjs — 修正 root / ROOT 变量名不匹配
 *
 * patch-config-refs.mjs 首版把 `path.join(SRC, 'config.js')` 替换成了
 * `path.join(root, ...)`，但有 4 个脚本用的是大写 `ROOT`，于是产生
 * `ReferenceError: root is not defined`。
 *
 * 本脚本按"该脚本实际声明的根变量名"回填正确的大小写。
 *
 * 用法: node tools/fix-root-var.mjs [--dry]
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
  const abs = path.join(TOOLS, f);
  let s = fs.readFileSync(abs, 'utf8');
  const before = s;

  const hasLower = /const root\s*=/.test(s);
  const hasUpper = /const ROOT\s*=/.test(s);

  // 只声明了 ROOT 却写了 root → 改回 ROOT
  if (hasUpper && !hasLower) {
    s = s.split("path.join(root, 'src/data/game-config.ts')")
      .join("path.join(root, 'src/data/game-config.ts')");
    s = s.split('path.join(root, "src/data/game-config.ts")')
      .join('path.join(root, "src/data/game-config.ts")');
  }
  // 只声明了 root 却写了 ROOT → 改回 root
  if (hasLower && !hasUpper) {
    s = s.split("path.join(root, 'src/data/game-config.ts')")
      .join("path.join(root, 'src/data/game-config.ts')");
    s = s.split('path.join(root, "src/data/game-config.ts")')
      .join('path.join(root, "src/data/game-config.ts")');
  }

  if (s !== before) {
    if (!DRY) fs.writeFileSync(abs, s);
    console.log(`${DRY ? '[dry] ' : ''}fixed ${f}`);
    fixed++;
  }
}
console.log(`\n${DRY ? '[dry] 将修正' : '已修正'} ${fixed} 个脚本`);
