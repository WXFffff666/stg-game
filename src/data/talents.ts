/**
 * 数据段 GAME_CONFIG.TALENTS — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 天赋效果（stat/op/value 或 multi 组合，字段因效果而异）。 */
interface TalentEffectConfig {
  [key: string]: unknown;
}

/** 天赋节点。 */
interface TalentNodeConfig {
  id: string;
  name: string;
  description: string;
  effect: TalentEffectConfig;
  [key: string]: unknown;
}

/** 天赋分支（layers 为层级，每层可选多个节点）。 */
interface TalentBranchConfig {
  id: string;
  name: string;
  icon: string;
  color: string;
  layers: TalentNodeConfig[][];
  _factionDynamic?: boolean;
  [key: string]: unknown;
}

/** 天赋树配置。 */
interface TalentsConfig {
  branches: string[];
  pointsPerRun: number;
  bonusPointsPerBoss: number;
  combat: TalentBranchConfig;
  survival: TalentBranchConfig;
  utility: TalentBranchConfig;
  faction_attack: TalentBranchConfig;
  faction_ultimate: TalentBranchConfig;
  [key: string]: unknown;
}
export const TALENTS = {

    branches: ['combat', 'survival', 'utility', 'faction_attack', 'faction_ultimate'],
    pointsPerRun: 5,
    bonusPointsPerBoss: 1,
    combat: {
      id: 'combat', name: '战斗', icon: '⚔️', color: '#ff4444',
      layers: [
        [
          { id: 'atk_1a', name: '锋刃', description: '攻击力+10%', effect: { stat: 'attack', op: 'multiply', value: 0.10 } },
          { id: 'atk_1b', name: '穿甲', description: '暴击伤害+15%', effect: { stat: 'critMult', op: 'add', value: 0.15 } },
          { id: 'atk_1c', name: '连射', description: '攻击速度+8%', effect: { stat: 'attackSpeed', op: 'multiply', value: -0.08 } },
        ],
        [
          { id: 'atk_2a', name: '暴风', description: '攻击力+20%', effect: { stat: 'attack', op: 'multiply', value: 0.20 } },
          { id: 'atk_2b', name: '致命', description: '暴击率+5%', effect: { stat: 'critRate', op: 'add', value: 0.05 } },
          { id: 'atk_2c', name: '狂怒', description: '生命低于50%时攻击力+30%', effect: { stat: 'attack', op: 'conditional', value: 0.30, condition: 'hpBelow50' } },
          { id: 'atk_2d', name: '破甲', description: '无视敌人10%防御', effect: { stat: 'armorPen', op: 'add', value: 0.10 } },
        ],
        [
          { id: 'atk_3a', name: '碎甲', description: '无视敌人20%防御', effect: { stat: 'armorPen', op: 'add', value: 0.20 } },
          { id: 'atk_3b', name: '暴走', description: '攻击速度+15%，攻击力+10%', effect: { multi: [{ stat: 'attackSpeed', op: 'multiply', value: -0.15 }, { stat: 'attack', op: 'multiply', value: 0.10 }] } },
          { id: 'atk_3c', name: '精准', description: '暴击率+10%', effect: { stat: 'critRate', op: 'add', value: 0.10 } },
          { id: 'atk_3d', name: '穿透', description: '子弹穿透2个敌人', effect: { stat: 'pierceCount', op: 'add', value: 2 } },
        ],
        [
          { id: 'atk_4a', name: '毁灭', description: '攻击力+35%', effect: { stat: 'attack', op: 'multiply', value: 0.35 } },
          { id: 'atk_4b', name: '处决', description: '生命低于30%的敌人受到50%额外伤害', effect: { stat: 'executeDmg', op: 'add', value: 0.50 } },
          { id: 'atk_4c', name: '连锁攻击', description: '攻击额外弹射2个敌人', effect: { stat: 'chainCount', op: 'add', value: 2 } },
          { id: 'atk_4d', name: '致命一击', description: '暴击率+15%，暴击伤害+30%', effect: { multi: [{ stat: 'critRate', op: 'add', value: 0.15 }, { stat: 'critMult', op: 'add', value: 0.30 }] } },
        ],
        [
          { id: 'atk_5a', name: '弑神', description: '攻击力+50%，暴击率+20%', effect: { multi: [{ stat: 'attack', op: 'multiply', value: 0.50 }, { stat: 'critRate', op: 'add', value: 0.20 }] } },
          { id: 'atk_5b', name: '天诛', description: '对首领伤害+80%', effect: { stat: 'bossDamageBonus', op: 'add', value: 0.80 } },
          { id: 'atk_5c', name: '灭世', description: '暴击时有15%概率秒杀普通敌人', effect: { stat: 'critExecute', op: 'add', value: 0.15 } },
        ],
      ],
    },
    survival: {
      id: 'survival', name: '生存', icon: '🛡️', color: '#4488ff',
      layers: [
        [
          { id: 'def_1a', name: '铁壁', description: '最大生命+15%', effect: { stat: 'hp', op: 'multiply', value: 0.15 } },
          { id: 'def_1b', name: '护甲', description: '受到伤害-10%', effect: { stat: 'defense', op: 'add', value: 0.10 } },
          { id: 'def_1c', name: '闪避', description: '闪避率+5%', effect: { stat: 'dodgeChance', op: 'add', value: 0.05 } },
        ],
        [
          { id: 'def_2a', name: '坚韧', description: '最大生命+25%', effect: { stat: 'hp', op: 'multiply', value: 0.25 } },
          { id: 'def_2b', name: '再生', description: '每秒恢复1生命', effect: { stat: 'hpRegen', op: 'add', value: 1.0 } },
          { id: 'def_2c', name: '反伤', description: '反弹10%受到的伤害', effect: { stat: 'reflectDamage', op: 'add', value: 0.10 } },
          { id: 'def_2d', name: '格挡', description: '10%概率完全格挡攻击', effect: { stat: 'blockChance', op: 'add', value: 0.10 } },
        ],
        [
          { id: 'def_3a', name: '不屈', description: '生命低于25%时防御+50%', effect: { stat: 'defense', op: 'conditional', value: 0.50, condition: 'hpBelow25' } },
          { id: 'def_3b', name: '生命涌泉', description: '每秒恢复3生命', effect: { stat: 'hpRegen', op: 'add', value: 3.0 } },
          { id: 'def_3c', name: '护盾', description: '获得30点护盾', effect: { stat: 'shieldAmount', op: 'add', value: 30 } },
          { id: 'def_3d', name: '韧性', description: '控制效果持续时间-30%', effect: { stat: 'ccReduction', op: 'add', value: 0.30 } },
        ],
        [
          { id: 'def_4a', name: '圣盾', description: '每60秒抵挡1次致命伤害', effect: { stat: 'lethalBlock', op: 'add', value: 1, cooldown: 60000 } },
          { id: 'def_4b', name: '钢铁', description: '最大生命+40%', effect: { stat: 'hp', op: 'multiply', value: 0.40 } },
          { id: 'def_4c', name: '吸血光环', description: '造成伤害的1%转化为生命', effect: { stat: 'lifesteal', op: 'add', value: 0.01 } },
          { id: 'def_4d', name: '荆棘之甲', description: '反弹25%受到的伤害', effect: { stat: 'reflectDamage', op: 'add', value: 0.25 } },
        ],
        [
          { id: 'def_5a', name: '不灭', description: '最大生命+60%，死亡时复活1次并恢复全部生命', effect: { multi: [{ stat: 'hp', op: 'multiply', value: 0.60 }, { stat: 'revive', op: 'add', value: 1 }] } },
          { id: 'def_5b', name: '金刚不坏', description: '受到致命伤害时，10%概率完全抵消', effect: { stat: 'lethalDodge', op: 'add', value: 0.10 } },
          { id: 'def_5c', name: '生命洪流', description: '每秒恢复5生命，最大生命+30%', effect: { multi: [{ stat: 'hpRegen', op: 'add', value: 5.0 }, { stat: 'hp', op: 'multiply', value: 0.30 }] } },
        ],
      ],
    },
    utility: {
      id: 'utility', name: '功能', icon: '🔧', color: '#ffdd00',
      layers: [
        [
          { id: 'utl_1a', name: '疾走', description: '移动速度+10%', effect: { stat: 'speed', op: 'multiply', value: 0.10 } },
          { id: 'utl_1b', name: '贪婪', description: '经验获取+15%', effect: { stat: 'xpMultiplier', op: 'multiply', value: 0.15 } },
          { id: 'utl_1c', name: '幸运', description: '掉落率+10%', effect: { stat: 'dropRate', op: 'multiply', value: 0.10 } },
        ],
        [
          { id: 'utl_2a', name: '疾风', description: '移动速度+20%', effect: { stat: 'speed', op: 'multiply', value: 0.20 } },
          { id: 'utl_2c', name: '猎手', description: '得分+20%', effect: { stat: 'scoreMultiplier', op: 'multiply', value: 0.20 } },
          { id: 'utl_2d', name: '侦察', description: '视野范围+25%', effect: { stat: 'viewRange', op: 'multiply', value: 0.25 } },
        ],
        [
          { id: 'utl_3a', name: '瞬移', description: '获得闪现技能(30秒冷却)', effect: { stat: 'dashAbility', op: 'add', value: 1, cooldown: 30000 } },
          { id: 'utl_3b', name: '经验涌泉', description: '经验获取+30%', effect: { stat: 'xpMultiplier', op: 'multiply', value: 0.30 } },
          { id: 'utl_3c', name: '寻宝', description: '掉落率+20%', effect: { stat: 'dropRate', op: 'multiply', value: 0.20 } },
          { id: 'utl_3d', name: '连击大师', description: '连击超时时间+2秒', effect: { stat: 'comboTimeout', op: 'add', value: 2000 } },
        ],
        [
          { id: 'utl_4a', name: '时空扭曲', description: '技能冷却-20%', effect: { stat: 'cooldownReduction', op: 'add', value: 0.20 } },
          { id: 'utl_4b', name: '赏金猎人', description: '得分+40%', effect: { stat: 'scoreMultiplier', op: 'multiply', value: 0.40 } },
          { id: 'utl_4d', name: '幸运星', description: '稀有掉落率+30%', effect: { stat: 'rareDropRate', op: 'multiply', value: 0.30 } },
        ],
        [
          { id: 'utl_5a', name: '超速', description: '移动速度+40%，经验获取+50%', effect: { multi: [{ stat: 'speed', op: 'multiply', value: 0.40 }, { stat: 'xpMultiplier', op: 'multiply', value: 0.50 }] } },
          { id: 'utl_5b', name: '聚宝盆', description: '掉落率+50%，得分+60%', effect: { multi: [{ stat: 'dropRate', op: 'multiply', value: 0.50 }, { stat: 'scoreMultiplier', op: 'multiply', value: 0.60 }] } },
          { id: 'utl_5c', name: '时空旅者', description: '技能冷却-35%', effect: { stat: 'cooldownReduction', op: 'add', value: 0.35 } },
        ],
      ],
    },
    faction_attack: {
      id: 'faction_attack', name: '流派·攻击', icon: '⚡', color: '#ff8800',
      _factionDynamic: true,
      layers: [
        [
          { id: 'fac_1a', name: '元素附魔', description: '攻击附带流派元素效果', effect: { stat: 'elementalBonus', op: 'add', value: 0.10 } },
          { id: 'fac_1b', name: '连锁打击', description: '击杀15%概率触发闪电链', effect: { stat: 'chainLightningChance', op: 'add', value: 0.15 } },
          { id: 'fac_1c', name: '穿透强化', description: '子弹穿透+1', effect: { stat: 'pierceCount', op: 'add', value: 1 } },
        ],
        [
          { id: 'fac_2a', name: '烈焰印记', description: '灼烧伤害+40%', effect: { stat: 'burnDamage', op: 'multiply', value: 0.40 } },
          { id: 'fac_2b', name: '寒霜印记', description: '减速效果+40%', effect: { stat: 'slowAmount', op: 'multiply', value: 0.40 } },
          { id: 'fac_2c', name: '雷霆印记', description: '闪电链弹射+2', effect: { stat: 'chainCount', op: 'add', value: 2 } },
        ],
        [
          { id: 'fac_3a', name: '专属武器强化', description: '流派武器伤害+25%', effect: { stat: 'factionWeaponDamage', op: 'multiply', value: 0.25 } },
          { id: 'fac_3b', name: '击杀回响', description: '击杀时触发范围伤害(30%攻击)', effect: { stat: 'killNova', op: 'add', value: 0.30 } },
          { id: 'fac_3c', name: '暴击元素', description: '暴击时100%触发元素效果', effect: { stat: 'critElemental', op: 'add', value: 1.0 } },
        ],
        [
          { id: 'fac_4a', name: '元素风暴', description: '元素伤害+60%', effect: { stat: 'elementalBonus', op: 'multiply', value: 0.60 } },
          { id: 'fac_4b', name: '连锁风暴', description: '闪电链+3弹射，伤害+40%', effect: { multi: [{ stat: 'chainCount', op: 'add', value: 3 }, { stat: 'chainDamage', op: 'multiply', value: 0.40 }] } },
        ],
      ],
    },
    faction_ultimate: {
      id: 'faction_ultimate', name: '流派·终极', icon: '👑', color: '#aa44ff',
      _factionDynamic: true,
      layers: [
        [
          { id: 'fult_1a', name: '流派觉醒', description: '全属性+8%', effect: { multi: [{ stat: 'attack', op: 'multiply', value: 0.08 }, { stat: 'hp', op: 'multiply', value: 0.08 }] } },
          { id: 'fult_1b', name: '专属共鸣', description: '流派专属技能冷却-15%', effect: { stat: 'factionCooldownReduction', op: 'add', value: 0.15 } },
        ],
        [
          { id: 'fult_2a', name: '超载模式', description: '攻击力+50%持续6秒(35秒冷却)', effect: { stat: 'overdrive', op: 'add', value: 0.50, duration: 6000, cooldown: 35000 } },
          { id: 'fult_2b', name: '终极连锁', description: '闪电链弹射+5，伤害+50%', effect: { multi: [{ stat: 'chainCount', op: 'add', value: 5 }, { stat: 'chainDamage', op: 'multiply', value: 0.50 }] } },
        ],
        [
          { id: 'fult_3a', name: '流派终极技', description: '学满3专属技能后，终极被动伤害+80%', effect: { stat: 'ultimateDamageBonus', op: 'add', value: 0.80 } },
          { id: 'fult_3b', name: '不灭意志', description: '死亡时复活1次(50%生命)', effect: { stat: 'revive', op: 'add', value: 1 } },
        ],
        [
          { id: 'fult_4a', name: '流派主宰', description: '攻击力+35%，元素伤害+50%，暴击率+10%', effect: { multi: [{ stat: 'attack', op: 'multiply', value: 0.35 }, { stat: 'elementalBonus', op: 'multiply', value: 0.50 }, { stat: 'critRate', op: 'add', value: 0.10 }] } },
        ],
      ],
    },
  
} satisfies TalentsConfig;
