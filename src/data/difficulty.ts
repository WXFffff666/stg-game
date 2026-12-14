/**
 * 难度曲线 —— 单一事实源。
 *
 * 历史问题：难度被 12 个独立旋钮乘在 5 个文件里（config DIFFICULTY_* /
 * BALANCE 相位常量 / main.js 的 3 段 if-else / 无尽 30 波缩放 / Boss 递增），
 * 调平衡时无法回答「第 20 分钟该有多难」，也测不出来 —— 只能靠玩。
 *
 * 本模块把整局难度收成一个纯函数 `computeDifficulty(state)`：
 * 输入只有时间、分数、波次、Boss 击杀数，输出这一帧要用的全部倍率。
 * 无副作用、无 DOM、无 Math.random，可以单测与回归快照。
 *
 * 设计目标（割草爽游 + 保留挑战）：
 *   0-5 分钟   压力极低，玩家在攒武器/技能，几乎不该死
 *   5-15 分钟  标准压力，玩家开始感到需要位移与取舍
 *   15-30 分钟 敌人变肉、弹幕变密，容错下降
 *   30 分钟+   无尽厚墙，靠 build 质量推进而非反应速度
 */

/** 难度相位。 */
export type DifficultyPhase = 'warmup' | 'standard' | 'hardening' | 'endless';

/** 计算所需的全部输入。 */
export interface DifficultyInput {
  /** 本局已进行时间（毫秒）。 */
  gameTimeMs: number;
  /** 当前分数。 */
  score: number;
  /** 当前波次（无尽模式下会持续增长）。 */
  waveNumber: number;
  /** 本局已击杀 Boss 数。 */
  bossKills: number;
  /**
   * 玩家战力指数（可选，缺省 0）。
   *
   * 为什么需要这个输入：纯时间/分数难度曲线假设"玩家变强"与"时间流逝"
   * 同步。实际不是 —— 一个把 8 个槽全堆到 Lv8、被动全满的 build，输出
   * 能比同时间的平庸 build 高一个数量级，而难度只看时间，于是后期变成
   * 无脑推平（用户反馈"到后面随便都能过"）。把战力作为显式输入，
   * 难度才能跟着 build 走，而不是跟着钟走。
   *
   * 缺省为 0 时本项完全不参与计算（回归曲线与历史完全一致）。
   */
  power?: number;
}

/** 这一帧应采用的全部难度参数。 */
export interface DifficultyOutput {
  /** 难度等级（喂给敌机属性缩放与波次生成器）。 */
  difficulty: number;
  /** 敌人 HP 倍率。 */
  hpMultiplier: number;
  /** 经验倍率。 */
  xpMultiplier: number;
  /** 掉落倍率。 */
  dropMultiplier: number;
  /** Boss HP 倍率。 */
  bossHpMultiplier: number;
  /** 当前相位，供 HUD 与调参用。 */
  phase: DifficultyPhase;
}

/** 曲线参数（从 BALANCE 读，缺省时用这里的值）。 */
export interface DifficultyTuning {
  earlyPhaseEndMs: number;
  midPhaseEndMs: number;
  earlyHpMultiplier: number;
  earlyXpMultiplier: number;
  earlyDropMultiplier: number;
  lateDifficultyScale: number;
  difficultyIntervalMs: number;
  maxDifficulty: number;
  bossFirstHpScale: number;
  bossScalingPerKill: number;
  maxBossHpMultiplier: number;
  scorePerDifficulty: number;
  /**
   * 战力 → 难度的换算权重（每 1 点战力折算多少难度）。
   * 0 表示关闭战力项（power 输入被忽略，与历史曲线完全一致）。
   */
  powerDifficultyWeight: number;
  /** 战力可以贡献的难度上限（防止极端 build 把难度推到不可玩）。 */
  maxPowerDifficulty: number;
  /** 战力贡献的 HP 倍率系数（与难度加成叠加，同样有上限）。 */
  powerHpWeight: number;
}

export const DEFAULT_TUNING: DifficultyTuning = {
  earlyPhaseEndMs: 300_000,
  midPhaseEndMs: 900_000,
  earlyHpMultiplier: 0.8,
  earlyXpMultiplier: 1.2,
  earlyDropMultiplier: 1.5,
  lateDifficultyScale: 0.08,
  difficultyIntervalMs: 45_000,
  maxDifficulty: 100,
  bossFirstHpScale: 0.7,
  bossScalingPerKill: 0.12,
  maxBossHpMultiplier: 5.0,
  scorePerDifficulty: 5_000,
  /*
   * 战力项默认值。
   *
   * 战力单位定义（src/data/power-score.ts 计算）：把"已装备武器等级总和"
   * 与"已学技能层数总和"折算成一个可比的标量，满配 build 约 60-90。
   * 权重 0.35 意味着满配 build 额外贡献 21-31 点难度（对应对手 HP
   * 约 +1.2~1.8 倍），足以让堆满 build 的后期重新需要位移与取舍，
   * 而不会把前期压死（前期战力低，贡献接近 0）。
   */
  powerDifficultyWeight: 0.35,
  maxPowerDifficulty: 30,
  powerHpWeight: 0.03,
};

/** 从 GAME_CONFIG.BALANCE 覆盖默认值（缺字段就保留默认）。 */
export function tuningFromBalance(balance: Record<string, unknown> | undefined): DifficultyTuning {
  const t = { ...DEFAULT_TUNING };
  if (!balance) return t;
  const pick = (key: string, fallback: number): number => {
    const v = balance[key];
    return typeof v === 'number' && isFinite(v) ? v : fallback;
  };
  t.earlyPhaseEndMs = pick('EARLY_PHASE_END', t.earlyPhaseEndMs);
  t.midPhaseEndMs = pick('MID_PHASE_END', t.midPhaseEndMs);
  t.earlyHpMultiplier = pick('EARLY_HP_MULTIPLIER', t.earlyHpMultiplier);
  t.earlyXpMultiplier = pick('EARLY_XP_MULTIPLIER', t.earlyXpMultiplier);
  t.earlyDropMultiplier = pick('EARLY_DROP_MULTIPLIER', t.earlyDropMultiplier);
  t.lateDifficultyScale = pick('LATE_DIFFICULTY_SCALE', t.lateDifficultyScale);
  t.difficultyIntervalMs = pick('DIFFICULTY_INTERVAL', t.difficultyIntervalMs);
  t.maxDifficulty = pick('MAX_DIFFICULTY', t.maxDifficulty);
  t.bossFirstHpScale = pick('BOSS_FIRST_HP_SCALE', t.bossFirstHpScale);
  t.bossScalingPerKill = pick('BOSS_SCALING_PER_KILL', t.bossScalingPerKill);
  t.maxBossHpMultiplier = pick('MAX_BOSS_HP_MULTIPLIER', t.maxBossHpMultiplier);
  t.powerDifficultyWeight = pick('POWER_DIFFICULTY_WEIGHT', t.powerDifficultyWeight);
  t.maxPowerDifficulty = pick('MAX_POWER_DIFFICULTY', t.maxPowerDifficulty);
  t.powerHpWeight = pick('POWER_HP_WEIGHT', t.powerHpWeight);
  return t;
}

/**
 * 计算这一帧的难度参数。
 *
 * 相位规则（与旧实现等价，但收在一处）：
 *   warmup    t < earlyPhaseEnd     难度 -1，敌方 HP×0.8，经验×1.2，掉落×1.5
 *   standard  t < midPhaseEnd       难度 = base，全部倍率 1
 *   hardening t >= midPhaseEnd      难度 = base + 后期加成，HP 随时间抬升
 *   endless   wave > 30             额外按波次平方根抬升（有上限）
 */
export function computeDifficulty(
  input: DifficultyInput,
  tuning: DifficultyTuning = DEFAULT_TUNING,
): DifficultyOutput {
  const time = Math.max(0, Number(input.gameTimeMs) || 0);
  const score = Math.max(0, Number(input.score) || 0);
  const wave = Math.max(0, Number(input.waveNumber) || 0);
  const bossKills = Math.max(0, Number(input.bossKills) || 0);

  // 基础难度：分数与时间各贡献一档
  const baseDifficulty =
    Math.floor(score / tuning.scorePerDifficulty) +
    Math.floor(time / tuning.difficultyIntervalMs);

  let phase: DifficultyPhase;
  let difficulty: number;
  let hpMultiplier: number;
  let xpMultiplier: number;
  let dropMultiplier: number;

  if (time < tuning.earlyPhaseEndMs) {
    // 前期：让玩家先把 build 铺起来
    phase = 'warmup';
    difficulty = Math.max(0, baseDifficulty - 1);
    hpMultiplier = tuning.earlyHpMultiplier;
    xpMultiplier = tuning.earlyXpMultiplier;
    dropMultiplier = tuning.earlyDropMultiplier;
  } else if (time < tuning.midPhaseEndMs) {
    // 中期：标准压力
    phase = 'standard';
    difficulty = baseDifficulty;
    hpMultiplier = 1;
    xpMultiplier = 1;
    dropMultiplier = 1;
  } else {
    // 后期：难度随分钟线性抬升，HP 同步抬高
    phase = 'hardening';
    const lateMinutes = (time - tuning.midPhaseEndMs) / 60_000;
    const lateBonus = Math.floor(lateMinutes * tuning.lateDifficultyScale * 10) / 10;
    difficulty = baseDifficulty + lateBonus;
    hpMultiplier = 1 + lateBonus * 0.05;
    xpMultiplier = 1;
    dropMultiplier = 1;
  }

  // 战力项：把"玩家有多强"折算成难度与敌方 HP。
  // power 缺省 0 → 两项贡献都是 0，历史曲线完全不变（回归门禁依赖这点）。
  const power = Math.max(0, Number(input.power) || 0);
  const powerDifficulty = Math.min(
    Math.max(0, power * tuning.powerDifficultyWeight),
    tuning.maxPowerDifficulty,
  );
  const powerHpMult = 1 + powerDifficulty * tuning.powerHpWeight;
  difficulty = difficulty + powerDifficulty;
  hpMultiplier = hpMultiplier * powerHpMult;

  // 无尽：30 波后按波次平方根抬升，双重上限保证不会数值爆炸
  if (wave > 30) {
    phase = 'endless';
    const wavesBeyond30 = wave - 30;
    const endlessScale = Math.min(1 + Math.sqrt(wavesBeyond30) * 0.035, 1.75);
    hpMultiplier = Math.min(hpMultiplier * endlessScale, 6);
    difficulty = difficulty + Math.sqrt(wavesBeyond30) * 1.5;
    if (wave > 50) {
      const wavesBeyond50 = wave - 50;
      const lateHpStep = 0.008;
      hpMultiplier = Math.min(hpMultiplier * (1 + Math.sqrt(wavesBeyond50) * lateHpStep), 6);
    }
  }

  // Boss：第一个简单，之后按击杀数递增，封顶
  const bossHpMultiplier = Math.min(
    bossKills === 0
      ? tuning.bossFirstHpScale
      : 1 + bossKills * tuning.bossScalingPerKill,
    tuning.maxBossHpMultiplier,
  );

  // 难度统一封顶（无尽也不会越过 MAX_DIFFICULTY）
  const cap = phase === 'endless' ? Math.max(tuning.maxDifficulty, 120) : tuning.maxDifficulty;
  difficulty = Math.min(Math.max(0, difficulty), cap);
  // HP 同样封顶（战力项与后期加成相乘后不得越界）
  hpMultiplier = Math.min(hpMultiplier, 6);

  return {
    difficulty,
    hpMultiplier,
    xpMultiplier,
    dropMultiplier,
    bossHpMultiplier,
    phase,
  };
}
