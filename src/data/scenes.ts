/**
 * 数据段 GAME_CONFIG.SCENES — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 场景枚举。 */
interface SceneConfig {
  MENU: string;
  CHARACTER_SELECT: string;
  GAMEPLAY: string;
  LEVEL_UP: string;
  GAME_OVER: string;
  LEADERBOARD: string;
  [key: string]: unknown;
}
export const SCENES = {

    MENU: 'menu',
    CHARACTER_SELECT: 'characterSelect',
    GAMEPLAY: 'gameplay',
    LEVEL_UP: 'levelUp',
    GAME_OVER: 'gameOver',
    LEADERBOARD: 'leaderboard',
  
} satisfies SceneConfig;

/**
 * 数据段 GAME_CONFIG.PARTICLE_PRESETS — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 粒子预设。 */
interface ParticlePresetConfig {
  count: number;
  speed: number;
  life: number;
  colors: string[];
  size: number;
  [key: string]: unknown;
}
export const PARTICLE_PRESETS = {

    explosion: { count: 15, speed: 200, life: 500, colors: ['#ff4400', '#ff8800', '#ffcc00', '#ff0000'], size: 3 },
    smallExplosion: { count: 6, speed: 120, life: 300, colors: ['#ff6600', '#ffaa00'], size: 2 },
    spark: { count: 3, speed: 80, life: 200, colors: ['#ffff00', '#ffffff'], size: 1.5 },
    bossExplosion: { count: 40, speed: 300, life: 800, colors: ['#ff0000', '#ff4400', '#ff8800', '#ffff00', '#ffffff'], size: 5 },
    heal: { count: 8, speed: 60, life: 400, colors: ['#44ff44', '#88ff88', '#ffffff'], size: 2 },
    levelUp: { count: 25, speed: 150, life: 600, colors: ['#ffdd00', '#ffaa00', '#ffffff', '#ff66ff'], size: 3 },
    hit: { count: 4, speed: 50, life: 250, colors: ['#ffffff', '#ffcc00'], size: 2 },
  
} satisfies Record<string, ParticlePresetConfig>;

/**
 * 数据段 GAME_CONFIG.COLORS — 机械迁移自 src/legacy/config.js(值零改动)。
 */
/** 颜色 / 主题。 */
interface ColorConfig {
  background: string;
  backgroundStars: string[];
  player: string;
  playerGlow: string;
  playerTrail: string;
  hud: string;
  hudWarning: string;
  menuText: string;
  menuHighlight: string;
  overlay: string;
  rarityCommon: string;
  rarityUncommon: string;
  rarityRare: string;
  rarityEpic: string;
  rarityLegendary: string;
  [key: string]: unknown;
}
export const COLORS = {

    background: '#0a0a1a',
    backgroundStars: ['#ffffff', '#aaaaee', '#8888cc', '#6666aa'],
    player: '#44ddff',
    playerGlow: '#22aacc',
    playerTrail: '#116688',
    hud: '#ffffff',
    hudWarning: '#ff4444',
    menuText: '#ffffff',
    menuHighlight: '#ffdd00',
    overlay: 'rgba(0,0,0,0.7)',
    rarityCommon: '#aaaaaa',
    rarityUncommon: '#44dd44',
    rarityRare: '#4488ff',
    rarityEpic: '#aa44ff',
    rarityLegendary: '#ffaa00',
  
} satisfies ColorConfig;
