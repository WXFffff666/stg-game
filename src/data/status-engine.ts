/**
 * status-engine.ts — v4.0.0 统一异常状态与硬控引擎（纯函数 + 轻量视觉钩子，零 DOM 依赖）
 *
 * 统一收口全技能库的冰冻、电击、致盲、破甲、减速与碎冰增伤逻辑：
 * - 冰冻（Freeze）：普通敌机完整冰封；Boss 享 42% 韧性减免与解冻后 2.6s 抗性窗口，杜绝无限控死；
 *   冰冻结束自动衔接寒霜减速，并触发冰晶爆发粒子与限流飘字。
 * - 电击（Shock）：同步 _shockTimer 与 _shockedTimer，彻底消除旧版双计时器分裂 Bug。
 * - 致盲（Blind）：同步 _blindTimer 与 blindTimer。
 * - 破甲（Armor Shred）：最高 +35% 易伤，配合碎冰（+25%）形成清晰的状态联动体系。
 */

export interface StatusFeedbackDeps {
  particles?: {
    spawn?: (x: number, y: number, opts: Record<string, unknown>) => void;
    damageNumber?: (x: number, y: number, text: string | number, color: string, isCrit?: boolean) => void;
  } | null;
  now?: number;
}

export interface FreezeOptions extends StatusFeedbackDeps {
  bypassBossImmune?: boolean;
  postSlowMs?: number;
}

export interface ShockOptions extends StatusFeedbackDeps {
  damage?: number;
  chainRange?: number;
  chainCount?: number;
}

export interface StatusResult {
  applied: boolean;
  effectiveDurationMs: number;
  resistedByBossImmune?: boolean;
}

const BOSS_FREEZE_MULT = 0.42;
const BOSS_FREEZE_IMMUNE_MS = 2600;
const MIN_FREEZE_MS = 250;
const MAX_ARMOR_SHRED = 0.35;

export function applyFreeze(enemy: any, durationMs: number, opts: FreezeOptions = {}): StatusResult {
  if (!enemy || enemy.active === false) {
    return { applied: false, effectiveDurationMs: 0 };
  }
  const now = typeof opts.now === 'number' ? opts.now : Date.now();
  const rawDur = Math.max(MIN_FREEZE_MS, Number(durationMs) || 1200);
  const isBoss = Boolean(enemy.isBoss || enemy.isMidBoss);

  if (isBoss && !opts.bypassBossImmune && enemy._freezeImmuneUntil && now < enemy._freezeImmuneUntil) {
    // 免疫窗口内仍施加寒霜减速，保持冰系流派手感不落空
    enemy.slowTimer = Math.max(enemy.slowTimer || 0, Math.round(rawDur * 0.6));
    enemy.slowAmount = Math.max(enemy.slowAmount || 0, 0.25);
    return { applied: false, effectiveDurationMs: 0, resistedByBossImmune: true };
  }

  const effDur = Math.round(isBoss ? Math.max(320, rawDur * BOSS_FREEZE_MULT) : rawDur);
  const wasFrozen = (enemy.frozenTimer || 0) > 0;
  enemy.frozenTimer = Math.max(enemy.frozenTimer || 0, effDur);

  // 自动衔接解冻后寒霜减速
  const postSlow = typeof opts.postSlowMs === 'number' ? opts.postSlowMs : 900;
  enemy.slowTimer = Math.max(enemy.slowTimer || 0, enemy.frozenTimer + postSlow);
  enemy.slowAmount = Math.max(enemy.slowAmount || 0, 0.35);

  if (isBoss) {
    enemy._freezeImmuneUntil = now + effDur + BOSS_FREEZE_IMMUNE_MS;
  }

  // 视觉反馈（单目标 600ms 节流，避免刷屏）
  const ps = opts.particles || (typeof window !== 'undefined' ? (window as any).ParticleSystem : null);
  if (ps && (!wasFrozen || !enemy._lastFreezeFxAt || now - enemy._lastFreezeFxAt >= 600)) {
    enemy._lastFreezeFxAt = now;
    if (typeof ps.spawn === 'function') {
      ps.spawn(enemy.x, enemy.y, {
        count: isBoss ? 10 : 6,
        speed: 75,
        life: 420,
        colors: ['#88eeff', '#ccf8ff', '#ffffff'],
        size: 3,
        isSquare: true,
      });
    }
    if (!wasFrozen && typeof ps.damageNumber === 'function') {
      ps.damageNumber(enemy.x, enemy.y - (enemy.size || 16) - 8, '❄️ 冻结', '#88eeff');
    }
    const aud = typeof window !== 'undefined' ? (window as any).audio : null;
    if (!wasFrozen && aud && typeof aud.playFreeze === 'function') {
      aud.playFreeze();
    }
  }

  return { applied: true, effectiveDurationMs: effDur };
}

export function applyShock(enemy: any, durationMs: number, opts: ShockOptions = {}): StatusResult {
  if (!enemy || enemy.active === false) {
    return { applied: false, effectiveDurationMs: 0 };
  }
  const effDur = Math.max(300, Math.round(Number(durationMs) || 1600));
  enemy._shockTimer = Math.max(enemy._shockTimer || 0, effDur);
  enemy._shockedTimer = Math.max(enemy._shockedTimer || 0, effDur);
  if (opts.damage && opts.damage > 0) {
    enemy._shockDamage = Math.max(enemy._shockDamage || 0, opts.damage);
  } else if (!enemy._shockDamage) {
    enemy._shockDamage = 8;
  }
  enemy._shockChainRange = Math.max(enemy._shockChainRange || 0, opts.chainRange || 130);
  enemy._shockChainCount = Math.max(enemy._shockChainCount || 0, opts.chainCount || 2);

  const ps = opts.particles || (typeof window !== 'undefined' ? (window as any).ParticleSystem : null);
  if (ps && typeof ps.spawn === 'function') {
    ps.spawn(enemy.x, enemy.y, {
      count: 4,
      speed: 85,
      life: 240,
      colors: ['#ffff66', '#88eeff', '#ffffff'],
      size: 2.2,
      isSquare: true,
    });
  }
  return { applied: true, effectiveDurationMs: effDur };
}

export function applyBlind(enemy: any, durationMs: number): StatusResult {
  if (!enemy || enemy.active === false) {
    return { applied: false, effectiveDurationMs: 0 };
  }
  const effDur = Math.max(300, Math.round(Number(durationMs) || 1400));
  enemy._blindTimer = Math.max(enemy._blindTimer || 0, effDur);
  enemy.blindTimer = Math.max(enemy.blindTimer || 0, effDur);
  return { applied: true, effectiveDurationMs: effDur };
}

export function applyArmorShred(enemy: any, amount: number, durationMs: number): StatusResult {
  if (!enemy || enemy.active === false) {
    return { applied: false, effectiveDurationMs: 0 };
  }
  const effDur = Math.max(500, Math.round(Number(durationMs) || 4000));
  const clamped = Math.max(0.05, Math.min(MAX_ARMOR_SHRED, Number(amount) || 0.15));
  enemy._armorShredAmount = Math.min(MAX_ARMOR_SHRED, Math.max(enemy._armorShredAmount || 0, clamped));
  enemy._armorShredTimer = Math.max(enemy._armorShredTimer || 0, effDur);
  return { applied: true, effectiveDurationMs: effDur };
}

export function computeEffectiveDamageWithStatus(
  enemy: any,
  baseDamage: number,
  extraShatterBonus = 0,
): { damage: number; isShatter: boolean; armorShredApplied: boolean } {
  let dmg = Math.max(0, Number(baseDamage) || 0);
  if (!enemy || dmg <= 0) {
    return { damage: dmg, isShatter: false, armorShredApplied: false };
  }
  const isShatter = Boolean((enemy.frozenTimer || 0) > 0 || (enemy._venomFreezeTimer || 0) > 0);
  if (isShatter) {
    dmg *= 1 + 0.25 + Math.max(0, Number(extraShatterBonus) || 0);
  }
  const armorShredApplied = Boolean((enemy._armorShredTimer || 0) > 0 && (enemy._armorShredAmount || 0) > 0);
  if (armorShredApplied) {
    dmg *= 1 + Math.min(MAX_ARMOR_SHRED, enemy._armorShredAmount);
  }
  return {
    damage: Math.round(dmg),
    isShatter,
    armorShredApplied,
  };
}
