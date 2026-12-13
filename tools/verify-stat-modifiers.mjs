/**
 * 统计修正器引擎校验 — op:'set' 支持 + condition('lowHp'/'highHp') 求值
 * Usage: node tools/verify-stat-modifiers.mjs
 *
 * 用 vm 沙箱加载真实 config.js + player.js,避免引入任何依赖。
 * 覆盖:枚举 config 全部 op 类型与 condition、set 行为断言、
 *       lowHp/highHp 阈值断言、takeDamage/heal 触发重算断言。
 */
import vm from 'vm';
import fs from 'fs';
import path from 'path';
import ts from 'typescript';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, '..');
const legacy = path.join(root, 'src/legacy');

/**
 * 把 TS 源码还原成可被 vm 执行的普通脚本，并让顶层声明挂到沙箱全局。
 *
 * config 已迁到 src/data/game-config.ts。vm 只吃纯 JS，且顶层 const 不会
 * 挂到 context 全局对象 —— 而 player.js 按裸标识符读 GAME_CONFIG，
 * 所以必须去掉 export、类型标注，并把 const 改成 var。
 */
function stripExport(src) {
  return src
    .replace(/^export\s+const\s+/gm, 'const ')
    .replace(/^export\s+function\s+/gm, 'function ')
    .replace(/^export\s+\{[^}]*\};?\s*$/gm, '')
    .replace(/\(([^()]*?):\s*[A-Za-z_$][\w$<>[\]|\s.]*\)/g, (m, inner) =>
      '(' + inner.replace(/:\s*[A-Za-z_$][\w$<>[\]|\s.]*/g, '').replace(/\?/g, '') + ')')
    .replace(/(\b(?:const|let|var)\s+[A-Za-z_$][\w$]*)\s*:\s*[A-Za-z_$][\w$<>[\]|\s.]*(\s*=)/g, '$1$2')
    .replace(/:\s*(?:any|number|string|boolean|void|unknown|never)\b/g, '');
}

function exposeConfigGlobally(src) {
  return stripExport(src).replace(/^const GAME_CONFIG = /m, 'var GAME_CONFIG = ');
}

let errors = 0;
function ok(msg) { console.log('OK:', msg); }
function fail(msg) { console.error('FAIL:', msg); errors++; }
function assert(cond, msg) { cond ? ok(msg) : fail(msg); }

// ---- 加载 config.js + player.js 到共享 vm 沙箱 ----
const sandbox = {};
sandbox.window = sandbox;
sandbox.window.game = { addShake() {} };
sandbox.window.DEBUG = false;
sandbox.ParticleSystem = {
  damageNumber() {}, healEffect() {}, screenFlash() {}, shieldBreak() {}, spark() {},
};
sandbox.window.ParticleSystem = sandbox.ParticleSystem;
vm.createContext(sandbox);

/*
 * config 已迁到 src/data/game-config.ts（TS）。
 * 该文件与 player.js 装在**同一个** vm 沙箱里，player 按裸标识符读
 * GAME_CONFIG，所以必须把 config 还原成脚本形态并挂到沙箱全局
 * （exposeConfigGlobally 会把 const 改成 var）。
 */
vm.runInContext(
  exposeConfigGlobally(fs.readFileSync(path.join(root, 'src', 'data', 'game-config.ts'), 'utf8')),
  sandbox,
  { filename: 'config.js' },
);
/*
 * player.js 已迁到 src/engine/player.ts（v3.1.23）。
 *
 * 用共享的 tsToScript 工具转成纯脚本再装进**同一个**沙箱：
 *   · 它用 TypeScript transpiler 剥类型（手工正则处理不了多行返回类型
 *     注解与泛型 —— 本轮已踩过）
 *   · 剥掉 export 后手动把 Player 挂到 window（原 legacy 文件末尾有显式赋值）
 */
import { tsToScript } from './ts-strip.mjs';
{
  const code = tsToScript(path.join(root, 'src', 'engine', 'player.ts'), { expose: ['Player', 'ShipDesigns'] });
  vm.runInContext(code, sandbox, { filename: 'player.js' });
}

const GAME_CONFIG = sandbox.GAME_CONFIG || sandbox.window.GAME_CONFIG;
const Player = sandbox.window.Player;
if (!Player) { console.error('FAIL: window.Player not loaded'); process.exit(1); }

// ---- 枚举 config 全部 stat 效果(op 类型 / condition / set 列表) ----
const opTypes = new Set();
const conditions = new Set();
const setEffects = [];

for (const key of Object.keys(GAME_CONFIG)) {
  const value = GAME_CONFIG[key];
  if (!Array.isArray(value)) continue;
  for (const item of value) {
    if (!item || !Array.isArray(item.effects)) continue;
    for (const fx of item.effects) {
      if (fx.stat === undefined) continue;
      const op = fx.op || 'add';
      opTypes.add(op);
      if (fx.condition) conditions.add(fx.condition);
      if (op === 'set') setEffects.push({ key, id: item.id, fx });
    }
  }
}

console.log('--- 枚举 op 类型 ---');
console.log('  ops:', [...opTypes].sort().join(', '));
assert(opTypes.has('set'), `op:'set' 在 config 中被使用(${setEffects.length} 处)`);
assert(opTypes.has('multiply') && opTypes.has('add'), 'multiply/add 仍然存在(向后兼容)');

console.log('--- 枚举 condition ---');
console.log('  conditions:', [...conditions].sort().join(', ') || '(none)');
assert(conditions.has('lowHp') || conditions.has('highHp'), 'HP 条件(lowHp/highHp)在 config 中被使用');
for (const cond of conditions) {
  if (cond === 'lowHp' || cond === 'highHp') {
    ok(`condition "${cond}" 由 _conditionMet 求值`);
  } else {
    // 未知 condition(如 voidExecuted)按 always-true 处理,与修复前行为一致
    console.log(`  (info) condition "${cond}" 非 HP 条件,按 always-true 处理,向后兼容`);
  }
}

console.log('--- 枚举 op:set 效果 ---');
for (const e of setEffects) {
  console.log(`  ${e.key}#${e.id}: ${e.fx.stat} = ${JSON.stringify(e.fx.value)}`);
}

// ---- 行为断言 ----
// 注意语义变更: applyStatModifiers() 现在只置 _recalcDirty, 真正重算在帧末
// flushRecalc()(运行时由 main.js:3112 每帧调用一次)。所以断言"应用后立即读
// stats"必须先 flush, 否则读到的是上一次快照 —— 那是测试过时, 不是实现错。
function newPlayer() {
  const p = new Player(0, 0);
  p._baseStats = { attack: 10, hp: 100 };
  p.hp = 100;
  p.maxHp = 100;
  return p;
}
/** 按运行时的帧末节奏把挂起的重算落地。 */
function settle(p) { p.flushRecalc(); return p; }

console.log('--- op:set 行为 ---');
let p = newPlayer();

console.log('--- 语义契约: apply 只置脏位, flush 才重算 ---');
p = newPlayer();
p.applyStatModifiers([{ stat: 'attack', op: 'multiply', value: 0.5 }]);
assert(p._recalcDirty === true, 'applyStatModifiers 后 _recalcDirty === true（热路径不重算）');
p.flushRecalc();
assert(p._recalcDirty === false, 'flushRecalc 后 _recalcDirty === false');
assert(p.stats.attack === 15, `flushRecalc 后 attack === 15 (got ${p.stats.attack})`);

p = newPlayer();
p.applyStatModifiers([{ stat: 'ricochet', op: 'set', value: 3 }]);
settle(p);
assert(p.stats.ricochet === 3, `set 单独生效: ricochet === 3 (got ${p.stats.ricochet})`);

p = newPlayer();
p.applyStatModifiers([
  { stat: 'ricochet', op: 'set', value: 3 },
  { stat: 'ricochet', op: 'multiply', value: 0.5 },
  { stat: 'ricochet', op: 'add', value: 2 },
]);
settle(p);
assert(p.stats.ricochet === 6.5, `set + multiply + add: 3*(1+0.5)+2 === 6.5 (got ${p.stats.ricochet})`);

p = newPlayer();
p.applyStatModifiers([
  { stat: 'ricochet', op: 'set', value: 3 },
  { stat: 'ricochet', op: 'set', value: 5 },
]);
settle(p);
assert(p.stats.ricochet === 5, `最后一个 set 生效: === 5 (got ${p.stats.ricochet})`);

p = newPlayer();
p.applyStatModifiers([{ stat: 'droneBlock', op: 'set', value: true }]);
settle(p);
assert(p.stats.droneBlock === true, `布尔 set: droneBlock === true (got ${p.stats.droneBlock})`);

p = newPlayer();
p._baseStats.critRate = 0.1;
p.applyStatModifiers([{ stat: 'critRate', op: 'set', value: 0.5 }]);
settle(p);
assert(p.stats.critRate === 0.5, `set 覆盖 base: critRate === 0.5 (got ${p.stats.critRate})`);

console.log('--- config 中每个 op:set 效果均被引擎应用 ---');
for (const e of setEffects) {
  const p2 = newPlayer();
  p2.applyStatModifiers([{ stat: e.fx.stat, op: 'set', value: e.fx.value }]);
  settle(p2);
  const got = p2.stats[e.fx.stat];
  assert(got === e.fx.value, `${e.key}#${e.id}: ${e.fx.stat} set ${JSON.stringify(e.fx.value)} 生效 (got ${JSON.stringify(got)})`);
}

console.log('--- condition 求值 ---');
p = newPlayer();
p.applyStatModifiers([{ stat: 'attack', op: 'multiply', value: 0.5, condition: 'lowHp' }]);
settle(p);
assert(p.stats.attack === 10, `lowHp 满血不生效: attack === 10 (got ${p.stats.attack})`);
p.hp = 20;
p._recalculateStats();
assert(p.stats.attack === 15, `lowHp 20% HP 生效: attack === 15 (got ${p.stats.attack})`);

p = newPlayer();
p.applyStatModifiers([{ stat: 'attack', op: 'multiply', value: 0.2, condition: 'highHp' }]);
settle(p);
assert(p.stats.attack === 12, `highHp 满血生效: attack === 12 (got ${p.stats.attack})`);
p.hp = 20;
p._recalculateStats();
assert(p.stats.attack === 10, `highHp 20% HP 不生效: attack === 10 (got ${p.stats.attack})`);

console.log('--- HP 变化触发重算 ---');
p = newPlayer();
p.applyStatModifiers([{ stat: 'attack', op: 'multiply', value: 0.5, condition: 'lowHp' }]);
settle(p);
p.hp = 41;
p.maxHp = 100;
p.takeDamage(40); // hardCap=maxHp*0.4=40 → hp 41-40=1 (1%)
settle(p);        // takeDamage 只置脏, 帧末 flush
assert(p.stats.attack === 15, `takeDamage 触发重算, lowHp 在 1% HP 生效: attack === 15 (got ${p.stats.attack})`);
p.heal(90); // hp → 91 (91%)
settle(p);
assert(p.stats.attack === 10, `heal 触发重算, lowHp 在 91% HP 移除: attack === 10 (got ${p.stats.attack})`);

console.log(errors === 0 ? '\n✔ 全部通过' : `\n✘ ${errors} 项失败`);
process.exit(errors === 0 ? 0 : 1);
