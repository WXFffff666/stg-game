/**
 * verify-perf-gating.mjs — 性能门控静态回归断言(TDD 红阶段)
 *
 * 断言(当前缺陷代码应全部 FAIL/RED):
 *  1. src/legacy/homing.js tick():
 *     - rebuildField 与 _findNearest 调用必须被"活跃追踪弹存在"条件门控
 *       (含 homingStrength > 0 字样; 当前无条件每 2 帧重建场 + 每次 tick
 *       寻敌, 无追踪弹时纯浪费);
 *  2. src/legacy/core.js _checkLowPerformance:
 *     - feedFps 调用必须包在帧计数节流内(含 >= 20 或 % 20 或
 *       _profileSampleFrames 字样; 当前每帧调用 feedFps + qualityTier);
 *  3. src/legacy/obstacles.js Obstacle.prototype.update:
 *     - 玩家子弹扫描块必须含 _getNearbyInRadius(当前每 4 帧全量扫
 *       game.playerBullets, 障碍不进碰撞网格导致 O(障碍×子弹)).
 *
 * 用法: node tools/verify-perf-gating.mjs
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

// 括号匹配: 从起始 '{' 提取到配对的 '}'
function braceBody(src, start) {
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  return '';
}
// 方法/函数定义定位: 行首(或缩进)后的 name(...) {
function defStart(src, name) {
  const re = new RegExp('(?:^|\\n)\\s*(?:function\\s+)?' + name + '\\s*\\([^)]*\\)\\s*\\{');
  const m = re.exec(src);
  if (!m) return -1;
  return m.index + m[0].indexOf('{');
}
// 门控语义的多种等价写法都接受：
//   homingStrength > 0
//   (b.homingStrength ?? 0) > 0      ← 迁移后加了 undefined 兜底
//   typeof x.homingStrength === 'number' && x.homingStrength > 0
const GATE = /homingStrength(\s*\?\?\s*0)?\s*\)?\s*>\s*0/;

// --- 1. homing tick(): 场重建/寻敌必须被活跃追踪弹门控 ---
// v3.1.3: 已从 src/legacy/homing.js 迁到 src/engine/homing-flow.ts（class 方法）。
// 门控语义不变：无追踪弹时不建场、不寻敌。
{
  const src = read('src/engine/homing-flow.ts');
  // class 方法签名：  tick(dt: number, px: number, py: number): void {
  const m = /^\s{2}tick\s*\([^)]*\)\s*:\s*void\s*\{/m.exec(src);
  if (!m) {
    fail('src/engine/homing-flow.ts 未找到 tick 定义');
  } else {
    const body = braceBody(src, m.index + m[0].indexOf('{'));
    // 1a. 门控条件本身存在
    if (GATE.test(body)) {
      ok('homing-flow.ts tick() 含 homingStrength > 0 活跃追踪弹门控');
    } else {
      fail('homing-flow.ts tick(): 缺少 homingStrength > 0 门控（无追踪弹时也重建场/寻敌）');
    }
    // 1b. rebuildField 调用必须在门控内
    const rbIdx = body.indexOf('rebuildField(');
    if (rbIdx === -1) {
      fail('homing-flow.ts tick() 未调用 rebuildField');
    } else {
      const rbPrefix = body.slice(Math.max(0, rbIdx - 600), rbIdx);
      // 新实现用 _hasHoming 布尔承载门控结果，两种形式都接受
      if (GATE.test(rbPrefix) || /_hasHoming/.test(rbPrefix)) {
        ok('homing-flow.ts tick() rebuildField 处于活跃追踪弹门控内');
      } else {
        fail('homing-flow.ts tick(): rebuildField 未处于门控内（无条件重建场）');
      }
    }
    // 1c. 目标搜索必须在门控内
    const fnIdx = body.indexOf('findNearestTo(');
    if (fnIdx === -1) {
      fail('homing-flow.ts tick() 未调用 findNearestTo（原 _findNearest）');
    } else {
      const fnPrefix = body.slice(Math.max(0, fnIdx - 600), fnIdx);
      if (GATE.test(fnPrefix) || /_hasHoming/.test(fnPrefix)) {
        ok('homing-flow.ts tick() 目标搜索处于活跃追踪弹门控内');
      } else {
        fail('homing-flow.ts tick(): 目标搜索未处于门控内（无追踪弹时仍寻敌）');
      }
    }
  }
}

// --- 2. core.js _checkLowPerformance: feedFps 必须帧计数节流 ---
{
  const src = read('src/legacy/core.js');
  const start = defStart(src, '_checkLowPerformance');
  if (start === -1) {
    fail('src/legacy/core.js 未找到 _checkLowPerformance 定义');
  } else {
    const body = braceBody(src, start);
    const fIdx = body.indexOf('feedFps');
    if (fIdx === -1) {
      fail('core.js _checkLowPerformance 未调用 feedFps');
    } else {
      const prefix = body.slice(0, fIdx);
      const throttled = /(?:>=\s*20|%\s*20|_profileSampleFrames)/.test(prefix);
      if (throttled) {
        ok('core.js _checkLowPerformance: feedFps 包在帧计数节流内(>= 20 / % 20 / _profileSampleFrames)');
      } else {
        fail('core.js _checkLowPerformance: feedFps 未包在帧计数节流内(当前每帧调用)');
      }
    }
    // 整体性: 函数体内存在节流字段/字样
    if (!/_profileSampleFrames/.test(body) && !/(?:>=\s*20|%\s*20)/.test(body)) {
      fail('core.js _checkLowPerformance: 函数体缺少节流字段/字样(>= 20 或 % 20 或 _profileSampleFrames)');
    } else {
      ok('core.js _checkLowPerformance: 节流字段/字样存在');
    }
  }
}

// --- 3. obstacles 子弹扫描必须半径查询 ---
// v3.1.5: 已从 src/legacy/obstacles.js（prototype 赋值）迁到
// src/engine/obstacles.ts（class 方法），断言改为在新文件里定位 update 方法体。
{
  const src = read('src/engine/obstacles.ts');
  const re = /^\s{2}update\s*\(\s*dt:\s*number\s*\)\s*:\s*void\s*\{/m;
  const m = re.exec(src);
  if (!m) {
    fail('src/engine/obstacles.ts 未找到 update(dt) 定义');
  } else {
    const body = braceBody(src, m.index + m[0].indexOf('{'));
    if (body.includes('_getNearbyInRadius')) {
      ok('obstacles.ts update 子弹扫描使用 _getNearbyInRadius 半径查询');
    } else {
      fail('obstacles.ts update: 子弹扫描块未使用 _getNearbyInRadius（仍全量扫 playerBullets）');
    }
  }
}

console.log(errors ? `\n${errors} perf-gating verification error(s)` : '\nPerf-gating verification passed');
process.exit(errors ? 1 : 0);
