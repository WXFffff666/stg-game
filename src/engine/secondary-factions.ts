/**
 * 附加流派系统（本局可叠加最多 3 个副流派）。
 *
 * TS 化说明（v3.1.26）：原先在 src/legacy/secondary-factions.js（341 行）。
 *
 * 迁移方式：**程序化转换，不手写**（见 tools/migrate-secondary-factions.mjs）。
 * 含模块常量（数量上限 / 被动衰减 / 解锁代价与阈值）+ 9 个工具函数 +
 * 1 个构造器 SecondaryFactionSystem，逻辑一行未改。
 *
 * 设计要点（原实现如此，迁移不改）：
 *   · 副流派被动按 PASSIVE_SCALE(0.5) 衰减 —— 只获得一半数值
 *   · 解锁有**双路径**：金币（20000/40000/80000）或 Boss 击杀数（3/6/9）
 *   · 乘数型字段（attack/attackSpeed/critMult/bulletSize/spreadMult）
 *     要转成 multiply 增量 ((v-1)*scale)，不能直接当 add
 *
 * 运行时依赖（config / game / factionSystem / 金币访问器 / 选中的主流派）
 * 全部收敛到 __deps()。
 */

/**
 * 运行时依赖的单一取用点。
 *
 * 这些是 legacy 注入的全局（window.*），TS 的 Window 类型里没有它们。
 * 包一层既满足类型检查，也把"全局耦合"集中到可搜索、可替换的点。
 *
 * 注意金币访问器有多个别名（addInRunGold / _addInRunGold），
 * 它们在 main.js 里是闭包内函数，需要被显式暴露到 window —— 这里按
 * 优先级取第一个可用的，取不到时下游会走"金币路径失败、Boss 路径不受影响"。
 */
function __deps(): {
  config: any;
  game: any;
  factionSystem: any;
  selectedFaction: any;
  playerEntity: any;
  getInRunGold: any;
  addInRunGold: any;
  spendInRunGold: any;
} {
  const w = window as unknown as Record<string, any>;
  return {
    config: w.GAME_CONFIG,
    game: w.game,
    factionSystem: w.FACTION_SYSTEM,
    selectedFaction: w._selectedFaction,
    playerEntity: w.playerEntity,
    getInRunGold: w._getInRunGold,
    addInRunGold: w.addInRunGold || w._addInRunGold,
    spendInRunGold: w._spendInRunGold,
  };
}

// ==========================================================================
  // 模块常量（可调，中文注释）
  // ==========================================================================
  // 附加流派数量上限（本局最多可附加 MAX_SECONDARY_FACTIONS 个流派）
  var MAX_SECONDARY_FACTIONS = 3;
  // 附加流派被动效果衰减系数（×0.5：只获得附加流派一半的被动数值）
  var PASSIVE_SCALE = 0.5;
  // 解锁金币代价（双路径 A）— 下标 0/1/2 对应第 2/3/4 个附加流派
  var UNLOCK_GOLD_COSTS = [20000, 40000, 80000];
  // Boss 击杀阈值（双路径 B）— 下标 0/1/2 对应第 2/3/4 个附加流派
  var UNLOCK_BOSS_THRESHOLDS = [3, 6, 9];
  // 玩家基础速度（speed 字段按比例衰减用，与 BALANCE.PLAYER_BASE_SPEED 对齐）
  var PLAYER_BASE_SPEED = 280;

  // baseStats 中围绕 1.0 的「乘数型」字段 → 转 multiply 增量（(v-1)*scale）
  var MULTIPLIER_STATS: Record<string, any> = {
    attack: true,
    attackSpeed: true,
    critMult: true,
    bulletSize: true,
    spreadMult: true,
  };

  var _instance = null;

  // ==========================================================================
  // 工具函数
  // ==========================================================================
  function _has(obj: any, key: any) {
    return obj && Object.prototype.hasOwnProperty.call(obj, key);
  }

  function _isNumber(v: any) {
    return typeof v === 'number' && isFinite(v);
  }

  /** 读取当前玩家引用（game.player 为主，(__deps().playerEntity) 兼容）。 */
  function _getPlayer() {
    if ((__deps().game) && (__deps().game).player) return (__deps().game).player;
    if ((__deps().playerEntity)) return (__deps().playerEntity);
    return null;
  }

  /** 读取主流派 id：player.factionId → game._factionId → (__deps().selectedFaction)。 */
  function _readMainFactionId() {
    var p = _getPlayer();
    if (p && p.factionId) return p.factionId;
    if ((__deps().game) && (__deps().game)._factionId) return (__deps().game)._factionId;
    if ((__deps().selectedFaction)) return (__deps().selectedFaction);
    return null;
  }

  /** 读取本局金币（main.js 暴露的只读访问器，不存在时返回 0）。 */
  function _getGold() {
    return (typeof (__deps().getInRunGold) === 'function') ? (__deps().getInRunGold)() : 0;
  }

  /**
   * 扣款：依次尝试已知扣款通道。main.js 的 addInRunGold 为闭包内函数，
   * 并行 worker 需将其暴露为 (__deps().addInRunGold)（或等价函数）。
   * 均不存在时返回 false（金币路径解锁失败，Boss 路径不受影响）。
   */
  function _spendGold(n: any) {
    var amount = Math.floor(n);
    if (typeof (__deps().addInRunGold) === 'function') {
      (__deps().addInRunGold)(-amount);
      return true;
    }
    if (typeof (__deps().addInRunGold) === 'function') {
      (__deps().addInRunGold)(-amount);
      return true;
    }
    if (typeof (__deps().spendInRunGold) === 'function') {
      (__deps().spendInRunGold)(amount);
      return true;
    }
    console.warn('[SecondaryFactionSystem] 无可用金币扣款通道（(__deps().addInRunGold) 未接线），金币路径解锁失败');
    return false;
  }

  /** 读取本局 Boss 击杀数：钩子计数优先，兼容自读 (__deps().game)._bossKills。 */
  function _getBossKills(sys: any) {
    var fromGame = ((__deps().game) && (__deps().game)._bossKills) || 0;
    return Math.max(sys.bossKillsTracked, fromGame);
  }

  /**
   * 获取流派的核心被动 effects 数组。
   * 优先级：(__deps().factionSystem)[fid].corePassive.effects（skills.js 数据，
   * 并行 worker 暴露后可用）→ (__deps().config).FACTIONS[fid].corePassive.effects。
   * 均不可得返回 null（仅应用 baseStats 衰减）。
   */
  function _getCorePassiveEffects(fid: any) {
    try {
      if ((__deps().factionSystem) && (__deps().factionSystem)[fid] &&
          (__deps().factionSystem)[fid].corePassive &&
          Array.isArray((__deps().factionSystem)[fid].corePassive.effects)) {
        return (__deps().factionSystem)[fid].corePassive.effects;
      }
      var fCfg = (__deps().config) && (__deps().config).FACTIONS &&
        (__deps().config).FACTIONS[fid];
      if (fCfg && fCfg.corePassive && Array.isArray(fCfg.corePassive.effects)) {
        return fCfg.corePassive.effects;
      }
    } catch (e) { /* 数据读取异常视为无核心被动 */ }
    return null;
  }

  /**
   * 将附加流派的 baseStats + corePassive 转换为衰减后的 stat mods。
   * 转换规则（文档化）：
   *   - 乘数型字段（attack/attackSpeed/critMult 等围绕 1.0）→ multiply 增量 (v-1)*scale
   *   - speed（绝对像素值）→ 按比例 multiply（避免叠加 150+ 速度失衡）
   *   - 其余数值字段 → add 增量 v*scale
   *   - 零值/非数值字段跳过（如 bulletCount: 0、minionCount: 0）
   * @param {string} fid 附加流派 id
   * @returns {Array} mods 数组 [{ stat, op, value }]，可直接交给 player.applyStatModifiers
   */
  function _buildFactionMods(fid: any) {
    var mods: any[] = [];
    var fCfg = (__deps().config) && (__deps().config).FACTIONS &&
      (__deps().config).FACTIONS[fid];
    if (!fCfg || !fCfg.baseStats) return mods;

    var base = fCfg.baseStats;
    for (var stat in base) {
      if (!_has(base, stat)) continue;
      var v = base[stat];
      if (!_isNumber(v) || v <= 0) continue; // 零值/非数值字段跳过

      if (MULTIPLIER_STATS[stat]) {
        // 乘数型：围绕 1.0，取偏离量 × 衰减
        mods.push({ stat: stat, op: 'multiply', value: (v - 1) * PASSIVE_SCALE });
      } else if (stat === 'speed') {
        // 速度：按相对基础速度的比例 × 衰减（避免绝对值叠加失衡）
        var ratio = v / PLAYER_BASE_SPEED - 1;
        if (ratio !== 0) {
          mods.push({ stat: 'speed', op: 'multiply', value: ratio * PASSIVE_SCALE });
        }
      } else {
        // 其余（hp/critRate/reflectDamage/drones 等）→ 绝对增量 × 衰减
        mods.push({ stat: stat, op: 'add', value: v * PASSIVE_SCALE });
      }
    }

    // 核心被动 effects 同样 × 衰减（op 保持原样，value 缩放）
    var passiveEffects = _getCorePassiveEffects(fid);
    if (passiveEffects) {
      for (var i = 0; i < passiveEffects.length; i++) {
        var e = passiveEffects[i];
        if (!e || !e.stat || !_isNumber(e.value) || e.value === 0) continue;
        mods.push({
          stat: e.stat,
          op: (e.op === 'multiply' || e.op === 'set') ? e.op : 'add',
          value: e.value * PASSIVE_SCALE,
        });
      }
    }
    return mods;
  }

  // ==========================================================================
  // SecondaryFactionSystem
  // ==========================================================================
  const SecondaryFactionSystem: any = function (this: any) {
    /** 本机主流派 id（对局开始后自动同步，未开始为 null）。 */
    this.mainFactionId = null;
    /** 已附加流派 id 数组（长度 ≤ MAX_SECONDARY_FACTIONS）。 */
    this.secondaryFactions = [];
    /** 本局 Boss 击杀数（notifyBossKilled 钩子累计；兼容自读 game._bossKills）。 */
    this.bossKillsTracked = 0;
    /** 已应用效果的流派集合（按 player 引用隔离，避免重复叠加）。 */
    this._applied = [];
    /** 效果已应用到的 player 引用。 */
    this._playerRef = null;
  }

  /** 同步主流派 id（对局开始后调用；每次读取时自动刷新）。 */
  SecondaryFactionSystem.prototype.refresh = function () {
    this.mainFactionId = _readMainFactionId();
    return this.mainFactionId;
  };

  /** 当前可附加的槽位索引（0-based：第 2 个附加流派 → 0）。已满返回 -1。 */
  SecondaryFactionSystem.prototype._nextSlot = function () {
    if (this.secondaryFactions.length >= MAX_SECONDARY_FACTIONS) return -1;
    return this.secondaryFactions.length;
  };

  /** 流派是否可附加（合法且非主流派且未附加）。 */
  SecondaryFactionSystem.prototype._canAddFaction = function (factionId: any) {
    if (!factionId) return false;
    if (!(__deps().config) || !(__deps().config).FACTIONS ||
        !(__deps().config).FACTIONS[factionId]) return false;
    if (this.mainFactionId && factionId === this.mainFactionId) return false;
    return this.secondaryFactions.indexOf(factionId) === -1;
  };

  /**
   * 查询某流派的解锁状态（含进度）。
   * @param {string} factionId
   * @returns {{ affordable: boolean, goldNeeded: number, bossNeeded: number,
   *            goldProgress: number, bossProgress: number }}
   *   - affordable：任一路径达成即可
   *   - goldNeeded/bossNeeded：本槽位所需代价（已达上限时返回 0/0 表示不可解锁）
   *   - goldProgress/bossProgress：0~1 进度（用于 UI 进度条）
   */
  SecondaryFactionSystem.prototype.canUnlock = function (factionId: any) {
    var slot = this._nextSlot();
    var invalid = slot < 0 || !this._canAddFaction(factionId);
    var goldNeeded = invalid ? 0 : UNLOCK_GOLD_COSTS[slot];
    var bossNeeded = invalid ? 0 : UNLOCK_BOSS_THRESHOLDS[slot];

    if (invalid) {
      return {
        affordable: false,
        goldNeeded: goldNeeded,
        bossNeeded: bossNeeded,
        goldProgress: 1,
        bossProgress: 1,
      };
    }

    var gold = _getGold();
    var boss = _getBossKills(this);
    var goldOk = gold >= goldNeeded;
    var bossOk = boss >= bossNeeded;

    return {
      affordable: goldOk || bossOk,
      goldNeeded: goldNeeded,
      bossNeeded: bossNeeded,
      goldProgress: Math.min(1, gold / goldNeeded),
      bossProgress: Math.min(1, boss / bossNeeded),
    };
  };

  /**
   * 解锁并附加流派（双路径二选一：金币足够 或 Boss 击杀达标即免费）。
   * @param {string} factionId
   * @returns {boolean} 解锁成功返回 true
   */
  SecondaryFactionSystem.prototype.unlock = function (factionId: any) {
    this.refresh();
    var slot = this._nextSlot();
    if (slot < 0 || !this._canAddFaction(factionId)) return false;

    var goldNeeded = UNLOCK_GOLD_COSTS[slot];
    var bossNeeded = UNLOCK_BOSS_THRESHOLDS[slot];
    var gold = _getGold();
    var boss = _getBossKills(this);

    // 路径 B：Boss 击杀达标 → 免费解锁
    var paid = false;
    if (boss >= bossNeeded) {
      paid = true;
    } else if (gold >= goldNeeded) {
      // 路径 A：金币足够 → 扣款
      paid = _spendGold(goldNeeded);
    }

    if (!paid) return false;

    this.secondaryFactions.push(factionId);
    var player = _getPlayer();
    if (player) {
      this.applyEffects(player);
    }
    return true;
  };

  /**
   * 对每个已附加流派应用衰减后的被动效果（叠加，不覆盖主流派）。
   * 幂等：同一 player 上每个流派只应用一次（_applied + _playerRef 追踪）。
   * @param {object} player - 玩家实体（需有 applyStatModifiers 方法）
   */
  SecondaryFactionSystem.prototype.applyEffects = function (player: any) {
    if (!player || typeof player.applyStatModifiers !== 'function') return;

    // player 引用变化（新对局）→ 重置应用追踪
    if (this._playerRef !== player) {
      this._playerRef = player;
      this._applied = [];
    }

    for (var i = 0; i < this.secondaryFactions.length; i++) {
      var fid = this.secondaryFactions[i];
      if (this._applied.indexOf(fid) !== -1) continue;
      var mods = _buildFactionMods(fid);
      if (mods.length > 0) {
        player.applyStatModifiers(mods);
      }
      this._applied.push(fid);
    }
  };

  /**
   * Boss 击杀钩子：由并行 worker 在 main.js 的 bossKillsThisRun++ 处调用。
   * 若 main.js 侧无法接线，也可将计数写入 (__deps().game)._bossKills（自读兼容）。
   */
  SecondaryFactionSystem.prototype.notifyBossKilled = function () {
    this.bossKillsTracked++;
  };

  /** 对局重置：清空附加流派 / Boss 计数 / 应用追踪（主流派下一局自动重读）。 */
  SecondaryFactionSystem.prototype.reset = function () {
    this.mainFactionId = null;
    this.secondaryFactions = [];
    this.bossKillsTracked = 0;
    this._applied = [];
    this._playerRef = null;
  };

  /** 供调试/UI 使用的当前状态快照。 */
  SecondaryFactionSystem.prototype.getState = function () {
    return {
      mainFactionId: this.mainFactionId,
      secondaryFactions: this.secondaryFactions.slice(),
      maxSecondary: MAX_SECONDARY_FACTIONS,
      bossKills: _getBossKills(this),
      gold: _getGold(),
    };
  };

  // ==========================================================================
  // 挂载单例（并行 worker 通过 ((window as any).SecondaryFactionSystem) 访问）
  // ==========================================================================
  _instance = new SecondaryFactionSystem();

/**
 * 附加流派系统单例。
 *
 * 命名说明：内部构造器保留原名 SecondaryFactionSystem（它用 prototype 挂方法，
 * 改名要连带改三处，容易互相踩），**导出的单例**用 SecondaryFactionSystemInstance
 * 避开同名冲突。对外仍通过 window.SecondaryFactionSystem 访问（globals.ts 挂载），
 * legacy 调用方无感。
 *
 * 原实现在 IIFE 末尾做 `window.SecondaryFactionSystem = _instance`，
 * 迁移后改为模块级导出 —— 因为 `export` 只能出现在模块顶层。
 */
export const SecondaryFactionSystemInstance = _instance;
