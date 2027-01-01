/**
 * STG 游戏 UI 管理器
 * 处理所有基于 DOM 的 UI: HUD 更新、菜单、界面、覆盖层、toast。
 *
 * 全局对象: window.UIManager = 类, window.ui = 单例实例
 * 从 window.game 读取游戏状态,从 GAME_CONFIG 读取配置
 */

// 一次性(惰性)按 id 为技能配置预建索引。避免 O(skills) 线性扫描
// 当学习 60+ 个技能时,每次 HUD 更新对每个槽位都会如此。

// @config-shim —— 见 tools/add-config-shim.mjs
// GAME_CONFIG 已迁到 src/data/game-config.ts（ES 模块导出）。本模块在**求值期**
// 就要读它（顶层 IIFE），而 runtime.ts 的 window.GAME_CONFIG 注入因 ES 静态
// import 提升永远晚于本模块。这里从 window 取成模块级变量，让所有裸引用
// 指向同一个对象，与注入时机无关。
var GAME_CONFIG = (typeof window !== 'undefined' && window.GAME_CONFIG) || {};

var _skillCfgMap = null;
function _getSkillCfgMap() {
  if (_skillCfgMap) return _skillCfgMap;
  _skillCfgMap = new Map();
  var skills = (typeof window !== 'undefined' && window.GAME_CONFIG) ? window.GAME_CONFIG.SKILLS : null;
  if (skills) {
    for (var i = 0; i < skills.length; i++) {
      var s = skills[i];
      if (s && s.id != null) _skillCfgMap.set(s.id, s);
    }
  }
  return _skillCfgMap;
}

class UIManager {
  _getUiOverlay() {
    var el = document.getElementById('ui-overlay');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'ui-overlay';
    el.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:30;';
    var gc = document.getElementById('game-container');
    (gc || document.body).appendChild(el);
    return el;
  }

  constructor() {
    // 缓存频繁访问的 DOM 元素
    const gid = (id) => document.getElementById(id);

    // HUD
    this.elHud = gid('hud');
    this.elHpFill = gid('hp-fill');
    this.elHpText = gid('hp-text');
    this.elScoreText = gid('score-text');
    this.elLevelText = gid('level-text');
    this.elXpFill = gid('xp-fill');
    this.elKillsText = gid('kills-text');
    this.elTimeText = gid('time-text');
    this.elComboText = gid('combo-text');
    this.elGoldText = gid('gold-text');
    this.elWeaponGrid = gid('weapon-grid');
    this.elWeaponPassiveRow = gid('weapon-passive-row');

    // HUD - 波次显示
    this.elWaveDisplay = gid('wave-display');
    this.elWaveProgress = gid('wave-progress');
    this.elWaveProgressFill = gid('wave-progress-fill');
    this.elGameTimerHud = gid('game-timer-hud');
    this._waveFadeTimer = null;
    this._lastWaveNumber = 0;

    // HUD - Boss 血条
    this.elBossBar = gid('boss-bar');
    this.elBossName = gid('boss-name');
    this.elBossHpFill = gid('boss-hp-fill');
    this.elBossHpPct = gid('boss-hp-pct');

    // HUD - 技能栏
    this.elSkillBar = gid('skill-bar');
    this.elActiveSkillRow = gid('active-skill-row');
    this.elPassiveSkillRow = gid('passive-skill-row');

    // HUD - 武器栏
    this.elWeaponBar = gid('weapon-bar');

    // HUD - 增益栏
    this.elBuffBar = gid('buff-bar');

    // HUD - 一次性道具栏 (3 格, 由 window.ActiveItemManager 驱动)
    this.elItemBar = gid('hud-item-bar');

    // 低 HP 警告
    this.elLowHpWarning = gid('low-hp-warning');
    this._lowHpActive = false;
    this._lowHpCritical = false;

    // Toast / 暂停
    this.elToast = gid('toast');
    this.elPauseOverlay = gid('pause-overlay');

    // T39: 性能监控面板(默认隐藏;设置开启或 F2 切换,数据由 main.js 每帧收集)
    this.elPerfPanel = gid('perf-panel');

    // 菜单按钮
    this.elBtnStart = gid('btn-start');
    this.elBtnLeaderboard = gid('btn-leaderboard');
    this.elBtnHowto = gid('btn-howto');
    this.elBtnBackMenu = gid('btn-back-menu');

    // 星币获得显示(复用于金币)
    this.elStarCoinEarned = gid('star-coin-earned');

    // 元商店
    this.elMetaShopScreen = gid('meta-shop-screen');
    this.elMetaShopCoins = gid('meta-shop-coins');
    this.elMetaShopItems = gid('meta-shop-items');
    this._metaShopCategory = 'consumable';
    this._buffBarDirty = true;
    this._buffBarCache = '';

    // 界面
    this.elMenuScreen = gid('menu-screen');
    this.elCharSelectScreen = gid('char-select-screen');
    this.elCharSelect = gid('char-select');
    this.elLevelUp = gid('level-up');
    this.elSkillChoices = gid('skill-choices');
    this.elGameOver = gid('game-over');
    this.elFinalScore = gid('final-score');
    this.elSettlementStats = gid('settlement-stats');
    this.elBtnRestart = gid('btn-restart');
    this.elBtnMenu = gid('btn-menu');
    this.elBtnShare = gid('btn-share');
    this.elLeaderboard = gid('leaderboard');
    this.elLbList = gid('lb-list');
    this.elBtnBackFromLb = gid('btn-back-from-lb');
    this.elHowtoScreen = gid('howto-screen');
    this.elBtnBackFromHowto = gid('btn-back-from-howto');

    // 融合通知
    this.elFusionNotification = gid('fusion-notification');
    this.elFusionDesc = gid('fusion-notification-desc');

    // 融合通知 click handler — show fusion confirm overlay
    if (this.elFusionNotification) {
      this.elFusionNotification.addEventListener('click', () => {
        this._onFusionNotificationClick();
      });
    }

    // Toast 计时器引用
    this._toastTimer = null;

    // 连击淡出计时器
    this._comboFadeTimer = null;

    // 融合通知 timer
    this._fusionNotificationTimer = null;

    this.elStatusPanel = gid('status-panel');
    this.elStatusContent = gid('status-panel-content');

    // 回调(由 main.js 设置)
    this.onStartGame = null;       // (factionId) => {}
    this.onSkillSelected = null;   // (skillId) => {}
    this.onRestart = null;         // () => {}
    this.onMenu = null;            // () => {}
    this.onPauseToggle = null;     // () => {}
    this.onFusionExecute = null;   // (fusionData) => {}

    // 初始化
    this._attachEvents();
  }

  // ====================================================================
  //  界面管理
  // ====================================================================

  showScreen(id) {
    this.hideAllScreens();
    const el = document.getElementById(id);
    if (el) el.style.display = 'flex';
  }

  hideAllScreens() {
    const screens = document.querySelectorAll('.menu-screen');
    for (let i = 0; i < screens.length; i++) {
      screens[i].style.display = 'none';
    }
    // 同时隐藏升级界面(它不是 .menu-screen)
    if (this.elLevelUp) this.elLevelUp.style.display = 'none';
  }

  showHUD() {
    if (this.elHud) this.elHud.style.display = 'flex';
    var toolbar = document.getElementById('hud-toolbar');
    if (toolbar) toolbar.style.display = 'flex';
    // HUD 通过 core.js 游戏循环更新(单一 RAF)
  }

  hideHUD() {
    if (this.elHud) this.elHud.style.display = 'none';
    var toolbar = document.getElementById('hud-toolbar');
    if (toolbar) toolbar.style.display = 'none';
    this.closeStatusPanel();
  }

  // ====================================================================
  //  事件接线(初始化时绑定一次)
  // ====================================================================

  _attachEvents() {
    // 菜单界面按钮
    if (this.elBtnStart) {
      this.elBtnStart.addEventListener('click', () => {
        this._showCharacterSelectScreen();
      });
    }

    if (this.elBtnLeaderboard) {
      this.elBtnLeaderboard.addEventListener('click', () => {
        this.showLeaderboard();
      });
    }

    if (this.elBtnHowto) {
      this.elBtnHowto.addEventListener('click', () => {
        this.showScreen('howto-screen');
      });
    }

    // 图鉴按钮
    const btnCodex = document.getElementById('btn-codex');
    if (btnCodex) {
      btnCodex.addEventListener('click', () => {
        this.showCodex();
      });
    }

    // 设置按钮
    const btnSettings = document.getElementById('btn-settings');
    if (btnSettings) {
      btnSettings.addEventListener('click', () => {
        this.showScreen('settings-screen');
      });
    }

    // 元商店 button (main menu)
    const btnMetaShop = document.getElementById('btn-meta-shop');
    if (btnMetaShop) {
      btnMetaShop.addEventListener('click', () => {
        this.showMetaShop();
      });
    }

    // 元商店 back button
    const btnBackFromShop = document.getElementById('btn-back-from-shop');
    if (btnBackFromShop) {
      btnBackFromShop.addEventListener('click', () => {
        this.showScreen('menu-screen');
      });
    }

    // 元商店 tabs (consumable / permanent)
    const metaShopTabs = document.querySelectorAll('.meta-shop-tab');
    for (var t = 0; t < metaShopTabs.length; t++) {
      (function(self, tab) {
        tab.addEventListener('click', function() {
          for (var j = 0; j < metaShopTabs.length; j++) metaShopTabs[j].classList.remove('active');
          tab.classList.add('active');
          self._metaShopCategory = tab.getAttribute('data-category');
          self._renderMetaShopItems(self._metaShopCategory);
        });
      })(this, metaShopTabs[t]);
    }

    // 返回按钮(多个可能共享相同 ID 约定)
    const backButtons = document.querySelectorAll('#btn-back-menu');
    for (let i = 0; i < backButtons.length; i++) {
      backButtons[i].addEventListener('click', () => {
        this.showScreen('menu-screen');
      });
    }

    if (this.elBtnBackFromLb) {
      this.elBtnBackFromLb.addEventListener('click', () => {
        this.showScreen('menu-screen');
      });
    }

    if (this.elBtnBackFromHowto) {
      this.elBtnBackFromHowto.addEventListener('click', () => {
        this.showScreen('menu-screen');
      });
    }

    // 图鉴返回按钮
    const btnBackFromCodex = document.getElementById('btn-back-from-codex');
    if (btnBackFromCodex) {
      btnBackFromCodex.addEventListener('click', () => {
        this.showScreen('menu-screen');
      });
    }

    // 设置返回按钮
    const btnBackFromSettings = document.getElementById('btn-back-from-settings');
    if (btnBackFromSettings) {
      btnBackFromSettings.addEventListener('click', () => {
        this.showScreen('menu-screen');
      });
    }

    // 角色选择返回按钮
    const btnBackFromChar = document.getElementById('btn-back-from-char');
    if (btnBackFromChar) {
      btnBackFromChar.addEventListener('click', () => {
        this.showScreen('menu-screen');
      });
    }

    // 图鉴标签页
    const codexTabs = document.querySelectorAll('.codex-tab');
    for (const tab of codexTabs) {
      tab.addEventListener('click', () => {
        // 从所有标签页移除 active
        for (const t of codexTabs) t.classList.remove('active');
        tab.classList.add('active');
        this._renderCodexContent(tab.dataset.tab);
      });
    }

    // T36: 暂停面板「流派附加」入口(渲染进 pause-sub-view, 复用返回按钮)
    const btnPauseFactions = document.getElementById('btn-pause-factions');
    if (btnPauseFactions) {
      btnPauseFactions.addEventListener('click', () => {
        this._showFactionAttachView();
      });
    }

    // 设置滑块
    const masterVol = document.getElementById('master-volume');
    const sfxVol = document.getElementById('sfx-volume');
    const musicVol = document.getElementById('music-volume');
    const screenShake = document.getElementById('screen-shake');

    if (masterVol) masterVol.addEventListener('input', () => {
      if (window.audio) window.audio.masterVolume = masterVol.value / 100;
      if (window.SettingsManager) SettingsManager.update({ masterVolume: masterVol.value / 100 });
    });
    if (sfxVol) sfxVol.addEventListener('input', () => {
      if (window.audio) window.audio.sfxVolume = sfxVol.value / 100;
      if (window.SettingsManager) SettingsManager.update({ sfxVolume: sfxVol.value / 100 });
    });
    if (musicVol) musicVol.addEventListener('input', () => {
      if (window.audio) window.audio.bgmVolume = musicVol.value / 100;
      if (window.SettingsManager) SettingsManager.update({ musicVolume: musicVol.value / 100 });
    });
    if (screenShake) screenShake.addEventListener('change', () => {
      if (window.game) window.game.screenShakeEnabled = screenShake.checked;
    });

    // 启动回填音量 slider(与 SettingsManager 持久化值一致)
    if (window.SettingsManager && typeof SettingsManager.load === 'function') {
      try {
        var savedSettings = SettingsManager.load();
        if (savedSettings) {
          if (masterVol) masterVol.value = Math.round(Math.max(0, Math.min(1, Number(savedSettings.masterVolume) || 0)) * 100);
          if (sfxVol) sfxVol.value = Math.round(Math.max(0, Math.min(1, Number(savedSettings.sfxVolume) || 0)) * 100);
          if (musicVol) musicVol.value = Math.round(Math.max(0, Math.min(1, Number(savedSettings.musicVolume) || 0)) * 100);
        }
      } catch (e) { /* 回填失败则保持 HTML 默认值 */ }
    }

    // 特效质量下拉
    const effectsQuality = document.getElementById('effects-quality');
    if (effectsQuality) {
      // 加载已保存的偏好
      try {
        var savedQuality = localStorage.getItem('stg_effects_quality');
        if (savedQuality) effectsQuality.value = savedQuality;
      } catch (e) {}
      effectsQuality.addEventListener('change', () => {
        var q = effectsQuality.value;
        try { localStorage.setItem('stg_effects_quality', q); } catch (e) {}
        if (window.game) window.game.effectsQuality = q;
        if (window.SettingsManager) SettingsManager.update({ effectsQuality: q });
        this.showToast('✨ 特效质量: ' + (q === 'low' ? '低' : q === 'high' ? '高' : '中'), 1500);
      });
      // 启动时同步到 game 引擎
      if (window.game) {
        window.game.effectsQuality = effectsQuality.value || 'medium';
      }
    }

    // 全屏开关(委托给 core.js 中的统一 window.toggleFullscreen)
    const fullscreenToggle = document.getElementById('fullscreen-toggle');
    if (fullscreenToggle) {
      fullscreenToggle.addEventListener('change', () => {
        if (typeof window.toggleFullscreen === 'function') {
          window.toggleFullscreen();
        }
      });
      // 注意: fullscreenchange 同步由 core.js init() 全局处理
    }

    // T39: 性能监控开关(默认关闭;持久化到 stg_settings.perfMonitor,开启后立即生效)
    const perfMonitorToggle = document.getElementById('perf-monitor-toggle');
    if (perfMonitorToggle) {
      try {
        if (window.SettingsManager && typeof SettingsManager.load === 'function') {
          var savedPerf = SettingsManager.load().perfMonitor;
          if (savedPerf === true) perfMonitorToggle.checked = true;
        }
      } catch (e) { /* 读取失败保持默认关闭 */ }
      perfMonitorToggle.addEventListener('change', () => {
        var on = perfMonitorToggle.checked;
        if (window.SettingsManager) SettingsManager.update({ perfMonitor: on });
        if (typeof window._setPerfPanelVisible === 'function') {
          window._setPerfPanelVisible(on);
        }
        this.showToast(on ? '📊 性能监控已开启 (F2 开关)' : '📊 性能监控已关闭', 1500);
      });
    }

    // 重置数据按钮
    const btnResetData = document.getElementById('btn-reset-data');
    if (btnResetData) {
      btnResetData.addEventListener('click', () => {
        this._showResetConfirm();
      });
    }

    // 游戏结束按钮
    if (this.elBtnRestart) {
      this.elBtnRestart.addEventListener('click', () => {
        if (this.onRestart) this.onRestart();
      });
    }

    if (this.elBtnMenu) {
      this.elBtnMenu.addEventListener('click', () => {
        if (this.onMenu) this.onMenu();
      });
    }

    // 键盘暂停
    //
    // 这条监听**不再自己切换暂停状态**。
    //
    // 历史上它调 `this.onPauseToggle()`，而 main.js 给 onPauseToggle 赋的值
    // 里又调了 game.togglePause() —— 同时 core.js 的 window keydown 也在
    // 处理 ESC/P。于是按一次 ESC 触发两次切换：暂停→立刻恢复，玩家看到的
    // 是"按了没反应"，探针看到的是 isPaused=false / pause-overlay=none。
    //
    // 现在暂停的唯一入口是 game._requestPauseToggle()（内部做同帧去重），
    // 这里只负责"在合适的前提下把请求转过去"，不再重复切换。
    document.addEventListener('keydown', (e) => {
      if (e.defaultPrevented || e.repeat || this._isModalPauseSuppressed() || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable) return;
      if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
        // 仅在对局中切换
        if (game && game.scene === GAME_CONFIG.SCENES.GAMEPLAY) {
          if (this.onPauseToggle) { e.preventDefault(); this.onPauseToggle(); }
        }
      }
    });

    // 委托技能选项的点击(动态内容)
    if (this.elSkillChoices) {
      this.elSkillChoices.addEventListener('click', (e) => {
        const card = e.target.closest('.skill-card');
        if (card && card.dataset.skillId) {
          if (this.onSkillSelected) {
            this.onSkillSelected(card.dataset.skillId);
          }
        }
      });
    }
  }

  // ====================================================================
  //  角色与流派选择
  // ====================================================================

  /**
   * Show character selection screen (角色选择).
   * 流程: 菜单 → 角色选择 → 流派选择 → 游戏
   */
  _showCharacterSelectScreen() {
    const container = document.getElementById('character-select');
    if (!container) return;
    container.innerHTML = '';

    const characters = GAME_CONFIG.CHARACTERS;
    const unlockedChars = this._getUnlockedCharacters();

    for (const key in characters) {
      const char = characters[key];
      const isUnlocked = unlockedChars.includes(key);

      const card = document.createElement('div');
      card.className = 'character-card' + (isUnlocked ? '' : ' locked');
      card.dataset.characterId = char.id;

      const icon = document.createElement('div');
      icon.className = 'char-icon';
      icon.textContent = char.icon || '◇';

      const name = document.createElement('div');
      name.className = 'char-name';
      name.style.color = char.color;
      name.textContent = char.name;

      const desc = document.createElement('div');
      desc.className = 'char-desc';
      desc.innerHTML = this._formatRichDesc(char.description);

      card.appendChild(icon);
      card.appendChild(name);
      card.appendChild(desc);

      // v3.2 战机专属特性徽章
      if (char.passiveTag) {
        const tag = document.createElement('div');
        tag.className = 'char-trait-badge';
        tag.style.borderColor = char.color || 'rgba(255,255,255,0.25)';
        tag.style.color = char.color || '#aaddff';
        tag.textContent = char.passiveTag;
        card.appendChild(tag);
      }

      if (!isUnlocked) {
        const unlockText = document.createElement('div');
        unlockText.className = 'char-unlock';
        unlockText.textContent = this._getUnlockCondition(key);
        card.appendChild(unlockText);
      } else {
        card.addEventListener('click', () => {
          this._selectedCharacter = key;
          this._showFactionSelectScreen();
        });
      }

      container.appendChild(card);
    }

    container.style.display = 'flex';
    this.showScreen('character-select-screen');
  }

  /**
   * 从 localStorage 获取已解锁角色。
   * 所有角色默认解锁。
   */
  _getUnlockedCharacters() {
    // 返回所有角色key
    var allChars = [];
    var characters = GAME_CONFIG.CHARACTERS;
    for (var key in characters) {
      allChars.push(key);
    }
    return allChars;
  }

  /**
   * 将已解锁角色保存到 localStorage。
   */
  _saveUnlockedCharacters(list) {
    try {
      localStorage.setItem('stg_unlocked_characters', JSON.stringify(list));
    } catch (e) {}
  }

  /**
   * 根据条件检查并解锁角色。
   * 所有角色已默认解锁，此方法保留兼容性但不再执行解锁逻辑。
   */
  checkCharacterUnlocks(totalKills, bossDefeated) {
    // 所有角色默认已解锁，无需检查
  }

  /**
   * 获取角色的解锁条件文本。
   */
  _getUnlockCondition(charId) {
    switch (charId) {
      case 'vanguard': return '默认解锁';
      case 'fortress': return '累计击杀500敌人解锁';
      case 'agile': return '击败首领解锁';
      default: return '未解锁';
    }
  }

  /**
   * Show faction selection screen (流派选择).
   * 角色被选中后调用。
   */
  _showFactionSelectScreen() {
    const container = this.elCharSelect;
    if (!container) return;

    // 清除之前的卡片
    container.innerHTML = '';

    // === 角色选择区 ===
    var charSection = document.createElement('div');
    charSection.className = 'faction-char-section';

    var charLabel = document.createElement('div');
    charLabel.className = 'faction-char-label';
    charLabel.textContent = '01 / 战机 · 左右滑动选择';
    charSection.appendChild(charLabel);

    var charRow = document.createElement('div');
    charRow.className = 'faction-char-row';

    var characters = GAME_CONFIG.CHARACTERS;
    var unlockedChars = this._getUnlockedCharacters();

    // 若未选择,默认使用首个已解锁角色
    if (!this._selectedCharacter || !unlockedChars.includes(this._selectedCharacter)) {
      this._selectedCharacter = unlockedChars[0] || 'vanguard';
    }

    for (var key in characters) {
      var char = characters[key];
      var isUnlocked = unlockedChars.includes(key);

      var card = document.createElement('div');
      card.className = 'faction-char-card' + (isUnlocked ? '' : ' locked');
      if (key === this._selectedCharacter) card.classList.add('selected');

      var icon = document.createElement('div');
      icon.className = 'fc-icon';
      icon.textContent = char.icon || '?';

      var name = document.createElement('div');
      name.className = 'fc-name';
      name.style.color = char.color;
      name.textContent = char.name;

      var desc = document.createElement('div');
      desc.className = 'fc-desc';
      desc.innerHTML = this._formatRichDesc(char.description);

      card.appendChild(icon);
      card.appendChild(name);
      card.appendChild(desc);

      if (!isUnlocked) {
        var unlockText = document.createElement('div');
        unlockText.className = 'fc-unlock';
        unlockText.textContent = this._getUnlockCondition(key);
        card.appendChild(unlockText);
      } else {
        (function(self, charKey, charCard, row) {
          charCard.addEventListener('click', function() {
            self._selectedCharacter = charKey;
            row.querySelectorAll('.faction-char-card').forEach(function(c) { c.classList.remove('selected'); });
            charCard.classList.add('selected');
          });
        })(this, key, card, charRow);
      }

      charRow.appendChild(card);
    }

    charSection.appendChild(charRow);
    container.appendChild(charSection);

    // === 流派分组 Tab(按主题分组,全部可达) ===
    var groups = this._getFactionGroups();
    var groupsMap = {};
    var allList = [];
    var factions = GAME_CONFIG.FACTIONS;
    for (var fkey in factions) {
      var f = factions[fkey];
      var g = this._classifyFaction(f);
      if (!groupsMap[g]) groupsMap[g] = [];
      groupsMap[g].push(f);
      allList.push(f);
    }

    var tabs = document.createElement('div');
    tabs.className = 'faction-tabs';

    var tabDefs = [{ key: 'all', label: '全部', count: allList.length }];
    for (var gi = 0; gi < groups.length; gi++) {
      var gd = groups[gi];
      var cnt = (groupsMap[gd.key] || []).length;
      if (cnt > 0) tabDefs.push({ key: gd.key, label: gd.label, count: cnt });
    }

    var self = this;
    for (var ti = 0; ti < tabDefs.length; ti++) {
      (function(td) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'faction-tab' + (td.key === 'all' ? ' active' : '');
        b.setAttribute('data-group', td.key);
        var span = document.createElement('span');
        span.className = 'ft-label';
        span.textContent = td.label;
        b.appendChild(span);
        var badge = document.createElement('span');
        badge.className = 'ft-count';
        badge.textContent = td.count;
        b.appendChild(badge);
        b.addEventListener('click', function() {
          self._switchFactionTab(tabs, b, groupsMap, td.key);
        });
        tabs.appendChild(b);
      })(tabDefs[ti]);
    }
    container.appendChild(tabs);
    var search = document.createElement('input');
    search.type = 'search';
    search.className = 'faction-search';
    search.placeholder = '输入流派名称、特性或关键词…';
    search.setAttribute('aria-label','搜索流派');
    container.appendChild(search);
    this._factionSearch = search;
    this._activeFactionGroup = 'all';
    search.addEventListener('input', () => {
      const group = this._activeFactionGroup;
      this._renderFactionGrid(this._factionSectionEl, this._filterFactions(group === 'all' ? allList : groupsMap[group] || []));
      this._factionScrollEl.scrollTop = 0;
    });

    // === 流派选择区(独立滚动区,角色区与 Tab 固定) ===
    var scroll = document.createElement('div');
    scroll.className = 'faction-scroll';

    var factionSection = document.createElement('div');
    factionSection.className = 'faction-section';
    scroll.appendChild(factionSection);
    container.appendChild(scroll);

    // 保存引用供 Tab 切换使用
    this._factionTabsEl = tabs;
    this._factionSectionEl = factionSection;
    this._factionScrollEl = scroll;
    this._factionAllList = allList;
    this._factionGroupsMap = groupsMap;

    // 默认展示全部流派
    this._renderFactionGrid(factionSection, allList);

    // 使角色选择可见(通过 CSS flex)
    container.style.display = 'flex';
    this.showScreen('char-select-screen');
  }

  /**
   * 流派分组定义(按名称/描述关键词分类,不改动游戏数据)。
   * 顺序即匹配优先级;未命中任何关键词的流派归入特殊组。
   * @returns {Array<{key:string,label:string,keywords:string[]}>}
   */
  _getFactionGroups() {
    return [
      { key: 'speed',   label: '⚡ 攻速', keywords: ['攻速', '射速', '弹幕', '狂怒', '势能', '疾驰', '动能', '疾风', '移速', '连击', '震荡', '贯穿', '横扫', '迅疾', '音波', '弹射', '箭术', '百步', '长枪', '枪出', '重锤', '巨斧', '剑气', '匕首', '法杖', '弓术', '弓开', '鞭笞'] },
      { key: 'crit',    label: '💥 暴击', keywords: ['暴击', '一击', '必杀', '斩杀', '致命', '背刺', '暗影', '血祭', '玻璃', '精准', '爆炸', '爆破', '毁灭', '猎杀', '摧枯', '势不可挡', '毁天灭地'] },
      { key: 'element', label: '🔥 元素', keywords: ['火焰', '灼烧', '灼', '剧毒', '毒', '冰冻', '冰', '雷电', '雷', '闪电', '熔岩', '蒸汽', '沙尘', '极寒', '冻原', '龙神', '凤凰', '风暴', '沧海', '沙漠'] },
      { key: 'summon',  label: '🛸 召唤', keywords: ['召唤', '浮游', '魔仆', '机器人', '军团', '狼群', '熊罴', '鹰击', '蛇影', '狮王', '虎威', '狐魅', '鹤翼', '狩猎', '助战', '死灵', '骸骨', '复苏'] },
      { key: 'defense', label: '🛡️ 防御', keywords: ['反伤', '护盾', '反弹', '钢铁', '装甲', '山岳', '磐石', '坚不可摧', '以守为攻', '护体', '抵挡', '稳如', '庇护', '厚积薄发'] },
      { key: 'control', label: '🧊 控制', keywords: ['减速', '冰控', '重力', '时间', '梦魇', '幻影', '迷雾', '丝线', '催眠', '束缚', '掌控', '恐惧', '致盲', '迷乱', '迷惑', '缠绕', '惑敌', '镜像', '分身', '转移', '烟雾'] },
      { key: 'heal',    label: '🩸 回复', keywords: ['吸血', '续航', '治疗', '圣光', '治愈', '恢复', '再生', '生生不息', '生命', '浴火'] },
      { key: 'clan',    label: '🏯 宗门', keywords: ['专属战斗流派', '专属自动战技', '专属'] },
      { key: 'special', label: '🎲 特殊', keywords: ['幸运', '概率', '数据', '符文', '金币', '经济', '冷却', '随机', '混沌', '光能', '暗影之力', '灵魂', '因果', '法则', '规约', '契约', '淬炼', '碎片', '辐射', '吞噬', '磁力', '心灵', '命运', '天命', '气运', '创世', '科技', '真实', '秩序', '川流', '连绵'] }
    ];
  }

  /**
   * 根据流派名称+描述关键词归类。
   * @param {{id:string,name:string,description:string}} f
   * @returns {string} 分组 key
   */
  _classifyFaction(f) {
    var text = (f.name || '') + ' ' + (f.description || '');
    var groups = this._getFactionGroups();
    for (var i = 0; i < groups.length; i++) {
      var kws = groups[i].keywords;
      for (var j = 0; j < kws.length; j++) {
        if (text.indexOf(kws[j]) !== -1) return groups[i].key;
      }
    }
    return 'special';
  }

  /**
   * 切换流派分组 Tab。
   * @param {HTMLElement} tabs
   * @param {HTMLElement} btn 被点击的 tab
   * @param {Object} groupsMap 分组 key -> 流派数组
   * @param {string} key 'all' 或分组 key
   */
  _switchFactionTab(tabs, btn, groupsMap, key) {
    var allTabs = tabs.querySelectorAll('.faction-tab');
    for (var i = 0; i < allTabs.length; i++) allTabs[i].classList.remove('active');
    btn.classList.add('active');

    this._activeFactionGroup = key;
    var list = (key === 'all') ? this._factionAllList : (groupsMap[key] || []);
    if (this._factionSectionEl) this._renderFactionGrid(this._factionSectionEl, this._filterFactions(list));
    if (this._factionScrollEl) this._factionScrollEl.scrollTop = 0;
  }

  /**
   * 渲染流派卡片网格到指定 section。
   * @param {HTMLElement} section
   * @param {Array} list
   */
  _filterFactions(list) {
    const terms = (this._factionSearch?.value || '').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return terms.length ? list.filter(f => {
      const haystack = [f.id,f.name,f.description].join(' ').toLocaleLowerCase();
      return terms.every(t => haystack.includes(t));
    }) : list;
  }

  _renderFactionGrid(section, list) {
    section.innerHTML = '';

    var label = document.createElement('div');
    label.className = 'faction-char-label faction-count-label';
    label.textContent = '选择流派 · 共 ' + list.length + ' 个';
    section.appendChild(label);

    var row = document.createElement('div');
    row.className = 'faction-row';

    for (var i = 0; i < list.length; i++) {
      var f = list[i];
      var fcard = document.createElement('div');
      fcard.className = 'char-card';
      fcard.dataset.factionId = f.id;

      var ficon = document.createElement('div');
      ficon.className = 'icon';
      ficon.textContent = f.icon || '?';

      var fname = document.createElement('div');
      fname.className = 'name';
      fname.textContent = f.name;

      var fdesc = document.createElement('div');
      fdesc.className = 'desc';
      var sigHint = '';
      if (f.signatureActive && window.GAME_CONFIG && window.GAME_CONFIG.SKILLS) {
        for (var si = 0; si < window.GAME_CONFIG.SKILLS.length; si++) {
          var sk = window.GAME_CONFIG.SKILLS[si];
          if (sk.id === f.signatureActive) {
            sigHint = ' · 战技:' + sk.name + ' [自动]';
            break;
          }
        }
      }
      fdesc.innerHTML = this._formatRichDesc((f.description || '') + sigHint);

      fcard.appendChild(ficon);
      fcard.appendChild(fname);
      fcard.appendChild(fdesc);

      (function(self, factionId) {
        fcard.addEventListener('click', function() {
          if (self.onStartGame) {
            self.onStartGame(factionId, self._selectedCharacter);
          }
        });
      })(this, f.id);

      row.appendChild(fcard);
    }

    section.appendChild(row);
  }

  // ====================================================================
  //  天赋树界面
  // ====================================================================

  /**
   * 显示天赋树选择界面。
   * 在流派选择后、游戏开始前调用。
   * @param {TalentManager} talentManager
   * @param {Function} onConfirm - 玩家确认天赋时的回调
   */
  showTalentScreen(talentManager, onConfirm) {
    this._talentMgr = talentManager;
    this._talentOnConfirm = onConfirm;
    this._activeBranch = talentManager.branches[0];

    this._renderTalentBranches();
    this._renderTalentTree();
    this._updateTalentPointsDisplay();
    this.showScreen('talent-screen');

    // 绑定按钮
    var self = this;
    var btnConfirm = document.getElementById('btn-talent-confirm');
    if (btnConfirm) {
      btnConfirm.onclick = function() {
        if (self._talentOnConfirm) self._talentOnConfirm();
      };
    }
    var btnReset = document.getElementById('btn-talent-reset');
    if (btnReset) {
      btnReset.onclick = function() {
        self._talentMgr.reset();
        self._renderTalentBranches();
        self._renderTalentTree();
        self._updateTalentPointsDisplay();
        if (window.audio && typeof window.audio.playSelect === 'function') window.audio.playSelect();
        self.showToast('🔄 已重置全部天赋点', 1500, '#88ddff');
      };
    }
  }

  _getBranchSpentPoints(branchId) {
    var tm = this._talentMgr;
    var cfg = GAME_CONFIG.TALENTS;
    var branchCfg = cfg && cfg[branchId];
    if (!tm || !branchCfg || !branchCfg.layers) return 0;
    var sum = 0;
    for (var l = 0; l < branchCfg.layers.length; l++) { sum += tm.getLayerTotalPoints(branchId, l) || 0; }
    return sum;
  }

  _renderTalentBranches() {
    var container = document.getElementById('talent-branches');
    if (!container) return;
    container.innerHTML = '';

    var cfg = GAME_CONFIG.TALENTS;
    var self = this;

    for (var i = 0; i < cfg.branches.length; i++) {
      var branchId = cfg.branches[i];
      var branchCfg = cfg[branchId];
      if (!branchCfg) continue;

      var spent = this._getBranchSpentPoints(branchId);
      var tab = document.createElement('div');
      tab.className = 'talent-branch-tab' + (branchId === this._activeBranch ? ' active' : '') + (spent > 0 ? ' has-spent' : '');
      tab.style.setProperty('--branch-color', branchCfg.color || '#ffdd00');
      tab.textContent = (branchCfg.icon || '') + ' ' + (branchCfg.name || branchId) + (spent > 0 ? ' (' + spent + ')' : '');
      tab.dataset.branchId = branchId;

      (function(bid) {
        tab.addEventListener('click', function() {
          self._activeBranch = bid;
          self._renderTalentBranches();
          self._renderTalentTree();
        });
      })(branchId);

      container.appendChild(tab);
    }
  }

  _renderTalentTree() {
    var container = document.getElementById('talent-tree');
    if (!container) return;

    var cfg = GAME_CONFIG.TALENTS;
    var branchId = this._activeBranch;
    var branchCfg = cfg[branchId];
    if (!branchCfg || !branchCfg.layers) return;

    // 一次性缓存每分支的 DOM;节点点击仅刷新受影响的
    // 状态,而不是通过 innerHTML 重建整棵树。
    if (!this._talentTreeCache) this._talentTreeCache = {};
    var cached = this._talentTreeCache[branchId];
    if (!cached) {
      cached = this._buildTalentTree(branchId);
      this._talentTreeCache[branchId] = cached;
    }

    // 仅在可见分支改变时挂载缓存的分支 DOM。
    if (container.firstChild !== cached.root) {
      container.innerHTML = '';
      container.appendChild(cached.root);
    }

    this._updateTalentTreeStates();
  }

  /**
   * 一次性构建分支的天赋树 DOM,并保留对每个
   * 动态元素(标签、状态、进度、节点、连接线)的引用,使
   * 后续点击只更新受影响层的状态。
   * @private
   */
  _buildTalentTree(branchId) {
    var cfg = GAME_CONFIG.TALENTS;
    var branchCfg = cfg[branchId];
    var self = this;
    var branchColor = branchCfg.color || '#ffdd00';
    var totalLayers = branchCfg.layers.length;

    var root = document.createElement('div');
    // 分支颜色令牌,由每个节点/连接线/进度元素继承。
    root.style.setProperty('--branch-color', branchColor);
    var layerStates = [];
    var connectors = [];

    for (var l = 0; l < totalLayers; l++) {
      var layer = branchCfg.layers[l];
      var isUltimate = (l === totalLayers - 1);

      // === 层容器 ===
      var layerDiv = document.createElement('div');
      layerDiv.className = 'talent-layer';

      // 层头
      var header = document.createElement('div');
      header.className = 'talent-layer-header';

      // 层标签
      var labelText = isUltimate ? ('★ 第' + (l + 1) + '层 · 终极天赋') : ('第' + (l + 1) + '层');
      var label = document.createElement('div');
      label.className = 'talent-layer-label';
      label.textContent = labelText;
      header.appendChild(label);

      // 选择状态
      var statusText = document.createElement('div');
      statusText.className = 'talent-layer-status';
      header.appendChild(statusText);

      layerDiv.appendChild(header);

      // 进度条(二进制: 选中则填充,否则为空)
      var progressBar = document.createElement('div');
      progressBar.className = 'talent-layer-progress';
      var progressFill = document.createElement('div');
      progressFill.className = 'talent-layer-progress-fill';
      progressBar.appendChild(progressFill);
      layerDiv.appendChild(progressBar);

      // 天赋节点行
      var nodesRow = document.createElement('div');
      nodesRow.className = 'talent-nodes-row';
      var nodeStates = [];

      for (var t = 0; t < layer.length; t++) {
        var talent = layer[t];

        var node = document.createElement('div');
        node.className = 'talent-node';

        // 图标
        var icon = document.createElement('div');
        icon.className = 'talent-node-icon';
        icon.textContent = talent.icon || (isUltimate ? '👑' : '⭐');
        node.appendChild(icon);

        // 名称
        var name = document.createElement('div');
        name.className = 'talent-node-name';
        name.textContent = talent.name;
        node.appendChild(name);

        // 描述（v4.0 数值荧光高亮，一眼扫清增益）
        var desc = document.createElement('div');
        desc.className = 'talent-node-desc';
        desc.innerHTML = this._formatRichDesc(talent.description);
        node.appendChild(desc);

        // 堆叠计数徽章(获得堆叠前保持隐藏)
        var stackBadge = document.createElement('div');
        stackBadge.className = 'talent-node-stack';
        node.appendChild(stackBadge);

        // 锁定层的锁定覆盖(锁定前保持隐藏)
        var lockIcon = document.createElement('div');
        lockIcon.className = 'talent-node-lock';
        lockIcon.textContent = '🔒';
        node.appendChild(lockIcon);

        nodeStates.push({
          node: node, icon: icon, stackBadge: stackBadge, lockIcon: lockIcon
        });

        // 点击处理器: 仅刷新状态,绝不重建整棵树
        (function(bid, lIdx, tId) {
          node.addEventListener('click', function() {
            if (self._talentMgr.select(bid, lIdx, tId)) {
              self._renderTalentBranches();
              self._updateTalentTreeStates();
              self._updateTalentPointsDisplay();
              if (window.audio && typeof window.audio.playPickup === 'function') window.audio.playPickup();
            }
          });
        })(branchId, l, talent.id);

        nodesRow.appendChild(node);
      }

      layerDiv.appendChild(nodesRow);
      root.appendChild(layerDiv);

      layerStates.push({
        label: label, statusText: statusText, progressFill: progressFill,
        nodes: nodeStates
      });

      // 层之间的连接线(完全由 CSS 设置样式;锁定状态
      // 切换 .unlocked 类,绝不使用内联样式)
      if (l < totalLayers - 1) {
        var connector = document.createElement('div');
        connector.className = 'talent-connector';
        root.appendChild(connector);
        connectors.push(connector);
      }
    }

    return {
      root: root,
      layerStates: layerStates,
      connectors: connectors
    };
  }

  /**
   * 根据当前 TalentManager 状态(选择、堆叠、层锁定/解锁)
   * 增量更新缓存的天赋树 DOM。
   * @private
   */
  _updateTalentTreeStates() {
    var cache = this._talentTreeCache;
    var branchId = this._activeBranch;
    if (!cache || !cache[branchId]) { this._renderTalentTree(); return; }

    var cfg = GAME_CONFIG.TALENTS;
    var branchCfg = cfg[branchId];
    var tm = this._talentMgr;
    if (!tm || !branchCfg) return;

    var entry = cache[branchId];
    var totalLayers = branchCfg.layers.length;

    for (var l = 0; l < totalLayers; l++) {
      var layer = branchCfg.layers[l];
      var ls = entry.layerStates[l];
      var layerPoints = tm.getLayerTotalPoints(branchId, l);
      var layerLocked = l > 0 && !tm.isLayerUnlocked(branchId, l);

      // 层标签 color
      ls.label.classList.toggle('locked', layerLocked);

      // 选择状态
      ls.statusText.classList.remove('has-points', 'locked');
      if (layerPoints > 0) {
        ls.statusText.classList.add('has-points');
        ls.statusText.textContent = '已投入 ' + layerPoints + ' 点';
      } else if (layerLocked) {
        ls.statusText.classList.add('locked');
        ls.statusText.textContent = '🔒 需先点上一层';
      } else {
        ls.statusText.textContent = '可重复加点';
      }

      // 进度条(二进制: 选中则填充,否则为空)
      ls.progressFill.classList.toggle('filled', layerPoints > 0);

      // 天赋节点
      for (var t = 0; t < layer.length; t++) {
        var talent = layer[t];
        var ns = ls.nodes[t];
        var stack = tm.getTalentStack(branchId, l, talent.id);
        var isSelected = stack > 0;
        var nodeLocked = layerLocked;
        var canSelectNow = !nodeLocked && tm.remaining > 0 && tm.canSelect(branchId, l, talent.id);

        var node = ns.node;
        node.classList.remove('selected', 'locked', 'can-select', 'ultimate');

        // 视觉状态(所有样式位于 CSS 类 + --branch-color 中)
        if (isSelected) {
          node.classList.add('selected');
        } else if (nodeLocked) {
          node.classList.add('locked');
        } else if (canSelectNow) {
          node.classList.add('can-select');
        }
        if (l === totalLayers - 1 && !nodeLocked) {
          node.classList.add('ultimate');
        }

        // 堆叠徽章 / 锁定覆盖
        if (stack > 0) {
          ns.stackBadge.textContent = '×' + stack;
          ns.stackBadge.classList.add('visible');
        } else {
          ns.stackBadge.classList.remove('visible');
        }
        ns.lockIcon.classList.toggle('visible', nodeLocked);
      }

      // 层之间的连接线
      if (l < totalLayers - 1) {
        var nextLocked = !tm.isLayerUnlocked(branchId, l + 1);
        entry.connectors[l].classList.toggle('unlocked', !nextLocked);
      }
    }
  }

  _updateTalentPointsDisplay() {
    var el = document.getElementById('talent-points-remaining');
    if (el) {
      el.textContent = this._talentMgr ? this._talentMgr.remaining : 0;
    }
    // 层被锁定时显示提示
    var hint = document.getElementById('talent-hint');
    if (!hint) {
      hint = document.createElement('div');
      hint.id = 'talent-hint';
      hint.style.cssText = 'font-size:11px;color:#888;margin-top:4px;text-align:center;';
      var header = document.querySelector('.talent-points-display');
      if (header && header.parentNode) header.parentNode.insertBefore(hint, header.nextSibling);
    }
    if (this._talentMgr) {
      var hintText = '';
      // 检查所选层下方是否有未选择的层(显示可操作提示)
      var branchCfg = GAME_CONFIG.TALENTS[this._activeBranch];
      if (branchCfg && branchCfg.layers) {
        for (var l = 0; l < branchCfg.layers.length; l++) {
          var sel = this._talentMgr.getSelectedInLayer(this._activeBranch, l);
          if (!sel && l > 0 && this._talentMgr.getSelectedInLayer(this._activeBranch, l - 1)) {
            hintText = '💡 上层已解锁，继续向下选择天赋';
            break;
          }
        }
        if (!hintText && this._talentMgr.remaining === 0) {
          hintText = '✅ 天赋点已用完，点击确认开始游戏';
        }
        if (!hintText && this._talentMgr.remaining > 0) {
          var anySelected = false;
          for (var l = 0; l < branchCfg.layers.length; l++) {
            if (this._talentMgr.getSelectedInLayer(this._activeBranch, l)) { anySelected = true; break; }
          }
          if (!anySelected) {
            hintText = '💡 从第1层开始选择天赋';
          }
        }
      }
      if (hintText) {
        hint.textContent = hintText;
        hint.style.color = '#ffdd00';
      } else {
        hint.textContent = '';
      }
    }
  }

  /**
   * 更新天赋点显示(击杀 Boss 后由外部调用)。
   */
  updateTalentPoints(remaining) {
    this._updateTalentPointsDisplay();
  }

  // ====================================================================
  //  HUD 更新(每帧或变化时调用)
  // ====================================================================

  updateHP(current, max, shield) {
    const safeMax = Math.max(1, max);
    const safeCur = Math.max(0, Math.min(current, safeMax));
    const pct = safeCur / safeMax * 100;
    if (this.elHpFill) {
      // T31: 仅值变化时写 width(每 HUD tick 调用, hp 不变则跳过 DOM 写)
      const widthStr = pct + '%';
      if (this._hpWidthCache !== widthStr) {
        this._hpWidthCache = widthStr;
        this.elHpFill.style.width = widthStr;
      }
      // 伤害反馈: HP 下降时条短暂震动
      if (this._lastHp !== undefined && safeCur < this._lastHp) {
        this.elHpFill.classList.remove('hp-damage');
        void this.elHpFill.offsetWidth;
        this.elHpFill.classList.add('hp-damage');
        var hpEl = this.elHpFill;
        if (this._hpDamageTimer) clearTimeout(this._hpDamageTimer);
        this._hpDamageTimer = setTimeout(function () { hpEl.classList.remove('hp-damage'); }, 300);
      }
      this._lastHp = safeCur;
    }
    let hpText = Math.floor(safeCur) + '/' + Math.floor(safeMax);
    if (shield > 0) hpText += ' 🛡️' + Math.ceil(shield);
    if (this.elHpText && this._hpTextCache !== hpText) {
      this._hpTextCache = hpText;
      this.elHpText.textContent = hpText;
    }
  }

  updateScore(score) {
    if (this.elScoreText && this._scoreCache !== score) {
      this._scoreCache = score;
      this.elScoreText.textContent = score;
    }
  }

  updateLevel(level) {
    if (this.elLevelText && this._levelCache !== level) {
      this._levelCache = level;
      this.elLevelText.textContent = level;
    }
    // 升级反馈: 脉冲 XP 条
    if (this.elXpFill && this._lastLevel !== undefined && level > this._lastLevel) {
      this.elXpFill.classList.remove('xp-pulse');
      void this.elXpFill.offsetWidth;
      this.elXpFill.classList.add('xp-pulse');
    }
    this._lastLevel = level;
  }

  updateXP(current, needed) {
    const pct = needed > 0 ? Math.min(100, Math.max(0, current / needed * 100)) : 0;
    const widthStr = pct + '%';
    if (this.elXpFill && this._xpWidthCache !== widthStr) {
      this._xpWidthCache = widthStr;
      this.elXpFill.style.width = widthStr;
    }
  }

  updateKills(kills) {
    if (this.elKillsText && this._killsCache !== kills) {
      this._killsCache = kills;
      this.elKillsText.textContent = kills;
    }
  }

  updateTime(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    const str = (mins < 10 ? '0' : '') + mins + ':' + (secs < 10 ? '0' : '') + secs;
    if (this._timeCache !== str) {
      this._timeCache = str;
      if (this.elTimeText) this.elTimeText.textContent = str;
      if (this.elGameTimerHud) this.elGameTimerHud.textContent = str;
    }
  }

  updateCombo(combo) {
    if (!this.elComboText) return;
    if (combo > 1) {
      // 连击恢复时才取消结束淡出,避免普通 HUD 刷新反复重置计时器。
      if (this._comboFadeTimer) {
        clearTimeout(this._comboFadeTimer);
        this._comboFadeTimer = null;
      }
      let comboText = combo + ' COMBO!';
      if (combo >= 5) {
        const mult = Math.min(3, 1 + combo * (GAME_CONFIG.BALANCE.COMBO_MULTIPLIER || 0));
        comboText = combo + ' COMBO! x' + mult.toFixed(2);
      }
      if (this.elComboText.textContent !== comboText) this.elComboText.textContent = comboText;
      if (!this.elComboText.classList.contains('active')) this.elComboText.classList.add('active');
      // 每次新连击计时时缩放弹出(重复时不弹)
      if (combo !== this._lastCombo) {
        this.elComboText.classList.remove('combo-pop');
        void this.elComboText.offsetWidth;
        this.elComboText.classList.add('combo-pop');
        this._lastCombo = combo;
      }
      this._lastCombo = combo;
      return;
    }

    if (this._lastCombo === undefined) {
      this._lastCombo = combo;
    } else if (this._lastCombo > 1 && !this._comboFadeTimer) {
      // 连击刚结束 — 安排一次淡出,后续低频 HUD tick 不延后淡出时刻。
      this._lastCombo = combo;
      this._comboFadeTimer = setTimeout(() => {
        if (this.elComboText) {
          this.elComboText.className = 'combo-text';
          this.elComboText.textContent = '';
        }
        this._comboFadeTimer = null;
      }, GAME_CONFIG.BALANCE.COMBO_TIMEOUT || 3000);
    } else {
      this._lastCombo = combo;
    }
  }

  // ====================================================================
  //  HUD - 波次显示
  // ====================================================================

  /**
   * 以增强缩放动画显示波次公告。
   * 普通波次: 白色文字,600ms 内缩放 0.5→1.2→1.0,1.5s 后淡出
   * 精英波(每 5 波): 金色文字带闪烁粒子
   * Boss 波(每 10 波): 红色文字带屏幕闪光
   */
  showWaveAnnouncement(waveNumber) {
    if (!this.elWaveDisplay) return;
    var el = this.elWaveDisplay;

    // 确定波次类型
    var isBoss = (waveNumber % 10 === 0);
    var isElite = !isBoss && (waveNumber % 5 === 0);

    // 设置文本内容
    el.textContent = '第' + waveNumber + '波';
    el.style.transition = 'none';
    el.style.transform = 'scale(0.5)';
    el.style.opacity = '1';
    el.className = 'hud-wave';

    if (isBoss) {
      el.style.color = '#ff3333';
      el.style.textShadow = '0 0 20px rgba(255,0,0,0.8), 0 0 40px rgba(255,0,0,0.5)';
      // 屏幕闪光
      var flash = document.createElement('div');
      flash.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(255,0,0,0.15);z-index:100;pointer-events:none;transition:opacity 0.3s';
      document.body.appendChild(flash);
      setTimeout(function () { flash.style.opacity = '0'; }, 150);
      setTimeout(function () { if (flash.parentNode) flash.parentNode.removeChild(flash); }, 500);
    } else if (isElite) {
      el.style.color = '#ffdd44';
      el.style.textShadow = '0 0 20px rgba(255,200,0,0.8), 0 0 40px rgba(255,180,0,0.5)';
    } else {
      el.style.color = '#ffffff';
      el.style.textShadow = '0 0 10px rgba(255,255,255,0.5)';
    }

    el.classList.add('active');

    // The wave announcement is a persistent compact HUD cell, not a combat-area popup.
    if (this._waveFadeTimer) clearTimeout(this._waveFadeTimer);
    this._waveFadeTimer = null;
    el.style.transform = 'none';
    el.style.opacity = '1';
    el.style.textShadow = 'none';

  }

  /**
   * 更新波次进度条(剩余敌人百分比)。
   */
  updateWaveProgress(enemiesRemaining, enemiesTotal) {
    if (!this.elWaveProgress || !this.elWaveProgressFill) return;
    if (enemiesTotal <= 0) {
      if (this._waveProgressDisplay !== 'none') {
        this._waveProgressDisplay = 'none';
        this.elWaveProgress.style.display = 'none';
      }
      return;
    }
    if (this._waveProgressDisplay !== 'block') {
      this._waveProgressDisplay = 'block';
      this.elWaveProgress.style.display = 'block';
    }
    var pct = Math.max(0, Math.min(100, (enemiesRemaining / enemiesTotal) * 100));
    var widthStr = pct + '%';
    if (this._waveWidthCache !== widthStr) {
      this._waveWidthCache = widthStr;
      this.elWaveProgressFill.style.width = widthStr;
    }
  }

  // ====================================================================
  //  HUD - Boss 血条
  // ====================================================================

  /**
   * 显示/更新 Boss 血条。传 visible=false 隐藏。
   */
  updateBossHP(bossName, hp, maxHp, visible) {
    if (!this.elBossBar) return;
    if (!visible) {
      if (this._bossBarDisplay !== 'none') {
        this._bossBarDisplay = 'none';
        this.elBossBar.style.display = 'none';
      }
      return;
    }
    if (this._bossBarDisplay !== 'flex') {
      this._bossBarDisplay = 'flex';
      this.elBossBar.style.display = 'flex';
    }
      if (this.elBossName && this._bossNameCache !== bossName) {
        this._bossNameCache = bossName;
        this.elBossName.textContent = bossName || '首领';
      }

    var pct = maxHp > 0 ? Math.max(0, Math.min(100, (hp / maxHp) * 100)) : 0;
    if (this.elBossHpFill) {
      var widthStr = pct + '%';
      if (this._bossWidthCache !== widthStr) {
        this._bossWidthCache = widthStr;
        this.elBossHpFill.style.width = widthStr;
      }
      // 颜色分段: 绿(>75%), 黄(50-75%), 橙(25-50%), 红+闪(<25%)
      // 使用 classList 切换,其他类(glow/stripe)永不被清除
      // T31: 仅分段变化时切换 class(避免每 tick 4 次 classList 操作)
      var segment = pct <= 25 ? 'red' : (pct <= 50 ? 'orange' : (pct <= 75 ? 'yellow' : ''));
      if (this._bossSegmentCache !== segment) {
        this._bossSegmentCache = segment;
        this.elBossHpFill.classList.remove('boss-red', 'boss-orange', 'boss-yellow');
        if (segment) this.elBossHpFill.classList.add('boss-' + segment);
      }
    }
    var pctText = Math.floor(pct) + '%';
    if (this.elBossHpPct && this._bossPctCache !== pctText) {
      this._bossPctCache = pctText;
      this.elBossHpPct.textContent = pctText;
    }
  }

  // ====================================================================
  //  HUD - HP 颜色逻辑
  // ====================================================================

  /**
   * 根据百分比更新 HP 条填充颜色。
   * 绿(>50%), 黄(25-50%), 红+闪(<25%)
   */
  updateHPColor(hpPct) {
    if (!this.elHpFill) return;
    // 分段缓存: 每 HUD tick 都调用, 只有跨段时才改 classList
    // (classList 切换而非替换 className, 使 hp-damage 震动得以保留)
    var segment = hpPct <= 25 ? 'red' : (hpPct <= 50 ? 'yellow' : '');
    if (this._hpSegmentCache === segment) return;
    this._hpSegmentCache = segment;
    this.elHpFill.classList.remove('hp-red', 'hp-yellow');
    if (segment === 'red') this.elHpFill.classList.add('hp-red');
    else if (segment === 'yellow') this.elHpFill.classList.add('hp-yellow');
  }

  // ====================================================================
  //  HUD - 技能栏
  // ====================================================================

  /**
   * 用主动与被动技能更新技能栏。
   * @param {Array} activeSkills - [{icon, cooldownPct, level}]
   * @param {Array} passiveSkills - [{icon, level}]
   */
  updateSkillBar(activeSkills, passiveSkills) {
    if (!this.elSkillBar) return;

    var hasSkills = (activeSkills && activeSkills.length > 0) || (passiveSkills && passiveSkills.length > 0);
    this.elSkillBar.style.display = hasSkills ? 'flex' : 'none';

    this._syncSkillRow(this.elActiveSkillRow, activeSkills || [], false);
    this._syncSkillRow(this.elPassiveSkillRow, passiveSkills || [], true);
  }

  /** 增量技能槽更新 — 每帧不做 innerHTML 清除 */
  _syncSkillRow(rowEl, skills, isPassive) {
    if (!rowEl) return;
    while (rowEl.children.length < skills.length) {
      var ns = document.createElement('div');
      ns.className = 'hud-skill-slot';
      rowEl.appendChild(ns);
    }
    while (rowEl.children.length > skills.length) {
      rowEl.removeChild(rowEl.lastChild);
    }
    for (var i = 0; i < skills.length; i++) {
      var sk = skills[i];
      var slot = rowEl.children[i];
      slot.className = 'hud-skill-slot';
      // T31: 供冷却增量刷新定位槽位(rebuild 时写入)
      slot.dataset.skillId = sk.id || '';
      slot.dataset.isPassive = isPassive ? '1' : '0';
      if (isPassive) slot.style.opacity = '0.85';
      // 就绪状态: 主动技能不在冷却时显示聚焦环 + 脉冲
      this._syncSlotCooldown(slot, sk.cooldownPct, isPassive);

      var icon = slot.querySelector('.skill-icon');
      if (!icon) {
        slot.textContent = '';
        icon = document.createElement('span');
        icon.className = 'skill-icon';
        slot.appendChild(icon);
      }
      var ic = sk.icon || '✨';
      if (icon.textContent !== ic) icon.textContent = ic;

      var skCfg = _getSkillCfgMap().get(sk.id) || null;
      if (skCfg) {
        var autoTag = (!isPassive && skCfg.type === 'active') ? ' [自动]' : '';
        slot.title = skCfg.name + autoTag + '\n' + (skCfg.description || '');
      }

      var lbl = slot.querySelector('.skill-name-label');
      if (!lbl && skCfg) {
        lbl = document.createElement('div');
        lbl.className = 'skill-name-label';
        slot.appendChild(lbl);
      }
      if (lbl && skCfg) {
        var sn = skCfg.name.length > 4 ? skCfg.name.slice(0, 4) : skCfg.name;
        if (lbl.textContent !== sn) lbl.textContent = sn;
      }

      var badge = slot.querySelector('.skill-level-badge');
      if (sk.level > 1) {
        var bt = String(sk.level);
        if (!badge) {
          badge = document.createElement('div');
          badge.className = 'skill-level-badge';
          slot.appendChild(badge);
        }
        if (badge.textContent !== bt) badge.textContent = bt;
      } else if (badge) {
        badge.remove();
      }
    }
  }

  /**
   * T31: 技能栏增量更新 — 仅在 learn/unlearn/栈数(轻量签名)变化时重建,
   * 其余 tick 仅刷新缓存主动技能槽的冷却遮罩, 不迭代全部 learnedSkills。
   */
  _markSkillBarDirty() {
    this._skillBarDirty = true;
    this._skillBarSigCache = null;
  }

  _updateHudSkillBar(sm) {
    var learned = sm.learnedSkills || new Map();
    // 轻量签名: 技能数 + 栈数总和(一次无分配遍历, 远轻于全量重建)
    var sigSize = learned.size;
    var sigSum = 0;
    learned.forEach(function (v) { sigSum += v; });
    var sig = sigSize + ':' + sigSum;
    if (this._skillBarDirty || this._skillBarSigCache !== sig) {
      this._skillBarDirty = false;
      this._skillBarSigCache = sig;
      this._rebuildSkillBar(sm, learned);
    } else {
      this._refreshSkillCooldowns(sm);
    }
  }

  _rebuildSkillBar(sm, learned) {
    var activeSkills = [];
    var passiveSkills = [];
    var activeIds = [];
    var skillIds = Array.from(learned.keys());
    for (var s = 0; s < skillIds.length; s++) {
      var skillId = skillIds[s];
      var stackCount = learned.get(skillId) || 1;
      var skillCfg = _getSkillCfgMap().get(skillId) || null;
      if (!skillCfg) continue;
      var skillData = {
        id: skillId,
        icon: skillCfg.icon || '✨',
        level: stackCount,
        cooldownPct: 0
      };
      // 检查主动技能的冷却
      if (skillCfg.type === 'active' || skillCfg.type === 'conditional') {
        var cdRemaining = sm.activeCooldowns ? (sm.activeCooldowns.get(skillId) || 0) : 0;
        var cdTotal = skillCfg.cooldown || 1;
        skillData.cooldownPct = cdTotal > 0 ? Math.min(1, cdRemaining / cdTotal) : 0;
        activeSkills.push(skillData);
        activeIds.push(skillId);
      } else {
        passiveSkills.push(skillData);
      }
    }
    this._skillBarActiveIds = activeIds;
    this.updateSkillBar(activeSkills, passiveSkills);
  }

  /** 每 tick 冷却刷新: 只迭代已显示槽位, 不做配置查询/对象分配。 */
  _refreshSkillCooldowns(sm) {
    if (!this.elActiveSkillRow) return;
    var cds = sm.activeCooldowns;
    var rows = this.elActiveSkillRow.children;
    for (var i = 0; i < rows.length; i++) {
      var slot = rows[i];
      var id = slot.dataset ? slot.dataset.skillId : '';
      if (!id) continue;
      var cdRemaining = cds ? (cds.get(id) || 0) : 0;
      var skCfg = _getSkillCfgMap().get(id) || null;
      var cdTotal = (skCfg && skCfg.cooldown) || 1;
      var pct = cdTotal > 0 ? Math.min(1, cdRemaining / cdTotal) : 0;
      this._syncSlotCooldown(slot, pct, false);
    }
  }

  /** 冷却遮罩 + 就绪环增量同步(仅在值变化时写 DOM)。 */
  _syncSlotCooldown(slot, cooldownPct, isPassive) {
    var ready = !isPassive && cooldownPct <= 0;
    slot.classList.toggle('skill-ready', ready);
    var cd = slot.querySelector('.skill-cooldown-overlay');
    if (!isPassive && cooldownPct > 0) {
      if (!cd) {
        cd = document.createElement('div');
        cd.className = 'skill-cooldown-overlay';
        slot.appendChild(cd);
      }
      var h = Math.round(cooldownPct * 100);
      if (cd.style.height !== h + '%') cd.style.height = h + '%';
    } else if (cd) {
      cd.remove();
    }
  }

  // ====================================================================
  //  HUD - 武器栏
  // ====================================================================

  /**
   * 武器侧栏：静态显示已装备武器，不显示开火冷却动画
   */
  _markWeaponBarDirty() {
    this._weaponBarDirty = true;
    this._weaponBarCache = null;
  }

  updateWeaponBar(weaponSlots, activeWeaponId, passiveSlots) {
    if (!this.elWeaponBar) return;

    var slotCount = weaponSlots ? weaponSlots.length : 0;
    var hasAny = false;
    for (var hi = 0; hi < slotCount; hi++) {
      if (weaponSlots[hi] && weaponSlots[hi].id) { hasAny = true; break; }
    }
    this.elWeaponBar.style.display = hasAny ? 'flex' : 'none';
    if (!hasAny) return;

    // 廉价字符串拼接签名(替代 JSON.stringify): 槽位 id/等级/图标 + 聚焦槽 + 融合槽 — 零对象分配
    var fusionGlowSlots = this._getFusionGlowSlots();
    var focusedSlot = (window.weaponManager) ? window.weaponManager.getFocusedSlot() : -1;
    var cacheKey = '';
    var wBarSlots = weaponSlots || [];
    for (var ki = 0; ki < wBarSlots.length; ki++) {
      var kw = wBarSlots[ki];
      cacheKey += (kw ? (kw.id + ':' + kw.level + ':' + kw.icon) : '_') + ',';
    }
    cacheKey += '|' + focusedSlot + '|' + fusionGlowSlots.join(',');
    if (!this._weaponBarDirty && this._weaponBarCache === cacheKey) {
      // 静态结构未变: 仍需刷新冷却遮罩(冷却每秒都在变, 不能跟着签名一起跳过)
      if (this.elWeaponGrid) this._syncWeaponCooldowns(weaponSlots);
      return;
    }
    this._weaponBarDirty = false;
    this._weaponBarCache = cacheKey;

    var grid = this.elWeaponGrid;
    if (!grid) return;

    while (grid.children.length < slotCount) {
      var emptySlot = document.createElement('div');
      emptySlot.className = 'hud-weapon-slot empty';
      emptySlot.textContent = '－';
      grid.appendChild(emptySlot);
    }
    while (grid.children.length > slotCount) {
      grid.removeChild(grid.lastChild);
    }

    if (!this._weaponSlotClickBound) {
      this._weaponSlotClickBound = true;
      grid.addEventListener('click', function(e) {
        var el = e.target.closest('.hud-weapon-slot');
        if (!el || el.classList.contains('empty')) return;
        var wId = el.dataset.weaponId;
        var cfg = (window.GAME_CONFIG && wId) ? window.GAME_CONFIG.WEAPONS[wId] : null;
        var wm = window.weaponManager;
        var slotIdx = Number(el.dataset.slotIdx);
        if (wm && Number.isInteger(slotIdx) && typeof wm.toggleFocusedSlot === 'function') {
          wm.toggleFocusedSlot(slotIdx);
          if (window.ui && window.ui._markWeaponBarDirty) window.ui._markWeaponBarDirty();
        }
        if (cfg && window.ui && typeof window.ui.showToast === 'function') {
          var focused = wm && wm.getFocusedSlot() === slotIdx;
          window.ui.showToast(focused
            ? '🎯 聚焦 ' + (cfg.icon || '🔫') + ' ' + cfg.name + ' · 射速 +30%'
            : '已取消武器聚焦 · 所有武器恢复齐射', 1800, focused ? '#ffdd00' : '#aaddff');
        }
      });
    }

    for (var i = 0; i < slotCount; i++) {
      var w = weaponSlots[i];
      var slot = grid.children[i];
      slot.dataset.slotIdx = String(i);

      if (w && w.id) {
        // 按武器等级里程碑(3 级 / 5 级 / 8 级)设置稀有度边框
        var rarityClass = '';
        if (w.level >= 8) rarityClass = ' rarity-3';
        else if (w.level >= 5) rarityClass = ' rarity-2';
        else if (w.level >= 3) rarityClass = ' rarity-1';
        var wantClass = 'hud-weapon-slot' +
          (focusedSlot === i ? ' focused-weapon' : '') +
          (fusionGlowSlots.indexOf(i) !== -1 ? ' fusion-glow' : '') + rarityClass;
        if (slot.className !== wantClass) slot.className = wantClass;
        slot.dataset.weaponId = w.id;

        var iconNode = slot.querySelector('.weapon-icon');
        if (!iconNode) {
          slot.textContent = '';
          iconNode = document.createElement('span');
          iconNode.className = 'weapon-icon';
          slot.appendChild(iconNode);
        }
        if (iconNode.textContent !== (w.icon || '🔫')) iconNode.textContent = w.icon || '🔫';

        var wCfg = (window.GAME_CONFIG && w.id) ? window.GAME_CONFIG.WEAPONS[w.id] : null;
        var nameNode = slot.querySelector('.weapon-name');
        if (!nameNode) {
          nameNode = document.createElement('div');
          nameNode.className = 'weapon-name';
          slot.appendChild(nameNode);
        }
        var shortName = wCfg ? wCfg.name : (w.id || '');
        if (shortName.length > 5) shortName = shortName.slice(0, 5);
        if (nameNode.textContent !== shortName) nameNode.textContent = shortName;
        if (wCfg) {
          slot.title = wCfg.name + '\n' + (wCfg.description || '') +
            (focusedSlot === i ? '\n聚焦中：射速 +30% · 再按数字键或点击取消' : '\n点击或按数字键聚焦');
        }

        // 冷却遮罩由 _syncWeaponCooldowns 统一增量维护(不在重建时删除,
        // 否则每 3 帧重建都会把动画层抹掉, 冷却视觉永远看不出进度)
        var badge = slot.querySelector('.weapon-level-badge');
        if (w.level > 0) {
          var lvlTxt = '级' + w.level;
          if (!badge) {
            badge = document.createElement('div');
            badge.className = 'weapon-level-badge';
            slot.appendChild(badge);
          }
          if (badge.textContent !== lvlTxt) badge.textContent = lvlTxt;
        } else if (badge) badge.remove();
      } else {
        if (!slot.classList.contains('empty')) {
          slot.className = 'hud-weapon-slot empty';
          slot.removeAttribute('data-weapon-id');
          slot.textContent = '－';
        }
      }
    }

    // 静态结构重建后同步一次冷却遮罩
    this._syncWeaponCooldowns(weaponSlots);

    var passiveRow = this.elWeaponPassiveRow;
    if (!passiveRow) return;

    if (passiveSlots && passiveSlots.length > 0) {
      passiveRow.style.display = 'flex';
      while (passiveRow.children.length < passiveSlots.length) {
        var pNew = document.createElement('div');
        pNew.className = 'hud-weapon-slot passive';
        passiveRow.appendChild(pNew);
      }
      while (passiveRow.children.length > passiveSlots.length) {
        passiveRow.removeChild(passiveRow.lastChild);
      }
      for (var j = 0; j < passiveSlots.length; j++) {
        var ps = passiveSlots[j];
        var pSlot = passiveRow.children[j];
        var pIcon = pSlot.querySelector('.weapon-icon');
        if (!pIcon) {
          pSlot.textContent = '';
          pIcon = document.createElement('span');
          pIcon.className = 'weapon-icon';
          pSlot.appendChild(pIcon);
        }
        pIcon.textContent = ps.icon || '🛸';
        var pBadge = pSlot.querySelector('.weapon-level-badge');
        if (ps.level > 0) {
          var pTxt = '级' + ps.level;
          if (!pBadge) {
            pBadge = document.createElement('div');
            pBadge.className = 'weapon-level-badge';
            pSlot.appendChild(pBadge);
          }
          if (pBadge.textContent !== pTxt) pBadge.textContent = pTxt;
        } else if (pBadge) {
          pBadge.remove();
        }
      }
    } else {
      passiveRow.style.display = 'none';
      passiveRow.innerHTML = '';
    }
  }

  /**
   * 增量同步武器槽冷却遮罩(自下而上的黑色覆盖)。
   * 只在整数百分比变化时写 style.height; 槽位为空或已就绪时移除遮罩。
   * 每 HUD tick 调用, 不分配对象、不查询武器配置。
   * @param {Array} weaponSlots - 渲染槽数组([{id, icon, level, cooldownPct}])
   */
  _syncWeaponCooldowns(weaponSlots) {
    var grid = this.elWeaponGrid;
    if (!grid || !weaponSlots) return;
    var cells = grid.children;
    var len = Math.min(cells.length, weaponSlots.length);
    for (var i = 0; i < len; i++) {
      var slot = cells[i];
      var ws = weaponSlots[i];
      var pct = (ws && ws.cooldownPct > 0) ? Math.min(1, ws.cooldownPct) : 0;
      if (pct <= 0) {
        if (ws && ws._cdOverlay) {
          ws._cdOverlay.remove();
          ws._cdOverlay = null;
        }
        continue;
      }
      var overlay = ws._cdOverlay;
      if (!overlay) {
        overlay = ws._cdOverlay = document.createElement('div');
        overlay.className = 'weapon-cooldown-overlay';
        overlay.style.height = Math.round(pct * 100) + '%';
        slot.appendChild(overlay);
        continue;
      }
      // 槽位被清空(武器卸下)时缓存节点会脱离 DOM, 这里重新挂回
      if (overlay.parentNode !== slot) slot.appendChild(overlay);
      var h = Math.round(pct * 100) + '%';
      if (overlay.style.height !== h) overlay.style.height = h;
    }
  }

  /**
   * B8: 融合预览 — 返回属于完整融合配方的槽位索引。
   * 检查玩家是否拥有任何融合配方中的两把武器,返回其槽位索引。
   * @returns {Array<number>} slot indices that should glow
   */
  _getFusionGlowSlots() {
    var glowSlots = [];
    var sm = window.skillManager;
    var wm = window.weaponManager;
    if (!sm || !wm || !wm.weaponSlots) return glowSlots;

    // 签名缓存: 槽位 weaponId+等级 与已融合配方未变化时复用上次结果, 避免每 tick 全量扫描 FUSION_RECIPES
    var fgSig = (wm.maxWeaponSlots || 0) + ';';
    var fgLvMap = (sm.weaponLevels) ? sm.weaponLevels : null;
    var fgSlots = wm.weaponSlots;
    for (var fgi = 0; fgi < fgSlots.length; fgi++) {
      var fgs = fgSlots[fgi];
      fgSig += (fgs ? (fgs.weaponId + ':' + ((fgLvMap && fgLvMap.get(fgs.weaponId)) || 0)) : '_') + ',';
    }
    fgSig += '|';
    if (sm.fusedWeapons) {
      sm.fusedWeapons.forEach(function(fgId) { fgSig += fgId + ','; });
    }
    if (this._fusionSig === fgSig && this._fusionGlowCache) return this._fusionGlowCache;

    var recipes = GAME_CONFIG.FUSION_RECIPES;
    if (!recipes || !recipes.weapons) return glowSlots;
    var requiredLevel = recipes.requiredLevel || 5;

    for (var r = 0; r < recipes.weapons.length; r++) {
      var recipe = recipes.weapons[r];
      // 跳过已融合的配方
      if (sm.fusedWeapons && sm.fusedWeapons.has(recipe.id)) continue;

      var lvlA = sm.weaponLevels.get(recipe.ingredientA) || 0;
      var lvlB = sm.weaponLevels.get(recipe.ingredientB) || 0;

      // 检查两种材料是否达到所需等级
      if (lvlA >= requiredLevel && lvlB >= requiredLevel) {
        // 查找它们的槽位索引
        var slotA = -1;
        var slotB = -1;
        for (var i = 0; i < wm.weaponSlots.length; i++) {
          if (wm.weaponSlots[i]) {
            if (wm.weaponSlots[i].weaponId === recipe.ingredientA) slotA = i;
            if (wm.weaponSlots[i].weaponId === recipe.ingredientB) slotB = i;
          }
        }
        if (slotA >= 0) glowSlots.push(slotA);
        if (slotB >= 0) glowSlots.push(slotB);
      }
    }
    this._fusionSig = fgSig;
    this._fusionGlowCache = glowSlots;
    return glowSlots;
  }

  /**
   * 计算武器槽冷却百分比(0 = 就绪, 1 = 刚开火)。
   * 有效射速按 武器基础射速 × 攻速 × 冷却缩减 × 技能射速乘数 推导,
   * 与原内联实现一致; 射速乘数按武器 id 缓存, 避免同帧多槽重复查询技能表。
   * @param {string} wId - 武器 id
   * @param {object} slot - 武器槽运行时数据(含 fireTimer)
   * @param {object|null} stats - 玩家属性快照(由调用方每 tick 取一次)
   * @param {Map} rateCache - 本次 tick 的武器有效射速缓存
   * @returns {number} 0-1 的冷却进度
   */
  _weaponCooldownPct(wId, slot, stats, rateCache) {
    if (!slot || typeof slot.fireTimer !== 'number') return 0;
    var cfg = (typeof GAME_CONFIG !== 'undefined' && GAME_CONFIG.WEAPONS) ? GAME_CONFIG.WEAPONS[wId] : null;
    if (!cfg || !cfg.fireRate || cfg.fireRate <= 0) return 0;

    var effRate = rateCache ? rateCache.get(wId) : undefined;
    if (effRate === undefined) {
      var st = stats || (typeof weaponManager !== 'undefined' && weaponManager && typeof weaponManager._getStats === 'function'
        ? weaponManager._getStats() : null) || {};
      effRate = cfg.fireRate * (st.attackSpeed || 1);
      if (st.cooldownReduction && st.cooldownReduction > 0) {
        effRate *= (1 - Math.min(st.cooldownReduction, 0.9));
      }
      var skRef = window._skillManagerRef;
      if (skRef && typeof skRef.getWeaponFireRateMult === 'function') {
        effRate *= skRef.getWeaponFireRateMult(wId);
      }
      if (effRate < 30) effRate = 30;
      if (rateCache) rateCache.set(wId, effRate);
    }
    return 1 - Math.min(1, slot.fireTimer / effRate);
  }

  // ====================================================================
  //  HUD - 全面更新(由游戏循环调用)
  // ====================================================================

  /**
   * 轻量 HUD 刷新,仅金币/经验/等级(升级暂停时使用)。
   */
  updateHUDResources() {
    if (!game) return;
    if (typeof skillManager !== 'undefined' && skillManager) {
      this.updateLevel(skillManager.level);
      this.updateXP(skillManager.xp || 0, skillManager.xpNeeded || 100);
    }
    var goldEl = this.elGoldText;
    if (goldEl && typeof window._getInRunGold === 'function') {
      var goldVal = String(window._getInRunGold());
      if (this._goldCache !== goldVal) {
        this._goldCache = goldVal;
        goldEl.textContent = goldVal;
      }
    }
  }

  /**
   * 根据当前游戏状态更新所有 HUD 元素。
   * 增强版,处理波次、Boss、技能、武器、HP 颜色。
   */
  updateHUD() {
    if (!game || !game.player) return;
    const objective = document.getElementById('mission-objective');
    if (objective) {
      const wave = window.waveSpawner?.waveNumber || 1;
      const boss = this._hudBossRef && this._hudBossRef.active && this._hudBossRef.hp > 0;
      const text = boss ? (game.quickMission ? '最终目标 · 击破首领即可完成任务' : '首领来袭 · 留意预警区域') :
        game.quickMission ? ('先锋任务 · 第 ' + Math.min(3, wave) + '/3 波 · 首领即将到达') :
        ('波次 ' + wave + ' · 收集经验，强化战机');
      if (this._flightObjective !== text) { this._flightObjective = text; objective.textContent = text; }
    }
    var p = game.player;

    // 带颜色逻辑的 HP
    var hpPct = p.maxHp > 0 ? Math.max(0, (p.hp / p.maxHp) * 100) : 0;
    this.updateHP(p.hp, p.maxHp, p.shield || 0);
    this.updateHPColor(hpPct);

    // 分数、等级、经验、击杀、时间、连击
    this.updateScore(game.score);
    if (typeof skillManager !== 'undefined' && skillManager) {
      this.updateLevel(skillManager.level);
      this.updateXP(skillManager.xp || 0, skillManager.xpNeeded || 100);
    } else {
      this.updateLevel(p.level || 1);
      this.updateXP(p.xp || 0, p.xpNeeded || 100);
    }
    this.updateKills(game.kills);
    this.updateTime(game.gameTime / 1000);
    this.updateCombo(game.combo);

    // 金币
    var goldEl = this.elGoldText;
    if (goldEl && typeof window._getInRunGold === 'function') {
      var goldVal = String(window._getInRunGold());
      if (this._goldCache !== goldVal) {
        this._goldCache = goldVal;
        goldEl.textContent = goldVal;
      }
    }

    // ---- T31: Boss 血条(每 30 次 HUD tick 全量扫描, 其余 tick 用缓存引用) ----
    this._hudScanCounter = (this._hudScanCounter || 0) + 1;
    var needEnemyScan = this._hudScanCounter >= 30;
    if (needEnemyScan) this._hudScanCounter = 0;

    // v3.6 多 Boss 聚合血条：同屏出现 2~3 只 Boss 时合并血量并显示数量与名称
    var bossList = this._hudBossList || [];
    var bossDirty = needEnemyScan;
    if (!bossDirty) {
      for (var bi = 0; bi < bossList.length; bi++) {
        if (!bossList[bi] || !bossList[bi].active || bossList[bi].hp <= 0) { bossDirty = true; break; }
      }
    }
    if (bossDirty || bossList.length === 0) {
      bossList = [];
      if (game.enemies) {
        for (var i = 0; i < game.enemies.length; i++) {
          if (game.enemies[i].active && (game.enemies[i].isBoss || game.enemies[i].isMidBoss)) {
            bossList.push(game.enemies[i]);
          }
        }
      }
      this._hudBossList = bossList;
      this._hudBossRef = bossList[0] || null;
    }
    if (bossList.length === 1) {
      this.updateBossHP(bossList[0].bossName || '首领', bossList[0].hp, bossList[0].maxHp, true);
    } else if (bossList.length > 1) {
      var sumHp = 0, sumMax = 0, names = [];
      for (var b2 = 0; b2 < bossList.length; b2++) {
        sumHp += Math.max(0, bossList[b2].hp || 0);
        sumMax += Math.max(1, bossList[b2].maxHp || 1);
        names.push(bossList[b2].bossName || '首领');
      }
      this.updateBossHP('🔥 多重首领[' + bossList.length + '] ' + names.join(' + '), sumHp, sumMax, true);
    } else {
      this.updateBossHP('', 0, 0, false);
    }

    // v3.6 实时战术共鸣 / 协议 / 敌机进化 / DPS 轻量遥测条（差量写 DOM，零抖动）
    if (needEnemyScan) {
      var strip = document.getElementById('hud-tactical-strip');
      if (!strip && this.elHud) {
        strip = document.createElement('div');
        strip.id = 'hud-tactical-strip';
        strip.style.cssText = 'position:fixed;left:8px;top:calc(52px + env(safe-area-inset-top, 0px));z-index:120;pointer-events:none;font:600 11px/1.35 monospace;color:#d8f4ff;background:rgba(6,12,24,0.52);backdrop-filter:blur(4px);border:1px solid rgba(100,220,255,0.22);border-radius:6px;padding:3px 8px;max-width:46vw;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
        this.elHud.appendChild(strip);
      }
      if (strip) {
        var parts = [];
        var ws = window.waveSpawner;
        var wNum = (ws && ws.waveNumber) || 1;
        if (window.CombatScaling && typeof window.CombatScaling.computeEnemyEvolution === 'function') {
          var evoInfo = window.CombatScaling.computeEnemyEvolution(wNum);
          parts.push('敌机' + evoInfo.label);
        }
        var proto = window._activeProtocol;
        if (proto) parts.push(proto.icon + proto.name);
        var mut = window._activeMutator;
        if (mut) parts.push(mut.icon + mut.name);
        var synSnap = window._activeSynergySnapshot;
        if (synSnap && synSnap.active && synSnap.active.length > 0) {
          var synTags = [];
          for (var si = 0; si < synSnap.active.length; si++) {
            var aSyn = synSnap.active[si];
            synTags.push(aSyn.icon + aSyn.name.slice(0, 2) + (aSyn.tier === 2 ? 'II' : 'I'));
          }
          parts.push('共鸣:' + synTags.join(' '));
        }
        if (window.CombatRecord && typeof window.CombatRecord.getSummary === 'function') {
          var cSum = window.CombatRecord.getSummary();
          if (cSum && cSum.avgDps > 0) parts.push('DPS:' + cSum.avgDps);
        }
        var stripTxt = parts.join(' | ');
        if (this._tacticalStripCache !== stripTxt) {
          this._tacticalStripCache = stripTxt;
          strip.textContent = stripTxt;
          strip.style.display = stripTxt ? 'block' : 'none';
        }
      }
    }

    // 波次公告 — 从业已挂载的全局生成器读取。
    // 旧实现在模块作用域里探测同名标识符是否定义, 但 main.js 的生成器原本只在
    // 自身闭包内, 探测永远落空, 导致波次公告与进度条静默失效。
    var waveSpawner = window.waveSpawner || null;
    if (waveSpawner) {
      var currentWave = waveSpawner.waveNumber || 0;
      if (currentWave > 0 && currentWave !== this._lastWaveNumber) {
        this._lastWaveNumber = currentWave;
        this.showWaveAnnouncement(currentWave);
      }
    }

    // 波次进度: 敌计数仅在每 30 tick 的扫描周期内刷新, 其余 tick 用缓存计数
    if (waveSpawner && waveSpawner.waveState === 'active') {
      if (needEnemyScan || !this._waveActiveCached) {
        this._waveActiveCached = true;
        var activeEnemies = 0;
        if (game.enemies) {
          for (var e = 0; e < game.enemies.length; e++) {
            if (game.enemies[e].active && !game.enemies[e].isBoss) activeEnemies++;
          }
        }
        this._hudActiveEnemies = activeEnemies;
      }
      this.updateWaveProgress(this._hudActiveEnemies, waveSpawner.waveEnemiesTotal);
    } else {
      this._waveActiveCached = false;
      this.updateWaveProgress(0, 0);
    }

    // 技能栏 — T31: 仅 learn/unlearn(或栈数)变化时重建, 每 tick 只刷新主动技能冷却
    if (typeof skillManager !== 'undefined' && skillManager) {
      this._updateHudSkillBar(skillManager);
    }

    // 武器栏 — 带冷却的 6 槽网格
    if (typeof weaponManager !== 'undefined' && weaponManager) {
      var slotData = weaponManager.weaponSlots;

      // ——— 槽位签名缓存: 槽位 id+等级(及槽位数)未变化时复用 getSlots() 结果, 消除每 tick 数组重建 ———
      var wmLevels = (typeof skillManager !== 'undefined' && skillManager && skillManager.weaponLevels)
        ? skillManager.weaponLevels : null;
      var slotsSig = (weaponManager.maxWeaponSlots || 0) + ';';
      for (var sgI = 0; sgI < slotData.length; sgI++) {
        var sgS = slotData[sgI];
        slotsSig += (sgS ? (sgS.weaponId + ':' + ((wmLevels && wmLevels.get(sgS.weaponId)) || 0)) : '_') + ',';
      }
      if (slotsSig !== this._weaponSlotsSig) {
        this._weaponSlotsSig = slotsSig;
        this._weaponSlotsCache = weaponManager.getSlots();
      }
      var displaySlots = this._weaponSlotsCache;

      // ——— 融合发光签名缓存: 槽位/等级/已融合配方未变化时复用 _getFusionGlowSlots 结果 ———
      var fusionSig = slotsSig + '|';
      if (typeof skillManager !== 'undefined' && skillManager && skillManager.fusedWeapons) {
        skillManager.fusedWeapons.forEach(function(fId) { fusionSig += fId + ','; });
      }
      if (fusionSig !== this._fusionSig) {
        this._fusionGlowCache = this._getFusionGlowSlots();
        this._fusionSig = fusionSig;
      }

      // ——— 辅助: 计算指定武器槽位的冷却百分比 ———
      // (方法级实现 + 每 tick 复用 Map: 原实现每次 updateHUD 都新建闭包,
      //  并对每个槽位重复算攻击速度/冷却缩减/射速乘数)
      var rateCache = this._effRateScratch || (this._effRateScratch = new Map());
      rateCache.clear();
      var statsNow = (typeof weaponManager._getStats === 'function') ? weaponManager._getStats() : null;

      // 渲染槽: 静态字段按签名缓存复用, 每 tick 仅刷新 cooldownPct(冷却动画)
      var weaponSlots = this._weaponRenderSlots;
      if (!weaponSlots || weaponSlots.length !== displaySlots.length) {
        weaponSlots = [];
        for (var si0 = 0; si0 < displaySlots.length; si0++) weaponSlots.push(null);
        this._weaponRenderSlots = weaponSlots;
      }
      for (var si = 0; si < displaySlots.length; si++) {
        var s = displaySlots[si];
        var ws = weaponSlots[si];
        if (!s) {
          if (ws !== null) weaponSlots[si] = null;
          continue;
        }
        var level = (wmLevels && wmLevels.get(s.weaponId)) || 0;
        if (!ws || ws.id !== s.weaponId || ws.icon !== s.icon || ws.level !== level) {
          ws = { id: s.weaponId, icon: s.icon, level: level, cooldownPct: 0 };
          weaponSlots[si] = ws;
        }
        ws.cooldownPct = this._weaponCooldownPct(s.weaponId, slotData[si], statsNow, rateCache);
      }

      // 被动武器槽(轨道无人机等) — 复用数组, 不每 tick 分配
      var passiveSlots = this._passiveSlotsScratch || (this._passiveSlotsScratch = []);
      passiveSlots.length = 0;
      if (weaponManager.orbitals && weaponManager.orbitals.length > 0) {
        passiveSlots.push({
          icon: '🛸',
          level: 0
        });
      }

      // 多槽模式下所有已装备武器同时开火;传 null 给 activeWeaponId
      this.updateWeaponBar(weaponSlots, null, passiveSlots);
    }

    // 暂停覆盖层
    this.updatePause();

    // 增益栏
    this.updateBuffBar();

    // 低 HP 警告
    this.updateLowHpWarning();

    // 一次性道具栏
    this.updateActiveItemBar();
  }

  // ====================================================================
  //  HUD - 一次性道具栏 (3 格, 快捷键 Q/E/7/8/9)
  // ====================================================================

  /**
   * 渲染一次性道具栏:图标/数量/冷却遮罩。
   * 读取 window.ActiveItemManager(由并行任务实现);无运行时 API 时
   * 降级隐藏道具栏,不抛错。
   */
  updateActiveItemBar() {
    var bar = this.elItemBar;
    if (!bar) return;
    var mgr = window.ActiveItemManager;
    if (!mgr || typeof mgr.use !== 'function' || typeof mgr.isOnCooldown !== 'function') {
      bar.style.display = 'none';
      return;
    }
    var slots = this._readActiveItemSlots(mgr);
    if (!slots) {
      bar.style.display = 'none';
      return;
    }
    bar.style.display = 'flex';

    // 道具配置索引(图标/名称/冷却总时长)
    var itemMap = {};
    if (typeof GAME_CONFIG !== 'undefined' && GAME_CONFIG.ACTIVE_ITEMS) {
      var items = GAME_CONFIG.ACTIVE_ITEMS;
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        if (it && it.id) itemMap[it.id] = it;
      }
    }

    var slotEls = bar.querySelectorAll('.hud-item-slot');
    for (var si = 0; si < slotEls.length; si++) {
      this._syncActiveItemSlot(slotEls[si], si, slots[si], mgr, itemMap);
    }
  }

  /** 读取道具槽数据:优先 slots 数组,兼容 getSlots()/inventory。 */
  _readActiveItemSlots(mgr) {
    if (Array.isArray(mgr.slots)) return mgr.slots;
    if (typeof mgr.getSlots === 'function') {
      var s = mgr.getSlots();
      if (Array.isArray(s)) return s;
    }
    if (Array.isArray(mgr.inventory)) return mgr.inventory;
    return null;
  }

  /** 增量同步单个道具槽(仅在值变化时写 DOM)。 */
  _syncActiveItemSlot(slotEl, idx, entry, mgr, itemMap) {
    var item = null;
    var count = 0;
    var rawIcon = '';
    if (entry) {
      var id = entry.itemId || entry.id || entry.item || entry.key;
      if (typeof id === 'string') {
        item = itemMap[id] || { id: id, name: '一次性道具', icon: entry.icon || '🎯' };
        if (!item.icon) item.icon = '🎯';
      }
      if (typeof entry.count === 'number') count = entry.count;
      else if (typeof entry.qty === 'number') count = entry.qty;
      rawIcon = entry.icon || '';
    }

    var iconEl = slotEl.querySelector('.item-icon');
    var ic = (item && item.icon) ? item.icon : (rawIcon || '');
    if (iconEl && iconEl.textContent !== ic) iconEl.textContent = ic;

    var countEl = slotEl.querySelector('.item-count');
    var ct = (item && count > 0) ? String(count) : '';
    if (countEl && countEl.textContent !== ct) countEl.textContent = ct;

    slotEl.classList.toggle('item-empty', !item);
    var onCd = this._activeItemCooldownPct(mgr, idx, item) > 0;
    slotEl.classList.toggle('item-ready', !!item && !onCd);

    // 全中文 tooltip(名称/数量/描述 + 冷却剩余)
    var cooldownSec = 0;
    if (item) {
      if (onCd) {
        var pct = this._activeItemCooldownPct(mgr, idx, item);
        var total = (item.cooldownMs) || 20000;
        cooldownSec = Math.ceil((pct * total) / 1000);
      }
      var tip = item.name || '一次性道具';
      if (count > 0) tip += ' ×' + count;
      if (item.desc) tip += '\n' + item.desc;
      if (cooldownSec > 0) tip += '\n冷却中 ' + cooldownSec + ' 秒';
      if (slotEl.title !== tip) slotEl.title = tip;
    } else if (slotEl.title !== '一次性道具') {
      slotEl.title = '一次性道具';
    }

    // 冷却遮罩(自下而上覆盖)
    var cdEl = slotEl.querySelector('.item-cooldown-overlay');
    if (cdEl) {
      var cdPct = this._activeItemCooldownPct(mgr, idx, item);
      var h = Math.round(cdPct * 100);
      if (cdEl.style.height !== h + '%') cdEl.style.height = h + '%';
    }
  }

  /** 冷却进度(0-1):isOnCooldown 返回数字=剩余毫秒,布尔=true 满格。 */
  _activeItemCooldownPct(mgr, idx, item) {
    if (!mgr || typeof mgr.isOnCooldown !== 'function') return 0;
    var cd = mgr.isOnCooldown(idx);
    if (typeof cd === 'number') {
      var total = (item && item.cooldownMs) || 20000;
      if (total <= 0) return cd > 0 ? 1 : 0;
      return Math.max(0, Math.min(1, cd / total));
    }
    return cd ? 1 : 0;
  }

  /**
   * 切换局内状态 / DPS 面板(工具栏 C 键)。
   */
  toggleStatusPanel() {
    var panel = this.elStatusPanel;
    if (!panel) return;
    if (panel.style.display === 'flex') {
      this.closeStatusPanel();
      return;
    }
    this._statusWasPaused = !!window.game?.isPaused;
    if (window.game) window.game.pause();
    if (this.elStatusContent) this.showDpsStats(this.elStatusContent);
    panel.style.display = 'flex';
    var self = this;
    if (!this._statusEscHandler) {
      this._statusEscHandler = function(e) {
        if (!e.repeat && e.key === 'Escape') { e.preventDefault(); self.closeStatusPanel(); }
      };
    }
    document.addEventListener('keydown', this._statusEscHandler);
  }

  closeStatusPanel() {
    var panel = this.elStatusPanel;
    if (panel) panel.style.display = 'none';
    if (window.game && this._statusWasPaused === false && window.game.isPaused) window.game.resume();
    this._statusWasPaused = undefined;
    if (this._statusEscHandler) {
      document.removeEventListener('keydown', this._statusEscHandler);
    }
  }

  // ====================================================================
  //  DPS 统计面板 — 暂停时显示武器伤害明细
  // ====================================================================
  showDpsStats(container) {
    if (!container) return;
    var wm = (typeof weaponManager !== 'undefined') ? weaponManager : null;
    var cfg = GAME_CONFIG;

    // v4.1 战中星域战术总览块（协议 / 敌机进化 / 激活共鸣 / 实时遥测）
    var tacticalHtml = this._buildTacticalOverviewHtml();

    if (!wm || !wm._dpsData || Object.keys(wm._dpsData).length === 0) {
      container.innerHTML = tacticalHtml + '<div class="pause-sub-empty">暂无武器伤害数据（继续游戏以收集）</div>';
      return;
    }

    var totalDmg = 0;
    var entries = [];
    for (var wId in wm._dpsData) {
      if (!wm._dpsData.hasOwnProperty(wId)) continue;
      var dmg = wm._dpsData[wId];
      totalDmg += dmg;
      var weaponCfg = cfg.WEAPONS ? cfg.WEAPONS[wId] : null;
      entries.push({
        id: wId,
        name: weaponCfg ? weaponCfg.name : wId,
        icon: weaponCfg ? (weaponCfg.icon || '🔫') : '🔫',
        damage: dmg
      });
    }

    if (totalDmg <= 0) {
      container.innerHTML = '<div class="pause-sub-empty">暂无伤害数据</div>';
      return;
    }

    entries.sort(function (a, b) { return b.damage - a.damage; });

    var html = '';
    var maxDmg = entries[0].damage;

    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      var barPct = maxDmg > 0 ? (e.damage / maxDmg) * 100 : 0;
      var totalPct = totalDmg > 0 ? ((e.damage / totalDmg) * 100).toFixed(1) : '0.0';
      var dmgLabel = e.damage >= 1000000 ? (e.damage / 1000000).toFixed(1) + 'M' :
                     e.damage >= 1000 ? (e.damage / 1000).toFixed(0) + 'K' :
                     Math.floor(e.damage).toString();

      html += '<div class="dps-item">' +
        '<span class="dps-icon">' + e.icon + '</span>' +
        '<div class="dps-info">' +
          '<div class="dps-name">' + e.name + '</div>' +
          '<div class="dps-bar-track">' +
            '<div class="dps-bar-fill" style="width:' + barPct + '%"></div>' +
          '</div>' +
        '</div>' +
        '<div class="dps-num">' + dmgLabel +
          '<div class="dps-pct">' + totalPct + '%</div>' +
        '</div>' +
      '</div>';
    }

    var totalLabel = totalDmg >= 1000000 ? (totalDmg / 1000000).toFixed(1) + 'M' :
                     totalDmg >= 1000 ? (totalDmg / 1000).toFixed(0) + 'K' :
                     Math.floor(totalDmg).toString();
    html += '<div class="dps-total">总伤害输出: <span>' + totalLabel + '</span></div>';

    container.innerHTML = tacticalHtml + html;
  }

  _buildTacticalOverviewHtml() {
    var rows = [];
    var ws = window.waveSpawner;
    var wNum = (ws && ws.waveNumber) || 1;
    if (window.CombatScaling && typeof window.CombatScaling.computeEnemyEvolution === 'function') {
      var evo = window.CombatScaling.computeEnemyEvolution(wNum);
      var armor = typeof window.CombatScaling.computeEnemyWaveArmor === 'function'
        ? Math.round(window.CombatScaling.computeEnemyWaveArmor(wNum) * 100)
        : 0;
      rows.push('<div class="tac-row"><span>敌机进化</span><strong style="color:' + (evo.badgeColor || '#ffdd55') + '">第' + evo.rank + '阶 · 减伤 ' + armor + '%</strong></div>');
    }
    var proto = window._activeProtocol;
    if (proto) {
      rows.push('<div class="tac-row"><span>星域协议</span><strong style="color:#66eeff">' + proto.icon + ' ' + proto.name + '</strong></div>');
    }
    var mut = window._activeMutator;
    if (mut) {
      rows.push('<div class="tac-row"><span>星域异变</span><strong style="color:#ff99dd">' + mut.icon + ' ' + mut.name + '</strong></div>');
    }
    var synSnap = window._activeSynergySnapshot;
    if (synSnap && synSnap.active && synSnap.active.length > 0) {
      var synHtml = [];
      for (var i = 0; i < synSnap.active.length; i++) {
        var s = synSnap.active[i];
        synHtml.push(s.icon + s.name + (s.tier === 2 ? '二阶' : '一阶'));
      }
      rows.push('<div class="tac-row"><span>激活共鸣</span><strong style="color:#ffdd66">' + synHtml.join(' · ') + '</strong></div>');
    }
    if (window.CombatRecord && typeof window.CombatRecord.getSummary === 'function') {
      var rec = window.CombatRecord.getSummary();
      if (rec) {
        rows.push('<div class="tac-row"><span>战局遥测</span><strong style="color:#88ffbb">均伤 ' + (rec.avgDps || 0) + '/秒 · 峰值 ' + (rec.peakDps || 0) + ' · 擦弹 ' + (rec.grazes || 0) + '</strong></div>');
      }
    }
    if (rows.length === 0) return '';
    return '<div class="tactical-overview-card" style="margin-bottom:10px;padding:8px 10px;border-radius:8px;background:rgba(10,18,36,0.78);border:1px solid rgba(100,220,255,0.25);font-size:12px;line-height:1.65;">' + rows.join('') + '</div>';
  }

  // ====================================================================
  //  增益/减益状态栏 — 用倒计时环渲染活跃增益
  // ====================================================================
  updateBuffBar() {
    if (!this.elBuffBar) return;
    var buffMgr = (typeof buffManager !== 'undefined') ? buffManager : null;
    if (!buffMgr) {
      this.elBuffBar.innerHTML = '';
      this._buffBarCache = '';
      return;
    }

    var items = this._buffBarItems || (this._buffBarItems = []);
    var itemCache = this._buffBarItemCache || (this._buffBarItemCache = Object.create(null));
    var keyParts = this._buffBarKeyParts || (this._buffBarKeyParts = []);
    items.length = 0;
    keyParts.length = 0;
    buffMgr.activeBuffs.forEach(function (buff, type) {
      var cfg = buff.config;
      var remaining = Math.max(0, buff.remaining);
      var duration = Math.max(0.001, buff.duration);
      var pct = Math.max(0, Math.min(100, Math.round(remaining / duration * 100)));
      var isDebuff = (cfg.type === 'debuff' ||
        ['poison', 'speedDown', 'damageDown', 'blind', 'curse', 'reverseControl'].indexOf(type) >= 0);
      var icon = cfg.icon || cfg.emoji || '💠';
      var item = itemCache[type];
      if (!item) item = itemCache[type] = { type: type, icon: icon, pct: pct, isDebuff: isDebuff };
      item.icon = icon;
      item.pct = pct;
      item.isDebuff = isDebuff;
      items.push(item);
      keyParts.push(type, icon, pct, isDebuff ? 1 : 0);
    });

    // 百分比精度已足够表达倒计时,复用快照并避免每 tick stringify 临时对象数组。
    var cacheKey = keyParts.join('|');
    if (!this._buffBarDirty && this._buffBarCache === cacheKey) return;
    this._buffBarDirty = false;
    this._buffBarCache = cacheKey;

    var bar = this.elBuffBar;
    while (bar.children.length > items.length) {
      bar.removeChild(bar.lastChild);
    }
    while (bar.children.length < items.length) {
      var shell = document.createElement('div');
      shell.className = 'buff-icon';
      var shellCanvas = document.createElement('canvas');
      shellCanvas.width = 32;
      shellCanvas.height = 32;
      shell.appendChild(shellCanvas);
      var shellSpan = document.createElement('span');
      shellSpan.style.cssText = 'position:relative;z-index:1';
      shell.appendChild(shellSpan);
      bar.appendChild(shell);
    }

    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var div = bar.children[i];
      div.className = 'buff-icon' + (item.isDebuff ? ' debuff' : '');
      var typeZh = (window.STG_I18N && window.STG_I18N.BUFF_ZH && window.STG_I18N.BUFF_ZH[item.type]) || item.type;
      div.title = typeZh + ' (' + item.pct + '%)';

      // CSS 锥形渐变环(取代逐帧画布环形绘制)
      div.style.setProperty('--ring-pct', item.pct + '%');
      div.style.setProperty('--ring-color', item.isDebuff ? '#ff4444' : '#44ff44');

      var span = div.querySelector('span');
      if (span) span.textContent = item.icon;
    }
  }

  // ====================================================================
  //  低 HP 警告 — 红色屏幕边缘脉冲
  // ====================================================================
  updateLowHpWarning() {
    if (!this.elLowHpWarning) return;
    if (!game || !game.player) return;

    var p = game.player;
    var ratio = p.maxHp > 0 ? p.hp / p.maxHp : 1;

    // 段位缓存: 高血量/警告/危险三态, 只在跨段时改 classList(每 HUD tick 调用)
    var state = ratio < 0.15 ? 2 : (ratio < 0.3 ? 1 : 0);
    if (this._lowHpState === state) return;
    this._lowHpState = state;

    if (state > 0) {
      this.elLowHpWarning.classList.add('active');
      this.elLowHpWarning.classList.toggle('critical', state === 2);
      this._lowHpActive = true;
      this._lowHpCritical = state === 2;
    } else {
      this.elLowHpWarning.classList.remove('active');
      this.elLowHpWarning.classList.remove('critical');
      this._lowHpActive = false;
      this._lowHpCritical = false;
    }
  }

  // ====================================================================
  //  升级覆盖层
  // ====================================================================

  /**
   * 安全转义描述文本并高亮核心数值（+15% / -20% / x1.5 / 3次 / 2.5秒），
   * 让升级选卡与商店卡片可在 0.5 秒内一眼扫清增益。
   */
  _formatRichDesc(rawText) {
    const safe = String(rawText || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
    return safe.replace(
      /([+\-]\d+(?:\.\d+)?%?|[x×]\d+(?:\.\d+)?|\d+(?:\.\d+)?(?:%|秒|次|发|层|格))/g,
      '<span class="stat-hl">$1</span>'
    );
  }

  showLevelUp(choices, onSelect) {
    const container = this.elSkillChoices;
    if (!container) return;

    // 防止连续调用 showLevelUp 时残留旧的键盘监听器
    if (this._levelUpKeyHandler) {
      document.removeEventListener('keydown', this._levelUpKeyHandler);
      this._levelUpKeyHandler = null;
    }

    // 暴露富文本高亮工具供商店卡片复用
    if (!window._formatRichDesc) {
      window._formatRichDesc = this._formatRichDesc.bind(this);
    }

    // 构建选择卡片(技能与武器)
    container.innerHTML = '';
    for (let i = 0; i < choices.length; i++) {
      const item = choices[i];
      const isWeapon = item._choiceType === 'weapon';
      const data = item._data;

      const card = document.createElement('div');
      card.className = 'skill-card rarity-' + (data.rarity || 'common');
      // 交错入场(CSS 动画 + 每卡片延迟)
      card.style.animationDelay = (i * 60) + 'ms';
      if (isWeapon) {
        card.classList.add('weapon-card');
        // 添加子弹颜色点缀
        card.style.borderColor = data.bulletColor || '#fff';
      }

      // 按键徽章(1/2/3/...)
      const keyBadge = document.createElement('div');
      keyBadge.className = 'skill-key-badge';
      keyBadge.textContent = String(i + 1);
      card.appendChild(keyBadge);

      // 图标行
      const iconEl = document.createElement('div');
      iconEl.className = 'skill-icon';
      iconEl.textContent = data.icon || '';
      card.appendChild(iconEl);

      // 名称
      const nameEl = document.createElement('div');
      nameEl.className = 'skill-name';
      if (isWeapon) {
        const curLvl = item._currentLevel || 0;
        const nextLvl = item._nextLevel || 1;
        const upgradeCfg = GAME_CONFIG.WEAPON_UPGRADE;
        const lvlLabel = upgradeCfg && upgradeCfg.descriptions ? upgradeCfg.descriptions[nextLvl] : '';
        if (curLvl === 0) {
          nameEl.textContent = data.name;
        } else {
          nameEl.textContent = data.name + ' ' + lvlLabel;
        }
      } else {
        nameEl.textContent = data.name || data.id;
        // 为已学习技能显示堆叠指示
        if (item._stackCount > 0) {
          nameEl.textContent += ' · 第' + (item._stackCount + 1) + '层';
        }
      }
      card.appendChild(nameEl);

      // 描述（数值高亮）
      const descEl = document.createElement('div');
      descEl.className = 'skill-desc';
      if (isWeapon) {
        descEl.innerHTML = this._formatRichDesc(data.description || '');
        // 为已拥有武器显示升级预览
        if (item._currentLevel > 0) {
          const upgradeCfg = GAME_CONFIG.WEAPON_UPGRADE;
          if (upgradeCfg) {
            const curLvl = item._currentLevel;
            const nextLvl = item._nextLevel;
            const dmgCur = upgradeCfg.damageMult[curLvl] || 1;
            const dmgNext = upgradeCfg.damageMult[nextLvl] || dmgCur;
            const rateCur = upgradeCfg.fireRateMult[curLvl] || 1;
            const rateNext = upgradeCfg.fireRateMult[nextLvl] || rateCur;
            const upgradeText = '伤害 x' + dmgNext.toFixed(2) + ' | 射速 x' + rateNext.toFixed(2);
            const upgradeEl = document.createElement('div');
            upgradeEl.className = 'weapon-upgrade-info';
            upgradeEl.innerHTML = this._formatRichDesc(upgradeText);
            descEl.appendChild(upgradeEl);
          }
        }
      } else {
        descEl.innerHTML = this._formatRichDesc(data.description || '');
      }
      card.appendChild(descEl);

      // v3.8 战术羁绊共鸣预览徽章（最多展示 2 条，即将激活时高亮提示）
      if (window.SynergySystem && typeof window.SynergySystem.previewItemSynergies === 'function') {
        const synTags = window.SynergySystem.previewItemSynergies(data.id || '', window._activeSynergySnapshot || null);
        if (synTags && synTags.length > 0) {
          const synWrap = document.createElement('div');
          synWrap.className = 'synergy-pill-row';
          for (let st = 0; st < Math.min(2, synTags.length); st++) {
            const tag = synTags[st];
            const pill = document.createElement('span');
            pill.className = 'synergy-pill' + (tag.willUnlockTier > 0 ? ' will-unlock' : '');
            pill.style.borderColor = tag.color;
            pill.textContent = tag.willUnlockTier > 0
              ? tag.icon + ' ' + tag.name + ' · ✨激活' + (tag.willUnlockTier === 2 ? 'II' : 'I') + '阶'
              : tag.icon + ' ' + tag.name + ' (' + tag.currentCount + '/' + tag.targetThreshold + ')';
            synWrap.appendChild(pill);
          }
          card.appendChild(synWrap);
        }
      }

      // 类型徽章(用于武器)
      if (isWeapon) {
        const typeEl = document.createElement('div');
        typeEl.className = 'skill-type ' + (item._currentLevel > 0 ? 'weapon-upgrade' : 'weapon-new');
        typeEl.textContent = item._currentLevel > 0 ? '⬆️ 升级武器' : '🆕 新武器';
        card.appendChild(typeEl);
      }

      // 堆叠徽章(用于已学习技能)
      if (!isWeapon && item._stackCount > 0) {
        const stackEl = document.createElement('div');
        stackEl.className = 'skill-type stack-badge';
        stackEl.textContent = '📈 堆叠第' + (item._stackCount + 1) + '层';
        card.appendChild(stackEl);
      }

      // 稀有度标签
      const rarityEl = document.createElement('div');
      rarityEl.className = 'skill-rarity';
      rarityEl.textContent = this._rarityLabel(data.rarity);
      card.appendChild(rarityEl);

      // 点击处理器: 传回完整物品对象(带防刷)
      card.addEventListener('click', (function(selectedItem) {
        return function() {
          if (card.classList.contains('disabled')) return;
          card.classList.add('disabled');
          setTimeout(function() {
            card.classList.remove('disabled');
          }, 500);
          if (typeof onSelect === 'function') {
            onSelect(selectedItem);
          }
        };
      })(item));

      container.appendChild(card);
    }

    // 键盘快捷键选择（1~N，支持 3/4 选卡）和 ESC 阻止
    var maxKey = String(Math.min(9, choices.length));
    var keyHandler = function(e) {
      if (e.repeat || e.defaultPrevented || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable) return;
      if (e.key >= '1' && e.key <= maxKey) {
        var idx = parseInt(e.key, 10) - 1;
        var cards = container.querySelectorAll('.skill-card');
        if (cards[idx]) cards[idx].click();
      }
      // 阻止ESC关闭弹窗
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    document.addEventListener('keydown', keyHandler);
    this._levelUpKeyHandler = keyHandler;

    // 以 flex 显示覆盖层
    if (this.elLevelUp) this.elLevelUp.style.display = 'flex';
  }

  hideLevelUp() {
    if (this._levelUpKeyHandler) {
      document.removeEventListener('keydown', this._levelUpKeyHandler);
      this._levelUpKeyHandler = null;
    }
    if (this.elLevelUp) this.elLevelUp.style.display = 'none';
  }

  // ====================================================================
  //  融合 UI
  // ====================================================================

  /**
   * 显示融合通知横幅。
   * @param {Array} fusions - 可用融合对象数组 { type, recipe }
   */
  showFusionNotification(fusions) {
    if (!this.elFusionNotification || !fusions || fusions.length === 0) return;

    // 为点击处理器存储融合列表
    this._currentFusions = fusions;

    var desc = '';
    for (var i = 0; i < fusions.length; i++) {
      var f = fusions[i];
      if (i > 0) desc += ' | ';
      desc += f.recipe.icon + ' ' + f.recipe.name;
    }
    if (this.elFusionDesc) this.elFusionDesc.textContent = '点击融合: ' + desc;
    this.elFusionNotification.style.display = 'block';

    // 8 秒后自动隐藏
    if (this._fusionNotificationTimer) clearTimeout(this._fusionNotificationTimer);
    this._fusionNotificationTimer = setTimeout(() => {
      this.hideFusionNotification();
    }, 8000);
  }

  /**
   * 隐藏融合通知横幅。
   */
  hideFusionNotification() {
    if (this.elFusionNotification) this.elFusionNotification.style.display = 'none';
    if (this._fusionNotificationTimer) {
      clearTimeout(this._fusionNotificationTimer);
      this._fusionNotificationTimer = null;
    }
  }

  /**
   * 处理融合通知横幅的点击。
   * 为第一个可用融合显示融合确认覆盖层。
   */
  _onFusionNotificationClick() {
    var fusions = this._currentFusions;
    if (!fusions || fusions.length === 0) return;

    // 隐藏通知
    this.hideFusionNotification();

    // 暂停游戏
    if (window.game) window.game.pause();

    // 为第一个可用融合显示融合确认
    var fusion = fusions[0];
    var recipe = fusion.recipe;
    var self = this;

    this.showFusionConfirm(recipe, function onConfirm() {
      // 通过回调执行融合
      if (typeof self.onFusionExecute === 'function') {
        self.onFusionExecute(fusion);
      }
      // 恢复游戏
      if (window.game) window.game.resume();
    }, function onCancel() {
      // 恢复游戏 on cancel
      if (window.game) window.game.resume();
    });
  }

  /**
   * 将融合卡片加入升级选项。
   * 当存在可用融合时,在显示升级覆盖层前调用。
   * @param {Array} fusions - 可用融合对象数组 { type, recipe }
   * @param {HTMLElement} container - 技能选项容器
   */
  addFusionCards(fusions, container, onSelect) {
    if (!fusions || fusions.length === 0 || !container) return;

    for (var i = 0; i < fusions.length; i++) {
      var fusion = fusions[i];
      var recipe = fusion.recipe;

      var card = document.createElement('div');
      card.className = 'skill-card fusion-card rarity-legendary';
      card.setAttribute('data-fusion-id', recipe.id);
      card.setAttribute('data-fusion-type', fusion.type);

      // 图标
      var iconEl = document.createElement('div');
      iconEl.className = 'skill-icon';
      iconEl.textContent = recipe.icon;
      card.appendChild(iconEl);

      // 名称
      var nameEl = document.createElement('div');
      nameEl.className = 'skill-name';
      nameEl.textContent = '🔮 ' + recipe.name;
      card.appendChild(nameEl);

      // 描述
      var descEl = document.createElement('div');
      descEl.className = 'skill-desc';
      descEl.textContent = recipe.description;
      card.appendChild(descEl);

      // 材料
      var ingredEl = document.createElement('div');
      ingredEl.className = 'fusion-ingredients';
      ingredEl.textContent = '⚡ 点击融合';
      card.appendChild(ingredEl);

      // 类型徽章
      var typeEl = document.createElement('div');
      typeEl.className = 'skill-type';
      typeEl.textContent = '✨ 融合';
      card.appendChild(typeEl);

      // 稀有度标签
      var rarityEl = document.createElement('div');
      rarityEl.className = 'skill-rarity';
      rarityEl.textContent = '传说';
      card.appendChild(rarityEl);

      // 创建与 onSelect 回调兼容的融合物品对象
      var fusionItem = {
        _choiceType: 'fusion',
        _fusionType: fusion.type,
        _recipe: recipe,
        _data: { id: recipe.result, name: recipe.name, rarity: 'legendary' }
      };

      // 使用 onSelect 回调的点击处理器(与普通卡片相同模式)
      card.addEventListener('click', (function(selectedItem) {
        return function() {
          if (typeof onSelect === 'function') {
            onSelect(selectedItem);
          }
        };
      })(fusionItem));

      container.appendChild(card);
    }
  }

  /**
   * 显示融合确认覆盖层。
   * @param {object} recipe - 融合配方
   * @param {Function} onConfirm - 确认时的回调
   * @param {Function} onCancel - 取消时的回调
   * @param {string} [previewHTML] - T35: 可选结果数值预览 HTML(插入描述下方)
   */
  showFusionConfirm(recipe, onConfirm, onCancel, previewHTML) {
    // 创建覆盖层
    var overlay = document.createElement('div');
    var uiRoot = this._getUiOverlay();
    overlay.className = 'confirm-overlay';

    var title = document.createElement('div');
    title.className = 'confirm-title';
    title.textContent = '🔮 融合确认';
    overlay.appendChild(title);

    var name = document.createElement('div');
    name.className = 'confirm-name';
    name.textContent = recipe.icon + ' ' + recipe.name;
    overlay.appendChild(name);

    var desc = document.createElement('div');
    desc.className = 'confirm-desc';
    desc.textContent = recipe.description;
    overlay.appendChild(desc);

    // T35: 结果数值预览
    if (previewHTML) {
      var preview = document.createElement('div');
      preview.className = 'confirm-preview';
      preview.innerHTML = previewHTML;
      overlay.appendChild(preview);
    }

    var btnRow = document.createElement('div');
    btnRow.className = 'confirm-btn-row';

    var btnConfirm = document.createElement('button');
    btnConfirm.className = 'menu-btn highlight confirm-btn';
    btnConfirm.textContent = '确认融合';
    btnConfirm.addEventListener('click', function() {
      uiRoot.removeChild(overlay);
      if (typeof onConfirm === 'function') onConfirm();
    });
    btnRow.appendChild(btnConfirm);

    var btnCancel = document.createElement('button');
    btnCancel.className = 'menu-btn';
    btnCancel.textContent = '取消';
    btnCancel.addEventListener('click', function() {
      uiRoot.removeChild(overlay);
      if (typeof onCancel === 'function') onCancel();
    });
    btnRow.appendChild(btnCancel);

    overlay.appendChild(btnRow);
    uiRoot.appendChild(overlay);
  }

  // ====================================================================
  _rarityLabel(rarity) {
    const labels = {
      common: '普通',
      uncommon: '稀有',
      rare: '罕见',
      epic: '史诗',
      legendary: '传说'
    };
    return labels[rarity] || rarity || '';
  }

  // ====================================================================
  //  游戏结束界面
  // ====================================================================

  /**
   * 显示结算面板,统计逐条出现。
   * 新个人纪录以金色高亮。
   * @param {object} stats - { score, kills, level, time, maxCombo, faction, goldEarned, bossKills, wave }
   * @param {Function} onRestart - 重新游玩的回调
   * @param {Function} onMenu - 返回菜单的回调
   */
  showGameOver(stats, onRestart, onMenu) {
    document.getElementById('game-over')?.classList.toggle('mission-won', !!stats.missionWon);
    const title = document.querySelector('#game-over .settlement-title');
    const subtitle = document.querySelector('#game-over .settlement-subtitle');
    if (title) title.textContent = stats.missionWon ? '航行任务完成' : '游戏结束';
    if (subtitle) subtitle.textContent = stats.quickMission
      ? (stats.missionWon ? '首领击破 · 返航成功' : '先锋任务未完成 · 再试一次')
      : '战斗结算';
    // 为分享存储回调
    this._lastStats = stats;

    // Populate final score (b24: count-up 动画)
    if (this.elFinalScore) {
      var scoreTarget = stats.score || 0;
      var scoreEl = this.elFinalScore;
      scoreEl.textContent = '0';
      var scoreDur = 900;
      var scoreStart = null;
      var scoreEase = function (t) { return 1 - Math.pow(1 - t, 3); };
      var scoreStep = function (ts) {
        if (scoreStart === null) scoreStart = ts;
        var p = Math.min((ts - scoreStart) / scoreDur, 1);
        scoreEl.textContent = String(Math.round(scoreTarget * scoreEase(p)));
        if (p < 1) requestAnimationFrame(scoreStep);
      };
      requestAnimationFrame(scoreStep);
    }

    // 显示获得的金币
    if (this.elStarCoinEarned) {
      var earned = stats.goldEarned || 0;
      if (earned > 0) {
        this.elStarCoinEarned.textContent = '💰 +' + earned + ' 金币';
        this.elStarCoinEarned.style.display = 'block';
      } else {
        this.elStarCoinEarned.style.display = 'none';
      }
    }

    // 从排行榜加载个人最佳纪录
    var best = this._getPersonalBests();

    // 构建统计行数据
    var statRows = [
      { key: 'kills',       icon: '💀', label: '击杀数',   value: stats.kills || 0,      format: 'int' },
      { key: 'goldEarned',  icon: '💰', label: '获得金币', value: stats.goldEarned || 0, format: 'int' },
      { key: 'level',       icon: '⬆️', label: '等级',     value: stats.level || 1,      format: 'int' },
      { key: 'time',        icon: '⏱️', label: '生存时间', value: Math.floor((stats.time || 0) / 1000),       format: 'time' },
      { key: 'bossKills',   icon: '👑', label: '首领击杀', value: stats.bossKills || 0,  format: 'int' },
      { key: 'maxCombo',    icon: '🔥', label: '最大连击', value: stats.maxCombo || 0,   format: 'int' },
      { key: 'wave',        icon: '🌊', label: '到达波次', value: stats.wave || 0,       format: 'int' },
      { key: 'faction',     icon: '🎯', label: '流派',     value: stats.faction || '--',  format: 'text' },
    ];

    // 构建结算统计容器
    var container = this.elSettlementStats || document.getElementById('settlement-stats');
    if (container) {
      container.innerHTML = '';
      for (var i = 0; i < statRows.length; i++) {
        var row = statRows[i];
        var isRecord = this._isRecord(row.key, row.value, best, stats);

        var rowEl = document.createElement('div');
        rowEl.className = 'stat-row' + (isRecord ? ' is-record' : '');

        var labelEl = document.createElement('span');
        labelEl.className = 'stat-label';
        labelEl.textContent = row.icon + ' ' + row.label;

        var valueEl = document.createElement('span');
        valueEl.className = 'stat-value';
        if (row.format === 'time') {
          valueEl.textContent = this._formatTime(row.value);
        } else if (row.format === 'text') {
          valueEl.textContent = row.value;
        } else {
          valueEl.textContent = row.value;
        }

        if (isRecord) {
          var badge = document.createElement('span');
          badge.className = 'record-badge';
          badge.textContent = '新!';
          valueEl.appendChild(badge);
        }

        rowEl.appendChild(labelEl);
        rowEl.appendChild(valueEl);
        container.appendChild(rowEl);
      }

      // v3.5 战绩评级、勋章与高阶战斗遥测展示
      if (window.CombatRecord && typeof window.CombatRecord.commitRunToCareer === 'function') {
        try {
          window.CombatRecord.updateSnapshot({
            wave: stats.wave || 1,
            maxCombo: stats.maxCombo || 0,
            score: stats.score || 0,
          });
          var recRes = window.CombatRecord.commitRunToCareer();
          var sum = recRes.summary;
          var career = recRes.career;
          var banner = document.createElement('div');
          banner.className = 'stat-row combat-rank-banner';
          banner.style.borderTop = '1px solid rgba(255,255,255,0.18)';
          banner.style.paddingTop = '6px';
          banner.style.marginTop = '4px';
          var rLabel = document.createElement('span');
          rLabel.className = 'stat-label';
          rLabel.textContent = '🏅 战斗评级 (历史最高 ' + career.bestRank + ')';
          var rVal = document.createElement('span');
          rVal.className = 'stat-value';
          rVal.style.color = sum.rankColor;
          rVal.style.fontWeight = 'bold';
          rVal.textContent = sum.rank + '  (总伤害 ' + Math.round(sum.telemetry.totalDamageDealt) + ' · 均伤 ' + (sum.avgDps || 0) + '/秒 · 峰值 ' + sum.telemetry.peakDps + ')';
          banner.appendChild(rLabel);
          banner.appendChild(rVal);
          container.appendChild(banner);

          // v4.4 局末战术复盘明细（擦弹/技能/承伤减免/协议与异变）
          var recapRow = document.createElement('div');
          recapRow.className = 'stat-row combat-tactical-recap';
          var tLabel = document.createElement('span');
          tLabel.className = 'stat-label';
          tLabel.textContent = '📊 战术复盘';
          var tParts = [
            '擦弹 ' + (sum.telemetry.grazeCount || 0),
            '技能 ' + (sum.telemetry.skillsCast || 0),
            '减免 ' + Math.round(sum.telemetry.damageMitigated || 0)
          ];
          if (window._activeProtocol) tParts.push(window._activeProtocol.icon + window._activeProtocol.name);
          if (window._activeMutator) tParts.push(window._activeMutator.icon + window._activeMutator.name);
          var tVal = document.createElement('span');
          tVal.className = 'stat-value';
          tVal.style.color = '#99e6ff';
          tVal.textContent = tParts.join(' · ');
          recapRow.appendChild(tLabel);
          recapRow.appendChild(tVal);
          container.appendChild(recapRow);

          if (sum.medals && sum.medals.length > 0) {
            var medalRow = document.createElement('div');
            medalRow.className = 'stat-row combat-medals-row';
            var mLabel = document.createElement('span');
            mLabel.className = 'stat-label';
            mLabel.textContent = '🎖️ 本局勋章';
            var mVal = document.createElement('span');
            mVal.className = 'stat-value';
            mVal.textContent = sum.medals.map(function (m) { return m.icon + m.title; }).join('  ');
            medalRow.appendChild(mLabel);
            medalRow.appendChild(mVal);
            container.appendChild(medalRow);
          }
        } catch (e) { /* 战绩展示异常不阻塞结算 */ }
      }
    }

    // 绑定按钮
    if (this.elBtnRestart) {
      this.elBtnRestart.onclick = function() {
        if (typeof onRestart === 'function') onRestart();
      };
    }
    if (this.elBtnMenu) {
      this.elBtnMenu.onclick = function() {
        if (typeof onMenu === 'function') onMenu();
      };
    }
    if (this.elBtnShare) {
      this.elBtnShare.onclick = function() {
        this._shareResults(stats);
      }.bind(this);
    }

    // 显示游戏结束界面
    this.hideAllScreens();
    this.hideHUD();
    this.hidePause();
    this.showScreen('game-over');

    // 逐条动画统计行
    this._animateSettlementRows();
  }

  /**
   * 结算统计行逐条出现的动画。
   */
  _animateSettlementRows() {
    var rows = document.querySelectorAll('#settlement-stats .stat-row');
    for (var i = 0; i < rows.length; i++) {
      (function(row, delay) {
        setTimeout(function() {
          row.classList.add('visible');
        }, delay);
      })(rows[i], 300 + i * 250);
    }
  }

  /**
   * 从排行榜获取个人最佳统计。
   */
  _getPersonalBests() {
    var best = { score: 0, kills: 0, level: 1, time: 0, maxCombo: 0, bossKills: 0, wave: 0, goldEarned: 0 };
    try {
      if (window.LeaderboardManager && typeof window.LeaderboardManager.getLeaderboard === 'function') {
        var entries = window.LeaderboardManager.getLeaderboard();
        for (var i = 0; i < entries.length; i++) {
          var e = entries[i];
          if (e.score > best.score) best.score = e.score;
          if (e.kills > best.kills) best.kills = e.kills;
          if (e.level > best.level) best.level = e.level;
          if (e.time > best.time) best.time = e.time;
        }
      }
      // 从 localStorage 加载额外最佳纪录
      var raw = localStorage.getItem('stg_personal_bests');
      if (raw) {
        var saved = JSON.parse(raw);
        if (saved.maxCombo > best.maxCombo) best.maxCombo = saved.maxCombo;
        if (saved.bossKills > best.bossKills) best.bossKills = saved.bossKills;
        if (saved.wave > best.wave) best.wave = saved.wave;
        if (saved.goldEarned > best.goldEarned) best.goldEarned = saved.goldEarned;
      }
    } catch (e) { /* ignore */ }
    return best;
  }

  /**
   * 检查统计值是否为新的个人纪录。
   */
  _isRecord(key, value, best, stats) {
    if (key === 'faction') return false;
    if (typeof value !== 'number' || value <= 0) return false;
    var bestVal = best[key] || 0;
    return value > bestVal;
  }

  /**
   * 一局结束后保存个人最佳纪录。
   */
  savePersonalBests(stats) {
    try {
      var raw = localStorage.getItem('stg_personal_bests');
      var best = raw ? JSON.parse(raw) : {};
      if ((stats.maxCombo || 0) > (best.maxCombo || 0)) best.maxCombo = stats.maxCombo;
      if ((stats.bossKills || 0) > (best.bossKills || 0)) best.bossKills = stats.bossKills;
      if ((stats.wave || 0) > (best.wave || 0)) best.wave = stats.wave;
      if ((stats.goldEarned || 0) > (best.goldEarned || 0)) best.goldEarned = stats.goldEarned;
      localStorage.setItem('stg_personal_bests', JSON.stringify(best));
    } catch (e) { /* ignore */ }
  }

  /**
   * 将结果分享到剪贴板。
   */
  _shareResults(stats) {
    var lines = [
      '🎮 星域战机 战绩 🎮',
      '得分: ' + (stats.score || 0),
      '击杀: ' + (stats.kills || 0) + ' | 首领: ' + (stats.bossKills || 0),
      '波次: 第' + (stats.wave || 0) + '波 | 等级: ' + (stats.level || 1),
      '生存: ' + this._formatTime(stats.time || 0) + ' | 最高连击: ' + (stats.maxCombo || 0),
      '流派: ' + (stats.faction || '--')
    ];
    if (window.CombatRecord && typeof window.CombatRecord.getSummary === 'function') {
      try {
        var s = window.CombatRecord.getSummary();
        if (s && s.telemetry) {
          lines.push('评级: ' + s.rank + ' (总伤害 ' + Math.round(s.telemetry.totalDamageDealt || 0) + ' · 均伤 ' + (s.avgDps || 0) + '/秒 · 擦弹 ' + (s.telemetry.grazeCount || 0) + ')');
          if (s.medals && s.medals.length > 0) {
            lines.push('勋章: ' + s.medals.map(function (m) { return m.icon + m.title; }).join(' '));
          }
        }
      } catch (e) {}
    }
    var tacTags = [];
    if (window._activeProtocol) tacTags.push(window._activeProtocol.icon + window._activeProtocol.name);
    if (window._activeMutator) tacTags.push(window._activeMutator.icon + window._activeMutator.name);
    if (tacTags.length > 0) lines.push('战术词缀: ' + tacTags.join(' · '));
    var text = lines.join('\n');
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function() {
          this.showToast('📋 已复制到剪贴板！', 2000);
        }.bind(this));
      } else {
        // 兜底
        var ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        this.showToast('📋 已复制到剪贴板！', 2000);
      }
    } catch (e) {
      this.showToast('⚠️ 复制失败', 2000);
    }
  }

  _formatTime(seconds) {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return (mins < 10 ? '0' : '') + mins + ':' + (secs < 10 ? '0' : '') + secs;
  }

  // ====================================================================
  //  排行榜显示
  // ====================================================================

  showLeaderboard() {
    const list = this.elLbList;
    if (!list) return;

    // 若可用则从 LeaderboardManager 获取数据
    let entries = [];
    if (window.LeaderboardManager && typeof window.LeaderboardManager.getLeaderboard === 'function') {
      entries = window.LeaderboardManager.getLeaderboard();
    } else if (window.LeaderboardManager && Array.isArray(window.LeaderboardManager.getLeaderboard)) {
      // 兜底: 视为数组
      entries = [];
    }

    // 构建条目
    list.innerHTML = '';

    // v4.9 指挥官生涯档案总览卡（展示持久化战绩汇总）
    if (window.CombatRecord && typeof window.CombatRecord.getCareer === 'function') {
      try {
        var career = window.CombatRecord.getCareer();
        if (career && career.totalRuns > 0) {
          var cBox = document.createElement('div');
          cBox.className = 'lb-career-summary';
          cBox.style.cssText = 'margin-bottom:10px;padding:10px 12px;border-radius:10px;background:linear-gradient(135deg,rgba(14,28,54,0.88),rgba(20,16,44,0.84));border:1px solid rgba(100,220,255,0.32);font-size:12px;line-height:1.7;color:#d8f4ff;';
          cBox.innerHTML =
            '<div style="font-weight:700;color:#66eeff;margin-bottom:4px;">🏆 指挥官生涯档案</div>' +
            '<div>出击 <b style="color:#ffdd66">' + career.totalRuns + '</b> 次 · 最高评级 <b style="color:#ff66dd">' + (career.bestRank || 'C') + '</b> · 最高波次 <b style="color:#88ffbb">第' + (career.bestWave || 1) + '波</b></div>' +
            '<div>峰值输出 <b style="color:#ffaa44">' + (career.highestPeakDps || 0) + '/秒</b> · 累计首领 <b style="color:#ff6688">' + (career.totalBossesKilled || 0) + '</b> · 悬赏 <b style="color:#ffdd66">' + (career.totalBountiesClaimed || 0) + '</b></div>';
          list.appendChild(cBox);
        }
      } catch (e) {}
    }

    if (entries.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'lb-entry';
      empty.style.justifyContent = 'center';
      empty.style.color = '#888';
      empty.textContent = '暂无记录';
      list.appendChild(empty);
    } else {
      for (let i = 0; i < entries.length; i++) {
        const e = entries[i];
        const row = document.createElement('div');
        row.className = 'lb-entry';

        const rank = document.createElement('span');
        rank.className = 'rank';
        rank.textContent = (i + 1);

        const name = document.createElement('span');
        name.textContent = e.name || '???';

        const score = document.createElement('span');
        score.className = 'score';
        score.textContent = e.score || 0;

        const date = document.createElement('span');
        date.style.fontSize = '11px';
        date.style.color = '#666';
        date.textContent = e.date || '';

        row.appendChild(rank);
        row.appendChild(name);
        row.appendChild(score);
        row.appendChild(date);
        list.appendChild(row);
      }
    }

    this.showScreen('leaderboard');
  }

  // ====================================================================
  //  T39: 性能监控面板(调试用,默认关闭)
  //  数据由 main.js 在 game._update 每帧收集到 window._perfStats,
  //  本方法每秒调用一次写 DOM,避免每帧 DOM 写入。
  // ====================================================================

  renderPerfPanel() {
    if (!this.elPerfPanel) return;
    const s = window._perfStats || {};
    const g = window.game;
    const fmt = (v) => (v === undefined || v === null || isNaN(v)) ? '—' : v;

    // 设备档位 + 质量档(守卫: window.deviceProfile 由 main.ts 接入,缺失时回退)
    let tierTxt = '—';
    let qualityTxt = '—';
    try {
      if (typeof window.deviceProfile !== 'undefined' && window.deviceProfile) {
        const dp = window.deviceProfile;
        if (dp.tier) {
          tierTxt = ({ pc: 'PC', tablet: '平板', phone: '手机' })[dp.tier] || String(dp.tier);
        }
        if (typeof dp.qualityLevel === 'number') {
          qualityTxt = ['低', '中', '高'][dp.qualityLevel] || String(dp.qualityLevel);
        } else if (dp.effectsQuality) {
          qualityTxt = dp.effectsQuality;
        }
      } else if (g && g.effectsQuality) {
        qualityTxt = g.effectsQuality;
      }
    } catch (e) { /* 读取失败保持占位符 */ }

    // 运行时长(game.gameTime 为 ms)
    const runMs = g && typeof g.gameTime === 'number' ? g.gameTime : 0;
    const runSec = Math.floor(runMs / 1000);
    const runTime = ('0' + Math.floor(runSec / 60)).slice(-2) + ':' + ('0' + (runSec % 60)).slice(-2);

    // 池统计 active/idle(优先 window.poolRegistry.listPools(),回退 game 各池)
    let poolsHtml = '<div class="pp-row"><span class="pp-k">池</span><span class="pp-v">—</span></div>';
    const pools = s.pools;
    if (Array.isArray(pools) && pools.length > 0) {
      poolsHtml = '';
      for (let i = 0; i < pools.length; i++) {
        const p = pools[i];
        if (p && typeof p === 'object') {
          poolsHtml += '<div class="pp-row"><span class="pp-k">' + (p.name || 'pool' + i) +
            '</span><span class="pp-v">' + fmt(p.active) + '/' + fmt(p.idle) + '</span></div>';
        } else {
          poolsHtml += '<div class="pp-row"><span class="pp-k">池' + i +
            '</span><span class="pp-v">' + fmt(p) + '</span></div>';
        }
      }
    }

    this.elPerfPanel.innerHTML =
      '<div class="pp-row pp-title">📊 性能监控</div>' +
      '<div class="pp-row"><span class="pp-k">FPS</span><span class="pp-v">' + Math.round(fmt(s.fps)) + '</span></div>' +
      '<div class="pp-row"><span class="pp-k">敌人</span><span class="pp-v">' + fmt(s.enemies) + '</span></div>' +
      '<div class="pp-row"><span class="pp-k">玩家弹</span><span class="pp-v">' + fmt(s.playerBullets) + '</span></div>' +
      '<div class="pp-row"><span class="pp-k">敌方弹</span><span class="pp-v">' + fmt(s.enemyBullets) + '</span></div>' +
      '<div class="pp-row"><span class="pp-k">粒子</span><span class="pp-v">' + fmt(s.particles) + '</span></div>' +
      '<div class="pp-row"><span class="pp-k">特效</span><span class="pp-v">' + fmt(s.effects) + '</span></div>' +
      '<div class="pp-row"><span class="pp-k">实体总数</span><span class="pp-v">' + fmt(s.totalEntities) + '</span></div>' +
      '<div class="pp-row"><span class="pp-k">障碍物</span><span class="pp-v">' + fmt(s.obstacles) + '</span></div>' +
      '<div class="pp-row"><span class="pp-k">设备档位</span><span class="pp-v">' + tierTxt + ' / ' + qualityTxt + '</span></div>' +
      '<div class="pp-row"><span class="pp-k">运行时长</span><span class="pp-v">' + runTime + '</span></div>' +
      poolsHtml +
      '<div class="pp-row"><span class="pp-k">Update/Draw</span><span class="pp-v">' +
      fmt(s.updateMs) + 'ms/' + fmt(s.drawMs) + 'ms</span></div>';
  }

  // ====================================================================
  //  Toast 消息
  // ====================================================================

  showToast(text, duration = 2000, color = '#ffdd00') {
    if (!this.elToast) return;
    duration = Number.isFinite(duration) ? duration : 2000;

    // 清除任何现有计时器
    if (this._toastTimer) {
      clearTimeout(this._toastTimer);
      this._toastTimer = null;
    }

    this.elToast.textContent = text;
    this.elToast.style.color = color;
    this.elToast.classList.add('show');

    this._toastTimer = setTimeout(() => {
      if (this.elToast) {
        this.elToast.classList.remove('show');
        this.elToast.textContent = '';
      }
      this._toastTimer = null;
    }, duration);
  }

  // ====================================================================
  //  暂停覆盖层
  // ====================================================================

  _isModalPauseSuppressed() {
    if (window._isLevelingUp || window._isWaveShopOpen) return true;
    var ids = ['level-up', 'in-run-shop', 'fusion-screen', 'backpack-screen', 'status-panel'];
    for (var i = 0; i < ids.length; i++) {
      var el = document.getElementById(ids[i]);
      if (el && el.style && el.style.display && el.style.display !== 'none') return true;
    }
    return false;
  }

  updatePause() {
    if (!this.elPauseOverlay) return;
    var inGameplay = !game || !window.GAME_CONFIG || game.scene === window.GAME_CONFIG.SCENES.GAMEPLAY;
    if (game && game.isPaused && inGameplay && !this._isModalPauseSuppressed()) {
      this.elPauseOverlay.style.display = 'flex';
    } else {
      this.elPauseOverlay.style.display = 'none';
    }
  }

  showPause() {
    if (this.elPauseOverlay && !this._isModalPauseSuppressed()) {
      this.elPauseOverlay.style.display = 'flex';
    }
  }

  hidePause() {
    if (this.elPauseOverlay) this.elPauseOverlay.style.display = 'none';
  }

  // ====================================================================
  //  T36: 流派附加(暂停面板子视图)
  // ====================================================================

  /** 显示暂停子视图(隐藏主菜单, 复用 main.js 的 btn-pause-back 返回)。 */
  _showPauseSubView() {
    var main = document.getElementById('pause-main-menu');
    var sub = document.getElementById('pause-sub-view');
    if (main) main.style.display = 'none';
    if (sub) sub.style.display = 'flex';
    var dps = document.getElementById('dps-stats-view');
    if (dps) dps.style.display = 'none';
  }

  /**
   * T36: 渲染流派附加列表到暂停子视图。
   * 每个流派: 图标/名称/描述 + 解锁状态(已附加 ✓ / 未解锁双进度条 / 主流派标签)
   * + 「附加」按钮 → window.SecondaryFactionSystem.unlock(factionId)。
   * 系统缺失时守卫降级, 不抛错。
   */
  _showFactionAttachView() {
    var container = document.getElementById('pause-sub-content');
    if (!container) return;

    var sys = window.SecondaryFactionSystem;
    if (!sys || typeof sys.canUnlock !== 'function') {
      container.innerHTML = '<h3>🎭 流派附加</h3><div class="pause-sub-empty">流派附加系统未就绪</div>';
      this._showPauseSubView();
      return;
    }

    // 暂停面板打开时刷新主流派/进度
    if (typeof sys.refresh === 'function') {
      try { sys.refresh(); } catch (e) { /* 忽略 */ }
    }
    var state = {};
    if (typeof sys.getState === 'function') {
      try { state = sys.getState(); } catch (e) { /* 忽略 */ }
    }
    var attached = state.secondaryFactions || [];
    var mainId = state.mainFactionId || sys.mainFactionId || null;
    var goldNow = state.gold || 0;
    var bossNow = state.bossKills || 0;
    var maxSecondary = state.maxSecondary || 3;
    var cfg = window.GAME_CONFIG || {};
    var factions = cfg.FACTIONS || {};
    var self = this;

    var html = '<h3>🎭 流派附加 <span class="fa-slots">' + attached.length + '/' + maxSecondary + '</span></h3>';
    if (attached.length >= maxSecondary) {
      html += '<div class="fa-full">附加槽位已满(本局最多 ' + maxSecondary + ' 个附加流派)</div>';
    }

    var ids = Object.keys(factions);
    // 排序: 已附加在前, 其余按配置顺序
    ids.sort(function(a, b) {
      var ia = attached.indexOf(a) !== -1 ? 0 : 1;
      var ib = attached.indexOf(b) !== -1 ? 0 : 1;
      return ia - ib;
    });

    var hasCard = false;
    for (var i = 0; i < ids.length; i++) {
      (function(fid) {
        var f = factions[fid];
        if (!f) return;
        hasCard = true;
        var isMain = !!mainId && fid === mainId;
        var isAttached = attached.indexOf(fid) !== -1;
        var color = f.color || '#888';

        html += '<div class="fa-card' + (isMain ? ' fa-main' : '') + (isAttached ? ' fa-attached' : '') + '" style="border-left-color:' + color + '">';
        html += '<div class="fa-card-head">' +
          '<span class="fa-card-icon" style="color:' + color + '">' + (f.icon || '🎯') + '</span>' +
          '<span class="fa-card-name" style="color:' + color + '">' + (f.name || fid) + '</span>' +
          (isMain ? '<span class="fa-tag fa-tag-main">🏠 主流派</span>' : '') +
          (isAttached ? '<span class="fa-tag fa-tag-ok">✓ 已附加</span>' : '') +
          '</div>';
        if (f.description) html += '<div class="fa-card-desc">' + f.description + '</div>';

        if (isMain || isAttached) {
          html += '</div>';
          return;
        }

        if (attached.length >= maxSecondary) {
          html += '<div class="fa-locked">槽位已满</div></div>';
          return;
        }

        var info = { affordable: false, goldNeeded: 0, bossNeeded: 0, goldProgress: 0, bossProgress: 0 };
        try { info = sys.canUnlock(fid) || info; } catch (e) { /* 忽略 */ }
        var gPct = Math.max(0, Math.min(100, Math.round((info.goldProgress || 0) * 100)));
        var bPct = Math.max(0, Math.min(100, Math.round((info.bossProgress || 0) * 100)));

        html += '<div class="fa-bars">' +
          '<div class="fa-bar-row"><span class="fa-bar-label">💰 金币</span>' +
          '<div class="fa-bar-track"><div class="fa-bar-fill fa-bar-gold" style="width:' + gPct + '%"></div></div>' +
          '<span class="fa-bar-num">' + goldNow + '/' + info.goldNeeded + '</span></div>' +
          '<div class="fa-bar-row"><span class="fa-bar-label">👹 Boss</span>' +
          '<div class="fa-bar-track"><div class="fa-bar-fill fa-bar-boss" style="width:' + bPct + '%"></div></div>' +
          '<span class="fa-bar-num">' + bossNow + '/' + info.bossNeeded + '</span></div>' +
          '</div>';

        html += '<button class="fa-btn' + (info.affordable ? '' : ' fa-btn-locked') + '" data-faction-id="' + fid + '"' +
          (info.affordable ? '' : ' disabled') + '>' +
          (info.affordable ? '⚡ 附加' : '🔒 未达成') + '</button>';
        html += '</div>';
      })(ids[i]);
    }

    if (!hasCard) {
      html += '<div class="pause-sub-empty">暂无流派数据</div>';
    }

    container.innerHTML = html;

    // 绑定附加按钮 → unlock + toast + 重渲染
    var btns = container.querySelectorAll('.fa-btn[data-faction-id]');
    for (var b = 0; b < btns.length; b++) {
      (function(btn, fid, fName) {
        btn.addEventListener('click', function() {
          var ok = false;
          try { ok = !!sys.unlock(fid); } catch (e) { ok = false; }
          if (ok) {
            self.showToast('✅ 已附加流派: ' + fName + '！', 2500, '#44ff44');
          } else {
            self.showToast('⚠️ 附加失败: 金币不足或 Boss 击杀未达标', 2500, '#ff4444');
          }
          self._showFactionAttachView();
        });
      })(btns[b], btns[b].getAttribute('data-faction-id'), (factions[btns[b].getAttribute('data-faction-id')] || {}).name || btns[b].getAttribute('data-faction-id'));
    }

    this._showPauseSubView();
  }

  // ====================================================================
  //  元商店(局间商店)
  // ====================================================================

  showMetaShop() {
    this._metaShopCategory = 'consumable';
    var tabs = document.querySelectorAll('.meta-shop-tab');
    for (var i = 0; i < tabs.length; i++) {
      tabs[i].classList.remove('active');
      if (tabs[i].getAttribute('data-category') === 'consumable') tabs[i].classList.add('active');
    }
    this._updateMetaShopCoins();
    this._renderMetaShopItems('consumable');
    this.showScreen('meta-shop-screen');
  }

  _updateMetaShopCoins() {
    var coins = 0;
    if (window.UpgradeManager && typeof window.UpgradeManager.getStarCoins === 'function') {
      coins = window.UpgradeManager.getStarCoins();
    }
    if (this.elMetaShopCoins) this.elMetaShopCoins.textContent = coins;
  }

  _renderMetaShopItems(category) {
    if (category === 'weapons') {
      this._renderMetaShopWeapons();
      return;
    }
    if (category === 'upgrades') {
      this._renderMetaShopUpgrades();
      return;
    }
    if (category === 'permanent') {
      this._renderMetaShopPermanent();
      return;
    }
    var container = this.elMetaShopItems;
    if (!container) return;
    container.innerHTML = '';

    var shopItems = GAME_CONFIG.SHOP_ITEMS;
    if (!shopItems) return;

    var purchases = this._getShopPurchases();
    var starCoins = (window.UpgradeManager && typeof window.UpgradeManager.getStarCoins === 'function')
      ? window.UpgradeManager.getStarCoins() : 0;

    var keys = Object.keys(shopItems);
    for (var i = 0; i < keys.length; i++) {
      var item = shopItems[keys[i]];
      if (item.category !== category) continue;

      var owned = !item.consumable && purchases[item.id];
      var count = item.consumable ? (purchases[item.id] || 0) : 0;
      var canAfford = starCoins >= item.price;

      var card = document.createElement('div');
      card.className = 'meta-shop-card' + (owned ? ' owned' : '');

      var iconEl = document.createElement('div');
      iconEl.className = 'meta-shop-icon';
      iconEl.textContent = item.icon || '?';
      card.appendChild(iconEl);

      var infoEl = document.createElement('div');
      infoEl.className = 'meta-shop-info';

      var nameEl = document.createElement('div');
      nameEl.className = 'meta-shop-name';
      nameEl.textContent = item.name;
      infoEl.appendChild(nameEl);

      var descEl = document.createElement('div');
      descEl.className = 'meta-shop-desc';
      descEl.innerHTML = this._formatRichDesc(item.description);
      infoEl.appendChild(descEl);

      var catEl = document.createElement('div');
      catEl.className = 'meta-shop-category';
      catEl.textContent = item.consumable
        ? ('消耗品' + (count > 0 ? ' · 已购 ' + count + ' 个' : ''))
        : (owned ? '✓ 已拥有' : '永久道具');
      infoEl.appendChild(catEl);

      card.appendChild(infoEl);

      var btnEl = document.createElement('button');
      btnEl.className = 'meta-shop-buy' + (owned ? ' owned-btn' : '');

      if (owned) {
        btnEl.textContent = '已拥有';
        btnEl.disabled = true;
      } else {
        btnEl.textContent = '⭐ ' + item.price;
        btnEl.disabled = !canAfford;
        (function(self, shopItem) {
          btnEl.addEventListener('click', function() {
            self._purchaseShopItem(shopItem);
          });
        })(this, item);
      }

      card.appendChild(btnEl);
      container.appendChild(card);
    }
  }

  _purchaseShopItem(item) {
    var starCoins = (window.UpgradeManager && typeof window.UpgradeManager.getStarCoins === 'function')
      ? window.UpgradeManager.getStarCoins() : 0;

    if (starCoins < item.price) {
      this.showToast('⭐ 星币不足！', 2000);
      return;
    }

    // 扣除星币
    if (window.UpgradeManager && typeof window.UpgradeManager.addStarCoins === 'function') {
      window.UpgradeManager.addStarCoins(-item.price);
    }

    // 记录购买
    var purchases = this._getShopPurchases();
    if (item.consumable) {
      purchases[item.id] = (purchases[item.id] || 0) + 1;
    } else {
      purchases[item.id] = true;
    }
    this._saveShopPurchases(purchases);

    // 应用效果
    this._applyShopItemEffect(item);

    // 刷新 UI
    this._updateMetaShopCoins();
    this._renderMetaShopItems(this._metaShopCategory);
    this.showToast('🛒 购买成功: ' + item.name + '！', 2000, '#44ff44');
  }

  _applyShopItemEffect(item) {
    // 为下一局存储活跃消耗品
    if (item.consumable) {
      var active = this._getActiveConsumables();
      active[item.id] = (active[item.id] || 0) + 1;
      try { localStorage.setItem('stg_active_consumables', JSON.stringify(active)); } catch (e) {}
    }
    // 永久效果在游戏开始时从 _getShopPurchases() 读取
  }

  _getShopPurchases() {
    try {
      var raw = localStorage.getItem('stg_shop_purchases');
      return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
  }

  _saveShopPurchases(data) {
    try { localStorage.setItem('stg_shop_purchases', JSON.stringify(data)); } catch (e) {}
  }

  _getActiveConsumables() {
    try {
      var raw = localStorage.getItem('stg_active_consumables');
      return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
  }

  // ====================================================================
  //  元商店 - 武器与升级 (META_SHOP)
  // ====================================================================

  _getMetaPurchases() {
    try {
      var raw = localStorage.getItem('stg_meta_purchases');
      return raw ? JSON.parse(raw) : {};
    } catch (e) { return {}; }
  }

  _saveMetaPurchases(data) {
    try { localStorage.setItem('stg_meta_purchases', JSON.stringify(data)); } catch (e) {}
  }

  _renderMetaShopWeapons() {
    var container = this.elMetaShopItems;
    if (!container) return;
    container.innerHTML = '';

    var metaShop = GAME_CONFIG.META_SHOP;
    if (!metaShop || !metaShop.weapons) return;

    var purchases = this._getMetaPurchases();
    var starCoins = (window.UpgradeManager && typeof window.UpgradeManager.getStarCoins === 'function')
      ? window.UpgradeManager.getStarCoins() : 0;

    var keys = Object.keys(metaShop.weapons);
    for (var i = 0; i < keys.length; i++) {
      var item = metaShop.weapons[keys[i]];
      var owned = !!purchases['weapon_' + item.id];
      var canAfford = starCoins >= item.price;

      var card = document.createElement('div');
      card.className = 'meta-shop-card' + (owned ? ' owned' : '');

      var iconEl = document.createElement('div');
      iconEl.className = 'meta-shop-icon';
      iconEl.textContent = item.icon || '?';
      card.appendChild(iconEl);

      var infoEl = document.createElement('div');
      infoEl.className = 'meta-shop-info';

      var nameEl = document.createElement('div');
      nameEl.className = 'meta-shop-name';
      nameEl.textContent = item.name;
      infoEl.appendChild(nameEl);

      var descEl = document.createElement('div');
      descEl.className = 'meta-shop-desc';
      descEl.innerHTML = this._formatRichDesc(item.description);
      infoEl.appendChild(descEl);

      var catEl = document.createElement('div');
      catEl.className = 'meta-shop-category';
      catEl.textContent = owned ? '✓ 已解锁' : '武器解锁';
      infoEl.appendChild(catEl);

      card.appendChild(infoEl);

      var btnEl = document.createElement('button');
      btnEl.className = 'meta-shop-buy' + (owned ? ' owned-btn' : '');

      if (owned) {
        btnEl.textContent = '已拥有';
        btnEl.disabled = true;
      } else if (item.price === 0) {
        btnEl.textContent = '免费';
        btnEl.disabled = true;
      } else {
        btnEl.textContent = '⭐ ' + item.price;
        btnEl.disabled = !canAfford;
        (function(self, shopItem) {
          btnEl.addEventListener('click', function() {
            self._purchaseMetaWeapon(shopItem);
          });
        })(this, item);
      }

      card.appendChild(btnEl);
      container.appendChild(card);
    }
  }

  _renderMetaShopUpgrades() {
    var container = this.elMetaShopItems;
    if (!container) return;
    container.innerHTML = '';

    var metaShop = GAME_CONFIG.META_SHOP;
    if (!metaShop || !metaShop.upgrades) return;

    var purchases = this._getMetaPurchases();
    var starCoins = (window.UpgradeManager && typeof window.UpgradeManager.getStarCoins === 'function')
      ? window.UpgradeManager.getStarCoins() : 0;

    var keys = Object.keys(metaShop.upgrades);
    for (var i = 0; i < keys.length; i++) {
      var item = metaShop.upgrades[keys[i]];
      var currentLevel = purchases['upgrade_' + item.id] || 0;
      var maxed = currentLevel >= item.maxLevel;
      var cost = maxed ? 0 : Math.floor(item.price * Math.pow(1.3, currentLevel));
      var canAfford = starCoins >= cost;

      var card = document.createElement('div');
      card.className = 'meta-shop-card' + (maxed ? ' owned' : '');

      var iconEl = document.createElement('div');
      iconEl.className = 'meta-shop-icon';
      iconEl.textContent = item.icon || '?';
      card.appendChild(iconEl);

      var infoEl = document.createElement('div');
      infoEl.className = 'meta-shop-info';

      var nameEl = document.createElement('div');
      nameEl.className = 'meta-shop-name';
      nameEl.textContent = item.name + (currentLevel > 0 ? ' 级' + currentLevel : '');
      infoEl.appendChild(nameEl);

      var descEl = document.createElement('div');
      descEl.className = 'meta-shop-desc';
      descEl.innerHTML = this._formatRichDesc(item.description);
      infoEl.appendChild(descEl);

      var catEl = document.createElement('div');
      catEl.className = 'meta-shop-category';
      catEl.textContent = maxed ? '✓ 已满级' : ('级' + currentLevel + '/' + item.maxLevel);
      infoEl.appendChild(catEl);

      card.appendChild(infoEl);

      var btnEl = document.createElement('button');
      btnEl.className = 'meta-shop-buy' + (maxed ? ' owned-btn' : '');

      if (maxed) {
        btnEl.textContent = '已满级';
        btnEl.disabled = true;
      } else {
        btnEl.textContent = '⭐ ' + cost;
        btnEl.disabled = !canAfford;
        (function(self, shopItem, upgradeCost) {
          btnEl.addEventListener('click', function() {
            self._purchaseMetaUpgrade(shopItem, upgradeCost);
          });
        })(this, item, cost);
      }

      card.appendChild(btnEl);
      container.appendChild(card);
    }
  }

  _purchaseMetaWeapon(item) {
    var starCoins = (window.UpgradeManager && typeof window.UpgradeManager.getStarCoins === 'function')
      ? window.UpgradeManager.getStarCoins() : 0;

    if (starCoins < item.price) {
      this.showToast('⭐ 星币不足！', 2000);
      return;
    }

    // 扣除星币
    if (window.UpgradeManager && typeof window.UpgradeManager.addStarCoins === 'function') {
      window.UpgradeManager.addStarCoins(-item.price);
    }

    // 记录购买
    var purchases = this._getMetaPurchases();
    purchases['weapon_' + item.id] = true;
    this._saveMetaPurchases(purchases);

    // 刷新 UI
    this._updateMetaShopCoins();
    this._renderMetaShopWeapons();
    this.showToast('🔫 武器解锁: ' + item.name + '！', 2000, '#44ff44');
  }

  _purchaseMetaUpgrade(item, cost) {
    var starCoins = (window.UpgradeManager && typeof window.UpgradeManager.getStarCoins === 'function')
      ? window.UpgradeManager.getStarCoins() : 0;

    if (starCoins < cost) {
      this.showToast('⭐ 星币不足！', 2000);
      return;
    }

    var purchases = this._getMetaPurchases();
    var currentLevel = purchases['upgrade_' + item.id] || 0;
    if (currentLevel >= item.maxLevel) {
      this.showToast('已达到最高等级！', 2000);
      return;
    }

    // 扣除星币
    if (window.UpgradeManager && typeof window.UpgradeManager.addStarCoins === 'function') {
      window.UpgradeManager.addStarCoins(-cost);
    }

    // 记录购买
    purchases['upgrade_' + item.id] = currentLevel + 1;
    this._saveMetaPurchases(purchases);

    // 刷新 UI
    this._updateMetaShopCoins();
    this._renderMetaShopUpgrades();
    this.showToast('⬆️ 升级成功: ' + item.name + ' 级' + (currentLevel + 1) + '！', 2000, '#44ff44');
  }

  _renderMetaShopPermanent() {
    var container = this.elMetaShopItems;
    if (!container) return;
    container.innerHTML = '';

    var shopItems = GAME_CONFIG.SHOP_ITEMS;
    if (!shopItems) return;

    var purchases = this._getShopPurchases();
    var starCoins = (window.UpgradeManager && typeof window.UpgradeManager.getStarCoins === 'function')
      ? window.UpgradeManager.getStarCoins() : 0;

    var keys = Object.keys(shopItems);
    var hasItems = false;
    for (var i = 0; i < keys.length; i++) {
      var item = shopItems[keys[i]];
      if (item.category !== 'permanent') continue;
      hasItems = true;

      var owned = purchases[item.id];
      var canAfford = starCoins >= item.price;

      var card = document.createElement('div');
      card.className = 'meta-shop-card' + (owned ? ' owned' : '');

      var iconEl = document.createElement('div');
      iconEl.className = 'meta-shop-icon';
      iconEl.textContent = item.icon || '?';
      card.appendChild(iconEl);

      var infoEl = document.createElement('div');
      infoEl.className = 'meta-shop-info';

      var nameEl = document.createElement('div');
      nameEl.className = 'meta-shop-name';
      nameEl.textContent = item.name;
      infoEl.appendChild(nameEl);

      var descEl = document.createElement('div');
      descEl.className = 'meta-shop-desc';
      descEl.innerHTML = this._formatRichDesc(item.description);
      infoEl.appendChild(descEl);

      var catEl = document.createElement('div');
      catEl.className = 'meta-shop-category';
      catEl.textContent = owned ? '✓ 已拥有' : '永久道具';
      infoEl.appendChild(catEl);

      card.appendChild(infoEl);

      var btnEl = document.createElement('button');
      btnEl.className = 'meta-shop-buy' + (owned ? ' owned-btn' : '');

      if (owned) {
        btnEl.textContent = '已拥有';
        btnEl.disabled = true;
      } else {
        btnEl.textContent = '⭐ ' + item.price;
        btnEl.disabled = !canAfford;
        (function(self, shopItem) {
          btnEl.addEventListener('click', function() {
            self._purchaseShopItem(shopItem);
          });
        })(this, item);
      }

      card.appendChild(btnEl);
      container.appendChild(card);
    }

    if (!hasItems) {
      container.innerHTML = '<div style="color:#888;padding:20px;text-align:center;">暂无永久道具</div>';
    }
  }

  // ====================================================================
  //  配置选择(局间武器选择)
  // ====================================================================

  /**
   * 显示配置选择界面,用于选择携带的武器。
   * B7: 战前配置 — 选择最多 maxSlots 把起始武器。
   * @param {Array<string>} ownedWeaponIds - 玩家已解锁的全部武器 ID
   * @param {Array<string>} currentLoadout - 当前已选择的武器 ID
   * @param {number} maxSlots - 最多可选择的武器数量(B7 默认为 2)
   * @param {Function} onConfirm - 玩家确认时的回调(selectedIds)
   */
  showLoadoutSelection(ownedWeaponIds, currentLoadout, maxSlots, onConfirm) {
    maxSlots = maxSlots || 2; // B7: default max 2 starting weapons
    var selectedIds = currentLoadout.slice(0, maxSlots);

    // 创建或复用配置界面
    var screen = document.getElementById('loadout-screen');
    if (!screen) {
      screen = document.createElement('div');
      screen.id = 'loadout-screen';
      screen.className = 'menu-screen';
      screen.style.display = 'none';
      document.body.appendChild(screen);
    }

    screen.innerHTML = '';

    // 标题
    var title = document.createElement('h1');
    title.className = 'loadout-title';
    title.textContent = '选择武器配置';
    screen.appendChild(title);

    var subtitle = document.createElement('div');
    subtitle.className = 'subtitle';
    subtitle.textContent = '选择配置';
    screen.appendChild(subtitle);

    // 选择计数器
    var counter = document.createElement('div');
    counter.className = 'loadout-counter';
    counter.textContent = '已选择: ' + selectedIds.length + ' / ' + maxSlots;
    screen.appendChild(counter);

    // 武器网格
    var grid = document.createElement('div');
    grid.className = 'loadout-grid';
    screen.appendChild(grid);

    var cfg = window.GAME_CONFIG;
    var self = this;

    function renderGrid() {
      grid.innerHTML = '';
      counter.textContent = '已选择: ' + selectedIds.length + ' / ' + maxSlots;

      for (var i = 0; i < ownedWeaponIds.length; i++) {
        var wid = ownedWeaponIds[i];
        var wCfg = (cfg && cfg.WEAPONS && cfg.WEAPONS[wid]) ? cfg.WEAPONS[wid] : null;
        var isSelected = selectedIds.indexOf(wid) !== -1;

        var card = document.createElement('div');
        card.className = 'loadout-card' + (isSelected ? ' selected' : '');

        var iconSpan = document.createElement('span');
        iconSpan.className = 'loadout-icon';
        iconSpan.textContent = wCfg ? (wCfg.icon || '?') : '?';
        card.appendChild(iconSpan);

        var infoDiv = document.createElement('div');
        infoDiv.className = 'loadout-info';

        var nameDiv = document.createElement('div');
        nameDiv.className = 'loadout-name';
        nameDiv.textContent = wCfg ? (wCfg.name || wid) : wid;
        infoDiv.appendChild(nameDiv);

        var descDiv = document.createElement('div');
        descDiv.className = 'loadout-desc';
        descDiv.textContent = wCfg ? (wCfg.description || '') : '';
        infoDiv.appendChild(descDiv);

        card.appendChild(infoDiv);

        if (isSelected) {
          var checkMark = document.createElement('span');
          checkMark.className = 'loadout-check';
          checkMark.textContent = '✓';
          card.appendChild(checkMark);
        }

        (function(weaponId) {
          card.addEventListener('click', function() {
            var idx = selectedIds.indexOf(weaponId);
            if (idx !== -1) {
              selectedIds.splice(idx, 1);
            } else if (selectedIds.length < maxSlots) {
              selectedIds.push(weaponId);
            } else {
              self.showToast('最多选择 ' + maxSlots + ' 把武器！', 1500);
              return;
            }
            renderGrid();
          });
        })(wid);

        grid.appendChild(card);
      }
    }

    renderGrid();

    // 确认按钮
    var confirmBtn = document.createElement('button');
    confirmBtn.className = 'menu-btn loadout-confirm';
    confirmBtn.textContent = '确认配置 (' + selectedIds.length + '/' + maxSlots + ')';
    confirmBtn.addEventListener('click', function() {
      if (selectedIds.length === 0) {
        self.showToast('请至少选择1把武器！', 1500);
        return;
      }
      // 保存配置
      if (window.WeaponLoadoutManager) {
        window.WeaponLoadoutManager.save(selectedIds);
      }
      // 隐藏配置界面
      screen.style.display = 'none';
      // 回调
      if (onConfirm) onConfirm(selectedIds);
    });
    screen.appendChild(confirmBtn);

    // 重新渲染时更新确认按钮文本
    var origRender = renderGrid;
    renderGrid = function() {
      origRender();
      confirmBtn.textContent = '确认配置 (' + selectedIds.length + '/' + maxSlots + ')';
    };

    // 显示界面
    this.showScreen('loadout-screen');
  }

  // ====================================================================
  //  Settings - Reset Data (重置数据)
  // ====================================================================

  /**
   * 显示重置数据确认弹窗
   */
  _showResetConfirm() {
    var self = this;
    var overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';

    var title = document.createElement('div');
    title.className = 'confirm-title danger';
    title.textContent = '⚠️ 重置数据';
    overlay.appendChild(title);

    var desc = document.createElement('div');
    desc.className = 'confirm-desc';
    desc.textContent = '将清除以下数据:\n· 排行榜记录\n· 个人最佳战绩\n· 商店购买记录\n· 消耗品库存\n· 角色解锁进度\n\n此操作不可撤销！';
    overlay.appendChild(desc);

    var btnRow = document.createElement('div');
    btnRow.className = 'confirm-btn-row';

    var btnConfirm = document.createElement('button');
    btnConfirm.className = 'menu-btn confirm-btn danger';
    btnConfirm.textContent = '确认重置';
    var uiRoot = self._getUiOverlay();
    btnConfirm.addEventListener('click', function() {
      uiRoot.removeChild(overlay);
      self._resetAllData();
    });
    btnRow.appendChild(btnConfirm);

    var btnCancel = document.createElement('button');
    btnCancel.className = 'menu-btn';
    btnCancel.textContent = '取消';
    btnCancel.addEventListener('click', function() {
      uiRoot.removeChild(overlay);
    });
    btnRow.appendChild(btnCancel);

    overlay.appendChild(btnRow);
    uiRoot.appendChild(overlay);
  }

  /**
   * 执行数据重置
   */
  _resetAllData() {
    try {
      // 清除排行榜
      localStorage.removeItem('stg_leaderboard');
      // 清除个人最佳
      localStorage.removeItem('stg_personal_bests');
      // 清除商店购买
      localStorage.removeItem('stg_shop_purchases');
      // 清除消耗品
      localStorage.removeItem('stg_active_consumables');
      // 清除角色解锁
      localStorage.removeItem('stg_unlocked_characters');
      // 清除特效设置
      localStorage.removeItem('stg_effects_quality');
      // 清除已完成教程
      localStorage.removeItem('stg_tutorial_done');
      // 清除星币（如果有UpgradeManager）
      if (window.UpgradeManager && typeof window.UpgradeManager.resetStarCoins === 'function') {
        window.UpgradeManager.resetStarCoins();
      }
      this.showToast('✅ 数据已重置！', 2500);
    } catch (e) {
      this.showToast('⚠️ 重置失败', 2000);
    }
  }

  // ====================================================================
  //  Codex (图鉴)
  // ====================================================================

  showCodex() {
    this.showScreen('codex-screen');
    // 默认武器标签页
    const tabs = document.querySelectorAll('.codex-tab');
    for (const t of tabs) t.classList.remove('active');
    if (tabs[0]) tabs[0].classList.add('active');
    this._renderCodexContent('weapons');
  }

  _renderCodexContent(tab) {
    const container = document.getElementById('codex-content');
    if (!container) return;
    container.innerHTML = '';

    const cfg = GAME_CONFIG;
    const codex = window.CodexProgressManager;
    const fusionWeaponIds = {};
    if (cfg.FUSION_RECIPES && cfg.FUSION_RECIPES.weapons) {
      cfg.FUSION_RECIPES.weapons.forEach(function(r) {
        if (r.result) fusionWeaponIds[r.result] = true;
      });
    }

    function discoveryBadge(type, id) {
      var discovered = !codex || typeof codex.isDiscovered !== 'function' || codex.isDiscovered(type, id);
      return discovered
        ? '<div class="codex-card-badge discovered">已发现</div>'
        : '<div class="codex-card-badge undiscovered">未遭遇</div>';
    }

    if (tab === 'weapons') {
      for (const [id, w] of Object.entries(cfg.WEAPONS)) {
        if (w.fused) continue;
        const card = document.createElement('div');
        card.className = 'codex-card';
        card.innerHTML =
          discoveryBadge('weapons', id) +
          `<div class="codex-card-icon">${w.icon || '🔫'}</div>
          <div class="codex-card-name">${w.name || id}</div>
          <div class="codex-card-desc">${this._formatRichDesc(w.description || w.pattern || '')}</div>
          ${fusionWeaponIds[id] ? '<div class="codex-card-fusion">🔮 可融合</div>' : ''}`;
        container.appendChild(card);
      }
    } else if (tab === 'skills') {
      for (const skill of cfg.SKILLS) {
        if (skill.fused) continue;
        const card = document.createElement('div');
        card.className = 'codex-card';
        const typeLabel = skill.type === 'passive' ? '被动' : skill.type === 'active' ? '主动' : '技能';
        const factionLabel = skill.faction && skill.faction !== 'any'
          ? ' · ' + ((cfg.FACTIONS && cfg.FACTIONS[skill.faction] && cfg.FACTIONS[skill.faction].name) || skill.faction)
          : '';
        card.innerHTML =
          discoveryBadge('skills', skill.id) +
          `<div class="codex-card-icon">${skill.icon || '✨'}</div>
          <div class="codex-card-name">${skill.name || skill.id}</div>
          <div class="codex-card-desc">${this._formatRichDesc(skill.description || '')}</div>
          <div class="codex-card-stats">${typeLabel}${factionLabel}</div>`;
        container.appendChild(card);
      }
    } else if (tab === 'factions') {
      for (const [id, f] of Object.entries(cfg.FACTIONS)) {
        const card = document.createElement('div');
        card.className = 'codex-card';
        card.innerHTML =
          discoveryBadge('factions', id) +
          `<div class="codex-card-icon">${f.icon || '🎯'}</div>
          <div class="codex-card-name" style="color:${f.color}">${f.name || id}</div>
          <div class="codex-card-desc">${this._formatRichDesc(f.description || '')}</div>`;
        container.appendChild(card);
      }
    } else if (tab === 'enemies') {
      var enemyTypes = cfg.ENEMIES;
      if (enemyTypes) {
        for (var key in enemyTypes) {
          var e = enemyTypes[key];
          var card = document.createElement('div');
          card.className = 'codex-card';
          card.style.borderColor = (e.color || '#fff') + '44';
          card.innerHTML =
            discoveryBadge('enemies', key) +
            '<div class="codex-card-icon" style="color:' + (e.color || '#fff') + '">●</div>' +
            '<div class="codex-card-name" style="color:' + (e.color || '#fff') + '">' + (e.name || key) + '</div>' +
            '<div class="codex-card-desc">' + (e.ai ? '行为: ' + ((window.STG_I18N && window.STG_I18N.AI_ZH && window.STG_I18N.AI_ZH[e.ai]) || e.ai) : '') + '</div>' +
            '<div class="codex-card-stats">生命:' + e.hp + ' 速度:' + e.speed + ' 伤害:' + e.damage + '</div>';
          container.appendChild(card);
        }
      }
    } else if (tab === 'bosses') {
      var bossTypes = cfg.BOSSES;
      if (bossTypes) {
        for (var key in bossTypes) {
          var b = bossTypes[key];
          var card = document.createElement('div');
          card.className = 'codex-card codex-card-boss';
          card.style.borderColor = (b.color || '#ff4444') + '66';
          card.innerHTML =
            discoveryBadge('bosses', key) +
            '<div class="codex-card-icon" style="font-size:32px">' + (b.icon || '💀') + '</div>' +
            '<div class="codex-card-name" style="color:' + (b.color || '#ff4444') + ';font-size:14px">' + (b.name || key) + '</div>' +
            '<div class="codex-card-desc">' + this._formatRichDesc(b.description || '') + '</div>' +
            '<div class="codex-card-stats">生命:' + b.baseHp + ' 伤害:' + b.baseDamage + '</div>';
          container.appendChild(card);
        }
      }
    }
  }

  // ====================================================================
  //  B1: 背包库存 UI
  // ====================================================================

  /**
   * 打开/关闭背包覆盖层。
   * 显示所有已拥有武器/技能,点击可交换。
   */
  toggleBackpack() {
    var screen = document.getElementById('backpack-screen');
    if (!screen) return;

    if (screen.style.display === 'flex') {
      this.closeBackpack();
      return;
    }

    this._backpackWasPaused = window.game && window.game.isPaused;
    if (window.game && !this._backpackWasPaused) window.game.pause();

    document.getElementById('hud').style.display = 'none';
    var toolbar = document.getElementById('hud-toolbar');
    if (toolbar) toolbar.style.display = 'none';

    this._backpackSelectedWeapon = null;
    this._renderBackpack();
    screen.style.display = 'flex';
    // v5.6 补全背包 Escape 快捷键关闭监听与打开音效（与 closeBackpack 解绑闭环）
    if (window.audio && typeof window.audio.playSelect === 'function') window.audio.playSelect();
    var selfBp = this;
    if (!this._backpackEscHandler) {
      this._backpackEscHandler = function(e) {
        if (!e.repeat && e.key === 'Escape') {
          e.preventDefault();
          selfBp.closeBackpack();
        }
      };
    }
    document.addEventListener('keydown', this._backpackEscHandler);
  }

  closeBackpack() {
    var screen = document.getElementById('backpack-screen');
    if (screen) screen.style.display = 'none';
    document.getElementById('hud').style.display = 'flex';
    var toolbar = document.getElementById('hud-toolbar');
    if (toolbar) toolbar.style.display = 'flex';
    if (window.game && !this._backpackWasPaused) window.game.resume();
    if (this._backpackEscHandler) {
      document.removeEventListener('keydown', this._backpackEscHandler);
      this._backpackEscHandler = null;
    }
    this._fusionOnlyMode = false;
  }

  toggleFusionPanel() {
    var screen = document.getElementById('fusion-screen');
    if (!screen) return;
    if (screen.style.display === 'flex') {
      this.closeFusionPanel();
      return;
    }
    this._fusionWasPaused = !!(window.game && window.game.isPaused);
    if (window.game && !window.game.isPaused) window.game.pause();
    if (this.elPauseOverlay) this.elPauseOverlay.style.display = 'none';
    var toolbar = document.getElementById('hud-toolbar');
    if (toolbar) toolbar.style.display = 'none';
    this._renderFusionScreen();
    screen.style.display = 'flex';
    var self = this;
    if (!this._fusionEscHandler) {
      this._fusionEscHandler = function(e) {
        if (!e.repeat && (e.key === 'Escape' || e.key === 'f' || e.key === 'F')) { e.preventDefault(); self.closeFusionPanel(); }
      };
    }
    document.addEventListener('keydown', this._fusionEscHandler);
  }

  closeFusionPanel() {
    var screen = document.getElementById('fusion-screen');
    if (screen) screen.style.display = 'none';
    var wePaused = this._fusionWasPaused === false;
    this._fusionWasPaused = undefined;
    if (wePaused && window.game && window.game.isPaused) window.game.resume();
    var toolbar = document.getElementById('hud-toolbar');
    if (toolbar) toolbar.style.display = 'flex';
    if (this._fusionEscHandler) {
      document.removeEventListener('keydown', this._fusionEscHandler);
    }
  }

  _renderFusionScreen() {
    var screen = document.getElementById('fusion-screen');
    if (!screen) return;
    screen.innerHTML = '';
    screen.className = 'menu-screen';
    screen.style.zIndex = '9000';
    screen.style.overflowY = 'auto';
    screen.style.justifyContent = 'flex-start';

    var sm = window.skillManager;
    var cfg = window.GAME_CONFIG;
    var self = this;

    var title = document.createElement('h2');
    title.className = 'fs-title';
    title.textContent = '🔀 融合合成';
    screen.appendChild(title);

    var subtitle = document.createElement('div');
    subtitle.className = 'fs-subtitle';
    subtitle.textContent = '点击卡片底部「合成」按钮 → 预览确认后融合 | 按 F 或 ESC 关闭';
    screen.appendChild(subtitle);

    var coreCount = sm ? (sm.fusionCoreCount || 0) : 0;
    var catFire = sm ? (sm.catalystFireCount || 0) : 0;
    var catVoid = sm ? (sm.catalystVoidCount || 0) : 0;
    var coreLabel = document.createElement('div');
    coreLabel.className = 'fs-core';
    coreLabel.textContent = '🔮 融合核心: ' + coreCount;
    screen.appendChild(coreLabel);

    var catLabel = document.createElement('div');
    catLabel.className = 'fs-cat';
    catLabel.textContent = '🧪 元素融合剂: ' + catFire + '  |  💠 传奇融合剂: ' + catVoid;
    screen.appendChild(catLabel);

    if (catFire <= 0 && catVoid <= 0) {
      var catHint = document.createElement('div');
      catHint.className = 'fs-hint';
      catHint.textContent = '💠 提示: 部分高级融合配方需要融合剂, 可在波次商店购买或击败敌人掉落';
      screen.appendChild(catHint);
    }

    if (!sm || typeof sm.checkFusions !== 'function') {
      var empty = document.createElement('div');
      empty.className = 'fs-empty';
      empty.textContent = '融合系统未就绪';
      screen.appendChild(empty);
      return;
    }

    // ---- T35: 分类标签页(武器 / 技能 / 催化剂) ----
    if (!this._fusionTab) this._fusionTab = 'weapons';
    var fr = cfg.FUSION_RECIPES || {};
    var tabDefs = [
      { key: 'weapons', label: '🔫 武器', count: this._countFusionRecipes(fr.weapons, sm.fusedWeapons) },
      { key: 'skills', label: '✨ 技能', count: this._countFusionRecipes(fr.skills, sm.fusedSkills) },
      { key: 'catalysts', label: '🧪 催化剂' }
    ];
    var tabs = document.createElement('div');
    tabs.className = 'fs-tabs';
    for (var ti = 0; ti < tabDefs.length; ti++) {
      (function(tabDef) {
        var tabBtn = document.createElement('button');
        tabBtn.className = 'fs-tab' + (tabDef.key === self._fusionTab ? ' active' : '');
        tabBtn.textContent = tabDef.label + (typeof tabDef.count === 'number' ? ' (' + tabDef.count + ')' : '');
        tabBtn.addEventListener('click', function() {
          self._fusionTab = tabDef.key;
          self._renderFusionScreen();
        });
        tabs.appendChild(tabBtn);
      })(tabDefs[ti]);
    }
    screen.appendChild(tabs);

    var content = document.createElement('div');
    content.className = 'fs-tab-content';
    screen.appendChild(content);

    if (this._fusionTab === 'weapons') {
      this._renderFusionRecipeList(content, 'weapon', fr.weapons, sm, cfg);
    } else if (this._fusionTab === 'skills') {
      this._renderFusionRecipeList(content, 'skill', fr.skills, sm, cfg);
    } else {
      this._renderFusionCatalysts(content, sm, cfg);
    }

    var closeBtn = document.createElement('button');
    closeBtn.className = 'menu-btn fs-close';
    closeBtn.textContent = '关闭 (F)';
    closeBtn.addEventListener('click', function() { self.closeFusionPanel(); });
    screen.appendChild(closeBtn);
  }

  /** 统计未融合的配方数量(标签角标)。 */
  _countFusionRecipes(recipes, fusedSet) {
    if (!recipes) return 0;
    var n = 0;
    for (var i = 0; i < recipes.length; i++) {
      if (!fusedSet || !fusedSet.has(recipes[i].id)) n++;
    }
    return n;
  }

  /**
   * T35: 渲染一类融合配方卡片(武器/技能)。
   * 每卡: 图标/名称/描述/材料→结果/需求; 条件齐备加 .fs-can-fuse 高亮;
   * 缺失条件红字标注; 底部「合成」按钮 → 确认预览 → onFusionExecute。
   * 未点击合成按钮绝不执行融合。
   * 排序: 当前可合成置顶(保持原顺序) → 其余未融合(原顺序) → 已融合置底。
   */
  _renderFusionRecipeList(container, type, recipes, sm, cfg) {
    if (!container) return;
    if (!recipes || recipes.length === 0) {
      var none = document.createElement('div');
      none.className = 'fs-nofus';
      none.textContent = '暂无' + (type === 'weapon' ? '武器' : '技能') + '融合配方';
      container.appendChild(none);
      return;
    }

    var fr = cfg.FUSION_RECIPES || {};
    var requiredLevel = fr.requiredLevel || 5;
    var tier2Level = fr.tier2RequiredLevel || requiredLevel;
    var isWeapon = type === 'weapon';
    var noFused = { has: function () { return false; } };
    var fusedSet = (isWeapon ? sm.fusedWeapons : sm.fusedSkills) || noFused;
    var self = this;

    // 预计算每张卡状态, 按「可合成 → 其余 → 已融合」排序(同组保持原顺序)
    var entries = [];
    for (var i = 0; i < recipes.length; i++) {
      (function(recipe, idx) {
        var fused = fusedSet.has(recipe.id);
        var info = self._fusionRecipeState(recipe, isWeapon, sm, cfg, requiredLevel, tier2Level);
        entries.push({ recipe: recipe, fused: fused, info: info, idx: idx });
      })(recipes[i], i);
    }
    entries.sort(function(a, b) {
      var rankA = a.fused ? 2 : (a.info.canFuse ? 0 : 1);
      var rankB = b.fused ? 2 : (b.info.canFuse ? 0 : 1);
      if (rankA !== rankB) return rankA - rankB;
      return a.idx - b.idx;
    });

    for (var e = 0; e < entries.length; e++) {
      (function(entry) {
        var recipe = entry.recipe;
        var fused = entry.fused;
        var info = entry.info;

        var card = document.createElement('div');
        card.className = 'fs-card' + (fused ? ' fs-fused' : (info.canFuse ? ' fs-can-fuse' : ''));

        // 图标 + 名称 + 状态标签
        var head = document.createElement('div');
        head.className = 'fs-card-head';
        var iconEl = document.createElement('span');
        iconEl.className = 'fs-card-icon';
        iconEl.textContent = recipe.icon || (isWeapon ? '🔫' : '✨');
        head.appendChild(iconEl);
        var nameEl = document.createElement('span');
        nameEl.className = 'fs-card-title';
        nameEl.textContent = recipe.name || '融合';
        head.appendChild(nameEl);
        if (fused) {
          var fusedTag = document.createElement('span');
          fusedTag.className = 'fs-fused-tag';
          fusedTag.textContent = '已融合';
          head.appendChild(fusedTag);
        } else if (info.canFuse) {
          var canTag = document.createElement('span');
          canTag.className = 'fs-can-tag';
          canTag.textContent = '可合成';
          head.appendChild(canTag);
        }
        card.appendChild(head);

        // 材料 → 结果
        var recipeLine = document.createElement('div');
        recipeLine.className = 'fs-card-recipe';
        recipeLine.innerHTML = info.ingA + ' + ' + info.ingB + ' → <b>' + info.resultName + '</b>';
        card.appendChild(recipeLine);

        // 描述
        if (recipe.description) {
          var descEl = document.createElement('div');
          descEl.className = 'fs-card-desc';
          descEl.innerHTML = self._formatRichDesc(recipe.description);
          card.appendChild(descEl);
        }

        // 需求行
        var reqEl = document.createElement('div');
        reqEl.className = 'fs-card-req';
        reqEl.innerHTML = info.reqText;
        card.appendChild(reqEl);

        // 缺失条件(红色小字)
        if (!fused && info.missing.length > 0) {
          var missEl = document.createElement('div');
          missEl.className = 'fs-missing';
          missEl.textContent = '⚠ ' + info.missing.join(' · ');
          card.appendChild(missEl);
        }

        // 合成按钮 — 只有点击按钮才走确认/融合流程
        var btn = document.createElement('button');
        btn.className = 'fs-fuse-btn';
        btn.textContent = fused ? '已融合' : (info.canFuse ? '🔀 合成' : '🔒 条件不足');
        btn.disabled = fused || !info.canFuse;
        btn.addEventListener('click', function() {
          var preview = self._buildFusionPreview(type, recipe);
          self.showFusionConfirm(recipe, function() {
            if (typeof self.onFusionExecute === 'function') {
              self.onFusionExecute({ type: type, recipe: recipe });
            }
            self._renderFusionScreen();
          }, null, preview);
        });
        card.appendChild(btn);

        container.appendChild(card);
      })(entries[e]);
    }
  }

  /**
   * T35: 计算单个配方可合成性 + 缺失条件 + 展示名(与 checkFusions 同规则)。
   */
  _fusionRecipeState(recipe, isWeapon, sm, cfg, requiredLevel, tier2Level) {
    var missing = [];
    var ingA = '', ingB = '', resultName = '', reqText = '';
    var reqLvl = recipe.tier === 2 ? tier2Level : requiredLevel;

    if (isWeapon) {
      var wA = cfg.WEAPONS ? cfg.WEAPONS[recipe.ingredientA] : null;
      var wB = cfg.WEAPONS ? cfg.WEAPONS[recipe.ingredientB] : null;
      var wR = cfg.WEAPONS ? cfg.WEAPONS[recipe.result] : null;
      ingA = (wA && wA.icon ? wA.icon + ' ' : '') + (wA ? wA.name : recipe.ingredientA);
      ingB = (wB && wB.icon ? wB.icon + ' ' : '') + (wB ? wB.name : recipe.ingredientB);
      resultName = (wR && wR.icon ? wR.icon + ' ' : '') + (wR ? wR.name : recipe.result);

      var lvlA = sm.weaponLevels ? (sm.weaponLevels.get(recipe.ingredientA) || 0) : 0;
      var lvlB = sm.weaponLevels ? (sm.weaponLevels.get(recipe.ingredientB) || 0) : 0;
      if (lvlA < reqLvl) missing.push((wA ? wA.name : recipe.ingredientA) + ' 需等级 ' + reqLvl + '(现 ' + lvlA + ')');
      if (lvlB < reqLvl) missing.push((wB ? wB.name : recipe.ingredientB) + ' 需等级 ' + reqLvl + '(现 ' + lvlB + ')');
    } else {
      var cfgA = this._findSkillCfg(cfg, recipe.ingredientA);
      var cfgB = this._findSkillCfg(cfg, recipe.ingredientB);
      var cfgR = this._findSkillCfg(cfg, recipe.result);
      ingA = (cfgA && cfgA.icon ? cfgA.icon + ' ' : '') + (cfgA ? cfgA.name : recipe.ingredientA);
      ingB = (cfgB && cfgB.icon ? cfgB.icon + ' ' : '') + (cfgB ? cfgB.name : recipe.ingredientB);
      resultName = (cfgR && cfgR.icon ? cfgR.icon + ' ' : '') + (cfgR ? cfgR.name : recipe.result);
      var hasA = sm.learnedSkills ? sm.learnedSkills.has(recipe.ingredientA) : false;
      var hasB = sm.learnedSkills ? sm.learnedSkills.has(recipe.ingredientB) : false;
      if (!hasA) missing.push((cfgA ? cfgA.name : recipe.ingredientA) + ' 未学习');
      if (!hasB) missing.push((cfgB ? cfgB.name : recipe.ingredientB) + ' 未学习');
    }

    var coreOk = (sm.fusionCoreCount || 0) > 0;
    if (!coreOk) missing.push('需 1 融合核心');

    if (recipe.catalyst) {
      var catName = recipe.catalyst === 'catalystFire' ? '元素融合剂' : '传奇融合剂';
      var catCount = (typeof sm._catalystCount === 'function')
        ? sm._catalystCount(recipe.catalyst)
        : (recipe.catalyst === 'catalystFire' ? (sm.catalystFireCount || 0) : (sm.catalystVoidCount || 0));
      if (catCount <= 0) missing.push('需 1 ' + catName);
    }

    // 需求摘要行
    var parts = [];
    parts.push(isWeapon ? '🔺 材料等级 ' + reqLvl : '🎓 已学材料');
    parts.push('🔮 1 融合核心');
    if (recipe.catalyst) {
      parts.push('🧪 消耗' + (recipe.catalyst ? ' + 1 ' + (recipe.catalyst === 'catalystFire' ? '元素融合剂' : '传奇融合剂') : ''));
    }
    reqText = parts.join(' · ');

    return {
      canFuse: missing.length === 0,
      missing: missing,
      ingA: ingA,
      ingB: ingB,
      resultName: resultName,
      reqText: reqText
    };
  }

  /** 按 id 查技能配置(缓存 Map 优先, 回退线性扫描)。 */
  _findSkillCfg(cfg, id) {
    var hit = _getSkillCfgMap().get(id);
    if (hit) return hit;
    if (cfg && cfg.SKILLS) {
      for (var i = 0; i < cfg.SKILLS.length; i++) {
        if (cfg.SKILLS[i].id === id) return cfg.SKILLS[i];
      }
    }
    return null;
  }

  /**
   * T35: 催化剂 tab — 展示两种融合剂持有量与消耗配方清单。
   */
  _renderFusionCatalysts(container, sm, cfg) {
    if (!container) return;
    var cats = [
      { key: 'catalystFire', icon: '🧪', name: '元素融合剂', count: sm ? (sm.catalystFireCount || 0) : 0, color: '#ff8844' },
      { key: 'catalystVoid', icon: '💠', name: '传奇融合剂', count: sm ? (sm.catalystVoidCount || 0) : 0, color: '#aa66ff' }
    ];
    var fr = cfg.FUSION_RECIPES || {};
    var self = this;
    for (var ci = 0; ci < cats.length; ci++) {
      (function(cat) {
        var card = document.createElement('div');
        card.className = 'fs-cat-card';
        card.style.borderColor = cat.color + '66';
        card.innerHTML = '<div class="fs-cat-card-icon" style="color:' + cat.color + '">' + cat.icon + '</div>' +
          '<div class="fs-cat-card-info">' +
          '<div class="fs-cat-card-name">' + cat.name + '</div>' +
          '<div class="fs-cat-card-count">持有 ' + cat.count + ' 个</div>' +
          '</div>';
        container.appendChild(card);

        var allRecipes = [];
        var weps = fr.weapons || [];
        var skls = fr.skills || [];
        for (var w = 0; w < weps.length; w++) {
          if (weps[w].catalyst === cat.key) allRecipes.push({ type: 'weapon', recipe: weps[w] });
        }
        for (var sk = 0; sk < skls.length; sk++) {
          if (skls[sk].catalyst === cat.key) allRecipes.push({ type: 'skill', recipe: skls[sk] });
        }
        if (allRecipes.length === 0) {
          var noneEl = document.createElement('div');
          noneEl.className = 'fs-cat-none';
          noneEl.textContent = '无配方消耗该融合剂';
          container.appendChild(noneEl);
          return;
        }
        for (var r = 0; r < allRecipes.length; r++) {
          (function(item) {
            var rec = item.recipe;
            var noFused = { has: function () { return false; } };
            var fused = item.type === 'weapon'
              ? ((sm.fusedWeapons || noFused).has(rec.id))
              : ((sm.fusedSkills || noFused).has(rec.id));
            var chip = document.createElement('div');
            chip.className = 'fs-cat-chip' + (fused ? ' fs-cat-fused' : '');
            chip.innerHTML = (rec.icon || '✨') + ' ' + (rec.name || rec.id) +
              (fused ? ' <span class="fs-fused-tag">已融合</span>' : '');
            container.appendChild(chip);
          })(allRecipes[r]);
        }
      })(cats[ci]);
    }
  }

  /**
   * T35: 融合结果数值预览(确认框用)。
   * @param {string} type - 'weapon' | 'skill'
   * @param {object} recipe - 融合配方
   * @returns {string} 预览 HTML
   */
  _buildFusionPreview(type, recipe) {
    var cfg = window.GAME_CONFIG || {};
    var html = '';
    if (type === 'weapon') {
      var w = cfg.WEAPONS ? cfg.WEAPONS[recipe.result] : null;
      if (!w) return '<div class="fp-muted">结果武器配置缺失</div>';
      var parts = [];
      if (typeof w.damage === 'number') parts.push('⚔️ 伤害 ' + w.damage);
      if (typeof w.fireRate === 'number') parts.push('🔫 射速 ' + w.fireRate + 'ms');
      if (typeof w.bulletSpeed === 'number') parts.push('💨 弹速 ' + w.bulletSpeed);
      if (typeof w.bulletCount === 'number') parts.push('🔱 弹数 ' + w.bulletCount);
      if (typeof w.pierceCount === 'number') parts.push('🪡 穿透 ' + w.pierceCount);
      if (typeof w.explosionRadius === 'number') parts.push('💥 爆径 ' + w.explosionRadius);
      if (typeof w.chainCount === 'number') parts.push('⚡ 连锁 ' + w.chainCount);
      if (w.special && w.special.attr) parts.push('✨ 成长:' + w.special.attr + ' +' + (w.special.perLevel || 1) + '/级');
      html += '<div class="fp-line fp-title">数值预览</div>';
      html += parts.length
        ? '<div class="fp-line">' + parts.join(' · ') + '</div>'
        : '<div class="fp-line fp-muted">' + (w.description || '') + '</div>';
      if (w.rarity) {
        var rarityLabel = (typeof this._rarityLabel === 'function') ? this._rarityLabel(w.rarity) : w.rarity;
        html += '<div class="fp-line fp-muted">稀有度: ' + rarityLabel + '</div>';
      }
    } else {
      var s = this._findSkillCfg(cfg, recipe.result);
      if (!s) return '<div class="fp-muted">结果技能配置缺失</div>';
      var typeLabel = s.type === 'passive' ? '被动' : (s.type === 'active' ? '主动' : '技能');
      html += '<div class="fp-line fp-title">数值预览 · ' + typeLabel +
        (s.cooldown ? ' · 冷却 ' + Math.round(s.cooldown / 1000) + 's' : '') + '</div>';
      if (s.effects && s.effects.length) {
        for (var i = 0; i < s.effects.length; i++) {
          var e = s.effects[i];
          if (!e) continue;
          var bits = [];
          if (e.action) bits.push('🎯 ' + e.action);
          if (typeof e.damage === 'number') bits.push('伤害 ' + e.damage);
          if (typeof e.radius === 'number') bits.push('半径 ' + e.radius);
          if (typeof e.duration === 'number') bits.push('持续 ' + Math.round(e.duration / 1000) + 's');
          if (typeof e.poisonDamage === 'number') bits.push('毒伤 ' + e.poisonDamage);
          if (typeof e.slowAmount === 'number') bits.push('减速 ' + Math.round(e.slowAmount * 100) + '%');
          if (typeof e.chainCount === 'number') bits.push('连锁 ' + e.chainCount);
          if (typeof e.shieldAmount === 'number') bits.push('护盾 ' + e.shieldAmount);
          if (typeof e.threshold === 'number') bits.push('处决 <' + Math.round(e.threshold * 100) + '%生命');
          html += '<div class="fp-line">' + (bits.length ? bits.join(' · ') : JSON.stringify(e)) + '</div>';
        }
      } else {
        html += '<div class="fp-line fp-muted">' + (s.description || '') + '</div>';
      }
    }
    return html;
  }

  /**
   * 渲染背包内容: 武器槽网格 + 库存物品。
   */
  _renderBackpack() {
    var screen = document.getElementById('backpack-screen');
    if (!screen) return;

    screen.innerHTML = '';
    screen.className = 'menu-screen';
    screen.style.zIndex = '9000';
    screen.style.overflowY = 'auto';
    screen.style.justifyContent = 'flex-start';

    // 标题
    var title = document.createElement('h2');
    title.className = 'bp-title';
    title.textContent = '🎒 背包';
    screen.appendChild(title);

    var subtitle = document.createElement('div');
    subtitle.className = 'bp-subtitle';
    subtitle.textContent = '左栏装备槽：点武器选中 → 点槽位装备 | 点已装备槽卸下 | 道具点一下即用';
    screen.appendChild(subtitle);

    var self = this;
    var wm = window.weaponManager;
    var sm = window.skillManager;
    var cfg = window.GAME_CONFIG;

    // === 属性汇总面板 ===
    var p = window.playerEntity || (window.game ? window.game.player : null);
    if (p) {
      var statPanel = document.createElement('div');
      statPanel.className = 'bp-panel';
      var statTitle = document.createElement('div');
      statTitle.className = 'bp-panel-title';
      statTitle.textContent = '📊 当前属性';
      statPanel.appendChild(statTitle);

      var stats = p.stats || {};
      var hpPct = p.maxHp > 0 ? Math.round(p.hp / p.maxHp * 100) : 0;
      var atkBonus = stats.attack ? Math.round((stats.attack - 1) * 100) : 0;
      var spd = Math.round(p.speed);
      var def = stats.defense ? Math.round(stats.defense * 100) : 0;
      var crit = stats.critRate ? Math.round(stats.critRate * 100) : 0;
      var cdmg = stats.critMult ? Math.round((stats.critMult - 1.5) * 100) : 0;
      var ls = stats.lifesteal ? Math.round(stats.lifesteal * 100) : 0;
      var dodge = stats.dodgeChance ? Math.round(stats.dodgeChance * 100) : 0;
      var ap = stats.armorPenetration ? Math.round(stats.armorPenetration * 100) : 0;
      var regen = stats.hpRegen || 0;
      var wSlots = wm ? (wm.maxWeaponSlots || 0) : (sm ? sm.weaponSlotsUnlocked : 0);
      var pSlots = sm ? (sm.passiveSlotsUnlocked || 0) : 0;
      var cores = sm ? (sm.fusionCoreCount || 0) : 0;

      var statGrid = document.createElement('div');
      statGrid.className = 'bp-stats-grid';
      statGrid.innerHTML =
        '❤️ 生命: ' + Math.floor(p.hp) + '/' + p.maxHp + ' (' + hpPct + '%)<br>' +
        '⚔️ 攻击: ' + (atkBonus >= 0 ? '+' : '') + atkBonus + '%<br>' +
        '👟 速度: ' + spd + '<br>' +
        '🛡️ 减伤: ' + def + '%' +
        '💥 暴击: ' + crit + '%' +
        ' 📈 爆伤: ' + cdmg + '%' +
        '🩸 吸血: ' + ls + '%' +
        ' 💨 闪避: ' + dodge + '%' +
        '🔱 穿甲: ' + ap + '%' +
        ' 💚 再生: ' + regen + '/s' +
        '🔫 武器槽: ' + wSlots +
        ' 🛡️ 被动槽: ' + pSlots +
        '🔮 核心: ' + cores +
        ' 🧪 融合剂: ' + (sm ? (sm.catalystFireCount || 0) : 0) +
        ' 💠 传奇: ' + (sm ? (sm.catalystVoidCount || 0) : 0);

      statPanel.appendChild(statGrid);
      screen.appendChild(statPanel);
    }

    // === 武器 + 库存布局 ===
    var layoutRow = document.createElement('div');
    layoutRow.className = 'bp-layout-row';
    screen.appendChild(layoutRow);

    var equipCol = document.createElement('div');
    equipCol.className = 'bp-equip-col';
    layoutRow.appendChild(equipCol);

    var slotLabel = document.createElement('div');
    slotLabel.className = 'bp-label center';
    slotLabel.textContent = '🔫 装备栏';
    equipCol.appendChild(slotLabel);

    var slotsRow = document.createElement('div');
    slotsRow.id = 'bp-weapon-slots';
    slotsRow.className = 'bp-slots-row';
    equipCol.appendChild(slotsRow);

    var invCol = document.createElement('div');
    invCol.className = 'bp-inv-col';
    layoutRow.appendChild(invCol);

    var selectionHint = document.createElement('div');
    selectionHint.id = 'bp-selection-hint';
    selectionHint.className = 'bp-hint';
    selectionHint.textContent = '点击仓库武器 → 再点左侧槽位装备';
    invCol.appendChild(selectionHint);

    var invLabel = document.createElement('div');
    invLabel.className = 'bp-label';
    invLabel.textContent = '📦 武器仓库';
    invCol.appendChild(invLabel);

    var invGrid = document.createElement('div');
    invGrid.id = 'bp-inv-grid';
    invGrid.className = 'bp-inv-grid';
    invCol.appendChild(invGrid);

    // === 库存: 已拥有武器(按等级排序) ===
    if (sm && sm.weaponLevels) {
      var invWeapons = [];
      sm.weaponLevels.forEach(function(lvl, wid) {
        var wCfg = cfg.WEAPONS ? cfg.WEAPONS[wid] : null;
        if (!wCfg || wCfg.fused) return;
        var inSlot = false;
        if (wm && wm.weaponSlots) {
          for (var _wi = 0; _wi < wm.weaponSlots.length; _wi++) {
            if (wm.weaponSlots[_wi] && wm.weaponSlots[_wi].weaponId === wid) { inSlot = true; break; }
          }
        }
        invWeapons.push({ id: wid, lvl: lvl, cfg: wCfg, equipped: inSlot });
      });
      invWeapons.sort(function(a, b) { return b.lvl - a.lvl; });

      for (var _inv = 0; _inv < invWeapons.length; _inv++) {
        (function(entry) {
          var wid = entry.id;
          var wCfg = entry.cfg;
          var lvl = entry.lvl;
          var itemEl = document.createElement('div');
          itemEl.dataset.weaponId = wid;
          var isSelected = self._backpackSelectedWeapon === wid;
          itemEl.className = 'bp-weapon-item' + (isSelected ? ' selected' : '') + (entry.equipped ? ' equipped' : '');
          itemEl.title = wCfg.name + ' 级' + lvl + (entry.equipped ? ' (已装备)' : '');

          var iconEl = document.createElement('div');
          iconEl.className = 'bp-weapon-icon';
          iconEl.textContent = wCfg.icon || '🔫';
          itemEl.appendChild(iconEl);

          var nameEl = document.createElement('div');
          nameEl.className = 'bp-weapon-name';
          nameEl.textContent = wCfg.name;
          itemEl.appendChild(nameEl);

          var lvlEl = document.createElement('div');
          lvlEl.className = 'bp-weapon-lvl';
          lvlEl.textContent = '级' + lvl + (entry.equipped ? ' ✓' : '');
          itemEl.appendChild(lvlEl);

          itemEl.addEventListener('click', function() {
            self._backpackSelectedWeapon = (self._backpackSelectedWeapon === wid) ? null : wid;
            self._backpackUpdateInventorySelection();
          });

          invGrid.appendChild(itemEl);
        })(invWeapons[_inv]);
      }
    }

    this._backpackRefreshWeaponSlots();

    // === 被动技能槽行 ===
    var passiveLabel = document.createElement('div');
    passiveLabel.className = 'bp-label mt';
    var passiveUsed = sm && typeof sm._countEquippedPassiveSkills === 'function'
      ? sm._countEquippedPassiveSkills() : 0;
    var passiveMax = sm ? (sm.passiveSlotsUnlocked || 0) : 0;
    passiveLabel.textContent = '🛡️ 被动技能槽 (' + passiveUsed + '/' + passiveMax + ')';
    screen.appendChild(passiveLabel);

    var passiveRow = document.createElement('div');
    passiveRow.className = 'bp-passive-row';
    screen.appendChild(passiveRow);

    for (var pi = 0; pi < passiveMax; pi++) {
      var pSlotEl = document.createElement('div');
      pSlotEl.className = 'bp-passive-slot';
      passiveRow.appendChild(pSlotEl);
    }
    // 用已学习被动技能填充被动槽
    if (sm && sm.learnedSkills) {
      var passiveIdx = 0;
      var passiveIds = Array.from(sm.learnedSkills.keys());
      for (var psk = 0; psk < passiveIds.length && passiveIdx < passiveMax; psk++) {
        var _pskId = passiveIds[psk];
        var _pskCfg = null;
        for (var _pskJ = 0; _pskJ < (cfg.SKILLS || []).length; _pskJ++) {
          if (cfg.SKILLS[_pskJ].id === _pskId) { _pskCfg = cfg.SKILLS[_pskJ]; break; }
        }
        if (!_pskCfg || _pskCfg.type !== 'passive') continue;
        var slotEl = passiveRow.children[passiveIdx];
        if (!slotEl) break;
        slotEl.classList.add('filled');
        slotEl.textContent = _pskCfg.icon || '🛡️';
        var pLvl = document.createElement('span');
        pLvl.className = 'bp-passive-lvl';
        pLvl.textContent = '级' + (sm.learnedSkills.get(_pskId) || 1);
        slotEl.appendChild(pLvl);
        slotEl.title = _pskCfg.name;
        passiveIdx++;
      }
      for (var emptyPi = passiveIdx; emptyPi < passiveMax; emptyPi++) {
        var emptyEl = passiveRow.children[emptyPi];
        if (emptyEl) { emptyEl.classList.add('empty'); emptyEl.textContent = '－'; }
      }
    }

    // === 已学习技能区 ===
    var skillLabel = document.createElement('div');
    skillLabel.className = 'bp-label mt';
    skillLabel.textContent = '✨ 已学技能';
    screen.appendChild(skillLabel);

    var skillGrid = document.createElement('div');
    skillGrid.className = 'bp-skill-grid';
    if (sm && sm.learnedSkills && sm.learnedSkills.size > 0) {
      var skillIds = Array.from(sm.learnedSkills.keys()).slice(0, 12);
      for (var si = 0; si < skillIds.length; si++) {
        var _sid = skillIds[si];
        var _sCfg = null;
        for (var _sj = 0; _sj < (cfg.SKILLS || []).length; _sj++) {
          if (cfg.SKILLS[_sj].id === _sid) { _sCfg = cfg.SKILLS[_sj]; break; }
        }
        var _sIcon = _sCfg ? (_sCfg.icon || '✨') : '✨';
        var _sName = _sCfg ? _sCfg.name : _sid;
        var _sEl = document.createElement('div');
        _sEl.className = 'bp-skill-chip';
        _sEl.innerHTML = '<span>' + _sIcon + '</span><span class="bp-skill-chip-name">' + _sName.substring(0,4) + '</span>';
        _sEl.title = _sName;
        skillGrid.appendChild(_sEl);
      }
    } else {
      skillGrid.className = 'bp-empty-state';
      skillGrid.textContent = '尚未学习任何技能';
    }
    screen.appendChild(skillGrid);

    // === 物品 / 消耗品区 ===
    var itemLabel = document.createElement('div');
    itemLabel.className = 'bp-label';
    itemLabel.textContent = '📦 道具（点击使用）';
    screen.appendChild(itemLabel);

    var itemRow = document.createElement('div');
    itemRow.className = 'bp-item-row';
    var inRunItems = window._inRunItems || [];
    if (inRunItems.length > 0) {
      for (var ii = 0; ii < inRunItems.length; ii++) {
        (function(itemData, idx) {
          var iEl = document.createElement('div');
          iEl.className = 'bp-item-chip';
          iEl.title = '点击使用';
          var topRow = document.createElement('div');
          topRow.className = 'bp-item-top';
          topRow.innerHTML = '<span>' + (itemData.icon || '📦') + '</span><span class="bp-item-name">' + (itemData.name || '道具') + '</span>';
          iEl.appendChild(topRow);
          if (itemData.useEffect) {
            var hint = document.createElement('div');
            hint.className = 'bp-item-hint';
            var fx = itemData.useEffect;
            if (fx.heal) hint.textContent = '恢复 ' + fx.heal + ' 生命';
            else if (fx.healFull && fx.clearDebuffs) hint.textContent = '满血并清除负面状态';
            else if (fx.healFull) hint.textContent = '恢复全部生命';
            else if (fx.shield) hint.textContent = '护盾 +' + fx.shield;
            iEl.appendChild(hint);
          }
          iEl.addEventListener('click', function() {
            if (typeof window._useInRunItem === 'function') {
              window._useInRunItem(idx);
              self._renderBackpack();
            }
          });
          itemRow.appendChild(iEl);
        })(inRunItems[ii], ii);
      }
    } else {
      itemRow.className = 'bp-empty-state';
      itemRow.textContent = '无道具（可在波次商店购买）';
    }
    screen.appendChild(itemRow);

    // === 融合核心数量与手动融合 ===
    var fusionSection = document.createElement('div');
    fusionSection.id = 'backpack-fusion-section';
    fusionSection.className = 'bp-fusion-section';
    screen.appendChild(fusionSection);

    var coreCount = sm ? (sm.fusionCoreCount || 0) : 0;
    var catFire = sm ? (sm.catalystFireCount || 0) : 0;
    var catVoid = sm ? (sm.catalystVoidCount || 0) : 0;
    var coreLabel = document.createElement('div');
    coreLabel.className = 'bp-label';
    coreLabel.textContent = '🔮 融合核心: ' + coreCount + ' 个';
    fusionSection.appendChild(coreLabel);

    var catLabel = document.createElement('div');
    catLabel.className = 'bp-cat-label';
    catLabel.textContent = '🧪 元素融合剂: ' + catFire + '  |  💠 传奇融合剂: ' + catVoid;
    fusionSection.appendChild(catLabel);

    if (sm && typeof sm.checkFusions === 'function') {
      var fusions = sm.checkFusions();
      if (fusions.length > 0 && coreCount > 0) {
        var fusionHint = document.createElement('div');
        fusionHint.className = 'bp-fusion-hint';
        fusionHint.textContent = '✨ 以下武器/技能可进行融合:';
        fusionSection.appendChild(fusionHint);

        for (var fi = 0; fi < fusions.length; fi++) {
          (function(fusionItem) {
            var fBtn = document.createElement('button');
            var isWeapon = fusionItem.type === 'weapon';
            var recipe = fusionItem.recipe;
            var rName = recipe.name || (isWeapon ? '武器融合' : '技能融合');
            fBtn.className = 'bp-fusion-btn';
            fBtn.innerHTML = '🔀 ' + rName + ' <span class="bp-fusion-cost">消耗 1 核心' + (recipe.catalyst ? ' + 融合剂' : '') + '</span>';

            if (isWeapon) {
              var wA = cfg.WEAPONS ? cfg.WEAPONS[recipe.ingredientA] : null;
              var wB = cfg.WEAPONS ? cfg.WEAPONS[recipe.ingredientB] : null;
              var wR = cfg.WEAPONS ? cfg.WEAPONS[recipe.result] : null;
              fBtn.title = (wA ? wA.name : recipe.ingredientA) + ' + ' + (wB ? wB.name : recipe.ingredientB) + ' → ' + (wR ? wR.name : recipe.result) +
                (recipe.catalyst ? '（需 ' + (recipe.catalyst === 'catalystFire' ? '元素融合剂' : '传奇融合剂') + '）' : '');
            }

            fBtn.addEventListener('click', function() {
              if (isWeapon && typeof sm.executeWeaponFusion === 'function') {
                sm.executeWeaponFusion(recipe);
              } else if (!isWeapon && typeof sm.executeSkillFusion === 'function') {
                sm.executeSkillFusion(recipe);
              }
              self._renderBackpack();
            });
            fusionSection.appendChild(fBtn);
          })(fusions[fi]);
        }
      } else if (coreCount > 0) {
        var noFusion = document.createElement('div');
        noFusion.className = 'bp-muted';
        noFusion.textContent = '当前没有可用的融合配方';
        fusionSection.appendChild(noFusion);
      }
    }

    // === 关闭按钮 ===
    var closeBtn = document.createElement('button');
    closeBtn.className = 'menu-btn bp-close';
    closeBtn.textContent = '关闭背包 (I)';
    closeBtn.addEventListener('click', function() {
      self.closeBackpack();
    });
    screen.appendChild(closeBtn);

    // ESC 关闭 — 重新添加前移除过期处理器(防止重新渲染时监听器泄漏)
    if (this._backpackEscHandler) {
      document.removeEventListener('keydown', this._backpackEscHandler);
    }
    this._backpackEscHandler = function(e) {
      if (!e.repeat && e.key === 'Escape') {
        e.preventDefault();
        self.closeBackpack();
      }
    };
    document.addEventListener('keydown', this._backpackEscHandler);
  }

  _backpackUpdateInventorySelection() {
    var grid = document.getElementById('bp-inv-grid');
    if (!grid) return;
    var cfg = window.GAME_CONFIG;
    var sel = this._backpackSelectedWeapon;
    for (var i = 0; i < grid.children.length; i++) {
      var el = grid.children[i];
      var wid = el.dataset.weaponId;
      var isSelected = sel === wid;
      var equipped = el.title && el.title.indexOf('已装备') >= 0;
      el.classList.toggle('selected', isSelected);
      el.classList.toggle('equipped', equipped);
    }
    var hint = document.getElementById('bp-selection-hint');
    if (hint) {
      if (sel && cfg && cfg.WEAPONS && cfg.WEAPONS[sel]) {
        hint.textContent = '已选: ' + cfg.WEAPONS[sel].name + ' — 点击左侧槽位装备';
        hint.classList.add('selected');
      } else {
        hint.textContent = '点击仓库武器 → 再点左侧槽位装备';
        hint.classList.remove('selected');
      }
    }
  }

  _backpackRefreshWeaponSlots() {
    var slotsRow = document.getElementById('bp-weapon-slots');
    var wm = window.weaponManager;
    var sm = window.skillManager;
    var cfg = window.GAME_CONFIG;
    if (!slotsRow || !wm) return;
    slotsRow.innerHTML = '';
    var maxWSlots = wm.maxWeaponSlots || (sm && sm.MAX_WEAPON_SLOTS) || 6;
    var self = this;
    for (var i = 0; i < Math.min(maxWSlots, wm.weaponSlots.length); i++) {
      var slot = wm.weaponSlots[i];
      var slotEl = document.createElement('div');
      slotEl.className = 'bp-slot' + (slot ? ' filled' : ' empty');
      slotEl.title = '槽位 ' + (i + 1);
      if (slot) {
        var wCfg = cfg.WEAPONS ? cfg.WEAPONS[slot.weaponId] : null;
        slotEl.textContent = wCfg ? (wCfg.icon || '🔫') : '🔫';
        var lvlBadge = document.createElement('span');
        lvlBadge.className = 'bp-slot-lvl';
        lvlBadge.textContent = '级' + (slot.level || 1);
        slotEl.appendChild(lvlBadge);
        (function(slotIdx) {
          slotEl.addEventListener('click', function() {
            if (self._backpackSelectedWeapon) self._backpackEquipToSlot(slotIdx);
            else self._backpackUnequipWeapon(slotIdx);
          });
        })(i);
      } else {
        slotEl.textContent = '－';
        (function(slotIdx) {
          slotEl.addEventListener('click', function() { self._backpackEquipToSlot(slotIdx); });
        })(i);
      }
      slotsRow.appendChild(slotEl);
    }
  }

  _backpackUnequipWeapon(slotIndex) {
    var wm = window.weaponManager;
    if (!wm || !wm.weaponSlots[slotIndex]) return;
    wm.removeWeaponFromSlot(slotIndex);
    this.showToast('🗑️ 卸载武器 (槽位 ' + (slotIndex + 1) + ')', 1500, '#ffaa44');
    this._backpackRefreshWeaponSlots();
    this._backpackUpdateInventorySelection();
  }

  _backpackEquipToSlot(slotIndex) {
    if (!this._backpackSelectedWeapon) {
      this.showToast('请先从仓库选择一把武器', 1500, '#ff4444');
      return;
    }

    var wm = window.weaponManager;
    var sm = window.skillManager;
    if (!wm) return;

    var weaponId = this._backpackSelectedWeapon;
    var curLvl = sm ? (sm.weaponLevels.get(weaponId) || 0) : 0;

    // 检查武器是否已在其他槽位
    for (var i = 0; i < wm.weaponSlots.length; i++) {
      if (wm.weaponSlots[i] && wm.weaponSlots[i].weaponId === weaponId) {
        // 交换: 从旧槽位移动到新槽位
        var oldSlot = wm.weaponSlots[i];
        wm.weaponSlots[i] = wm.weaponSlots[slotIndex];
        wm.weaponSlots[slotIndex] = oldSlot;
        this._backpackSelectedWeapon = null;
        this.showToast('🔄 交换武器到槽位 ' + (slotIndex + 1), 1500, '#ffdd00');
        this._backpackRefreshWeaponSlots();
        this._backpackUpdateInventorySelection();
        return;
      }
    }

    // 武器不在任何槽位: 装备到槽位
    wm.addWeaponToSlot(weaponId, slotIndex);
    if (curLvl > 0 && wm.weaponSlots[slotIndex]) {
      wm.weaponSlots[slotIndex].level = curLvl;
    }

    this._backpackSelectedWeapon = null;
    var wCfg = GAME_CONFIG.WEAPONS ? GAME_CONFIG.WEAPONS[weaponId] : null;
    this.showToast('✅ ' + (wCfg ? wCfg.name : weaponId) + ' 装备到槽位 ' + (slotIndex + 1), 1500, '#44ff44');
    this._backpackRefreshWeaponSlots();
    this._backpackUpdateInventorySelection();
  }
}

// ====================================================================
//  单例导出
// ====================================================================
window.UIManager = UIManager;
window.ui = new UIManager();
