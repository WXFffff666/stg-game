/**
 * 武器、技能与流派被动的统一升级轨道。
 * 重复选择会提升等级;达到 3/5/8 里程碑时解锁加成。
 */
var UPGRADE_MILESTONES = [3, 5, 8];

var UpgradeTrack = {
  _tracks: null,

  reset() {
    this._tracks = {
      weapons: new Map(),
      skills: new Map(),
      factions: new Map(),
    };
  },

  getLevel(type, id) {
    if (!this._tracks) this.reset();
    var map = this._tracks[type];
    return map ? (map.get(id) || 0) : 0;
  },

  increment(type, id) {
    if (!this._tracks) this.reset();
    var map = this._tracks[type];
    if (!map) return 0;
    var lvl = (map.get(id) || 0) + 1;
    map.set(id, lvl);
    this._checkMilestone(type, id, lvl);
    return lvl;
  },

  _checkMilestone(type, id, level) {
    if (UPGRADE_MILESTONES.indexOf(level) < 0) return;
    var ui = window.ui;
    var label = type === 'weapons' ? '武器' : (type === 'skills' ? '技能' : '流派');
    var name = id;
    if (type === 'weapons' && GAME_CONFIG.WEAPONS[id]) name = GAME_CONFIG.WEAPONS[id].name;
    if (type === 'skills' && GAME_CONFIG.SKILLS) {
      for (var i = 0; i < GAME_CONFIG.SKILLS.length; i++) {
        if (GAME_CONFIG.SKILLS[i].id === id) { name = GAME_CONFIG.SKILLS[i].name; break; }
      }
    }

    // 里程碑真实加成(仅武器): 读取 WEAPON_UPGRADE.milestoneBonuses,
    // 将本次解锁的加成写入武器槽状态,开火时由 WeaponManager 消费。
    if (type === 'weapons') {
      this._applyWeaponMilestone(id, level);
    }

    if (ui && ui.showToast) {
      var bonusText = this._milestoneBonusText(type, id, level);
      var msg = '⭐ ' + label + ' [' + name + '] 达到 Lv.' + level + ' 里程碑';
      if (bonusText) msg += ':' + bonusText;
      msg += '！';
      ui.showToast(msg, 2500, '#ffdd00');
    }
    if (window.eventBus) {
      window.eventBus.emit('upgradeMilestone', { type: type, id: id, level: level });
    }
  },

  /**
   * 将武器里程碑加成写入武器槽状态。
   * 加成由 WEAPON_UPGRADE.milestoneBonuses 配置驱动:
   *   Lv3 弹数+1 / Lv5 特殊属性×1.5 / Lv8 终极清屏。
   * 数值消费在 weapons.js 开火与 skills.js 乘数计算中完成。
   */
  _applyWeaponMilestone(id, level) {
    var bonusCfg = (GAME_CONFIG.WEAPON_UPGRADE && GAME_CONFIG.WEAPON_UPGRADE.milestoneBonuses) || null;
    var bonus = bonusCfg ? bonusCfg[level] : null;
    if (!bonus || !bonus.type) return;

    var wm = window.weaponManager;
    if (!wm || !wm.weaponSlots) return;
    for (var i = 0; i < wm.weaponSlots.length; i++) {
      var slot = wm.weaponSlots[i];
      if (!slot || slot.weaponId !== id) continue;
      slot.milestoneBonuses = slot.milestoneBonuses || {};
      slot.milestoneBonuses[bonus.type] = bonus.value;
      return;
    }
  },

  /**
   * 里程碑的中文加成描述(配置驱动,从 bonus 的 type/value 生成)。
   * 仅武器有数值加成;技能/流派里程碑保持原提示。
   */
  _milestoneBonusText(type, id, level) {
    if (type !== 'weapons') return '';
    var bonusCfg = (GAME_CONFIG.WEAPON_UPGRADE && GAME_CONFIG.WEAPON_UPGRADE.milestoneBonuses) || null;
    var bonus = bonusCfg ? bonusCfg[level] : null;
    if (!bonus || !bonus.type) return '';
    if (bonus.type === 'bulletCount') return '弹数+' + bonus.value;
    if (bonus.type === 'specialMult') return '特殊属性×' + bonus.value;
    if (bonus.type === 'ultimate') return '解锁终极清屏';
    return '';
  },

  isFusionReady(weaponId) {
    var req = GAME_CONFIG.FUSION_RECIPES ? GAME_CONFIG.FUSION_RECIPES.requiredLevel : 5;
    return this.getLevel('weapons', weaponId) >= req;
  },

  getFusionReadyPairs() {
    if (!this._tracks) return [];
    var recipes = (GAME_CONFIG.FUSION_RECIPES && GAME_CONFIG.FUSION_RECIPES.weapons) || [];
    var cores = window._fusionCores || 0;
    if (cores < 1) return [];
    var ready = [];
    var req = GAME_CONFIG.FUSION_RECIPES.requiredLevel || 5;
    for (var i = 0; i < recipes.length; i++) {
      var r = recipes[i];
      var la = this.getLevel('weapons', r.ingredientA);
      var lb = this.getLevel('weapons', r.ingredientB);
      if (la >= req && lb >= req) ready.push(r);
    }
    return ready;
  },
};

window.UpgradeTrack = UpgradeTrack;
UpgradeTrack.reset();
