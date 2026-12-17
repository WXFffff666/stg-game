/**
 * 子弹与弹道系统。
 *
 * TS 化说明（v3.1.20）：原先在 src/legacy/bullets.js（3595 行）。
 *
 * 迁移方式：**程序化转换，不手写**（见 tools/migrate-bullets.mjs）。
 * 含 `Bullet` 类（每帧 update/draw）与 `BulletPatterns`（102 个弹道生成
 * 函数）。手写重排等于重写全部弹道行为，参数抄错会让某个武器手感变样且
 * 难以定位。脚本只做类型声明与导出，**方法体未改**。
 *
 * 运行时依赖（game / ParticleSystem / homingTargets / GAME_CONFIG）全部收敛到
 * `__deps()` 这一个取用点。这不是偷懒 —— 这些调用正是"深耦合"的部分，
 * 现在抽接口会改动 30 多处调用语义；真正的解法是 ARCHITECTURE-v4 §9 的
 * 换心阶段。收敛到单点后，那次替换只需改一处。
 *
 * 设计约束（不得改变）：
 *   - 子弹走对象池，`_deactivate()` 开头有 `if (!this.active) return`
 *   - enemyBullet 与 playerBullet 的绘制层不同（见 layer-table）
 *   - 拖尾粒子由 ParticleSystem 产生，不在本模块维护生命周期
 */

/**
 * 运行时依赖的单一取用点。
 *
 * 为什么包一层：这些是 legacy 注入的全局（window.*），TS 的 Window 类型里
 * 没有它们，直接访问会报错。包一层既满足类型检查，也把"全局耦合"集中到
 * 一个可搜索、可替换的点。
 */
function __deps(): {
  game: any;
  particles: any;
  homing: any;
  config: any;
  Particle: any;
} {
  const w = window as unknown as Record<string, any>;
  return {
    game: w.game,
    particles: w.ParticleSystem,
    homing: w.homingTargets,
    config: w.GAME_CONFIG,
    // Bullet 构造拖尾时会直接 new Particle()，同属运行时依赖
    Particle: w.Particle,
  };
}

export class Bullet {
  // ---- 基础状态 ----
  x = 0;
  y = 0;
  vx = 0;
  vy = 0;
  damage = 0;
  speed = 0;
  size = 0;
  color = '#ffffff';
  trailColor = '#88aaff';
  lifetime = 0;
  active = false;
  category = 'playerBullet';
  hitRadius = 0;
  pierceCount = 0;
  homingTarget: any = null;
  homingStrength = 0;
  // T18 seek-field
  _seekVec = { x: 0, y: 0 };
  _retargetTimer = 0;
  drawLayer = 4;
  // 回旋镖
  originX = 0;
  originY = 0;
  range = -1;
  // 其余字段由 setup() 动态写入
  [k: string]: any;

  constructor(props?: any) {
    this.setup(props || {});
  }

  /**
   * 重置/重新初始化子弹以供对象池复用。
   * 构造函数与对象池工厂都会调用。
   */
  setup(props: any) {
    this.x              = props.x              || 0;
    this.y              = props.y              || 0;
    this.vx             = props.vx             || 0;
    this.vy             = props.vy             || 0;
    this.damage         = props.damage         || 10;
    this.speed          = props.speed          || 300;
    this.size           = props.size           || 4;
    this.color          = props.color          || '#ffffff';
    this.trailColor     = props.trailColor     || '#88aaff';
    this.lifetime       = props.lifetime       || 5;
    this.active         = true;
    this.category       = props.category       || 'playerBullet';
    this.hitRadius      = props.hitRadius      || this.size * 0.8;
    this.pierceCount    = typeof props.pierceCount === 'number' ? props.pierceCount : 0;
    this.homingTarget   = props.homingTarget   || null;
    this.homingStrength = props.homingStrength || 0;

    // T18 seek-field: 预分配读向量 scratch 与全扫回退节流(零每帧分配)
    this._seekVec       = { x: 0, y: 0 };
    this._retargetTimer = 0;
    this.drawLayer      = typeof props.drawLayer === 'number'
      ? props.drawLayer
      : (this.category === 'enemyBullet' ? 5 : 4);

    // 回旋镖支持
    this.originX         = typeof props.originX === 'number' ? props.originX : this.x;
    this.originY         = typeof props.originY === 'number' ? props.originY : this.y;
    this.range           = props.range           || -1;
    this.reversed        = false;
    this._traveledDist   = 0;

    // 波形支持
    this.amplitude       = props.amplitude || 0;
    this.frequency       = props.frequency || 0;
    this._waveTime       = 0;

    // 爆炸支持
    this.explosionRadius = props.explosionRadius || 0;
    this._exploded       = false;

    // 重力井支持
    this.wellRadius      = props.wellRadius      || 0;
    this.pullForce       = props.pullForce        || 0;

    // 虚空裂隙 / 斩杀支持
    this.executeThreshold = props.executeThreshold || 0;

    // 拖尾计时
    this._trailTimer     = 0;
    this._trailInterval  = 0.09;

    // 年龄
    this._age = 0;

    // 用于命中追踪的 ID(防止同帧多次命中)
    this._hitTargets = null;

    // 武器/元素效果属性(对象池复用时必须重置)
    this.slowAmount       = props.slowAmount       || 0;
    this.slowDuration     = props.slowDuration     || 0;
    this.freezeChance     = props.freezeChance     || 0;
    this.freezeDuration   = props.freezeDuration   || 0;
    this.burnDamage       = props.burnDamage       || 0;
    this.burnDuration     = props.burnDuration     || 0;
    this.chainCount       = props.chainCount       || 0;
    this.chainRange       = props.chainRange       || 0;
    this.chainDamage      = props.chainDamage      || 0;
    this.factionId        = props.factionId        || null;
    this.weaponId         = props.weaponId         || null;
    this.element          = props.element          || null;
    this.bounceCount      = typeof props.bounceCount === 'number' ? props.bounceCount : 0;
    this.bounceRetention  = typeof props.bounceRetention === 'number' ? props.bounceRetention : 0;
    this._wallBouncesLeft = typeof props.wallBounces === 'number' ? Math.max(0, props.wallBounces) : 0;
    this._chainHit        = false;
    this._keepAliveAfterHit = false;
  }

  // ============================================================
  //  更新
  // ============================================================
  update(dt: any) {
    if (!this.active) return;

    this._age += dt;

    // --- 寿命到期 ---
    if (this.lifetime > 0 && this._age >= this.lifetime) {
      this._onExpire();
      this._deactivate();
      return;
    }

    // --- 逐帧命中追踪(复用 Set,不逐帧分配) ---
    if (this.pierceCount > 0) {
      if (!this._hitTargets) this._hitTargets = new Set();
      else this._hitTargets.clear();
    }

    // --- 追踪: 共享全局目标 + 反向寻敌场 O(1) 读 + 网格兜底(无逐子弹每帧扫描) ---
    if (this.homingStrength > 0) {
      if (!this.homingTarget || !this.homingTarget.active) {
        var htm = (__deps().homing);
        if (htm) {
          this.homingTarget = htm.getTarget();
          if (!this.homingTarget) {
            // 反向寻敌场(T18): O(1) 读格,按场向量转向,不逐弹每帧全扫
            var sv = htm.fieldVectorAt(this.x, this.y, this._seekVec);
            if (sv.x !== 0 || sv.y !== 0) {
              const fx = sv.x * this.speed;
              const fy = sv.y * this.speed;
              this.vx += (fx - this.vx) * this.homingStrength;
              this.vy += (fy - this.vy) * this.homingStrength;
            } else if (--this._retargetTimer <= 0) {
              // 场空/全灭: 降频全扫回退(≤ 1 次/15 帧/弹)
              this._retargetTimer = 15;
              this.homingTarget = htm.findNearestTo(this.x, this.y, 400);
            }
          }
        }
      }
      if (this.homingTarget && this.homingTarget.active) {
        const dx = this.homingTarget.x - this.x;
        const dy = this.homingTarget.y - this.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        const tx = (dx / dist) * this.speed;
        const ty = (dy / dist) * this.speed;
        this.vx += (tx - this.vx) * this.homingStrength;
        this.vy += (ty - this.vy) * this.homingStrength;
      }
    }

    // 为距离追踪存储先前位置
    const prevX = this.x;
    const prevY = this.y;

    // --- 波形移动 ---
    if (this.amplitude > 0 && this.frequency > 0) {
      this._waveTime += dt;

      // 使用存储的基础角度;若无,则从当前 vx/vy 推导
      const baseAngle = this._waveBaseAngle !== undefined
        ? this._waveBaseAngle
        : Math.atan2(this.vy, this.vx);
      if (this._waveBaseAngle === undefined) {
        this._waveBaseAngle = baseAngle;
      }

      // 沿基础方向以恒定速度推进
      const baseDist = this.speed * this._waveTime;
      // 垂直偏移
      const perpAngle = baseAngle + Math.PI / 2;
      const offset = Math.sin(this._waveTime * this.frequency) * this.amplitude;

      this.x = this.originX + Math.cos(baseAngle) * baseDist + Math.cos(perpAngle) * offset;
      this.y = this.originY + Math.sin(baseAngle) * baseDist + Math.sin(perpAngle) * offset;
    } else {
      // 标准速度移动
      this.x += this.vx * dt;
      this.y += this.vy * dt;
    }

    // --- 已移动距离(用于回旋镖/一般追踪) ---
    const dxMoved = this.x - prevX;
    const dyMoved = this.y - prevY;
    this._traveledDist += Math.sqrt(dxMoved * dxMoved + dyMoved * dyMoved);

    // --- 重力井: 将敌人吸向此子弹(空间网格窄相查询) ---
    if (this.wellRadius && this.pullForce) {
      var nearby = this._getNearbyEnemies(this.x, this.y, this.wellRadius);
      for (var i = 0; i < nearby.length; i++) {
        var e = nearby[i];
        if (!e.active) continue;
        var dx = this.x - e.x;
        var dy = this.y - e.y;
        var dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < this.wellRadius && dist > 5) {
          var pull = this.pullForce * (1 - dist / this.wellRadius);
          e.x += (dx / dist) * pull * dt;
          e.y += (dy / dist) * pull * dt;
        }
      }
    }

    // --- 回旋镖前进 -> 折返 ---
    if (this.range > 0 && !this.reversed && this._traveledDist >= this.range) {
      this.reversed = true;
      this.vx = -this.vx;
      this.vy = -this.vy;

      // 若为波形,翻转波形基础角度并重置原点/时间
      if (this._waveBaseAngle !== undefined) {
        this._waveBaseAngle += Math.PI;
        this._waveTime = 0;
        this.originX = this.x;
        this.originY = this.y;
      }
    }

    // --- 回旋镖返回 -> 失效 ---
    if (this.range > 0 && this.reversed && this._traveledDist >= this.range * 2) {
      this._deactivate();
      return;
    }

    // --- 拖尾粒子 ---
    this._trailTimer += dt;
    var trailInterval = this._trailInterval;
    if (this.homingStrength > 0) {
      var gq = (__deps().game) && (__deps().game).effectsQuality;
      if ((__deps().game) && (__deps().game).lowPerfMode) trailInterval = 0.18;
      else if (gq === 'low') trailInterval = 0.14;
      else if (gq === 'high') trailInterval = 0.07;
    }
    // 实体预算: 屏幕拥挤(>600 实体)时拖尾频率减半
    if ((__deps().game) && (__deps().game).entities.length > 600) trailInterval *= 2;
    if (this._trailTimer >= trailInterval) {
      this._trailTimer -= trailInterval;
      this._emitTrail();
    }

    // --- 越界 ---
    if (
      this.x < -50 || this.x > (__deps().game).width + 50 ||
      this.y < -50 || this.y > (__deps().game).height + 50
    ) {
      // 碰边反弹: 反转越界方向并衰减伤害(墙反弹上限 1 次保平衡),
      // 反弹次数耗尽后与普通子弹一致失效。
      if (this.bounceCount > 0 && this._wallBouncesLeft > 0) {
        if (this.x < 0 || this.x > (__deps().game).width) {
          this.vx = -this.vx;
          this.x = Math.max(0, Math.min((__deps().game).width, this.x));
        } else {
          this.vy = -this.vy;
          this.y = Math.max(0, Math.min((__deps().game).height, this.y));
        }
        this._wallBouncesLeft--;
        this.bounceCount--;
        this.damage = Math.max(1, Math.floor(this.damage * 0.7));
      } else {
        this._deactivate();
      }
    }
  }

  // ============================================================
  //  绘制 — 每种武器类型独有的视觉
  // ============================================================
  draw(ctx: any) {
    if (!this.active) return;

    ctx.save();

    // 玩家子弹使用柔和叠加混合(适度降透明度避免遮挡敌弹视线)
    if (this.category === 'playerBullet') {
      var g = (__deps().game);
      ctx.globalAlpha = 0.84;
      if (!g || g.effectsQuality !== 'low') {
        ctx.globalCompositeOperation = 'lighter';
      }
    }

    // --- 手里剑: 旋转星形 ---
    if (this.rotationSpeed) {
      this._drawShuriken(ctx);
      ctx.restore();
      return;
    }

    // --- 火焰: 闪烁火球 ---
    if (this.pierceCount >= 1 && this.size >= 7 && this.lifetime <= 0.6) {
      this._drawFlame(ctx);
      ctx.restore();
      return;
    }

    // --- 冰晶: 晶体形状 ---
    if (this.slowAmount) {
      this._drawIceShard(ctx);
      ctx.restore();
      return;
    }

    // --- 闪电: 电弧 ---
    if (this.chainCount && this.chainRange) {
      this._drawLightningBolt(ctx);
      ctx.restore();
      return;
    }

    // --- 光子束: 宽阔发光光束 ---
    if (this.hitRadius >= 7 && this.pierceCount >= 10) {
      this._drawPhotonBeam(ctx);
      ctx.restore();
      return;
    }

    // --- 虚空裂隙: 暗色旋转漩涡 ---
    if (this.executeThreshold) {
      this._drawVoidRift(ctx);
      ctx.restore();
      return;
    }

    // --- 重力井: 引力环 ---
    if (this.wellRadius && this.pullForce) {
      this._drawGravityWell(ctx);
      ctx.restore();
      return;
    }

    // --- 爆炸弹: 脉动炸弹 ---
    if (this.explosionRadius > 0 && !this.homingStrength) {
      this._drawExplosive(ctx);
      ctx.restore();
      return;
    }

    // --- 追踪导弹: 带烟迹的追踪 ---
    if (this.homingStrength > 0 && this.explosionRadius > 0) {
      this._drawMissile(ctx);
      ctx.restore();
      return;
    }

    // --- 追踪子弹: 发光追踪器 ---
    if (this.homingStrength > 0) {
      this._drawHoming(ctx);
      ctx.restore();
      return;
    }

    // --- 回旋镖: 旋转折返 ---
    if (this.range > 0) {
      this._drawBoomerang(ctx);
      ctx.restore();
      return;
    }

    // --- 激光: 细而快的光束 ---
    if (this.speed >= 1000 && this.size <= 2.5) {
      this._drawLaser(ctx);
      ctx.restore();
      return;
    }

    // --- 针弹: 微小穿刺飞镖 ---
    if (this.pierceCount > 0 && this.size <= 2) {
      this._drawNeedle(ctx);
      ctx.restore();
      return;
    }

    // --- 穿透/等离子: 穿刺螺栓 ---
    if (this.pierceCount > 0) {
      this._drawPierce(ctx);
      ctx.restore();
      return;
    }

    // --- 波形: 正弦发光 ---
    if (this.amplitude > 0 && this.frequency > 0) {
      this._drawWave(ctx);
      ctx.restore();
      return;
    }

    // --- 默认: 标准圆形子弹 ---
    this._drawDefault(ctx);

    ctx.restore();
  }

  // ============================================================
  //  绘制辅助 — 独特武器视觉
  // ============================================================

  _drawDefault(ctx: any) {
    // v3.7 敌方弹幕高对比度外描边 + 实心高光核（杜绝被背景或己方特效吞没）
    if (this.category === 'enemyBullet') {
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.size + 1.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(12, 4, 24, 0.78)';
      ctx.fill();
    }

    // 主弹体
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
    ctx.fillStyle = this.color;
    ctx.fill();

    // 内部明亮核心
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size * (this.category === 'enemyBullet' ? 0.58 : 0.5), 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }

  _drawShuriken(ctx: any) {
    var r = this.size;
    var points = 4;
    var inner = r * 0.4;
    ctx.translate(this.x, this.y);
    ctx.rotate((this._age || 0) * (this.rotationSpeed || 8));
    ctx.beginPath();
    for (var i = 0; i < points * 2; i++) {
      var radius = i % 2 === 0 ? r : inner;
      var angle = (i * Math.PI) / points;
      var px = Math.cos(angle) * radius;
      var py = Math.sin(angle) * radius;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = this.color;
    ctx.fill();
    // 中心发光
    ctx.beginPath();
    ctx.arc(0, 0, inner * 0.6, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }

  _drawFlame(ctx: any) {
    var flicker = 0.8 + Math.random() * 0.4;
    var r = this.size * flicker;
    // 外层火焰(橙/红)
    ctx.beginPath();
    ctx.arc(this.x, this.y, r, 0, Math.PI * 2);
    ctx.fillStyle = this.color;
    ctx.fill();
    // 中层火焰(黄)
    ctx.beginPath();
    ctx.arc(this.x, this.y, r * 0.65, 0, Math.PI * 2);
    ctx.fillStyle = '#ffcc00';
    ctx.fill();
    // 核心(白)
    ctx.beginPath();
    ctx.arc(this.x, this.y, r * 0.3, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }

  _drawIceShard(ctx: any) {
    var r = this.size;
    ctx.translate(this.x, this.y);
    var angle = Math.atan2(this.vy, this.vx);
    ctx.rotate(angle);
    // 菱形/晶体形状
    ctx.beginPath();
    ctx.moveTo(r * 1.5, 0);
    ctx.lineTo(0, r * 0.6);
    ctx.lineTo(-r * 0.8, 0);
    ctx.lineTo(0, -r * 0.6);
    ctx.closePath();
    ctx.fillStyle = this.color;
    ctx.fill();
    // 内部光泽
    ctx.beginPath();
    ctx.moveTo(r * 0.8, 0);
    ctx.lineTo(0, r * 0.25);
    ctx.lineTo(-r * 0.3, 0);
    ctx.lineTo(0, -r * 0.25);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }

  _drawLightningBolt(ctx: any) {
    var r = this.size;
    // 电光
    ctx.beginPath();
    ctx.arc(this.x, this.y, r * 2.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 100, 0.2)';
    ctx.fill();
    // 核心闪电
    ctx.beginPath();
    ctx.arc(this.x, this.y, r, 0, Math.PI * 2);
    ctx.fillStyle = this.color;
    ctx.fill();
    // 明亮中心
    ctx.beginPath();
    ctx.arc(this.x, this.y, r * 0.4, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    // 随机火花偏移
    for (var i = 0; i < 3; i++) {
      var sx = this.x + (Math.random() - 0.5) * r * 4;
      var sy = this.y + (Math.random() - 0.5) * r * 4;
      ctx.beginPath();
      ctx.arc(sx, sy, 1, 0, Math.PI * 2);
      ctx.fillStyle = '#ffff88';
      ctx.fill();
    }
  }

  _drawPhotonBeam(ctx: any) {
    var w = this.hitRadius || 8;
    ctx.translate(this.x, this.y);
    var angle = Math.atan2(this.vy, this.vx);
    ctx.rotate(angle);
    // 宽阔光束矩形
    ctx.fillStyle = this.color;
    ctx.globalAlpha = 0.6;
    ctx.fillRect(-w, -w * 0.5, w * 2, w);
    // 明亮核心线
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-w, -w * 0.15, w * 2, w * 0.3);
  }

  _drawVoidRift(ctx: any) {
    var r = this.size;
    var pulse = 0.85 + Math.sin((this._age || 0) * 12) * 0.15;
    // 暗色外环
    ctx.beginPath();
    ctx.arc(this.x, this.y, r * pulse * 1.6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(68, 0, 136, 0.4)';
    ctx.fill();
    // 紫色核心
    ctx.beginPath();
    ctx.arc(this.x, this.y, r * pulse, 0, Math.PI * 2);
    ctx.fillStyle = this.color;
    ctx.fill();
    // 明亮中心点
    ctx.beginPath();
    ctx.arc(this.x, this.y, r * 0.3, 0, Math.PI * 2);
    ctx.fillStyle = '#cc88ff';
    ctx.fill();
  }

  _drawGravityWell(ctx: any) {
    var r = this.size;
    var t = (this._age || 0) * 3;
    // 同心引力环
    for (var i = 0; i < 3; i++) {
      var ringR = r * (1.5 + i * 0.8) + Math.sin(t + i) * 2;
      ctx.beginPath();
      ctx.arc(this.x, this.y, ringR, 0, Math.PI * 2);
      ctx.strokeStyle = this.color;
      ctx.globalAlpha = 0.3 - i * 0.08;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // 核心
    ctx.beginPath();
    ctx.arc(this.x, this.y, r, 0, Math.PI * 2);
    ctx.fillStyle = this.color;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(this.x, this.y, r * 0.4, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }

  _drawExplosive(ctx: any) {
    var r = this.size;
    var pulse = 1 + Math.sin((this._age || 0) * 10) * 0.15;
    // 外部警告发光
    ctx.beginPath();
    ctx.arc(this.x, this.y, r * pulse * 1.4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 68, 68, 0.3)';
    ctx.fill();
    // 主体
    ctx.beginPath();
    ctx.arc(this.x, this.y, r * pulse, 0, Math.PI * 2);
    ctx.fillStyle = this.color;
    ctx.fill();
    // 引线火花
    ctx.beginPath();
    ctx.arc(this.x, this.y - r * 0.8, 2, 0, Math.PI * 2);
    ctx.fillStyle = '#ffff00';
    ctx.fill();
  }

  _drawMissile(ctx: any) {
    var r = this.size;
    ctx.translate(this.x, this.y);
    var angle = Math.atan2(this.vy, this.vx);
    ctx.rotate(angle);
    // 导弹主体(拉长)
    ctx.fillStyle = this.color;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.3, r * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // 弹头锥
    ctx.fillStyle = '#ffcc00';
    ctx.beginPath();
    ctx.moveTo(r * 1.3, 0);
    ctx.lineTo(r * 0.8, -r * 0.3);
    ctx.lineTo(r * 0.8, r * 0.3);
    ctx.closePath();
    ctx.fill();
    // 排气
    ctx.fillStyle = '#ff4400';
    ctx.beginPath();
    ctx.arc(-r * 1.2, 0, r * 0.35, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawHoming(ctx: any) {
    var r = this.size;
    // 追踪发光
    ctx.beginPath();
    ctx.arc(this.x, this.y, r * 1.8, 0, Math.PI * 2);
    ctx.fillStyle = this.color;
    ctx.globalAlpha = 0.2;
    ctx.fill();
    ctx.globalAlpha = 1;
    // 核心
    ctx.beginPath();
    ctx.arc(this.x, this.y, r, 0, Math.PI * 2);
    ctx.fillStyle = this.color;
    ctx.fill();
    // 中心
    ctx.beginPath();
    ctx.arc(this.x, this.y, r * 0.4, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }

  _drawBoomerang(ctx: any) {
    var r = this.size;
    ctx.translate(this.x, this.y);
    ctx.rotate((this._age || 0) * 10);
    // V 形回旋镖
    ctx.strokeStyle = this.color;
    ctx.lineWidth = r * 0.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-r, -r * 0.6);
    ctx.lineTo(0, 0);
    ctx.lineTo(-r, r * 0.6);
    ctx.stroke();
    // 中心发光
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }

  _drawLaser(ctx: any) {
    // 细长光束
    ctx.translate(this.x, this.y);
    var angle = Math.atan2(this.vy, this.vx);
    ctx.rotate(angle);
    // 发光
    ctx.fillStyle = this.color;
    ctx.globalAlpha = 0.4;
    ctx.fillRect(-2, -this.size * 2, 4, this.size * 4);
    // 核心线
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-1, -this.size * 3, 2, this.size * 6);
  }

  _drawNeedle(ctx: any) {
    // 微小快速飞镖
    ctx.translate(this.x, this.y);
    var angle = Math.atan2(this.vy, this.vx);
    ctx.rotate(angle);
    ctx.fillStyle = this.color;
    ctx.beginPath();
    ctx.moveTo(this.size * 3, 0);
    ctx.lineTo(-this.size, -this.size * 0.4);
    ctx.lineTo(-this.size, this.size * 0.4);
    ctx.closePath();
    ctx.fill();
  }

  _drawPierce(ctx: any) {
    var r = this.size;
    // 拉长穿刺螺栓
    ctx.translate(this.x, this.y);
    var angle = Math.atan2(this.vy, this.vx);
    ctx.rotate(angle);
    // 外发光
    ctx.fillStyle = this.color;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.5, r * 0.6, 0, 0, Math.PI * 2);
    ctx.fill();
    // 核心
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.8, r * 0.3, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawWave(ctx: any) {
    var r = this.size;
    var pulse = 1 + Math.sin((this._age || 0) * 8) * 0.2;
    // 振荡发光
    ctx.beginPath();
    ctx.arc(this.x, this.y, r * pulse * 1.5, 0, Math.PI * 2);
    ctx.fillStyle = this.color;
    ctx.globalAlpha = 0.3;
    ctx.fill();
    // 核心
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(this.x, this.y, r * pulse, 0, Math.PI * 2);
    ctx.fillStyle = this.color;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(this.x, this.y, r * 0.4, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
  }

  // ============================================================
  //  拖尾粒子
  // ============================================================
  _emitTrail() {
    var game = (__deps().game);
    // 粒子预算: 对象池 50% 满时暂停拖尾(收紧上限,缓解高速开火下残影饱和残留)
    if (game.particles.length >= (__deps().config).BALANCE.MAX_PARTICLES * 0.5) return;

    // 使用粒子对象池而非新建对象(防止 GC 压力)
    var p = game.getFromPool(game.particlePool, function() { return new (__deps().Particle)(); });
    if (!p) return;

    p.x = this.x;
    p.y = this.y;
    p.vx = (Math.random() - 0.5) * 30;
    p.vy = (Math.random() - 0.5) * 30;
    p.size = this.size * 0.45;
    p.color = this.trailColor;
    p.life = 150; // 毫秒
    p.maxLife = 150;
    p.alpha = 1;
    p.gravity = 0;
    p.rotation = 0;
    p.rotationSpeed = 0;
    p.active = true;
    p.category = 'particle';
    p.drawLayer = this.drawLayer;
    p.hitRadius = 0;
    p.isSquare = false;
    p._customDraw = null;
    p._customUpdate = null;
    p._data = null;
    game.addEntity(p);
  }

  // ============================================================
  //  命中处理
  // ============================================================

  /**
   * 碰撞系统在此子弹命中目标时调用。
   * @param {Object} target - 被命中的实体
   * @returns {boolean} 子弹被销毁返回 true,继续飞行返回 false
   */
  onHit(target: any) {
    // 虚空裂隙斩杀: 低于 HP 阈值的敌人秒杀
    if (this.executeThreshold && target.hp && target.maxHp &&
        target.hp / target.maxHp < this.executeThreshold) {
      target.takeDamage(9999);
    }

    // 冰/霜: 减速 + 几率冰冻
    if (this.slowAmount && this.slowDuration && target) {
      target.slowAmount = Math.max(target.slowAmount || 0, this.slowAmount);
      target.slowTimer = Math.max(target.slowTimer || 0, this.slowDuration);
      var fChance = this.freezeChance || (this.slowAmount >= 0.45 ? 0.22 : 0);
      if (this.element === 'ice' || this.weaponId === 'frostMine' || this.weaponId === 'thunderIce') {
        fChance = Math.max(fChance, 0.18);
      }
      if (fChance > 0 && Math.random() < fChance) {
        target.frozenTimer = Math.max(target.frozenTimer || 0, this.freezeDuration || 1500);
      }
      if ((__deps().particles) && (__deps().particles).spawn) {
        (__deps().particles).spawn(target.x, target.y, {
          count: 2, speed: 20, life: 500, size: 2,
          colors: ['#88ddff', '#aaeeff']
        });
      }
    }

    // 灼烧持续伤害
    if (this.burnDamage && this.burnDuration && target) {
      target.burnDamage = this.burnDamage;
      target.burnTimer = this.burnDuration;
      target.burnDuration = this.burnDuration;
    } else if (this.size >= 7 && this.lifetime <= 0.6 && this.pierceCount >= 1 && target) {
      target.burnDamage = this.damage * 0.3;
      target.burnTimer = 2000;
      target.burnDuration = 2000;
    }

    // 中毒持续伤害
    if (this.poisonDamage && target) {
      target.poisonDamage = Math.max(target.poisonDamage || 0, this.poisonDamage);
      var pDur = this.poisonDuration || 3000;
      target.poisonTimer = Math.max(target.poisonTimer || 0, pDur);
      target.poisonDuration = pDur;
      if ((__deps().particles) && (__deps().particles).spawn) {
        (__deps().particles).spawn(target.x, target.y, {
          count: 3, speed: 25, life: 400, size: 2, colors: ['#55cc44', '#88ff66']
        });
      }
    }

    // 状态: 致盲/睡眠,来自子弹或流派修正
    if (target && this.blindChance && Math.random() < this.blindChance) {
      target._blindTimer = Math.max(target._blindTimer || 0, 2000);
    }
    if (target && this.sleepChance && Math.random() < this.sleepChance) {
      target._sleepTimer = Math.max(target._sleepTimer || 0, 2500);
      target._sleeping = true;
    }

    // 闪电: 连锁附近敌人
    if (this.chainCount && this.chainRange && !this._chainHit) {
      this._chainHit = true;
      this._doChainLightning(target);
    }

    // 穿透: 逐目标追踪,避免同帧多次命中
    if (this.pierceCount > 0) {
      if (this._hitTargets && this._hitTargets.has(target)) {
        return false; // 已命中该目标
      }
      this._hitTargets.add(target);
      this.pierceCount--;
      if (this.pierceCount <= 0) {
        // 穿透耗尽时爆炸? 在最后一次命中时施加爆炸
        if (this.explosionRadius > 0 && !this._exploded) {
          this._exploded = true;
          this._doExplosion();
        }
        this._deactivate();
        return true;
      }
      return false; // 继续穿透
    }

    // 爆炸: 首次命中即爆炸
    if (this.explosionRadius > 0 && !this._exploded) {
      this._exploded = true;
      this._doExplosion();
    }

    this._deactivate();
    return true;
  }

  /**
   * 连锁闪电: 命中主要目标后连锁附近敌人。
   * @param {Object} primaryTarget - 首个被命中的敌人
   */
  _doChainLightning(primaryTarget: any) {
    var game = (__deps().game);
    if (!game) return;

    var chainCount = this.chainCount || 4;
    var chainRange = this.chainRange || 150;
    var falloff = 0.25;
    var visited = new Set([primaryTarget]);
    var current = primaryTarget;
    var chainDmg = this.damage * (1 - falloff);
    var candidates: any[] = [];

    for (var i = 0; i < chainCount; i++) {
      if (!current) break;
      var next = null;
      var nextDistSq = Infinity;
      var rangeSq = chainRange * chainRange;

      // 半径网格查询候选(替代全量扫描;保留原活跃/距离/已命中判断)
      game._getNearbyInRadius(current.x, current.y, chainRange, 'enemy', candidates);
      for (var k = 0; k < candidates.length; k++) {
        var e = candidates[k];
        if (!e.active || visited.has(e)) continue;

        var dx = e.x - current.x;
        var dy = e.y - current.y;
        var distSq = dx * dx + dy * dy;
        if (distSq < nextDistSq && distSq < rangeSq) {
          nextDistSq = distSq;
          next = e;
        }
      }

      if (next) {
        visited.add(next);
        if (typeof next.takeDamage === 'function') {
          next.takeDamage(chainDmg);
        }
        // 生成连锁视觉
        this._spawnChainVisual(current.x, current.y, next.x, next.y);
        chainDmg *= (1 - falloff);
      }
      current = next;
    }
  }

  /**
   * 在两点之间生成闪电视觉。
   */
  _spawnChainVisual(x1: any, y1: any, x2: any, y2: any) {
    var game = (__deps().game);
    var segments = 4;
    for (var i = 0; i < segments; i++) {
      var t = (i + 0.5) / segments;
      var jitter = 6;
      var mx = x1 + (x2 - x1) * t + (Math.random() - 0.5) * jitter;
      var my = y1 + (y2 - y1) * t + (Math.random() - 0.5) * jitter;
      if (game.particles.length >= (__deps().config).BALANCE.MAX_PARTICLES) break;
      var p = game.getFromPool(game.particlePool, function() { return new (__deps().Particle)(); });
      if (!p) return;
      p.x = mx;
      p.y = my;
      p.vx = (Math.random() - 0.5) * 20;
      p.vy = (Math.random() - 0.5) * 20;
      p.size = 2 + Math.random() * 2;
      p.color = this.color || '#ffff44';
      p.life = 200;
      p.maxLife = 200;
      p.alpha = 1;
      p.gravity = 0;
      p.rotation = 0;
      p.rotationSpeed = 0;
      p.active = true;
      p.category = 'particle';
      p.drawLayer = 6;
      p.hitRadius = 0;
      p.isSquare = true;
      p._customDraw = null;
      p._customUpdate = null;
      p._data = null;
      game.addEntity(p);
    }
  }

  // ============================================================
  //  爆炸
  // ============================================================
  _onExpire() {
    if (this.explosionRadius > 0 && !this._exploded) {
      this._exploded = true;
      this._doExplosion();
    }
  }

  _doExplosion() {
    var game = (__deps().game);
    // 玩家子弹爆炸：空间网格窄相查询，只扫爆炸半径覆盖的网格窗口，而非全部敌人；
    // 敌方子弹爆炸只针对玩家，玩家不在网格内，保持原全量扫描（玩家数量极少）
    var targets = (this.category === 'playerBullet')
      ? this._getNearbyEnemies(this.x, this.y, this.explosionRadius)
      : game.players;

    for (var i = targets.length - 1; i >= 0; i--) {
      var t = targets[i];
      if (!t.active) continue;
      var dx = t.x - this.x;
      var dy = t.y - this.y;
      var dist = Math.sqrt(dx * dx + dy * dy);
      var hitR = t.hitRadius !== undefined ? t.hitRadius : (t.size || 16);
      if (dist < this.explosionRadius + hitR) {
        if (t.takeDamage) {
          t.takeDamage(this.damage);
        }
      }
    }

    // Explosion particles — 走对象池，避免 GC 尖峰
    if ((__deps().particles) && game.particles.length < (__deps().config).BALANCE.MAX_PARTICLES) {
      (__deps().particles).spawn(this.x, this.y, (__deps().config).PARTICLE_PRESETS.smallExplosion);
    }
  }

  // ============================================================
  //  SPATIAL GRID QUERY（空间网格窄相查询）
  // ============================================================

  /**
   * 收集 (x, y) 附近 radius 范围内的活跃敌人。
   * 敌人已由 core.js `_buildCollisionGrid` 放入 16×24 碰撞网格；
   * 这里按半径计算覆盖的网格行列窗口，只扫描窗口内的格子，
   * 将 game.enemies 全量遍历降为 O(窗口内格子 × 格内敌人数)。
   * 窗口加一个格子余量，保证 `explosionRadius + hitRadius` 外沿不被截断。
   * @param {number} x - 查询中心 x
   * @param {number} y - 查询中心 y
   * @param {number} radius - 查询半径（px）
   * @returns {Array} 敌人实体列表（复用本实例 scratch，仅限本次同步消费）
   */
  _getNearbyEnemies(x: any, y: any, radius: any) {
    var game = (__deps().game);
    var out = this._nearbyEnemiesScratch || (this._nearbyEnemiesScratch = []);
    out.length = 0;
    var cellW = game.gridCellW;
    var cellH = game.gridCellH;
    var margin = Math.max(cellW, cellH);
    var minCol = Math.max(0, Math.floor((x - radius - margin) / cellW));
    var maxCol = Math.min(game.gridCols - 1, Math.floor((x + radius + margin) / cellW));
    var minRow = Math.max(0, Math.floor((y - radius - margin) / cellH));
    var maxRow = Math.min(game.gridRows - 1, Math.floor((y + radius + margin) / cellH));
    for (var r = minRow; r <= maxRow; r++) {
      for (var c = minCol; c <= maxCol; c++) {
        var cell = game.collisionGrid[r * game.gridCols + c];
        for (var i = 0; i < cell.length; i++) {
          var ent = cell[i];
          if (ent.category === 'enemy') out.push(ent);
        }
      }
    }
    return out;
  }

  // ============================================================
  //  失效与归还对象池
  // ============================================================
  _deactivate() {
    if (!this.active) return;
    this.active = false;

    // 清除引用防止泄漏
    this.homingTarget = null;
    this._hitTargets = null;

    (__deps().game).removeEntity(this);
    (__deps().game).returnToPool((__deps().game).bulletPool, this, 600);
  }
}


/**
 * 弹道生成器集合（102 个函数）。
 *
 * ⚠️ 刻意标注为 `Record<string, any>` 而不是让它推断：
 *   这些方法互相调用（`this._create()` / `this._bulletCtx`），并会往
 *   `this` 上挂临时状态。让 TS 推断会产生 900+ 个 "Property does not exist"
 *   与隐式 any 错误 —— 那些不是真缺陷，而是这套 legacy 代码的固有形态。
 *
 *   本轮目标是"迁移且行为不变"，精确建模留给后续按方法逐个收窄
 *   （届时每个方法可以有自己的入参/返回类型，而对象本身仍是宽松容器）。
 */
export const BulletPatterns: Record<string, any> = {


  // ----------------------------------------------------------
  //  辅助
  // ----------------------------------------------------------

  /**
   * 内部: 从对象池创建给定属性的子弹并加入游戏。
   * 返回子弹(已激活并注册)。
   */
  _create: function(props: any) {
    // WeaponManager._fireWeapon 注入的单次开火上下文 — 在单个同步
    // 开火调用中设置并清除,因此绝不在帧间或不同武器间泄漏。
    // 仅应用于玩家子弹。
    var ctx = this._bulletCtx;
    if (ctx && props.category === 'playerBullet') {
      // 注入流派修正;若 props 已显式设置这些值则跳过
      var fm = ctx.factionMods;
      if (fm) {
        if (fm.chainCount !== undefined   && props.chainCount === undefined)   props.chainCount   = fm.chainCount;
        if (fm.chainRange !== undefined   && props.chainRange === undefined)   props.chainRange   = fm.chainRange;
        if (fm.chainDamage !== undefined  && props.chainDamage === undefined)  props.chainDamage  = fm.chainDamage;
        if (fm.slowAmount !== undefined   && props.slowAmount === undefined)   props.slowAmount   = fm.slowAmount;
        if (fm.slowDuration !== undefined && props.slowDuration === undefined) props.slowDuration = fm.slowDuration;
        if (fm.burnDamage !== undefined   && props.burnDamage === undefined)   props.burnDamage   = fm.burnDamage;
        if (fm.burnDuration !== undefined && props.burnDuration === undefined) props.burnDuration = fm.burnDuration;
        if (fm.poisonDamage !== undefined && props.poisonDamage === undefined) props.poisonDamage = fm.poisonDamage;
        if (fm.poisonDuration !== undefined && props.poisonDuration === undefined) props.poisonDuration = fm.poisonDuration;
        if (fm.executeThreshold !== undefined && props.executeThreshold === undefined) props.executeThreshold = fm.executeThreshold;
        if (fm.knockbackForce !== undefined  && props.knockbackForce === undefined)  props.knockbackForce  = fm.knockbackForce;
        if (fm.gravityPull !== undefined   && props.pullForce === undefined && props.wellRadius === undefined) {
          props.pullForce = fm.gravityPull;
          props.wellRadius = 100;
        }
        if (fm.lifesteal !== undefined     && props.lifesteal === undefined)     props.lifesteal     = fm.lifesteal;
        if (fm.blindChance !== undefined   && props.blindChance === undefined)   props.blindChance   = fm.blindChance;
        if (fm.sleepChance !== undefined   && props.sleepChance === undefined)   props.sleepChance   = fm.sleepChance;
        if (fm.tornadoChance !== undefined && props.tornadoChance === undefined) props.tornadoChance = fm.tornadoChance;
        if (fm.healOnHit !== undefined    && props.healOnHit === undefined)     props.healOnHit     = fm.healOnHit;
        if (fm.freezeChance !== undefined && props.freezeChance === undefined) props.freezeChance = fm.freezeChance;
        if (fm.bounceCount !== undefined && props.bounceCount === undefined) props.bounceCount = fm.bounceCount;
        if (fm.bounceRetention !== undefined && props.bounceRetention === undefined) props.bounceRetention = fm.bounceRetention;
        if (fm.pierceCount !== undefined && props.pierceCount === undefined) props.pierceCount = fm.pierceCount;
        if (fm.factionCritBonus !== undefined && props.factionCritBonus === undefined) props.factionCritBonus = fm.factionCritBonus;
        if (fm.critRate !== undefined && props.factionCritBonus === undefined) props.factionCritBonus = fm.critRate;
        // 为命中效果附加流派 ID
        props.factionId = ctx.factionId || null;
      }
      // 注入每武器的配置状态(来自 WEAPONS 条目的减速/灼烧/中毒/连锁等)
      var wc = ctx.weaponCfg;
      if (wc) {
        if (wc.slowAmount !== undefined && props.slowAmount === undefined) props.slowAmount = wc.slowAmount;
        if (wc.slowDuration !== undefined && props.slowDuration === undefined) props.slowDuration = wc.slowDuration;
        if (wc.burnDamage !== undefined && props.burnDamage === undefined) props.burnDamage = wc.burnDamage;
        if (wc.burnDuration !== undefined && props.burnDuration === undefined) props.burnDuration = wc.burnDuration;
        if (wc.poisonDamage !== undefined && props.poisonDamage === undefined) props.poisonDamage = wc.poisonDamage;
        if (wc.poisonDuration !== undefined && props.poisonDuration === undefined) props.poisonDuration = wc.poisonDuration;
        if (wc.executeThreshold !== undefined && props.executeThreshold === undefined) props.executeThreshold = wc.executeThreshold;
        if (wc.lifestealOnHit !== undefined && props.lifesteal === undefined) props.lifesteal = wc.lifestealOnHit;
        if (wc.lifestealPercent !== undefined && props.lifesteal === undefined) props.lifesteal = wc.lifestealPercent;
        if (wc.chainCount !== undefined && props.chainCount === undefined) props.chainCount = wc.chainCount;
        if (wc.chainRange !== undefined && props.chainRange === undefined) props.chainRange = wc.chainRange;
        if (wc.shatterDamage !== undefined && props.shatterDamage === undefined) props.shatterDamage = wc.shatterDamage;
        if (wc.shatterRadius !== undefined && props.shatterRadius === undefined) props.shatterRadius = wc.shatterRadius;
        if (wc.explosionRadius !== undefined && props.explosionRadius === undefined) props.explosionRadius = wc.explosionRadius;
      }
      if (ctx.weaponId && !props.weaponId) props.weaponId = ctx.weaponId;
      if (ctx.element && !props.element) props.element = ctx.element;
    }
    var game = (__deps().game);
    var b = game.getFromPool(game.bulletPool, function(existing: any) {
      var bullet = existing || new Bullet();
      bullet.setup(props);
      return bullet;
    });
    b.active = true;
    game.addEntity(b);
    return b;
  },

  // ----------------------------------------------------------
  //  1. normal — 沿给定角度发射的单发子弹
  // ----------------------------------------------------------
  normal: function(x: any, y: any, angle: any, speed: any, damage: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 4,
      hitRadius: 3.2,
      lifetime: 3
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  2. spread — 弧形 N 发子弹
  // ----------------------------------------------------------
  spread: function(x: any, y: any, count: any, spreadAngleDeg: any, speed: any, damage: any, color: any, trailColor: any, baseAngle: any) {
    var bullets: any[] = [];
    if (count <= 0) return bullets;

    var base = (typeof baseAngle === 'number') ? baseAngle : -Math.PI / 2;
    var spreadRad = (spreadAngleDeg || 25) * (Math.PI / 180);
    var startAngle = base - spreadRad / 2;
    var step = count > 1 ? spreadRad / (count - 1) : 0;

    for (var i = 0; i < count; i++) {
      var angle = startAngle + step * i;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 3.5,
        hitRadius: 2.8,
        lifetime: 2.5
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  2b. spreadAimed — 朝指定方向的弧形 N 发子弹
  // ----------------------------------------------------------
  spreadAimed: function(x: any, y: any, count: any, spreadAngle: any, speed: any, damage: any, baseAngle: any, color: any, trailColor: any, category: any) {
    var bullets: any[] = [];
    var isPlayer = (category === 'playerBullet');
    var startAngle = baseAngle - spreadAngle / 2;
    var step = count > 1 ? spreadAngle / (count - 1) : 0;
    for (var i = 0; i < count; i++) {
      var angle = startAngle + step * i;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor || color,
        category: isPlayer ? 'playerBullet' : 'enemyBullet',
        size: isPlayer ? 3.5 : 5,
        hitRadius: isPlayer ? 2.8 : 4,
        lifetime: isPlayer ? 2.5 : 4,
        drawLayer: isPlayer ? 4 : 5
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  3. homing — 向目标弯曲飞行的追踪弹
  // ----------------------------------------------------------
  homing: function(x: any, y: any, speed: any, damage: any, color: any, trailColor: any, target: any, homingStrength: any) {
    var str = typeof homingStrength === 'number' ? homingStrength : 0.05;
    var baseAngle = target
      ? Math.atan2(target.y - y, target.x - x)
      : -Math.PI / 2;

    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(baseAngle) * speed,
      vy: Math.sin(baseAngle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 5,
      hitRadius: 4,
      lifetime: 4,
      homingTarget: target || null,
      homingStrength: str
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  4. laser — 快速细长的子弹
  // ----------------------------------------------------------
  laser: function(x: any, y: any, speed: any, damage: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: 0,
      vy: -speed,                // 默认向上
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 2,
      hitRadius: 1.6,
      lifetime: 0.8
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  5. orbital — 从环绕位置生成的子弹
  // ----------------------------------------------------------
  orbital: function(x: any, y: any, angle: any, radius: any, speed: any, damage: any, color: any, trailColor: any) {
    var spawnX = x + Math.cos(angle) * radius;
    var spawnY = y + Math.sin(angle) * radius;
    // 方向: 从中心 (x,y) 经生成点径向向外
    var dirAngle = Math.atan2(spawnY - y, spawnX - x);

    var bullet = this._create({
      x: spawnX, y: spawnY,
      vx: Math.cos(dirAngle) * speed,
      vy: Math.sin(dirAngle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 4,
      hitRadius: 3.2,
      lifetime: 3
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  6. arc — 即时线伤害(返回命中目标数组)
  // ----------------------------------------------------------
  arc: function(x: any, y: any, target: any, damage: any, color: any, trailColor: any) {
    var game = (__deps().game);
    var hits: any[] = [];

    var lineDx = target.x - x;
    var lineDy = target.y - y;
    var lineLen = Math.sqrt(lineDx * lineDx + lineDy * lineDy);
    if (lineLen === 0) return hits;

    var lineThickness = 6; // 命中区域半宽

    // 检查线段范围内的所有敌人
    for (var i = game.enemies.length - 1; i >= 0; i--) {
      var enemy = game.enemies[i];
      if (!enemy.active) continue;

      // 线段上距敌人中心最近的点
      var ex = enemy.x - x;
      var ey = enemy.y - y;
      var t = Math.max(0, Math.min(1, (ex * lineDx + ey * lineDy) / (lineLen * lineLen)));
      var closestX = x + t * lineDx;
      var closestY = y + t * lineDy;

      var distX = enemy.x - closestX;
      var distY = enemy.y - closestY;
      var dist = Math.sqrt(distX * distX + distY * distY);

      var hitR = (enemy.hitRadius !== undefined ? enemy.hitRadius : (enemy.size || 16)) + lineThickness;
      if (dist < hitR) {
        if (enemy.takeDamage) {
          enemy.takeDamage(damage);
        }
        hits.push(enemy);
      }
    }

    // 视觉: 沿线的粒子
    var steps = 14;
    for (var j = 0; j <= steps; j++) {
      if (game.particles.length >= (__deps().config).BALANCE.MAX_PARTICLES) break;
      var t2 = j / steps;
      game.addEntity({
        x: x + lineDx * t2,
        y: y + lineDy * t2,
        vx: (Math.random() - 0.5) * 40,
        vy: (Math.random() - 0.5) * 40,
        size: 2 + Math.random() * 4,
        color: color || '#ffffff',
        lifetime: 0.15 + Math.random() * 0.2,
        active: true,
        category: 'particle',
        drawLayer: 4,
        _age: 0,

        update: function(dt: any) {
          this._age += dt;
          if (this._age >= this.lifetime || this.size <= 0.1) {
             this.active = false;
             (__deps().game).removeEntity(this);
             return;
          }
          this.x += this.vx * dt;
          this.y += this.vy * dt;
          this.size *= 0.88;
        },

        draw: function(ctx: any) {
          if (!this.active) return;
          var alpha = 1 - this._age / this.lifetime;
          ctx.globalAlpha = Math.max(0, alpha);
          ctx.fillStyle = this.color;
          ctx.beginPath();
          ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      });
    }

    return hits;
  },

  // ----------------------------------------------------------
  //  7. boomerang — 飞行 range 距离后折返的子弹
  // ----------------------------------------------------------
  boomerang: function(x: any, y: any, angle: any, speed: any, range: any, damage: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 5,
      hitRadius: 4,
      lifetime: 5,
      range: range,
      originX: x,
      originY: y
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  8. pierce — 可穿过 N 个敌人的子弹
  // ----------------------------------------------------------
  pierce: function(x: any, y: any, angle: any, speed: any, damage: any, pierceCount: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 5,
      hitRadius: 4,
      lifetime: 3,
      pierceCount: typeof pierceCount === 'number' ? pierceCount : 3
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  9. explosive — 慢速子弹,命中或死亡时爆炸
  // ----------------------------------------------------------
  explosive: function(x: any, y: any, angle: any, speed: any, damage: any, radius: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 6,
      hitRadius: 5,
      lifetime: 4,
      explosionRadius: radius || 80
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  10. wave — 正弦波形子弹
  // ----------------------------------------------------------
  wave: function(x: any, y: any, angle: any, speed: any, damage: any, amplitude: any, frequency: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 4,
      hitRadius: 3.2,
      lifetime: 4,
      amplitude: amplitude || 50,
      frequency: frequency || 6,
      originX: x,
      originY: y
    });

    // 为更新逻辑存储波形基础角度
    bullet._waveBaseAngle = angle;

    return [bullet];
  },

  // ----------------------------------------------------------
  //  11. circle — 完整 360° 圆周的 N 发子弹
  // ----------------------------------------------------------
  circle: function(x: any, y: any, count: any, speed: any, damage: any, color: any, opts: any) {
    var bullets: any[] = [];
    if (count <= 0) return bullets;

    var angleStep = (Math.PI * 2) / count;
    for (var i = 0; i < count; i++) {
      var angle = angleStep * i;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: color,
        category: 'enemyBullet',
        size: 5,
        hitRadius: 4,
        lifetime: 4,
        drawLayer: 5,
        sourceCategory: opts && opts.sourceCategory || 'normal'
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  12. aimed — 瞄准目标位置并带扩散的 N 发子弹
  // ----------------------------------------------------------
  aimed: function(x: any, y: any, count: any, targetX: any, targetY: any, speed: any, damage: any, color: any, spreadAngle: any, opts: any) {
    var bullets: any[] = [];
    if (count <= 0) return bullets;

    var baseAngle = Math.atan2(targetY - y, targetX - x);
    var spread = typeof spreadAngle === 'number' ? spreadAngle : 0;
    var spreadRad = spread * (Math.PI / 180);
    var startAngle = baseAngle - spreadRad / 2;
    var step = count > 1 ? spreadRad / (count - 1) : 0;

    for (var i = 0; i < count; i++) {
      var angle = startAngle + step * i;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: color,
        category: 'enemyBullet',
        size: 5,
        hitRadius: 4,
        lifetime: 4,
        drawLayer: 5,
        sourceCategory: opts && opts.sourceCategory || 'normal'
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  12b. down — 直线向下射击(STG 默认)
  // ----------------------------------------------------------
  down: function(x: any, y: any, count: any, speed: any, damage: any, color: any, spreadAngle: any, opts: any) {
    var targetY = y + 800;
    return this.aimed(x, y, count || 1, x, targetY, speed, damage, color, spreadAngle || 0, opts);
  },

  // ----------------------------------------------------------
  //  12c. downSpread — 向下射击的扇形弹幕
  // ----------------------------------------------------------
  downSpread: function(x: any, y: any, count: any, speed: any, damage: any, color: any, spreadAngle: any, opts: any) {
    return this.aimed(x, y, count || 3, x, y + 800, speed, damage, color, spreadAngle || 30, opts);
  },

  // ----------------------------------------------------------
  //  13. spiralOut — 扩展螺旋模式的子弹
  // ----------------------------------------------------------
  spiralOut: function(x: any, y: any, count: any, speed: any, damage: any, color: any, spreadAngle: any, opts: any) {
    var bullets: any[] = [];
    if (count <= 0) return bullets;

    // 每发子弹以递增的角度偏移发射,形成螺旋
    var offsetDeg = typeof spreadAngle === 'number' ? spreadAngle : 30;
    var offsetRad = offsetDeg * (Math.PI / 180);

    for (var i = 0; i < count; i++) {
      var angle = offsetRad * i;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: color,
        category: 'enemyBullet',
        size: 5,
        hitRadius: 4,
        lifetime: 4,
        drawLayer: 5,
        sourceCategory: opts && opts.sourceCategory || 'normal'
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  14. gravityWell — 将敌人吸向自身的子弹
  // ----------------------------------------------------------
  gravityWell: function(x: any, y: any, angle: any, speed: any, damage: any, wellRadius: any, pullForce: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 5,
      hitRadius: 4,
      lifetime: 3,
      wellRadius: wellRadius || 100,
      pullForce: pullForce || 80
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  15. voidRift — 带斩杀阈值的子弹
  // ----------------------------------------------------------
  voidRift: function(x: any, y: any, angle: any, speed: any, damage: any, executeThreshold: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 6,
      hitRadius: 5,
      lifetime: 3.5,
      pierceCount: 2,
      executeThreshold: executeThreshold || 0.1
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  16. missile — 带爆炸的追踪导弹
  // ----------------------------------------------------------
  missile: function(x: any, y: any, angle: any, speed: any, damage: any, homingStrength: any, explosionRadius: any, color: any, trailColor: any) {
    // 复用全局寻敌管理器，避免每枚导弹 O(n) 扫描
    var nearest = null;
    var htm = (__deps().homing);
    if (htm) {
      nearest = htm.getTarget() || htm.findNearestTo(x, y, 400);
    }
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 7,
      hitRadius: 6,
      lifetime: 4,
      homingStrength: homingStrength || 0.04,
      homingTarget: nearest || null,
      explosionRadius: explosionRadius || 80
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  17. needle — 快速微小的穿刺子弹
  // ----------------------------------------------------------
  needle: function(x: any, y: any, angle: any, speed: any, damage: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 1.5,
      hitRadius: 1.2,
      lifetime: 2,
      pierceCount: 2
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  18. flame — 短距离范围伤害
  // ----------------------------------------------------------
  flame: function(x: any, y: any, angle: any, speed: any, damage: any, flameLength: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    for (var i = 0; i < 3; i++) {
      var spread = (Math.random() - 0.5) * 0.4;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(angle + spread) * speed,
        vy: Math.sin(angle + spread) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 8,
        hitRadius: 6,
        lifetime: 0.5,
        pierceCount: 1
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  19. shuriken — 旋转投射物
  // ----------------------------------------------------------
  shuriken: function(x: any, y: any, angle: any, speed: any, damage: any, spinSpeed: any, pierceCount: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 5,
      hitRadius: 4,
      lifetime: 3,
      pierceCount: pierceCount || 5,
      rotationSpeed: spinSpeed || 8
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  20. lightningBolt — 连锁闪电
  // ----------------------------------------------------------
  lightningBolt: function(x: any, y: any, angle: any, speed: any, damage: any, chainCount: any, chainRange: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 2,
      hitRadius: 1.5,
      lifetime: 1.5,
      chainCount: chainCount || 4,
      chainRange: chainRange || 150,
      element: 'lightning'
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  21. iceShard — 减速敌人
  // ----------------------------------------------------------
  iceShard: function(x: any, y: any, angle: any, speed: any, damage: any, slowAmount: any, slowDuration: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 3,
      hitRadius: 2.5,
      lifetime: 3,
      slowAmount: slowAmount || 0.4,
      slowDuration: slowDuration || 2000,
      element: 'ice'
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  22. rocketBarrage — 多发火箭
  // ----------------------------------------------------------
  rocketBarrage: function(x: any, y: any, angle: any, speed: any, damage: any, rocketCount: any, explosionRadius: any, spreadAngle: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    var halfSpread = (spreadAngle || 30) * Math.PI / 180 / 2;
    for (var i = 0; i < (rocketCount || 5); i++) {
      var offset = -halfSpread + (i / ((rocketCount || 5) - 1)) * (halfSpread * 2);
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(angle + offset) * speed,
        vy: Math.sin(angle + offset) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 9,
        hitRadius: 7,
        lifetime: 4,
        explosionRadius: explosionRadius || 90
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  23. photonBeam — 连续光束
  // ----------------------------------------------------------
  photonBeam: function(x: any, y: any, angle: any, speed: any, damage: any, beamWidth: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 3,
      hitRadius: beamWidth || 8,
      lifetime: 0.8,
      pierceCount: 10
    });
    return [bullet];
  },

  // ============================================================
  //  融合武器弹道
  // ============================================================

  // ----------------------------------------------------------
  //  F1. plasmaGun — 快速穿刺等离子弹
  // ----------------------------------------------------------
  plasmaGun: function(x: any, y: any, angle: any, speed: any, damage: any, pierceCount: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 3,
      hitRadius: 2.5,
      lifetime: 2.5,
      pierceCount: pierceCount || 2
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  F2. smartSpread — 追踪扇形弹
  // ----------------------------------------------------------
  smartSpread: function(x: any, y: any, count: any, spreadAngleDeg: any, speed: any, damage: any, color: any, trailColor: any, homingStrength: any, homingRange: any, baseAngle: any) {
    var bullets: any[] = [];
    if (count <= 0) return bullets;
    var base = (typeof baseAngle === 'number') ? baseAngle : -Math.PI / 2;
    var spreadRad = (spreadAngleDeg || 30) * (Math.PI / 180);
    var startAngle = base - spreadRad / 2;
    var step = count > 1 ? spreadRad / (count - 1) : 0;

    for (var i = 0; i < count; i++) {
      var angle = startAngle + step * i;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 3.5,
        hitRadius: 2.8,
        lifetime: 3,
        homingStrength: homingStrength || 0.04,
        homingRange: homingRange || 350
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  F3. phantomBlade — 穿刺回旋镖
  // ----------------------------------------------------------
  phantomBlade: function(x: any, y: any, angle: any, speed: any, range: any, damage: any, pierceCount: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 5,
      hitRadius: 4,
      lifetime: 4,
      originX: x,
      originY: y,
      range: range || 380,
      pierceCount: pierceCount || 4
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  F4. shockwaveWep — 波形 + 爆炸
  // ----------------------------------------------------------
  shockwaveWep: function(x: any, y: any, angle: any, speed: any, damage: any, waveAmplitude: any, waveFrequency: any, explosionRadius: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 5,
      hitRadius: 4,
      lifetime: 3,
      amplitude: waveAmplitude || 4,
      frequency: waveFrequency || 0.05,
      explosionRadius: explosionRadius || 55
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  F5. plagueFlame — 穿透灼烧火焰
  // ----------------------------------------------------------
  plagueFlame: function(x: any, y: any, angle: any, speed: any, damage: any, flameLength: any, pierceCount: any, burnDamage: any, poisonDamage: any, poisonDuration: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    // 以紧密扇形发射 3 道火焰,实现瘟疫效果
    for (var i = -1; i <= 1; i++) {
      var a = angle + i * 0.08;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 6,
        hitRadius: 5,
        lifetime: (flameLength || 200) / speed + 0.3,
        pierceCount: pierceCount || 3,
        burnDamage: burnDamage || 8,
        burnDuration: 3000,
        poisonDamage: poisonDamage || 6,
        poisonDuration: poisonDuration || 3500,
        element: 'poison'
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  F6. thunderIce — 冰冻连锁闪电
  // ----------------------------------------------------------
  thunderIce: function(x: any, y: any, angle: any, speed: any, damage: any, chainCount: any, chainRange: any, slowAmount: any, slowDuration: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 3,
      hitRadius: 2.5,
      lifetime: 2,
      chainCount: chainCount || 4,
      chainRange: chainRange || 160,
      slowAmount: slowAmount || 0.5,
      slowDuration: slowDuration || 2500,
      freezeChance: 0.25,
      freezeDuration: 1800,
      element: 'ice'
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  F7. deathStorm — 追踪旋转飞刃群
  // ----------------------------------------------------------
  deathStorm: function(x: any, y: any, angle: any, speed: any, damage: any, missileCount: any, homingStrength: any, homingRange: any, spinSpeed: any, pierceCount: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    for (var i = 0; i < (missileCount || 4); i++) {
      var spreadAngle = (i - (missileCount - 1) / 2) * 0.25;
      var a = angle + spreadAngle;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 5,
        hitRadius: 4,
        lifetime: 3.5,
        homingStrength: homingStrength || 0.06,
        homingRange: homingRange || 400,
        spinSpeed: spinSpeed || 6,
        pierceCount: pierceCount || 3
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  F8. singularityBeam — 重力井 + 虚空裂隙
  // ----------------------------------------------------------
  singularityBeam: function(x: any, y: any, angle: any, speed: any, damage: any, wellRadius: any, pullForce: any, wellDamage: any, executeThreshold: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 5,
      hitRadius: 4,
      lifetime: 3,
      wellRadius: wellRadius || 120,
      pullForce: pullForce || 100,
      wellDamage: wellDamage || 12,
      executeThreshold: executeThreshold || 0.12
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  F9. clusterBomb — 创造重力井的追踪导弹
  // ----------------------------------------------------------
  clusterBomb: function(x: any, y: any, angle: any, speed: any, damage: any, missileCount: any, explosionRadius: any, homingStrength: any, wellRadius: any, pullForce: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    for (var i = 0; i < (missileCount || 3); i++) {
      var spreadAngle = (i - (missileCount - 1) / 2) * 0.3;
      var a = angle + spreadAngle;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 7,
        hitRadius: 5.5,
        lifetime: 3.5,
        homingStrength: homingStrength || 0.04,
        homingRange: 350,
        explosionRadius: explosionRadius || 85,
        wellRadius: wellRadius || 90,
        pullForce: pullForce || 70
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  F10. elementCannon — 交替火/冰元素射击
  // ----------------------------------------------------------
  _elementCannonToggle: false,
  elementCannon: function(x: any, y: any, angle: any, speed: any, damage: any, burnDamage: any, burnDuration: any, slowAmount: any, slowDuration: any, color: any, trailColor: any) {
    // 在火与冰射击之间切换
    this._elementCannonToggle = !this._elementCannonToggle;
    var isFire = this._elementCannonToggle;
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: isFire ? '#ff6600' : '#88ddff',
      trailColor: isFire ? '#ff3300' : '#4499cc',
      category: 'playerBullet',
      size: 4,
      hitRadius: 3.5,
      lifetime: 2.5,
      burnDamage: isFire ? (burnDamage || 7) : 0,
      burnDuration: isFire ? (burnDuration || 2000) : 0,
      slowAmount: isFire ? 0 : (slowAmount || 0.4),
      slowDuration: isFire ? 0 : (slowDuration || 2000),
      element: isFire ? 'fire' : 'ice',
      freezeChance: isFire ? 0 : 0.15
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  F11. thunderMissile — 闪电连锁追踪导弹
  // ----------------------------------------------------------
  thunderMissile: function(x: any, y: any, angle: any, speed: any, damage: any, missileCount: any, homingStrength: any, explosionRadius: any, chainCount: any, chainRange: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    for (var i = 0; i < (missileCount || 3); i++) {
      var spreadAngle = (i - (missileCount - 1) / 2) * 0.35;
      var a = angle + spreadAngle;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 6,
        hitRadius: 5,
        lifetime: 3.5,
        homingStrength: homingStrength || 0.05,
        homingRange: 380,
        explosionRadius: explosionRadius || 75,
        chainCount: chainCount || 3,
        chainRange: chainRange || 140
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  F12. gravityBlade — 引力吸引的回旋镖飞刃
  // ----------------------------------------------------------
  gravityBlade: function(x: any, y: any, angle: any, speed: any, range: any, damage: any, spinSpeed: any, pierceCount: any, wellRadius: any, pullForce: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 5,
      hitRadius: 4,
      lifetime: 4,
      originX: x,
      originY: y,
      range: range || 360,
      pierceCount: pierceCount || 4,
      spinSpeed: spinSpeed || 7,
      wellRadius: wellRadius || 80,
      pullForce: pullForce || 60
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  F13. voidRocket — 虚空爆炸追踪火箭
  // ----------------------------------------------------------
  voidRocket: function(x: any, y: any, angle: any, speed: any, damage: any, missileCount: any, homingStrength: any, explosionRadius: any, executeThreshold: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    for (var i = 0; i < (missileCount || 3); i++) {
      var spreadAngle = (i - (missileCount - 1) / 2) * 0.3;
      var a = angle + spreadAngle;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 7,
        hitRadius: 5.5,
        lifetime: 3.5,
        homingStrength: homingStrength || 0.04,
        homingRange: 350,
        explosionRadius: explosionRadius || 80,
        executeThreshold: executeThreshold || 0.1
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  F14. photonNeedle — 超高速光子穿刺针
  // ----------------------------------------------------------
  photonNeedle: function(x: any, y: any, angle: any, speed: any, damage: any, bulletCount: any, pierceCount: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    for (var i = 0; i < (bulletCount || 3); i++) {
      var offset = (i - (bulletCount - 1) / 2) * 0.06;
      var a = angle + offset;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 1.5,
        hitRadius: 1.2,
        lifetime: 1.5,
        pierceCount: pierceCount || 4
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  N1. flameThrower — 带灼烧的宽锥形火焰爆发
  // ----------------------------------------------------------
  flameThrower: function(x: any, y: any, angle: any, speed: any, damage: any, flameAngle: any, flameCount: any, burnDamage: any, burnDuration: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    var halfAngle = (flameAngle || 50) * Math.PI / 180 / 2;
    var count = flameCount || 5;
    for (var i = 0; i < count; i++) {
      var spread = -halfAngle + (i / (count - 1)) * (halfAngle * 2);
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(angle + spread) * speed,
        vy: Math.sin(angle + spread) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 10,
        hitRadius: 8,
        lifetime: 0.45,
        pierceCount: 1,
        burnDamage: burnDamage || 6,
        burnDuration: burnDuration || 2000
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  N2. frostCannon — 带减速的单发大型霜冻弹
  // ----------------------------------------------------------
  frostCannon: function(x: any, y: any, angle: any, speed: any, damage: any, slowAmount: any, slowDuration: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 5,
      hitRadius: 4,
      lifetime: 3,
      slowAmount: slowAmount || 0.5,
      slowDuration: slowDuration || 3000
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N3. lightningGun — 连锁闪电
  // ----------------------------------------------------------
  lightningGun: function(x: any, y: any, angle: any, speed: any, damage: any, chainCount: any, chainRange: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 3,
      hitRadius: 2.5,
      lifetime: 1.5,
      chainCount: chainCount || 5,
      chainRange: chainRange || 200
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N4. rocketLauncher — 大型爆炸的单发重型火箭
  // ----------------------------------------------------------
  rocketLauncher: function(x: any, y: any, angle: any, speed: any, damage: any, explosionRadius: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 8,
      hitRadius: 6,
      lifetime: 4,
      explosionRadius: explosionRadius || 100
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N5. mineLayer — 投放会爆炸的固定地雷
  // ----------------------------------------------------------
  mineLayer: function(x: any, y: any, angle: any, speed: any, damage: any, explosionRadius: any, mineCount: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    var count = mineCount || 3;
    for (var i = 0; i < count; i++) {
      var spread = (i - (count - 1) / 2) * 0.5;
      var a = angle + spread;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 4,
        hitRadius: 3,
        lifetime: 5,
        explosionRadius: explosionRadius || 80
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  N6. energyWhip — 360° 径向爆发(短距离)
  // ----------------------------------------------------------
  energyWhip: function(x: any, y: any, angle: any, speed: any, damage: any, whipCount: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    var count = whipCount || 8;
    for (var i = 0; i < count; i++) {
      var a = (Math.PI * 2 * i) / count;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 3,
        hitRadius: 2.5,
        lifetime: 0.5,
        pierceCount: 2
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  N7. sawBlade — 高穿透的旋转电锯
  // ----------------------------------------------------------
  sawBlade: function(x: any, y: any, angle: any, speed: any, damage: any, spinSpeed: any, pierceCount: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 6,
      hitRadius: 5,
      lifetime: 3,
      pierceCount: pierceCount || 6,
      rotationSpeed: spinSpeed || 12
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N8. venomGun — 带中毒持续伤害的大型毒弹
  // ----------------------------------------------------------
  venomGun: function(x: any, y: any, angle: any, speed: any, damage: any, pierceCount: any, poisonDamage: any, poisonDuration: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 8,
      hitRadius: 6,
      lifetime: 1.5,
      pierceCount: pierceCount || 2,
      poisonDamage: poisonDamage || 8,
      poisonDuration: poisonDuration || 3500,
      element: 'poison'
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N9. magnetGun — 吸拉敌人的重力井子弹
  // ----------------------------------------------------------
  magnetGun: function(x: any, y: any, angle: any, speed: any, damage: any, wellRadius: any, pullForce: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 6,
      hitRadius: 5,
      lifetime: 3,
      wellRadius: wellRadius || 150,
      pullForce: pullForce || 120
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N10. blackHoleGen — 带引力 + 斩杀的慢速奇点
  // ----------------------------------------------------------
  blackHoleGen: function(x: any, y: any, angle: any, speed: any, damage: any, wellRadius: any, pullForce: any, wellDamage: any, executeThreshold: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 8,
      hitRadius: 6,
      lifetime: 4,
      wellRadius: wellRadius || 200,
      pullForce: pullForce || 150,
      wellDamage: wellDamage || 15,
      executeThreshold: executeThreshold || 0.15
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  F15. venomFlame — 短距离灼烧火焰(橙/绿)
  // ----------------------------------------------------------
  venomFlame: function(x: any, y: any, angle: any, speed: any, damage: any, flameLength: any, pierceCount: any, burnDamage: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    for (var i = -1; i <= 1; i++) {
      var a = angle + i * 0.1;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 7,
        hitRadius: 5.5,
        lifetime: (flameLength || 200) / speed + 0.3,
        pierceCount: pierceCount || 3,
        burnDamage: burnDamage || 8
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  F16. frostStorm — 旋转冰晶风暴
  // ----------------------------------------------------------
  frostStorm: function(x: any, y: any, angle: any, speed: any, damage: any, spinSpeed: any, pierceCount: any, slowAmount: any, slowDuration: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    var count = 5;
    for (var i = 0; i < count; i++) {
      var spreadAngle = (i - (count - 1) / 2) * 0.2;
      var a = angle + spreadAngle;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 5,
        hitRadius: 4,
        lifetime: 3.5,
        pierceCount: pierceCount || 3,
        spinSpeed: spinSpeed || 7,
        slowAmount: slowAmount || 0.45,
        slowDuration: slowDuration || 2500,
        freezeChance: 0.2,
        freezeDuration: 1800,
        element: 'ice'
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  F17. thunderShock — 连锁闪电波形
  // ----------------------------------------------------------
  thunderShock: function(x: any, y: any, angle: any, speed: any, damage: any, chainCount: any, chainRange: any, waveAmplitude: any, waveFrequency: any, stunDuration: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 4,
      hitRadius: 3,
      lifetime: 2.5,
      chainCount: chainCount || 3,
      chainRange: chainRange || 140,
      amplitude: waveAmplitude || 3,
      frequency: waveFrequency || 0.05,
      stunDuration: stunDuration || 500
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  F18. holyLight — 追踪穿刺圣光
  // ----------------------------------------------------------
  holyLight: function(x: any, y: any, angle: any, speed: any, damage: any, homingStrength: any, homingRange: any, pierceCount: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    var count = 3;
    for (var i = 0; i < count; i++) {
      var offset = (i - (count - 1) / 2) * 0.08;
      var a = angle + offset;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 4,
        hitRadius: 3,
        lifetime: 2.5,
        homingStrength: homingStrength || 0.06,
        homingRange: homingRange || 400,
        pierceCount: pierceCount || 3
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  F19. shadowNeedle — 快速暗影穿刺针
  // ----------------------------------------------------------
  shadowNeedle: function(x: any, y: any, angle: any, speed: any, damage: any, bulletCount: any, pierceCount: any, spinSpeed: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    var count = bulletCount || 4;
    for (var i = 0; i < count; i++) {
      var offset = (i - (count - 1) / 2) * 0.05;
      var a = angle + offset;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 2,
        hitRadius: 1.5,
        lifetime: 2,
        pierceCount: pierceCount || 3,
        rotationSpeed: spinSpeed || 6
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  F20. electricWave — 带连锁闪电的波形运动
  // ----------------------------------------------------------
  electricWave: function(x: any, y: any, angle: any, speed: any, damage: any, waveAmplitude: any, waveFrequency: any, chainCount: any, chainRange: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 4,
      hitRadius: 3,
      lifetime: 2.5,
      amplitude: waveAmplitude || 4,
      frequency: waveFrequency || 0.06,
      chainCount: chainCount || 2,
      chainRange: chainRange || 120
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  F21. napalm — 爆炸火焰池炸弹
  // ----------------------------------------------------------
  napalm: function(x: any, y: any, angle: any, speed: any, damage: any, explosionRadius: any, burnDamage: any, burnDuration: any, flamePoolRadius: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 7,
      hitRadius: 5.5,
      lifetime: 3,
      explosionRadius: explosionRadius || 80,
      burnDamage: burnDamage || 10,
      burnDuration: burnDuration || 3000,
      flamePoolRadius: flamePoolRadius || 50
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  F22. photonTracker — 追踪激光束
  // ----------------------------------------------------------
  photonTracker: function(x: any, y: any, angle: any, speed: any, damage: any, homingStrength: any, homingRange: any, beamWidth: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 3,
      hitRadius: 2.5,
      lifetime: 2.5,
      homingStrength: homingStrength || 0.07,
      homingRange: homingRange || 450,
      beamWidth: beamWidth || 4
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  F23. scatterSatellite — 轨道散射射击
  // ----------------------------------------------------------
  scatterSatellite: function(x: any, y: any, angle: any, speed: any, damage: any, orbitRadius: any, orbitSpeed: any, orbitCount: any, bulletCount: any, spreadAngle: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    var count = bulletCount || 3;
    var halfAngle = (spreadAngle || 20) * Math.PI / 180 / 2;
    for (var i = 0; i < count; i++) {
      var offset = -halfAngle + (i / (count - 1 || 1)) * (halfAngle * 2);
      var a = angle + offset;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 3,
        hitRadius: 2.5,
        lifetime: 3.5,
        orbitRadius: orbitRadius || 75,
        orbitSpeed: orbitSpeed || 2.5
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  F24. piercingExplosive — 命中后爆炸的穿刺弹
  // ----------------------------------------------------------
  piercingExplosive: function(x: any, y: any, angle: any, speed: any, damage: any, pierceCount: any, explosionRadius: any, explosionDamage: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 5,
      hitRadius: 4,
      lifetime: 3,
      pierceCount: pierceCount || 2,
      explosionRadius: explosionRadius || 70,
      explosionDamage: explosionDamage || 20
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N11. beamRifle — 聚焦穿刺光束
  // ----------------------------------------------------------
  beamRifle: function(x: any, y: any, angle: any, speed: any, damage: any, pierceCount: any, beamWidth: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 2,
      hitRadius: beamWidth || 3,
      lifetime: 2,
      pierceCount: pierceCount || 3
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N12. spreadBeam — 宽锥形光束爆发
  // ----------------------------------------------------------
  spreadBeam: function(x: any, y: any, angle: any, speed: any, damage: any, bulletCount: any, spreadAngle: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    var count = Math.min(Math.max(1, bulletCount || 5), 24);
    var halfAngle = (spreadAngle || 20) * Math.PI / 180 / 2;
    for (var i = 0; i < count; i++) {
      var offset = -halfAngle + (i / (count - 1 || 1)) * (halfAngle * 2);
      var a = angle + offset;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 2.5,
        hitRadius: 2,
        lifetime: 1.8,
        pierceCount: 1
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  N13. pulseBeam — 快速多脉冲光束
  // ----------------------------------------------------------
  pulseBeam: function(x: any, y: any, angle: any, speed: any, damage: any, pulseCount: any, pulseInterval: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    var count = pulseCount || 3;
    for (var i = 0; i < count; i++) {
      var offset = (i - (count - 1) / 2) * 0.04;
      var a = angle + offset;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 4,
        hitRadius: 3.2,
        lifetime: 2,
        pierceCount: 1
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  N14. sniperBeam — 超长距离精密光束
  // ----------------------------------------------------------
  sniperBeam: function(x: any, y: any, angle: any, speed: any, damage: any, beamWidth: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 2,
      hitRadius: beamWidth || 2,
      lifetime: 3,
      pierceCount: 1
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N15. crossBeam — 五向十字光束
  // ----------------------------------------------------------
  crossBeam: function(x: any, y: any, angle: any, speed: any, damage: any, beamCount: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    var count = beamCount || 5;
    var angles = [-Math.PI / 2, -Math.PI / 4, 0, Math.PI / 4, Math.PI / 2];
    for (var i = 0; i < count && i < angles.length; i++) {
      var a = angle + angles[i];
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 3,
        hitRadius: 2.5,
        lifetime: 1.5,
        pierceCount: 2
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  N16. buckshot — 宽散弹枪扩散
  // ----------------------------------------------------------
  buckshot: function(x: any, y: any, angle: any, speed: any, damage: any, pelletCount: any, spreadAngle: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    var count = pelletCount || 8;
    var halfAngle = (spreadAngle || 40) * Math.PI / 180 / 2;
    for (var i = 0; i < count; i++) {
      var offset = -halfAngle + (i / (count - 1 || 1)) * (halfAngle * 2);
      var a = angle + offset;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 2.5,
        hitRadius: 2,
        lifetime: 1.5,
        pierceCount: 0
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  N17. railgun — 超高速穿透弹
  // ----------------------------------------------------------
  railgun: function(x: any, y: any, angle: any, speed: any, damage: any, pierceCount: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 2,
      hitRadius: 1.5,
      lifetime: 1.2,
      pierceCount: pierceCount || 10
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N18. slugRound — 重型慢速投射物
  // ----------------------------------------------------------
  slugRound: function(x: any, y: any, angle: any, speed: any, damage: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 7,
      hitRadius: 5.5,
      lifetime: 4,
      pierceCount: 0
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N19. plasmaCutter — 短距离等离子切割光束
  // ----------------------------------------------------------
  plasmaCutter: function(x: any, y: any, angle: any, speed: any, damage: any, cutCount: any, cutAngle: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    var count = cutCount || 3;
    var halfAngle = (cutAngle || 15) * Math.PI / 180 / 2;
    for (var i = 0; i < count; i++) {
      var offset = -halfAngle + (i / (count - 1 || 1)) * (halfAngle * 2);
      var a = angle + offset;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 6,
        hitRadius: 5,
        lifetime: 0.5,
        pierceCount: 2
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  N20. chainSaw — 快速近距离旋转电锯刃
  // ----------------------------------------------------------
  chainSaw: function(x: any, y: any, angle: any, speed: any, damage: any, sawCount: any, sawAngle: any, pierceCount: any, spinSpeed: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    var count = sawCount || 5;
    var halfAngle = (sawAngle || 60) * Math.PI / 180 / 2;
    for (var i = 0; i < count; i++) {
      var offset = -halfAngle + (i / (count - 1 || 1)) * (halfAngle * 2);
      var a = angle + offset;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 8,
        hitRadius: 6,
        lifetime: 0.4,
        pierceCount: pierceCount || 3,
        rotationSpeed: spinSpeed || 15
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  N21. teslaField — 可部署的电动连锁场
  // ----------------------------------------------------------
  teslaField: function(x: any, y: any, angle: any, speed: any, damage: any, chainCount: any, chainRange: any, fieldDuration: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 5,
      hitRadius: 4,
      lifetime: (fieldDuration || 3000) / 1000,
      chainCount: chainCount || 3,
      chainRange: chainRange || 130
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N22. flamePuddle — 掉落火焰池
  // ----------------------------------------------------------
  flamePuddle: function(x: any, y: any, angle: any, speed: any, damage: any, puddleDuration: any, burnDamage: any, burnDuration: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 10,
      hitRadius: 8,
      lifetime: (puddleDuration || 2000) / 1000,
      pierceCount: 1,
      burnDamage: burnDamage || 6,
      burnDuration: burnDuration || 2000
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N23. frostMine — 冰冻地雷
  // ----------------------------------------------------------
  frostMine: function(x: any, y: any, angle: any, speed: any, damage: any, mineCount: any, explosionRadius: any, slowAmount: any, slowDuration: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    var count = mineCount || 3;
    for (var i = 0; i < count; i++) {
      var offset = (i - (count - 1) / 2) * 0.4;
      var a = angle + offset;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 5,
        hitRadius: 4,
        lifetime: 5,
        explosionRadius: explosionRadius || 70,
        slowAmount: slowAmount || 0.5,
        slowDuration: slowDuration || 2500,
        freezeChance: 0.35,
        freezeDuration: 2000,
        element: 'ice'
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  N24. acidSplash — 酸液池
  // ----------------------------------------------------------
  acidSplash: function(x: any, y: any, angle: any, speed: any, damage: any, pierceCount: any, poisonDamage: any, poisonDuration: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 8,
      hitRadius: 6,
      lifetime: 2,
      pierceCount: pierceCount || 1,
      poisonDamage: poisonDamage || 6,
      poisonDuration: poisonDuration || 3500,
      element: 'poison'
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N25. droneSwarm — 追踪无人机群
  // ----------------------------------------------------------
  droneSwarm: function(x: any, y: any, angle: any, speed: any, damage: any, droneCount: any, homingStrength: any, homingRange: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    var count = droneCount || 4;
    for (var i = 0; i < count; i++) {
      var offset = (i - (count - 1) / 2) * 0.3;
      var a = angle + offset;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 3,
        hitRadius: 2.5,
        lifetime: 4,
        homingStrength: homingStrength || 0.06,
        homingRange: homingRange || 350
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  N26. bouncingBullet — 标准子弹(反弹风格)
  // ----------------------------------------------------------
  bouncingBullet: function(x: any, y: any, angle: any, speed: any, damage: any, bounceCount: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 3,
      hitRadius: 2.5,
      lifetime: 2.5,
      pierceCount: 1,
      bounceCount: typeof bounceCount === 'number' ? bounceCount : 0,
      // 墙反弹上限 1 次保平衡(与 config.bounceCount 分离: bounceCount 仍
      // 供反弹流派的命中弹射消费,墙反弹独立计数)。
      wallBounces: 1
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N27. sonicWave — 宽阔音波
  // ----------------------------------------------------------
  sonicWave: function(x: any, y: any, angle: any, speed: any, damage: any, waveCount: any, spreadAngle: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    var count = waveCount || 7;
    var halfAngle = (spreadAngle || 60) * Math.PI / 180 / 2;
    for (var i = 0; i < count; i++) {
      var offset = -halfAngle + (i / (count - 1 || 1)) * (halfAngle * 2);
      var a = angle + offset;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 6,
        hitRadius: 5,
        lifetime: 1.2,
        pierceCount: 1
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  N28. phaseBlade — 波形运动穿刺飞刃
  // ----------------------------------------------------------
  phaseBlade: function(x: any, y: any, angle: any, speed: any, damage: any, pierceCount: any, waveAmplitude: any, waveFrequency: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 4,
      hitRadius: 3,
      lifetime: 3,
      pierceCount: pierceCount || 5,
      amplitude: waveAmplitude || 2,
      frequency: waveFrequency || 0.08,
      originX: x,
      originY: y
    });
    bullet._waveBaseAngle = angle;
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N29. lifestealBlade — 标准投射物(吸血来自属性)
  // ----------------------------------------------------------
  lifestealBlade: function(x: any, y: any, angle: any, speed: any, damage: any, lifestealPercent: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 4,
      hitRadius: 3,
      lifetime: 2.5,
      pierceCount: 0
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N30. delayedBomb — 延时爆炸弹
  // ----------------------------------------------------------
  delayedBomb: function(x: any, y: any, angle: any, speed: any, damage: any, delayTime: any, explosionRadius: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 8,
      hitRadius: 6,
      lifetime: delayTime || 1.5,
      explosionRadius: explosionRadius || 120
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N31. iceFlame — 交替冰/火混合
  // ----------------------------------------------------------
  _iceFlameToggle: false,
  iceFlame: function(x: any, y: any, angle: any, speed: any, damage: any, burnDamage: any, burnDuration: any, slowAmount: any, slowDuration: any, color: any, trailColor: any) {
    this._iceFlameToggle = !this._iceFlameToggle;
    var isFire = this._iceFlameToggle;
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: isFire ? '#ff6600' : '#88ddff',
      trailColor: isFire ? '#ff3300' : '#4499cc',
      category: 'playerBullet',
      size: 4,
      hitRadius: 3.5,
      lifetime: 2.5,
      burnDamage: isFire ? (burnDamage || 8) : 0,
      burnDuration: isFire ? (burnDuration || 2000) : 0,
      slowAmount: isFire ? 0 : (slowAmount || 0.4),
      slowDuration: isFire ? 0 : (slowDuration || 2000)
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N32. plasmaStorm — 等离子连锁爆炸风暴
  // ----------------------------------------------------------
  plasmaStorm: function(x: any, y: any, angle: any, speed: any, damage: any, chainCount: any, chainRange: any, explosionRadius: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 5,
      hitRadius: 4,
      lifetime: 2.5,
      chainCount: chainCount || 4,
      chainRange: chainRange || 160,
      explosionRadius: explosionRadius || 50
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N33. voidBeam — 带斩杀的穿刺虚空光束
  // ----------------------------------------------------------
  voidBeam: function(x: any, y: any, angle: any, speed: any, damage: any, pierceCount: any, executeThreshold: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 3,
      hitRadius: 2.5,
      lifetime: 2.5,
      pierceCount: pierceCount || 5,
      executeThreshold: executeThreshold || 0.12
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N34. gravityMissile — 带重力井的追踪导弹
  // ----------------------------------------------------------
  gravityMissile: function(x: any, y: any, angle: any, speed: any, damage: any, homingStrength: any, explosionRadius: any, wellRadius: any, pullForce: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 7,
      hitRadius: 5.5,
      lifetime: 3.5,
      homingStrength: homingStrength || 0.05,
      homingRange: 350,
      explosionRadius: explosionRadius || 70,
      wellRadius: wellRadius || 100,
      pullForce: pullForce || 80
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N35. thunderBoomerang — 带连锁闪电的回旋镖
  // ----------------------------------------------------------
  thunderBoomerang: function(x: any, y: any, angle: any, speed: any, damage: any, range: any, chainCount: any, chainRange: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 5,
      hitRadius: 4,
      lifetime: 4,
      originX: x,
      originY: y,
      range: range || 350,
      pierceCount: 1,
      chainCount: chainCount || 3,
      chainRange: chainRange || 140
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N36. splitter — 命中时分裂碎片的穿刺弹
  // ----------------------------------------------------------
  splitter: function(x: any, y: any, angle: any, speed: any, damage: any, pierceCount: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 5,
      hitRadius: 4,
      lifetime: 3,
      pierceCount: pierceCount || 2
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N37. bouncer — 反弹连锁弹,每次反弹伤害递增
  // ----------------------------------------------------------
  bouncer: function(x: any, y: any, angle: any, speed: any, damage: any, chainCount: any, chainRange: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 4,
      hitRadius: 3,
      lifetime: 3,
      chainCount: chainCount || 4,
      chainRange: chainRange || 150
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N38. shockRing — 推开敌人的扩展冲击环
  // ----------------------------------------------------------
  shockRing: function(x: any, y: any, angle: any, speed: any, damage: any, ringCount: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    var count = ringCount || 12;
    for (var i = 0; i < count; i++) {
      var a = (Math.PI * 2 * i) / count;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 3,
        hitRadius: 2.5,
        lifetime: 0.8,
        pierceCount: 2
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  N39. growing — 飞得越远体型越大的子弹
  // ----------------------------------------------------------
  growing: function(x: any, y: any, angle: any, speed: any, damage: any, growingScale: any, color: any, trailColor: any) {
    var scale = growingScale || 1.6;
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 3,
      hitRadius: 3 * scale,
      lifetime: 4,
      pierceCount: 1
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N40. warp — 高速穿刺跃迁针
  // ----------------------------------------------------------
  warp: function(x: any, y: any, angle: any, speed: any, damage: any, pierceCount: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 2,
      hitRadius: 1.5,
      lifetime: 2,
      pierceCount: pierceCount || 5
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N41. mirror — 向两侧对称发射子弹
  // ----------------------------------------------------------
  mirror: function(x: any, y: any, angle: any, speed: any, damage: any, spreadAngle: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    var halfAngle = (spreadAngle || 90) * Math.PI / 180 / 2;
    // 左侧
    var b1 = this._create({
      x: x, y: y,
      vx: Math.cos(angle - halfAngle) * speed,
      vy: Math.sin(angle - halfAngle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 3,
      hitRadius: 2.5,
      lifetime: 2.5
    });
    bullets.push(b1);
    // 右侧
    var b2 = this._create({
      x: x, y: y,
      vx: Math.cos(angle + halfAngle) * speed,
      vy: Math.sin(angle + halfAngle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 3,
      hitRadius: 2.5,
      lifetime: 2.5
    });
    bullets.push(b2);
    return bullets;
  },

  // ----------------------------------------------------------
  //  N42. ringNova — 碎裂为追踪碎片的扩展环
  // ----------------------------------------------------------
  ringNova: function(x: any, y: any, angle: any, speed: any, damage: any, ringCount: any, homingStrength: any, homingRange: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    var count = ringCount || 10;
    for (var i = 0; i < count; i++) {
      var a = (Math.PI * 2 * i) / count;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 4,
        hitRadius: 3,
        lifetime: 2.5,
        homingStrength: homingStrength || 0.05,
        homingRange: homingRange || 350
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  N43. plasmaWeb — 子弹之间形成连锁闪电网
  // ----------------------------------------------------------
  plasmaWeb: function(x: any, y: any, angle: any, speed: any, damage: any, webCount: any, chainCount: any, chainRange: any, color: any, trailColor: any) {
    var bullets: any[] = [];
    var count = webCount || 5;
    var halfAngle = 35 * Math.PI / 180 / 2;
    for (var i = 0; i < count; i++) {
      var offset = -halfAngle + (i / (count - 1 || 1)) * (halfAngle * 2);
      var a = angle + offset;
      var bullet = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: trailColor,
        category: 'playerBullet',
        size: 3,
        hitRadius: 2.5,
        lifetime: 2.5,
        chainCount: chainCount || 3,
        chainRange: chainRange || 130
      });
      bullets.push(bullet);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  N44. implosion — 带斩杀的重力井,内爆爆炸
  // ----------------------------------------------------------
  implosion: function(x: any, y: any, angle: any, speed: any, damage: any, wellRadius: any, pullForce: any, explosionRadius: any, executeThreshold: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 10,
      hitRadius: 8,
      lifetime: 3,
      wellRadius: wellRadius || 130,
      pullForce: pullForce || 100,
      explosionRadius: explosionRadius || 90,
      executeThreshold: executeThreshold || 0.1
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  N45. vitalChain — 每次弹射带吸血的连锁闪电
  // ----------------------------------------------------------
  vitalChain: function(x: any, y: any, angle: any, speed: any, damage: any, chainCount: any, chainRange: any, lifestealPercent: any, color: any, trailColor: any) {
    var bullet = this._create({
      x: x, y: y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      speed: speed,
      damage: damage,
      color: color,
      trailColor: trailColor,
      category: 'playerBullet',
      size: 2,
      hitRadius: 1.5,
      lifetime: 2,
      chainCount: chainCount || 5,
      chainRange: chainRange || 160,
      lifestealPercent: lifestealPercent || 0.1
    });
    return [bullet];
  },

  // ----------------------------------------------------------
  //  B1. doubleSpiral — 螺旋环(双螺旋): 两条相错 π 的螺旋臂,每次调用旋转 phaseAngle
  // ----------------------------------------------------------
  doubleSpiral: function(x: any, y: any, count: any, speed: any, damage: any, color: any, opts: any) {
    var bullets: any[] = [];
    var n = Math.max(1, count || 10);
    var src = (opts && opts.sourceCategory) || 'boss';
    var phaseAngle = (opts && typeof opts.phaseAngle === 'number') ? opts.phaseAngle : 0;
    var step = (Math.PI * 2) / n;
    for (var arm = 0; arm < 2; arm++) {
      var base = phaseAngle + arm * Math.PI;
      for (var i = 0; i < n; i++) {
        var angle = base + i * step;
        var b = this._create({
          x: x, y: y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          speed: speed,
          damage: damage,
          color: color,
          trailColor: color,
          category: 'enemyBullet',
          size: 5, hitRadius: 4, lifetime: 4, drawLayer: 5,
          sourceCategory: src,
        });
        bullets.push(b);
      }
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  B2. trackingFan — 追踪扇: count 发,中心 1 发直射,两侧带追踪
  // ----------------------------------------------------------
  trackingFan: function(x: any, y: any, count: any, targetX: any, targetY: any, speed: any, damage: any, color: any, opts: any) {
    var bullets: any[] = [];
    var n = Math.max(1, count || 5);
    var src = (opts && opts.sourceCategory) || 'boss';
    var base = Math.atan2(targetY - y, targetX - x);
    var spread = ((opts && opts.spreadAngle) || 25) * (Math.PI / 180);
    var player = (__deps().game) && (__deps().game).player;
    for (var i = 0; i < n; i++) {
      var off = (n === 1) ? 0 : (i / (n - 1) - 0.5) * spread;
      var angle = base + off;
      var isCenter = Math.abs(off) < 0.001;
      var b = this._create({
        x: x, y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: color,
        category: 'enemyBullet',
        size: 5, hitRadius: 4, lifetime: 4, drawLayer: 5,
        homingTarget: isCenter ? null : (player && player.active ? player : null),
        homingStrength: isCenter ? 0 : 0.06,
        sourceCategory: src,
      });
      bullets.push(b);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  B3. pulsingRing — 收缩扩张环: direction 'in' 收缩 / 'out' 扩张,交替调用形成脉冲
  // ----------------------------------------------------------
  pulsingRing: function(x: any, y: any, count: any, speed: any, damage: any, color: any, opts: any) {
    var bullets: any[] = [];
    var n = Math.max(4, count || 16);
    var src = (opts && opts.sourceCategory) || 'boss';
    var dir = (opts && opts.direction === 'in') ? -1 : 1;
    var step = (Math.PI * 2) / n;
    var phaseAngle = (opts && opts.phaseAngle) || 0;
    var spd = speed * (dir > 0 ? 1 : 0.65);
    for (var i = 0; i < n; i++) {
      var angle = step * i + phaseAngle;
      var b = this._create({
        x: x, y: y,
        vx: Math.cos(angle) * spd * dir,
        vy: Math.sin(angle) * spd * dir,
        speed: spd,
        damage: damage,
        color: color,
        trailColor: color,
        category: 'enemyBullet',
        size: 5, hitRadius: 4, lifetime: 4, drawLayer: 5,
        sourceCategory: src,
      });
      bullets.push(b);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  B4. laserGrid — 激光网格(预警线): 屏幕顶部数列垂直激光柱,列间距 gap
  // ----------------------------------------------------------
  laserGrid: function(x: any, y: any, columns: any, gap: any, speed: any, damage: any, color: any, opts: any) {
    var bullets: any[] = [];
    var src = (opts && opts.sourceCategory) || 'boss';
    var W = (__deps().config).BALANCE.CANVAS_WIDTH;
    var cols = Math.max(2, columns || 5);
    var spacing = gap || 120;
    var total = (cols - 1) * spacing;
    var startX = W / 2 - total / 2;
    for (var c = 0; c < cols; c++) {
      var lx = startX + c * spacing;
      var b = this._create({
        x: lx, y: -20,
        vx: 0, vy: speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: color,
        category: 'enemyBullet',
        size: 10, hitRadius: 6, lifetime: 6, drawLayer: 5,
        sourceCategory: src,
      });
      bullets.push(b);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  B5. bulletRain — 弹幕雨+召唤: 屏幕顶部随机 x 下落子弹雨
  // ----------------------------------------------------------
  bulletRain: function(x: any, y: any, count: any, speed: any, damage: any, color: any, opts: any) {
    var bullets: any[] = [];
    var n = Math.max(3, count || 12);
    var src = (opts && opts.sourceCategory) || 'boss';
    var W = (__deps().config).BALANCE.CANVAS_WIDTH;
    var spreadX = (opts && opts.areaWidth) || W * 0.8;
    var minX = (opts && typeof opts.originX === 'number') ? opts.originX : W / 2;
    for (var i = 0; i < n; i++) {
      var rx = minX + (Math.random() - 0.5) * spreadX;
      var b = this._create({
        x: rx, y: -20 - Math.random() * 80,
        vx: 0, vy: speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: color,
        category: 'enemyBullet',
        size: 5, hitRadius: 4, lifetime: 6, drawLayer: 5,
        sourceCategory: src,
      });
      bullets.push(b);
    }
    return bullets;
  },

  // ----------------------------------------------------------
  //  B6. spiralTracking — 复合螺旋+追踪: 一环螺旋 + 3 发追踪弹
  // ----------------------------------------------------------
  spiralTracking: function(x: any, y: any, count: any, targetX: any, targetY: any, speed: any, damage: any, color: any, opts: any) {
    var bullets: any[] = [];
    var src = (opts && opts.sourceCategory) || 'boss';
    var n = Math.max(2, count || 8);
    var step = (Math.PI * 2) / n;
    var phaseAngle = (opts && opts.phaseAngle) || 0;
    var player = (__deps().game) && (__deps().game).player;
    for (var i = 0; i < n; i++) {
      var angle = phaseAngle + i * step;
      var b = this._create({
        x: x, y: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        speed: speed,
        damage: damage,
        color: color,
        trailColor: color,
        category: 'enemyBullet',
        size: 5, hitRadius: 4, lifetime: 4, drawLayer: 5,
        sourceCategory: src,
      });
      bullets.push(b);
    }
    // 追踪弹 3 发
    var base = Math.atan2(targetY - y, targetX - x);
    for (var j = -1; j <= 1; j++) {
      var a = base + j * 0.18;
      var tb = this._create({
        x: x, y: y,
        vx: Math.cos(a) * speed * 0.85,
        vy: Math.sin(a) * speed * 0.85,
        speed: speed * 0.85,
        damage: damage,
        color: '#ff8844',
        trailColor: '#ff4400',
        category: 'enemyBullet',
        size: 6, hitRadius: 5, lifetime: 4, drawLayer: 5,
        homingTarget: player && player.active ? player : null,
        homingStrength: 0.05,
        sourceCategory: src,
      });
      bullets.push(tb);
    }
    return bullets;
  }
};
