/**
 * 赛季通行证消耗品奖励的真实道具发放。
 * 复用 ActiveItemManager(一次性道具库存)与 stg_meta_purchases(武器图鉴),
 * 与赛季状态/UI 分离,保持 season-pass.ts 单文件职责。
 */

interface ActiveItemManagerLike {
  equip?: (itemId: string) => boolean;
}

interface StgWindow extends Window {
  ActiveItemManager?: ActiveItemManagerLike & (new () => ActiveItemManagerLike);
  GAME_CONFIG?: { META_SHOP?: { weapons?: Record<string, { id: string }> } };
}

declare const window: StgWindow;

/** 赛季消耗品 → ActiveItemManager 道具 id(config.js ACTIVE_ITEMS) */
const ACTIVE_ITEM_MAP: Record<string, string> = {
  healthPack: 'ai_medkit',
  shieldBoost: 'ai_shield',
  damageChip: 'ai_damage_up',
  xpBoost: 'ai_xp_boost',
};

/** 兜底:真实发放不可用时折算的星币数(供调用方发放) */
export const FALLBACK_CONSUMABLE_COINS: Readonly<Record<string, number>> = {
  healthPack: 40,
  shieldBoost: 50,
  weaponTicket: 60,
  xpBoost: 45,
  rareCrate: 80,
  damageChip: 70,
};

/** 走 ActiveItemManager 发放一次性道具(兼容实例与构造器两种挂载形态)。 */
function grantActiveItem(itemId: string): boolean {
  const AIM = window.ActiveItemManager;
  if (!AIM) return false;
  try {
    if (typeof AIM.equip === 'function') return AIM.equip(itemId) === true;
    return new AIM().equip?.(itemId) === true;
  } catch {
    return false;
  }
}

/** 发放随机未拥有武器(武器券/稀有箱):写入 stg_meta_purchases,对局开始可选。 */
function grantRandomWeapon(): boolean {
  const weapons = window.GAME_CONFIG?.META_SHOP?.weapons;
  if (!weapons) return false;
  try {
    const purchases = JSON.parse(localStorage.getItem('stg_meta_purchases') || '{}') as Record<string, unknown>;
    const unowned = Object.values(weapons).filter((w) => w.id !== 'normal' && !purchases[`weapon_${w.id}`]);
    const pick = unowned[Math.floor(Math.random() * unowned.length)];
    if (!pick) return false;
    purchases[`weapon_${pick.id}`] = true;
    localStorage.setItem('stg_meta_purchases', JSON.stringify(purchases));
    return true;
  } catch {
    return false;
  }
}

/**
 * 真实发放赛季消耗品奖励。
 * @returns 发放成功返回 true;失败返回 false(调用方应折算星币兜底)。
 */
export function grantConsumableReward(id: string): boolean {
  const activeId = ACTIVE_ITEM_MAP[id];
  if (activeId) return grantActiveItem(activeId);
  if (id === 'weaponTicket' || id === 'rareCrate') return grantRandomWeapon();
  return false;
}
