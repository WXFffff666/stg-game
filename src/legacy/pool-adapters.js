/**
 * 新架构注册表的 legacy 桥接
 * ===========================
 * 把 legacy 对象池(window.game.bulletPool/particlePool/enemyPool/itemPool/damageNumberPool,
 * src/legacy/core.js 的 pop/push 池)包装为 ObjectPool 兼容视图, 注册进新架构的
 * window.poolRegistry, 使性能面板的 poolRegistry 分支(src/legacy/main.js:3061)
 * 从死代码变为真实数据(面板读 p.name/p.active/p.idle, 见 ui.js renderPerfPanel)。
 *
 * 数值口径与 main.js 旧回退分支完全一致(不造假):
 *   - idle     = 池内空闲对象数(game.<pool>.length, legacy ObjectPool 的 getter)
 *   - active   = 对应分类的活跃实体数(子弹=玩家弹+敌方弹; 伤害数字走 ParticleSystem API)
 *   - capacity = GAME_CONFIG.BALANCE.POOL_* 上限(移动端取 *_MOBILE 档, 与 _initPools 一致)
 * 池数组在 _initPools 前是普通数组、之后被替换为 legacy ObjectPool 实例,
 * 因此视图始终动态读取 game.<pool>, 不做注册时快照。
 *
 * 注册时序由调用方保证(window.game 与 window.poolRegistry 就绪后调用);
 * 未就绪时静默跳过并返回 false, 调用方可安全重试。
 */

// @config-shim —— 见 tools/add-config-shim.mjs
// GAME_CONFIG 已迁到 src/data/game-config.ts（ES 模块导出）。本模块在**求值期**
// 就要读它（顶层 IIFE），而 runtime.ts 的 window.GAME_CONFIG 注入因 ES 静态
// import 提升永远晚于本模块。这里从 window 取成模块级变量，让所有裸引用
// 指向同一个对象，与注入时机无关。
var GAME_CONFIG = (typeof window !== 'undefined' && window.GAME_CONFIG) || {};

(function () {
  'use strict';

  /** 读取 GAME_CONFIG.BALANCE 的 POOL_* 容量(桌面/移动端), 缺失时返回 0。 */
  function poolCapacity(game, desktopKey, mobileKey) {
    var balance = (typeof GAME_CONFIG !== 'undefined' && GAME_CONFIG.BALANCE)
      ? GAME_CONFIG.BALANCE
      : null;
    if (!balance) return 0;
    var value = (game && game.isMobile)
      ? (balance[mobileKey] || balance[desktopKey])
      : balance[desktopKey];
    return typeof value === 'number' ? value : 0;
  }

  /** 伤害数字活跃数: 走 particles.js 暴露的模块级计数 API。 */
  function countDamageNumbers() {
    try {
      if (window.ParticleSystem && typeof window.ParticleSystem._countActiveDamageNumbers === 'function') {
        return window.ParticleSystem._countActiveDamageNumbers();
      }
    } catch (e) { /* 统计失败按 0 处理 */ }
    return 0;
  }

  /** 5 个 legacy 池的规格表(顺序与性能面板旧回退分支一致)。 */
  var POOL_SPECS = [
    {
      name: 'bulletPool',
      key: 'bulletPool',
      activeOf: function (g) {
        return ((g.playerBullets || []).length) + ((g.enemyBullets || []).length);
      },
      capacityOf: function (g) { return poolCapacity(g, 'POOL_BULLETS', 'POOL_BULLETS_MOBILE'); }
    },
    {
      name: 'particlePool',
      key: 'particlePool',
      activeOf: function (g) { return (g.particles || []).length; },
      capacityOf: function (g) { return poolCapacity(g, 'POOL_PARTICLES', 'POOL_PARTICLES_MOBILE'); }
    },
    {
      name: 'enemyPool',
      key: 'enemyPool',
      activeOf: function (g) { return (g.enemies || []).length; },
      capacityOf: function (g) { return poolCapacity(g, 'POOL_ENEMIES', 'POOL_ENEMIES_MOBILE'); }
    },
    {
      name: 'itemPool',
      key: 'itemPool',
      activeOf: function (g) { return (g.items || []).length; },
      capacityOf: function () { return 30; } // 与 _initPools 的 itemPool 预分配一致
    },
    {
      name: 'damageNumberPool',
      key: 'damageNumberPool',
      activeOf: function () { return countDamageNumbers(); },
      capacityOf: function () { return 50; } // 与 _initPools 的 damageNumberPool 预分配一致
    }
  ];

  /**
   * 包装一个 legacy 池为 ObjectPool 兼容视图。
   * 视图只持有 game 引用与规格, 池数组每次动态读取。
   */
  function makePoolView(game, spec) {
    /** 当前 legacy 池(数组或 legacy ObjectPool 实例)。 */
    function pool() { return game[spec.key]; }

    /** 空闲对象数: legacy ObjectPool 的 length getter 即池内对象数。 */
    function idleCount() {
      var p = pool();
      return (p && typeof p.length === 'number') ? p.length : 0;
    }

    return {
      get name() { return spec.name; },
      get active() { return spec.activeOf(game); },
      get idle() { return idleCount(); },
      get capacity() { return spec.capacityOf(game); },

      // 取/还委托给 game.getFromPool/returnToPool, 与游戏核心路径行为一致
      acquire: function () {
        var p = pool();
        if (!p || !game.getFromPool) return null;
        return game.getFromPool(p);
      },
      release: function (obj) {
        var p = pool();
        if (p && game.returnToPool) game.returnToPool(p, obj);
      },

      // 新架构统计契约(created/dropped legacy 不可观测, 恒为 0)
      stats: function () {
        return {
          name: spec.name,
          active: spec.activeOf(game),
          idle: idleCount(),
          created: 0,
          capacity: spec.capacityOf(game),
          dropped: 0
        };
      },

      // 兼容 PoolRegistry.resetAll: 丢弃全部空闲对象(后续取用由 factory 重建)
      clear: function () {
        var p = pool();
        if (!p) return;
        while (p.length > 0) p.pop();
      }
    };
  }

  /**
   * 注册全部 legacy 池到 window.poolRegistry。
   * @returns {boolean} 是否至少成功注册一个池; window.game / window.poolRegistry
   *   未就绪或类型不符时返回 false(静默跳过, 可重试)。
   */
  window.registerLegacyPoolAdapters = function () {
    var game = window.game;
    var reg = window.poolRegistry;
    if (!game || !reg ||
        typeof reg.registerPool !== 'function' || typeof reg.getPool !== 'function') {
      return false;
    }
    var registered = 0;
    for (var i = 0; i < POOL_SPECS.length; i++) {
      var spec = POOL_SPECS[i];
      try {
        if (reg.getPool(spec.name)) continue; // 守卫: 已注册则跳过, 避免重复
        reg.registerPool(makePoolView(game, spec));
        registered++;
      } catch (e) {
        console.warn('[pool-adapters] 注册失败 ' + spec.name + ':', e);
      }
    }
    return registered > 0;
  };
})();
