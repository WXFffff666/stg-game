/**
 * verify-recalc.mjs — 玩家属性重算队列校验 (T40, T5)
 *
 * 断言:
 *  1. src/legacy/player.js 含 requestRecalc(标记 dirty)与 flushRecalc(帧末重算);
 *  2. src/legacy/main.js game._update 开头(originalUpdate 前)调用 flushRecalc
 *     —— 帧末统一重算, 使本帧武器/技能读取到最新 stats。
 *
 * 用法: node tools/verify-recalc.mjs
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

// --- 1. player.js 重算队列 ---
{
  const src = read('src/legacy/player.js');
  if (!src) {
    fail('src/legacy/player.js 不存在');
  } else {
    for (const [name, re] of [
      ['requestRecalc(标记 dirty)', /requestRecalc\s*\(/],
      ['flushRecalc(帧末重算)', /flushRecalc\s*\(/],
    ]) {
      if (re.test(src)) ok(`player.js 含 ${name}`);
      else fail(`player.js 缺少 ${name}`);
    }
    // dirty 守卫: flushRecalc 定义内应只在 dirty 时实际重算
    const fl = src.indexOf('flushRecalc() {');
    if (fl !== -1) {
      const body = src.slice(fl, fl + 400);
      if (/if\s*\(!\s*this\._recalcDirty\s*\)\s*return;/.test(body)) ok('flushRecalc 内含 dirty 守卫(未标记不重算)');
      else fail('flushRecalc 缺少 dirty 守卫(if (!this._recalcDirty) return;)');
      if (/requestRecalc\s*\(\)\s*\{[\s\S]{0,120}?this\._recalcDirty\s*=\s*true/.test(src)) ok('requestRecalc 仅置 dirty 标记');
      else fail('requestRecalc 未置 _recalcDirty 标记');
    } else {
      fail('player.js 缺少 flushRecalc() 方法定义');
    }
  }
}

// --- 2. main.js _update 开头 flushRecalc ---
{
  const main = read('src/legacy/main.js');
  if (!main) {
    fail('src/legacy/main.js 不存在');
  } else {
    const idx = main.indexOf('game._update = function(dt)');
    if (idx === -1) {
      fail('main.js 未找到 game._update');
    } else {
      const head = main.slice(idx, idx + 3000);
      if (head.includes('flushRecalc')) {
        ok('game._update 开头(前 3000 字符)调用 flushRecalc');
      } else {
        fail('game._update 开头未调用 flushRecalc(帧末重算缺失)');
      }
      if (/playerEntity\.flushRecalc\s*\(\)/.test(head)) ok('flushRecalc 作用于 playerEntity');
      else fail('flushRecalc 未作用于 playerEntity');
      if (head.indexOf('flushRecalc') < head.indexOf('originalUpdate')) {
        ok('flushRecalc 在 originalUpdate 之前(本帧读取最新 stats)');
      } else {
        fail('flushRecalc 位置晚于 originalUpdate(时序错误)');
      }
    }
  }
}

console.log(errors ? `\n${errors} recalc verification error(s)` : '\nRecalc verification passed');
process.exit(errors ? 1 : 0);
