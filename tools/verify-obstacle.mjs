/**
 * verify-obstacle.mjs — 障碍物系统校验 (T40)
 *
 * 断言 src/legacy/obstacles.js:
 *  1. Obstacle 构造器(function Obstacle(opts, y, radius, hp), 兼容新旧签名);
 *  2. ObstacleSpawner.spawnField(waveNumber[, count]) 波次生成方法;
 *  3. 触碰伤害字段 this.damageOnTouch(默认 COLLISION_DAMAGE)与
 *     触碰冷却字段 this.touchCooldownMs(默认 1000ms)赋值存在;
 *  4. Obstacle.update 内玩家触碰伤害自包含(不依赖 main.js 碰撞网格)。
 *
 * 用法: node tools/verify-obstacle.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => {
  try { return fs.readFileSync(path.join(root, p), 'utf8'); }
  catch { return ''; }
};

let errors = 0;
function fail(msg) { console.error('FAIL:', msg); errors++; }
function ok(msg) { console.log('OK:', msg); }

const src = read('src/legacy/obstacles.js');
if (!src) {
  console.error('FAIL: src/legacy/obstacles.js 不存在');
  process.exit(1);
}

// --- 1. Obstacle 构造器 ---
if (/function\s+Obstacle\s*\(\s*opts\s*,\s*y\s*,\s*radius\s*,\s*hp\s*\)/.test(src)) {
  ok('Obstacle 构造器存在(兼容新签名 opts + 旧签名 x,y,r,hp)');
} else {
  fail('obstacles.js 缺少 function Obstacle(opts, y, radius, hp)');
}

// --- 2. spawnField ---
if (/spawnField\s*:\s*function\s*\(\s*waveNumber\s*,\s*count\s*\)/.test(src)) {
  ok('ObstacleSpawner.spawnField(waveNumber[, count]) 存在');
} else {
  fail('obstacles.js 缺少 ObstacleSpawner.spawnField 方法');
}

// --- 3. 触碰伤害 / 触碰冷却字段 ---
const dmg = /this\.damageOnTouch\s*=/.test(src);
const cd = /this\.touchCooldownMs\s*=/.test(src);
if (dmg && cd) ok('Obstacle 含 this.damageOnTouch 与 this.touchCooldownMs 字段赋值');
else {
  if (!dmg) fail('Obstacle 缺少 this.damageOnTouch 赋值');
  if (!cd) fail('Obstacle 缺少 this.touchCooldownMs 赋值');
}
if (/this\.damageOnTouch\s*=\s*\(opts\.damageOnTouch !== undefined\)/.test(src)) {
  ok('damageOnTouch 支持 opts 覆盖 + 默认 COLLISION_DAMAGE 回退');
} else {
  fail('damageOnTouch 默认值逻辑缺失');
}
if (/this\.touchCooldownMs\s*=\s*\(opts\.touchCooldownMs !== undefined\)\s*\?\s*opts\.touchCooldownMs\s*:\s*1000/.test(src)) {
  ok('touchCooldownMs 支持 opts 覆盖 + 默认 1000ms');
} else {
  fail('touchCooldownMs 默认值逻辑缺失(应为 1000)');
}

// --- 4. 触碰伤害自包含(update 内, 不依赖 main.js 网格) ---
if (/game\.playerTakeDamage\s*\(\s*this\.damageOnTouch/.test(src)) {
  ok('Obstacle.update 内自包含触碰伤害(playerTakeDamage(this.damageOnTouch))');
} else {
  fail('Obstacle 缺少玩家触碰伤害调用(update 内自包含)');
}
if (/this\._touchCooldown\s*=\s*this\.touchCooldownMs/.test(src)) {
  ok('触碰冷却落定(_touchCooldown = touchCooldownMs)');
} else {
  fail('Obstacle 缺少触碰冷却落定逻辑');
}

console.log(errors ? `\n${errors} obstacle verification error(s)` : '\nObstacle verification passed');
process.exit(errors ? 1 : 0);
