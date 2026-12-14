/**
 * verify-pause-dedupe.mjs — "按 ESC 暂停无效" 门禁
 *
 * 缺陷：按 ESC/P 后游戏没有停（或停一下立刻恢复），暂停面板也不出现。
 *
 * 根因（两个监听器都处理同一个键）：
 *   core.js  window keydown  →  game.togglePause()
 *   ui.js    document keydown → this.onPauseToggle()  →  main.js 里又调一次 togglePause()
 * 一次按键跑两遍切换：暂停 → 立刻恢复，净效果为零。探针探到的是
 * isPaused=false / pause-overlay=none，而玩家看到的是"按了没反应"。
 *
 * 修法：暂停只有一个入口 `game._requestPauseToggle()`，内部按 30ms 窗口去重；
 * ui.onPauseToggle 不再自己切换，只把请求转过去。工具栏暂停按钮同样走这个入口。
 *
 * 本门禁：
 *   1 结构：两条键盘路径都不得直接调 togglePause
 *   2 结构：ui.onPauseToggle 里不得出现 togglePause（只能转调入口）
 *   3 行为：vm 里连续两次调用入口（模拟两个监听器）→ 净暂停一次
 *   4 行为：间隔很久的两次真实按键 → 仍然可以切回运行（去重不能吃掉真实连按）
 *   5 行为：暂停时覆盖层显示、恢复时隐藏（DOM 同步幂等）
 *
 * 用法: node tools/verify-pause-dedupe.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let errors = 0;
const ok = (m) => console.log('OK: ' + m);
const bad = (m) => { console.error('FAIL: ' + m); errors++; };

const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const coreSrc = read('src/legacy/core.js');
const uiSrc = read('src/legacy/ui.js');
const mainSrc = read('src/legacy/main.js');

function methodBody(src, name) {
  const re = new RegExp('^\\s{2}' + name + '\\s*\\([^)]*\\)\\s*\\{', 'm');
  const m = re.exec(src);
  if (!m) return null;
  let i = src.indexOf('{', m.index);
  let depth = 0; const start = i;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  return null;
}

// ------------------------------------------------------------------
//  1. core.js 的键盘处理必须走唯一入口
// ------------------------------------------------------------------
{
  const body = methodBody(coreSrc, '_onKeyDown');
  if (!body) bad('未找到 core.js _onKeyDown');
  else {
    if (/_requestPauseToggle\(\)/.test(body)) ok('core.js 键盘走唯一入口 _requestPauseToggle()');
    else bad('core.js 键盘没有走唯一入口');
    if (/this\.togglePause\(\)/.test(body)) {
      bad('core.js 键盘里仍直接调 togglePause() —— 与 ui.js 叠加会一次按键切两次');
    } else {
      ok('core.js 键盘不再直接调 togglePause()');
    }
  }
  const dedupe = methodBody(coreSrc, '_requestPauseToggle');
  if (!dedupe) bad('未找到 _requestPauseToggle 实现');
  else {
    if (/_lastPauseToggleAt/.test(dedupe)) ok('_requestPauseToggle 有去重时间戳');
    else bad('_requestPauseToggle 没有去重 —— 一次按键仍会被处理两次');
  }
  const sync = methodBody(coreSrc, '_syncPauseOverlay');
  if (sync && /pause-overlay/.test(sync)) ok('_syncPauseOverlay 会同步 pause-overlay');
  else bad('_syncPauseOverlay 不同步覆盖层（暂停时看不到菜单）');
}

// ------------------------------------------------------------------
//  2. ui.js / main.js 不得重复切换
// ------------------------------------------------------------------
{
  /*
   * ui.js 的 keydown 里出现 `this.onPauseToggle()` 是对的（转发），
   * 但**不能**同时出现 togglePause —— 那才是一次按键两次切换。
   */
  const uiKeyBlock = (() => {
    const i = uiSrc.indexOf("document.addEventListener('keydown'");
    return i < 0 ? '' : uiSrc.slice(i, i + 700);
  })();
  if (!uiKeyBlock) bad('ui.js 未找到 keydown 监听');
  else if (/togglePause/.test(uiKeyBlock)) {
    bad('ui.js 的 keydown 里直接调 togglePause（双层切换）');
  } else {
    ok('ui.js 的 keydown 只转发 onPauseToggle，不自己切换');
  }

  const cbBlock = (() => {
    const i = mainSrc.indexOf('ui.onPauseToggle = function');
    return i < 0 ? '' : mainSrc.slice(i, i + 1400);
  })();
  if (!cbBlock) bad('main.js 未找到 ui.onPauseToggle 赋值');
  else {
    // 允许 fallback 分支里的 togglePause（入口不存在时的降级），
    // 但主路径必须是 _requestPauseToggle
    if (/_requestPauseToggle/.test(cbBlock)) ok('ui.onPauseToggle 主路径转调唯一入口');
    else bad('ui.onPauseToggle 没有转调唯一入口');
    // 主路径不得先无条件 togglePause 再转调
    const firstToggle = cbBlock.indexOf('game.togglePause()');
    const firstReq = cbBlock.indexOf('_requestPauseToggle');
    if (firstToggle >= 0 && (firstReq < 0 || firstToggle < firstReq)) {
      bad('ui.onPauseToggle 先自己 togglePause 再转调 —— 仍会双切');
    } else {
      ok('ui.onPauseToggle 不会先自己切换');
    }
  }

  // 工具栏按钮也应走唯一入口
  const tbBlock = (() => {
    const i = mainSrc.indexOf("getElementById('tb-pause')");
    return i < 0 ? '' : mainSrc.slice(i, i + 900);
  })();
  if (tbBlock && /_requestPauseToggle/.test(tbBlock)) ok('工具栏暂停按钮走唯一入口');
  else bad('工具栏暂停按钮没走唯一入口（与 ESC 语义会分裂）');
}

// ------------------------------------------------------------------
//  3. 行为：vm 里跑真实入口 —— 两次同帧调用净暂停一次
// ------------------------------------------------------------------
const coreMethods = ['_requestPauseToggle', '_syncPauseOverlay'];
const bodies = {};
for (const n of coreMethods) {
  const b = methodBody(coreSrc, n);
  if (!b) bad(`vm: 未找到 ${n}`);
  bodies[n] = b || '{}';
}

if (bodies._requestPauseToggle) {
  /*
   * 用可控时钟，精确验证 30ms 窗口：
   *   A 同一时刻两次调用（两个监听器）→ 只切一次
   *   B 间隔 200ms 两次调用（玩家真连按）→ 切两次（回到运行）
   */
  let nowMs = 1000;
  const overlayWrites = [];
  const sandbox = {
    console, Math, Number, Object, JSON, isFinite,
    performance: { now: () => nowMs },
    Date: { now: () => nowMs },
    GAME_CONFIG: { SCENES: { GAMEPLAY: 'gameplay' } },
    document: {
      getElementById: (id) => (id === 'pause-overlay'
        ? { style: { set display(v) { overlayWrites.push(v); }, get display() { return overlayWrites[overlayWrites.length - 1] || 'none'; } } }
        : null),
    },
    sceneStack: null,
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);

  const code = `
    var game = {
      isPaused: false, scene: 'gameplay', _lastPauseToggleAt: undefined,
      pause: function () { this.isPaused = true; },
      resume: function () { this.isPaused = false; },
      togglePause: function () { if (this.isPaused) this.resume(); else this.pause(); },
    };
    var _requestPauseToggle = function () ${bodies._requestPauseToggle};
    var _syncPauseOverlay = function () ${bodies._syncPauseOverlay};
    game._requestPauseToggle = _requestPauseToggle;
    game._syncPauseOverlay = _syncPauseOverlay;
    globalThis.__game = game;
  `;
  try {
    vm.runInContext(code, sandbox);
    const g = sandbox.__game;

    // A: 同帧两次（两个监听器同时到达）
    nowMs = 1000;
    g._requestPauseToggle();
    g._requestPauseToggle();
    if (g.isPaused === true) {
      ok('vm 行为：同帧两次按键请求 → 净效果为"已暂停"（去重生效）');
    } else {
      bad(`vm 行为：同帧两次按键请求后 isPaused=${g.isPaused} —— 一次 ESC 仍被切了两次`);
    }
    const shownWhenPaused = overlayWrites[overlayWrites.length - 1];
    if (shownWhenPaused === 'flex') ok('vm 行为：暂停时覆盖层显示（display=flex）');
    else bad(`vm 行为：暂停时覆盖层是 ${shownWhenPaused}（玩家看不到暂停菜单）`);

    // B: 间隔 200ms 再按一次（真实连按）→ 应恢复运行
    nowMs = 1000 + 200;
    g._requestPauseToggle();
    if (g.isPaused === false) {
      ok('vm 行为：间隔 200ms 的第二次按键正常恢复运行（去重不吃真实连按）');
    } else {
      bad(`vm 行为：间隔 200ms 后 isPaused=${g.isPaused} —— 去重窗口过宽，玩家无法取消暂停`);
    }
    if (overlayWrites[overlayWrites.length - 1] === 'none') {
      ok('vm 行为：恢复运行时覆盖层隐藏');
    } else {
      bad('vm 行为：恢复运行后覆盖层仍显示');
    }

    // C: 边界 —— 29ms 内应被吃掉，31ms 外应生效
    nowMs = 5000;
    g.isPaused = false; g._lastPauseToggleAt = undefined;
    g._requestPauseToggle();      // paused
    const afterFirst = g.isPaused;
    nowMs = 5000 + 29;
    g._requestPauseToggle();      // 29ms 后：应被吃掉，仍 paused
    const after29 = g.isPaused;
    nowMs = 5000 + 100;
    g._requestPauseToggle();      // 100ms 后：应生效
    const after100 = g.isPaused;
    if (afterFirst === true && after29 === true && after100 === false) {
      ok('vm 行为：去重窗口边界正确（29ms 内合并，100ms 外生效）');
    } else {
      bad(`vm 行为：去重窗口边界不对（首=${afterFirst} 29ms=${after29} 100ms=${after100}）`);
    }
  } catch (e) {
    bad('vm 行为脚本异常: ' + e.message);
  }
}

if (errors) {
  console.error(`\n${errors} pause-dedupe assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nPause dedupe verification passed');
