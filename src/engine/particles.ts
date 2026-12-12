/**
 * 粒子与特效系统。
 *
 * TS 化说明（v3.1.16）：原先在 src/legacy/particles.js（1718 行）。
 *
 * 迁移方式：**程序化转换，不手写**（见 tools/migrate-particles.mjs）。
 * 36 个特效方法、大量视觉参数；手写重排等于重新实现一遍所有观感，
 * 任何一处抄错都很难定位。脚本只做类型声明与导出，**方法体未改**。
 *
 * ⚠️ 本文件**保留**对 game 的运行时依赖（约 30 处，经 __game() 取）。
 *
 * 这不是偷懒，是刻意的边界：这些调用（addShake / addEntity / returnToPool /
 * removeEntity / particlePool）正是"深耦合"的部分。现在给它们抽接口会改动
 * 30 处调用的语义，而真正的解法是 docs/ARCHITECTURE-v4.md §9 的换心阶段 ——
 * 让 Registry 成为权威、由它提供这些能力。在那之前保持原样，
 * 由 verify-particles 锁住"行为不变"。
 *
 * 设计约束（不得改变）：
 *   - 粒子全部走对象池（_pooledParticle），寿命耗尽必须归还
 *   - 伤害数字有独立的字形位图缓存与合并扫描
 *   - 屏幕闪光用单个复用 overlay，不每次新建 DOM
 */

/**
 * 取 game 实例。
 *
 * 为什么包一层而不是直接 (__game())：TS 的 Window 类型里没有 game，
 * 直接访问会报错。包一层既满足类型检查，也把"全局耦合"集中到一个可搜索的点 ——
 * 将来换心时只要改这里（以及 Registry 提供的等价能力）。
 */
function __game(): any {
  return (window as unknown as { game: any }).game;
}

export class Particle {
  // ---- 基础状态（类型收窄；运行时语义与 legacy 一致）----
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  life = 0;
  maxLife = 0;
  size = 0;
  color = '#ffffff';
  alpha = 1;
  gravity = 0;
  rotation = 0;
  rotationSpeed = 0;
  active = false;
  category = 'particle';
  _pooledParticle = true;
  drawLayer = 6;
  hitRadius = 0;
  isSquare = false;
  // 增强效果用的扩展属性
  _customDraw: ((ctx: CanvasRenderingContext2D) => void) | null = null;
  _customUpdate: ((dt: number) => void) | null = null;
  _data: any = null;
  _tailWidth = 0;
  _angle = 0;
  _seed = 0;

  constructor() {
    this.x = 0;
    this.y = 0;
    this.vx = 0;
    this.vy = 0;
    this.life = 0;
    this.maxLife = 0;
    this.size = 0;
    this.color = '#ffffff';
    this.alpha = 1;
    this.gravity = 0;
    this.rotation = 0;
    this.rotationSpeed = 0;
    this.active = false;
    this.category = 'particle';
    this._pooledParticle = true;
    this.drawLayer = 6;
    this.hitRadius = 0;
    this.isSquare = false;
    // 增强效果用的扩展属性
    this._customDraw = null;    // 覆盖绘制函数
    this._customUpdate = null;  // 覆盖更新函数
    this._data = null;          // 任意附加数据
    this._tailWidth = 0;        // 用于 trailImproved
    this._angle = 0;            // 记录的运动角度
    this._seed = 0;             // 每粒子随机种子,用于变化
  }

  /**
   * (重新)从对象池或创建时初始化粒子。
   * @param {number} x
   * @param {number} y
   * @param {object} config - { speed, life, size, colors|color, gravity?, angle?, drawLayer?, isSquare?, rotationSpeed? }
   */
  init(x: number, y: number, config: any): void {
    this.x = x;
    this.y = y;

    // 由速度 + 随机角度得出速度矢量
    var angle = config.angle !== undefined ? config.angle : Math.random() * Math.PI * 2;
    var speed = (config.speed || 0) * (0.5 + Math.random() * 0.5);
    this.vx = Math.cos(angle) * speed;
    this.vy = Math.sin(angle) * speed;
    this._angle = angle;

    // 带随机波动的寿命,使粒子不会同步淡出
    var baseLife = config.life || 500;
    this.life = baseLife * (0.5 + Math.random() * 0.5);
    this.maxLife = this.life;

    // 带随机波动的大小
    this.size = (config.size || 2) * (0.5 + Math.random() * 0.5);

    // 颜色: 单个字符串或从数组随机选取
    if (config.color) {
      this.color = config.color;
    } else if (config.colors && config.colors.length) {
      this.color = config.colors[Math.floor(Math.random() * config.colors.length)];
    } else {
      this.color = '#ffffff';
    }

    this.alpha = 1;
    this.gravity = config.gravity || 0;
    this.rotation = Math.random() * Math.PI * 2;
    this.rotationSpeed = (Math.random() - 0.5) * (config.rotationSpeed || 10);
    this.active = true;
    this.drawLayer = config.drawLayer !== undefined ? config.drawLayer : 6;
    this.hitRadius = 0;
    // 小粒子有 30% 几率渲染为方形,以增加视觉变化
    this.isSquare = config.isSquare !== undefined
      ? config.isSquare
      : (Math.random() < 0.3 && this.size < 3);
    // 重置扩展属性
    this._customDraw = null;
    this._customUpdate = null;
    this._data = config.data || null;
    this._tailWidth = config.tailWidth || 0;
    this._seed = Math.random();
  }

  update(dt: number): void {
    if (this._customUpdate) {
      this._customUpdate.call(this, dt);
      return;
    }

    // 施加重力
    this.vy += this.gravity * dt;

    // 移动
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    // 淡出
    this.life -= dt * 1000;
    this.alpha = this.maxLife > 0 ? Math.max(0, this.life / this.maxLife) : 0;

    // 旋转
    this.rotation += this.rotationSpeed * dt;

    // 寿命耗尽时失活并归还对象池
    if (this.life <= 0) {
      this.active = false;
      var g = (__game());
      g.returnToPool(g.particlePool, this, ((window as any).GAME_CONFIG).BALANCE.MAX_PARTICLES);
      g.removeEntity(this);
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    if (!this.active) return;

    if (this._customDraw) {
      this._customDraw.call(this, ctx);
      return;
    }

    ctx.save();
    ctx.globalAlpha = this.alpha;
    ctx.translate(this.x, this.y);
    ctx.rotate(this.rotation);
    ctx.fillStyle = this.color;

    if (this.isSquare) {
      var half = this.size * 0.5;
      ctx.fillRect(-half, -half, this.size, this.size);
    } else {
      ctx.beginPath();
      ctx.arc(0, 0, this.size, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }
}



// ============ 伤害数字系统 ============
let _damageNumberPool: any[] = [];
let _activeDamageNumberCount: number = 0;
let _activeDamageNumbers: any[] = [];    // 活跃(已生成)的数字,用于合并扫描
let _damageNumberGlyphBase: number = 32;  // 预渲染数字位图的基础字号
let _damageNumberGlyphs: Record<string, any> = {};     // 键: color + '|' + char -> {canvas, w, h}
let _damageNumberGlyphCount: number = 0;

function _countActiveDamageNumbers() {
  return _activeDamageNumberCount;
}

// 获取(或惰性渲染)某颜色下某字符的预渲染字形位图。
// 位图已烘焙深色描边 + 彩色填充,使热路径绘制只使用 drawImage。
function _damageNumberGlyph(ch: any, color: any) {
  var key = color + '|' + ch;
  var g = _damageNumberGlyphs[key];
  if (g) return g;
  if (typeof document === 'undefined') return null;
  var base = _damageNumberGlyphBase;
  var c = document.createElement('canvas');
  var ctx = c.getContext('2d')!!;
  if (!ctx) return null;
  var pad = 4;
  ctx.font = 'bold ' + base + 'px monospace';
  var w = Math.ceil(ctx.measureText(ch).width) + pad * 2;
  var h = base + pad * 2;
  c.width = w;
  c.height = h;
  ctx = c.getContext('2d')!!;
  ctx.font = 'bold ' + base + 'px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 4.5;
  ctx.strokeText(ch, pad, h / 2);
  ctx.fillStyle = color;
  ctx.fillText(ch, pad, h / 2);
  g = { canvas: c, w: w, h: h };
  if (_damageNumberGlyphCount >= 600) {
    // 保持缓存有界(颜色 × 字符组合实际很小)
    _damageNumberGlyphs = {};
    _damageNumberGlyphCount = 0;
  }
  _damageNumberGlyphs[key] = g;
  _damageNumberGlyphCount++;
  return g;
}

// 一次性将数字 0-9 与常用单位预渲染到离屏画布中。
function _preRenderDigits() {
  var chars = '0123456789+-.%/,';
  for (var i = 0; i < chars.length; i++) {
    _damageNumberGlyph(chars.charAt(i), '#ffffff');
  }
}
_preRenderDigits();

function _createDamageNumber() {
  return {
    x: 0, y: 0,
    value: '',
    color: '#ffffff',
    life: 0,
    maxLife: 0,
    active: false,
    category: 'damageNumber',
    drawLayer: 7,
    _vx: 0,
    _vy: 0,
    _scale: 1,
    _isCrit: false,
    _isReact: false,
    _spawnTime: 0,
    _spawnX: 0,
    _spawnY: 0,

    init: function (x: any, y: any, value: any, color: any, vx: any, isCrit: any, isReact: any) {
      this.x = x;
      this.y = y;
      this.value = String(value);
      this.color = color || '#ffffff';
      var maxLifeCfg = (typeof ((window as any).GAME_CONFIG) !== 'undefined' && ((window as any).GAME_CONFIG).BALANCE)
        ? ((window as any).GAME_CONFIG).BALANCE.DAMAGE_NUMBER_MAX_LIFE : 750;
      this.life = isCrit ? Math.min(1000, maxLifeCfg + 200) : maxLifeCfg;
      this.maxLife = this.life;
      this.active = true;
      _activeDamageNumberCount++;
      _activeDamageNumbers.push(this);
      this._spawnTime = performance.now();
      this._vx = vx || ((Math.random() - 0.5) * 40);
      this._vy = -(40 + Math.random() * 60);
      this._isCrit = !!isCrit;
      this._isReact = !!isReact;
      this._scale = isCrit ? 1.6 : (isReact ? 1.3 : 1.0);
    },

    update: function (dt: any) {
      this.life -= dt * 1000;
      var t = 1 - this.life / this.maxLife;
      this.x += this._vx * dt;
      this.y += this._vy * dt;
      this._vy *= (1 - 2 * dt); // 向上减速
      var baseScale = this._isCrit ? 1.6 : (this._isReact ? 1.3 : 1.0);
      this._scale = baseScale - t * 0.4;
      if (this.life <= 0) {
        this.active = false;
        _activeDamageNumberCount = Math.max(0, _activeDamageNumberCount - 1);
        var _idx = _activeDamageNumbers.indexOf(this);
        if (_idx >= 0) _activeDamageNumbers.splice(_idx, 1);
        _damageNumberPool.push(this);
        if ((__game())) (__game()).removeEntity(this);
      }
    },

    draw: function (ctx: any) {
      if (!this.active) return;
      var t = this.life / this.maxLife;
      var alpha = t < 0.2 ? t / 0.2 : 1;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(this.x, this.y);

      // 预渲染字形位图路径: 纯 drawImage,无 fillText/strokeText。
      var chars = Array.from(String(this.value));
      var glyphs = [];
      var totalW = 0;
      for (var i = 0; i < chars.length; i++) {
        var g = _damageNumberGlyph(chars[i], this.color);
        if (!g) break;
        glyphs.push(g);
        totalW += g.w;
      }
      if (glyphs.length === chars.length && glyphs.length > 0) {
        var fontSize = this._isCrit ? 20 : (this._isReact ? 16 : 14);
        var s = this._scale * (fontSize / _damageNumberGlyphBase);
        var x = -totalW * s / 2;
        for (i = 0; i < glyphs.length; i++) {
          g = glyphs[i];
          ctx.drawImage(g.canvas, x, -g.h * s / 2, g.w * s, g.h * s);
          x += g.w * s;
        }
      } else {
        // 不支持字符的兜底(罕见,如系统字体符号)
        ctx.scale(this._scale, this._scale);
        ctx.fillStyle = this.color;
        var fbFontSize = this._isCrit ? 20 : (this._isReact ? 16 : 14);
        ctx.font = 'bold ' + fbFontSize + 'px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        // 描边以提高可读性
        ctx.strokeStyle = 'rgba(0,0,0,0.5)';
        ctx.lineWidth = this._isCrit ? 3 : 2;
        ctx.strokeText(this.value, 0, 0);
        ctx.fillText(this.value, 0, 0);
      }
      ctx.restore();
    }
  };
}

// ============ 屏幕闪光系统 ============
// 屏幕闪光状态存储在游戏对象上
function _ensureScreenFlashState() {
  var g = (__game());
  if (g._screenFlashColor === undefined) g._screenFlashColor = null;
  if (g._screenFlashAlpha === undefined) g._screenFlashAlpha = 0;
  if (g._screenFlashLife === undefined) g._screenFlashLife = 0;
}

function _createFlashOverlay() {
  return {
    x: 0, y: 0,
    active: true,
    category: 'particle',
    drawLayer: 7,
    _added: false,

    update: function (dt: any) {
      var g = (__game());
      if (g._screenFlashLife > 0) {
        g._screenFlashLife -= dt * 1000;
        if (g._screenFlashLife <= 0) {
          g._screenFlashLife = 0;
        }
        g._screenFlashAlpha = Math.min(
          g._screenFlashAlpha,
          Math.max(0, g._screenFlashLife / Math.max(g._screenFlashMaxLife || 1, 1))
        );
      }
    },

    draw: function (ctx: any) {
      var g = (__game());
      if (!g._screenFlashColor || g._screenFlashAlpha <= 0) return;
      ctx.save();
      ctx.globalAlpha = g._screenFlashAlpha;
      ctx.fillStyle = g._screenFlashColor;
      ctx.fillRect(0, 0, g.width, g.height);
      ctx.restore();
    }
  };
}

// 天气/闪光覆盖层单例
let _flashOverlay: any = null;

// ============ 粒子系统 ============



/** 全局单例（legacy 通过 window.ParticleSystem 访问）。 */
export const ParticleSystem = (() => {
  const system = {


  // 对象池创建/获取的共享工厂
  // 注意: 池中可能包含来自子弹拖尾的普通对象,因此总是创建全新的
  _factory() {
    return new Particle();
  },

  /**
   * 使用预设配置在指定位置生成粒子。
   * @param {number} x
   * @param {number} y
   * @param {object} config - { count, speed, life, size, colors, gravity?, ... }
   */
  spawn(x: any, y: any, config: any) {
    // 实体上限: 场景过载时跳过非必要粒子
    var g = (__game());
    if (!g || !g.entities || g.entities.length >= 800 || g.particles.length >= g.ENTITY_LIMITS.particles) return;

    var count = config.count || 1;
    for (var i = 0; i < count; i++) {
      var p = g.getFromPool(g.particlePool, this._factory);
      p.init(x, y, config);
      g.addEntity(p);
    }
  },

  // ================================================================
  //  爆炸效果
  // ================================================================

  /**
   * 爆炸效果。size='small' 使用 smallExplosion 预设。
   */
  explosion(x: any, y: any, size: any) {
    var preset = size === 'small'
      ? ((window as any).GAME_CONFIG).PARTICLE_PRESETS.smallExplosion
      : ((window as any).GAME_CONFIG).PARTICLE_PRESETS.explosion;
    this.spawn(x, y, preset);
    (__game()).addShake(size === 'small' ? 2 : 6);
  },

  /**
   * 大型戏剧性 Boss 爆炸,带双重波。
   */
  bossExplosion(x: any, y: any) {
    this.spawn(x, y, ((window as any).GAME_CONFIG).PARTICLE_PRESETS.bossExplosion);
    // 短暂延迟后的第二波,用于戏剧效果
    var self = this;
    setTimeout(function() {
      var g = (__game());
      if (g && g.scene === ((window as any).GAME_CONFIG).SCENES.GAMEPLAY) {
        self.spawn(x, y, {
          count: 20,
          speed: 150,
          life: 500,
          colors: ['#ff4400', '#ff8800', '#ffff00'],
          size: 3
        });
      }
    }, 250);
    (__game()).addShake(15);
  },

  /**
   * 分层爆炸: 内部明亮核心 + 外部烟雾环。
   * @param {number} x
   * @param {number} y
   * @param {string} [size='normal'] - 'small', 'normal', 'big'
   */
  layeredExplosion(x: any, y: any, size: any) {
    size = size || 'normal';
    var counts: Record<string, any> = { small: [4, 6], normal: [8, 12], big: [15, 25] };
    var speeds: Record<string, any> = { small: [80, 50], normal: [200, 100], big: [300, 180] };
    var lifeSpan: Record<string, any> = { small: [300, 500], normal: [500, 800], big: [700, 1100] };
    var sizes: Record<string, any> = { small: [3, 2], normal: [5, 3], big: [7, 5] };

    var c = counts[size] || counts.normal;
    var sp = speeds[size] || speeds.normal;
    var l = lifeSpan[size] || lifeSpan.normal;
    var sz = sizes[size] || sizes.normal;

    // 内部明亮核心: 快速、明亮、短命
    this.spawn(x, y, {
      count: c[0],
      speed: sp[0],
      life: l[0],
      colors: ['#ffffff', '#ffffee', '#ffffaa'],
      size: sz[0],
      gravity: -20
    });
    // 外部烟雾环: 较慢、较暗、较持久
    this.spawn(x, y, {
      count: c[1],
      speed: sp[1],
      life: l[1],
      colors: ['#aa4400', '#663300', '#442200', '#222222'],
      size: sz[1],
      gravity: 30,
      rotationSpeed: 15
    });
    (__game()).addShake(size === 'big' ? 10 : (size === 'small' ? 2 : 5));
  },

  // ================================================================
  //  NOVA: 扩展环形粒子效果
  // ================================================================
  /**
   * 扩展环形 nova 效果 — 粒子沿环向外爆发。
   * @param {number} x
   * @param {number} y
   * @param {string} [color] - 可选颜色覆盖
   */
  nova(x: any, y: any, color: any) {
    var colors = color ? [color, '#ffffff'] : ['#44ddff', '#88eeff', '#ffffff'];
    var g = (__game());
    var ringCount = 24;
    for (var i = 0; i < ringCount; i++) {
      var angle = (i / ringCount) * Math.PI * 2;
      var p = g.getFromPool(g.particlePool, this._factory);
      p.init(x, y, {
        speed: 250,
        life: 600,
        color: colors[i % colors.length],
        size: 2.5,
        angle: angle
      });
      // 覆盖: 粒子保持精确角度(无随机扩散)
      p.vx = Math.cos(angle) * 250;
      p.vy = Math.sin(angle) * 250;
      g.addEntity(p);
    }
    // 内部闪光粒子
    this.spawn(x, y, {
      count: 8,
      speed: 80,
      life: 300,
      colors: colors,
      size: 3,
      gravity: -40
    });
    (__game()).addShake(3);
  },

  // ================================================================
  //  IMPLOSION: 粒子螺旋向内,再向外爆发
  // ================================================================
  /**
   * 粒子沿螺旋被吸入,然后向外爆发。
   * @param {number} x
   * @param {number} y
   */
  implosion(x: any, y: any) {
    var g = (__game());
    var colors = ['#aa44ff', '#6644cc', '#ff44aa'];
    var self = this;

    // 阶段 1: 向内螺旋 — 粒子从远处出发,螺旋向中心
    for (var i = 0; i < 16; i++) {
      var angle = (i / 16) * Math.PI * 2;
      var dist = 60 + Math.random() * 40;
      var px = x + Math.cos(angle) * dist;
      var py = y + Math.sin(angle) * dist;
      var p = g.getFromPool(g.particlePool, self._factory);
      p.init(px, py, {
        speed: 0,
        life: 500,
        color: colors[i % colors.length],
        size: 2.5
      });
      // 自定义更新: 螺旋向内
      p._startX = px;
      p._startY = py;
      p._targetX = x;
      p._targetY = y;
      p._phase = 0; // 0 = 向内,1 = 向外
      p._customUpdate = function (dt: any) {
        var t = 1 - this.life / this.maxLife;
        if (t < 0.6 && this._phase === 0) {
          // 螺旋向内
          this.life -= dt * 1000; // 递减寿命,使 t 前进到 0.6 触发相变
          var progress = t / 0.6;
          var dx = this._targetX - this._startX;
          var dy = this._targetY - this._startY;
          this.x = this._startX + dx * progress + Math.cos(progress * Math.PI * 6 + this._seed * 10) * (1 - progress) * 15;
          this.y = this._startY + dy * progress + Math.sin(progress * Math.PI * 6 + this._seed * 10) * (1 - progress) * 15;
          this.size = 2.5 * (1 + progress);
        } else if (t >= 0.6 && this._phase === 0) {
          // 跳到中心并切换到向外爆发
          this._phase = 1;
          this.x = this._targetX;
          this.y = this._targetY;
          var outAngle = Math.random() * Math.PI * 2;
          this.vx = Math.cos(outAngle) * 350;
          this.vy = Math.sin(outAngle) * 350;
          this.size = 4;
          this._customUpdate = null; // 恢复为正常更新
        } else {
          // 向外爆发阶段的正常物理
          this.life -= dt * 1000;
          this.vy += this.gravity * dt;
          this.x += this.vx * dt;
          this.y += this.vy * dt;
          this.alpha = Math.max(0, this.life / this.maxLife);
          this.size *= 0.98;
          if (this.life <= 0) {
            this.active = false;
            g.returnToPool(g.particlePool, this, ((window as any).GAME_CONFIG).BALANCE.MAX_PARTICLES);
            g.removeEntity(this);
          }
        }
      };
      g.addEntity(p);
    }
    (__game()).addShake(5);
  },

  // ================================================================
  //  闪电: 两点之间的锯齿线
  // ================================================================
  /**
   * 在两点之间生成锯齿闪电效果。
   * @param {number} x1
   * @param {number} y1
   * @param {number} x2
   * @param {number} y2
   * @param {string} [color] - 闪电颜色
   */
  lightning(x1: any, y1: any, x2: any, y2: any, color: any) {
    var g = (__game());
    color = color || '#44ccff';

    // 生成锯齿线段点
    var segments = this._generateLightningSegments(x1, y1, x2, y2, 5);

    // 主闪电: 明亮细线
    var bolt = g.getFromPool(g.particlePool, this._factory);
    bolt.init(x1, y1, {
      speed: 0, life: 200, color: color, size: 2, drawLayer: 6
    });
    bolt._segments = segments;
    bolt._glowColor = color;
    bolt._customDraw = function (ctx: any) {
      var alpha = this.life / this.maxLife;
      if (alpha <= 0) return;
      var segs = this._segments;
      if (!segs || segs.length < 2) return;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(segs[0].x, segs[0].y);
      for (var i = 1; i < segs.length; i++) {
        ctx.lineTo(segs[i].x, segs[i].y);
      }
      ctx.stroke();

      // 细内层白色核心
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      // 细内层白色核心
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.8;
      ctx.stroke();

      ctx.restore();
    };
    g.addEntity(bolt);

    // 沿闪电路径的发光粒子
    for (var i = 0; i < segments.length; i++) {
      var seg = segments[i];
      // 在线段点生成小火花粒子
      for (var j = 0; j < 2; j++) {
        var spark = g.getFromPool(g.particlePool, this._factory);
        spark.init(seg.x + (Math.random() - 0.5) * 6, seg.y + (Math.random() - 0.5) * 6, {
          speed: 30 + Math.random() * 60,
          life: 150 + Math.random() * 100,
          color: j === 0 ? '#ffffff' : color,
          size: 1.5 + Math.random(),
          gravity: -20,
          drawLayer: 6
        });
        g.addEntity(spark);
      }
    }
  },

  /**
   * 递归细分线段以生成锯齿闪电点。
   */
  _generateLightningSegments(x1: any, y1: any, x2: any, y2: any, depth: any) {
    var points = [{ x: x1, y: y1 }];
    this._subdivideLightning(points, x1, y1, x2, y2, depth);
    points.push({ x: x2, y: y2 });
    return points;
  },

  _subdivideLightning(points: any, x1: any, y1: any, x2: any, y2: any, depth: any) {
    if (depth <= 0) return;
    var mx = (x1 + x2) / 2;
    var my = (y1 + y2) / 2;
    var dx = x2 - x1;
    var dy = y2 - y1;
    var dist = Math.sqrt(dx * dx + dy * dy);
    var offset = (Math.random() - 0.5) * dist * 0.4;
    var perpX = -dy / Math.max(dist, 1);
    var perpY = dx / Math.max(dist, 1);
    mx += perpX * offset;
    my += perpY * offset;
    this._subdivideLightning(points, x1, y1, mx, my, depth - 1);
    points.push({ x: mx, y: my });
    this._subdivideLightning(points, mx, my, x2, y2, depth - 1);
  },

  // ================================================================
  //  伤害数字: 漂浮伤害文字
  // ================================================================
  /**
   * 生成上升并淡出的漂浮伤害数字。
   * @param {number} x
   * @param {number} y
   * @param {number|string} value - 要显示的伤害值
   * @param {string} [color] - 文字颜色(默认: 伤害用红色)
   */
  damageNumber(x: any, y: any, value: any, color: any, isCrit: any, isReact: any) {
    var g = (__game());
    if (!g) return;
    var dn;

    // 合并: 吸收到附近新生成的数字伤害数字(48px / 150ms)。
    if (typeof value === 'number' && _activeDamageNumbers.length > 0) {
      var now = performance.now();
      for (var i = 0; i < _activeDamageNumbers.length; i++) {
        dn = _activeDamageNumbers[i];
        if (!dn || !dn.active) continue;
        if (now - dn._spawnTime >= 150) continue;
        if (!/^-?[\d.]+$/.test(dn.value)) continue;
        var dx = dn._spawnX - x;
        var dy = dn._spawnY - y;
        if (dx * dx + dy * dy < 48 * 48) {
          dn.value = String((parseFloat(dn.value) || 0) + value);
          return;
        }
      }
    }

    // init 之前先做预算预检,使被拒绝的生成不会虚增活跃计数。
    var cfg = (typeof ((window as any).GAME_CONFIG) !== 'undefined' && ((window as any).GAME_CONFIG).BALANCE) ? ((window as any).GAME_CONFIG).BALANCE : null;
    var dnMax = g.isMobile
      ? (cfg && cfg.MAX_DAMAGE_NUMBERS_MOBILE) || 30
      : (cfg && cfg.MAX_DAMAGE_NUMBERS) || 48;
    if (_countActiveDamageNumbers() >= dnMax) return;

    if (_damageNumberPool.length > 0) {
      dn = _damageNumberPool.pop();
    } else {
      dn = _createDamageNumber();
    }
    color = color || '#ff4444';
    var offX = (Math.random() - 0.5) * 30;
    var offY = (Math.random() - 0.5) * 10;
    dn._spawnX = x;
    dn._spawnY = y;
    dn.init(x + offX, y + offY, value, color, undefined, isCrit, isReact);
    g.addEntity(dn);
    // 若 addEntity 仍拒绝(罕见的总体实体上限),回滚计数以免漂移。
    if (g.entities.length >= 800 && g.pendingAdd.indexOf(dn) < 0) {
      dn.active = false;
      _activeDamageNumberCount = Math.max(0, _activeDamageNumberCount - 1);
      var rIdx = _activeDamageNumbers.indexOf(dn);
      if (rIdx >= 0) _activeDamageNumbers.splice(rIdx, 1);
      _damageNumberPool.push(dn);
    }
  },

  _countActiveDamageNumbers: _countActiveDamageNumbers,

  // 清除所有伤害数字记账。在场景重置/新对局时调用,使过期的
  // 跨局引用与棘轮计数器不会在局间泄漏(见 M3)。活跃实体随
  // clearAllEntities 一并丢弃,因此这里只需重置模块级数组/计数。
  resetDamageNumbers() {
    _activeDamageNumbers.length = 0;
    _activeDamageNumberCount = 0;
  },

  // ================================================================
  //  屏幕闪光: 全屏颜色覆盖层
  // ================================================================
  /**
   * 短暂的全屏颜色覆盖闪光。
   * @param {string} color - CSS 颜色(如 '#ffffff', 'rgba(255,0,0,0.3)')
   * @param {number} duration - 以毫秒为单位的时长
   */
  screenFlash(color: any, duration: any) {
    var g = (__game());
    _ensureScreenFlashState();

    // 确保闪光覆盖层实体存在于游戏中
    if (!_flashOverlay || !_flashOverlay._added) {
      _flashOverlay = _createFlashOverlay();
      g.addEntity(_flashOverlay);
      _flashOverlay._added = true;
    }

    g._screenFlashColor = color || '#ffffff';
    g._screenFlashLife = duration || 150;
    g._screenFlashMaxLife = g._screenFlashLife;
    g._screenFlashAlpha = Math.min(1, (color && color.indexOf('rgba') >= 0)
      ? parseFloat((color.match(/[\d.]+\)$/) || ['0.3'])[0]) || 0.3
      : 0.5);
  },

  // ================================================================
  //  护盾破碎: 护盾被摧毁时的径向爆发
  // ================================================================
  /**
   * 护盾破碎时的径向能量爆发效果。
   * @param {number} x
   * @param {number} y
   * @param {string} [color] - 护盾颜色
   */
  shieldBreak(x: any, y: any, color: any) {
    color = color || '#44aaff';
    var g = (__game());

    // 扩展环
    for (var i = 0; i < 20; i++) {
      var angle = (i / 20) * Math.PI * 2;
      var p = g.getFromPool(g.particlePool, this._factory);
      p.init(x, y, {
        speed: 200 + Math.random() * 150,
        life: 400,
        color: color,
        size: 3,
        angle: angle
      });
      p.vx = Math.cos(angle) * (200 + Math.random() * 150);
      p.vy = Math.sin(angle) * (200 + Math.random() * 150);
      g.addEntity(p);
    }

    // 内部闪光
    this.spawn(x, y, {
      count: 8,
      speed: 80,
      life: 300,
      colors: [color, '#ffffff', '#aaddff'],
      size: 3.5,
      gravity: -30
    });

    // 六边形裂纹线(6 条辐射线)
    var hexLines = 6;
    for (var j = 0; j < hexLines; j++) {
      var hexAngle = (j / hexLines) * Math.PI * 2;
      var endX = x + Math.cos(hexAngle) * 50;
      var endY = y + Math.sin(hexAngle) * 50;
      // 沿每条裂纹线生成粒子
      for (var k = 0; k < 4; k++) {
        var t = k / 4;
        var cx = x + (endX - x) * t;
        var cy = y + (endY - y) * t;
        var spark = g.getFromPool(g.particlePool, this._factory);
        spark.init(cx + (Math.random() - 0.5) * 6, cy + (Math.random() - 0.5) * 6, {
          speed: 40,
          life: 250,
          color: t < 0.5 ? '#ffffff' : color,
          size: 2,
          gravity: -30
        });
        g.addEntity(spark);
      }
    }

    (__game()).addShake(4);
  },

  // ================================================================
  //  火花 / 命中效果
  // ================================================================

  /**
   * 快速火花效果(子弹命中、小型打击)。
   */
  spark(x: any, y: any) {
    this.spawn(x, y, ((window as any).GAME_CONFIG).PARTICLE_PRESETS.spark);
  },

  /**
   * 治疗拾取物的绿色上升粒子。
   */
  healEffect(x: any, y: any) {
    this.spawn(x, y, {
      count: 8,
      speed: 60,
      life: 500,
      colors: ['#44ff44', '#88ff88', '#ffffff'],
      size: 2,
      gravity: -60
    });
  },

  /**
   * 升级庆祝的金色爆发。
   */
  levelUpEffect(x: any, y: any) {
    this.spawn(x, y, {
      count: 30,
      speed: 180,
      life: 700,
      colors: ['#ffdd00', '#ffaa00', '#ffffff', '#ff66ff'],
      size: 3.5,
      gravity: -40,
      rotationSpeed: 18
    });
    (__game()).addShake(4);
  },

  /**
   * 敌人受击反馈的白色闪光粒子。
   */
  hitEffect(x: any, y: any) {
    this.spawn(x, y, ((window as any).GAME_CONFIG).PARTICLE_PRESETS.hit);
  },

  // ================================================================
  //  子弹命中: 武器专属命中粒子
  // ================================================================
  /**
   * 带武器专属视觉的子弹命中效果。
   * @param {number} x
   * @param {number} y
   * @param {string} weaponId - 武器配置 ID
   * @param {string} [color] - 子弹颜色
   */
  bulletImpact(x: any, y: any, weaponId: any, color: any) {
    var cfg = ((window as any).GAME_CONFIG).WEAPONS[weaponId];
    if (!cfg) {
      this.spark(x, y);
      return;
    }
    color = color || cfg.bulletColor || '#ffff00';

    switch (weaponId) {
      case 'laser':
        // 激光: 集中闪光
        this.spawn(x, y, {
          count: 5, speed: 40, life: 200, color: '#ffffff', size: 2.5, gravity: -20, isSquare: true
        });
        break;
      case 'explosive':
        // 小型二次爆炸
        this.spawn(x, y, {
          count: 8, speed: 100, life: 350, colors: ['#ff4400', '#ff8800', '#ffcc00'], size: 3, gravity: 10
        });
        (__game()).addShake(2);
        break;
      case 'spread':
        // 宽范围小火花爆发
        this.spawn(x, y, {
          count: 10, speed: 60, life: 250, color: color, size: 1.5, gravity: 0
        });
        break;
      case 'homing':
        // 螺旋魔法爆发
        this.spawn(x, y, {
          count: 6, speed: 70, life: 300, color: color, size: 2, gravity: -30, rotationSpeed: 20
        });
        break;
      case 'pierce':
        // 干净的白色重击
        this.spawn(x, y, {
          count: 4, speed: 50, life: 200, color: '#ffffff', size: 3, gravity: 0, isSquare: true
        });
        break;
      case 'arc':
        // 电火花
        this.spawn(x, y, {
          count: 8, speed: 90, life: 250, colors: ['#88ffff', '#ffffff', '#44aaff'], size: 2, gravity: -20, isSquare: true
        });
        break;
      case 'boomerang':
        // 旋转粒子
        this.spawn(x, y, {
          count: 6, speed: 80, life: 300, color: color, size: 2.5, gravity: 0, rotationSpeed: 25
        });
        break;
      case 'wave':
        // 流动能量粒子
        this.spawn(x, y, {
          count: 5, speed: 50, life: 280, color: color, size: 2, gravity: -15
        });
        break;
      case 'orbital':
        // 蓝色能量碎片
        this.spawn(x, y, {
          count: 4, speed: 60, life: 250, color: color, size: 2, gravity: -25, rotationSpeed: 15
        });
        break;
      default:
        // 常规: 基础火花
        this.spark(x, y);
        break;
    }
  },

  // ================================================================
  //  武器拖尾: 武器专属拖尾粒子
  // ================================================================
  /**
   * 生成单个带武器专属外观的拖尾粒子。
   * @param {number} x
   * @param {number} y
   * @param {string} weaponId - 武器配置 ID
   * @param {string} [color] - 拖尾颜色覆盖
   * @param {number} [size] - 粒子大小覆盖
   */
  weaponTrail(x: any, y: any, weaponId: any, color: any, size: any) {
    var cfg = ((window as any).GAME_CONFIG).WEAPONS[weaponId];
    var trailColor = color || (cfg ? cfg.trailColor : '#88aaff');
    var particleSize = size || (cfg ? cfg.bulletSize * 0.45 : 1.5);
    var drawLayer = 1;
    var life = 120;
    var isSq = false;

    // 武器专属修改
    if (cfg) {
      switch (weaponId) {
        case 'laser':
          life = 80;
          particleSize *= 0.8;
          drawLayer = 4;
          break;
        case 'explosive':
          life = 180;
          particleSize *= 1.5;
          trailColor = '#ff6600';
          break;
        case 'homing':
          life = 150;
          particleSize *= 1.2;
          break;
        case 'arc':
          life = 90;
          isSq = true;
          break;
        case 'boomerang':
          life = 160;
          break;
        case 'pierce':
          life = 90;
          isSq = true;
          break;
        case 'spread':
          life = 140;
          break;
        case 'wave':
          life = 130;
          break;
        case 'orbital':
          life = 140;
          break;
      }
    }

    this.spawn(x, y, {
      count: 1,
      speed: 0,
      life: life,
      color: trailColor,
      size: particleSize,
      gravity: 0,
      rotationSpeed: 0,
      drawLayer: drawLayer,
      isSquare: isSq
    });
  },

  // ================================================================
  //  拖尾: 标准与改进
  // ================================================================

  /**
   * 子弹/投射物拖尾的单个短效粒子。
   * @param {number} x
   * @param {number} y
   * @param {string} color
   * @param {number} size
   */
  trail(x: any, y: any, color: any, size: any) {
    this.spawn(x, y, {
      count: 1,
      speed: 0,
      life: 120,
      color: color,
      size: size || 1.5,
      gravity: 0,
      rotationSpeed: 0,
      drawLayer: 1
    });
  },

  /**
   * 改进的可变宽度淡出拖尾。
   * 拖尾生成时较宽,随淡出逐渐变窄。
   * @param {number} x
   * @param {number} y
   * @param {string} color
   * @param {number} size
   * @param {number} [width=2] - 拖尾初始宽度
   */
  trailImproved(x: any, y: any, color: any, size: any, width: any) {
    var g = (__game());
    var p = g.getFromPool(g.particlePool, this._factory);
    var baseSize = size || 2;
    var tailWidth = width || baseSize * 3;
    p.init(x, y, {
      speed: 0,
      life: 180,
      color: color,
      size: baseSize,
      gravity: 0,
      rotationSpeed: 0,
      drawLayer: 1
    });
    p._tailWidth = tailWidth;
    p._customDraw = function (ctx: any) {
      var alpha = this.alpha;
      if (alpha <= 0) return;
      ctx.save();
      ctx.globalAlpha = alpha * 0.7;
      var w = this._tailWidth * alpha;
      ctx.fillStyle = this.color;
      ctx.beginPath();
      ctx.ellipse(this.x, this.y, w, this.size, 0, 0, Math.PI * 2);
      ctx.fill();
      // 明亮核心
      ctx.globalAlpha = alpha;
      var coreW = w * 0.3;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(this.x, this.y, coreW, this.size * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    g.addEntity(p);
  },

  // ================================================================
  //  引擎拖尾: 飞船引擎排气管粒子
  // ================================================================
  /**
   * 玩家飞船背后的引擎拖尾粒子。
   * @param {number} x
   * @param {number} y
   * @param {string} [color] - 排气颜色
   */
  engineTrail(x: any, y: any, color: any) {
    this.spawn(x, y, {
      count: 1,
      speed: 20 + Math.random() * 40,
      life: 200 + Math.random() * 150,
      color: color || '#44ccff',
      size: 1.5 + Math.random() * 1.5,
      gravity: 30 + Math.random() * 40,
      rotationSpeed: 5,
      drawLayer: 1
    });
  },

  // ================================================================
  //  背景星空
  // ================================================================

  /**
   * 创建持久背景星空场(100+ 缓慢移动的点)。
   * 在游戏场景初始化时调用一次。
   */
  initBackgroundStars() {
    var colors = ((window as any).GAME_CONFIG).COLORS.backgroundStars;
    var w = ((window as any).GAME_CONFIG).BALANCE.CANVAS_WIDTH;
    var h = ((window as any).GAME_CONFIG).BALANCE.CANVAS_HEIGHT;
    var starCount = 120;
    var g = (__game());

    for (var i = 0; i < starCount; i++) {
      var star = new Particle();
      star.x = Math.random() * w;
      star.y = Math.random() * h;
      star.size = 0.3 + Math.random() * 1.0;
      star.color = colors[Math.floor(Math.random() * colors.length)];
      star.alpha = 0.2 + Math.random() * 0.5;
      star.maxLife = Infinity;
      star.life = Infinity;
      star.gravity = 0;
      star.vx = 0;
      star.vy = 15 + Math.random() * 35;
      star.rotation = 0;
      star.rotationSpeed = 0;
      star.drawLayer = 0;
      star.active = true;
      star.isSquare = false;
      star.category = 'particle';
      star.hitRadius = 0;

      // 覆盖背景星空的更新: 向下滚动并循环
      star.update = function (dt: any) {
        this.y += this.vy * dt;
        if (this.y > h + 5) {
          this.y = -5;
          this.x = Math.random() * w;
          this.alpha = 0.2 + Math.random() * 0.5;
          this.vy = 15 + Math.random() * 35;
        }
      };

      g.addEntity(star);
    }
  },

  // ================================================================
  //  元素反应效果
  // ================================================================

  /**
   * 元素反应视觉的分发器。
   * @param {number} x
   * @param {number} y
   * @param {string} reactionName - 'steam', 'explosion', 'shatter', 'paralyze'
   */
  reactionEffect(x: any, y: any, reactionName: any) {
    switch (reactionName) {
      case 'steam':     this.steamEffect(x, y); break;
      case 'melt':      this.meltEffect(x, y); break;
      case 'explosion': this.explosionReaction(x, y); break;
      case 'shatter':   this.shatterEffect(x, y); break;
      case 'paralyze':  this.paralyzeEffect(x, y); break;
      case 'overload':      this.overloadEffect(x, y); break;
      case 'frostbite':     this.frostbiteEffect(x, y); break;
      case 'darkfire':      this.darkfireEffect(x, y); break;
      case 'purification':  this.purificationEffect(x, y); break;
    }
  },

  /**
   * C4: 融化(火+冰): 带明亮闪光的蒸汽/水爆发。
   */
  meltEffect(x: any, y: any) {
    // 大型蒸汽云
    this.spawn(x, y, {
      count: 20,
      speed: 60,
      life: 800,
      colors: ['#ffffff', '#ffdddd', '#ffaaaa', '#ddddee'],
      size: 4.5,
      gravity: -25
    });
    // 明亮内部闪光
    this.spawn(x, y, {
      count: 8,
      speed: 30,
      life: 350,
      color: '#ffffff',
      size: 4,
      gravity: -40
    });
    // 扩展热环
    this._spawnReactionRing(x, y, '#ff6666', 90);
    (__game()).addShake(4);
    this.screenFlash('#ffffff', 120);
  },

  /**
   * 蒸汽(火+冰): 扩展的白/蓝云。
   */
  steamEffect(x: any, y: any) {
    // 大型白色云团
    this.spawn(x, y, {
      count: 18,
      speed: 55,
      life: 900,
      colors: ['#ffffff', '#ddddff', '#eeeeff', '#ccccee'],
      size: 5,
      gravity: -30
    });
    // 内部明亮核心
    this.spawn(x, y, {
      count: 6,
      speed: 20,
      life: 400,
      color: '#ffffff',
      size: 3,
      gravity: -50
    });
    (__game()).addShake(3);
  },

  /**
   * 爆炸(火+毒): 炽热绿橙色爆发 + 冲击波环。
   */
  explosionReaction(x: any, y: any) {
    // 外部爆发
    this.spawn(x, y, {
      count: 25,
      speed: 180,
      life: 500,
      colors: ['#ff4400', '#ff8800', '#ffcc00', '#55cc44', '#88ff44'],
      size: 4,
      gravity: 10
    });
    // 中央白色闪光
    this.spawn(x, y, {
      count: 8,
      speed: 30,
      life: 250,
      color: '#ffffff',
      size: 5,
      gravity: 0
    });
    // 扩展冲击波环
    this._spawnReactionRing(x, y, '#ff6600', 110);
    (__game()).addShake(8);
    this.screenFlash('#ff6600', 150);
  },

  /**
   * 碎裂(冰+闪电): 冰晶向外飞出,伴随电火花。
   */
  shatterEffect(x: any, y: any) {
    // 冰晶(方形粒子)
    this.spawn(x, y, {
      count: 15,
      speed: 140,
      life: 600,
      colors: ['#66ddff', '#88ffff', '#aaddff', '#ffffff'],
      size: 3,
      gravity: 40,
      isSquare: true
    });
    // 闪电火花
    this.spawn(x, y, {
      count: 10,
      speed: 100,
      life: 350,
      colors: ['#ffff00', '#ffff88', '#88ffff'],
      size: 2,
      gravity: 0,
      isSquare: true
    });
    // 霜冻环
    this._spawnReactionRing(x, y, '#88ffff', 80);
    (__game()).addShake(5);
  },

  /**
   * 麻痹(毒+闪电): 绿黄色电击定身。
   */
  paralyzeEffect(x: any, y: any) {
    // 毒火花
    this.spawn(x, y, {
      count: 12,
      speed: 80,
      life: 600,
      colors: ['#55cc44', '#88ff44', '#aaff00', '#ffff00'],
      size: 2.5,
      gravity: -15,
      isSquare: true
    });
    // 环绕中心的电弧
    for (var i = 0; i < 6; i++) {
      var angle = (i / 6) * Math.PI * 2;
      var dist = 15 + Math.random() * 20;
      var px = x + Math.cos(angle) * dist;
      var py = y + Math.sin(angle) * dist;
      this.trail(px, py, '#aaff00', 2);
    }
    // 中央发光
    this.spawn(x, y, {
      count: 4,
      speed: 10,
      life: 400,
      color: '#ffff88',
      size: 6,
      gravity: 0
    });
    (__game()).addShake(3);
  },

  /**
   * 超载(火+雷): 金橙色电弧冲击波。
   */
  overloadEffect(x: any, y: any) {
    this.spawn(x, y, {
      count: 22,
      speed: 160,
      life: 450,
      colors: ['#ffcc00', '#ff8800', '#ffffff', '#ff4400'],
      size: 3.5,
      gravity: 0
    });
    this.spawn(x, y, {
      count: 10,
      speed: 120,
      life: 300,
      colors: ['#ffff88', '#ffcc44', '#ffffff'],
      size: 2,
      gravity: 0,
      isSquare: true
    });
    this._spawnReactionRing(x, y, '#ffaa00', 100);
    (__game()).addShake(6);
    this.screenFlash('#ffcc44', 120);
  },

  /**
   * 冻结剧毒(冰+毒): 翠绿色冰晶凝结。
   */
  frostbiteEffect(x: any, y: any) {
    this.spawn(x, y, {
      count: 16,
      speed: 90,
      life: 700,
      colors: ['#66ff99', '#66ddff', '#88ffcc', '#aaffaa'],
      size: 3,
      gravity: -20,
      isSquare: true
    });
    this.spawn(x, y, {
      count: 8,
      speed: 40,
      life: 500,
      colors: ['#55cc44', '#66ff99', '#ccffcc'],
      size: 3.5,
      gravity: -10
    });
    this._spawnReactionRing(x, y, '#66ff99', 70);
    (__game()).addShake(4);
  },

  /**
   * 暗火(影+火): 紫黑色火焰缠绕。
   */
  darkfireEffect(x: any, y: any) {
    this.spawn(x, y, {
      count: 18,
      speed: 70,
      life: 800,
      colors: ['#8833ff', '#ff4400', '#aa22ff', '#cc6600'],
      size: 4,
      gravity: -60
    });
    this.spawn(x, y, {
      count: 8,
      speed: 50,
      life: 400,
      colors: ['#220044', '#8833ff', '#4400aa'],
      size: 3,
      gravity: -30
    });
    this._spawnReactionRing(x, y, '#8833ff', 80);
    (__game()).addShake(5);
  },

  /**
   * 圣光净化(圣+毒): 圣白金光净化之环。
   */
  purificationEffect(x: any, y: any) {
    this.spawn(x, y, {
      count: 20,
      speed: 100,
      life: 600,
      colors: ['#ffffcc', '#ffffff', '#ffff88', '#ffee88'],
      size: 3.5,
      gravity: -15
    });
    this.spawn(x, y, {
      count: 10,
      speed: 60,
      life: 450,
      colors: ['#ffffff', '#ffffdd', '#fff3b0'],
      size: 2.5,
      gravity: -5,
      isSquare: true
    });
    this._spawnReactionRing(x, y, '#ffffee', 110);
    if ((__game())) (__game()).addShake(3);
  },

  // ================================================================
  //  流派专属粒子特效
  // ================================================================

  /**
   * 播放流派专属终极技能粒子特效
   * @param {string} factionId - 流派ID
   * @param {number} x
   * @param {number} y
   */
  factionUltimateEffect(factionId: any, x: any, y: any) {
    var g = (__game());
    switch (factionId) {
      case 'gravity':
        // 重力流：引力场扭曲环 + 向心收缩粒子
        for (var gi = 0; gi < 20; gi++) {
          var gAngle = (gi / 20) * Math.PI * 2;
          var gDist = 80 + Math.random() * 40;
          var gx = x + Math.cos(gAngle) * gDist;
          var gy = y + Math.sin(gAngle) * gDist;
          var gp = g.getFromPool(g.particlePool, this._factory);
          gp.init(gx, gy, {
            speed: 0, life: 800, color: '#8866cc', size: 3
          });
          gp._customUpdate = function (dt: any) {
            var t = 1 - this.life / this.maxLife;
            var pullX = x - this.x;
            var pullY = y - this.y;
            var dist = Math.sqrt(pullX * pullX + pullY * pullY);
            if (dist > 2) {
              this.x += (pullX / dist) * 120 * dt;
              this.y += (pullY / dist) * 120 * dt;
            }
            this.life -= dt * 1000;
            this.alpha = Math.max(0, this.life / this.maxLife);
            if (this.life <= 0) {
              this.active = false;
              g.returnToPool(g.particlePool, this, ((window as any).GAME_CONFIG).BALANCE.MAX_PARTICLES);
              g.removeEntity(this);
            }
          };
          g.addEntity(gp);
        }
        this.spawn(x, y, { count: 12, speed: 40, life: 500, colors: ['#8866cc', '#aa88ee', '#ffffff'], size: 4, gravity: -30 });
        g.addShake(5);
        break;

      case 'void':
        // 虚空流：黑洞吞噬环 + 虚空裂隙
        for (var vi = 0; vi < 16; vi++) {
          var vAngle = (vi / 16) * Math.PI * 2;
          var vx = x + Math.cos(vAngle) * 60;
          var vy = y + Math.sin(vAngle) * 60;
          var vp = g.getFromPool(g.particlePool, this._factory);
          vp.init(vx, vy, {
            speed: 0, life: 600, color: '#220044', size: 4
          });
          vp._customUpdate = function (dt: any) {
            var t = 1 - this.life / this.maxLife;
            var angle = Math.atan2(this.y - y, this.x - x) + 3 * dt;
            var radius = 60 * (1 - t);
            this.x = x + Math.cos(angle) * radius;
            this.y = y + Math.sin(angle) * radius;
            this.life -= dt * 1000;
            this.alpha = Math.max(0, this.life / this.maxLife);
            if (this.life <= 0) {
              this.active = false;
              g.returnToPool(g.particlePool, this, ((window as any).GAME_CONFIG).BALANCE.MAX_PARTICLES);
              g.removeEntity(this);
            }
          };
          g.addEntity(vp);
        }
        this.spawn(x, y, { count: 15, speed: 100, life: 400, colors: ['#440088', '#6600aa', '#220044'], size: 3, gravity: 0 });
        g.addShake(6);
        break;

      case 'thunder':
        // 雷电流：闪电链 + 电弧爆发
        this.lightning(x - 80, y - 80, x + 80, y + 80, '#ffff00');
        this.lightning(x + 80, y - 80, x - 80, y + 80, '#ffff44');
        this.lightning(x, y - 100, x, y + 100, '#ffff88');
        this.spawn(x, y, { count: 20, speed: 150, life: 300, colors: ['#ffff00', '#ffff88', '#ffffff'], size: 2.5, isSquare: true });
        g.addShake(8);
        this.screenFlash('#ffff00', 100);
        break;

      case 'wind':
        // 风之流：旋风环 + 风刃粒子
        for (var wi = 0; wi < 24; wi++) {
          var wAngle = (wi / 24) * Math.PI * 2;
          var wDist = 30 + Math.random() * 60;
          var wx = x + Math.cos(wAngle) * wDist;
          var wy = y + Math.sin(wAngle) * wDist;
          var wp = g.getFromPool(g.particlePool, this._factory);
          wp.init(wx, wy, {
            speed: 0, life: 500, color: '#88ff88', size: 2
          });
          wp._customUpdate = function (dt: any) {
            var t = 1 - this.life / this.maxLife;
            var angle = Math.atan2(this.y - y, this.x - x) + 5 * dt;
            var radius = 30 + t * 80;
            this.x = x + Math.cos(angle) * radius;
            this.y = y + Math.sin(angle) * radius;
            this.life -= dt * 1000;
            this.alpha = Math.max(0, this.life / this.maxLife);
            if (this.life <= 0) {
              this.active = false;
              g.returnToPool(g.particlePool, this, ((window as any).GAME_CONFIG).BALANCE.MAX_PARTICLES);
              g.removeEntity(this);
            }
          };
          g.addEntity(wp);
        }
        this.spawn(x, y, { count: 10, speed: 80, life: 400, colors: ['#88ff88', '#aaffaa', '#ffffff'], size: 2, gravity: -20 });
        g.addShake(4);
        break;

      case 'shadow':
        // 暗影流：暗影波纹 + 残影拖尾
        for (var si = 0; si < 8; si++) {
          var sAngle = Math.random() * Math.PI * 2;
          var sDist = 40 + Math.random() * 40;
          var sx = x + Math.cos(sAngle) * sDist;
          var sy = y + Math.sin(sAngle) * sDist;
          this.spawn(sx, sy, {
            count: 3, speed: 60, life: 600, colors: ['#111166', '#2222aa', '#3333cc'], size: 4, gravity: -10
          });
        }
        this.spawn(x, y, { count: 15, speed: 120, life: 500, colors: ['#111166', '#000033', '#222288'], size: 3, gravity: 0 });
        g.addShake(3);
        break;

      case 'holy':
        // 圣光流：圣光射线 + 治愈光环
        for (var hi = 0; hi < 12; hi++) {
          var hAngle = (hi / 12) * Math.PI * 2;
          var hx = x + Math.cos(hAngle) * 10;
          var hy = y + Math.sin(hAngle) * 10;
          var hp = g.getFromPool(g.particlePool, this._factory);
          hp.init(hx, hy, {
            speed: 0, life: 700, color: '#ffffcc', size: 2
          });
          hp._customUpdate = function (dt: any) {
            var t = 1 - this.life / this.maxLife;
            var angle = Math.atan2(this.y - y, this.x - x);
            var radius = t * 120;
            this.x = x + Math.cos(angle) * radius;
            this.y = y + Math.sin(angle) * radius;
            this.size = 2 + t * 3;
            this.life -= dt * 1000;
            this.alpha = Math.max(0, this.life / this.maxLife);
            if (this.life <= 0) {
              this.active = false;
              g.returnToPool(g.particlePool, this, ((window as any).GAME_CONFIG).BALANCE.MAX_PARTICLES);
              g.removeEntity(this);
            }
          };
          g.addEntity(hp);
        }
        this.spawn(x, y, { count: 20, speed: 60, life: 600, colors: ['#ffffcc', '#ffff88', '#ffffff'], size: 3, gravity: -40 });
        g.addShake(3);
        this.screenFlash('#ffffcc', 200);
        break;

      case 'blood':
        // 血祭流：血红脉冲环 + 鲜血飞溅
        for (var bi = 0; bi < 16; bi++) {
          var bAngle = (bi / 16) * Math.PI * 2;
          this.spawn(x, y, {
            count: 2, speed: 200, life: 500, colors: ['#cc0000', '#ff0000', '#ff3333'], size: 3, angle: bAngle, gravity: 30
          });
        }
        this.spawn(x, y, { count: 10, speed: 40, life: 600, colors: ['#cc0000', '#990000'], size: 5, gravity: 50 });
        g.addShake(6);
        this.screenFlash('#cc0000', 150);
        break;

      case 'magnet':
        // 磁力流：磁力线环 + 吸引粒子
        for (var mi = 0; mi < 12; mi++) {
          var mAngle = (mi / 12) * Math.PI * 2;
          var mDist = 70 + Math.random() * 30;
          var mx = x + Math.cos(mAngle) * mDist;
          var my = y + Math.sin(mAngle) * mDist;
          var mp = g.getFromPool(g.particlePool, this._factory);
          mp.init(mx, my, {
            speed: 0, life: 600, color: '#cc44cc', size: 2.5
          });
          mp._customUpdate = function (dt: any) {
            var t = 1 - this.life / this.maxLife;
            var angle = Math.atan2(this.y - y, this.x - x) + 4 * dt;
            var radius = 70 * (1 - t * 0.5);
            this.x = x + Math.cos(angle) * radius;
            this.y = y + Math.sin(angle) * radius;
            this.life -= dt * 1000;
            this.alpha = Math.max(0, this.life / this.maxLife);
            if (this.life <= 0) {
              this.active = false;
              g.returnToPool(g.particlePool, this, ((window as any).GAME_CONFIG).BALANCE.MAX_PARTICLES);
              g.removeEntity(this);
            }
          };
          g.addEntity(mp);
        }
        this.spawn(x, y, { count: 8, speed: 30, life: 400, colors: ['#cc44cc', '#ff66ff', '#ffffff'], size: 3, gravity: 0 });
        g.addShake(4);
        break;

      case 'mirror':
        // 镜之流：镜面反射碎片 + 光折射
        for (var mri = 0; mri < 8; mri++) {
          var mrAngle = (mri / 8) * Math.PI * 2;
          var mrDist = 50 + Math.random() * 30;
          var mrx = x + Math.cos(mrAngle) * mrDist;
          var mry = y + Math.sin(mrAngle) * mrDist;
          this.spawn(mrx, mry, {
            count: 3, speed: 80, life: 500, colors: ['#aaccee', '#ccddff', '#ffffff'], size: 3, isSquare: true, gravity: -15
          });
        }
        this.spawn(x, y, { count: 12, speed: 100, life: 400, colors: ['#aaccee', '#ffffff', '#ddeeff'], size: 2.5, gravity: 0 });
        g.addShake(4);
        break;

      case 'time':
        // 时之流：时空扭曲环 + 时钟粒子
        for (var ti = 0; ti < 24; ti++) {
          var tAngle = (ti / 24) * Math.PI * 2;
          var tDist = 60;
          var tx = x + Math.cos(tAngle) * tDist;
          var ty = y + Math.sin(tAngle) * tDist;
          var tp = g.getFromPool(g.particlePool, this._factory);
          tp.init(tx, ty, {
            speed: 0, life: 800, color: '#ccbb88', size: 2
          });
          tp._customUpdate = function (dt: any) {
            var t = 1 - this.life / this.maxLife;
            var angle = Math.atan2(this.y - y, this.x - x) + 2 * dt;
            var radius = 60 + Math.sin(t * Math.PI * 4) * 20;
            this.x = x + Math.cos(angle) * radius;
            this.y = y + Math.sin(angle) * radius;
            this.life -= dt * 1000;
            this.alpha = Math.max(0, this.life / this.maxLife);
            if (this.life <= 0) {
              this.active = false;
              g.returnToPool(g.particlePool, this, ((window as any).GAME_CONFIG).BALANCE.MAX_PARTICLES);
              g.removeEntity(this);
            }
          };
          g.addEntity(tp);
        }
        this.spawn(x, y, { count: 10, speed: 40, life: 500, colors: ['#ccbb88', '#eedd99', '#ffffff'], size: 3, gravity: -20 });
        g.addShake(3);
        break;

      case 'fury':
        // 狂怒流：怒火爆发 + 火焰旋涡
        for (var fi = 0; fi < 16; fi++) {
          var fAngle = (fi / 16) * Math.PI * 2;
          this.spawn(x, y, {
            count: 2, speed: 180, life: 400, colors: ['#ff0044', '#ff4400', '#ff8800'], size: 3.5, angle: fAngle, gravity: -20
          });
        }
        this.spawn(x, y, { count: 15, speed: 60, life: 500, colors: ['#ff0044', '#cc0033', '#ff4400'], size: 5, gravity: -40 });
        g.addShake(7);
        this.screenFlash('#ff0044', 120);
        break;

      case 'luck':
        // 幸运流：四叶草粒子 + 金币爆发
        for (var li = 0; li < 4; li++) {
          var lAngle = (li / 4) * Math.PI * 2 + Math.PI / 4;
          var lx = x + Math.cos(lAngle) * 30;
          var ly = y + Math.sin(lAngle) * 30;
          this.spawn(lx, ly, {
            count: 5, speed: 80, life: 600, colors: ['#44ff44', '#88ff88', '#ffff00'], size: 3, gravity: -25
          });
        }
        this.spawn(x, y, { count: 20, speed: 120, life: 500, colors: ['#44ff44', '#ffff00', '#ffffff'], size: 2.5, gravity: -30 });
        g.addShake(4);
        break;

      case 'sonic':
        // 音波流：音波冲击环 + 震荡波
        this._spawnReactionRing(x, y, '#ff88ff', 150);
        this._spawnReactionRing(x, y, '#ff88ff', 120);
        this.spawn(x, y, { count: 25, speed: 200, life: 400, colors: ['#ff88ff', '#ffaaff', '#ffffff'], size: 2.5, gravity: 0 });
        g.addShake(10);
        this.screenFlash('#ff88ff', 100);
        break;

      case 'minion':
        // 魔仆流：魔仆召唤阵 + 鲜血之球
        for (var moi = 0; moi < 6; moi++) {
          var moAngle = (moi / 6) * Math.PI * 2;
          var moDist = 50;
          var mox = x + Math.cos(moAngle) * moDist;
          var moy = y + Math.sin(moAngle) * moDist;
          this.spawn(mox, moy, {
            count: 4, speed: 50, life: 600, colors: ['#ff4488', '#cc3366', '#ff6699'], size: 3, gravity: -20
          });
        }
        this.spawn(x, y, { count: 10, speed: 30, life: 500, colors: ['#ff4488', '#cc0066'], size: 4, gravity: 40 });
        g.addShake(5);
        break;

      case 'data':
        // 数据流：数据流矩阵 + 扫描线
        for (var dai = 0; dai < 20; dai++) {
          var daAngle = Math.random() * Math.PI * 2;
          var daDist = 40 + Math.random() * 60;
          var dax = x + Math.cos(daAngle) * daDist;
          var day = y + Math.sin(daAngle) * daDist;
          var dap = g.getFromPool(g.particlePool, this._factory);
          dap.init(dax, day, {
            speed: 0, life: 500, color: '#00ffcc', size: 2, isSquare: true
          });
          dap._customUpdate = function (dt: any) {
            var t = 1 - this.life / this.maxLife;
            this.y -= 60 * dt;
            this.x += Math.sin(t * Math.PI * 6) * 2;
            this.life -= dt * 1000;
            this.alpha = Math.max(0, this.life / this.maxLife);
            if (this.life <= 0) {
              this.active = false;
              g.returnToPool(g.particlePool, this, ((window as any).GAME_CONFIG).BALANCE.MAX_PARTICLES);
              g.removeEntity(this);
            }
          };
          g.addEntity(dap);
        }
        this.spawn(x, y, { count: 8, speed: 40, life: 400, colors: ['#00ffcc', '#00ff88', '#ffffff'], size: 2, gravity: -30, isSquare: true });
        g.addShake(3);
        break;
    }
  },

  /**
   * 反应视觉的扩展环实体。
   * @param {number} x
   * @param {number} y
   * @param {string} color
   * @param {number} maxRadius
   */
  _spawnReactionRing(x: any, y: any, color: any, maxRadius: any) {
    var g = (__game());
    if (!g || !g.getFromPool || !g.particlePool) return;

    // 池化环: 通过 init() 重新初始化的真实 Particle,由内置
    // _customUpdate/_customDraw 钩子驱动,使池保持同质
    // (particlePool 必须只包含真正的 Particle 实例)。
    var ring = g.getFromPool(g.particlePool, function() { return new Particle(); });
    ring.init(x, y, { speed: 0, life: 500, size: 1, colors: [color] });
    ring.radius = 10;
    ring.maxRadius = maxRadius;
    ring._age = 0;
    ring.lifetime = 0.5;
    ring._color = color;
    ring._customUpdate = function (dt: any) {
      this._age += dt;
      this.radius += (this.maxRadius * 2) * dt;
      if (this._age >= this.lifetime) {
        this.active = false;
        var g2 = (__game());
        g2.returnToPool(g2.particlePool, this, ((window as any).GAME_CONFIG).BALANCE.MAX_PARTICLES);
        g2.removeEntity(this);
      }
    };
    ring._customDraw = function (ctx: any) {
      var alpha = 1 - (this._age / this.lifetime);
      ctx.save();
      ctx.globalAlpha = alpha * 0.6;
      ctx.strokeStyle = this._color;
      ctx.lineWidth = 2 * alpha;
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    };
    g.addEntity(ring);
  }
  };
  return system;
})();

/** 兼容：部分 legacy 代码用 `new window.Particle()` 直接构造。 */
export { Particle as default };
