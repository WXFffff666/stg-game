/**
 * FACTION_BULLET_MODS 死字段校验 — 枚举全部字段,断言每个存活字段都有运行时读取点。
 * Usage: node tools/verify-faction-bullet-mods.mjs
 *
 * 读取点定义:
 *   - 弹道 mod: 字段名出现在 weapons.js(_fireWeapon) / bullets.js(_create) 的 fm 消费代码
 *   - 玩家 stat: 字段名出现在 player.js / faction-effects.js / main.js 的 stats 读取代码
 *   (config.js / faction-talents / skills.js 里的 effects 声明不算运行时读取点)
 *
 * v3.1.2: 表已迁到 src/data/faction-weapon-mods.ts，改为用真实 tsc 转译装载，
 * 不再是 legacy 的 window 全局脚本。判定逻辑与读取点集合不变。
 *
 * 退出码 0 = 全绿;1 = 存在死字段(需从 FACTION_BULLET_MODS 移除或补消费逻辑)。
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadTsExport, REPO_ROOT } from './lib/data-parity.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const legacy = path.join(root, 'src/legacy');

// 运行时消费文件:在这些文件里出现 = 真实读取点
//
// ⚠️ 这些模块已陆续迁到 TS（v3.1.20~v3.1.28）：
//   weapons.js        → src/engine/weapons.ts
//   bullets.js        → src/engine/bullets.ts
//   player.js         → src/engine/player.ts
//   faction-effects.js→ src/engine/faction-effects.ts
//   main.js           → 仍在 legacy
// 只留 legacy 路径会让所有"只在已迁文件里被读"的字段被判成死字段
// （本轮 chargeRate / dropRateBonus / lowHpBonus / slowAura 就是这么误报的）。
const runtimeFiles = new Set([
  path.join(root, 'src', 'engine', 'weapons.ts'),
  path.join(root, 'src', 'engine', 'bullets.ts'),
  path.join(root, 'src', 'engine', 'player.ts'),
  path.join(root, 'src', 'engine', 'faction-effects.ts'),
  path.join(legacy, 'main.js'),
]);

// ---- 装载新表（真实 tsc 转译）----
const mods = loadTsExport({
  tsPath: 'src/data/faction-weapon-mods.ts',
  exportName: 'FACTION_BULLET_MODS',
});
if (!mods) { console.error('FAIL: FACTION_BULLET_MODS not loaded'); process.exit(1); }
void REPO_ROOT;

// ---- 枚举 config 全部字段 ----
const fields = new Set();
for (const faction of Object.keys(mods)) {
  for (const key of Object.keys(mods[faction])) fields.add(key);
}
console.log(`枚举 FACTION_BULLET_MODS: ${Object.keys(mods).length} 个 faction,${fields.size} 个字段`);

// ---- 扫描 src 全部文件找读取点 ----
function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (/\.(js|ts|html)$/.test(e.name)) out.push(p);
  }
  return out;
}
// 排除表自身（表里当然会写出所有字段名，那不是"读取点"）
const tableFile = path.join(root, 'src', 'data', 'faction-weapon-mods.ts');
const files = walk(root + '/src').filter((f) => f !== tableFile);
const contents = files.map((f) => ({ file: f, text: fs.readFileSync(f, 'utf8') }));

function countOccurrences(text, field) {
  const re = new RegExp('\\b' + field + '\\b', 'g');
  let count = 0;
  while (re.exec(text)) count++;
  return count;
}

// ---- 逐字段分类 ----
let dead = [];
const table = [];
for (const field of [...fields].sort()) {
  let runtimeCount = 0;
  const hitFiles = [];
  for (const { file, text } of contents) {
    const n = countOccurrences(text, field);
    if (n === 0) continue;
    const isRuntime = runtimeFiles.has(file);
    if (isRuntime) runtimeCount += n;
    hitFiles.push(`${path.basename(file)}:${n}${isRuntime ? '' : '(decl)'}`);
  }
  /*
   * 判定"这是弹道修正字段"还是"玩家属性字段"还是"死字段"。
   *
   * v3.1.20：bullets.js 已迁到 src/engine/bullets.ts，所以这里要同时认
   * 两种文件名 —— 只写 bullets.js 会让所有只在 bullets 里被读的字段
   * 被判成 DEAD（本轮 gravityPull 就是这样误报的）。
   */
  const consumedByBulletCode = hitFiles.some((h) =>
    h.startsWith('weapons') || h.startsWith('bullets'));
  const kind = consumedByBulletCode
    ? 'bullet-mod'
    : runtimeCount > 0
      ? 'player-stat'
      : 'DEAD';
  table.push({ field, kind, runtimeCount, hitFiles });
  if (kind === 'DEAD') dead.push(field);
}

// ---- 输出分类表 ----
console.log('\n--- 字段分类 ---');
for (const { field, kind, runtimeCount, hitFiles } of table.sort((a, b) => a.field.localeCompare(b.field))) {
  console.log(`  [${kind}] ${field.padEnd(22)} runtime reads: ${runtimeCount}  files: ${hitFiles.join(', ') || '(none)'}`);
}

// ---- 断言 ----
console.log('\n--- 断言 ---');
let errors = 0;
if (dead.length) {
  console.error(`FAIL: ${dead.length} 个死字段无运行时读取点: ${dead.join(', ')}`);
  errors++;
} else {
  console.log('OK: config 存活字段全部有运行时读取点');
}
// 骨架检查:空 entry 允许(该 faction 效果在 faction-effects HANDLERS),但整条不可删除
const emptyFactions = Object.keys(mods).filter((f) => Object.keys(mods[f]).length === 0);
console.log(`  (info) 无 bullet mod 的空 entry: ${emptyFactions.join(', ') || '(none)'}`);

console.log(errors === 0 ? '\n✔ 全部通过' : `\n✘ ${errors} 项失败`);
process.exit(errors === 0 ? 0 : 1);
