/**
 * verify-enemy-cap.mjs — 敌机容量上限（含 BOSS 独立上限）回归
 *
 * 为什么需要这个门禁：
 *   5 分钟长局实测峰值敌机 **361 个**（上限 120），帧率从 208 掉到 139 FPS。
 *   根因是旧实现 `cat === 'enemy' && ... && !entity.isBoss` —— BOSS 完全
 *   跳过上限检查，而 BOSS 召唤物本身也是 `enemy`，长时间累积后远超预期。
 *
 *   修复要点：BOSS 允许突破**普通敌机上限**（否则舞台上两个 BOSS 时后出场的
 *   会被吞掉，玩家看到"波次开始但没有 BOSS"），但必须有自己的上限
 *   （`ENTITY_LIMITS.BOSS_CAP`），不能无界。
 *
 * 本门禁锁四件事：
 *   A. 两处判据一致（addEntity 入队 与 pendingAdd 落地）—— 不一致会导致
 *      "入队放行、落地拒绝"，白白消耗实体池
 *   B. BOSS_CAP 存在、是正整数、且显著大于普通上限（能容纳多 BOSS 场景）
 *   C. 普通敌机仍受 enemies 上限约束（修复不能把普通上限一起放宽）
 *   D. 非有限坐标仍被拒绝（不能因为改判据而丢掉这条 NaN 防护）
 *
 * 用法: node tools/verify-enemy-cap.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const coreSrc = fs.readFileSync(path.join(root, 'src/legacy/core.js'), 'utf8');

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function assert(cond, m) { cond ? ok(m) : fail(m); }

/** 取某个方法体（平衡大括号）。 */
function methodBody(src, marker) {
  const at = src.indexOf(marker);
  if (at < 0) return null;
  let i = src.indexOf('{', at);
  const start = i;
  let depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  return null;
}

// ==================================================================
//  B. BOSS_CAP 定义
// ==================================================================
{
  const m = coreSrc.match(/BOSS_CAP:\s*(\d+)/);
  assert(!!m, 'ENTITY_LIMITS 里有 BOSS_CAP');
  if (m) {
    const cap = Number(m[1]);
    assert(Number.isInteger(cap) && cap > 0, `BOSS_CAP 是正整数（got ${cap}）`);
    // 普通敌机上限来自配置，取一个保守下界判断"显著大于"
    assert(cap >= 32, `BOSS_CAP 足够容纳多 BOSS + 召唤物（got ${cap}，要求 ≥ 32）`);
    assert(cap <= 200, `BOSS_CAP 不是形同虚设（got ${cap}，要求 ≤ 200）`);

    // 与实测对照：361 是修复前的失控峰值，BOSS_CAP 必须远小于它
    assert(cap < 361, `BOSS_CAP 低于失控峰值 361（got ${cap}）`);
  }
}

// ==================================================================
//  A. 两处判据一致
// ==================================================================
/**
 * 取 pendingAdd 落地段（完整块）。
 *
 * 为什么要有这个函数：原实现三处各自 `coreSrc.slice(flushAt, flushAt + 2200)`
 * 取固定长度，v3.1.24 给这段加了单帧配额与顺延队列的说明注释后，实际代码被
 * 推到 2200 字符之外，于是 `limits.BOSS_CAP` / `_rejectEntity` / NaN 防护
 * 全被误判为"不见了"。改用平衡大括号取完整块，不受注释长度影响。
 */
function flushBlock() {
  const at = coreSrc.indexOf('if (this.pendingAdd.length > 0)');
  if (at < 0) return '';
  const open = coreSrc.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < coreSrc.length; i++) {
    if (coreSrc[i] === '{') depth++;
    else if (coreSrc[i] === '}') { depth--; if (depth === 0) return coreSrc.slice(at, i + 1); }
  }
  return '';
}

// ==================================================================
//  A. 两处判据一致
// ==================================================================
{
  const addBody = methodBody(coreSrc, 'addEntity(entity)');
  const flushBody = flushBlock();

  assert(!!addBody, '找到 addEntity 方法体');
  assert(flushBody.length > 0, '找到 pendingAdd 落地段');

  // 两处都必须按 isBoss/isMidBoss 分支
  const addHasBossBranch = /entity\.isBoss\s*\|\|\s*entity\.isMidBoss/.test(addBody);
  const flushHasBossBranch = /entity\.isBoss\s*\|\|\s*entity\.isMidBoss/.test(flushBody);
  assert(addHasBossBranch, 'addEntity 入队检查区分 BOSS 与普通敌机');
  assert(flushHasBossBranch, 'pendingAdd 落地检查区分 BOSS 与普通敌机');

  // 两处都必须引用 BOSS_CAP
  assert(/limits\.BOSS_CAP/.test(addBody), 'addEntity 使用 limits.BOSS_CAP');
  assert(/limits\.BOSS_CAP/.test(flushBody), 'pendingAdd 落地使用 limits.BOSS_CAP');

  // 两处都必须仍引用普通上限
  assert(/limits\.enemies/.test(addBody), 'addEntity 仍用 limits.enemies 约束普通敌机');
  assert(/limits\.enemies/.test(flushBody), 'pendingAdd 落地仍用 limits.enemies 约束普通敌机');

  // 反向断言：不能再出现"BOSS 完全跳过上限"的旧写法
  const oldAddPattern = /cat === 'enemy' && this\.enemies\.length >= limits\.enemies\) \{ reject\(\); return; \}/;
  assert(!oldAddPattern.test(addBody),
    'addEntity 不再有"普通上限一律拒绝"的旧写法（否则 BOSS 被吞）');
  const oldFlushPattern = /cat === 'enemy' && this\.enemies\.length >= limits\.enemies && !entity\.isBoss\) over = true;/;
  assert(!oldFlushPattern.test(flushBody),
    'pendingAdd 落地不再有"BOSS 完全跳过上限"的旧写法（否则长局无界累积）');
}

// ==================================================================
//  D. NaN 防护仍在
// ==================================================================
{
  const flushBody = flushBlock();
  assert(/!isFinite\(entity\.x\)\s*\|\|\s*!isFinite\(entity\.y\)/.test(flushBody),
    '非有限坐标的敌机/障碍仍被拒绝（NaN 防护未被改坏）');
}

// ==================================================================
//  C. 拒绝 = 完整回收（回池），否则池被抽干
// ==================================================================
{
  const flushBody = flushBlock();
  assert(/_rejectEntity\(entity, cat\)/.test(flushBody),
    '落地拒绝走 _rejectEntity（= 完整回池，不是静默丢弃）');
}

// ==================================================================
//  记录：修复前后的实测数字（防止将来放宽阈值掩盖回归）
// ==================================================================
{
  const note = coreSrc.match(/5 分钟长局实测曾达 (\d+) 个敌机（上限 (\d+)）/);
  if (note) {
    ok(`源码注释记录了修复前实测：${note[1]} 个敌机（上限 ${note[2]}）`);
    assert(Number(note[1]) > 300, '注释里的失控峰值与实测一致（> 300）');
  } else {
    info('源码注释未记录修复前实测数字');
  }
  function info(m) { console.log('    ' + m); }
}

if (errors) {
  console.error(`\n${errors} enemy-cap assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nEnemy cap verification passed');
