/**
 * verify-obstacle.mjs — 障碍物实体契约（结构级）
 *
 * v3.1.5：src/legacy/obstacles.js 已迁到 src/engine/obstacles.ts，
 * 实现从 prototype 赋值改为 class。本文件原先对旧 JS 文本做正则断言，
 * 现在改为对新 TS 文件做等价语义断言。
 *
 * 分工：
 *   - 本文件：**结构存在性**（字段/方法/默认值/自包含触碰逻辑）
 *   - verify-obstacle-algo.mjs：**算法行为**（数量曲线/权重/放置约束/实体契约）
 *
 * 用法: node tools/verify-obstacle.mjs
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const read = (p) => {
  try { return readFileSync(join(root, p), 'utf8'); } catch { return ''; }
};

let errors = 0;
function fail(msg) { console.error('FAIL:', msg); errors++; }
function ok(msg) { console.log('OK:', msg); }

const TARGET = 'src/engine/obstacles.ts';
const src = read(TARGET);
if (!src) {
  console.error(`FAIL: ${TARGET} 不存在`);
  process.exit(1);
}

// --- 1. Obstacle 类 + 旧签名兼容 ---
if (/export class Obstacle\b/.test(src)) {
  ok('Obstacle 类已导出');
} else {
  fail('obstacles.ts 缺少 export class Obstacle');
}
if (/typeof opts === 'number'/.test(src)) {
  ok('构造器兼容旧签名 new Obstacle(x, y, radius, hp)');
} else {
  fail('Obstacle 构造器缺少旧签名兼容（typeof opts === number）');
}

// --- 2. 生成器 ---
if (/export class ObstacleSpawner\b/.test(src) && /spawnField\s*\(/.test(src)) {
  ok('ObstacleSpawner.spawnField(waveNumber[, count]) 存在');
} else {
  fail('obstacles.ts 缺少 ObstacleSpawner.spawnField');
}

// --- 3. 触碰伤害 / 冷却字段与默认值 ---
{
  const dmg = /this\.damageOnTouch\s*=/.test(src);
  const cd = /this\.touchCooldownMs\s*=/.test(src);
  if (dmg && cd) ok('Obstacle 含 damageOnTouch 与 touchCooldownMs 字段赋值');
  else {
    if (!dmg) fail('Obstacle 缺少 this.damageOnTouch 赋值');
    if (!cd) fail('Obstacle 缺少 this.touchCooldownMs 赋值');
  }

  // 默认值：opts 覆盖优先，否则 COLLISION_DAMAGE 回退
  if (/o\.damageOnTouch\s*!==\s*undefined\s*\?\s*o\.damageOnTouch\s*:\s*collisionDmg/.test(src)) {
    ok('damageOnTouch 支持 opts 覆盖 + COLLISION_DAMAGE 回退');
  } else {
    fail('damageOnTouch 默认值逻辑缺失');
  }
  if (/o\.touchCooldownMs\s*!==\s*undefined\s*\?\s*o\.touchCooldownMs\s*:\s*1000/.test(src)) {
    ok('touchCooldownMs 支持 opts 覆盖 + 默认 1000ms');
  } else {
    fail('touchCooldownMs 默认值逻辑缺失（应为 1000）');
  }
}

// --- 4. 触碰伤害自包含（update 内，不依赖 main.js 网格）---
if (/game\.playerTakeDamage\s*\(/.test(src) && /this\.damageOnTouch/.test(src)) {
  ok('update 内自包含触碰伤害（playerTakeDamage(this.damageOnTouch)）');
} else {
  fail('缺少玩家触碰伤害调用（update 内自包含）');
}
if (/this\._touchCooldown\s*=\s*this\.touchCooldownMs/.test(src)) {
  ok('触碰冷却落定（_touchCooldown = touchCooldownMs）');
} else {
  fail('缺少触碰冷却落定逻辑');
}

// --- 5. 子弹扫描节流 + 半径查询（性能契约）---
if (/_bulletScanTimer\s*>=\s*4/.test(src)) {
  ok('子弹扫描每 4 帧节流');
} else {
  fail('子弹扫描缺少 4 帧节流');
}
if (/_getNearbyInRadius\s*\(/.test(src) && /'playerBullet'/.test(src)) {
  ok('子弹扫描使用 _getNearbyInRadius 半径查询');
} else {
  fail('子弹扫描未使用 _getNearbyInRadius（可能退回全量扫描）');
}
if (/_bulletScanBuf/.test(src)) {
  ok('每实例复用扫描缓冲（零每帧分配）');
} else {
  fail('缺少每实例复用的扫描缓冲');
}

// --- 6. 波次重刷与上限 ---
if (/REPOSITION_EVERY_WAVES\s*=\s*5/.test(src)) {
  ok('每 5 波清场重刷');
} else {
  fail('缺少 5 波重刷常量');
}
if (/MAX_ACTIVE_OBSTACLES\s*=\s*20/.test(src)) {
  ok('场上同时存在上限 20');
} else {
  fail('缺少上限 20 常量');
}

// --- 7. 旧文件已删除（双份实现会发散）---
if (read('src/legacy/obstacles.js')) {
  fail('src/legacy/obstacles.js 仍存在 —— 迁移后必须删除');
} else {
  ok('旧文件 src/legacy/obstacles.js 已删除');
}

console.log(errors ? `\n${errors} obstacle verification error(s)` : '\nObstacle verification passed');
process.exit(errors ? 1 : 0);
