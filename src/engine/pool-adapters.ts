/**
 * 新架构池注册表的 legacy 桥接。
 *
 * TS 化说明（v3.1.25）：原先在 src/legacy/pool-adapters.js（153 行）。
 *
 * 职责：把 legacy 的对象池（bulletPool / particlePool / enemyPool /
 * itemPool / damageNumberPool）包装成新架构 ObjectPool 的兼容视图，
 * 注册进 poolRegistry，使性能面板能读到真实数据。
 *
 * 数值口径与旧回退分支完全一致（不造假）：
 *   idle     = 池内空闲对象数（game.<pool>.length）
 *   active   = 对应分类的活跃实体数（子弹 = 玩家弹 + 敌方弹）
 *   capacity = GAME_CONFIG.BALANCE.POOL_* 上限（移动端取 *_MOBILE 档）
 *
 * 池数组在 _initPools 前是普通数组、之后被替换为 legacy ObjectPool 实例，
 * 因此视图始终**动态读取** game.<pool>，不在注册时做快照。
 *
 * ⚠️ 本模块**没有求值期副作用** —— 唯一的对外行为是
 * registerLegacyPoolAdapters()，由调用方在 window.game / window.poolRegistry
 * 就绪后显式调用。这符合 weapons 那轮定下的原则（副作用显式化），
 * 所以不需要在 globals.ts 里做特殊时序处理。
 */

/**
 * 运行时依赖的单一取用点。
 *
 * 这些是 legacy 注入的全局（window.*），TS 的 Window 类型里没有它们。
 * 包一层既满足类型检查，也把"全局耦合"集中到可搜索、可替换的点。
 */
function __deps(): {
  config: any;
  particles: any;
  poolRegistry: any;
  game: any;
} {
  const w = window as unknown as Record<string, any>;
  return {
    config: w.GAME_CONFIG,
    particles: w.ParticleSystem,
    poolRegistry: w.poolRegistry,
    game: w.game,
  };
}

/** 读取 (__deps().config).BALANCE 的 POOL_* 容量(桌面/移动端), 缺失时返回 0。 */
  function poolCapacity(game: any, desktopKey: any, mobileKey: any) {
    var balance = (typeof (__deps().config) !== 'undefined' && (__deps().config).BALANCE)
      ? (__deps().config).BALANCE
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
      if ((__deps().particles) && typeof (__deps().particles)._countActiveDamageNumbers === 'function') {
        return (__deps().particles)._countActiveDamageNumbers();
      }
    } catch (e) { /* 统计失败按 0 处理 */ }
    return 0;
  }

  /** 5 个 legacy 池的规格表(顺序与性能面板旧回退分支一致)。 */
  var POOL_SPECS = [
    {
      name: 'bulletPool',
      key: 'bulletPool',
      activeOf: function (g: any) {
        return ((g.playerBullets || []).length) + ((g.enemyBullets || []).length);
      },
      capacityOf: function (g: any) { return poolCapacity(g, 'POOL_BULLETS', 'POOL_BULLETS_MOBILE'); }
    },
    {
      name: 'particlePool',
      key: 'particlePool',
      activeOf: function (g: any) { return (g.particles || []).length; },
      capacityOf: function (g: any) { return poolCapacity(g, 'POOL_PARTICLES', 'POOL_PARTICLES_MOBILE'); }
    },
    {
      name: 'enemyPool',
      key: 'enemyPool',
      activeOf: function (g: any) { return (g.enemies || []).length; },
      capacityOf: function (g: any) { return poolCapacity(g, 'POOL_ENEMIES', 'POOL_ENEMIES_MOBILE'); }
    },
    {
      name: 'itemPool',
      key: 'itemPool',
      activeOf: function (g: any) { return (g.items || []).length; },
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
  function makePoolView(game: any, spec: any) {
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
      release: function (obj: any) {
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
   * 注册全部 legacy 池到 (__deps().poolRegistry)。
   * @returns {boolean} 是否至少成功注册一个池; (__deps().game) / (__deps().poolRegistry)
   *   未就绪或类型不符时返回 false(静默跳过, 可重试)。
   */
  export function registerLegacyPoolAdapters(): boolean {
    var game = (__deps().game);
    var reg = (__deps().poolRegistry);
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
}
