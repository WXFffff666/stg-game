/**
 * 战力指数 —— 把"玩家当前有多强"折算成一个标量。
 *
 * 【为什么需要】
 * 难度只按时间/分数推进，是假设"玩得越久 = 越强"。但实际一局里，
 * 玩家强度的方差主要在 build 上：8 槽全 Lv8 + 满被动，输出比同时间的
 * 平庸 build 高出一个数量级。此时按时间给难度就会让后期变成推平
 * （用户反馈"怪的素质太低了，到后面随便都能过，难度应该随着这边升高
 * 也升高"）。
 *
 * 所以把 build 强度显式算出来，作为难度函数的输入之一 —— 难度跟着
 * 战力走，而不是只跟着钟走。
 *
 * 【公式（刻意保守，可读优先）】
 *   weapons: 已装备武器等级之和（Lv1 记 1，Lv8 记 8）→ 满配 8 槽约 64
 *   skills:  已学技能层数之和 → 满被动约 20-30
 *   power = weapons * 0.8 + skills * 0.5
 *
 * 满配约 66，前期（1 把武器 Lv1）约 0.8。乘上 difficulty 的
 * powerDifficultyWeight(0.35) 之后，前期贡献 ≈ 0.3（几乎无感），
 * 满配贡献 ≈ 23 点难度 —— 落在"需要走位"而不是"不可玩"的区间。
 *
 * 纯函数、无副作用、无 DOM，可直接单测。
 */

/** 计算战力所需的输入（都是纯数据，方便从任何实现里取）。 */
export interface PowerInput {
  /** 每个已装备武器的等级（Lv1 → 1，Lv8 → 8）。 */
  weaponLevels: number[];
  /** 每个已学技能的层数/等级。 */
  skillStacks: number[];
  /** 已解锁的被动槽位数（被动槽本身也算强度，给一点权重）。 */
  passiveSlotCount?: number;
}

/** 战力权重（改这里等同改平衡，需同步门禁）。 */
export const POWER_WEIGHTS = {
  perWeaponLevel: 0.8,
  perSkillStack: 0.5,
  perPassiveSlot: 0.6,
};

/**
 * 计算战力指数。
 *
 * 所有输入都做了防御：负数/NaN 按 0 计，等级按 0-999 夹取，
 * 保证任何脏数据都不会把难度推成 Infinity。
 */
export function computePower(input: PowerInput | null | undefined): number {
  if (!input) return 0;

  let weaponSum = 0;
  const wl = Array.isArray(input.weaponLevels) ? input.weaponLevels : [];
  for (let i = 0; i < wl.length; i++) {
    const v = Number(wl[i]);
    if (!isFinite(v) || v <= 0) continue;
    weaponSum += Math.min(v, 999);
  }

  let skillSum = 0;
  const ss = Array.isArray(input.skillStacks) ? input.skillStacks : [];
  for (let i = 0; i < ss.length; i++) {
    const v = Number(ss[i]);
    if (!isFinite(v) || v <= 0) continue;
    skillSum += Math.min(v, 999);
  }

  const slots = Math.max(0, Math.min(Number(input.passiveSlotCount) || 0, 99));

  const power =
    weaponSum * POWER_WEIGHTS.perWeaponLevel +
    skillSum * POWER_WEIGHTS.perSkillStack +
    slots * POWER_WEIGHTS.perPassiveSlot;

  return isFinite(power) ? Math.max(0, power) : 0;
}
