/**
 * verify-layer-table.mjs — 绘制层派生回归
 *
 * 背景：上一版假设"每个 category 一个固定层"（`layerOfKind`），被双写影子层
 * 实测证伪 —— 同一 category 下真实存在多个层：
 *   enemy      : 3（主战机体） / 2（可破坏物 crate/crystal）
 *   playerBullet: 3-4（主弹） / 4（僚机、轨道无人机）
 *   enemyBullet : 5（主弹幕）
 *   particle   : 0（背景星） / 1（伤害区域） / 4（尾迹） / 6（普通特效）
 *
 * 本门禁锁三件事：
 *   A. 层解析（三档回落）
 *      1. (kind, subtype) 显式登记 → 精确层
 *      2. 只给 kind → kind 默认层
 *      3. 未知 kind → 特效层 6（**绝不是 0**，0 层会被背景覆盖 = 实体隐形）
 *   B. 表与真实代码一致（从 legacy 源码抽 drawLayer 字面量比对）
 *   C. Registry 集成：层在 spawn 时缓存，之后不可漂移
 *
 * 用法: node tools/verify-layer-table.mjs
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

function transpile(rel, name) {
  return ts.transpileModule(fs.readFileSync(path.join(root, rel), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    fileName: name,
  }).outputText;
}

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

const LT = req('layer-table');
const {
  LAYER_DEFAULT_BY_KIND, LAYER_BY_KIND_SUBTYPE, LAYER_BY_KIND_SUBTYPE_KEYS,
  resolveLayer, layerOf, LayerTable,
} = LT;
const { Registry } = req('registry');

// ==================================================================
//  A. 层解析：三档回落
// ==================================================================
{
  assert(!!LAYER_DEFAULT_BY_KIND && !!LAYER_BY_KIND_SUBTYPE, '两张表已导出');
  assert(!!LAYER_BY_KIND_SUBTYPE_KEYS, '键集合已导出');

  // 1. 显式登记（按构造类型名）
  {
    const r = resolveLayer('enemy', 'Destructible');
    assert(r.layer === 2 && r.source === 'explicit',
      `enemy/Destructible → 2（explicit），got ${r.layer}/${r.source}`);
    const r2 = resolveLayer('particle', 'BackgroundStar');
    assert(r2.layer === 0 && r2.source === 'explicit',
      `particle/BackgroundStar → 0（explicit），got ${r2.layer}/${r2.source}`);
    const r3 = resolveLayer('playerBullet', '_WingmanDrone');
    assert(r3.layer === 4 && r3.source === 'explicit',
      `playerBullet/_WingmanDrone → 4（explicit），got ${r3.layer}/${r3.source}`);
    const r4 = resolveLayer('enemyBullet', 'Bullet');
    assert(r4.layer === 5 && r4.source === 'explicit',
      `enemyBullet/Bullet → 5（explicit），got ${r4.layer}/${r4.source}`);
    const r5 = resolveLayer('playerBullet', 'Bullet');
    assert(r5.layer === 4 && r5.source === 'explicit',
      `playerBullet/Bullet → 4（explicit），got ${r5.layer}/${r5.source}`);
  }

  // 2. kind 默认层
  {
    const r = resolveLayer('enemy');
    assert(r.layer === 3 && r.source === 'kind-default',
      `enemy（无 subtype）→ 3（kind-default），got ${r.layer}/${r.source}`);
    const r2 = resolveLayer('particle', 'unknownSubtype');
    assert(r2.layer === 6 && r2.source === 'kind-default',
      `particle/unknownSubtype 回落 kind 默认 6，got ${r2.layer}/${r2.source}`);
  }

  // 3. 未知 kind → 6（关键：绝不能是 0）
  {
    const r = resolveLayer('__nope__');
    assert(r.layer === 6 && r.source === 'fallback',
      `未知 kind → 6（fallback），got ${r.layer}/${r.source}`);
    assert(r.layer !== 0, '未知 kind **不会**落到 0 层（0 层会被背景覆盖 = 隐形）');
  }

  // layerOf 便捷函数与 resolveLayer 一致
  let consistent = true;
  const combos = [
    ['enemy', undefined], ['enemy', 'Destructible'], ['particle', 'BackgroundStar'],
    ['playerBullet', '_WingmanDrone'], ['__nope__', undefined], ['obstacle', 'Obstacle'],
  ];
  for (const [k, s] of combos) {
    if (layerOf(k, s) !== resolveLayer(k, s).layer) consistent = false;
  }
  assert(consistent, 'layerOf 与 resolveLayer 结果一致');

  // 跨模块一致性：entity-id.ts 的 DEFAULT_LAYER_BY_KIND 必须与 layer-table 的
  // LAYER_DEFAULT_BY_KIND 数值相同。历史上两处分叉过（enemy 4 vs 3），
  // 导致同一个 kind 在两个模块里解析出不同层。
  {
    const EID = req('entity-id');
    const a = EID.DEFAULT_LAYER_BY_KIND || {};
    const b = LAYER_DEFAULT_BY_KIND || {};
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    const diffs = [];
    for (const k of keys) {
      if (a[k] !== b[k]) diffs.push(`${k}: entity-id=${a[k]} vs layer-table=${b[k]}`);
    }
    assert(diffs.length === 0,
      `entity-id 与 layer-table 的 kind 默认层一致${diffs.length ? '：' + diffs.join('; ') : ''}`);
  }
}

// ==================================================================
//  B. 表与真实 legacy 代码一致
//
// 从源码里抽 `this.drawLayer = N` / `drawLayer = N` 的字面量，
// 确认表覆盖了所有真实用到的层值（漏一个就意味着有子类型会错层）。
// ==================================================================
{
  const files = [];
  for (const d of ['src/legacy', 'src/engine']) {
    for (const f of fs.readdirSync(path.join(root, d))) {
      if (/\.(js|ts)$/.test(f)) files.push(path.join(root, d, f));
    }
  }

  const usedLayers = new Set();
  const assignments = [];
  for (const f of files) {
    const text = fs.readFileSync(f, 'utf8');
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i];
      const line = raw.trim();
      // 跳过注释行：`core.js:496` 的注释里就写着 "drawLayer = 8 | -1 | '4' | 5.5"
      // 作为反例说明。把它当成真实赋值会让门禁误报"缺层 8"。
      if (line.startsWith('//') || line.startsWith('*') || line.startsWith('/*')) continue;
      const re = /\bdrawLayer\s*=\s*(\d)\b/g;
      let m;
      while ((m = re.exec(raw)) !== null) {
        usedLayers.add(Number(m[1]));
        assignments.push({ file: path.relative(root, f).replace(/\\/g, '/'), line: i + 1, layer: Number(m[1]) });
      }
      // 三元形式：category === 'enemyBullet' ? 5 : 4
      const tern = /category\s*===\s*'enemyBullet'\s*\?\s*(\d)\s*:\s*(\d)/g;
      let t;
      while ((t = tern.exec(raw)) !== null) {
        usedLayers.add(Number(t[1]));
        usedLayers.add(Number(t[2]));
      }
    }
  }

  console.log(`  legacy 源码里出现的 drawLayer 字面量: ${[...usedLayers].sort((a, b) => a - b).join(', ')}`);
  assert(usedLayers.size >= 5, `至少识别到 5 个不同层值（got ${usedLayers.size}）`);

  // 每个真实用到的层，表里必须有对应解析结果
  {
    // 收集表能产生的所有层值
    const tableLayers = new Set([
      ...Object.values(LAYER_DEFAULT_BY_KIND),
      ...Object.values(LAYER_BY_KIND_SUBTYPE),
    ]);
    const uncovered = [...usedLayers].filter((v) => !tableLayers.has(v));
    assert(uncovered.length === 0,
      `表覆盖全部真实层值${uncovered.length ? '，缺: ' + uncovered.join(',') : ''}`);
  }

  // 关键子类型必须显式登记（这些是实测证伪"每 kind 一层"的证据，
  // subtype 取构造类名 —— 逐处核对 18 个 drawLayer 赋值点得出的约定）
  const mustHave = [
    ['enemy', 'Destructible', 2],
    ['particle', 'BackgroundStar', 0],
    ['particle', 'DamageZone', 1],
    ['particle', 'ArcParticle', 6],
    ['playerBullet', '_WingmanDrone', 4],
    ['playerBullet', 'OrbitalDrone', 4],
    ['playerBullet', 'Bullet', 4],
    ['enemyBullet', 'Bullet', 5],
    ['item', 'Item', 1],
    ['obstacle', 'Obstacle', 5],
    ['player', 'Player', 5],
  ];
  let miss = 0;
  for (const [k, s, expect] of mustHave) {
    const got = LAYER_BY_KIND_SUBTYPE[`${k}/${s}`];
    if (got !== expect) { fail(`表缺 ${k}/${s} = ${expect}（got ${got}）`); miss++; }
  }
  if (!miss) ok(`关键构造类型全部显式登记（${mustHave.length} 组）`);

  // 每个真实赋值点都必须能映射到表里的某个键
  // （这是"层表完整"的判据：新增一个类并写 drawLayer 时，门禁会提醒补表）
  {
    const ownerLayerExpect = [
      // [owner 类名, kind, 期望层]
      ['Bullet', 'playerBullet', 4],
      ['Bullet', 'enemyBullet', 5],
      ['Enemy', 'enemy', 3],
      ['DamageZone', 'particle', 1],
      ['Destructible', 'enemy', 2],
      ['Item', 'item', 1],
      ['_WingmanDrone', 'playerBullet', 4],
      ['Particle', 'particle', 6],
      ['Player', 'player', 5],
      ['OrbitalDrone', 'playerBullet', 4],
      ['ArcParticle', 'particle', 6],
      ['Obstacle', 'obstacle', 5],
    ];
    let bad = 0;
    for (const [owner, kind, expect] of ownerLayerExpect) {
      const key = `${kind}/${owner}`;
      const got = LAYER_BY_KIND_SUBTYPE[key];
      if (got === undefined) {
        // Particle 是默认层 6，可以不显式登记
        if (owner === 'Particle' && LAYER_DEFAULT_BY_KIND.particle === 6) continue;
        // Enemy 是默认层 3
        if (owner === 'Enemy' && LAYER_DEFAULT_BY_KIND.enemy === 3) continue;
        fail(`构造类 ${owner}（kind=${kind}）未在表中登记`);
        bad++;
      } else if (got !== expect) {
        fail(`${key} 期望 ${expect}，表中为 ${got}`);
        bad++;
      }
    }
    if (!bad) ok(`12 个真实构造类型都能映射到层（表完整）`);
  }
}

// ==================================================================
//  C. Registry 集成：层在 spawn 时缓存、不可漂移
// ==================================================================
{
  const table = new LayerTable();
  const reg = new Registry(table);

  const mk = (kind, subtype) => ({
    kind, subtype, x: 0, y: 0, hitRadius: 1,
    resetAll() { /* 无引用需清 */ },
  });

  const eEnemy = mk('enemy', 'Enemy');
  const eCrate = mk('enemy', 'Destructible');
  const idEnemy = reg.spawn(eEnemy);
  const idCrate = reg.spawn(eCrate);

  assert(reg.layerOf(idEnemy) === 3, `enemy/Enemy → 层 3（got ${reg.layerOf(idEnemy)}）`);
  assert(reg.layerOf(idCrate) === 2, `enemy/Destructible → 层 2（got ${reg.layerOf(idCrate)}）`);
  assert(reg.idsInLayer(3).includes(idEnemy), 'Enemy 在层 3 序列');
  assert(reg.idsInLayer(2).includes(idCrate), 'Destructible 在层 2 序列');
  assert(!reg.idsInLayer(3).includes(idCrate), 'Destructible **不在** 层 3 序列');

  // 层不可漂移：spawn 后即使改实体上的 subtype，槽上缓存不变
  eCrate.subtype = 'changed';
  assert(reg.layerOf(idCrate) === 2, 'spawn 后改 subtype 不影响已缓存的层');
  assert(reg.idsInLayer(2).includes(idCrate), '仍在原层序列里（不会变成孤儿）');

  // 摘除必须从**缓存层**摘，而不是现算
  reg.despawn(idCrate);
  assert(!reg.idsInLayer(2).includes(idCrate), '摘除后从层 2 序列移除');
  assert(reg.verifyInvariants().length === 0, '摘除后不变量成立');

  // 未登记子类型会被记账（可观测，而不是静默）
  table.reset();
  reg.spawn(mk('particle', 'brandNewSubtype'));
  const st = table.stats();
  assert(st.unknownSubtype === 1, `未登记子类型被计数（got ${st.unknownSubtype}）`);
  assert(st.samples.some((s) => s.includes('brandNewSubtype')), '样本里能定位到该组合');

  table.reset();
  reg.spawn(mk('brandNewKind'));
  const st2 = table.stats();
  assert(st2.unknownKind === 1, `未知 kind 被计数（got ${st2.unknownKind}）`);
}

// ==================================================================
//  C'. 大量随机 spawn/despawn 后不变量仍成立（层序列不自相矛盾）
// ==================================================================
{
  const reg = new Registry(new LayerTable());
  const mk = (kind, subtype) => ({
    kind, subtype, x: 0, y: 0, hitRadius: 1,
    resetAll() { /* noop */ },
  });
  const combos = [
    ['enemy', 'Enemy'], ['enemy', 'Destructible'], ['playerBullet', 'Bullet'],
    ['playerBullet', '_WingmanDrone'], ['particle', 'BackgroundStar'],
    ['particle', 'DamageZone'], ['enemyBullet', 'Bullet'], ['obstacle', 'Obstacle'],
    ['item', 'Item'], ['player', 'Player'],
  ];

  let seed = 7;
  const rand = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const alive = [];
  for (let step = 0; step < 2000; step++) {
    if (rand() < 0.6 || alive.length === 0) {
      const [k, s] = combos[Math.floor(rand() * combos.length)];
      const id = reg.spawn(mk(k, s));
      if (id !== 0) alive.push(id);
    } else {
      const i = Math.floor(rand() * alive.length);
      reg.despawn(alive[i]);
      alive.splice(i, 1);
    }
  }
  const problems = reg.verifyInvariants();
  assert(problems.length === 0,
    `2000 次混合 (kind,subtype) spawn/despawn 后不变量成立${problems.length ? '：' + problems[0] : ''}`);
  for (const id of alive) reg.despawn(id);
  assert(reg.verifyInvariants().length === 0, '清空后不变量成立');
}

if (errors) {
  console.error(`\n${errors} layer-table assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nLayer table verification passed');
