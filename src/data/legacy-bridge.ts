/**
 * legacy 全局的最小类型桥。
 *
 * 为什么需要它：`src/legacy/*.js` 是 IIFE 脚本，通过 `window.*` 互相通信。
 * 新版 TS 模块若要读这些全局（GAME_CONFIG / ui / weaponManager / eventBus …），
 * 需要一个集中的类型声明，否则每处都要 `(window as any)`，类型检查形同虚设。
 *
 * 设计原则：
 *   1. **只声明被真正读取的字段**，且全部 optional —— legacy 的加载顺序决定
 *      它们可能暂时不存在，强制非空会让调用方写出假的断言。
 *   2. 不在这里做运行时逻辑，只有类型。
 *   3. 与 src/adapters/ 的分工：adapters 是「值层面」的配置桥（会返回真实数据），
 *      这里是「类型层面」的声明。两者不重叠。
 */

/** GAME_CONFIG 的宽松视图：新版模块只读自己关心的字段。 */
export interface GameConfigLike {
  WEAPONS?: Record<string, { name?: string; [k: string]: unknown }>;
  SKILLS?: Array<{ id: string; name?: string; [k: string]: unknown }>;
  FACTIONS?: Record<string, { name?: string; [k: string]: unknown }>;
  BALANCE?: Record<string, number>;
  WEAPON_UPGRADE?: {
    milestoneBonuses?: Record<number, { type?: string; value?: number }>;
    [k: string]: unknown;
  };
  FUSION_RECIPES?: {
    requiredLevel?: number;
    weapons?: Array<{ ingredientA: string; ingredientB: string; [k: string]: unknown }>;
  };
  SCENES?: Record<string, string>;
  [k: string]: unknown;
}

/** UI 管理器（只声明被调用的方法）。 */
export interface UiLike {
  showToast?: (msg: string, durationMs?: number, color?: string) => void;
  updateHUD?: () => void;
  updateHUDResources?: () => void;
  renderPerfPanel?: () => void;
  closeStatusPanel?: () => void;
  [k: string]: unknown;
}

/** 事件总线。 */
export interface EventBusLike {
  emit?: (event: string, payload?: unknown) => void;
  on?: (event: string, fn: (payload?: unknown) => void) => void;
  [k: string]: unknown;
}

/** 武器管理器（只声明被读写的形状）。 */
export interface WeaponManagerLike {
  weaponSlots?: Array<{ weaponId: string; milestoneBonuses?: Record<string, number>; [k: string]: unknown }>;
  update?: (dt: number) => void;
  [k: string]: unknown;
}

/** Game 实例。 */
export interface GameLike {
  scene?: string;
  isPaused?: boolean;
  isRunning?: boolean;
  difficulty?: number;
  difficultyPhase?: string;
  [k: string]: unknown;
}

/** window 上的 legacy 全局集合。 */
export interface StgWindowLike {
  GAME_CONFIG?: GameConfigLike;
  ui?: UiLike;
  eventBus?: EventBusLike;
  weaponManager?: WeaponManagerLike;
  game?: GameLike;
  _fusionCores?: number;
  [k: string]: unknown;
}

/** 便捷访问器：把 window 收窄成 StgWindowLike。 */
export function stgWindow(): StgWindowLike {
  return window as unknown as StgWindowLike;
}
