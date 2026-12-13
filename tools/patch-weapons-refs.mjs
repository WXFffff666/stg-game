/**
 * patch-weapons-refs.mjs — 把引用 legacy/weapons.js 的门禁指向新文件
 *
 * weapons.js 迁到 src/engine/weapons.ts（v3.1.21）。约 12 个门禁仍按旧路径
 * 读源码做静态断言，会抛 ENOENT。
 *
 * 各门禁的断言内容本身仍然有效（检查某个方法/字段存在），只是文件位置变了。
 *
 * 另外两处需要特别处理：
 *   · bench-soak / probe-invisible-bullets 的 LOAD_FILES 列表 —— 已迁移的
 *     文件要从 VM 装载列表移除（它们不再是全局脚本）
 *   · verify-layer-binding 的构造类清单 —— 路径换新，类名不变
 *
 * 用法: node tools/patch-weapons-refs.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS = path.join(root, 'tools');
const DRY = process.argv.includes('--dry');

const SKIP = /^(migrate-|patch-|fix-|dedupe-|scan-|update-|rewire-|add-)/;
const NEW_PATH = 'src/engine/weapons.ts';

let fixed = 0;
for (const f of fs.readdirSync(TOOLS)) {
  if (!f.endsWith('.mjs') || SKIP.test(f)) continue;
  if (f === 'verify-weapons.mjs') continue;   // 它故意检查旧文件已删除
  const abs = path.join(TOOLS, f);
  let s = fs.readFileSync(abs, 'utf8');
  const before = s;

  // 1) 简单路径替换（三种写法）
  s = s.split("'src/legacy/weapons.js'").join(`'${NEW_PATH}'`);
  s = s.split('"src/legacy/weapons.js"').join(`"${NEW_PATH}"`);
  s = s.split("src/legacy/weapons.js").join(NEW_PATH);

  // 2) LOAD_FILES 列表：把已迁移文件从列表里移除
  if (/LOAD_FILES/.test(s)) {
    s = s.replace(/,\s*'\.\.\/?src\/engine\/weapons\.ts'/g, '');
    s = s.replace(/'src\/engine\/weapons\.ts',\s*/g, '');
    s = s.replace(/,\s*'src\/engine\/weapons\.ts'/g, '');
    // 也移除原来列表里的 legacy/weapons.js（第 1 步已经改成新路径）
    s = s.replace(/,\s*'src\/legacy\/weapons\.js'/g, '');
    s = s.replace(/'src\/legacy\/weapons\.js',\s*/g, '');
  }

  if (s !== before) {
    if (!DRY) fs.writeFileSync(abs, s);
    console.log(`${DRY ? '[dry] ' : ''}fixed ${f}`);
    fixed++;
  }
}
console.log(`\n${DRY ? '[dry] 将修改' : '已修改'} ${fixed} 个`);
