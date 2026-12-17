/**
 * synergy.ts — v3.5.0 战术羁绊共鸣系统（纯函数模块，零 DOM 依赖）
 *
 * 根据玩家当前已学技能、已装备武器与流派标签，自动计算 5 条战术共鸣线的激活阶数（2件/4件），
 * 产出统一且有界限的共鸣加成，既鼓励构筑搭配，又严格防止数值失控。
 */

export interface SynergyInput {
  skillIds: string[];
  weaponIds: string[];
  factionId?: string;
  synergyMasteryStacks?: number;
}

export interface ActiveSynergy {
  id: string;
  name: string;
  icon: string;
  color: string;
  count: number;
  tier: 0 | 1 | 2;
  nextThreshold: number;
  summary: string;
}

export interface SynergyBonuses {
  armorPen: number;
  bossDamageBonus: number;
  critRateBonus: number;
  dashCooldownMult: number;
  skillCooldownMult: number;
  overdriveChargeMult: number;
  shatterBonus: number;
  shieldStrengthBonus: number;
  counterPulseReady: boolean;
}

export interface SynergySnapshot {
  active: ActiveSynergy[];
  all: ActiveSynergy[];
  bonuses: SynergyBonuses;
  activeCount: number;
}

interface SynergyDef {
  id: string;
  name: string;
  icon: string;
  color: string;
  factions: string[];
  keywords: string[];
  t1Summary: string;
  t2Summary: string;
}

export const SYNERGY_DEFS: readonly SynergyDef[] = Object.freeze([
  {
    id: 'frost_pulse',
    name: '极寒共振',
    icon: '❄️',
    color: '#66eeff',
    factions: ['ice'],
    keywords: ['ice', 'frost', 'cryo', 'freeze', 'slow', 'blizzard', 'glacial'],
    t1Summary: '冰霜/减速目标伤害 +16%',
    t2Summary: '冰霜/减速目标伤害 +32%，碎冰增伤强化',
  },
  {
    id: 'orbital_barrage',
    name: '轨道齐射',
    icon: '⚡',
    color: '#ffaa33',
    factions: ['laser', 'cannon', 'missile'],
    keywords: ['laser', 'plasma', 'rail', 'armor', 'boss', 'pierce', 'cannon', 'missile', 'nova'],
    t1Summary: '破甲 +10%，对 Boss/精英伤害 +10%',
    t2Summary: '破甲 +22%，对 Boss/精英伤害 +22%',
  },
  {
    id: 'phantom_tempo',
    name: '相位节拍',
    icon: '🌑',
    color: '#cc77ff',
    factions: ['shadow', 'crit'],
    keywords: ['shadow', 'crit', 'dodge', 'phantom', 'blink', 'blade', 'stealth', 'speed'],
    t1Summary: '暴击率 +8%，相位冲刺冷却 -12%',
    t2Summary: '暴击率 +16%，相位冲刺冷却 -25%',
  },
  {
    id: 'aegis_bastion',
    name: '圣盾堡垒',
    icon: '🛡️',
    color: '#44ccff',
    factions: ['shield', 'defense'],
    keywords: ['shield', 'aegis', 'armor', 'guard', 'fortress', 'counter', 'regen', 'hp'],
    t1Summary: '护盾效能 +18%，受击反击清弹',
    t2Summary: '护盾效能 +38%，强效反击清弹脉冲',
  },
  {
    id: 'chrono_overclock',
    name: '时空超频',
    icon: '⏳',
    color: '#55ffaa',
    factions: ['elemental', 'thunder', 'poison'],
    keywords: ['chrono', 'time', 'overclock', 'overdrive', 'emp', 'synergy', 'cooldown', 'energy', 'chain'],
    t1Summary: '技能冷却 -10%，超载充能 +15%',
    t2Summary: '技能冷却 -22%，超载充能 +30%',
  },
]);

function matchesAnyKeyword(id: string, keywords: string[]): boolean {
  const lower = id.toLowerCase();
  for (let i = 0; i < keywords.length; i++) {
    if (lower.includes(keywords[i])) return true;
  }
  return false;
}

export function computeSynergies(input: SynergyInput): SynergySnapshot {
  const skills = Array.isArray(input.skillIds) ? input.skillIds : [];
  const weapons = Array.isArray(input.weaponIds) ? input.weaponIds : [];
  const faction = (input.factionId || '').toLowerCase();
  const masteryStacks = Math.max(0, Math.min(3, Math.floor(input.synergyMasteryStacks || 0)));
  const amp = 1 + masteryStacks * 0.25;

  const bonuses: SynergyBonuses = {
    armorPen: 0,
    bossDamageBonus: 0,
    critRateBonus: 0,
    dashCooldownMult: 1,
    skillCooldownMult: 1,
    overdriveChargeMult: 1,
    shatterBonus: 0,
    shieldStrengthBonus: 0,
    counterPulseReady: false,
  };

  const all: ActiveSynergy[] = [];
  const active: ActiveSynergy[] = [];

  for (let i = 0; i < SYNERGY_DEFS.length; i++) {
    const def = SYNERGY_DEFS[i];
    let count = 0;
    if (faction && def.factions.includes(faction)) count += 1;

    const seen = new Set<string>();
    for (let s = 0; s < skills.length; s++) {
      const id = skills[s];
      if (!id || seen.has(id)) continue;
      if (matchesAnyKeyword(id, def.keywords)) {
        seen.add(id);
        count++;
      }
    }
    for (let w = 0; w < weapons.length; w++) {
      const id = weapons[w];
      if (!id || seen.has('w:' + id)) continue;
      if (matchesAnyKeyword(id, def.keywords)) {
        seen.add('w:' + id);
        count++;
      }
    }

    const tier: 0 | 1 | 2 = count >= 4 ? 2 : count >= 2 ? 1 : 0;
    const entry: ActiveSynergy = {
      id: def.id,
      name: def.name,
      icon: def.icon,
      color: def.color,
      count,
      tier,
      nextThreshold: tier === 0 ? 2 : tier === 1 ? 4 : 4,
      summary: tier === 2 ? def.t2Summary : def.t1Summary,
    };
    all.push(entry);

    if (tier > 0) {
      active.push(entry);
      if (def.id === 'frost_pulse') {
        bonuses.shatterBonus += (tier === 2 ? 0.32 : 0.16) * amp;
      } else if (def.id === 'orbital_barrage') {
        bonuses.armorPen += Math.min(0.35, (tier === 2 ? 0.22 : 0.1) * amp);
        bonuses.bossDamageBonus += (tier === 2 ? 0.22 : 0.1) * amp;
      } else if (def.id === 'phantom_tempo') {
        bonuses.critRateBonus += Math.min(0.25, (tier === 2 ? 0.16 : 0.08) * amp);
        bonuses.dashCooldownMult *= tier === 2 ? 0.75 : 0.88;
      } else if (def.id === 'aegis_bastion') {
        bonuses.shieldStrengthBonus += (tier === 2 ? 0.38 : 0.18) * amp;
        bonuses.counterPulseReady = true;
      } else if (def.id === 'chrono_overclock') {
        bonuses.skillCooldownMult *= tier === 2 ? 0.78 : 0.9;
        bonuses.overdriveChargeMult *= 1 + (tier === 2 ? 0.3 : 0.15) * amp;
      }
    }
  }

  // 安全钳制，防止共鸣叠加越界
  bonuses.armorPen = Math.min(0.45, bonuses.armorPen);
  bonuses.dashCooldownMult = Math.max(0.55, bonuses.dashCooldownMult);
  bonuses.skillCooldownMult = Math.max(0.55, bonuses.skillCooldownMult);
  bonuses.overdriveChargeMult = Math.min(2.0, bonuses.overdriveChargeMult);

  return {
    active,
    all,
    bonuses,
    activeCount: active.length,
  };
}

export interface SynergyPreviewTag {
  id: string;
  name: string;
  icon: string;
  color: string;
  currentCount: number;
  nextCount: number;
  targetThreshold: number;
  willUnlockTier: 0 | 1 | 2;
}

/**
 * 预览某个技能/武器 ID 所属的战术羁绊，以及选择它之后是否能立即激活 I/II 阶共鸣。
 */
export function previewItemSynergies(
  itemId: string,
  snapshot?: SynergySnapshot | null,
): SynergyPreviewTag[] {
  if (!itemId) return [];
  const tags: SynergyPreviewTag[] = [];
  const allList = snapshot && Array.isArray(snapshot.all) ? snapshot.all : [];

  for (let i = 0; i < SYNERGY_DEFS.length; i++) {
    const def = SYNERGY_DEFS[i];
    if (!matchesAnyKeyword(itemId, def.keywords)) continue;
    const cur = allList.find((e) => e.id === def.id);
    const currentCount = cur ? cur.count : 0;
    const nextCount = currentCount + 1;
    const curTier: 0 | 1 | 2 = cur ? cur.tier : 0;
    const nextTier: 0 | 1 | 2 = nextCount >= 4 ? 2 : nextCount >= 2 ? 1 : 0;
    const willUnlockTier: 0 | 1 | 2 = nextTier > curTier ? nextTier : 0;
    const targetThreshold = nextCount >= 2 ? 4 : 2;
    tags.push({
      id: def.id,
      name: def.name,
      icon: def.icon,
      color: def.color,
      currentCount,
      nextCount,
      targetThreshold,
      willUnlockTier,
    });
  }
  return tags;
}
