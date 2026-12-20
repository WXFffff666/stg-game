/**
 * 存储管理器集合（6 个）。
 *
 * TS 化说明（v3.1.27）：原先在 src/legacy/storage.js（1229 行）。
 *
 * storage.js 里共有 8 个管理器，其中 2 个已在 v3.1.18 迁成门面
 * （StorageManager → SaveSlotStore、WeaponLoadoutManager → WeaponLoadoutStore，
 * 实现在 src/data/weapon-loadout.ts）。本文件承接剩余 6 个：
 *
 *   LeaderboardManager    排行榜
 *   UpgradeManager        永久升级
 *   AchievementManager    成就
 *   StatsManager          统计
 *   UnlockManager         解锁
 *   SettingsManager       设置
 *
 * 它们的共同特征：纯 localStorage 读写 + 校验和，**没有每帧调用、
 * 不碰 canvas、不产生实体** —— 是整批迁移里最安全的一类。
 *
 * 迁移方式：**程序化转换，不手写**（见 tools/migrate-storage-managers.mjs）。
 * 逻辑一行未改，只做类型声明与导出。
 *
 * ⚠️⚠️ 存储格式**刻意不动**：
 *   这些管理器有的存 `{v,d,c}` 包装（版本 + base64 + 校验和），
 *   有的存裸 JSON。本轮只换语言，不改格式 —— 改格式会让所有玩家存档
 *   静默失效（load 里解析失败 → 返回默认值，表现为"我的数据没了"，
 *   且不报错、不掉帧）。
 *   格式差异由 tools/verify-storage-managers.mjs 逐个断言。
 *
 * 依赖（config / storageCore / versionedStore / weaponLoadout / ui）
 * 全部收敛到 __deps()。
 */

/**
 * 运行时依赖的单一取用点。
 *
 * 这些是 legacy 注入的全局（window.__storageCore 等），TS 的 Window 类型里
 * 没有它们。包一层既满足类型检查，也把"全局耦合"集中到可搜索、可替换的点。
 *
 * 注意 __storageCore / __versionedStore / __weaponLoadout 三者都是
 * **延迟注入**的（见 src/app/globals.ts），所以这里每次调用都重新读，
 * 不在模块顶层缓存 —— 缓存会在注入完成前拿到 undefined。
 */
function __deps(): {
  config: any;
  storageCore: any;
  versionedStore: any;
  weaponLoadout: any;
  ui: any;
} {
  const w = window as unknown as Record<string, any>;
  return {
    config: w.GAME_CONFIG,
    storageCore: w.__storageCore,
    versionedStore: w.__versionedStore,
    weaponLoadout: w.__weaponLoadout,
    ui: w.ui,
  };
}

// ============================================================================
// 存储底座工具（从 storage.js 一并迁入）
//
// 这 4 个函数原本留在 storage.js 里，但 6 个管理器的实现搬过来后**都依赖它们**
// （_smGetStore 引用 12 次、_smSafeStorage 引用 22 次），所以必须一起迁。
//
// 这是迁移时容易漏的一类：只搬"显眼的大块"，忘了它们共用的工具函数，
// 结果 TS 编译能过（因为函数名在 legacy 里是全局声明），但**运行时
// ReferenceError**。本轮由门禁的"行为验证"抓到（求值后调 load 直接崩）。
//
// 延迟解析的原因与原文件一致：ES 模块的静态 import 全部提升，globals.ts
// 的注入赋值晚于模块求值，顶层取值会永远拿到 null。
// ============================================================================

let _smCoreCache: any = null;
/** 延迟解析存储底座（window.__storageCore）。 */
function _smGetCore(): any {
  if (_smCoreCache) return _smCoreCache;
  if (typeof window !== 'undefined') {
    const w = window as unknown as Record<string, any>;
    if (w.__storageCore) _smCoreCache = w.__storageCore;
  }
  return _smCoreCache;
}

let _smStoreCache: any = null;
/** 延迟解析 versioned-store 模块（window.__versionedStore）。 */
function _smGetStore(): any {
  if (_smStoreCache) return _smStoreCache;
  if (typeof window !== 'undefined') {
    const w = window as unknown as Record<string, any>;
    if (w.__versionedStore) _smStoreCache = w.__versionedStore;
  }
  return _smStoreCache;
}

/** 底座不可用时的最小回退（只应在上游注入失败时命中）。 */
const _smFallbackMemory = (() => {
  const mem: Record<string, any> = {};
  return {
    getItem(k: any) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
    setItem(k: any, v: any) { mem[k] = v; },
    removeItem(k: any) { delete mem[k]; },
  };
})();

/**
 * 带降级的 localStorage 包装。
 *
 * 优先走 __storageCore.safeStorage（带配额处理与异常兜底），
 * 未注入时退到内存实现 —— 保证"存储不可用"不会让管理器崩掉。
 */
const _smSafeStorage = {
  getItem(k: any) {
    const c = _smGetCore();
    if (c) return c.safeStorage.getItem(k);
    return _smFallbackMemory.getItem(k);
  },
  setItem(k: any, v: any) {
    const c = _smGetCore();
    if (c) return c.safeStorage.setItem(k, v);
    return _smFallbackMemory.setItem(k, v);
  },
  removeItem(k: any) {
    const c = _smGetCore();
    if (c) return c.safeStorage.removeItem(k);
    return _smFallbackMemory.removeItem(k);
  },
};


/**
 * LeaderboardManager
 */
export const LeaderboardManager: Record<string, any> = {
  _KEY: 'stg_leaderboard',
  _VERSION: 1,
  _MAX_ENTRIES: 50,
  _TOP_COUNT: 20,

  /**
   * 计算排行榜条目的校验和。
   * 对每条目的 score + kills + level + time 做 XOR,再加上条目数量。
   *
   * v3.1.11：实现改为委托 src/data/versioned-store.ts 的 checksumEntries。
   * 该函数由 verify-versioned-store.mjs 断言与这里的原实现**逐位一致**
   * （从 git 里读原实现来跑对照，不是我重新抄一遍）—— 一旦漂移，玩家已有
   * 排行榜会被判为篡改而清空。保留本方法是为了不破坏 `_checksum` 的调用方。
   */
  _checksum: function (entries: any) {
    var vs = _smGetStore();
    if (vs) return vs.checksumEntries(entries);
    // 回落：与 versioned-store 逐位一致的历史实现
    var hash = entries.length;
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (typeof e.score === 'number') hash ^= e.score;
      if (typeof e.kills === 'number') hash ^= e.kills;
      if (typeof e.level === 'number') hash ^= e.level;
      if (typeof e.time === 'number') hash ^= Math.floor(e.time);
    }
    return hash >>> 0;
  },

  /** 取（并懒建）本管理器对应的 VersionedStore。 */
  _store: function () {
    if (this.__store) return this.__store;
    var vs = _smGetStore();
    if (!vs) return null;
    var self = this;
    this.__store = new vs.VersionedStore({
      key: this._KEY,
      version: this._VERSION,
      checksum: function (entries: any) { return self._checksum(entries); },
      defaultValue: function () { return []; },
      storage: _smSafeStorage,
      warn: function (m: any) { try { console.warn(m); } catch (e) { /* ignore */ } },
    });
    return this.__store;
  },

  /**
   * 从 localStorage 加载原始排行榜条目。
   * v3.1.11：委托 VersionedStore；无注入时走内联历史实现。
   * @returns {Array} 条目对象数组,或空数组。
   */
  _loadRaw: function () {
    var store = this._store();
    if (store) {
      var v = store.load();
      return Array.isArray(v) ? v : [];
    }
    // 回落：历史实现
    try {
      var raw = _smSafeStorage.getItem(this._KEY);
      if (!raw) return [];
      var payload = JSON.parse(raw);
      if (!payload || payload.v !== this._VERSION || typeof payload.c !== 'number' || typeof payload.d !== 'string') {
        return [];
      }
      var jsonStr = decodeURIComponent(escape(atob(payload.d)));
      var entries = JSON.parse(jsonStr);
      if (!Array.isArray(entries)) return [];
      if (this._checksum(entries) !== payload.c) {
        console.warn('LeaderboardManager: checksum mismatch');
        return [];
      }
      return entries;
    } catch (e) {
      console.warn('LeaderboardManager._loadRaw failed:', e);
      return [];
    }
  },

  /**
   * 将条目以编码 + 校验和形式保存到 localStorage。
   * v3.1.11：委托 VersionedStore；无注入时走内联历史实现（行为不变）。
   * @param {Array} entries
   */
  _saveRaw: function (entries: any) {
    var store = this._store();
    if (store) return store.save(entries);
    // 回落：与 VersionedStore 逐位一致的历史实现（独立加载 / 单测场景）
    try {
      var jsonStr = JSON.stringify(entries);
      var encoded = btoa(unescape(encodeURIComponent(jsonStr)));
      var checksum = this._checksum(entries);
      var payload = JSON.stringify({ v: this._VERSION, d: encoded, c: checksum });
      _smSafeStorage.setItem(this._KEY, payload);
      return true;
    } catch (e) {
      console.warn('LeaderboardManager._saveRaw failed:', e);
      return false;
    }
  },

  /**
   * 添加或更新排行榜条目。
   * 若同名条目已存在:
   *   - 较低分数 → 替换旧条目(更新)
   *   - 更高或相等分数 → 保留旧条目(不更改)
   * 
   * @param {string}   name
   * @param {number}   score
   * @param {string}   faction
   * @param {number}   level
   * @param {number}   kills
   * @param {number}   time     — 以秒为单位的游戏时间
   */
  saveScore: function (name: any, score: any, faction: any, level: any, kills: any, time: any) {
    if (!name || typeof score !== 'number' || score < 0) return false;

    var entries = this._loadRaw();
    var existing = -1;

    // 检查是否存在同名条目
    for (var i = 0; i < entries.length; i++) {
      if (entries[i].name === name) {
        existing = i;
        break;
      }
    }

    if (existing !== -1) {
      // 同名条目已存在:仅当新分数更高时才更新
      if (score <= entries[existing].score) {
        return false; // 现有条目分数相等或更高,保留它
      }
      // 替换旧条目
      entries[existing] = {
        name: name,
        score: score,
        faction: faction || '',
        level: level || 1,
        kills: kills || 0,
        time: time || 0,
        date: new Date().toISOString()
      };
    } else {
      // 新条目
      entries.push({
        name: name,
        score: score,
        faction: faction || '',
        level: level || 1,
        kills: kills || 0,
        time: time || 0,
        date: new Date().toISOString()
      });
    }

    // 按分数降序排序
    entries.sort(function (a: any, b: any) { return b.score - a.score; });

    // 裁剪到最大条目数
    if (entries.length > this._MAX_ENTRIES) {
      entries = entries.slice(0, this._MAX_ENTRIES);
    }

    return this._saveRaw(entries);
  },

  /**
   * 获取排行榜头部条目。
   * @returns {Array} 排序后的前 20 条(或更少)。
   */
  getLeaderboard: function () {
    var entries = this._loadRaw();
    // saveScore 中已按降序排序,但为安全起见再次排序
    entries.sort(function (a: any, b: any) { return b.score - a.score; });
    return entries.slice(0, this._TOP_COUNT);
  },

  /**
   * 获取给定分数可达到的名次(从 1 开始)。
   * 排行榜为空或分数最高时返回 1。
   * 分数低于所有条目时返回 (leaderboard.length + 1)。
   * 
   * @param {number} score
   * @returns {number} 从 1 开始的名次
   */
  getRank: function (score: any) {
    var entries = this._loadRaw();
    entries.sort(function (a: any, b: any) { return b.score - a.score; });

    for (var i = 0; i < entries.length; i++) {
      if (score >= entries[i].score) {
        return i + 1;
      }
    }
    return entries.length + 1;
  }
};

/**
 * UpgradeManager
 */
export const UpgradeManager: Record<string, any> = {
  _KEY: 'stg_upgrades',
  _VERSION: 1,

  /** v3.1.11：校验和委托 versioned-store（逐位一致，由门禁断言）。 */
  _checksum: function (data: any) {
    var vs = _smGetStore();
    if (vs) return vs.checksumUpgrades(data);
    // 回落：历史实现
    var hash = 0;
    if (typeof data.starCoins === 'number') hash ^= data.starCoins;
    if (data.upgrades) {
      for (var key in data.upgrades) {
        if (data.upgrades.hasOwnProperty(key)) {
          hash ^= data.upgrades[key] * 7;
        }
      }
    }
    return hash >>> 0;
  },

  /** 取（并懒建）本管理器对应的 VersionedStore。 */
  _store: function () {
    if (this.__store) return this.__store;
    var vs = _smGetStore();
    if (!vs) return null;
    var self = this;
    this.__store = new vs.VersionedStore({
      key: this._KEY,
      version: this._VERSION,
      checksum: function (data: any) { return self._checksum(data); },
      defaultValue: function () { return { starCoins: 0, upgrades: {} }; },
      storage: _smSafeStorage,
      warn: function (m: any) { try { console.warn(m); } catch (e) { /* ignore */ } },
    });
    return this.__store;
  },

  /**
   * 从 localStorage 加载升级数据。
   * v3.1.11：委托 VersionedStore；无注入时走内联历史实现。
   * @returns {Object} { starCoins: number, upgrades: { attackPower: level, ... } }
   */
  load: function () {
    var store = this._store();
    if (store) {
      var v = store.load();
      if (!v || typeof v !== 'object') return { starCoins: 0, upgrades: {} };
      return { starCoins: v.starCoins || 0, upgrades: v.upgrades || {} };
    }
    // 回落：历史实现
    try {
      var raw = _smSafeStorage.getItem(this._KEY);
      if (!raw) return { starCoins: 0, upgrades: {} };
      var payload = JSON.parse(raw);
      if (!payload || payload.v !== this._VERSION || typeof payload.c !== 'number' || typeof payload.d !== 'string') {
        return { starCoins: 0, upgrades: {} };
      }
      var jsonStr = decodeURIComponent(escape(atob(payload.d)));
      var data = JSON.parse(jsonStr);
      if (this._checksum(data) !== payload.c) {
        console.warn('UpgradeManager: checksum mismatch');
        return { starCoins: 0, upgrades: {} };
      }
      return data;
    } catch (e) {
      console.warn('UpgradeManager.load failed:', e);
      return { starCoins: 0, upgrades: {} };
    }
  },

  /**
   * 将升级数据保存到 localStorage。
   * v3.1.11：委托 VersionedStore；无注入时走内联历史实现。
   * @param {Object} data — { starCoins, upgrades }
   */
  _save: function (data: any) {
    var store = this._store();
    if (store) return store.save(data);
    // 回落：历史实现
    try {
      var jsonStr = JSON.stringify(data);
      var encoded = btoa(unescape(encodeURIComponent(jsonStr)));
      var checksum = this._checksum(data);
      var payload = JSON.stringify({ v: this._VERSION, d: encoded, c: checksum });
      _smSafeStorage.setItem(this._KEY, payload);
      return true;
    } catch (e) {
      console.warn('UpgradeManager._save failed:', e);
      return false;
    }
  },

  /**
   * 获取当前星币余额。
   * @returns {number}
   */
  getStarCoins: function () {
    return this.load().starCoins || 0;
  },

  /**
   * 增加星币(如一次对局结束后)。支持负数用于购买。
   * @param {number} amount
   * @returns {number} 新的总额
   */
  addStarCoins: function (amount: any) {
    var data = this.load();
    data.starCoins = Math.max(0, (data.starCoins || 0) + amount);
    this._save(data);
    return data.starCoins;
  },

  /**
   * 获取某项升级的当前等级。
   * @param {string} upgradeId
   * @returns {number} 等级(未购买则为 0)
   */
  getUpgradeLevel: function (upgradeId: any) {
    var data = this.load();
    return (data.upgrades && data.upgrades[upgradeId]) || 0;
  },

  /**
   * 获取全部升级等级。
   * @returns {Object} { upgradeId: level, ... }
   */
  getAllUpgradeLevels: function () {
    var data = this.load();
    return data.upgrades || {};
  },

  /**
   * 尝试购买一项升级。
   * @param {string} upgradeId
   * @returns {Object} { success: boolean, message: string, newLevel: number }
   */
  purchaseUpgrade: function (upgradeId: any) {
    var cfg = (__deps().config);
    var upgradeDef = cfg && cfg.UPGRADES && cfg.UPGRADES[upgradeId];
    if (!upgradeDef) return { success: false, message: '未知升级', newLevel: 0 };

    var data = this.load();
    var currentLevel = (data.upgrades && data.upgrades[upgradeId]) || 0;

    if (currentLevel >= upgradeDef.maxLevel) {
      return { success: false, message: '已满级', newLevel: currentLevel };
    }

    var cost = cfg.UPGRADES.costFormula(currentLevel);
    if (data.starCoins < cost) {
      return { success: false, message: '星币不足', newLevel: currentLevel };
    }

    // 扣除并升级
    data.starCoins -= cost;
    if (!data.upgrades) data.upgrades = {};
    data.upgrades[upgradeId] = currentLevel + 1;
    this._save(data);

    return { success: true, message: '升级成功', newLevel: currentLevel + 1 };
  },

  /**
   * 获取将某项升级到下一级所需的费用。
   * @param {string} upgradeId
   * @returns {number} 费用;若已满级则为 -1
   */
  getUpgradeCost: function (upgradeId: any) {
    var cfg = (__deps().config);
    var upgradeDef = cfg && cfg.UPGRADES && cfg.UPGRADES[upgradeId];
    if (!upgradeDef) return -1;

    var currentLevel = this.getUpgradeLevel(upgradeId);
    if (currentLevel >= upgradeDef.maxLevel) return -1;

    return cfg.UPGRADES.costFormula(currentLevel);
  }
};

/**
 * AchievementManager
 */
export const AchievementManager: Record<string, any> = {
  _KEY: 'stg_achievements',
  _VERSION: 1,

  /** 取（并懒建）本管理器对应的 VersionedStore。 */
  _store: function () {
    if (this.__store) return this.__store;
    var vs = _smGetStore();
    if (!vs) return null;
    var self = this;
    this.__store = new vs.VersionedStore({
      key: this._KEY,
      version: this._VERSION,
      checksum: function (achievements: any) { return self._checksum(achievements); },
      defaultValue: function () { return []; },
      storage: _smSafeStorage,
      warn: function (m: any) { try { console.warn(m); } catch (e) { /* ignore */ } },
    });
    return this.__store;
  },
  _checksum: function (achievements: any) {
    var vs = _smGetStore();
    if (vs) return vs.checksumAchievements(achievements);
    // 回落：历史实现（注入层缺失时保持一致行为）

    var hash = achievements.length;
    for (var i = 0; i < achievements.length; i++) {
      var a = achievements[i];
      if (typeof a.id === 'string') {
        for (var j = 0; j < a.id.length; j++) {
          hash ^= a.id.charCodeAt(j) << (j % 8);
        }
      }
      if (typeof a.unlockedAt === 'number') hash ^= a.unlockedAt;
    }
    return hash >>> 0;
  },

  /**
   * 从 localStorage 加载全部成就。
   * @returns {Array} { id: string, unlockedAt: number } 的数组,或空数组。
   */
  load: function () {
    var store = this._store();
    if (store) {
      var v = store.load();
      return Array.isArray(v) ? v : [];
    }
    // 回落：历史实现（注入层缺失时保持一致行为）

    try {
      var raw = _smSafeStorage.getItem(this._KEY);
      if (!raw) return [];

      var payload = JSON.parse(raw);
      if (!payload || payload.v !== this._VERSION || typeof payload.c !== 'number' || typeof payload.d !== 'string') {
        return [];
      }

      var jsonStr = decodeURIComponent(escape(atob(payload.d)));
      var achievements = JSON.parse(jsonStr);

      if (!Array.isArray(achievements)) return [];

      if (this._checksum(achievements) !== payload.c) {
        console.warn('AchievementManager: checksum mismatch');
        return [];
      }

      return achievements;
    } catch (e) {
      console.warn('AchievementManager.load failed:', e);
      return [];
    }
  },

  /**
   * 将成就数组保存到 localStorage。
   * @param {Array} achievements
   */
  _save: function (achievements: any) {
    var store = this._store();
    if (store) return store.save(achievements);
    // 回落：历史实现（注入层缺失时保持一致行为）

    try {
      var jsonStr = JSON.stringify(achievements);
      var encoded = btoa(unescape(encodeURIComponent(jsonStr)));
      var checksum = this._checksum(achievements);
      var payload = JSON.stringify({ v: this._VERSION, d: encoded, c: checksum });
      _smSafeStorage.setItem(this._KEY, payload);
      return true;
    } catch (e) {
      console.warn('AchievementManager._save failed:', e);
      return false;
    }
  },

  /**
   * 按 id 解锁成就。
   * @param {string} id — 成就标识符
   * @returns {boolean} 首次解锁为 true,已解锁为 false
   */
  unlock: function (id: any) {
    if (!id) return false;
    var achievements = this.load();

    for (var i = 0; i < achievements.length; i++) {
      if (achievements[i].id === id) return false; // 已解锁
    }

    achievements.push({ id: id, unlockedAt: Date.now() });
    return this._save(achievements);
  },

  /**
   * 颁发成就:标记已解锁,显示 toast,发放星币奖励。
   * 防止重复颁发。从 (__deps().config).ACHIEVEMENTS 读取奖励配置。
   * @param {string} id — 成就标识符
   * @returns {boolean} 新颁发为 true,已解锁为 false
   */
  awardAchievement: function (id: any) {
    if (!id) return false;

    // 防止重复颁发
    if (this.isUnlocked(id)) return false;

    // 标记为已解锁
    this.unlock(id);

    // 查找成就定义以获取名称与奖励
    var cfg = (__deps().config);
    var achDef = null;
    if (cfg && cfg.ACHIEVEMENTS) {
      for (var i = 0; i < cfg.ACHIEVEMENTS.length; i++) {
        if (cfg.ACHIEVEMENTS[i].id === id) {
          achDef = cfg.ACHIEVEMENTS[i];
          break;
        }
      }
    }

    var name = achDef ? achDef.name : id;
    var icon = achDef ? (achDef.icon || '') : '';
    var coinReward = (achDef && achDef.reward && achDef.reward.starCoins) ? achDef.reward.starCoins : 10;

    // 显示 toast 通知 + v5.4 成就解锁专属音效
    if ((__deps().ui)) {
      (__deps().ui).showToast('🏆 成就解锁: ' + icon + ' ' + name + ' (+' + coinReward + '⭐)', 3500, '#ffdd44');
    }
    var _achAudio = (window as any).audio;
    if (_achAudio) {
      if (typeof _achAudio.playBountyClaim === 'function') _achAudio.playBountyClaim();
      else if (typeof _achAudio.playLevelUp === 'function') _achAudio.playLevelUp();
    }

    // 通过 UpgradeManager 发放星币
    if (((window as any).UpgradeManager) && typeof ((window as any).UpgradeManager).addStarCoins === 'function') {
      ((window as any).UpgradeManager).addStarCoins(coinReward);
    }

    return true;
  },

  /**
   * 根据对局数据检查并颁发所有成就。
   * 在一局游戏结束后调用。遍历 ACHIEVEMENTS 配置并评估条件。
   * @param {Object} stats — { kills, bossKills, surviveTime, score, level, maxCombo, ... }
   * @returns {number} 新颁发的成就数量
   */
  checkAndAward: function (stats: any) {
    if (!stats) return 0;
    var cfg = (__deps().config);
    if (!cfg || !cfg.ACHIEVEMENTS) return 0;

    var awarded = 0;
    for (var i = 0; i < cfg.ACHIEVEMENTS.length; i++) {
      var ach = cfg.ACHIEVEMENTS[i];
      if (!ach.condition) continue;

      var met = false;
      switch (ach.condition.type) {
        case 'kills':
          met = (stats.kills || 0) >= ach.condition.value;
          break;
        case 'bossKills':
          met = (stats.bossKills || 0) >= ach.condition.value;
          break;
        case 'survive':
          met = ((stats.time || 0) / 1000) >= ach.condition.value;
          break;
        case 'score':
          met = (stats.score || 0) >= ach.condition.value;
          break;
        case 'level':
          met = (stats.level || 1) >= ach.condition.value;
          break;
        case 'maxCombo':
          met = (stats.maxCombo || 0) >= ach.condition.value;
          break;
        case 'eliteKills':
          met = (stats.eliteKills || 0) >= ach.condition.value;
          break;
        case 'fusions':
          met = (stats.fusions || 0) >= ach.condition.value;
          break;
        case 'maxLevelWeapons':
          met = (stats.maxLevelWeapons || 0) >= ach.condition.value;
          break;
        case 'uniqueBossKills':
          met = (stats.uniqueBossKills || 0) >= ach.condition.value;
          break;
        case 'uniqueFactionWins':
          met = (stats.uniqueFactionWins || 0) >= ach.condition.value;
          break;
        case 'noHitStreak':
          met = (stats.noHitStreak || 0) >= ach.condition.value;
          break;
        case 'bossKillTime':
          if (stats.bossKills > 0 && stats.bossKillTime > 0) {
            met = (stats.bossKillTime / 1000) <= ach.condition.value;
          }
          break;
      }

      if (met && this.awardAchievement(ach.id)) {
        awarded++;
      }
    }
    return awarded;
  },

  /**
   * 检查某个成就是否已解锁。
   * @param {string} id
   * @returns {boolean}
   */
  isUnlocked: function (id: any) {
    var achievements = this.load();
    for (var i = 0; i < achievements.length; i++) {
      if (achievements[i].id === id) return true;
    }
    return false;
  },

  /**
   * 获取所有已解锁的成就。
   * @returns {Array}
   */
  getAll: function () {
    return this.load();
  },

  /**
   * 清除所有成就。
   */
  clear: function () {
    _smSafeStorage.removeItem(this._KEY);
  }
};

/**
 * StatsManager
 */
export const StatsManager: Record<string, any> = {
  _KEY: 'stg_stats',
  _VERSION: 1,

  _DEFAULTS: {
    totalGames: 0,
    totalKills: 0,
    totalDeaths: 0,
    longestSurvival: 0,
    totalScore: 0,
    totalPlayTime: 0
  },

  /** 取（并懒建）本管理器对应的 VersionedStore。 */
  _store: function () {
    if (this.__store) return this.__store;
    var vs = _smGetStore();
    if (!vs) return null;
    var self = this;
    this.__store = new vs.VersionedStore({
      key: this._KEY,
      version: this._VERSION,
      checksum: function (stats: any) { return self._checksum(stats); },
      defaultValue: function () { return Object.assign({}, StatsManager._DEFAULTS); },
      storage: _smSafeStorage,
      warn: function (m: any) { try { console.warn(m); } catch (e) { /* ignore */ } },
    });
    return this.__store;
  },
  _checksum: function (stats: any) {
    var vs = _smGetStore();
    if (vs) return vs.checksumStats(stats);
    // 回落：历史实现（注入层缺失时保持一致行为）

    var hash = 0;
    if (typeof stats.totalGames === 'number') hash ^= stats.totalGames;
    if (typeof stats.totalKills === 'number') hash ^= stats.totalKills;
    if (typeof stats.totalDeaths === 'number') hash ^= stats.totalDeaths;
    if (typeof stats.longestSurvival === 'number') hash ^= Math.floor(stats.longestSurvival);
    if (typeof stats.totalScore === 'number') hash ^= stats.totalScore;
    if (typeof stats.totalPlayTime === 'number') hash ^= Math.floor(stats.totalPlayTime);
    return hash >>> 0;
  },

  /**
   * 从 localStorage 加载统计数据。
   * @returns {Object} { totalGames, totalKills, totalDeaths, longestSurvival, totalScore, totalPlayTime }
   */
  load: function () {
    var store = this._store();
    if (store) {
      var v = store.load();
      if (!v || typeof v !== 'object') return StatsManager._DEFAULTS;
      return v;
    }
    // 回落：历史实现（注入层缺失时保持一致行为）

    try {
      var raw = _smSafeStorage.getItem(this._KEY);
      if (!raw) return Object.assign({}, this._DEFAULTS);

      var payload = JSON.parse(raw);
      if (!payload || payload.v !== this._VERSION || typeof payload.c !== 'number' || typeof payload.d !== 'string') {
        return Object.assign({}, this._DEFAULTS);
      }

      var jsonStr = decodeURIComponent(escape(atob(payload.d)));
      var stats = JSON.parse(jsonStr);

      if (this._checksum(stats) !== payload.c) {
        console.warn('StatsManager: checksum mismatch');
        return Object.assign({}, this._DEFAULTS);
      }

      // 与默认值合并,以处理旧存档中缺失的字段
      return Object.assign({}, this._DEFAULTS, stats);
    } catch (e) {
      console.warn('StatsManager.load failed:', e);
      return Object.assign({}, this._DEFAULTS);
    }
  },

  /**
   * 将统计数据保存到 localStorage。
   * @param {Object} stats
   */
  _save: function (stats: any) {
    var store = this._store();
    if (store) return store.save(stats);
    // 回落：历史实现（注入层缺失时保持一致行为）

    try {
      var jsonStr = JSON.stringify(stats);
      var encoded = btoa(unescape(encodeURIComponent(jsonStr)));
      var checksum = this._checksum(stats);
      var payload = JSON.stringify({ v: this._VERSION, d: encoded, c: checksum });
      _smSafeStorage.setItem(this._KEY, payload);
      return true;
    } catch (e) {
      console.warn('StatsManager._save failed:', e);
      return false;
    }
  },

  /**
   * 记录一局完成的游戏。
   * @param {Object} data — { kills, deaths, survivalTime, score, playTime }
   */
  recordGame: function (data: any) {
    var stats = this.load();
    stats.totalGames += 1;
    stats.totalKills += (data.kills || 0);
    stats.totalDeaths += (data.deaths || 0);
    stats.totalScore += (data.score || 0);
    stats.totalPlayTime += (data.playTime || 0);
    if ((data.survivalTime || 0) > stats.longestSurvival) {
      stats.longestSurvival = data.survivalTime;
    }
    return this._save(stats);
  },

  /**
   * 获取某个统计值。
   * @param {string} key
   * @returns {number}
   */
  get: function (key: any) {
    var stats = this.load();
    return stats[key] || 0;
  },

  /**
   * 重置所有统计数据。
   */
  reset: function () {
    _smSafeStorage.removeItem(this._KEY);
  }
};

/**
 * UnlockManager
 */
export const UnlockManager: Record<string, any> = {
  _KEY: 'stg_unlocks',
  _VERSION: 1,

  /** 取（并懒建）本管理器对应的 VersionedStore。 */
  _store: function () {
    if (this.__store) return this.__store;
    var vs = _smGetStore();
    if (!vs) return null;
    var self = this;
    this.__store = new vs.VersionedStore({
      key: this._KEY,
      version: this._VERSION,
      checksum: function (data: any) { return self._checksum(data); },
      defaultValue: function () { return { factions: {}, characters: {} }; },
      storage: _smSafeStorage,
      warn: function (m: any) { try { console.warn(m); } catch (e) { /* ignore */ } },
    });
    return this.__store;
  },
  _checksum: function (data: any) {
    var vs = _smGetStore();
    if (vs) return vs.checksumUnlocks(data);
    // 回落：历史实现（注入层缺失时保持一致行为）

    var hash = 0;
    if (data.factions) {
      for (var f in data.factions) {
        if (data.factions.hasOwnProperty(f)) {
          for (var j = 0; j < f.length; j++) hash ^= f.charCodeAt(j) << (j % 4);
          hash ^= data.factions[f] ? 1 : 0;
        }
      }
    }
    if (data.characters) {
      for (var c in data.characters) {
        if (data.characters.hasOwnProperty(c)) {
          for (var k = 0; k < c.length; k++) hash ^= c.charCodeAt(k) << (k % 4);
          hash ^= data.characters[c] ? 2 : 0;
        }
      }
    }
    return hash >>> 0;
  },

  /**
   * 从 localStorage 加载解锁状态。
   * @returns {Object} { factions: { id: bool }, characters: { id: bool } }
   */
  load: function () {
    var store = this._store();
    if (store) {
      var v = store.load();
      if (!v || typeof v !== 'object') return { factions: {}, characters: {} };
      return v;
    }
    // 回落：历史实现（注入层缺失时保持一致行为）

    try {
      var raw = _smSafeStorage.getItem(this._KEY);
      if (!raw) return { factions: {}, characters: {} };

      var payload = JSON.parse(raw);
      if (!payload || payload.v !== this._VERSION || typeof payload.c !== 'number' || typeof payload.d !== 'string') {
        return { factions: {}, characters: {} };
      }

      var jsonStr = decodeURIComponent(escape(atob(payload.d)));
      var data = JSON.parse(jsonStr);

      if (this._checksum(data) !== payload.c) {
        console.warn('UnlockManager: checksum mismatch');
        return { factions: {}, characters: {} };
      }

      return data;
    } catch (e) {
      console.warn('UnlockManager.load failed:', e);
      return { factions: {}, characters: {} };
    }
  },

  /**
   * 将解锁状态保存到 localStorage。
   * @param {Object} data
   */
  _save: function (data: any) {
    var store = this._store();
    if (store) return store.save(data);
    // 回落：历史实现（注入层缺失时保持一致行为）

    try {
      var jsonStr = JSON.stringify(data);
      var encoded = btoa(unescape(encodeURIComponent(jsonStr)));
      var checksum = this._checksum(data);
      var payload = JSON.stringify({ v: this._VERSION, d: encoded, c: checksum });
      _smSafeStorage.setItem(this._KEY, payload);
      return true;
    } catch (e) {
      console.warn('UnlockManager._save failed:', e);
      return false;
    }
  },

  /**
   * 解锁一个流派。
   * @param {string} factionId
   * @returns {boolean} 首次解锁为 true
   */
  unlockFaction: function (factionId: any) {
    if (!factionId) return false;
    var data = this.load();
    if (data.factions[factionId]) return false; // 已解锁
    data.factions[factionId] = true;
    return this._save(data);
  },

  /**
   * 检查一个流派是否已解锁。
   * @param {string} factionId
   * @returns {boolean}
   */
  isFactionUnlocked: function (factionId: any) {
    return true; // 所有流派默认解锁
  },

  /**
   * 解锁一个角色。
   * @param {string} characterId
   * @returns {boolean} 首次解锁为 true
   */
  unlockCharacter: function (characterId: any) {
    if (!characterId) return false;
    var data = this.load();
    if (data.characters[characterId]) return false;
    data.characters[characterId] = true;
    return this._save(data);
  },

  /**
   * 检查一个角色是否已解锁。
   * @param {string} characterId
   * @returns {boolean}
   */
  isCharacterUnlocked: function (characterId: any) {
    return true; // 所有角色默认解锁
  },

  /**
   * 获取所有解锁状态。
   * @returns {Object}
   */
  getAll: function () {
    return this.load();
  },

  /**
   * 清除所有解锁状态。
   */
  clear: function () {
    _smSafeStorage.removeItem(this._KEY);
  }
};

/**
 * SettingsManager
 */
export const SettingsManager: Record<string, any> = {
  _KEY: 'stg_settings',
  _VERSION: 1,

  _DEFAULTS: {
    masterVolume: 1.0,
    musicVolume: 0.7,
    sfxVolume: 1.0,
    effectsQuality: 'high', // 'low', 'medium', 'high'
    screenShake: true
  },

  /** 取（并懒建）本管理器对应的 VersionedStore。 */
  _store: function () {
    if (this.__store) return this.__store;
    var vs = _smGetStore();
    if (!vs) return null;
    var self = this;
    this.__store = new vs.VersionedStore({
      key: this._KEY,
      version: this._VERSION,
      checksum: function (settings: any) { return self._checksum(settings); },
      defaultValue: function () { return Object.assign({}, SettingsManager._DEFAULTS); },
      storage: _smSafeStorage,
      warn: function (m: any) { try { console.warn(m); } catch (e) { /* ignore */ } },
    });
    return this.__store;
  },
  _checksum: function (settings: any) {
    var vs = _smGetStore();
    if (vs) return vs.checksumSettings(settings);
    // 回落：历史实现（注入层缺失时保持一致行为）

    var hash = 0;
    if (typeof settings.masterVolume === 'number') hash ^= Math.round(settings.masterVolume * 100);
    if (typeof settings.musicVolume === 'number') hash ^= Math.round(settings.musicVolume * 100);
    if (typeof settings.sfxVolume === 'number') hash ^= Math.round(settings.sfxVolume * 100);
    if (typeof settings.effectsQuality === 'string') {
      for (var i = 0; i < settings.effectsQuality.length; i++) {
        hash ^= settings.effectsQuality.charCodeAt(i) << (i % 4);
      }
    }
    if (typeof settings.screenShake === 'boolean') hash ^= settings.screenShake ? 0xFFFF : 0;
    return hash >>> 0;
  },

  /**
   * 从 localStorage 加载设置。
   * @returns {Object} { masterVolume, musicVolume, sfxVolume, effectsQuality }
   */
  load: function () {
    var store = this._store();
    if (store) {
      var v = store.load();
      if (!v || typeof v !== 'object') return SettingsManager._DEFAULTS;
      return v;
    }
    // 回落：历史实现（注入层缺失时保持一致行为）

    try {
      var raw = _smSafeStorage.getItem(this._KEY);
      if (!raw) return Object.assign({}, this._DEFAULTS);

      var payload = JSON.parse(raw);
      if (!payload || payload.v !== this._VERSION || typeof payload.c !== 'number' || typeof payload.d !== 'string') {
        return Object.assign({}, this._DEFAULTS);
      }

      var jsonStr = decodeURIComponent(escape(atob(payload.d)));
      var settings = JSON.parse(jsonStr);

      if (this._checksum(settings) !== payload.c) {
        console.warn('SettingsManager: checksum mismatch');
        return Object.assign({}, this._DEFAULTS);
      }

      return Object.assign({}, this._DEFAULTS, settings);
    } catch (e) {
      console.warn('SettingsManager.load failed:', e);
      return Object.assign({}, this._DEFAULTS);
    }
  },

  /**
   * 将设置保存到 localStorage。
   * @param {Object} settings
   */
  _save: function (settings: any) {
    var store = this._store();
    if (store) return store.save(settings);
    // 回落：历史实现（注入层缺失时保持一致行为）

    try {
      var jsonStr = JSON.stringify(settings);
      var encoded = btoa(unescape(encodeURIComponent(jsonStr)));
      var checksum = this._checksum(settings);
      var payload = JSON.stringify({ v: this._VERSION, d: encoded, c: checksum });
      _smSafeStorage.setItem(this._KEY, payload);
      return true;
    } catch (e) {
      console.warn('SettingsManager._save failed:', e);
      return false;
    }
  },

  /**
   * 更新并保存指定设置项。
   * @param {Object} partial — 如 { masterVolume: 0.5 }
   * @returns {boolean}
   */
  update: function (partial: any) {
    var settings = Object.assign(this.load(), partial);
    return this._save(settings);
  },

  /**
   * 获取单个设置值。
   * @param {string} key
   * @returns {*}
   */
  get: function (key: any) {
    return this.load()[key];
  },

  /**
   * 将所有设置重置为默认值。
   */
  reset: function () {
    _smSafeStorage.removeItem(this._KEY);
  }
};
