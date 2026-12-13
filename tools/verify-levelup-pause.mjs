/**
 * verify-levelup-pause.mjs — 升级选技能必须真正暂停游戏
 *
 * 修复的缺陷（用户报的第 1 个问题）：
 *   「升级之后选技能时，后台一直在动」
 *
 * 根因：
 *   `_showLevelUpChoices()` 只设了 `window._isLevelingUp` 标志，而那个标志
 *   **只用于屏蔽输入**（main.js 的按键守卫）。游戏主循环靠 `game.isPaused`
 *   判断是否跳过 `_update` —— 所以选技能时敌人/子弹/波次一直在推进。
 *
 *   而 `_finishLevelUpFlow()` 却无条件调 `game.resume()`，造成第二个现象：
 *   玩家在选技能界面按暂停 → 选完技能 → 被强行 resume → 看起来像
 *   "暂停继续之后立马又进入某个状态"。
 *
 * 本门禁锁三件事：
 *   1 _showLevelUpChoices 会调 game.pause()
 *   2 _finishLevelUpFlow 只在"暂停是本流程加的"时才 resume
 *   3 进选技能前已暂停的情况下，选完不会把玩家的暂停吃掉
 *
 * 用法: node tools/verify-levelup-pause.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function assert(cond, m) { cond ? ok(m) : fail(m); }

const src = fs.readFileSync(path.join(root, 'src/legacy/skills.js'), 'utf8');

/**
 * 取某个方法**定义**的方法体（平衡大括号）。
 *
 * ⚠️ 不能用 `src.indexOf(name + '(')` —— 那会先命中调用点
 *    `this._showLevelUpChoices();`，然后从调用处往后找 `{`，
 *    拿到的是别的代码块（本轮就这么踩的：门禁误报"没有 pause"，
 *    而源码里明明有）。
 *
 * 正确做法：要求名字前是行首缩进、名字后紧跟 `(`，且**后面是 `{`**
 * （调用点的 `)` 后是 `;`，不会匹配）。
 */
function methodBody(name) {
  const re = new RegExp(`^\\s*${name}\\s*\\([^)]*\\)\\s*\\{`, 'm');
  const m = re.exec(src);
  if (!m) return '';
  const start = src.indexOf('{', m.index + m[0].length - 1);
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  return '';
}

// ==================================================================
//  1. 进入选技能必须暂停
// ==================================================================
{
  const body = methodBody('_showLevelUpChoices');
  assert(!!body, '找到 _showLevelUpChoices 方法体');

  assert(/\.pause\s*\(/.test(body),
    '_showLevelUpChoices 调用 game.pause()（否则后台继续推进）');

  // 必须记下"进来之前是否已暂停"，供退出时判断
  assert(/_wasPausedBeforeLevelUp/.test(body),
    '_showLevelUpChoices 记录进入前的暂停状态（_wasPausedBeforeLevelUp）');

  // 不能无条件暂停 —— 玩家本来就暂停时重复 pause 会破坏 pause 的引用计数语义
  assert(/if\s*\(\s*!\s*window\.game\.isPaused/.test(body) || /!\s*game\.isPaused/.test(body),
    '仅在未暂停时才调用 pause（避免重复暂停）');
}

// ==================================================================
//  2. 退出选技能的条件式 resume
// ==================================================================
{
  const body = methodBody('_finishLevelUpFlow');
  assert(!!body, '找到 _finishLevelUpFlow 方法体');

  assert(/\.resume\s*\(/.test(body), '_finishLevelUpFlow 会 resume');

  /*
   * 必须用 `=== false` 判断，不能用 `!wasPaused`：
   *   undefined = 本流程没走过 pause 分支（无选项直接结束）→ 不该 resume
   *   false     = 进来时在运行、我们 pause 过 → 该 resume
   *   true      = 玩家自己按的暂停 → 不动
   * `!undefined` 为 true，会误 resume —— 这是 C2 场景抓到的真缺陷。
   */
  assert(/_wasPausedBeforeLevelUp\s*===\s*false/.test(body),
    '_finishLevelUpFlow 用 === false 判定"我们暂停过"（undefined 不应 resume）');
}

// ==================================================================
//  3. 行为验证：用最小桩跑一遍真实方法
// ==================================================================
{
  /*
   * 从源码里抽出这两个方法体，装进一个带桩的对象上执行。
   * 这样能验证真实行为（pause/resume 调用次数），而不只是查关键字。
   *
   * 注意：methodBody 返回的**已含大括号**（`{ ... }`），所以拼装时写
   * `function name(...) <body>`，不能再补一对括号。
   */
  const showBody = methodBody('_showLevelUpChoices');
  const finishBody = methodBody('_finishLevelUpFlow');

  const calls = { pause: 0, resume: 0 };

  function makeCtx(opts) {
    return {
      _isChoosing: false,
      _pendingLevelUps: 1,
      _wasPausedBeforeLevelUp: undefined,
      getSkillChoices: () => (opts.emptyChoices ? [] : [{ id: 'a' }, { id: 'b' }]),
      onLevelUp: () => {},
      _exitLevelUpScene: () => {},
    };
  }

  const fakeWindow = {
    game: {
      isPaused: false,
      pause() { calls.pause++; this.isPaused = true; },
      resume() { calls.resume++; this.isPaused = false; },
    },
    sceneStack: null,
  };

  const fn = new Function('window', `
    var that = this;
    var _showLevelUpChoices = function () ${showBody};
    var _finishLevelUpFlow = function () ${finishBody};
    // 方法体内部会以 this._finishLevelUpFlow() 互调，必须挂回 ctx
    that._finishLevelUpFlow = _finishLevelUpFlow.bind(that);
    that._showLevelUpChoices = _showLevelUpChoices.bind(that);
    return {
      show: _showLevelUpChoices.bind(that),
      finish: _finishLevelUpFlow.bind(that),
    };
  `);

  // --- 场景 A：正常升级（此前未暂停）---
  {
    calls.pause = 0; calls.resume = 0;
    const ctx = makeCtx({});
    fakeWindow.game.isPaused = false;
    const api = fn.call(ctx, fakeWindow);

    api.show();
    assert(calls.pause === 1, `A1 选技能时调了一次 pause（got ${calls.pause}）`);
    assert(fakeWindow.game.isPaused === true, 'A2 选技能期间 isPaused=true');

    api.finish();
    assert(calls.resume === 1, `A3 选完后调了一次 resume（got ${calls.resume}）`);
    assert(fakeWindow.game.isPaused === false, 'A4 选完后恢复运行');
  }

  // --- 场景 B：玩家先暂停，再触发升级 ---
  {
    calls.pause = 0; calls.resume = 0;
    const ctx = makeCtx({});
    fakeWindow.game.isPaused = true;   // 玩家自己按了暂停
    const api = fn.call(ctx, fakeWindow);

    api.show();
    assert(calls.pause === 0,
      `B1 已暂停时不重复 pause（got ${calls.pause}）`);
    assert(ctx._wasPausedBeforeLevelUp === true, 'B2 记下"进来前已暂停"');

    api.finish();
    assert(calls.resume === 0,
      `B3 已暂停时选完不 resume（否则会吃掉玩家的暂停，got ${calls.resume}）`);
    assert(fakeWindow.game.isPaused === true, 'B4 玩家的暂停状态被保留');
  }

  // --- 场景 C：无可用选项时直接走完流程 ---
  {
    calls.pause = 0; calls.resume = 0;
    const ctx = makeCtx({ emptyChoices: true });
    fakeWindow.game.isPaused = false;
    const api = fn.call(ctx, fakeWindow);

    api.show();
    assert(calls.pause === 0, `C1 无选项时不暂停（got ${calls.pause}）`);
    assert(calls.resume === 0, `C2 无选项时不 resume（got ${calls.resume}）`);
  }
}

if (errors) {
  console.error(`\n${errors} level-up pause assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nLevel-up pause verification passed');
