/**
 * patch-items-refs.mjs — 把引用 legacy/items.js 的门禁指向新文件
 *
 * items.js 迁到 src/engine/items.ts（v3.1.22）。相关门禁仍按旧路径读源码
 * 做静态断言，会抛 ENOENT。
 *
 * 两处特别处理：
 *   · LOAD_FILES 列表里的已迁移文件要从 VM 装载列表移除
 *   · 有些门禁把 items.js 与 core.js 一起装进 vm（依赖顺序），
 *     改成从新模块 import 或直接读文本断言
 *
 * 用法: node tools/patch-items-refs.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS = path.join(root, 'tools');
const DRY = process.argv.includes('--dry');

const SKIP = /^(migrate-|patch-|fix-|dedupe-|scan-|update-|rewire-|add-|probe-)/;
const NEW_PATH = 'src/engine/items.ts';

let fixed = 0;
for (const f of fs.readdirSync(TOOLS)) {
  if (!f.endsWith('.mjs') || SKIP.test(f)) continue;
  if (f === 'verify-items.mjs') continue;   // 它故意检查旧文件已删除
  const abs = path.join(TOOLS, f);
  let s = fs.readFileSync(abs, 'utf8');
  const before = s;

  // 1) 路径替换
  s = s.split("'src/legacy/items.js'").join(`'${NEW_PATH}'`);
  s = s.split('"src/legacy/items.js"').join(`"${NEW_PATH}"`);
  s = s.split('src/legacy/items.js').join(NEW_PATH);

  // 2) LOAD_FILES：移除已迁移文件（它不是全局脚本了）
  if (/LOAD_FILES/.test(s)) {
    s = s.replace(/,\s*'src\/engine\/items\.ts'/g, '');
    s = s.replace(/'src\/engine\/items\.ts',\s*/g, '');
  }

  if (s !== before) {
    if (!DRY) fs.writeFileSync(abs, s);
    console.log(`${DRY ? '[dry] ' : ''}fixed ${f}`);
    fixed++;
  }
}
console.log(`\n${DRY ? '[dry] 将修改' : '已修改'} ${fixed} 个`);
