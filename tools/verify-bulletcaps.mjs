/**
 * 子弹上限分离 + 敌方弹幕保底可见 校验 (W-BULLET)
 * 断言:
 *   1. core.js ENTITY_LIMITS 增加 playerBullets(桌面 300)/enemyBullets(桌面 150)与
 *      ENEMY_BULLET_FLOOR 敌方弹幕保底(60)
 *
 *      ⚠️ 玩家上限 200 → 300 的原因：200 在满配 build（8 槽 × 多重 5-8 发）
 *      下会被在飞弹体占满，于是回收补丁几乎每发新弹都要驱逐一颗**仍在飞**的
 *      旧弹 —— 表现就是"某把武器的子弹凭空消失"。上限必须高于在飞量峰值，
 *      否则回收策略只能在"丢内容"和"丢新弹"之间二选一。此门禁随之更新期望值。
 *   2. core.js _initPools 移动端分品类缩容: 玩家 90 / 敌方 60(互不挤占)
 *   3. core.js addEntity 子弹上限分品类检查: 玩家查 limits.playerBullets、敌方查
 *      limits.enemyBullets 且带保底;不再使用 (playerBullets + enemyBullets) 共用上限
 *   4. core.js _enableLowPerfMode 低性能只缩玩家侧(LOW_PERF_MAX_BULLETS=120),
 *      敌方子弹保底 60,不再直接砍共用 bullets 上限
 *   5. bullets.js 敌方子弹渲染层上提: setup 默认 enemyBullet → 5(高于玩家子弹层 4),
 *      且全部敌方子弹显式 drawLayer 无 < 5 残留
 *   6. perf-ext.ts patchBulletRecycle 使用 limits.playerBullets(而非共用 bullets)
 * Usage: node tools/verify-bulletcaps.mjs
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const read = (p) => {
  try { return fs.readFileSync(path.join(root, p), 'utf8'); }
  catch { return ''; }
};

let errors = 0;
function fail(msg) { console.error('FAIL:', msg); errors++; }
function ok(msg) { console.log('OK:', msg); }
function assert(cond, msg) { cond ? ok(msg) : fail(msg); }

const coreSrc = read('src/legacy/core.js');
// bullets.js 已迁到 src/engine/bullets.ts（v3.1.20）
const bulletsSrc = read('src/engine/bullets.ts');
const perfSrc = read('src/engine/perf-ext.ts');

// --- 1. ENTITY_LIMITS 分品类上限 + 敌方保底 ---
{
  const limStart = coreSrc.indexOf('this.ENTITY_LIMITS = {');
  assert(limStart !== -1, 'core.js 存在 ENTITY_LIMITS 定义');
  const limBlock = limStart === -1 ? '' : coreSrc.slice(limStart, coreSrc.indexOf('};', limStart));
  assert(/playerBullets\s*:\s*300/.test(limBlock), 'ENTITY_LIMITS 含 playerBullets: 300(桌面)');
  assert(/enemyBullets\s*:\s*150/.test(limBlock), 'ENTITY_LIMITS 含 enemyBullets: 150(桌面)');
  assert(/ENEMY_BULLET_FLOOR\s*:\s*60/.test(limBlock), 'ENTITY_LIMITS 含 ENEMY_BULLET_FLOOR: 60(敌方弹幕保底)');
}

// --- 2. 移动端分品类缩容 (90/60) ---
{
  assert(/this\.ENTITY_LIMITS\.playerBullets\s*=\s*Math\.min\(this\.ENTITY_LIMITS\.playerBullets,\s*90\)/.test(coreSrc),
    '_initPools 移动端玩家子弹缩容至 90');
  assert(/this\.ENTITY_LIMITS\.enemyBullets\s*=\s*Math\.min\(this\.ENTITY_LIMITS\.enemyBullets,\s*60\)/.test(coreSrc),
    '_initPools 移动端敌方子弹缩容至 60');
}

// --- 3. addEntity 分品类检查 + 敌方保底 ---
{
  const addIdx = coreSrc.indexOf('addEntity(entity) {');
  assert(addIdx !== -1, 'core.js 存在 addEntity 定义');
  const addBlock = addIdx === -1 ? '' : coreSrc.slice(addIdx, addIdx + 2500);
  assert(!/playerBullets\.length\s*\+\s*this\.enemyBullets\.length/.test(addBlock),
    'addEntity 不再使用 (playerBullets.length + enemyBullets.length) 共用上限');
  assert(/limits\.playerBullets/.test(addBlock), 'addEntity 玩家子弹查 limits.playerBullets');
  assert(/limits\.enemyBullets/.test(addBlock), 'addEntity 敌方子弹查 limits.enemyBullets');
  assert(/Math\.max\(limits\.enemyBullets,\s*limits\.ENEMY_BULLET_FLOOR\)/.test(addBlock),
    'addEntity 敌方子弹含保底 Math.max(limits.enemyBullets, ENEMY_BULLET_FLOOR)');
}

// --- 4. 低性能 clamp 只缩玩家侧,敌方保底 ---
{
  const lowPerfIdx = coreSrc.indexOf('_enableLowPerfMode() {');
  assert(lowPerfIdx !== -1, 'core.js 存在 _enableLowPerfMode');
  const lowPerf = lowPerfIdx === -1 ? '' : coreSrc.slice(lowPerfIdx, lowPerfIdx + 2000);
  assert(/this\.ENTITY_LIMITS\.playerBullets\s*=\s*bCfg\.LOW_PERF_MAX_BULLETS/.test(lowPerf),
    '低性能玩家子弹上限 = LOW_PERF_MAX_BULLETS(120)');
  assert(/this\.ENTITY_LIMITS\.enemyBullets\s*=\s*this\.ENTITY_LIMITS\.ENEMY_BULLET_FLOOR/.test(lowPerf),
    '低性能敌方子弹保底 = ENEMY_BULLET_FLOOR(60)');
  assert(!/ENTITY_LIMITS\.bullets\s*=/.test(lowPerf), '低性能不再直接砍共用 bullets 上限');
}

// --- 5. 敌方子弹渲染层上提 ---
//
// 断言要放宽两处（判据应锁行为，不锁语法糖）：
//   1 源文件已迁到 src/engine/bullets.ts
//   2 迁移时表达式加了括号 `(this.category === 'enemyBullet' ? 5 : 4)`，
//     原先精确匹配无括号写法会失配
{
  assert(/category\s*===?\s*'enemyBullet'\s*\?\s*5\s*:\s*4/.test(bulletsSrc),
    'Bullet.setup 默认敌方子弹 drawLayer=5(高于玩家子弹层 4)');
  assert(!/drawLayer:\s*2\b/.test(bulletsSrc),
    'bullets 无 drawLayer: 2 残留(全部敌方子弹渲染层已上提至 5)');
}

// --- 6. perf-ext.ts patchBulletRecycle 使用 limits.playerBullets ---
{
  assert(/ENTITY_LIMITS\?\.playerBullets/.test(perfSrc),
    'perf-ext patchBulletRecycle 使用 limits.playerBullets');
  assert(!/ENTITY_LIMITS\?\.bullets\b/.test(perfSrc),
    'perf-ext 不再使用共用 limits.bullets');
}

console.log(errors ? `\n${errors} bullet-caps verification error(s)` : '\nBullet caps verification passed');
process.exit(errors ? 1 : 0);
