/**
 * migrate-storage-managers.mjs — 把剩余 5 个存储管理器接到 VersionedStore
 *
 * 上一轮已迁 Leaderboard / Upgrade（手工改，因为它们的业务方法多）。
 * 本脚本处理结构完全相同的 5 个：
 *   AchievementManager  (stg_achievements, v1, checksumAchievements, 默认 [])
 *   StatsManager        (stg_stats,        v1, checksumStats,       默认 _DEFAULTS)
 *   UnlockManager       (stg_unlocks,      v1, checksumUnlocks,     默认 {factions:{},characters:{}})
 *   SettingsManager     (stg_settings,     v1, checksumSettings,    默认 _DEFAULTS)
 *   StorageManager      (stg_save,         v2, 无 checksum)         只有 clearSave/hasSave
 *
 * WeaponLoadoutManager **不处理**：它不用 {v,d,c} 包装，直接存 JSON 数组，
 * 属于另一种格式，需要单独迁移（见文件末尾说明）。
 *
 * 每个管理器的改法：
 *   1. `_checksum` 方法体替换为「有注入则委托，否则保留原算术体」
 *   2. `load` / `_save` 方法体替换为「有注入则委托，否则保留原实现」
 *   3. 新增 `_store` 方法
 *
 * 为什么保留原实现而不是删掉：注入层缺失时（独立加载 / 单测 / 早期启动）
 * 必须仍能工作。删掉回落等于把"能否注入"变成隐式前置条件。
 *
 * 用法: node tools/migrate-storage-managers.mjs [--dry]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const FILE = path.join(root, 'src/legacy/storage.js');
const DRY = process.argv.includes('--dry');

let src = fs.readFileSync(FILE, 'utf8');

/** 取某个 host 字符串里从 at 开始的平衡大括号区间 [start, end)（含花括号）。 */
function balanced(text, from) {
  let i = text.indexOf('{', from);
  if (i < 0) return null;
  const start = i;
  let depth = 0;
  for (; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') { depth--; if (depth === 0) return { start, end: i + 1 }; }
  }
  return null;
}

/** 找到 manager 变量的作用域 [start, end)。 */
function managerScope(text, name) {
  const at = text.indexOf(`var ${name} = {`);
  if (at < 0) throw new Error(`未找到 ${name}`);
  const next = text.indexOf('\nvar ', at + 10);
  return { start: at, end: next > 0 ? next : text.length };
}

/** 在 scope 内找到 `methodName: function` 的方法体区间。 */
function methodBody(text, scope, methodName) {
  const at = text.indexOf(`${methodName}: function`, scope.start);
  if (at < 0 || at > scope.end) return null;
  const b = balanced(text, at);
  return b ? { ...b, at } : null;
}

// ------------------------------------------------------------------
//  各管理器的迁移规格
// ------------------------------------------------------------------
const SPECS = [
  {
    name: 'AchievementManager',
    checksumMethod: 'checksumAchievements',
    checksumParam: 'achievements',
    defaultValue: '[]',
    runtimeKind: 'array',
    storeFn: 'checksumAchievements',
  },
  {
    name: 'StatsManager',
    checksumMethod: 'checksumStats',
    checksumParam: 'stats',
    defaultValue: 'Object.assign({}, StatsManager._DEFAULTS)',
    runtimeKind: 'object',
    storeFn: 'checksumStats',
  },
  {
    name: 'UnlockManager',
    checksumMethod: 'checksumUnlocks',
    checksumParam: 'data',
    defaultValue: '{ factions: {}, characters: {} }',
    runtimeKind: 'object',
    storeFn: 'checksumUnlocks',
  },
  {
    name: 'SettingsManager',
    checksumMethod: 'checksumSettings',
    checksumParam: 'settings',
    defaultValue: 'Object.assign({}, SettingsManager._DEFAULTS)',
    runtimeKind: 'object',
    storeFn: 'checksumSettings',
  },
];

let applied = 0;
const report = [];

for (const spec of SPECS) {
  const scope = managerScope(src, spec.name);

  // ---- 1. _store 方法（插在 _checksum 之前）----
  const csBody = methodBody(src, scope, '_checksum');
  if (!csBody) { report.push(`MISS ${spec.name}._checksum`); continue; }

  const storeMethod = [
    '',
    '  /** 取（并懒建）本管理器对应的 VersionedStore。 */',
    '  _store: function () {',
    '    if (this.__store) return this.__store;',
    '    var vs = _getStore();',
    '    if (!vs) return null;',
    '    var self = this;',
    '    this.__store = new vs.VersionedStore({',
    '      key: this._KEY,',
    '      version: this._VERSION,',
    `      checksum: function (${spec.checksumParam}) { return self._checksum(${spec.checksumParam}); },`,
    `      defaultValue: function () { return ${spec.defaultValue}; },`,
    '      storage: _safeStorage,',
    "      warn: function (m) { try { console.warn(m); } catch (e) { /* ignore */ } },",
    '    });',
    '    return this.__store;',
    '  },',
    '',
  ].join('\n');

  // 在 _checksum 定义前插入 _store
  src = src.slice(0, csBody.at) + storeMethod + src.slice(csBody.at);

  // ---- 2. _checksum 前置委托分支 ----
  const cs2 = methodBody(src, managerScope(src, spec.name), '_checksum');
  const originalCsInner = src.slice(cs2.start + 1, cs2.end - 1);
  const delegateChecksum = [
    '',
    `    var vs = _getStore();`,
    `    if (vs) return vs.${spec.storeFn}(${spec.checksumParam});`,
    '    // 回落：历史实现（注入层缺失时保持一致行为）',
    originalCsInner,
  ].join('\n');
  src = src.slice(0, cs2.start + 1) + delegateChecksum + src.slice(cs2.end - 1);

  // ---- 3. load 前置委托 ----
  const ld = methodBody(src, managerScope(src, spec.name), 'load');
  if (ld) {
    const originalLoadInner = src.slice(ld.start + 1, ld.end - 1);
    const defaultLiteral = spec.runtimeKind === 'array' ? '[]'
      : spec.defaultValue.startsWith('Object.assign') ? spec.defaultValue.replace(/^Object\.assign\(\{\}, /, '').replace(/\)$/, '')
        : spec.defaultValue;
    const delegateLoad = [
      '',
      '    var store = this._store();',
      '    if (store) {',
      '      var v = store.load();',
      spec.runtimeKind === 'array'
        ? '      return Array.isArray(v) ? v : [];'
        : `      if (!v || typeof v !== 'object') return ${defaultLiteral};`,
      spec.runtimeKind === 'array' ? null : '      return v;',
      '    }',
      '    // 回落：历史实现（注入层缺失时保持一致行为）',
      originalLoadInner,
    ].filter((x) => x !== null).join('\n');
    src = src.slice(0, ld.start + 1) + delegateLoad + src.slice(ld.end - 1);
  }

  // ---- 4. _save 前置委托 ----
  const sv = methodBody(src, managerScope(src, spec.name), '_save');
  if (sv) {
    const originalSaveInner = src.slice(sv.start + 1, sv.end - 1);
    const paramName = spec.checksumParam;   // 各管理器 _save 的参数名与 checksum 一致
    const delegateSave = [
      '',
      '    var store = this._store();',
      `    if (store) return store.save(${paramName});`,
      '    // 回落：历史实现（注入层缺失时保持一致行为）',
      originalSaveInner,
    ].join('\n');
    src = src.slice(0, sv.start + 1) + delegateSave + src.slice(sv.end - 1);
  }

  applied++;
  report.push(`OK   ${spec.name} → VersionedStore(${spec.storeFn})`);
}

if (!DRY) fs.writeFileSync(FILE, src);
console.log(report.join('\n'));
console.log(`\n${DRY ? '[dry] 将' : '已'}迁移 ${applied}/${SPECS.length} 个管理器`);

// ------------------------------------------------------------------
//  WeaponLoadoutManager 的说明
// ------------------------------------------------------------------
console.log(`
注：WeaponLoadoutManager 未在本脚本内处理 —— 它不用 {v,d,c} 包装，
    而是直接存 JSON 数组（storage.js:1108+）。格式不同，需要单独迁移。
StorageManager 只有 clearSave/hasSave 两个方法、无 checksum，
    它本来就只是 _safeStorage 的薄包装，不需要 VersionedStore。`);
