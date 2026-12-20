/**
 * anomalies.ts — v3.6.0 星域战术协议 / 奇遇事件（纯函数模块，零 DOM 依赖）
 *
 * 每 4 波自动轮换或切换一条风险与收益并存的星域战术协议，赋予每局独特策略节奏：
 *   - 量子超频协议：玩家射速 +18% / 技能冷却 -10%，敌弹速 +12%
 *   - 赏金猎杀令：悬赏奖励 ×1.75 / 破甲 +10%，敌机攻击 +12%
 *   - 绝对零度场：冰冻与碎冰伤害 +22% / 超载充能 +15%，Boss 护甲 +6%
 *   - 圣盾共振协议：护盾回复 +3.5/s / 冲刺冷却 -15%，敌机护盾吸收略升
 *   - 虚空增幅协议：对 Boss/精英伤害 +20% / 暴击率 +8%，敌方技能冷却 -10%
 */

export interface TacticalProtocol {
  id: string;
  name: string;
  icon: string;
  color: string;
  bonusText: string;
  riskText: string;
  fireRateMult: number;
  skillCooldownMult: number;
  bountyRewardMult: number;
  armorPenBonus: number;
  shatterBonus: number;
  overdriveChargeMult: number;
  dashCooldownMult: number;
  bossDamageBonus: number;
  shieldRegenBonus: number;
}

export const TACTICAL_PROTOCOLS: readonly TacticalProtocol[] = Object.freeze([
  {
    id: 'quantum_overclock',
    name: '量子超频协议',
    icon: '⚡',
    color: '#55eeff',
    bonusText: '射速+18% · 冷却-10%',
    riskText: '敌弹加速',
    fireRateMult: 1.18,
    skillCooldownMult: 0.9,
    bountyRewardMult: 1.0,
    armorPenBonus: 0,
    shatterBonus: 0,
    overdriveChargeMult: 1.0,
    dashCooldownMult: 1.0,
    bossDamageBonus: 0,
    shieldRegenBonus: 0,
  },
  {
    id: 'bounty_directive',
    name: '赏金猎杀令',
    icon: '🎯',
    color: '#ffdd44',
    bonusText: '悬赏×1.75 · 破甲+10%',
    riskText: '精英压迫',
    fireRateMult: 1.0,
    skillCooldownMult: 1.0,
    bountyRewardMult: 1.75,
    armorPenBonus: 0.1,
    shatterBonus: 0,
    overdriveChargeMult: 1.1,
    dashCooldownMult: 1.0,
    bossDamageBonus: 0.08,
    shieldRegenBonus: 0,
  },
  {
    id: 'absolute_zero',
    name: '绝对零度场',
    icon: '❄️',
    color: '#77f0ff',
    bonusText: '碎冰+22% · 超载+15%',
    riskText: '护甲微升',
    fireRateMult: 1.0,
    skillCooldownMult: 0.92,
    bountyRewardMult: 1.0,
    armorPenBonus: 0,
    shatterBonus: 0.22,
    overdriveChargeMult: 1.15,
    dashCooldownMult: 1.0,
    bossDamageBonus: 0,
    shieldRegenBonus: 0,
  },
  {
    id: 'aegis_resonance',
    name: '圣盾共振协议',
    icon: '🛡️',
    color: '#44bbff',
    bonusText: '回盾+3.5/s · 冲刺-15%',
    riskText: '密集火力',
    fireRateMult: 1.0,
    skillCooldownMult: 1.0,
    bountyRewardMult: 1.0,
    armorPenBonus: 0,
    shatterBonus: 0,
    overdriveChargeMult: 1.0,
    dashCooldownMult: 0.85,
    bossDamageBonus: 0,
    shieldRegenBonus: 3.5,
  },
  {
    id: 'void_amplifier',
    name: '虚空增幅协议',
    icon: '🌌',
    color: '#cc66ff',
    bonusText: '对Boss+20% · 破甲+8%',
    riskText: '敌技高频',
    fireRateMult: 1.06,
    skillCooldownMult: 0.94,
    bountyRewardMult: 1.2,
    armorPenBonus: 0.08,
    shatterBonus: 0,
    overdriveChargeMult: 1.1,
    dashCooldownMult: 0.92,
    bossDamageBonus: 0.2,
    shieldRegenBonus: 0,
  },
]);

/**
 * 根据当前波次返回当前生效的星域战术协议：
 *   - Wave 1-3：热身期无协议（null）
 *   - Wave 4+：每 4 波轮换一条协议，保证每局策略节奏清晰变化
 */
export function resolveProtocolForWave(waveNumber: number): TacticalProtocol | null {
  const w = Math.floor(Number.isFinite(waveNumber) ? waveNumber : 1);
  if (w < 4) return null;
  const idx = Math.floor((w - 4) / 4) % TACTICAL_PROTOCOLS.length;
  return TACTICAL_PROTOCOLS[idx];
}

export interface EndlessMutator {
  id: string;
  name: string;
  icon: string;
  color: string;
  effectText: string;
  shatterBonus: number;
  armorPenBonus: number;
  bossDamageBonus: number;
  skillCooldownMult: number;
  scoreMult: number;
}

export const ENDLESS_MUTATORS: readonly EndlessMutator[] = Object.freeze([
  {
    id: 'supernova_surge',
    name: '超新星狂潮',
    icon: '☄️',
    color: '#ff8844',
    effectText: '破甲+12% · 得分×1.35',
    shatterBonus: 0,
    armorPenBonus: 0.12,
    bossDamageBonus: 0.1,
    skillCooldownMult: 1.0,
    scoreMult: 1.35,
  },
  {
    id: 'cryo_storm',
    name: '极寒风暴',
    icon: '🧊',
    color: '#66f0ff',
    effectText: '碎冰+25% · 冷却-8%',
    shatterBonus: 0.25,
    armorPenBonus: 0,
    bossDamageBonus: 0.08,
    skillCooldownMult: 0.92,
    scoreMult: 1.25,
  },
  {
    id: 'quantum_singularity',
    name: '量子奇点',
    icon: '🌀',
    color: '#cc88ff',
    effectText: '技能冷却-18% · 对首领+15%',
    shatterBonus: 0,
    armorPenBonus: 0.08,
    bossDamageBonus: 0.15,
    skillCooldownMult: 0.82,
    scoreMult: 1.3,
  },
  {
    id: 'bounty_grounds',
    name: '赏金猎场',
    icon: '👑',
    color: '#ffdd55',
    effectText: '对首领+22% · 得分×1.45',
    shatterBonus: 0.1,
    armorPenBonus: 0.1,
    bossDamageBonus: 0.22,
    skillCooldownMult: 0.95,
    scoreMult: 1.45,
  },
]);

/**
 * 无尽模式自第 10 波、标准模式自第 20 波起，每 5 波轮换一条高阶星域异变词缀。
 */
export function resolveEndlessMutator(
  waveNumber: number,
  isEndless = false,
): EndlessMutator | null {
  const w = Math.floor(Number.isFinite(waveNumber) ? waveNumber : 1);
  const startWave = isEndless ? 10 : 20;
  if (w < startWave) return null;
  const idx = Math.floor((w - startWave) / 5) % ENDLESS_MUTATORS.length;
  return ENDLESS_MUTATORS[idx];
}
