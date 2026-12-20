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

// @config-shim —— 见 tools/add-config-shim.mjs
// GAME_CONFIG 已迁到 src/data/game-config.ts（ES 模块导出）。本模块在**求值期**
// 就要读它（顶层 IIFE），而 runtime.ts 的 window.GAME_CONFIG 注入因 ES 静态
// import 提升永远晚于本模块。这里从 window 取成模块级变量，让所有裸引用
// 指向同一个对象，与注入时机无关。
var GAME_CONFIG = (typeof window !== 'undefined' && window.GAME_CONFIG) || {};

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
// B: Boss 最小波次间隔(可调) — 距上次 Boss 阵亡不足该波次数的 Boss 不再生成
// (覆盖波次 Boss / 中 Boss / 分数触发 Boss / 提前现身事件),
// 避免"刚杀完一个 Boss 又出另外一个 Boss"。调 1 可基本关闭该限制。
// =============================================================================
const BOSS_MIN_WAVE_GAP = 3;

// B: 当前对局的活动 WaveSpawner 引用(由构造函数登记,供 Boss 阵亡时
// 回写 _lastBossWave 用;对局切换时新实例会覆盖)。
var _activeWaveSpawner = null;

// 词缀 -> 威胁语义形状。按「玩家该怎么应对」分组, 而不是按颜色:
// 看到一个形状就知道要不要优先点掉、能不能靠近、拖久了会不会回血。
// 未登记的词缀走 default 圆点分支, 配置新增词缀不会崩。
var _AFFIX_GLYPH = {
  // 进攻: 打得更疼 / 更快 → 优先清
  berserker: 'attack',
  fast: 'attack',
  // 防御: 更耐打 → 需要持续输出
  shield: 'guard',
  tank: 'guard',
  // 持续: 会回血 → 拖不得
  // heal 与 regen 同为持续回复, 但一个治友军、一个自愈, 必须能分开:
  // 治愈用「双十字+环」(群体), 再生用单十字(自身), 避免同形同色
  heal: 'healGroup',
  regen: 'sustain',
  lifesteal: 'drain',
  // 威胁: 靠近或命中会吃亏
  volatile: 'hazard',
  reflect: 'hazard',
  // 位移: 会瞬移 / 难命中
  teleport: 'move',
  ghost: 'move',
  // 分裂: 死后还会分裂
  split: 'split',
  // 增益: 强化周围敌人
  aura: 'aura',
};

function _affixGlyph(id) {
  return _AFFIX_GLYPH[id] || 'dot';
}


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
    // A3: 屏幕外停留计时(update 中 ±60 界外累计 >3s 的非 Boss 会被传回屏内)
    this._offScreenTimer = 0;

    // T27: 多方向入场 — 入场漂移(从屏幕外边缘飞向竞技场中心附近)与时长(ms)。
    // 由 WaveSpawner._spawnGroup 按 entryEdges 随机边计算并注入,入场期间
    // 替代 AI 移动(见 _executeAI 顶部)。
    this._entryDir = opts.entryDir || null;
    this._entryTimer = opts.entryTimer || 0;

    // D2: 敌人等级系统 - 随玩家等级 ± 随机波动缩放
    var _skillManager = window.skillManager || (window.game ? window.game.skillManager : null);
    this.enemyLevel = Math.max(1, Math.floor((_skillManager ? _skillManager.level : 1) + Math.random() * 6 - 3));

    /*
     * 战力补偿：玩家 build 越强，同一波敌人等级越高。
     *
     * 只按 skillManager.level 算等级的问题：技能的"层数/武器等级"完全不参与，
     * 而战力差额主要在武器等级上（8 槽 Lv8 的 build 输出是同等级平庸 build
     * 的数倍）。所以按战力额外补一段等级：
     *   powerBonus = floor(power / 12)，满配（power ≈ 66）约 +5 级
     * 每级在下面贡献 8% HP / 5% 伤害，5 级 ≈ +40% HP —— 与战力差距同量级，
     * 但不至于让前期（power < 12）的白板局变难（bonus=0）。
     */
    var _power = (window.game && typeof window.game.playerPower === 'number')
      ? window.game.playerPower : 0;
    if (_power > 0) {
      this.enemyLevel += Math.floor(_power / 12);
    }

    // 属性(按难度缩放): HP = base × (1 + diff × 0.06)²
    // hpScale 封顶：endless 模式下 difficulty 可无限增长，封顶防止 HP → Infinity。
    // 上界按 MAX_DIFFICULTY 计算（diff ≤ 100 时该封顶不生效，不改 1-30 波难度）。
    var _maxDiff = cfg.MAX_DIFFICULTY || 100;
    var _maxHpScale = Math.pow(1 + _maxDiff * 0.06, 2);
    var hpScale = Math.min(Math.pow(1 + diff * 0.06, 2), _maxHpScale);
    // 难度曲线：前期HP×0.8，后期HP逐渐增加
    if (window.game && window.game.hpMultiplier) hpScale *= window.game.hpMultiplier;
    // Arena（局内多场景交互）：场景化的敌人强度倍率，见 src/data/arena.ts。
    // 取值失败时保持 1，不影响既有难度曲线。
    var _arenaFx = null;
    try { if (window.arena) _arenaFx = window.arena.effects(); } catch (e) { _arenaFx = null; }
    if (_arenaFx && _arenaFx.enemyHpMultiplier && _arenaFx.enemyHpMultiplier !== 1) {
      hpScale *= _arenaFx.enemyHpMultiplier;
    }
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
      /*
       * 弹伤必须跟难度一起涨。
       *
       * 旧实现直接用模板值（`template.bulletDamage || cfg.ENEMY_BULLET_DAMAGE`），
       * 完全绕过了难度缩放 —— 于是一局打到 20 分钟，玩家 HP 靠 build 翻了
       * 好几倍，敌弹伤害还是 8 点，弹幕打在身上像挠痒（用户报的"怪素质太低"）。
       * 主体伤害 this.damage 是有缩放的，唯独弹伤漏了，这一处补上：
       *   弹伤 = 模板弹伤 × (1 + diff×0.04) × (1 + (等级-1)×0.05)
       * 与 this.damage 的公式保持一致，不再出现"近战伤害涨了、弹幕伤害没涨"。
       */
      damage: Math.floor(
        (template.bulletDamage || cfg.ENEMY_BULLET_DAMAGE) *
        (1 + diff * 0.04) *
        (1 + (this.enemyLevel - 1) * 0.05)
      ),
      color: template.bulletColor || template.color,
      count: template.bulletCount || 1,
      spreadAngle: template.spreadAngle || 0,
    };

    // 实体系统
    this.active = true;
    this.category = 'enemy';
    // 绘制层由 LayerTable 派生（src/sim/layer-table.ts），不再写死字面量。
    // 未注入时回落 3（与历史值一致），保证独立加载/单测场景可用。
    this.drawLayer = window.__layerBinding
      ? window.__layerBinding.layerFor(this, 'Enemy')
      : 3;
    // 清除复用敌人残留的引力井(faction-effects 挂载/core.js 每帧拉拽),防止复生后仍被拉向陈旧位置
    delete this._gravityWell;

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
    // 新词缀(配置驱动)标志必须在 setup 中清除,防止对象池复用泄漏词缀状态
    this._affixSplit = false;
    this._lifestealRate = 0;
    this._teleportInterval = 0;
    this._teleportTimer = 0;
    this._reflectPercent = 0;
    this._lastReflectAt = 0;
    this._healInterval = 0;
    this._healTimer = 0;
    this._healRange = 0;
    this._healAmount = 0;
    this._auraRange = 0;
    this._auraDamageMult = 0;
    this._auraFireMult = 0;
    this._auraTimer = 0;

    // v3.4 敌机进化等级 + 主动技能 + Boss 强力技能状态（对象池复用必须全清零）
    var _evoWave = (window.game && window.game._waveSpawner && window.game._waveSpawner.waveNumber) || 1;
    var _evo = (window.CombatScaling && typeof window.CombatScaling.computeEnemyEvolution === 'function')
      ? window.CombatScaling.computeEnemyEvolution(_evoWave)
      : { rank: 1, label: 'Lv.1', hpBonus: 1, dmgBonus: 1, skillUnlock: false, skillCooldownMs: 9000, badgeColor: '#cccccc' };
    this.evoRank = this.isBoss ? Math.max(3, _evo.rank) : _evo.rank;
    this.evoBadgeColor = _evo.badgeColor || '#cccccc';
    if (!this.isBoss && !this._isMeteor && this.evoRank >= 2) {
      this.maxHp = Math.floor(this.maxHp * _evo.hpBonus);
      this.hp = this.maxHp;
      this.damage = Math.floor(this.damage * _evo.dmgBonus);
      if (this.bulletConfig && this.bulletConfig.damage) {
        this.bulletConfig.damage = Math.floor(this.bulletConfig.damage * _evo.dmgBonus);
      }
    }
    var _skillPool = ['shieldPulse', 'aimedBurst', 'tacticalBlink', 'allyHeal'];
    this._enemySkillType = template.enemySkill || ((this.evoRank >= 2 && !this.isBoss && !this._isMeteor) ? _skillPool[(Math.floor(Math.abs((this.x || 0) + _evoWave)) % _skillPool.length)] : null);
    this._enemySkillCooldown = _evo.skillCooldownMs || 7500;
    this._enemySkillTimer = 1800 + Math.random() * 2400;
    this._enemyTelegraphTimer = 0;
    this._bossSkillSet = template.bossSkillSet || ['crossLaser', 'novaRing', 'gravityPull', 'homingSalvo'];
    this._bossSpecialTimer = 3200;
    this._bossSkillIdx = 0;
    this._bossLaserTelegraph = 0;
    this._bossLaserAngle = 0;
    this._bossGravityTimer = 0;
  }

  // ---------------------------------------------------------------------------
  // 精英词缀系统(配置驱动)
  // 概率/词缀池由 GAME_CONFIG.ELITE_AFFIX_CONFIG 配置:
  // - 精英波(每 5 波,非 Boss 波)与普通波(≥ waveStart)都按 baseChance 触发
  // - eliteOnly=true 时普通波不触发
  // ---------------------------------------------------------------------------
  _applyAffixes(template) {
    const game = window.game;
    if (!game) return;

    const waveSpawner = game._waveSpawner;
    if (!waveSpawner) return;

    // 词缀系统由配置驱动
    const affixCfg = GAME_CONFIG.ELITE_AFFIX_CONFIG;
    if (!affixCfg || !affixCfg.enabled) return;

    const waveNumber = waveSpawner.waveNumber || 0;
    const isEliteWave = waveNumber % 5 === 0 && waveNumber % 10 !== 0;

    // 仅精英波模式:普通波不触发
    if (affixCfg.eliteOnly && !isEliteWave) return;
    // 普通波在 waveStart 之前不触发
    if (!isEliteWave && waveNumber < (affixCfg.waveStart || 10)) return;

    // 统一按 baseChance 概率触发(不硬编码精英波 30%)
    if (Math.random() > (affixCfg.baseChance || 0.3)) return;

    // 从配置的词缀池按权重抽取, 最多 maxAffixes 个
    const pool = (affixCfg.pool && affixCfg.pool.length) ? affixCfg.pool : this._getDefaultAffixPool();
    const maxAffixes = Math.max(1, affixCfg.maxAffixes || 2);
    const want = Math.min(maxAffixes, pool.length);
    const pickedIds = [];
    for (let n = 0; n < want; n++) {
      // 加权无放回抽取: 配置里的 weight 决定稀有度, 此前被等概率打乱忽略
      let totalWeight = 0;
      for (let i = 0; i < pool.length; i++) {
        const cand = pool[i];
        if (!cand || pickedIds.indexOf(cand.id) >= 0) continue;
        totalWeight += (cand.weight && cand.weight > 0) ? cand.weight : 1;
      }
      if (totalWeight <= 0) break;
      let roll = Math.random() * totalWeight;
      let chosen = null;
      for (let i = 0; i < pool.length; i++) {
        const cand = pool[i];
        if (!cand || pickedIds.indexOf(cand.id) >= 0) continue;
        roll -= (cand.weight && cand.weight > 0) ? cand.weight : 1;
        if (roll <= 0) { chosen = cand; break; }
      }
      if (!chosen) break;
      pickedIds.push(chosen.id);
      const affix = this._buildAffix(chosen);
      if (affix && !this.affixes.find(a => a.id === affix.id)) {
        this.affixes.push(affix);
        affix.effect();
      }
    }
  }

  // 词缀池缺失时兜底(与配置默认一致,保证旧存档/无配置环境可用)
  _getDefaultAffixPool() {
    return [
      { id: 'berserker', name: '狂暴', color: '#ff4444' },
      { id: 'split', name: '分裂', color: '#44ff44' },
      { id: 'shield', name: '护盾', color: '#4488ff' },
      { id: 'lifesteal', name: '吸血', color: '#cc0000' },
      { id: 'teleport', name: '传送', color: '#aa44ff' },
      { id: 'reflect', name: '反射', color: '#aaccff' },
      { id: 'heal', name: '治愈', color: '#44ff88' },
      { id: 'aura', name: '光环', color: '#ff66ff' },
    ];
  }

  // 根据配置项构建词缀(id/name/color/effect),effect 在更新循环中消费对应状态字段
  _buildAffix(entry) {
    const id = entry.id;
    const name = entry.name;
    const color = entry.color;
    const self = this;
    switch (id) {
      case 'berserker': return { id, name, color, effect: () => {
        self.fireRate *= 0.5; // Attack twice as fast
        self.bulletConfig.speed *= 1.3;
      }};
      case 'split': return { id, name, color, effect: () => {
        self.splitCount = 2;
        self.splitType = 'small';
        self._affixSplit = true; // 死亡时按词缀分裂(_onDeath 通用分支)
      }};
      case 'shield': return { id, name, color, effect: () => {
        self.shieldHp = self.maxHp * 0.3;
        self.shieldMaxHp = self.shieldHp;
      }};
      case 'lifesteal': return { id, name, color, effect: () => {
        self._lifestealRate = 0.02; // 每次开火回复 2% 最大生命
      }};
      case 'teleport': return { id, name, color, effect: () => {
        self._teleportInterval = 5000; // 每 5 秒随机瞬移一次
        self._teleportTimer = Math.random() * 2000;
      }};
      case 'reflect': return { id, name, color, effect: () => {
        self._reflectPercent = 0.15; // 反弹 15% 受到的伤害
      }};
      case 'heal': return { id, name, color, effect: () => {
        self._healInterval = 2000; // 每 2 秒治疗附近友军
        self._healRange = 150;
        self._healAmount = Math.max(1, Math.floor(self.maxHp * 0.02));
        self._healTimer = Math.random() * 1000;
      }};
      case 'aura': return { id, name, color, effect: () => {
        self._auraRange = 220; // 范围内友军伤害/射速增益
        self._auraDamageMult = 1.35;
        self._auraFireMult = 0.65;
        self._auraTimer = Math.random() * 500;
      }};
      case 'regen': return { id, name, color, effect: () => {
        self._regenRate = self.maxHp * 0.02; // 2% HP per second
      }};
      case 'fast': return { id, name, color, effect: () => {
        self.speed *= 1.5;
        self.baseSpeed = self.speed;
      }};
      case 'tank': return { id, name, color, effect: () => {
        self.maxHp *= 2;
        self.hp = self.maxHp;
        self.size *= 1.2;
      }};
      case 'volatile': return { id, name, color, effect: () => {
        self._volatile = true;
        self._volatileRadius = 100;
        self._volatileDamage = 30;
      }};
      case 'ghost': return { id, name, color, effect: () => {
        self._ghost = true;
        self.hitRadius *= 0.5; // Harder to hit
      }};
      default: return null;
    }
  }

  // ---------------------------------------------------------------------------
  // 更新
  // ---------------------------------------------------------------------------
  update(dt) {
    if (!this.active) return;

    const game = window.game;
    const cfg = GAME_CONFIG.BALANCE;

    if (this.flashTimer > 0) this.flashTimer -= dt * 1000;
    // Boss 阶段色调计时器(阶段切换后的视觉发光)
    if (this._phaseTintTimer > 0) {
      this._phaseTintTimer -= dt * 1000;
      this._phaseTintIntensity = Math.max(0, this._phaseTintTimer / 1500);
      if (this._phaseTintTimer <= 0) this._phaseTintTimer = 0;
    }

    // --- 状态效果(v3.3 真正冻结与硬控：彻底定身 + 停火 + 解冻碎冰特效) ---
    var _wasFrozen = this.frozenTimer > 0;
    if (this.frozenTimer > 0) {
      this.frozenTimer -= dt * 1000;
      if (this.frozenTimer <= 0) {
        this.frozenTimer = 0;
        this.speed = this.baseSpeed;
        if (_wasFrozen && window.ParticleSystem) {
          window.ParticleSystem.spawn(this.x, this.y, {
            count: 6, speed: 70, life: 360, colors: ['#aaeeff', '#66ddff', '#ffffff'], size: 2.5, isSquare: true, gravity: 40
          });
        }
      }
    }
    // 睡眠状态计时器
    if (this._sleepTimer > 0) {
      this._sleepTimer -= dt * 1000;
      if (this._sleepTimer <= 0) {
        this._sleepTimer = 0;
        this._sleeping = false;
      }
    }
    // 判定是否处于硬控(冰冻 / 冻毒 / 麻痹 / 睡眠)
    var _isHardFrozen = (this.frozenTimer > 0) || (this._venomFreezeTimer > 0) || (this._paralyzeTimer > 0) || (this._sleepTimer > 0);
    if (_isHardFrozen) {
      this._freezeAnimTime = (this._freezeAnimTime || 0) + dt;
      if (this.isBoss) {
        // Boss 受极寒侵蚀：大幅迟缓(移动20%/弹幕45%)，但不锁死阶段机制
        this.speed = this.baseSpeed * 0.2;
        this.moveTimer += dt * 250;
      } else {
        // 非 Boss 敌人完全冻结：停止位移、停止振荡计时、停止开火与词缀瞬移
        this.speed = 0;
      }
    } else if (this.slowTimer > 0) {
      this.speed = this.baseSpeed * (1 - (this.slowAmount || 0.4));
      this.moveTimer += dt * 1000 * Math.max(0.25, 1 - (this.slowAmount || 0.4));
      this.slowTimer -= dt * 1000;
      if (this.slowTimer <= 0) {
        this.slowTimer = 0;
        this.speed = this.baseSpeed;
      }
    } else {
      this.moveTimer += dt * 1000;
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
      // 冻结剧毒(元素反应): 被禁锢期间毒伤加深 50%
      var _venomMult = (this._venomFreezeTimer > 0) ? 1.5 : 1;
      var poisonDmg = this.poisonDamage * dt * _venomMult;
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
    // v4.0 同步衰减 _shockedTimer 与 _armorShredTimer（消除旧版双计时器残留）
    if (this._shockedTimer > 0) {
      this._shockedTimer = Math.max(0, this._shockedTimer - dt * 1000);
    }
    if (this._armorShredTimer > 0) {
      this._armorShredTimer = Math.max(0, this._armorShredTimer - dt * 1000);
      if (this._armorShredTimer <= 0) this._armorShredAmount = 0;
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
      // 暗火减疗(元素反应): _healCutAmount 为 0 时完全压制再生
      var _regenMult = (this._healCutTimer > 0) ? (this._healCutAmount || 0) : 1;
      this.hp = Math.min(this.maxHp, this.hp + this._regenRate * _regenMult * dt);
    }

    // 非 Boss 硬控期间：跳过词缀瞬移、治疗、AI 移动与开火（真正定身停火）
    var _skipActionFrozen = _isHardFrozen && !this.isBoss;

    // --- 配置词缀运行逻辑 ---
    // 传送词缀: 周期性随机瞬移(硬控期间禁止瞬移)
    if (!_skipActionFrozen && this._teleportInterval && this._teleportInterval > 0) {
      this._teleportTimer = (this._teleportTimer || 0) + dt * 1000;
      if (this._teleportTimer >= this._teleportInterval) {
        this._teleportTimer = 0;
        const prevX = this.x, prevY = this.y;
        this.x = 40 + Math.random() * (cfg.CANVAS_WIDTH - 80);
        this.y = 30 + Math.random() * (cfg.CANVAS_HEIGHT * 0.4);
        if (window.spawnParticles) {
          window.spawnParticles(prevX, prevY, 'spark');
          window.spawnParticles(this.x, this.y, 'spark');
        }
      }
    }

    // 治愈词缀: 周期性治疗附近友军(硬控期间暂停)
    if (!_skipActionFrozen && this._healInterval && this._healInterval > 0) {
      this._healTimer = (this._healTimer || 0) + dt * 1000;
      if (this._healTimer >= this._healInterval) {
        this._healTimer = 0;
        if (game.enemies) {
          for (let i = 0; i < game.enemies.length; i++) {
            const ally = game.enemies[i];
            if (!ally.active || ally === this || ally.isBoss || ally.hp >= ally.maxHp) continue;
            const adx = ally.x - this.x;
            const ady = ally.y - this.y;
            const aDist = Math.sqrt(adx * adx + ady * ady);
            if (aDist < this._healRange) {
              ally.hp = Math.min(ally.maxHp, ally.hp + this._healAmount);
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

    // 光环词缀: 为范围内友军施加伤害/射速增益,脱离范围恢复(复用 auraBearer 机制)
    if (this._auraRange && this._auraRange > 0) {
      this._auraTimer = (this._auraTimer || 0) + dt * 1000;
      if (this._auraTimer >= 500) {
        this._auraTimer = 0;
        if (game.enemies) {
          for (let i = 0; i < game.enemies.length; i++) {
            const ally = game.enemies[i];
            if (!ally.active || ally === this || ally.isBoss) continue;
            const ad = Math.sqrt(Math.pow(ally.x - this.x, 2) + Math.pow(ally.y - this.y, 2));
            const inRange = ad < this._auraRange;
            if (inRange && !ally._auraBuff) {
              ally._auraBuff = { owner: this, dmgMult: this._auraDamageMult, fireMult: this._auraFireMult };
              ally.damage = Math.floor(ally.damage * this._auraDamageMult);
              if (ally.bulletDamage) ally.bulletDamage = Math.floor(ally.bulletDamage * this._auraDamageMult);
              if (ally.fireRate > 0) ally.fireRate = Math.max(160, Math.floor(ally.fireRate * this._auraFireMult));
            } else if (!inRange && ally._auraBuff && ally._auraBuff.owner === this) {
              ally.damage = Math.floor(ally.damage / this._auraDamageMult);
              if (ally.bulletDamage) ally.bulletDamage = Math.floor(ally.bulletDamage / this._auraDamageMult);
              if (ally.fireRate > 0) ally.fireRate = Math.floor(ally.fireRate / this._auraFireMult);
              ally._auraBuff = null;
            }
          }
        }
        // 光环视觉
        if (window.ParticleSystem) {
          window.ParticleSystem.spawn(this.x + (Math.random() - 0.5) * 50, this.y + (Math.random() - 0.5) * 50, {
            count: 2, speed: 20, life: 400, colors: ['#ff66ff', '#ff88ff'], size: 2, gravity: 0
          });
        }
      }
    }

    // v3.4 敌机进化主动技能 & Boss 强力演出技能（非硬控期间触发）
    if (!_skipActionFrozen && this._isInVisibleArea()) {
      if (this.isBoss && !this.isMidBoss) {
        this._updateBossSpecialSkills(dt, game);
      } else if (this._enemySkillType && this.evoRank >= 2) {
        this._updateEnemyActiveSkill(dt, game);
      }
    }

    // 狂战士/狂暴狼：HP低于阈值时进入狂暴状态
    const berserkEligible = this.type === 'berserker' || this.ai === 'berserkWolf';
    if (berserkEligible && !this.isBerserk && this.hp / this.maxHp < this.berserkThreshold) {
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

    // --- AI 行为(非 Boss 硬控期间完全静止，Boss 冰冻时降速) ---
    if (!_skipActionFrozen) {
      this._executeAI(_isHardFrozen ? dt * 0.25 : dt, game);
    }

    // --- 屏幕外超时回收(兜底) ---
    // 普通敌人若在屏幕外停留超过 3 秒(如振荡 AI 以屏外出生点为圆心回弹,
    // A1 主修复未覆盖的边角情况),传送到最近的屏幕内边缘并同步振荡中心。
    // ±60 宽容带覆盖侧边入场点(x∈[-60,-25])与入场漂移路径,不误伤正常入场;
    // 入场最长 2500ms < 3000ms,也不会在入场途中误传送。
    if (!this.isBoss) {
      const inBounds = this.x >= -60 && this.x <= cfg.CANVAS_WIDTH + 60 &&
                       this.y >= -60 && this.y <= cfg.CANVAS_HEIGHT + 60;
      if (inBounds) {
        this._offScreenTimer = 0;
      } else {
        this._offScreenTimer = (this._offScreenTimer || 0) + dt * 1000;
        if (this._offScreenTimer > 3000) {
          this._offScreenTimer = 0;
          this.x = Math.max(40, Math.min(cfg.CANVAS_WIDTH - 40, this.x));
          this.y = Math.max(40, Math.min(cfg.CANVAS_HEIGHT - 40, this.y));
          this.startX = this.x;   // 同步振荡中心
          this._entryDir = null;  // 清残留入场状态
          this._entryTimer = 0;
        }
      }
    }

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

    // --- 开火(非 Boss 硬控期间完全停火，Boss 冰冻时射速降至 45%) ---
    if (!_skipActionFrozen) {
      this.fireTimer += dt * 1000 * (_isHardFrozen ? 0.45 : 1);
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

    // --- 特殊攻击调度(BOSS,阶段配置 specialAttack) ---
    if (this.isBoss && this._specialAttackName) {
      this._runSpecialAttack(game, _isHardFrozen ? dt * 0.4 : dt);
    }

    // --- BOSS 危险区域/裂隙/黑洞 tick(不生成实体,避免干扰碰撞与波次系统) ---
    if (this.isBoss && this._hazards && this._hazards.length > 0) {
      this._updateHazards(game, dt);
    }

    // --- 隐身(潜行)状态计时与恢复 ---
    if (this.isStealthed) {
      this._stealthTimer -= dt * 1000;
      if (this._stealthTimer <= 0) {
        this.isStealthed = false;
      }
    } else if (this.alpha < 1) {
      this.alpha = Math.min(1, this.alpha + dt * 4);
    }
  }

  // ---------------------------------------------------------------------------
  // AI 行为
  // ---------------------------------------------------------------------------
  _executeAI(dt, game) {
    const player = game.player;
    const cfg = GAME_CONFIG.BALANCE;

    // --- T27: 多方向入场漂移 — 从屏幕外边缘飞入竞技场(入场期间替代 AI 移动)。
    // 方向向量指向竞技场中心附近; 时长结束后交还 AI 正常行为。 ---
    if (this._entryDir && this._entryTimer > 0) {
      const entrySpeed = Math.max(this.speed || 100, 180) * 1.4;
      this.x += this._entryDir.x * entrySpeed * dt;
      this.y += this._entryDir.y * entrySpeed * dt;
      this._entryTimer -= dt * 1000;
      if (this._entryTimer <= 0) {
        // A1: 入场结束时把振荡中心同步到入场终点。防止 cross/weaver/sineWave/zigzag
        // 等振荡 AI 仍以屏幕外出生点为圆心回弹(导致"怪停在屏幕外打不到")。
        this.startX = this.x;
        this._entryDir = null;
      }
      return;
    }

    // --- AI 行为覆盖(策略行为) ---
    if (this.aiBehavior && player && player.active) {
      this._applyAIBehavior(dt, game, player, cfg);
    }

    // --- 特殊攻击移动覆盖: 冲锋(charge) ---
    if (this._charging && this._charging > 0) {
      this._charging -= dt * 1000;
      this.x += this._chargeVx * dt;
      this.y += this._chargeVy * dt;
      // 冲锋至边界或越过玩家后停止
      if (this.x < 10 || this.x > cfg.CANVAS_WIDTH - 10 ||
          this.y < 10 || this.y > cfg.CANVAS_HEIGHT * 0.5) {
        this._charging = 0;
      }
      return;
    }

    // --- 特殊攻击移动覆盖: 俯冲(diveBomb) ---
    if (this._diving) {
      if (this._divePreTimer > 0) {
        this._divePreTimer -= dt * 1000;
        this.y -= this.speed * 2 * dt;
      } else if (this._diveTarget) {
        const ddx = this._diveTarget.x - this.x;
        const ddy = this._diveTarget.y - this.y;
        const ddist = Math.sqrt(ddx * ddx + ddy * ddy);
        if (ddist > 20) {
          const diveSpeed = this.speed * 4;
          this.x += (ddx / ddist) * diveSpeed * dt;
          this.y += (ddy / ddist) * diveSpeed * dt;
          // 俯冲时抛洒弹幕
          this._diveDropTimer = (this._diveDropTimer || 0) + dt * 1000;
          if (this._diveDropTimer >= 120 && window.BulletPatterns) {
            this._diveDropTimer = 0;
            window.BulletPatterns.downSpread(
              this.x, this.y + this.size, 3, this.bulletConfig.speed,
              this.bulletConfig.damage, '#ff8800', 35,
              { sourceCategory: 'boss' }
            );
          }
        } else {
          this._diving = false;
        }
      } else {
        this._diving = false;
      }
      return;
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

      // ---- 主题新敌人 AI (W4-39) ----
      case 'soulVampire':
        // 噬魂蝠：追踪玩家，周期性吸血攻击（命中回复自身）
        {
          if (player && player.active) {
            const dx = player.x - this.x;
            const dy = player.y - this.y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
            this.x += (dx / dist) * this.speed * 0.8 * dt;
            this.y += (dy / dist) * this.speed * 0.8 * dt;
          } else {
            this.y += this.speed * dt;
          }
          this._vampireTimer = (this._vampireTimer || 0) + dt * 1000;
          if (this._vampireTimer >= (this.vampireInterval || 2800) && this._isInVisibleArea()) {
            this._vampireTimer = 0;
            if (player && player.active) {
              const pd = Math.sqrt(Math.pow(player.x - this.x, 2) + Math.pow(player.y - this.y, 2));
              if (pd < 340) {
                const dmg = Math.max(1, this.bulletConfig.damage || this.damage);
                if (game.playerTakeDamage) game.playerTakeDamage(dmg, 'normal');
                else if (player.takeDamage) player.takeDamage(dmg);
                // 吸血：伤害的 50% 转化为自身生命
                if (this.hp < this.maxHp) {
                  this.hp = Math.min(this.maxHp, this.hp + Math.ceil(dmg * 0.5));
                }
                if (window.ParticleSystem) {
                  window.ParticleSystem.spawn(player.x, player.y, {
                    count: 5, speed: 40, life: 400, colors: ['#cc2244', '#ff4466'], size: 2
                  });
                  window.ParticleSystem.spawn(this.x, this.y, {
                    count: 4, speed: 25, life: 500, colors: ['#ff4466', '#ff6688'], size: 2, gravity: -20
                  });
                }
              }
            }
          }
        }
        break;

      case 'auraBearer':
        // 光环使者：为范围内友军施加伤害/射速增益，脱离范围恢复
        {
          this.y += this.speed * dt;
          this.x = this.startX + Math.sin(this.moveTimer * 0.002) * 120;
          this._auraTimer = (this._auraTimer || 0) + dt * 1000;
          if (this._auraTimer >= 500) {
            this._auraTimer = 0;
            const auraRange = this.auraRange || 220;
            const dmgMult = this.auraDamageMult || 1.35;
            const fireMult = this.auraFireRateMult || 0.65;
            if (game.enemies) {
              for (let i = 0; i < game.enemies.length; i++) {
                const ally = game.enemies[i];
                if (!ally.active || ally === this || ally.isBoss) continue;
                const ad = Math.sqrt(Math.pow(ally.x - this.x, 2) + Math.pow(ally.y - this.y, 2));
                const inRange = ad < auraRange;
                if (inRange && !ally._auraBuff) {
                  ally._auraBuff = { owner: this, dmgMult: dmgMult, fireMult: fireMult };
                  ally.damage = Math.floor(ally.damage * dmgMult);
                  if (ally.bulletDamage) ally.bulletDamage = Math.floor(ally.bulletDamage * dmgMult);
                  if (ally.fireRate > 0) ally.fireRate = Math.max(160, Math.floor(ally.fireRate * fireMult));
                } else if (!inRange && ally._auraBuff && ally._auraBuff.owner === this) {
                  ally.damage = Math.floor(ally.damage / dmgMult);
                  if (ally.bulletDamage) ally.bulletDamage = Math.floor(ally.bulletDamage / dmgMult);
                  if (ally.fireRate > 0) ally.fireRate = Math.floor(ally.fireRate / fireMult);
                  ally._auraBuff = null;
                }
              }
            }
            // 光环视觉
            if (window.ParticleSystem) {
              window.ParticleSystem.spawn(this.x + (Math.random() - 0.5) * 50, this.y + (Math.random() - 0.5) * 50, {
                count: 2, speed: 20, life: 400, colors: ['#ff66ff', '#ff88ff'], size: 2, gravity: 0
              });
            }
          }
        }
        break;

      case 'berserkWolf':
        // 狂暴狼：追踪玩家，低血狂暴在 update() 中统一处理
        if (player && player.active) {
          const dx = player.x - this.x;
          this.x += dx * 0.03 * (this.isBerserk ? 1.8 : 1);
          this.y += this.speed * dt;
        } else {
          this.y += this.speed * dt;
        }
        break;

      case 'teleportDemon':
        // 传送魔：周期闪现，传送后释放 3 发追踪弹
        this.teleportTimer += dt * 1000;
        if (this.teleportTimer >= (this.teleportInterval || 3000)) {
          this.teleportTimer = 0;
          const prevX = this.x, prevY = this.y;
          this.x = 40 + Math.random() * (cfg.CANVAS_WIDTH - 80);
          this.y = 30 + Math.random() * (cfg.CANVAS_HEIGHT * 0.4);
          if (window.spawnParticles) {
            window.spawnParticles(prevX, prevY, 'spark');
            window.spawnParticles(this.x, this.y, 'spark');
          }
          if (window.BulletPatterns && player && player.active) {
            const BP = window.BulletPatterns;
            const ang = Math.atan2(player.y - this.y, player.x - this.x);
            for (let ti = -1; ti <= 1; ti++) {
              BP._create({
                x: this.x, y: this.y + this.size,
                vx: Math.cos(ang + ti * 0.16) * this.bulletConfig.speed,
                vy: Math.sin(ang + ti * 0.16) * this.bulletConfig.speed,
                speed: this.bulletConfig.speed,
                damage: this.bulletConfig.damage,
                color: '#aa44ff', trailColor: '#8844cc',
                category: 'enemyBullet', size: 5, hitRadius: 4, lifetime: 4, drawLayer: 2,
                homingTarget: player, homingStrength: 0.05,
                sourceCategory: 'normal',
              });
            }
          }
        }
        break;

      // ---- 扩展 BOSS AI (7) ----
      case 'boss_tank':
        // 钢铁巨兽：正弦移动 + 旋转护盾 + 收缩扩张环
        {
          const targetY = 80;
          if (this.y < targetY) {
            this.y += this.speed * dt;
          } else {
            this.y = targetY;
            this.x = cfg.CANVAS_WIDTH / 2 + Math.sin(this.moveTimer * 0.0012) * 130;
            // 旋转护盾
            const spd = 0.0015 + this.bossPhase * 0.0008;
            for (const shield of this.activeShields) {
              shield.angle = (shield.angle + spd * dt * 1000) % (Math.PI * 2);
            }
            // 阶段破坏：移除护盾
            if (this.shieldCount > 0) {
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
          // 弹幕模式: 收缩扩张环
          this._tankBulletTimer = (this._tankBulletTimer || 0) + dt * 1000;
          if (this._tankBulletTimer >= 2600 && window.BulletPatterns) {
            this._tankBulletTimer = 0;
            const inward = ((this._tankRingPhase || 0) % 2) === 0;
            window.BulletPatterns.pulsingRing(this.x, this.y + this.size, 14, this.bulletConfig.speed * 0.9,
              this.bulletConfig.damage, '#9999cc',
              { sourceCategory: 'boss', direction: inward ? 'in' : 'out' });
            this._tankRingPhase = (this._tankRingPhase || 0) + 1;
          }
        }
        break;

      case 'boss_void':
        // 虚空领主：大范围游走 + 周期闪现 + 双螺旋
        {
          const targetY = 100;
          if (this.y < targetY) {
            this.y += this.speed * dt;
          } else {
            this.x = cfg.CANVAS_WIDTH / 2 + Math.sin(this.moveTimer * 0.0015) * 200;
            this.y = targetY + Math.sin(this.moveTimer * 0.001 + 2) * 60;
            this._voidFlash = (this._voidFlash || 0) + dt * 1000;
            if (this._voidFlash >= 6000) {
              this._voidFlash = 0;
              const prevX = this.x, prevY = this.y;
              this.x = 60 + Math.random() * (cfg.CANVAS_WIDTH - 120);
              this.y = 60 + Math.random() * 120;
              if (window.ParticleSystem) {
                window.ParticleSystem.spawn(prevX, prevY, { count: 8, speed: 40, life: 300, colors: ['#4422aa', '#6633cc'], size: 3 });
                window.ParticleSystem.spawn(this.x, this.y, { count: 8, speed: 40, life: 300, colors: ['#4422aa', '#6633cc'], size: 3 });
              }
            }
          }
          // 弹幕模式: 螺旋环(双螺旋)
          this._voidBulletTimer = (this._voidBulletTimer || 0) + dt * 1000;
          if (this._voidBulletTimer >= 2200 && window.BulletPatterns) {
            this._voidBulletTimer = 0;
            window.BulletPatterns.doubleSpiral(this.x, this.y + this.size, 10, this.bulletConfig.speed * 0.8,
              this.bulletConfig.damage, '#8844cc',
              { sourceCategory: 'boss', phaseAngle: this._voidSpiralPhase || 0 });
            this._voidSpiralPhase = ((this._voidSpiralPhase || 0) + 0.4) % (Math.PI * 2);
          }
        }
        break;

      case 'boss_steelColossus':
        // 钢铁巨像：缓慢摆动 + 激光网格预警
        {
          const targetY = 90;
          if (this.y < targetY) {
            this.y += this.speed * dt;
          } else {
            this.y = targetY;
            this.x = cfg.CANVAS_WIDTH / 2 + Math.sin(this.moveTimer * 0.0008) * 160;
          }
          this._steelBulletTimer = (this._steelBulletTimer || 0) + dt * 1000;
          if (this._steelBulletTimer >= 3000 && window.BulletPatterns) {
            this._steelBulletTimer = 0;
            window.BulletPatterns.laserGrid(this.x, this.y, 5, 140, 320,
              this.bulletConfig.damage, '#ff4444', { sourceCategory: 'boss' });
          }
        }
        break;

      case 'boss_shadowAssassin':
        // 暗影刺客：高速游走 + 瞬移突袭 + 追踪扇
        {
          const targetY = 120;
          if (this.y < targetY) {
            this.y += this.speed * dt;
          } else {
            this.x += Math.sin(this.moveTimer * 0.004) * this.speed * 0.8 * dt;
            this.y += Math.cos(this.moveTimer * 0.003) * this.speed * 0.5 * dt;
            this.x = Math.max(40, Math.min(cfg.CANVAS_WIDTH - 40, this.x));
            this.y = Math.max(60, Math.min(cfg.CANVAS_HEIGHT * 0.4, this.y));
            // 暗影乱舞(阶段 3)：连续瞬移 + 爆发弹幕
            if (this._frenzyCount && this._frenzyCount > 0) {
              this._frenzyTimer += dt * 1000;
              if (this._frenzyTimer >= (this._frenzyInterval || 350)) {
                this._frenzyTimer = 0;
                this._frenzyCount--;
                const p = game.player;
                this.x = p && p.active ? p.x + (Math.random() - 0.5) * 150 : Math.random() * cfg.CANVAS_WIDTH;
                this.y = p && p.active ? Math.max(40, p.y - 80 - Math.random() * 80) : Math.random() * 150;
                this._fireBurst(game);
              }
            }
            // 隐身状态：高速贴近玩家
            if (this.isStealthed && player && player.active) {
              const dx = player.x - this.x;
              const dy = player.y - this.y;
              const dist = Math.sqrt(dx * dx + dy * dy) || 1;
              this.x += (dx / dist) * this.speed * 1.6 * dt;
              this.y += (dy / dist) * this.speed * 1.2 * dt;
            }
          }
          // 弹幕模式: 追踪扇(5 发中心追踪)
          this._assaBulletTimer = (this._assaBulletTimer || 0) + dt * 1000;
          if (this._assaBulletTimer >= 2600 && window.BulletPatterns && player && player.active) {
            this._assaBulletTimer = 0;
            window.BulletPatterns.trackingFan(this.x, this.y + this.size, 5,
              player.x, player.y, this.bulletConfig.speed, this.bulletConfig.damage, '#6666aa',
              { sourceCategory: 'boss' });
          }
        }
        break;

      case 'boss_elementLord':
        // 元素领主：环绕移动 + 复合螺旋+追踪
        {
          const targetY = 90;
          if (this.y < targetY) {
            this.y += this.speed * dt;
          } else {
            this._elementOrbit = (this._elementOrbit || 0) + dt * 0.001;
            this.x = cfg.CANVAS_WIDTH / 2 + Math.cos(this._elementOrbit) * 150;
            this.y = targetY + Math.sin(this._elementOrbit * 1.3) * 60;
          }
          this._eleBulletTimer = (this._eleBulletTimer || 0) + dt * 1000;
          if (this._eleBulletTimer >= 2400 && window.BulletPatterns && player && player.active) {
            this._eleBulletTimer = 0;
            window.BulletPatterns.spiralTracking(this.x, this.y + this.size, 8,
              player.x, player.y, this.bulletConfig.speed * 0.85, this.bulletConfig.damage, '#cc44ff',
              { sourceCategory: 'boss', phaseAngle: this._eleSpiralPhase || 0 });
            this._eleSpiralPhase = ((this._eleSpiralPhase || 0) + 0.5) % (Math.PI * 2);
          }
        }
        break;

      case 'boss_hiveMother':
        // 虫巢母体：缓慢摆动 + 持续孵化 + 弹幕雨
        {
          const targetY = 70;
          if (this.y < targetY) {
            this.y += this.speed * dt;
          } else {
            this.y = targetY;
            this.x = cfg.CANVAS_WIDTH / 2 + Math.sin(this.moveTimer * 0.0012) * 150;
          }
          this._hiveSpawnTimer = (this._hiveSpawnTimer || 0) + dt * 1000;
          if (this._hiveSpawnTimer >= 4000) {
            this._hiveSpawnTimer = 0;
            const minionType = this.bossPhase >= 1 ? 'flyingSwarm' : 'swarmer';
            this._spawnBossMinion(game, minionType);
          }
          // 弹幕模式: 弹幕雨 + 召唤
          this._hiveBulletTimer = (this._hiveBulletTimer || 0) + dt * 1000;
          if (this._hiveBulletTimer >= 2800 && window.BulletPatterns) {
            this._hiveBulletTimer = 0;
            window.BulletPatterns.bulletRain(this.x, this.y, 10, 200,
              this.bulletConfig.damage, '#88aa55', { sourceCategory: 'boss' });
          }
        }
        break;

      case 'boss_timeLord':
        // 时间领主：环绕摆动 + 追踪扇
        {
          const targetY = 90;
          if (this.y < targetY) {
            this.y += this.speed * dt;
          } else {
            this._timeOrbit = (this._timeOrbit || 0) + dt * 0.0008;
            this.x = cfg.CANVAS_WIDTH / 2 + Math.cos(this._timeOrbit) * 170;
            this.y = targetY + Math.sin(this._timeOrbit * 1.5) * 50;
          }
          this._timeBulletTimer = (this._timeBulletTimer || 0) + dt * 1000;
          if (this._timeBulletTimer >= 2500 && window.BulletPatterns && player && player.active) {
            this._timeBulletTimer = 0;
            window.BulletPatterns.trackingFan(this.x, this.y + this.size, 5,
              player.x, player.y, this.bulletConfig.speed * 0.9, this.bulletConfig.damage, '#ffcc00',
              { sourceCategory: 'boss' });
          }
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

    // 特殊攻击调度: 读取阶段配置中的 specialAttack
    if (phase.specialAttack) {
      this._specialAttackName = phase.specialAttack;
      this._specialAttackConfig = phase;
      this._specialAttackCooldown = 0; // 进入阶段立即触发一次
      // 从阶段配置推断触发间隔(各技能字段不同,统一兜底 6s)
      this._specialAttackInterval = phase.specialAttackCooldown
        || phase.chargeInterval || phase.diveInterval || phase.stealthCooldown
        || phase.teleportCooldown || phase.summonInterval || phase.rewindCooldown
        || phase.timeStopCooldown || 6000;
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
  // 特殊攻击调度器
  // ---------------------------------------------------------------------------
  _runSpecialAttack(game, dt) {
    if (!this._specialAttackName) return;
    if (this._specialAttackCooldown > 0) {
      this._specialAttackCooldown -= dt * 1000;
      return;
    }
    this._specialAttackCooldown = this._specialAttackInterval || 6000;
    switch (this._specialAttackName) {
      case 'charge':           this._chargeAttack(game); break;
      case 'diveBomb':         this._diveBombAttack(game); break;
      case 'meteorRain':       this._meteorRain(game); break;
      case 'stealth':          this._stealthMode(game); break;
      case 'teleportStrike':   this._teleportStrike(game); break;
      case 'voidZone':         this._voidZone(game); break;
      case 'riftSlash':        this._riftSlash(game); break;
      case 'blackHoleCollapse': this._blackHoleCollapse(game); break;
      case 'groundSlam':       this._groundSlam(game); break;
      case 'missileBarrage':   this._missileBarrage(game); break;
      case 'shadowClone':      this._shadowClone(game); break;
      case 'shadowFrenzy':     this._shadowFrenzy(game); break;
      case 'swarmSummon':      this._swarmSummon(game); break;
      case 'toxicFog':         this._voidZone(game); break;
      case 'hiveExplosion':    this._swarmSummon(game); break;
      case 'timeWarp':         this._timeWarp(game); break;
      case 'timeRewind':       this._timeRewind(game); break;
      case 'timeEnd':          this._timeEnd(game); break;
      case 'fireElement':      this._elementAttack(game, 'fire'); break;
      case 'iceElement':       this._elementAttack(game, 'ice'); break;
      case 'thunderElement':   this._elementAttack(game, 'thunder'); break;
      case 'fireBreath':       this._fireBreath(game); break;
      default: break;
    }
  }

  // ---------------------------------------------------------------------------
  // 特殊攻击: 冲锋(charge)
  // ---------------------------------------------------------------------------
  _chargeAttack(game) {
    if (!this._isInVisibleArea()) return;
    const player = game.player;
    if (!player || !player.active) return;
    const cfg0 = this._specialAttackConfig || {};
    // 蓄力警告粒子
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(this.x, this.y, {
        count: 8, speed: 60, life: 400, colors: ['#8888cc', '#aaaaff'], size: 3
      });
    }
    const angle = Math.atan2(player.y - this.y, player.x - this.x);
    const dashSpeed = Math.max(this.speed * 6, 260);
    this._chargeVx = Math.cos(angle) * dashSpeed;
    this._chargeVy = Math.sin(angle) * dashSpeed;
    this._charging = 550; // ms
    // 冲锋路径两侧弹幕
    if (window.BulletPatterns) {
      const BP = window.BulletPatterns;
      for (let i = -1; i <= 1; i++) {
        const a = angle + i * 0.3;
        BP._create({
          x: this.x, y: this.y + this.size,
          vx: Math.cos(a) * this.bulletConfig.speed * 1.2,
          vy: Math.sin(a) * this.bulletConfig.speed * 1.2,
          speed: this.bulletConfig.speed * 1.2,
          damage: Math.floor(this.bulletConfig.damage * 1.2),
          color: '#ccccff', trailColor: '#8888cc',
          category: 'enemyBullet', size: 5, hitRadius: 4, lifetime: 2.5, drawLayer: 2,
          sourceCategory: 'boss',
        });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 特殊攻击: 俯冲(diveBomb)
  // ---------------------------------------------------------------------------
  _diveBombAttack(game) {
    if (!this._isInVisibleArea()) return;
    const player = game.player;
    if (!player || !player.active) return;
    this._diveTarget = { x: player.x, y: player.y };
    this._diving = true;
    this._divePreTimer = 400; // 先小幅上升再俯冲
    this._diveDropTimer = 0;
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(this.x, this.y, {
        count: 6, speed: 40, life: 400, colors: ['#ff6600', '#ffaa00'], size: 2, gravity: -20
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 特殊攻击: 陨石雨(meteorRain)
  // ---------------------------------------------------------------------------
  _meteorRain(game) {
    if (!game || !game.addEntity) return;
    const cfg0 = this._specialAttackConfig || {};
    const count = cfg0.meteorCount || 8;
    const dmg = cfg0.meteorDamage || 40;
    const W = GAME_CONFIG.BALANCE.CANVAS_WIDTH;
    for (let i = 0; i < count; i++) {
      const x = 40 + Math.random() * (W - 80);
      const y = -30 - Math.random() * 60;
      const template = {
        hp: 30, speed: 260 + Math.random() * 120, damage: 15, score: 10, xp: 5,
        size: 12 + Math.random() * 8, color: '#ff6622', type: 'kamikaze', ai: 'straight',
        bulletSpeed: 0, fireRate: 99999, hitRadius: 14,
        explodeRadius: 70, explodeDamage: dmg,
      };
      const meteor = new Enemy({ x: x, y: y }, template, game.difficulty);
      meteor._isMeteor = true;
      game.addEntity(meteor);
    }
  }

  // ---------------------------------------------------------------------------
  // 特殊攻击: 隐身(stealth)
  // ---------------------------------------------------------------------------
  _stealthMode(game) {
    if (!this._isInVisibleArea()) return;
    const cfg0 = this._specialAttackConfig || {};
    this._stealthTimer = cfg0.stealthDuration || 2000;
    this.isStealthed = true;
    this.alpha = 0.15;
    // 隐身时释放脱靶弹混淆视听
    if (window.BulletPatterns) {
      window.BulletPatterns.circle(
        this.x, this.y + this.size, 6, this.bulletConfig.speed * 0.8,
        this.bulletConfig.damage, '#7777aa', { sourceCategory: 'boss' }
      );
    }
  }

  // ---------------------------------------------------------------------------
  // 特殊攻击: 传送突袭(teleportStrike)
  // ---------------------------------------------------------------------------
  _teleportStrike(game) {
    if (!game || !game.player || !game.player.active) return;
    const player = game.player;
    const W = GAME_CONFIG.BALANCE.CANVAS_WIDTH;
    // 传送粒子
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(this.x, this.y, {
        count: 10, speed: 50, life: 300, colors: ['#aa44ff', '#cc66ff'], size: 3
      });
    }
    this.x = Math.max(40, Math.min(W - 40, player.x + (Math.random() - 0.5) * 60));
    this.y = Math.max(30, Math.min(player.y - 120, GAME_CONFIG.BALANCE.CANVAS_HEIGHT * 0.5));
    // 突袭: 朝向玩家扇形弹
    if (window.BulletPatterns) {
      window.BulletPatterns.aimed(
        this.x, this.y + this.size, 5, player.x, player.y,
        this.bulletConfig.speed * 1.3, this.bulletConfig.damage, '#cc44ff', 30,
        { sourceCategory: 'boss' }
      );
    }
  }

  // ---------------------------------------------------------------------------
  // v3.4 进化敌机主动技能（Lv.2+ 解锁）
  // ---------------------------------------------------------------------------
  _updateEnemyActiveSkill(dt, game) {
    if (this._enemyTelegraphTimer > 0) {
      this._enemyTelegraphTimer -= dt * 1000;
      if (this._enemyTelegraphTimer <= 0) {
        this._enemyTelegraphTimer = 0;
        this._executeEnemyActiveSkill(game);
      }
      return;
    }
    this._enemySkillTimer -= dt * 1000;
    if (this._enemySkillTimer <= 0) {
      this._enemySkillTimer = this._enemySkillCooldown || 7500;
      this._enemyTelegraphTimer = 380;
    }
  }

  _executeEnemyActiveSkill(game) {
    if (!game || !this.active) return;
    const W = GAME_CONFIG.BALANCE.CANVAS_WIDTH;
    const player = game.player;
    const dmg = Math.max(8, (this.bulletConfig && this.bulletConfig.damage) || this.damage || 12);
    switch (this._enemySkillType) {
      case 'shieldPulse': {
        const gain = Math.max(30, Math.floor(this.maxHp * 0.22));
        this.shieldMaxHp = Math.max(this.shieldMaxHp || 0, gain);
        this.shieldHp = Math.min(this.shieldMaxHp, (this.shieldHp || 0) + gain);
        this.shieldDepleted = false;
        if (game.enemies) {
          let buffed = 0;
          for (let i = 0; i < game.enemies.length && buffed < 3; i++) {
            const ally = game.enemies[i];
            if (!ally || !ally.active || ally === this || ally.isBoss) continue;
            const dx = ally.x - this.x, dy = ally.y - this.y;
            if (dx * dx + dy * dy <= 160 * 160) {
              const aGain = Math.max(20, Math.floor(ally.maxHp * 0.16));
              ally.shieldMaxHp = Math.max(ally.shieldMaxHp || 0, aGain);
              ally.shieldHp = Math.min(ally.shieldMaxHp, (ally.shieldHp || 0) + aGain);
              ally.shieldDepleted = false;
              buffed++;
            }
          }
        }
        if (window.ParticleSystem) {
          window.ParticleSystem.spawn(this.x, this.y, { count: 8, speed: 55, life: 360, colors: ['#44ddff', '#aaf0ff'], size: 3 });
        }
        break;
      }
      case 'aimedBurst': {
        if (player && player.active && window.BulletPatterns) {
          window.BulletPatterns.aimed(this.x, this.y + this.size * 0.6, 3, player.x, player.y, Math.max(240, (this.bulletConfig && this.bulletConfig.speed) || 240) * 1.15, dmg, '#ff6644', 18, { sourceCategory: 'elite' });
        }
        break;
      }
      case 'tacticalBlink': {
        const prevX = this.x, prevY = this.y;
        const dir = (this.x < W * 0.5) ? 1 : -1;
        this.x = Math.max(36, Math.min(W - 36, this.x + dir * (90 + Math.random() * 70)));
        if (window.ParticleSystem) {
          window.ParticleSystem.spawn(prevX, prevY, { count: 6, speed: 40, life: 280, colors: ['#ff66dd', '#cc88ff'], size: 2.5 });
          window.ParticleSystem.spawn(this.x, this.y, { count: 6, speed: 40, life: 280, colors: ['#ff66dd', '#ffffff'], size: 2.5 });
        }
        if (player && player.active && window.BulletPatterns) {
          window.BulletPatterns.aimed(this.x, this.y + this.size * 0.5, 2, player.x, player.y, 280, dmg, '#ff66dd', 14, { sourceCategory: 'elite' });
        }
        break;
      }
      case 'allyHeal': {
        if (game.enemies) {
          let healed = 0;
          for (let i = 0; i < game.enemies.length && healed < 3; i++) {
            const ally = game.enemies[i];
            if (!ally || !ally.active || ally.isBoss || ally.hp >= ally.maxHp) continue;
            const dx = ally.x - this.x, dy = ally.y - this.y;
            if (dx * dx + dy * dy <= 180 * 180) {
              const hAmt = Math.max(15, Math.floor(ally.maxHp * 0.12));
              ally.hp = Math.min(ally.maxHp, ally.hp + hAmt);
              healed++;
              if (window.ParticleSystem) {
                window.ParticleSystem.spawn(ally.x, ally.y, { count: 4, speed: 28, life: 360, colors: ['#44ff88', '#aaffcc'], size: 2.5 });
              }
            }
          }
        }
        break;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // v3.4 Boss 强力演出技能（带清晰预警与多阶段节奏）
  // ---------------------------------------------------------------------------
  _updateBossSpecialSkills(dt, game) {
    const player = game && game.player;
    const isPhase2 = this.maxHp > 0 && (this.hp / this.maxHp) <= 0.5;
    // v3.7 Boss 二阶段转场演出：清屏喘息 + 顿帧 + 冲击波 + 1.4s 读招缓冲
    if (isPhase2 && !this._phase2Triggered) {
      this._phase2Triggered = true;
      this._bossSpecialTimer = Math.max(this._bossSpecialTimer || 0, 1400);
      if (typeof window.__clearEnemyBulletsNear === 'function') {
        window.__clearEnemyBulletsNear(this.x, this.y, 420);
      }
      if (game && typeof game.triggerHitstop === 'function') game.triggerHitstop(65, 0.14);
      if (game && typeof game.addShake === 'function') game.addShake(10, 260);
      if (window.audio && typeof window.audio.playPhaseShift === 'function') window.audio.playPhaseShift();
      if (window.ParticleSystem) {
        window.ParticleSystem.spawn(this.x, this.y, { count: 24, speed: 170, life: 520, colors: ['#ff3366', '#ffdd55', '#ffffff'], size: 4 });
      }
      if (game && game.addMessage) {
        game.addMessage('🔥 【二阶段狂暴】' + (this.bossName || '首领') + ' 全功率解放！', '#ff5566');
      }
    }
    const dmg = Math.max(14, (this.bulletConfig && this.bulletConfig.damage) || this.damage || 18);

    if (this._bossLaserTelegraph > 0) {
      this._bossLaserTelegraph -= dt * 1000;
      if (this._bossLaserTelegraph <= 0) {
        this._bossLaserTelegraph = 0;
        if (window.BulletPatterns) {
          const arms = isPhase2 ? 6 : 4;
          for (let a = 0; a < arms; a++) {
            const ang = this._bossLaserAngle + (a / arms) * Math.PI * 2;
            const tx = this.x + Math.cos(ang) * 200;
            const ty = this.y + Math.sin(ang) * 200;
            window.BulletPatterns.aimed(this.x, this.y, 3, tx, ty, 330, Math.round(dmg * 1.15), '#ff3366', 4, { sourceCategory: 'boss' });
          }
        }
        if (game.addShake) game.addShake(4, 160);
      }
    }

    if (this._bossGravityTimer > 0) {
      this._bossGravityTimer -= dt * 1000;
      if (player && player.active) {
        const dx = this.x - player.x;
        const dy = this.y - player.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        if (dist > 70 && dist < 440) {
          const pull = (isPhase2 ? 125 : 95) * dt;
          player.x += (dx / dist) * pull;
          player.y += (dy / dist) * pull;
        }
      }
      if (this._bossGravityTimer <= 0) this._bossGravityTimer = 0;
    }

    this._bossSpecialTimer -= dt * 1000;
    if (this._bossSpecialTimer > 0) return;
    this._bossSpecialTimer = isPhase2 ? 4200 : 5600;

    const skillList = (this._bossSkillSet && this._bossSkillSet.length) ? this._bossSkillSet : ['crossLaser', 'novaRing', 'gravityPull', 'homingSalvo'];
    const skill = skillList[this._bossSkillIdx % skillList.length];
    this._bossSkillIdx++;

    if (skill === 'crossLaser') {
      this._bossLaserTelegraph = 850;
      this._bossLaserAngle = (player && player.active) ? Math.atan2(player.y - this.y, player.x - this.x) : Math.PI * 0.5;
      if (window.audio && typeof window.audio.playTelegraph === 'function') window.audio.playTelegraph();
      if (game.addMessage) game.addMessage('⚡ ' + (this.bossName || '首领') + ' 正在蓄力【十字激光网】！', '#ff5588');
    } else if (skill === 'novaRing') {
      if (window.BulletPatterns) {
        const count = isPhase2 ? 18 : 14;
        window.BulletPatterns.circle(this.x, this.y, count, 220, dmg, '#ffaa33', { sourceCategory: 'boss' });
        window.BulletPatterns.circle(this.x, this.y, Math.floor(count * 0.75), 165, dmg, '#55eeff', { sourceCategory: 'boss' });
      }
      if (window.ParticleSystem) {
        window.ParticleSystem.spawn(this.x, this.y, { count: 14, speed: 90, life: 450, colors: ['#ffaa33', '#ffffff'], size: 3.5 });
      }
    } else if (skill === 'gravityPull') {
      this._bossGravityTimer = 1650;
      if (window.audio && typeof window.audio.playTelegraph === 'function') window.audio.playTelegraph();
      if (window.BulletPatterns) {
        window.BulletPatterns.circle(this.x, this.y, isPhase2 ? 14 : 10, 190, dmg, '#bb55ff', { sourceCategory: 'boss' });
      }
      if (game.addMessage) game.addMessage('🌌 ' + (this.bossName || '首领') + ' 展开【虚空奇点牵引】！', '#cc66ff');
    } else if (skill === 'homingSalvo') {
      if (player && player.active && window.BulletPatterns) {
        window.BulletPatterns.aimed(this.x, this.y + this.size * 0.6, isPhase2 ? 7 : 5, player.x, player.y, 265, dmg, '#ffdd44', 42, { sourceCategory: 'boss' });
        window.BulletPatterns.aimed(this.x - this.size * 0.5, this.y, 2, player.x, player.y, 225, dmg, '#ff6644', 18, { sourceCategory: 'boss' });
        window.BulletPatterns.aimed(this.x + this.size * 0.5, this.y, 2, player.x, player.y, 225, dmg, '#ff6644', 18, { sourceCategory: 'boss' });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 特殊攻击: 虚空领域(voidZone / toxicFog)
  // 实现为 BOSS 身上的 hazard 数组(静态区域),不生成实体,避免被碰撞/波次系统误处理。
  // ---------------------------------------------------------------------------
  _voidZone(game) {
    const cfg0 = this._specialAttackConfig || {};
    const radius = cfg0.zoneRadius || cfg0.poisonRadius || 200;
    const damage = cfg0.zoneDamage || cfg0.poisonDamage || 15;
    const duration = cfg0.zoneDuration || 5000;
    const isPoison = this._specialAttackName === 'toxicFog';
    const player = game.player;
    if (!this._hazards) this._hazards = [];
    this._hazards.push({
      kind: 'zone',
      x: player && player.active ? player.x : this.x,
      y: player && player.active ? player.y : this.y,
      radius: radius,
      damage: damage,
      timer: duration,
      // 总时长: 供警示圈按剩余时间占比闪烁(剩余越短描边越亮,提示即将结束)
      total: duration,
      explodeDamage: 0,
      explodeRadius: 0,
      tick: 0,
      colors: isPoison ? ['#55cc44', '#88ff66'] : ['#220044', '#4422aa'],
    });
  }

  // ---------------------------------------------------------------------------
  // 特殊攻击: 虚空裂隙(riftSlash)
  // ---------------------------------------------------------------------------
  _riftSlash(game) {
    if (!this._hazards) this._hazards = [];
    const cfg0 = this._specialAttackConfig || {};
    const riftCount = cfg0.riftCount || 3;
    const dmg = cfg0.riftDamage || 40;
    const duration = cfg0.riftDuration || 3000;
    for (let i = 0; i < riftCount; i++) {
      const ang = (Math.PI * 2 / riftCount) * i + Math.random() * 0.6;
      this._hazards.push({
        kind: 'rift',
        x: this.x + Math.cos(ang) * 120,
        y: this.y + Math.sin(ang) * 80,
        radius: 40,
        damage: 0,
        timer: duration,
        explodeDamage: dmg,
        explodeRadius: 80,
        tick: 0,
        colors: ['#4422aa', '#6633cc'],
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 特殊攻击: 黑洞坍缩(blackHoleCollapse)
  // ---------------------------------------------------------------------------
  _blackHoleCollapse(game) {
    if (!this._hazards) this._hazards = [];
    const cfg0 = this._specialAttackConfig || {};
    this._hazards.push({
      kind: 'blackhole',
      x: this.x,
      y: this.y,
      radius: cfg0.explosionRadius || 300,
      pull: cfg0.pullForce || 150,
      damage: 0,
      timer: 2200,
      explodeDamage: cfg0.explosionDamage || 100,
      explodeRadius: cfg0.explosionRadius || 300,
      tick: 0,
      colors: ['#220000', '#440000'],
    });
  }

  // ---------------------------------------------------------------------------
  // BOSS 危险区域 tick: 持续伤害/吸引/到期爆炸
  // ---------------------------------------------------------------------------
  _updateHazards(game, dt) {
    const p = game.player;
    for (let i = this._hazards.length - 1; i >= 0; i--) {
      const hz = this._hazards[i];
      hz.timer -= dt * 1000;
      let dist = Infinity;
      if (p && p.active) {
        dist = Math.sqrt(Math.pow(p.x - hz.x, 2) + Math.pow(p.y - hz.y, 2)) || 1;
        if (hz.kind === 'blackhole' && dist < hz.radius) {
          p.x += ((p.x - hz.x) / dist) * hz.pull * dt;
          p.y += ((p.y - hz.y) / dist) * hz.pull * dt;
        }
        hz.tick = (hz.tick || 0) + dt * 1000;
        if (hz.damage > 0 && dist < hz.radius && hz.tick >= 250) {
          hz.tick = 0;
          if (game.playerTakeDamage) game.playerTakeDamage(hz.damage, 'boss');
        }
      }
      // 粒子
      if (window.ParticleSystem && Math.random() < 0.35) {
        window.ParticleSystem.spawn(
          hz.x + (Math.random() - 0.5) * hz.radius * 0.5,
          hz.y + (Math.random() - 0.5) * hz.radius * 0.5,
          { count: 1, speed: 18, life: 350, colors: hz.colors, size: 3, gravity: 0 }
        );
      }
      // 到期: 爆炸(黑洞/裂隙)
      if (hz.timer <= 0) {
        if (hz.explodeDamage > 0) {
          if (p && p.active) {
            const d = Math.sqrt(Math.pow(p.x - hz.x, 2) + Math.pow(p.y - hz.y, 2));
            if (d < hz.explodeRadius && game.playerTakeDamage) {
              game.playerTakeDamage(hz.explodeDamage, 'boss');
            }
          }
          if (window.ParticleSystem) window.ParticleSystem.explosion(hz.x, hz.y, 'boss');
          if (game && game.addShake) game.addShake(10);
        }
        this._hazards.splice(i, 1);
      }
    }
  }

  // ---------------------------------------------------------------------------
  // BOSS 危险区域警示圈绘制: 为毒雾/虚空等静态区域绘制可见的
  // 描边圆 + 半透明填充圆,让玩家能看清危险范围并及时躲避。
  // 纯视觉叠加,不改动任何伤害/吸引/爆炸逻辑;由 Enemy.draw 每帧调用。
  // ---------------------------------------------------------------------------
  _drawHazards(ctx) {
    if (!this._hazards || this._hazards.length === 0) return;
    for (let i = 0; i < this._hazards.length; i++) {
      const hz = this._hazards[i];
      // 只画静态危险区域(毒雾/虚空);裂隙与黑洞保持原有视觉
      if (hz.kind !== 'zone') continue;
      const fill = hz.colors && hz.colors[0] ? hz.colors[0] : '#ff44ff';
      const stroke = hz.colors && hz.colors[1] ? hz.colors[1] : '#44ff88';
      // 剩余时间占比(1=刚生成,0=即将消失),驱动警示闪烁
      const remain = Math.max(0, Math.min(1, hz.timer / (hz.total || hz.timer || 1)));
      // 剩余时间越短描边越亮,提示玩家危险区域即将结束
      const strokeAlpha = 0.55 + 0.45 * (1 - remain);
      ctx.save();
      // 半透明填充圆: 标示危险范围(与描边同圆心同半径)
      ctx.globalAlpha = 0.3;
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(hz.x, hz.y, hz.radius, 0, Math.PI * 2);
      ctx.fill();
      // 描边圆: 随剩余时间变亮,临近结束最醒目
      ctx.globalAlpha = strokeAlpha;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(hz.x, hz.y, hz.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  // ---------------------------------------------------------------------------
  // 特殊攻击: 地震冲击(groundSlam)
  // ---------------------------------------------------------------------------
  _groundSlam(game) {
    if (!this._isInVisibleArea()) return;
    const cfg0 = this._specialAttackConfig || {};
    const radius = cfg0.shockwaveRadius || 180;
    const dmg = cfg0.shockwaveDamage || 30;
    const p = game.player;
    if (p && p.active) {
      const d = Math.sqrt(Math.pow(p.x - this.x, 2) + Math.pow(p.y - this.y, 2));
      if (d < radius && game.playerTakeDamage) {
        game.playerTakeDamage(dmg, 'boss');
      }
    }
    if (window.BulletPatterns) {
      window.BulletPatterns.circle(
        this.x, this.y + this.size, 20, this.bulletConfig.speed * 1.5,
        this.bulletConfig.damage, '#9999aa', { sourceCategory: 'boss' }
      );
    }
    if (window.ParticleSystem) window.ParticleSystem.explosion(this.x, this.y, 'boss');
    if (game && game.addShake) game.addShake(8);
  }

  // ---------------------------------------------------------------------------
  // 特殊攻击: 导弹齐射(missileBarrage)
  // ---------------------------------------------------------------------------
  _missileBarrage(game) {
    if (!this._isInVisibleArea() || !window.BulletPatterns) return;
    const cfg0 = this._specialAttackConfig || {};
    const count = cfg0.missileCount || 6;
    const player = game.player;
    const BP = window.BulletPatterns;
    for (let i = 0; i < count; i++) {
      const angle = Math.PI / 2 + (i - (count - 1) / 2) * 0.2;
      BP._create({
        x: this.x, y: this.y + this.size,
        vx: Math.cos(angle) * this.bulletConfig.speed * 0.9,
        vy: Math.sin(angle) * this.bulletConfig.speed * 0.9,
        speed: this.bulletConfig.speed * 0.9,
        damage: Math.floor(this.bulletConfig.damage * 1.2),
        color: '#ff8844', trailColor: '#ff4400',
        category: 'enemyBullet', size: 7, hitRadius: 5,
        lifetime: 4, drawLayer: 2,
        homingTarget: player && player.active ? player : null,
        homingStrength: 0.04,
        sourceCategory: 'boss',
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 特殊攻击: 影分身(shadowClone)
  // ---------------------------------------------------------------------------
  _shadowClone(game) {
    if (!game || !game.addEntity) return;
    const cfg0 = this._specialAttackConfig || {};
    const count = cfg0.cloneCount || 2;
    const cloneHp = cfg0.cloneHp || 1000;
    for (let i = 0; i < count; i++) {
      const clone = new Enemy({
        x: this.x + (Math.random() - 0.5) * 200,
        y: this.y + (Math.random() - 0.5) * 100,
      }, {
        hp: cloneHp, speed: this.speed, damage: Math.floor(this.damage * 0.6), score: 0, xp: 0,
        size: this.size * 0.8, color: '#555577', type: 'clone', ai: 'straight',
        bulletSpeed: this.bulletConfig.speed, fireRate: 99999, hitRadius: this.size * 0.8,
        explodeRadius: 0, explodeDamage: 0,
      }, game.difficulty || 0);
      clone._isClone = true;
      clone._cloneLifetime = 6000;
      const origClone = clone.update.bind(clone);
      clone.update = function(dt2) {
        this._cloneLifetime -= dt2 * 1000;
        if (this._cloneLifetime <= 0) {
          this.active = false;
          this._remove();
          return;
        }
        const p = window.game && window.game.player;
        if (p && p.active) {
          this.x += (p.x - this.x) * 0.012;
          this.y += this.speed * dt2 * 0.3;
        }
        if (origClone) origClone(dt2);
      };
      game.addEntity(clone);
    }
  }

  // ---------------------------------------------------------------------------
  // 特殊攻击: 暗影乱舞(shadowFrenzy)
  // ---------------------------------------------------------------------------
  _shadowFrenzy(game) {
    if (!game || !game.player) return;
    const cfg0 = this._specialAttackConfig || {};
    this._frenzyCount = cfg0.teleportCount || 3;
    this._frenzyTimer = 0;
    this._frenzyInterval = 350;
  }

  // ---------------------------------------------------------------------------
  // 特殊攻击: 召唤虫群(swarmSummon / hiveExplosion)
  // ---------------------------------------------------------------------------
  _swarmSummon(game) {
    if (!game || !game.addEntity) return;
    const cfg0 = this._specialAttackConfig || {};
    let count = cfg0.summonCount || cfg0.eggCount || 5;
    let type = cfg0.summonType || cfg0.eggSpawnType || 'swarmer';
    if (type === 'swarm') type = 'swarmer';
    const template = GAME_CONFIG.ENEMIES[type];
    if (!template) return;
    for (let i = 0; i < count; i++) {
      const minion = new Enemy({
        x: this.x + (Math.random() - 0.5) * 120,
        y: this.y + this.size + 10,
      }, template, game.difficulty || 0);
      game.addEntity(minion);
    }
  }

  // ---------------------------------------------------------------------------
  // 特殊攻击: 时间扭曲(timeWarp)
  // ---------------------------------------------------------------------------
  _timeWarp(game) {
    if (!this._isInVisibleArea()) return;
    const cfg0 = this._specialAttackConfig || {};
    const slowAmount = cfg0.slowAmount || 0.5;
    const slowRadius = cfg0.slowRadius || 200;
    const slowDuration = cfg0.slowDuration || 3000;
    const p = game.player;
    if (p && p.active) {
      const d = Math.sqrt(Math.pow(p.x - this.x, 2) + Math.pow(p.y - this.y, 2));
      if (d < slowRadius) {
        p.slowAmount = Math.max(p.slowAmount || 0, slowAmount);
        p.slowTimer = Math.max(p.slowTimer || 0, slowDuration);
      }
    }
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(this.x, this.y, {
        count: 12, speed: 30, life: 800, colors: ['#ffcc00', '#ffee88'], size: 3, gravity: 0
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 特殊攻击: 时间倒流(timeRewind)
  // ---------------------------------------------------------------------------
  _timeRewind(game) {
    const cfg0 = this._specialAttackConfig || {};
    const pct = cfg0.rewindHp || 0.15;
    this.hp = Math.min(this.maxHp, this.hp + this.maxHp * pct);
    if (window.ParticleSystem) {
      window.ParticleSystem.spawn(this.x, this.y, {
        count: 10, speed: 40, life: 600, colors: ['#ffcc00', '#ffee88'], size: 3, gravity: -20
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 特殊攻击: 时间终结(timeEnd)
  // ---------------------------------------------------------------------------
  _timeEnd(game) {
    if (!this._isInVisibleArea()) return;
    const cfg0 = this._specialAttackConfig || {};
    const duration = cfg0.timeStopDuration || 1500;
    const p = game.player;
    if (p && p.active) {
      p.frozenTimer = Math.max(p.frozenTimer || 0, duration);
    }
    if (window.BulletPatterns) {
      window.BulletPatterns.circle(
        this.x, this.y + this.size, 20, this.bulletConfig.speed,
        this.bulletConfig.damage, '#ffdd00', { sourceCategory: 'boss' }
      );
    }
  }

  // ---------------------------------------------------------------------------
  // 特殊攻击: 元素形态(fireElement / iceElement / thunderElement)
  // ---------------------------------------------------------------------------
  _elementAttack(game, kind) {
    if (!this._isInVisibleArea() || !window.BulletPatterns) return;
    const cfg0 = this._specialAttackConfig || {};
    const BP = window.BulletPatterns;
    const player = game.player;
    const colors = { fire: '#ff6600', ice: '#66ddff', thunder: '#ffee00' };
    const col = colors[kind] || '#ff6600';
    const mk = (ang, spd, extra) => BP._create(Object.assign({
      x: this.x, y: this.y + this.size,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd,
      speed: spd,
      damage: this.bulletConfig.damage,
      color: col, trailColor: col,
      category: 'enemyBullet', size: 5, hitRadius: 4, lifetime: 4, drawLayer: 2,
      sourceCategory: 'boss',
    }, extra || {}));
    if (kind === 'fire') {
      // 火: 朝向玩家的锥形灼烧弹
      if (player && player.active) {
        const base = Math.atan2(player.y - this.y, player.x - this.x);
        for (let i = 0; i < 7; i++) {
          const a = base - 0.35 + (0.7 / 6) * i;
          mk(a, this.bulletConfig.speed, {
            burnDamage: cfg0.burnDamage || 12, burnDuration: cfg0.burnDuration || 2500,
          });
        }
      }
    } else if (kind === 'ice') {
      // 冰: 减速扇形弹
      if (player && player.active) {
        const base = Math.atan2(player.y - this.y, player.x - this.x);
        for (let i = 0; i < 5; i++) {
          const a = base - 0.22 + (0.44 / 4) * i;
          mk(a, this.bulletConfig.speed, {
            slowAmount: cfg0.slowAmount || 0.6, slowDuration: 2000,
            freezeChance: cfg0.freezeChance || 0.2,
          });
        }
      }
    } else {
      // 雷: 双环散射
      BP.circle(this.x, this.y + this.size, 14, this.bulletConfig.speed, this.bulletConfig.damage, col, { sourceCategory: 'boss' });
      BP.circle(this.x, this.y + this.size, 10, this.bulletConfig.speed * 0.8, this.bulletConfig.damage, col, { sourceCategory: 'boss' });
    }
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
    // E: 混入 tripleShot/spiralBurst/crossShot 三种新模式,down 保持占多数
    // (5/8),各新模式约 12%,弹数参照现有 downSpread(3-5 发),不造成强度失衡
    const DOWN_POOL = ['down', 'downSpread', 'down', 'down', 'down', 'tripleShot', 'spiralBurst', 'crossShot'];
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
    } else if (pattern === 'tripleShot' && BulletPatterns.aimed) {
      // E: 三向瞄准射击 — 朝玩家 3 发窄扇形(量级与 downSpread 相当,更集中)
      BulletPatterns.aimed(baseX, baseY, 3, px, py, cfg.speed, cfg.damage, cfg.color, 16, fireOpts);
    } else if (pattern === 'spiralBurst' && BulletPatterns.spiralOut) {
      // E: 螺旋短爆发 — 少量旋转弹(角度增量小,弹数 3-5 发封顶)
      BulletPatterns.spiralOut(baseX, baseY, Math.min(Math.max(cfg.count || 3, 3), 5), cfg.speed, cfg.damage, cfg.color, 25, fireOpts);
    } else if (pattern === 'crossShot' && BulletPatterns.circle) {
      // E: 十字四向 — 上/下/左/右各一发
      BulletPatterns.circle(baseX, baseY, 4, cfg.speed, cfg.damage, cfg.color, fireOpts);
    } else {
      if (BulletPatterns.down) {
        BulletPatterns.down(baseX, baseY, cfg.count || 1, cfg.speed, cfg.damage, cfg.color, 0, fireOpts);
      } else if (BulletPatterns.aimed) {
        BulletPatterns.aimed(baseX, baseY, cfg.count || 1, px, py, cfg.speed, cfg.damage, cfg.color, cfg.spreadAngle || 0, fireOpts);
      }
    }

    // 吸血词缀: 每次开火回复自身生命(攻击回血)
    if (this._lifestealRate && this._lifestealRate > 0) {
      const healAmt = Math.max(1, Math.floor(this.maxHp * this._lifestealRate));
      this.hp = Math.min(this.maxHp, this.hp + healAmt);
    }
  }

  // ---------------------------------------------------------------------------
  // 受到伤害
  // ---------------------------------------------------------------------------
  takeDamage(amount) {
    if (!this.active) return;
    // v4.0 破甲易伤状态增益
    if (this._armorShredTimer > 0 && this._armorShredAmount > 0 && amount > 0) {
      amount = Math.round(amount * (1 + Math.min(0.35, this._armorShredAmount)));
    }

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
          var _mCap = Math.max(8, Math.floor((game.player.maxHp || 100) * 0.12));
          const reflectedDmg = Math.min(_mCap, Math.floor(amount * this.reflectDamage));
          if (reflectedDmg > 0) {
            if (game.playerTakeDamage) game.playerTakeDamage(reflectedDmg, 'normal');
            else if (game.player.takeDamage) game.player.takeDamage(reflectedDmg);
            // 反弹特效 + 浮字提示
            if (window.ParticleSystem) {
              window.ParticleSystem.spawn(this.x, this.y - this.size, {
                count: 6, speed: 55, life: 300, colors: ['#ffffff', '#cceeff', '#aaccff'], size: 2.2, gravity: -20
              });
              window.ParticleSystem.damageNumber(this.x, this.y - this.size - 12, '🪞 反伤!', '#cceeff');
            }
            if (window.audio && typeof window.audio.playGraze === 'function') window.audio.playGraze();
          }
        }
      }
      }
    }

    // 反射词缀: 将部分伤害反射给玩家(带冷却与单次上限，避免后期高伤一帧暴毙)
    if (this._reflectPercent && this._reflectPercent > 0 && amount > 0) {
      var nowMsReflect = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      if (!this._lastReflectAt || nowMsReflect - this._lastReflectAt >= 400) {
        this._lastReflectAt = nowMsReflect;
        const gameR = window.game;
        if (gameR && gameR.player && gameR.player.active) {
          var _rCap = Math.max(8, Math.floor((gameR.player.maxHp || 100) * 0.12));
          const reflectedDmg = Math.min(_rCap, Math.max(1, Math.floor(amount * this._reflectPercent)));
          if (gameR.playerTakeDamage) gameR.playerTakeDamage(reflectedDmg, 'normal');
          else if (gameR.player.takeDamage) gameR.player.takeDamage(reflectedDmg);
          if (window.ParticleSystem) {
            window.ParticleSystem.spawn(this.x, this.y - this.size, {
              count: 6, speed: 55, life: 300, colors: ['#ffffff', '#aaccff', '#88bbff'], size: 2.2, gravity: -20
            });
            window.ParticleSystem.damageNumber(this.x, this.y - this.size - 12, '🪞 反伤!', '#aaccff');
          }
          if (window.audio && typeof window.audio.playGraze === 'function') window.audio.playGraze();
        }
      }
    }

    // v3.3 碎冰易伤：被冰冻的目标受到 +25% 额外伤害
    var _isFrozenHit = (this.frozenTimer > 0 || this._venomFreezeTimer > 0);
    if (_isFrozenHit && amount > 0) {
      amount = Math.ceil(amount * 1.25);
    }

    // v3.4 Boss 单次受击伤害上限与数值稳定性守卫（防止 1 帧蒸发 Boss）
    if (window.CombatScaling) {
      amount = window.CombatScaling.sanitizeCombatNumber(amount, 1, 250000);
      if (this.isBoss && typeof window.CombatScaling.applyBossHitCap === 'function') {
        var _pStats = window.game && window.game.player && window.game.player.stats;
        amount = window.CombatScaling.applyBossHitCap(amount, this.maxHp, {
          bonusCapRatio: (_pStats && _pStats.bossCapBonus) || 0,
        });
      }
    }

    this.hp -= amount;
    // Boss 受击专属音效(节流 150ms,避免多武器连射瞬间刷屏)
    if ((this.isBoss || this.isMidBoss) && window.audio && window.audio.playBossHit) {
      const hitNow = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
      if (!this._lastBossHitAt || hitNow - this._lastBossHitAt >= 150) {
        this._lastBossHitAt = hitNow;
        window.audio.playBossHit();
      }
    }
    this.flashTimer = 80;
    this.damaged = true;

    if (this.hp <= 0) {
      this.hp = 0;
      // 冰冻状态下被击杀触发晶体碎冰爆裂动效
      if (_isFrozenHit && window.ParticleSystem) {
        window.ParticleSystem.spawn(this.x, this.y, {
          count: 14, speed: 150, life: 480, colors: ['#ffffff', '#aaeeff', '#44ccff', '#88ffff'], size: 3.2, isSquare: true, gravity: 60
        });
        window.ParticleSystem.damageNumber(this.x, this.y - this.size - 10, '❄️ 碎冰!', '#88eeff');
      }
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

    // 清理光环使者施加的增益: 避免友军永久携带伤害/射速加成
    if (game.enemies) {
      for (let i = 0; i < game.enemies.length; i++) {
        const buffed = game.enemies[i];
        if (buffed && buffed._auraBuff && buffed._auraBuff.owner === this) {
          const m = buffed._auraBuff;
          buffed.damage = Math.floor(buffed.damage / m.dmgMult);
          if (buffed.bulletDamage) buffed.bulletDamage = Math.floor(buffed.bulletDamage / m.dmgMult);
          if (buffed.fireRate > 0) buffed.fireRate = Math.floor(buffed.fireRate / m.fireMult);
          buffed._auraBuff = null;
        }
      }
    }

    // 归还对象池复用。Boss、克隆与残影除外:
    // Boss 为 `new` 分配,克隆/残影携带实例级
    // 猴子补丁状态,setup() 无法恢复。
    if (!this.isBoss && !this._isClone && !this._isAfterimage && game.enemyPool && !this._inPool) {
      this._inPool = true;
      game.returnToPool(game.enemyPool, this, 120);
    }

    // 分数、经验、连击由 main.js handleEnemyKilled 处理 - 切勿重复

    // B: 记录 Boss 阵亡波次 — 供 WaveSpawner 计算最小 Boss 波次间隔
    // (覆盖波次 Boss/中 Boss/分数触发 Boss/事件 Boss 的所有阵亡路径)
    if ((this.isBoss || this.isMidBoss) && _activeWaveSpawner) {
      _activeWaveSpawner._lastBossWave = _activeWaveSpawner.waveNumber;
    }

    // Boss / MidBoss 击杀顿帧 + 清弹庆祝 + 屏幕震动
    if (this.isBoss || this.isMidBoss) {
      if (typeof game.triggerHitstop === 'function') game.triggerHitstop(this.isBoss ? 90 : 55, this.isBoss ? 0.18 : 0.1);
      if (typeof window.__clearEnemyBulletsNear === 'function') window.__clearEnemyBulletsNear(this.x, this.y, this.isBoss ? 520 : 280);
      if (game.addShake) game.addShake(this.isBoss ? 20 : 10);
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

    // 分裂词缀: 任意敌人死亡时分裂为小敌人(与 splitter 类型互斥)
    if (this._affixSplit && this.type !== 'splitter' && this.type !== 'splitMaster' &&
        this.splitCount > 0 && this.splitType) {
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
      case 'boss_tank': this._drawBossTank(ctx, color); break;
      case 'boss_void': this._drawBossVoid(ctx, color); break;
      case 'boss_steelColossus': this._drawBossSteelColossus(ctx, color); break;
      case 'boss_shadowAssassin': this._drawBossShadowAssassin(ctx, color); break;
      case 'boss_elementLord': this._drawBossElementLord(ctx, color); break;
      case 'boss_hiveMother': this._drawBossHiveMother(ctx, color); break;
      case 'boss_timeLord': this._drawBossTimeLord(ctx, color); break;
      case 'boss_ironTitan': this._drawBossIronTitan(ctx, color); break;
      case 'boss_valkyrieMech': this._drawBossValkyrieMech(ctx, color); break;
      case 'boss_cryoEmpress': this._drawBossCryoEmpress(ctx, color); break;
      case 'boss_voidEmperor': this._drawBossVoidEmperor(ctx, color); break;
      case 'boss_solarSeraph': this._drawBossSolarSeraph(ctx, color); break;
      // v3.2 星域机兵军团（纯矢量零分配轮廓）
      case 'mechTrooper':   this._drawMechUnit(ctx, color, 'trooper'); break;
      case 'mechAegis':     this._drawMechUnit(ctx, color, 'aegis'); break;
      case 'mechStriker':   this._drawMechUnit(ctx, color, 'striker'); break;
      case 'mechSniper':    this._drawMechUnit(ctx, color, 'sniper'); break;
      case 'mechCarrier':   this._drawMechUnit(ctx, color, 'carrier'); break;
      case 'mechBerserker': this._drawMechUnit(ctx, color, 'berserker'); break;
      // v3.3 战术特种敌机
      case 'cryoDrone':     this._drawV33Unit(ctx, color, 'cryo'); break;
      case 'plasmaBomber':  this._drawV33Unit(ctx, color, 'plasma'); break;
      case 'warpAssassin':  this._drawV33Unit(ctx, color, 'warp'); break;
      case 'shieldSupport': this._drawV33Unit(ctx, color, 'support'); break;
      // v3.4 进化战术敌机
      case 'aegisCommander': this._drawV34Unit(ctx, color, 'aegis'); break;
      case 'prismLancer':    this._drawV34Unit(ctx, color, 'prism'); break;
      case 'novaWeaver':     this._drawV34Unit(ctx, color, 'nova'); break;
      // 30种新敌人绘制
      case 'fireElement':   this._drawElement(ctx, color, '#ff6600'); break;
      case 'iceElement':    this._drawElement(ctx, color, '#88ddff'); break;
      case 'thunderElement': this._drawElement(ctx, color, '#ffff44'); break;
      case 'poisonElement': this._drawElement(ctx, color, '#66ff66'); break;
      case 'berserker':     this._drawEliteUnit(ctx, color, '#ff4400'); break;
      case 'guardian':      this._drawGuardian(ctx, color); break;
      case 'healer':        this._drawSupportUnit(ctx, color); break;
      case 'summoner':      this._drawSummoner(ctx, color); break;
      case 'invisible':     this._drawStealthFighter(ctx, color); break;
      case 'splitMaster':   this._drawSplitMaster(ctx, color); break;
      case 'parasite':      this._drawParasite(ctx, color); break;
      case 'devourer':      this._drawDevourer(ctx, color); break;
      case 'marksman':      this._drawMarksman(ctx, color); break;
      case 'turret':        this._drawTurret(ctx, color); break;
      case 'missileCar':    this._drawMissileCar(ctx, color); break;
      case 'laserTower':    this._drawLaserTower(ctx, color); break;
      case 'flyingSwarm':   this._drawFlyingSwarm(ctx, color); break;
      case 'bat':           this._drawBat(ctx, color); break;
      case 'ghost':         this._drawGhost(ctx, color); break;
      case 'dragon':        this._drawDragon(ctx, color); break;
      case 'titan':         this._drawTitan(ctx, color); break;
      case 'colossus':      this._drawColossus(ctx, color); break;
      case 'fortress':      this._drawFortress(ctx, color); break;
      case 'hive':          this._drawHive(ctx, color); break;
      case 'phantom':       this._drawStealthFighter(ctx, color); break;
      case 'mirror':        this._drawMirror(ctx, color); break;
      case 'magnet':        this._drawMagnet(ctx, color); break;
      case 'time':          this._drawTimeUnit(ctx, color); break;
      case 'voidEnemy':     this._drawVoidUnit(ctx, color); break;
      case 'chaos':         this._drawChaosUnit(ctx, color); break;
      case 'timeBomb':      this._drawTimeBomb(ctx, color); break;
      // 扩展敌机专属轮廓（ext_nen_*）—— 此前 22 个全落 default: _drawFighter，
      // 同屏只能靠颜色区分，玩家无法用轮廓识别威胁。
      case 'ext_nen_voidHunter':      this._drawVoidHunterExt(ctx, color); break;
      case 'ext_nen_shadowWeaver':    this._drawShadowWeaverExt(ctx, color); break;
      case 'ext_nen_annihilator':     this._drawAnnihilatorExt(ctx, color); break;
      case 'ext_nen_phaseRaider':     this._drawPhaseRaiderExt(ctx, color); break;
      case 'ext_nen_magCharger':      this._drawMagChargerExt(ctx, color); break;
      case 'ext_nen_hiveMother':      this._drawHiveMotherExt(ctx, color); break;
      case 'ext_nen_steelBulwark':    this._drawSteelBulwarkExt(ctx, color); break;
      case 'ext_nen_crystalGuard':    this._drawCrystalGuardExt(ctx, color); break;
      case 'ext_nen_fissionSpore':    this._drawFissionSporeExt(ctx, color); break;
      case 'ext_nen_lightHealer':     this._drawLightHealerExt(ctx, color); break;
      case 'ext_nen_shadowMoth':      this._drawShadowMothExt(ctx, color); break;
      case 'ext_nen_crystalSpiker':   this._drawCrystalSpikerExt(ctx, color); break;
      case 'ext_nen_wraithLantern':   this._drawWraithLanternExt(ctx, color); break;
      case 'ext_nen_splitSpider':     this._drawSplitSpiderExt(ctx, color); break;
      case 'ext_nen_soulVampire':     this._drawSoulVampireExt(ctx, color); break;
      case 'ext_nen_steelTurtle':     this._drawSteelTurtleExt(ctx, color); break;
      case 'ext_nen_masterSummoner':  this._drawMasterSummonerExt(ctx, color); break;
      case 'ext_nen_berserkWolf':     this._drawBerserkWolfExt(ctx, color); break;
      case 'ext_nen_ghostAssassin':   this._drawGhostAssassinExt(ctx, color); break;
      case 'ext_nen_teleportDemon':   this._drawTeleportDemonExt(ctx, color); break;
      case 'ext_nen_healButterfly':   this._drawHealButterflyExt(ctx, color); break;
      case 'ext_nen_auraBearer':      this._drawAuraBearerExt(ctx, color); break;
      default:            this._drawFighter(ctx, color, false); break;
    }

    // --- 状态效果动效覆盖 (v3.3/v3.4 零分配晶体/火焰/进化徽章/Boss技能预警) ---
    var _fxNow = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    var _fxT = _fxNow * 0.001;
    var _fxR = this.size;

    // v3.4 敌机进化徽章 & 技能蓄力前摇环
    if (!this.isBoss && this.evoRank >= 2) {
      ctx.save();
      ctx.fillStyle = this.evoBadgeColor || '#ffdd55';
      ctx.font = 'bold 9px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Lv.' + this.evoRank, 0, -_fxR - 11);
      if (this._enemyTelegraphTimer > 0) {
        ctx.strokeStyle = 'rgba(255, 90, 90, 0.85)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, _fxR * (1.2 + 0.25 * Math.sin(_fxT * 30)), 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // v3.4 Boss 十字激光预警线 & 奇点引力漩涡
    if (this.isBoss && this._bossLaserTelegraph > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 60, 120, ' + (0.45 + 0.4 * Math.sin(_fxT * 36)) + ')';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([8, 6]);
      var _lArms = (this.hp / this.maxHp <= 0.5) ? 6 : 4;
      for (var _la = 0; _la < _lArms; _la++) {
        var _lang = (this._bossLaserAngle || 0) + (_la / _lArms) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(_lang) * 460, Math.sin(_lang) * 460);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.restore();
    }
    if (this.isBoss && this._bossGravityTimer > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(185, 90, 255, 0.65)';
      ctx.lineWidth = 2;
      var _gR = _fxR * (1.5 + 0.5 * ((_fxT * 2) % 1));
      ctx.beginPath();
      ctx.arc(0, 0, _gR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    // v3.7 Boss 二阶段狂暴视觉光环
    if (this.isBoss && this._phase2Triggered) {
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 70, 100, ' + (0.42 + 0.25 * Math.sin(_fxT * 10)) + ')';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(0, 0, _fxR * 1.28 + Math.sin(_fxT * 8) * 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 1. 冰冻 / 冻毒：六棱冰晶囚笼 + 扫光高光 + 雪花顶饰 + 解冻微震
    if (this.frozenTimer > 0 || this._venomFreezeTimer > 0) {
      var _thawJitter = (this.frozenTimer > 0 && this.frozenTimer < 380) ? Math.sin(_fxT * 65) * 1.6 : 0;
      var _iceR = _fxR * 1.24;
      var _icePulse = 0.36 + 0.1 * Math.sin(_fxT * 5.5);
      ctx.save();
      ctx.translate(_thawJitter, 0);
      // 外层寒霜光环
      ctx.strokeStyle = this._venomFreezeTimer > 0 ? 'rgba(120, 255, 180, 0.75)' : 'rgba(140, 235, 255, 0.75)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, 0, _iceR * 1.12, 0, Math.PI * 2);
      ctx.stroke();
      // 六边形冰晶外壳
      ctx.fillStyle = this._venomFreezeTimer > 0 ? 'rgba(90, 220, 175, ' + _icePulse + ')' : 'rgba(110, 215, 255, ' + _icePulse + ')';
      ctx.strokeStyle = 'rgba(220, 250, 255, 0.92)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (var _hi = 0; _hi < 6; _hi++) {
        var _ha = (_hi / 6) * Math.PI * 2 - Math.PI / 2;
        var _hx = Math.cos(_ha) * _iceR;
        var _hy = Math.sin(_ha) * _iceR;
        if (_hi === 0) ctx.moveTo(_hx, _hy);
        else ctx.lineTo(_hx, _hy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 内部冰棱裂面与斜向扫光
      var _glint = ((_fxT * 1.4) % 1) * 2 - 1;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(_glint * _iceR * 0.5 - _iceR * 0.45, -_iceR * 0.55);
      ctx.lineTo(_glint * _iceR * 0.5 + _iceR * 0.45, _iceR * 0.55);
      ctx.stroke();
      // 6 瓣冰晶放射纹
      ctx.strokeStyle = 'rgba(210, 248, 255, 0.65)';
      ctx.lineWidth = 1;
      for (var _ci = 0; _ci < 6; _ci++) {
        var _ca = _ci * Math.PI / 3;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(_ca) * _iceR * 0.82, Math.sin(_ca) * _iceR * 0.82);
        ctx.stroke();
      }
      ctx.restore();
    } else if (this.slowTimer > 0) {
      // 减速：旋转霜环 + 4 枚环绕冰屑
      ctx.strokeStyle = 'rgba(120, 195, 255, 0.68)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, _fxR * 1.15, _fxT * 2.2, _fxT * 2.2 + Math.PI * 1.4);
      ctx.stroke();
      ctx.fillStyle = '#c8f4ff';
      for (var _sli = 0; _sli < 4; _sli++) {
        var _sla = _fxT * 2.5 + _sli * Math.PI * 0.5;
        ctx.fillRect(Math.cos(_sla) * _fxR * 1.15 - 1.5, Math.sin(_sla) * _fxR * 1.15 - 1.5, 3, 3);
      }
    }
    // 2. 中毒：毒雾环 + 4 颗上升脉冲毒泡
    if (this.poisonTimer > 0) {
      ctx.strokeStyle = 'rgba(90, 235, 80, 0.58)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, _fxR * 1.08, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(120, 255, 95, 0.78)';
      for (var _pi = 0; _pi < 4; _pi++) {
        var _phase = (_fxT * 1.6 + _pi * 0.25) % 1;
        var _px = Math.sin(_fxT * 3 + _pi * 1.7) * _fxR * 0.65;
        var _py = _fxR * 0.6 - _phase * _fxR * 1.6;
        ctx.beginPath();
        ctx.arc(_px, _py, 2.2 + (1 - _phase) * 1.6, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // 3. 灼烧：跃动多舌火冠
    if (this.burnTimer > 0) {
      for (var _fi = 0; _fi < 5; _fi++) {
        var _fa = -Math.PI + (_fi / 4) * Math.PI;
        var _fl = _fxR * (0.45 + 0.28 * Math.sin(_fxT * 14 + _fi * 1.9));
        var _bx = Math.cos(_fa) * _fxR * 0.75;
        var _by = Math.sin(_fa) * _fxR * 0.45;
        ctx.fillStyle = _fi % 2 === 0 ? 'rgba(255, 90, 20, 0.78)' : 'rgba(255, 205, 45, 0.85)';
        ctx.beginPath();
        ctx.moveTo(_bx - 3.5, _by);
        ctx.lineTo(_bx, _by - _fl);
        ctx.lineTo(_bx + 3.5, _by);
        ctx.closePath();
        ctx.fill();
      }
    }
    // 4. 睡眠：紫色休眠光环 + 漂浮 Z
    if (this._sleepTimer > 0) {
      ctx.strokeStyle = 'rgba(190, 150, 255, 0.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, _fxR * 1.12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = '#e5ccff';
      ctx.font = 'bold 11px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Z', _fxR * 0.55, -_fxR * 0.7 - Math.sin(_fxT * 4) * 3);
    }

    // --- 元素反应覆盖 ---
    // 电击(闪电): 黄色跃动电弧
    if (this._shockedTimer > 0 || this._shockTimer > 0) {
      ctx.strokeStyle = 'rgba(255, 245, 70, 0.85)';
      ctx.lineWidth = 1.6;
      var shockTime = _fxT * 12;
      for (var si = 0; si < 3; si++) {
        var sa = shockTime + si * 2.1;
        ctx.beginPath();
        ctx.moveTo(Math.cos(sa) * _fxR * 0.35, Math.sin(sa) * _fxR * 0.35);
        ctx.lineTo(Math.cos(sa + 0.45) * _fxR * 1.05, Math.sin(sa + 0.45) * _fxR * 1.05);
        ctx.lineTo(Math.cos(sa + 0.95) * _fxR * 0.55, Math.sin(sa + 0.95) * _fxR * 0.55);
        ctx.stroke();
      }
    }
    // 麻痹: 绿黄色动态电笼
    if (this._paralyzeTimer > 0) {
      ctx.strokeStyle = 'rgba(185, 255, 40, 0.85)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, _fxR * 1.18, 0, Math.PI * 2);
      ctx.stroke();
      for (var _pz = 0; _pz < 4; _pz++) {
        var _pa = _fxT * 9 + _pz * Math.PI * 0.5;
        ctx.beginPath();
        ctx.moveTo(Math.cos(_pa) * _fxR * 0.4, Math.sin(_pa) * _fxR * 0.4);
        ctx.lineTo(Math.cos(_pa + 0.3) * _fxR * 1.18, Math.sin(_pa + 0.3) * _fxR * 1.18);
        ctx.stroke();
      }
    }
    // v4.0 破甲状态：上方裂盾警示标识
    if (this._armorShredTimer > 0 && this._armorShredAmount > 0) { 
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 136, 68, 0.9)';
      ctx.lineWidth = 1.6;
      var _asR = _fxR * 1.12;
      ctx.beginPath();
      ctx.arc(0, 0, _asR, -Math.PI * 0.85, -Math.PI * 0.15);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, _asR, Math.PI * 0.15, Math.PI * 0.85);
      ctx.stroke();
      ctx.restore();
    }
    // v4.5 首领冰冻免疫窗口：淡冰蓝虚线抗性护盾环（2.6秒免控可读性）
    if (this.isBoss && this._freezeImmuneUntil && !(this.frozenTimer > 0) && Date.now() < this._freezeImmuneUntil) {
      ctx.save();
      ctx.strokeStyle = 'rgba(130, 225, 255, 0.65)';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.rotate(-_fxT * 1.1);
      ctx.beginPath();
      ctx.arc(0, 0, _fxR * 1.24, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
    // v3.3 战术悬赏目标：脉冲金色准星
    if (this._isBountyTarget) {
      var _bR = _fxR * (1.38 + 0.1 * Math.sin(_fxT * 7));
      ctx.save();
      ctx.rotate(_fxT * 1.4);
      ctx.strokeStyle = '#ffdd44';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, _bR, 0, Math.PI * 2);
      ctx.stroke();
      for (var _bi = 0; _bi < 4; _bi++) {
        var _ba = _bi * Math.PI * 0.5;
        ctx.beginPath();
        ctx.moveTo(Math.cos(_ba) * (_bR - 5), Math.sin(_ba) * (_bR - 5));
        ctx.lineTo(Math.cos(_ba) * (_bR + 5), Math.sin(_ba) * (_bR + 5));
        ctx.stroke();
      }
      ctx.restore();
    }
    // 致盲(蒸汽): 白色雾气覆盖
    if (this._blindTimer > 0) {
      ctx.fillStyle = 'rgba(220, 220, 255, 0.4)';
      ctx.beginPath();
      ctx.arc(0, 0, this.size * 1.2, 0, Math.PI * 2);
      ctx.fill();
    }
    // 易伤(碎裂): 冰裂纹线（确定性波形避免逐帧随机抖动）
    if (this._vulnerableTimer > 0) {
      ctx.strokeStyle = 'rgba(136, 255, 255, 0.72)';
      ctx.lineWidth = 1.1;
      for (var vi = 0; vi < 5; vi++) {
        var va = (vi / 5) * Math.PI * 2 + this.size;
        var vlen = this.size * (0.55 + 0.4 * Math.abs(Math.sin(_fxT * 6 + vi * 1.7)));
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

    // --- BOSS 危险区域警示圈(毒雾/虚空): 世界坐标绘制,纯视觉,不进入实体坐标系 ---
    this._drawHazards(ctx);
  }

  // ---------------------------------------------------------------------------
  // 精英词缀视觉指示
  //
  // 13 种词缀原先共用一个 3px 圆点、只靠颜色区分, 玩家看到一个红点无法判断
  // 那是「狂暴(射速×2)」还是「吸血(每次开火回血)」——都是红色。这里改为按
  // 威胁语义分组的形状:
  //   进攻(狂暴/迅捷)   上三角  —— 更疼、更快, 要优先清
  //   防御(护盾/坚韧)   外方框  —— 更耐打, 需要持续输出
  //   持续(再生/吸血/治愈) 十字    —— 会回血, 拖不得
  //   威胁(易爆/反射)   菱形    —— 靠近会吃亏
  //   位移(传送/幽灵)   双弧    —— 会突然出现在别处 / 难命中
  //   分裂(分裂)       双三角   —— 死后还会分裂
  //   增益(光环)       同心环   —— 强化周围敌人
  //
  // 全部为静态矢量, 无渐变、无粒子、无每帧分配; 动画相位来自实体自身的
  // moveTimer, 不读取系统时钟。
  // ---------------------------------------------------------------------------
  _drawAffixIndicators(ctx) {
    const count = this.affixes.length;
    if (count === 0) return;
    const time = this.moveTimer * 0.003;
    const radius = this.size * 1.3;
    // 指示器跟随实体自身透明度: 隐身单位保留可追踪的淡标记,
    // 而不是被一个全亮的词缀图标直接暴露位置。
    const baseAlpha = (typeof this.alpha === 'number' && this.alpha >= 0 && this.alpha < 1) ? this.alpha : 1;

    // 独立 save/restore: 不把 globalAlpha 泄漏给后续绘制(如 Boss 阶段光环)
    ctx.save();

    for (let i = 0; i < count; i++) {
      const affix = this.affixes[i];
      const angle = (Math.PI * 2 / count) * i + time;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;

      // 呼吸仅改 alpha, 不重建路径
      ctx.globalAlpha = baseAlpha * (0.8 + Math.sin(time * 2) * 0.2);
      ctx.fillStyle = affix.color;
      ctx.strokeStyle = affix.color;
      ctx.lineWidth = 1.2;

      const glyph = _affixGlyph(affix.id);
      const s = 3.2; // 标记基准半径

      switch (glyph) {
        case 'attack': // 上三角: 进攻性强化
          ctx.beginPath();
          ctx.moveTo(x, y - s);
          ctx.lineTo(x + s * 0.92, y + s * 0.72);
          ctx.lineTo(x - s * 0.92, y + s * 0.72);
          ctx.closePath();
          ctx.fill();
          break;

        case 'guard': // 外方框: 防御性强化
          ctx.beginPath();
          ctx.rect(x - s * 0.8, y - s * 0.8, s * 1.6, s * 1.6);
          ctx.lineWidth = 1.6;
          ctx.stroke();
          break;

        case 'sustain': // 竖线+横杠: 自身回血(单十字, 细)
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(x - s, y);
          ctx.lineTo(x + s, y);
          ctx.moveTo(x, y - s);
          ctx.lineTo(x, y + s);
          ctx.stroke();
          break;

        case 'healGroup': // 三叉+外环: 治疗友军(群体), 与自身回血区分
          ctx.lineWidth = 1.6;
          for (let k = -1; k <= 1; k++) {
            ctx.beginPath();
            ctx.moveTo(x + k * s * 0.72, y - s * 0.85);
            ctx.lineTo(x + k * s * 0.72, y + s * 0.85);
            ctx.stroke();
          }
          ctx.beginPath();
          ctx.arc(x, y, s * 1.15, 0, Math.PI * 2);
          ctx.lineWidth = 1.1;
          ctx.stroke();
          break;

        case 'drain': // 斜十字+下钩: 吸血(伤害转回复), 与正向回血形状错开
          ctx.lineWidth = 1.8;
          ctx.beginPath();
          ctx.moveTo(x - s * 0.8, y - s * 0.8);
          ctx.lineTo(x + s * 0.8, y + s * 0.8);
          ctx.moveTo(x + s * 0.8, y - s * 0.8);
          ctx.lineTo(x - s * 0.8, y + s * 0.8);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(x + s * 0.1, y + s * 0.2);
          ctx.lineTo(x + s * 0.1, y + s * 1.1);
          ctx.stroke();
          break;

        case 'hazard': // 菱形: 靠近会吃亏
          ctx.beginPath();
          ctx.moveTo(x, y - s * 1.1);
          ctx.lineTo(x + s * 0.85, y);
          ctx.lineTo(x, y + s * 1.1);
          ctx.lineTo(x - s * 0.85, y);
          ctx.closePath();
          ctx.fill();
          break;

        case 'move': // 双弧: 位移 / 难命中
          ctx.lineWidth = 1.5;
          for (let k = 0; k < 2; k++) {
            ctx.beginPath();
            ctx.arc(x - s * 0.45 + k * s * 0.9, y, s * 0.8, -Math.PI * 0.55, Math.PI * 0.55);
            ctx.stroke();
          }
          break;

        case 'split': // 一大一小双三角: 死后分裂
          ctx.beginPath();
          ctx.moveTo(x - s * 0.35, y - s);
          ctx.lineTo(x + s * 0.55, y + s * 0.15);
          ctx.lineTo(x - s * 1.05, y + s * 0.15);
          ctx.closePath();
          ctx.fill();
          ctx.beginPath();
          ctx.moveTo(x + s * 1.05, y + s * 1.05);
          ctx.lineTo(x + s * 1.65, y + s * 1.05);
          ctx.lineTo(x + s * 1.35, y + s * 0.35);
          ctx.closePath();
          ctx.fill();
          break;

        case 'aura': // 同心环: 强化周围
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          ctx.arc(x, y, s * 0.55, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(x, y, s * 1.15, 0, Math.PI * 2);
          ctx.stroke();
          break;

        default: // 未知词缀: 回退圆点, 保证向前兼容
          ctx.beginPath();
          ctx.arc(x, y, s * 0.9, 0, Math.PI * 2);
          ctx.fill();
          break;
      }

      // 词缀名称: 只在足够大的单位上绘制, 避免弹幕里有小字噪点
      if (this.size > 15) {
        ctx.fillStyle = affix.color;
        ctx.font = '8px Arial';
        ctx.textAlign = 'center';
        ctx.fillText(affix.name, x, y - 6);
      }
    }

    ctx.restore();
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

    // Keep a faint trackable outline during the cloak phase so the special
    // enemy remains readable without losing its stealth visual.
    ctx.save();
    ctx.globalAlpha = Math.max(ctx.globalAlpha, 0.32);
    // 传送效果 - 虚线环
    ctx.setLineDash([4, 4]);
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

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
    ctx.save();
    ctx.globalAlpha *= 0.75;
    ctx.fill();
    ctx.restore();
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

  // 'splitMaster': 多级分裂者 - 三层可断裂舱段 + 预裂纹, 一眼看出会分裂
  _drawSplitMaster(ctx, color) {
    const r = this.size;
    const pulse = 0.94 + Math.sin(this.moveTimer * 0.008) * 0.06;
    const levels = Math.max(1, this.splitLevels || 1);

    // 主体: 六角舱段(纵向分层, 层数提示分裂级数)
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = Math.max(1, r * 0.07);
    for (let i = 0; i < 3; i++) {
      const cy = (i - 1) * r * 0.52;
      const w = r * (0.66 - i * 0.1) * pulse;
      ctx.beginPath();
      ctx.moveTo(0, cy - r * 0.34);
      ctx.lineTo(w, cy);
      ctx.lineTo(0, cy + r * 0.34);
      ctx.lineTo(-w, cy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // 预裂纹: 段间横向断口(分裂越多越亮)
    ctx.strokeStyle = levels > 1 ? 'rgba(255,230,255,0.85)' : 'rgba(255,255,255,0.4)';
    ctx.lineWidth = Math.max(1, r * 0.06);
    for (let i = 0; i < 2; i++) {
      const cy = (i === 0 ? -0.52 : 0.52) * r;
      ctx.beginPath();
      ctx.moveTo(-r * 0.4, cy);
      ctx.lineTo(r * 0.4, cy);
      ctx.stroke();
    }

    // 分裂级数标记: 顶部小三角数量
    ctx.fillStyle = '#ffd0ee';
    for (let i = 0; i < Math.min(levels, 4); i++) {
      const a = -Math.PI / 2 + (i - (Math.min(levels, 4) - 1) / 2) * 0.42;
      const dx = Math.cos(a) * r * 1.05;
      const dy = Math.sin(a) * r * 1.05;
      ctx.beginPath();
      ctx.moveTo(dx, dy - r * 0.12);
      ctx.lineTo(dx + r * 0.11, dy + r * 0.09);
      ctx.lineTo(dx - r * 0.11, dy + r * 0.09);
      ctx.closePath();
      ctx.fill();
    }
  }

  // 'marksman': 神射手 - 长轨炮管 + 瞄准镜环, 静止站桩狙击定位
  _drawMarksman(ctx, color) {
    const r = this.size;
    const player = window.game ? window.game.player : null;

    // 机体: 窄后座 + 长炮管(朝下指向玩家方向)
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = Math.max(1, r * 0.06);
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.85);
    ctx.lineTo(r * 0.62, -r * 0.1);
    ctx.lineTo(r * 0.34, r * 0.42);
    ctx.lineTo(-r * 0.34, r * 0.42);
    ctx.lineTo(-r * 0.62, -r * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 炮管
    ctx.fillStyle = '#d9e8ff';
    ctx.fillRect(-r * 0.1, r * 0.32, r * 0.2, r * 1.15);
    ctx.fillStyle = '#a9c4e8';
    ctx.fillRect(-r * 0.17, r * 1.28, r * 0.34, r * 0.2);

    // 瞄准镜环(固定在机身上, 静态)
    ctx.strokeStyle = '#ffe08a';
    ctx.lineWidth = Math.max(1, r * 0.09);
    ctx.beginPath();
    ctx.arc(0, -r * 0.24, r * 0.26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.4, -r * 0.24);
    ctx.lineTo(r * 0.4, -r * 0.24);
    ctx.stroke();

    // 极细瞄准虚线(仅在有目标时, 与 bomber 的长虚线区分: 更短更淡)
    if (player && player.active) {
      const dx = player.x - this.x;
      const dy = player.y - this.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 0) {
        const len = Math.min(dist * 0.45, 90);
        ctx.strokeStyle = 'rgba(255,120,120,0.35)';
        ctx.lineWidth = 0.8;
        ctx.setLineDash([2, 6]);
        ctx.beginPath();
        ctx.moveTo(0, r * 1.35);
        ctx.lineTo((dx / dist) * len, r * 1.35 + (dy / dist) * len);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  // 'flyingSwarm': 飞行蜂群 - 紧密的三机纵列小群(区别于 4 机环形无人机群)
  _drawFlyingSwarm(ctx, color) {
    const r = Math.max(3, this.size);
    const buzz = Math.sin(this.moveTimer * 0.02 + this.swarmPhase) * 0.5;
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = Math.max(0.4, r * 0.12);

    for (let i = 0; i < 3; i++) {
      const t = i - 1;
      const cx = t * r * 0.85 + buzz * r * 0.4;
      const cy = Math.abs(t) * r * 0.55;
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.8);
      ctx.lineTo(cx + r * 0.46, cy + r * 0.42);
      ctx.lineTo(cx, cy + r * 0.12);
      ctx.lineTo(cx - r * 0.46, cy + r * 0.42);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 振翅: 两片快速抖动的横翼
      const flap = r * (0.5 + 0.28 * Math.sin(this.moveTimer * 0.05 + i));
      ctx.beginPath();
      ctx.moveTo(cx - flap, cy - r * 0.05);
      ctx.lineTo(cx, cy + r * 0.1);
      ctx.lineTo(cx + flap, cy - r * 0.05);
      ctx.stroke();
    }
  }

  // 'timeBomb': 定时炸弹 - 引信刻度环 + 中央危险符, 剩余引信越短环越亮
  _drawTimeBomb(ctx, color) {
    const r = this.size;
    const fuseTotal = (this.timeBombDelay || 2000);
    // 已引爆(血量归零后进入延时爆炸)时引信环全亮并加速脉动
    const armed = this.hp <= 0;
    const pulse = armed ? (0.5 + 0.5 * Math.sin(this.moveTimer * 0.03)) : 0.3;

    // 弹体: 圆角六边
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = Math.max(1, r * 0.08);
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 6 + i * Math.PI / 3;
      const px = Math.cos(a) * r * 0.86;
      const py = Math.sin(a) * r * 0.86;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 引信刻度环: 12 格, 前段亮
    const lit = Math.round(12 * (armed ? pulse : 0.25));
    for (let i = 0; i < 12; i++) {
      const a = -Math.PI / 2 + (i / 12) * Math.PI * 2;
      ctx.strokeStyle = i < lit ? '#ffe066' : 'rgba(255,255,255,0.25)';
      ctx.lineWidth = Math.max(1, r * 0.1);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.98, Math.sin(a) * r * 0.98);
      ctx.lineTo(Math.cos(a) * r * 1.16, Math.sin(a) * r * 1.16);
      ctx.stroke();
    }

    // 中央危险符: 三角形感叹号
    ctx.fillStyle = armed ? '#fff3a8' : '#ffd166';
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.36);
    ctx.lineTo(r * 0.34, r * 0.3);
    ctx.lineTo(-r * 0.34, r * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#3a2200';
    ctx.fillRect(-r * 0.06, -r * 0.14, r * 0.12, r * 0.26);
    ctx.fillRect(-r * 0.06, r * 0.16, r * 0.12, r * 0.08);

    // 引信时长指示(小圆点数量 = 剩余秒数, 上限 4)
    const dots = Math.min(4, Math.max(0, Math.ceil(fuseTotal / 1000)));
    ctx.fillStyle = '#ffef9c';
    for (let i = 0; i < dots; i++) {
      const px = (i - (dots - 1) / 2) * r * 0.3;
      ctx.beginPath();
      ctx.arc(px, r * 1.32, r * 0.08, 0, Math.PI * 2);
      ctx.fill();
    }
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

  // 六翼护卫机：外置盾翼与中央舰桥形成清晰的防御型轮廓。
  _drawGuardian(ctx, color) {
    const r = this.size;
    ctx.fillStyle = color;
    ctx.strokeStyle = 'rgba(230,250,255,0.72)';
    ctx.lineWidth = Math.max(1, r * 0.07);
    for (let side = -1; side <= 1; side += 2) {
      ctx.beginPath();
      ctx.moveTo(side * r * 0.2, -r * 0.65);
      ctx.lineTo(side * r * 1.05, -r * 0.25);
      ctx.lineTo(side * r * 1.3, r * 0.15);
      ctx.lineTo(side * r * 0.8, r * 0.55);
      ctx.lineTo(side * r * 0.32, r * 0.25);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#d9fbff';
      ctx.beginPath(); ctx.arc(side * r * 0.88, r * 0.05, r * 0.1, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = color;
    }
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.15); ctx.lineTo(r * 0.38, -r * 0.35);
    ctx.lineTo(r * 0.3, r * 0.75); ctx.lineTo(0, r * 0.95);
    ctx.lineTo(-r * 0.3, r * 0.75); ctx.lineTo(-r * 0.38, -r * 0.35);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    this._drawCockpit(ctx, 0, -r * 0.18, r * 0.2);
    if (this.shieldHp > 0 && !this.shieldDepleted) {
      ctx.strokeStyle = this.shieldColor || '#8cf6ff';
      ctx.globalAlpha *= 0.35 + 0.45 * (this.shieldHp / Math.max(1, this.shieldMaxHp));
      ctx.lineWidth = Math.max(1, r * 0.06);
      ctx.beginPath(); ctx.arc(0, 0, r * 1.48, -0.85, Math.PI + 0.85); ctx.stroke();
      ctx.globalAlpha /= Math.max(0.01, 0.35 + 0.45 * (this.shieldHp / Math.max(1, this.shieldMaxHp)));
    }
  }

  // 召唤师：核心配合三枚不同轨道的召唤舱，直接表现支援/召唤定位。
  _drawSummoner(ctx, color) {
    const r = this.size;
    const phase = this.moveTimer * 0.0015;
    ctx.strokeStyle = 'rgba(255,235,170,0.7)'; ctx.lineWidth = Math.max(1, r * 0.055);
    ctx.beginPath(); ctx.ellipse(0, 0, r * 1.18, r * 0.58, 0, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 3; i++) {
      const a = phase + i * Math.PI * 2 / 3;
      const x = Math.cos(a) * r * 0.95, y = Math.sin(a) * r * 0.55;
      ctx.fillStyle = '#ffe08a'; ctx.beginPath(); ctx.arc(x, y, r * 0.16, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, r * 0.045);
      ctx.beginPath(); ctx.moveTo(x * 0.62, y * 0.62); ctx.lineTo(x, y); ctx.stroke();
    }
    ctx.fillStyle = color; ctx.beginPath();
    ctx.moveTo(0, -r); ctx.lineTo(r * 0.55, -r * 0.15); ctx.lineTo(r * 0.42, r * 0.72);
    ctx.lineTo(0, r * 0.95); ctx.lineTo(-r * 0.42, r * 0.72); ctx.lineTo(-r * 0.55, -r * 0.15);
    ctx.closePath(); ctx.fill();
    this._drawCockpit(ctx, 0, -r * 0.12, r * 0.22);
  }

  // 泰坦：长矛舰首与双侧重炮，和扁宽轰炸机明确区分。
  _drawTitan(ctx, color) {
    const r = this.size;
    ctx.fillStyle = color; ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = Math.max(1, r * 0.06);
    ctx.beginPath(); ctx.moveTo(0, -r * 1.55); ctx.lineTo(r * 0.5, -r * 0.25);
    ctx.lineTo(r * 0.62, r * 0.65); ctx.lineTo(0, r); ctx.lineTo(-r * 0.62, r * 0.65);
    ctx.lineTo(-r * 0.5, -r * 0.25); ctx.closePath(); ctx.fill(); ctx.stroke();
    for (let side = -1; side <= 1; side += 2) {
      ctx.fillStyle = '#394653'; ctx.fillRect(side * r * 0.48 - r * 0.12, -r * 0.05, r * 0.24, r * 0.78);
      ctx.fillStyle = '#ffca62'; ctx.beginPath(); ctx.arc(side * r * 0.6, r * 0.65, r * 0.11, 0, Math.PI * 2); ctx.fill();
      this._drawEngineGlow(ctx, side * r * 0.34, r * 0.84, r * 0.12, '#ff8844');
    }
    this._drawCockpit(ctx, 0, -r * 0.42, r * 0.18);
  }

  // 巨像：六角重甲与分层装甲板，弱点核心随着受损显露。
  _drawColossus(ctx, color) {
    const r = this.size, hpRatio = Math.max(0, Math.min(1, this.hp / Math.max(1, this.maxHp)));
    ctx.fillStyle = '#26313b'; ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, r * 0.09);
    ctx.beginPath(); ctx.moveTo(0, -r * 1.2); ctx.lineTo(r * 0.92, -r * 0.62);
    ctx.lineTo(r * 1.02, r * 0.42); ctx.lineTo(r * 0.48, r * 1.05);
    ctx.lineTo(-r * 0.48, r * 1.05); ctx.lineTo(-r * 1.02, r * 0.42);
    ctx.lineTo(-r * 0.92, -r * 0.62); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = color;
    for (let side = -1; side <= 1; side += 2) {
      ctx.beginPath(); ctx.moveTo(side * r * 0.12, -r * 0.62); ctx.lineTo(side * r * 0.72, -r * 0.42);
      ctx.lineTo(side * r * 0.82, r * 0.12); ctx.lineTo(side * r * 0.2, r * 0.05); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = hpRatio < 0.35 ? '#ff6048' : '#ffd66e';
    ctx.beginPath(); ctx.arc(0, r * 0.35, r * (0.17 + (1 - hpRatio) * 0.08), 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = Math.max(1, r * 0.045);
    ctx.beginPath(); ctx.moveTo(-r * 0.55, r * 0.68); ctx.lineTo(0, r * 0.9); ctx.lineTo(r * 0.55, r * 0.68); ctx.stroke();
  }

  // Fortress：多层炮台+十字炮口，静态几何绘制，不创建逐帧渐变或粒子。
  _drawFortress(ctx, color) {
    const r = this.size;
    ctx.fillStyle = '#3d4650'; ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = Math.max(1, r * 0.06);
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = Math.PI / 8 + i * Math.PI / 4, x = Math.cos(a) * r, y = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = color; ctx.fillRect(-r * 0.16, -r * 0.95, r * 0.32, r * 0.82);
    ctx.fillRect(-r * 0.78, -r * 0.12, r * 0.34, r * 0.72);
    ctx.fillRect(r * 0.44, -r * 0.12, r * 0.34, r * 0.72);
    ctx.strokeStyle = '#ffe7a0'; ctx.lineWidth = Math.max(1, r * 0.07);
    ctx.beginPath(); ctx.arc(0, 0, r * 0.36, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#ffcf66'; ctx.beginPath(); ctx.arc(0, 0, r * 0.15, 0, Math.PI * 2); ctx.fill();
  }

  // Hive：蜂巢母舰以六个孵化舱取代 carrier 的轨道小飞机。
  _drawHive(ctx, color) {
    const r = this.size, pulse = 0.92 + Math.sin(this.moveTimer * 0.006) * 0.06;
    ctx.fillStyle = '#323b2c'; ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, r * 0.06);
    ctx.beginPath(); ctx.ellipse(0, 0, r * 0.72 * pulse, r * 0.96 * pulse, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3 + Math.PI / 6, x = Math.cos(a) * r * 0.92, y = Math.sin(a) * r * 0.92;
      ctx.fillStyle = i % 2 ? '#d9b65a' : color;
      ctx.beginPath(); ctx.moveTo(x, y - r * 0.17); ctx.lineTo(x + r * 0.15, y);
      ctx.lineTo(x, y + r * 0.17); ctx.lineTo(x - r * 0.15, y); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(255,235,160,0.4)'; ctx.beginPath(); ctx.moveTo(x * 0.65, y * 0.65); ctx.lineTo(x, y); ctx.stroke();
    }
    ctx.fillStyle = '#ffdf73'; ctx.beginPath(); ctx.arc(0, 0, r * 0.25 * pulse, 0, Math.PI * 2); ctx.fill();
  }

  // 钢铁巨兽：横向重装舰体与四门外露炮管，轮廓和普通轰炸机区分。
  _drawBossTank(ctx, color) {
    const r = this.size;
    ctx.fillStyle = '#333b49'; ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, r * 0.075);
    ctx.beginPath(); ctx.moveTo(-r * 0.52, -r); ctx.lineTo(r * 0.52, -r);
    ctx.lineTo(r, -r * 0.38); ctx.lineTo(r * 0.88, r * 0.62);
    ctx.lineTo(r * 0.5, r); ctx.lineTo(-r * 0.5, r);
    ctx.lineTo(-r * 0.88, r * 0.62); ctx.lineTo(-r, -r * 0.38); ctx.closePath(); ctx.fill(); ctx.stroke();
    for (let side = -1; side <= 1; side += 2) {
      ctx.fillStyle = '#778397'; ctx.fillRect(side * r * 0.72 - r * 0.11, -r * 0.55, r * 0.22, r * 1.25);
      ctx.fillStyle = '#ffcb70'; ctx.fillRect(side * r * 0.74 - r * 0.07, -r * 0.78, r * 0.14, r * 0.22);
      ctx.fillStyle = '#8995a8'; ctx.fillRect(side * r * 0.32 - r * 0.12, r * 0.15, r * 0.24, r * 0.5);
    }
    ctx.fillStyle = '#202633'; ctx.fillRect(-r * 0.23, -r * 0.55, r * 0.46, r * 0.9);
    ctx.fillStyle = '#a8d8ff'; ctx.beginPath(); ctx.arc(0, -r * 0.12, r * 0.2, 0, Math.PI * 2); ctx.fill();
  }

  // 虚空领主：折角暗核与三道裂隙环，首领核心清晰而不依赖渐变。
  _drawBossVoid(ctx, color) {
    const r = this.size, spin = this.moveTimer * 0.00035;
    ctx.fillStyle = '#160d28'; ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, r * 0.07);
    ctx.beginPath(); ctx.moveTo(0, -r * 1.25); ctx.lineTo(r * 0.9, -r * 0.35);
    ctx.lineTo(r * 0.62, r * 0.85); ctx.lineTo(0, r * 1.12);
    ctx.lineTo(-r * 0.62, r * 0.85); ctx.lineTo(-r * 0.9, -r * 0.35); ctx.closePath(); ctx.fill(); ctx.stroke();
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = i === 1 ? '#b08aff' : 'rgba(160,110,255,0.65)';
      ctx.lineWidth = Math.max(1.5, r * 0.045);
      ctx.beginPath(); ctx.ellipse(0, 0, r * (0.42 + i * 0.2), r * (0.2 + i * 0.11), spin + i, 0.15, Math.PI * 1.8); ctx.stroke();
    }
    ctx.fillStyle = '#05030a'; ctx.beginPath(); ctx.arc(0, 0, r * 0.28, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#d6b8ff'; ctx.beginPath(); ctx.arc(0, 0, r * 0.1, 0, Math.PI * 2); ctx.fill();
  }

  // 钢铁巨像：分层六角盾甲与暴露的低血量核心。
  _drawBossSteelColossus(ctx, color) {
    const r = this.size, hp = Math.max(0, Math.min(1, this.hp / Math.max(1, this.maxHp)));
    ctx.fillStyle = '#252e3a'; ctx.strokeStyle = '#bac8d9'; ctx.lineWidth = Math.max(2, r * 0.08);
    ctx.beginPath(); ctx.moveTo(0, -r * 1.25); ctx.lineTo(r, -r * 0.72); ctx.lineTo(r * 1.08, r * 0.38);
    ctx.lineTo(r * 0.62, r * 1.08); ctx.lineTo(-r * 0.62, r * 1.08); ctx.lineTo(-r * 1.08, r * 0.38);
    ctx.lineTo(-r, -r * 0.72); ctx.closePath(); ctx.fill(); ctx.stroke();
    for (let side = -1; side <= 1; side += 2) {
      ctx.fillStyle = side < 0 ? '#586779' : '#435164';
      ctx.beginPath(); ctx.moveTo(side * r * 0.08, -r * 0.65); ctx.lineTo(side * r * 0.78, -r * 0.48);
      ctx.lineTo(side * r * 0.82, r * 0.1); ctx.lineTo(side * r * 0.2, r * 0.25); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, r * 0.04);
      ctx.beginPath(); ctx.moveTo(side * r * 0.92, -r * 0.2); ctx.lineTo(side * r * 1.02, r * 0.35); ctx.stroke();
    }
    ctx.fillStyle = hp < 0.3 ? '#ff4b45' : '#ffca68';
    ctx.beginPath(); ctx.arc(0, r * 0.4, r * (0.22 + (1 - hp) * 0.08), 0, Math.PI * 2); ctx.fill();
  }

  // 暗影刺客：细长双刃与残影切线，强调高速突进和隐身威胁。
  _drawBossShadowAssassin(ctx, color) {
    const r = this.size, lean = Math.sin(this.moveTimer * 0.008) * r * 0.12;
    ctx.strokeStyle = 'rgba(170,150,255,0.42)'; ctx.lineWidth = Math.max(2, r * 0.12);
    for (let i = 1; i <= 2; i++) {
      ctx.beginPath(); ctx.moveTo(-lean * i, -r * 1.25 + i * r * 0.12); ctx.lineTo(lean * i, r * 1.2 - i * r * 0.12); ctx.stroke();
    }
    ctx.fillStyle = '#171729'; ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, r * 0.06);
    ctx.beginPath(); ctx.moveTo(lean, -r * 1.45); ctx.lineTo(r * 0.38, -r * 0.25);
    ctx.lineTo(r * 0.86, r * 0.72); ctx.lineTo(r * 0.2, r * 0.48); ctx.lineTo(0, r * 1.2);
    ctx.lineTo(-r * 0.2, r * 0.48); ctx.lineTo(-r * 0.86, r * 0.72); ctx.lineTo(-r * 0.38, -r * 0.25);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#f1eaff'; ctx.beginPath(); ctx.ellipse(0, -r * 0.28, r * 0.1, r * 0.24, 0, 0, Math.PI * 2); ctx.fill();
  }

  // 元素领主：四枚不同颜色的元素核心围绕棱角舰体排列。
  _drawBossElementLord(ctx, color) {
    const r = this.size, colors = ['#ff744e', '#75dcff', '#ffe45c', '#b780ff'];
    ctx.fillStyle = '#342343'; ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, r * 0.065);
    ctx.beginPath(); ctx.moveTo(0, -r * 1.1); ctx.lineTo(r * 0.72, -r * 0.25);
    ctx.lineTo(r * 0.62, r * 0.78); ctx.lineTo(0, r * 1.05); ctx.lineTo(-r * 0.62, r * 0.78);
    ctx.lineTo(-r * 0.72, -r * 0.25); ctx.closePath(); ctx.fill(); ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const a = this.moveTimer * 0.0004 + i * Math.PI / 2, x = Math.cos(a) * r * 0.9, y = Math.sin(a) * r * 0.9;
      ctx.strokeStyle = colors[i]; ctx.lineWidth = Math.max(1.5, r * 0.04);
      ctx.beginPath(); ctx.moveTo(x * 0.28, y * 0.28); ctx.lineTo(x, y); ctx.stroke();
      ctx.fillStyle = colors[i]; ctx.beginPath(); ctx.moveTo(x, y - r * 0.13); ctx.lineTo(x + r * 0.13, y);
      ctx.lineTo(x, y + r * 0.13); ctx.lineTo(x - r * 0.13, y); ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = '#fff4be'; ctx.beginPath(); ctx.arc(0, 0, r * 0.2, 0, Math.PI * 2); ctx.fill();
  }

  // 虫巢母体：八个卵舱与中心母核，明显区别普通六舱蜂巢。
  _drawBossHiveMother(ctx, color) {
    const r = this.size, pulse = 0.96 + Math.sin(this.moveTimer * 0.004) * 0.04;
    ctx.fillStyle = '#29351e'; ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, r * 0.07);
    ctx.beginPath(); ctx.ellipse(0, 0, r * 0.64 * pulse, r * 0.88 * pulse, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, x = Math.cos(a) * r * 0.92, y = Math.sin(a) * r * 0.92;
      ctx.strokeStyle = 'rgba(226,245,160,0.48)'; ctx.lineWidth = Math.max(1, r * 0.035);
      ctx.beginPath(); ctx.moveTo(x * 0.48, y * 0.48); ctx.lineTo(x, y); ctx.stroke();
      ctx.fillStyle = i % 2 ? '#b9cc62' : '#e4bd54';
      ctx.beginPath(); ctx.ellipse(x, y, r * 0.17, r * 0.23, a, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#f6d875'; ctx.strokeStyle = '#4c5c2d'; ctx.lineWidth = Math.max(2, r * 0.05);
    ctx.beginPath(); ctx.arc(0, 0, r * 0.3 * pulse, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  // 时间领主：可读的时钟环与双指针，直观提示减速/回溯机制。
  _drawBossTimeLord(ctx, color) {
    const r = this.size, phase = this.moveTimer * 0.001;
    ctx.fillStyle = '#332d21'; ctx.strokeStyle = color; ctx.lineWidth = Math.max(2, r * 0.07);
    ctx.beginPath(); ctx.moveTo(0, -r * 0.96); ctx.lineTo(r * 0.68, -r * 0.52);
    ctx.lineTo(r * 0.9, r * 0.28); ctx.lineTo(r * 0.42, r * 0.86);
    ctx.lineTo(-r * 0.42, r * 0.86); ctx.lineTo(-r * 0.9, r * 0.28);
    ctx.lineTo(-r * 0.68, -r * 0.52); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#ffe8a1'; ctx.lineWidth = Math.max(1.5, r * 0.045);
    ctx.beginPath(); ctx.arc(0, 0, r * 0.52, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4, x1 = Math.cos(a) * r * 0.42, y1 = Math.sin(a) * r * 0.42;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(Math.cos(a) * r * 0.52, Math.sin(a) * r * 0.52); ctx.stroke();
    }
    ctx.strokeStyle = '#fff5cf'; ctx.lineWidth = Math.max(2, r * 0.06);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(phase) * r * 0.38, Math.sin(phase) * r * 0.38);
    ctx.moveTo(0, 0); ctx.lineTo(Math.cos(-phase * 0.5) * r * 0.24, Math.sin(-phase * 0.5) * r * 0.24); ctx.stroke();
    ctx.fillStyle = '#fff0a8'; ctx.beginPath(); ctx.arc(0, 0, r * 0.1, 0, Math.PI * 2); ctx.fill();
  }

  // v3.2 机甲敌人专属轮廓（双肩甲 + 发光目镜 + 机械躯干，纯矢量零分配）
  _drawMechUnit(ctx, color, style) {
    const r = this.size;
    const pulse = 0.5 + 0.5 * Math.sin((this.moveTimer || 0) * 0.008);
    // 主装甲躯干（八边形机甲胸甲）
    ctx.fillStyle = '#242b38';
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(-r * 0.45, -r * 0.78);
    ctx.lineTo(r * 0.45, -r * 0.78);
    ctx.lineTo(r * 0.76, -r * 0.2);
    ctx.lineTo(r * 0.52, r * 0.78);
    ctx.lineTo(-r * 0.52, r * 0.78);
    ctx.lineTo(-r * 0.76, -r * 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // 双肩炮舱 / 护肩甲
    ctx.fillStyle = color;
    if (style === 'aegis') {
      // 重盾机人：前置弧形能量护盾
      ctx.strokeStyle = '#88eeff';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(0, r * 0.12, r * 1.02, Math.PI * 0.18, Math.PI * 0.82);
      ctx.stroke();
      ctx.fillRect(-r * 0.92, -r * 0.45, r * 0.32, r * 0.75);
      ctx.fillRect(r * 0.60, -r * 0.45, r * 0.32, r * 0.75);
    } else if (style === 'sniper') {
      // 磁轨狙击机：长轨炮管 + 瞄准环
      ctx.fillRect(-r * 0.14, 0, r * 0.28, r * 1.25);
      ctx.strokeStyle = '#ff99ff';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, r * 1.1, r * 0.24, 0, Math.PI * 2);
      ctx.stroke();
    } else if (style === 'striker') {
      // 突袭机甲：前掠利刃翼
      ctx.beginPath();
      ctx.moveTo(-r * 0.65, -r * 0.3); ctx.lineTo(-r * 1.15, r * 0.55); ctx.lineTo(-r * 0.55, r * 0.35); ctx.closePath(); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(r * 0.65, -r * 0.3); ctx.lineTo(r * 1.15, r * 0.55); ctx.lineTo(r * 0.55, r * 0.35); ctx.closePath(); ctx.fill();
    } else if (style === 'carrier') {
      // 蜂巢机母：两侧无人机停机坪
      ctx.fillRect(-r * 1.05, -r * 0.35, r * 0.34, r * 0.85);
      ctx.fillRect(r * 0.71, -r * 0.35, r * 0.34, r * 0.85);
      ctx.fillStyle = '#aaffee';
      ctx.fillRect(-r * 0.96, -r * 0.1, r * 0.16, r * 0.35);
      ctx.fillRect(r * 0.80, -r * 0.1, r * 0.16, r * 0.35);
    } else if (style === 'berserker') {
      // 狂暴熔炉机：双熔炉肩罐 + 过热核心
      ctx.fillStyle = pulse > 0.5 ? '#ffaa33' : '#ff3322';
      ctx.beginPath(); ctx.arc(-r * 0.78, -r * 0.1, r * 0.32, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(r * 0.78, -r * 0.1, r * 0.32, 0, Math.PI * 2); ctx.fill();
    } else {
      // 脉冲机兵：标准双脉冲臂
      ctx.fillRect(-r * 0.92, -r * 0.22, r * 0.25, r * 0.82);
      ctx.fillRect(r * 0.67, -r * 0.22, r * 0.25, r * 0.82);
    }

    // 发光机械目镜 + 胸口反应堆
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-r * 0.34, -r * 0.42, r * 0.68, r * 0.16);
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(0, r * 0.18, r * (0.2 + pulse * 0.07), 0, Math.PI * 2);
    ctx.fill();
  }

  // v3.2 机甲首领：钢铁泰坦·零式（双肩巨炮 + 重装胸甲 + 反应堆核心）
  _drawBossIronTitan(ctx, color) {
    const r = this.size;
    const pulse = 0.5 + 0.5 * Math.sin((this.moveTimer || 0) * 0.006);
    // 双肩巨炮台
    ctx.fillStyle = '#333b48';
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, r * 0.06);
    ctx.fillRect(-r * 1.06, -r * 0.55, r * 0.4, r * 1.15);
    ctx.strokeRect(-r * 1.06, -r * 0.55, r * 0.4, r * 1.15);
    ctx.fillRect(r * 0.66, -r * 0.55, r * 0.4, r * 1.15);
    ctx.strokeRect(r * 0.66, -r * 0.55, r * 0.4, r * 1.15);
    // 主机甲重装躯干
    ctx.fillStyle = '#1f2530';
    ctx.beginPath();
    ctx.moveTo(-r * 0.55, -r * 0.88);
    ctx.lineTo(r * 0.55, -r * 0.88);
    ctx.lineTo(r * 0.78, -r * 0.1);
    ctx.lineTo(r * 0.48, r * 0.88);
    ctx.lineTo(-r * 0.48, r * 0.88);
    ctx.lineTo(-r * 0.78, -r * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 红色目镜条与脉动熔炉核
    ctx.fillStyle = '#ffdd66';
    ctx.fillRect(-r * 0.42, -r * 0.52, r * 0.84, r * 0.16);
    ctx.fillStyle = pulse > 0.5 ? '#ffaa33' : '#ff5522';
    ctx.beginPath();
    ctx.arc(0, r * 0.14, r * (0.24 + pulse * 0.06), 0, Math.PI * 2);
    ctx.fill();
  }

  // v3.2 机甲首领：炽天使机神（展开能量光翼 + 菱形装甲核）
  _drawBossValkyrieMech(ctx, color) {
    const r = this.size;
    const wing = Math.sin((this.moveTimer || 0) * 0.005) * r * 0.12;
    // 两侧展开能量光翼（三羽片）
    ctx.fillStyle = 'rgba(238,85,255,0.34)';
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.8, r * 0.05);
    for (let side = -1; side <= 1; side += 2) {
      ctx.beginPath();
      ctx.moveTo(side * r * 0.4, -r * 0.35);
      ctx.lineTo(side * r * 1.25, -r * 0.75 + wing);
      ctx.lineTo(side * r * 1.05, r * 0.25 + wing * 0.5);
      ctx.lineTo(side * r * 0.42, r * 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    // 流线型机神主干
    ctx.fillStyle = '#251a36';
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.98);
    ctx.lineTo(r * 0.55, -r * 0.2);
    ctx.lineTo(r * 0.38, r * 0.88);
    ctx.lineTo(0, r * 0.62);
    ctx.lineTo(-r * 0.38, r * 0.88);
    ctx.lineTo(-r * 0.55, -r * 0.2);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 冠冕目镜 + 核心菱晶
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.28);
    ctx.lineTo(r * 0.2, 0);
    ctx.lineTo(0, r * 0.28);
    ctx.lineTo(-r * 0.2, 0);
    ctx.closePath();
    ctx.fill();
  }

  // v3.3 极寒女皇首领（纯矢量零分配冰晶皇冠战舰）
  _drawBossCryoEmpress(ctx, color) {
    const r = this.size;
    const t = this.moveTimer * 0.0022;
    // 外圈 6 瓣旋转冰棱翼
    ctx.save();
    ctx.rotate(t);
    ctx.fillStyle = 'rgba(120, 230, 255, 0.35)';
    ctx.strokeStyle = '#c8f8ff';
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.rotate((i / 6) * Math.PI * 2);
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.12);
      ctx.lineTo(r * 0.22, -r * 0.52);
      ctx.lineTo(0, -r * 0.32);
      ctx.lineTo(-r * 0.22, -r * 0.52);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    // 主体六棱冰晶舰体
    ctx.fillStyle = color || '#44ccff';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
      const x = Math.cos(a) * r * 0.68;
      const y = Math.sin(a) * r * 0.68;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 绝对零度核心
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.24, 0, Math.PI * 2);
    ctx.fill();
  }

  // v3.4 虚空帝皇 Boss 零分配轮廓
  _drawBossVoidEmperor(ctx, color) {
    const r = this.size;
    const t = this.moveTimer * 0.0028;
    ctx.save();
    ctx.rotate(-t);
    ctx.strokeStyle = '#ff55dd';
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const rad = i % 2 === 0 ? r * 1.08 : r * 0.56;
      const x = Math.cos(a) * rad, y = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(140, 40, 255, 0.35)';
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = color || '#9933ff';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.52, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#120024';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.26, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ff66ee';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  // v3.4 炽阳炽天使 Boss 零分配轮廓
  _drawBossSolarSeraph(ctx, color) {
    const r = this.size;
    const t = this.moveTimer * 0.0024;
    ctx.save();
    ctx.rotate(t);
    ctx.fillStyle = 'rgba(255, 200, 60, 0.38)';
    ctx.strokeStyle = '#ffee88';
    ctx.lineWidth = 2;
    for (let i = 0; i < 6; i++) {
      ctx.save();
      ctx.rotate((i / 6) * Math.PI * 2);
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.15);
      ctx.lineTo(r * 0.25, -r * 0.45);
      ctx.lineTo(0, -r * 0.25);
      ctx.lineTo(-r * 0.25, -r * 0.45);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    ctx.fillStyle = color || '#ffaa22';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.68);
    ctx.lineTo(r * 0.62, 0);
    ctx.lineTo(0, r * 0.68);
    ctx.lineTo(-r * 0.62, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
  }

  // v3.4 进化战术敌机零分配轮廓
  _drawV34Unit(ctx, color, style) {
    const r = this.size;
    ctx.fillStyle = color;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.6;
    if (style === 'aegis') {
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
        const x = Math.cos(a) * r * 0.92, y = Math.sin(a) * r * 0.92;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#88eeff';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.5, 0, Math.PI * 2);
      ctx.stroke();
    } else if (style === 'prism') {
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.05);
      ctx.lineTo(r * 0.75, r * 0.45);
      ctx.lineTo(0, r * 0.2);
      ctx.lineTo(-r * 0.75, r * 0.45);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const rad = i % 2 === 0 ? r * 0.95 : r * 0.48;
        const x = Math.cos(a) * rad, y = Math.sin(a) * rad;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  }

  // v3.3 战术特种敌机零分配轮廓
  _drawV33Unit(ctx, color, style) {
    const r = this.size;
    ctx.fillStyle = color;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.4;
    if (style === 'cryo') {
      // 霜寒无人机：菱形冰晶双翼
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.85, 0);
      ctx.lineTo(0, r * 0.85);
      ctx.lineTo(-r * 0.85, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e0fbff';
      ctx.beginPath(); ctx.arc(0, 0, r * 0.3, 0, Math.PI * 2); ctx.fill();
    } else if (style === 'plasma') {
      // 等离子轰炸机：宽体双反应堆
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.85);
      ctx.lineTo(r, r * 0.35);
      ctx.lineTo(r * 0.45, r * 0.9);
      ctx.lineTo(-r * 0.45, r * 0.9);
      ctx.lineTo(-r, r * 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffee55';
      ctx.fillRect(-r * 0.48, 0, r * 0.26, r * 0.45);
      ctx.fillRect(r * 0.22, 0, r * 0.26, r * 0.45);
    } else if (style === 'warp') {
      // 跃迁刺客：前掠双刃镰翼
      ctx.beginPath();
      ctx.moveTo(0, r * 0.9);
      ctx.lineTo(r * 0.95, -r * 0.7);
      ctx.lineTo(r * 0.28, -r * 0.15);
      ctx.lineTo(0, -r * 0.8);
      ctx.lineTo(-r * 0.28, -r * 0.15);
      ctx.lineTo(-r * 0.95, -r * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else {
      // 护盾支援机：六边十字力场核心
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const x = Math.cos(a) * r * 0.88;
        const y = Math.sin(a) * r * 0.88;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-r * 0.14, -r * 0.45, r * 0.28, r * 0.9);
      ctx.fillRect(-r * 0.45, -r * 0.14, r * 0.9, r * 0.28);
    }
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

  // ==================================================================
  //  扩展敌机专属轮廓（ext_nen_*）
  //
  //  这 22 个扩展敌机此前全部落到 `default: _drawFighter(...)`，玩家在同屏
  //  8~12 种敌人里看到的是同一架飞机，只靠颜色区分 —— 既不能靠轮廓识别
  //  威胁，也让"更多敌人"在观感上不成立。
  //
  //  约束（与 verify-enemy-art 一致）：
  //   1. 纯矢量路径，绘制期不创建 CanvasGradient（无逐帧分配）
  //   2. 不创建粒子（绘制函数只画自己）
  //   3. 轮廓彼此不同 —— 门禁用图元指纹比对，重复会被抓
  //   4. 全部用 this.size 归一化，随模板 size 缩放
  // ==================================================================

  /** 虚空猎手 — 长吻狙击舰：细长机鼻 + 双翼展 + 瞄准环 */
  _drawVoidHunterExt(ctx, color) {
    const r = this.size;
    // 机体：细长楔形
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.6);
    ctx.lineTo(r * 0.28, -r * 0.2);
    ctx.lineTo(r * 0.34, r * 0.5);
    ctx.lineTo(0, r * 0.85);
    ctx.lineTo(-r * 0.34, r * 0.5);
    ctx.lineTo(-r * 0.28, -r * 0.2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(200,170,255,0.85)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    // 后掠双翼
    ctx.beginPath();
    ctx.moveTo(r * 0.26, -r * 0.1);
    ctx.lineTo(r * 1.05, r * 0.55);
    ctx.lineTo(r * 0.5, r * 0.62);
    ctx.closePath();
    ctx.moveTo(-r * 0.26, -r * 0.1);
    ctx.lineTo(-r * 1.05, r * 0.55);
    ctx.lineTo(-r * 0.5, r * 0.62);
    ctx.closePath();
    ctx.fillStyle = 'rgba(120,80,200,0.55)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(200,170,255,0.5)';
    ctx.lineWidth = 1;
    ctx.stroke();
    // 瞄准环（读 sniper 语义）
    ctx.beginPath();
    ctx.arc(0, -r * 1.15, r * 0.34, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.6);
    ctx.lineTo(0, -r * 0.7);
    ctx.strokeStyle = 'rgba(255,220,120,0.8)';
    ctx.stroke();
  }

  /** 幽影织网者 — 六足蛛形：躯干 + 三对足 + 丝线 */
  _drawShadowWeaverExt(ctx, color) {
    const r = this.size;
    // 三对足
    ctx.strokeStyle = 'rgba(150,110,220,0.8)';
    ctx.lineWidth = Math.max(1, r * 0.1);
    for (let i = -1; i <= 1; i++) {
      const y = i * r * 0.42;
      ctx.beginPath();
      ctx.moveTo(0, y * 0.6);
      ctx.lineTo(r * 0.95, y - r * 0.3);
      ctx.lineTo(r * 1.25, y + r * 0.35);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, y * 0.6);
      ctx.lineTo(-r * 0.95, y - r * 0.3);
      ctx.lineTo(-r * 1.25, y + r * 0.35);
      ctx.stroke();
    }
    // 躯干（两段）
    ctx.beginPath();
    ctx.ellipse(0, -r * 0.25, r * 0.5, r * 0.66, 0, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(210,190,255,0.7)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, r * 0.68, r * 0.34, r * 0.4, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(90,60,150,0.85)';
    ctx.fill();
    ctx.stroke();
    // 复眼
    ctx.fillStyle = 'rgba(255,90,200,0.9)';
    ctx.beginPath();
    ctx.arc(-r * 0.18, -r * 0.55, r * 0.1, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r * 0.18, -r * 0.55, r * 0.1, Math.PI * 2);
    ctx.fill();
  }

  /** 湮灭使徒 — 自爆核心：球形反应炉 + 引信臂 + 警告三角 */
  _drawAnnihilatorExt(ctx, color) {
    const r = this.size;
    const pulse = 0.5 + Math.sin(this.moveTimer * 0.018) * 0.5;
    // 引信臂（四向）
    ctx.strokeStyle = 'rgba(255,120,40,0.85)';
    ctx.lineWidth = Math.max(1, r * 0.12);
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + i * Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55);
      ctx.lineTo(Math.cos(a) * r * 1.15, Math.sin(a) * r * 1.15);
      ctx.stroke();
    }
    // 核心（脉动半径）
    ctx.beginPath();
    ctx.arc(0, 0, r * (0.6 + pulse * 0.12), 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,180,' + (0.5 + pulse * 0.4) + ')';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // 警告三角
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.34);
    ctx.lineTo(r * 0.34, r * 0.24);
    ctx.lineTo(-r * 0.34, r * 0.24);
    ctx.closePath();
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  /** 相位突袭者 — 破碎棱形：分裂三角相位块 */
  _drawPhaseRaiderExt(ctx, color) {
    const r = this.size;
    const phase = Math.sin(this.moveTimer * 0.012) * r * 0.16;
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.translate(0, (i - 1) * r * 0.62 + (i === 1 ? phase : -phase * 0.5));
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.6);
      ctx.lineTo(r * 0.62, 0);
      ctx.lineTo(0, r * 0.6);
      ctx.lineTo(-r * 0.62, 0);
      ctx.closePath();
      ctx.fillStyle = i === 1 ? color : 'rgba(120,200,255,0.45)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(200,240,255,0.8)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();
    }
  }

  /** 磁暴冲锋者 — 前倾撞角：磁场环 + 尖锐撞针 */
  _drawMagChargerExt(ctx, color) {
    const r = this.size;
    // 磁场弧（两段）
    ctx.strokeStyle = 'rgba(120,220,255,0.7)';
    ctx.lineWidth = Math.max(1, r * 0.14);
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.15, -0.9, 0.9);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.15, Math.PI - 0.9, Math.PI + 0.9);
    ctx.stroke();
    // 撞针主体
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.45);
    ctx.lineTo(r * 0.42, r * 0.2);
    ctx.lineTo(0, r * 0.75);
    ctx.lineTo(-r * 0.42, r * 0.2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(230,250,255,0.9)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    // 撞针尖
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.45);
    ctx.lineTo(r * 0.14, -r * 0.6);
    ctx.lineTo(-r * 0.14, -r * 0.6);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fill();
  }

  /** 孵化母巢 — 孔洞巢体：外环 + 六个孵化孔 + 蠕动感 */
  _drawHiveMotherExt(ctx, color) {
    const r = this.size;
    const wobble = Math.sin(this.moveTimer * 0.006) * r * 0.06;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.05 + wobble, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,235,170,0.75)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    // 六个孵化孔
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + this.moveTimer * 0.0004;
      const cx = Math.cos(a) * r * 0.58;
      const cy = Math.sin(a) * r * 0.58;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.2, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(40,25,10,0.85)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,200,120,0.6)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
    }
    // 中心核
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.26, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,180,80,0.9)';
    ctx.fill();
  }

  /** 铁壁重装 — 方正装甲板：矩形躯干 + 双层甲片 + 侧向推进器 */
  _drawSteelBulwarkExt(ctx, color) {
    const r = this.size;
    // 侧向推进器（先画，压在甲板下面）
    const thrust = 0.6 + Math.sin(this.moveTimer * 0.02) * 0.4;
    ctx.fillStyle = 'rgba(120,190,255,' + (0.35 + thrust * 0.35) + ')';
    ctx.fillRect(-r * 1.12, -r * 0.18, r * 0.28, r * 0.4);
    ctx.fillRect(r * 0.84, -r * 0.18, r * 0.28, r * 0.4);
    // 主装甲
    ctx.fillStyle = color;
    ctx.fillRect(-r * 0.78, -r * 0.62, r * 1.56, r * 1.24);
    ctx.strokeStyle = 'rgba(210,225,240,0.85)';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(-r * 0.78, -r * 0.62, r * 1.56, r * 1.24);
    // 内层甲片（错位，读作双层装甲）
    ctx.strokeStyle = 'rgba(150,170,190,0.7)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-r * 0.52, -r * 0.36, r * 1.04, r * 0.72);
    // 铆钉四角
    ctx.fillStyle = 'rgba(230,240,250,0.85)';
    for (let sx = -1; sx <= 1; sx += 2) {
      for (let sy = -1; sy <= 1; sy += 2) {
        ctx.beginPath();
        ctx.arc(sx * r * 0.64, sy * r * 0.48, r * 0.07, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // 炮口
    ctx.fillStyle = 'rgba(255,90,60,0.9)';
    ctx.fillRect(-r * 0.12, r * 0.62, r * 0.24, r * 0.34);
    // 观察缝
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillRect(-r * 0.5, -r * 0.14, r * 1.0, r * 0.2);
  }

  /** 晶盾卫士 — 棱面护罩：六边形 + 内部水晶核 */
  _drawCrystalGuardExt(ctx, color) {
    const r = this.size;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = -Math.PI / 2 + (i / 6) * Math.PI * 2;
      const px = Math.cos(a) * r * 1.05;
      const py = Math.sin(a) * r * 1.05;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(140,220,255,0.3)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(190,240,255,0.9)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    // 内部水晶
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.54);
    ctx.lineTo(r * 0.4, 0);
    ctx.lineTo(0, r * 0.54);
    ctx.lineTo(-r * 0.4, 0);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  /** 裂变孢子 — 三瓣孢子：三扇形 + 裂纹 */
  _drawFissionSporeExt(ctx, color) {
    const r = this.size;
    for (let i = 0; i < 3; i++) {
      const a0 = (i / 3) * Math.PI * 2 - Math.PI / 2;
      const a1 = ((i + 1) / 3) * Math.PI * 2 - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r * 1.05, a0 + 0.08, a1 - 0.08);
      ctx.closePath();
      ctx.fillStyle = i % 2 === 0 ? color : 'rgba(120,220,140,0.75)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(210,255,220,0.8)';
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
    // 裂纹
    ctx.strokeStyle = 'rgba(30,60,30,0.8)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + 0.4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * r * 0.9, Math.sin(a) * r * 0.9);
      ctx.stroke();
    }
  }

  /** 圣光疗愈者 — 发光十字：双层光环 + 十字光心 + 四向光刺 */
  _drawLightHealerExt(ctx, color) {
    const r = this.size;
    const glow = 0.5 + Math.sin(this.moveTimer * 0.014) * 0.5;
    // 双层光环
    ctx.beginPath();
    ctx.arc(0, 0, r * (1.0 + glow * 0.08), 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,245,180,' + (0.45 + glow * 0.4) + ')';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, r * (0.82 + glow * 0.05), 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,220,' + (0.25 + glow * 0.3) + ')';
    ctx.lineWidth = 1;
    ctx.stroke();
    // 四向光刺
    ctx.strokeStyle = 'rgba(255,250,200,0.75)';
    ctx.lineWidth = Math.max(1, r * 0.08);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + this.moveTimer * 0.001;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r * 1.05, Math.sin(a) * r * 1.05);
      ctx.lineTo(Math.cos(a) * r * (1.32 + glow * 0.1), Math.sin(a) * r * (1.32 + glow * 0.1));
      ctx.stroke();
    }
    // 十字
    const armL = r * 0.95, armW = r * 0.3;
    ctx.fillStyle = color;
    ctx.fillRect(-armW / 2, -armL, armW, armL * 2);
    ctx.fillRect(-armL, -armW / 2, armL * 2, armW);
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-armW / 2, -armL, armW, armL * 2);
    ctx.strokeRect(-armL, -armW / 2, armL * 2, armW);
    // 中心光核
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.fill();
  }

  /** 影蝶 — 双翼蝶形：蝶翼曲线 + 细长躯干 */
  _drawShadowMothExt(ctx, color) {
    const r = this.size;
    const flap = 0.55 + Math.sin(this.moveTimer * 0.03) * 0.45;
    // 双翼（撕裂式蝶翼）
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(r * 0.4, -r * 0.9 * flap, r * 1.25, -r * 0.7 * flap, r * 1.05, 0);
    ctx.bezierCurveTo(r * 1.2, r * 0.55 * flap, r * 0.5, r * 0.75 * flap, 0, r * 0.1);
    ctx.closePath();
    ctx.fillStyle = 'rgba(120,90,180,0.7)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(200,180,255,0.75)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-r * 0.4, -r * 0.9 * flap, -r * 1.25, -r * 0.7 * flap, -r * 1.05, 0);
    ctx.bezierCurveTo(-r * 1.2, r * 0.55 * flap, -r * 0.5, r * 0.75 * flap, 0, r * 0.1);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 躯干
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.16, r * 0.72, 0, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    // 触角
    ctx.strokeStyle = 'rgba(220,200,255,0.8)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.66);
    ctx.lineTo(r * 0.24, -r * 1.05);
    ctx.moveTo(0, -r * 0.66);
    ctx.lineTo(-r * 0.24, -r * 1.05);
    ctx.stroke();
  }

  /** 晶刺虫 — 放射尖刺：核心 + 八向棱刺 */
  _drawCrystalSpikerExt(ctx, color) {
    const r = this.size;
    ctx.strokeStyle = 'rgba(180,240,255,0.9)';
    ctx.lineWidth = Math.max(1, r * 0.1);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const inner = r * 0.42, outer = r * (i % 2 === 0 ? 1.25 : 0.9);
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
      ctx.lineTo(Math.cos(a) * outer, Math.sin(a) * outer);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.48, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  /** 怨灵灯 — 提灯幽魂：灯体 + 提梁 + 三缕尾焰 */
  _drawWraithLanternExt(ctx, color) {
    const r = this.size;
    const sway = Math.sin(this.moveTimer * 0.01) * r * 0.12;
    // 提梁
    ctx.strokeStyle = 'rgba(200,180,120,0.85)';
    ctx.lineWidth = Math.max(1, r * 0.1);
    ctx.beginPath();
    ctx.arc(0, -r * 0.95, r * 0.34, Math.PI, Math.PI * 2);
    ctx.stroke();
    // 灯体
    ctx.beginPath();
    ctx.moveTo(-r * 0.52, -r * 0.6);
    ctx.lineTo(r * 0.52, -r * 0.6);
    ctx.lineTo(r * 0.38, r * 0.42);
    ctx.lineTo(-r * 0.38, r * 0.42);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,240,190,0.9)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    // 内部鬼火
    ctx.beginPath();
    ctx.arc(0, -r * 0.1, r * 0.24, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(160,255,200,0.85)';
    ctx.fill();
    // 三缕尾焰
    ctx.strokeStyle = 'rgba(140,220,180,0.7)';
    ctx.lineWidth = Math.max(1, r * 0.09);
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(i * r * 0.24 + sway * 0.4, r * 0.42);
      ctx.quadraticCurveTo(i * r * 0.4 + sway, r * 0.85, i * r * 0.18 + sway * 1.6, r * 1.25);
      ctx.stroke();
    }
  }

  /** 分裂蛛 — 八足圆身：头胸 + 腹部 + 八足 */
  _drawSplitSpiderExt(ctx, color) {
    const r = this.size;
    ctx.strokeStyle = 'rgba(170,140,120,0.85)';
    ctx.lineWidth = Math.max(1, r * 0.09);
    for (let i = 0; i < 4; i++) {
      const y = (i - 1.5) * r * 0.3;
      const spread = r * (1.15 - Math.abs(i - 1.5) * 0.12);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(spread * 0.6, y - r * 0.22);
      ctx.lineTo(spread, y + r * 0.16);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(-spread * 0.6, y - r * 0.22);
      ctx.lineTo(-spread, y + r * 0.16);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, r * 0.26, r * 0.56, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,220,190,0.75)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -r * 0.46, r * 0.34, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(90,60,50,0.9)';
    ctx.fill();
    ctx.stroke();
  }

  /** 噬魂蝠 — 蝙蝠轮廓：锯齿翼 + 尖耳 */
  _drawSoulVampireExt(ctx, color) {
    const r = this.size;
    const flap = 0.5 + Math.sin(this.moveTimer * 0.026) * 0.5;
    // 锯齿翼
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(r * 0.45, -r * 0.5 * flap - r * 0.1);
    ctx.lineTo(r * 0.72, -r * 0.05);
    ctx.lineTo(r * 1.15, -r * 0.42 * flap);
    ctx.lineTo(r * 0.98, r * 0.35);
    ctx.lineTo(r * 0.45, r * 0.18);
    ctx.closePath();
    ctx.fillStyle = 'rgba(140,40,70,0.85)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,150,180,0.7)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(-r * 0.45, -r * 0.5 * flap - r * 0.1);
    ctx.lineTo(-r * 0.72, -r * 0.05);
    ctx.lineTo(-r * 1.15, -r * 0.42 * flap);
    ctx.lineTo(-r * 0.98, r * 0.35);
    ctx.lineTo(-r * 0.45, r * 0.18);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // 躯干 + 尖耳
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.28, r * 0.52, 0, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-r * 0.26, -r * 0.4);
    ctx.lineTo(-r * 0.12, -r * 0.86);
    ctx.lineTo(-r * 0.02, -r * 0.42);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(r * 0.26, -r * 0.4);
    ctx.lineTo(r * 0.12, -r * 0.86);
    ctx.lineTo(r * 0.02, -r * 0.42);
    ctx.closePath();
    ctx.fill();
    // 獠牙
    ctx.fillStyle = 'rgba(255,255,255,0.9)';
    ctx.fillRect(-r * 0.1, r * 0.36, r * 0.06, r * 0.16);
    ctx.fillRect(r * 0.04, r * 0.36, r * 0.06, r * 0.16);
  }

  /** 钢甲龟 — 龟甲同心弧：外壳 + 六块甲板 + 短腿 */
  _drawSteelTurtleExt(ctx, color) {
    const r = this.size;
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 1.1, r * 0.92, 0, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(200,215,230,0.85)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
    // 甲板分块
    ctx.strokeStyle = 'rgba(120,140,160,0.85)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.ellipse(0, 0, r * (0.28 + i * 0.26), r * (0.24 + i * 0.22), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * r * 1.05, Math.sin(a) * r * 0.88);
      ctx.stroke();
    }
    // 头
    ctx.beginPath();
    ctx.ellipse(0, -r * 1.02, r * 0.3, r * 0.24, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(90,110,130,0.95)';
    ctx.fill();
    ctx.stroke();
  }

  /** 唤灵师 — 法杖环绕：核心菱形 + 三颗召唤球 */
  _drawMasterSummonerExt(ctx, color) {
    const r = this.size;
    const spin = this.moveTimer * 0.002;
    // 环绕召唤球
    for (let i = 0; i < 3; i++) {
      const a = spin + (i / 3) * Math.PI * 2;
      const cx = Math.cos(a) * r * 1.15;
      const cy = Math.sin(a) * r * 0.8;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.24, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(190,120,255,0.8)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(240,210,255,0.8)';
      ctx.lineWidth = 1;
      ctx.stroke();
      // 连接线
      ctx.beginPath();
      ctx.moveTo(cx * 0.45, cy * 0.45);
      ctx.lineTo(cx, cy);
      ctx.strokeStyle = 'rgba(190,120,255,0.35)';
      ctx.stroke();
    }
    // 核心菱形
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.8);
    ctx.lineTo(r * 0.56, 0);
    ctx.lineTo(0, r * 0.8);
    ctx.lineTo(-r * 0.56, 0);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(245,225,255,0.9)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    // 核心纹
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.26, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  /** 狂暴狼 — 狼首侧影：长吻 + 双耳 + 脊背鬃毛 */
  _drawBerserkWolfExt(ctx, color) {
    const r = this.size;
    const rage = this.hp / Math.max(this.maxHp, 1) < 0.3;
    // 鬃毛（狂怒时更长）
    const maneLen = rage ? r * 0.75 : r * 0.45;
    ctx.strokeStyle = rage ? 'rgba(255,80,50,0.9)' : 'rgba(200,120,90,0.75)';
    ctx.lineWidth = Math.max(1, r * 0.1);
    for (let i = -2; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(i * r * 0.22, r * 0.3);
      ctx.lineTo(i * r * 0.3, r * 0.3 + maneLen);
      ctx.stroke();
    }
    // 头部楔形
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.0);
    ctx.lineTo(r * 0.5, -r * 0.2);
    ctx.lineTo(r * 0.34, r * 0.42);
    ctx.lineTo(-r * 0.34, r * 0.42);
    ctx.lineTo(-r * 0.5, -r * 0.2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,220,200,0.8)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    // 双耳
    ctx.beginPath();
    ctx.moveTo(-r * 0.44, -r * 0.34);
    ctx.lineTo(-r * 0.62, -r * 0.92);
    ctx.lineTo(-r * 0.16, -r * 0.56);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(r * 0.44, -r * 0.34);
    ctx.lineTo(r * 0.62, -r * 0.92);
    ctx.lineTo(r * 0.16, -r * 0.56);
    ctx.closePath();
    ctx.fill();
    // 双眼（狂怒时红）
    ctx.fillStyle = rage ? 'rgba(255,40,20,0.95)' : 'rgba(255,230,120,0.9)';
    ctx.beginPath();
    ctx.arc(-r * 0.2, -r * 0.34, r * 0.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r * 0.2, -r * 0.34, r * 0.1, 0, Math.PI * 2);
    ctx.fill();
  }

  /** 幽灵刺客 — 半透明斗篷：兜帽 + 残影拖尾 */
  _drawGhostAssassinExt(ctx, color) {
    const r = this.size;
    const fade = 0.45 + Math.sin(this.moveTimer * 0.008) * 0.25;
    // 残影
    ctx.globalAlpha = fade * 0.35;
    ctx.beginPath();
    ctx.arc(0, r * 0.5, r * 0.7, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.globalAlpha = 1;
    // 斗篷
    ctx.beginPath();
    ctx.moveTo(0, -r * 1.05);
    ctx.quadraticCurveTo(r * 0.92, -r * 0.2, r * 0.62, r * 0.9);
    ctx.quadraticCurveTo(0, r * 1.15, -r * 0.62, r * 0.9);
    ctx.quadraticCurveTo(-r * 0.92, -r * 0.2, 0, -r * 1.05);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.globalAlpha = fade + 0.3;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = 'rgba(210,230,255,0.8)';
    ctx.lineWidth = 1.3;
    ctx.stroke();
    // 兜帽暗部
    ctx.beginPath();
    ctx.arc(0, -r * 0.28, r * 0.34, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10,15,30,0.85)';
    ctx.fill();
    // 双瞳
    ctx.fillStyle = 'rgba(120,240,255,0.95)';
    ctx.beginPath();
    ctx.arc(-r * 0.12, -r * 0.3, r * 0.07, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(r * 0.12, -r * 0.3, r * 0.07, 0, Math.PI * 2);
    ctx.fill();
  }

  /** 传送魔 — 传送门断面：外环 + 内旋涡 + 四向箭头 */
  _drawTeleportDemonExt(ctx, color) {
    const r = this.size;
    const spin = this.moveTimer * 0.004;
    // 外环
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.05, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(190,120,255,0.9)';
    ctx.lineWidth = Math.max(1.5, r * 0.12);
    ctx.stroke();
    // 内旋涡（阿基米德螺旋的离散近似）
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      const a = spin + t * Math.PI * 4;
      const rad = t * r * 0.9;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = 'rgba(240,200,255,0.75)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
    // 四向箭头
    ctx.fillStyle = color;
    for (let i = 0; i < 4; i++) {
      const a = spin * 0.5 + (i / 4) * Math.PI * 2;
      ctx.save();
      ctx.rotate(a);
      ctx.beginPath();
      ctx.moveTo(0, -r * 1.42);
      ctx.lineTo(r * 0.17, -r * 1.12);
      ctx.lineTo(-r * 0.17, -r * 1.12);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    // 核心
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.22, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.fill();
  }

  /** 治愈蝶 — 四瓣翼：上下两对圆翼 */
  _drawHealButterflyExt(ctx, color) {
    const r = this.size;
    const flap = 0.6 + Math.sin(this.moveTimer * 0.028) * 0.4;
    const wingR = r * (0.62 * flap + 0.42);
    ctx.save();
    ctx.translate(-r * 0.52, -r * 0.34);
    ctx.beginPath();
    ctx.ellipse(0, 0, wingR * 0.72, wingR, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(190,255,220,0.7)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.8)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.translate(r * 0.52, -r * 0.34);
    ctx.beginPath();
    ctx.ellipse(0, 0, wingR * 0.72, wingR, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    // 下翼（较小）
    ctx.save();
    ctx.translate(-r * 0.4, r * 0.44);
    ctx.beginPath();
    ctx.ellipse(0, 0, wingR * 0.5, wingR * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    ctx.save();
    ctx.translate(r * 0.4, r * 0.44);
    ctx.beginPath();
    ctx.ellipse(0, 0, wingR * 0.5, wingR * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    // 躯干
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.13, r * 0.62, 0, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  /** 光环使者 — 同心光环：三层光环 + 中心柱 */
  _drawAuraBearerExt(ctx, color) {
    const r = this.size;
    for (let i = 0; i < 3; i++) {
      const rad = r * (0.55 + i * 0.34);
      const alpha = 0.65 - i * 0.16;
      ctx.beginPath();
      ctx.arc(0, 0, rad, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,215,120,' + alpha + ')';
      ctx.lineWidth = Math.max(1, r * (0.14 - i * 0.03));
      ctx.stroke();
    }
    // 中心柱
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.5);
    ctx.lineTo(r * 0.26, 0);
    ctx.lineTo(0, r * 0.5);
    ctx.lineTo(-r * 0.26, 0);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,250,220,0.9)';
    ctx.lineWidth = 1.2;
    ctx.stroke();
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
    // B: 上次 Boss 阵亡波次(负数起始,使首只 Boss 不受间隔限制)
    this._lastBossWave = -BOSS_MIN_WAVE_GAP;
    // B: 登记为活动生成器,供 Enemy._onDeath 回写 Boss 阵亡波次
    _activeWaveSpawner = this;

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

    // 特殊波次类型(生存/弹幕地狱/快速): 由 _determineWaveType 在每波开始时决定
    this.currentWaveType = null;
    this.waveTypeTimer = 0; // 限时波的剩余时间(ms), 0 表示非限时波

    // 入场警告系统: 生成前 0.5 秒红色箭头
    this._spawnWarnings = [];
    this.WARNING_DURATION = 500; // 0.5 seconds

    // C: 分批发散队列 — 本波生成拆成 2-3 个小批次(间隔 0.4-0.8s)依次执行
    this._pendingBatches = [];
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
      // C: 执行分批发散队列(间隔 0.4-0.8s 的小批次)
      this._flushPendingBatches(dt, game, spawnRules);
      // 限时特殊波: 倒计时到 0 强制结束(敌人只增不减,直至时间到)
      if (this.currentWaveType && this.waveTypeTimer > 0) {
        this.waveTypeTimer -= dt * 1000;
        if (this.waveTypeTimer <= 0) {
          this.waveTypeTimer = 0;
          this._completeSpecialWave(game);
          return;
        }
      }

      // 检查波次完成: 所有普通敌人已生成 且 所有非 Boss 敌人已清除 (T15: 节流,每 0.25s 计数一次)
      this._activeCountAcc = (this._activeCountAcc || 0) + dt;
      if (this._activeCountAcc >= 0.25) {
        this._activeCountAcc = 0;
        let activeNonBoss = 0;
        for (let i = 0; i < game.enemies.length; i++) {
          if (game.enemies[i].active && !game.enemies[i].isBoss) activeNonBoss++;
        }
        // C: 分批发散未执行完毕时不判波次完成(避免 Boss 先出、批次敌人后到的错位)
        if ((!this._pendingBatches || this._pendingBatches.length === 0) &&
            this.waveEnemiesSpawned >= this.waveEnemiesTotal && activeNonBoss === 0) {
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

        // 波次类型生成分支:
        // 精英波 → 精英编队; 特殊波(生存/弹幕地狱/快速) → 对应编队; 普通波 → 现有逻辑
        if (this.waveNumber % 5 === 0) {
          this._spawnEliteWaveGroup(game, difficulty, spawnRules);
        } else if (this.currentWaveType) {
          this._spawnSpecialWaveGroup(game, difficulty, spawnRules);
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
    // C: 清空上一波遗留的分批队列(限时特殊波可能因时间到而留有未执行批次)
    this._pendingBatches = [];

    // 决定本波的特殊波次类型(普通波中按概率穿插生存/弹幕地狱/快速波)
    this.currentWaveType = this._determineWaveType(this.waveNumber);
    this.waveTypeTimer = (this.currentWaveType && this.currentWaveType.duration) ? this.currentWaveType.duration : 0;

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

    // v3.4 后期波次出怪量平滑提升（上限由 60 渐进至 95，仍受 ENTITY_LIMITS.enemies 约束）
    var _lateWaveCap = Math.min(95, 60 + Math.floor(Math.max(0, this.waveNumber - 8) * 2.5));
    if (this.waveEnemiesTotal > _lateWaveCap) this.waveEnemiesTotal = _lateWaveCap;
    if (this.waveEnemiesTotal < 5) this.waveEnemiesTotal = 5;

    // 限时特殊波: 敌人只增不减,持续生成直至倒计时结束
    if (this.currentWaveType && this.currentWaveType.duration) {
      this.waveEnemiesTotal = 999;
    }

    // 调整生成间隔: 后期波次生成更快
    const waveSpeedFactor = 1 + (this.waveNumber - 1) * 0.04;
    var endlessAccel = 1;
    if (window.game && window.game.__endlessMode && this.waveNumber > 30) {
      // Keep late-game pressure readable and bounded instead of exponentially
      // shortening spawn intervals until every wave becomes a permanent swarm.
      endlessAccel = Math.min(1 + (this.waveNumber - 30) * 0.012, 1.6);
    }
    this.spawnInterval = Math.max(
      GAME_CONFIG.WAVES.spawnRules.minInterval * 1.5,
      GAME_CONFIG.WAVES.spawnRules.baseInterval / (1 + difficulty * cfg.DIFFICULTY_SPAWN_RATE) / waveSpeedFactor / endlessAccel
    );
    // 特殊波生成更密集(间隔按 spawnIntervalMult 缩短)
    if (this.currentWaveType && this.currentWaveType.spawnIntervalMult) {
      this.spawnInterval = Math.max(
        GAME_CONFIG.WAVES.spawnRules.minInterval * 0.6,
        this.spawnInterval * this.currentWaveType.spawnIntervalMult
      );
    }

    // 波次通知
    if (game.addMessage) {
      if (this.currentWaveType) {
        // 特殊波: 中文文案提示类型与描述
        game.addMessage(`🔰 ${this.currentWaveType.name} ${this.waveNumber} — ${this.currentWaveType.description || ''}`, this.currentWaveType.color || '#ffffff');
      } else {
        var midWaves = GAME_CONFIG.MID_BOSS_WAVES;
        if (midWaves && midWaves.indexOf(this.waveNumber) >= 0 && this.waveNumber % 10 !== 0) {
          game.addMessage(`💀 中阶首领波 第${this.waveNumber}波 — 强敌来袭！`, '#ff8844');
        } else if (GAME_CONFIG.FINAL_BOSS_WAVES && GAME_CONFIG.FINAL_BOSS_WAVES[this.waveNumber]) {
          game.addMessage(`☄️ 终极首领波 第${this.waveNumber}波 ☄️`, '#ff00ff');
        } else if (this.waveNumber % 10 === 0) {
          game.addMessage(`⚠️ 首领波次 第${this.waveNumber}波 ⚠️`, '#ff4444');
        } else if (this.waveNumber % 5 === 0) {
          game.addMessage(`⚡ 精英波次 第${this.waveNumber}波 ⚡`, '#ffaa00');
        } else {
          game.addMessage(`🌊 第${this.waveNumber}波`, '#ffffff');
        }
      }
    }

    // 每 5 波触发环境事件(非 Boss 波)
    if (this.waveNumber % 5 === 0 && this.waveNumber % 10 !== 0) {
      this._triggerEnvironmentEvent(game);
    }

    // T21: 固定障碍物 — 每波开始时生成障碍场(3-8 个,无尽模式每 10 波 +3,
    // 封顶同时 20 个)。守卫存在: obstacles.js 未加载时波次系统照常运行。
    if (typeof window.ObstacleSpawner === 'object' && window.ObstacleSpawner &&
        typeof window.ObstacleSpawner.spawnField === 'function') {
      window.ObstacleSpawner.spawnField(this.waveNumber);
    }
  }

  // ---------------------------------------------------------------------------
  // 特殊波次类型判定
  // 在普通波(非 Boss/精英/中Boss/最终Boss 波)中,从 firstWave 起每隔
  // interval 波评估一次,以 chance 概率随机触发一种特殊波类型。
  // ---------------------------------------------------------------------------
  _determineWaveType(waveNumber) {
    const wtCfg = GAME_CONFIG.WAVE_TYPES;
    if (!wtCfg || !wtCfg.enabled) return null;

    // 特殊波(Boss/精英)不参与特殊类型
    if (waveNumber % 10 === 0) return null; // Boss 波
    if (waveNumber % 5 === 0) return null;  // 精英波
    const midWaves = GAME_CONFIG.MID_BOSS_WAVES;
    if (midWaves && midWaves.indexOf(waveNumber) >= 0) return null; // 中 Boss 波
    if (GAME_CONFIG.FINAL_BOSS_WAVES && GAME_CONFIG.FINAL_BOSS_WAVES[waveNumber]) return null; // 最终 Boss 波

    const firstWave = wtCfg.firstWave || 6;
    const interval = wtCfg.interval || 6;
    if (waveNumber < firstWave) return null;
    if ((waveNumber - firstWave) % interval !== 0) return null;

    // chance 概率触发
    if (Math.random() > (wtCfg.chance || 0.5)) return null;

    // 随机挑选一种类型
    const typeIds = Object.keys(wtCfg.types || {});
    if (typeIds.length === 0) return null;
    const id = typeIds[Math.floor(Math.random() * typeIds.length)];
    const type = wtCfg.types[id];
    if (!type) return null;
    return Object.assign({ id: id }, type);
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
        game.addMessage('🎉 首领击败！10秒整备缓冲...', '#ffdd00');
      }
    } else {
      this.wavePauseDuration = 3000; // Normal 3 second pause
      if (game.addMessage) {
        game.addMessage(`✅ 第${this.waveNumber}波 已清空！`, '#44ff44');
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 完成限时特殊波
  // 时间到后清除场上剩余敌人(与 Boss 波同理),视为挑战成功。
  // ---------------------------------------------------------------------------
  _completeSpecialWave(game) {
    const wt = this.currentWaveType;
    const color = (wt && wt.color) || '#44ff88';
    const name = (wt && wt.name) || '特殊波';

    // 清除场上剩余敌人(避免带入下一波)
    for (const enemy of game.enemies) {
      if (enemy.active && !enemy.isBoss && !enemy._spawnedByBoss) {
        enemy.hp = 0;
        enemy._onDeath();
      }
    }

    if (game.addMessage) {
      game.addMessage(`⏱️ ${name}挑战成功！`, color);
    }
    this._completeWave(game);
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

  // ---------------------------------------------------------------------------
  // T27: 多怪种波次生成 — 组成配置解析
  // 每波配置(WAVES.compositions[waveNumber])优先, 无则用默认
  // (WAVES.compositionDefault), 再回退 enemyPool 全池。
  // ---------------------------------------------------------------------------
  _getWaveComposition() {
    const w = GAME_CONFIG.WAVES;
    if (!w) return null;
    if (w.compositions && w.compositions[this.waveNumber] && w.compositions[this.waveNumber].length) {
      return w.compositions[this.waveNumber];
    }
    if (w.compositionDefault && w.compositionDefault.length) {
      return w.compositionDefault;
    }
    return null;
  }

  // 按权重混合挑选 2-3 种不同敌人类型(组成配置过滤 minWave 与池内存在性)
  _pickMixedTypes(available) {
    const comp = this._getWaveComposition();
    let source = available;
    if (comp && comp.length) {
      const filtered = [];
      const pool = GAME_CONFIG.WAVES.enemyPool || {};
      for (const c of comp) {
        if (!c || !c.type) continue;
        if (c.minWave && this.waveNumber < c.minWave) continue;
        if (!pool[c.type]) continue;
        filtered.push({ id: c.type, weight: c.weight || 1 });
      }
      if (filtered.length > 0) source = filtered;
    }

    const numTypes = 2 + Math.floor(Math.random() * 2); // 2-3 种
    const chosen = [];
    const chosenIds = [];
    for (let t = 0; t < numTypes; t++) {
      const remaining = [];
      let tw = 0;
      for (const e of source) {
        if (chosenIds.indexOf(e.id) >= 0) continue;
        remaining.push(e);
        tw += e.weight;
      }
      if (remaining.length === 0) break;
      let roll = Math.random() * tw;
      let picked = remaining[remaining.length - 1];
      for (const e of remaining) {
        roll -= e.weight;
        if (roll <= 0) { picked = e; break; }
      }
      chosen.push(picked);
      chosenIds.push(picked.id);
    }
    return chosen;
  }

  // T27: 随机选一个入场边缘(WAVES.entryEdges, 默认上方)
  _pickEntryEdge() {
    const edges = (GAME_CONFIG.WAVES && GAME_CONFIG.WAVES.entryEdges) || ['top'];
    if (!edges.length) return 'top';
    return edges[Math.floor(Math.random() * edges.length)];
  }

  // T27: 计算侧边/斜角入场的漂移信息(速度矢量指向竞技场中心附近)与
  // 警告箭头的屏幕内显示位置。顶部入场返回空(保留原行为)。
  _computeEntryInfo(pos, cfg, enemyConfig) {
    if (!pos.edge || pos.edge === 'top') {
      return { dir: null, timer: 0, warnX: undefined, warnY: undefined };
    }
    // 目标点: 竞技场中心附近(中上部)
    const targetX = cfg.CANVAS_WIDTH * (0.35 + Math.random() * 0.3);
    const targetY = cfg.CANVAS_HEIGHT * (0.3 + Math.random() * 0.25);
    const dx = targetX - pos.x;
    const dy = targetY - pos.y;
    const dist = Math.sqrt(dx * dx + dy * dy) || 1;
    const dir = { x: dx / dist, y: dy / dist };
    const entrySpeed = Math.max(enemyConfig.speed || 100, 180) * 1.4;
    const timer = Math.max(400, Math.min(2500, (dist / entrySpeed) * 1000));
    // 警告箭头显示在屏幕边缘内(实际生成点仍在屏幕外)
    const warnX = pos.x < 0 ? 12 : (pos.x > cfg.CANVAS_WIDTH ? cfg.CANVAS_WIDTH - 12 : pos.x);
    const warnY = pos.y < 0 ? 12 : (pos.y > cfg.CANVAS_HEIGHT ? cfg.CANVAS_HEIGHT - 12 : pos.y);
    return { dir: dir, timer: timer, warnX: warnX, warnY: warnY };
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
    for (const [enemyId, config] of Object.entries(pool)) {
      if (this.waveNumber >= config.minWave) {
        available.push({ id: enemyId, weight: config.weight });
      }
    }

    if (available.length === 0) return;

    // T27: 按组成配置按权重混合 2-3 种敌人类型(替换"每波单一种"逻辑)
    const chosenTypes = this._pickMixedTypes(available);

    // 确定带随机波动的本波生成总数(拆分到多个类型)
    const baseCount = Math.ceil(GAME_CONFIG.WAVES.spawnCountBase + this.waveNumber * GAME_CONFIG.WAVES.spawnCountPerWave);
    const variance = GAME_CONFIG.WAVES.spawnCountVariance || 0.3;
    const total = Math.max(chosenTypes.length, Math.floor(baseCount * (1 + (Math.random() * 2 - 1) * variance)));
    const perType = Math.max(1, Math.floor(total / chosenTypes.length));

    // C: 分批发散 — 本波按类型拆成 2-3 个小批次,批次间间隔 0.4-0.8s,
    // 敌人分批入场而非整波同时涌入,生成节奏更均匀。
    // 注意: waveEnemiesSpawned 在批次实际执行时累加(见 _flushPendingBatches)。
    for (let t = 0; t < chosenTypes.length; t++) {
      const entry = chosenTypes[t];
      // 余数补给第一组,每组封顶 5
      const groupCount = Math.min(perType + (t === 0 ? total - perType * chosenTypes.length : 0), 5);
      // 创建生成模板
      const template = {
        enemy: entry.id,
        count: groupCount,
        spacing: 60 + Math.random() * 40, // Random spacing 60-100
        pattern: ['line', 'v', 'circle', 'random'][Math.floor(Math.random() * 4)], // Random pattern
      };
      this._pendingBatches.push({
        delay: t * (400 + Math.random() * 400), // 批次间隔 0.4-0.8s
        templates: [template],
        difficulty: difficulty,
      });
    }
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
  // 特殊波次类型生成(生存/弹幕地狱/快速)
  // 每种类型通过各自的 case 走不同编队密度/参数:
  // - 生存波:   敌人只增不减,持续补充(总数已放大,间隔已缩短)
  // - 弹幕地狱: 更密集编队 + 弹幕密度/弹速修正(mods 在 _processWarnings 应用)
  // - 快速波:   最密集生成 + 高速低血修正(mods 在 _processWarnings 应用)
  // ---------------------------------------------------------------------------
  _spawnSpecialWaveGroup(game, difficulty, spawnRules) {
    const wt = this.currentWaveType;
    if (!wt) {
      this._spawnWaveGroup(game, difficulty, spawnRules);
      return;
    }
    switch (wt.id) {
      case 'survival':
        // 生存波: 持续补充,敌人只增不减
        this._spawnWaveGroup(game, difficulty, spawnRules);
        break;
      case 'bulletHell':
        // 弹幕地狱: 高密度弹幕(放宽同屏上限,单组更多敌人)
        this._spawnDenseWaveGroup(game, difficulty, spawnRules, 1.5);
        break;
      case 'swift':
        // 快速波: 密集生成(最密)
        this._spawnDenseWaveGroup(game, difficulty, spawnRules, 2.0);
        break;
      default:
        this._spawnWaveGroup(game, difficulty, spawnRules);
        break;
    }
  }

  // 特殊波密集编队: 同 _spawnWaveGroup 的加权随机选择,但单组数量更大、队形更紧凑
  _spawnDenseWaveGroup(game, difficulty, spawnRules, countScale) {
    let activeEnemies = 0;
    for (let i = 0; i < game.enemies.length; i++) {
      if (game.enemies[i].active && !game.enemies[i].isBoss) activeEnemies++;
    }
    var maxOnScreen = this._getMaxEnemiesOnScreen(spawnRules) + 6;
    if (activeEnemies >= maxOnScreen) return;

    const pool = GAME_CONFIG.WAVES.enemyPool;
    if (!pool) {
      this._spawnWaveGroupLegacy(game, difficulty, spawnRules);
      return;
    }

    const available = [];
    for (const [enemyId, config] of Object.entries(pool)) {
      if (this.waveNumber >= config.minWave) {
        available.push({ id: enemyId, weight: config.weight });
      }
    }
    if (available.length === 0) return;

    // T27: 按组成配置按权重混合 2-3 种敌人类型(与普通波一致的多怪种)
    const chosenTypes = this._pickMixedTypes(available);

    const baseCount = Math.ceil(GAME_CONFIG.WAVES.spawnCountBase + this.waveNumber * GAME_CONFIG.WAVES.spawnCountPerWave);
    const variance = GAME_CONFIG.WAVES.spawnCountVariance || 0.3;
    const total = Math.max(chosenTypes.length, Math.floor(baseCount * countScale * (1 + (Math.random() * 2 - 1) * variance)));
    const perType = Math.max(1, Math.floor(total / chosenTypes.length));

    for (let t = 0; t < chosenTypes.length; t++) {
      const entry = chosenTypes[t];
      // 余数补给第一组,每组封顶 6(密集波放宽)
      const groupCount = Math.min(perType + (t === 0 ? total - perType * chosenTypes.length : 0), 6);
      const template = {
        enemy: entry.id,
        count: groupCount,
        spacing: 50 + Math.random() * 40,
        pattern: ['line', 'v', 'circle', 'random', 'wave'][Math.floor(Math.random() * 5)],
      };
      this.waveEnemiesSpawned += this._spawnGroup(game, template, difficulty);
    }
  }

  // ---------------------------------------------------------------------------
  // 生成波次 Boss
  // ---------------------------------------------------------------------------
  _spawnWaveBoss(game, difficulty) {
    // B: 最小波次间隔 — 距上次 Boss 阵亡不足 BOSS_MIN_WAVE_GAP 波时跳过本波 Boss
    if (this.waveNumber - (this._lastBossWave || 0) < BOSS_MIN_WAVE_GAP) return;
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
        game.addMessage('⚠️ 首领即将来袭！准备迎战！', '#ff4444');
      }

      // 屏幕闪光 effect
      if (game.addShake) game.addShake(5);
    }

    this._bossWarningTimer += 16; // ~60fps

    // 2 秒警告后生成 Boss
    if (this._bossWarningTimer < 2000) return;
    this._bossWarningShown = false;

    // v3.4 多 Boss 波次支持（Wave 10=1只，Wave 20+=2只协同，Wave 40+=3只终局）
    const rotation = (GAME_CONFIG.WAVE_BOSS_ROTATION && GAME_CONFIG.WAVE_BOSS_ROTATION.length)
      ? GAME_CONFIG.WAVE_BOSS_ROTATION
      : this.waveBossTypes;
    const bossCount = (window.CombatScaling && typeof window.CombatScaling.getMultiBossCount === 'function')
      ? window.CombatScaling.getMultiBossCount(this.waveNumber)
      : (this.waveNumber >= 20 ? 2 : 1);
    const finalMap = GAME_CONFIG.FINAL_BOSS_WAVES;
    const baseBossIdx = Math.max(0, Math.floor(this.waveNumber / 10) - 1);
    const W = GAME_CONFIG.BALANCE.CANVAS_WIDTH;
    const xRatios = bossCount === 1 ? [0.5] : (bossCount === 2 ? [0.30, 0.70] : [0.22, 0.50, 0.78]);
    const multiHpFactor = bossCount === 1 ? 1.0 : (bossCount === 2 ? 0.78 : 0.65);
    const spawnedNames = [];

    for (let bi = 0; bi < bossCount; bi++) {
      let bossType;
      if (bi === 0 && finalMap && finalMap[this.waveNumber]) {
        bossType = finalMap[this.waveNumber];
      } else {
        bossType = rotation[(baseBossIdx + bi) % rotation.length];
      }
      const template = GAME_CONFIG.ENEMIES[bossType];
      if (!template) continue;

      const scaledTemplate = Object.assign({}, template);
      var bossHpScale = Math.pow(1 + this.waveNumber * 0.06, 2) * multiHpFactor;
      if (template.isFinalBoss) bossHpScale *= 1.35;
      if (window.game && window.game.bossHpMultiplier) bossHpScale *= window.game.bossHpMultiplier;
      scaledTemplate.hp = Math.floor(template.hp * bossHpScale);
      const waveDmgScale = 1 + this.waveNumber * 0.04;
      scaledTemplate.damage = Math.floor(template.damage * waveDmgScale);
      scaledTemplate.bulletDamage = Math.floor((template.bulletDamage || template.damage) * waveDmgScale);
      scaledTemplate.bossName = template.name;

      const opts = {
        x: Math.round(W * xRatios[bi]),
        y: -100 - bi * 35,
      };
      const enemy = new Enemy(opts, scaledTemplate, difficulty);
      enemy.bossName = template.name;
      if (bi === 0 && window.audio) window.audio.playBossEntrance(bossType);
      game.addEntity(enemy);
      spawnedNames.push(template.name);
    }

    if (game.addMessage && spawnedNames.length > 0) {
      if (spawnedNames.length > 1) {
        game.addMessage(`🔥 多重首领降临：${spawnedNames.join(' ＋ ')}！`, '#ff33aa');
        if (game.addShake) game.addShake(10);
      } else {
        game.addMessage(`👹 ${spawnedNames[0]} 出现了！`, '#ff4444');
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 生成中 Boss
  // ---------------------------------------------------------------------------
  _spawnMidBoss(game, difficulty) {
    // B: 最小波次间隔 — 距上次 Boss 阵亡不足 BOSS_MIN_WAVE_GAP 波时跳过中 Boss
    if (this.waveNumber - (this._lastBossWave || 0) < BOSS_MIN_WAVE_GAP) return;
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
    // 中Boss 显示血条需要名称(与 Boss 一致)
    enemy.bossName = template.name;
    // 中Boss 入场专属音效(ext_mid_* 走 playBossEntrance 通用分支)
    if (window.audio) window.audio.playBossEntrance(midId);
    game.addEntity(enemy);

    if (game.addMessage) {
      game.addMessage(`💀 中阶首领「${template.name}」出现！`, '#ff8844');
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
    // B: 最小波次间隔 — 距上次 Boss 阵亡不足 BOSS_MIN_WAVE_GAP 波时不再生成
    // (main.js 的分数触发 checkBossSpawn 也会走到这里)
    if (this.waveNumber - (this._lastBossWave || 0) < BOSS_MIN_WAVE_GAP) return;
    const template = GAME_CONFIG.ENEMIES.boss;
    const opts = {
      x: GAME_CONFIG.BALANCE.CANVAS_WIDTH / 2,
      y: -80,
    };
    const enemy = new Enemy(opts, template, game.difficulty);
    // D: 补齐入场音效(此分支原无任何 Boss 音效)
    if (window.audio) window.audio.playBossEntrance('boss');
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
      // T27: 侧边/斜角入场的警告箭头显示在屏幕边缘内,实际生成点仍在屏幕外
      const entry = this._computeEntryInfo(pos, cfg, enemyConfig);
      this._spawnWarnings.push({
        x: (entry.warnX !== undefined) ? entry.warnX : pos.x,
        y: (entry.warnY !== undefined) ? entry.warnY : pos.y,
        spawnX: pos.x,
        spawnY: pos.y,
        timer: 0,
        duration: this.WARNING_DURATION,
        config: enemyConfig,
        difficulty: difficulty,
        entryDir: entry.dir,
        entryTimer: entry.timer,
      });
    }
    return count;
  }

  // C: 分批发散 — 执行到期的生成批次(每批一个小队,批次间间隔 0.4-0.8s)。
  // 执行前复查同屏上限(间隔期间场上可能已满);对局结束(reset)时队列整体清空。
  _flushPendingBatches(dt, game, spawnRules) {
    if (!this._pendingBatches || this._pendingBatches.length === 0) return;
    for (let i = this._pendingBatches.length - 1; i >= 0; i--) {
      const batch = this._pendingBatches[i];
      batch.delay -= dt * 1000;
      if (batch.delay > 0) continue;
      this._pendingBatches.splice(i, 1);
      // 执行前复查同屏上限
      let activeEnemies = 0;
      for (let j = 0; j < game.enemies.length; j++) {
        if (game.enemies[j].active && !game.enemies[j].isBoss) activeEnemies++;
      }
      if (activeEnemies >= this._getMaxEnemiesOnScreen(spawnRules)) continue;
      for (const template of batch.templates) {
        this.waveEnemiesSpawned += this._spawnGroup(game, template, batch.difficulty);
      }
    }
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

    // T27: 多方向入场 — 为每只敌人随机分配入场边缘(顶部入场保留原行为)。
    // topLeft/topRight 起点在屏幕外左上/右上角,速度矢量由 _computeEntryInfo
    // 指向竞技场中心附近; left/right 从屏幕外左右侧飞入。
    for (let i = 0; i < positions.length; i++) {
      const edge = this._pickEntryEdge();
      if (edge === 'top') {
        // A2: 顶部入场保留原行为,但生成点 y 钳制到 -60 内
        // (random 队形可能把 y 甩到 -120,入场耗时过长)。
        positions[i].y = Math.max(-60, positions[i].y);
        continue;
      }
      const pos = positions[i];
      const margin = 25 + Math.random() * 35;
      if (edge === 'left') {
        pos.x = -margin;
        pos.y = 100 + Math.random() * (cfg.CANVAS_HEIGHT * 0.55);
      } else if (edge === 'right') {
        pos.x = cfg.CANVAS_WIDTH + margin;
        pos.y = 100 + Math.random() * (cfg.CANVAS_HEIGHT * 0.55);
      } else if (edge === 'topLeft') {
        pos.x = -margin;
        pos.y = -margin;
      } else if (edge === 'topRight') {
        pos.x = cfg.CANVAS_WIDTH + margin;
        pos.y = -margin;
      }
      pos.edge = edge;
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
    // B: 重置 Boss 阵亡波次(负数起始,使首只 Boss 不受间隔限制)
    this._lastBossWave = -BOSS_MIN_WAVE_GAP;
    // 重置波次系统
    this.waveNumber = 0;
    this.waveState = 'pause';
    this.wavePauseTimer = 0;
    this.waveEnemiesSpawned = 0;
    this.waveEnemiesTotal = 0;
    this.waveBossSpawned = false;
    // 重置特殊波次类型状态
    this.currentWaveType = null;
    this.waveTypeTimer = 0;
    // 重置生成警告
    this._spawnWarnings = [];
    // C: 对局结束清理 — 清空未执行的分批发散批次
    this._pendingBatches = [];
  }

  // ---------------------------------------------------------------------------
  // 处理生成警告(生成前 0.5 秒红色箭头)
  // ---------------------------------------------------------------------------
  _processWarnings(dt, game) {
    for (let i = this._spawnWarnings.length - 1; i >= 0; i--) {
      const w = this._spawnWarnings[i];
      w.timer += dt * 1000;

      if (w.timer >= w.duration) {
        // 警告过期: 生成敌人(特殊波次类型在此应用 hp/speed/弹幕修正)
        // T27: 侧边/斜角入场使用屏幕外生成点(spawnX/spawnY)并注入入场漂移
        const opts = {
          x: (w.spawnX !== undefined) ? w.spawnX : w.x,
          y: (w.spawnY !== undefined) ? w.spawnY : w.y,
        };
        if (w.entryDir) {
          opts.entryDir = w.entryDir;
          opts.entryTimer = w.entryTimer || 0;
        }
        const config = this._applyWaveTypeMods(w.config);
        const enemy = createEnemy(opts, config, w.difficulty);
        game.addEntity(enemy);
        this._spawnWarnings.splice(i, 1);
      }
    }
  }

  // 将当前特殊波次类型的 mods 应用到敌人模板(克隆原模板,不改共享配置)
  _applyWaveTypeMods(config) {
    const wt = this.currentWaveType;
    if (!wt || !wt.mods) return config;
    const m = wt.mods;
    if (!m.hpMult && !m.speedMult && !m.bulletCountMult && !m.bulletSpeedMult) return config;

    const c = Object.assign({}, config);
    if (m.hpMult) c.hp = Math.max(1, Math.floor((c.hp || 20) * m.hpMult));
    if (m.speedMult) c.speed = Math.max(10, Math.floor((c.speed || 30) * m.speedMult));
    if (m.bulletCountMult) c.bulletCount = Math.max(1, Math.floor((c.bulletCount || 1) * m.bulletCountMult));
    if (m.bulletSpeedMult) c.bulletSpeed = Math.max(60, Math.floor((c.bulletSpeed || 200) * m.bulletSpeedMult));
    return c;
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
  this.drawLayer = window.__layerBinding      ? window.__layerBinding.layerFor(this, 'DamageZone')      : 1;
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
  this.drawLayer = window.__layerBinding      ? window.__layerBinding.layerFor(this, 'Destructible')      : 2;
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
    if (!window.game) return;
    if (window.ParticleSystem) ParticleSystem.explosion(this.x, this.y, 'small');
    if (this.type === 'crystal') {
      // 掉落 1 个物品
      if (typeof window._spawnItem === 'function') {
        var items = ['health', 'energy', 'shield'];
        window._spawnItem(this.x, this.y, items[Math.floor(Math.random() * items.length)]);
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
        // 注: 原引用 g._waveSpawner 从未被赋值,事件实际永不触发;改用模块级登记
        if (!g || !_activeWaveSpawner) return;
        // B: 最小波次间隔 — 距上次 Boss 阵亡不足 BOSS_MIN_WAVE_GAP 波时跳过
        if (_activeWaveSpawner.waveNumber - (_activeWaveSpawner._lastBossWave || 0) < BOSS_MIN_WAVE_GAP) return;
        // 立即生成一个迷你 Boss
        var bossTemplates = ['boss_guardian', 'boss_summoner'];
        var tplId = bossTemplates[Math.floor(Math.random() * bossTemplates.length)];
        var tpl = GAME_CONFIG.ENEMIES[tplId];
        if (tpl) {
          var boss = new Enemy({ x: g.width * (0.2 + Math.random() * 0.6), y: -60 }, tpl, g.difficulty);
          // D: 补齐入场音效(该分支原无任何 Boss 音效)
          if (window.audio) window.audio.playBossEntrance(tplId);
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
  // F2-F4 新实体类(Obstacle 已移至 obstacles.js,由该文件导出)
  window.DamageZone = DamageZone;
  window.Destructible = Destructible;
  window.EventManager = EventManager;
}
