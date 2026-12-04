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

// --- 5. background gradient must be cached, not rebuilt every frame ---
{
  const main = read('src/legacy/main.js');
  const idx = main.indexOf('function drawBackground(ctx)');
  if (idx === -1) {
    fail('main.js 未找到 drawBackground');
  } else {
    const body = main.slice(idx, main.indexOf('function drawUIOverlay(ctx)'));
    const gradCalls = (body.match(/createLinearGradient\s*\(/g) || []).length;
    if (gradCalls === 0 && /_getBackgroundGradient\s*\(\s*ctx\s*\)/.test(body)) {
      ok('背景绘制复用缓存渐变(每帧不再 createLinearGradient)');
    } else {
      fail(`背景绘制每帧仍创建渐变: createLinearGradient=${gradCalls} 复用=${/_getBackgroundGradient/.test(body)}`);
    }
    // 缓存必须在尺寸变化时失效, 否则 resize 后星空渐变被拉伸
    const helperIdx = main.indexOf('function _getBackgroundGradient(ctx)');
    const helper = helperIdx === -1 ? '' : main.slice(helperIdx, main.indexOf('function drawBackground(ctx)'));
    if (/_bgGradH\s*===\s*h/.test(helper) && /_bgGradH\s*=\s*h/.test(helper)) {
      ok('背景渐变缓存按画布高度失效(resize 后重建)');
    } else {
      fail('背景渐变缓存缺少按尺寸失效逻辑');
    }
  }
}

// --- 6. HUD segment caches: HP colour / low-HP warning only write on change ---
{
  const ui = read('src/legacy/ui.js');
  const extract = (sig, endMark) => {
    const start = ui.indexOf(sig);
    if (start === -1) return '';
    const end = ui.indexOf(endMark, start);
    return ui.slice(start, end === -1 ? start + 1200 : end);
  };
  const hpColor = extract('  updateHPColor(hpPct) {', '\n  // ====');
  assert.match(hpColor, /_hpSegmentCache/, 'HP colour should cache its segment');
  assert.match(hpColor, /if\s*\(this\._hpSegmentCache === segment\) return;/,
    'HP colour should early-return when the segment is unchanged');
  ok('HP 颜色按分段缓存,同段不写 classList');

  const lowHp = extract('  updateLowHpWarning() {', '\n  // ====');
  assert.match(lowHp, /_lowHpState/, 'low-HP warning should cache its state');
  assert.match(lowHp, /if\s*\(this\._lowHpState === state\) return;/,
    'low-HP warning should early-return when the state is unchanged');
  assert.match(lowHp, /classList\.toggle\('critical'/, 'critical class should be toggled by state');
  ok('低血量警告按三态缓存,同态不写 classList');
}

// --- 7. weapon cooldown overlay must actually be driven per tick ---
{
  const ui = read('src/legacy/ui.js');
  // 7a. 冷却同步方法存在
  const syncIdx = ui.indexOf('  _syncWeaponCooldowns(weaponSlots) {');
  if (syncIdx === -1) {
    fail('UIManager._syncWeaponCooldowns 不存在(武器冷却不会显示)');
  } else {
    ok('UIManager._syncWeaponCooldowns 存在');
    const body = ui.slice(syncIdx, ui.indexOf('\n  /**', syncIdx + 10));
    assert.match(body, /weapon-cooldown-overlay/, 'cooldown overlay should be created lazily');
    assert.match(body, /\.remove\(\)/, 'ready slots should drop the overlay');
    assert.match(body, /overlay\.style\.height !== h/, 'height should only be written on change');
    assert.doesNotMatch(body, /\.querySelector\(/, 'per-tick sync should reuse cached overlay nodes');
  }
  // 7b. 静态签名命中时仍刷新冷却(不能跟着 return 一起跳过)
  const wbIdx = ui.indexOf('  updateWeaponBar(weaponSlots, activeWeaponId, passiveSlots) {');
  const wbBody = wbIdx === -1 ? '' : ui.slice(wbIdx, ui.indexOf('  _syncWeaponCooldowns', wbIdx));
  assert.match(wbBody, /if \(!this\._weaponBarDirty && this\._weaponBarCache === cacheKey\) \{[\s\S]*?_syncWeaponCooldowns/,
    'cache hit must still refresh cooldown overlays');
  ok('武器栏签名命中时仍刷新冷却遮罩');
  // 7c. 重建路径不再删除遮罩(否则动画每 3 帧被抹掉)
  assert.doesNotMatch(wbBody, /var cd = slot\.querySelector\('\.weapon-cooldown-overlay'\);\s*\n\s*if \(cd\) cd\.remove\(\);/,
    'rebuild must not delete the cooldown overlay');
  ok('武器栏重建不再抹掉冷却遮罩');
  // 7d. updateHUD 不再每 tick 定义内联冷却闭包
  const hudIdx = ui.indexOf('  updateHUD() {');
  const hudBody = hudIdx === -1 ? '' : ui.slice(hudIdx, ui.indexOf('  // ====', hudIdx + 10));
  assert.doesNotMatch(hudBody, /function _weaponCooldownPct/, 'inline closure per HUD tick should be gone');
  assert.match(hudBody, /this\._weaponCooldownPct\(/, 'HUD should delegate to the method');
  assert.match(ui, /\n  _weaponCooldownPct\(wId, slot, stats, rateCache\) \{/, 'method definition missing');
  ok('冷却百分比改为方法 + 每 tick 射速缓存,不再每帧新建闭包');
}

// --- 8. runtime behaviour: weapon cooldown overlay syncs incrementally ---
{
  const ui = read('src/legacy/ui.js');
  const signature = '  _syncWeaponCooldowns(weaponSlots) {';
  const start = ui.indexOf(signature);
  const open = ui.indexOf('{', start);
  let depth = 0, end = -1;
  for (let i = open; start >= 0 && i < ui.length; i++) {
    if (ui[i] === '{') depth++;
    else if (ui[i] === '}' && --depth === 0) { end = i + 1; break; }
  }
  if (start < 0 || end < 0) {
    fail('UIManager._syncWeaponCooldowns 无法提取');
  } else {
    const method = ui.slice(start, end).replace(signature, 'function _syncWeaponCooldowns(weaponSlots) {');
    let heightWrites = 0;
    let created = 0;
    function element(tagName) {
      const node = {
        tagName: tagName.toUpperCase(), className: '', children: [], parentNode: null, removed: false,
        style: { height: '', set cssText(v) { this.height = v; } },
        get lastChild() { return this.children[this.children.length - 1] || null; },
        appendChild(child) { child.parentNode = this; child.removed = false; this.children.push(child); return child; },
        removeChild(child) { const i = this.children.indexOf(child); if (i >= 0) this.children.splice(i, 1); child.parentNode = null; return child; },
        remove() { if (this.parentNode) this.parentNode.removeChild(this); this.removed = true; },
      };
      Object.defineProperty(node.style, 'height', {
        get() { return this._h || ''; },
        set(v) { heightWrites++; this._h = v; },
      });
      created++;
      return node;
    }
    const context = { document: { createElement: element } };
    vm.runInNewContext(`this._syncWeaponCooldowns = (${method});`, context);

    const grid = element('div');
    const cellA = element('div');
    const cellB = element('div');
    grid.appendChild(cellA);
    grid.appendChild(cellB);
    const manager = { elWeaponGrid: grid };

    const slotA = { id: 'pulse', cooldownPct: 0.5 };
    const slotB = { id: 'laser', cooldownPct: 0 };

    context._syncWeaponCooldowns.call(manager, [slotA, slotB]);
    assert.equal(cellA.children.length, 1, 'cooldown overlay should be created for an active cooldown');
    assert.equal(cellA.children[0].style.height, '50%');
    assert.equal(cellB.children.length, 0, 'ready weapon should have no overlay');
    const createdAfterFirst = created;
    const writesAfterFirst = heightWrites;

    // 同一整数百分比: 不写样式、不新建节点
    slotA.cooldownPct = 0.497;
    context._syncWeaponCooldowns.call(manager, [slotA, slotB]);
    assert.equal(heightWrites, writesAfterFirst, 'same displayed percent must not rewrite height');
    assert.equal(created, createdAfterFirst, 'cached overlay should be reused');

    // 百分比变化: 同一节点更新
    slotA.cooldownPct = 0.497 - 0.02;
    context._syncWeaponCooldowns.call(manager, [slotA, slotB]);
    assert.equal(cellA.children[0].style.height, '48%');
    assert.equal(created, createdAfterFirst, 'percent change should reuse the cached node');

    // 冷却结束: 遮罩移除, 缓存指针清空
    slotA.cooldownPct = 0;
    context._syncWeaponCooldowns.call(manager, [slotA, slotB]);
    assert.equal(cellA.children.length, 0, 'finished cooldown should drop its overlay');
    assert.equal(slotA._cdOverlay, null);

    // 再次进入冷却: 重新创建并挂回同一格
    slotA.cooldownPct = 0.8;
    context._syncWeaponCooldowns.call(manager, [slotA, slotB]);
    assert.equal(cellA.children.length, 1);
    assert.equal(cellA.children[0].style.height, '80%');
    ok('武器冷却遮罩按整数百分比增量同步: 同值不写 DOM, 变化更新同一节点, 就绪移除');
  }
}

// --- 9. wave spawner wiring: HUD + affix system must actually see it ---
{
  const ui = read('src/legacy/ui.js');
  const main = read('src/legacy/main.js');
  // 9a. main.js 必须把生成器挂到 window(ui.js 读取)与 game(词缀读取)
  const assignIdx = main.indexOf('window.waveSpawner = waveSpawner;');
  const gameAssign = main.indexOf('game._waveSpawner = waveSpawner;');
  if (assignIdx > 0) ok('main.js 将 waveSpawner 挂到 window(HUD 可读)');
  else fail('main.js 未把 waveSpawner 挂到 window — HUD 波次永远停在 0');
  if (gameAssign > 0) ok('main.js 将 waveSpawner 挂到 game._waveSpawner(词缀系统可读)');
  else fail('main.js 未把 waveSpawner 挂到 game._waveSpawner — 精英词缀永不触发');

  // 9b. ui.js 必须在 updateHUD 内就地声明 waveSpawner(不能依赖未声明标识符)
  const hudIdx = ui.indexOf('  updateHUD() {');
  const hudBody = hudIdx === -1 ? '' : ui.slice(hudIdx, ui.indexOf('  // ====', hudIdx + 10));
  const declMatch = /(?:var|let|const)\s+waveSpawner\s*=\s*window\.waveSpawner/.exec(hudBody);
  if (!declMatch) {
    fail('updateHUD 缺少 `var waveSpawner = window.waveSpawner || null;` 声明');
  } else {
    // 声明之前的代码里不得出现对 waveSpawner 的实际使用(注释不算)
    const beforeDecl = hudBody
      .slice(0, declMatch.index)
      .replace(/\/\/[^\n]*/g, '')      // 去掉行注释
      .replace(/\/\*[\s\S]*?\*\//g, ''); // 去掉块注释
    if (/(?<![\w.'"`])waveSpawner\b/.test(beforeDecl)) {
      fail('updateHUD 在声明前就使用了 waveSpawner');
    } else {
      ok('updateHUD 内先声明 waveSpawner 再使用(无未声明标识符)');
    }
  }
  // 不得残留旧写法 `typeof waveSpawner !== 'undefined'`
  // (在模块严格模式下, 对未声明标识符取 typeof 之前就已经抛错)
  assert.doesNotMatch(hudBody, /typeof\s+waveSpawner\s*!==\s*'undefined'/,
    'typeof guard on an undeclared identifier still throws in module strict mode');
  ok('ui.js updateHUD 通过 window.waveSpawner 安全读取(无未声明标识符)');

  // 9c. 退出战斗时两处引用都要清空(避免下一局指向上局的陈旧生成器)
  assert.match(main, /window\.waveSpawner = null;/, 'backToMenu should clear window.waveSpawner');
  assert.match(main, /game\._waveSpawner = null;/, 'backToMenu should clear game._waveSpawner');
  ok('退出战斗时清空 waveSpawner 两处引用');
}

console.log(errors ? `\n${errors} loop verification error(s)` : '\nLoop verification passed');
process.exit(errors ? 1 : 0);