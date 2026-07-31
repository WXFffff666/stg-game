/**
 * STG Game Core Engine
 * Game loop, object pool, canvas management, scene system, entity management.
 * 
 * Global: window.game = Game instance
 * Other modules access engine via window.game
 */

// ============================================================
//  OBJECT POOL
// ============================================================

/**
 * Pre-allocated reusable object pool.
 * Expands dynamically on demand, never shrinks (no GC pressure).
 * Compatible with game.getFromPool / game.returnToPool via array-like interface.
 */
class ObjectPool {
  /**
   * @param {Function} factory - Creates a new object: factory()
   * @param {number}   initialSize - Number of objects to pre-allocate
   */
  constructor(factory, initialSize) {
    this._items = [];
    this._factory = factory;
    for (var i = 0; i < (initialSize || 0); i++) {
      this._items.push(factory());
    }
  }

  /** Number of available (inactive) objects in pool. */
  get length() { return this._items.length; }

  /**
   * Remove and return an object from the pool.
   * If pool is empty, creates a new one via factory (dynamic expansion).
   */
  pop() {
    if (this._items.length > 0) {
      return this._items.pop();
    }
    return this._factory();
  }

  /**
   * Return an object to the pool.
   * Always accepted — pool never shrinks.
   */
  push(obj) {
    this._items.push(obj);
  }
}

// Expose globally so other modules can use it
window.ObjectPool = ObjectPool;

// ============================================================
//  EVENT EMITTER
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

// Expose globally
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

    // Canvas design resolution (16:9 letterbox)
    this.canvasW = 1280;
    this.canvasH = 720;
    this.gameScale = 1;
    this.gameOffsetX = 0;
    this.gameOffsetY = 0;

    // Game state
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

    // Input state
    this.mouseX = this.width / 2;
    this.mouseY = this.height / 2;
    this.isPointerDown = false;
    this.pointerActive = false;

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

    // Entity pools
    this.entities = [];
    this.pendingAdd = [];
    this.pendingRemove = [];
    // Cursor hint: slot where the last eviction landed at the 800-entity cap.
    // Lets addEntity find an inactive entity to evict in O(1) amortized instead
    // of a full O(n) scan on every add (see addEntity).
    this._inactiveHint = 0;

    // Entity categories for fast iteration
    this.players = [];
    this.enemies = [];
    this.playerBullets = [];
    this.enemyBullets = [];
    this.items = [];
    this.particles = [];
    this.obstacles = [];

    // Draw-layer buckets: every categorized entity (except damage numbers, which
    // are not drawn by _draw) is also pushed into layerBuckets[drawLayer], so
    // _draw does 8 bucket traversals instead of 8 layers × 7 category arrays = 56.
    this.layerBuckets = Array.from({ length: 8 }, () => []);

    // Object pools (pre-allocated in _initPools after all classes load)
    this.bulletPool = [];
    this.particlePool = [];
    this.itemPool = [];
    this.enemyPool = [];
    this.damageNumberPool = [];

    // Entity limits per category (从配置读取)
    this.ENTITY_LIMITS = {
      enemies: GAME_CONFIG.BALANCE.POOL_ENEMIES,
      bullets: GAME_CONFIG.BALANCE.POOL_BULLETS,
      particles: GAME_CONFIG.BALANCE.POOL_PARTICLES,
      items: 30,
    };

    // Global time scale (for slow-mo effects)
    this.timeScale = 1.0;

    // Screen shake
    this.shakeX = 0;
    this.shakeY = 0;
    this.shakeIntensity = 0;
    this.shakeDuration = 0;
    this.shakeEnabled = true;

    // Hitstop / frame-freeze
    this.hitstopTimer = 0;
    this.hitstopResumeTimer = 0;
    this.hitstopFlashAlpha = 0;
    this._preHitstopTimeScale = 1.0;

    // Player reference (single player game)
    this.player = null;

    // Callbacks for UI
    this.onSceneChange = null;

    // Bind methods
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

    // Event listeners
    window.addEventListener('resize', this._onResize);
    this.canvas.addEventListener('mousemove', this._onPointerMove);
    this.canvas.addEventListener('mousedown', this._onPointerDown);
    this.canvas.addEventListener('mouseup', this._onPointerUp);
    this.canvas.addEventListener('mouseleave', this._onPointerUp);
    this.canvas.addEventListener('touchmove', this._onPointerMove, { passive: false });
    this.canvas.addEventListener('touchstart', this._onPointerDown, { passive: false });
    this.canvas.addEventListener('touchend', this._onPointerUp);
    this.canvas.addEventListener('touchcancel', this._onPointerUp);
    window.addEventListener('keydown', this._onKeyDown);

    // Prevent context menu on canvas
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
    this.isPaused = true;
  }

  resume() {
    this.isPaused = false;
    this.lastTime = performance.now();
  }

  togglePause() {
    if (this.isPaused) this.resume();
    else this.pause();
  }

  setScene(scene) {
    this.previousScene = this.scene;
    this.scene = scene;
    if (this.onSceneChange) this.onSceneChange(scene, this.previousScene);
  }

  // ===== ENTITY MANAGEMENT =====
  addEntity(entity) {
    // Reset reverse pointers: the entity is (re)entering the entity graph.
    // The indexes are re-assigned in _update (pendingAdd) and _categorizeEntity.
    entity._arrayIdx = null;
    entity._catIdx = null;
    entity._layerIdx = null;

    // Per-category entity limits
    var cat = entity.category;
    var limits = this.ENTITY_LIMITS;
    if (cat === 'enemy' && this.enemies.length >= limits.enemies) return;
    if ((cat === 'playerBullet' || cat === 'enemyBullet') &&
        (this.playerBullets.length + this.enemyBullets.length) >= limits.bullets) return;
    if (cat === 'particle' && this.particles.length >= limits.particles) return;
    if (cat === 'item' && this.items.length >= limits.items) return;
    if (cat === 'damageNumber') {
      var dnMax = this.isMobile ? 30 : 48;
      if (typeof GAME_CONFIG !== 'undefined' && GAME_CONFIG.BALANCE) {
        dnMax = this.isMobile
          ? (GAME_CONFIG.BALANCE.MAX_DAMAGE_NUMBERS_MOBILE || 30)
          : (GAME_CONFIG.BALANCE.MAX_DAMAGE_NUMBERS || 48);
      }
      // `_countActiveDamageNumbers` is module-scoped in particles.js (ES module,
      // not on window); access it via the exposed ParticleSystem API.
      if (window.ParticleSystem && typeof window.ParticleSystem._countActiveDamageNumbers === 'function' &&
          window.ParticleSystem._countActiveDamageNumbers() >= dnMax) return;
    }

    // Cap total entities to prevent memory explosion
    if (this.entities.length >= 800) {
      // Drop an inactive entity to make room (swap-and-pop).
      // `_inactiveHint` is a cursor that resumes where the last eviction
      // stopped, so sweeping out a batch of dead entities costs O(1) amortized
      // instead of re-scanning the whole array on every single add.
      const list = this.entities;
      let h = this._inactiveHint;
      if (h == null || h < 0 || h >= list.length) h = 0;
      let i = -1;
      for (let n = 0; n < list.length; n++) {
        const idx = (h + n) % list.length;
        if (!list[idx].active) { i = idx; break; }
      }
      if (i >= 0) {
        const last = list.length - 1;
        const moved = list[last];
        if (i !== last) {
          list[i] = moved;
          if (moved._arrayIdx != null) moved._arrayIdx = i;
        }
        list.pop();
        // Next add re-checks the swapped-in slot (it may also be inactive).
        this._inactiveHint = moved.active ? (i + 1) % list.length : i;
      }
      if (this.entities.length >= 800) return; // All active, refuse new
    }
    this.pendingAdd.push(entity);
  }

  removeEntity(entity) {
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
    // Damage-number module state must follow the cleared scene (M3): stale
    // references + the ratcheting counter would otherwise leak across runs.
    if (window.ParticleSystem && typeof window.ParticleSystem.resetDamageNumbers === 'function') {
      window.ParticleSystem.resetDamageNumbers();
    }
  }

  _categorizeEntity(entity) {
    // Record the category-array index as a reverse pointer so removal is O(1).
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
    // Bucket by drawLayer (0-7) so _draw can iterate one bucket per layer.
    // damageNumber is excluded: it is not drawn by _draw (only updated via
    // _updateEphemeralParticles), so bucketing it would change rendering.
    if (entity.category !== 'damageNumber') {
      let layer = entity.drawLayer || 0;
      if (layer < 0 || layer > 7) layer = 0; // defensive clamp
      this.layerBuckets[layer].push(entity);
      entity._layerIdx = this.layerBuckets[layer].length - 1;
    }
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
        idx = list.indexOf(entity); // fallback: stale/untracked pointer (old path)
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
    // Remove from its draw-layer bucket (swap-and-pop, mirrors the above).
    // drawLayer is fixed at spawn time, so the bucket index is stable.
    if (entity.category !== 'damageNumber' && entity._layerIdx != null) {
      const layer = entity.drawLayer || 0;
      const bucket = (layer >= 0 && layer <= 7) ? this.layerBuckets[layer] : null;
      if (bucket) {
        let idx = entity._layerIdx;
        if (idx < 0 || idx >= bucket.length || bucket[idx] !== entity) {
          idx = bucket.indexOf(entity); // fallback: stale/untracked pointer
        }
        if (idx >= 0) {
          const last = bucket.length - 1;
          if (idx !== last) {
            const moved = bucket[last];
            bucket[idx] = moved;
            if (moved._layerIdx != null) moved._layerIdx = idx;
          }
          bucket.pop();
        }
      }
      entity._layerIdx = null;
    }
  }

  // Periodically clean inactive entities from category arrays to prevent memory leaks
  _purgeCategoryArrays() {
    const purgeList = (list) => {
      let write = 0;
      for (let read = 0; read < list.length; read++) {
        if (list[read].active) {
          list[write] = list[read];
          list[write]._catIdx = write; // compaction moves entries: keep back-pointer in sync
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

    // Purge inactive entities from draw-layer buckets too (same compaction,
    // but fixing _layerIdx instead of _catIdx).
    const purgeBucket = (bucket) => {
      let write = 0;
      for (let read = 0; read < bucket.length; read++) {
        if (bucket[read].active) {
          bucket[write] = bucket[read];
          bucket[write]._layerIdx = write;
          write++;
        }
      }
      bucket.length = write;
    };
    for (let l = 0; l < 8; l++) purgeBucket(this.layerBuckets[l]);
  }

  // ===== OBJECT POOL =====
  getFromPool(pool, factory) {
    if (pool.length > 0) {
      const obj = pool.pop();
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

  // ===== POOL PRE-ALLOCATION =====
  /**
   * Pre-allocate all object pools. Called once after all entity classes are loaded.
   * Pools expand dynamically if exhausted, but never shrink (no GC).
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
      this.ENTITY_LIMITS.bullets = Math.min(this.ENTITY_LIMITS.bullets, poolBullets);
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
    this.particlePool = new ObjectPool(function() {
      if (typeof Particle !== 'undefined') return new Particle();
      return { active: false };
    }, poolParticles);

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

    // Item pool: 30 pre-allocated
    this.itemPool = new ObjectPool(function() {
      if (typeof Item !== 'undefined') {
        var item = new Item(0, -200, { size: 12, color: '#ffffff', shape: 'circle', type: 'buff' });
        item.active = false;
        return item;
      }
      return { active: false, category: 'item' };
    }, 30);

    // Damage number pool: 50 pre-allocated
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
      if (!entity.active) continue;
      var col = Math.floor(entity.x / this.gridCellW);
      var row = Math.floor(entity.y / this.gridCellH);
      // 边界检查
      if (col < 0) col = 0;
      if (col >= this.gridCols) col = this.gridCols - 1;
      if (row < 0) row = 0;
      if (row >= this.gridRows) row = this.gridRows - 1;
      var gridIndex = row * this.gridCols + col;
      this.collisionGrid[gridIndex].push(entity);
    }
    // 玩家子弹也纳入网格（用于子弹vs敌人碰撞）
    for (var bi = 0; bi < this.playerBullets.length; bi++) {
      var bullet = this.playerBullets[bi];
      if (!bullet.active) continue;
      var bCol = Math.floor(bullet.x / this.gridCellW);
      var bRow = Math.floor(bullet.y / this.gridCellH);
      if (bCol < 0) bCol = 0;
      if (bCol >= this.gridCols) bCol = this.gridCols - 1;
      if (bRow < 0) bRow = 0;
      if (bRow >= this.gridRows) bRow = this.gridRows - 1;
      this.collisionGrid[bRow * this.gridCols + bCol].push(bullet);
    }
    // 重力井范围也纳入网格（挂在阵亡敌人上，位置固定）
    for (var wi = 0; wi < this.enemies.length; wi++) {
      var well = this.enemies[wi]._gravityWell;
      if (!well) continue;
      var wCol = Math.floor(well.x / this.gridCellW);
      var wRow = Math.floor(well.y / this.gridCellH);
      if (wCol < 0) wCol = 0;
      if (wCol >= this.gridCols) wCol = this.gridCols - 1;
      if (wRow < 0) wRow = 0;
      if (wRow >= this.gridRows) wRow = this.gridRows - 1;
      this.collisionGrid[wRow * this.gridCols + wCol].push(well);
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
   * 获取实体所在网格附近的指定类别实体（复用内部缓冲）
   */
  _getNearbyForEntity(entity, category) {
    if (!entity || !entity.active) return this._nearbyScratch;
    var col = Math.floor(entity.x / this.gridCellW);
    var row = Math.floor(entity.y / this.gridCellH);
    if (col < 0) col = 0;
    if (col >= this.gridCols) col = this.gridCols - 1;
    if (row < 0) row = 0;
    if (row >= this.gridRows) row = this.gridRows - 1;
    return this._getNearbyEntities(col, row, category);
  }

  /**
   * 使用空间网格优化的碰撞检测
   * @param {Object} entity - 要检测碰撞的实体
   * @param {Array} targets - 目标实体数组
   * @returns {Array} 碰撞的目标实体列表
   */
  checkCollisionWithGrid(entity, targets) {
    if (!entity.active) return [];
    var col = Math.floor(entity.x / this.gridCellW);
    var row = Math.floor(entity.y / this.gridCellH);
    if (col < 0) col = 0;
    if (col >= this.gridCols) col = this.gridCols - 1;
    if (row < 0) row = 0;
    if (row >= this.gridRows) row = this.gridRows - 1;
    var nearby = this._getNearbyEntities(col, row);
    var hits = [];
    for (var i = 0; i < nearby.length; i++) {
      var target = nearby[i];
      if (!target.active || target === entity) continue;
      if (this.checkCollision(entity, target)) {
        hits.push(target);
      }
    }
    nearby.length = 0;
    return hits;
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
   * 启用低性能模式
   */
  _enableLowPerfMode() {
    this.lowPerfMode = true;
    var bCfg = GAME_CONFIG.BALANCE;
    console.log('低性能模式已启用：粒子减少70%，敌人上限' + bCfg.LOW_PERF_MAX_ENEMIES + '，子弹上限' + bCfg.LOW_PERF_MAX_BULLETS);

    // 更新实体限制（移动端在已有缩容基础上再缩减）
    if (this.isMobile) {
      this.ENTITY_LIMITS.enemies = Math.min(bCfg.LOW_PERF_MAX_ENEMIES, Math.floor(bCfg.POOL_ENEMIES_MOBILE * 0.6));
      this.ENTITY_LIMITS.bullets = Math.min(bCfg.LOW_PERF_MAX_BULLETS, Math.floor(bCfg.POOL_BULLETS_MOBILE * 0.6));
    } else {
      this.ENTITY_LIMITS.enemies = bCfg.LOW_PERF_MAX_ENEMIES;
      this.ENTITY_LIMITS.bullets = bCfg.LOW_PERF_MAX_BULLETS;
    }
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

    // 恢复实体限制
    this.ENTITY_LIMITS.enemies = GAME_CONFIG.BALANCE.POOL_ENEMIES;
    this.ENTITY_LIMITS.bullets = GAME_CONFIG.BALANCE.POOL_BULLETS;
    this.ENTITY_LIMITS.particles = GAME_CONFIG.BALANCE.POOL_PARTICLES;

    if (window.eventBus) {
      window.eventBus.emit('lowPerfMode', { enabled: false });
    }
  }

  // ===== SCREEN SHAKE =====
  /**
   * Trigger screen shake with time-based decay.
   * @param {number} intensity - Peak shake amplitude (pixels)
   * @param {number} [duration] - Duration in ms (auto-calculated if omitted)
   */
  addShake(intensity, duration) {
    // Check user settings (lazy, browser-safe)
    if (window.SettingsManager && SettingsManager.get('screenShake') === false) return;

    // Track peak for linear decay reference
    if (intensity > this.shakeIntensity) {
      this._shakePeakIntensity = intensity;
    }
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);

    // Duration: explicit > auto-calculated from intensity (backward compat)
    const newDuration = duration !== undefined ? duration : (intensity * 25 + 80);
    if (newDuration > this.shakeDuration) {
      this.shakeDuration = newDuration;
      this._shakeStartDuration = newDuration;
    }
  }

  // ===== COORDINATE CONVERSION =====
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

  // ===== MAIN GAME LOOP =====
  _loop(timestamp) {
    if (!this.isRunning) return;

    const rawDt = timestamp - this.lastTime;
    this.lastTime = timestamp;

    // ===== HITSTOP: Freeze phase =====
    if (this.hitstopTimer > 0) {
      this.hitstopTimer -= rawDt;
      if (this.hitstopTimer <= 0) {
        this.hitstopTimer = 0;
        this.hitstopResumeTimer = 100; // 100ms resume ramp
        this._preHitstopTimeScale = this.timeScale;
        this.timeScale = 0;
      }
      // Flash alpha decays during freeze
      if (this.hitstopFlashAlpha > 0) {
        this.hitstopFlashAlpha = Math.max(0, this.hitstopFlashAlpha - rawDt / 200);
      }
      try { this._draw(); } catch(e) { console.warn('draw err:', e.message); }
      this.rafId = requestAnimationFrame(this._loop);
      return; // Skip update during hitstop
    }

    // ===== HITSTOP: Resume ramp =====
    if (this.hitstopResumeTimer > 0) {
      this.hitstopResumeTimer -= rawDt;
      if (this.hitstopResumeTimer < 0) this.hitstopResumeTimer = 0;
      const progress = 1 - (this.hitstopResumeTimer / 100);
      const eased = 1 - Math.pow(1 - progress, 3); // ease-out cubic
      this.timeScale = (this._preHitstopTimeScale || 1.0) * eased;
      if (this.hitstopResumeTimer <= 0) {
        this.timeScale = this._preHitstopTimeScale || 1.0;
      }
    }

    // Flash alpha decays during resume too
    if (this.hitstopFlashAlpha > 0) {
      this.hitstopFlashAlpha = Math.max(0, this.hitstopFlashAlpha - rawDt / 200);
    }

    // Cap delta time to prevent spiral of death
    const dt = Math.min(rawDt, 50) * 0.001 * this.timeScale;

    // 低性能检测（仅在游戏运行时检测）
    if (!this.isPaused && this.scene === GAME_CONFIG.SCENES.GAMEPLAY) {
      this._checkLowPerformance(rawDt);
    }

    if (!this.isPaused) {
      this.gameTime += rawDt;
      try { this._update(dt); } catch(e) { console.warn('update err:', e.message); }
    } else {
      // Keep damage numbers / short UI particles ticking while paused
      var pauseDt = Math.min(rawDt, 50) * 0.001;
      this._updateEphemeralParticles(pauseDt);
    }

    // HUD + homing target manager (single RAF — no separate ui loop)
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
        // Keep gold/XP visible while choosing skills
        try { window.ui.updateHUDResources(); } catch(e) { /* ignore */ }
      }
    }

    try { this._draw(); } catch(e) { console.warn('draw err:', e.message); }
    this.rafId = requestAnimationFrame(this._loop);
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
    // Process pending adds/removes
    if (this.pendingAdd.length > 0) {
      for (const entity of this.pendingAdd) {
        this.entities.push(entity);
        entity._arrayIdx = this.entities.length - 1; // reverse pointer for O(1) removal
        this._categorizeEntity(entity);
      }
      this.pendingAdd.length = 0;
    }

    if (this.pendingRemove.length > 0) {
      for (const entity of this.pendingRemove) {
        const list = this.entities;
        let idx = entity._arrayIdx;
        if (idx == null || idx < 0 || idx >= list.length || list[idx] !== entity) {
          idx = list.indexOf(entity); // fallback: untracked entity (old path)
        }
        if (idx >= 0) {
          const last = list.length - 1;
          const moved = list[last];
          if (idx !== last) {
            list[idx] = moved;
            if (moved._arrayIdx != null) moved._arrayIdx = idx;
          }
          list.pop();
        }
        this._uncategorizeEntity(entity);
      }
      this.pendingRemove.length = 0;
    }

    // Swarmer 蜂群质心缓存：每 0.25s 全量扫一遍，swarmer 每帧只读缓存
    this._updateSwarmCentroid(dt);

    // Periodically purge inactive entities from category arrays (every 60 frames ~1 second)
    if (this._purgeCounter === undefined) this._purgeCounter = 0;
    this._purgeCounter++;
    if (this._purgeCounter >= 60) {
      this._purgeCounter = 0;
      this._purgeCategoryArrays();
    }

    // 构建空间网格（用于碰撞检测优化，统一纳入敌人+玩家子弹+重力井）
    this._buildCollisionGrid(this.enemies);

    // Update combo timer
    if (this.comboTimer > 0) {
      this.comboTimer -= dt * 1000;
      if (this.comboTimer <= 0) {
        this.combo = 0;
        this.comboTimer = 0;
      }
    }

    // Update screen shake (time-based decay)
    if (this.shakeIntensity > 0 && this.shakeDuration > 0) {
      this.shakeX = (Math.random() - 0.5) * this.shakeIntensity * 2;
      this.shakeY = (Math.random() - 0.5) * this.shakeIntensity * 2;
      this.shakeDuration -= dt * 1000;
      // Linear intensity decay from peak toward 0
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

    // Update all active entities (backward iteration for safe removal)
    // Also purge inactive entities from the array to prevent memory leaks
    for (let i = this.entities.length - 1; i >= 0; i--) {
      const entity = this.entities[i];
      if (!entity.active) {
        this._uncategorizeEntity(entity);
        // Swap-and-pop: O(1) removal instead of splice O(N)
        const last = this.entities.length - 1;
        const moved = this.entities[last];
        if (i !== last) {
          this.entities[i] = moved;
          if (moved._arrayIdx != null) moved._arrayIdx = i;
        }
        this.entities.pop();
        continue;
      }
      if (entity.update) {
        entity.update(dt);
      }
    }

    // F4: EventManager tick (random events every 120-240s)
    if (window.EventManager) window.EventManager.update(dt);
  }

  _draw() {
    const ctx = this.ctx;
    const dpr = window.devicePixelRatio || 1;

    // Clear full canvas (reset to DPR-only transform, then restore)
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#050515';
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.restore();

    // Persistent game transform is now active
    ctx.save();

    // Apply screen shake (in game coordinates)
    if (this.shakeIntensity > 0) {
      ctx.translate(this.shakeX, this.shakeY);
    }

    // Fill game area background
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, this.width, this.height);

    // Draw entities by layer
    // Layer 0: background effects (particles behind)
    // Layer 1: items
    // Layer 2: enemy bullets
    // Layer 3: enemies
    // Layer 4: player bullets
    // Layer 5: player
    // Layer 6: foreground particles
    // Layer 7: damage numbers

    // Entities are bucketed by drawLayer in _categorizeEntity, so each layer is
    // a single pass over its own bucket: 8 traversals instead of
    // 8 layers × 7 category arrays = 56. The per-entity layer re-check keeps
    // rendering correct even if a bucket ever goes stale.
    for (let layer = 0; layer <= 7; layer++) {
      const bucket = this.layerBuckets[layer];
      for (const entity of bucket) {
        if (entity.active && entity.draw && (entity.drawLayer || 0) === layer) {
          entity.draw(ctx);
        }
      }
    }

    ctx.restore();

    // Hitstop white flash overlay (in full-canvas coordinates)
    if (this.hitstopFlashAlpha > 0) {
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = 'rgba(255,255,255,' + this.hitstopFlashAlpha + ')';
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.restore();
    }
  }

  // ===== EVENT HANDLERS =====
  _onResize() {
    // 更新设备检测
    this.isMobile = window.innerWidth < 768;

    const container = this.canvas.parentElement || document.body;
    const vpW = container.clientWidth || window.innerWidth;
    const vpH = container.clientHeight || window.innerHeight;

    // Canvas fills the entire viewport (no letterbox on canvas itself)
    this.canvasW = vpW;
    this.canvasH = vpH;

    // Scale for CSS display (1:1 since canvas matches viewport)
    this.scale = 1;

    // Game-to-canvas coordinate mapping: center the game area (600x900) within the full viewport
	    this.gameScale = Math.min(this.canvasW / this.width, this.canvasH / this.height);
    this.gameOffsetX = (this.canvasW - this.width * this.gameScale) / 2;
    this.gameOffsetY = (this.canvasH - this.height * this.gameScale) / 2;

    // No viewport centering offset needed (canvas fills viewport)
    this.offsetX = 0;
    this.offsetY = 0;

    // Apply canvas element sizing and persistent transform
    const dpr = window.devicePixelRatio || 1;
    this.canvas.style.width = vpW + 'px';
    this.canvas.style.height = vpH + 'px';
    this.canvas.width = this.canvasW * dpr;
    this.canvas.height = this.canvasH * dpr;

    // Persistent transform: game coordinates → canvas device pixels
    // All draw calls using game coords (0,0)-(600,900) map correctly
    this.ctx.setTransform(
      dpr * this.gameScale, 0, 0,
      dpr * this.gameScale,
      dpr * this.gameOffsetX, dpr * this.gameOffsetY
    );
  }

  _onPointerMove(e) {
    e.preventDefault();
    this.pointerActive = true;
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const pos = this.canvasToGame(clientX, clientY);
    this.mouseX = pos.x;
    this.mouseY = pos.y;
    // 按住拖动时更新跟手坐标（触摸 + 鼠标统一）
    if (this.player && (this.isPointerDown || e.touches)) {
      this.player._touchX = pos.x;
      this.player._touchY = pos.y;
    }
  }

  _onPointerDown(e) {
    e.preventDefault();
    this.isPointerDown = true;
    this.pointerActive = true;
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    const pos = this.canvasToGame(clientX, clientY);
    this.mouseX = pos.x;
    this.mouseY = pos.y;
    // 触摸/鼠标按下：进入跟手模式
    if (this.player) {
      this.player._touchActive = true;
      this.player._touchX = pos.x;
      this.player._touchY = pos.y;
    }
  }

  _onPointerUp(e) {
    e.preventDefault();
    this.isPointerDown = false;
    if (this.player) {
      this.player._touchActive = false;
    }
  }

  _onKeyDown(e) {
    switch (e.key) {
      case 'p':
      case 'P':
        if (this.scene === GAME_CONFIG.SCENES.GAMEPLAY) {
          this.togglePause();
        }
        break;
      case 'Escape':
        if (this.scene === GAME_CONFIG.SCENES.GAMEPLAY) {
          // If in-run shop is open, close it instead of pausing
          if (typeof window._shopState !== 'undefined' && window._shopState.open) {
            if (typeof window._closeInRunShop === 'function') window._closeInRunShop();
            return;
          }
          this.togglePause();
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

  // ===== COLLISION DETECTION =====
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

// Singleton instance
window.game = new Game();

// 全局事件总线，供流派效果系统使用
window.eventBus = new EventEmitter();

// ===== 全屏切换 =====
window.toggleFullscreen = function() {
  var el = document.documentElement;
  var rfs = el.requestFullscreen || el.webkitRequestFullscreen || el.mozRequestFullScreen || el.msRequestFullscreen;
  var exitFs = document.exitFullscreen || document.webkitExitFullscreen || document.mozCancelFullScreen || document.msExitFullscreen;
  var fsEl = document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement;

  /* iOS CSS fullscreen fallback */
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

  /* If already in iOS fallback mode, exit it */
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
