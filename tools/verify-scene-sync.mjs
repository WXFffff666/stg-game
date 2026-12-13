/**
 * verify-scene-sync.mjs — 场景栈必须与 game.scene 保持同步
 *
 * 修的缺陷（用户报「血条消失 + 永远不死」的真正根因）：
 *
 *   SCENE_TRANSITIONS 表里 `gameplay` 只能从 `characterSelect` 进入，但代码里
 *   **从来没有**调用过 enter('gameplay')/reset('gameplay') —— 于是
 *   sceneStack.active 整局停在 'menu'。后果是一连串的：
 *
 *     · enter('levelUp') / enter('inGameShop') 从 menu 出发不在允许表里 →
 *       全部被拒绝 → 由场景栈投影的 _isLevelingUp / _isWaveShopOpen 恒为 false
 *     · _showWaveShopPopup 的 `if (_isWaveShopOpen) return` 守卫失效 → 可反复弹商店
 *     · 关闭商店时 `sceneStack.active === 'inGameShop'` 判断失败，只能走兜底分支
 *     · game.pause() 是直接调用的（不经场景栈），暂停生效、恢复丢失 →
 *       游戏卡在暂停态：HUD 不再更新（血条看起来"消失"）、玩家不死
 *
 * 本门禁锁三件事：
 *   1 开局代码里必须把场景栈推进到 gameplay
 *   2 SCENE_TRANSITIONS 允许 gameplay 进入它的覆盖层
 *   3 投影逻辑（_isLevelingUp / _isWaveShopOpen）确实由栈顶推导
 *
 * 用法: node tools/verify-scene-sync.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function assert(cond, m) { cond ? ok(m) : fail(m); }

const mainSrc = fs.readFileSync(path.join(root, 'src/legacy/main.js'), 'utf8');
const stackSrc = fs.readFileSync(path.join(root, 'src/data/scene-stack.ts'), 'utf8');

// ==================================================================
//  1. 开局必须把场景栈推进到 gameplay
// ==================================================================
{
  // 找 game.setScene(GAMEPLAY) 的位置，其后应有 sceneStack 的推进
  const setSceneAt = mainSrc.search(/game\.setScene\(\s*cfg\.SCENES\.GAMEPLAY\s*\)/);
  assert(setSceneAt >= 0, '找到 game.setScene(GAMEPLAY) 调用');

  if (setSceneAt >= 0) {
    // 取其后 3000 字符作为"开局初始化"窗口
    const win = mainSrc.slice(setSceneAt, setSceneAt + 3000);
    const advances =
      /sceneStack\.(reset|enter|syncFromLegacy)\(\s*['"]gameplay['"]/.test(win)
      || /sceneStack\.syncFromLegacy\(\s*game\.scene/.test(win);

    assert(advances,
      'game.setScene(GAMEPLAY) 之后同步推进场景栈到 gameplay'
      + '（否则 active 停在 menu，所有覆盖层投影失效）');
  }

  // 全局也不该有"从 menu 直接 enter gameplay"的写法（转换表不允许）
  const badDirect = /sceneStack\.enter\(\s*['"]gameplay['"]/.test(mainSrc);
  assert(!badDirect,
    '不用 enter(\'gameplay\')（menu→gameplay 不在转换表里，会被拒绝；应用 reset）');
}

// ==================================================================
//  2. 转换表允许 gameplay 的覆盖层
// ==================================================================
{
  const m = stackSrc.match(/gameplay:\s*\[([^\]]*)\]/);
  assert(!!m, 'SCENE_TRANSITIONS 有 gameplay 行');
  if (m) {
    for (const scene of ['levelUp', 'inGameShop', 'pause', 'gameOver']) {
      assert(m[1].includes(`'${scene}'`),
        `gameplay 允许进入 ${scene}`);
    }
  }

  // 覆盖层必须能回到 gameplay（否则关闭后无法恢复）
  for (const [scene, back] of [
    ['levelUp', 'gameplay'],
    ['inGameShop', 'gameplay'],
  ]) {
    const mm = stackSrc.match(new RegExp(`${scene}:\\s*\\[([^\\]]*)\\]`));
    assert(!!mm && mm[1].includes(`'${back}'`),
      `${scene} 允许回到 ${back}`);
  }
}

// ==================================================================
//  3. 投影逻辑由栈顶推导（不是独立状态）
// ==================================================================
{
  assert(/_isLevelingUp\s*=\s*this\.active\s*===\s*'levelUp'/.test(stackSrc),
    '_isLevelingUp 由 active === levelUp 投影');
  assert(/_isWaveShopOpen\s*=\s*this\.active\s*===\s*'inGameShop'/.test(stackSrc),
    '_isWaveShopOpen 由 active === inGameShop 投影');

  /*
   * 投影必须真的被调用（不是定义了没人用）。
   * 找 emit 里或 sync 里对这些赋值的执行点。
   */
  const projAt = stackSrc.search(/_isLevelingUp\s*=\s*this\.active/);
  assert(projAt >= 0, '找到投影赋值语句');
  if (projAt >= 0) {
    // 赋值所在的方法体内，应能看出它由 emit/sync 触发
    const before = stackSrc.slice(Math.max(0, projAt - 1200), projAt);
    const inMethod = /(emit|sync|reset|enter|back)\s*\(/.test(before) || /private\s+\w+\s*\(/.test(before);
    assert(inMethod, '投影在场景变更时被触发（emit/sync 路径内）');
  }
}

// ==================================================================
//  4. 运行时行为：模拟场景栈，验证投影正确
//
//  用共享的 tsToScript（TypeScript transpiler）剥类型 —— 手写正则处理不了
//  `Record<SceneId, readonly SceneId[]>` 这类泛型与联合类型（本轮已踩过）。
// ==================================================================
{
  const vm = await import('node:vm');
  const { tsToScript } = await import('./ts-strip.mjs');

  const sandbox = { window: {}, console };
  sandbox.window = sandbox;

  let SceneStackCls = null;
  try {
    const code = tsToScript(path.join(root, 'src/data/scene-stack.ts'), {
      expose: ['SceneStack'],
    });
    vm.default.createContext(sandbox);
    vm.default.runInContext(code, sandbox, { filename: 'scene-stack.js' });
    SceneStackCls = sandbox.SceneStack;
  } catch (e) {
    fail('scene-stack 无法在沙箱中执行: ' + String(e.message).split('\n')[0]);
  }

  if (SceneStackCls) {
    ok('scene-stack 可在沙箱中执行');
    const st = new SceneStackCls();
    st.reset('gameplay');
    assert(st.active === 'gameplay', `reset(gameplay) 后 active=gameplay（got ${st.active}）`);

    const okEnter = st.enter('levelUp');
    assert(okEnter === true, 'gameplay → levelUp 允许');
    assert(sandbox._isLevelingUp === true,
      `进入 levelUp 后 _isLevelingUp 投影为 true（got ${sandbox._isLevelingUp}）`);

    st.back();
    assert(st.active === 'gameplay', 'back 后回到 gameplay');
    assert(sandbox._isLevelingUp === false,
      `退出 levelUp 后 _isLevelingUp 投影为 false（got ${sandbox._isLevelingUp}）`);

    const okShop = st.enter('inGameShop');
    assert(okShop === true, 'gameplay → inGameShop 允许');
    assert(sandbox._isWaveShopOpen === true,
      `进入商店后 _isWaveShopOpen 投影为 true（got ${sandbox._isWaveShopOpen}）`);

    // 关键回归：从 menu 直接进 levelUp 必须被拒绝（这正是原来的 bug 形态）
    const st2 = new SceneStackCls();
    st2.reset('menu');
    const rejected = st2.enter('levelUp');
    assert(rejected === false,
      'menu → levelUp 被拒绝（证明"没进 gameplay 就弹升级"确实会失效）');
  }
}

if (errors) {
  console.error(`\n${errors} scene-sync assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nScene sync verification passed');
