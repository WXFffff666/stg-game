/**
 * verify-audio.mjs — 音频时钟前瞻调度校验 (T40, T30)
 *
 * 断言 src/legacy/audio.js:
 *  1. scheduleNextBar 存在(音频时钟驱动的单定时器续排);
 *  2. 旧 setTimeout 自链已删除: 不含 _scheduleBassPulse;
 *  3. 冻结降载接口存在: onFrameBudgetExceeded()(帧耗时超预算暂停小节调度)
 *     与 setFrameStats(fps)(帧率回馈, 精确控制恢复时机);
 *  4. 单定时器调度标志 _nextBarScheduled 存在(替代多 setTimeout 自链)。
 *
 * 用法: node tools/verify-audio.mjs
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

const src = read('src/legacy/audio.js');
if (!src) {
  console.error('FAIL: src/legacy/audio.js 不存在');
  process.exit(1);
}

// --- 1. 时钟驱动前瞻调度 ---
if (/scheduleNextBar\s*\(/.test(src)) ok('audio.js 含 scheduleNextBar(音频时钟续排)');
else fail('audio.js 缺少 scheduleNextBar');

if (/_nextBarScheduled/.test(src)) ok('单定时器调度标志 _nextBarScheduled 存在(替代多 setTimeout 自链)');
else fail('audio.js 缺少 _nextBarScheduled 标志');

// --- 2. 旧 setTimeout 自链已删除 ---
if (src.includes('_scheduleBassPulse')) fail('audio.js 仍含 _scheduleBassPulse(旧 setTimeout 自链未删除)');
else ok('audio.js 无 _scheduleBassPulse(旧 setTimeout 自链已删)');

// --- 3. 冻结降载接口 ---
if (/onFrameBudgetExceeded\s*\(\s*\)\s*\{/.test(src)) {
  ok('onFrameBudgetExceeded() 存在(帧耗时超预算暂停调度)');
  const body = src.slice(src.indexOf('onFrameBudgetExceeded()'), src.indexOf('onFrameBudgetExceeded()') + 400);
  if (/this\._bgmDamp\s*=\s*true/.test(body)) ok('onFrameBudgetExceeded 置 _bgmDamp 降载');
  else fail('onFrameBudgetExceeded 未置 _bgmDamp');
} else {
  fail('audio.js 缺少 onFrameBudgetExceeded()');
}

if (/setFrameStats\s*\(\s*fps\s*\)\s*\{/.test(src)) ok('setFrameStats(fps) 存在(帧率回馈)');
else fail('audio.js 缺少 setFrameStats(fps)');

// --- 4. 自愈恢复(降载时限后自动续排) ---
if (/_dampDeadline/.test(src)) ok('降载恢复时限 _dampDeadline 存在(超时自愈续排)');
else fail('audio.js 缺少 _dampDeadline(自愈恢复时限)');

console.log(errors ? `\n${errors} audio verification error(s)` : '\nAudio verification passed');
process.exit(errors ? 1 : 0);
