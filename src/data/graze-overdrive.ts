/**
 * 擦弹与过载冲刺系统（Graze & Overdrive）—— STG 核心微操玩法层（v3.2）。
 *
 * 设计目标：
 *   1. 擦弹（Graze）：敌弹擦过判定点外圈（未命中本体）时积攒过载能量，
 *      奖励高风险走位，把「躲弹幕」从纯防守变成进攻资源。
 *   2. 相位冲刺（Phase Dash）：短冷却位移 + 0.28s 无敌帧 + 清除近身弹幕，
 *      让玩家在高压弹幕中拥有主动破局手段。
 *   3. 过载爆发（Overdrive）：能量满 100% 后手动释放（或致命伤自动保命），
 *      清屏周边弹幕并进入 6 秒过载：射速 +35%、攻击 +25%、敌弹减速 30%。
 *
 * 全纯函数、无副作用、无每帧分配，便于单测与回归。
 */

export interface GrazeOverdriveTuning {
  maxMeter: number;
  grazeGain: number;
  killGainNormal: number;
  killGainElite: number;
  killGainBoss: number;
  dashClearGainPerBullet: number;
  dashCooldownMs: number;
  dashDurationMs: number;
  dashClearRadius: number;
  overdriveDurationMs: number;
  overdriveClearRadius: number;
  overdriveFireRateBonus: number;
  overdriveAttackBonus: number;
  overdriveEnemyBulletSlow: number;
  grazeRadiusPadding: number;
  grazeComboWindowMs: number;
}

export const DEFAULT_GRAZE_OVERDRIVE_TUNING: GrazeOverdriveTuning = {
  maxMeter: 100,
  grazeGain: 7,
  killGainNormal: 1.5,
  killGainElite: 5,
  killGainBoss: 18,
  dashClearGainPerBullet: 2.5,
  dashCooldownMs: 3200,
  dashDurationMs: 280,
  dashClearRadius: 68,
  overdriveDurationMs: 6000,
  overdriveClearRadius: 230,
  overdriveFireRateBonus: 0.35,
  overdriveAttackBonus: 0.25,
  overdriveEnemyBulletSlow: 0.30,
  grazeRadiusPadding: 24,
  grazeComboWindowMs: 2400,
};

export interface GrazeOverdriveState {
  meter: number;
  overdriveActiveMs: number;
  dashCooldownMs: number;
  dashActiveMs: number;
  grazeCount: number;
  grazeCombo: number;
  grazeComboTimerMs: number;
  dashCount: number;
  overdriveCount: number;
}

export interface GrazeOverdriveEffects {
  isOverdrive: boolean;
  isDashing: boolean;
  ready: boolean;
  meterRatio: number;
  dashCooldownRatio: number;
  fireRateMultiplier: number;
  attackMultiplier: number;
  enemyBulletSpeedMultiplier: number;
}

function finiteOr(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function createGrazeOverdriveState(): GrazeOverdriveState {
  return {
    meter: 0,
    overdriveActiveMs: 0,
    dashCooldownMs: 0,
    dashActiveMs: 0,
    grazeCount: 0,
    grazeCombo: 0,
    grazeComboTimerMs: 0,
    dashCount: 0,
    overdriveCount: 0,
  };
}

export function applyGraze(
  prev: GrazeOverdriveState,
  opts: { chargeMult?: number } = {},
  t: GrazeOverdriveTuning = DEFAULT_GRAZE_OVERDRIVE_TUNING,
): { state: GrazeOverdriveState; energyGain: number; readyNow: boolean } {
  const mult = Math.max(0.1, finiteOr(opts.chargeMult, 1));
  const comboBonus = Math.min(0.5, prev.grazeCombo * 0.04);
  const rawGain = t.grazeGain * mult * (1 + comboBonus);
  // 过载期间不重复积攒能量，避免无限续杯
  const energyGain = prev.overdriveActiveMs > 0 ? 0 : rawGain;
  const wasReady = prev.meter >= t.maxMeter;
  const meter = Math.min(t.maxMeter, prev.meter + energyGain);
  const next: GrazeOverdriveState = {
    ...prev,
    meter,
    grazeCount: prev.grazeCount + 1,
    grazeCombo: prev.grazeCombo + 1,
    grazeComboTimerMs: t.grazeComboWindowMs,
  };
  return { state: next, energyGain, readyNow: !wasReady && meter >= t.maxMeter };
}

export function applyOverdriveKill(
  prev: GrazeOverdriveState,
  kind: 'normal' | 'elite' | 'boss' = 'normal',
  opts: { chargeMult?: number } = {},
  t: GrazeOverdriveTuning = DEFAULT_GRAZE_OVERDRIVE_TUNING,
): { state: GrazeOverdriveState; readyNow: boolean } {
  if (prev.overdriveActiveMs > 0) return { state: prev, readyNow: false };
  const mult = Math.max(0.1, finiteOr(opts.chargeMult, 1));
  const base = kind === 'boss'
    ? t.killGainBoss
    : kind === 'elite'
      ? t.killGainElite
      : t.killGainNormal;
  const wasReady = prev.meter >= t.maxMeter;
  const meter = Math.min(t.maxMeter, prev.meter + base * mult);
  return {
    state: { ...prev, meter },
    readyNow: !wasReady && meter >= t.maxMeter,
  };
}

export function applyDashBulletClear(
  prev: GrazeOverdriveState,
  clearedCount: number,
  opts: { chargeMult?: number } = {},
  t: GrazeOverdriveTuning = DEFAULT_GRAZE_OVERDRIVE_TUNING,
): { state: GrazeOverdriveState; readyNow: boolean } {
  const count = Math.max(0, Math.floor(finiteOr(clearedCount, 0)));
  if (count <= 0 || prev.overdriveActiveMs > 0) return { state: prev, readyNow: false };
  const mult = Math.max(0.1, finiteOr(opts.chargeMult, 1));
  const wasReady = prev.meter >= t.maxMeter;
  const meter = Math.min(t.maxMeter, prev.meter + count * t.dashClearGainPerBullet * mult);
  return {
    state: { ...prev, meter },
    readyNow: !wasReady && meter >= t.maxMeter,
  };
}

export function tryPhaseDash(
  prev: GrazeOverdriveState,
  opts: { cooldownMult?: number } = {},
  t: GrazeOverdriveTuning = DEFAULT_GRAZE_OVERDRIVE_TUNING,
): { state: GrazeOverdriveState; dashed: boolean } {
  if (prev.dashCooldownMs > 0 || prev.dashActiveMs > 0) {
    return { state: prev, dashed: false };
  }
  const cdMult = Math.max(0.35, Math.min(2.0, finiteOr(opts.cooldownMult, 1)));
  return {
    dashed: true,
    state: {
      ...prev,
      dashActiveMs: t.dashDurationMs,
      dashCooldownMs: Math.round(t.dashCooldownMs * cdMult),
      dashCount: prev.dashCount + 1,
    },
  };
}

export function tryActivateOverdrive(
  prev: GrazeOverdriveState,
  opts: { durationMult?: number; force?: boolean } = {},
  t: GrazeOverdriveTuning = DEFAULT_GRAZE_OVERDRIVE_TUNING,
): { state: GrazeOverdriveState; activated: boolean } {
  if (prev.overdriveActiveMs > 0) return { state: prev, activated: false };
  if (!opts.force && prev.meter < t.maxMeter) return { state: prev, activated: false };
  const durMult = Math.max(0.5, Math.min(2.0, finiteOr(opts.durationMult, 1)));
  return {
    activated: true,
    state: {
      ...prev,
      meter: 0,
      overdriveActiveMs: Math.round(t.overdriveDurationMs * durMult),
      overdriveCount: prev.overdriveCount + 1,
    },
  };
}

export function tickGrazeOverdrive(
  prev: GrazeOverdriveState,
  dtMs: number,
  t: GrazeOverdriveTuning = DEFAULT_GRAZE_OVERDRIVE_TUNING,
): { state: GrazeOverdriveState; endedOverdrive: boolean; dashReadyNow: boolean } {
  void t;
  const dt = Math.max(0, finiteOr(dtMs, 0));
  const wasOverdrive = prev.overdriveActiveMs > 0;
  const wasDashCooling = prev.dashCooldownMs > 0;

  const overdriveActiveMs = Math.max(0, prev.overdriveActiveMs - dt);
  const dashActiveMs = Math.max(0, prev.dashActiveMs - dt);
  const dashCooldownMs = Math.max(0, prev.dashCooldownMs - dt);
  const grazeComboTimerMs = Math.max(0, prev.grazeComboTimerMs - dt);
  const grazeCombo = grazeComboTimerMs > 0 ? prev.grazeCombo : 0;

  return {
    state: {
      ...prev,
      overdriveActiveMs,
      dashActiveMs,
      dashCooldownMs,
      grazeComboTimerMs,
      grazeCombo,
    },
    endedOverdrive: wasOverdrive && overdriveActiveMs === 0,
    dashReadyNow: wasDashCooling && dashCooldownMs === 0,
  };
}

export function grazeOverdriveEffects(
  state: GrazeOverdriveState,
  t: GrazeOverdriveTuning = DEFAULT_GRAZE_OVERDRIVE_TUNING,
): GrazeOverdriveEffects {
  const isOverdrive = state.overdriveActiveMs > 0;
  const isDashing = state.dashActiveMs > 0;
  const meterRatio = t.maxMeter > 0 ? Math.max(0, Math.min(1, state.meter / t.maxMeter)) : 0;
  const dashCooldownRatio = t.dashCooldownMs > 0
    ? Math.max(0, Math.min(1, state.dashCooldownMs / t.dashCooldownMs))
    : 0;
  return {
    isOverdrive,
    isDashing,
    ready: !isOverdrive && state.meter >= t.maxMeter,
    meterRatio,
    dashCooldownRatio,
    fireRateMultiplier: isOverdrive ? 1 + t.overdriveFireRateBonus : 1,
    attackMultiplier: isOverdrive ? 1 + t.overdriveAttackBonus : 1,
    enemyBulletSpeedMultiplier: isOverdrive ? Math.max(0.3, 1 - t.overdriveEnemyBulletSlow) : 1,
  };
}
