/**
 * patch-particles-refs.mjs — 把引用了 legacy/particles.js 的门禁指向新文件
 *
 * 一次性维护脚本（保留以备复查）：粒子迁到 src/engine/particles.ts 后，
 * 有 3 个门禁仍按旧路径读取源码，会误报"未找到定义"。
 *
 * 注意 implosion 的签名也变了：`implosion: function(x, y)` →
 * `implosion(x: any, y: any)`（对象方法简写 + 类型标注）。只换路径不换签名
 * 仍然找不到，所以两处都要改。
 *
 * 用法: node tools/patch-particles-refs.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DRY = process.argv.includes('--dry');

const EDITS = [
  {
    file: 'tools/verify-freeze-residue.mjs',
    // 路径 + 方法签名（对象简写后形如 `implosion(x: any, y: any)`）
    subs: [
      ['src/legacy/particles.js', 'src/engine/particles.ts'],
      ['implosion: function(x, y)', 'implosion(x: any, y: any)'],
    ],
  },
  {
    file: 'tools/verify-layer-binding.mjs',
    subs: [
      ["file: 'src/legacy/particles.js'", "file: 'src/engine/particles.ts'"],
    ],
  },
  {
    file: 'tools/bench-soak.mjs',
    // 已迁移的文件从 VM 装载列表移除
    subs: [
      ["'src/legacy/homing.js', 'src/legacy/core.js', 'src/legacy/particles.js',",
        "'src/legacy/core.js',"],
      ["'src/legacy/enemies.js', 'src/legacy/obstacles.js', 'src/legacy/items.js',",
        "'src/legacy/enemies.js', 'src/legacy/items.js',"],
    ],
  },
];

let total = 0;
for (const e of EDITS) {
  const abs = path.join(root, e.file);
  let s = fs.readFileSync(abs, 'utf8');
  let changed = 0;
  for (const [from, to] of e.subs) {
    if (s.includes(from)) { s = s.split(from).join(to); changed++; }
  }
  if (changed) {
    if (!DRY) fs.writeFileSync(abs, s);
    console.log(`${DRY ? '[dry] ' : ''}${e.file}: ${changed}/${e.subs.length} 处替换`);
    total += changed;
  } else {
    console.log(`${e.file}: 无需改动`);
  }
}
console.log(`\n${DRY ? '[dry] 将' : '已'}替换 ${total} 处`);
