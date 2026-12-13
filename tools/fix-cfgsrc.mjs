/**
 * fix-cfgsrc.mjs — 把残留的 `cfgSrc` 引用补上定义
 *
 * patch-vm-config-gates.mjs 把"读源码 → vm 求值"改成了 loadGameConfig()，
 * 但有些门禁**同时**用 cfgSrc 做文本断言（正则匹配源码），于是 cfgSrc
 * 变成未定义。
 *
 * 这类只需补一行：`const cfgSrc = readGameConfigSource();`
 * 不能简单地再 readFileSync 旧路径（文件已迁走）。
 *
 * 用法: node tools/fix-cfgsrc.mjs [--dry]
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

  // 用了 cfgSrc 但没有定义
  const usesCfgSrc = /\bcfgSrc\b/.test(s);
  const definesCfgSrc = /const cfgSrc\s*=/.test(s);
  if (!usesCfgSrc || definesCfgSrc) continue;

  // 找到使用 cfgSrc 的第一行，在它之前插入定义
  const lines = s.split('\n');
  let at = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/\bcfgSrc\b/.test(lines[i]) && !/^\s*\/\//.test(lines[i])) { at = i; break; }
  }
  if (at < 0) continue;

  const indent = (lines[at].match(/^\s*/) || [''])[0];
  lines.splice(at, 0,
    `${indent}// 配置源码文本（用于静态断言）。config 已迁到 src/data/game-config.ts，`,
    `${indent}// 通过共享加载器取，避免各门禁自己拼路径。`,
    `${indent}const cfgSrc = readGameConfigSource();`);
  s = lines.join('\n');

  // 确保有 import
  if (!s.includes('readGameConfigSource') || !/from '\.\/load-game-config\.mjs'/.test(s)) {
    const imports = [...s.matchAll(/^import[^\n]*;$/gm)];
    const imp = "import { readGameConfigSource } from './load-game-config.mjs';";
    if (imports.length) {
      const last = imports[imports.length - 1];
      const pos = last.index + last[0].length;
      s = s.slice(0, pos) + '\n' + imp + s.slice(pos);
    } else {
      s = imp + '\n' + s;
    }
  }

  if (!DRY) fs.writeFileSync(abs, s);
  console.log(`${DRY ? '[dry] ' : ''}fixed ${f}`);
  fixed++;
}
console.log(`\n${DRY ? '[dry] 将修正' : '已修正'} ${fixed} 个脚本`);
