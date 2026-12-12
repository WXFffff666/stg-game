/**
 * verify-pools.mjs — 新架构对象池模块校验 (T40)
 *
 * 断言:
 *  1. src/pools/ObjectPool.ts: acquire()/release()/stats() 三方法;
 *     reset 契约参数(constructor 接收 `reset: (obj) => void` + capacity);
 *     契约落地: acquire 兜底与 release 归还均调用 this._reset(obj)(杜绝半死不活对象);
 *     超容量丢弃(dropped)与非法容量校验。
 *  2. src/pools/PoolRegistry.ts: registerPool()/listPools()(含 getPool/resetAll)。
 *
 * 用法: node tools/verify-pools.mjs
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

// --- 1. ObjectPool.ts ---
{
  const src = read('src/pools/ObjectPool.ts');
  if (!src) {
    fail('src/pools/ObjectPool.ts 不存在');
  } else {
    for (const [name, re] of [
      ['acquire()', /acquire\s*\(\)\s*:\s*T/],
      ['release()', /release\s*\(\s*obj\s*:\s*T\s*\)\s*:\s*void/],
      ['stats()', /stats\s*\(\)\s*:\s*ObjectPoolStats/],
    ]) {
      if (re.test(src)) ok(`ObjectPool.ts 含 ${name}`);
      else fail(`ObjectPool.ts 缺少 ${name}`);
    }
    // reset 契约参数: constructor 接收 reset 回调与容量
    const ctor = src.slice(src.indexOf('constructor('), src.indexOf('acquire(): T'));
    if (/reset\s*:\s*\(\s*obj\s*:\s*T\s*\)\s*=>\s*void/.test(ctor) && /\bcapacity\b/.test(ctor)) {
      ok('ObjectPool 构造器含 reset 契约回调与 capacity 参数');
    } else {
      fail('ObjectPool 构造器缺少 reset 契约回调或 capacity 参数');
    }
    // 契约落地: acquire 兜底 reset + release 归还 reset (≥2 处 this._reset(obj))
    const resetCalls = (src.match(/this\._reset\s*\(\s*obj\s*\)/g) || []).length;
    if (resetCalls >= 2) ok(`reset 契约落地(acquire+release 共 ${resetCalls} 处 this._reset(obj))`);
    else fail(`reset 契约未落地: this._reset(obj) 仅 ${resetCalls} 处(需 ≥2)`);
    // 超容量丢弃 + 非法容量校验
    if (/this\._dropped\+\+/.test(src)) ok('ObjectPool 超容量归还丢弃并计 dropped');
    else fail('ObjectPool 缺少超容量丢弃(_dropped++)');
    if (/capacity\s*<\s*0/.test(src)) ok('ObjectPool 含非法容量校验(capacity < 0)');
    else fail('ObjectPool 缺少非法容量校验');
  }
}

// --- 2. PoolRegistry.ts ---
{
  const src = read('src/pools/PoolRegistry.ts');
  if (!src) {
    fail('src/pools/PoolRegistry.ts 不存在');
  } else {
    for (const [name, re] of [
      ['registerPool()', /registerPool\s*\(\s*pool\s*:\s*ObjectPool<unknown>\s*\)\s*:\s*void/],
      ['listPools()', /listPools\s*\(\)\s*:\s*ObjectPool<unknown>\[\]/],
      ['getPool()', /getPool\s*\(\s*name\s*:\s*string\s*\)/],
    ]) {
      if (re.test(src)) ok(`PoolRegistry.ts 含 ${name}`);
      else fail(`PoolRegistry.ts 缺少 ${name}`);
    }
    if (/resetAll\s*\(\)/.test(src)) ok('PoolRegistry.ts 含 resetAll()');
    else fail('PoolRegistry.ts 缺少 resetAll()');
  }
}

// --- 3. Legacy particle rejection must return acquired objects to the pool ---
{
  const core = read('src/legacy/core.js');
  /*
   * particles.js 已迁到 src/engine/particles.ts（v3.1.16）。
   * 这里检查的仍然是**同一条契约**：粒子必须标记 _pooledParticle = true，
   * core 的拒绝路径才会走 returnToPool 分支。只是源文件换了位置。
   */
  const particles = read('src/engine/particles.ts');
  if (core.includes("cat === 'particle' && entity._pooledParticle") &&
      core.includes('this.returnToPool(this.particlePool, entity, GAME_CONFIG.BALANCE.MAX_PARTICLES)') &&
      particles.includes('_pooledParticle = true')) {
    ok('legacy addEntity 触及粒子上限时回收已取出的粒子对象');
  } else {
    fail('legacy addEntity 拒绝粒子时未归还对象池');
  }
}

console.log(errors ? `\n${errors} pools verification error(s)` : '\nPools verification passed');
process.exit(errors ? 1 : 0);
