/**
 * 数据层聚合入口 — src/data/index.ts
 * 与 window.GAME_CONFIG（src/legacy/config.js）同构：
 *  - 值逐字段一致（由 tools/verify-data.mjs 验证）
 *  - 差异：函数字段（effectDesc/statMod/costFormula/calc 系列缩放函数/effect 等）属运行时逻辑，留在 legacy，未迁移
 *
 * 注意：内部导入使用 .ts 扩展名，以同时兼容 tsc（allowImportingTsExtensions）与
 * Node 原生 type-stripping 运行（tools/verify-data.mjs）。
 */
import { BALANCE } from './balance.ts';
import { SCENES, PARTICLE_PRESETS, COLORS } from './scenes.ts';
import { SHOP, PERMANENT_UPGRADES, SHOP_ITEMS, ITEMS, WAVE_SHOP_CONFIG, META_SHOP, ACTIVE_ITEMS, MYSTERY_POOL } from './shop.ts';
import { FACTIONS } from './factions.ts';
import { SKILLS } from './skills.ts';
import { WEAPONS, FACTION_SIGNATURE_WEAPONS, WEAPON_UPGRADE } from './weapons.ts';
import { ENEMIES, BOSSES, ELITE_AFFIXES, ELITE_AFFIX_CONFIG, ENEMY_SCALING } from './enemies.ts';
import { WAVES, WAVE_TYPES } from './waves.ts';
import { FUSION_RECIPES } from './fusion.ts';
import { TALENTS } from './talents.ts';
import { CHALLENGES, ENDLESS_MODE, DIFFICULTY_MODES, DIFFICULTY } from './modes.ts';
import { UPGRADES, CHARACTERS, ACHIEVEMENTS, RARITY_WEIGHTS } from './meta.ts';

/** GAME_CONFIG 顶层结构（与 window.GAME_CONFIG 同构）。 */
export interface GameConfig {
  VERSION: string;
  BALANCE: typeof BALANCE;
  SCENES: typeof SCENES;
  SHOP: typeof SHOP;
  FACTIONS: typeof FACTIONS;
  SKILLS: typeof SKILLS;
  WEAPONS: typeof WEAPONS;
  FACTION_SIGNATURE_WEAPONS: typeof FACTION_SIGNATURE_WEAPONS;
  WEAPON_UPGRADE: typeof WEAPON_UPGRADE;
  FUSION_RECIPES: typeof FUSION_RECIPES;
  CHALLENGES: typeof CHALLENGES;
  ENDLESS_MODE: typeof ENDLESS_MODE;
  DIFFICULTY_MODES: typeof DIFFICULTY_MODES;
  PERMANENT_UPGRADES: typeof PERMANENT_UPGRADES;
  SHOP_ITEMS: typeof SHOP_ITEMS;
  ITEMS: typeof ITEMS;
  ENEMIES: typeof ENEMIES;
  WAVES: typeof WAVES;
  WAVE_TYPES: typeof WAVE_TYPES;
  PARTICLE_PRESETS: typeof PARTICLE_PRESETS;
  COLORS: typeof COLORS;
  UPGRADES: typeof UPGRADES;
  CHARACTERS: typeof CHARACTERS;
  DIFFICULTY: typeof DIFFICULTY;
  TALENTS: typeof TALENTS;
  ACHIEVEMENTS: typeof ACHIEVEMENTS;
  ELITE_AFFIXES: typeof ELITE_AFFIXES;
  ELITE_AFFIX_CONFIG: typeof ELITE_AFFIX_CONFIG;
  BOSSES: typeof BOSSES;
  WAVE_SHOP_CONFIG: typeof WAVE_SHOP_CONFIG;
  ENEMY_SCALING: typeof ENEMY_SCALING;
  META_SHOP: typeof META_SHOP;
  ACTIVE_ITEMS: typeof ACTIVE_ITEMS;
  MYSTERY_POOL: typeof MYSTERY_POOL;
  RARITY_WEIGHTS: typeof RARITY_WEIGHTS;
  [key: string]: unknown;
}

/**
 * 与 window.GAME_CONFIG 同构的聚合对象。
 * 键顺序与 config.js 字面量一致（PERMANENT_UPGRADES 以生效的第二次定义为准）。
 */
export const GAME_CONFIG = {
  VERSION: '3.0.1',

  BALANCE,
  SCENES,
  SHOP,
  FACTIONS,
  SKILLS,
  WEAPONS,
  FACTION_SIGNATURE_WEAPONS,
  WEAPON_UPGRADE,
  FUSION_RECIPES,
  CHALLENGES,
  ENDLESS_MODE,
  DIFFICULTY_MODES,
  PERMANENT_UPGRADES,
  SHOP_ITEMS,
  ITEMS,
  ENEMIES,
  WAVES,
  WAVE_TYPES,
  PARTICLE_PRESETS,
  COLORS,
  UPGRADES,
  CHARACTERS,
  DIFFICULTY,
  TALENTS,
  ACHIEVEMENTS,
  ELITE_AFFIXES,
  ELITE_AFFIX_CONFIG,
  BOSSES,
  WAVE_SHOP_CONFIG,
  ENEMY_SCALING,
  META_SHOP,
  ACTIVE_ITEMS,
  MYSTERY_POOL,
  RARITY_WEIGHTS,
} satisfies GameConfig;
