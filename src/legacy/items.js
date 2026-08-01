/**
 * STG 游戏道具系统
 * 物品掉落、拾取碰撞、增益/减益效果系统。
 *
 * 全局对象: window.Item, window.BuffManager, window.ItemSpawner
 * 依赖: game = window.game, config = window.GAME_CONFIG
 *
 * 加载顺序: config.js → core.js → ... → player.js → ... → items.js
 * 运行时,game.player 已存在并具备: heal(), x, y, active, hitRadius
 */

// ==================== 形状绘制辅助 ====================

function _drawCross(ctx, x, y, size, color, isDebuff) {
  var hw = size * 0.3;
  var hh = size * 0.5;
  ctx.fillStyle = color;
  ctx.fillRect(x - hw, y - hh, hw * 2, hh * 2);
  ctx.fillRect(x - hh, y - hw, hh * 2, hw * 2);
  // 减益:红色警告环
  if (isDebuff) {
    ctx.strokeStyle = 'rgba(255,40,40,0.7)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, size * 0.65, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function _drawStar(ctx, x, y, size, color, isDebuff) {
  var outerR = size * 0.5;
  var innerR = size * 0.2;
  var points = 5;
  ctx.beginPath();
  for (var i = 0; i < points * 2; i++) {
    var r = i % 2 === 0 ? outerR : innerR;
    var angle = (i * Math.PI) / points - Math.PI / 2;
    var px = x + Math.cos(angle) * r;
    var py = y + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  // 内部高光
  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  ctx.beginPath();
  for (i = 0; i < points * 2; i++) {
    r = i % 2 === 0 ? innerR : innerR * 0.5;
    angle = (i * Math.PI) / points - Math.PI / 2;
    px = x + Math.cos(angle) * r;
    py = y + Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  if (isDebuff) {
    ctx.strokeStyle = 'rgba(255,40,40,0.7)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, size * 0.65, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function _drawDiamond(ctx, x, y, size, color, isDebuff) {
  var half = size * 0.5;
  ctx.beginPath();
  ctx.moveTo(x, y - half);
  ctx.lineTo(x + half, y);
  ctx.lineTo(x, y + half);
  ctx.lineTo(x - half, y);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  // 内部发光
  ctx.fillStyle = 'rgba(255,255,255,0.2)';
  var inner = size * 0.2;
  ctx.beginPath();
  ctx.moveTo(x, y - inner);
  ctx.lineTo(x + inner, y);
  ctx.lineTo(x, y + inner);
  ctx.lineTo(x - inner, y);
  ctx.closePath();
  ctx.fill();
  if (isDebuff) {
    ctx.strokeStyle = 'rgba(255,40,40,0.7)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, size * 0.65, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function _drawCircle(ctx, x, y, size, color, isDebuff) {
  ctx.beginPath();
  ctx.arc(x, y, size * 0.5, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  // 内部
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.beginPath();
  ctx.arc(x, y, size * 0.25, 0, Math.PI * 2);
  ctx.fill();
  if (isDebuff) {
    ctx.strokeStyle = 'rgba(255,40,40,0.7)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, size * 0.65, 0, Math.PI * 2);
    ctx.stroke();
  }
}

var _SHAPE_DRAWERS = {
  cross: _drawCross,
  star: _drawStar,
  diamond: _drawDiamond,
  circle: _drawCircle,
};

// ==================== BuffManager(增益管理器) ====================

/**
 * 管理玩家身上的活跃增益/减益效果。
 * 挂载为 player.buffManager。
 */
var BuffManager = function (player) {
  this.player = player;

  /** Map<effectType, {remaining: float(秒), duration: float(秒), config: object}> */
  this.activeBuffs = new Map();

  /** 减益覆盖层的脉冲定时器(所有减益共享) */
  this._pulseTimer = 0;
};

BuffManager.prototype = {

  // ---------- 施加 / 移除 ----------

  /**
   * 施加或刷新一个增益/减益。
   * @param {string} type - 效果类型(如 'damageUp', 'poison')
   * @param {object} config - 增益配置(multiplier, range, damage 等)
   *                          必须包含以毫秒计的 `duration`。
   */
  applyBuff: function (type, config) {
    var durSec = (config.duration || 0) / 1000;

    // 重复施加时,将持续时间刷新为剩余时间与新时长中的较大者
    var existing = this.activeBuffs.get(type);
    if (existing) {
      if (existing.remaining < durSec) {
        existing.remaining = durSec;
      }
      // 合并/替换配置字段
      for (var k in config) {
        if (config.hasOwnProperty(k)) {
          existing.config[k] = config[k];
        }
      }
      existing.duration = durSec;
      existing.config.duration = config.duration;
    } else {
      this.activeBuffs.set(type, {
        remaining: durSec,
        duration: durSec,
        config: Object.assign({}, config),
      });
    }

    // 施加后的回调
    this._onBuffApplied(type, config);
  },

  /**
   * 立即强制移除一个增益(触发移除回调)。
   * @param {string} type
   */
  removeBuff: function (type) {
    if (!this.activeBuffs.has(type)) return;
    this.activeBuffs.delete(type);
    this._onBuffRemoved(type);
  },

  /** 移除所有活跃增益(如死亡/场景切换时)。 */
  clearAll: function () {
    var self = this;
    this.activeBuffs.forEach(function (_, type) {
      self._onBuffRemoved(type);
    });
    this.activeBuffs.clear();
    this._pulseTimer = 0;
  },

  // ---------- 更新 ----------

  /**
   * 由玩家或游戏循环每帧调用。
   * @param {number} dt - 以秒为单位的增量时间
   */
  update: function (dt) {
    if (this.activeBuffs.size === 0) return;

    var expired = [];
    var self = this;

    this.activeBuffs.forEach(function (buff, type) {
      buff.remaining -= dt;

      // 中毒持续伤害
      if (type === 'poison' && self.player && self.player.active) {
        var poisonDmg = (buff.config.damage || 0) * dt;
        if (poisonDmg > 0) {
          self.player.heal(-poisonDmg);
        }
      }

      if (buff.remaining <= 0) {
        expired.push(type);
      }
    });

    // 处理到期
    for (var i = 0; i < expired.length; i++) {
      this.removeBuff(expired[i]);
    }

    // 减益脉冲
    if (this.hasAnyDebuff()) {
      this._pulseTimer += dt;
    } else {
      this._pulseTimer = 0;
    }
  },

  // ---------- 查询 ----------

  /** @returns {boolean} */
  hasBuff: function (type) {
    return this.activeBuffs.has(type);
  },

  /**
   * 获取剩余时间(秒),若无则为 0。
   * @param {string} type
   * @returns {number}
   */
  getRemaining: function (type) {
    var buff = this.activeBuffs.get(type);
    return buff ? buff.remaining : 0;
  },

  /**
   * 获取某个增益的配置对象,若无则为 null。
   * @param {string} type
   * @returns {object|null}
   */
  getBuffConfig: function (type) {
    var buff = this.activeBuffs.get(type);
    return buff ? buff.config : null;
  },

  /** @returns {boolean} */
  hasAnyDebuff: function () {
    var debuffTypes = [
      'poison', 'speedDown', 'damageDown', 'blind', 'curse', 'reverseControl',
    ];
    for (var i = 0; i < debuffTypes.length; i++) {
      if (this.activeBuffs.has(debuffTypes[i])) return true;
    }
    return false;
  },

  /**
   * 获取某个数值 stat 的组合修正。
   * - 乘法型 stat: 返回所有活跃增益乘数的乘积
   * - critRate: 返回基础值(0) + 所有 critBoost 值之和
   * - shield: 返回护盾剩余 HP(无则为 0)
   * - magnet: 返回吸取范围(无则为 0)
   * - invincible: 激活则返回 1,否则 0
   * - slowField: 返回敌人速度乘数(无则为 1)
   * - reverseControl: 激活则返回 1,否则 0
   * - blind: 激活则返回 1,否则 0
   *
   * @param {string} stat - 'damage', 'speed', 'fireRate', 'critRate',
   *        'xpMultiplier', 'scoreMultiplier', 'curse', 'shield', 'magnet',
   *        'invincible', 'slowField', 'reverseControl', 'blind'
   * @returns {number}
   */
  getModifier: function (stat) {
    switch (stat) {
      case 'damage':
        return this._multiplyBuffs(['damageUp', 'damageDown']);
      case 'speed':
        return this._multiplyBuffs(['speedUp', 'speedDown']);
      case 'fireRate':
        return this._multiplyBuffs(['fireRateUp']);
      case 'xpMultiplier':
        return this._multiplyBuffs(['xpBoost']);
      case 'scoreMultiplier':
        return this._multiplyBuffs(['scoreBoost']);
      case 'curse':
        return this._multiplyBuffs(['curse']);
      case 'slowField':
        return this._multiplyBuffs(['slowField']);
      case 'critRate':
        // 加法
        return this._sumBuffs(['critBoost']);
      case 'shield':
        var sb = this.activeBuffs.get('shield');
        return sb ? sb.config.amount : 0;
      case 'magnet':
        var mb = this.activeBuffs.get('magnet');
        return mb ? mb.config.range : 0;
      case 'invincible':
        return this.activeBuffs.has('invincible') ? 1 : 0;
      case 'reverseControl':
        return this.activeBuffs.has('reverseControl') ? 1 : 0;
      case 'blind':
        return this.activeBuffs.has('blind') ? 1 : 0;
      default:
        return 1;
    }
  },

  /**
   * 用活跃护盾吸收伤害。返回护盾抵扣后的剩余伤害。
   * @param {number} amount - 受到的伤害
   * @returns {number} 剩余伤害(0 = 全部被吸收)
   */
  absorbDamage: function (amount) {
    var shieldBuff = this.activeBuffs.get('shield');
    if (!shieldBuff) return amount;

    if (shieldBuff.config.amount >= amount) {
      shieldBuff.config.amount -= amount;
      return 0;
    } else {
      var remaining = amount - shieldBuff.config.amount;
      this.removeBuff('shield');
      return remaining;
    }
  },

  /**
   * 获取减益覆盖层透明度(0-1,脉冲式)。
   * @returns {number}
   */
  getDebuffAlpha: function () {
    if (!this.hasAnyDebuff()) return 0;
    // 在 0.05 与 0.2 之间脉冲
    return 0.05 + Math.abs(Math.sin(this._pulseTimer * 3)) * 0.15;
  },

  // ---------- 内部方法 ----------

  _multiplyBuffs: function (types) {
    var result = 1;
    for (var i = 0; i < types.length; i++) {
      var buff = this.activeBuffs.get(types[i]);
      if (buff) {
        result *= (buff.config.multiplier != null ? buff.config.multiplier : 1);
      }
    }
    return result;
  },

  _sumBuffs: function (types) {
    var result = 0;
    for (var i = 0; i < types.length; i++) {
      var buff = this.activeBuffs.get(types[i]);
      if (buff) {
        result += (buff.config.value != null ? buff.config.value : 0);
      }
    }
    return result;
  },

  /**
   * 当增益被施加时调用(处理玩家身上的视觉/状态副作用)。
   * @param {string} type
   * @param {object} config
   */
  _onBuffApplied: function (type, config) {
    var p = this.player;
    if (!p) return;

    switch (type) {
      case 'invincible':
        // 玩家无敌由 player 模块处理;
        // 设置标志,让玩家知道自己因增益而无敌
        if (p.setInvincible) p.setInvincible(true);
        break;
      case 'blind':
        // 用于 UI 覆盖层的致盲标志
        break;
      case 'reverseControl':
        // 用于输入处理的操控反转标志
        break;
      case 'magnet':
        // 磁铁生效中 — item.update 会检查该状态
        break;
      case 'shield':
        // 护盾视觉由 player 处理
        break;
      default:
        break;
    }
  },

  /**
   * 当增益到期或被移除时调用。
   * @param {string} type
   */
  _onBuffRemoved: function (type) {
    var p = this.player;
    if (!p) return;

    switch (type) {
      case 'invincible':
        if (p.setInvincible) p.setInvincible(false);
        break;
      case 'reverseControl':
        // 输入恢复正常
        break;
      case 'blind':
        // 移除致盲覆盖层
        break;
      case 'magnet':
        // 磁铁失效
        break;
      case 'shield':
        // 移除护盾视觉
        break;
      default:
        break;
    }
  },

};

// ==================== Item(物品) ====================

/**
 * 表示战场上一个掉落的物品。
 *
 * 属性:
 *   x, y          — 世界坐标
 *   config        — 指向 GAME_CONFIG.ITEMS 条目的引用
 *   lifetime      — 剩余存活时间(毫秒)
 *   active        — 死亡后为 false
 *   category      — 'item'(物品分类)
 *   hitRadius     — 碰撞半径(config.size)
 *   drawLayer     — 1(绘制在敌人之后、背景之上)
 *   color         — config.color(颜色)
 *   shape         — config.shape(形状)
 *   size          — config.size(大小)
 *   collected     — 玩家拾取后为 true
 */
var Item = function (x, y, config) {
  this.x = x;
  this.y = y;
  this.config = config;

  this.lifetime = GAME_CONFIG.BALANCE.ITEM_LIFETIME; // ms
  this.active = true;

  this.category = 'item';
  this.hitRadius = (config && config.size) ? config.size : 12;
  this.drawLayer = 1;

  this.color = config ? config.color : '#ffffff';
  this.shape = config ? config.shape : 'circle';
  this.size = config ? config.size : 12;
  this.isDebuff = config ? config.type === 'debuff' : false;

  this.collected = false;

  // 临近过期时闪烁警告
  this._blinkTimer = 0;
  this._pulsePhase = Math.random() * Math.PI * 2;
};

Item.prototype = {

  /**
   * 由游戏循环每帧调用。
   * @param {number} dt - 以秒为单位的增量时间
   */
  update: function (dt) {
    if (!this.active) return;

    var game = window.game;
    if (!game) return;

    // 向下坠落
    this.y += 60 * dt;

    // 递减存活时间
    this.lifetime -= dt * 1000;

    // 剩余不足 3 秒时闪烁警告
    if (this.lifetime < 3000) {
      this._blinkTimer += dt;
    }

    // 磁铁吸引玩家
    var player = game.player;
    if (player && player.active && player.buffManager && player.buffManager.hasBuff('magnet')) {
      var magnetRange = player.buffManager.getModifier('magnet');
      if (magnetRange > 0) {
        var dx = player.x - this.x;
        var dy = player.y - this.y;
        var dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < magnetRange && dist > 0.5) {
          var pullSpeed = 350; // 像素每秒
          var factor = Math.min(pullSpeed * dt / dist, 1);
          this.x += dx * factor;
          this.y += dy * factor;
        }
      }
    }

    // 与玩家的碰撞检测
    if (player && player.active) {
      var pdx = player.x - this.x;
      var pdy = player.y - this.y;
      var pDist = Math.sqrt(pdx * pdx + pdy * pdy);
      var pHitRadius = player.hitRadius || GAME_CONFIG.BALANCE.PLAYER_HITBOX_RADIUS;
      var collisionDist = this.hitRadius + pHitRadius;

      if (pDist < collisionDist) {
        this.collected = true;
        this._applyEffect(player);
        this._deactivate();
        return;
      }
    }

    // 屏幕外过期(远离画布底部)
    var h = GAME_CONFIG.BALANCE.CANVAS_HEIGHT;
    if (this.y > h + 60 || this.lifetime <= 0) {
      this._deactivate();
    }
  },

  /**
   * 在画布上绘制物品。
   * @param {CanvasRenderingContext2D} ctx
   */
  draw: function (ctx) {
    if (!this.active) return;

    // 临近过期时的闪烁效果
    if (this.lifetime < 3000 && this.lifetime > 0) {
      var blink = Math.sin(this._blinkTimer * 8) > 0;
      if (!blink && this.lifetime < 1500) {
        // 低于 1.5 秒:闪烁更快,但仍保证至少某些帧可见
        if (Math.random() < 0.4) return;
      } else if (!blink) {
        return;
      }
    }

    var drawFn = _SHAPE_DRAWERS[this.shape];
    if (!drawFn) drawFn = _drawCircle;

    // 轻微脉冲
    var pulse = 1 + Math.sin(this._pulsePhase + this.lifetime * 0.005) * 0.08;
    var drawSize = this.size * pulse;

    drawFn(ctx, this.x, this.y, drawSize, this.color, this.isDebuff);

    // 在物品上方绘制掉落文字(轻微)
    if (this.config && this.config.dropText) {
      ctx.save();
      ctx.font = 'bold 10px "PingFang SC","Microsoft YaHei",sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = this.color;
      ctx.fillText(this.config.dropText, this.x, this.y - this.size * 0.65);
      ctx.restore();
    }
  },

  // ---------- 内部方法 ----------

  /**
   * 拾取物品时对玩家施加其效果。
   * @param {object} player
   */
  _applyEffect: function (player) {
    var cfg = this.config;
    if (!cfg) return;

    var bm = player.buffManager;
    var effect = cfg.effect;
    var val = cfg.value;
    var dur = cfg.duration;

    switch (effect) {
      // ---- 增益(正向)----
      case 'heal':
        player.heal(val);
        break;

      case 'damageUp':
        if (bm) bm.applyBuff('damageUp', { multiplier: val, duration: dur });
        break;

      case 'speedUp':
        if (bm) bm.applyBuff('speedUp', { multiplier: val, duration: dur });
        break;

      case 'fireRateUp':
        if (bm) bm.applyBuff('fireRateUp', { multiplier: val, duration: dur });
        break;

      case 'shield':
        if (bm) bm.applyBuff('shield', { amount: val, duration: dur });
        break;

      case 'magnet':
        if (bm) bm.applyBuff('magnet', { range: val, duration: dur });
        break;

      case 'invincible':
        if (bm) bm.applyBuff('invincible', { duration: dur });
        break;

      case 'xpBoost':
        if (bm) bm.applyBuff('xpBoost', { multiplier: val, duration: dur });
        break;

      case 'slowField':
        if (bm) bm.applyBuff('slowField', { multiplier: val, duration: dur });
        break;

      case 'critBoost':
        if (bm) bm.applyBuff('critBoost', { value: val, duration: dur });
        break;

      case 'scoreBoost':
        if (bm) bm.applyBuff('scoreBoost', { multiplier: val, duration: dur });
        break;

      // ---- 减益(负向)----
      case 'poison':
        if (bm) bm.applyBuff('poison', { damage: val, duration: dur });
        break;

      case 'speedDown':
        if (bm) bm.applyBuff('speedDown', { multiplier: val, duration: dur });
        break;

      case 'damageDown':
        if (bm) bm.applyBuff('damageDown', { multiplier: val, duration: dur });
        break;

      case 'blind':
        if (bm) bm.applyBuff('blind', { duration: dur });
        break;

      case 'curse':
        if (bm) bm.applyBuff('curse', { multiplier: val, duration: dur });
        break;

      case 'reverseControl':
        if (bm) bm.applyBuff('reverseControl', { duration: dur });
        break;

      case 'explode':
        // 立即伤害
        player.heal(-val);
        break;

      case 'catalystFire':
      case 'catalystVoid':
        // 融合剂: 直接加入融合材料背包 (SkillManager)
        if (window.skillManager && typeof window.skillManager.addCatalyst === 'function') {
          window.skillManager.addCatalyst(effect, 1);
        }
        break;

      default:
        break;
    }

    // 若粒子系统存在则生成拾取粒子
    if (window.game && typeof window.game.addEntity === 'function') {
      this._spawnCollectParticles();
    }
  },

  /** 拾取时生成少量粒子用于视觉反馈。 */
  _spawnCollectParticles: function () {
    // 轻量粒子爆发——若有完善的粒子系统则会被其取代
    // particles.js 中的主粒子系统负责实际粒子;
    // 这是粒子尚未初始化时的空操作兜底。
  },

  /** 将物品标记为死亡,归还对象池并从游戏中移除。 */
  _deactivate: function () {
    if (!this.active) return; // 防护:绝不重复归还同一对象
    this.active = false;
    var g = window.game;
    if (g && typeof g.removeEntity === 'function') {
      g.removeEntity(this);
    }
    if (g && g.itemPool) {
      g.returnToPool(g.itemPool, this, 100);
    }
  },

};

// ==================== ItemSpawner(物品生成器) ====================

/**
 * 根据 GAME_CONFIG.ITEMS 的权重表处理随机物品生成。
 * 敌人死亡时由敌人系统使用。
 */
var ItemSpawner = function () {
  /** 预计算的累计权重数组及对应的物品配置 */
  this._buildWeightTable();
};

ItemSpawner.prototype = {

  // ---------- 生成 ----------

  /**
   * 基于权重系统在 (x, y) 生成一个随机物品。
   * 若结果会超出屏幕,则被限制在画布内。
   * @param {number} x
   * @param {number} y
   * @returns {Item|null} 生成的物品,若跳过生成则为 null
   */
  spawnAt: function (x, y) {
    var itemCfg = this._randomItem();
    if (!itemCfg) return null;

    // 限制在画布边界内
    var margin = 30;
    var cx = Math.max(margin, Math.min(GAME_CONFIG.BALANCE.CANVAS_WIDTH - margin, x));
    var cy = Math.max(margin, Math.min(GAME_CONFIG.BALANCE.CANVAS_HEIGHT - margin, y));

    var item = window.createItem(cx, cy, itemCfg);

    if (window.game && typeof window.game.addEntity === 'function') {
      window.game.addEntity(item);
    }

    return item;
  },

  /**
   * 判断是否应掉落物品。
   * @returns {boolean}
   */
  shouldDrop: function () {
    return Math.random() < GAME_CONFIG.BALANCE.ITEM_DROP_CHANCE;
  },

  /**
   * 按 id 获取指定物品配置(用于脚本化掉落,如 Boss)。
   * @param {string} id
   * @returns {object|null}
   */
  getConfigById: function (id) {
    var items = GAME_CONFIG.ITEMS;
    for (var i = 0; i < items.length; i++) {
      if (items[i].id === id) return items[i];
    }
    return null;
  },

  /**
   * 按配置 id 在 (x, y) 处生成指定物品。
   * @param {string} id
   * @param {number} x
   * @param {number} y
   * @returns {Item|null}
   */
  spawnById: function (id, x, y) {
    var cfg = this.getConfigById(id);
    if (!cfg) return null;
    var item = window.createItem(x, y, cfg);
    if (window.game && typeof window.game.addEntity === 'function') {
      window.game.addEntity(item);
    }
    return item;
  },

  // ---------- 内部方法 ----------

  /**
   * 依据 GAME_CONFIG.ITEMS 构建加权随机挑选表。
   */
  _buildWeightTable: function () {
    this._cumWeights = [];
    this._itemCfgs = [];
    var items = GAME_CONFIG.ITEMS;
    var total = 0;

    for (var i = 0; i < items.length; i++) {
      var w = items[i].weight || 1;
      total += w;
      this._cumWeights.push(total);
      this._itemCfgs.push(items[i]);
    }

    this._totalWeight = total;
  },

  /**
   * 按 config.weight 权重随机挑选一个物品配置。
   * @returns {object}
   */
  _randomItem: function () {
    if (this._totalWeight <= 0) return null;
    var roll = Math.random() * this._totalWeight;
    for (var i = 0; i < this._cumWeights.length; i++) {
      if (roll < this._cumWeights[i]) {
        return this._itemCfgs[i];
      }
    }
    // 兜底
    return this._itemCfgs[this._itemCfgs.length - 1];
  },

};

// ==================== GoldCoin(金币) ====================

// 每种物品类型一个径向渐变的模块级缓存。CanvasGradient 是
// 在填充时按当前用户空间解释的不可变颜色停靠定义,因此
// 单个对象可在各帧间复用: ctx.translate 重新定位,
// ctx.scale(r/GRAD_R) 调整其大小(路径与渐变一起缩放,保持
// 其相对几何形状与逐帧新建的渐变像素级一致)。
var _gradientCache = {};
// 缓存渐变定义的固定参考半径;绘制时缩放到动画半径。
var GRAD_R = 10;

/**
 * 敌人死亡时掉落的实体金币。
 * 受重力下落,落地反弹,被磁铁吸向玩家,
 * 落地 5 秒后自动拾取。
 *
 * 属性:
 *   x, y          — 世界坐标
 *   value         — 拾取时玩家获得的金币数量
 *   vx, vy        — 速度(像素/秒)
 *   gravity       — 向下加速度
 *   active        — 移除后为 false
 *   category      — 'item'(与增益物品使用相同实体跟踪)
 *   hitRadius     — 碰撞半径(8px)
 *   drawLayer     — 4(绘制在敌人与增益物品之上)
 *   _groundTimer  — 落地后经过的秒数
 *   _onGround     — 停稳后为 true
 */
var GoldCoin = function (x, y, value, vx, vy) {
  this.x = x;
  this.y = y;
  this.value = value || 5;
  this.vx = vx || 0;
  this.vy = vy || 0;
  this.gravity = 500;
  this.active = true;

  this.category = 'item';
  this.hitRadius = 8;
  this.drawLayer = 4;
  this._isGoldCoin = true;

  // 落地状态
  this._groundTimer = 0;
  this._onGround = false;
  this._bounces = 0;

  // 视觉动画
  this._pulsePhase = Math.random() * Math.PI * 2;
};

GoldCoin.prototype = {

  /**
   * 由游戏循环每帧调用。处理物理、落地检测、
   * 磁铁吸引与自动拾取移动。
   * @param {number} dt - 以秒为单位的增量时间
   */
  update: function (dt) {
    if (!this.active) return;

    var game = window.game;
    if (!game) return;

    // 重力
    this.vy += this.gravity * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    // 水平空气摩擦
    this.vx *= Math.pow(0.9, dt * 60);

    // 地面碰撞反弹
    var canvasH = GAME_CONFIG.BALANCE.CANVAS_HEIGHT;
    if (this.y > canvasH - 30) {
      this.y = canvasH - 30;
      if (this._bounces < 2) {
        this.vy = -this.vy * 0.35;
        this.vx *= 0.5;
        this._bounces++;
      } else {
        this.vy = 0;
        this.vx = 0;
        this._onGround = true;
      }
    }

    // 落地计时器(用于自动拾取)
    if (this._onGround) {
      this._groundTimer += dt;
    }

    // 磁铁吸引玩家 + 自动拾取
    var player = game.player;
    if (player && player.active) {
      var baseRange = 120;
      var statRange = (player.stats && player.stats.pickupRange) ? player.stats.pickupRange : 0;
      var magnetRange = baseRange + statRange;
      var dx = player.x - this.x;
      var dy = player.y - this.y;
      var dist = Math.sqrt(dx * dx + dy * dy);

      // 在磁铁范围内或落地 5 秒后自动拾取时才吸引
      if (dist > 0 && (dist < magnetRange || this._groundTimer >= 5)) {
        var pullSpeed = (this._groundTimer >= 5) ? 550 : 350;
        var factor = Math.min(pullSpeed * dt / dist, 1);
        this.x += dx * factor;
        this.y += dy * factor;
      }
    }

    // 屏幕外清理
    if (this.y > canvasH + 100) {
      this._deactivate();
    }
  },

  /**
   * 在画布上绘制金币。
   * @param {CanvasRenderingContext2D} ctx
   */
  draw: function (ctx) {
    if (!this.active) return;

    // 脉冲动画
    var pulse = 1 + Math.sin(this._pulsePhase + performance.now() * 0.006) * 0.12;
    var r = 6 * pulse;

    // 外发光
    ctx.beginPath();
    ctx.arc(this.x, this.y, r + 2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(218,165,32,0.2)';
    ctx.fill();

    // 金色渐变主体(缓存渐变;translate+scale 重新定位/缩放)
    var grad = _gradientCache.coin;
    if (!grad) {
      grad = ctx.createRadialGradient(-GRAD_R * 0.2, -GRAD_R * 0.3, 0, 0, 0, GRAD_R);
      grad.addColorStop(0, '#FFF8DC');
      grad.addColorStop(0.3, '#FFD700');
      grad.addColorStop(0.7, '#DAA520');
      grad.addColorStop(1, '#B8860B');
      _gradientCache.coin = grad;
    }
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.scale(r / GRAD_R, r / GRAD_R);
    ctx.beginPath();
    ctx.arc(0, 0, GRAD_R, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();

    // 闪光高光(左上)
    ctx.beginPath();
    ctx.arc(this.x - r * 0.25, this.y - r * 0.3, r * 0.3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fill();

    // 金币数值文字(落地时或低速时)
    if (this._onGround || Math.abs(this.vy) < 50) {
      ctx.save();
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = '#FFD700';
      ctx.fillText(Math.floor(this.value), this.x, this.y - r - 3);
      ctx.restore();
    }
  },

  /** 将金币标记为失效,归还对象池并从游戏引擎移除。 */
  _deactivate: function () {
    if (!this.active) return; // 防护:绝不重复归还同一对象
    this.active = false;
    var g = window.game;
    if (g && typeof g.removeEntity === 'function') {
      g.removeEntity(this);
    }
    if (g && g.itemPool) {
      g.returnToPool(g.itemPool, this, 100);
    }
  },

};

// ==================== XPOrb(经验球) ====================

/**
 * C9: 敌人死亡时掉落的经验球。
 * 蓝色,比金币小,带磁铁拾取。
 * 落地 5 秒后自动拾取。
 */
var XPOrb = function (x, y, value, vx, vy) {
  this.x = x;
  this.y = y;
  this.value = value || 5;
  this.vx = vx || 0;
  this.vy = vy || 0;
  this.gravity = 400;
  this.active = true;

  this.category = 'item';
  this.hitRadius = 6;
  this.drawLayer = 4;
  this._isXPOrb = true;

  // 落地状态
  this._groundTimer = 0;
  this._onGround = false;
  this._bounces = 0;

  // 视觉动画
  this._pulsePhase = Math.random() * Math.PI * 2;
  this._sparkTimer = 0;
};

XPOrb.prototype = {

  update: function (dt) {
    if (!this.active) return;

    var game = window.game;
    if (!game) return;

    // 重力
    this.vy += this.gravity * dt;
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    // 水平空气摩擦
    this.vx *= Math.pow(0.9, dt * 60);

    // 地面碰撞反弹
    var canvasH = GAME_CONFIG.BALANCE.CANVAS_HEIGHT;
    if (this.y > canvasH - 30) {
      this.y = canvasH - 30;
      if (this._bounces < 2) {
        this.vy = -this.vy * 0.3;
        this.vx *= 0.5;
        this._bounces++;
      } else {
        this.vy = 0;
        this.vx = 0;
        this._onGround = true;
      }
    }

    // 落地计时器(用于自动拾取)
    if (this._onGround) {
      this._groundTimer += dt;
    }

    // 磁铁吸引玩家 + 5 秒后自动拾取
    var player = game.player;
    if (player && player.active) {
      var baseRange = 50;
      var statRange = (player.stats && player.stats.pickupRange) ? player.stats.pickupRange : 0;
      var magnetRange = baseRange + statRange;
      var dx = player.x - this.x;
      var dy = player.y - this.y;
      var dist = Math.sqrt(dx * dx + dy * dy);

      if (dist > 0 && (dist < magnetRange || this._groundTimer >= 5)) {
        var pullSpeed = (this._groundTimer >= 5) ? 600 : 400;
        var factor = Math.min(pullSpeed * dt / dist, 1);
        this.x += dx * factor;
        this.y += dy * factor;
      }
    }

    // 落地时的闪烁粒子
    this._sparkTimer += dt;
    if (this._sparkTimer >= 0.4 && window.ParticleSystem) {
      this._sparkTimer = 0;
      window.ParticleSystem.spawn(this.x + (Math.random() - 0.5) * 6, this.y - 3, {
        count: 1, speed: 15, life: 500,
        colors: ['#4488ff', '#66aaff', '#ffffff'],
        size: 1.5, gravity: -30
      });
    }

    // 屏幕外清理
    if (this.y > canvasH + 100) {
      this._deactivate();
    }
  },

  draw: function (ctx) {
    if (!this.active) return;

    // 脉冲动画
    var pulse = 1 + Math.sin(this._pulsePhase + performance.now() * 0.007) * 0.15;
    var r = 5 * pulse;

    // 外发光(蓝色)
    ctx.beginPath();
    ctx.arc(this.x, this.y, r + 3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(68,136,255,0.25)';
    ctx.fill();

    // 蓝色渐变主体(缓存渐变;translate+scale 重新定位/缩放)
    var grad = _gradientCache.orb;
    if (!grad) {
      grad = ctx.createRadialGradient(-GRAD_R * 0.2, -GRAD_R * 0.3, 0, 0, 0, GRAD_R);
      grad.addColorStop(0, '#cceeff');
      grad.addColorStop(0.3, '#66aaff');
      grad.addColorStop(0.7, '#3388ff');
      grad.addColorStop(1, '#1155cc');
      _gradientCache.orb = grad;
    }
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.scale(r / GRAD_R, r / GRAD_R);
    ctx.beginPath();
    ctx.arc(0, 0, GRAD_R, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();

    // 内部光泽
    ctx.beginPath();
    ctx.arc(this.x - r * 0.25, this.y - r * 0.3, r * 0.25, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.fill();

    // 落地或低速时显示经验数值
    if (this._onGround || Math.abs(this.vy) < 40) {
      ctx.save();
      ctx.font = 'bold 8px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = '#66aaff';
      ctx.fillText(Math.floor(this.value), this.x, this.y - r - 3);
      ctx.restore();
    }
  },

  _deactivate: function () {
    if (!this.active) return; // 防护:绝不重复归还同一对象
    this.active = false;
    var g = window.game;
    if (g && typeof g.removeEntity === 'function') {
      g.removeEntity(this);
    }
    if (g && g.itemPool) {
      g.returnToPool(g.itemPool, this, 100);
    }
  },

};

// ==================== ActiveItemManager(一次性道具管理器) ====================

/**
 * 管理玩家携带的一次性道具(3 槽库存)。
 * 每槽独立冷却;使用后按 effect 分发到 BuffManager.applyBuff 或
 * 专用即时/持续效果分支。一次性道具:使用后槽位清空。
 *
 * 挂载为 window.ActiveItemManager,数据来源 GAME_CONFIG.ACTIVE_ITEMS(config.js)。
 * T1.3 的 HUD/快捷键读取本实例。
 */
var ActiveItemManager = function () {
  /** 3 槽库存;每槽为配置对象引用或 null */
  this.slots = [null, null, null];
  /** 每槽冷却截止时间(performance.now() 毫秒),0 = 无冷却 */
  this._cooldownUntil = [0, 0, 0];
};

ActiveItemManager.prototype = {

  /**
   * 将道具放入第一个空槽(拾取/购买)。
   * @param {string} itemId - GAME_CONFIG.ACTIVE_ITEMS 中的 id
   * @returns {boolean} 成功放入返回 true
   */
  equip(itemId) {
    var cfg = this._getConfig(itemId);
    if (!cfg) return false;
    var idx = this._findEmptySlot();
    if (idx < 0) return false;
    this.slots[idx] = cfg;
    this._cooldownUntil[idx] = 0;
    return true;
  },

  /**
   * 使用指定槽位的一次性道具。
   * 空槽或冷却中返回 false;成功后清空槽位并进入冷却。
   * @param {number} slotIndex - 0/1/2
   * @returns {boolean}
   */
  use(slotIndex) {
    var cfg = this.slots[slotIndex];
    if (!cfg) return false;
    if (this.isOnCooldown(slotIndex)) return false;

    var game = window.game;
    var player = game && game.player;
    if (!player || !player.active) return false;

    this._dispatch(cfg, player);
    this.slots[slotIndex] = null; // 一次性:使用后消耗
    this._cooldownUntil[slotIndex] = performance.now() + (cfg.cooldownMs || 20000);
    return true;
  },

  /** 查询某槽位是否在冷却中。 */
  isOnCooldown(slotIndex) {
    if (slotIndex < 0 || slotIndex >= this.slots.length) return false;
    return performance.now() < this._cooldownUntil[slotIndex];
  },

  // ---------- 内部 ----------

  _getConfig(itemId) {
    var list = (window.GAME_CONFIG && GAME_CONFIG.ACTIVE_ITEMS) || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === itemId) return list[i];
    }
    return null;
  },

  _findEmptySlot() {
    for (var i = 0; i < this.slots.length; i++) {
      if (!this.slots[i]) return i;
    }
    return -1;
  },

  /**
   * effect 分发核心。GAME_CONFIG.ACTIVE_ITEMS 的每个合法 effect
   * 均有对应 case;同 effect 的不同道具经 id 区分(如 ai_blink/ai_xp_burst)。
   */
  _dispatch(cfg, player) {
    var bm = player.buffManager;
    var val = (typeof cfg.value === 'number') ? cfg.value : 1;
    var dur = (typeof cfg.duration === 'number') ? cfg.duration : 5000;

    switch (cfg.effect) {
      // ---- 生存系 ----
      case 'heal':
        if (player.heal) player.heal(val);
        break;

      case 'cleanse':
        this._applyCleanse(bm);
        break;

      case 'shield':
        if (bm) bm.applyBuff('shield', { amount: val, duration: dur });
        // 直接叠加真实护盾,确保 takeDamage 立即生效
        if (typeof player.shield === 'number') player.shield += val;
        break;

      case 'invincible':
        if (cfg.id === 'ai_blink') {
          this._applyBlink(player, dur);
          break;
        }
        if (bm) bm.applyBuff('invincible', { duration: dur });
        if (typeof player.invincibleTimer === 'number') {
          player.invincibleTimer = Math.max(player.invincibleTimer, dur);
        }
        break;

      // ---- 火力系 ----
      case 'damageUp':
        if (cfg.id === 'ai_pierce_boost') {
          this._applyPierceBoost(bm, val, dur);
          break;
        }
        if (bm) bm.applyBuff('damageUp', { multiplier: val, duration: dur });
        break;

      case 'fireRateUp':
        if (cfg.id === 'ai_multi_shot') {
          this._applyMultiShot(bm, dur);
          break;
        }
        if (bm) bm.applyBuff('fireRateUp', { multiplier: val, duration: dur });
        break;

      // ---- 机动/收集系 ----
      case 'speedUp':
        if (bm) bm.applyBuff('speedUp', { multiplier: val, duration: dur });
        break;

      case 'magnet':
        if (bm) bm.applyBuff('magnet', { range: val, duration: dur });
        break;

      // ---- 成长系 ----
      case 'xpBoost':
        if (cfg.id === 'ai_xp_burst') {
          this._applyXpBurst(val);
          break;
        }
        if (bm) bm.applyBuff('xpBoost', { multiplier: val, duration: dur });
        break;

      case 'scoreBoost':
        if (bm) bm.applyBuff('scoreBoost', { multiplier: val, duration: dur });
        break;

      case 'critBoost':
        if (cfg.id === 'ai_fusion_core') {
          this._applyFusionCore(player, bm, dur);
          break;
        }
        if (bm) bm.applyBuff('critBoost', { value: val, duration: dur });
        break;

      case 'slowField':
        if (bm) bm.applyBuff('slowField', { multiplier: val, duration: dur });
        break;

      case 'revive':
        // 复活: 恢复至最大生命的一半
        if (typeof player.maxHp === 'number') {
          player.hp = Math.max(player.hp || 0, Math.floor(player.maxHp * 0.5));
        }
        break;

      // ---- 战术系 ----
      case 'smartBomb':
        this._applySmartBomb();
        break;

      case 'timeSlow':
        this._applyTimeSlow(dur);
        break;

      case 'summon':
        this._applySummon(player, dur);
        break;

      default:
        break;
    }
  },

  /** 净化: 逐个移除已知减益 buff,保留正向增益。 */
  _applyCleanse(bm) {
    if (!bm || typeof bm.removeBuff !== 'function') return;
    var debuffs = [
      'poison', 'speedDown', 'damageDown', 'blind', 'curse',
      'reverseControl', 'confusion', 'shrink', 'silence',
      'vulnerability', 'gravityTrap', 'explode',
    ];
    for (var i = 0; i < debuffs.length; i++) {
      if (bm.hasBuff(debuffs[i])) bm.removeBuff(debuffs[i]);
    }
  },

  /** 紧急闪现: 朝远离敌群的方向位移,并给予短暂无敌。 */
  _applyBlink(player, dur) {
    var game = window.game;
    var dx = 0, dy = -200, n = 0, sx = 0, sy = 0;
    if (game && game.enemies && game.enemies.length > 0) {
      for (var i = 0; i < game.enemies.length; i++) {
        var e = game.enemies[i];
        if (e && e.active) { sx += e.x; sy += e.y; n++; }
      }
      if (n > 0) {
        var px = player.x - sx / n, py = player.y - sy / n;
        var len = Math.sqrt(px * px + py * py) || 1;
        dx = (px / len) * 200;
        dy = (py / len) * 200;
      }
    }
    var w = game ? game.width : 600, h = game ? game.height : 900;
    player.x = Math.max(20, Math.min(w - 20, player.x + dx));
    player.y = Math.max(20, Math.min(h - 20, player.y + dy));
    if (typeof player.invincibleTimer === 'number') {
      player.invincibleTimer = Math.max(player.invincibleTimer, dur || 1000);
    }
    if (window.ParticleSystem) {
      window.ParticleSystem.screenFlash('rgba(150,220,255,0.25)', 150);
    }
  },

  /** 多重射击: 记录弹数加成 buff,并以射速提升作为输出代理。 */
  _applyMultiShot(bm, dur) {
    if (!bm) return;
    bm.applyBuff('multiShot', { value: 2, duration: dur });
    bm.applyBuff('fireRateUp', { multiplier: 1.4, duration: dur });
  },

  /** 穿透增强: 记录穿透加成 buff,并以伤害提升作为威力代理。 */
  _applyPierceBoost(bm, pierce, dur) {
    if (!bm) return;
    bm.applyBuff('pierceBoost', { value: pierce, duration: dur });
    bm.applyBuff('damageUp', { multiplier: 1.3, duration: dur });
  },

  /** 经验爆发: 立即获得大量经验。 */
  _applyXpBurst(amount) {
    if (window.skillManager && typeof window.skillManager.addXp === 'function') {
      window.skillManager.addXp(Math.round(amount));
    }
  },

  /** 融合核心: 全面强化(暴击/火力/射速/短暂无敌)。 */
  _applyFusionCore(player, bm, dur) {
    if (bm) {
      bm.applyBuff('critBoost', { value: 0.5, duration: dur });
      bm.applyBuff('damageUp', { multiplier: 2.0, duration: dur });
      bm.applyBuff('fireRateUp', { multiplier: 1.8, duration: dur });
    }
    if (typeof player.invincibleTimer === 'number') {
      player.invincibleTimer = Math.max(player.invincibleTimer, 1500);
    }
  },

  /** 全屏炸弹: 清屏敌弹 + 对全部敌人造成百分比伤害。 */
  _applySmartBomb() {
    var game = window.game;
    if (!game) return;

    // 清屏敌弹
    if (game.enemyBullets) {
      var bullets = game.enemyBullets.slice();
      for (var i = 0; i < bullets.length; i++) {
        var b = bullets[i];
        if (!b) continue;
        if (typeof b._deactivate === 'function') b._deactivate();
        else b.active = false;
      }
    }

    // 全屏伤害
    if (game.enemies) {
      var enemies = game.enemies.slice();
      for (var j = 0; j < enemies.length; j++) {
        var e = enemies[j];
        if (!e || !e.active) continue;
        if (typeof e.takeDamage !== 'function') continue;
        var dmg = Math.floor((e.maxHp || 300) * 0.3) + 100;
        e.takeDamage(dmg);
      }
    }

    if (window.ParticleSystem) {
      window.ParticleSystem.screenFlash('rgba(255,120,60,0.35)', 250);
    }
  },

  /** 时间减速: 临时降低全局 timeScale,到期恢复原值。 */
  _applyTimeSlow(dur) {
    var game = window.game;
    if (!game) return;
    var factor = 0.4;
    var prev = game.timeScale;
    game.timeScale = factor;
    setTimeout(function () {
      // 仅在仍为我们设定的减速值时恢复,避免覆盖更新的效果
      if (window.game && window.game.timeScale === factor) {
        window.game.timeScale = prev;
      }
    }, dur || 5000);
    if (window.ParticleSystem) {
      window.ParticleSystem.screenFlash('rgba(180,200,255,0.2)', 200);
    }
  },

  /** 召唤援护: 生成一驾跟随玩家的无人机僚机,持续 dur 毫秒。 */
  _applySummon(player, dur) {
    var game = window.game;
    if (!game || typeof game.addEntity !== 'function') return;
    game.addEntity(new _WingmanDrone(player, dur || 8000));
  },

};

/**
 * 临时僚机: 环绕玩家飞行,自动向最近敌人开火,
 * 达到寿命后自毁。由 ActiveItemManager._applySummon 生成。
 */
var _WingmanDrone = function (player, durationMs) {
  this.player = player;
  this.age = 0;
  this.lifetime = durationMs / 1000;
  this.angle = Math.random() * Math.PI * 2;
  this.fireTimer = 0;
  this.x = player.x;
  this.y = player.y;
  this.active = true;
  this.category = 'playerBullet';
  this.drawLayer = 4;
  this.hitRadius = 0;
};

_WingmanDrone.prototype = {

  update(dt) {
    this.age += dt;
    if (!this.player || !this.player.active || this.age >= this.lifetime) {
      this.active = false;
      var g = window.game;
      if (g && typeof g.removeEntity === 'function') g.removeEntity(this);
      return;
    }
    this.angle += dt * 2.4;
    this.x = this.player.x + Math.cos(this.angle) * 44;
    this.y = this.player.y + Math.sin(this.angle) * 44 - 12;

    // 自动向最近敌人开火
    this.fireTimer -= dt;
    if (this.fireTimer <= 0 && window.Bullet && window.game) {
      this.fireTimer = 0.18;
      var target = this._findTarget();
      var spd = 520;
      var vx = 0, vy = -spd;
      if (target) {
        var dx = target.x - this.x, dy = target.y - this.y;
        var len = Math.sqrt(dx * dx + dy * dy) || 1;
        vx = (dx / len) * spd;
        vy = (dy / len) * spd;
      }
      var b = new window.Bullet({
        x: this.x, y: this.y, vx: vx, vy: vy,
        damage: 6, speed: spd, size: 3, color: '#88ccff',
        trailColor: '#aaddff', category: 'playerBullet', lifetime: 1.2,
      });
      window.game.addEntity(b);
    }
  },

  _findTarget() {
    var g = window.game;
    var best = null, bestD = Infinity;
    for (var i = 0; i < g.enemies.length; i++) {
      var e = g.enemies[i];
      if (!e || !e.active) continue;
      var dx = e.x - this.x, dy = e.y - this.y;
      var d = dx * dx + dy * dy;
      if (d < bestD) { bestD = d; best = e; }
    }
    return best;
  },

  draw(ctx) {
    var s = 7;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.angle * 0.5);
    ctx.beginPath();
    ctx.arc(0, 0, s, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(100,190,255,0.85)';
    ctx.fill();
    ctx.strokeStyle = '#66ccff';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -s - 3);
    ctx.lineTo(3, 0);
    ctx.lineTo(-3, 0);
    ctx.closePath();
    ctx.fillStyle = '#ddeeff';
    ctx.fill();
    ctx.restore();
  },

};

// ==================== 导出到全局 ====================

// ==================== 对象池支持的创建 ====================
// 复用 game.itemPool 中的对象。回收对象通过 `.call()` 重新执行
// 构造函数来完全重新初始化(Item/GoldCoin/XPOrb 均为普通函数
// 构造函数,每个字段都会重置)。跨类型标志被清除,
// 以免被回收的金币作为普通 Item 复用时仍保持金币行为。
function _getItemFromPool(reinit, fresh) {
  var g = window.game;
  if (g && typeof g.getFromPool === 'function' && g.itemPool) {
    return g.getFromPool(g.itemPool, function(obj) {
      if (obj) { reinit(obj); return obj; }
      return fresh();
    });
  }
  return fresh();
}

window.createItem = function(x, y, cfg) {
  return _getItemFromPool(
    function(obj) {
      delete obj._isGoldCoin;
      delete obj._isXPOrb;
      Item.call(obj, x, y, cfg);
    },
    function() { return new Item(x, y, cfg); }
  );
};

window.createGoldCoin = function(x, y, value, vx, vy) {
  return _getItemFromPool(
    function(obj) {
      delete obj._isXPOrb;
      GoldCoin.call(obj, x, y, value, vx, vy);
    },
    function() { return new GoldCoin(x, y, value, vx, vy); }
  );
};

window.createXPOrb = function(x, y, value, vx, vy) {
  return _getItemFromPool(
    function(obj) {
      delete obj._isGoldCoin;
      XPOrb.call(obj, x, y, value, vx, vy);
    },
    function() { return new XPOrb(x, y, value, vx, vy); }
  );
};

window.BuffManager = BuffManager;
window.ActiveItemManager = ActiveItemManager;
window.Item = Item;
window.ItemSpawner = ItemSpawner;
window.GoldCoin = GoldCoin;
window.XPOrb = XPOrb;
