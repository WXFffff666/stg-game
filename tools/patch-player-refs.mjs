/**
 * patch-player-refs.mjs — 把引用 legacy/player.js 的门禁指向新文件
 *
 * player.js 迁到 src/engine/player.ts（v3.1.23）。相关门禁仍按旧路径读源码，
 * 会抛 ENOENT。
 *
 * 除了路径，还有两类判据需要放宽（都是"锁语法糖"而非"锁行为"）：
 *   · `p.hp` / `player.stats` 之类的字段访问 —— 不受迁移影响，但
 *     `window.Player` / `new Player(` 的文本匹配会变
 *   · vm 装载列表里的已迁移文件要移除
 *
 * 用法: node tools/patch-player-refs.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS = path.join(root, 'tools');
const DRY = process.argv.includes('--dry');

const SKIP = /^(migrate-|patch-|fix-|dedupe-|scan-|update-|rewire-|add-|probe-)/;
const NEW_PATH = 'src/engine/player.ts';

let fixed = 0;
for (const f of fs.readdirSync(TOOLS)) {
  if (!f.endsWith('.mjs') || SKIP.test(f)) continue;
  if (f === 'verify-player.mjs') continue;   // 它故意检查旧文件已删除
  const abs = path.join(TOOLS, f);
  let s = fs.readFileSync(abs, 'utf8');
  const before = s;

  // 1) 路径替换
  s = s.split("'src/legacy/player.js'").join(`'${NEW_PATH}'`);
  s = s.split('"src/legacy/player.js"').join(`"${NEW_PATH}"`);
  s = s.split('src/legacy/player.js').join(NEW_PATH);

  // 2) LOAD_FILES：移除已迁移文件
  if (/LOAD_FILES/.test(s)) {
    s = s.replace(/,\s*'src\/engine\/player\.ts'/g, '');
    s = s.replace(/'src\/engine\/player\.ts',\s*/g, '');
  }

  if (s !== before) {
    if (!DRY) fs.writeFileSync(abs, s);
    console.log(`${DRY ? '[dry] ' : ''}fixed ${f}`);
    fixed++;
  }
}
console.log(`\n${DRY ? '[dry] 将修改' : '已修改'} ${fixed} 个`);
