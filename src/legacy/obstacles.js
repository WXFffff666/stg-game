// =============================================================================
// T21: 固定障碍物系统 (Fixed Obstacle System)
// -----------------------------------------------------------------------------
// 新建文件(legacy 重构 2026-08): 障碍物作为独立实体,所有障碍逻辑集中于此文件。
//
// Obstacle 实体(engine 通用实体协议: category/active/drawLayer/update/draw):
//   - 类型可配: asteroid(小/中/大, 半径 20/35/55)、crystal(高血量阻挡型, 800hp)、
//     debris(慢速漂移, 半径 15)
//   - hp: 全部可破坏(50/150/400/800/50); 无不可破坏型(indestructible 恒 false)
//   - speed: 全部带漂移速度(22/16/12/20/18), 场地内反弹
//   - 波次换位: 每 5 波清场重刷(ObstacleSpawner.spawnField 检测波次, 障碍重新随机布置)
//   - damageOnTouch: 触碰伤害, 默认 = GAME_CONFIG.BALANCE.COLLISION_DAMAGE (12)
//   - touchCooldownMs: 触碰冷却 1000ms, 防止连续扣血
//   - blocksBullets: true=阻挡玩家子弹(命中即消耗) / false=放行(仍受弹幕伤害)
//   - category 'obstacle' + drawLayer 5 + active 生命周期
//
// 触碰逻辑(Obstacle.update 内自包含, 不依赖 main.js 碰撞网格):
//   - 玩家本体触碰: 圆形碰撞 → game.playerTakeDamage(damageOnTouch)(守卫存在,
//     无敌帧由 playerTakeDamage 内部处理) + 触发 1s 触碰冷却
//   - 可破坏型被玩家子弹命中扣血: 每 4 帧节流扫描 game.playerBullets
//     (障碍不进空间网格, 简化处理; blocksBullets=true 时子弹被阻挡消耗)
//
// ObstacleSpawner.spawnField(waveNumber[, count]):
//   - 按波次生成 3-8 个(可传 count 覆盖)
//   - 生成于 600×900 场地内, 避开底部玩家出生区(y>750 区域不生成), 与已有
//     障碍保持间距
//   - 无尽模式(__endlessMode)每 10 波 +3 个; 场上同时存在封顶 20 个
//   - 波次换位: 每 5 波(waveNumber >= _lastRepositionWave + 5)先 _clearField()
//     清场, 再按当前波重新生成, 障碍位置全部重新随机
//
// 挂载: enemies.js WaveSpawner._startNewWave 每波开始时调用
//   window.ObstacleSpawner.spawnField(waveNumber) — 调用方带守卫,
//   本文件未加载时波次系统照常运行。
// =============================================================================

// ---- 障碍物类型定义(可配) ----
var OBSTACLE_DEFS = {
  // 全部障碍可破坏(hp 恒为数值, 无 null/Infinity)且带漂移速度(漂移+bounce 块在
  // Obstacle.update 内自包含, speed>0 自动生效)。
  asteroidSmall:  { radius: 20, hp: 50,  speed: 22, blocksBullets: true,  color: '#8d8d8d', fill: '#5c5c5c', type: 'asteroid' },
  asteroidMedium: { radius: 35, hp: 150, speed: 16, blocksBullets: true,  color: '#7d7d7d', fill: '#505050', type: 'asteroid' },
  asteroidLarge:  { radius: 55, hp: 400, speed: 12, blocksBullets: true,  color: '#6d6d6d', fill: '#454545', type: 'asteroid' },
  crystal:        { radius: 24, hp: 800, speed: 20, blocksBullets: true,  color: '#aaddff', fill: '#4488ff', type: 'crystal' },
  debris:         { radius: 15, hp: 50,  speed: 18, blocksBullets: false, color: '#a08a6a', fill: '#7a6a52', type: 'debris' },
};

/**
 * 障碍物实体
 * 调用: new Obstacle(opts) —— opts: { x, y, type|radius, hp, speed, blocksBullets,
 *                                       damageOnTouch, touchCooldownMs, color, fill }
 * 兼容旧签名: new Obstacle(x, y, radius, hp)
 */
function Obstacle(opts, y, radius, hp) {
  if (typeof opts === 'number') {
    opts = { x: opts, y: y, radius: radius, hp: hp };
  }
  opts = opts || {};
  var def = OBSTACLE_DEFS[opts.type] || OBSTACLE_DEFS.asteroidSmall;

  this.type = def.type;            // 'asteroid' | 'crystal' | 'debris'
  this.subType = opts.type || 'asteroidSmall'; // 类型配置 id
  this.x = opts.x || 0;
  this.y = opts.y || 0;
  this.radius = opts.radius || def.radius;
  this.hp = (opts.hp !== undefined && opts.hp !== null) ? opts.hp : (def.hp || 100); // 回退保证永不 null
  this.indestructible = (this.hp === null || this.hp === Infinity);
  this.maxHp = this.indestructible ? null : this.hp;
  this.speed = (opts.speed !== undefined) ? opts.speed : def.speed; // debris 慢速漂移
  this.blocksBullets = (opts.blocksBullets !== undefined) ? !!opts.blocksBullets : def.blocksBullets;
  this.damageOnTouch = (opts.damageOnTouch !== undefined) ? opts.damageOnTouch
    : (GAME_CONFIG && GAME_CONFIG.BALANCE ? (GAME_CONFIG.BALANCE.COLLISION_DAMAGE || 12) : 12);
  this.touchCooldownMs = (opts.touchCooldownMs !== undefined) ? opts.touchCooldownMs : 1000;
  this.color = opts.color || def.color;
  this.fill = opts.fill || def.fill;

  // 实体通用协议
  this.active = true;
  this.category = 'obstacle';
  this.drawLayer = 5;
  this.hitRadius = this.radius;

  // 内部状态
  this._hitFlash = 0;
  this._touchCooldown = 0;   // 剩余触碰冷却(ms)
  this._bulletScanTimer = 0; // 玩家子弹扫描节流(每 4 帧一次)
  this._bulletScanBuf = [];  // 子弹碰撞网格查询结果缓冲(每实例复用, 零每帧分配)

  // debris 漂移方向(随机单位向量, 防止近零)
  this._driftX = Math.random() - 0.5;
  this._driftY = Math.random() - 0.5;
  if (Math.abs(this._driftX) < 0.3) this._driftX = this._driftX < 0 ? -0.7 : 0.7;
  if (Math.abs(this._driftY) < 0.3) this._driftY = this._driftY < 0 ? -0.7 : 0.7;

  // 小行星外形(预生成固定抖动, 避免逐帧随机闪烁)
  this._shape = [];
  var points = this.radius >= 30 ? 10 : 7;
  for (var i = 0; i < points; i++) {
    var ang = (Math.PI * 2 / points) * i;
    this._shape.push({ a: ang, r: 0.65 + Math.random() * 0.35 });
  }
}

Obstacle.prototype.update = function(dt) {
  if (!this.active) return;
  var game = window.game;
  if (!game) return;
  // 离开对局场景自动失效(由引擎实体循环清理, 防止跨局残留)
  if (game.scene !== GAME_CONFIG.SCENES.GAMEPLAY) {
    this.active = false;
    return;
  }

  if (this._hitFlash > 0) this._hitFlash -= dt;

  // --- debris: 慢速漂移(场地内反弹) ---
  if (this.speed > 0) {
    var dlen = Math.sqrt(this._driftX * this._driftX + this._driftY * this._driftY) || 1;
    this.x += (this._driftX / dlen) * this.speed * dt;
    this.y += (this._driftY / dlen) * this.speed * dt;
    if (this.x < this.radius || this.x > game.width - this.radius) {
      this._driftX = -this._driftX;
      this.x = Math.max(this.radius, Math.min(game.width - this.radius, this.x));
    }
    if (this.y < this.radius || this.y > game.height - this.radius) {
      this._driftY = -this._driftY;
      this.y = Math.max(this.radius, Math.min(game.height - this.radius, this.y));
    }
  }

  // --- 玩家本体触碰伤害(冷却 touchCooldownMs, 防止连续扣血) ---
  if (this._touchCooldown > 0) this._touchCooldown -= dt * 1000;
  var p = game.player;
  if (p && p.active && this._touchCooldown <= 0) {
    var dx = p.x - this.x;
    var dy = p.y - this.y;
    var rr = this.radius + (p.hitRadius || 8);
    if (dx * dx + dy * dy < rr * rr) {
      // 玩家无敌帧由 playerTakeDamage 内部守卫(invincibleTimer)处理
      if (!(p.invincibleTimer > 0)) {
        if (game.playerTakeDamage) {
          game.playerTakeDamage(this.damageOnTouch, 'normal');
        } else if (typeof p.takeDamage === 'function') {
          p.takeDamage(this.damageOnTouch);
        }
      }
      this._touchCooldown = this.touchCooldownMs;
    }
  }

  // --- 玩家子弹命中(每 4 帧节流, 经空间网格查询邻域候选)。
  // 可破坏型(asteroid/debris)扣血; 阻挡型(blocksBullets, 含不可破坏的 crystal)
  // 命中即消耗子弹。网格已含 playerBullets(core.js 建网格时纳入)。
  // 用半径+6 的网格查询收窄候选, 再以精确圆形判定结算, 消除全量扫描开销。
  if (!this.indestructible || this.blocksBullets) {
    this._bulletScanTimer++;
    if (this._bulletScanTimer >= 4) {
      this._bulletScanTimer = 0;
      var r2 = this.radius * this.radius;
      var nearby = game._getNearbyInRadius(this.x, this.y, this.radius + 6, 'playerBullet', this._bulletScanBuf);
      for (var i = 0; i < nearby.length; i++) {
        var b = nearby[i];
        if (!b || !b.active || !b.damage) continue;
        var bdx = b.x - this.x;
        var bdy = b.y - this.y;
        if (bdx * bdx + bdy * bdy < r2) {
          if (!this.indestructible) {
            this.hp -= b.damage;
            this._hitFlash = 0.1;
          }
          // 阻挡型障碍: 命中即消耗子弹
          if (this.blocksBullets) {
            if (typeof b._deactivate === 'function') b._deactivate();
            else { b.active = false; game.removeEntity(b); }
          }
          if (!this.indestructible && this.hp <= 0) {
            this.hp = 0;
            this._onDestroy(game);
            return;
          }
          if (!this.blocksBullets) break; // 放行型: 每次扫描最多结算一颗
        }
      }
    }
  }
};

Obstacle.prototype._onDestroy = function() {
  this.active = false;
  if (window.ParticleSystem && typeof window.ParticleSystem.explosion === 'function') {
    window.ParticleSystem.explosion(this.x, this.y, 'small');
  }
};

Obstacle.prototype.draw = function(ctx) {
  if (!this.active) return;
  var flash = this._hitFlash > 0;

  if (this.type === 'crystal') {
    // --- 阻挡型水晶(菱形, 不可破坏) ---
    ctx.save();
    ctx.translate(this.x, this.y);
    var s = this.radius;
    ctx.fillStyle = flash ? '#88ccff' : this.fill;
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.8);
    ctx.lineTo(s * 0.55, 0);
    ctx.lineTo(0, s * 0.8);
    ctx.lineTo(-s * 0.55, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = this.color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.3)';
    ctx.beginPath();
    ctx.arc(0, -s * 0.15, s * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  } else {
    // --- 小行星 / 碎片(带抖动岩石多边形) ---
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.beginPath();
    for (var i = 0; i < this._shape.length; i++) {
      var pt = this._shape[i];
      var px = Math.cos(pt.a) * this.radius * pt.r;
      var py = Math.sin(pt.a) * this.radius * pt.r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = flash ? '#c9c9c9' : this.fill;
    ctx.fill();
    ctx.strokeStyle = flash ? '#ededed' : this.color;
    ctx.lineWidth = 2;
    ctx.stroke();
    if (this.type === 'asteroid') {
      // 陨石坑点缀
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath();
      ctx.arc(-this.radius * 0.2, -this.radius * 0.15, this.radius * 0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(this.radius * 0.25, this.radius * 0.1, this.radius * 0.13, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // --- 血条(可破坏型且受损时) ---
  if (!this.indestructible && this.hp < this.maxHp) {
    var barW = this.radius * 1.5;
    var barH = 4;
    var barX = this.x - barW / 2;
    var barY = this.y - this.radius - 10;
    ctx.fillStyle = 'rgba(255,0,0,0.8)';
    ctx.fillRect(barX, barY, barW, barH);
    ctx.fillStyle = 'rgba(0,255,0,0.8)';
    ctx.fillRect(barX, barY, barW * Math.max(0, this.hp / this.maxHp), barH);
  }
};

// =============================================================================
// 障碍生成器
// =============================================================================
var ObstacleSpawner = {
  // 场上同时存在封顶
  MAX_ACTIVE: 20,
  // 上次换位波次: 每 5 波清场重刷一次(障碍重新随机布置)
  _lastRepositionWave: 0,

  /**
   * 按波次生成障碍场
   * @param {number} waveNumber 当前波次
   * @param {number} [count] 数量覆盖(默认按波次 3-8 个)
   * @returns {number} 实际生成数量
   */
  spawnField: function(waveNumber, count) {
    var game = window.game;
    if (!game || game.scene !== GAME_CONFIG.SCENES.GAMEPLAY) return 0;
    waveNumber = waveNumber || 1;

    // --- 波次换位: 每 5 波删除现有障碍并重新随机布置 ---
    if (waveNumber >= this._lastRepositionWave + 5) {
      this._clearField();
      this._lastRepositionWave = waveNumber;
    }

    if (typeof count !== 'number') {
      // 基础 3-8 个, 随波次递增
      count = Math.min(8, 3 + Math.floor((waveNumber - 1) / 2));
      // 无尽模式: 每 10 波 +3 个
      if (game.__endlessMode && GAME_CONFIG.ENDLESS_MODE && waveNumber % 10 === 0) {
        count += 3;
      }
    }

    // 场上同时存在封顶 20 个
    var obstacles = game.obstacles || [];
    var active = 0;
    for (var i = 0; i < obstacles.length; i++) {
      if (obstacles[i] && obstacles[i].active) active++;
    }
    var room = this.MAX_ACTIVE - active;
    if (room <= 0) return 0;
    count = Math.min(Math.max(0, Math.floor(count)), room);

    var cfg = GAME_CONFIG.BALANCE;
    var w = cfg.CANVAS_WIDTH;   // 600
    var h = cfg.CANVAS_HEIGHT;  // 900
    var spawned = 0;
    var attempts = 0;
    while (spawned < count && attempts < count * 15) {
      attempts++;
      var type = this._pickType(waveNumber);
      var def = OBSTACLE_DEFS[type];
      // 600×900 场地内; 避开底部玩家出生区(y>750 区域不生成)
      var x = def.radius + 20 + Math.random() * Math.max(0, w - (def.radius + 20) * 2);
      var y = def.radius + 30 + Math.random() * Math.max(0, 750 - 60 - def.radius * 2);
      // 与已有障碍保持间距, 避免叠放
      var tooClose = false;
      for (var j = 0; j < obstacles.length; j++) {
        var o = obstacles[j];
        if (!o || !o.active) continue;
        var ox = o.x - x;
        var oy = o.y - y;
        var minDist = o.radius + def.radius + 30;
        if (ox * ox + oy * oy < minDist * minDist) { tooClose = true; break; }
      }
      if (tooClose) continue;
      game.addEntity(new Obstacle({ x: x, y: y, type: type }));
      spawned++;
    }
    return spawned;
  },

  // 清场: 删除场上全部障碍实体(active=false + removeEntity), 供波次换位使用
  _clearField: function() {
    var game = window.game;
    if (!game) return;
    var obstacles = game.obstacles || [];
    for (var i = obstacles.length - 1; i >= 0; i--) {
      var o = obstacles[i];
      if (o && o.active) {
        o.active = false;
        if (typeof game.removeEntity === 'function') game.removeEntity(o);
      }
    }
  },

  // 按波次选择障碍类型(重型/阻挡型权重随波次递增)
  _pickType: function(waveNumber) {
    var w = waveNumber || 1;
    var pool = [
      { type: 'asteroidSmall', weight: 5 },
      { type: 'asteroidMedium', weight: Math.min(4, 1 + Math.floor(w / 4)) },
      { type: 'asteroidLarge', weight: (w >= 8) ? Math.min(3, 1 + Math.floor((w - 8) / 5)) : 0 },
      { type: 'crystal', weight: 2 + Math.floor(w / 8) },
      { type: 'debris', weight: 2 },
    ];
    var total = 0;
    for (var i = 0; i < pool.length; i++) total += pool[i].weight;
    if (total <= 0) return 'asteroidSmall';
    var roll = Math.random() * total;
    for (var j = 0; j < pool.length; j++) {
      roll -= pool[j].weight;
      if (roll <= 0) return pool[j].type;
    }
    return pool[pool.length - 1].type;
  },

  // 重置(障碍随场景切换自动失效, 无需手动清理)
  reset: function() {},
};

// =============================================================================
// 导出到 window(与现有导出共存, 仅新增)
// =============================================================================
if (typeof window !== 'undefined') {
  window.Obstacle = Obstacle;
  window.ObstacleSpawner = ObstacleSpawner;
}
