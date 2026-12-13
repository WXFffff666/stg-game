/**
 * verify-weapon-loadout.mjs — 武器配置与存档槽回归
 *
 * 迁移 src/legacy/storage.js 的 WeaponLoadoutManager / StorageManager
 * 到 src/data/weapon-loadout.ts（v3.1.18）。
 *
 * 本门禁的第一要务是**存储格式兼容**：
 *   武器配置存的是**裸 JSON 数组** `["standard","laser"]`，
 *   而其他 6 个管理器存 `{v,d,c}` 包装。若"顺手统一"成包装格式，
 *   玩家已保存的配置会读不出来（load 里 Array.isArray 判 false → []），
 *   表现为"我的武器配置没了"。这种 bug 不报错、不掉帧，只是数据消失。
 *
 * 断言分五组：
 *   A. 格式兼容（裸数组，不是 {v,d,c}；且能被旧实现读出）
 *   B. load 的容错（缺 key/坏 JSON/非数组/超长/混入非字符串）
 *   C. save 的清洗（非字符串丢弃、超长截断）
 *   D. 存储异常不抛
 *   E. 双向交叉兼容（新实现写 → 旧实现读；旧实现写 → 新实现读）
 *
 * 用法: node tools/verify-weapon-loadout.mjs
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

// ---- 装载 TS ----
function transpile(rel, name) {
  return ts.transpileModule(fs.readFileSync(path.join(root, rel), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    fileName: name,
  }).outputText;
}

const mod = { exports: {} };
{
  const js = transpile('src/data/weapon-loadout.ts', 'weapon-loadout.ts');
  const fn = new Function('module', 'exports', 'require', 'console', 'JSON', 'Array', 'Object',
    'String', 'Number', 'Error',
    js + '\n;return module.exports;');
  mod.exports = fn.call({}, mod, mod.exports, () => ({}), console, JSON, Array, Object,
    String, Number, Error) || mod.exports;
}
const { WeaponLoadoutStore, SaveSlotStore } = mod.exports;

function memStorage(initial = {}) {
  const m = new Map(Object.entries(initial));
  return {
    m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}
const noWarn = () => {};

// ==================================================================
//  A. 格式兼容
// ==================================================================
{
  const s = memStorage();
  const store = new WeaponLoadoutStore({ storage: s, warn: noWarn });
  store.save(['standard', 'laser']);

  const raw = s.m.get('stg_weapon_loadout');
  assert(typeof raw === 'string', '写入的是字符串');

  // 关键：必须是裸数组，不能是 {v,d,c} 包装
  let parsed;
  try { parsed = JSON.parse(raw); } catch { parsed = null; }
  assert(Array.isArray(parsed), `存储格式是裸 JSON 数组（got ${JSON.stringify(parsed)}）`);
  assert(parsed.length === 2 && parsed[0] === 'standard', '数组内容正确');
  assert(!parsed.v && !parsed.d && !parsed.c, '**没有** {v,d,c} 包装字段（保持历史格式）');

  // 能被 legacy 的读法直接解析
  const legacyRead = (() => {
    try {
      const data = JSON.parse(s.m.get('stg_weapon_loadout'));
      if (!Array.isArray(data)) return [];
      return data.slice(0, 6);
    } catch { return []; }
  })();
  assert(legacyRead.length === 2, 'legacy 的读法能直接解析新实现写出的数据');
}

// ==================================================================
//  B. load 容错
// ==================================================================
{
  const cases = [
    ['缺 key', {}, []],
    ['空字符串', { stg_weapon_loadout: '' }, []],
    ['坏 JSON', { stg_weapon_loadout: '{bad' }, []],
    ['JSON 对象非数组', { stg_weapon_loadout: '{"a":1}' }, []],
    ['JSON null', { stg_weapon_loadout: 'null' }, []],
    ['JSON 数字', { stg_weapon_loadout: '42' }, []],
    ['空数组', { stg_weapon_loadout: '[]' }, []],
    ['超长截断', { stg_weapon_loadout: JSON.stringify(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) }, ['a', 'b', 'c', 'd', 'e', 'f']],
    ['混入非字符串', { stg_weapon_loadout: JSON.stringify(['a', 1, null, 'b', {}, 'c']) }, ['a', 'b', 'c']],
  ];
  let bad = 0;
  for (const [name, initial, expect] of cases) {
    const s = memStorage(initial);
    const store = new WeaponLoadoutStore({ storage: s, warn: noWarn });
    let got;
    try { got = store.load(); } catch (e) { fail(`${name}: load 抛错 ${e.message}`); bad++; continue; }
    if (!Array.isArray(got)) { fail(`${name}: load 未返回数组`); bad++; continue; }
    if (JSON.stringify(got) !== JSON.stringify(expect)) {
      fail(`${name}: 期望 ${JSON.stringify(expect)}，实际 ${JSON.stringify(got)}`);
      bad++;
    }
  }
  if (!bad) ok(`load 容错 ${cases.length} 组全部符合预期`);
}

// ==================================================================
//  C. save 清洗
// ==================================================================
{
  // 非字符串丢弃 + 超长截断
  const s = memStorage();
  const store = new WeaponLoadoutStore({ storage: s, warn: noWarn });
  store.save(['a', 1, 'b', null, 'c', 'd', 'e', 'f', 'g']);
  const out = JSON.parse(s.m.get('stg_weapon_loadout'));
  assert(Array.isArray(out) && out.length === 6, `超长截断到 6（got ${out.length}）`);
  assert(out.every((x) => typeof x === 'string'), '非字符串元素被丢弃');
  assert(JSON.stringify(out) === JSON.stringify(['a', 'b', 'c', 'd', 'e', 'f']), '保留顺序且只留字符串');

  // 非数组输入
  for (const bad of [null, undefined, 42, 'string', {}]) {
    const s2 = memStorage();
    const st2 = new WeaponLoadoutStore({ storage: s2, warn: noWarn });
    let threw = false;
    try { st2.save(bad); } catch { threw = true; }
    if (threw) { fail(`save(${JSON.stringify(bad)}) 抛错`); continue; }
    const o = JSON.parse(s2.m.get('stg_weapon_loadout'));
    if (!Array.isArray(o) || o.length !== 0) fail(`save(${JSON.stringify(bad)}) 应写入空数组，实际 ${JSON.stringify(o)}`);
  }
  ok('save 对非数组输入写入空数组（不抛）');

  // getMaxSlots
  assert(store.getMaxSlots() === 6, `getMaxSlots() = 6（got ${store.getMaxSlots()}）`);
  const custom = new WeaponLoadoutStore({ storage: memStorage(), warn: noWarn, maxSlots: 3 });
  assert(custom.getMaxSlots() === 3, 'maxSlots 可注入');

  // clear
  store.clear();
  assert(s.m.get('stg_weapon_loadout') === undefined, 'clear 移除 key');
  assert(store.load().length === 0, 'clear 后 load 返回空数组');
}

// ==================================================================
//  D. 存储异常不抛
// ==================================================================
{
  const throwing = {
    getItem: () => { throw new Error('boom'); },
    setItem: () => { throw new Error('boom'); },
    removeItem: () => { throw new Error('boom'); },
  };
  const store = new WeaponLoadoutStore({ storage: throwing, warn: noWarn });

  let threw = false;
  let v;
  try { v = store.load(); } catch { threw = true; }
  assert(!threw && Array.isArray(v) && v.length === 0, 'getItem 抛错时 load 返回空数组');

  threw = false;
  try { store.save(['a']); } catch { threw = true; }
  assert(!threw, 'setItem 抛错时 save 不抛');

  threw = false;
  try { store.clear(); } catch { threw = true; }
  assert(!threw, 'removeItem 抛错时 clear 不抛');
}

// ==================================================================
//  E. 双向交叉兼容
// ==================================================================
{
  // 新实现写 → 旧实现读
  {
    const s = memStorage();
    new WeaponLoadoutStore({ storage: s, warn: noWarn }).save(['standard', 'spread']);
    const legacy = (() => {
      try {
        const data = JSON.parse(s.m.get('stg_weapon_loadout'));
        return Array.isArray(data) ? data.slice(0, 6) : [];
      } catch { return []; }
    })();
    assert(legacy.length === 2 && legacy[1] === 'spread',
      '新实现写出的配置，legacy 读法能正确读出');
  }
  // 旧实现写 → 新实现读
  {
    const s = memStorage({ stg_weapon_loadout: JSON.stringify(['laser', 'homing']) });
    const got = new WeaponLoadoutStore({ storage: s, warn: noWarn }).load();
    assert(got.length === 2 && got[0] === 'laser' && got[1] === 'homing',
      'legacy 写出的配置，新实现能正确读出（格式一致）');
  }
}

// ==================================================================
//  F. SaveSlotStore（StorageManager 的两个方法）
// ==================================================================
{
  const s = memStorage();
  const slot = new SaveSlotStore({ storage: s });
  assert(slot.hasSave() === false, '初始无存档');
  s.setItem('stg_save', '{"v":2,"d":"x","c":1}');
  assert(slot.hasSave() === true, '有存档时 hasSave 为 true');
  slot.clearSave();
  assert(slot.hasSave() === false, 'clearSave 后无存档');
  assert(slot.getKey() === 'stg_save', `存档键正确（got ${slot.getKey()}）`);
  assert(slot.getVersion() === 2, `schema 版本为 2（got ${slot.getVersion()}）`);

  // hasSave 不校验内容（空串也算"存在"）
  s.setItem('stg_save', '');
  assert(slot.hasSave() === true, 'hasSave 只看 key 是否存在，不校验内容');

  // 异常不抛
  const throwing = {
    getItem: () => { throw new Error('x'); },
    setItem: () => {},
    removeItem: () => { throw new Error('x'); },
  };
  const slot2 = new SaveSlotStore({ storage: throwing });
  let threw = false;
  try { slot2.hasSave(); slot2.clearSave(); } catch { threw = true; }
  assert(!threw, '存储异常时 hasSave/clearSave 不抛');
}

// ==================================================================
//  接线
// ==================================================================
{
  const runtimeSrc = fs.readFileSync(path.join(root, 'src/app/runtime.ts'), 'utf8');
  const globalsSrc = fs.readFileSync(path.join(root, 'src/app/globals.ts'), 'utf8');
  assert(/from '\.\.\/data\/weapon-loadout'/.test(runtimeSrc), 'runtime 从 src/data/weapon-loadout 导入');
  assert(/__weaponLoadout/.test(runtimeSrc) || /__weaponLoadout/.test(globalsSrc), 'window.__weaponLoadout 已注入（globals.ts 或 runtime.ts）');

  const legacySrc = fs.readFileSync(path.join(root, 'src/legacy/storage.js'), 'utf8');
  assert(/_getLoadout\(\)/.test(legacySrc), 'storage.js 有 _getLoadout() 延迟解析');
  assert(/new wl\.WeaponLoadoutStore/.test(legacySrc), 'storage.js 委托 WeaponLoadoutStore');
  assert(/new wl\.SaveSlotStore/.test(legacySrc), 'storage.js 委托 SaveSlotStore');
  // 回落分支必须保留（独立加载/单测场景）
  assert(/回落：历史实现/.test(legacySrc), '保留内联回落实现');
}

if (errors) {
  console.error(`\n${errors} weapon-loadout assertion(s) FAILED`);
  process.exit(1);
}
console.log('\nWeapon loadout verification passed');
