/**
 * STG 游戏 - 存储与排行榜
 * localStorage 持久化,带基础混淆(base64 + 校验和)。
 * 包含隐私/无痕模式下的内存回退。
 * 
 * 导出: window.StorageManager, window.LeaderboardManager
 */

// ====================================================================
//  安全的 localStorage 封装(隐私模式下的内存回退)
// ====================================================================

var _safeStorage = (function() {
  var memoryStore = {};
  var useMemory = false;

  // 测试 localStorage 是否可用且可写
  try {
    var testKey = '__stg_test__';
    localStorage.setItem(testKey, '1');
    localStorage.removeItem(testKey);
  } catch (e) {
    useMemory = true;
    console.warn('localStorage unavailable, using memory fallback (data won\'t persist)');
  }

  /**
   * 当错误表示存储配额已用尽时为 true
   * (QuotaExceededError、Firefox 的 NS_ERROR_DOM_QUOTA_REACHED,或旧代码 22)。
   */
  function _isQuotaError(e) {
    if (!e) return false;
    return e.name === 'QuotaExceededError' ||
           e.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
           e.code === 22;
  }

  /**
   * 存储已满时向玩家显示警告,而不是静默丢弃写入。
   */
  function _warnQuota() {
    console.warn('localStorage quota exceeded — write rejected');
    try {
      if (window.ui && typeof window.ui.showToast === 'function') {
        window.ui.showToast('存储空间不足，进度可能无法保存', 3000, '#ff6644');
      }
    } catch (e) { /* 忽略 */ }
  }

  return {
    getItem: function(key) {
      if (useMemory) return memoryStore.hasOwnProperty(key) ? memoryStore[key] : null;
      try { return localStorage.getItem(key); } catch (e) { return null; }
    },
    setItem: function(key, value) {
      if (useMemory) { memoryStore[key] = value; return; }
      try {
        localStorage.setItem(key, value);
      } catch (e) {
        if (_isQuotaError(e)) {
          // 配额已用尽:警告玩家,且不要静默回退到
          // 内存(数据看似已保存,但刷新后会丢失)。
          _warnQuota();
          return;
        }
        // 其他失败(如会话中途存储被禁用):切换到内存,
        // 以便后续读取与此写入保持对称。
        useMemory = true;
        memoryStore[key] = value;
      }
    },
    removeItem: function(key) {
      if (useMemory) { delete memoryStore[key]; return; }
      try { localStorage.removeItem(key); } catch (e) { useMemory = true; delete memoryStore[key]; }
    }
  };
})();

// ====================================================================
//  CRC-32 (IEEE 802.3,反射多项式 0xEDB88320)
//  零依赖实现,用于存档完整性校验。
// ====================================================================

var _crcTable = (function () {
  var table = new Array(256);
  for (var i = 0; i < 256; i++) {
    var c = i;
    for (var j = 0; j < 8; j++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

/**
 * 计算字符串的标准 CRC-32。
 * @param {string} str — 输入字符串(代码单元按字节处理)
 * @returns {number} 无符号 32 位 CRC
 */
function _crc32(str) {
  var crc = 0xFFFFFFFF;
  for (var i = 0; i < str.length; i++) {
    crc = _crcTable[(crc ^ str.charCodeAt(i)) & 0xFF] ^ (crc >>> 8);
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
   * 计算存档校验和:对序列化状态做 CRC-32。
   * 全内容哈希(与 v1 按字段选择的 XOR 不同),因此负载中任何
   * 字节变化都会使校验和失效。
   */
  _checksum: function (state) {
    return _crc32(JSON.stringify(state));
  },

  /**
   * v1 存档使用的旧版 XOR 校验和——仅为让旧存档仍可加载而保留。
   * 对顶层发现的所有数字以及 learnedSkills 长度做 XOR。
   */
  _checksumLegacy: function (state) {
    var hash = 0;
    // 顶层数字字段
    if (typeof state.score === 'number') hash ^= state.score;
    if (typeof state.level === 'number') hash ^= state.level;
    if (typeof state.xp === 'number') hash ^= state.xp;
    if (typeof state.kills === 'number') hash ^= state.kills;
    if (typeof state.gameTime === 'number') hash ^= Math.floor(state.gameTime);
    // 包含 learnedSkills 数量与技能 id 哈希
    // learnedSkills 可以是 Map(运行中)或 [key, count] 对数组(反序列化后)
    var lsEntries = null;
    if (state.learnedSkills) {
      if (state.learnedSkills instanceof Map) {
        lsEntries = Array.from(state.learnedSkills.entries());
      } else if (Array.isArray(state.learnedSkills)) {
        lsEntries = state.learnedSkills;
      }
    }
    if (lsEntries && lsEntries.length) {
      hash ^= lsEntries.length;
      for (var i = 0; i < lsEntries.length; i++) {
        var entry = lsEntries[i];
        var skillKey = Array.isArray(entry) ? entry[0] : entry;
        if (typeof skillKey === 'string') {
          // 简单字符串哈希贡献
          for (var j = 0; j < skillKey.length; j++) {
            hash ^= skillKey.charCodeAt(j) << (j % 8);
          }
        }
        // 将堆叠计数计入哈希
        if (Array.isArray(entry) && typeof entry[1] === 'number') {
          hash ^= entry[1];
        }
      }
    }
    return hash >>> 0; // 无符号 32 位
  },

  /**
   * 版本迁移钩子。当存档早于当前 _VERSION 时由 loadGame 调用。
   * 目前是空操作占位——v1 架构已与 v2 兼容;未来字段变更应在此应用。
   * @param {Object} state       — 解码后的存档状态(可原地修改)
   * @param {number} fromVersion — 存档写入时的版本
   * @returns {Object} (可能已迁移的)状态
   */
  _migrate: function (state, fromVersion) {
    // 迁移钩子——目前是空操作(v1 架构与 v2 兼容)。
    return state;
  },

  /**
   * 保存当前游戏状态。
   * @param {Object} state — { score, level, xp, faction, learnedSkills (Map), gameTime, kills }
   */
  saveGame: function (state) {
    if (!state) return false;
    try {
      // 将 Map 转换为 [key, count] 对数组以便 JSON 序列化
      var saveState = state;
      if (state.learnedSkills instanceof Map) {
        saveState = {};
        for (var k in state) {
          if (state.hasOwnProperty(k)) saveState[k] = state[k];
        }
        saveState.learnedSkills = Array.from(state.learnedSkills.entries());
      }
      var jsonStr = JSON.stringify(saveState);
      var encoded = btoa(unescape(encodeURIComponent(jsonStr)));
      var checksum = this._checksum(saveState);
      var payload = JSON.stringify({ v: this._VERSION, d: encoded, c: checksum });
      _safeStorage.setItem(this._KEY, payload);
      return true;
    } catch (e) {
      console.warn('StorageManager.saveGame failed:', e);
      return false;
    }
  },

  /**
   * 加载已保存的游戏状态。
   * @returns {Object|null} 解析后的状态;无存档或校验和无效时为 null。
   *   learnedSkills 会还原为 skillId → 堆叠计数的 Map。
   */
  loadGame: function () {
    try {
      var raw = _safeStorage.getItem(this._KEY);
      if (!raw) return null;

      var payload = JSON.parse(raw);
      if (!payload || typeof payload.c !== 'number' || typeof payload.d !== 'string') {
        return null;
      }

      var version = payload.v;
      if (typeof version !== 'number' || version < 1 || version > this._VERSION) {
        return null;
      }

      var jsonStr = decodeURIComponent(escape(atob(payload.d)));
      var state = JSON.parse(jsonStr);

      // 验证校验和 — v1 存档使用旧版 XOR 校验和,v2+ 使用 CRC-32。
      var checksumOk = (version < 2)
        ? (this._checksumLegacy(state) === payload.c)
        : (this._checksum(state) === payload.c);
      if (!checksumOk) {
        console.warn('StorageManager: checksum mismatch — save may have been tampered');
        return null;
      }

      // 将较旧存档迁移到当前格式。
      if (version < this._VERSION) {
        this._migrate(state, version);
      }

      // 将 learnedSkills 从 [key, count] 对数组转换回 Map
      if (state.learnedSkills && Array.isArray(state.learnedSkills)) {
        state.learnedSkills = new Map(state.learnedSkills);
      }

      return state;
    } catch (e) {
      console.warn('StorageManager.loadGame failed:', e);
      return null;
    }
  },

  /**
   * 删除已保存的游戏。
   */
  clearSave: function () {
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
    return _safeStorage.getItem(this._KEY) !== null;
  }
};

// ====================================================================
//  LeaderboardManager — 高分追踪
// ====================================================================

var LeaderboardManager = {
  _KEY: 'stg_leaderboard',
  _VERSION: 1,
  _MAX_ENTRIES: 50,
  _TOP_COUNT: 20,

  /**
   * 计算排行榜条目的校验和。
   * 对每条目的 score + kills + level + time 做 XOR,再加上条目数量。
   */
  _checksum: function (entries) {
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

  /**
   * 从 localStorage 加载原始排行榜条目。
   * @returns {Array} 条目对象数组,或空数组。
   */
  _loadRaw: function () {
    try {
      var raw = _safeStorage.getItem(this._KEY);
      if (!raw) return [];

      var payload = JSON.parse(raw);
      if (!payload || payload.v !== this._VERSION || typeof payload.c !== 'number' || typeof payload.d !== 'string') {
        return [];
      }

      var jsonStr = decodeURIComponent(escape(atob(payload.d)));
      var entries = JSON.parse(jsonStr);

      if (!Array.isArray(entries)) return [];

      // 验证校验和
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
   * @param {Array} entries
   */
  _saveRaw: function (entries) {
    try {
      var jsonStr = JSON.stringify(entries);
      var encoded = btoa(unescape(encodeURIComponent(jsonStr)));
      var checksum = this._checksum(entries);
      var payload = JSON.stringify({ v: this._VERSION, d: encoded, c: checksum });
      _safeStorage.setItem(this._KEY, payload);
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
  saveScore: function (name, score, faction, level, kills, time) {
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
    entries.sort(function (a, b) { return b.score - a.score; });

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
    entries.sort(function (a, b) { return b.score - a.score; });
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
  getRank: function (score) {
    var entries = this._loadRaw();
    entries.sort(function (a, b) { return b.score - a.score; });

    for (var i = 0; i < entries.length; i++) {
      if (score >= entries[i].score) {
        return i + 1;
      }
    }
    return entries.length + 1;
  }
};

// ====================================================================
//  UpgradeManager — 星币与永久升级
// ====================================================================

var UpgradeManager = {
  _KEY: 'stg_upgrades',
  _VERSION: 1,

  _checksum: function (data) {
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

  /**
   * 从 localStorage 加载升级数据。
   * @returns {Object} { starCoins: number, upgrades: { attackPower: level, ... } }
   */
  load: function () {
    try {
      var raw = _safeStorage.getItem(this._KEY);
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
   * @param {Object} data — { starCoins, upgrades }
   */
  _save: function (data) {
    try {
      var jsonStr = JSON.stringify(data);
      var encoded = btoa(unescape(encodeURIComponent(jsonStr)));
      var checksum = this._checksum(data);
      var payload = JSON.stringify({ v: this._VERSION, d: encoded, c: checksum });
      _safeStorage.setItem(this._KEY, payload);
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
  addStarCoins: function (amount) {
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
  getUpgradeLevel: function (upgradeId) {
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
  purchaseUpgrade: function (upgradeId) {
    var cfg = window.GAME_CONFIG;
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
  getUpgradeCost: function (upgradeId) {
    var cfg = window.GAME_CONFIG;
    var upgradeDef = cfg && cfg.UPGRADES && cfg.UPGRADES[upgradeId];
    if (!upgradeDef) return -1;

    var currentLevel = this.getUpgradeLevel(upgradeId);
    if (currentLevel >= upgradeDef.maxLevel) return -1;

    return cfg.UPGRADES.costFormula(currentLevel);
  }
};

// ====================================================================
//  AchievementManager — 已解锁成就的持久化
// ====================================================================

var AchievementManager = {
  _KEY: 'stg_achievements',
  _VERSION: 1,

  _checksum: function (achievements) {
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
    try {
      var raw = _safeStorage.getItem(this._KEY);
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
  _save: function (achievements) {
    try {
      var jsonStr = JSON.stringify(achievements);
      var encoded = btoa(unescape(encodeURIComponent(jsonStr)));
      var checksum = this._checksum(achievements);
      var payload = JSON.stringify({ v: this._VERSION, d: encoded, c: checksum });
      _safeStorage.setItem(this._KEY, payload);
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
  unlock: function (id) {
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
   * 防止重复颁发。从 GAME_CONFIG.ACHIEVEMENTS 读取奖励配置。
   * @param {string} id — 成就标识符
   * @returns {boolean} 新颁发为 true,已解锁为 false
   */
  awardAchievement: function (id) {
    if (!id) return false;

    // 防止重复颁发
    if (this.isUnlocked(id)) return false;

    // 标记为已解锁
    this.unlock(id);

    // 查找成就定义以获取名称与奖励
    var cfg = window.GAME_CONFIG;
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

    // 显示 toast 通知
    if (window.ui) {
      window.ui.showToast('🏆 成就解锁: ' + icon + ' ' + name + ' (+' + coinReward + '⭐)', 3500, '#ffdd44');
    }

    // 通过 UpgradeManager 发放星币
    if (window.UpgradeManager && typeof window.UpgradeManager.addStarCoins === 'function') {
      window.UpgradeManager.addStarCoins(coinReward);
    }

    return true;
  },

  /**
   * 根据对局数据检查并颁发所有成就。
   * 在一局游戏结束后调用。遍历 ACHIEVEMENTS 配置并评估条件。
   * @param {Object} stats — { kills, bossKills, surviveTime, score, level, maxCombo, ... }
   * @returns {number} 新颁发的成就数量
   */
  checkAndAward: function (stats) {
    if (!stats) return 0;
    var cfg = window.GAME_CONFIG;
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
  isUnlocked: function (id) {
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
    _safeStorage.removeItem(this._KEY);
  }
};

// ====================================================================
//  StatsManager — 生涯统计持久化
// ====================================================================

var StatsManager = {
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

  _checksum: function (stats) {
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
    try {
      var raw = _safeStorage.getItem(this._KEY);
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
  _save: function (stats) {
    try {
      var jsonStr = JSON.stringify(stats);
      var encoded = btoa(unescape(encodeURIComponent(jsonStr)));
      var checksum = this._checksum(stats);
      var payload = JSON.stringify({ v: this._VERSION, d: encoded, c: checksum });
      _safeStorage.setItem(this._KEY, payload);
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
  recordGame: function (data) {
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
  get: function (key) {
    var stats = this.load();
    return stats[key] || 0;
  },

  /**
   * 重置所有统计数据。
   */
  reset: function () {
    _safeStorage.removeItem(this._KEY);
  }
};

// ====================================================================
//  UnlockManager — 流派与角色解锁状态
// ====================================================================

var UnlockManager = {
  _KEY: 'stg_unlocks',
  _VERSION: 1,

  _checksum: function (data) {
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
    try {
      var raw = _safeStorage.getItem(this._KEY);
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
  _save: function (data) {
    try {
      var jsonStr = JSON.stringify(data);
      var encoded = btoa(unescape(encodeURIComponent(jsonStr)));
      var checksum = this._checksum(data);
      var payload = JSON.stringify({ v: this._VERSION, d: encoded, c: checksum });
      _safeStorage.setItem(this._KEY, payload);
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
  unlockFaction: function (factionId) {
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
  isFactionUnlocked: function (factionId) {
    return true; // 所有流派默认解锁
  },

  /**
   * 解锁一个角色。
   * @param {string} characterId
   * @returns {boolean} 首次解锁为 true
   */
  unlockCharacter: function (characterId) {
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
  isCharacterUnlocked: function (characterId) {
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
    _safeStorage.removeItem(this._KEY);
  }
};

// ====================================================================
//  SettingsManager — 游戏设置持久化
// ====================================================================

var SettingsManager = {
  _KEY: 'stg_settings',
  _VERSION: 1,

  _DEFAULTS: {
    masterVolume: 1.0,
    musicVolume: 0.7,
    sfxVolume: 1.0,
    effectsQuality: 'high', // 'low', 'medium', 'high'
    screenShake: true
  },

  _checksum: function (settings) {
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
    try {
      var raw = _safeStorage.getItem(this._KEY);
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
  _save: function (settings) {
    try {
      var jsonStr = JSON.stringify(settings);
      var encoded = btoa(unescape(encodeURIComponent(jsonStr)));
      var checksum = this._checksum(settings);
      var payload = JSON.stringify({ v: this._VERSION, d: encoded, c: checksum });
      _safeStorage.setItem(this._KEY, payload);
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
  update: function (partial) {
    var settings = Object.assign(this.load(), partial);
    return this._save(settings);
  },

  /**
   * 获取单个设置值。
   * @param {string} key
   * @returns {*}
   */
  get: function (key) {
    return this.load()[key];
  },

  /**
   * 将所有设置重置为默认值。
   */
  reset: function () {
    _safeStorage.removeItem(this._KEY);
  }
};

// ====================================================================
//  WeaponLoadoutManager — 局间武器配置持久化
// ====================================================================

var WeaponLoadoutManager = {
  _KEY: 'stg_weapon_loadout',
  _MAX_SLOTS: 6,

  /**
   * 加载已保存的武器配置。
   * @returns {Array<string>} 武器 ID 数组(最多 6 个)
   */
  load: function () {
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
    _safeStorage.removeItem(this._KEY);
  }
};

// ====================================================================
//  导出到 window
// ====================================================================

window.StorageManager = StorageManager;
window.LeaderboardManager = LeaderboardManager;
window.UpgradeManager = UpgradeManager;
window.AchievementManager = AchievementManager;
window.StatsManager = StatsManager;
window.UnlockManager = UnlockManager;
window.SettingsManager = SettingsManager;
window.WeaponLoadoutManager = WeaponLoadoutManager;
