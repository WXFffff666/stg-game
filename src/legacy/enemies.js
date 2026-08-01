/**
 * STG 游戏 - 敌人实体与波次生成器
 * 敌人 AI、波次系统、Boss 战斗
 * 
 * 全局对象: window.Enemy, window.WaveSpawner
 * 依赖: window.GAME_CONFIG, window.BulletPatterns, window.game
 */

// =============================================================================
// T16: 敌人绘制渐变缓存(复用 items.js _gradientCache 模式)
// 渐变按固定参考几何创建(参考外半径 1),绘制时通过 ctx.scale/translate
// 映射到实际尺寸/位置,任意敌人尺寸(含 tank 词缀 ×1.2、随机流星大小)
// 均像素级一致,且每帧不再分配 CanvasGradient。
// 动态 alpha(脉动)通过 addColorStop 覆盖同 offset 实现,不重建渐变。
// =============================================================================
var _enemyGradientCache = {
  engineGlow: {},          // glowColor -> CanvasGradient
  element: {},             // glowColor -> CanvasGradient
  mirror: {},              // color -> CanvasGradient
  stealthCore: null,
  suicideGlow: null,
  suicideCockpit: null,
  battleshipGlow: null,
  guardianGlow: null,
  guardianShield: null,
  summonerGlow: null,
  summonerCore: null,
  dragonGlow: null,
  dragonCore: null,
  phantomGlow: null,
  phantomCore: null,
  voidCore: null,
  chargerTrail: null
};

// =============================================================================
// 敌人类
// =============================================================================
class Enemy {
  /** 敌人子弹应比射手更快,使飞机永远不会"追上"自己的子弹。 */
  static _resolveBulletSpeed(template, diff, cfg) {
    if (!template.bulletSpeed || template.fireRate === 0) return 0;
    const scaled = template.bulletSpeed * (1 + diff * (cfg.DIFFICULTY_BULLET_SPEED || 0.02));
    const moveSpd = Math.max(
      template.speed || 0,
      template.chargeSpeed || 0,
      (template.speed || 0) * (template.berserkSpeedBoost || 1)
    );
    const floor = Math.max(180, moveSpd * 1.35);
    return Math.max(scaled, floor);
  }

  /**
   * @param {object} opts - 来自模板的覆盖属性
   * @param {object} template - 来自 GAME_CONFIG.ENEMIES 的敌人模板
   * @param {number} difficulty - 当前难度等级,用于缩放
   */
  constructor(opts, template, difficulty) {
    this.setup(opts, template, difficulty);
  }

  /**
   * (重新)从模板初始化每个敌人字段。
   * 由构造函数与对象池调用,以在复用前重置回收的
   * 敌人(防止跨生成保留过期状态)。
   */
  setup(opts, template, difficulty) {
    const cfg = GAME_CONFIG.BALANCE;
    const diff = difficulty || 0;

    // 位置与移动
    this.x = opts.x || Math.random() * cfg.CANVAS_WIDTH;
    this.y = opts.y || -30;
    this.startX = this.x;
    this.moveTimer = 0;

    // D2: 敌人等级系统 - 随玩家等级 ± 随机波动缩放
    var _skillManager = window.skillManager || (window.game ? window.game.skillManager : null);
    this.enemyLevel = Math.max(1, Math.floor((_skillManager ? _skillManager.level : 1) + Math.random() * 6 - 3));

    // 属性(按难度缩放): HP = base × (1 + diff × 0.06)²
    // hpScale 封顶：endless 模式下 difficulty 可无限增长，封顶防止 HP → Infinity。
    // 上界按 MAX_DIFFICULTY 计算（diff ≤ 100 时该封顶不生效，不改 1-30 波难度）。
    var _maxDiff = cfg.MAX_DIFFICULTY || 100;
    var _maxHpScale = Math.pow(1 + _maxDiff * 0.06, 2);
    var hpScale = Math.min(Math.pow(1 + diff * 0.06, 2), _maxHpScale);
    // 难度曲线：前期HP×0.8，后期HP逐渐增加
    if (window.game && window.game.hpMultiplier) hpScale *= window.game.hpMultiplier;
    this.maxHp = Math.floor(template.hp * hpScale * (1 + (this.enemyLevel - 1) * 0.08));
    this.hp = this.maxHp;
    this.speed = template.speed;
    this.baseSpeed = template.speed;
    this.damage = Math.floor(template.damage * (1 + diff * 0.04) * (1 + (this.enemyLevel - 1) * 0.05));
    this.bulletDamage = Math.floor((template.bulletDamage || template.damage) * (1 + diff * 0.04));
    this.score = template.score;
    this.xp = template.xp;
    this.size = template.size;
    this.color = template.color;
    this.type = template.type;
    this.ai = template.ai;

    // 开火
    this.fireTimer = Math.random() * template.fireRate;
    this.fireRate = template.fireRate;
    this.bulletConfig = {
      speed: Enemy._resolveBulletSpeed(template, diff, cfg),
      damage: template.bulletDamage || cfg.ENEMY_BULLET_DAMAGE,
      color: template.bulletColor || template.color,
      count: template.bulletCount || 1,
      spreadAngle: template.spreadAngle || 0,
    };

    // 实体系统
    this.active = true;
    this.category = 'enemy';
    this.drawLayer = 3;

    // 碰撞
    this.hitRadius = template.hitRadius || template.size;

    // Boss
    this.isBoss = template.type === 'boss' || (template.type && String(template.type).startsWith('boss_'));
    this.isMidBoss = !!template.isMidBoss;
    this.isFinalBoss = !!template.isFinalBoss;
    this.burstFire = !!template.burstFire;
    this._burstShotsLeft = 0;
    this.bossPhase = -1;
    this.phaseThresholds = template.phases ? JSON.parse(JSON.stringify(template.phases)) : [];

    // 伤害闪烁
    this.flashTimer = 0;
    this.damaged = false;

    // ---- 新类型专属属性 ----
    // 分裂者
    this.splitCount = template.splitCount || 0;
    this.splitType = template.splitType || 'small';

    // 护盾者
    this.shieldHp = template.shieldHp || 0;
    this.shieldMaxHp = template.shieldHp || 0;
    this.shieldRegenDelay = template.shieldRegenDelay || 5000;
    this.shieldRegenRate = template.shieldRegenRate || 20;
    this.shieldRegenTimer = 0;
    this.shieldDepleted = false;
    this.shieldColor = template.shieldColor || template.color;

    // 精英词缀系统
    this.affixes = [];
    this._applyAffixes(template);

    // 冲锋者
    this.chargeTimer = 0;
    this.chargeInterval = template.chargeInterval || 4000;
    this.chargeSpeed = template.chargeSpeed || 500;
    this.isCharging = false;
    this.chargeAngle = 0;

    // 传送者
    this.teleportTimer = Math.random() * (template.teleportInterval || 3000);
    this.teleportInterval = template.teleportInterval || 3000;

    // 生成者
    this.spawnTimer = 0;
    this.spawnInterval = template.spawnInterval || 4000;
    this.spawnType = template.spawnType || 'small';
    this.maxMinions = template.maxMinions || 4;

    // 蜂群
    this.groupSize = template.groupSize || 5;
    this.swarmPhase = Math.random() * Math.PI * 2;

    // 神风
    this.explodeDamage = template.explodeDamage || 40;
    this.explodeRadius = template.explodeRadius || 80;

    // 狙击精英
    this.targetY = template.targetY || 50;

    // Boss 守护者
    this.shieldCount = template.shieldCount || 0;
    this.activeShields = [];
    this.shieldHpEach = template.shieldHpEach || 150;
    if (this.shieldCount > 0) {
      for (let i = 0; i < this.shieldCount; i++) {
        this.activeShields.push({
          angle: (Math.PI * 2 / this.shieldCount) * i,
          hp: this.shieldHpEach,
          maxHp: this.shieldHpEach,
          radius: this.size * 1.3,
        });
      }
    }

    // Boss 召唤者
    this.bossSpawnTimer = 0;
    this.bossSpawnInterval = template.spawnInterval || 3000;

    // Boss 龙
    this.fireBreathTimer = 0;
    this.fireBreathCooldown = 4000;
    this.tailSwipeTimer = 0;
    this.tailSwipeCooldown = 0; // Phase 2 only

    // --- 移动模式(10 种) ---
    this.movementPattern = template.movementPattern || null;
    this._patternPhase = Math.random() * Math.PI * 2;
    this._patternAmplitude = template.patternAmplitude || 80;
    this._patternFrequency = template.patternFrequency || 0.003;
    this._randomWalkTimer = 0;
    this._randomWalkDirX = (Math.random() - 0.5) * 2;
    this._randomWalkDirY = 0.5 + Math.random() * 0.5;
    this._diveBombPhase = 'approach';
    this._diveBombTarget = null;
    this._orbitAngle = Math.random() * Math.PI * 2;
    this._orbitRadius = 100 + Math.random() * 60;
    this._formationOffset = { x: template.formationOffsetX || 0, y: template.formationOffsetY || 0 };

    // --- AI 行为(5 种) ---
    this.aiBehavior = template.aiBehavior || null;
    this._behaviorTimer = 0;
    this._preferredDistance = template.preferredDistance || 200;

    // --- 子弹模式池(逐敌人随机化) ---
    this.bulletPatternPool = template.bulletPatterns || null;

    // --- 新敌人类型属性 ---
    // 隐形
    this.invisibleTimer = 0;
    this.invisibleInterval = template.invisibleInterval || 3000;
    this.invisibleDuration = template.invisibleDuration || 2000;
    this.isInvisible = false;
    this.alpha = 1;

    // 分裂大师(多级分裂)
    this.splitLevels = template.splitLevels || 1;

    // 寄生
    this.latchDamage = template.latchDamage || 8;
    this.latchInterval = template.latchInterval || 1000;
    this.latchRange = template.latchRange || 50;
    this.latchTimer = 0;
    // 独立脱附计时器：从附着开始累加，攻击重置 latchTimer 不影响它，达到 5000ms 后自动脱附
    this._detachTimer = 0;
    this.isLatched = false;

    // 吞噬者
    this.growPerKill = template.growPerKill || 2;
    this.maxSize = template.maxSize || 40;
    this.damagePerGrow = template.damagePerGrow || 3;
    this.killCount = 0;

    // 治疗者
    this.healAmount = template.healAmount || 5;
    this.healInterval = template.healInterval || 2000;
    this.healRange = template.healRange || 200;
    this.healTimer = 0;

    // 激光塔
    this.laserWidth = template.laserWidth || 4;
    this.laserDuration = template.laserDuration || 800;
    this.laserTimer = 0;
    this.isFiringLaser = false;
    this.laserAngle = 0;

    // 幽灵
    this.phaseThrough = template.phaseThrough || false;
    this.phaseChance = template.phaseChance || 0.3;

    // 幻影(残影)
    this.afterimageInterval = template.afterimageInterval || 2500;
    this.afterimageDuration = template.afterimageDuration || 1500;
    this.afterimageDamage = template.afterimageDamage || 8;
    this.afterimageTimer = 0;

    // 镜像
    this.reflectChance = template.reflectChance || 0;
    this.reflectDamage = template.reflectDamage || 0;

    // 磁铁
    this.pullStrength = template.pullStrength || 80;
    this.pullRange = template.pullRange || 250;

    // 时间
    this.slowFieldRange = template.slowFieldRange || 180;
    this.slowFieldAmount = template.slowFieldAmount || 0.35;

    // 虚空
    this.warpRadius = template.warpRadius || 100;

    // 混沌
    this.chaosInterval = template.chaosInterval || 3000;
    this.chaosTimer = 0;
    this.currentChaosAI = 'follow';

    // 狂战士
    this.berserkThreshold = template.berserkThreshold || 0.3;
    this.berserkSpeedBoost = template.berserkSpeedBoost || 1.8;
    this.berserkFireRateBoost = template.berserkFireRateBoost || 0.5;
    this.isBerserk = false;

    // 追踪子弹
    this.homing = template.homing || false;
    this.homingStrength = template.homingStrength || 0.03;

    // 池/临时状态: 重置那些仅在构造
    // 之后才被赋值的字段(如 _spawnedBy, _isMeteor, bossName),使回收的
    // 敌人绝不从上一生命泄漏状态。
    this._inPool = false;
    this._spawnedBy = null;
    this._isMeteor = false;
    this.bossName = null;
    // 精英词缀标志在 _applyAffixes() 中设置,绝不被构造
    // 函数体重新赋值,因此为池复用必须在此清除。
    this._volatile = false;
    this._volatileRadius = 0;
    this._volatileDamage = 0;
    this._ghost = false;
    this._regenRate = 0;
  }

  // ---------------------------------------------------------------------------
  // 精英词缀系统
  // ---------------------------------------------------------------------------
  _applyAffixes(template) {
    // 仅对精英敌人应用词缀(第 5、15、25 波等)
    const game = window.game;
    if (!game) return;

    // 检查是否为精英波(每 5 波,非 Boss 波)
    const waveSpawner = game._waveSpawner;
    if (!waveSpawner) return;

    const waveNumber = waveSpawner.waveNumber || 0;
    if (waveNumber % 5 !== 0 || waveNumber % 10 === 0) return;

    // 30% 几率获得词缀
    if (Math.random() > 0.3) return;

    // 可用词缀
    const affixes = [
      { id: 'berserker', name: '狂暴', color: '#ff4444', effect: () => {
        this.fireRate *= 0.5; // Attack twice as fast
        this.bulletConfig.speed *= 1.3;
      }},
      { id: 'split', name: '分裂', color: '#44ff44', effect: () => {
        this.splitCount = 2;
        this.splitType = 'small';
      }},
      { id: 'shield', name: '护盾', color: '#4488ff', effect: () => {
        this.shieldHp = this.maxHp * 0.3;
        this.shieldMaxHp = this.shieldHp;
      }},
      { id: 'regen', name: '再生', color: '#44ff88', effect: () => {
        this._regenRate = this.maxHp * 0.02; // 2% HP per second
      }},
      { id: 'fast', name: '迅捷', color: '#ffff44', effect: () => {
        this.speed *= 1.5;
        this.baseSpeed = this.speed;
      }},
      { id: 'tank', name: '坚韧', color: '#8844ff', effect: () => {
        this.maxHp *= 2;
        this.hp = this.maxHp;
        this.size *= 1.2;
      }},
      { id: 'volatile', name: '易爆', color: '#ff8800', effect: () => {
        this._volatile = true;
        this._volatileRadius = 100;
        this._volatileDamage = 30;
      }},
      { id: 'ghost', name: '幽灵', color: '#88ffff', effect: () => {
        this._ghost = true;
        this.hitRadius *= 0.5; // Harder to hit
      }},
    ];

    // 挑选 1-2 个随机词缀
    const count = Math.random() < 0.3 ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const affix = affixes[Math.floor(Math.random() * affixes.length)];
      if (!this.affixes.find(a => a.id === affix.id)) {
        this.affixes.push(affix);
        affix.effect();
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 更新
  // ---------------------------------------------------------------------------
  update(dt) {
    if (!this.active) return;

    const game = window.game;
    const cfg = GAME_CONFIG.BALANCE;

    this.moveTimer += dt * 1000;
    if (this.flashTimer > 0) this.flashTimer -= dt * 1000;
    // Boss 阶段色调计时器(阶段切换后的视觉发光)
    if (this._phaseTintTimer > 0) {
      this._phaseTintTimer -= dt * 1000;
      this._phaseTintIntensity = Math.max(0, this._phaseTintTimer / 1500);
      if (this._phaseTintTimer <= 0) this._phaseTintTimer = 0;
    }

    // --- 状态效果(在 AI 之前,使速度修正生效) ---
    // 冰冻: 停止移动
    if (this.frozenTimer > 0) {
      this.speed = 0;
      this.frozenTimer -= dt * 1000;
      if (this.frozenTimer <= 0) {
        this.frozenTimer = 0;
        this.speed = this.baseSpeed;
      }
    }
    // 减速: 降低速度(仅未冰冻时)
    else if (this.slowTimer > 0) {
      this.speed = this.baseSpeed * (1 - (this.slowAmount || 0.4));
      this.slowTimer -= dt * 1000;
      if (this.slowTimer <= 0) {
        this.slowTimer = 0;
        this.speed = this.baseSpeed;
      }
    }

    // 冰雪花粒子：冻结或减速时生成冰蓝色雪花粒子
    if ((this.frozenTimer > 0 || this.slowTimer > 0) && window.ParticleSystem) {
      this._iceParticleTimer = (this._iceParticleTimer || 0) + dt;
      if (this._iceParticleTimer >= 0.25) {
        this._iceParticleTimer = 0;
        window.ParticleSystem.spawn(this.x + (Math.random() - 0.5) * this.size * 1.5, this.y + (Math.random() - 0.5) * this.size, {
          count: 1, speed: 15, life: 700, colors: ['#66ddff', '#88ffff', '#aaeeff', '#ffffff'], size: 2, gravity: -20, isSquare: true
        });
      }
    }

    // 中毒持续伤害
    if (this.poisonTimer > 0) {
      var poisonDmg = this.poisonDamage * dt;
      var alive = this.takeDamage(poisonDmg);
      this.poisonTimer -= dt * 1000;
      if (this.poisonTimer <= 0) {
        this.poisonTimer = 0;
      }
      // 周期性显示持续伤害数字(每 0.5 秒)
      this._dotPoisonAccum = (this._dotPoisonAccum || 0) + poisonDmg;
      this._dotPoisonDisplayTimer = (this._dotPoisonDisplayTimer || 0) + dt;
      if (this._dotPoisonDisplayTimer >= 0.5) {
        if (window.ParticleSystem && this._dotPoisonAccum >= 1) {
          window.ParticleSystem.damageNumber(this.x, this.y - this.size, Math.round(this._dotPoisonAccum), '#55cc44');
        }
        this._dotPoisonAccum = 0;
        this._dotPoisonDisplayTimer = 0;
      }
      // 毒气泡粒子：每隔约0.3秒生成一个绿色上升气泡
      this._poisonBubbleTimer = (this._poisonBubbleTimer || 0) + dt;
      if (this._poisonBubbleTimer >= 0.3 && window.ParticleSystem) {
        this._poisonBubbleTimer = 0;
        window.ParticleSystem.spawn(this.x + (Math.random() - 0.5) * this.size, this.y, {
          count: 1, speed: 25, life: 600, colors: ['#55cc44', '#88ff66', '#aaffaa'], size: 3, gravity: -50
        });
      }
      if (!alive) {
        // 敌人死于中毒持续伤害 - 触发击杀处理
        if (window.handleEnemyKilled) window.handleEnemyKilled(this, false, 0);
        return;
      }
    }

    // 灼烧持续伤害
    if (this.burnTimer > 0) {
      var burnDmg = this.burnDamage * dt;
      var alive2 = this.takeDamage(burnDmg);
      this.burnTimer -= dt * 1000;
      if (this.burnTimer <= 0) {
        this.burnTimer = 0;
      }
      // 周期性显示持续伤害数字(每 0.5 秒)
      this._dotBurnAccum = (this._dotBurnAccum || 0) + burnDmg;
      this._dotBurnDisplayTimer = (this._dotBurnDisplayTimer || 0) + dt;
      if (this._dotBurnDisplayTimer >= 0.5) {
        if (window.ParticleSystem && this._dotBurnAccum >= 1) {
          window.ParticleSystem.damageNumber(this.x + 8, this.y - this.size, Math.round(this._dotBurnAccum), '#ff6600');
        }
        this._dotBurnAccum = 0;
        this._dotBurnDisplayTimer = 0;
      }
      // 火焰粒子：每隔约0.2秒生成橙红色上升火焰粒子
      this._fireParticleTimer = (this._fireParticleTimer || 0) + dt;
      if (this._fireParticleTimer >= 0.2 && window.ParticleSystem) {
        this._fireParticleTimer = 0;
        window.ParticleSystem.spawn(this.x + (Math.random() - 0.5) * this.size, this.y - this.size * 0.3, {
          count: 1, speed: 35, life: 400, colors: ['#ff4400', '#ff8800', '#ffcc00', '#ff6600'], size: 2.5, gravity: -80
        });
      }
      if (!alive2) {
        // 敌人死于灼烧持续伤害 - 触发击杀处理
        if (window.handleEnemyKilled) window.handleEnemyKilled(this, false, 0);
        return;
      }
    }

    // C3: 电击状态 - 周期性连锁闪电
    if (this._shockTimer > 0) {
      // 电击计时器
      this._shockTickTimer = (this._shockTickTimer || 0) + dt;
      var shockTickInterval = this._shockTickInterval || 0.5;
      if (this._shockTickTimer >= shockTickInterval) {
        this._shockTickTimer = 0;
        var shockTickDmg = this._shockDamage || 5;
        var alive3 = this.takeDamage(shockTickDmg);
        // 显示电击伤害数字
        if (window.ParticleSystem) {
          window.ParticleSystem.damageNumber(this.x + 12, this.y - this.size, Math.round(shockTickDmg), '#ffff44');
        }
        // 连锁至附近敌人
        if (game) {
          var shockTargets = [];
          for (var si = 0; si < game.enemies.length; si++) {
            var se = game.enemies[si];
            if (!se.active || se === this) continue;
            var sdx = se.x - this.x;
            var sdy = se.y - this.y;
            var sdist = Math.sqrt(sdx * sdx + sdy * sdy);
            if (sdist < this._shockChainRange) {
              shockTargets.push({ enemy: se, dist: sdist });
            }
          }
          shockTargets.sort(function(a, b) { return a.dist - b.dist; });
          var chainCount = Math.min(shockTargets.length, this._shockChainCount || 3);
          for (var ci = 0; ci < chainCount; ci++) {
            var chainTarget = shockTargets[ci].enemy;
            var chainDmg = Math.floor(shockTickDmg * 0.5);
            chainTarget.takeDamage(chainDmg);
            if (window.ParticleSystem) {
              window.ParticleSystem.lightning(this.x, this.y, chainTarget.x, chainTarget.y, '#ffff44');
              window.ParticleSystem.damageNumber(chainTarget.x, chainTarget.y - chainTarget.size / 2, chainDmg, '#ffdd00');
            }
          }
        }
        // 电击粒子
        if (window.ParticleSystem) {
          window.ParticleSystem.spawn(this.x + (Math.random() - 0.5) * this.size, this.y + (Math.random() - 0.5) * this.size, {
            count: 1, speed: 40, life: 250, colors: ['#ffff44', '#ffff88', '#ffffff'], size: 2, isSquare: true, gravity: -20
          });
        }
        if (!alive3) {
          if (window.handleEnemyKilled) window.handleEnemyKilled(this, false, 0);
          return;
        }
      }
      this._shockTimer -= dt * 1000;
      if (this._shockTimer <= 0) {
        this._shockTimer = 0;
      }
    }

    // --- 元素反应计时器 ---
    if (window.ElementalReactionSystem) {
      window.ElementalReactionSystem.updateTimers(this, dt);
    }
    // 麻痹: 停止移动(由 ElementalReactionSystem.updateTimers 处理)
    if (this._paralyzeTimer > 0) {
      this.speed = 0;
    }

    // 再生词缀
    if (this._regenRate && this._regenRate > 0) {
      this.hp = Math.min(this.maxHp, this.hp + this._regenRate * dt);
    }

    // 狂战士：HP低于阈值时进入狂暴状态
    if (this.type === 'berserker' && !this.isBerserk && this.hp / this.maxHp < this.berserkThreshold) {
      this.isBerserk = true;
      this.speed = this.baseSpeed * this.berserkSpeedBoost;
      this.fireRate = this.fireRate * this.berserkFireRateBoost;
      // 狂暴特效
      if (window.ParticleSystem) {
        window.ParticleSystem.spawn(this.x, this.y, {
          count: 10, speed: 50, life: 500, colors: ['#ff4400', '#ff6600', '#ff8800'], size: 3, gravity: -30
        });
      }
    }

    // --- AI 行为 ---
    this._executeAI(dt, game);

    // --- 越界移除 ---
    if (this.y > cfg.CANVAS_HEIGHT + 100) {
      this._remove();
      return;
    }
    // 若偏离侧边过远也移除
    if (this.x < -100 || this.x > cfg.CANVAS_WIDTH + 100) {
      // 仅移除漂离的非 Boss 敌人
      if (this.type !== 'boss' && (this.ai !== 'cross' || this.x < -150 || this.x > cfg.CANVAS_WIDTH + 150)) {
        this._remove();
        return;
      }
    }

    // --- 开火 ---
    this.fireTimer += dt * 1000;
    var effectiveFireRate = this.fireRate;
    if (this.burstFire && this.fireRate > 0) {
      if (this._burstShotsLeft > 0) {
        effectiveFireRate = Math.max(90, this.fireRate * 0.22);
        this._burstShotsLeft--;
      } else if (Math.random() < 0.018 * dt * 60) {
        this._burstShotsLeft = 3 + Math.floor(Math.random() * 5);
      }
    }
    if (this.fireTimer >= effectiveFireRate && this.fireRate > 0) {
      this.fireTimer = 0;
      this._fire(game);
    }

    // --- Boss 阶段切换 ---
    if (this.isBoss && this.phaseThresholds.length > 0) {
      const hpPercent = this.hp / this.maxHp;
      for (let i = 0; i < this.phaseThresholds.length; i++) {
        const phase = this.phaseThresholds[i];
        if (hpPercent <= phase.hpThreshold && this.bossPhase < i) {
          this.bossPhase = i;
          this._applyBossPhase(phase);
          break;
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // AI 行为
  // ---------------------------------------------------------------------------
  _executeAI(dt, game) {
    const player = game.player;
    const cfg = GAME_CONFIG.BALANCE;

    // --- AI 行为覆盖(策略行为) ---
    if (this.aiBehavior && player && player.active) {
      this._applyAIBehavior(dt, game, player, cfg);
    }

    // --- 移动模式系统(10 种) ---
    if (this.movementPattern) {
      this._applyMovementPattern(dt, game, player, cfg);
      return;
    }

    switch (this.ai) {
      case 'straight':
        this.y += this.speed * dt;
        break;

      case 'cross':
        this.y += this.speed * dt;
        this.x = this.startX + Math.sin(this.moveTimer * 0.003) * 80;
        break;

      case 'follow':
        this.y += this.speed * dt;
        if (player && player.active) {
          const dx = player.x - this.x;
          this.x += dx * 0.02;
        }
        break;

      case 'spiral':
        {
          const centerX = cfg.CANVAS_WIDTH / 2;
          const centerY = cfg.CANVAS_HEIGHT / 2;
          const angle = this.moveTimer * 0.002;
          const radius = 100 + this.moveTimer * 0.03;
          this.x = centerX + Math.cos(angle) * Math.min(radius, 300);
          this.y = centerY + Math.sin(angle * 0.7) * Math.min(radius * 0.7, 250);
          // 逐渐向下移动
          this.y += this.speed * dt * 0.3;
        }
        break;

      case 'aimed':
        this.y += this.speed * dt * 0.6;
        break;

      case 'boss':
        {
          // 阶段 1: 从顶部进入至中上位置
          const targetY = 80;
          const targetX = cfg.CANVAS_WIDTH / 2;
          if (this.y < targetY) {
            this.y += this.speed * dt;
          } else {
            // 复杂 Boss 移动模式
            this._bossMoveTimer = (this._bossMoveTimer || 0) + dt * 1000;
            this._bossMovePattern = this._bossMovePattern || 0;
            this._bossChargeTimer = this._bossChargeTimer || 0;
            this._bossTeleportCooldown = this._bossTeleportCooldown || 0;
            this._bossMinionTimer = (this._bossMinionTimer || 0) + dt * 1000;

            // 每 3-5 秒更换模式
            if (this._bossMoveTimer > 3000 + Math.random() * 2000) {
              this._bossMoveTimer = 0;
              this._bossMovePattern = (this._bossMovePattern + 1) % 4;
            }

            // 传送冷却
            this._bossTeleportCooldown -= dt * 1000;

            // 每 4-6 秒生成魔仆
            if (this._bossMinionTimer > 4000 + Math.random() * 2000) {
              this._bossMinionTimer = 0;
              this._spawnBossMinion(game, 'small');
            }

            switch (this._bossMovePattern) {
              case 0: // Sine wave movement
                this.y = targetY + Math.sin(this.moveTimer * 0.003) * 60;
                this.x = targetX + Math.sin(this.moveTimer * 0.002) * 180;
                break;

              case 1: // Charge toward player
                this._bossChargeTimer += dt * 1000;
                if (this._bossChargeTimer < 1000) {
                  // 蓄力 - 移向中心
                  this.x += (targetX - this.x) * 0.05;
                  this.y += (targetY - this.y) * 0.05;
                } else if (this._bossChargeTimer < 1500) {
                  // 冲锋!
                  if (game.player) {
                    const dx = game.player.x - this.x;
                    const dy = game.player.y - this.y;
                    const dist = Math.sqrt(dx * dx + dy * dy);
                    if (dist > 1) {
                      this.x += (dx / dist) * this.speed * 3 * dt;
                      this.y += (dy / dist) * this.speed * 3 * dt;
                    }
                  }
                } else {
                  this._bossChargeTimer = 0;
                  // 返回位置
                  this.x += (targetX - this.x) * 0.02;
                  this.y += (targetY - this.y) * 0.02;
                }
                break;

              case 2: // Arc movement (figure 8)
                const t = this.moveTimer * 0.002;
                this.x = targetX + Math.sin(t) * 200;
                this.y = targetY + Math.sin(t * 2) * 80;
                break;

              case 3: // Teleport
                if (this._bossTeleportCooldown <= 0) {
                  // 传送至随机位置
                  this.x = 50 + Math.random() * (cfg.CANVAS_WIDTH - 100);
                  this.y = 50 + Math.random() * 150;
                  this._bossTeleportCooldown = 2000 + Math.random() * 1000;
                  // 闪光效果
                  if (window.ParticleSystem) {
                    window.ParticleSystem.explosion(this.x, this.y, 'small');
                  }
                } else {
                  // 缓慢漂向中心
                  this.x += (targetX - this.x) * 0.01;
                  this.y += (targetY - this.y) * 0.01;
                }
                break;
            }

            // 保持 Boss 在边界内
            this.x = Math.max(30, Math.min(cfg.CANVAS_WIDTH - 30, this.x));
            this.y = Math.max(30, Math.min(cfg.CANVAS_HEIGHT * 0.4, this.y));
          }
        }
        break;

      default:
        // 默认: 直线向下
        this.y += this.speed * dt;
        break;

      // ---- 新敌人 AI 行为 ----
      case 'splitter':
        // 移动类似 'cross',但振幅更小
        this.y += this.speed * dt;
        this.x = this.startX + Math.sin(this.moveTimer * 0.002) * 60;
        break;

      case 'shielder':
        // 缓慢直线移动;护盾负责防御
        this.y += this.speed * dt;
        // 护盾回复
        if (this.shieldDepleted) {
          this.shieldRegenTimer += dt * 1000;
          if (this.shieldRegenTimer >= this.shieldRegenDelay) {
            this.shieldHp += this.shieldRegenRate * dt;
            if (this.shieldHp >= this.shieldMaxHp) {
              this.shieldHp = this.shieldMaxHp;
              this.shieldDepleted = false;
              this.shieldRegenTimer = 0;
            }
          }
        }
        break;

      case 'charger':
        this.chargeTimer += dt * 1000;
        if (this.isCharging) {
          // 向玩家冲锋
          this.x += Math.cos(this.chargeAngle) * this.chargeSpeed * dt;
          this.y += Math.sin(this.chargeAngle) * this.chargeSpeed * dt;
          // 短暂时间后或越过玩家后结束冲锋
          if (this.chargeTimer >= 800 || this.y > cfg.CANVAS_HEIGHT + 50) {
            this.isCharging = false;
            this.chargeTimer = 0;
            this.speed = this.baseSpeed;
          }
        } else {
          // 缓慢漂移
          this.y += this.speed * dt;
          if (player && player.active && this.chargeTimer >= this.chargeInterval) {
            this.isCharging = true;
            this.chargeTimer = 0;
            this.chargeAngle = Math.atan2(player.y - this.y, player.x - this.x);
          }
        }
        break;

      case 'weaver':
        // 八字形模式
        this.y += this.speed * dt * 0.7;
        this.x = this.startX + Math.sin(this.moveTimer * 0.003) * 120;
        if (player && player.active) {
          // 轻微追踪偏向
          this.x += (player.x - this.x) * 0.005;
        }
        break;

      case 'teleporter':
        // 原地停留,周期性传送
        this.teleportTimer += dt * 1000;
        if (this.teleportTimer >= this.teleportInterval) {
          this.teleportTimer = 0;
          // 传送至上半部随机位置
          this.x = 40 + Math.random() * (cfg.CANVAS_WIDTH - 80);
          this.y = 30 + Math.random() * (cfg.CANVAS_HEIGHT * 0.4);
          // 生成粒子效果
          if (window.spawnParticles) {
            window.spawnParticles(this.x, this.y, 'spark');
          }
        }
        break;

      case 'spawner':
        // 非常缓慢,停留在上中部,生成魔仆
        this.y += this.speed * dt;
        if (this.y > cfg.CANVAS_HEIGHT * 0.2) {
          this.y = cfg.CANVAS_HEIGHT * 0.15;
        }
        this.x = this.startX + Math.sin(this.moveTimer * 0.001) * 100;
        // 生成魔仆
        this.spawnTimer += dt * 1000;
        if (this.spawnTimer >= this.spawnInterval) {
          this.spawnTimer = 0;
          this._spawnMinion(game);
        }
        break;

      case 'tank':
        // 非常缓慢,直线向下,吸收伤害
        this.y += this.speed * dt;
        // 轻微摇摆
        this.x = this.startX + Math.sin(this.moveTimer * 0.001) * 30;
        break;

      case 'sniperElite':
        // 停留在顶部,不下移
        if (this.y < this.targetY) {
          this.y += this.speed * dt * 2;
        } else {
          this.y = this.targetY;
          // 缓慢摇摆
          this.x = this.startX + Math.sin(this.moveTimer * 0.0015) * 80;
        }
        break;

      case 'sniper':
        // 站桩狙击：进入屏幕后停在 targetY，瞄准玩家，蓄力（前摇）后射出一发
        {
          // 进入屏幕: 俯冲至保持高度
          if (this.y < this.targetY) {
            this.y += this.speed * dt * 2;
          } else {
            // 到位后保持位置
            this.y = this.targetY;
            // 缓慢摇摆 while tracking the player horizontally (aiming)
            this.x = this.startX + Math.sin(this.moveTimer * 0.0015) * 60;
            if (player && player.active) {
              this.x += (player.x - this.x) * 0.02;
            }
            // Windup (前摇): keep the trigger pressed while charging,
            // 蓄力完成后立即释放一发瞄准射击。
            this._sniperCharge = (this._sniperCharge || 0) + dt * 1000;
            if (this._sniperCharge >= 900) {
              this._sniperCharge = 0;
              this.fireTimer = this.fireRate; // 蓄满：立即打出一发（_fire 会走 aimed）
            } else {
              this.fireTimer = 0; // 蓄力中不开火
            }
          }
        }
        break;

      case 'swarmer':
        // 群体移动 - 交织在一起
        this.y += this.speed * dt * 0.8;
        this.x = this.startX + Math.sin(this.moveTimer * 0.004 + this.swarmPhase) * 100;
        // 轻微垂直浮动
        this.y += Math.sin(this.moveTimer * 0.003 + this.swarmPhase * 1.5) * 15;
        // 漂向蜂群质心(共享缓存,每 0.25 秒由 game._updateSwarmCentroid 重算)
        if (game && game._swarmCentroid && game._swarmCentroid.valid) {
          const sc = game._swarmCentroid;
          // 原逻辑求的是"其他 swarmer"的质心（排除自身），共享缓存含自身，这里做 O(1) 反解
          if (this.isCharging) {
            // 冲锋中的 swarmer 不在缓存计数内，直接用整体质心
            this.x += (sc.x - this.x) * 0.01;
            this.y += (sc.y - this.y) * 0.005;
          } else if (sc.count > 1) {
            const inv = 1 / (sc.count - 1);
            const avgX = (sc.x * sc.count - this.x) * inv;
            const avgY = (sc.y * sc.count - this.y) * inv;
            this.x += (avgX - this.x) * 0.01;
            this.y += (avgY - this.y) * 0.005;
          }
          // count <= 1 且自身未冲锋：无其他 swarmer，质心退化为自身，不移动
        }
        break;

      case 'kamikaze':
        // 以高速直接向玩家冲锋
        if (player && player.active) {
          const dx = player.x - this.x;
          const dy = player.y - this.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist > 0) {
            this.x += (dx / dist) * this.speed * dt * 1.5;
            this.y += (dy / dist) * this.speed * dt * 1.5;
          }
        } else {
          this.y += this.speed * dt;
        }
        break;

      // ---- Boss AI 行为 ----
      case 'boss_guardian':
        {
          // 阶段 1: 从顶部进入
          const targetY = 80;
          const targetX = cfg.CANVAS_WIDTH / 2;
          if (this.y < targetY) {
            this.y += this.speed * dt;
          } else {
            this.y = targetY;
            this.x = targetX + Math.sin(this.moveTimer * 0.0015) * 120;
          }
          // 旋转护盾
          const shieldSpeed = 0.002 + this.bossPhase * 0.001;
          for (const shield of this.activeShields) {
            shield.angle = (shield.angle + shieldSpeed * dt * 1000) % (Math.PI * 2);
          }
          // 阶段破坏: 移除护盾
          if (this.bossPhase >= 0 && this.activeShields.length > 3 - (this.bossPhase + 1)) {
            // 持续移除直至剩余 (3 - phaseIndex) 个护盾
            while (this.activeShields.length > Math.max(0, this.shieldCount - this.bossPhase)) {
              const removed = this.activeShields.pop();
              if (window.spawnParticles) {
                const sx = this.x + Math.cos(removed.angle) * removed.radius;
                const sy = this.y + Math.sin(removed.angle) * removed.radius;
                window.spawnParticles(sx, sy, 'explosion');
              }
            }
          }
        }
        break;

      case 'boss_summoner':
        {
          const targetY = 60;
          const targetX = cfg.CANVAS_WIDTH / 2;
          if (this.y < targetY) {
            this.y += this.speed * dt;
          } else {
            this.y = targetY;
            this.x = targetX + Math.sin(this.moveTimer * 0.002) * 140;
          }
          // 生成魔仆
          this.bossSpawnTimer += dt * 1000;
          const interval = this.bossSpawnInterval / (1 + this.bossPhase * 0.5);
          if (this.bossSpawnTimer >= interval) {
            this.bossSpawnTimer = 0;
            const minionType = this.bossPhase >= 1 ? 'elite' : 'medium';
            this._spawnBossMinion(game, minionType);
          }
        }
        break;

      case 'boss_dragon':
        {
          // 正弦波移动
          const targetY = 90;
          if (this.y < targetY) {
            this.y += this.speed * dt;
          } else {
            this.y = targetY + Math.sin(this.moveTimer * 0.003) * 100;
            this.x = cfg.CANVAS_WIDTH / 2 + Math.sin(this.moveTimer * 0.002 + 1) * 180;
          }
          // 火焰吐息
          this.fireBreathTimer += dt * 1000;
          if (this.fireBreathTimer >= this.fireBreathCooldown) {
            this.fireBreathTimer = 0;
            this._fireBreath(game);
          }
          // 尾扫(阶段 2+)
          if (this.bossPhase >= 1 && this.tailSwipeCooldown > 0) {
            this.tailSwipeTimer += dt * 1000;
            if (this.tailSwipeTimer >= this.tailSwipeCooldown) {
              this.tailSwipeTimer = 0;
              this._tailSwipe(game);
            }
          }
        }
        break;

      case 'boss_phantom':
        {
          // 幻影 Boss: 传送 + 区域封锁
          this._phantomTimer = (this._phantomTimer || 0) + dt * 1000;
          this._phantomTeleportCooldown = (this._phantomTeleportCooldown || 3000) - dt * 1000;
          this._phantomCloneTimer = (this._phantomCloneTimer || 0) + dt * 1000;

          // 从顶部进入
          const targetY = 100;
          if (this.y < targetY) {
            this.y += this.speed * dt;
          } else {
            // 传送模式
            if (this._phantomTeleportCooldown <= 0) {
              // 传送至随机位置
              this.x = 50 + Math.random() * (cfg.CANVAS_WIDTH - 100);
              this.y = 50 + Math.random() * 150;
              this._phantomTeleportCooldown = this.bossPhase >= 1 ? 1500 : 3000;
              // 闪光效果
              if (window.ParticleSystem) {
                window.ParticleSystem.explosion(this.x, this.y, 'small');
              }
              // 传送时开火爆发
              this._fireBurst(game);
            } else {
              // 缓慢漂移
              const centerX = cfg.CANVAS_WIDTH / 2;
              const centerY = 120;
              this.x += (centerX + Math.sin(this.moveTimer * 0.002) * 150 - this.x) * 0.02;
              this.y += (centerY + Math.cos(this.moveTimer * 0.003) * 50 - this.y) * 0.02;
            }

            // 阶段 2+: 创建幻影克隆
            if (this.bossPhase >= 1 && this._phantomCloneTimer >= 5000) {
              this._phantomCloneTimer = 0;
              this._spawnPhantomClone(game);
            }
          }
        }
        break;

      // ---- 30种新敌人 AI ----
      case 'invisible':
        // 隐身者：周期性隐身，移动时跟踪玩家
        {
          this.y += this.speed * dt;
          if (player && player.active) {
            const dx = player.x - this.x;
            this.x += dx * 0.015;
          }
          // 隐身逻辑
          this.invisibleTimer += dt * 1000;
          if (!this.isInvisible && this.invisibleTimer >= this.invisibleInterval) {
            this.isInvisible = true;
            this.invisibleTimer = 0;
          }
          if (this.isInvisible) {
            this.alpha = Math.max(0.1, this.alpha - dt * 2);
            if (this.invisibleTimer >= this.invisibleDuration) {
              this.isInvisible = false;
              this.invisibleTimer = 0;
            }
          } else {
            this.alpha = Math.min(1, this.alpha + dt * 3);
          }
        }
        break;

      case 'splitMaster':
        // 多级分裂者：类似splitter但可多次分裂
        this.y += this.speed * dt;
        this.x = this.startX + Math.sin(this.moveTimer * 0.002) * 80;
        break;

      case 'parasite':
        // 寄生者：快速接近玩家并附着造成持续伤害
        if (this.isLatched && player && player.active) {
          // 附着在玩家身上
          this.x = player.x + Math.sin(this.moveTimer * 0.01) * 15;
          this.y = player.y - 20 + Math.cos(this.moveTimer * 0.008) * 5;
          this.latchTimer += dt * 1000;
          this._detachTimer += dt * 1000;
          if (this.latchTimer >= this.latchInterval) {
            this.latchTimer = 0;
            if (game.playerTakeDamage) {
              game.playerTakeDamage(this.latchDamage, 'elite');
            } else if (player.takeDamage) {
              player.takeDamage(this.latchDamage);
            }
          }
          // 附着时间过长自动脱落（用独立计时器，攻击重置不影响）
          if (this._detachTimer >= 5000) {
            this.isLatched = false;
            this._detachTimer = 0;
            this.y -= 50;
          }
        } else {
          // 快速接近玩家
          if (player && player.active) {
            const dx = player.x - this.x;
            const dy = player.y - this.y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist < this.latchRange) {
              this.isLatched = true;
              this.latchTimer = 0;
              this._detachTimer = 0;
            } else if (dist > 0) {
              this.x += (dx / dist) * this.speed * dt * 1.3;
              this.y += (dy / dist) * this.speed * dt * 1.3;
            }
          } else {
            this.y += this.speed * dt;
          }
        }
        break;

      case 'devourer':
        // 吞噬者：击杀后变大变强
        this.y += this.speed * dt;
        if (player && player.active) {
          const dx = player.x - this.x;
          this.x += dx * 0.012;
        }
        // 根据击杀数调整大小（在takeDamage的onDeath回调中处理增长）
        break;

      case 'healer':
        // 治愈者：治疗附近友军，保持距离
        {
          this.y += this.speed * dt * 0.5;
          this.x = this.startX + Math.sin(this.moveTimer * 0.002) * 100;
          // 治疗附近友军
          this.healTimer += dt * 1000;
          if (this.healTimer >= this.healInterval) {
            this.healTimer = 0;
            if (game.enemies) {
              for (let i = 0; i < game.enemies.length; i++) {
                const ally = game.enemies[i];
                if (ally.active && ally !== this && !ally.isBoss) {
                  const adx = ally.x - this.x;
                  const ady = ally.y - this.y;
                  const aDist = Math.sqrt(adx * adx + ady * ady);
                  if (aDist < this.healRange && ally.hp < ally.maxHp) {
                    ally.hp = Math.min(ally.maxHp, ally.hp + this.healAmount);
                    // 治疗特效
                    if (window.ParticleSystem) {
                      window.ParticleSystem.spawn(ally.x, ally.y - ally.size, {
                        count: 3, speed: 20, life: 500, colors: ['#44ff88', '#88ffaa', '#ffffff'], size: 2, gravity: -30
                      });
                    }
                  }
                }
              }
            }
          }
        }
        break;

      case 'laserTower':
        // 激光塔：发射激光束
        {
          if (this.y < this.targetY) {
            this.y += this.speed * dt * 2;
          } else {
            this.y = this.targetY;
            this.x = this.startX + Math.sin(this.moveTimer * 0.001) * 40;
          }
          // 激光充能和发射
          this.laserTimer += dt * 1000;
          if (!this.isFiringLaser && this.laserTimer >= this.fireRate && this._isInVisibleArea()) {
            this.isFiringLaser = true;
            this.laserTimer = 0;
            // 锁定玩家角度
            if (player && player.active) {
              this.laserAngle = Math.atan2(player.y - this.y, player.x - this.x);
            }
          }
          if (this.isFiringLaser) {
            if (this.laserTimer >= this.laserDuration) {
              this.isFiringLaser = false;
              this.laserTimer = 0;
            }
            // 激光碰撞检测（按间隔扣血，避免每帧连扣）
            this._laserDmgTimer = (this._laserDmgTimer || 0) + dt * 1000;
            if (player && player.active && this._laserDmgTimer >= 200) {
              const px = player.x - this.x;
              const py = player.y - this.y;
              const dist = Math.sqrt(px * px + py * py);
              const angleToPlayer = Math.atan2(py, px);
              const angleDiff = Math.abs(angleToPlayer - this.laserAngle);
              if (angleDiff < 0.1 && dist < 500) {
                this._laserDmgTimer = 0;
                const laserDmg = Math.max(1, Math.floor(this.bulletConfig.damage * 0.35));
                if (game.playerTakeDamage) {
                  game.playerTakeDamage(laserDmg, 'normal');
                } else if (player.takeDamage) {
                  player.takeDamage(laserDmg);
                }
              }
            }
          }
        }
        break;

      case 'ghost':
        // 幽灵：可穿越子弹
        this.y += this.speed * dt;
        this.x = this.startX + Math.sin(this.moveTimer * 0.003) * 100;
        if (player && player.active) {
          const dx = player.x - this.x;
          this.x += dx * 0.008;
        }
        // 穿越效果：半透明
        this.alpha = 0.6 + Math.sin(this.moveTimer * 0.005) * 0.2;
        break;

      case 'phantom':
        // 幻影：留下残影
        this.y += this.speed * dt;
        this.x = this.startX + Math.sin(this.moveTimer * 0.004) * 120;
        if (player && player.active) {
          const dx = player.x - this.x;
          this.x += dx * 0.01;
        }
        // 生成残影
        this.afterimageTimer += dt * 1000;
        if (this.afterimageTimer >= this.afterimageInterval) {
          this.afterimageTimer = 0;
          this._spawnAfterimage(game);
        }
        break;

      case 'mirror':
        // 镜像：反弹伤害
        this.y += this.speed * dt;
        this.x = this.startX + Math.sin(this.moveTimer * 0.002) * 80;
        if (player && player.active) {
          const dx = player.x - this.x;
          this.x += dx * 0.01;
        }
        // 反射效果在takeDamage中处理
        break;

      case 'magnet':
        // 磁铁：吸引玩家
        this.y += this.speed * dt;
        this.x = this.startX + Math.sin(this.moveTimer * 0.0015) * 60;
        // 吸引玩家
        if (player && player.active) {
          const dx = this.x - player.x;
          const dy = this.y - player.y;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < this.pullRange && dist > 0) {
            const force = this.pullStrength * (1 - dist / this.pullRange);
            player.x += (dx / dist) * force * dt;
            player.y += (dy / dist) * force * dt * 0.3;
          }
        }
        break;

      case 'time':
        // 时间者：减速力场
        this.y += this.speed * dt;
        this.x = this.startX + Math.sin(this.moveTimer * 0.002) * 90;
        if (player && player.active) {
          const dx = player.x - this.x;
          this.x += dx * 0.008;
        }
        // 减速力场效果（对玩家子弹减速）
        // 在碰撞系统中处理
        break;

      case 'voidEnemy':
        // 虚空者：随机传送
        this.teleportTimer += dt * 1000;
        if (this.teleportTimer >= this.teleportInterval) {
          this.teleportTimer = 0;
          // 传送特效
          if (window.ParticleSystem) {
            window.ParticleSystem.spawn(this.x, this.y, {
              count: 8, speed: 40, life: 400, colors: ['#4422aa', '#6644cc', '#8866ff'], size: 3, gravity: 0
            });
          }
          this.x = 40 + Math.random() * (cfg.CANVAS_WIDTH - 80);
          this.y = 30 + Math.random() * (cfg.CANVAS_HEIGHT * 0.4);
          // 传送后特效
          if (window.ParticleSystem) {
            window.ParticleSystem.spawn(this.x, this.y, {
              count: 8, speed: 40, life: 400, colors: ['#4422aa', '#6644cc', '#8866ff'], size: 3, gravity: 0
            });
          }
        }
        // 缓慢移动
        this.y += this.speed * dt * 0.3;
        this.x += Math.sin(this.moveTimer * 0.003) * 50 * dt;
        break;

      case 'chaos':
        // 混沌者：随机切换AI行为
        this.chaosTimer += dt * 1000;
        if (this.chaosTimer >= this.chaosInterval) {
          this.chaosTimer = 0;
          const aiOptions = ['follow', 'cross', 'straight', 'spiral'];
          this.currentChaosAI = aiOptions[Math.floor(Math.random() * aiOptions.length)];
          // 切换特效
          if (window.ParticleSystem) {
            window.ParticleSystem.spawn(this.x, this.y, {
              count: 5, speed: 30, life: 300, colors: ['#ff44ff', '#ff88ff', '#ffaaff'], size: 2, gravity: 0
            });
          }
        }
        // 执行当前AI
        switch (this.currentChaosAI) {
          case 'follow':
            this.y += this.speed * dt;
            if (player && player.active) {
              const dx = player.x - this.x;
              this.x += dx * 0.02;
            }
            break;
          case 'cross':
            this.y += this.speed * dt;
            this.x = this.startX + Math.sin(this.moveTimer * 0.003) * 80;
            break;
          case 'straight':
            this.y += this.speed * dt;
            break;
          case 'spiral':
            {
              const centerX = cfg.CANVAS_WIDTH / 2;
              const angle = this.moveTimer * 0.002;
              this.x = centerX + Math.cos(angle) * 100;
              this.y += this.speed * dt * 0.5;
            }
            break;
        }
        break;
    }
  }

  // ---------------------------------------------------------------------------
  // 移动模式(10 种)
  // ---------------------------------------------------------------------------
  _applyMovementPattern(dt, game, player, cfg) {
    const t = this.moveTimer;
    const W = cfg.CANVAS_WIDTH;
    const H = cfg.CANVAS_HEIGHT;

    switch (this.movementPattern) {
      case 'linear':
        // 简单直线下降,带轻微漂移
        this.y += this.speed * dt;
        this.x += Math.sin(this._patternPhase + t * 0.001) * 0.3;
        break;

      case 'sineWave':
        // 下降时平滑正弦波水平振荡
        this.y += this.speed * dt;
        this.x = this.startX + Math.sin(t * this._patternFrequency + this._patternPhase) * this._patternAmplitude;
        break;

      case 'circular':
        // 围绕中心点旋转,缓慢向下漂移
        {
          const centerX = this.startX || W / 2;
          const centerY = Math.min(this.y + 50, H * 0.35);
          this._orbitAngle += this.speed * 0.015 * dt;
          this.x = centerX + Math.cos(this._orbitAngle) * this._orbitRadius;
          this.y = centerY + Math.sin(this._orbitAngle) * this._orbitRadius * 0.6;
          this.y += this.speed * dt * 0.15; // Slow downward drift
        }
        break;

      case 'figure8':
        // 八字形模式: Lissajous 2:1 (x=sin(t), y=sin(2t)) while descending
        {
          const f8t = t * 0.002;
          const amp = this._patternAmplitude;
          const centerX = this.startX || W / 2;
          this.x = centerX + Math.sin(f8t) * amp;
          // 双瓣垂直轨迹(双频正弦)带向下漂移
          this.y += this.speed * dt * 0.35;
          this.y += Math.sin(f8t * 2) * amp * 0.6 * dt;
        }
        break;

      case 'diveBomb':
        // 三阶段: 从顶部接近,快速俯冲向目标区域,拉起
        {
          if (this._diveBombPhase === 'approach') {
            // 缓慢下降至交战高度
            this.y += this.speed * 0.5 * dt;
            this.x = this.startX + Math.sin(t * 0.002) * 40;
            if (this.y > H * 0.15) {
              this._diveBombPhase = 'dive';
              // 选择俯冲目标(玩家位置或随机)
              if (player && player.active) {
                this._diveBombTarget = { x: player.x, y: player.y };
              } else {
                this._diveBombTarget = { x: W * (0.2 + Math.random() * 0.6), y: H * 0.7 };
              }
            }
          } else if (this._diveBombPhase === 'dive') {
            // 快速斜向俯冲向目标
            const dx = this._diveBombTarget.x - this.x;
            const dy = this._diveBombTarget.y - this.y;
            const dist = Math.sqrt(dx * dx + dy * dy);
            if (dist > 10) {
              const diveSpeed = this.speed * 3;
              this.x += (dx / dist) * diveSpeed * dt;
              this.y += (dy / dist) * diveSpeed * dt;
            } else {
              this._diveBombPhase = 'ascend';
            }
          } else if (this._diveBombPhase === 'ascend') {
            // 拉起
            this.y -= this.speed * 1.2 * dt;
            this.x += Math.sin(t * 0.004) * 2;
            if (this.y < -20) {
              this._diveBombPhase = 'approach';
              this.startX = 50 + Math.random() * (W - 100);
              this.y = -30;
            }
          }
        }
        break;

      case 'tracking':
        // 预判追踪: 瞄准玩家将要到达的位置,而非当前位置
        {
          this.y += this.speed * 0.6 * dt;
          if (player && player.active) {
            // 根据速度预判玩家位置
            const predictTime = Math.abs(player.y - this.y) / Math.max(this.speed, 1);
            const predictedX = player.x + (player.vx || 0) * predictTime * 0.3;
            const dx = predictedX - this.x;
            this.x += dx * 0.035 * this.speed * dt;
          }
          // 轻微正弦叠加使路径更难预测
          this.x += Math.sin(t * 0.0025 + this._patternPhase) * 0.8;
        }
        break;

      case 'randomWalk':
        // 间隔随机改变方向
        {
          this._randomWalkTimer -= dt * 1000;
          if (this._randomWalkTimer <= 0) {
            this._randomWalkTimer = 800 + Math.random() * 1200;
            this._randomWalkDirX = (Math.random() - 0.5) * 2;
            this._randomWalkDirY = 0.3 + Math.random() * 0.7;
          }
          this.x += this._randomWalkDirX * this.speed * 0.6 * dt;
          this.y += this._randomWalkDirY * this.speed * dt;
          // 柔和边界反弹
          if (this.x < 20) { this.x = 20; this._randomWalkDirX = Math.abs(this._randomWalkDirX); }
          if (this.x > W - 20) { this.x = W - 20; this._randomWalkDirX = -Math.abs(this._randomWalkDirX); }
        }
        break;

      case 'zigzag':
        // 尖锐锯齿: 在斜左下与斜右下之间交替
        {
          const zigPeriod = 1200; // ms per zig
          const phase = Math.floor(t / zigPeriod) % 2;
          const zigProgress = (t % zigPeriod) / zigPeriod;
          const zigWidth = this._patternAmplitude * 1.2;
          if (phase === 0) {
            this.x = this.startX - zigWidth * 0.5 + zigWidth * zigProgress;
          } else {
            this.x = this.startX + zigWidth * 0.5 - zigWidth * zigProgress;
          }
          this.y += this.speed * dt;
        }
        break;

      case 'spiral':
        // 下降时扩展螺旋路径
        {
          const centerX = W / 2;
          const angle = t * 0.002;
          const radius = 60 + t * 0.025;
          this.x = centerX + Math.cos(angle + this._patternPhase) * Math.min(radius, 250);
          this.y += this.speed * dt * 0.4;
          this.x += Math.sin(t * 0.001) * 20; // Secondary oscillation
        }
        break;

      case 'vFormation':
        // V 形编队移动: 相对虚拟领队定位
        {
          this.y += this.speed * dt;
          const leaderX = W / 2 + Math.sin(t * 0.0015) * 120;
          const leaderY = this.y;
          this.x += (leaderX + this._formationOffset.x - this.x) * 0.04;
          this.y += (leaderY + this._formationOffset.y - this.y) * 0.02;
        }
        break;

      case 'uFormation':
        // U 形编队: 带开口的弧形移动
        {
          this.y += this.speed * 0.7 * dt;
          const uPhase = t * 0.002;
          const uRadius = this._patternAmplitude;
          const uAngle = this._formationOffset.x * 0.02 + Math.PI * 0.15;
          this.x = W / 2 + Math.sin(uPhase + uAngle) * uRadius;
          // 基于编队偏移的垂直变化
          this.y += Math.cos(uPhase + this._formationOffset.y * 0.01) * 10 * dt;
        }
        break;

      default:
        // 兜底: 直线向下
        this.y += this.speed * dt;
        break;
    }

    // 保持边界内
    if (!this.isBoss) {
      this.x = Math.max(-20, Math.min(W + 20, this.x));
    }
  }

  // ---------------------------------------------------------------------------
  // AI 行为 (5 strategic behaviors)
  // ---------------------------------------------------------------------------
  _applyAIBehavior(dt, game, player, cfg) {
    const dx = player.x - this.x;
    const dy = player.y - this.y;
    const distToPlayer = Math.sqrt(dx * dx + dy * dy);
    const W = cfg.CANVAS_WIDTH;

    switch (this.aiBehavior) {
      case 'aggressive':
        // 保持偏好距离: 过远则接近,过近则后退
        {
          const preferred = this._preferredDistance;
          const tolerance = 40;
          if (distToPlayer > preferred + tolerance) {
            // 过远: 移近
            const factor = Math.min(1, (distToPlayer - preferred) / 200) * 0.6;
            this.x += dx * factor * dt;
            this.y += dy * factor * dt * 0.3;
          } else if (distToPlayer < preferred - tolerance) {
            // 过近: 后退
            const factor = Math.min(1, (preferred - distToPlayer) / 100) * 0.4;
            this.x -= dx * factor * dt;
            this.y -= dy * factor * dt * 0.2;
          }
          // 轻微侧移使更难被命中
          this.x += Math.sin(this.moveTimer * 0.005) * this.speed * 0.3 * dt;
        }
        break;

      case 'charger':
        // 激进冲向玩家,短暂冷却后撤退
        {
          this._behaviorTimer += dt * 1000;
          const chargeDuration = 2000;
          const restDuration = 1500;
          const cycleTime = chargeDuration + restDuration;
          const phase = this._behaviorTimer % cycleTime;

          if (phase < chargeDuration) {
            // 冲锋: 冲向玩家
            if (distToPlayer > 1) {
              const rushSpeed = this.speed * 2.5;
              this.x += (dx / distToPlayer) * rushSpeed * dt;
              this.y += (dy / distToPlayer) * rushSpeed * dt;
            }
          } else {
            // 休息: 后撤并重新定位
            if (distToPlayer > 1) {
              this.x -= (dx / distToPlayer) * this.speed * 0.5 * dt;
              this.y -= (dy / distToPlayer) * this.speed * 0.3 * dt;
            }
          }
        }
        break;

      case 'orbiter':
        // 以偏好距离环绕玩家
        {
          this._orbitAngle += this.speed * 0.008 * dt;
          const preferred = this._preferredDistance;
          // 平滑调整轨道半径至偏好距离
          const radiusError = distToPlayer - preferred;
          const targetX = player.x + Math.cos(this._orbitAngle) * preferred;
          const targetY = player.y + Math.sin(this._orbitAngle) * preferred * 0.5;
          this.x += (targetX - this.x) * 0.03 * this.speed * dt;
          this.y += (targetY - this.y) * 0.03 * this.speed * dt;
          // 保持敌人位于玩家上方(不越过屏幕中心下方)
          if (this.y > cfg.CANVAS_HEIGHT * 0.6) {
            this.y = cfg.CANVAS_HEIGHT * 0.6;
          }
        }
        break;

      case 'flee':
        // 远离玩家,左右闪避
        {
          if (distToPlayer > 1 && distToPlayer < this._preferredDistance * 1.5) {
            // 远离玩家
            const fleeSpeed = this.speed * 1.2;
            this.x -= (dx / distToPlayer) * fleeSpeed * dt;
            this.y -= (dy / distToPlayer) * fleeSpeed * 0.5 * dt;
          }
          // 逃跑时锯齿移动
          this.x += Math.sin(this.moveTimer * 0.006) * this.speed * 0.8 * dt;
          // 限制在屏幕内
          this.x = Math.max(20, Math.min(W - 20, this.x));
          this.y = Math.max(20, Math.min(cfg.CANVAS_HEIGHT * 0.5, this.y));
        }
        break;

      case 'support':
        // 跟随附近友军,位于其后
        {
          let allyX = 0, allyY = 0, allyCount = 0;
          if (game.enemies) {
            for (let i = 0; i < game.enemies.length; i++) {
              const e = game.enemies[i];
              if (e.active && e !== this && !e.isBoss) {
                const adx = e.x - this.x;
                const ady = e.y - this.y;
                const aDist = Math.sqrt(adx * adx + ady * ady);
                if (aDist < 200) {
                  allyX += e.x;
                  allyY += e.y;
                  allyCount++;
                }
              }
            }
          }
          if (allyCount > 0) {
            // 移向友军集群中心,但保持稍靠后(y 更大)
            const clusterX = allyX / allyCount;
            const clusterY = allyY / allyCount;
            this.x += (clusterX - this.x) * 0.015 * this.speed * dt;
            this.y += ((clusterY + 30) - this.y) * 0.01 * this.speed * dt;
          } else {
            // 附近无友军: 缓慢漂向玩家
            if (distToPlayer > 1) {
              this.x += (dx / distToPlayer) * this.speed * 0.3 * dt;
              this.y += (dy / distToPlayer) * this.speed * 0.15 * dt;
            }
          }
        }
        break;
    }
  }

  // ---------------------------------------------------------------------------
  // 幻影 Boss 特殊攻击
  // ---------------------------------------------------------------------------
  _fireBurst(game) {
    if (!game.player) return;
    if (!this._isInVisibleArea()) return;
    const count = 12;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 / count) * i;
      const speed = this.bulletConfig.speed;
      if (window.BulletPatterns) {
        window.BulletPatterns.normal(
          this.x, this.y, angle, speed,
          this.bulletConfig.damage, this.bulletConfig.color, this.bulletConfig.color
        );
      }
    }
  }

  _spawnPhantomClone(game) {
    // 生成数秒后爆炸的较弱克隆
    const cloneTemplate = {
      hp: this.maxHp * 0.1,
      speed: 0,
      damage: this.damage * 0.5,
      score: 100,
      xp: 50,
      size: this.size * 0.7,
      color: '#88ffff',
      type: 'kamikaze',
      ai: 'straight',
      bulletSpeed: 0,
      fireRate: 99999,
      hitRadius: this.size * 0.7,
      explodeRadius: 120,
      explodeDamage: 30,
    };

    const clone = new Enemy({
      x: this.x + (Math.random() - 0.5) * 100,
      y: this.y + (Math.random() - 0.5) * 80,
    }, cloneTemplate, game.difficulty);

    // 克隆 3 秒后爆炸
    clone._cloneTimer = 3000;
    clone._isClone = true;
    const originalUpdate = clone.update.bind(clone);
    clone.update = function(dt) {
      this._cloneTimer -= dt * 1000;
      if (this._cloneTimer <= 0) {
        this.hp = 0;
        this._onDeath();
        return;
      }
      originalUpdate(dt);
    };

    game.addEntity(clone);
  }

  // ---------------------------------------------------------------------------
  // PHANTOM: SPAWN AFTERIMAGE (残影)
  // ---------------------------------------------------------------------------
  _spawnAfterimage(game) {
    if (!game || !game.addEntity) return;
    // 创建一个短暂存在的残影
    const afterimageTemplate = {
      hp: this.maxHp * 0.05,
      speed: 0,
      damage: this.afterimageDamage || 8,
      score: 0,
      xp: 0,
      size: this.size * 0.9,
      color: this.color,
      type: 'kamikaze',
      ai: 'straight',
      bulletSpeed: 0,
      fireRate: 99999,
      hitRadius: this.size * 0.8,
      explodeRadius: 60,
      explodeDamage: this.afterimageDamage || 8,
    };

    const afterimage = new Enemy({
      x: this.x + (Math.random() - 0.5) * 30,
      y: this.y + (Math.random() - 0.5) * 20,
    }, afterimageTemplate, game.difficulty || 0);

    // 残影在短时间内消失
    afterimage._afterimageTimer = this.afterimageDuration || 1500;
    afterimage._isAfterimage = true;
    afterimage.alpha = 0.5;
    const originalUpdate = afterimage.update.bind(afterimage);
    afterimage.update = function(dt) {
      this._afterimageTimer -= dt * 1000;
      this.alpha = Math.max(0, this._afterimageTimer / (this.afterimageDuration || 1500));
      if (this._afterimageTimer <= 0) {
        this.active = false;
        this._remove();
        return;
      }
      originalUpdate(dt);
    };

    game.addEntity(afterimage);
  }

  // ---------------------------------------------------------------------------
  // 应用 Boss 阶段
  // ---------------------------------------------------------------------------
  _applyBossPhase(phase) {
    if (phase.bulletCount !== undefined) this.bulletConfig.count = phase.bulletCount;
    if (phase.spreadAngle !== undefined) this.bulletConfig.spreadAngle = phase.spreadAngle;
    if (phase.fireRate !== undefined) this.fireRate = phase.fireRate;
    if (phase.bulletSpeed !== undefined) this.bulletConfig.speed = phase.bulletSpeed;

    var game = window.game;
    var phaseNum = this.bossPhase + 2; // Phase 1 is index 0, display as "Phase 2"

    // 视觉: 闪光与屏幕震动
    if (game && game.addShake) game.addShake(12);

    // 阶段切换粒子(彩色粒子爆发)
    if (window.ParticleSystem) {
      var phaseColors = ['#ff0000', '#ff4400', '#ff8800', '#ffff00', '#ffffff'];
      window.ParticleSystem.spawn(this.x, this.y, {
        count: 20, speed: 80, life: 600, colors: phaseColors, size: 4, gravity: -20
      });
      // 屏幕闪光
      window.ParticleSystem.screenFlash('rgba(255,100,0,0.25)', 200);
    }

    // 为 draw() 存储阶段色调
    this._phaseTintTimer = 1500; // 1.5 seconds of tint effect
    this._phaseTintIntensity = 1.0;

    // Toast 消息
    var bossName = this.name || 'BOSS';
    var toastMsg = '';
    var toastColor = '#ff4400';
    if (this.bossPhase === 0) {
      toastMsg = bossName + ' Phase 2 - Enraged!';
      toastColor = '#ff8800';
      // 阶段 2: 为龙添加尾扫冷却
      if (this.ai === 'boss_dragon') {
        this.tailSwipeCooldown = 3000;
      }
    } else if (this.bossPhase === 1) {
      toastMsg = bossName + ' Phase 3 - Desperation!';
      toastColor = '#ff0000';
      // 阶段 3: 速度提升
      this.speed = this.baseSpeed * 1.3;
      this.baseSpeed = this.speed;
      // 龙: 更快的尾扫
      if (this.ai === 'boss_dragon') {
        this.tailSwipeCooldown = 2000;
        this.fireBreathCooldown = 2500;
      }
      // 召唤者: 生成更快、更强的魔仆
      if (this.ai === 'boss_summoner') {
        this.bossSpawnInterval = Math.floor(this.bossSpawnInterval * 0.6);
      }
    } else if (this.bossPhase >= 2) {
      toastMsg = bossName + ' - MAX ENRAGE!';
      toastColor = '#ff0000';
      // 进一步的速度与射速提升
      this.speed *= 1.2;
      this.baseSpeed = this.speed;
      this.fireRate = Math.floor(this.fireRate * 0.7);
    }

    if (toastMsg && window.ui && window.ui.showToast) {
      window.ui.showToast(toastMsg, 2500, toastColor);
    }

    // 音频警告(若可用)
    if (window.audio && window.audio.playBossWarning) {
      window.audio.playBossWarning();
    } else if (window.audio && window.audio.playDamage) {
      window.audio.playDamage();
    }
  }

  // ---------------------------------------------------------------------------
  // 生成者魔仆
  // ---------------------------------------------------------------------------
  _spawnMinion(game) {
    if (!game || !game.addEntity) return;
    // 统计此生成者现有的魔仆数量
    if (game.enemies) {
      let myMinions = 0;
      for (let i = 0; i < game.enemies.length; i++) {
        if (game.enemies[i].active && game.enemies[i]._spawnedBy === this) myMinions++;
      }
      if (myMinions >= this.maxMinions) return;
    }
    const template = GAME_CONFIG.ENEMIES[this.spawnType];
    if (!template) return;
    const opts = {
      x: this.x + (Math.random() - 0.5) * 60,
      y: this.y + this.size + 10,
    };
    const minion = createEnemy(opts, template, game.difficulty || 0);
    minion._spawnedBy = this;
    game.addEntity(minion);
  }

  // ---------------------------------------------------------------------------
  // Boss 召唤者魔仆
  // ---------------------------------------------------------------------------
  _spawnBossMinion(game, minionType) {
    if (!game || !game.addEntity) return;
    const template = GAME_CONFIG.ENEMIES[minionType];
    if (!template) return;
    const opts = {
      x: this.x + (Math.random() - 0.5) * 100,
      y: this.y + this.size + 15,
    };
    const minion = new Enemy(opts, template, game.difficulty || 0);
    game.addEntity(minion);
  }

  // ---------------------------------------------------------------------------
  // Boss 龙: 火焰吐息
  // ---------------------------------------------------------------------------
  _fireBreath(game) {
    if (!game || !window.BulletPatterns) return;
    if (!this._isInVisibleArea()) return;
    const player = game.player;
    if (!player || !player.active) return;
    // 朝玩家喷射火焰锥
    const angle = Math.atan2(player.y - this.y, player.x - this.x);
    const coneCount = 7;
    const coneSpread = 40 * (Math.PI / 180);
    const BP = window.BulletPatterns;
    const sourceCategory = this.isBoss ? 'boss' : 'normal';
    for (let i = 0; i < coneCount; i++) {
      const a = angle - coneSpread / 2 + (coneSpread / (coneCount - 1)) * i;
      BP._create({
        x: this.x,
        y: this.y + this.size,
        vx: Math.cos(a) * this.bulletConfig.speed * 0.8,
        vy: Math.sin(a) * this.bulletConfig.speed * 0.8,
        speed: this.bulletConfig.speed * 0.8,
        damage: this.bulletConfig.damage * 1.3,
        color: '#ff6600',
        trailColor: '#ff4400',
        category: 'enemyBullet',
        size: 6,
        hitRadius: 5,
        lifetime: 3,
        drawLayer: 2,
        sourceCategory: sourceCategory,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Boss 龙: 尾扫(阶段 2)
  // ---------------------------------------------------------------------------
  _tailSwipe(game) {
    if (!game || !window.BulletPatterns) return;
    if (!this._isInVisibleArea()) return;
    // 以弧形横扫子弹
    const sourceCategory = this.isBoss ? 'boss' : 'normal';
    window.BulletPatterns.circle(
      this.x,
      this.y + this.size,
      16,
      this.bulletConfig.speed * 1.1,
      this.bulletConfig.damage * 0.8,
      '#ffaa00',
      { sourceCategory: sourceCategory }
    );
  }
  // ---------------------------------------------------------------------------
  // 可见区域检查
  // ---------------------------------------------------------------------------
  _isInVisibleArea() {
    var margin = 80;
    var w = GAME_CONFIG.BALANCE.CANVAS_WIDTH;
    var h = GAME_CONFIG.BALANCE.CANVAS_HEIGHT;
    return this.x > -margin && this.x < w + margin &&
           this.y > -margin && this.y < h + margin;
  }

  _fire(game) {
    const BulletPatterns = window.BulletPatterns;
    if (!BulletPatterns) return;
    if (!this._isInVisibleArea()) return;

    // 致盲(蒸汽反应): 完全脱靶几率
    if (this._blindTimer > 0 && this._blindAmount && Math.random() < this._blindAmount) {
      return; // Miss! Shot wasted
    }

    const player = game.player;
    const cfg = this.bulletConfig;

    // 可用子弹模式 — 默认 STG: 向下射击;追踪/瞄准仅限特殊敌人
    const DOWN_POOL = ['down', 'downSpread', 'down'];
    const AIMED_AIS = ['sniper', 'sniperElite', 'boss', 'boss_guardian', 'boss_summoner', 'boss_dragon', 'boss_phantom'];

    // 根据 AI 类型确定开火模式
    let pattern;
    if (this.homingBullets || this.ai === 'homing') {
      pattern = 'aimed';
    } else if (this.isBoss) {
      const phaseIdx = this.bossPhase >= 0 ? this.bossPhase % 3 : 0;
      const bossPatterns = {
        'boss_dragon': ['downSpread', 'down', 'spiralOut'],
        'boss_summoner': ['down', 'downSpread', 'circle'],
        'boss_guardian': ['downSpread', 'circle', 'down'],
        'boss_phantom': ['down', 'aimed', 'downSpread'],
      };
      const patterns = bossPatterns[this.ai] || ['downSpread', 'down', 'circle'];
      pattern = patterns[phaseIdx] || 'down';
    } else if (this.bulletPatternPool && this.bulletPatternPool.length > 0) {
      pattern = this.bulletPatternPool[Math.floor(Math.random() * this.bulletPatternPool.length)];
    } else if (AIMED_AIS.indexOf(this.ai) >= 0) {
      pattern = Math.random() < 0.65 ? 'aimed' : 'downSpread';
    } else {
      pattern = DOWN_POOL[Math.floor(Math.random() * DOWN_POOL.length)];
    }

    const px = player ? player.x : GAME_CONFIG.BALANCE.CANVAS_WIDTH / 2;
    const py = player ? player.y : GAME_CONFIG.BALANCE.CANVAS_HEIGHT;
    const baseX = this.x;
    const baseY = this.y + this.size;

    // 确定来源类别以强制执行伤害上限
    const sourceCategory = this.isBoss ? 'boss'
      : (this.type === 'elite' || this.type === 'sniperElite' || this.type === 'titan' || this.type === 'colossus' || this.type === 'berserker' || this.isMidBoss) ? 'elite'
      : 'normal';
    const fireOpts = { sourceCategory: sourceCategory };

    // 按模式开火
    if (pattern === 'down' && BulletPatterns.down) {
      BulletPatterns.down(baseX, baseY, cfg.count || 1, cfg.speed, cfg.damage, cfg.color, cfg.spreadAngle || 0, fireOpts);
    } else if (pattern === 'downSpread' && BulletPatterns.downSpread) {
      BulletPatterns.downSpread(baseX, baseY, cfg.count || 3, cfg.speed, cfg.damage, cfg.color, cfg.spreadAngle || 25, fireOpts);
    } else if (pattern === 'circle' && BulletPatterns.circle) {
      BulletPatterns.circle(baseX, baseY, cfg.count || 12, cfg.speed, cfg.damage, cfg.color, fireOpts);
    } else if (pattern === 'aimed' && BulletPatterns.aimed) {
      BulletPatterns.aimed(baseX, baseY, cfg.count || 1, px, py, cfg.speed, cfg.damage, cfg.color, cfg.spreadAngle || 0, fireOpts);
    } else if (pattern === 'spiralOut' && BulletPatterns.spiralOut) {
      BulletPatterns.spiralOut(baseX, baseY, cfg.count || 8, cfg.speed, cfg.damage, cfg.color, cfg.spreadAngle || 30, fireOpts);
    } else if (pattern === 'spread' && BulletPatterns.downSpread) {
      BulletPatterns.downSpread(baseX, baseY, cfg.count || 5, cfg.speed, cfg.damage, cfg.color, cfg.spreadAngle || 45, fireOpts);
    } else {
      if (BulletPatterns.down) {
        BulletPatterns.down(baseX, baseY, cfg.count || 1, cfg.speed, cfg.damage, cfg.color, 0, fireOpts);
      } else if (BulletPatterns.aimed) {
        BulletPatterns.aimed(baseX, baseY, cfg.count || 1, px, py, cfg.speed, cfg.damage, cfg.color, cfg.spreadAngle || 0, fireOpts);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 受到伤害
  // ---------------------------------------------------------------------------
  takeDamage(amount) {
    if (!this.active) return;

    // 护盾者: damage goes to shield first
    if (this.shieldMaxHp > 0 && this.shieldHp > 0 && !this.shieldDepleted) {
      const shieldDmg = Math.min(amount, this.shieldHp);
      this.shieldHp -= shieldDmg;
      amount -= shieldDmg;
      if (this.shieldHp <= 0) {
        this.shieldHp = 0;
        this.shieldDepleted = true;
        this.shieldRegenTimer = 0;
      }
      if (amount <= 0) return true; // All absorbed by shield, enemy still alive
    }

    // Boss 守护者: damage goes to active shields first
    if (this.activeShields.length > 0 && amount > 0) {
      // 伤害离玩家最近的护盾(或第一个护盾)
      const liveShields = this.activeShields.filter(s => s.hp > 0);
      if (liveShields.length > 0) {
        const shield = liveShields[0];
        const shieldDmg = Math.min(amount, shield.hp);
        shield.hp -= shieldDmg;
        amount -= shieldDmg;
        if (amount <= 0) return true; // All absorbed by shield, enemy still alive
      }
    }

    // 镜像: 有概率反弹伤害（带冷却，避免多武器连射瞬间连扣）
    if (this.type === 'mirror' && this.reflectChance > 0) {
      var nowMs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      if (!this._lastReflectAt || nowMs - this._lastReflectAt >= 400) {
      if (Math.random() < this.reflectChance) {
        this._lastReflectAt = nowMs;
        const game = window.game;
        if (game && game.player && game.player.active) {
          const reflectedDmg = Math.floor(amount * this.reflectDamage);
          if (reflectedDmg > 0) {
            if (game.playerTakeDamage) game.playerTakeDamage(reflectedDmg, 'normal');
            else if (game.player.takeDamage) game.player.takeDamage(reflectedDmg);
            // 反弹特效
            if (window.ParticleSystem) {
              window.ParticleSystem.spawn(this.x, this.y - this.size, {
                count: 4, speed: 30, life: 300, colors: ['#ffffff', '#eeeeee', '#dddddd'], size: 2, gravity: -20
              });
            }
          }
        }
      }
      }
    }

    this.hp -= amount;
    this.flashTimer = 80;
    this.damaged = true;

    if (this.hp <= 0) {
      this.hp = 0;
      this._onDeath();
      return false; // Dead
    }
    return true; // Alive
  }

  // ---------------------------------------------------------------------------
  // 死亡
  // ---------------------------------------------------------------------------
  _onDeath() {
    const game = window.game;
    if (!game) return;

    this.active = false;

    // 归还对象池复用。Boss、克隆与残影除外:
    // Boss 为 `new` 分配,克隆/残影携带实例级
    // 猴子补丁状态,setup() 无法恢复。
    if (!this.isBoss && !this._isClone && !this._isAfterimage && game.enemyPool && !this._inPool) {
      this._inPool = true;
      game.returnToPool(game.enemyPool, this, 120);
    }

    // 分数、经验、连击由 main.js handleEnemyKilled 处理 - 切勿重复

    // Boss 的屏幕震动
    if (this.isBoss && game.addShake) {
      game.addShake(20);
    } else if (game.addShake) {
      game.addShake(3);
    }

    // 粒子
    if (window.ParticleSystem) {
      if (this.isBoss) {
        window.ParticleSystem.explosion(this.x, this.y, 'normal');
      } else if (this.size > 20) {
        window.ParticleSystem.explosion(this.x, this.y, 'normal');
      } else {
        window.ParticleSystem.explosion(this.x, this.y, 'small');
      }
    }

    // 分裂者: spawn small enemies on death
    if (this.type === 'splitter' && this.splitCount > 0 && this.splitType) {
      const splitTemplate = GAME_CONFIG.ENEMIES[this.splitType];
      if (splitTemplate) {
        for (let i = 0; i < this.splitCount; i++) {
          const angle = (Math.PI * 2 / this.splitCount) * i - Math.PI / 2;
          const opts = {
            x: this.x + Math.cos(angle) * 20,
            y: this.y + Math.sin(angle) * 10,
          };
          const splitEnemy = createEnemy(opts, splitTemplate, game.difficulty);
          game.addEntity(splitEnemy);
        }
      }
    }

    // SplitMaster: 多级分裂，子代也可以继续分裂
    if (this.type === 'splitMaster' && this.splitCount > 0 && this.splitType) {
      const splitTemplate = GAME_CONFIG.ENEMIES[this.splitType];
      if (splitTemplate) {
        for (let i = 0; i < this.splitCount; i++) {
          const angle = (Math.PI * 2 / this.splitCount) * i - Math.PI / 2;
          const opts = {
            x: this.x + Math.cos(angle) * 20,
            y: this.y + Math.sin(angle) * 10,
          };
          const splitEnemy = createEnemy(opts, splitTemplate, game.difficulty);
          // 如果分裂目标是splitter，赋予它继续分裂的能力（splitLevels-1次）
          if (this.splitLevels > 1 && splitTemplate.type === 'splitter') {
            splitEnemy.splitCount = Math.max(1, this.splitCount - 1);
            splitEnemy.splitLevels = this.splitLevels - 1;
          }
          game.addEntity(splitEnemy);
        }
      }
    }

    // 神风: explode on death, damage player in radius
    if (this.type === 'kamikaze' && this.explodeRadius > 0 && this._isInVisibleArea()) {
      if (game.player && game.player.active) {
        const dx = game.player.x - this.x;
        const dy = game.player.y - this.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < this.explodeRadius) {
          const dmgScale = 1 - (dist / this.explodeRadius);
          const dmg = Math.floor(this.explodeDamage * dmgScale);
          if (game.playerTakeDamage) {
            game.playerTakeDamage(dmg, 'elite');
          } else if (game.player.takeDamage) {
            game.player.takeDamage(dmg);
          }
        }
      }
      // 爆炸视觉
      if (window.spawnParticles) {
        window.spawnParticles(this.x, this.y, 'explosion');
      }
    }

    // 时间Bomb: delayed explosion that creates a lingering danger zone
    if (this.type === 'timeBomb' && this._isInVisibleArea()) {
      var bombX = this.x;
      var bombY = this.y;
      var bombDelay = this.timeBombDelay || 2000;
      var bombDamage = this.timeBombDamage || 25;
      var bombRadius = this.timeBombRadius || 100;
      var bombDuration = this.timeBombDuration || 5000;

    // 警告指示(延时期间脉动圆圈)
      if (window.ParticleSystem) {
        window.ParticleSystem.spawn(bombX, bombY, {
          count: 6, speed: 30, life: bombDelay, colors: ['#ff6600', '#ff8800', '#ffaa00'], size: 3, gravity: 0
        });
      }

      // 延时后: 创建危险区实体
      var zone = {
        x: bombX, y: bombY,
        active: true, category: 'hazard',
        drawLayer: 1,
        _zoneTimer: 0,
        _zoneDuration: bombDuration,
        _zoneDamage: bombDamage,
        _zoneRadius: bombRadius,
        _zoneTickInterval: 500, // damage every 0.5s
        _zoneTickTimer: 0,
        _zoneDelay: bombDelay,
        _zoneDelayed: false,
        _zoneAlpha: 0,
        update: function(dt) {
          if (!this.active) return;
          this._zoneTimer += dt * 1000;

          // 延时阶段: 显示警告
          if (!this._zoneDelayed) {
            this._zoneAlpha = Math.min(0.5, this._zoneAlpha + dt * 2);
            if (this._zoneTimer >= this._zoneDelay) {
              this._zoneDelayed = true;
              this._zoneTimer = 0;
              this._zoneAlpha = 0.6;
              // 激活时爆炸效果
              if (window.ParticleSystem) {
                window.ParticleSystem.explosion(this.x, this.y, 'normal');
              }
              if (window.game && window.game.addShake) window.game.addShake(5);
            }
            return;
          }

          // 活跃阶段: 区域内伤害玩家
          var elapsed = this._zoneTimer;
          if (elapsed >= this._zoneDuration) {
            this.active = false;
            if (window.game && window.game.removeEntity) window.game.removeEntity(this);
            return;
          }

          // 接近结束时淡出
          var fadeStart = this._zoneDuration * 0.7;
          if (elapsed > fadeStart) {
            this._zoneAlpha = 0.6 * (1 - (elapsed - fadeStart) / (this._zoneDuration - fadeStart));
          }

          // 逐次伤害
          this._zoneTickTimer += dt * 1000;
          if (this._zoneTickTimer >= this._zoneTickInterval) {
            this._zoneTickTimer = 0;
            var player = window.game && window.game.player;
            if (player && player.active) {
              var dx = player.x - this.x;
              var dy = player.y - this.y;
              var dist = Math.sqrt(dx * dx + dy * dy);
              if (dist < this._zoneRadius) {
                if (game.playerTakeDamage) game.playerTakeDamage(this._zoneDamage, 'elite');
                else if (player.takeDamage) player.takeDamage(this._zoneDamage);
              }
            }
          }
        },
        draw: function(ctx) {
          if (!this.active || this._zoneAlpha <= 0) return;
          ctx.save();
          ctx.globalAlpha = this._zoneAlpha;
          // 警告圈(延时期间脉动,活跃期间实心)
          var pulse = this._zoneDelayed ? 1 : 0.7 + Math.sin(this._zoneTimer * 0.01) * 0.3;
          ctx.beginPath();
          ctx.arc(this.x, this.y, this._zoneRadius * pulse, 0, Math.PI * 2);
          ctx.fillStyle = this._zoneDelayed ? 'rgba(255,80,0,0.3)' : 'rgba(255,150,0,0.15)';
          ctx.fill();
          ctx.strokeStyle = this._zoneDelayed ? '#ff4400' : '#ff8800';
          ctx.lineWidth = 2;
          ctx.stroke();
          // 内环
          ctx.beginPath();
          ctx.arc(this.x, this.y, this._zoneRadius * 0.5 * pulse, 0, Math.PI * 2);
          ctx.strokeStyle = this._zoneDelayed ? '#ff6600' : '#ffaa00';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.restore();
        }
      };
      game.addEntity(zone);
    }

    // 易爆词缀: 死亡时爆炸
    if (this._volatile && this._volatileRadius > 0 && this._isInVisibleArea()) {
      if (game.player && game.player.active) {
        const dx = game.player.x - this.x;
        const dy = game.player.y - this.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < this._volatileRadius) {
          const dmgScale = 1 - (dist / this._volatileRadius);
          const dmg = Math.floor(this._volatileDamage * dmgScale);
          if (game.playerTakeDamage) {
            game.playerTakeDamage(dmg, 'elite');
          } else if (game.player.takeDamage) {
            game.player.takeDamage(dmg);
          }
        }
      }
      // 爆炸视觉
      if (window.ParticleSystem) {
        window.ParticleSystem.explosion(this.x, this.y, 'normal');
      }
    }

    // 物品掉落信号(items.js 处理实际掉落)
    if (window.onEnemyKilled) {
      window.onEnemyKilled(this);
    }

    this._remove();
  }

  // ---------------------------------------------------------------------------
  // 从游戏移除
  // ---------------------------------------------------------------------------
  _remove() {
    if (window.game && window.game.removeEntity) {
      window.game.removeEntity(this);
    }
  }

  // ---------------------------------------------------------------------------
  // 绘制
  // ---------------------------------------------------------------------------
  draw(ctx) {
    if (!this.active) return;

    ctx.save();
    ctx.translate(this.x, this.y);

    // 透明度处理（隐身者、幽灵等）
    if (this.alpha !== undefined && this.alpha < 1) {
      ctx.globalAlpha = this.alpha;
    }

    // 闪电抽搐效果：受击（shocked）时随机偏移绘制位置
    if (this._shockedTimer > 0) {
      var _twX = (Math.random() - 0.5) * 6;
      var _twY = (Math.random() - 0.5) * 6;
      ctx.translate(_twX, _twY);
    }

    // 伤害闪烁
    const flash = this.flashTimer > 0 ? (Math.sin(this.flashTimer * 0.5) > 0) : false;
    const color = flash ? '#ffffff' : this.color;

    // 受损时绘制 HP 条(非满 HP)
    if (this.damaged && this.hp > 0 && this.hp < this.maxHp) {
      this._drawHpBar(ctx);
    }

    // 按类型绘制形状 - 飞机主题
    switch (this.type) {
      case 'small':       this._drawFighter(ctx, color, false); break;
      case 'fastSmall':   this._drawInterceptor(ctx, color); break;
      case 'medium':      this._drawStandardFighter(ctx, color); break;
      case 'elite':       this._drawHeavyFighter(ctx, color); break;
      case 'sniper':      this._drawBomber(ctx, color); break;
      case 'obstacle':    this._drawAsteroid(ctx, color); break;
      case 'boss':        this._drawBattleship(ctx, color); break;
      case 'splitter':    this._drawDroneCarrier(ctx, color); break;
      case 'shielder':    this._drawArmoredBomber(ctx, color); break;
      case 'charger':     this._drawRammingInterceptor(ctx, color); break;
      case 'weaver':      this._drawAgileFighter(ctx, color); break;
      case 'teleporter':  this._drawStealthFighter(ctx, color); break;
      case 'spawner':     this._drawCarrier(ctx, color); break;
      case 'tank':        this._drawHeavyBomber(ctx, color); break;
      case 'sniperElite': this._drawPrecisionBomber(ctx, color); break;
      case 'swarmer':     this._drawDroneSwarm(ctx, color); break;
      case 'kamikaze':    this._drawSuicideDrone(ctx, color); break;
      case 'boss_guardian': this._drawBattleshipGuardian(ctx, color); break;
      case 'boss_summoner': this._drawBattleshipSummoner(ctx, color); break;
      case 'boss_dragon':   this._drawBattleshipDragon(ctx, color); break;
      case 'boss_phantom':  this._drawBattleshipPhantom(ctx, color); break;
      // 30种新敌人绘制
      case 'fireElement':   this._drawElement(ctx, color, '#ff6600'); break;
      case 'iceElement':    this._drawElement(ctx, color, '#88ddff'); break;
      case 'thunderElement': this._drawElement(ctx, color, '#ffff44'); break;
      case 'poisonElement': this._drawElement(ctx, color, '#66ff66'); break;
      case 'berserker':     this._drawEliteUnit(ctx, color, '#ff4400'); break;
      case 'guardian':      this._drawArmoredBomber(ctx, color); break;
      case 'healer':        this._drawSupportUnit(ctx, color); break;
      case 'summoner':      this._drawCarrier(ctx, color); break;
      case 'invisible':     this._drawStealthFighter(ctx, color); break;
      case 'splitMaster':   this._drawDroneCarrier(ctx, color); break;
      case 'parasite':      this._drawParasite(ctx, color); break;
      case 'devourer':      this._drawDevourer(ctx, color); break;
      case 'marksman':      this._drawPrecisionBomber(ctx, color); break;
      case 'turret':        this._drawTurret(ctx, color); break;
      case 'missileCar':    this._drawMissileCar(ctx, color); break;
      case 'laserTower':    this._drawLaserTower(ctx, color); break;
      case 'flyingSwarm':   this._drawDroneSwarm(ctx, color); break;
      case 'bat':           this._drawBat(ctx, color); break;
      case 'ghost':         this._drawGhost(ctx, color); break;
      case 'dragon':        this._drawDragon(ctx, color); break;
      case 'titan':         this._drawHeavyBomber(ctx, color); break;
      case 'colossus':      this._drawHeavyBomber(ctx, color); break;
      case 'fortress':      this._drawTurret(ctx, color); break;
      case 'hive':          this._drawCarrier(ctx, color); break;
      case 'phantom':       this._drawStealthFighter(ctx, color); break;
      case 'mirror':        this._drawMirror(ctx, color); break;
      case 'magnet':        this._drawMagnet(ctx, color); break;
      case 'time':          this._drawTimeUnit(ctx, color); break;
      case 'voidEnemy':     this._drawVoidUnit(ctx, color); break;
      case 'chaos':         this._drawChaosUnit(ctx, color); break;
      case 'timeBomb':      this._drawSuicideDrone(ctx, color); break;
      default:            this._drawFighter(ctx, color, false); break;
    }

    // 状态效果视觉覆盖
    if (this.frozenTimer > 0) {
      ctx.fillStyle = 'rgba(100, 200, 255, 0.4)';
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 1.1, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(200, 240, 255, 0.6)';
      ctx.lineWidth = 1;
      for (var ci = 0; ci < 4; ci++) {
        var ca = ci * Math.PI / 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(ca) * this.size * 0.8, Math.sin(ca) * this.size * 0.8);
        ctx.stroke();
      }
    }
    else if (this.slowTimer > 0) {
      ctx.fillStyle = 'rgba(100, 150, 255, 0.25)';
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 1.05, 0, Math.PI * 2);
      ctx.fill();
    }
    if (this.poisonTimer > 0) {
      ctx.fillStyle = 'rgba(80, 200, 60, 0.3)';
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 1.05, 0, Math.PI * 2);
      ctx.fill();
    }
    if (this.burnTimer > 0) {
      ctx.fillStyle = 'rgba(255, 100, 20, 0.35)';
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 1.05, 0, Math.PI * 2);
      ctx.fill();
    }

    // --- 元素反应覆盖 ---
    // 电击(闪电): 黄色电火花
    if (this._shockedTimer > 0) {
      ctx.strokeStyle = 'rgba(255, 255, 0, 0.6)';
      ctx.lineWidth = 1.5;
      var shockTime = Date.now() * 0.01;
      for (var si = 0; si < 3; si++) {
        var sa = shockTime + si * 2.1;
        ctx.beginPath();
        ctx.moveTo(Math.cos(sa) * this.size * 0.3, Math.sin(sa) * this.size * 0.3);
        ctx.lineTo(Math.cos(sa + 0.5) * this.size * 0.8, Math.sin(sa + 0.5) * this.size * 0.8);
        ctx.lineTo(Math.cos(sa + 1) * this.size * 0.4, Math.sin(sa + 1) * this.size * 0.4);
        ctx.stroke();
      }
    }
    // 麻痹: 绿黄色电笼
    if (this._paralyzeTimer > 0) {
      ctx.fillStyle = 'rgba(170, 255, 0, 0.3)';
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 1.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(170, 255, 0, 0.7)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 1.15, 0, Math.PI * 2);
      ctx.stroke();
    }
    // 致盲(蒸汽): 白色雾气覆盖
    if (this._blindTimer > 0) {
      ctx.fillStyle = 'rgba(220, 220, 255, 0.4)';
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
    // 易伤(碎裂): 冰裂纹线
    if (this._vulnerableTimer > 0) {
      ctx.strokeStyle = 'rgba(136, 255, 255, 0.7)';
      ctx.lineWidth = 1;
      for (var vi = 0; vi < 5; vi++) {
        var va = (vi / 5) * Math.PI * 2 + this.size;
        var vlen = this.size * (0.5 + Math.random() * 0.5);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(va) * vlen, Math.sin(va) * vlen);
        ctx.stroke();
      }
    }

    // 精英词缀视觉指示
    if (this.affixes.length > 0) {
      this._drawAffixIndicators(ctx);
    }

    // Boss 阶段切换发光效果
    if (this.isBoss && this.bossPhase >= 0) {
      // 持续阶段光环(基于阶段的微妙色调)
      var phaseIntensity = this.bossPhase === 0 ? 0.15 : this.bossPhase === 1 ? 0.25 : 0.35;
      var phaseColor = this.bossPhase === 0 ? 'rgba(255,150,0,' : this.bossPhase === 1 ? 'rgba(255,50,0,' : 'rgba(255,0,0,';
      ctx.fillStyle = phaseColor + phaseIntensity + ')';
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 1.2, 0, Math.PI * 2);
      ctx.fill();

      // 切换闪光(阶段变化后衰减)
      if (this._phaseTintTimer > 0) {
        var flashAlpha = this._phaseTintIntensity * 0.5;
        ctx.fillStyle = 'rgba(255,200,0,' + flashAlpha + ')';
        ctx.beginPath();
        ctx.arc(0, 0, this.size * (1.4 + Math.sin(Date.now() * 0.01) * 0.2), 0, Math.PI * 2);
        ctx.fill();
        // 外环脉动
        ctx.strokeStyle = 'rgba(255,100,0,' + (flashAlpha * 0.8) + ')';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, this.size * (1.6 + Math.sin(Date.now() * 0.015) * 0.3), 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  // ---------------------------------------------------------------------------
  // 精英词缀视觉指示
  // ---------------------------------------------------------------------------
  _drawAffixIndicators(ctx) {
    const time = Date.now() * 0.003;
    const radius = this.size * 1.3;

    for (let i = 0; i < this.affixes.length; i++) {
      const affix = this.affixes[i];
      const angle = (Math.PI * 2 / this.affixes.length) * i + time;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;

      // 绘制词缀图标
      ctx.fillStyle = affix.color;
      ctx.globalAlpha = 0.8 + Math.sin(time * 2) * 0.2;
      ctx.beginPath();
      ctx.arc(x, y, 3, 0, Math.PI * 2);
      ctx.fill();

      // 绘制词缀名称(小文本)
      if (this.size > 15) {
        ctx.fillStyle = affix.color;
        ctx.font = '8px Arial';
        ctx.textAlign = 'center';
        ctx.fillText(affix.name, x, y - 6);
      }
    }
    ctx.globalAlpha = 1;
  }

  // ---------------------------------------------------------------------------
  // AIRCRAFT SHAPE DRAWING (飞机大战 - 飞机形状)
  // ---------------------------------------------------------------------------

  // 辅助: 绘制标准机身(机头朝上)
  _drawFuselage(ctx, w, h, color, noseY, bodyW, bodyH) {
    ctx.beginPath();
    ctx.moveTo(0, noseY);                          // nose tip
    ctx.lineTo(bodyW * 0.4, noseY + h * 0.3);      // right shoulder
    ctx.lineTo(bodyW * 0.5, noseY + h * 0.85);     // right hip
    ctx.lineTo(-bodyW * 0.5, noseY + h * 0.85);     // left hip
    ctx.lineTo(-bodyW * 0.4, noseY + h * 0.3);      // left shoulder
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // 辅助: 座舱高光
  _drawCockpit(ctx, x, y, r) {
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // 辅助: 引擎发光
  _drawEngineGlow(ctx, x, y, r, glowColor) {
    // T16: 按颜色缓存渐变(参考几何 translate+scale,任意位置/尺寸像素级一致)
    var gKey = glowColor || '#ffaa00';
    var grad = _enemyGradientCache.engineGlow[gKey];
    if (!grad) {
      grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.3, gKey);
      grad.addColorStop(1, 'rgba(255,100,0,0)');
      _enemyGradientCache.engineGlow[gKey] = grad;
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(r, r);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 辅助: 绘制机翼(左或右)
  _drawWing(ctx, side, attachX, attachY, tipOffsetX, tipOffsetY, sweepFactor, color) {
    const dir = side === 'left' ? -1 : 1;
    ctx.beginPath();
    ctx.moveTo(dir * attachX, attachY);
    ctx.lineTo(dir * tipOffsetX, attachY + tipOffsetY);
    ctx.lineTo(dir * (tipOffsetX - sweepFactor), attachY + tipOffsetY + 3);
    ctx.lineTo(dir * (attachX - 0.5 * sweepFactor), attachY + 5);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  // ===========================================================================
  // 战斗机
  // ===========================================================================

  // 'small': 微型战斗机 - 三角形机身 + 小型平直翼
  _drawFighter(ctx, color, sweptWings) {
    const r = this.size;
    const sweep = sweptWings ? r * 0.6 : 0;

    // 机身
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.4);
    ctx.lineTo(r * 0.35, -r * 0.1);
    ctx.lineTo(r * 0.2, r * 0.7);
    ctx.lineTo(-r * 0.2, r * 0.7);
    ctx.lineTo(-r * 0.35, -r * 0.1);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 0.8;
    ctx.stroke();

    // 机翼
    const wingBaseY = r * 0.1 + sweep * 0.3;
    ctx.beginPath();
    ctx.moveTo(r * 0.2, wingBaseY);
    ctx.lineTo(r * 1.0, wingBaseY + sweep);
    ctx.lineTo(r * 0.6, wingBaseY + r * 0.35);
    ctx.lineTo(r * 0.15, wingBaseY + r * 0.25);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-r * 0.2, wingBaseY);
    ctx.lineTo(-r * 1.0, wingBaseY + sweep);
    ctx.lineTo(-r * 0.6, wingBaseY + r * 0.35);
    ctx.lineTo(-r * 0.15, wingBaseY + r * 0.25);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();

    // 座舱
    this._drawCockpit(ctx, 0, -r * 0.5, r * 0.22);
  }

  // 'fastSmall': 后掠翼截击机 - 窄机身 + 后掠翼
  _drawInterceptor(ctx, color) {
    const r = this.size;

    // 机身 - narrow dart
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.6);
    ctx.lineTo(r * 0.22, -r * 0.2);
    ctx.lineTo(r * 0.12, r * 0.6);
    ctx.lineTo(-r * 0.12, r * 0.6);
    ctx.lineTo(-r * 0.22, -r * 0.2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();

    // 后掠翼(三角翼) - 向后掠
    ctx.beginPath();
    ctx.moveTo(r * 0.1, -r * 0.1);
    ctx.lineTo(r * 1.1, r * 0.55);
    ctx.lineTo(r * 0.5, r * 0.35);
    ctx.lineTo(r * 0.05, r * 0.15);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-r * 0.1, -r * 0.1);
    ctx.lineTo(-r * 1.1, r * 0.55);
    ctx.lineTo(-r * 0.5, r * 0.35);
    ctx.lineTo(-r * 0.05, r * 0.15);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();

    // 锐利座舱
    this._drawCockpit(ctx, 0, -r * 0.65, r * 0.18);

    // 尾部引擎发光
    this._drawEngineGlow(ctx, 0, r * 0.55, r * 0.25, '#ff6600');
  }

  // 'medium': 标准战斗机 - 三角机头 + 机翼 + 尾翼
  _drawStandardFighter(ctx, color) {
    const r = this.size;

    // 机身
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.3);
    ctx.lineTo(r * 0.4, -r * 0.15);
    ctx.lineTo(r * 0.35, r * 0.5);
    ctx.lineTo(r * 0.2, r * 0.8);
    ctx.lineTo(-r * 0.2, r * 0.8);
    ctx.lineTo(-r * 0.35, r * 0.5);
    ctx.lineTo(-r * 0.4, -r * 0.15);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // 主翼
    ctx.beginPath();
    ctx.moveTo(r * 0.25, -r * 0.1);
    ctx.lineTo(r * 1.15, r * 0.25);
    ctx.lineTo(r * 0.8, r * 0.5);
    ctx.lineTo(r * 0.15, r * 0.2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-r * 0.25, -r * 0.1);
    ctx.lineTo(-r * 1.15, r * 0.25);
    ctx.lineTo(-r * 0.8, r * 0.5);
    ctx.lineTo(-r * 0.15, r * 0.2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();

    // 尾翼
    ctx.beginPath();
    ctx.moveTo(r * 0.12, r * 0.65);
    ctx.lineTo(r * 0.45, r * 0.95);
    ctx.lineTo(r * 0.08, r * 0.9);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-r * 0.12, r * 0.65);
    ctx.lineTo(-r * 0.45, r * 0.95);
    ctx.lineTo(-r * 0.08, r * 0.9);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();

    // 座舱
    this._drawCockpit(ctx, 0, -r * 0.5, r * 0.25);

    // 引擎发光
    this._drawEngineGlow(ctx, 0, r * 0.7, r * 0.2, '#ffaa00');
  }

  // 'elite': 重型战斗机 - 更大、双尾翼、引擎发光
  _drawHeavyFighter(ctx, color) {
    const r = this.size;

    // 机身 - thicker
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.2);
    ctx.lineTo(r * 0.5, -r * 0.1);
    ctx.lineTo(r * 0.55, r * 0.4);
    ctx.lineTo(r * 0.3, r * 0.75);
    ctx.lineTo(-r * 0.3, r * 0.75);
    ctx.lineTo(-r * 0.55, r * 0.4);
    ctx.lineTo(-r * 0.5, -r * 0.1);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 主翼 - larger
    ctx.beginPath();
    ctx.moveTo(r * 0.3, -r * 0.05);
    ctx.lineTo(r * 1.2, r * 0.25);
    ctx.lineTo(r * 0.7, r * 0.55);
    ctx.lineTo(r * 0.15, r * 0.25);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-r * 0.3, -r * 0.05);
    ctx.lineTo(-r * 1.2, r * 0.25);
    ctx.lineTo(-r * 0.7, r * 0.55);
    ctx.lineTo(-r * 0.15, r * 0.25);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();

    // 双尾翼(垂直安定面)
    ctx.beginPath();
    ctx.moveTo(r * 0.15, r * 0.55);
    ctx.lineTo(r * 0.6, r * 1.0);
    ctx.lineTo(r * 0.1, r * 0.9);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-r * 0.15, r * 0.55);
    ctx.lineTo(-r * 0.6, r * 1.0);
    ctx.lineTo(-r * 0.1, r * 0.9);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();

    // 座舱
    this._drawCockpit(ctx, 0, -r * 0.45, r * 0.28);

    // 发光引擎
    this._drawEngineGlow(ctx, r * 0.25, r * 0.7, r * 0.18, '#ff8800');
    this._drawEngineGlow(ctx, -r * 0.25, r * 0.7, r * 0.18, '#ff8800');
  }

  // 'weaver': 敏捷战斗机 - 弧形机身、后掠翼、流畅外形
  _drawAgileFighter(ctx, color) {
    const r = this.size;
    const sway = Math.sin(this.moveTimer * 0.01) * r * 0.25;

    // 弧形机身
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.3);
    ctx.quadraticCurveTo(r * 0.45 + sway, -r * 0.2, r * 0.3, r * 0.5);
    ctx.lineTo(r * 0.15, r * 0.8);
    ctx.lineTo(-r * 0.15, r * 0.8);
    ctx.lineTo(-r * 0.3, r * 0.5);
    ctx.quadraticCurveTo(-r * 0.45 - sway, -r * 0.2, 0, -r * 1.3);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // 后掠翼
    ctx.beginPath();
    ctx.moveTo(r * 0.2, -r * 0.05);
    ctx.lineTo(r * 1.05, r * 0.4);
    ctx.lineTo(r * 0.55, r * 0.55);
    ctx.lineTo(r * 0.1, r * 0.2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-r * 0.2, -r * 0.05);
    ctx.lineTo(-r * 1.05, r * 0.4);
    ctx.lineTo(-r * 0.55, r * 0.55);
    ctx.lineTo(-r * 0.1, r * 0.2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();

    // 流线型座舱
    this._drawCockpit(ctx, 0, -r * 0.55, r * 0.22);
  }

  // ===========================================================================
  // 轰炸机
  // ===========================================================================

  // 'sniper': 远程轰炸机 - 拉长机身、宽翼展
  _drawBomber(ctx, color) {
    const r = this.size;

    // 长机身
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.4);
    ctx.lineTo(r * 0.25, -r * 0.6);
    ctx.lineTo(r * 0.35, r * 0.3);
    ctx.lineTo(r * 0.15, r * 0.95);
    ctx.lineTo(-r * 0.15, r * 0.95);
    ctx.lineTo(-r * 0.35, r * 0.3);
    ctx.lineTo(-r * 0.25, -r * 0.6);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // 宽翼展
    ctx.beginPath();
    ctx.moveTo(r * 0.2, -r * 0.1);
    ctx.lineTo(r * 1.4, r * 0.35);
    ctx.lineTo(r * 0.9, r * 0.55);
    ctx.lineTo(r * 0.1, r * 0.15);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-r * 0.2, -r * 0.1);
    ctx.lineTo(-r * 1.4, r * 0.35);
    ctx.lineTo(-r * 0.9, r * 0.55);
    ctx.lineTo(-r * 0.1, r * 0.15);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();

    // 尾部
    ctx.beginPath();
    ctx.moveTo(r * 0.08, r * 0.7);
    ctx.lineTo(r * 0.55, r * 1.05);
    ctx.lineTo(-r * 0.55, r * 1.05);
    ctx.lineTo(-r * 0.08, r * 0.7);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.15)';
    ctx.fill();

    // 轰炸机座舱(气泡式)
    this._drawCockpit(ctx, 0, -r * 0.7, r * 0.22);

    // 四个引擎发光
    this._drawEngineGlow(ctx, r * 0.3, r * 0.55, r * 0.12, '#ffaa00');
    this._drawEngineGlow(ctx, -r * 0.3, r * 0.55, r * 0.12, '#ffaa00');
  }

  // 'sniperElite': 精准轰炸机 - 细长机身、瞄准镜
  _drawPrecisionBomber(ctx, color) {
    const r = this.size;
    const player = window.game ? window.game.player : null;

    // 细长机身
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.5);
    ctx.lineTo(r * 0.2, -r * 0.4);
    ctx.lineTo(r * 0.25, r * 0.3);
    ctx.lineTo(r * 0.12, r * 1.0);
    ctx.lineTo(-r * 0.12, r * 1.0);
    ctx.lineTo(-r * 0.25, r * 0.3);
    ctx.lineTo(-r * 0.2, -r * 0.4);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 精准机翼
    ctx.beginPath();
    ctx.moveTo(r * 0.15, -r * 0.05);
    ctx.lineTo(r * 1.2, r * 0.4);
    ctx.lineTo(r * 0.7, r * 0.6);
    ctx.lineTo(r * 0.08, r * 0.2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-r * 0.15, -r * 0.05);
    ctx.lineTo(-r * 1.2, r * 0.4);
    ctx.lineTo(-r * 0.7, r * 0.6);
    ctx.lineTo(-r * 0.08, r * 0.2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();

    // 朝玩家的瞄准线(保留现有行为)
    if (player && player.active) {
      const dx = player.x - this.x;
      const dy = player.y - this.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 0) {
        const tLineLen = Math.min(dist * 0.8, 200);
        const endX = (dx / dist) * tLineLen;
        const endY = (dy / dist) * tLineLen;
        ctx.strokeStyle = 'rgba(255,50,50,0.5)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 5]);
        ctx.beginPath();
        ctx.moveTo(0, -r * 0.5);
        ctx.lineTo(endX, endY);
        ctx.stroke();
        ctx.setLineDash([]);
        // 末端的瞄准十字准星
        ctx.strokeStyle = 'rgba(255,50,50,0.8)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(endX, endY, 4, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(endX - 6, endY);
        ctx.lineTo(endX + 6, endY);
        ctx.moveTo(endX, endY - 6);
        ctx.lineTo(endX, endY + 6);
        ctx.stroke();
      }
    }

    // 座舱
    this._drawCockpit(ctx, 0, -r * 0.6, r * 0.18);
  }

  // 'tank': 重型轰炸机 - 非常宽、缓慢、弹舱
  _drawHeavyBomber(ctx, color) {
    const r = this.size;

    // 非常宽的机身
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.0);
    ctx.lineTo(r * 0.7, -r * 0.1);
    ctx.lineTo(r * 0.75, r * 0.3);
    ctx.lineTo(r * 0.4, r * 0.8);
    ctx.lineTo(-r * 0.4, r * 0.8);
    ctx.lineTo(-r * 0.75, r * 0.3);
    ctx.lineTo(-r * 0.7, -r * 0.1);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 超宽机翼(平直 - 轰炸机风格)
    ctx.beginPath();
    ctx.moveTo(r * 0.35, -r * 0.05);
    ctx.lineTo(r * 1.5, r * 0.3);
    ctx.lineTo(r * 1.5, r * 0.5);
    ctx.lineTo(r * 0.3, r * 0.2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.2)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.35, -r * 0.05);
    ctx.lineTo(-r * 1.5, r * 0.3);
    ctx.lineTo(-r * 1.5, r * 0.5);
    ctx.lineTo(-r * 0.3, r * 0.2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.stroke();

    // 弹舱标记(机腹矩形)
    ctx.strokeStyle = 'rgba(255,200,50,0.4)';
    ctx.lineWidth = 1;
    for (let i = -1; i <= 1; i++) {
      const bx = i * r * 0.35;
      ctx.strokeRect(bx - r * 0.15, r * 0.3, r * 0.3, r * 0.25);
    }

    // 机翼内四个引擎
    for (let s = -1; s <= 1; s += 2) {
      this._drawEngineGlow(ctx, s * r * 0.9, r * 0.25, r * 0.14, '#ffaa00');
      this._drawEngineGlow(ctx, s * r * 1.2, r * 0.38, r * 0.14, '#ffaa00');
    }

    // 座舱
    this._drawCockpit(ctx, 0, -r * 0.3, r * 0.22);
  }

  // 'shielder': 装甲轰炸机 - 厚机身、护盾环
  _drawArmoredBomber(ctx, color) {
    const r = this.size;

    // 护盾环(保留现有护盾逻辑)
    if (this.shieldHp > 0 && !this.shieldDepleted) {
      const shieldAlpha = 0.3 + (this.shieldHp / this.shieldMaxHp) * 0.4;
      let shieldStroke = this.shieldColor;
      if (shieldStroke.startsWith('#')) {
        ctx.strokeStyle = shieldStroke;
        ctx.globalAlpha = shieldAlpha;
      } else {
        ctx.strokeStyle = shieldStroke.replace(')', `,${shieldAlpha})`).replace('rgb', 'rgba');
      }
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.3, 0, Math.PI * 2);
      ctx.stroke();
      const pulse = 1 + Math.sin(this.moveTimer * 0.01) * 0.12;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.1 * pulse, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (this.shieldDepleted && this.shieldRegenTimer < this.shieldRegenDelay) {
      const regenPercent = this.shieldRegenTimer / this.shieldRegenDelay;
      ctx.strokeStyle = 'rgba(255,100,100,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.05, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * regenPercent);
      ctx.stroke();
    }

    // 厚重装甲机身
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.1);
    ctx.lineTo(r * 0.55, -r * 0.1);
    ctx.lineTo(r * 0.6, r * 0.3);
    ctx.lineTo(r * 0.3, r * 0.75);
    ctx.lineTo(-r * 0.3, r * 0.75);
    ctx.lineTo(-r * 0.6, r * 0.3);
    ctx.lineTo(-r * 0.55, -r * 0.1);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 装甲机翼
    ctx.beginPath();
    ctx.moveTo(r * 0.3, r * 0.05);
    ctx.lineTo(r * 1.1, r * 0.3);
    ctx.lineTo(r * 0.8, r * 0.5);
    ctx.lineTo(r * 0.2, r * 0.2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-r * 0.3, r * 0.05);
    ctx.lineTo(-r * 1.1, r * 0.3);
    ctx.lineTo(-r * 0.8, r * 0.5);
    ctx.lineTo(-r * 0.2, r * 0.2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();

    // 座舱
    this._drawCockpit(ctx, 0, -r * 0.35, r * 0.24);
  }

  // ===========================================================================
  // 特殊飞机
  // ===========================================================================

  // 'splitter': 无人机母舰 - 方盒机身带侧翼无人机
  _drawDroneCarrier(ctx, color) {
    const r = this.size;

    // 方盒机身
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.9);
    ctx.lineTo(r * 0.5, -r * 0.15);
    ctx.lineTo(r * 0.5, r * 0.5);
    ctx.lineTo(-r * 0.5, r * 0.5);
    ctx.lineTo(-r * 0.5, -r * 0.15);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // 甲板标记
    ctx.strokeStyle = 'rgba(255,255,255,0.2)';
    ctx.lineWidth = 0.5;
    for (let sy = -r * 0.2; sy <= r * 0.3; sy += r * 0.25) {
      ctx.beginPath();
      ctx.moveTo(-r * 0.4, sy);
      ctx.lineTo(r * 0.4, sy);
      ctx.stroke();
    }

    // 侧翼无人机(小型附挂飞机)
    const wobble = Math.sin(this.moveTimer * 0.005) * r * 0.15;
    for (let side = -1; side <= 1; side += 2) {
      const dx = side * (r * 0.6 + wobble);
      const dy = r * 0.1 + wobble;
      ctx.beginPath();
      ctx.moveTo(dx, dy - r * 0.4);
      ctx.lineTo(dx + side * r * 0.2, dy + r * 0.15);
      ctx.lineTo(dx - side * r * 0.2, dy + r * 0.15);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 0.5;
      ctx.stroke();
    }

    // 座舱/bridge
    this._drawCockpit(ctx, 0, -r * 0.4, r * 0.2);
  }

  // 'spawner': 航母 - 更大机身、机库甲板形状、环绕无人机
  _drawCarrier(ctx, color) {
    const r = this.size;

    // 大型航母船体
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.8);
    ctx.lineTo(r * 0.7, -r * 0.1);
    ctx.lineTo(r * 0.7, r * 0.4);
    ctx.lineTo(r * 0.3, r * 0.8);
    ctx.lineTo(-r * 0.3, r * 0.8);
    ctx.lineTo(-r * 0.7, r * 0.4);
    ctx.lineTo(-r * 0.7, -r * 0.1);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 机库甲板(平顶带跑道标记)
    ctx.beginPath();
    ctx.moveTo(-r * 0.5, -r * 0.1);
    ctx.lineTo(r * 0.5, -r * 0.1);
    ctx.lineTo(r * 0.5, r * 0.2);
    ctx.lineTo(-r * 0.5, r * 0.2);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.15)';
    ctx.lineWidth = 0.5;
    ctx.stroke();

    // 环绕无人机(小三角形)
    const count = 3;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 / count) * i + this.moveTimer * 0.003;
      const sx = Math.cos(angle) * r * 0.6;
      const sy = Math.sin(angle) * r * 0.6;
      const sr = r * 0.18;
      ctx.beginPath();
      ctx.moveTo(sx, sy - sr);
      ctx.lineTo(sx + sr * 0.6, sy + sr * 0.6);
      ctx.lineTo(sx - sr * 0.6, sy + sr * 0.6);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 0.5;
      ctx.stroke();
    }

    // 舰桥/上层建筑
    this._drawCockpit(ctx, 0, -r * 0.3, r * 0.22);

    // 引擎发光
    this._drawEngineGlow(ctx, -r * 0.35, r * 0.7, r * 0.15, '#ff8800');
    this._drawEngineGlow(ctx, r * 0.35, r * 0.7, r * 0.15, '#ff8800');
  }

  // 'charger': 冲撞截击机 - 箭头形、引擎拖尾
  _drawRammingInterceptor(ctx, color) {
    const r = this.size;
    let angle = 0;
    if (this.isCharging) {
      angle = this.chargeAngle - Math.PI / 2;
    }
    ctx.save();
    ctx.rotate(angle);

    // 箭头形机身
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.4);
    ctx.lineTo(r * 0.55, -r * 0.3);
    ctx.lineTo(r * 0.3, r * 0.3);
    ctx.lineTo(r * 0.15, r * 0.7);
    ctx.lineTo(-r * 0.15, r * 0.7);
    ctx.lineTo(-r * 0.3, r * 0.3);
    ctx.lineTo(-r * 0.55, -r * 0.3);
    ctx.closePath();
    ctx.fillStyle = this.isCharging ? '#ffffff' : color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // 前掠鸭翼(小型前置翼)
    ctx.beginPath();
    ctx.moveTo(r * 0.2, -r * 0.5);
    ctx.lineTo(r * 0.7, -r * 0.7);
    ctx.lineTo(r * 0.3, -r * 0.35);
    ctx.closePath();
    ctx.fillStyle = this.isCharging ? '#ffffff' : color;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-r * 0.2, -r * 0.5);
    ctx.lineTo(-r * 0.7, -r * 0.7);
    ctx.lineTo(-r * 0.3, -r * 0.35);
    ctx.closePath();
    ctx.fillStyle = this.isCharging ? '#ffffff' : color;
    ctx.fill();

    // 引擎拖尾(冲锋时)
    if (this.isCharging) {
      // T16: 缓存渐变,参考几何 + scale(r,r) 映射实际尺寸
      var trailGrad = _enemyGradientCache.chargerTrail;
      if (!trailGrad) {
        trailGrad = ctx.createLinearGradient(0, 0.5, 0, 2);
        trailGrad.addColorStop(0, 'rgba(255,200,50,0.8)');
        trailGrad.addColorStop(0.5, 'rgba(255,100,0,0.4)');
        trailGrad.addColorStop(1, 'rgba(255,0,0,0)');
        _enemyGradientCache.chargerTrail = trailGrad;
      }
      ctx.save();
      ctx.scale(r, r);
      ctx.fillStyle = trailGrad;
      ctx.beginPath();
      ctx.moveTo(-0.1, 0.6);
      ctx.lineTo(0.1, 0.6);
      ctx.lineTo(0.25, 1.8);
      ctx.lineTo(-0.25, 1.8);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 座舱 highlight
    this._drawCockpit(ctx, 0, -r * 0.5, r * 0.2);
    ctx.restore();
  }

  // 'teleporter': 隐形战斗机 - 棱角隐形轰炸机外形
  _drawStealthFighter(ctx, color) {
    const r = this.size;

    // 传送效果 - 虚线环
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 棱角隐形机身(俯视 B-2 风格)
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.2);
    ctx.lineTo(r * 0.8, -r * 0.3);
    ctx.lineTo(r * 1.0, r * 0.4);
    ctx.lineTo(r * 0.5, r * 0.6);
    ctx.lineTo(r * 0.2, r * 0.3);
    ctx.lineTo(-r * 0.2, r * 0.3);
    ctx.lineTo(-r * 0.5, r * 0.6);
    ctx.lineTo(-r * 1.0, r * 0.4);
    ctx.lineTo(-r * 0.8, -r * 0.3);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.globalAlpha = 0.75;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(255,255,255,0.4)';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // 座舱 (small, stealthy)
    ctx.fillStyle = 'rgba(100,200,255,0.5)';
    ctx.beginPath();
    ctx.arc(0, -r * 0.2, r * 0.15, 0, Math.PI * 2);
    ctx.fill();

    // 核心发光(传送标志)
    var coreGrad = _enemyGradientCache.stealthCore;
    if (!coreGrad) {
      coreGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      coreGrad.addColorStop(0, '#ffffff');
      coreGrad.addColorStop(1, 'rgba(0,0,0,0)');
      _enemyGradientCache.stealthCore = coreGrad;
    }
    ctx.save();
    ctx.scale(r * 0.35, r * 0.35);
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 'swarmer': 无人机群 - 多架小型飞机成群
  _drawDroneSwarm(ctx, color) {
    const r = this.size;
    const wobble = Math.sin(this.moveTimer * 0.01 + this.swarmPhase) * 0.3;
    // 4 架小型无人机成簇排列
    for (let i = 0; i < 4; i++) {
      const angle = (Math.PI * 2 / 4) * i + wobble;
      const cx = Math.cos(angle) * r * 0.55;
      const cy = Math.sin(angle) * r * 0.55;
      // 迷你三角飞机
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.45);
      ctx.lineTo(cx + r * 0.2, cy + r * 0.15);
      ctx.lineTo(cx - r * 0.2, cy + r * 0.15);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.3)';
      ctx.lineWidth = 0.4;
      ctx.stroke();
      // 迷你翼根
      ctx.beginPath();
      ctx.moveTo(cx + r * 0.05, cy - r * 0.1);
      ctx.lineTo(cx + r * 0.35, cy + r * 0.05);
      ctx.lineTo(cx + r * 0.2, cy + r * 0.12);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.05, cy - r * 0.1);
      ctx.lineTo(cx - r * 0.35, cy + r * 0.05);
      ctx.lineTo(cx - r * 0.2, cy + r * 0.12);
      ctx.closePath();
      ctx.fillStyle = color;
      ctx.fill();
    }
    // 中央核心
    this._drawCockpit(ctx, 0, 0, r * 0.25);
  }

  // 'kamikaze': 自杀无人机 - 箭头形、脉动红光
  _drawSuicideDrone(ctx, color) {
    const r = this.size;
    const flash = 0.5 + Math.sin(this.moveTimer * 0.02) * 0.5;

    // 脉动红色外发光
    // T16: 缓存渐变;脉动 alpha 通过 addColorStop 覆盖同 offset(不重建渐变)
    var outerGrad = _enemyGradientCache.suicideGlow;
    if (!outerGrad) {
      outerGrad = ctx.createRadialGradient(0, 0, 0.125, 0, 0, 1);
      outerGrad.addColorStop(0, 'rgba(255,30,0,0.7)');
      outerGrad.addColorStop(0.5, 'rgba(255,0,0,0.3)');
      outerGrad.addColorStop(1, 'rgba(255,0,0,0)');
      _enemyGradientCache.suicideGlow = outerGrad;
    }
    outerGrad.addColorStop(0, `rgba(255,30,0,${0.7 + flash * 0.3})`);
    ctx.save();
    ctx.scale(r * 1.6, r * 1.6);
    ctx.fillStyle = outerGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 箭头主体
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.3);
    ctx.lineTo(r * 0.5, -r * 0.2);
    ctx.lineTo(r * 0.25, r * 0.3);
    ctx.lineTo(r * 0.1, r * 0.7);
    ctx.lineTo(-r * 0.1, r * 0.7);
    ctx.lineTo(-r * 0.25, r * 0.3);
    ctx.lineTo(-r * 0.5, -r * 0.2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,80,0.7)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 危险标记(机身 X)
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-r * 0.25, -r * 0.45);
    ctx.lineTo(r * 0.25, r * 0.15);
    ctx.moveTo(r * 0.25, -r * 0.45);
    ctx.lineTo(-r * 0.25, r * 0.15);
    ctx.stroke();

    // 座舱 (blood red glow)
    var cockpitGrad = _enemyGradientCache.suicideCockpit;
    if (!cockpitGrad) {
      cockpitGrad = ctx.createRadialGradient(0, -1.5, 0, 0, -1.5, 1);
      cockpitGrad.addColorStop(0, '#ffffff');
      cockpitGrad.addColorStop(0.5, 'rgba(255,50,50,0.6)');
      cockpitGrad.addColorStop(1, 'rgba(255,0,0,0)');
      _enemyGradientCache.suicideCockpit = cockpitGrad;
    }
    cockpitGrad.addColorStop(0.5, `rgba(255,50,50,${0.6 + flash * 0.4})`);
    ctx.save();
    ctx.scale(r * 0.2, r * 0.2);
    ctx.fillStyle = cockpitGrad;
    ctx.beginPath();
    ctx.arc(0, -1.5, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 'obstacle': 小行星/碎片 - 不规则岩石形状
  _drawAsteroid(ctx, color) {
    const r = this.size;
    // 不规则锯齿小行星形状
    const points = 10;
    ctx.beginPath();
    for (let i = 0; i < points; i++) {
      const angle = (Math.PI * 2 / points) * i;
      const jitter = 0.65 + Math.random() * 0.35;
      const px = Math.cos(angle) * r * jitter;
      const py = Math.sin(angle) * r * jitter;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = '#666666';
    ctx.fill();
    ctx.strokeStyle = '#888888';
    ctx.lineWidth = 2;
    ctx.stroke();
    // 岩石纹理 - 陨石坑
    ctx.fillStyle = 'rgba(80,80,80,0.5)';
    ctx.beginPath();
    ctx.arc(-r * 0.2, -r * 0.15, r * 0.18, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r * 0.25, r * 0.1, r * 0.13, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, r * 0.3, r * 0.1, 0, Math.PI * 2);
    ctx.fill();
    // 高光边缘
    ctx.strokeStyle = 'rgba(255,255,255,0.15)';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.85, -Math.PI * 0.4, Math.PI * 0.2);
    ctx.stroke();
  }

  // ===========================================================================
  // 战舰(Boss)
  // ===========================================================================

  // 'boss': 巨型战舰 - 带炮塔、舰桥、引擎的复杂多部件外形
  _drawBattleship(ctx, color) {
    const r = this.size;

    // 外发光(红)
    var glowGrad = _enemyGradientCache.battleshipGlow;
    if (!glowGrad) {
      glowGrad = ctx.createRadialGradient(0, 0, 0.3 / 1.4, 0, 0, 1);
      glowGrad.addColorStop(0, 'rgba(255,30,0,0.5)');
      glowGrad.addColorStop(0.5, 'rgba(255,0,0,0.15)');
      glowGrad.addColorStop(1, 'rgba(255,0,0,0)');
      _enemyGradientCache.battleshipGlow = glowGrad;
    }
    ctx.save();
    ctx.scale(r * 1.4, r * 1.4);
    ctx.fillStyle = glowGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 主船体 - 巨大拉长外形
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.0);
    ctx.lineTo(r * 0.7, -r * 0.4);
    ctx.lineTo(r * 0.9, r * 0.15);
    ctx.lineTo(r * 0.5, r * 0.55);
    ctx.lineTo(r * 0.3, r * 0.9);
    ctx.lineTo(-r * 0.3, r * 0.9);
    ctx.lineTo(-r * 0.5, r * 0.55);
    ctx.lineTo(-r * 0.9, r * 0.15);
    ctx.lineTo(-r * 0.7, -r * 0.4);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // 舰桥/上层建筑
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.35);
    ctx.lineTo(r * 0.25, r * 0.05);
    ctx.lineTo(r * 0.15, r * 0.3);
    ctx.lineTo(-r * 0.15, r * 0.3);
    ctx.lineTo(-r * 0.25, r * 0.05);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.3)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // 炮塔(侧舷炮组)
    for (let side = -1; side <= 1; side += 2) {
      for (let ty = -0.1; ty <= 0.4; ty += 0.25) {
        ctx.beginPath();
        ctx.arc(side * r * 0.55, r * ty, r * 0.1, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,200,100,0.5)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.3)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
        // 炮塔炮管
        ctx.beginPath();
        ctx.moveTo(side * r * 0.55, r * ty);
        ctx.lineTo(side * r * 0.65, r * (ty + 0.06));
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    // 引擎发光 (large afterburners)
    this._drawEngineGlow(ctx, -r * 0.35, r * 0.7, r * 0.22, '#ff3300');
    this._drawEngineGlow(ctx, 0, r * 0.75, r * 0.25, '#ff4400');
    this._drawEngineGlow(ctx, r * 0.35, r * 0.7, r * 0.22, '#ff3300');

    // 阶段环
    if (this.bossPhase >= 0) {
      ctx.strokeStyle = 'rgba(255,255,100,0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (this.bossPhase >= 1) {
      ctx.strokeStyle = 'rgba(255,100,100,0.6)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.05, 0, Math.PI * 2);
      ctx.stroke();
      // 旋转外环
      const rotAngle = (this.moveTimer * 0.004) % (Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let i = 0; i < 4; i++) {
        const a = rotAngle + (Math.PI * 2 / 4) * i;
        ctx.moveTo(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7);
        ctx.arc(Math.cos(a) * r * 0.7, Math.sin(a) * r * 0.7, r * 0.18, 0, Math.PI * 2);
      }
      ctx.stroke();
    }
  }

  // 'boss_guardian': 带护盾炮塔的战舰
  _drawBattleshipGuardian(ctx, color) {
    const r = this.size;

    // 外发光(蓝)
    var glowGrad = _enemyGradientCache.guardianGlow;
    if (!glowGrad) {
      glowGrad = ctx.createRadialGradient(0, 0, 0.3 / 1.4, 0, 0, 1);
      glowGrad.addColorStop(0, 'rgba(68,136,255,0.5)');
      glowGrad.addColorStop(0.5, 'rgba(68,136,255,0.15)');
      glowGrad.addColorStop(1, 'rgba(68,136,255,0)');
      _enemyGradientCache.guardianGlow = glowGrad;
    }
    ctx.save();
    ctx.scale(r * 1.4, r * 1.4);
    ctx.fillStyle = glowGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 主船体
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.9);
    ctx.lineTo(r * 0.65, -r * 0.3);
    ctx.lineTo(r * 0.85, r * 0.15);
    ctx.lineTo(r * 0.45, r * 0.6);
    ctx.lineTo(r * 0.25, r * 0.85);
    ctx.lineTo(-r * 0.25, r * 0.85);
    ctx.lineTo(-r * 0.45, r * 0.6);
    ctx.lineTo(-r * 0.85, r * 0.15);
    ctx.lineTo(-r * 0.65, -r * 0.3);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 3;
    ctx.stroke();

    // 舰桥
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.3);
    ctx.lineTo(r * 0.2, r * 0.05);
    ctx.lineTo(r * 0.1, r * 0.25);
    ctx.lineTo(-r * 0.1, r * 0.25);
    ctx.lineTo(-r * 0.2, r * 0.05);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fill();

    // 旋转护盾球(保留现有逻辑)
    for (const shield of this.activeShields) {
      if (shield.hp <= 0) continue;
      const sx = Math.cos(shield.angle) * shield.radius;
      const sy = Math.sin(shield.angle) * shield.radius;
      const shieldHpPercent = shield.hp / shield.maxHp;
      var shieldGrad = _enemyGradientCache.guardianShield;
      if (!shieldGrad) {
        shieldGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        shieldGrad.addColorStop(0, 'rgba(200,220,255,0.8)');
        shieldGrad.addColorStop(0.6, 'rgba(100,150,255,0.5)');
        shieldGrad.addColorStop(1, 'rgba(50,100,255,0)');
        _enemyGradientCache.guardianShield = shieldGrad;
      }
      ctx.save();
      ctx.translate(sx, sy);
      ctx.scale(r * 0.2, r * 0.2);
      ctx.fillStyle = shieldGrad;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      ctx.beginPath();
      ctx.arc(sx, sy, r * 0.2, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,255,255,0.7)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      if (shieldHpPercent < 1) {
        ctx.strokeStyle = 'rgba(255,100,100,0.6)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(sx, sy, r * 0.26, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * shieldHpPercent);
        ctx.stroke();
      }
    }

    // 炮塔
    for (let side = -1; side <= 1; side += 2) {
      ctx.beginPath();
      ctx.arc(side * r * 0.5, r * 0.15, r * 0.09, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,220,150,0.5)';
      ctx.fill();
      ctx.stroke();
    }

    // 引擎发光
    this._drawEngineGlow(ctx, -r * 0.3, r * 0.65, r * 0.2, '#4488ff');
    this._drawEngineGlow(ctx, r * 0.3, r * 0.65, r * 0.2, '#4488ff');

    // 内环
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.45, 0, Math.PI * 2);
    ctx.stroke();

    // 阶段指示
    if (this.bossPhase >= 0) {
      ctx.strokeStyle = 'rgba(255,255,100,0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.75, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (this.bossPhase >= 1) {
      ctx.strokeStyle = 'rgba(255,100,100,0.6)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.95, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // 'boss_summoner': 带魔仆的航母战舰
  _drawBattleshipSummoner(ctx, color) {
    const r = this.size;

    // 外发光(紫)
    var glowGrad = _enemyGradientCache.summonerGlow;
    if (!glowGrad) {
      glowGrad = ctx.createRadialGradient(0, 0, 0.3 / 1.5, 0, 0, 1);
      glowGrad.addColorStop(0, 'rgba(170,68,255,0.5)');
      glowGrad.addColorStop(0.5, 'rgba(170,68,255,0.15)');
      glowGrad.addColorStop(1, 'rgba(170,68,255,0)');
      _enemyGradientCache.summonerGlow = glowGrad;
    }
    ctx.save();
    ctx.scale(r * 1.5, r * 1.5);
    ctx.fillStyle = glowGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 航母船体(宽、平顶用于起飞)
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.7);
    ctx.lineTo(r * 0.75, -r * 0.1);
    ctx.lineTo(r * 0.75, r * 0.35);
    ctx.lineTo(r * 0.4, r * 0.7);
    ctx.lineTo(-r * 0.4, r * 0.7);
    ctx.lineTo(-r * 0.75, r * 0.35);
    ctx.lineTo(-r * 0.75, -r * 0.1);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // 飞行甲板标记
    ctx.strokeStyle = 'rgba(255,255,255,0.15)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-r * 0.6, r * 0.0);
    ctx.lineTo(r * 0.6, r * 0.0);
    ctx.moveTo(-r * 0.5, r * 0.2);
    ctx.lineTo(r * 0.5, r * 0.2);
    ctx.stroke();

    // 舰桥 tower
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.25);
    ctx.lineTo(r * 0.18, r * 0.0);
    ctx.lineTo(r * 0.08, r * 0.15);
    ctx.lineTo(-r * 0.08, r * 0.15);
    ctx.lineTo(-r * 0.18, r * 0.0);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.fill();

    // 环绕魔仆无人机
    for (let i = 0; i < 4; i++) {
      const angle = (Math.PI * 2 / 4) * i + this.moveTimer * 0.002;
      const ox = Math.cos(angle) * r * 0.7;
      const oy = Math.sin(angle) * r * 0.7;
      // 迷你飞机外形
      ctx.beginPath();
      ctx.moveTo(ox, oy - r * 0.15);
      ctx.lineTo(ox + r * 0.1, oy + r * 0.08);
      ctx.lineTo(ox - r * 0.1, oy + r * 0.08);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,200,255,0.7)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.4)';
      ctx.lineWidth = 0.5;
      ctx.stroke();
    }

    // 引擎发光
    this._drawEngineGlow(ctx, -r * 0.3, r * 0.6, r * 0.18, '#aa44ff');
    this._drawEngineGlow(ctx, r * 0.3, r * 0.6, r * 0.18, '#aa44ff');

    // 内部核心
    var coreGrad = _enemyGradientCache.summonerCore;
    if (!coreGrad) {
      coreGrad = ctx.createRadialGradient(0, 0, 0.08 / 0.45, 0, 0, 1);
      coreGrad.addColorStop(0, '#ffffff');
      coreGrad.addColorStop(0.4, 'rgba(200,100,255,0.6)');
      coreGrad.addColorStop(1, 'rgba(170,68,255,0)');
      _enemyGradientCache.summonerCore = coreGrad;
    }
    ctx.save();
    ctx.scale(r * 0.45, r * 0.45);
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 阶段指示
    if (this.bossPhase >= 0) {
      ctx.strokeStyle = 'rgba(255,255,100,0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.8, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  // 'boss_dragon': 带翼/尾延伸与火焰的龙战舰
  _drawBattleshipDragon(ctx, color) {
    const r = this.size;

    // 外发光(橙/红)
    var glowGrad = _enemyGradientCache.dragonGlow;
    if (!glowGrad) {
      glowGrad = ctx.createRadialGradient(0, 0, 0.3 / 1.6, 0, 0, 1);
      glowGrad.addColorStop(0, 'rgba(255,100,0,0.6)');
      glowGrad.addColorStop(0.5, 'rgba(255,100,0,0.15)');
      glowGrad.addColorStop(1, 'rgba(255,100,0,0)');
      _enemyGradientCache.dragonGlow = glowGrad;
    }
    ctx.save();
    ctx.scale(r * 1.6, r * 1.6);
    ctx.fillStyle = glowGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 主船体 - jagged dragon-like shape
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.85);
    ctx.lineTo(r * 0.5, -r * 0.35);
    ctx.lineTo(r * 0.7, r * 0.1);
    ctx.lineTo(r * 0.35, r * 0.5);
    ctx.lineTo(r * 0.1, r * 0.8);
    ctx.lineTo(-r * 0.1, r * 0.8);
    ctx.lineTo(-r * 0.35, r * 0.5);
    ctx.lineTo(-r * 0.7, r * 0.1);
    ctx.lineTo(-r * 0.5, -r * 0.35);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,100,0.6)';
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // 机翼 (side extensions - like dragon wings)
    const wingSpread = Math.sin(this.moveTimer * 0.003) * 0.2;
    for (let side = -1; side <= 1; side += 2) {
      ctx.beginPath();
      ctx.moveTo(side * r * 0.3, -r * 0.2);
      ctx.lineTo(side * (r * 0.95 + wingSpread * 18), -r * 0.35);
      ctx.lineTo(side * (r * 0.8 + wingSpread * 12), r * 0.1);
      ctx.lineTo(side * r * 0.2, r * 0.05);
      ctx.closePath();
      ctx.fillStyle = 'rgba(255,80,0,0.45)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,150,50,0.5)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // 尾(底部延伸)
    ctx.beginPath();
    ctx.moveTo(-r * 0.15, r * 0.55);
    ctx.lineTo(0, r * 1.15);
    ctx.lineTo(r * 0.15, r * 0.55);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,80,0,0.4)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,150,50,0.4)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // 火焰核心
    var coreGrad = _enemyGradientCache.dragonCore;
    if (!coreGrad) {
      coreGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      coreGrad.addColorStop(0, '#ffffff');
      coreGrad.addColorStop(0.2, '#ffdd00');
      coreGrad.addColorStop(0.6, '#ff6600');
      coreGrad.addColorStop(1, 'rgba(255,60,0,0)');
      _enemyGradientCache.dragonCore = coreGrad;
    }
    ctx.save();
    ctx.scale(r * 0.4, r * 0.4);
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 眼睛(舰桥舷窗)
    const eyeY = -r * 0.25;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-r * 0.18, eyeY, r * 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r * 0.18, eyeY, r * 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.arc(-r * 0.18, eyeY, r * 0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r * 0.18, eyeY, r * 0.05, 0, Math.PI * 2);
    ctx.fill();

    // 阶段指示
    if (this.bossPhase >= 0) {
      ctx.strokeStyle = 'rgba(255,255,100,0.5)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.8, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (this.bossPhase >= 1) {
      ctx.strokeStyle = 'rgba(255,100,100,0.6)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.0, 0, Math.PI * 2);
      ctx.stroke();
      // 尾扫指示
      ctx.strokeStyle = 'rgba(255,200,50,0.4)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, r * 0.8, r * 0.6, -Math.PI * 0.7, -Math.PI * 0.3);
      ctx.stroke();
    }
  }

  _drawBattleshipPhantom(ctx, color) {
    const r = this.size;
    const time = this.moveTimer * 0.005;

    // 幽灵ly glow (cyan)
    var glowGrad = _enemyGradientCache.phantomGlow;
    if (!glowGrad) {
      glowGrad = ctx.createRadialGradient(0, 0, 0.2 / 1.8, 0, 0, 1);
      glowGrad.addColorStop(0, 'rgba(136,255,255,0.5)');
      glowGrad.addColorStop(0.5, 'rgba(136,255,255,0.1)');
      glowGrad.addColorStop(1, 'rgba(136,255,255,0)');
      _enemyGradientCache.phantomGlow = glowGrad;
    }
    ctx.save();
    ctx.scale(r * 1.8, r * 1.8);
    ctx.fillStyle = glowGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 主体 - 缥缈外形
    ctx.globalAlpha = 0.7 + Math.sin(time * 3) * 0.3;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.9);
    ctx.quadraticCurveTo(r * 0.8, -r * 0.5, r * 0.6, r * 0.2);
    ctx.quadraticCurveTo(r * 0.3, r * 0.7, 0, r * 0.9);
    ctx.quadraticCurveTo(-r * 0.3, r * 0.7, -r * 0.6, r * 0.2);
    ctx.quadraticCurveTo(-r * 0.8, -r * 0.5, 0, -r * 0.9);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // 幽灵ly tendrils
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI * 2 / 6) * i + time;
      const tendrilLength = r * (0.8 + Math.sin(time * 2 + i) * 0.3);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(
        Math.cos(angle + 0.5) * r * 0.5,
        Math.sin(angle + 0.5) * r * 0.5,
        Math.cos(angle) * tendrilLength,
        Math.sin(angle) * tendrilLength
      );
      ctx.strokeStyle = `rgba(136,255,255,${0.3 + Math.sin(time + i) * 0.2})`;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    ctx.globalAlpha = 1;

    // 核心 - 脉动之眼
    var coreGrad = _enemyGradientCache.phantomCore;
    if (!coreGrad) {
      coreGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      coreGrad.addColorStop(0, '#ffffff');
      coreGrad.addColorStop(0.3, '#88ffff');
      coreGrad.addColorStop(0.7, 'rgba(136,255,255,0.3)');
      coreGrad.addColorStop(1, 'rgba(136,255,255,0)');
      _enemyGradientCache.phantomCore = coreGrad;
    }
    ctx.save();
    ctx.scale(r * 0.35, r * 0.35);
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 阶段指示
    if (this.bossPhase >= 0) {
      ctx.strokeStyle = 'rgba(136,255,255,0.5)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.2, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (this.bossPhase >= 1) {
      // 克隆指示
      ctx.strokeStyle = 'rgba(255,136,255,0.4)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 3; i++) {
        const angle = time * 2 + (Math.PI * 2 / 3) * i;
        ctx.beginPath();
        ctx.arc(Math.cos(angle) * r * 1.4, Math.sin(angle) * r * 1.4, r * 0.2, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }

  // ---- 30种新敌人绘制方法 ----
  _drawElement(ctx, color, glowColor) {
    const r = this.size;
    const time = this.moveTimer * 0.005;
    // 元素光环
    var glowGrad = _enemyGradientCache.element[glowColor];
    if (!glowGrad) {
      glowGrad = ctx.createRadialGradient(0, 0, 0.3 / 1.5, 0, 0, 1);
      glowGrad.addColorStop(0, glowColor + '88');
      glowGrad.addColorStop(0.6, glowColor + '22');
      glowGrad.addColorStop(1, glowColor + '00');
      _enemyGradientCache.element[glowColor] = glowGrad;
    }
    ctx.save();
    ctx.scale(r * 1.5, r * 1.5);
    ctx.fillStyle = glowGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // 核心
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.7, 0, Math.PI * 2);
    ctx.fill();
    // 旋转元素符号
    ctx.strokeStyle = '#ffffff88';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 3; i++) {
      const a = time * 2 + (Math.PI * 2 / 3) * i;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.3, Math.sin(a) * r * 0.3);
      ctx.lineTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9);
      ctx.stroke();
    }
  }

  _drawEliteUnit(ctx, color, accentColor) {
    const r = this.size;
    // 主体
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.lineTo(r * 0.7, r * 0.5);
    ctx.lineTo(r * 0.3, r * 0.8);
    ctx.lineTo(-r * 0.3, r * 0.8);
    ctx.lineTo(-r * 0.7, r * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 2;
    ctx.stroke();
    // 狂暴光环
    if (this.isBerserk) {
      ctx.strokeStyle = '#ff440088';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 1.3, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  _drawSupportUnit(ctx, color) {
    const r = this.size;
    // 十字标记
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-r * 0.15, -r * 0.5, r * 0.3, r);
    ctx.fillRect(-r * 0.5, -r * 0.15, r, r * 0.3);
    // 治疗光环
    const time = this.moveTimer * 0.003;
    ctx.strokeStyle = '#44ff8844';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, r * (1 + Math.sin(time) * 0.2), 0, Math.PI * 2);
    ctx.stroke();
  }

  _drawParasite(ctx, color) {
    const r = this.size;
    const time = this.moveTimer * 0.008;
    // 触手
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    for (let i = 0; i < 4; i++) {
      const a = (Math.PI * 2 / 4) * i + time;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(
        Math.cos(a + 0.5) * r * 0.5,
        Math.sin(a + 0.5) * r * 0.5,
        Math.cos(a) * r * 1.2,
        Math.sin(a) * r * 1.2
      );
      ctx.stroke();
    }
    // 核心
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.5, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawDevourer(ctx, color) {
    const r = this.size;
    // 大嘴形状
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(-r * 0.8, -r * 0.3);
    ctx.quadraticCurveTo(0, -r, r * 0.8, -r * 0.3);
    ctx.lineTo(r * 0.6, r * 0.5);
    ctx.quadraticCurveTo(0, r * 0.8, -r * 0.6, r * 0.5);
    ctx.closePath();
    ctx.fill();
    // 嘴巴
    ctx.fillStyle = '#442200';
    ctx.beginPath();
    ctx.moveTo(-r * 0.5, 0);
    ctx.quadraticCurveTo(0, r * 0.5, r * 0.5, 0);
    ctx.quadraticCurveTo(0, r * 0.2, -r * 0.5, 0);
    ctx.fill();
  }

  _drawTurret(ctx, color) {
    const r = this.size;
    // 底座
    ctx.fillStyle = '#555555';
    ctx.fillRect(-r * 0.6, -r * 0.3, r * 1.2, r * 0.8);
    // 炮管
    ctx.fillStyle = color;
    ctx.fillRect(-r * 0.15, -r, r * 0.3, r * 0.8);
    // 顶部
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, -r * 0.2, r * 0.4, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawMissileCar(ctx, color) {
    const r = this.size;
    // 车身
    ctx.fillStyle = color;
    ctx.fillRect(-r * 0.7, -r * 0.3, r * 1.4, r * 0.7);
    // 导弹架
    ctx.fillStyle = '#ff4400';
    ctx.fillRect(-r * 0.5, -r * 0.8, r * 0.3, r * 0.5);
    ctx.fillRect(r * 0.2, -r * 0.8, r * 0.3, r * 0.5);
    // 轮子
    ctx.fillStyle = '#333333';
    ctx.beginPath();
    ctx.arc(-r * 0.5, r * 0.4, r * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r * 0.5, r * 0.4, r * 0.2, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawLaserTower(ctx, color) {
    const r = this.size;
    // 底座
    ctx.fillStyle = '#444444';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.7, 0, Math.PI * 2);
    ctx.fill();
    // 激光发射器
    ctx.fillStyle = color;
    ctx.fillRect(-r * 0.1, -r * 1.2, r * 0.2, r * 0.8);
    // 发射中效果
    if (this.isFiringLaser) {
      ctx.strokeStyle = color;
      ctx.lineWidth = this.laserWidth;
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(Math.cos(this.laserAngle) * 500, Math.sin(this.laserAngle) * 500);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  _drawBat(ctx, color) {
    const r = this.size;
    const time = this.moveTimer * 0.01;
    const wingFlap = Math.sin(time * 5) * 0.3;
    // 翅膀
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.3);
    ctx.quadraticCurveTo(-r * 1.5, -r * (0.8 + wingFlap), -r * 1.2, r * 0.2);
    ctx.lineTo(0, 0);
    ctx.quadraticCurveTo(r * 1.5, -r * (0.8 + wingFlap), r * 1.2, r * 0.2);
    ctx.closePath();
    ctx.fill();
    // 身体
    ctx.fillStyle = '#442266';
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.3, r * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // 眼睛
    ctx.fillStyle = '#ff4444';
    ctx.beginPath();
    ctx.arc(-r * 0.15, -r * 0.2, r * 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r * 0.15, -r * 0.2, r * 0.08, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawGhost(ctx, color) {
    const r = this.size;
    const time = this.moveTimer * 0.004;
    // 幽灵身体
    ctx.globalAlpha = this.alpha || 0.7;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(r * 0.8, -r * 0.5, r * 0.6, r * 0.3);
    ctx.lineTo(r * 0.4, r * 0.8 + Math.sin(time * 3) * r * 0.1);
    ctx.lineTo(r * 0.2, r * 0.6);
    ctx.lineTo(0, r * 0.8 + Math.sin(time * 3 + 1) * r * 0.1);
    ctx.lineTo(-r * 0.2, r * 0.6);
    ctx.lineTo(-r * 0.4, r * 0.8 + Math.sin(time * 3 + 2) * r * 0.1);
    ctx.lineTo(-r * 0.6, r * 0.3);
    ctx.quadraticCurveTo(-r * 0.8, -r * 0.5, 0, -r);
    ctx.fill();
    // 眼睛
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(-r * 0.2, -r * 0.2, r * 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r * 0.2, -r * 0.2, r * 0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  _drawDragon(ctx, color) {
    const r = this.size;
    const time = this.moveTimer * 0.004;
    // 翅膀
    ctx.fillStyle = color + 'aa';
    ctx.beginPath();
    ctx.moveTo(-r * 0.3, 0);
    ctx.quadraticCurveTo(-r * 1.5, -r * 0.5, -r * 1.2, r * 0.3);
    ctx.lineTo(-r * 0.3, r * 0.2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(r * 0.3, 0);
    ctx.quadraticCurveTo(r * 1.5, -r * 0.5, r * 1.2, r * 0.3);
    ctx.lineTo(r * 0.3, r * 0.2);
    ctx.fill();
    // 身体
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.5, r * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    // 头
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, -r * 0.7, r * 0.35, 0, Math.PI * 2);
    ctx.fill();
    // 眼睛
    ctx.fillStyle = '#ff0000';
    ctx.beginPath();
    ctx.arc(-r * 0.15, -r * 0.75, r * 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r * 0.15, -r * 0.75, r * 0.08, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawMirror(ctx, color) {
    const r = this.size;
    const time = this.moveTimer * 0.003;
    // 镜面效果
    // T16: 按颜色缓存(颜色在受击闪烁时会切换为白色)
    var grad = _enemyGradientCache.mirror[color];
    if (!grad) {
      grad = ctx.createLinearGradient(-1, -1, 1, 1);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.3, color);
      grad.addColorStop(0.5, '#ffffff');
      grad.addColorStop(0.7, color);
      grad.addColorStop(1, '#ffffff');
      _enemyGradientCache.mirror[color] = grad;
    }
    ctx.save();
    ctx.scale(r, r);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, 0.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // 反射光线
    ctx.strokeStyle = '#ffffff44';
    ctx.lineWidth = 1;
    for (let i = 0; i < 6; i++) {
      const a = time + (Math.PI * 2 / 6) * i;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.4, Math.sin(a) * r * 0.4);
      ctx.lineTo(Math.cos(a) * r * 1.2, Math.sin(a) * r * 1.2);
      ctx.stroke();
    }
  }

  _drawMagnet(ctx, color) {
    const r = this.size;
    // U形磁铁
    ctx.fillStyle = '#ff4444';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.8, Math.PI, 0);
    ctx.lineTo(r * 0.8, r * 0.3);
    ctx.arc(0, r * 0.3, r * 0.4, 0, Math.PI);
    ctx.closePath();
    ctx.fill();
    // N/S标记
    ctx.fillStyle = '#ffffff';
    ctx.font = `${r * 0.4}px Arial`;
    ctx.textAlign = 'center';
    ctx.fillText('N', -r * 0.4, -r * 0.1);
    ctx.fillText('S', r * 0.4, -r * 0.1);
    // 吸力场效果
    const time = this.moveTimer * 0.005;
    ctx.strokeStyle = color + '44';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.arc(0, 0, r * (1.5 + Math.sin(time) * 0.3), 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  _drawTimeUnit(ctx, color) {
    const r = this.size;
    const time = this.moveTimer * 0.003;
    // 时钟外形
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.8, 0, Math.PI * 2);
    ctx.fill();
    // 表盘
    ctx.fillStyle = '#112244';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.65, 0, Math.PI * 2);
    ctx.fill();
    // 时针
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(time) * r * 0.4, Math.sin(time) * r * 0.4);
    ctx.stroke();
    // 分针
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(time * 3) * r * 0.55, Math.sin(time * 3) * r * 0.55);
    ctx.stroke();
    // 减速力场
    ctx.strokeStyle = '#8888ff44';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.arc(0, 0, r * 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  _drawVoidUnit(ctx, color) {
    const r = this.size;
    const time = this.moveTimer * 0.005;
    // 虚空漩涡
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2);
    ctx.fill();
    // 旋转光环
    for (let i = 0; i < 3; i++) {
      const a = time * (2 + i * 0.5) + (Math.PI * 2 / 3) * i;
      const radius = r * (0.5 + i * 0.2);
      ctx.strokeStyle = `rgba(100,50,200,${0.6 - i * 0.15})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, radius, a, a + Math.PI * 1.5);
      ctx.stroke();
    }
    // 核心
    var coreGrad = _enemyGradientCache.voidCore;
    if (!coreGrad) {
      coreGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      coreGrad.addColorStop(0, '#8844ff');
      coreGrad.addColorStop(0.5, '#4422aa');
      coreGrad.addColorStop(1, '#000000');
      _enemyGradientCache.voidCore = coreGrad;
    }
    ctx.save();
    ctx.scale(r * 0.4, r * 0.4);
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawChaosUnit(ctx, color) {
    const r = this.size;
    const time = this.moveTimer * 0.006;
    // 混沌粒子
    for (let i = 0; i < 5; i++) {
      const a = time * (1 + i * 0.3) + (Math.PI * 2 / 5) * i;
      const radius = r * (0.5 + Math.sin(time * 2 + i) * 0.3);
      ctx.fillStyle = i % 2 === 0 ? color : '#ff88ff';
      ctx.beginPath();
      ctx.arc(Math.cos(a) * radius, Math.sin(a) * radius, r * 0.15, 0, Math.PI * 2);
      ctx.fill();
    }
    // 核心
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.4, 0, Math.PI * 2);
    ctx.fill();
    // 随机闪烁
    if (Math.random() < 0.1) {
      ctx.fillStyle = '#ffffff88';
      ctx.beginPath();
      ctx.arc((Math.random() - 0.5) * r, (Math.random() - 0.5) * r, r * 0.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawHpBar(ctx) {
    const barWidth = this.size * 2.2;
    const barHeight = 4;
    const yOffset = -this.size - 10;

    // 背景
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(-barWidth / 2, yOffset, barWidth, barHeight);

    // HP 填充
    const hpPercent = this.hp / this.maxHp;
    const fillWidth = barWidth * hpPercent;
    let fillColor;
    if (hpPercent > 0.5) fillColor = '#44ff44';
    else if (hpPercent > 0.25) fillColor = '#ffcc00';
    else fillColor = '#ff4444';

    ctx.fillStyle = fillColor;
    ctx.fillRect(-barWidth / 2, yOffset, fillWidth, barHeight);

    // 边框
    ctx.strokeStyle = 'rgba(255,255,255,0.5)';
    ctx.lineWidth = 0.5;
    ctx.strokeRect(-barWidth / 2, yOffset, barWidth, barHeight);

    // C3: HP 条上方的状态图标(小彩色点)
    var iconX = -barWidth / 2;
    var iconY = yOffset - 9;
    var iconSpacing = 10;
    ctx.font = '10px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    if (this.burnTimer > 0) {
      ctx.fillStyle = '#ff6600';
      ctx.beginPath();
      ctx.arc(iconX + 4, iconY, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText('🔥', iconX, iconY - 1);
      iconX += iconSpacing;
    }
    if (this.frozenTimer > 0) {
      ctx.fillStyle = '#88ccff';
      ctx.beginPath();
      ctx.arc(iconX + 4, iconY, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText('❄', iconX, iconY - 1);
      iconX += iconSpacing;
    } else if (this.slowTimer > 0) {
      ctx.fillStyle = '#6699cc';
      ctx.beginPath();
      ctx.arc(iconX + 4, iconY, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillText('💧', iconX - 1, iconY - 1);
      iconX += iconSpacing;
    }
    if (this.poisonTimer > 0) {
      ctx.fillStyle = '#55cc44';
      ctx.beginPath();
      ctx.arc(iconX + 4, iconY, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillText('☠', iconX - 1, iconY - 1);
      iconX += iconSpacing;
    }
    if (this._shockTimer > 0 || this._shockedTimer > 0) {
      ctx.fillStyle = '#ffff00';
      ctx.beginPath();
      ctx.arc(iconX + 4, iconY, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillText('⚡', iconX - 1, iconY - 1);
      iconX += iconSpacing;
    }
  }
}


// =============================================================================
// 波次生成器(增强版真实波次系统)
// =============================================================================

/**
 * 通过共享对象池创建常规敌人。
 * 池化实例在复用前通过 setup() 完全重新初始化。
 * 当对象池不可用时回退为普通 `new Enemy`。
 * Boss 与特殊生成(克隆、残影、Boss 魔仆)继续直接使用
 * `new Enemy`。
 */
function createEnemy(opts, template, difficulty) {
  var g = window.game;
  if (g && typeof g.getFromPool === 'function' && g.enemyPool) {
    return g.getFromPool(g.enemyPool, function(obj) {
      if (obj) {
        obj.setup(opts, template, difficulty);
        return obj;
      }
      return new Enemy(opts, template, difficulty);
    });
  }
  return new Enemy(opts, template, difficulty);
}

class WaveSpawner {
  constructor() {
    this.timer = 0;
    this.spawnInterval = GAME_CONFIG.WAVES.spawnRules.baseInterval;
    this.bossesSpawned = 0;
    this.lastDifficulty = 0;

    // 波次系统
    this.waveNumber = 0;
    this.waveState = 'pause'; // 'active' | 'pause'
    this.wavePauseTimer = 0;
    this.wavePauseDuration = 3000; // 3 seconds between waves
    this.waveEnemiesSpawned = 0;
    this.waveEnemiesTotal = 0;
    this.waveBossSpawned = false;
    this.waveMidBossSpawned = false;
    this.waveBossTypes = ['boss', 'boss_guardian', 'boss_summoner', 'boss_dragon', 'boss_phantom'];
    if (GAME_CONFIG.WAVE_BOSS_ROTATION && GAME_CONFIG.WAVE_BOSS_ROTATION.length) {
      this.waveBossTypes = GAME_CONFIG.WAVE_BOSS_ROTATION.slice();
    }

    // 入场警告系统: 生成前 0.5 秒红色箭头
    this._spawnWarnings = [];
    this.WARNING_DURATION = 500; // 0.5 seconds
  }

  // ---------------------------------------------------------------------------
  // 更新
  // ---------------------------------------------------------------------------
  update(dt) {
    const game = window.game;
    if (!game || game.scene !== GAME_CONFIG.SCENES.GAMEPLAY) return;

    // 处理生成警告(敌人生成前的红色箭头)
    this._processWarnings(dt, game);

    const cfg = GAME_CONFIG.BALANCE;
    const spawnRules = GAME_CONFIG.WAVES.spawnRules;

    // 从 main.js 读取阶段修正后的难度(不要覆盖)
    const difficulty = game.difficulty || 0;

    // 根据难度更新生成间隔
    this.spawnInterval = spawnRules.baseInterval / (1 + difficulty * cfg.DIFFICULTY_SPAWN_RATE);
    if (this.spawnInterval < spawnRules.minInterval) {
      this.spawnInterval = spawnRules.minInterval;
    }

    // --- 波次状态机 ---
    if (this.waveState === 'pause') {
      // 若 waveNumber 为 0 则开始第一波
      if (this.waveNumber === 0) {
        this._startNewWave(game, difficulty);
        return;
      }
      // 等待暂停计时器
      this.wavePauseTimer += dt * 1000;
      if (this.wavePauseTimer >= this.wavePauseDuration) {
        this._startNewWave(game, difficulty);
      }
      return;
    }

    if (this.waveState === 'active') {
      // 检查波次完成: 所有普通敌人已生成 且 所有非 Boss 敌人已清除 (T15: 节流,每 0.25s 计数一次)
      this._activeCountAcc = (this._activeCountAcc || 0) + dt;
      if (this._activeCountAcc >= 0.25) {
        this._activeCountAcc = 0;
        let activeNonBoss = 0;
        for (let i = 0; i < game.enemies.length; i++) {
          if (game.enemies[i].active && !game.enemies[i].isBoss) activeNonBoss++;
        }
        if (this.waveEnemiesSpawned >= this.waveEnemiesTotal && activeNonBoss === 0) {
          // Boss 波: 在普通敌人清除后才生成 Boss
          if (this.waveNumber % 10 === 0 && !this.waveBossSpawned) {
            this._spawnWaveBoss(game, difficulty);
            this.waveBossSpawned = true;
            return; // Wait for boss fight
          }
          // 对 Boss 波,完成前确认 Boss 确实已死亡
          if (this.waveNumber % 10 === 0) {
            let bossAlive = false;
            for (let i = 0; i < game.enemies.length; i++) {
              if (game.enemies[i].active && game.enemies[i].isBoss) { bossAlive = true; break; }
            }
            if (bossAlive) return; // Still fighting boss
          }
          this._completeWave(game);
          return;
        }
      }

      // 为当前波次生成敌人(受总数限制)
      this.timer += dt * 1000;
      if (this.timer >= this.spawnInterval && this.waveEnemiesSpawned < this.waveEnemiesTotal) {
        this.timer = 0;

        // 中 Boss 波: 在波次进度约 40% 时生成一个中 Boss
        var midWaves = GAME_CONFIG.MID_BOSS_WAVES;
        if (!this.waveMidBossSpawned && midWaves && midWaves.indexOf(this.waveNumber) >= 0) {
          if (this.waveEnemiesSpawned >= Math.floor(this.waveEnemiesTotal * 0.35)) {
            this._spawnMidBoss(game, difficulty);
            this.waveMidBossSpawned = true;
          }
        }

        // 精英波: 生成以精英为主的群体
        if (this.waveNumber % 5 === 0) {
          this._spawnEliteWaveGroup(game, difficulty, spawnRules);
        } else if (this.waveNumber % 10 !== 0) {
          // 普通波: 使用现有生成逻辑
          this._spawnWaveGroup(game, difficulty, spawnRules);
        }
        // 注意: Boss 不再于 Boss 波首次计时生成。
        // Boss 现于波内所有普通敌人清除后生成(见上方检查)。
      }
    }

    // --- 波次模式下禁用旧版 Boss 生成检查(会造成双 Boss 生成) ---
    // this._checkBossSpawns(game);
  }

  // ---------------------------------------------------------------------------
  // 开始新波次
  // ---------------------------------------------------------------------------
  _startNewWave(game, difficulty) {
    const cfg = GAME_CONFIG.BALANCE;
    this.waveNumber++;
    this.waveState = 'active';
    this.wavePauseTimer = 0;
    this.waveEnemiesSpawned = 0;
    this.waveBossSpawned = false;
    this.waveMidBossSpawned = false;

    // 计算本波敌人的总数
    // 基础: 10 + 波次 × 2,按难度缩放
    const baseCount = 10 + this.waveNumber * 2;
    const diffScale = 1 + difficulty * 0.08;
    this.waveEnemiesTotal = Math.floor(baseCount * diffScale);

    // 精英波敌人更少但更强
    if (this.waveNumber % 5 === 0 && this.waveNumber % 10 !== 0) {
      this.waveEnemiesTotal = Math.floor(this.waveEnemiesTotal * 0.7);
    }
    // Boss 波普通敌人更少(Boss 是主要威胁)
    if (this.waveNumber % 10 === 0) {
      this.waveEnemiesTotal = Math.floor(this.waveEnemiesTotal * 0.5);
    }

    // 限制在合理上限
    if (this.waveEnemiesTotal > 60) this.waveEnemiesTotal = 60;
    if (this.waveEnemiesTotal < 5) this.waveEnemiesTotal = 5;

    // 调整生成间隔: 后期波次生成更快
    const waveSpeedFactor = 1 + (this.waveNumber - 1) * 0.04;
    var endlessAccel = 1;
    if (window.game && window.game.__endlessMode && this.waveNumber > 30 && GAME_CONFIG.ENDLESS_MODE) {
      endlessAccel = Math.pow(GAME_CONFIG.ENDLESS_MODE.postWave30SpawnAccel || 1.02, this.waveNumber - 30);
    }
    this.spawnInterval = Math.max(
      GAME_CONFIG.WAVES.spawnRules.minInterval * 1.5,
      GAME_CONFIG.WAVES.spawnRules.baseInterval / (1 + difficulty * cfg.DIFFICULTY_SPAWN_RATE) / waveSpeedFactor / endlessAccel
    );

    // 波次通知
    if (game.addMessage) {
      var midWaves = GAME_CONFIG.MID_BOSS_WAVES;
      if (midWaves && midWaves.indexOf(this.waveNumber) >= 0 && this.waveNumber % 10 !== 0) {
        game.addMessage(`💀 中Boss波 ${this.waveNumber} — 强敌来袭！`, '#ff8844');
      } else if (GAME_CONFIG.FINAL_BOSS_WAVES && GAME_CONFIG.FINAL_BOSS_WAVES[this.waveNumber]) {
        game.addMessage(`☄️ 最终Boss波 ${this.waveNumber} ☄️`, '#ff00ff');
      } else if (this.waveNumber % 10 === 0) {
        game.addMessage(`⚠️ BOSS WAVE ${this.waveNumber} ⚠`, '#ff4444');
      } else if (this.waveNumber % 5 === 0) {
        game.addMessage(`⚡ Elite Wave ${this.waveNumber} ⚡`, '#ffaa00');
      } else {
        game.addMessage(`Wave ${this.waveNumber}`, '#ffffff');
      }
    }

    // 每 5 波触发环境事件(非 Boss 波)
    if (this.waveNumber % 5 === 0 && this.waveNumber % 10 !== 0) {
      this._triggerEnvironmentEvent(game);
    }
  }

  // ---------------------------------------------------------------------------
  // 环境事件
  // ---------------------------------------------------------------------------
  _triggerEnvironmentEvent(game) {
    const events = [
      { name: '陨石雨', color: '#ff8844', duration: 8000 },
      { name: '电磁干扰', color: '#88ffff', duration: 10000 },
      { name: '重力场', color: '#aa66ff', duration: 8000 },
    ];
    const event = events[Math.floor(Math.random() * events.length)];

    if (game.addMessage) {
      game.addMessage(`🌍 ${event.name}！`, event.color);
    }

    // 应用事件效果
    switch (event.name) {
      case '陨石雨':
        // 从顶部生成流星
        this._spawnMeteorShower(game, event.duration);
        break;
      case '电磁干扰':
        // 技能冷却加倍
        if (game.player && game.player.skillManager) {
          game.player.skillManager._cooldownMultiplier = 2.0;
          setTimeout(() => {
            if (game.player && game.player.skillManager) {
              game.player.skillManager._cooldownMultiplier = 1.0;
            }
          }, event.duration);
        }
        break;
      case '重力场':
        // 减速所有敌人与玩家
        game.timeScale = 0.6;
        setTimeout(() => {
          game.timeScale = 1.0;
        }, event.duration);
        break;
    }
  }

  _spawnMeteorShower(game, duration) {
    const startTime = Date.now();
    const spawnInterval = 200; // Spawn meteor every 200ms

    const spawnMeteor = () => {
      if (Date.now() - startTime >= duration) return;

      const x = 40 + Math.random() * Math.max(80, game.width - 80);
      const y = -20;
      const speed = 200 + Math.random() * 150;
      const size = 8 + Math.random() * 12;

      // 创建流星敌人
      const meteorTemplate = {
        hp: 30,
        speed: speed,
        damage: 15,
        score: 10,
        xp: 5,
        size: size,
        color: '#ff6622',
        type: 'meteor',
        ai: 'straight',
        bulletSpeed: 0,
        fireRate: 99999,
        hitRadius: size,
      };

      const meteor = createEnemy({ x, y }, meteorTemplate, game.difficulty);
      meteor._isMeteor = true;
      game.addEntity(meteor);

      setTimeout(spawnMeteor, spawnInterval);
    };

    spawnMeteor();
  }

  // ---------------------------------------------------------------------------
  // 完成波次
  // ---------------------------------------------------------------------------
  _completeWave(game) {
    this.waveState = 'pause';
    this.wavePauseTimer = 0;

    // A4: 每次波次清除后自动弹出波次商店(Brotato 风格)
    // 稍延迟商店弹出,使波次清除消息可见
    var self = this;
    setTimeout(function() {
      if (typeof window._showWaveShopPopup === 'function') {
        window._showWaveShopPopup(self.waveNumber);
      }
    }, 800);

    // Boss 波冷却: 击败 Boss 后 10 秒
    if (this.waveNumber % 10 === 0) {
      this.wavePauseDuration = 10000; // 10 seconds cooldown
      // 清除所有剩余敌人(Boss 生成的除外)
      for (const enemy of game.enemies) {
        if (enemy.active && !enemy.isBoss && !enemy._spawnedByBoss) {
          enemy.hp = 0;
          enemy._onDeath();
        }
      }
      if (game.addMessage) {
        game.addMessage('🎉 Boss 击败！10秒缓冲期...', '#ffdd00');
      }
    } else {
      this.wavePauseDuration = 3000; // Normal 3 second pause
      if (game.addMessage) {
        game.addMessage(`Wave ${this.waveNumber} cleared!`, '#44ff44');
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 生成波次群体(随机池系统)
  // ---------------------------------------------------------------------------
  _getMaxEnemiesOnScreen(spawnRules) {
    var isMobile = window.game && window.game.isMobile;
    var baseMax = isMobile
      ? (spawnRules.maxEnemiesOnScreenMobile || 12)
      : (spawnRules.maxEnemiesOnScreen || 22);
    var waveBonus = Math.floor((this.waveNumber || 1) / 4);
    var cap = isMobile ? 18 : 32;
    return Math.min(baseMax + waveBonus, cap);
  }

  _spawnWaveGroup(game, difficulty, spawnRules) {
    let activeEnemies = 0;
    for (let i = 0; i < game.enemies.length; i++) {
      if (game.enemies[i].active && !game.enemies[i].isBoss) activeEnemies++;
    }
    var maxOnScreen = this._getMaxEnemiesOnScreen(spawnRules);
    if (activeEnemies >= maxOnScreen) return;

    // 使用敌人池随机选择
    const pool = GAME_CONFIG.WAVES.enemyPool;
    if (!pool) {
      // 池未定义时回退到旧系统
      this._spawnWaveGroupLegacy(game, difficulty, spawnRules);
      return;
    }

    // 构建本波可用的敌人列表
    const available = [];
    let totalWeight = 0;
    for (const [enemyId, config] of Object.entries(pool)) {
      if (this.waveNumber >= config.minWave) {
        available.push({ id: enemyId, weight: config.weight });
        totalWeight += config.weight;
      }
    }

    if (available.length === 0) return;

    // 随机选择敌人类型
    let roll = Math.random() * totalWeight;
    let selected = available[0];
    for (const entry of available) {
      roll -= entry.weight;
      if (roll <= 0) {
        selected = entry;
        break;
      }
    }

    // 确定带随机波动的生成数量
    const baseCount = Math.ceil(GAME_CONFIG.WAVES.spawnCountBase + this.waveNumber * GAME_CONFIG.WAVES.spawnCountPerWave);
    const variance = GAME_CONFIG.WAVES.spawnCountVariance || 0.3;
    const count = Math.max(1, Math.floor(baseCount * (1 + (Math.random() * 2 - 1) * variance)));

    // 创建生成模板
    const template = {
      enemy: selected.id,
      count: Math.min(count, 5), // Cap at 5 per group
      spacing: 60 + Math.random() * 40, // Random spacing 60-100
      pattern: ['line', 'v', 'circle', 'random'][Math.floor(Math.random() * 4)], // Random pattern
    };

    const spawned = this._spawnGroup(game, template, difficulty);
    this.waveEnemiesSpawned += spawned;
  }

  // 旧版生成系统(兜底)
  _spawnWaveGroupLegacy(game, difficulty, spawnRules) {
    const applicableGroups = [];
    for (const group of spawnRules.groups) {
      if (difficulty >= group.minDifficulty) {
        applicableGroups.push(group);
      }
    }
    if (applicableGroups.length === 0) return;

    const totalWeight = applicableGroups.reduce((sum, g, i) => sum + (i + 1), 0);
    let roll = Math.random() * totalWeight;
    let pickedGroup = applicableGroups[0];
    for (let i = 0; i < applicableGroups.length; i++) {
      roll -= (i + 1);
      if (roll <= 0) {
        pickedGroup = applicableGroups[i];
        break;
      }
    }

    const template = pickedGroup.templates[Math.floor(Math.random() * pickedGroup.templates.length)];
    const count = this._spawnGroup(game, template, difficulty);
    this.waveEnemiesSpawned += count;
  }

  // ---------------------------------------------------------------------------
  // 生成精英波群体
  // ---------------------------------------------------------------------------
  _spawnEliteWaveGroup(game, difficulty, spawnRules) {
    let activeEnemies = 0;
    for (let i = 0; i < game.enemies.length; i++) {
      if (game.enemies[i].active && !game.enemies[i].isBoss) activeEnemies++;
    }
    var maxOnScreen = this._getMaxEnemiesOnScreen(spawnRules);
    if (activeEnemies >= maxOnScreen) return;

    // 精英波组成
    const eliteTemplates = [
      { enemy: 'elite', count: 2, spacing: 120, pattern: 'line' },
      { enemy: 'sniperElite', count: 2, spacing: 100, pattern: 'line' },
      { enemy: 'tank', count: 1, spacing: 0, pattern: 'single' },
      { enemy: 'spawner', count: 1, spacing: 0, pattern: 'single' },
      { enemy: 'shielder', count: 3, spacing: 70, pattern: 'v' },
      { enemy: 'charger', count: 3, spacing: 80, pattern: 'random' },
      { enemy: 'teleporter', count: 2, spacing: 100, pattern: 'random' },
      { enemy: 'kamikaze', count: 3, spacing: 50, pattern: 'random' },
    ];

    // 挑选 1-2 个随机精英模板
    const numGroups = 1 + Math.floor(Math.random() * 2);
    for (let g = 0; g < numGroups; g++) {
      const template = eliteTemplates[Math.floor(Math.random() * eliteTemplates.length)];
      const count = this._spawnGroup(game, template, difficulty);
      this.waveEnemiesSpawned += count;
    }
  }

  // ---------------------------------------------------------------------------
  // 生成波次 Boss
  // ---------------------------------------------------------------------------
  _spawnWaveBoss(game, difficulty) {
    // Boss 警告系统
    this._bossWarningTimer = (this._bossWarningTimer || 0);

    // 生成前显示 2 秒警告
    if (!this._bossWarningShown) {
      this._bossWarningShown = true;
      this._bossWarningTimer = 0;

      // 播放 Boss 警告音效
      if (window.audio) window.audio.playBossWarning();

      // 显示警告消息
      if (game.addMessage) {
        game.addMessage('⚠️ BOSS 即将来袭！准备战斗！', '#ff4444');
      }

      // 屏幕闪光 effect
      if (game.addShake) game.addShake(5);
    }

    this._bossWarningTimer += 16; // ~60fps

    // 2 秒警告后生成 Boss
    if (this._bossWarningTimer < 2000) return;
    this._bossWarningShown = false;

    // 最终 Boss 波覆盖轮换
    var bossType;
    var finalMap = GAME_CONFIG.FINAL_BOSS_WAVES;
    if (finalMap && finalMap[this.waveNumber]) {
      bossType = finalMap[this.waveNumber];
    } else {
      const rotation = (GAME_CONFIG.WAVE_BOSS_ROTATION && GAME_CONFIG.WAVE_BOSS_ROTATION.length)
        ? GAME_CONFIG.WAVE_BOSS_ROTATION
        : this.waveBossTypes;
      const bossIdx = (Math.floor(this.waveNumber / 10) - 1) % rotation.length;
      bossType = rotation[bossIdx];
    }
    const template = GAME_CONFIG.ENEMIES[bossType];
    if (!template) return;

    // 按波次缩放 Boss HP: HP = base × (1 + wave × 0.06)²
    const scaledTemplate = Object.assign({}, template);
    var bossHpScale = Math.pow(1 + this.waveNumber * 0.06, 2);
    if (template.isFinalBoss) bossHpScale *= 1.35;
    // Boss难度递增：第一个Boss简单，后续逐渐变强
    if (window.game && window.game.bossHpMultiplier) bossHpScale *= window.game.bossHpMultiplier;
    scaledTemplate.hp = Math.floor(template.hp * bossHpScale);
    // 缩放 Boss 伤害: damage = base × (1 + wave × 0.04)
    const waveDmgScale = 1 + this.waveNumber * 0.04;
    scaledTemplate.damage = Math.floor(template.damage * waveDmgScale);
    scaledTemplate.bulletDamage = Math.floor((template.bulletDamage || template.damage) * waveDmgScale);
    scaledTemplate.bossName = template.name;

    const opts = {
      x: GAME_CONFIG.BALANCE.CANVAS_WIDTH / 2,
      y: -100,
    };
    const enemy = new Enemy(opts, scaledTemplate, difficulty);
    enemy.bossName = template.name;
    game.addEntity(enemy);

    if (game.addMessage) {
      if (template.isFinalBoss) {
        game.addMessage(`☄️ 最终Boss「${template.name}」降临！`, '#ff00ff');
        if (game.addShake) game.addShake(12);
      } else {
        game.addMessage(`👹 ${template.name} 出现了！`, '#ff4444');
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 生成中 Boss
  // ---------------------------------------------------------------------------
  _spawnMidBoss(game, difficulty) {
    var pool = GAME_CONFIG.MID_BOSS_WAVES || [];
    var idx = pool.indexOf(this.waveNumber);
    if (idx < 0) idx = Math.floor(Math.random() * 12);
    var midId = 'ext_mid_' + (idx % 12);
    var template = GAME_CONFIG.ENEMIES[midId];
    if (!template) return;

    var scaled = Object.assign({}, template);
    var hpScale = Math.pow(1 + this.waveNumber * 0.05, 1.8);
    if (window.game && window.game.hpMultiplier) hpScale *= window.game.hpMultiplier;
    scaled.hp = Math.floor(template.hp * hpScale);

    var enemy = new Enemy({
      x: GAME_CONFIG.BALANCE.CANVAS_WIDTH * (0.25 + Math.random() * 0.5),
      y: -60,
    }, scaled, difficulty);
    game.addEntity(enemy);

    if (game.addMessage) {
      game.addMessage(`💀 中Boss「${template.name}」出现！`, '#ff8844');
    }
    if (game.addShake) game.addShake(4);
  }

  // ---------------------------------------------------------------------------
  // 检查 Boss 生成(旧版基于分数,保持向后兼容)
  // ---------------------------------------------------------------------------
  _checkBossSpawns(game) {
    const triggers = GAME_CONFIG.WAVES.bossTriggers;
    for (let i = 0; i < triggers.length; i++) {
      if (i >= this.bossesSpawned && game.score >= triggers[i]) {
        const hasActiveBoss = game.enemies.some(e => e.active && e.isBoss);
        if (!hasActiveBoss) {
          this._spawnBoss(game);
          this.bossesSpawned = Math.max(this.bossesSpawned, i + 1);
        }
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 生成 Boss(旧版)
  // ---------------------------------------------------------------------------
  spawnBoss() { this._spawnBoss(window.game); }
  _spawnBoss(game) {
    const template = GAME_CONFIG.ENEMIES.boss;
    const opts = {
      x: GAME_CONFIG.BALANCE.CANVAS_WIDTH / 2,
      y: -80,
    };
    const enemy = new Enemy(opts, template, game.difficulty);
    game.addEntity(enemy);
  }

  // ---------------------------------------------------------------------------
  // 生成群体(返回生成数量)
  // ---------------------------------------------------------------------------
  _spawnGroup(game, template, difficulty) {
    const enemyConfig = GAME_CONFIG.ENEMIES[template.enemy];
    if (!enemyConfig) return 0;

    const count = template.count || 1;
    const spacing = template.spacing || 60;
    const pattern = template.pattern || 'line';
    const cfg = GAME_CONFIG.BALANCE;

    const positions = this._getSpawnPositions(count, spacing, pattern, cfg);

    // HP/伤害缩放由 Enemy 构造函数处理(防止双重缩放)

    for (const pos of positions) {
      // 排队入场警告: 生成前 0.5 秒红色箭头
      this._spawnWarnings.push({
        x: pos.x,
        y: pos.y,
        timer: 0,
        duration: this.WARNING_DURATION,
        config: enemyConfig,
        difficulty: difficulty,
      });
    }
    return count;
  }

  // ---------------------------------------------------------------------------
  // 获取生成位置(编队模式)
  // ---------------------------------------------------------------------------
  _getSpawnPositions(count, spacing, pattern, cfg) {
    const positions = [];
    const startY = -40;

    switch (pattern) {
      case 'line': {
        const totalWidth = (count - 1) * spacing;
        const startX = (cfg.CANVAS_WIDTH - totalWidth) / 2;
        for (let i = 0; i < count; i++) {
          positions.push({
            x: startX + i * spacing,
            y: startY - Math.random() * 40,
          });
        }
        break;
      }

      case 'v': {
        if (count === 1) {
          positions.push({ x: cfg.CANVAS_WIDTH / 2, y: startY });
        } else {
          const halfCount = Math.floor(count / 2);
          const isOdd = count % 2 === 1;
          let idx = 0;
          for (let i = halfCount; i > 0; i--) {
            positions.push({
              x: cfg.CANVAS_WIDTH / 2 - i * spacing,
              y: startY - Math.abs(halfCount - idx) * 15,
            });
            idx++;
          }
          if (isOdd) {
            positions.push({ x: cfg.CANVAS_WIDTH / 2, y: startY - 25 });
          }
          for (let i = 1; i <= halfCount; i++) {
            positions.push({
              x: cfg.CANVAS_WIDTH / 2 + i * spacing,
              y: startY - Math.abs(halfCount - idx) * 15,
            });
            idx++;
          }
        }
        break;
      }

      case 'circle': {
        const radius = Math.max(spacing, count * 8);
        for (let i = 0; i < count; i++) {
          const angle = (Math.PI * 2 / count) * i - Math.PI / 2;
          positions.push({
            x: cfg.CANVAS_WIDTH / 2 + Math.cos(angle) * radius,
            y: startY + Math.sin(angle) * radius * 0.6,
          });
        }
        break;
      }

      case 'random': {
        for (let i = 0; i < count; i++) {
          positions.push({
            x: spacing + Math.random() * (cfg.CANVAS_WIDTH - spacing * 2),
            y: startY - Math.random() * 80,
          });
        }
        break;
      }

      case 'wave': {
        const totalWidth = (count - 1) * spacing;
        const startX = (cfg.CANVAS_WIDTH - totalWidth) / 2;
        for (let i = 0; i < count; i++) {
          const waveY = Math.sin(i * 0.8) * 20;
          positions.push({
            x: startX + i * spacing,
            y: startY + waveY,
          });
        }
        break;
      }

      case 'single':
      default: {
        positions.push({
          x: cfg.CANVAS_WIDTH / 2,
          y: startY,
        });
        break;
      }
    }

    return positions;
  }

  // ---------------------------------------------------------------------------
  // 重置
  // ---------------------------------------------------------------------------
  reset() {
    this.timer = 0;
    this.bossesSpawned = 0;
    this.lastDifficulty = 0;
    this.spawnInterval = GAME_CONFIG.WAVES.spawnRules.baseInterval;
    // 重置波次系统
    this.waveNumber = 0;
    this.waveState = 'pause';
    this.wavePauseTimer = 0;
    this.waveEnemiesSpawned = 0;
    this.waveEnemiesTotal = 0;
    this.waveBossSpawned = false;
    // 重置生成警告
    this._spawnWarnings = [];
  }

  // ---------------------------------------------------------------------------
  // 处理生成警告(生成前 0.5 秒红色箭头)
  // ---------------------------------------------------------------------------
  _processWarnings(dt, game) {
    for (let i = this._spawnWarnings.length - 1; i >= 0; i--) {
      const w = this._spawnWarnings[i];
      w.timer += dt * 1000;

      if (w.timer >= w.duration) {
        // 警告过期: 生成敌人
        const opts = { x: w.x, y: w.y };
        const enemy = createEnemy(opts, w.config, w.difficulty);
        game.addEntity(enemy);
        this._spawnWarnings.splice(i, 1);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 绘制 SPAWN WARNING ARROWS (called from game draw loop)
  // ---------------------------------------------------------------------------
  draw(ctx) {
    if (!this._spawnWarnings || this._spawnWarnings.length === 0) return;

    for (const w of this._spawnWarnings) {
      this._drawWarningArrow(ctx, w.x, w.y, w.timer / w.duration);
    }
  }

  _drawWarningArrow(ctx, x, y, progress) {
    ctx.save();

    // 箭头前半段淡入,然后脉动
    const alpha = progress < 0.5
      ? progress * 2  // 0 → 1 over first half
      : 0.7 + Math.sin(progress * Math.PI * 6) * 0.3; // Pulse during second half

    ctx.globalAlpha = alpha;

    // 指向下方的红色警告箭头
    const arrowSize = 14;
    const bobOffset = Math.sin(progress * Math.PI * 4) * 3;

    // 箭头主体 (triangle pointing down)
    ctx.fillStyle = '#ff3333';
    ctx.beginPath();
    ctx.moveTo(x, y + bobOffset + arrowSize);           // Bottom point
    ctx.lineTo(x - arrowSize * 0.6, y + bobOffset - arrowSize * 0.4); // Top left
    ctx.lineTo(x + arrowSize * 0.6, y + bobOffset - arrowSize * 0.4); // Top right
    ctx.closePath();
    ctx.fill();

    // 发光效果
    ctx.shadowColor = '#ff0000';
    ctx.shadowBlur = 8;
    ctx.strokeStyle = '#ff6666';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // 箭头内的"!"感叹号
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 10px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('!', x, y + bobOffset - arrowSize * 0.05);

    ctx.restore();
  }
}


// =============================================================================
// F1: 障碍物类
// =============================================================================
var Obstacle = function(x, y, radius, hp) {
  this.x = x; this.y = y;
  this.radius = radius || (25 + Math.random() * 25);
  this.hp = hp || (80 + Math.floor(Math.random() * 120));
  this.maxHp = this.hp;
  this.active = true;
  this.category = 'obstacle';
  this.drawLayer = 3;
  this.hitRadius = this.radius;
  this._hitFlash = 0;
};
Obstacle.prototype = {
  update: function(dt) {
    if (!this.active) return;
    if (this._hitFlash > 0) this._hitFlash -= dt;
    if (this.hp <= 0) {
      this.active = false;
      if (window.ParticleSystem) ParticleSystem.explosion(this.x, this.y, 'small');
    }
  },
  draw: function(ctx) {
    if (!this.active) return;
    ctx.save();
    ctx.translate(this.x, this.y);
    var r = this.radius;
    var points = 10;
    var flash = this._hitFlash > 0;
    ctx.beginPath();
    for (var i = 0; i < points; i++) {
      var angle = (Math.PI * 2 / points) * i;
      var jitter = 0.65 + Math.random() * 0.35;
      var px = Math.cos(angle) * r * jitter;
      var py = Math.sin(angle) * r * jitter;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = flash ? '#999' : '#666666';
    ctx.fill();
    ctx.strokeStyle = flash ? '#bbb' : '#888888';
    ctx.lineWidth = 2;
    ctx.stroke();
    // 陨石坑
    ctx.fillStyle = 'rgba(80,80,80,0.5)';
    ctx.beginPath(); ctx.arc(-r * 0.2, -r * 0.15, r * 0.18, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(r * 0.25, r * 0.1, r * 0.13, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(0, r * 0.3, r * 0.1, 0, Math.PI * 2); ctx.fill();
    // 高光边缘
    ctx.strokeStyle = 'rgba(255,255,255,0.15)';
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.85, -Math.PI * 0.4, Math.PI * 0.2);
    ctx.stroke();
    // HP 条
    if (this.hp < this.maxHp) {
      var barW = r * 1.5, barH = 4;
      var barX = -barW / 2, barY = -r - 10;
      ctx.fillStyle = '#ff0000';
      ctx.fillRect(barX, barY, barW, barH);
      ctx.fillStyle = '#00ff00';
      ctx.fillRect(barX, barY, barW * (this.hp / this.maxHp), barH);
    }
    ctx.restore();
  },
  onHit: function(dmg) { this.hp -= dmg; this._hitFlash = 0.1; }
};

// =============================================================================
// F2: 伤害区域类
// =============================================================================
var DamageZone = function(x, y, radius, dps, duration, type) {
  this.x = x; this.y = y;
  this.radius = radius || 80;
  this.dps = dps || 15;
  this.duration = duration || 5;
  this.type = type || 'fire';
  this._timer = 0;
  this._damageAccum = 0;
  this.active = true;
  this.category = 'particle';
  this.drawLayer = 1;
  this.hitRadius = 0;
};
DamageZone.prototype = {
  update: function(dt) {
    if (!this.active) return;
    this._timer += dt;
    if (this._timer >= this.duration) { this.active = false; return; }
    // 半径内伤害玩家
    var game = window.game;
    if (game && game.player && game.player.active) {
      var p = game.player;
      var dx = p.x - this.x, dy = p.y - this.y;
      if (dx * dx + dy * dy < this.radius * this.radius) {
        this._damageAccum += this.dps * dt;
        if (this._damageAccum >= 1) {
          var ticks = Math.floor(this._damageAccum);
          var zoneDmg = ticks;
          this._damageAccum -= ticks;
          if (game.playerTakeDamage) game.playerTakeDamage(zoneDmg, 'normal');
          else if (p.takeDamage) p.takeDamage(zoneDmg);
        }
      }
    }
  },
  draw: function(ctx) {
    if (!this.active) return;
    var alpha = 0;
    if (this._timer < 0.5) alpha = this._timer / 0.5 * 0.25;
    else if (this._timer > this.duration - 1) alpha = Math.max(0, (this.duration - this._timer)) * 0.25;
    else alpha = 0.25;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(this.x, this.y);
    var colors = { fire: '#ff4400', poison: '#44cc22', ice: '#66ccff' };
    var clr = colors[this.type] || '#ff4400';
    ctx.fillStyle = clr;
    ctx.beginPath();
    ctx.arc(0, 0, this.radius, 0, Math.PI * 2);
    ctx.fill();
    // 脉动边框
    var pulse = 0.7 + Math.sin(this._timer * 3) * 0.3;
    ctx.strokeStyle = clr;
    ctx.lineWidth = 2 * pulse;
    ctx.beginPath();
    ctx.arc(0, 0, this.radius * pulse, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
};

// =============================================================================
// F3: 可破坏物类(箱子与水晶)
// =============================================================================
var Destructible = function(x, y, type) {
  this.x = x; this.y = y;
  this.type = type || 'crate';
  this.active = true;
  this.category = 'enemy';
  this.drawLayer = 2;
  this.size = 20;
  this._hitFlash = 0;

  if (type === 'crate') {
    this.hp = 80; this.maxHp = 80;
    this.color = '#8B6914'; this.hitRadius = 18;
  } else if (type === 'crystal') {
    this.hp = 120; this.maxHp = 120;
    this.color = '#4488ff'; this.hitRadius = 16;
  }
  // 跟踪本帧已命中的子弹(防止同帧双重命中)
  this._hitBy = {};
  this._hitFrame = 0;
};
Destructible.prototype = {
  update: function(dt) {
    if (!this.active) return;
    if (this._hitFlash > 0) this._hitFlash -= dt;
    this._hitFrame++;
    if (this.hp <= 0) { this.active = false; this._onDestroy(); }

    // 敌人子弹近距伤害(用于"玩家与敌人子弹都能破坏它")
    var game = window.game;
    if (game && game.enemyBullets) {
      var r2 = this.hitRadius * this.hitRadius;
      for (var i = 0; i < game.enemyBullets.length; i++) {
        var b = game.enemyBullets[i];
        if (!b.active || !b.damage) continue;
        var key = 'eb_' + i;
        if (this._hitBy[key] === this._hitFrame) continue;
        var dx = b.x - this.x, dy = b.y - this.y;
        if (dx * dx + dy * dy < r2) {
          this._hitBy[key] = this._hitFrame;
          this.hp -= b.damage || 5;
          this._hitFlash = 0.1;
          b.active = false;
          if (this.hp <= 0) { this.active = false; this._onDestroy(); return; }
        }
      }
    }
  },
  draw: function(ctx) {
    if (!this.active) return;
    ctx.save();
    ctx.translate(this.x, this.y);
    var s = this.size;
    var flash = this._hitFlash > 0;
    if (this.type === 'crate') {
      ctx.fillStyle = flash ? '#cc9933' : this.color;
      ctx.fillRect(-s * 0.7, -s * 0.7, s * 1.4, s * 1.4);
      ctx.strokeStyle = '#5C4010'; ctx.lineWidth = 2;
      ctx.strokeRect(-s * 0.7, -s * 0.7, s * 1.4, s * 1.4);
      ctx.beginPath(); ctx.moveTo(-s * 0.7, -s * 0.7); ctx.lineTo(s * 0.7, s * 0.7);
      ctx.moveTo(s * 0.7, -s * 0.7); ctx.lineTo(-s * 0.7, s * 0.7); ctx.stroke();
    } else {
      // 水晶菱形
      ctx.fillStyle = flash ? '#88ccff' : this.color;
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.8); ctx.lineTo(s * 0.5, 0);
      ctx.lineTo(0, s * 0.8); ctx.lineTo(-s * 0.5, 0);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#aaddff'; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      ctx.beginPath(); ctx.arc(0, -s * 0.1, s * 0.2, 0, Math.PI * 2); ctx.fill();
    }
    if (this.hp < this.maxHp) {
      var barW = s * 1.2, barH = 3;
      ctx.fillStyle = 'rgba(255,0,0,0.7)';
      ctx.fillRect(-barW / 2, -s - 8, barW, barH);
      ctx.fillStyle = 'rgba(0,255,0,0.7)';
      ctx.fillRect(-barW / 2, -s - 8, barW * (this.hp / this.maxHp), barH);
    }
    ctx.restore();
  },
  takeDamage: function(dmg) {
    this.hp -= dmg; this._hitFlash = 0.1;
    if (this.hp <= 0) { this.active = false; this._onDestroy(); }
  },
  _onDestroy: function() {
    var game = window.game;
    if (!game) return;
    if (window.ParticleSystem) ParticleSystem.explosion(this.x, this.y, 'small');
    if (this.type === 'crate') {
      // 掉落 1-3 个金币
      var count = 1 + Math.floor(Math.random() * 3);
      for (var i = 0; i < count; i++) {
        if (typeof window.createGoldCoin === 'function') {
          game.addEntity(window.createGoldCoin(
            this.x + (Math.random() - 0.5) * 20,
            this.y + (Math.random() - 0.5) * 10,
            5 + Math.floor(Math.random() * 15),
            (Math.random() - 0.5) * 100,
            -(80 + Math.random() * 120)
          ));
        }
      }
    } else if (this.type === 'crystal') {
      // 掉落 1 个物品 - 尝试物品生成辅助,兜底为金币
      if (typeof window._spawnItem === 'function') {
        var items = ['health', 'energy', 'shield'];
        window._spawnItem(this.x, this.y, items[Math.floor(Math.random() * items.length)]);
      } else if (typeof window.createGoldCoin === 'function') {
        game.addEntity(window.createGoldCoin(this.x, this.y, 20 + Math.floor(Math.random() * 30), (Math.random() - 0.5) * 80, -150));
      }
    }
  }
};

// =============================================================================
// F4: 事件管理器(每 120-240 秒随机事件)
// =============================================================================
var EventManager = {
  _timer: 0,
  _nextTrigger: 120,
  _activeEvent: null,
  _eventTimer: 0,
  _eventDuration: 0,

  eventPool: [
    {
      name: 'GoldRain', label: '💰 金币雨!', color: '#ffd700',
      description: '15秒双倍金币', duration: 15,
      effect: function() {
        var g = window.game; if (g) g._goldMultiplier = 2;
      }
    },
    {
      name: 'XpBoost', label: '✨ 经验增益!', color: '#44ff44',
      description: '20秒双倍经验', duration: 20,
      effect: function() {
        var g = window.game; if (g) g._xpMultiplier = 2;
      }
    },
    {
      name: 'EnemyFrenzy', label: '👾 敌群暴走!', color: '#ff4444',
      description: '大批敌人来袭!', duration: 12,
      effect: function() {
        var g = window.game;
        if (!g) return;
        // 持续时间内不断生成额外敌人
        g._frenzyTimer = 0;
        g._frenzyInterval = 0.5; // Every 0.5s
        g._frenzyActive = true;
      }
    },
    {
      name: 'EarlyBoss', label: '💀 首领提前现身!', color: '#ff44ff',
      description: '首领提前出现!', duration: 0,
      effect: function() {
        var g = window.game;
        if (!g || !g._waveSpawner) return;
        // 立即生成一个迷你 Boss
        var bossTemplates = ['boss_guardian', 'boss_summoner'];
        var tplId = bossTemplates[Math.floor(Math.random() * bossTemplates.length)];
        var tpl = GAME_CONFIG.ENEMIES[tplId];
        if (tpl) {
          var boss = new Enemy({ x: g.width * (0.2 + Math.random() * 0.6), y: -60 }, tpl, g.difficulty);
          g.addEntity(boss);
        }
      }
    }
  ],

  reset: function() {
    this._timer = 0;
    this._nextTrigger = 120 + Math.random() * 120;
    this._activeEvent = null;
    this._eventTimer = 0;
    this._eventDuration = 0;
  },

  update: function(dt) {
    var game = window.game;
    if (!game || game.scene !== GAME_CONFIG.SCENES.GAMEPLAY) return;

    this._timer += dt;

    // 敌群暴走生成器(活跃期间计时)
    if (game._frenzyActive) {
      game._frenzyTimer += dt;
      if (game._frenzyTimer >= game._frenzyInterval) {
        game._frenzyTimer = 0;
        var pool = GAME_CONFIG.WAVES.enemyPool;
        if (pool) {
          var avail = [];
          for (var k in pool) { if (pool.hasOwnProperty(k)) avail.push(k); }
          if (avail.length > 0) {
            var id = avail[Math.floor(Math.random() * avail.length)];
            var tpl = GAME_CONFIG.ENEMIES[id];
            if (tpl) {
              for (var s = 0; s < 3; s++) {
                game.addEntity(createEnemy(
                  { x: game.width * (0.1 + Math.random() * 0.8), y: -(30 + Math.random() * 80) },
                  tpl, game.difficulty
                ));
              }
            }
          }
        }
      }
    }

    // 活跃事件倒计时
    if (this._activeEvent) {
      this._eventTimer += dt;
      if (this._eventDuration > 0 && this._eventTimer >= this._eventDuration) {
        this._endEvent();
      } else if (this._eventDuration === 0) {
        this._endEvent(); // Instant one-shot event (e.g. EarlyBoss)
      }
      return;
    }

    // 触发新事件
    if (this._timer >= this._nextTrigger) {
      this._triggerRandomEvent();
      this._timer = 0;
      this._nextTrigger = 120 + Math.random() * 120;
    }
  },

  getActiveEvent: function() {
    return this._activeEvent;
  },

  _triggerRandomEvent: function() {
    var game = window.game;
    var pool = this.eventPool;
    var event = pool[Math.floor(Math.random() * pool.length)];

    this._activeEvent = event;
    this._eventTimer = 0;
    this._eventDuration = event.duration;

    if (game.addMessage) {
      game.addMessage(event.label + ' - ' + event.description, event.color);
    }
    if (event.effect) event.effect();
  },

  _endEvent: function() {
    var game = window.game;
    this._activeEvent = null;
    this._eventTimer = 0;
    this._eventDuration = 0;
    // 重置全局乘数
    if (game._goldMultiplier) game._goldMultiplier = 1;
    if (game._xpMultiplier) game._xpMultiplier = 1;
    if (game._frenzyActive) {
      game._frenzyActive = false;
      game._frenzyTimer = 0;
      game._frenzyInterval = 0;
    }
  }
};


// =============================================================================
// 导出到 window
// =============================================================================
if (typeof window !== 'undefined') {
  window.Enemy = Enemy;
  window.WaveSpawner = WaveSpawner;
  // F1-F4 新实体类
  window.Obstacle = Obstacle;
  window.DamageZone = DamageZone;
  window.Destructible = Destructible;
  window.EventManager = EventManager;
}
