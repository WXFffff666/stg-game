/**
 * verify-homing.mjs — 追踪弹寻敌场校验 (T40, T18)
 *
 * 断言:
 *  1. src/legacy/homing.js:
 *     - rebuildField(enemies)(场重建, 节流 ≤1 次/2 帧);
 *     - fieldVectorAt(x, y, out)(O(1) 读场向量, out 复用零分配);
 *     - _field 为预分配 Float32Array(gridCols × gridRows × 2, 零每帧分配)。
 *  2. src/legacy/bullets.js 追踪热路径无每帧 findNearestTo:
 *     - _retargetTimer 节流存在;
 *     - 每处 findNearestTo 要么在 _retargetTimer 守卫内(降频全扫回退),
 *       要么为发射时一次性寻敌(复用全局 htm 管理器 getTarget(), 非每帧)。
 *
 * 用法: node tools/verify-homing.mjs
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

// --- 1. homing.js 寻敌场 ---
{
  const src = read('src/legacy/homing.js');
  if (!src) {
    fail('src/legacy/homing.js 不存在');
  } else {
    if (/rebuildField\s*\(\s*enemies\s*\)\s*\{/.test(src)) ok('homing.js 含 rebuildField(enemies) 场重建');
    else fail('homing.js 缺少 rebuildField(enemies)');
    if (/fieldVectorAt\s*\(\s*x\s*,\s*y\s*,\s*out\s*\)\s*\{/.test(src)) ok('homing.js 含 fieldVectorAt(x, y, out) O(1) 读场');
    else fail('homing.js 缺少 fieldVectorAt(x, y, out)');
    if (/this\._field\s*=\s*new\s+Float32Array/.test(src)) ok('_field 为预分配 Float32Array(零每帧分配)');
    else fail('homing.js 缺少 _field Float32Array 预分配');
    if (/this\._fieldInterval\s*=\s*2/.test(src)) ok('场重建节流 _fieldInterval = 2(≤1 次/2 帧)');
    else fail('homing.js 缺少场重建节流(_fieldInterval = 2)');
  }
}

// --- 2. bullets.js 追踪热路径 ---
{
  const src = read('src/legacy/bullets.js');
  if (!src) {
    fail('src/legacy/bullets.js 不存在');
  } else {
    if (src.includes('_retargetTimer')) ok('bullets.js 含 _retargetTimer 重定位节流');
    else fail('bullets.js 缺少 _retargetTimer(每帧 findNearestTo 风险)');
    const re = /findNearestTo\s*\(/g;
    let m;
    let total = 0;
    let unthrottled = 0;
    while ((m = re.exec(src)) !== null) {
      total++;
      const before = src.slice(Math.max(0, m.index - 600), m.index);
      const guarded = /_retargetTimer\s*<=\s*0/.test(before) || /_retargetTimer\s*-\s*=\s*dt/.test(before);
      const oneShot = /getTarget\s*\(\s*\)/.test(before) || /window\.homingTargets/.test(before);
      if (guarded) {
        ok(`bullets.js findNearestTo @${m.index} 在 _retargetTimer 节流守卫内(降频回退)`);
      } else if (oneShot) {
        ok(`bullets.js findNearestTo @${m.index} 为发射时一次性寻敌(复用 htm.getTarget(), 非每帧)`);
      } else {
        fail(`bullets.js findNearestTo @${m.index} 无节流守卫且非发射一次性(疑似每帧热路径)`);
        unthrottled++;
      }
    }
    if (total === 0) ok('bullets.js 无 findNearestTo(完全走寻敌场)');
    if (unthrottled > 0) fail(`bullets.js ${unthrottled}/${total} 处 findNearestTo 未节流`);
  }
}

console.log(errors ? `\n${errors} homing verification error(s)` : '\nHoming verification passed');
process.exit(errors ? 1 : 0);
