/**
 * combat-scaling.ts — v3.4.0 反数值膨胀、伤害阶梯、敌机进化等级与高波次数值稳定性
 *
 * 纯函数模块（零 DOM / Canvas 依赖，可直接被 Node 门禁和浏览器共同导入）：
 *   1. applyDamageSoftCap  — 分段伤害软上限（伤害阶梯），既保留成长爽感，又防止后期一枪秒杀
 *   2. applyBossHitCap     — Boss 单次受击上限（防止 1 帧蒸发 Boss）
 *   3. computeEnemyWaveArmor — 随波次平滑收敛的敌方护甲减伤（上限 38%）
 *   4. computeEnemyEvolution — 敌机进化等级（Lv.1~Lv.5）与主动技能解锁参数
 *   5. getMultiBossCount   — 多 Boss 波次数量（Wave 10=1，Wave 20+=2，Wave 40+=3）
 *   6. sanitizeCombatNumber — 防止 NaN / Infinity / 极端数值破坏后期稳定性
 */

export interface DamageSoftCapOptions {
  /** 是否为暴击（暴击软上限略宽松，保留暴击爽感） */
  isCrit?: boolean;
  /** 破甲比例（0~0.6），降低敌方护甲减伤 */
  armorPen?: number;
  /** 目标波次护甲减伤（0~0.4） */
  targetArmor?: number;
  /** 对 Boss/精英的额外倍率 */
  bossBonusMult?: number;
}

export interface EnemyEvolutionInfo {
  rank: number;
  label: string;
  hpBonus: number;
  dmgBonus: number;
  skillUnlock: boolean;
  skillCooldownMs: number;
  badgeColor: string;
}

export const DAMAGE_TIERS = Object.freeze({
  TIER1_MAX: 400,
  TIER2_MAX: 1500,
  TIER3_MAX: 5000,
  TIER2_SLOPE: 0.65,
  TIER3_SLOPE: 0.38,
  TIER4_SLOPE: 0.16,
  HARD_CAP: 250000,
});

export function sanitizeCombatNumber(value: number, fallback = 0, max = 1e7): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  if (value < 0) return 0;
  if (value > max) return max;
  return value;
}

/**
 * 分段伤害阶梯（软上限）：
 *   - 0 ~ 400:      100% 原始伤害（前中期手感完全不打折）
 *   - 400 ~ 1500:   65% 边际收益（中后期稳步提升）
 *   - 1500 ~ 5000:  38% 边际收益（高配构筑仍明显更强）
 *   - 5000+:        16% 边际收益（防止指数爆炸变成站桩秒杀）
 */
export function applyDamageSoftCap(rawDamage: number, opts?: DamageSoftCapOptions): number {
  const safeRaw = sanitizeCombatNumber(rawDamage, 1, 1e9);
  if (safeRaw <= 0) return 0;

  const isCrit = !!(opts && opts.isCrit);
  const scale = isCrit ? 1.25 : 1.0;
  const t1 = DAMAGE_TIERS.TIER1_MAX * scale;
  const t2 = DAMAGE_TIERS.TIER2_MAX * scale;
  const t3 = DAMAGE_TIERS.TIER3_MAX * scale;

  let effective: number;
  if (safeRaw <= t1) {
    effective = safeRaw;
  } else if (safeRaw <= t2) {
    effective = t1 + (safeRaw - t1) * DAMAGE_TIERS.TIER2_SLOPE;
  } else if (safeRaw <= t3) {
    effective =
      t1 +
      (t2 - t1) * DAMAGE_TIERS.TIER2_SLOPE +
      (safeRaw - t2) * DAMAGE_TIERS.TIER3_SLOPE;
  } else {
    effective =
      t1 +
      (t2 - t1) * DAMAGE_TIERS.TIER2_SLOPE +
      (t3 - t2) * DAMAGE_TIERS.TIER3_SLOPE +
      (safeRaw - t3) * DAMAGE_TIERS.TIER4_SLOPE;
  }

  if (opts && opts.targetArmor && opts.targetArmor > 0) {
    const pen = Math.max(0, Math.min(0.65, opts.armorPen || 0));
    const effectiveArmor = Math.max(0, Math.min(0.42, opts.targetArmor * (1 - pen)));
    effective *= 1 - effectiveArmor;
  }

  if (opts && opts.bossBonusMult && opts.bossBonusMult > 1) {
    effective *= Math.min(2.0, opts.bossBonusMult);
  }

  return Math.max(1, Math.round(Math.min(DAMAGE_TIERS.HARD_CAP, effective)));
}

/**
 * Boss 单次受击伤害上限：
 * 每次命中最多造成 Boss 最大生命值的 7.5%（猎王技能可放宽至 10%），
 * 避免超高爆发把 Boss 1 帧秒杀，保留 Boss 阶段切换与技能演出。
 */
export function applyBossHitCap(
  damage: number,
  bossMaxHp: number,
  opts?: { isExecute?: boolean; bonusCapRatio?: number },
): number {
  const safeDmg = sanitizeCombatNumber(damage, 1, DAMAGE_TIERS.HARD_CAP);
  if (opts && opts.isExecute) return safeDmg;
  const safeMaxHp = sanitizeCombatNumber(bossMaxHp, 1000, 1e8);
  const ratio = Math.min(0.14, 0.075 + Math.max(0, opts?.bonusCapRatio || 0));
  const cap = Math.max(85, Math.floor(safeMaxHp * ratio));
  return Math.min(safeDmg, cap);
}

/**
 * 波次护甲减伤：前 4 波几乎为 0，随后平滑增长并渐近收敛至 38%。
 */
export function computeEnemyWaveArmor(waveNumber: number): number {
  const w = Math.max(1, Math.floor(sanitizeCombatNumber(waveNumber, 1, 500)));
  if (w <= 3) return 0;
  const x = w - 3;
  // 渐近曲线：0.38 * (1 - exp(-x / 24))
  return Math.min(0.38, Math.max(0, 0.38 * (1 - Math.exp(-x / 24))));
}

/**
 * 敌机进化等级（随波次逐步解锁主动技能与适度属性成长）：
 *   - Wave 1-4:   Lv.1（基础）
 *   - Wave 5-9:   Lv.2（解锁基础技能，8.5s 冷却）
 *   - Wave 10-15: Lv.3（强化技能，7.0s 冷却）
 *   - Wave 16-22: Lv.4（精英进化，5.8s 冷却）
 *   - Wave 23+:   Lv.5（巅峰进化，4.8s 冷却）
 */
export function computeEnemyEvolution(waveNumber: number): EnemyEvolutionInfo {
  const w = Math.max(1, Math.floor(sanitizeCombatNumber(waveNumber, 1, 500)));
  if (w >= 23) {
    return {
      rank: 5,
      label: 'Lv.5',
      hpBonus: 1.48,
      dmgBonus: 1.32,
      skillUnlock: true,
      skillCooldownMs: 4800,
      badgeColor: '#ff55cc',
    };
  }
  if (w >= 16) {
    return {
      rank: 4,
      label: 'Lv.4',
      hpBonus: 1.34,
      dmgBonus: 1.22,
      skillUnlock: true,
      skillCooldownMs: 5800,
      badgeColor: '#ffaa22',
    };
  }
  if (w >= 10) {
    return {
      rank: 3,
      label: 'Lv.3',
      hpBonus: 1.22,
      dmgBonus: 1.14,
      skillUnlock: true,
      skillCooldownMs: 7000,
      badgeColor: '#55ddff',
    };
  }
  if (w >= 5) {
    return {
      rank: 2,
      label: 'Lv.2',
      hpBonus: 1.1,
      dmgBonus: 1.07,
      skillUnlock: true,
      skillCooldownMs: 8500,
      badgeColor: '#88ff88',
    };
  }
  return {
    rank: 1,
    label: 'Lv.1',
    hpBonus: 1.0,
    dmgBonus: 1.0,
    skillUnlock: false,
    skillCooldownMs: 10000,
    badgeColor: '#cccccc',
  };
}

/**
 * 多 Boss 波次数量：
 *   - Wave 10:  1 只 Boss（熟悉节奏）
 *   - Wave 20+: 2 只不同 Boss 同时降临（协同压迫感）
 *   - Wave 40+: 3 只 Boss（无尽终局挑战）
 */
export function getMultiBossCount(waveNumber: number): number {
  const w = Math.max(1, Math.floor(sanitizeCombatNumber(waveNumber, 1, 500)));
  if (w >= 40) return 3;
  if (w >= 20) return 2;
  return 1;
}
