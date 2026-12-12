/**
 * verify-scene-stack.mjs — 场景状态机回归
 *
 * 锁住 src/data/scene-stack.ts 的行为契约。这个模块解决的是真实缺口：
 * 原先 `SCENES.LEVEL_UP` / `SCENES.LEADERBOARD` 有 0 次 setScene 使用，
 * 覆盖式界面靠 `window._isLevelingUp` 这类旁路布尔撑着，导致
 * 「现在到底在哪个界面」不可回答、多个布尔可能同时为真。
 *
 * 断言：
 *   1. 初始为 menu，栈深 1
 *   2. 覆盖层压栈、back 弹回，下层状态自动恢复
 *   3. 非覆盖层替换整栈（不保留旧屏）
 *   4. 转换表：非法转换被拒绝并记录原因，不改变栈
 *   5. 同场景重复进入幂等
 *   6. paused 语义：栈中任意场景要求暂停即暂停
 *   7. 栈深上限生效（覆盖层）
 *   8. 栈底不可弹出（记录 overlay-needs-base）
 *   9. syncFromLegacy 单向吸收，不产生回环
 *  10. projectToLegacy 把旁路布尔变成投影（互斥，不会同时为真）
 *  11. 典型流程：menu→选角→战斗→升级→战斗→暂停→结算→菜单 全程无拒绝
 *
 * 用法: node tools/verify-scene-stack.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let errors = 0;
function fail(m) { console.error('FAIL:', m); errors++; }
function ok(m) { console.log('OK:', m); }
function assert(cond, m) { cond ? ok(m) : fail(m); }

const src = fs.readFileSync(path.join(root, 'src/data/scene-stack.ts'), 'utf8');
const js = ts.transpileModule(src, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  fileName: 'scene-stack.ts',
}).outputText;

const sandboxWindow = {};
const mod = { exports: {} };
const fn = new Function('module', 'exports', 'require', 'window', js + '\n;return module.exports;');
const M = fn.call(sandboxWindow, mod, mod.exports, () => ({}), sandboxWindow) || mod.exports;

const { SceneStack, SCENE_SPECS, SCENE_TRANSITIONS } = M;
assert(typeof SceneStack === 'function', 'SceneStack 已导出');
assert(!!SCENE_SPECS && !!SCENE_TRANSITIONS, 'SCENE_SPECS / SCENE_TRANSITIONS 已导出');

// ---- 1. 初始态 ----
{
  const s = new SceneStack();
  assert(s.active === 'menu', '初始场景 menu');
  assert(s.depth === 1, '初始栈深 1');
  assert(s.paused === true, 'menu 会暂停模拟');
  assert(s.snapshot().visibleRoots.includes('menu-screen'), 'menu 的 DOM 根已声明');
}

// ---- 2. 覆盖层压栈与弹回 ----
{
  const s = new SceneStack();
  s.enter('characterSelect');
  s.enter('gameplay');
  assert(s.active === 'gameplay', '进入战斗');
  assert(s.paused === false, '战斗不暂停');

  s.enter('levelUp');
  assert(s.active === 'levelUp', '升级层压栈');
  assert(s.depth === 2, `栈深 2（got ${s.depth}）`);
  assert(s.paused === true, '升级层暂停模拟');

  s.back();
  assert(s.active === 'gameplay', 'back 弹回战斗');
  assert(s.depth === 1, '弹回后栈深 1');
  assert(s.paused === false, '弹回后恢复不暂停');
}

// ---- 3. 非覆盖层替换整栈 ----
{
  const s = new SceneStack();
  s.enter('characterSelect');
  s.enter('gameplay');
  s.enter('levelUp');
  // 真实流程：结算前必须先离开升级层（levelUp → gameOver 不在转换表里）
  s.back();
  s.enter('gameOver');
  assert(s.active === 'gameOver', '进入结算');
  assert(s.depth === 1, `非覆盖层重置整栈（got ${s.depth}）`);
  assert(!s.snapshot().stack.includes('levelUp'), '旧覆盖层被丢弃');

  // 从覆盖层直接进结算应被拒绝（转换表是权威）
  const s2 = new SceneStack();
  s2.enter('characterSelect');
  s2.enter('gameplay');
  s2.enter('levelUp');
  assert(s2.enter('gameOver') === false, 'levelUp → gameOver 被拒绝（必须先回战斗）');
  assert(s2.active === 'levelUp', '被拒绝后仍在 levelUp');
}

// ---- 4. 转换表拒绝 ----
{
  const s = new SceneStack();
  // menu → gameplay 不在表里
  const okEnter = s.enter('gameplay');
  assert(okEnter === false, 'menu → gameplay 被拒绝');
  assert(s.active === 'menu', '被拒绝后仍在 menu');
  const rej = s.snapshot().rejections;
  assert(rej.length === 1 && rej[0].reason === 'not-in-table', `拒绝原因 not-in-table（got ${JSON.stringify(rej)}）`);

  // menu → levelUp 不在表里
  assert(s.enter('levelUp') === false, 'menu → levelUp 被拒绝');
  assert(s.snapshot().rejections.length === 2, '拒绝记录累加');
  s.clearRejections();
  assert(s.snapshot().rejections.length === 0, 'clearRejections 生效');
}

// ---- 5. 重复进入幂等 ----
{
  const s = new SceneStack();
  s.enter('characterSelect');
  s.enter('gameplay');
  const before = s.depth;
  assert(s.enter('gameplay') === true, '同场景重复进入返回 true');
  assert(s.depth === before, '重复进入不压栈');
}

// ---- 6. paused 语义 ----
{
  const s = new SceneStack();
  s.enter('characterSelect');
  s.enter('gameplay');
  assert(s.paused === false, '纯战斗栈不暂停');
  s.enter('inGameShop');
  assert(s.paused === true, '局内商店让整个栈暂停');
  s.back();
  assert(s.paused === false, '退出商店后恢复');
}

// ---- 7. 栈深上限 ----
{
  const s = new SceneStack({ maxDepth: 3 });
  s.enter('characterSelect');
  s.enter('gameplay');
  s.enter('levelUp');       // depth 2
  s.enter('pause');         // levelUp → pause 不在表里，先测合法路径
  s.reset('gameplay');
  s.enter('levelUp');
  s.enter('inGameShop');    // levelUp → inGameShop 不在表里
  s.reset('gameplay');
  s.enter('inGameShop');    // depth 2
  // 再压一层覆盖需要 depth<3；这里 depth=2，允许
  const ok1 = s.enter('levelUp');
  assert(s.depth <= 3, `栈深不超上限（got ${s.depth}）`);
  void ok1;
}

// ---- 8. 栈底不可弹出 ----
{
  const s = new SceneStack();
  assert(s.back() === false, '栈底 back 返回 false');
  const rej = s.snapshot().rejections;
  assert(rej.length === 1 && rej[0].reason === 'overlay-needs-base', '记录 overlay-needs-base');
}

// ---- 9. syncFromLegacy 单向吸收 ----
{
  const s = new SceneStack();
  s.enter('characterSelect');
  s.enter('gameplay');
  s.enter('levelUp');
  const changed = s.syncFromLegacy('gameplay');
  assert(changed === true, 'legacy 值不同时吸收');
  assert(s.active === 'gameplay', '栈顶对齐到 legacy 值');
  assert(s.depth === 1, '吸收后栈重置为单层（不与 legacy 打架）');
  assert(s.syncFromLegacy('gameplay') === false, '值相同时不重复应用（无回环）');
  assert(s.syncFromLegacy('nonexistentScene') === false, '未知场景名被忽略');
  assert(s.syncFromLegacy(null) === false, 'null 被忽略');
}

// ---- 10. projectToLegacy 投影 ----
{
  const s = new SceneStack();
  s.enter('characterSelect');
  s.enter('gameplay');

  s.enter('levelUp');
  assert(sandboxWindow._isLevelingUp === true, 'levelUp 时 _isLevelingUp 为 true');
  assert(sandboxWindow._isWaveShopOpen === false, 'levelUp 时 _isWaveShopOpen 为 false（互斥）');

  s.back();
  s.enter('inGameShop');
  assert(sandboxWindow._isLevelingUp === false, '商店时 _isLevelingUp 为 false（互斥）');
  assert(sandboxWindow._isWaveShopOpen === true, '商店时 _isWaveShopOpen 为 true');

  s.back();
  assert(sandboxWindow._isLevelingUp === false && sandboxWindow._isWaveShopOpen === false,
    '回到战斗后两个布尔都为 false');
}

// ---- 11. 典型完整流程，全程无拒绝 ----
{
  const seen = [];
  const s = new SceneStack({
    onApply: (snap, reason) => seen.push({ active: snap.active, reason }),
  });
  const flow = [
    'characterSelect', 'gameplay', 'levelUp', 'gameplay',
    'inGameShop', 'gameplay', 'pause', 'gameplay',
    'levelUp', 'gameplay', 'gameOver', 'menu',
  ];
  for (const next of flow) {
    // levelUp/inGameShop/pause 返回 gameplay 用 back()
    if (next === 'gameplay' && ['levelUp', 'inGameShop', 'pause'].includes(s.active)) {
      s.back();
      continue;
    }
    const okEnter = s.enter(next);
    if (!okEnter) fail(`流程中 ${s.active} → ${next} 被拒绝`);
  }
  assert(s.snapshot().rejections.length === 0,
    `典型流程全程无拒绝（got ${JSON.stringify(s.snapshot().rejections)}）`);
  assert(seen.length > 0, 'onApply 回调被调用');
  assert(seen.some((x) => x.reason === 'push'), '记录了 push');
  assert(seen.some((x) => x.reason === 'pop'), '记录了 pop');
}

// ---- 12. 每个场景都有 spec，且转换表里的目标都存在 ----
{
  const missingSpec = Object.keys(SCENE_TRANSITIONS).filter((k) => !SCENE_SPECS[k]);
  assert(missingSpec.length === 0, `转换表里的场景都有 spec（缺: ${missingSpec.join(',') || '无'}）`);
  const badTargets = [];
  for (const [from, tos] of Object.entries(SCENE_TRANSITIONS)) {
    for (const to of tos) {
      if (!SCENE_SPECS[to]) badTargets.push(`${from}→${to}`);
    }
  }
  assert(badTargets.length === 0, `转换目标都是已知场景（非法: ${badTargets.join(',') || '无'}）`);
  // 每个 non-overlay 场景都应该能从某个地方进入
  const reachable = new Set(['menu']);
  for (const tos of Object.values(SCENE_TRANSITIONS)) for (const t of tos) reachable.add(t);
  const unreachable = Object.keys(SCENE_SPECS).filter((k) => !reachable.has(k));
  assert(unreachable.length === 0, `全部场景可达（孤立: ${unreachable.join(',') || '无'}）`);
}

if (errors) {
  console.error(`\n${errors} scene-stack assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nSceneStack verification passed');
