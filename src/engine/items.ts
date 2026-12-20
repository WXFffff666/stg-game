/**
 * 掉落物、增益、主动道具与僚机。
 *
 * TS 化说明（v3.1.22）：原先在 src/legacy/items.js（1110 行）。
 *
 * 迁移方式：**程序化转换，不手写**（见 tools/migrate-items.mjs）。
 * 含 6 个函数构造器（BuffManager / Item / ItemSpawner / ActiveItemManager /
 * _WingmanDrone）+ 4 个图形绘制函数 + 对象池。手写重排会改动手感与观感，
 * 脚本只做类型声明与导出，**方法体未改**。
 *
 * ⚠️ 这些是**函数构造器**（`var X = function() { this.y = ... }`），
 * 用 `X.prototype = { ... }` 挂方法，不是 class。TS 对它们要求可构造签名，
 * 所以统一标 `const X: any = function (this: any, ...)`。
 * 不改写成 class 是刻意的 —— 那会改变原型链结构，而外部按属性访问它们。
 *
 * 运行时依赖收敛到 __deps()（game / ParticleSystem / skillManager /
 * __layerBinding / GAME_CONFIG / createItem），便于换心阶段统一替换。
 */

/**
 * 运行时依赖的单一取用点。
 *
 * 收敛而非内联的理由：这些是 legacy 注入的全局（window.*），TS 的 Window
 * 类型里没有它们。包一层既满足类型检查，也把"全局耦合"集中到一个可搜索、
 * 可替换的点。
 */
function __deps(): {
  game: any;
  particles: any;
  skillManager: any;
  layerBinding: any;
  createItem: any;
  config: any;
} {
  const w = window as unknown as Record<string, any>;
  return {
    game: w.game,
    particles: w.ParticleSystem,
    skillManager: w.skillManager,
    layerBinding: w.__layerBinding,
    createItem: w.createItem,
    config: w.GAME_CONFIG,
  };
}

function _drawCross(ctx: any, x: any, y: any, size: any, color: any, isDebuff: any) {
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

function _drawStar(ctx: any, x: any, y: any, size: any, color: any, isDebuff: any) {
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

function _drawDiamond(ctx: any, x: any, y: any, size: any, color: any, isDebuff: any) {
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

function _drawCircle(ctx: any, x: any, y: any, size: any, color: any, isDebuff: any) {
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

const _SHAPE_DRAWERS: Record<string, any> = {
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
export const BuffManager: any = function (this: any, player: any) {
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
  applyBuff: function (type: any, config: any) {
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
  removeBuff: function (type: any) {
    if (!this.activeBuffs.has(type)) return;
    this.activeBuffs.delete(type);
    this._onBuffRemoved(type);
  },

  /** 移除所有活跃增益(如死亡/场景切换时)。 */
  clearAll: function () {
    var self = this;
    this.activeBuffs.forEach(function (_: any, type: any) {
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
  update: function (dt: any) {
    if (this.activeBuffs.size === 0) return;

    var expired: any[] = [];
    var self = this;

    this.activeBuffs.forEach(function (buff: any, type: any) {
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
  hasBuff: function (type: any) {
    return this.activeBuffs.has(type);
  },

  /**
   * 获取剩余时间(秒),若无则为 0。
   * @param {string} type
   * @returns {number}
   */
  getRemaining: function (type: any) {
    var buff = this.activeBuffs.get(type);
    return buff ? buff.remaining : 0;
  },

  /**
   * 获取某个增益的配置对象,若无则为 null。
   * @param {string} type
   * @returns {object|null}
   */
  getBuffConfig: function (type: any) {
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
  getModifier: function (stat: any) {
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
  absorbDamage: function (amount: any) {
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

  _multiplyBuffs: function (types: any) {
    var result = 1;
    for (var i = 0; i < types.length; i++) {
      var buff = this.activeBuffs.get(types[i]);
      if (buff) {
        result *= (buff.config.multiplier != null ? buff.config.multiplier : 1);
      }
    }
    return result;
  },

  _sumBuffs: function (types: any) {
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
  _onBuffApplied: function (type: any, config: any) {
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
  _onBuffRemoved: function (type: any) {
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
 *   config        — 指向 (__deps().config).ITEMS 条目的引用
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
export const Item: any = function (this: any, x: any, y: any, config: any) {
  this.x = x;
  this.y = y;
  this.config = config;

  this.lifetime = 10000; // ms(掉落系统移除后内联的固定存活时间)
  this.active = true;

  this.category = 'item';
  this.hitRadius = (config && config.size) ? config.size : 12;
  this.drawLayer = (__deps().layerBinding)      ? (__deps().layerBinding).layerFor(this, 'Item')      : 1;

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
  update: function (dt: any) {
    if (!this.active) return;

    var game = (__deps().game);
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
      var pHitRadius = player.hitRadius || (__deps().config).BALANCE.PLAYER_HITBOX_RADIUS;
      var collisionDist = this.hitRadius + pHitRadius;

      if (pDist < collisionDist) {
        this.collected = true;
        this._applyEffect(player);
        this._deactivate();
        return;
      }
    }

    // 屏幕外过期(远离画布底部)
    var h = (__deps().config).BALANCE.CANVAS_HEIGHT;
    if (this.y > h + 60 || this.lifetime <= 0) {
      this._deactivate();
    }
  },

  /**
   * 在画布上绘制物品。
   * @param {CanvasRenderingContext2D} ctx
   */
  draw: function (ctx: any) {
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
  _applyEffect: function (player: any) {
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
        if ((__deps().skillManager) && typeof (__deps().skillManager).addCatalyst === 'function') {
          (__deps().skillManager).addCatalyst(effect, 1);
        }
        break;

      default:
        break;
    }

    // 若粒子系统存在则生成拾取粒子
    if ((__deps().game) && typeof (__deps().game).addEntity === 'function') {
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
    var g = (__deps().game);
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
 * 根据 (__deps().config).ITEMS 的权重表处理随机物品生成。
 * 敌人死亡时由敌人系统使用。
 */
export const ItemSpawner: any = function (this: any) {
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
  spawnAt: function (x: any, y: any) {
    var itemCfg = this._randomItem();
    if (!itemCfg) return null;

    // 限制在画布边界内
    var margin = 30;
    var cx = Math.max(margin, Math.min((__deps().config).BALANCE.CANVAS_WIDTH - margin, x));
    var cy = Math.max(margin, Math.min((__deps().config).BALANCE.CANVAS_HEIGHT - margin, y));

    var item = (__deps().createItem)(cx, cy, itemCfg);

    if ((__deps().game) && typeof (__deps().game).addEntity === 'function') {
      (__deps().game).addEntity(item);
    }

    return item;
  },

  /**
   * 按 id 获取指定物品配置(用于脚本化掉落,如 Boss)。
   * @param {string} id
   * @returns {object|null}
   */
  getConfigById: function (id: any) {
    var items = (__deps().config).ITEMS;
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
  spawnById: function (id: any, x: any, y: any) {
    var cfg = this.getConfigById(id);
    if (!cfg) return null;
    var item = (__deps().createItem)(x, y, cfg);
    if ((__deps().game) && typeof (__deps().game).addEntity === 'function') {
      (__deps().game).addEntity(item);
    }
    return item;
  },

  // ---------- 内部方法 ----------

  /**
   * 依据 (__deps().config).ITEMS 构建加权随机挑选表。
   */
  _buildWeightTable: function () {
    this._cumWeights = [];
    this._itemCfgs = [];
    var items = (__deps().config).ITEMS;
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

// ==================== ActiveItemManager(一次性道具管理器) ====================

/**
 * 管理玩家携带的一次性道具(3 槽库存)。
 * 每槽独立冷却;使用后按 effect 分发到 BuffManager.applyBuff 或
 * 专用即时/持续效果分支。一次性道具:使用后槽位清空。
 *
 * 挂载为 ActiveItemManager,数据来源 (__deps().config).ACTIVE_ITEMS(config.js)。
 * T1.3 的 HUD/快捷键读取本实例。
 */
export const ActiveItemManager: any = function (this: any) {
  /** 3 槽库存;每槽为配置对象引用或 null */
  this.slots = [null, null, null];
  /** 每槽冷却截止时间(performance.now() 毫秒),0 = 无冷却 */
  this._cooldownUntil = [0, 0, 0];
};

ActiveItemManager.prototype = {

  /**
   * 将道具放入第一个空槽(拾取/购买)。
   * @param {string} itemId - (__deps().config).ACTIVE_ITEMS 中的 id
   * @returns {boolean} 成功放入返回 true
   */
  equip(itemId: any) {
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
  use(slotIndex: any) {
    var cfg = this.slots[slotIndex];
    if (!cfg) return false;
    if (this.isOnCooldown(slotIndex)) return false;

    var game = (__deps().game);
    var player = game && game.player;
    if (!player || !player.active) return false;

    this._dispatch(cfg, player);
    this.slots[slotIndex] = null; // 一次性:使用后消耗
    this._cooldownUntil[slotIndex] = performance.now() + (cfg.cooldownMs || 20000);
    var w = window as unknown as Record<string, any>;
    // v5.2 主动道具释放手感反馈：分级音效 + 战机粒子环 + 头顶浮字 + 高威道具短顿帧
    var isTactical = cfg.effect === 'smartBomb' || cfg.effect === 'timeSlow' || cfg.effect === 'invincible' || cfg.effect === 'revive';
    if (w.audio) {
      if (isTactical && typeof w.audio.playPhaseShift === 'function') w.audio.playPhaseShift();
      else if (typeof w.audio.playPickup === 'function') w.audio.playPickup();
    }
    if ((cfg.effect === 'smartBomb' || cfg.effect === 'timeSlow') && game && typeof game.triggerHitstop === 'function') {
      game.triggerHitstop(36, 0.16);
    }
    var fxColor = isTactical ? '#ffdd55' : '#66eeff';
    if (w.ParticleSystem && typeof w.ParticleSystem.spawn === 'function') {
      w.ParticleSystem.spawn(player.x, player.y, {
        count: isTactical ? 16 : 10,
        speed: isTactical ? 160 : 110,
        life: 320,
        colors: [fxColor, '#ffffff'],
        size: 3.0,
      });
    }
    if (w.FloatingText && typeof w.FloatingText.spawn === 'function') {
      w.FloatingText.spawn(player.x, player.y - 34, (cfg.icon || '⚡') + ' ' + (cfg.name || '道具激活'), {
        color: fxColor,
        fontSize: 15,
        vy: -55,
        life: 900,
      });
    }
    if (w.ui && typeof w.ui.showToast === 'function') {
      w.ui.showToast((cfg.icon || '⚡') + ' 已使用: ' + (cfg.name || cfg.id), 1600, '#66eeff');
    }
    return true;
  },

  /** 查询某槽位是否在冷却中。 */
  isOnCooldown(slotIndex: any) {
    if (slotIndex < 0 || slotIndex >= this.slots.length) return false;
    return performance.now() < this._cooldownUntil[slotIndex];
  },

  // ---------- 内部 ----------

  _getConfig(itemId: any) {
    var list = ((__deps().config) && (__deps().config).ACTIVE_ITEMS) || [];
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
   * effect 分发核心。(__deps().config).ACTIVE_ITEMS 的每个合法 effect
   * 均有对应 case;同 effect 的不同道具经 id 区分(如 ai_blink/ai_xp_burst)。
   */
  _dispatch(cfg: any, player: any) {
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
  _applyCleanse(bm: any) {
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
  _applyBlink(player: any, dur: any) {
    var game = (__deps().game);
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
    if ((__deps().particles)) {
      (__deps().particles).screenFlash('rgba(150,220,255,0.25)', 150);
    }
  },

  /** 多重射击: 记录弹数加成 buff,并以射速提升作为输出代理。 */
  _applyMultiShot(bm: any, dur: any) {
    if (!bm) return;
    bm.applyBuff('multiShot', { value: 2, duration: dur });
    bm.applyBuff('fireRateUp', { multiplier: 1.4, duration: dur });
  },

  /** 穿透增强: 记录穿透加成 buff,并以伤害提升作为威力代理。 */
  _applyPierceBoost(bm: any, pierce: any, dur: any) {
    if (!bm) return;
    bm.applyBuff('pierceBoost', { value: pierce, duration: dur });
    bm.applyBuff('damageUp', { multiplier: 1.3, duration: dur });
  },

  /** 经验爆发: 立即获得大量经验。 */
  _applyXpBurst(amount: any) {
    if ((__deps().skillManager) && typeof (__deps().skillManager).addXp === 'function') {
      (__deps().skillManager).addXp(Math.round(amount));
    }
  },

  /** 融合核心: 全面强化(暴击/火力/射速/短暂无敌)。 */
  _applyFusionCore(player: any, bm: any, dur: any) {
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
    var game = (__deps().game);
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

    // 全屏伤害（v3.4 修复：击杀正确触发击杀结算与掉落）
    var wBomb = window as unknown as Record<string, any>;
    if (game.enemies) {
      var enemies = game.enemies.slice();
      for (var j = 0; j < enemies.length; j++) {
        var e = enemies[j];
        if (!e || !e.active) continue;
        if (typeof e.takeDamage !== 'function') continue;
        var dmg = Math.floor((e.maxHp || 300) * 0.3) + 100;
        var alive = e.takeDamage(dmg);
        if (alive === false && typeof wBomb.handleEnemyKilled === 'function') {
          wBomb.handleEnemyKilled(e, false, dmg);
        }
      }
    }

    if ((__deps().particles)) {
      (__deps().particles).screenFlash('rgba(255,120,60,0.35)', 250);
    }
  },

  /** 时间减速: 临时降低全局 timeScale,到期恢复原值。 */
  _applyTimeSlow(dur: any) {
    var game = (__deps().game);
    if (!game) return;
    var factor = 0.4;
    var prev = game.timeScale;
    game.timeScale = factor;
    setTimeout(function () {
      // 仅在仍为我们设定的减速值时恢复,避免覆盖更新的效果
      if ((__deps().game) && (__deps().game).timeScale === factor) {
        (__deps().game).timeScale = prev;
      }
    }, dur || 5000);
    if ((__deps().particles)) {
      (__deps().particles).screenFlash('rgba(180,200,255,0.2)', 200);
    }
  },

  /** 召唤援护: 生成一驾跟随玩家的无人机僚机,持续 dur 毫秒。 */
  _applySummon(player: any, dur: any) {
    var game = (__deps().game);
    if (!game || typeof game.addEntity !== 'function') return;
    game.addEntity(new _WingmanDrone(player, dur || 8000));
  },

};

/**
 * 临时僚机: 环绕玩家飞行,自动向最近敌人开火,
 * 达到寿命后自毁。由 ActiveItemManager._applySummon 生成。
 */
export const _WingmanDrone: any = function (this: any, player: any, durationMs: any) {
  this.player = player;
  this.age = 0;
  this.lifetime = durationMs / 1000;
  this.angle = Math.random() * Math.PI * 2;
  this.fireTimer = 0;
  this.x = player.x;
  this.y = player.y;
  this.active = true;
  this.category = 'playerBullet';
  this.drawLayer = (__deps().layerBinding)      ? (__deps().layerBinding).layerFor(this, '_WingmanDrone')      : 4;
  this.hitRadius = 0;
};

_WingmanDrone.prototype = {

  update(dt: any) {
    this.age += dt;
    if (!this.player || !this.player.active || this.age >= this.lifetime) {
      this.active = false;
      var g = (__deps().game);
      if (g && typeof g.removeEntity === 'function') g.removeEntity(this);
      return;
    }
    this.angle += dt * 2.4;
    this.x = this.player.x + Math.cos(this.angle) * 44;
    this.y = this.player.y + Math.sin(this.angle) * 44 - 12;

    // 自动向最近敌人开火
    this.fireTimer -= dt;
    if (this.fireTimer <= 0 && ((window as any).Bullet) && (__deps().game)) {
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
      var b = new ((window as any).Bullet)({
        x: this.x, y: this.y, vx: vx, vy: vy,
        damage: 6, speed: spd, size: 3, color: '#88ccff',
        trailColor: '#aaddff', category: 'playerBullet', lifetime: 1.2,
      });
      (__deps().game).addEntity(b);
    }
  },

  _findTarget() {
    var g = (__deps().game);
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

  draw(ctx: any) {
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
// 构造函数来完全重新初始化(Item 为普通函数构造函数,每个字段
// 都会重置)。
function _getItemFromPool(reinit: any, fresh: any) {
  var g = (__deps().game);
  if (g && typeof g.getFromPool === 'function' && g.itemPool) {
    return g.getFromPool(g.itemPool, function(obj: any) {
      if (obj) { reinit(obj); return obj; }
      return fresh();
    });
  }
  return fresh();
}

export function createItem(x: any, y: any, cfg: any) {
  return _getItemFromPool(
    function(obj: any) {
      Item.call(obj, x, y, cfg);
    },
    function() { return new Item(x, y, cfg); }
  );
};

/** 池化工厂：供外部按需直接调用（legacy 走 window.createItem）。 */
export { _getItemFromPool };
