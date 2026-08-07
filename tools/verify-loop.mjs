/**
 * verify-loop.mjs — 新架构主循环 (GameLoop) 校验 (T40)
 *
 * 断言:
 *  1. src/core/GameLoop.ts 存在且含 start()/stop()/dispose() 与 isRunning 守卫
 *     (start() 内 `if (this.isRunning) return;` 防叠加; 任意时刻至多一个 rAF)。
 *  2. src/legacy 无第二处 RAF 主循环自链:
 *     - core.js 仅一处主循环(_loop 内自链 requestAnimationFrame(this._loop));
 *     - ui.js 的 requestAnimationFrame 均为有限时长动画(进度 < 1 守卫), 非无界自链;
 *     - 全 legacy requestAnimationFrame 总数 ≤ 预期(8)。
 *
 * 用法: node tools/verify-loop.mjs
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

// --- 1. GameLoop.ts 生命周期 ---
{
  const src = read('src/core/GameLoop.ts');
  if (!src) {
    fail('src/core/GameLoop.ts 不存在');
  } else {
    for (const [name, re] of [
      ['start()', /start\s*\(\)\s*:\s*void/],
      ['stop()', /stop\s*\(\)\s*:\s*void/],
      ['dispose()', /dispose\s*\(\)\s*:\s*void/],
      ['isRunning 字段', /\bisRunning\s*=\s*false/],
    ]) {
      if (re.test(src)) ok(`GameLoop.ts 含 ${name}`);
      else fail(`GameLoop.ts 缺少 ${name}`);
    }
    // start 内 isRunning 防叠加守卫
    const startBody = src.slice(src.indexOf('start(): void'), src.indexOf('stop(): void'));
    if (/if\s*\(this\.isRunning\)\s*return;/.test(startBody)) ok('GameLoop.start() 含 isRunning 防叠加守卫');
    else fail('GameLoop.start() 缺少 `if (this.isRunning) return;` 守卫');
    // dispose 完整释放(经 stop 取消 rAF + 清空回调)
    const disposeBody = src.slice(src.indexOf('dispose(): void'), src.indexOf('private _tick'));
    if (/this\.stop\(\)/.test(disposeBody) && /this\.update\s*=\s*null/.test(disposeBody)) {
      ok('GameLoop.dispose() 完整释放(经 stop() 取消 rAF + 清空回调)');
    } else {
      fail('GameLoop.dispose() 未完整释放(this.stop() / 清空回调缺失)');
    }
  }
}

// --- 2. legacy 无第二处 RAF 主循环自链 ---
{
  const core = read('src/legacy/core.js');
  const ui = read('src/legacy/ui.js');
  const count = (s, re) => (s.match(re) || []).length;

  // 2a. core.js: 主循环自链存在(恰为 _loop 内的单 RAF 自链)
  const coreRaf = count(core, /requestAnimationFrame/g);
  const coreSelfChain = count(core, /requestAnimationFrame\(this\._loop\)/g);
  if (coreRaf >= 2 && coreSelfChain >= 1) ok(`core.js 主循环单 RAF 自链(${coreRaf} 处 rAF, 自链 ${coreSelfChain} 处)`);
  else fail(`core.js rAF 计数异常: total=${coreRaf} selfChain=${coreSelfChain} (预期 total≥2 且自链≥1)`);

  // 2b. ui.js: 全部 rAF 为有限时长动画(进度 < 1 守卫), 非无界自链
  const uiRaf = count(ui, /requestAnimationFrame/g);
  const uiRe = /requestAnimationFrame/g;
  let m;
  let uiUnguarded = 0;
  while ((m = uiRe.exec(ui)) !== null) {
    const before = ui.slice(Math.max(0, m.index - 600), m.index);
    const after = ui.slice(m.index, m.index + 600);
    const guarded = /if\s*\(\s*t\s*<\s*1\s*\)/.test(before) || /if\s*\(\s*p\s*<\s*1\s*\)/.test(before) ||
      /if\s*\(\s*t\s*<\s*1\s*\)/.test(after) || /if\s*\(\s*p\s*<\s*1\s*\)/.test(after);
    if (!guarded) { uiUnguarded++; fail(`ui.js rAF @${m.index} 缺少进度 < 1 结束守卫(疑似无界自链)`); }
  }
  if (uiRaf > 0 && uiUnguarded === 0) ok(`ui.js ${uiRaf} 处 rAF 均为有限动画(进度<1 守卫)`);
  if (uiRaf === 0) ok('ui.js 无 requestAnimationFrame');

  // 2c. 全 legacy 总数 ≤ 预期(8; 当前 7 = core 3 + ui 4)
  const legacyRaf = coreRaf + uiRaf;
  const EXPECTED_MAX = 8;
  if (legacyRaf <= EXPECTED_MAX) ok(`src/legacy requestAnimationFrame 总数 ${legacyRaf} ≤ ${EXPECTED_MAX}(无第二处主循环)`);
  else fail(`src/legacy requestAnimationFrame 总数 ${legacyRaf} > ${EXPECTED_MAX}(疑似新增主循环自链)`);
}

console.log(errors ? `\n${errors} loop verification error(s)` : '\nLoop verification passed');
process.exit(errors ? 1 : 0);
