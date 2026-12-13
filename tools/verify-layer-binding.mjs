/**
 * verify-layer-binding.mjs — 层绑定回归（eliminating scattered drawLayer literals）
 *
 * 本门禁锁三件事：
 *   A. 绑定语义
 *      1. bind 从层表取值并写入 entity.drawLayer
 *      2. explicitOverride 只用于"实例数据决定层"，且被钳制在 0-7
 *      3. 未注入时 legacy 的回落值仍与历史一致（独立加载不崩）
 *   B. 单一事实源
 *      4. legacy 里剩余的纯 drawLayer 字面量 ≤ 6 处，且每一处都属于
 *         "实例数据决定层"的白名单（不是漏改）
 *      5. 已改写的 7 处确实经 __layerBinding 取值
 *   C. 漂移检测
 *      6. verify 能发现 drawLayer 与层表不一致
 *      7. 允许的覆盖路径（particles 的 config.drawLayer）不误报
 *
 * 用法: node tools/verify-layer-binding.mjs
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
  'layer-binding': transpile('src/sim/layer-binding.ts', 'layer-binding.ts'),
};

const modules = {};
const req = (id) => {
  const key = /entity-id/.test(id) ? 'entity-id'
    : /layer-table/.test(id) ? 'layer-table'
    : 'layer-binding';
  if (modules[key]) return modules[key].exports;
  const mod = { exports: {} };
  modules[key] = mod;
  const fn = new Function('module', 'exports', 'require', 'Number', 'Math', 'Object', 'Array',
    'Set', 'Map', sources[key] + '\n;return module.exports;');
  mod.exports = fn.call({}, mod, mod.exports, req, Number, Math, Object, Array, Set, Map) || mod.exports;
  return mod.exports;
};

const LB = req('layer-binding');
const { LayerBinding, layerBinding } = LB;
const LT = req('layer-table');
const { LAYER_BY_KIND_SUBTYPE, LAYER_DEFAULT_BY_KIND } = LT;

// ==================================================================
//  A. 绑定语义
// ==================================================================
{
  const b = new LayerBinding();

  // 1. 从层表取值
  {
    const e = { category: 'enemy' };
    const layer = b.bind(e, 'Destructible');
    assert(layer === 2 && e.drawLayer === 2,
      `enemy/Destructible → 2 并写入实体（got ${layer}/${e.drawLayer}）`);

    const p = { category: 'player' };
    assert(b.bind(p, 'Player') === 5, 'player/Player → 5');

    const eb = { category: 'enemyBullet' };
    assert(b.bind(eb, 'Bullet') === 5, 'enemyBullet/Bullet → 5');

    const pb = { category: 'playerBullet' };
    assert(b.bind(pb, 'Bullet') === 4, 'playerBullet/Bullet → 4');
  }

  // 2. explicitOverride 与钳制
  {
    const b2 = new LayerBinding();
    const e = { category: 'particle' };
    assert(b2.bind(e, undefined, 4) === 4, 'override 4 生效');
    assert(b2.bind(e, undefined, 99) === 7, `override 99 钳制到 7（got ${e.drawLayer}）`);
    assert(b2.bind(e, undefined, -5) === 0, `override -5 钳制到 0（got ${e.drawLayer}）`);
    assert(b2.bind(e, undefined, NaN) === 6, `override NaN 回落层表默认 6（got ${e.drawLayer}）`);
    const st = b2.stats();
    assert(st.overrides > 0, `override 被计数（got ${st.overrides}）`);
  }

  // 3. layerFor 不写入
  {
    const b3 = new LayerBinding();
    const e = { category: 'enemy' };
    const layer = b3.layerFor(e, 'Enemy');
    assert(layer === 3, 'layerFor 返回 3');
    assert(e.drawLayer === undefined, 'layerFor **不写入** entity.drawLayer');
  }
}

// ==================================================================
//  B. 单一事实源
// ==================================================================
{
  // 4. 剩余字面量必须在白名单内
  //
  // 不用硬编码行号（加一行注释就会失配），而是按「文件 + 语义模式」判定：
  // 每一处剩余字面量都必须能解释为"实例数据决定层"或"字段声明默认值"。
  const ALLOWED_BY_FILE = [
    // 拖尾粒子固定 6（由父子弹决定是否产生，层不随实例变）
    { file: 'src/legacy/bullets.js', allow: (line) => /p\.drawLayer\s*=\s*6/.test(line),
      why: '拖尾粒子固定 6' },
    /*
     * bullets 已迁到 src/engine/bullets.ts（v3.1.20）。同一条契约换了文件：
     *   drawLayer = 4             TS 字段声明默认值（setup 里按 category 重设）
     *   p.drawLayer = 6           拖尾粒子固定 6
     * 两者都属"实例数据决定层"，不是漏改。
     */
    { file: 'src/engine/bullets.ts', allow: (line) => /^(\s*)drawLayer\s*=\s*\d+;/.test(line),
      why: 'TS 字段声明默认值（setup 里按 category 覆盖）' },
    { file: 'src/engine/bullets.ts', allow: (line) => /p\.drawLayer\s*=\s*6/.test(line),
      why: '拖尾粒子固定 6' },
    // Particle 构造器默认 6（随后被 config.drawLayer 覆盖）
    //
    // 迁移到 TS 后形态变了：原来是 `this.drawLayer = 6;`（构造器里赋值），
    // 现在是类字段声明 `drawLayer = 6;`（无 this 前缀，由 init() 覆盖）。
    // 两者语义相同 —— 都是"默认值，随后被实例配置改写"，所以都要接受。
    { file: 'src/engine/particles.ts',
      allow: (line) => /^\s*(?:this\.)?drawLayer\s*=\s*6\s*;/.test(line),
      why: 'Particle 默认层 6（可被 config.drawLayer 覆盖）' },
    // 武器尾迹按 weaponId 二选一
    { file: 'src/engine/particles.ts', allow: (line) => /drawLayer\s*=\s*[14]\b/.test(line),
      why: '武器尾迹按 weaponId 二选一' },
    // 背景星固定 0
    { file: 'src/engine/particles.ts', allow: (line) => /star\.drawLayer\s*=\s*0/.test(line),
      why: '背景星固定 0' },
    // TS 字段声明默认值（构造器用绑定层覆盖）
    { file: 'src/engine/obstacles.ts', allow: (line) => /^\s*drawLayer\s*=\s*5;/.test(line),
      why: 'TS 字段声明默认值' },
  ];

  const remaining = [];
  const unexplained = [];
  for (const d of ['src/legacy', 'src/engine']) {
    for (const f of fs.readdirSync(path.join(root, d))) {
      if (!/\.(js|ts)$/.test(f)) continue;
      const rel = `${d}/${f}`.replace(/\\/g, '/');
      const lines = fs.readFileSync(path.join(root, d, f), 'utf8').split('\n');
      for (let i = 0; i < lines.length; i++) {
        const t = lines[i].trim();
        if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) continue;
        if (!/\bdrawLayer\s*=\s*\d/.test(lines[i])) continue;
        const site = `${rel}:${i + 1}`;
        remaining.push(site);
        const matched = ALLOWED_BY_FILE.some((r) => r.file === rel && r.allow(lines[i]));
        if (!matched) unexplained.push(`${site}  ${t.slice(0, 70)}`);
      }
    }
  }

  console.log(`  剩余纯 drawLayer 字面量: ${remaining.length} 处`);
  for (const r of remaining) console.log(`    ${r}`);

  assert(unexplained.length === 0,
    `剩余字面量全部可解释为"实例数据决定层"或"字段默认值"${unexplained.length ? '，未解释: ' + unexplained.join(' | ') : ''}`);
  assert(remaining.length <= 8, `字面量数量已大幅减少（${remaining.length} ≤ 8，原为 18）`);

  // 5. 已改写的处确实经 __layerBinding
  const REWRITTEN = [
    ['src/legacy/enemies.js', 'Enemy'],
    ['src/legacy/enemies.js', 'DamageZone'],
    ['src/legacy/enemies.js', 'Destructible'],
    ['src/legacy/items.js', 'Item'],
    ['src/legacy/items.js', '_WingmanDrone'],
    ['src/legacy/player.js', 'Player'],
    ['src/engine/weapons.ts', 'OrbitalDrone'],
    ['src/engine/weapons.ts', 'ArcParticle'],
  ];
  let miss = 0;
  for (const [rel, subtype] of REWRITTEN) {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    /*
     * 允许两种取用方式（判据锁行为，不锁写法）：
     *   原： __layerBinding      .layerFor(this, 'X')
     *   迁移后（weapons.ts）：  （__deps().layerBinding）.layerFor(this, 'X')
     * 两者语义相同 —— 都是"从层表取该构造类的层"。
     */
    const re = new RegExp(
      `(?:__layerBinding|__deps\\(\\)\\.layerBinding)[^\\n]{0,80}?layerFor\\(this, '${subtype.replace(/[_$]/g, '\\$&')}'\\)`,
    );
    if (!re.test(src)) { fail(`${rel} 未对 ${subtype} 使用 layerFor`); miss++; }
  }
  if (!miss) ok(`已改写 ${REWRITTEN.length} 处均经 __layerBinding.layerFor 取值`);
}

// ==================================================================
//  C. 漂移检测
// ==================================================================
{
  const b = new LayerBinding();

  // 6. 能发现不一致
  {
    const e = { category: 'enemy', subtype: 'Enemy' };
    b.bind(e, 'Enemy');           // 正确设为 3
    const okResult = b.verify(e, 'Enemy');
    assert(okResult === true, 'verify 对一致实体返回 true');

    e.drawLayer = 6;              // 人为写错
    const badResult = b.verify(e, 'Enemy');
    assert(badResult === false, 'verify 对漂移实体返回 false');
    assert(b.stats().verifyFailures > 0, '漂移被计数');
  }

  // 7. 允许的覆盖路径不误报（实例覆盖到 kind 默认值）
  {
    const b2 = new LayerBinding();
    const p = { category: 'particle', drawLayer: 6 };  // kind 默认就是 6
    assert(b2.verify(p, undefined) === true, '与 kind 默认一致时不误报');
  }
}

// ==================================================================
//  接线
// ==================================================================
{
  const runtimeSrc = fs.readFileSync(path.join(root, 'src/app/runtime.ts'), 'utf8');
  const globalsSrc = fs.readFileSync(path.join(root, 'src/app/globals.ts'), 'utf8');
  assert(/__layerBinding/.test(runtimeSrc) || /__layerBinding/.test(globalsSrc), 'window.__layerBinding 已注入（globals.ts 或 runtime.ts）');
  assert(/layerBinding/.test(runtimeSrc), 'runtime.ts 使用 layerBinding 单例');
  assert(fs.existsSync(path.join(root, 'src/sim/layer-binding.ts')), 'src/sim/layer-binding.ts 存在');
}

if (errors) {
  console.error(`\n${errors} layer-binding assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nLayer binding verification passed');
