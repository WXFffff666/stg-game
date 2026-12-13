/**
 * STG 游戏 - 存储与排行榜
 * localStorage 持久化,带基础混淆(base64 + 校验和)。
 * 包含隐私/无痕模式下的内存回退。
 * 
 * 导出: window.StorageManager, window.LeaderboardManager
 */

// ====================================================================
//  存储底座已迁到 src/data/storage-core.ts（v3.1.4）
//
//  原文件里 `_safeStorage` 与 `_crc32` 两段在此处替换为对新模块的引用。
//  新模块由 src/app/runtime.ts 注入到 window.__storageCore，本文件其余
//  8 个管理器继续用它们，接口零改动。
//
//  ⚠️ 关键时序：ES 模块的静态 import **全部提升**到模块体之前执行，所以
//  runtime.ts 里写在 import 语句后面的注入赋值，实际发生在所有 legacy
//  模块求值**之后**。早期实现直接在模块顶层取 `window.__storageCore`，
//  于是永远拿到 null，全部存档静默走最小回退实现（真机门禁立刻炸了）。
//  正确做法是**延迟解析**：每次调用时再取，首次取到后缓存。
//
//  为什么先迁这一层：8 个管理器共享同一套失败语义（配额耗尽不静默回退、
//  读取永不抛、会话中途禁用切内存），这类语义最容易在重构中被悄悄改坏，
//  而它一旦坏了玩家"存档消失"却看不到任何报错。
// ====================================================================


// @config-shim —— 见 tools/add-config-shim.mjs
// GAME_CONFIG 已迁到 src/data/game-config.ts（ES 模块导出）。本模块在**求值期**
// 就要读它（顶层 IIFE），而 runtime.ts 的 window.GAME_CONFIG 注入因 ES 静态
// import 提升永远晚于本模块。这里从 window 取成模块级变量，让所有裸引用
// 指向同一个对象，与注入时机无关。
var GAME_CONFIG = (typeof window !== 'undefined' && window.GAME_CONFIG) || {};

var _coreCache = null;

/** 延迟解析存储底座（见上方时序说明）。 */
function _getCore() {
  if (_coreCache) return _coreCache;
  if (typeof window !== 'undefined' && window.__storageCore) _coreCache = window.__storageCore;
  return _coreCache;
}

/**
 * 延迟解析 versioned-store 模块（VersionedStore / checksum 函数）。
 *
 * 同样必须延迟：ES 模块的静态 import 全部提升，runtime.ts 里的注入赋值
 * 发生在所有 legacy 模块求值之后。顶层取值会永远拿到 null。
 *
 * 取不到时（独立加载 / 单测）各管理器回落到内联的历史实现，
 * 行为不变 —— 这是"迁移不改变运行时语义"的保障。
 */
var _storeCache = null;
function _getStore() {
  if (_storeCache) return _storeCache;
  if (typeof window !== 'undefined' && window.__versionedStore) _storeCache = window.__versionedStore;
  return _storeCache;
}

/**
 * 延迟解析 weapon-loadout 模块（WeaponLoadoutStore / SaveSlotStore）。
 *
 * 同样必须延迟（ES import 提升，注入晚于 legacy 求值）。
 * 取不到时各管理器回落到内联历史实现，行为不变。
 */
var _loadoutCache = null;
function _getLoadout() {
  if (_loadoutCache) return _loadoutCache;
  if (typeof window !== 'undefined' && window.__weaponLoadout) _loadoutCache = window.__weaponLoadout;
  return _loadoutCache;
}

var _safeStorage = {
  getItem: function (k) {
    var c = _getCore();
    if (c) return c.safeStorage.getItem(k);
    return _fallbackMemory.getItem(k);
  },
  setItem: function (k, v) {
    var c = _getCore();
    if (c) return c.safeStorage.setItem(k, v);
    return _fallbackMemory.setItem(k, v);
  },
  removeItem: function (k) {
    var c = _getCore();
    if (c) return c.safeStorage.removeItem(k);
    return _fallbackMemory.removeItem(k);
  }
};

// 底座不可用时的最小回退（只应在上游注入失败时命中）
var _fallbackMemory = (function () {
  var mem = {};
  return {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
    setItem: function (k, v) { mem[k] = v; },
    removeItem: function (k) { delete mem[k]; }
  };
})();

var _crcTable = null;

/**
 * 计算字符串的标准 CRC-32。
 * @param {string} str — 输入字符串(代码单元按字节处理)
 * @returns {number} 无符号 32 位 CRC
 */
function _crc32(str) {
  var c = _getCore();
  if (c && typeof c.crc32 === 'function') return c.crc32(str);
  // 回退实现（与 storage-core 完全同构）
  var table = _crcTable || (function () {
    var t = new Array(256);
    for (var i = 0; i < 256; i++) {
      var v = i;
      for (var j = 0; j < 8; j++) v = (v & 1) ? (0xEDB88320 ^ (v >>> 1)) : (v >>> 1);
      t[i] = v >>> 0;
    }
    _crcTable = t;
    return t;
  })();
  var crc = 0xFFFFFFFF;
  for (var k = 0; k < str.length; k++) {
    crc = table[(crc ^ str.charCodeAt(k)) & 0xFF] ^ (crc >>> 8);
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

// ====================================================================
//  StorageManager — 游戏进度保存/加载
// ====================================================================

var StorageManager = {
  _KEY: 'stg_save',
  _VERSION: 2,

  /**
   * 取（并懒建）SaveSlotStore。
   *
   * v3.1.18：实现迁到 src/data/weapon-loadout.ts 的 SaveSlotStore。
   * 保留 window.StorageManager 这个门面是因为有 6 处调用方按全局访问。
   * 无注入时走内联回落（行为不变）。
   */
  _store: function () {
    if (this.__store) return this.__store;
    var wl = _getLoadout();
    if (!wl) return null;
    this.__store = new wl.SaveSlotStore({
      storage: _safeStorage,
      key: this._KEY,
    });
    return this.__store;
  },

  /**
   * 删除已保存的游戏。
   */
  clearSave: function () {
    var store = this._store();
    if (store) { store.clearSave(); return; }
    try {
      _safeStorage.removeItem(this._KEY);
    } catch (e) {
      // 忽略
    }
  },

  /**
   * 检查存档是否存在。
   * @returns {boolean}
   */
  hasSave: function () {
    var store = this._store();
    if (store) return store.hasSave();
    return _safeStorage.getItem(this._KEY) !== null;
  }
};

// ====================================================================
//  LeaderboardManager — 高分追踪
// ====================================================================

// ====================================================================
//  UpgradeManager — 星币与永久升级
// ====================================================================

// ====================================================================
//  AchievementManager — 已解锁成就的持久化
// ====================================================================

// ====================================================================
//  StatsManager — 生涯统计持久化
// ====================================================================

// ====================================================================
//  UnlockManager — 流派与角色解锁状态
// ====================================================================

// ====================================================================
//  SettingsManager — 游戏设置持久化
// ====================================================================

// ====================================================================
//  WeaponLoadoutManager — 局间武器配置持久化
// ====================================================================

var WeaponLoadoutManager = {
  _KEY: 'stg_weapon_loadout',
  _MAX_SLOTS: 6,

  /**
   * 取（并懒建）WeaponLoadoutStore。
   *
   * v3.1.18：实现迁到 src/data/weapon-loadout.ts。
   * ⚠️ 存储格式**刻意保持裸 JSON 数组**（不是 {v,d,c} 包装）——
   * 改成包装会让玩家已保存的配置读不出来。详见新模块头注释。
   */
  _store: function () {
    if (this.__store) return this.__store;
    var wl = _getLoadout();
    if (!wl) return null;
    this.__store = new wl.WeaponLoadoutStore({
      storage: _safeStorage,
      key: this._KEY,
      maxSlots: this._MAX_SLOTS,
    });
    return this.__store;
  },

  /**
   * 加载已保存的武器配置。
   * @returns {Array<string>} 武器 ID 数组(最多 6 个)
   */
  load: function () {
    var store = this._store();
    if (store) return store.load();
    // 回落：历史实现
    try {
      var raw = _safeStorage.getItem(this._KEY);
      if (!raw) return [];
      var data = JSON.parse(raw);
      if (!Array.isArray(data)) return [];
      return data.slice(0, this._MAX_SLOTS);
    } catch (e) {
      return [];
    }
  },

  /**
   * 保存武器配置。
   * @param {Array<string>} weaponIds — 带入本局游戏的武器 ID 数组
   */
  save: function (weaponIds) {
    var store = this._store();
    if (store) { store.save(weaponIds); return; }
    // 回落：历史实现
    try {
      var sanitized = [];
      if (Array.isArray(weaponIds)) {
        for (var i = 0; i < weaponIds.length && i < this._MAX_SLOTS; i++) {
          if (typeof weaponIds[i] === 'string') sanitized.push(weaponIds[i]);
        }
      }
      _safeStorage.setItem(this._KEY, JSON.stringify(sanitized));
    } catch (e) {
      console.warn('WeaponLoadoutManager.save failed:', e);
    }
  },

  /**
   * 获取可用的武器槽位数。
   * @returns {number}
   */
  getMaxSlots: function () {
    return this._MAX_SLOTS;
  },

  /**
   * 清除已保存的配置。
   */
  clear: function () {
    var store = this._store();
    if (store) { store.clear(); return; }
    _safeStorage.removeItem(this._KEY);
  }
};

// ====================================================================
//  导出到 window
// ====================================================================


// ============================================================================
// 门面层（v3.1.27）
//
// 6 个管理器的**实现**已迁到 src/data/storage-managers.ts。这里只做转发，
// 不再保留内联实现 —— 两份实现必然分叉，而分叉后的行为差异极难发现。
//
// 为什么保留 window.X 全局名：这些管理器有大量调用方按全局访问
// （main.js / ui.js / skills.js 等），改名会波及几十处，收益为零。
//
// 注入来源：globals.ts 的 window.__storageManagers。
// 取不到时用空对象占位并 warn —— 不静默崩，也不假装可用。
// ============================================================================
var _managers = (typeof window !== 'undefined' && window.__storageManagers) || null;
if (!_managers) {
  console.warn('[storage] __storageManagers 未注入，存储管理器降级为空对象');
  _managers = {};
}

window.StorageManager = StorageManager;
window.LeaderboardManager = _managers.LeaderboardManager || {};
window.UpgradeManager = _managers.UpgradeManager || {};
window.AchievementManager = _managers.AchievementManager || {};
window.StatsManager = _managers.StatsManager || {};
window.UnlockManager = _managers.UnlockManager || {};
window.SettingsManager = _managers.SettingsManager || {};
window.WeaponLoadoutManager = WeaponLoadoutManager;
