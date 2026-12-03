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
import assert from 'node:assert/strict';
import vm from 'node:vm';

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

// --- 3. combo fade timer must not be restarted by each HUD tick ---
{
  const ui = read('src/legacy/ui.js');
  const buffStart = ui.indexOf('  updateBuffBar() {');
  const buffEnd = ui.indexOf('\n  // ====================================================================', buffStart);
  const buffBody = ui.slice(buffStart, buffEnd);
  assert.match(buffBody, /this\._buffBarItems\s*\|\|\s*\(this\._buffBarItems\s*=/,
    'buff bar should reuse its snapshot array');
  assert.match(buffBody, /this\._buffBarItemCache\s*\|\|\s*\(this\._buffBarItemCache\s*=/,
    'buff bar should reuse per-type item objects');
  assert.match(buffBody, /Math\.round\(remaining\s*\/\s*duration\s*\*\s*100\)/,
    'buff ring snapshot should use the displayed percentage precision');
  assert.doesNotMatch(buffBody, /JSON\.stringify/,
    'buff bar should not stringify transient objects on each HUD tick');
  ok('增益栏复用快照/条目,按显示百分比比较而不 stringify');

  const signature = '  updateCombo(combo) {';
  const start = ui.indexOf(signature);
  let open = ui.indexOf('{', start), depth = 0, end = -1;
  for (let i = open; i < ui.length; i++) {
    if (ui[i] === '{') depth++;
    else if (ui[i] === '}' && --depth === 0) { end = i + 1; break; }
  }
  if (start < 0 || end < 0) {
    fail('UIManager.updateCombo(combo) 不存在或无法提取');
  } else {
    const method = ui.slice(start, end).replace(signature, 'function updateCombo(combo) {');
    const timers = new Map();
    let nextTimer = 0, clearedTimers = 0;
    const context = {
      GAME_CONFIG: { BALANCE: { COMBO_MULTIPLIER: 0.02, COMBO_TIMEOUT: 3000 } },
      setTimeout(fn, delay) { const id = ++nextTimer; timers.set(id, { fn, delay }); return id; },
      clearTimeout(id) { if (timers.delete(id)) clearedTimers++; },
    };
    vm.runInNewContext(`this.updateCombo = (${method});`, context);
    const classes = new Set(['combo-text']);
    let className = 'combo-text';
    const el = { textContent: '', offsetWidth: 0 };
    Object.defineProperty(el, 'className', {
      get() { return className; },
      set(value) { className = value; classes.clear(); value.split(/\s+/).filter(Boolean).forEach((name) => classes.add(name)); },
    });
    el.classList = {
      contains(name) { return classes.has(name); },
      add(name) { classes.add(name); className = [...classes].join(' '); },
      remove(name) { classes.delete(name); className = [...classes].join(' '); },
    };
    const manager = { elComboText: el };

    context.updateCombo.call(manager, 0);
    assert.equal(timers.size, 0, 'idle combo should not schedule a fade');
    context.updateCombo.call(manager, 5);
    assert.match(el.textContent, /5 COMBO/);
    context.updateCombo.call(manager, 1);
    assert.equal(timers.size, 1, 'combo end should schedule exactly one fade');
    const fade = [...timers.values()][0];
    assert.equal(fade.delay, 3000);
    for (let i = 0; i < 120; i++) context.updateCombo.call(manager, i % 2);
    assert.equal(timers.size, 1, 'idle HUD ticks must preserve the original fade timer');
    assert.equal(clearedTimers, 0, 'idle HUD ticks must not cancel and recreate the timer');
    timers.clear();
    fade.fn();
    assert.equal(el.textContent, '', 'fade callback should clear stale combo text');
    assert.equal(manager._comboFadeTimer, null);
    context.updateCombo.call(manager, 3);
    assert.match(el.textContent, /3 COMBO/);
    assert(classes.has('active') && /\bactive\b/.test(el.className), 'a new combo should reactivate the HUD label');
    ok('连击结束只安排一个淡出计时器,连续空闲 HUD tick 不会重置计时');
  }
}

// --- 4. buff HUD reuses snapshots and only syncs visible percentage changes ---
{
  const ui = read('src/legacy/ui.js');
  const signature = '  updateBuffBar() {';
  const start = ui.indexOf(signature);
  const open = ui.indexOf('{', start);
  let depth = 0, end = -1;
  for (let i = open; i < ui.length; i++) {
    if (ui[i] === '{') depth++;
    else if (ui[i] === '}' && --depth === 0) { end = i + 1; break; }
  }
  if (start < 0 || end < 0) {
    fail('UIManager.updateBuffBar() 不存在或无法提取');
  } else {
    const method = ui.slice(start, end).replace(signature, 'function updateBuffBar() {');
    let styleWrites = 0;
    function element(tagName) {
      const node = {
        tagName: tagName.toUpperCase(), children: [], className: '', title: '', textContent: '',
        style: { cssText: '', setProperty() { styleWrites++; } },
        get lastChild() { return this.children[this.children.length - 1] || null; },
        appendChild(child) { this.children.push(child); return child; },
        removeChild(child) { const index = this.children.indexOf(child); if (index >= 0) this.children.splice(index, 1); return child; },
        querySelector(selector) { return selector === 'span' ? this.children.find((child) => child.tagName === 'SPAN') || null : null; },
      };
      return node;
    }
    const activeBuffs = new Map([['haste', {
      config: { type: 'buff', icon: '⚡' }, remaining: 8, duration: 10,
    }]]);
    const context = {
      buffManager: { activeBuffs },
      window: { STG_I18N: null },
      document: { createElement: element },
    };
    vm.runInNewContext(`this.updateBuffBar = (${method});`, context);
    const bar = element('div');
    const manager = { elBuffBar: bar };

    context.updateBuffBar.call(manager);
    const items = manager._buffBarItems;
    const firstItem = items[0];
    assert.equal(bar.children.length, 1);
    assert.equal(bar.children[0].title, 'haste (80%)');
    const writesAt80 = styleWrites;

    activeBuffs.get('haste').remaining = 7.96; // still displays 80%
    context.updateBuffBar.call(manager);
    assert.equal(manager._buffBarItems, items, 'snapshot array should be reused');
    assert.equal(manager._buffBarItems[0], firstItem, 'per-type item object should be reused');
    assert.equal(styleWrites, writesAt80, 'same displayed percent should not rewrite ring styles');

    activeBuffs.get('haste').remaining = 7.94; // display changes to 79%
    context.updateBuffBar.call(manager);
    assert.equal(bar.children[0].title, 'haste (79%)');
    assert.equal(manager._buffBarItems[0], firstItem, 'percentage update should retain the cached item');
    assert.equal(styleWrites, writesAt80 + 2, 'changed percent should update both ring properties');

    activeBuffs.clear();
    context.updateBuffBar.call(manager);
    assert.equal(bar.children.length, 0, 'expired buffs should be removed from the HUD');
    ok('增益 HUD 复用运行时快照,相同显示百分比跳过 DOM,过期条目回收');
  }
}

console.log(errors ? `\n${errors} loop verification error(s)` : '\nLoop verification passed');
process.exit(errors ? 1 : 0);
