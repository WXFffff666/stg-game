/**
 * verify-lifecycle.mjs — 新架构实体生命周期契约校验 (T40)
 *
 * 断言 src/entities/Entity.ts:
 *  1. 抽象基类 export abstract class Entity;
 *  2. 三态字段 active/alive/destroyed(布尔, 有默认值);
 *  3. abstract resetForReuse(): void(子类必须实现的全量重置契约);
 *  4. release(): 统一释放出口, 含幂等守卫(if (this.destroyed) return);
 *  5. onSpawn(): 取用初始化(destroyed=false → active=true → alive=true)。
 *
 * 用法: node tools/verify-lifecycle.mjs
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

const src = read('src/entities/Entity.ts');
if (!src) {
  console.error('FAIL: src/entities/Entity.ts 不存在');
  process.exit(1);
}

// --- 1. 抽象基类 ---
if (/export\s+abstract\s+class\s+Entity/.test(src)) ok('Entity.ts 为 export abstract class Entity');
else fail('Entity.ts 不是 abstract class Entity');

// --- 2. 三态生命周期字段 ---
for (const [name, re] of [
  ['active', /active\s*:\s*boolean\s*=\s*false/],
  ['alive', /alive\s*:\s*boolean\s*=\s*false/],
  ['destroyed', /destroyed\s*:\s*boolean\s*=\s*true/],
]) {
  if (re.test(src)) ok(`Entity 含 ${name} 字段(带默认值)`);
  else fail(`Entity 缺少 ${name} 字段`);
}

// --- 3. 抽象重置契约 ---
if (/abstract\s+resetForReuse\s*\(\s*\)\s*:\s*void/.test(src)) ok('Entity 含 abstract resetForReuse(): void(全量重置契约)');
else fail('Entity 缺少 abstract resetForReuse()');

// --- 4. release(): 统一释放出口 + 幂等守卫 ---
const releaseStart = src.indexOf('release(): void');
if (releaseStart === -1) {
  fail('Entity 缺少 release(): void');
} else {
  const releaseBody = src.slice(releaseStart, src.indexOf('protected onRelease'));
  if (/if\s*\(\s*this\.destroyed\s*\)\s*return;/.test(releaseBody)) ok('release() 含幂等守卫(destroyed 时直接返回)');
  else fail('release() 缺少幂等守卫 `if (this.destroyed) return;`');
  if (/this\.resetForReuse\(\)/.test(releaseBody) && /this\.onRelease\(\)/.test(releaseBody) && /this\.poolToken\s*=\s*undefined/.test(releaseBody)) {
    ok('release() 完整流转: 状态清空 → onRelease 回池 → poolToken 清空');
  } else {
    fail('release() 未完整流转(需 resetForReuse + onRelease + poolToken 清空)');
  }
}

// --- 5. onSpawn(): 取用初始化 ---
const spawnStart = src.indexOf('onSpawn(): void');
if (spawnStart === -1) {
  fail('Entity 缺少 onSpawn(): void');
} else {
  const spawnBody = src.slice(spawnStart, src.indexOf('draw(ctx', spawnStart));
  if (/this\.destroyed\s*=\s*false/.test(spawnBody) && /this\.active\s*=\s*true/.test(spawnBody) && /this\.alive\s*=\s*true/.test(spawnBody)) {
    ok('onSpawn() 初始化三态(destroyed=false, active=alive=true)');
  } else {
    fail('onSpawn() 未正确初始化三态');
  }
}

console.log(errors ? `\n${errors} lifecycle verification error(s)` : '\nLifecycle verification passed');
process.exit(errors ? 1 : 0);
