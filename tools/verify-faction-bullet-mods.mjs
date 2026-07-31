/**
 * FACTION_BULLET_MODS 死字段校验 — 枚举 config 全部字段,断言每个存活字段都有运行时读取点。
 * Usage: node tools/verify-faction-bullet-mods.mjs
 *
 * 读取点定义:
 *   - 弹道 mod: 字段名出现在 weapons.js(_fireWeapon) / bullets.js(_create) 的 fm 消费代码
 *   - 玩家 stat: 字段名出现在 player.js / faction-effects.js / main.js 的 stats 读取代码
 *   (config.js / faction-talents.js / skills.js 里的 effects 声明不算运行时读取点)
 *
 * 退出码 0 = 全绿;1 = 存在死字段(需从 FACTION_BULLET_MODS 移除或补消费逻辑)。
 */
import vm from 'vm';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const legacy = path.join(root, 'src/legacy');
const configFile = path.join(legacy, 'faction-weapon-mods.js');

// 运行时消费文件:在这些文件里出现 = 真实读取点
const runtimeFiles = new Set([
  path.join(legacy, 'weapons.js'),
  path.join(legacy, 'bullets.js'),
  path.join(legacy, 'player.js'),
  path.join(legacy, 'faction-effects.js'),
  path.join(legacy, 'main.js'),
]);

// ---- 加载 faction-weapon-mods.js 到 vm 沙箱,提取 FACTION_BULLET_MODS ----
const sandbox = { window: {} };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(configFile, 'utf8'), sandbox, { filename: 'faction-weapon-mods.js' });

const mods = sandbox.window.FACTION_BULLET_MODS;
if (!mods) { console.error('FAIL: window.FACTION_BULLET_MODS not loaded'); process.exit(1); }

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
const files = walk(root + '/src').filter((f) => f !== configFile);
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
  const kind = hitFiles.some((h) => h.startsWith('weapons.js') || h.startsWith('bullets.js'))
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
