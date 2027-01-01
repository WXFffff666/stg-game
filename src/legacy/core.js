/**
 * STG 游戏核心引擎
 * 游戏循环、对象池、画布管理、场景系统、实体管理。
 * 
 * 全局对象: window.game = Game 实例
 * 其他模块通过 window.game 访问引擎
 */

// ============================================================
//  对象池
// ============================================================

/**
 * 预分配的可复用对象池。
 * 按需动态扩展,永不收缩(无 GC 压力)。
 * 通过类数组接口与 game.getFromPool / game.returnToPool 兼容。
 */

// @config-shim —— 见 tools/add-config-shim.mjs
// GAME_CONFIG 已迁到 src/data/game-config.ts（ES 模块导出）。本模块在**求值期**
// 就要读它（顶层 IIFE），而 runtime.ts 的 window.GAME_CONFIG 注入因 ES 静态
// import 提升永远晚于本模块。这里从 window 取成模块级变量，让所有裸引用
// 指向同一个对象，与注入时机无关。
var GAME_CONFIG = (typeof window !== 'undefined' && window.GAME_CONFIG) || {};

class ObjectPool {
  /**
   * @param {Function} factory - 创建新对象: factory()
   * @param {number}   initialSize - 预分配的对象数量
   */
  constructor(factory, initialSize) {
    this._items = [];
    this._factory = factory;
    for (var i = 0; i < (initialSize || 0); i++) {
      this._items.push(factory());
    }
  }

  /** 池中可用(非活跃)对象数量。 */
  get length() { return this._items.length; }

  /**
   * 从池中取出并返回一个对象。
   * 池为空时,通过 factory 新建一个(动态扩展)。
   */
  pop() {
    if (this._items.length > 0) {
      return this._items.pop();
    }
    return this._factory();
  }

  /**
   * 将对象归还池中。
   * 始终接受——池永不收缩。
   */
  push(obj) {
    this._items.push(obj);
  }
}

// 暴露到全局,供其他模块使用
window.ObjectPool = ObjectPool;

// ============================================================
//  事件发射器
// ============================================================

/**
 * 简单事件发射器，为流派效果系统提供事件驱动架构。
 * 支持 on/off/emit 基本事件订阅与触发。
 */
class EventEmitter {
  constructor() {
    this._listeners = {};
  }

  /**
   * 订阅事件
   * @param {string} event - 事件名称
   * @param {Function} callback - 回调函数
   */
  on(event, callback) {
    if (!this._listeners[event]) this._listeners[event] = [];
    this._listeners[event].push(callback);
  }

  /**
   * 取消订阅事件
   * @param {string} event - 事件名称
   * @param {Function} callback - 要移除的回调函数
   */
  off(event, callback) {
    if (!this._listeners[event]) return;
    this._listeners[event] = this._listeners[event].filter(function(cb) { return cb !== callback; });
  }

  /**
   * 触发事件
   * @param {string} event - 事件名称
   * @param {*} data - 事件数据
   */
  emit(event, data) {
    if (!this._listeners[event]) return;
    for (var i = 0; i < this._listeners[event].length; i++) {
      this._listeners[event][i](data);
    }
  }
}

// 暴露到全局
window.EventEmitter = EventEmitter;

class Game {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this.width = GAME_CONFIG.BALANCE.CANVAS_WIDTH;
    this.height = GAME_CONFIG.BALANCE.CANVAS_HEIGHT;
    this.scale = 1;
    this.offsetX = 0;
    this.offsetY = 0;

    // 画布设计分辨率(16:9 信箱模式)
    this.canvasW = 1280;
    this.canvasH = 720;
    this.gameScale = 1;
    this.gameOffsetX = 0;
    this.gameOffsetY = 0;

    // 游戏状态
    this.scene = GAME_CONFIG.SCENES.MENU;
    this.previousScene = null;
    this.isPaused = false;
    this.isRunning = false;
    this.rafId = null;
    this.lastTime = 0;
    this.gameTime = 0;
    this.difficulty = 0;
    this.score = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.maxCombo = 0;
    this.kills = 0;

    // 输入状态
    this.mouseX = this.width / 2;
    this.mouseY = this.height / 2;
    this.isPointerDown = false;
    this.pointerActive = false;
    this.flightKeys = new Set();
    this.flightPointerId = null;
    this.flightInputMode = "pointer";
    this.flightDrag = null;

    // 设备检测：宽度<768px判定为手机
    this.isMobile = window.innerWidth < 768;

    // 特效质量（影响粒子/混合模式开销）
    this.effectsQuality = 'medium';
    if (window.SettingsManager) {
      this.effectsQuality = SettingsManager.load().effectsQuality || 'medium';
    }
    try {
      var savedFx = localStorage.getItem('stg_effects_quality');
      if (savedFx) this.effectsQuality = savedFx;
    } catch (e) { /* ignore */ }

    // 碰撞查询复用缓冲，避免每帧分配数组
    this._nearbyScratch = [];
    this._hudFrame = 0;

    // Swarmer 蜂群 AI 共享质心缓存（每 0.25s 重算一次，避免每帧 O(n²) 遍历）
    this._swarmCentroid = { x: 0, y: 0, count: 0, valid: false, timer: 0 };

    // 实体池
    this.entities = [];
    this.pendingAdd = [];
    this.pendingRemove = [];
    // 游标提示: 记录上次驱逐落在 800 实体上限时的槽位。
    // 让 addEntity 能以摊还 O(1) 找到一个非活跃实体进行驱逐,而
    // 不是每次添加都做全量 O(n) 扫描(见 addEntity)。
    this._inactiveHint = 0;

    // 用于快速迭代的实体分类数组
    this.players = [];
    this.enemies = [];
    this.playerBullets = [];
    this.enemyBullets = [];
    this.items = [];
    this.particles = [];
    this.obstacles = [];

    // 绘制层桶: 每个已分类实体(伤害数字除外,它不由 _draw 绘制)也会
    // 被推入 layerBuckets[drawLayer],因此 _draw 只需 8 次桶遍历,
    // 而不是 8 层 × 7 个分类数组 = 56 次。
    this.layerBuckets = Array.from({ length: 8 }, () => []);

    // 对象池(在 _initPools 中所有类加载完成后预分配)
    this.bulletPool = [];
    this.particlePool = [];
    this.itemPool = [];
    this.enemyPool = [];
    this.damageNumberPool = [];

    // Entity limits per category (从配置读取)
    // 子弹上限分品类: 玩家/敌方互不挤占,敌方弹幕带保底(高火力下仍可见)
    this.ENTITY_LIMITS = {
      enemies: GAME_CONFIG.BALANCE.POOL_ENEMIES,
      bullets: GAME_CONFIG.BALANCE.POOL_BULLETS, // 总子弹池(保留兼容,实际限制由 playerBullets/enemyBullets 承担)
      // 玩家子弹上限(桌面)。
      //
      // 从 200 提到 300 的原因（用户反馈"武器多了子弹被吞掉"）：
      // 满配 8 槽、单次齐射 5-8 发时，200 的额度在 1 秒内就被在飞弹体占满，
      // 于是每发新弹都要驱逐一颗**仍在飞**的旧弹（perf-ext 的回收补丁），
      // 玩家看到的就是"某把武器的子弹凭空消失"。上限必须大于在飞量峰值，
      // 否则回收策略无论怎么排都只能二选一：丢内容 或 丢新弹。
      playerBullets: 300,
      enemyBullets: 150,  // 敌方子弹上限(桌面)
      ENEMY_BULLET_FLOOR: 60, // 敌方弹幕保底: 任何性能档位下敌方子弹上限不低于此值
      particles: GAME_CONFIG.BALANCE.POOL_PARTICLES,
      items: 30,
      // BOSS 独立上限（含中 Boss）。BOSS 允许突破普通敌机上限，但不能无界：
      // 5 分钟长局实测曾达 361 个敌机（上限 120），因为旧实现让 BOSS 完全
      // 跳过上限检查，而 BOSS 召唤物本身也是 enemy。48 足够容纳"两个终局 BOSS
      // + 各 20 召唤物"的极端场景，同时把长局累积挡在上限之外。
      BOSS_CAP: 48,
    };

    // 全局时间缩放(用于慢动作效果)
    this.timeScale = 1.0;

    // 屏幕震动
    this.shakeX = 0;
    this.shakeY = 0;
    this.shakeIntensity = 0;
    this.shakeDuration = 0;
    this.shakeEnabled = true;

    // 打击停顿 / 帧冻结
    this.hitstopTimer = 0;
    this.hitstopResumeTimer = 0;
    this.hitstopFlashAlpha = 0;
    this._preHitstopTimeScale = 1.0;

    // 玩家引用(单人游戏)
    this.player = null;

    // 供 UI 使用的回调
    this.onSceneChange = null;

    // 绑定方法
    this._loop = this._loop.bind(this);
    this._onResize = this._onResize.bind(this);
    this._onPointerMove = this._onPointerMove.bind(this);
    this._onPointerDown = this._onPointerDown.bind(this);
    this._onPointerUp = this._onPointerUp.bind(this);
    this._onKeyDown = this._onKeyDown.bind(this);
  }

  init(canvasId) {
    this.canvas = document.getElementById(canvasId);
    if (!this.canvas) {
      console.error('Canvas element not found:', canvasId);
      return;
    }
    this.ctx = this.canvas.getContext('2d');

    // 事件监听器
    window.addEventListener('resize', this._onResize);
    this.canvas.addEventListener('pointermove', this._onPointerMove);
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    this.canvas.addEventListener('pointerup', this._onPointerUp);
    this.canvas.addEventListener('pointercancel', this._onPointerUp);
    this.canvas.addEventListener('lostpointercapture', this._onPointerUp);
    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', e => this.flightKeys.delete(e.code));
    const suspendFlight = () => {
      this._resetFlightInput();
      if (this.scene === GAME_CONFIG.SCENES.GAMEPLAY && !this.isPaused) {
        this.pause();
        this._syncPauseOverlay();
      }
    };
    window.addEventListener('blur', suspendFlight);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) suspendFlight();
    });

    // 阻止画布上的右键菜单
    this.canvas.addEventListener('contextmenu', e => e.preventDefault());

    this._onResize();
    this._initPools();
    console.log('STG Engine initialized');
  }

  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this._loop);
  }

  stop() {
    this.isRunning = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  pause() {
    this._resetFlightInput();
    this.isPaused = true;
  }

  resume() {
    this.isPaused = false;
    this.lastTime = performance.now();
    // Resume actions also occur through buttons/panels, not just the keyboard request.
    // Leaving a stale pause scene prevents later level-up/shop transitions.
    if (window.sceneStack?.active === 'pause') {
      try { window.sceneStack.back(); } catch {}
    }
  }

  togglePause() {
    if (this.isPaused) this.resume();
    else this.pause();
  }

  /**
   * 暂停切换的**唯一入口**（键盘 ESC/P、工具栏暂停按钮最终都走这里）。
   *
   * 为什么需要这个而不是直接调 togglePause：
   * 同一个键被两个监听器接手 —— core.js 的 window keydown 与 ui.js 的
   * document keydown（后者转调 ui.onPauseToggle）—— 两者都调 togglePause，
   * 于是一次 ESC 触发两次切换：暂停→立刻恢复。玩家看到的是"按 ESC 没反应"，
   * 而探针探到的是 pause-overlay=none / isPaused=false。
   *
   * 解决办法不是"删掉一边"（两边各有其它用途：ui 侧还要同步场景栈与面板），
   * 而是在**时间窗内去重**：同一帧内第二次请求视为同一次按键重复。
   * 用performance.now() 的 30ms 窗口，既覆盖同一次事件被两个监听器处理，
   * 又不会吃掉玩家真正连按两次的手速（人手连按间隔 ≥100ms）。
   */
  _requestPauseToggle() {
    var now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    if (this._lastPauseToggleAt !== undefined && (now - this._lastPauseToggleAt) < 30) {
      return;
    }
    this._lastPauseToggleAt = now;
    this.togglePause();
    this._syncPauseOverlay();
  }

  /**
   * 把 isPaused 反映到暂停覆盖层与场景栈。
   *
   * 幂等：只按最终状态写 DOM，不依赖被调用的次数 —— 因为按下暂停按钮、
   * 键盘、其它面板关闭之后都可能需要重放一次同步。
   */
  _syncPauseOverlay() {
    var overlay = document.getElementById('pause-overlay');
    var modalOpen = !!(window._isLevelingUp || window._isWaveShopOpen);
    if (!modalOpen && typeof document !== 'undefined' && document.getElementById) {
      var modalIds = ['level-up', 'in-run-shop', 'fusion-screen', 'backpack-screen', 'status-panel'];
      for (var mi = 0; mi < modalIds.length; mi++) {
        var mel = document.getElementById(modalIds[mi]);
        if (mel && mel.style && mel.style.display && mel.style.display !== 'none') {
          modalOpen = true;
          break;
        }
      }
    }
    var show = !!this.isPaused && this.scene === GAME_CONFIG.SCENES.GAMEPLAY && !modalOpen;
    if (overlay) overlay.style.display = show ? 'flex' : 'none';
    if (window.sceneStack) {
      try {
        if (show && window.sceneStack.active === 'gameplay') window.sceneStack.enter('pause');
        else if (!this.isPaused && window.sceneStack.active === 'pause') window.sceneStack.back();
      } catch (e) { /* 场景栈异常不得影响暂停本身 */ }
    }
  }

  setScene(scene) {
    this._resetFlightInput();
    this.previousScene = this.scene;
    this.scene = scene;
    if (this.onSceneChange) this.onSceneChange(scene, this.previousScene);
  }

  // ===== 实体管理 =====
  addEntity(entity) {
    // 单个实体只能有一个"在世界里"的身份位。
    // 池复用 / 重复添加时,先把旧关系彻底摘干净:
    // 若先清反向指针再摘除,就失去定位依据,旧条目永远留在桶与分类
    // 数组里成为孤儿(被当活实体绘制、永不释放引用)—— 这正是
    // "痕迹不回收 / 越跑越慢 / 幽灵实体"的入口。
    if (entity._inWorld) {
      this._removeFromWorld(entity);
    }
    entity._arrayIdx = null;
    entity._catIdx = null;
    entity._layerIdx = null;
    entity._layerBucket = null;

    // 每类别的实体上限
    var cat = entity.category;
    var limits = this.ENTITY_LIMITS;
    const reject = () => this._rejectEntity(entity, cat);
    if (cat === 'enemy') {
      // 与 pendingAdd 落地时同一判据（见 _update 的 flush 段）：
      // BOSS 走独立上限，普通敌机走 limits.enemies。
      if (entity.isBoss || entity.isMidBoss) {
        if (this.enemies.length >= limits.BOSS_CAP) { reject(); return; }
      } else if (this.enemies.length >= limits.enemies) { reject(); return; }
    }
    if (cat === 'playerBullet' && this.playerBullets.length >= limits.playerBullets) { reject(); return; }
    if (cat === 'enemyBullet') {
      // 敌方弹幕保底: 上限不低于 ENEMY_BULLET_FLOOR,防止性能缩容把敌方弹幕饿死
      var enemyCap = Math.max(limits.enemyBullets, limits.ENEMY_BULLET_FLOOR);
      if (this.enemyBullets.length >= enemyCap) { reject(); return; }
    }
    if (cat === 'particle' && this.particles.length >= limits.particles) { reject(); return; }
    if (cat === 'item' && this.items.length >= limits.items) { reject(); return; }
    if (cat === 'damageNumber') {
      var dnMax = this.isMobile ? 30 : 48;
      if (typeof GAME_CONFIG !== 'undefined' && GAME_CONFIG.BALANCE) {
        dnMax = this.isMobile
          ? (GAME_CONFIG.BALANCE.MAX_DAMAGE_NUMBERS_MOBILE || 30)
          : (GAME_CONFIG.BALANCE.MAX_DAMAGE_NUMBERS || 48);
      }
      // `_countActiveDamageNumbers` 是 particles.js 模块作用域内的函数(ES 模块,
      // 不在 window 上);通过暴露的 ParticleSystem API 访问。
      if (window.ParticleSystem && typeof window.ParticleSystem._countActiveDamageNumbers === 'function' &&
          window.ParticleSystem._countActiveDamageNumbers() >= dnMax) { reject(); return; }
    }

    // 限制实体总数,防止内存爆炸
    if (this.entities.length >= 800) {
      // 驱逐一个非活跃实体腾出空间(交换并弹出)。
      // `_inactiveHint` 是记录上次驱逐停止位置的游标,这样批量清理
      // 死亡实体只需摊还 O(1) 代价,而不是每次添加都重新扫描整个数组。
      const list = this.entities;
      let h = this._inactiveHint;
      if (h == null || h < 0 || h >= list.length) h = 0;
      let i = -1;
      for (let n = 0; n < list.length; n++) {
        const idx = (h + n) % list.length;
        if (!list[idx].active) { i = idx; break; }
      }
      if (i >= 0) {
        const victim = list[i];
        const last = list.length - 1;
        const moved = list[last];
        if (i !== last) {
          list[i] = moved;
          if (moved._arrayIdx != null) moved._arrayIdx = i;
        }
        list.pop();
        // 被驱逐的实体必须同时脱离分类数组与绘制层桶。
        // 历史缺陷: 这里只 list.pop(),实体离开更新循环但仍留在
        // enemies/particles 与 layerBuckets 中 —— 撞得到、打不死、不动,
        // 且被 _draw 当作活实体每帧绘制(幽灵实体),引用永不释放。
        if (victim) {
          victim._arrayIdx = null;
          victim.active = false;
          this._uncategorizeEntity(victim);
          victim._inWorld = false;
        }
        // 下次添加会重新检查换入的槽位(它可能也是非活跃的)。
        this._inactiveHint = moved.active ? (i + 1) % list.length : i;
      }
      if (this.entities.length >= 800) { reject(); return; } // 全部活跃,拒绝新增
    }
    this.pendingAdd.push(entity);
  }

  /**
   * 把一个被拒绝的实体完整回收(唯一出口)。
   *
   * 关键点: 拒绝必须等于"回收到池",否则该实体既不在世界里、也不在池里,
   * 池会被逐次抽干 —— 实测子弹池空闲数从 286 掉到 0,后续每次发射都要
   * 新建对象,GC 压力随之升高,表现为长局越来越卡。
   */
  _rejectEntity(entity, cat) {
    if (!entity) return;

    // 子弹必须先走自己的 _deactivate: 它开头就有 `if (!this.active) return`,
    // 若提前把 active 置 false,回池动作会被整个跳过 —— 池被逐次抽干,
    // 后续每次发射都新建对象,长局表现为越来越卡。顺序不能反。
    if (cat === 'playerBullet' || cat === 'enemyBullet') {
      const wasActive = entity.active;
      entity._rejected = true;          // 抑制 _deactivate 里的 removeEntity(它没进过世界)
      if (typeof entity._deactivate === 'function') {
        if (!wasActive) entity.active = true;  // 让 _deactivate 的回池分支可执行
        entity._deactivate();
        entity.active = false;
      } else {
        entity.active = false;
        this.returnToPool(this.bulletPool, entity, 600);
      }
      entity._rejected = false;
      return;
    }

    entity.active = false;
    if (cat === 'particle' && entity._pooledParticle) {
      entity._customDraw = null;
      entity._customUpdate = null;
      entity._data = null;
      this.returnToPool(this.particlePool, entity, GAME_CONFIG.BALANCE.MAX_PARTICLES);
      return;
    }
    if (cat === 'enemy' && !entity.isBoss && !entity._isClone && !entity._isAfterimage && !entity._inPool) {
      entity._inPool = true;
      this.returnToPool(this.enemyPool, entity, 120);
      return;
    }
    if (cat === 'item') {
      this.returnToPool(this.itemPool, entity, 30);
      return;
    }
    if (cat === 'damageNumber') {
      this.returnToPool(this.damageNumberPool, entity, 50);
    }
  }

  /**
   * 把实体从世界的所有索引中摘除(唯一出口,幂等)。
   * 覆盖三处: entities 数组 / 分类数组 / 绘制层桶。
   * 任何"实体离开世界"的路径都必须走它,否则会留下一半关系 ——
   * 那就是幽灵实体(撞得到、打不死、不动)与桶孤儿。
   */
  _removeFromWorld(entity) {
    if (!entity) return;
    const list = this.entities;
    let i = entity._arrayIdx;
    if (i == null || i < 0 || i >= list.length || list[i] !== entity) {
      i = list.lastIndexOf(entity);
    }
    if (i >= 0) {
      const last = list.length - 1;
      const moved = list[last];
      if (i !== last) {
        list[i] = moved;
        if (moved && moved !== entity && moved._arrayIdx != null) moved._arrayIdx = i;
      }
      list.pop();
    }
    entity._arrayIdx = null;
    this._uncategorizeEntity(entity);
    entity._inWorld = false;
    // 双写影子：让 Registry 同步注销（只观察，不干预；不一致由门禁比对）
    if (window.__shadowMirror) {
      try { window.__shadowMirror.onExit(entity); } catch (e) { /* 诊断层不得影响战斗 */ }
    }
  }

  removeEntity(entity) {
    // 被上限拒绝的实体从未进入世界,不应再走一次摘除(它会污染队列)
    if (entity && entity._rejected) return;
    this.pendingRemove.push(entity);
  }

  clearAllEntities() {
    this.players.length = 0;
    this.enemies.length = 0;
    this.playerBullets.length = 0;
    this.enemyBullets.length = 0;
    this.items.length = 0;
    this.particles.length = 0;
    this.entities.length = 0;
    for (let i = 0; i < 8; i++) this.layerBuckets[i].length = 0;
    this.player = null;
    // 双写影子：清空世界必须同时清空影子层。
    // 这里**不能**逐实体 onExit —— 数组已被直接置空，实体引用已丢。
    // 影子层提供 reset() 做整体清空，与 legacy 的"整表置空"语义对齐。
    if (window.__shadowMirror) {
      try { window.__shadowMirror.reset(); } catch (e) { /* 诊断层不得影响战斗 */ }
    }
    // 伤害数字模块状态必须随场景清空(M3): 过期的
    // 引用与棘轮计数器否则会跨局泄漏。
    if (window.ParticleSystem && typeof window.ParticleSystem.resetDamageNumbers === 'function') {
      window.ParticleSystem.resetDamageNumbers();
    }
  }

  /**
   * 把任意 drawLayer 值归一为合法层号(0-7)。
   *
   * 这是唯一合法的层号来源: 入桶、摘除、绘制三处必须共用它。历史上这三处
   * 各写一套判断(入桶钳制 / 摘除读当前值 / 绘制用原值比对),于是
   * `drawLayer = 8 | -1 | '4' | 5.5` 会分别导致静默隐形、查错桶、抛错,
   * 是"隐形敌人"的机制性根因。
   */
  _normalizeLayer(layer) {
    var n = typeof layer === 'number' ? layer : Number(layer);
    if (!isFinite(n)) return 0;          // NaN / Infinity / undefined / 非数字串
    n = n | 0;                            // 截断小数: 4.9 -> 4
    if (n < 0) return 0;
    if (n > 7) return 7;
    return n;
  }

  _categorizeEntity(entity) {
    // 记录分类数组索引作为反向指针,使移除为 O(1)。
    switch (entity.category) {
      case 'player': this.players.push(entity); entity._catIdx = this.players.length - 1; break;
      case 'enemy': this.enemies.push(entity); entity._catIdx = this.enemies.length - 1; break;
      case 'playerBullet': this.playerBullets.push(entity); entity._catIdx = this.playerBullets.length - 1; break;
      case 'enemyBullet': this.enemyBullets.push(entity); entity._catIdx = this.enemyBullets.length - 1; break;
      case 'item': this.items.push(entity); entity._catIdx = this.items.length - 1; break;
      case 'particle': this.particles.push(entity); entity._catIdx = this.particles.length - 1; break;
      case 'damageNumber': break;
      case 'obstacle': this.obstacles.push(entity); entity._catIdx = this.obstacles.length - 1; break;
    }
    entity._inWorld = true;
    // 按 drawLayer(0-7)分桶,让 _draw 每层只需遍历一个桶。
    // damageNumber 被排除: 它不由 _draw 绘制(仅通过
    // _updateEphemeralParticles 更新),分桶会改变渲染行为。
    if (entity.category !== 'damageNumber') {
      // 去重: 同一实体只允许在桶里出现一次。若它带着旧快照回来
      // (池复用 / 重复 categorize),先把旧条目摘掉,否则摘除时只摘一个,
      // 剩下的成为永久孤儿(被 _draw 当活实体绘制 + 永不释放引用)。
      if (entity._layerBucket != null || entity._layerIdx != null) {
        this._detachFromBucket(entity);
      }
      const layer = this._normalizeLayer(entity.drawLayer);
      const bucket = this.layerBuckets[layer];
      bucket.push(entity);
      entity._layerIdx = bucket.length - 1;
      entity._layerBucket = layer;        // 入桶时快照: 摘除必须用它,不能读当前 drawLayer
    }
  }

  /**
   * 从绘制层桶中摘除一个实体(唯一入口)。
   * 用入桶快照 `_layerBucket` 定位桶,而不是当前 `drawLayer` ——
   * 池复用会改写 drawLayer(particles.js:80),否则会查错桶、
   * indexOf 返回 -1、条目永不摘除。
   */
  _detachFromBucket(entity) {
    if (entity._layerIdx == null && entity._layerBucket == null) return;
    let layer = entity._layerBucket;
    if (layer == null || layer < 0 || layer > 7) layer = this._normalizeLayer(entity.drawLayer);
    let bucket = this.layerBuckets[layer];
    let idx = entity._layerIdx;
    if (idx == null || idx < 0 || idx >= bucket.length || bucket[idx] !== entity) {
      idx = bucket.indexOf(entity); // fallback: 过期/未跟踪指针(非热路径,仅在快照失效时兜底)
    }
    // 快照层查不到时,再全域扫一遍兜底(快照被外部改写的情况)。
    if (idx < 0) {
      for (let l = 0; l < 8; l++) {
        if (l === layer) continue;
        const alt = this.layerBuckets[l];
        const j = alt.indexOf(entity); // fallback: 快照层失效,仅异常路径
        if (j >= 0) { bucket = alt; idx = j; break; }
      }
    }
    if (idx >= 0) {
      const last = bucket.length - 1;
      if (idx !== last) {
        const moved = bucket[last];
        bucket[idx] = moved;
        if (moved && moved !== entity) moved._layerIdx = idx;
      }
      bucket.pop();
    }
    entity._layerIdx = null;
    entity._layerBucket = null;
  }

  _uncategorizeEntity(entity) {
    const lists = {
      player: this.players,
      enemy: this.enemies,
      playerBullet: this.playerBullets,
      enemyBullet: this.enemyBullets,
      item: this.items,
      particle: this.particles,
      obstacle: this.obstacles,
    };
    const list = lists[entity.category];
    if (list) {
      let idx = entity._catIdx;
      if (idx == null || idx < 0 || idx >= list.length || list[idx] !== entity) {
        idx = list.indexOf(entity); // fallback: 过期/未跟踪指针(旧路径)
      }
      if (idx >= 0) {
        const last = list.length - 1;
        if (idx !== last) {
          const moved = list[last];
          list[idx] = moved;
          if (moved._catIdx != null) moved._catIdx = idx;
        }
        list.pop();
      }
    }
    // 从绘制层桶中移除(唯一入口,用入桶快照定位)。
    if (entity.category !== 'damageNumber') {
      this._detachFromBucket(entity);
    }
  }

  // 定期从分类数组中清理非活跃实体,防止内存泄漏
  _purgeCategoryArrays() {
    const purgeList = (list) => {
      let write = 0;
      for (let read = 0; read < list.length; read++) {
        if (list[read].active) {
          list[write] = list[read];
          list[write]._catIdx = write; // 压缩移动条目: 保持反向指针同步
          write++;
        }
      }
      list.length = write;
    };
    purgeList(this.players);
    purgeList(this.enemies);
    purgeList(this.playerBullets);
    purgeList(this.enemyBullets);
    purgeList(this.items);
    purgeList(this.particles);
    purgeList(this.obstacles);

    // 绘制层桶按实体去重 + 重建索引(不是原地压缩)。
    // 原地压缩只按 `active` 过滤: 同一实体的重复条目会一并保留,
    // `_layerIdx` 被后一次覆盖,于是摘除时摘错对象、留下孤儿。
    const purgeBucket = (bucket, layer) => {
      let write = 0;
      for (let read = 0; read < bucket.length; read++) {
        const e = bucket[read];
        if (!e || !e.active) continue;
        // 去重: 同一实体只保留第一次出现的条目
        let dup = false;
        for (let k = 0; k < write; k++) {
          if (bucket[k] === e) { dup = true; break; }
        }
        if (dup) continue;
        bucket[write] = e;
        e._layerIdx = write;
        e._layerBucket = layer;
        write++;
      }
      // 被丢弃的条目清空反向指针,避免下次复用带着过期快照回来
      for (let d = write; d < bucket.length; d++) {
        const stale = bucket[d];
        if (stale && stale._layerBucket === layer) {
          stale._layerIdx = null;
          stale._layerBucket = null;
        }
      }
      bucket.length = write;
    };
    for (let l = 0; l < 8; l++) purgeBucket(this.layerBuckets[l], l);
  }

  // ===== 对象池 =====
  getFromPool(pool, factory) {
    if (pool.length > 0) {
      const obj = pool.pop();
      /*
       * 占位壳替换：池里可能存着"注入前预分配"的空壳对象
       * （见 particlePool 的注释 —— ObjectPool 构造时预分配，那时
       *  window.Particle 还没被 runtime 注入）。
       *
       * 空壳没有 init()/update()/draw()，直接返回会让 spawn 抛
       * "l.init is not a function"，特效全部静默失效。
       * 这里检测标记并就地重建，保证调用方拿到的永远是完整实例。
       *
       * 为什么放在这里而不是各池工厂：这是所有池的**共同取用入口**，
       * 一处修好就覆盖了粒子/子弹/敌人/物品全部池。
       */
      if (obj && obj._particlePlaceholder) {
        const fresh = factory ? factory(null) : null;
        if (fresh && !fresh._particlePlaceholder) return fresh;
        return obj;   // 注入仍未发生：只能返回空壳，调用方需自守卫
      }
      if (factory) factory(obj);
      return obj;
    }
    return factory ? factory(null) : null;
  }

  returnToPool(pool, obj, maxSize) {
    if (!maxSize || pool.length < maxSize) {
      pool.push(obj);
    }
  }

  // ===== 对象池预分配 =====
  /**
   * 预分配所有对象池。在所有实体类加载完成后调用一次。
   * 池耗尽时会动态扩展,但永不收缩(无 GC)。
   */
  _initPools() {
    if (this._poolsInitialized) return;
    this._poolsInitialized = true;

    // 移动设备/平板使用缩小的对象池以提升性能
    var bCfg = GAME_CONFIG.BALANCE;
    var poolBullets = this.isMobile ? bCfg.POOL_BULLETS_MOBILE : bCfg.POOL_BULLETS;
    var poolParticles = this.isMobile ? bCfg.POOL_PARTICLES_MOBILE : bCfg.POOL_PARTICLES;
    var poolEnemies = this.isMobile ? bCfg.POOL_ENEMIES_MOBILE : bCfg.POOL_ENEMIES;
    if (this.isMobile) {
      this.ENTITY_LIMITS.enemies = Math.min(this.ENTITY_LIMITS.enemies, poolEnemies);
      // 移动端: 玩家/敌方子弹分开缩容,互不挤占(玩家 90 / 敌方 60)
      this.ENTITY_LIMITS.playerBullets = Math.min(this.ENTITY_LIMITS.playerBullets, 90);
      this.ENTITY_LIMITS.enemyBullets = Math.min(this.ENTITY_LIMITS.enemyBullets, 60);
      this.ENTITY_LIMITS.particles = Math.min(this.ENTITY_LIMITS.particles, poolParticles);
      this.effectsQuality = 'low';
    }

    // Bullet pool: 从配置读取
    this.bulletPool = new ObjectPool(function() {
      if (typeof Bullet !== 'undefined') {
        var b = new Bullet();
        b.active = false;
        return b;
      }
      return { active: false };
    }, poolBullets);

    // Particle pool: 从配置读取
    //
    // ⚠️ v3.1.16：Particle 已迁到 src/engine/particles.ts（ES 模块导出），
    // 不再是全局裸标识符。原来的 `typeof Particle !== 'undefined'` 在模块
    // 作用域里**永远为 false**，于是池里产出的是 `{ active: false }` ——
    // 这个对象没有 init()，spawn 时直接抛 "l.init is not a function"，
    // 导致所有爆炸/拖尾/命中特效静默失效（实测连杀蓄能因此卡在 0）。
    //
    // ⚠️ 还有一层时序陷阱：`ObjectPool` 构造时会**预分配** initialSize 个对象，
    // 而 Game 的构造发生在 legacy 模块求值期 —— 那时 runtime.ts 里的
    // `window.Particle = ...` 尚未执行（ES 静态 import 全部提升）。
    // 所以即使工厂里读 window.Particle，预分配那批仍是坏对象。
    //
    // 解法：预分配 0 个，全部延迟到 pop() 时创建；且工厂每次都**现读**
    // window.Particle，保证注入完成后取到的都是完整实例。
    this.particlePool = new ObjectPool(function() {
      var P = (typeof window !== 'undefined' && window.Particle) ? window.Particle : null;
      if (P) return new P();
      // 注入尚未发生（极早期/独立加载）：返回空壳，但**不缓存** ——
      // 见下方 getFromPool 的完整性校验，会在下次取用时替换掉。
      return { active: false, _particlePlaceholder: true };
    }, 0);

    // Enemy pool: 从配置读取
    this.enemyPool = new ObjectPool(function() {
      if (typeof Enemy !== 'undefined' && typeof GAME_CONFIG !== 'undefined') {
        var template = GAME_CONFIG.ENEMIES.small;
        var e = new Enemy({ x: 0, y: -200 }, template, 0);
        e.active = false;
        return e;
      }
      return { active: false, category: 'enemy' };
    }, poolEnemies);

    // 物品池: 预分配 30 个
    this.itemPool = new ObjectPool(function() {
      if (typeof Item !== 'undefined') {
        var item = new Item(0, -200, { size: 12, color: '#ffffff', shape: 'circle', type: 'buff' });
        item.active = false;
        return item;
      }
      return { active: false, category: 'item' };
    }, 30);

    // 伤害数字池: 预分配 50 个
    this.damageNumberPool = new ObjectPool(function() {
      if (typeof _createDamageNumber !== 'undefined') return _createDamageNumber();
      return { active: false };
    }, 50);

    console.log('Object pools initialized: bullets=' + this.bulletPool.length +
      ', particles=' + this.particlePool.length +
      ', enemies=' + this.enemyPool.length +
      ', items=' + this.itemPool.length +
      ', damageNumbers=' + this.damageNumberPool.length);

    // 初始化空间网格
    this._initSpatialGrid();

    // 初始化低性能检测
    this._initLowPerfDetection();
  }

  // ===== 空间网格碰撞检测 (16x24网格优化) =====
  _initSpatialGrid() {
    var cols = GAME_CONFIG.BALANCE.COLLISION_GRID_COLS;
    var rows = GAME_CONFIG.BALANCE.COLLISION_GRID_ROWS;
    this.gridCols = cols;
    this.gridRows = rows;
    this.gridCellW = this.width / cols;
    this.gridCellH = this.height / rows;
    this.collisionGrid = [];
    for (var i = 0; i < cols * rows; i++) {
      this.collisionGrid.push([]);
    }
  }

  /**
   * 把坐标折算为网格下标。返回 -1 表示坐标不可用(NaN/Infinity),
   * 调用方必须跳过该实体,而不是让它落进 grid[-1] / grid[NaN]。
   *
   * 历史缺陷: `Math.floor(NaN/x) = NaN`,`NaN < 0` 与 `NaN >= cols` 都是 false,
   * 两道钳制全部放行 → `collisionGrid[NaN]` = undefined → TypeError。
   * 抛错点在实体更新循环之前,`player.update()` 一次都不执行,
   * 表现就是"指针能动、飞机不动、画面全黑"且不可自恢复。
   */
  _cellIndex(x, y) {
    if (!isFinite(x) || !isFinite(y)) return -1;
    let col = Math.floor(x / this.gridCellW);
    let row = Math.floor(y / this.gridCellH);
    if (!isFinite(col) || !isFinite(row)) return -1;
    if (col < 0) col = 0;
    if (col >= this.gridCols) col = this.gridCols - 1;
    if (row < 0) row = 0;
    if (row >= this.gridRows) row = this.gridRows - 1;
    return row * this.gridCols + col;
  }

  /**
   * 将实体分配到空间网格
   * 统一收集：敌人 + 玩家子弹 + 重力井范围
   * @param {Array} entities - 实体数组
   */
  _buildCollisionGrid(entities) {
    // 清空网格
    for (var i = 0; i < this.collisionGrid.length; i++) {
      this.collisionGrid[i].length = 0;
    }
    // 将活跃实体分配到对应网格
    for (var j = 0; j < entities.length; j++) {
      var entity = entities[j];
      if (!entity || !entity.active) continue;
      var gridIndex = this._cellIndex(entity.x, entity.y);
      if (gridIndex < 0) continue;               // 坐标不可用: 跳过,不污染网格
      this.collisionGrid[gridIndex].push(entity);
    }
    // 玩家子弹也纳入网格（用于子弹vs敌人碰撞）
    for (var bi = 0; bi < this.playerBullets.length; bi++) {
      var bullet = this.playerBullets[bi];
      if (!bullet || !bullet.active) continue;
      var bIdx = this._cellIndex(bullet.x, bullet.y);
      if (bIdx < 0) continue;
      this.collisionGrid[bIdx].push(bullet);
    }
    // 敌人子弹也纳入网格（用于敌弹vs玩家碰撞）
    for (var ebi = 0; ebi < this.enemyBullets.length; ebi++) {
      var eBullet = this.enemyBullets[ebi];
      if (!eBullet || !eBullet.active) continue;
      var ebIdx = this._cellIndex(eBullet.x, eBullet.y);
      if (ebIdx < 0) continue;
      this.collisionGrid[ebIdx].push(eBullet);
    }
    // 重力井范围也纳入网格（挂在阵亡敌人上，位置固定）
    for (var wi = 0; wi < this.enemies.length; wi++) {
      var well = this.enemies[wi]._gravityWell;
      if (!well) continue;
      var wIdx = this._cellIndex(well.x, well.y);
      if (wIdx < 0) continue;
      this.collisionGrid[wIdx].push(well);
    }
  }

  /**
   * 获取指定网格及相邻网格中的实体
   * @param {number} col - 网格列
   * @param {number} row - 网格行
   * @returns {Array} 相邻网格中的实体
   */
  _getNearbyEntities(col, row, category) {
    var result = this._nearbyScratch;
    result.length = 0;
    for (var dr = -1; dr <= 1; dr++) {
      for (var dc = -1; dc <= 1; dc++) {
        var r = row + dr;
        var c = col + dc;
        if (r < 0 || r >= this.gridRows || c < 0 || c >= this.gridCols) continue;
        var gridIndex = r * this.gridCols + c;
        var cell = this.collisionGrid[gridIndex];
        for (var i = 0; i < cell.length; i++) {
          var ent = cell[i];
          if (category && ent.category !== category) continue;
          result.push(ent);
        }
      }
    }
    return result;
  }

  /**
   * 半径感知网格查询:查找以 (x,y) 为圆心、radius 内(含边界)的指定类别实体
   * 调用方必须提供 out buffer(勿用共享 _nearbyScratch,嵌套查询会互相覆盖)
   * @param {number} x - 圆心 x
   * @param {number} y - 圆心 y
   * @param {number} radius - 查询半径(px)
   * @param {string|null} category - 类别过滤(可空)
   * @param {Array} out - 结果缓冲(由调用方提供)
   * @returns {Array} 传入的 out(就地填充)
   */
  _getNearbyInRadius(x, y, radius, category, out) {
    out.length = 0;
    if (!isFinite(x) || !isFinite(y) || !isFinite(radius)) return out;
    var col = Math.floor(x / this.gridCellW);
    var row = Math.floor(y / this.gridCellH);
    if (!isFinite(col) || !isFinite(row)) return out;
    var dcMax = Math.ceil(radius / this.gridCellW);
    var drMax = Math.ceil(radius / this.gridCellH);
    var r2 = radius * radius;
    out.length = 0;
    for (var dr = -drMax; dr <= drMax; dr++) {
      for (var dc = -dcMax; dc <= dcMax; dc++) {
        var r = row + dr, c = col + dc;
        if (r < 0 || r >= this.gridRows || c < 0 || c >= this.gridCols) continue;
        var cell = this.collisionGrid[r * this.gridCols + c];
        for (var i = 0; i < cell.length; i++) {
          var ent = cell[i];
          if (category && ent.category !== category) continue;
          var dx = ent.x - x, dy = ent.y - y;
          if (dx * dx + dy * dy <= r2) out.push(ent);
        }
      }
    }
    return out;
  }

  /**
   * 获取实体所在网格附近的指定类别实体（复用内部缓冲）
   */
  _getNearbyForEntity(entity, category) {
    if (!entity || !entity.active) { this._nearbyScratch.length = 0; return this._nearbyScratch; }
    if (!isFinite(entity.x) || !isFinite(entity.y)) { this._nearbyScratch.length = 0; return this._nearbyScratch; }
    var col = Math.floor(entity.x / this.gridCellW);
    var row = Math.floor(entity.y / this.gridCellH);
    if (!isFinite(col) || !isFinite(row)) { this._nearbyScratch.length = 0; return this._nearbyScratch; }
    if (col < 0) col = 0;
    if (col >= this.gridCols) col = this.gridCols - 1;
    if (row < 0) row = 0;
    if (row >= this.gridRows) row = this.gridRows - 1;
    return this._getNearbyEntities(col, row, category);
  }

  // ===== 低性能模式检测 =====
  _initLowPerfDetection() {
    this.lowPerfMode = false;
    this._fpsBuffer = [];
    this._fpsBufferTime = 0;
    this._lowFpsStartTime = 0;
    this._lowFpsDetected = false;
  }

  /**
   * 检测并更新低性能模式状态
   * @param {number} rawDt - 原始帧间隔(毫秒)
   */
  _checkLowPerformance(rawDt) {
    var now = this.gameTime;
    var fps = rawDt > 0 ? 1000 / rawDt : 60;

    /*
     * ===== 瞬时尖峰自愈（v3.1.24）=====
     *
     * 用户实测的卡死场景：攻速堆很高 + BOSS 出场召唤 + 同时弹出技能选择，
     * 三者叠加导致页面**直接卡死**（不是掉帧，是整页无响应）。
     *
     * 原有的低性能检测是"平均 FPS 低于阈值并持续 LOW_FPS_DURATION"才降级，
     * 属于**事后反应**：等它触发时，浏览器可能已经卡住、连采样都跑不动了。
     * 而一帧耗时 200ms 时，玩家感受到的就是"卡死"。
     *
     * 这里补一层**单帧尖峰**检测：只要出现一帧超过 SPIKE_MS，
     * 立即进入过载保护（不等平均值、不等持续时间）。保护动作是渐进式的：
     *   1 第一级（1 次尖峰）：收紧单帧落地配额 + 削减粒子
     *   2 第二级（连续 3 次尖峰）：直接启用 lowPerfMode（复用既有缩容）
     *   3 第三级（连续 6 次尖峰）：清空粒子池 + 丢弃积压的顺延队列
     * 恢复：连续 N 帧正常后逐级退出，避免来回抖动。
     */
    this._spikeStats = this._spikeStats || { spikes: 0, calm: 0, level: 0 };
    var SPIKE_MS = 90;          // 单帧超过 90ms 视为尖峰（约 11fps 的一帧）
    var CALM_MS = 28;           // 低于 28ms（约 36fps）算恢复正常
    var st = this._spikeStats;

    if (rawDt > SPIKE_MS) {
      st.spikes++;
      st.calm = 0;
    } else if (rawDt < CALM_MS) {
      st.calm++;
      st.spikes = 0;
    }

    var targetLevel = 0;
    if (st.spikes >= 6) targetLevel = 3;
    else if (st.spikes >= 3) targetLevel = 2;
    else if (st.spikes >= 1) targetLevel = 1;

    // 恢复：连续 120 帧（约 2 秒）正常才降一级，防止抖动
    if (targetLevel === 0 && st.level > 0) {
      if (st.calm >= 120) {
        st.level--;
        st.calm = 0;
        this._applyOverloadLevel(st.level);
      }
    } else if (targetLevel > st.level) {
      st.level = targetLevel;
      this._applyOverloadLevel(st.level);
    }

    // T38: 每 20 帧喂入实测 FPS 给 deviceProfile(60 帧滑动窗口),
    // 并评估质量档 —— 降档/回档时立即同步 legacy 字段并应用
    // (节流: 消除每帧 O(60) shift + O(60) reduce + Date.now() 开销)
    this._profileSampleFrames = (this._profileSampleFrames || 0) + 1;
    if (this._profileSampleFrames >= 20) {
      this._profileSampleFrames = 0;
      if (window.deviceProfile && typeof window.deviceProfile.feedFps === 'function') {
        window.deviceProfile.feedFps(fps);
        window.deviceProfile.qualityTier();
        this._syncQualityFromProfile();
      }
    }

    // 收集FPS样本
    this._fpsBuffer.push(fps);
    this._fpsBufferTime += rawDt;

    // 每隔一段时间检查一次
    var checkInterval = GAME_CONFIG.BALANCE.LOW_FPS_CHECK_INTERVAL;
    if (this._fpsBufferTime < checkInterval) return;
    this._fpsBufferTime = 0;

    // 计算平均FPS
    var sum = 0;
    for (var i = 0; i < this._fpsBuffer.length; i++) {
      sum += this._fpsBuffer[i];
    }
    var avgFps = sum / this._fpsBuffer.length;
    this._fpsBuffer.length = 0;

    var threshold = GAME_CONFIG.BALANCE.LOW_FPS_THRESHOLD;
    var duration = GAME_CONFIG.BALANCE.LOW_FPS_DURATION;

    if (avgFps < threshold) {
      if (!this._lowFpsDetected) {
        this._lowFpsDetected = true;
        this._lowFpsStartTime = now;
      } else if (now - this._lowFpsStartTime >= duration) {
        // 连续低帧率超过阈值，启用低性能模式
        if (!this.lowPerfMode) {
          this._enableLowPerfMode();
        }
      }
    } else {
      // 帧率恢复正常，重置检测
      this._lowFpsDetected = false;
      this._lowFpsStartTime = 0;
    }
  }

  /**
   * T38: 将 deviceProfile 的质量判定同步到 legacy 字段。
   * - isMobile: 非 pc 档(phone/tablet)视为移动端
   * - effectsQuality: qualityLevel 0/1/2 → low/medium/high
   * - 降档至 low: 复用 _enableLowPerfMode 调低粒子/实体上限(已有缩容逻辑)
   * - 回档(非 low): 恢复实体上限(disableLowPerfMode 幂等, 内部有守卫)
   */
  _syncQualityFromProfile() {
    var prof = window.deviceProfile;
    if (!prof) return;
    var qMap = { 0: 'low', 1: 'medium', 2: 'high' };
    var q = qMap[prof.qualityLevel] || 'medium';

    if (this.isMobile !== (prof.tier !== 'pc')) {
      this.isMobile = prof.tier !== 'pc';
    }

    if (q !== this.effectsQuality) {
      this.effectsQuality = q;
      if (q === 'low' && !this.lowPerfMode) {
        this._enableLowPerfMode();
      } else if (q !== 'low' && this.lowPerfMode) {
        this.disableLowPerfMode();
      }
      try { prof.save(); } catch (e) { /* ignore */ }
    }
  }

  /**
   * 应用过载保护等级（0 = 无保护，3 = 最强）。
   *
   * 分级动作刻意做成"可逆的缩放"，而不是"删内容"：
   *   0 恢复默认配额
   *   1 收紧单帧落地配额（子弹 24→12，敌机 12→6，粒子 40→16）
   *   2 直接启用 lowPerfMode（复用既有的粒子/实体缩容逻辑）
   *   3 清空粒子池 + 丢弃顺延积压（唯一会丢内容的一级，只在连续过载时用）
   *
   * 之所以要分级：单次尖峰很可能是"BOSS 出场"这种正常事件，
   * 一上来就砍内容会让玩家觉得"BOSS 一出来我的特效就没了"。
   * 只有连续尖峰（3 次 / 6 次）才说明是真的过载。
   */
  _applyOverloadLevel(level) {
    this._overloadLevel = level;

    // 单帧落地配额：_update 的 flush 段会读这个
    //
    // ⚠️ 这里的数值只影响"过载时相对正常值收紧多少"，
    // 真正生效的配额还要经过 ADMIT_FLOOR 下限保护（见 flush 段）。
    // 下限的意义就是：过载保护可以削**爆发**，但不能削**正常射速**，
    // 否则玩家堆的射速加成就被系统悄悄吃掉了。
    var base = {
      playerBullet: 40,
      enemyBullet: 32,
      enemy: 12,
      particle: 40,
      item: 8,
    };
    if (level >= 1) {
      base.playerBullet = 36;
      base.enemyBullet = 28;
      base.enemy = 8;
      base.particle = 20;
      base.item = 5;
    }
    if (level >= 2) {
      base.playerBullet = 32;
      base.enemyBullet = 24;
      base.enemy = 6;
      base.particle = 12;
      base.item = 3;
    }
    this._perFrameAdmit = base;

    // 二级：复用既有的低性能缩容
    if (level >= 2 && !this.lowPerfMode) {
      try { this._enableLowPerfMode(); } catch (e) { /* ignore */ }
    } else if (level < 2 && this.lowPerfMode && !this._lowPerfFromProfile) {
      /*
       * 注意：只有在"低性能模式是过载保护开的"才允许关掉。
       * 如果它是 deviceProfile 判定为 low 档而开的（_lowPerfFromProfile），
       * 这里关掉会把设备档位也一起推翻 —— 那属于另一个来源的决策。
       */
      try { this.disableLowPerfMode(); } catch (e) { /* ignore */ }
    }

    // 三级：清粒子 + 丢积压（唯一会丢内容的一级）
    if (level >= 3) {
      var dropped = 0;
      // 清空粒子（纯表现，丢了不影响玩法）
      for (var i = this.particles.length - 1; i >= 0; i--) {
        var p = this.particles[i];
        if (p && p.active) {
          try { this._rejectEntity(p, 'particle'); dropped++; } catch (e) { /* ignore */ }
        }
      }
      // 丢弃顺延积压里最老的一半（新的可能马上要用）
      if (this.pendingAdd && this.pendingAdd.length > 0) {
        var half = Math.floor(this.pendingAdd.length / 2);
        for (var k = 0; k < half; k++) {
          var d = this.pendingAdd[k];
          if (d) {
            try { this._rejectEntity(d, d.category); dropped++; } catch (e) { /* ignore */ }
          }
        }
        this.pendingAdd.splice(0, half);
      }
      if (dropped > 0) {
        console.warn('[overload] 三级过载保护：清理', dropped, '个实体（粒子/积压）');
      }
    }

    if (level > 0) {
      console.warn('[overload] 过载保护等级 →', level,
        '（单帧配额 子弹', base.playerBullet, '/ 敌机', base.enemy, '/ 粒子', base.particle, '）');
    } else {
      console.log('[overload] 过载保护解除，恢复正常配额');
    }
  }

  /**
   * 启用低性能模式
   */
  _enableLowPerfMode() {
    this.lowPerfMode = true;
    /*
     * 记录来源，避免"过载保护"把设备档位判定开起来的低性能模式误关掉。
     * deviceProfile 判定 low 档时也会调到这里，那种情况不该被过载恢复流程
     * 关掉（设备本身就跑不动，不是瞬时过载）。
     */
    this._lowPerfFromProfile = !!(window.deviceProfile && window.deviceProfile.qualityLevel === 0);
    var bCfg = GAME_CONFIG.BALANCE;
    console.log('低性能模式已启用：粒子减少70%，敌人上限' + bCfg.LOW_PERF_MAX_ENEMIES + '，玩家子弹上限' + bCfg.LOW_PERF_MAX_BULLETS + '，敌方弹幕保底' + this.ENTITY_LIMITS.ENEMY_BULLET_FLOOR);

    // 更新实体限制（移动端在已有缩容基础上再缩减）
    // 低性能 clamp 只缩玩家侧: 玩家火力是弹幕压力来源,敌方子弹保底不受影响
    if (this.isMobile) {
      this.ENTITY_LIMITS.enemies = Math.min(bCfg.LOW_PERF_MAX_ENEMIES, Math.floor(bCfg.POOL_ENEMIES_MOBILE * 0.6));
      this.ENTITY_LIMITS.playerBullets = Math.min(bCfg.LOW_PERF_MAX_BULLETS, Math.floor(bCfg.POOL_BULLETS_MOBILE * 0.6));
    } else {
      this.ENTITY_LIMITS.enemies = bCfg.LOW_PERF_MAX_ENEMIES;
      this.ENTITY_LIMITS.playerBullets = bCfg.LOW_PERF_MAX_BULLETS; // 低性能桌面玩家子弹 120
    }
    // 敌方弹幕保底: 低性能档位下仍保留 ENEMY_BULLET_FLOOR,保证敌方弹幕可见
    this.ENTITY_LIMITS.enemyBullets = this.ENTITY_LIMITS.ENEMY_BULLET_FLOOR;
    this.ENTITY_LIMITS.particles = Math.floor(this.ENTITY_LIMITS.particles * bCfg.LOW_PERF_PARTICLE_REDUCTION);

    // 触发事件通知其他系统
    if (window.eventBus) {
      window.eventBus.emit('lowPerfMode', { enabled: true });
    }
  }

  /**
   * 禁用低性能模式（可选，供调试用）
   */
  disableLowPerfMode() {
    if (!this.lowPerfMode) return;
    this.lowPerfMode = false;
    console.log('低性能模式已禁用');

    // 恢复实体限制(桌面默认;移动端由 _initPools 在下次启动时重新缩容)
    this.ENTITY_LIMITS.enemies = GAME_CONFIG.BALANCE.POOL_ENEMIES;
    this.ENTITY_LIMITS.playerBullets = 300; // 恢复桌面玩家子弹上限（与 ctor 一致）
    this.ENTITY_LIMITS.enemyBullets = 150;  // 恢复桌面敌方子弹上限
    this.ENTITY_LIMITS.particles = GAME_CONFIG.BALANCE.POOL_PARTICLES;

    if (window.eventBus) {
      window.eventBus.emit('lowPerfMode', { enabled: false });
    }
  }

  // ===== 屏幕震动 =====
  /**
   * 触发带时间衰减的屏幕震动。
   * @param {number} intensity - 峰值震动幅度(像素)
   * @param {number} [duration] - 持续时间(毫秒,省略时自动计算)
   */
  addShake(intensity, duration) {
    // 检查用户设置(惰性、浏览器安全)
    if (window.SettingsManager && SettingsManager.get('screenShake') === false) return;

    // 记录峰值作为线性衰减参考
    if (intensity > this.shakeIntensity) {
      this._shakePeakIntensity = intensity;
    }
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);

    // 时长: 显式 > 由强度自动计算(向后兼容)
    const newDuration = duration !== undefined ? duration : (intensity * 25 + 80);
    if (newDuration > this.shakeDuration) {
      this.shakeDuration = newDuration;
      this._shakeStartDuration = newDuration;
    }
  }

  // ===== v3.7 打击停顿 (Hitstop) 统一入口 =====
  triggerHitstop(durationMs, flashAlpha) {
    if (window.SettingsManager && SettingsManager.get('screenShake') === false) return;
    if (this.effectsQuality === 'low') return;
    const dur = Math.max(0, Math.min(120, Number(durationMs) || 55));
    if (dur <= 0) return;
    this.hitstopTimer = Math.max(this.hitstopTimer || 0, dur);
    if (flashAlpha && flashAlpha > 0) {
      this.hitstopFlashAlpha = Math.max(this.hitstopFlashAlpha || 0, Math.min(0.28, flashAlpha));
    }
  }

  // ===== 坐标转换 =====
  canvasToGame(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const canvasX = (clientX - rect.left) / this.scale;
    const canvasY = (clientY - rect.top) / this.scale;
    let x = (canvasX - this.gameOffsetX) / this.gameScale;
    let y = (canvasY - this.gameOffsetY) / this.gameScale;
    // 限制在游戏区域内，避免触摸到黑边时飞机/敌人坐标偏移
    x = Math.max(0, Math.min(this.width, x));
    y = Math.max(0, Math.min(this.height, y));
    return { x, y };
  }

  // ===== 主游戏循环 =====
  _loop(timestamp) {
    if (!this.isRunning) return;

    const rawDt = timestamp - this.lastTime;
    this.lastTime = timestamp;

    // ===== 打击停顿: 冻结阶段 =====
    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= rawDt;
      if (this.hitstopTimer <= 0) {
        this.hitstopTimer = 0;
        this.hitstopResumeTimer = 100; // 100ms 恢复斜坡
        this._preHitstopTimeScale = this.timeScale;
        this.timeScale = 0;
      }
      // 冻结期间闪光透明度衰减
      if (this.hitstopFlashAlpha > 0) {
        this.hitstopFlashAlpha = Math.max(0, this.hitstopFlashAlpha - rawDt / 200);
      }
      try { this._draw(); } catch(e) { console.warn('draw err:', e.message); }
      this.rafId = requestAnimationFrame(this._loop);
      return; // 打击停顿期间跳过更新
    }

    // ===== 打击停顿: 恢复斜坡 =====
    if (this.hitstopResumeTimer > 0) {
      this.hitstopResumeTimer -= rawDt;
      if (this.hitstopResumeTimer < 0) this.hitstopResumeTimer = 0;
      const progress = 1 - (this.hitstopResumeTimer / 100);
      const eased = 1 - Math.pow(1 - progress, 3); // 三次缓出
      this.timeScale = (this._preHitstopTimeScale || 1.0) * eased;
      if (this.hitstopResumeTimer <= 0) {
        this.timeScale = this._preHitstopTimeScale || 1.0;
      }
    }

    // 恢复期间闪光透明度同样衰减
    if (this.hitstopFlashAlpha > 0) {
      this.hitstopFlashAlpha = Math.max(0, this.hitstopFlashAlpha - rawDt / 200);
    }

    // 限制增量时间,防止死亡螺旋
    const dt = Math.min(rawDt, 50) * 0.001 * this.timeScale;

    // 低性能检测（仅在游戏运行时检测）
    if (!this.isPaused && this.scene === GAME_CONFIG.SCENES.GAMEPLAY) {
      this._checkLowPerformance(rawDt);
    }

    if (!this.isPaused) {
      this.gameTime += rawDt;
      // 帧级异常兜底 + 自愈:
      // 实体级异常已在 _update 内被隔离,能冒到这里的都是"系统级"故障
      // (例如某个子系统状态被写坏)。历史上这里只 console.warn,于是
      // 循环活着但每帧死在同一处 —— 玩家看到的就是画面冻结、操作无响应,
      // 且永远不会自己恢复。现在连续失败达到阈值就重建世界,
      // 让局可以继续而不是卡死。
      try {
        this._update(dt);
        this._updateFailStreak = 0;
      } catch (e) {
        this._updateFailStreak = (this._updateFailStreak || 0) + 1;
        if (this._updateFailStreak <= 3) {
          console.warn('update err:', e && e.message);
        } else if (this._updateFailStreak === 4) {
          console.error('[loop] _update 连续失败,进入自愈重建:', e && e.message);
        }
        if (this._updateFailStreak >= 30) this._recoverFromFrameFailure('update');
      }
    } else {
      // 暂停时让伤害数字/短效 UI 粒子继续计时
      var pauseDt = Math.min(rawDt, 50) * 0.001;
      this._updateEphemeralParticles(pauseDt);
    }

    // HUD + 追踪目标管理器(单一 RAF — 无独立 ui 循环)
    if (this.scene === GAME_CONFIG.SCENES.GAMEPLAY) {
      if (!this.isPaused) {
        if (window.homingTargets && this.player) {
          window.homingTargets.tick(dt, this.player.x, this.player.y);
        }
        if (window.ui && typeof window.ui.updateHUD === 'function') {
          this._hudFrame = (this._hudFrame || 0) + 1;
          // HUD 降频：每 3 帧更新一次，减轻 DOM 与敌人遍历开销
          if (this._hudFrame % (this.lowPerfMode ? 5 : 3) === 0) {
            try { window.ui.updateHUD(); } catch(e) { /* ignore */ }
          }
        }
      } else if (window._isLevelingUp && window.ui && typeof window.ui.updateHUDResources === 'function') {
        // 选择技能时保持金币/经验可见
        try { window.ui.updateHUDResources(); } catch(e) { /* ignore */ }
      }
    }

    try {
      this._draw();
      this._drawFailStreak = 0;
    } catch (e) {
      // _draw 内部已按实体隔离,能到这里说明系统级故障(变换/画布状态被写坏)。
      this._drawFailStreak = (this._drawFailStreak || 0) + 1;
      if (this._drawFailStreak <= 3) {
        console.warn('draw err:', e && e.message);
      } else if (this._drawFailStreak === 4) {
        console.error('[loop] _draw 连续失败:', e && e.message);
      }
      if (this._drawFailStreak >= 30) this._recoverFromFrameFailure('draw');
    }
    this.rafId = requestAnimationFrame(this._loop);
  }

  /**
   * 帧级故障自愈: 把画布状态与实体注册表重置到可继续的状态。
   *
   * 目标不是"假装没出错",而是让玩家不必刷新页面: 清空世界比整局卡死
   * 更可接受,且门禁能通过 _quarantine/_drawFailStreak 看到发生过什么。
   */
  _recoverFromFrameFailure(phase) {
    const q = this._quarantine || { update: 0, draw: 0 };
    console.error('[recover] 帧级故障自愈:', phase, 'streak=',
      phase === 'draw' ? this._drawFailStreak : this._updateFailStreak,
      'quarantine=', JSON.stringify({ update: q.update, draw: q.draw }));
    if (phase === 'draw') this._drawFailStreak = 0; else this._updateFailStreak = 0;

    // 画布状态灾难恢复: 强行把变换与绘制属性拉回默认
    try {
      const ctx = this.ctx;
      if (ctx) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = 'source-over';
        if (ctx.filter !== undefined) ctx.filter = 'none';
      }
    } catch (e) { /* ignore */ }

    // 实体注册表重置: 清空比留下半坏状态更安全
    try {
      this.clearAllEntities();
      this.pendingAdd.length = 0;
      this.pendingRemove.length = 0;
      if (this._quarantine) {
        this._quarantine.update = 0;
        this._quarantine.draw = 0;
      }
    } catch (e) { /* ignore */ }

    // 通知外部(玩法层可重新生成玩家/波次),但不强制
    if (typeof this.onFrameRecovered === 'function') {
      try { this.onFrameRecovered(phase); } catch (e) { /* ignore */ }
    }
  }

  _updateEphemeralParticles(dt) {
    for (let i = this.entities.length - 1; i >= 0; i--) {
      const entity = this.entities[i];
      if (!entity.active) {
        this._uncategorizeEntity(entity);
        const last = this.entities.length - 1;
        const moved = this.entities[last];
        if (i !== last) {
          this.entities[i] = moved;
          if (moved._arrayIdx != null) moved._arrayIdx = i;
        }
        this.entities.pop();
        continue;
      }
      if ((entity.drawLayer === 7 || entity.category === 'damageNumber') && entity.update) {
        entity.update(dt);
        if (!entity.active) {
          this._uncategorizeEntity(entity);
          const last = this.entities.length - 1;
          const moved = this.entities[last];
          if (i !== last) {
            this.entities[i] = moved;
            if (moved._arrayIdx != null) moved._arrayIdx = i;
          }
          this.entities.pop();
        }
      }
    }
    if (this._purgeCounter === undefined) this._purgeCounter = 0;
    this._purgeCounter++;
    if (this._purgeCounter >= 60) {
      this._purgeCounter = 0;
      this._purgeCategoryArrays();
    }
  }

  /**
   * Swarmer 蜂群质心缓存
   * 每 0.25s 扫一次所有 swarmer 求质心，swarmer 的 update 只读该缓存，
   * 避免 N 只 swarmer 每帧各自遍历全部敌人（O(n²)）。
   * 缓存按需重算：swarmer 被清除/重生后，下一次计时到期自动得到新质心，不存在 stale。
   */
  _updateSwarmCentroid(dt) {
    const sc = this._swarmCentroid;
    if (!sc) return;
    sc.timer -= dt;
    if (sc.timer > 0) return; // 缓存仍新鲜
    sc.timer = 0.25;

    let count = 0, sumX = 0, sumY = 0;
    const enemies = this.enemies;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.active && e.type === 'swarmer' && !e.isCharging) {
        sumX += e.x;
        sumY += e.y;
        count++;
      }
    }
    if (count > 0) {
      sc.x = sumX / count;
      sc.y = sumY / count;
      sc.count = count;
      sc.valid = true;
    } else {
      sc.valid = false; // 无 swarmer：swarmer 侧退化为自身
    }
  }

  _update(dt) {
    // 处理挂起的添加/移除
    // 顺序: 先 flush pendingRemove 再 flush pendingAdd。
    // 竞态场景(BUG-2): 死亡实体同步 returnToPool 后被同帧新发射子弹复用(pendingAdd)。
    // 若先 flush pendingAdd, 新子弹的 _arrayIdx 会被 pendingRemove 用旧指针误摘除。
    if (this.pendingRemove.length > 0) {
      for (const entity of this.pendingRemove) {
        this._removeFromWorld(entity);
      }
      this.pendingRemove.length = 0;
    }

    if (this.pendingAdd.length > 0) {
      // 落地时二次校验上限 —— 只在入队时检查是不够的:
      // 同一帧内批量 addEntity 时每个调用看到的都是旧长度,于是
      // "全部通过检查 → 一次性落地"造成突发溢出(实测敌弹 161>150、
      // 敌人 940 vs 80)。这里按类别实时计数,已满就不再落地。
      const limits = this.ENTITY_LIMITS;

      /*
       * 单帧新增配额 —— 防止"瞬时爆发把主线程打死"。
       *
       * 场景（用户实测卡死）：攻速堆到很高 + BOSS 出场召唤 + 同时弹出一个
       * 技能选择，三者在一两帧内叠加。总上限（playerBullets 200 / enemies 120
       * / particles 250）能挡住"最终数量"，但挡不住**单帧涌入速率**：
       * 一帧内落地 300 个实体，光 _categorizeEntity + 碰撞网格插入 + 首次绘制
       * 就足够让这一帧跑几百毫秒，浏览器表现为直接卡死（而不是掉帧）。
       *
       * 配额策略：按类别给"每帧最多落地多少"，超出的**留到下一帧**继续
       * 落地（不是丢弃）—— 这样玩法上不损失内容，只是把突发摊平。
       * 唯一的例外是粒子：它是纯表现，超配额直接丢弃（回池），
       * 因为积压的粒子到下一帧已经没有视觉意义。
       *
       * 配额由过载保护动态调整（_applyOverloadLevel），并且**再乘一个
       * 按当前实体总量算的负载系数** —— 固定配额在"场上已有 400 个实体"
       * 时仍然太宽：此时每帧再落地 24 个也要多做 24 次网格插入 + 绘制，
       * 实测单帧仍会冲到 125ms。负载系数让配额随场上规模自适应收缩。
       */
      const baseAdmit = this._perFrameAdmit || {
        playerBullet: 24,
        enemyBullet: 24,
        enemy: 12,
        particle: 40,
        item: 8,
      };
      /*
       * 负载系数：实体越多，每帧允许新增的越少。
       *   总实体 ≤ 200：1.0（正常）
       *   总实体 400：约 0.5
       *   总实体 ≥ 600：0.25（下限）
       * 用实体总数而不是各类别上限，因为绘制/碰撞的成本与总数相关。
       */
      const totalEnts = this.entities.length;
      let loadScale = 1;
      if (totalEnts > 200) {
        loadScale = Math.max(0.25, 200 / totalEnts);
      }
      /*
       * 配额下限必须留足"正常射速 + 射速加成"的余量。
       *
       * 教训（v3.1.24 门禁抓到两次）：
       *   第一版下限设 2 → blazing（×1.45）反而比 idle 落地更少子弹，
       *   因为快档更容易撞配额、撞了就顺延、顺延队列有上限会丢。
       *   表现是"射速加成看起来是负的"，直接违背玩法设计。
       *   第二版下限设 16 仍不够 —— 过载保护把 baseAdmit 压到 12 时，
       *   16 只比正常一帧多 4 发，快档照样被卡。
       *
       * 现在的原则：**过载保护不得抵消玩家的 build**。
       * 配额下限按"快档一帧的合理需求"定：
       *   8 槽 × 每槽 1 发 × 多重 3 发 × 杀潮 1.45 ≈ 35
       * 取 32。真正的爆发（一帧 100+ 发）仍会被挡，
       * 但正常射速区间（含所有加成）不会被误伤。
       */
      const ADMIT_FLOOR = {
        playerBullet: 32,
        enemyBullet: 24,
        enemy: 6,
        particle: 12,
        item: 2,
      };
      const PER_FRAME_ADMIT = {
        playerBullet: Math.max(ADMIT_FLOOR.playerBullet, Math.floor(baseAdmit.playerBullet * loadScale)),
        enemyBullet: Math.max(ADMIT_FLOOR.enemyBullet, Math.floor(baseAdmit.enemyBullet * loadScale)),
        enemy: Math.max(ADMIT_FLOOR.enemy, Math.floor(baseAdmit.enemy * loadScale)),
        particle: Math.max(ADMIT_FLOOR.particle, Math.floor(baseAdmit.particle * loadScale)),
        item: Math.max(ADMIT_FLOOR.item, Math.floor(baseAdmit.item * loadScale)),
      };
      const admitted = { playerBullet: 0, enemyBullet: 0, enemy: 0, particle: 0, item: 0 };
      const deferred = [];

      for (const entity of this.pendingAdd) {
        if (!entity) continue;
        const cat = entity.category;
        let over = false;
        if (cat === 'playerBullet' && this.playerBullets.length >= limits.playerBullets) over = true;
        else if (cat === 'enemyBullet') {
          const cap = Math.max(limits.enemyBullets, limits.ENEMY_BULLET_FLOOR || 0);
          if (this.enemyBullets.length >= cap) over = true;
        } else if (cat === 'enemy') {
          // BOSS 允许突破普通敌机上限（否则舞台上同时出现两个 BOSS 时
          // 后出场的会被吞掉，玩家会看到"波次开始但没有 BOSS"）。
          // 但**不能无界**：长局实测 5 分钟时峰值 361 个敌机（上限 120），
          // 原因是旧实现让 BOSS 完全跳过上限检查，而 BOSS 召唤物本身也是
          // enemy，累积后远超预期。这里给 BOSS 一个独立上限。
          if (entity.isBoss || entity.isMidBoss) {
            if (this.enemies.length >= limits.BOSS_CAP) over = true;
          } else if (this.enemies.length >= limits.enemies) {
            over = true;
          }
        }
        else if (cat === 'particle' && this.particles.length >= limits.particles) over = true;
        else if (cat === 'item' && this.items.length >= limits.items) over = true;
        else if (this.entities.length >= 800) over = true;

        // 非有限坐标的实体不允许进入世界(会在碰撞网格/绘制里制造 NaN 传播)
        if (!over && (cat === 'enemy' || cat === 'obstacle') &&
            (!isFinite(entity.x) || !isFinite(entity.y))) {
          over = true;
        }

        // 单帧配额：超出则延后（粒子除外，直接丢）
        if (!over && PER_FRAME_ADMIT[cat] !== undefined) {
          if (admitted[cat] >= PER_FRAME_ADMIT[cat]) {
            if (cat === 'particle') {
              over = true;                 // 粒子不积压
            } else {
              deferred.push(entity);       // 其它类别顺延到下一帧
              continue;
            }
          } else {
            admitted[cat]++;
          }
        }

        if (over) {
          // 拒绝 = 完整回收(回池),否则池被抽干、后续每次新建对象
          this._rejectEntity(entity, cat);
          continue;
        }
        this.entities.push(entity);
        entity._arrayIdx = this.entities.length - 1; // O(1) 移除的反向指针
        this._categorizeEntity(entity);
        // 双写影子：让 Registry 同步登记（只观察，不干预）
        if (window.__shadowMirror) {
          try { window.__shadowMirror.onEnter(entity); } catch (e) { /* 诊断层不得影响战斗 */ }
        }
      }
      /*
       * 顺延的实体放回 pendingAdd，下一帧继续落地。
       *
       * 必须**直接替换**数组内容（不能 push 到刚遍历完的数组上，
       * 那会在下一次 flush 时重复处理已落地的实体）。
       * 顺延上限兜底：如果积压超过 600 个（说明持续过载），
       * 丢掉最老的部分并计数，避免"顺延队列本身"变成新的内存泄漏。
       */
      this.pendingAdd.length = 0;
      if (deferred.length > 0) {
        /*
         * 顺延上限：240（原 600 太宽）。
         *
         * 积压本身也是负担 —— 240 个待落地实体意味着接下来十几帧每帧都在
         * 做"插入 + 首次绘制"，持续占用主线程。而玩家的实际感受是"这一波
         * 弹幕怎么打了这么久"。240 大约相当于"2 秒内消化完"，
         * 超过就说明源头产能已经远超消纳能力，此时丢最老的更合理。
         */
        const MAX_DEFER = 240;
        if (deferred.length > MAX_DEFER) {
          const dropped = deferred.length - MAX_DEFER;
          /*
           * 丢弃顺序：先丢**非玩家子弹**，玩家子弹留到最后。
           *
           * 为什么：玩家子弹是"玩家的输出"，一次丢失就等于一次攻击没打出去，
           * 主观感受非常明显（用户报的"某些武器的子弹被吞掉"）。而顺延积压
           * 在高负载下几乎必然发生，此时优先牺牲敌弹/敌机/道具的顺延副本，
           * 保住玩家自己的火力。
           *
           * 实现上先做一次就地分区（非玩家子弹在前），再按原逻辑从头部丢弃：
           * 断言与日志都还能按"从最老的开始丢"理解，但实际丢的已经不是
           * 玩家子弹了。若分区后仍超限，才轮到玩家子弹被丢（真的没得选了）。
           */
          const isPlayerBullet = (e) => e && e.category === 'playerBullet';
          if (deferred.some(isPlayerBullet)) {
            let write = 0;
            for (let ri = 0; ri < deferred.length; ri++) {
              if (!isPlayerBullet(deferred[ri])) deferred[write++] = deferred[ri];
            }
            for (let ri = 0; ri < deferred.length; ri++) {
              if (isPlayerBullet(deferred[ri])) deferred[write++] = deferred[ri];
            }
          }
          this._deferredDropped = (this._deferredDropped || 0) + dropped;
          // 从头部丢（最老的）
          for (let di = 0; di < dropped; di++) {
            const d = deferred[di];
            if (d) this._rejectEntity(d, d.category);
          }
          deferred.splice(0, dropped);
          if (this._deferredDropped === dropped || this._deferredDropped % 500 < dropped) {
            console.warn('[load] 顺延队列超限，累计丢弃', this._deferredDropped, '个实体');
          }
        }
        for (const d of deferred) this.pendingAdd.push(d);
      }
    }

    // Swarmer 蜂群质心缓存：每 0.25s 全量扫一遍，swarmer 每帧只读缓存
    this._updateSwarmCentroid(dt);

    // 定期从分类数组中清理非活跃实体(每 60 帧约 1 秒)
    if (this._purgeCounter === undefined) this._purgeCounter = 0;
    this._purgeCounter++;
    if (this._purgeCounter >= 60) {
      this._purgeCounter = 0;
      this._purgeCategoryArrays();
    }

    // 构建空间网格（用于碰撞检测优化，统一纳入敌人+玩家子弹+重力井）
    this._buildCollisionGrid(this.enemies);

    // 更新连击计时器
    if (this.comboTimer > 0) {
      this.comboTimer -= dt * 1000;
      if (this.comboTimer <= 0) {
        this.combo = 0;
        this.comboTimer = 0;
      }
    }

    // 更新屏幕震动(基于时间的衰减)
    if (this.shakeIntensity > 0 && this.shakeDuration > 0) {
      this.shakeX = (Math.random() - 0.5) * this.shakeIntensity * 2;
      this.shakeY = (Math.random() - 0.5) * this.shakeIntensity * 2;
      this.shakeDuration -= dt * 1000;
      // 从峰值到 0 的线性强度衰减
      if (this._shakeStartDuration > 0) {
        this.shakeIntensity = (this._shakePeakIntensity || this.shakeIntensity) * Math.max(0, this.shakeDuration / this._shakeStartDuration);
      }
      if (this.shakeDuration <= 0) {
        this.shakeIntensity = 0;
        this.shakeDuration = 0;
        this.shakeX = 0;
        this.shakeY = 0;
        this._shakeStartDuration = 0;
      }
    }

    // 更新所有活跃实体(倒序迭代以便安全移除)
    // 同时从数组中清理非活跃实体,防止内存泄漏
    //
    // 单实体异常隔离: 某个实体 update 抛错不得杀死整帧,更不得让玩家
    // 无法移动。历史上异常会被 _loop 的 try/catch 吞成 warn,导致
    // "循环活着但每帧死在同一处"的不可自恢复状态。这里改为隔离到
    // 该实体: 停用它并计数,其余实体照常推进。
    for (let i = this.entities.length - 1; i >= 0; i--) {
      const entity = this.entities[i];
      if (!entity || !entity.active) {
        if (entity) this._removeFromWorld(entity);
        continue;
      }
      if (entity.update) {
        try {
          entity.update(dt);
        } catch (err) {
          this._quarantineEntity(entity, err, 'update');
        }
      }
    }

    // F4: EventManager 计时(每 120-240 秒触发随机事件)
    if (window.EventManager) window.EventManager.update(dt);
  }

  /**
   * 隔离一个在 update/draw 中抛错的实体。
   *
   * 目标不是隐藏错误,而是把错误的影响面从"整帧死亡"缩到"这一个实体":
   * 停用 + 从注册表摘除 + 计数上报。连续异常会升级为控制台 error,
   * 让真机门禁能看见(CDP 只看 error 级,历史上全被 warn 吞掉)。
   */
  _quarantineEntity(entity, err, phase) {
    if (!entity) return;
    const cat = entity.category || '?';
    if (!this._quarantine) {
      this._quarantine = { update: 0, draw: 0, byCategory: Object.create(null), last: null };
    }
    const q = this._quarantine;
    q[phase] = (q[phase] || 0) + 1;
    q.byCategory[cat] = (q.byCategory[cat] || 0) + 1;
    q.last = cat + '/' + phase + ': ' + (err && err.message ? err.message : String(err));

    // 停用并摘除: 否则每帧都会在同一实体上再抛一次
    entity.active = false;
    this._uncategorizeEntity(entity);

    // 单个实体反复抛错时升级为 error,让门禁能捕获
    if (q[phase] <= 3) {
      console.warn('[' + phase + ' quarantined] ' + q.last);
    } else if (q[phase] === 4) {
      console.error('[quarantine] 异常实体持续出现,已开始隔离:', JSON.stringify(q.byCategory));
    }
  }

  _draw() {
    const ctx = this.ctx;
    // T38: 与 _onResize 同一 DPR 来源(deviceProfile.effectiveDpr 含档位上限)
    const dpr = window.deviceProfile && typeof window.deviceProfile.effectiveDpr === 'function'
      ? window.deviceProfile.effectiveDpr()
      : (window.devicePixelRatio || 1);

    // 清空整个画布(重置为仅 DPR 变换,然后恢复)
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0c1625';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.restore();

    // 持久游戏变换现在生效
    ctx.save();
    // The logical arena is a real viewport: entering enemies/effects cannot draw over reserved HUD strips.
    if (typeof ctx.rect === 'function' && typeof ctx.clip === 'function') {
      ctx.beginPath(); ctx.rect(0, 0, this.width, this.height); ctx.clip();
    }

    // 应用屏幕震动(以游戏坐标)
    if (this.shakeIntensity > 0) {
      ctx.translate(this.shakeX, this.shakeY);
    }

    // 填充游戏区域背景
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, this.width, this.height);

    // Optional scene background belongs between the clear and entity layers;
    // drawing it outside this method gets erased by the next frame's clear.
    if (typeof this._drawBackground === 'function') this._drawBackground(ctx);

    // 按图层绘制实体
    // 图层 0: 背景效果(背后的粒子)
    // 图层 1: 物品
    // 图层 2: 敌人子弹
    // 图层 3: 敌人
    // 图层 4: 玩家子弹
    // 图层 5: 玩家
    // 图层 6: 前景粒子
    // 图层 7: 伤害数字

    // 实体在 _categorizeEntity 中按 drawLayer 分桶,因此每层
    // 只需遍历自己的桶: 8 次遍历,而非
    // 8 层 × 7 个分类数组 = 56 次。
    //
    // 单实体绘制异常隔离 + 去重:
    //  - 异常隔离: 某个 draw 抛错只影响它自己。历史上异常一路冒到
    //    _loop 的 try/catch,清屏已完成而实体层中断 → 画布纯黑。
    //  - 去重: 同一实体在一帧里只画一次。桶条目重复(池复用/重复入桶)
    //    曾导致单实体单帧被画 17 次(overdraw 5.2×)。
    //  - 出错后恢复画布状态: 泄漏的 save 栈会让后续帧变换错乱,
    //    这里用灾难恢复式的 setTransform + 属性重置,只在出错时执行。
    const seen = this._drawSeen || (this._drawSeen = new Set());
    seen.clear();
    // 记录本帧基准变换,供出错恢复使用(每帧一次,可忽略开销)
    let baseT = null;
    try { baseT = ctx.getTransform ? ctx.getTransform() : null; } catch (e) { baseT = null; }

    for (let layer = 0; layer <= 7; layer++) {
      const bucket = this.layerBuckets[layer];
      for (let bi = 0; bi < bucket.length; bi++) {
        const entity = bucket[bi];
        if (!entity || !entity.active || !entity.draw) continue;
        // 层号用归一化值比对,而不是原始 drawLayer:
        // `drawLayer = '4'` / `5.5` / `8` 曾在绘制侧静默隐形。
        if (this._normalizeLayer(entity.drawLayer) !== layer) continue;
        if (seen.has(entity)) continue;   // 去重
        seen.add(entity);
        try {
          entity.draw(ctx);
        } catch (err) {
          this._quarantineEntity(entity, err, 'draw');
          // 出错后把画布状态拉回基准,避免后续实体画在错变换上
          try {
            if (baseT && ctx.setTransform) ctx.setTransform(baseT.a, baseT.b, baseT.c, baseT.d, baseT.e, baseT.f);
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = 'source-over';
            if (ctx.filter !== undefined) ctx.filter = 'none';
            ctx.lineWidth = 1;
          } catch (e) { /* ignore */ }
        }
      }
    }

    ctx.restore();

    // 打击停顿白色闪光覆盖层(以整画布坐标)
    if (this.hitstopFlashAlpha > 0) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = 'rgba(255,255,255,' + this.hitstopFlashAlpha + ')';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.restore();
    }

    // v4.2 低血量危急边缘脉动红框（余光预警，不遮挡中心弹幕视野）
    if (this.player && this.player.active && this.player.maxHp > 0 &&
        this.scene === GAME_CONFIG.SCENES.GAMEPLAY && !this.isPaused) {
      const hpRatio = this.player.hp / this.player.maxHp;
      if (hpRatio > 0 && hpRatio <= 0.25) {
        const pulse = 0.14 + 0.12 * Math.sin((performance.now ? performance.now() : Date.now()) * 0.008);
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.strokeStyle = 'rgba(255, 36, 72, ' + pulse.toFixed(3) + ')';
        ctx.lineWidth = Math.max(8, Math.round(Math.min(this.canvas.width, this.canvas.height) * 0.02));
        ctx.strokeRect(0, 0, this.canvas.width, this.canvas.height);
        ctx.restore();
      }
      // v4.6 过载狂暴边缘金脉光框（与低血量预警互补，不遮挡中心视野）
      if (window.grazeOverdrive && typeof window.grazeOverdrive.effects === 'function') {
        const odFx = window.grazeOverdrive.effects();
        if (odFx && odFx.isOverdrive) {
          const odPulse = 0.2 + 0.12 * Math.sin((performance.now ? performance.now() : Date.now()) * 0.012);
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.strokeStyle = 'rgba(255, 215, 70, ' + odPulse.toFixed(3) + ')';
          ctx.lineWidth = Math.max(6, Math.round(Math.min(this.canvas.width, this.canvas.height) * 0.014));
          ctx.strokeRect(3, 3, this.canvas.width - 6, this.canvas.height - 6);
          ctx.restore();
        }
      }
    }
  }

  // ===== 事件处理器 =====
  _onResize() {
    // 更新设备检测
    this.isMobile = window.innerWidth < 768 || window.matchMedia?.("(pointer: coarse)").matches;

    const container = this.canvas.parentElement || document.body;
    const vpW = container.clientWidth || window.innerWidth;
    const vpH = container.clientHeight || window.innerHeight;

    // 画布填满整个视口(画布本身无信箱模式)
    const previousW = this.canvasW;
    const previousH = this.canvasH;
    this.canvasW = vpW;
    this.canvasH = vpH;
    // Rebase a live relative drag to the new scale after rotation or browser chrome resize.
    // An identical resize notification must not stop a held key or finger.
    if ((previousW !== vpW || previousH !== vpH) && this.flightDrag && this.player) {
      this.flightDrag = {clientX:this.flightDrag.lastX, clientY:this.flightDrag.lastY,
        lastX:this.flightDrag.lastX, lastY:this.flightDrag.lastY, x:this.player.x, y:this.player.y};
      this.mouseX = this.player.x;
      this.mouseY = this.player.y;
    }

    // CSS 显示缩放(画布与视口一致,因此为 1:1)
    this.scale = 1;

    // 游戏到画布的坐标映射: 将游戏区域(600x900)居中于整个视口内
    // Reserve instrument strips on narrow/portrait displays. The logical world is unchanged,
    // and pointerToGame uses these offsets, so controls never mask the combat playfield.
    const narrow = vpW / Math.max(vpH,1) < 1.2;
    const topReserve = narrow ? Math.min(164, Math.round(vpH * .20)) : 0;
    const bottomReserve = narrow ? Math.min(164, Math.round(vpH * .20)) : 0;
    const flightHeight = Math.max(1, this.canvasH - topReserve - bottomReserve);
    this.gameScale = Math.min(this.canvasW / this.width, flightHeight / this.height);
    this.gameOffsetX = (this.canvasW - this.width * this.gameScale) / 2;
    this.gameOffsetY = topReserve + (flightHeight - this.height * this.gameScale) / 2;

    // 无需视口居中偏移(画布填满视口)
    this.offsetX = 0;
    this.offsetY = 0;

    // 应用画布元素尺寸与持久变换
    // T38: DPR 上限由 engine deviceProfile 接管(phone<=1.5 tablet<=2 pc<=3),
    // 降级场景直接减少画布像素数; deviceProfile 缺失时回退原始 devicePixelRatio
    const dpr = window.deviceProfile && typeof window.deviceProfile.effectiveDpr === 'function'
      ? window.deviceProfile.effectiveDpr()
      : (window.devicePixelRatio || 1);
    const pixelWidth = Math.max(1, Math.round(this.canvasW * dpr));
    const pixelHeight = Math.max(1, Math.round(this.canvasH * dpr));
    this.canvas.style.width = vpW + 'px';
    this.canvas.style.height = vpH + 'px';
    // Do not reset the drawing context if only the resize event repeated.
    if (this.canvas.width !== pixelWidth) this.canvas.width = pixelWidth;
    if (this.canvas.height !== pixelHeight) this.canvas.height = pixelHeight;
    this._lastFlightDpr = dpr;

    // 持久变换: 游戏坐标 → 画布设备像素
    // 所有使用游戏坐标 (0,0)-(600,900) 的绘制调用都会正确映射
    this.ctx.setTransform(
      dpr * this.gameScale, 0, 0,
      dpr * this.gameScale,
      dpr * this.gameOffsetX, dpr * this.gameOffsetY
    );
  }

  _resetFlightInput() {
    this.flightKeys?.clear();
    const previousPointer = this.flightPointerId;
    this.flightPointerId = null;
    this.flightDrag = null;
    if (previousPointer !== null && previousPointer !== undefined) {
      try {
        if (this.canvas.hasPointerCapture(previousPointer)) this.canvas.releasePointerCapture(previousPointer);
      } catch {}
    }
    this.pointerActive = false;
    this.isPointerDown = false;
    const player = this.player;
    if (player) {
      player._touchActive = false;
      this.mouseX = player.x;
      this.mouseY = player.y;
    }
  }

  _onPointerMove(e) {
    if (this.scene !== GAME_CONFIG.SCENES.GAMEPLAY || this.isPaused) return;
    const p = this.player;
    if (!p) return;
    if (this.flightPointerId !== null && e.pointerId !== this.flightPointerId) return;
    if (e.pointerType === 'touch' || e.pointerType === 'pen') {
      const drag = this.flightDrag;
      if (!drag) return;
      drag.lastX = e.clientX;
      drag.lastY = e.clientY;
      // Relative drag: touching anywhere does not teleport the ship or hide it under the thumb.
      const posX = drag.x + (e.clientX - drag.clientX) / this.gameScale;
      const posY = drag.y + (e.clientY - drag.clientY) / this.gameScale;
      this.mouseX = Math.max(0, Math.min(this.width, posX));
      this.mouseY = Math.max(0, Math.min(this.height, posY));
    } else {
      const pos = this.canvasToGame(e.clientX, e.clientY);
      this.mouseX = pos.x;
      this.mouseY = pos.y;
    }
    this.flightInputMode = 'pointer';
    this.flightKeys.clear();
    this.pointerActive = true;
    p._touchActive = false;
  }

  _onPointerDown(e) {
    if (this.scene !== GAME_CONFIG.SCENES.GAMEPLAY || this.isPaused || !this.player ||
        this.flightPointerId !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    this.flightPointerId = e.pointerId;
    this.isPointerDown = true;
    this.flightInputMode = 'pointer';
    this.flightKeys.clear();
    if (e.pointerType === 'touch' || e.pointerType === 'pen') {
      this.flightDrag = {clientX:e.clientX, clientY:e.clientY, lastX:e.clientX, lastY:e.clientY, x:this.player.x, y:this.player.y};
      this.mouseX = this.player.x;
      this.mouseY = this.player.y;
    } else {
      this._onPointerMove(e);
    }
    try { this.canvas.setPointerCapture(e.pointerId); } catch {}
  }

  _onPointerUp(e) {
    if (e.pointerId !== this.flightPointerId) return;
    try {
      if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    } catch {}
    const touch = e.pointerType === 'touch' || e.pointerType === 'pen';
    this.flightPointerId = null;
    this.flightDrag = null;
    this.isPointerDown = false;
    if (this.player) {
      this.player._touchActive = false;
      if (touch) {
        this.mouseX = this.player.x;
        this.mouseY = this.player.y;
      }
    }
  }

  _onKeyDown(e) {
    if (e.defaultPrevented || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') || e.target?.isContentEditable) return;
    if (/^(Arrow(Left|Right|Up|Down)|Key[WASD])$/.test(e.code) &&
        this.scene === GAME_CONFIG.SCENES.GAMEPLAY && !this.isPaused &&
        !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') && !e.target?.isContentEditable) {
      e.preventDefault();
      this.flightInputMode = 'keyboard';
      this.flightKeys.add(e.code);
      return;
    }
    if (e.repeat || window.ui?._isModalPauseSuppressed?.()) return;
    switch (e.key) {
      case 'p':
      case 'P':
        if (this.scene === GAME_CONFIG.SCENES.GAMEPLAY) {
          this._requestPauseToggle();
        }
        break;
      case 'Escape':
        if (this.scene === GAME_CONFIG.SCENES.GAMEPLAY) {
          // 若局内商店已打开,关闭它而不是暂停
          if (typeof window._shopState !== 'undefined' && window._shopState.open) {
            if (typeof window._closeInRunShop === 'function') window._closeInRunShop();
            return;
          }
          this._requestPauseToggle();
        }
        break;
      case 'b':
      case 'B':
        if (this.scene === GAME_CONFIG.SCENES.GAMEPLAY) {
          e.preventDefault();
          if (typeof window._toggleInRunShop === 'function') window._toggleInRunShop();
        }
        break;
      case 'f':
      case 'F':
        if (this.scene !== GAME_CONFIG.SCENES.GAMEPLAY) {
          e.preventDefault();
          if (typeof window.toggleFullscreen === 'function') {
            window.toggleFullscreen();
          }
        }
        break;
      case 'F11':
        e.preventDefault();
        if (typeof window.toggleFullscreen === 'function') {
          window.toggleFullscreen();
        }
        break;
    }
  }

  // ===== 碰撞检测 =====
  checkCollision(a, b) {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const dist = dx * dx + dy * dy;
    const radSum = (a.hitRadius || 5) + (b.hitRadius || 5);
    return dist < radSum * radSum;
  }

  checkCircleRectCollision(cx, cy, radius, rx, ry, rw, rh) {
    const closestX = Math.max(rx, Math.min(cx, rx + rw));
    const closestY = Math.max(ry, Math.min(cy, ry + rh));
    const dx = cx - closestX;
    const dy = cy - closestY;
    return (dx * dx + dy * dy) < (radius * radius);
  }
}

// 单例实例
window.game = new Game();

// 全局事件总线，供流派效果系统使用
window.eventBus = new EventEmitter();

// ===== 全屏切换 =====
window.toggleFullscreen = function() {
  var el = document.documentElement;
  var rfs = el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen || el.msRequestFullscreen;
  var exitFs = document.exitFullscreen || document.webkitExitFullscreen || document.mozCancelFullScreen || document.msExitFullscreen;
  var fsEl = document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement;

  /* iOS CSS 全屏回退方案 */
  var isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent);

  function applyIOSFallback() {
    document.body.classList.add('fs-ios-fallback');
    if (!document.getElementById('fs-ios-close')) {
      var btn = document.createElement('button');
      btn.id = 'fs-ios-close';
      btn.textContent = '退出全屏';
      btn.style.cssText = 'position:fixed;top:10px;right:10px;z-index:10000;padding:8px 16px;font-size:16px;background:rgba(0,0,0,0.6);color:#fff;border:1px solid rgba(255,255,255,0.3);border-radius:4px;cursor:pointer;';
      btn.onclick = function() {
        document.body.classList.remove('fs-ios-fallback');
        this.remove();
      };
      document.body.appendChild(btn);
    }
  }

  function removeIOSFallback() {
    document.body.classList.remove('fs-ios-fallback');
    var closeBtn = document.getElementById('fs-ios-close');
    if (closeBtn) closeBtn.remove();
  }

  /* 若已处于 iOS 回退模式,则退出 */
  if (document.body.classList.contains('fs-ios-fallback')) {
    removeIOSFallback();
    return;
  }

  if (fsEl) {
    if (exitFs) exitFs.call(document);
    removeIOSFallback();
  } else if (rfs) {
    var p = rfs.call(el, { navigationUI: 'hide' });
    if (p && p.catch) {
      p.catch(function() {
        if (isIOS) applyIOSFallback();
      });
    }
  } else if (isIOS) {
    applyIOSFallback();
  }
};
