/**
 * STG 游戏图鉴进度管理器
 * 跟踪敌人、武器、流派与首领的首次发现记录。
 * 每次发现都会触发一条 toast 通知,并持久化到 localStorage。
 *
 * 全局对象: window.CodexProgressManager
 */
class CodexProgressManager {
  static STORAGE_KEY = 'stg_codex_discoveries';

  /**
   * @returns {object} - 返回结构: { category: { id: { id, name, discoveredAt } } }
   */
  static getDiscoveries() {
    try {
      return JSON.parse(localStorage.getItem(this.STORAGE_KEY)) || {};
    } catch (e) {
      return {};
    }
  }

  static saveDiscoveries(data) {
    try {
      localStorage.setItem(this.STORAGE_KEY, JSON.stringify(data));
    } catch (e) { /* localStorage 不可用 */ }
  }

  /**
   * 检查某个条目是否已被发现。
   * @param {string} category - 分类:'enemies' | 'weapons' | 'factions' | 'bosses'
   * @param {string} id - 条目标识符
   * @returns {boolean}
   */
  static isDiscovered(category, id) {
    const discoveries = this.getDiscoveries();
    return !!(discoveries[category] && discoveries[category][id]);
  }

  /**
   * 将条目标记为已发现。若为首次发现则返回 true。
   */
  static discover(category, id, name) {
    const discoveries = this.getDiscoveries();
    if (!discoveries[category]) discoveries[category] = {};
    if (discoveries[category][id]) return false; // 已发现过
    discoveries[category][id] = { id, name, discoveredAt: Date.now() };
    this.saveDiscoveries(discoveries);
    return true;
  }

  /**
   * 发现敌人类型——在首次遭遇时调用。
   * @param {string} enemyType - 来自 config 的 enemy.type
   * @param {string} enemyName - 来自 config 的显示名称
   */
  static discoverEnemy(enemyType, enemyName) {
    if (this.discover('enemies', enemyType, enemyName || enemyType)) {
      if (window.ui) {
        window.ui.showToast('📖 图鉴解锁: ' + (enemyName || enemyType), 3000);
      }
    }
  }

  /**
   * 发现武器——在首次使用/获得时调用。
   * @param {string} weaponId - 来自 GAME_CONFIG.WEAPONS 的武器 ID
   */
  static discoverWeapon(weaponId) {
    const cfg = window.GAME_CONFIG;
    let name = weaponId;
    if (cfg && cfg.WEAPONS && cfg.WEAPONS[weaponId]) {
      name = cfg.WEAPONS[weaponId].name || weaponId;
    }
    if (this.discover('weapons', weaponId, name)) {
      if (window.ui) {
        window.ui.showToast('📖 图鉴解锁: ' + name, 3000);
      }
    }
  }

  /**
   * 发现流派——在游戏开始时调用。
   * @param {string} factionId - 来自 GAME_CONFIG.FACTIONS 的流派 ID
   */
  static discoverFaction(factionId) {
    const cfg = window.GAME_CONFIG;
    let name = factionId;
    if (cfg && cfg.FACTIONS && cfg.FACTIONS[factionId]) {
      name = cfg.FACTIONS[factionId].name || factionId;
    }
    if (this.discover('factions', factionId, name)) {
      if (window.ui) {
        window.ui.showToast('📖 图鉴解锁: ' + name, 3000);
      }
    }
  }

  /**
   * 发现首领——在击败首领时调用。
   * @param {string} bossId - 首领标识符
   * @param {string} bossName - 显示名称
   */
  static discoverBoss(bossId, bossName) {
    if (this.discover('bosses', bossId, bossName || bossId)) {
      if (window.ui) {
        window.ui.showToast('📖 图鉴解锁: ' + (bossName || bossId), 3000);
      }
    }
  }

  static discoverSkill(skillId) {
    const cfg = window.GAME_CONFIG;
    let name = skillId;
    if (cfg && cfg.SKILLS) {
      for (var i = 0; i < cfg.SKILLS.length; i++) {
        if (cfg.SKILLS[i].id === skillId) { name = cfg.SKILLS[i].name || skillId; break; }
      }
    }
    if (this.discover('skills', skillId, name)) {
      if (window.ui) window.ui.showToast('📖 图鉴解锁: ' + name, 3000);
    }
  }
}

window.CodexProgressManager = CodexProgressManager;
