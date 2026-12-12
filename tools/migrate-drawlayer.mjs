/**
 * migrate-drawlayer.mjs — 把 legacy 的 drawLayer 字面量改为层表派生
 *
 * 背景：`drawLayer` 散落在 18 处赋值里，是"层由 kind 唯一派生"假设失败的根源。
 * 本脚本把其中**能静态确定 subtype** 的 8 处改为经 `window.__layerBinding`
 * 从 LayerTable 取值，消除硬编码字面量。
 *
 * 刻意**不改**的部分（这些的层确实依赖实例数据或调用方参数）：
 *   bullets.js:51      `props.drawLayer` 由调用方传入（武器配置驱动）
 *   bullets.js:760/950 拖尾粒子继承父子弹层 / 固定 6
 *   particles.js:29/80 `config.drawLayer` 逐实例决定
 *   particles.js:984/994 武器尾迹按 weaponId 二选一（1 或 4）
 *   particles.js:1162  背景星固定 0
 *   保留它们是为了**不改变运行时行为** —— 本轮目标是"单一事实源 + 可校验"，
 *   不是"把所有层都变成静态"。这些剩余点由 layer-binding 的 verify 覆盖。
 *
 * 用法: node tools/migrate-drawlayer.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DRY = process.argv.includes('--dry');

/** [文件, 行号提示, 原字面量, subtype 名, 回落值] */
const EDITS = [
  ['src/legacy/enemies.js', 175, 'this.drawLayer = 3;', 'Enemy', 3],
  ['src/legacy/enemies.js', 8550, 'this.drawLayer = 1;', 'DamageZone', 1],
  ['src/legacy/enemies.js', 8609, 'this.drawLayer = 2;', 'Destructible', 2],
  ['src/legacy/items.js', 473, 'this.drawLayer = 1;', 'Item', 1],
  ['src/legacy/items.js', 1166, 'this.drawLayer = 4;', '_WingmanDrone', 4],
  ['src/legacy/player.js', 1565, 'this.drawLayer = 5;', 'Player', 5],
  ['src/legacy/weapons.js', 1796, 'this.drawLayer = 4;', 'OrbitalDrone', 4],
  ['src/legacy/weapons.js', 1919, 'this.drawLayer = 6;', 'ArcParticle', 6],
];

function replacement(subtype, fallback) {
  return [
    `this.drawLayer = window.__layerBinding`,
    `      ? window.__layerBinding.layerFor(this, '${subtype}')`,
    `      : ${fallback};`,
  ].join('');
}

let applied = 0;
for (const [rel, lineHint, from, subtype, fallback] of EDITS) {
  const abs = path.join(root, rel);
  const lines = fs.readFileSync(abs, 'utf8').split('\n');

  // 在行号附近 ±4 行内找，避开同名赋值（同类文件里可能有多处相同字面量）
  let hit = -1;
  for (let i = Math.max(0, lineHint - 4); i < Math.min(lines.length, lineHint + 4); i++) {
    if (lines[i].trim() === from) { hit = i; break; }
  }
  if (hit < 0) {
    console.log(`MISS  ${rel}:${lineHint}  ${from}`);
    continue;
  }
  const indent = lines[hit].match(/^\s*/)[0];
  lines[hit] = indent + replacement(subtype, fallback);
  applied++;
  console.log(`${DRY ? '[dry] ' : ''}OK    ${rel}:${hit + 1}  → layerFor('${subtype}')`);
  if (!DRY) fs.writeFileSync(abs, lines.join('\n'));
}

console.log(`\n${DRY ? '[dry] 将' : '已'}改写 ${applied}/${EDITS.length} 处`);
