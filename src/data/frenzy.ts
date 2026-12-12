/**
 * 杀潮（Frenzy）—— 割草手感的核心层。
 *
 * 目标：让「连续击杀」这件事本身产生正反馈，而不是只靠数值堆。
 * 玩家快速清掉一小群敌人时，会获得一段短暂的过载窗口：射速更快、
 * 击杀带小范围爆裂。窗口内继续击杀可以把窗口续上，于是形成
 * 「越打越顺」的连锁；一旦断手，窗口衰减，压力回到基线。
 *
 * 为什么这样设计（而不是直接给数值）：
 *   - 割草爽感来自**节奏**，不是来自伤害数字。过载窗口把「清场速度」
 *     变成可感知的东西：清得快，下一波更快。
 *   - 用「衰减」而不是「计分」来约束上限。加成分三档递增但绝对上限很低
 *     （射速最多 +45%、爆裂半径最多 70px），所以它放大已有 build，
 *     不会替代 build —— 保住难度曲线，不会变成无脑爽。
 *   - 全纯函数、无副作用、无随机，可单测与回归快照。
 *
 * 与已有系统的关系：
 *   - combo（连击）仍由 legacy main.js 维护，用于分数倍率；
 *   - frenzy 是独立节奏层，只影响射速与击杀爆裂，不改分数；
 *   - 两者都读同一个 `kill` 事件，互不依赖。
 */

/** 档位。 */
export type FrenzyTier = 'idle' | 'warm' | 'hot' | 'blazing';

/** 杀潮状态。 */
export interface FrenzyState {
  /** 当前蓄能值（0..maxMeter）。 */
  meter: number;
  /** 档位。 */
  tier: FrenzyTier;
  /** 射速倍率（1 = 无变化）。 */
  fireRateMultiplier: number;
  /** 击杀爆裂半径（0 = 无爆裂）。 */
  killBlastRadius: number;
  /** 击杀爆裂伤害占比（相对击杀目标最大生命的比例）。 */
  killBlastDamageRatio: number;
  /** 蓄能衰减速率（每秒），供 UI 预示。 */
  decayPerSecond: number;
}

/** 曲线参数。 */
export interface FrenzyTuning {
  /** 蓄能上限。 */
  maxMeter: number;
  /** 每次击杀增加多少蓄能。 */
  gainPerKill: number;
  /** 精英击杀额外蓄能。 */
  gainPerEliteKill: number;
  /** Boss 击杀额外蓄能。 */
  gainPerBossKill: number;
  /** 每秒衰减。 */
  decayPerSecond: number;
  /** 多久没击杀后开始衰减（毫秒）。 */
  decayDelayMs: number;
  /** 档位阈值（占上限比例）。 */
  warmAt: number;
  hotAt: number;
  blazingAt: number;
  /** 各档射速加成（相对基线的比例）。 */
  warmFireRate: number;
  hotFireRate: number;
  blazingFireRate: number;
  /** 各档爆裂半径（像素）。 */
  warmBlastRadius: number;
  hotBlastRadius: number;
  blazingBlastRadius: number;
  /** 爆裂伤害占目标最大生命的比例（各档相同，避免叠乘失控）。 */
  blastDamageRatio: number;
}

export const DEFAULT_FRENZY_TUNING: FrenzyTuning = {
  maxMeter: 100,
  gainPerKill: 4,
  gainPerEliteKill: 10,
  gainPerBossKill: 25,
  decayPerSecond: 9,
  decayDelayMs: 1600,
  warmAt: 0.24,
  hotAt: 0.52,
  blazingAt: 0.8,
  warmFireRate: 0.12,
  hotFireRate: 0.26,
  blazingFireRate: 0.45,
  warmBlastRadius: 0,
  hotBlastRadius: 42,
  blazingBlastRadius: 70,
  blastDamageRatio: 0.18,
};

/** 一次击杀事件。 */
export interface KillEvent {
  /** 击杀种类。 */
  kind: 'normal' | 'elite' | 'boss';
}

/** 推进结果。 */
export interface FrenzyStep {
  state: FrenzyState;
  /** 本帧是否跨过了档位（用于音效/闪光，只在升档时为 true）。 */
  tierUp: boolean;
}

function tierOf(meter: number, t: FrenzyTuning): FrenzyTier {
  const r = t.maxMeter > 0 ? meter / t.maxMeter : 0;
  if (r >= t.blazingAt) return 'blazing';
  if (r >= t.hotAt) return 'hot';
  if (r >= t.warmAt) return 'warm';
  return 'idle';
}

function stateOf(meter: number, t: FrenzyTuning, decayPerSecond: number): FrenzyState {
  const tier = tierOf(meter, t);
  const clamp = (v: number) => Math.max(0, v);
  let fire = 0;
  let radius = 0;
  if (tier === 'warm') { fire = t.warmFireRate; radius = t.warmBlastRadius; }
  else if (tier === 'hot') { fire = t.hotFireRate; radius = t.hotBlastRadius; }
  else if (tier === 'blazing') { fire = t.blazingFireRate; radius = t.blazingBlastRadius; }
  return {
    meter: clamp(meter),
    tier,
    fireRateMultiplier: 1 + clamp(fire),
    killBlastRadius: clamp(radius),
    killBlastDamageRatio: radius > 0 ? t.blastDamageRatio : 0,
    decayPerSecond: clamp(decayPerSecond),
  };
}

/** 初始（空）状态。 */
export function createFrenzyState(t: FrenzyTuning = DEFAULT_FRENZY_TUNING): FrenzyState {
  return stateOf(0, t, 0);
}

/**
 * 记录一次击杀。返回新的蓄能值与档位。
 *
 * 纯函数：不修改入参，返回新状态，便于重放与测试。
 */
export function applyKill(
  prev: FrenzyState,
  event: KillEvent,
  t: FrenzyTuning = DEFAULT_FRENZY_TUNING,
): { state: FrenzyState; tierUp: boolean } {
  const gain = event.kind === 'boss'
    ? t.gainPerBossKill
    : event.kind === 'elite'
      ? t.gainPerEliteKill
      : t.gainPerKill;
  const before = prev.tier;
  const meter = Math.min(t.maxMeter, prev.meter + gain);
  const state = stateOf(meter, t, prev.decayPerSecond);
  return { state, tierUp: state.tier !== before && state.tier !== 'idle' };
}

/**
 * 推进时间。
 *
 * @param prev 上一状态
 * @param dtMs 距上一帧的毫秒数
 * @param sinceLastKillMs 距上一次击杀已过的毫秒（用于衰减延迟）
 */
export function tickFrenzy(
  prev: FrenzyState,
  dtMs: number,
  sinceLastKillMs: number,
  t: FrenzyTuning = DEFAULT_FRENZY_TUNING,
): FrenzyState {
  const dt = Math.max(0, Math.min(Number(dtMs) || 0, 1000));
  const since = Math.max(0, Number(sinceLastKillMs) || 0);
  // 状态缺失/被写坏时按"空状态"恢复，而不是抛错。
  // 这是手感层：它坏了不该让整局战斗停下来。
  const meter0 = prev && isFinite(prev.meter) ? prev.meter : 0;
  if (meter0 <= 0) return stateOf(0, t, 0);

  // 击杀后有一段宽限期，避免「杀完立刻掉档」的手感断裂
  const decaying = since >= t.decayDelayMs;
  const decay = decaying ? (dt / 1000) * t.decayPerSecond : 0;
  const meter = Math.max(0, meter0 - decay);
  return stateOf(meter, t, decaying ? t.decayPerSecond : 0);
}

/** 从 BALANCE 读取覆盖（缺字段保留默认）。 */
export function frenzyTuningFromBalance(
  balance: Record<string, unknown> | undefined,
): FrenzyTuning {
  const t = { ...DEFAULT_FRENZY_TUNING };
  if (!balance) return t;
  const pick = (key: string, fallback: number): number => {
    const v = balance[key];
    return typeof v === 'number' && isFinite(v) ? v : fallback;
  };
  t.maxMeter = pick('FRENZY_MAX', t.maxMeter);
  t.gainPerKill = pick('FRENZY_GAIN_PER_KILL', t.gainPerKill);
  t.gainPerEliteKill = pick('FRENZY_GAIN_PER_ELITE', t.gainPerEliteKill);
  t.gainPerBossKill = pick('FRENZY_GAIN_PER_BOSS', t.gainPerBossKill);
  t.decayPerSecond = pick('FRENZY_DECAY_PER_SEC', t.decayPerSecond);
  t.decayDelayMs = pick('FRENZY_DECAY_DELAY_MS', t.decayDelayMs);
  t.blazingFireRate = pick('FRENZY_BLAZING_FIRE_RATE', t.blazingFireRate);
  t.blazingBlastRadius = pick('FRENZY_BLAZING_BLAST_RADIUS', t.blazingBlastRadius);
  return t;
}
