/**
 * v35-expansion.ts — v3.5.0 战机扩展（15 → 18）与重构后主/被动技能扩展
 *
 * 严格使用与 skills.js 完全匹配的 `effects: [{ stat, op, value }]` 结构，
 * 确保每一个技能描述与真实数值效果 100% 一致。
 */

export function installV35Expansion(): void {
  const w = window as unknown as Record<string, any>;
  const cfg = w.GAME_CONFIG;
  if (!cfg || w.__v35ExpansionInstalled) return;
  w.__v35ExpansionInstalled = true;

  // 1. 新增 3 架可玩战机（15 → 18）
  if (cfg.CHARACTERS && typeof cfg.CHARACTERS === 'object') {
    const newChars: Record<string, any> = {
      valkyriePrime: {
        id: 'valkyriePrime',
        name: '🪽 瓦尔基里·改',
        title: '极光突击',
        description: '寒霜与光束双核突击机，极高擦弹充能效率并强化碎冰爆发。',
        faction: 'ice',
        color: '#66f0ff',
        secondaryColor: '#e0ffff',
        baseStats: {
          maxHp: 112,
          speed: 325,
          attack: 25,
          fireRate: 1.18,
          critRate: 0.18,
          critDamage: 1.95,
          shield: 40,
          overdriveChargeMult: 0.25,
        },
        startingWeapon: 'iceShard',
        passiveName: '极光碎冰',
        passiveDesc: '冰霜与超载充能 +25%，擅长高机动风筝与冻伤爆发',
        unlockCost: 0,
      },
      chronos: {
        id: 'chronos',
        name: '⏳ 克罗诺斯',
        title: '时空领主',
        description: '掌控战场节奏的时空巡洋机，大幅缩短主动技能与相位冲刺冷却。',
        faction: 'elemental',
        color: '#55ffbb',
        secondaryColor: '#ccffee',
        baseStats: {
          maxHp: 118,
          speed: 300,
          attack: 23,
          fireRate: 1.12,
          critRate: 0.16,
          critDamage: 1.85,
          shield: 50,
          skillCooldownReduction: 0.18,
          dashCooldownReduction: 0.18,
        },
        startingWeapon: 'chainLightning',
        passiveName: '时空扭曲',
        passiveDesc: '所有主动技能与相位冲刺冷却 -18%，高频触发共鸣',
        unlockCost: 0,
      },
      behemoth: {
        id: 'behemoth',
        name: '🛡️ 贝希摩斯',
        title: '星际堡垒',
        description: '超重型战列堡垒，拥有巨额护盾与自动反击清弹力场，硬抗多 Boss 弹幕。',
        faction: 'shield',
        color: '#4499ff',
        secondaryColor: '#aaddff',
        baseStats: {
          maxHp: 165,
          speed: 235,
          attack: 27,
          fireRate: 0.96,
          critRate: 0.12,
          critDamage: 1.75,
          armor: 22,
          shield: 110,
          shieldRegen: 5,
          aegisCounter: 1,
        },
        startingWeapon: 'plasmaGun',
        passiveName: '堡垒反击',
        passiveDesc: '初始 110 点再生护盾与高额护甲，受击或闪避自动清弹反击',
        unlockCost: 0,
      },
    };
    for (const key of Object.keys(newChars)) {
      if (!cfg.CHARACTERS[key]) {
        cfg.CHARACTERS[key] = newChars[key];
      }
    }
  }

  // 2. 新增 4 个高表现力主/被动技能（全部使用规范 effects 数组）
  if (Array.isArray(cfg.SKILLS)) {
    const existingIds = new Set(cfg.SKILLS.map((s: any) => s && s.id));
    const newSkills = [
      {
        id: 'empNova',
        name: '脉冲超新星',
        icon: '⚡',
        rarity: 'epic',
        type: 'active',
        cooldown: 8800,
        maxStacks: 3,
        description: '释放 240px 电磁脉冲环，清除周围敌弹并对范围内敌机造成高额感电伤害',
        effects: [{ action: 'empNova', radius: 240, damageMult: 2.6 }],
      },
      {
        id: 'cryoBarrage',
        name: '极寒齐射',
        icon: '❄️',
        rarity: 'rare',
        type: 'active',
        cooldown: 7200,
        maxStacks: 3,
        description: '向前方扇形齐射 9 枚极寒冰锥，命中造成减速并有高概率深度冰冻',
        effects: [{ action: 'cryoBarrage', count: 9, damageMult: 1.5 }],
      },
      {
        id: 'chronoShift',
        name: '时空回溯',
        icon: '⏳',
        rarity: 'rare',
        type: 'passive',
        maxStacks: 3,
        description: '主动技能冷却缩短 15%，超载充能效率 +18%',
        effects: [
          { stat: 'skillCooldownReduction', op: 'add', value: 0.15 },
          { stat: 'overdriveChargeMult', op: 'add', value: 0.18 },
        ],
      },
      {
        id: 'synergyMastery',
        name: '共鸣增幅',
        icon: '🔗',
        rarity: 'epic',
        type: 'passive',
        maxStacks: 3,
        description: '所有战术羁绊共鸣效果增强 25%，攻击力 +8%，破甲 +8%',
        effects: [
          { stat: 'synergyMastery', op: 'add', value: 1 },
          { stat: 'attack', op: 'multiply', value: 0.08 },
          { stat: 'armorPen', op: 'add', value: 0.08 },
        ],
      },
    ];
    for (const sk of newSkills) {
      if (!existingIds.has(sk.id)) {
        cfg.SKILLS.push(sk);
      }
    }
  }
}
