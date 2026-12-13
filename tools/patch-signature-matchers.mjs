/**
 * patch-signature-matchers.mjs — 放宽"按签名精确匹配函数"的门禁判据
 *
 * 迁移到 TS 后所有函数签名都多了类型标注：
 *   _fireWeapon(weaponId, cfg, stats) {
 *   → _fireWeapon(weaponId: any, cfg: any, stats: any) {
 *
 * 有门禁用 `src.indexOf('_fireWeapon(weaponId, cfg, stats) {')` 精确查找，
 * 于是全部失配，报"未提取到 case" —— 但 case 其实都在。
 *
 * 这类判据锁的是**语法糖**，不是行为。统一改成正则：允许参数间有任意
 * 内容（含类型标注与空白）。
 *
 * 用法: node tools/patch-signature-matchers.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOOLS = path.join(root, 'tools');
const DRY = process.argv.includes('--dry');

const SKIP = /^(migrate-|patch-|fix-|dedupe-|scan-|update-|rewire-|add-)/;

/**
 * [文件, 原 indexOf 字符串, 新正则]
 *
 * 换成正则后，`src.search(RE)` 取代 `src.indexOf(str)`。
 */
const EDITS = [
  {
    file: 'verify-content-new.mjs',
    from: "src.indexOf('_fireWeapon(weaponId, cfg, stats) {')",
    to: 'src.search(/_fireWeapon\\s*\\([^)]*\\)\\s*\\{/)',
  },
  {
    file: 'verify-content-ext.mjs',
    from: "weaponsJs.indexOf('_fireWeapon(weaponId, cfg, stats) {')",
    to: 'weaponsJs.search(/_fireWeapon\\s*\\([^)]*\\)\\s*\\{/)',
  },
];

let fixed = 0;
for (const e of EDITS) {
  const abs = path.join(TOOLS, e.file);
  if (!fs.existsSync(abs)) { console.log(`SKIP ${e.file}（不存在）`); continue; }
  let s = fs.readFileSync(abs, 'utf8');
  const before = s;
  if (s.includes(e.from)) {
    s = s.split(e.from).join(e.to);
    if (!DRY) fs.writeFileSync(abs, s);
    console.log(`${DRY ? '[dry] ' : ''}fixed ${e.file}`);
    fixed++;
  } else if (s.includes(e.to)) {
    console.log(`SKIP ${e.file}（已是正则）`);
  } else {
    console.log(`MISS ${e.file}（找不到原判据）`);
  }
}

// ---- 通用：找出其它"indexOf('xxx(...) {')"形态并报告 ----
const generic = /indexOf\('(_?\w+)\(([^)]*)\)\s*\{'\)/g;
const report = [];
for (const f of fs.readdirSync(TOOLS)) {
  if (!f.endsWith('.mjs') || SKIP.test(f)) continue;
  const s = fs.readFileSync(path.join(TOOLS, f), 'utf8');
  const lines = s.split('\n');
  for (let i = 0; i < lines.length; i++) {
    generic.lastIndex = 0;
    if (generic.test(lines[i])) report.push(`${f}:${i + 1}  ${lines[i].trim().slice(0, 90)}`);
  }
}
if (report.length) {
  console.log('\n其它可能的签名精确匹配（需人工确认）：');
  for (const r of report) console.log('  ' + r);
}

console.log(`\n${DRY ? '[dry] 将修改' : '已修改'} ${fixed} 个`);
