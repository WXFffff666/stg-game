/**
 * patch-config-refs.mjs — 把引用了 legacy/config.js 的门禁指向新文件
 *
 * config.js 迁到 src/data/game-config.ts（v3.1.19）后，约 30 个门禁仍按
 * 旧路径读取源码做静态断言，会全部报"未找到 XXX"。
 *
 * 这些门禁的断言内容**本身仍然有效**（它们检查的是配置表里有某个字段），
 * 只是文件位置变了。所以只换路径，不改断言逻辑。
 *
 * 匹配的三种写法（都是实际存在的）：
 *   path.join(root, 'src/legacy/config.js')
 *   'src/legacy/config.js'
 *   path.join(SRC, 'config.js')   ← SRC 已指向 src/legacy 的
 *
 * 用法: node tools/patch-config-refs.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS = path.join(root, 'tools');
const DRY = process.argv.includes('--dry');

/** 这些脚本是迁移工具本身，不该被改。 */
const SKIP = new Set([
  'patch-config-refs.mjs',
  'migrate-config.mjs',
  'verify-config-parity.mjs',
  'add-config-shim.mjs',
  'rewire-runtime-globals.mjs',
]);

const files = fs.readdirSync(TOOLS).filter((f) => f.endsWith('.mjs') && !SKIP.has(f));

let changed = 0;
const report = [];

for (const f of files) {
  const abs = path.join(TOOLS, f);
  let src = fs.readFileSync(abs, 'utf8');
  const before = src;

  // 1. 完整路径写法
  src = src.split("path.join(root, 'src/legacy/config.js')")
    .join("path.join(root, 'src/data/game-config.ts')");
  src = src.split('path.join(root, "src/legacy/config.js")')
    .join('path.join(root, "src/data/game-config.ts")');

  // 2. 相对路径字符串
  src = src.split("'src/legacy/config.js'").join("'src/data/game-config.ts'");
  src = src.split('"src/legacy/config.js"').join('"src/data/game-config.ts"');

  // 3. `path.join(SRC, 'config.js')` 且 SRC 指向 legacy 的
  //
  //    ⚠️ 各脚本的根变量名不统一：有的是 `root`（小写），有的是 `ROOT`（大写），
  //    还有的定义成 `SRC = path.join(ROOT, 'src', 'legacy')`。
  //    替换时必须用**该脚本自己有的**变量名，否则会写出 `root is not defined`
  //    （本轮踩过：4 个脚本用了 ROOT 而我写了 root）。
  if (/const SRC\s*=\s*path\.join\((?:root|ROOT|__dirname[^)]*)\)?[^;]*'legacy'\)/.test(src) ||
      /const SRC\s*=\s*path\.join\([^)]*"src",\s*"legacy"\)/.test(src)) {
    const rootVar = /const ROOT\s*=/.test(src) ? 'ROOT' : 'root';
    src = src.split("path.join(SRC, 'config.js')").join(`path.join(${rootVar}, 'src/data/game-config.ts')`);
    src = src.split('path.join(SRC, "config.js")').join(`path.join(${rootVar}, "src/data/game-config.ts")`);
  }

  if (src !== before) {
    if (!DRY) fs.writeFileSync(abs, src);
    const n = before.split('legacy/config.js').length - 1;
    report.push(`${DRY ? '[dry] ' : ''}${f}（${n} 处）`);
    changed++;
  }
}

console.log(report.join('\n'));
console.log(`\n${DRY ? '[dry] 将修改' : '已修改'} ${changed} 个门禁脚本`);
