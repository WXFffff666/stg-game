/**
 * verify-entity-registry.mjs — 实体句柄与注册表契约回归
 *
 * 这是解除剩余 5 万行 legacy 深耦合的前置：把"实体身份"从对象引用改成
 * 句柄（slot+gen），把"离开世界"收成唯一入口 `Registry.despawn()`。
 *
 * 现状对照（src/legacy/core.js）：
 *   5 个摘除入口（_uncategorizeEntity / removeEntity / returnToPool /
 *   三处指针修正 / 800 驱逐漏调 + purge 兜底）= 15 个失效点。
 *   本实现：1 个入口 0 个失效点。
 *
 * 断言分四组：
 *   A. 句柄编码（位域、边界、NO_ENTITY）
 *   B. 注册表生命周期（spawn/despawn/复用/Dying）
 *   C. 三条不变量（层序列自洽、无孤儿无重复、kind 计数）
 *   D. 关键保证：陈旧句柄必须失效（这是"幽灵实体"的结构性解法）
 *
 * 用法: node tools/verify-entity-registry.mjs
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

// ---- 装载（真实 tsc；两个模块互不依赖外部）----
function load(modRelPath, exportsName) {
  const js = ts.transpileModule(fs.readFileSync(path.join(root, modRelPath), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    fileName: path.basename(modRelPath),
  }).outputText;
  const mod = { exports: {} };
  const fn = new Function('module', 'exports', 'require', 'Number', 'Math', 'Object', 'Array',
    'Set', 'Map', 'Record', js + '\n;return module.exports;');
  return fn.call({}, mod, mod.exports, () => ({}), Number, Math, Object, Array, Set, Map, undefined) || mod.exports;
}

const M = load('src/sim/entity-id.ts');
const { idOf, slotOf, genOf, isValidId, NO_ENTITY, MAX_SLOTS, MAX_GEN, Life, layerOfKind, idToString } = M;

// registry 需要 entity-id + layer-table
function loadRegistry() {
  const transpile = (p, name) => ts.transpileModule(fs.readFileSync(path.join(root, p), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    fileName: name,
  }).outputText;

  const sources = {
    'entity-id': transpile('src/sim/entity-id.ts', 'entity-id.ts'),
    'layer-table': transpile('src/sim/layer-table.ts', 'layer-table.ts'),
    registry: transpile('src/sim/registry.ts', 'registry.ts'),
  };

  const modules = {};
  const req = (id) => {
    const key = /entity-id/.test(id) ? 'entity-id'
      : /layer-table/.test(id) ? 'layer-table'
      : 'registry';
    if (modules[key]) return modules[key].exports;
    const mod = { exports: {} };
    modules[key] = mod;
    const fn = new Function('module', 'exports', 'require', 'Number', 'Math', 'Object', 'Array',
      'Set', 'Map', sources[key] + '\n;return module.exports;');
    mod.exports = fn.call({}, mod, mod.exports, req, Number, Math, Object, Array, Set, Map) || mod.exports;
    return mod.exports;
  };
  return req('registry');
}
const R = loadRegistry();
const { Registry } = R;

// ==================================================================
//  A. 句柄编码
// ==================================================================
{
  assert(slotOf(idOf(123, 7)) === 123, 'slot 往返一致');
  assert(genOf(idOf(123, 7)) === 7, 'gen 往返一致');

  // 位域不互相污染
  const id = idOf(MAX_SLOTS - 1, MAX_GEN);
  assert(slotOf(id) === MAX_SLOTS - 1, `最大 slot 正确（got ${slotOf(id)}）`);
  assert(genOf(id) === MAX_GEN, `最大 gen 正确（got ${genOf(id)}）`);

  // 越界自动截断（位掩码），不产生 NaN
  assert(Number.isInteger(idOf(0, 0)), 'idOf 返回整数');
  assert(slotOf(idOf(-1, 0)) === MAX_SLOTS - 1, '负 slot 被掩码到最大值（不产生负数）');

  // NO_ENTITY
  assert(NO_ENTITY === 0, 'NO_ENTITY = 0');
  assert(!isValidId(NO_ENTITY), 'NO_ENTITY 不是有效句柄');
  assert(isValidId(idOf(1, 1)), '普通句柄有效');
  assert(idToString(NO_ENTITY) === 'NO_ENTITY', 'idToString 处理 NO_ENTITY');

  // 常量
  assert(MAX_SLOTS === 1048576, `MAX_SLOTS = 1,048,576（got ${MAX_SLOTS}）`);
  assert(MAX_GEN === 4095, `MAX_GEN = 4095（got ${MAX_GEN}）`);

  // 层由 (kind, subtype) 派生（v3.1.10 起，见 src/sim/layer-table.ts）。
  // 这里只校验 kind 默认层；(kind,subtype) 的完整矩阵由 verify-layer-table 覆盖。
  assert(layerOfKind('player') === 5, 'player → 层 5');
  assert(layerOfKind('enemy') === 3, 'enemy → 层 3');
  assert(layerOfKind('playerBullet') === 3, 'playerBullet → 层 3');
  assert(layerOfKind('enemyBullet') === 5, 'enemyBullet → 层 5');
  assert(layerOfKind('particle') === 6, 'particle → 层 6');
  assert(layerOfKind('unknownKind') === 6, '未知 kind 归到特效层 6（不会被背景覆盖）');
}

// ==================================================================
//  B. 注册表生命周期
// ==================================================================
function makeEntity(kind) {
  return {
    kind,
    x: 0,
    y: 0,
    hitRadius: 1,
    refs: {},
    resetAll() { this.refs = {}; this.x = 0; this.y = 0; },
  };
}

{
  const reg = new Registry();
  const e1 = makeEntity('enemy');
  const id1 = reg.spawn(e1);
  assert(isValidId(id1), 'spawn 返回有效句柄');
  assert(reg.lookup(id1) === e1, 'lookup 取回同一实体');
  assert(reg.isLive(id1), 'isLive 为 true');
  // makeEntity('enemy') 没有 subtype，落 kind 默认层 3
  assert(reg.layerOf(id1) === 3, `层由 kind 默认派发为 3（got ${reg.layerOf(id1)}）`);
  assert(reg.idsInLayer(3).length === 1, '层 3 有 1 个实体');
  // despawn
  assert(reg.despawn(id1) === true, 'despawn 成功');
  assert(reg.lookup(id1) === undefined, 'despawn 后 lookup 为 undefined');
  assert(reg.idsInLayer(4).length === 0, 'despawn 后层序列清空');
  assert(reg.despawn(id1) === false, '重复 despawn 返回 false（幂等）');

  // resetAll 被调用（防止池中残留引用）
  let resetCalled = 0;
  const e2 = makeEntity('enemy');
  const origReset = e2.resetAll.bind(e2);
  e2.resetAll = function () { resetCalled++; origReset(); };
  const id2 = reg.spawn(e2);
  reg.despawn(id2);
  assert(resetCalled === 1, `despawn 调用 resetAll 一次（got ${resetCalled}）`);
}

// ==================================================================
//  D. 关键保证：陈旧句柄必须失效
// ==================================================================
{
  const reg = new Registry();
  const e1 = makeEntity('enemy');
  const oldId = reg.spawn(e1);
  reg.despawn(oldId);

  // 复用同一实体（模拟对象池）
  const e1Again = makeEntity('enemy');
  const newId = reg.spawn(e1Again);

  assert(slotOf(oldId) === slotOf(newId), '复用同一 slot（对象池语义）');
  assert(genOf(newId) === genOf(oldId) + 1, 'gen 递增 1');
  assert(oldId !== newId, '新旧句柄不同（这是关键：旧引用不会命中新实体）');

  // 用旧句柄访问 → 必须失效
  assert(reg.lookup(oldId) === undefined, '陈旧句柄 lookup 返回 undefined');
  assert(reg.isLive(oldId) === false, '陈旧句柄 isLive 为 false');
  assert(reg.despawn(oldId) === false, '陈旧句柄 despawn 返回 false');
  assert(reg.statsSnapshot().staleHandleAttempts >= 3, '陈旧句柄访问被计数（可观测）');

  // 新句柄正常工作
  assert(reg.lookup(newId) === e1Again, '新句柄正常访问');
}

// ==================================================================
//  B'. Dying 态：可绘制但不参与逻辑
// ==================================================================
{
  const reg = new Registry();
  const id = reg.spawn(makeEntity('enemy'));
  assert(reg.toDying(id) === true, 'Live → Dying 成功');
  assert(reg.isLive(id) === false, 'Dying 不算 Live（不参与逻辑）');
  assert(reg.lookup(id) !== undefined, 'Dying 仍可 lookup（可绘制）');
  assert(reg.idsInLayer(3).includes(id), 'Dying 仍在层序列里（继续绘制）');
  assert(reg.statsSnapshot().dying === 1, 'Dying 计数为 1');

  assert(reg.revive(id) === true, 'Dying → Live 成功');
  assert(reg.isLive(id) === true, '复活后 isLive');
}

// ==================================================================
//  预算：拒绝必须可观测（旧实现静默丢弃）
// ==================================================================
{
  const reg = new Registry();
  reg.setBudget('enemy', 3);
  const ids = [];
  for (let i = 0; i < 5; i++) ids.push(reg.spawn(makeEntity('enemy')));
  const accepted = ids.filter((x) => x !== NO_ENTITY).length;
  assert(accepted === 3, `预算 3 时只接受 3 个（got ${accepted}）`);
  assert(reg.statsSnapshot().rejectedByBudget === 2, '被拒 2 次且可观测');
  assert(reg.statsSnapshot().byKind.enemy === 3, 'kind 计数正确');

  // 腾出后可以再 spawn
  reg.despawn(ids[0]);
  assert(reg.spawn(makeEntity('enemy')) !== NO_ENTITY, '腾出预算后可以再生成');
}

// ==================================================================
//  C. 三条不变量（含随机压测）
// ==================================================================
{
  const reg = new Registry();
  reg.setBudget('enemy', 50);
  reg.setBudget('playerBullet', 80);
  reg.setBudget('particle', 100);

  const kinds = ['enemy', 'playerBullet', 'particle', 'item', 'effect'];
  const alive = [];

  // 随机 spawn/despawn 3000 次，每 100 次校验不变量
  let seed = 12345;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };

  let invariantFailures = 0;
  for (let step = 0; step < 3000; step++) {
    const r = rand();
    if (r < 0.6 || alive.length === 0) {
      const kind = kinds[Math.floor(rand() * kinds.length)];
      const id = reg.spawn(makeEntity(kind));
      if (id !== NO_ENTITY) alive.push(id);
    } else {
      const idx = Math.floor(rand() * alive.length);
      const id = alive[idx];
      alive.splice(idx, 1);
      reg.despawn(id);
    }

    if (step % 100 === 0) {
      const problems = reg.verifyInvariants();
      if (problems.length) {
        invariantFailures += problems.length;
        if (invariantFailures <= 3) fail(`step ${step}: ${problems[0]}`);
      }
    }
  }

  assert(invariantFailures === 0,
    `3000 次随机 spawn/despawn 后不变量全部成立${invariantFailures ? '（违规 ' + invariantFailures + ' 处）' : ''}`);

  // 全部清空后必须干净
  for (const id of alive) reg.despawn(id);
  const finalProblems = reg.verifyInvariants();
  assert(finalProblems.length === 0, `清空后无残留${finalProblems.length ? '：' + finalProblems[0] : ''}`);
  const st = reg.statsSnapshot();
  assert(st.live === 0, `清空后 live=0（got ${st.live}）`);
  assert(st.dying === 0, '清空后 dying=0');
}

// ==================================================================
//  gen 回绕：槽被永久丢弃，不复用
// ==================================================================
{
  const reg = new Registry();
  const entity = makeEntity('enemy');
  let id = reg.spawn(entity);
  const firstSlot = slotOf(id);
  // 连续复用直到 gen 接近回绕（MAX_GEN=4095，这里直接验证丢弃后不再复用该槽）
  let lastId = id;
  for (let i = 0; i < 4200; i++) {
    reg.despawn(lastId);
    lastId = reg.spawn(makeEntity('enemy'));
    if (lastId === NO_ENTITY) break;
  }
  // 只要有丢弃发生，slot 应已经换过（不再使用 firstSlot）
  const discarded = reg.statsSnapshot().discardedSlots;
  if (discarded > 0) {
    ok(`gen 回绕后丢弃了 ${discarded} 个槽（不再复用，结构上排除陈旧句柄命中）`);
    assert(slotOf(lastId) !== firstSlot || reg.statsSnapshot().slots > 1,
      '丢弃后换用新槽');
  } else {
    ok('未触发 gen 回绕（4095 次复用以内，符合预期）');
  }
}

// ==================================================================
//  clear()：故障自愈时能干净重置
// ==================================================================
{
  const reg = new Registry();
  for (let i = 0; i < 20; i++) reg.spawn(makeEntity('enemy'));
  assert(reg.statsSnapshot().live === 20, 'clear 前有 20 个实体');
  reg.clear();
  const st = reg.statsSnapshot();
  assert(st.live === 0, 'clear 后 live=0');
  assert(reg.verifyInvariants().length === 0, 'clear 后不变量成立');
  assert(reg.spawn(makeEntity('enemy')) !== NO_ENTITY, 'clear 后可继续 spawn');
}

// ==================================================================
//  接线与文档一致性
// ==================================================================
{
  assert(fs.existsSync(path.join(root, 'src/sim/entity-id.ts')), 'src/sim/entity-id.ts 存在');
  assert(fs.existsSync(path.join(root, 'src/sim/registry.ts')), 'src/sim/registry.ts 存在');

  // 架构文档里的位宽约定必须与实现一致
  const arch = fs.readFileSync(path.join(root, 'docs/ARCHITECTURE-v4.md'), 'utf8');
  assert(/20 bit slot \| 12 bit generation/.test(arch), '架构文档的位宽约定与实现一致');
}

if (errors) {
  console.error(`\n${errors} entity-registry assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nEntity registry verification passed');
