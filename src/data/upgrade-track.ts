/**
 * 武器 / 技能 / 流派被动的统一升级轨道。
 *
 * TS 化说明（v3.1.1）：
 *   本模块原先在 src/legacy/upgrade-track.js，是唯一一个「纯数据逻辑 + 少量
 *   window 旁路」的叶子模块 —— 没有每帧调用、不碰 canvas、不发实体。
 *   因此它是双轨拆除里风险最低的第一块：迁到 TS 后行为零变化，但获得了
 *   类型约束与单测。
 *
 * 与 legacy 的边界（刻意保留，不做大改）：
 *   - 仍挂到 window.UpgradeTrack：legacy 的 weapons/skills/ui 侧按全局访问；
 *   - 仍读 window.GAME_CONFIG / window.ui / window.weaponManager / window.eventBus：
 *     这些是 legacy 的既有契约，改成注入会波及调用方，不在本次范围。
 *   边界方向仍是「新版 TS 模块向下兼容 legacy 全局」，不做反向依赖。
 */

import type { StgWindowLike } from './legacy-bridge';

/** 里程碑等级：3 / 5 / 8。 */
export const UPGRADE_MILESTONES = [3, 5, 8] as const;

/** 轨道种类。 */
export type UpgradeTrackType = 'weapons' | 'skills' | 'factions';

/** 武器里程碑加成（来自 GAME_CONFIG.WEAPON_UPGRADE.milestoneBonuses[level]）。 */
interface MilestoneBonus {
  type: string;
  value: number;
}

/** 武器槽（legacy WeaponManager 的最小可见形状）。 */
interface WeaponSlotLike {
  weaponId: string;
  milestoneBonuses?: Record<string, number>;
}

/** 融合配方条目。 */
interface FusionRecipe {
  ingredientA: string;
  ingredientB: string;
}

const TRACK_TYPES: readonly UpgradeTrackType[] = ['weapons', 'skills', 'factions'];

function w(): StgWindowLike {
  return window as unknown as StgWindowLike;
}

function config(): StgWindowLike['GAME_CONFIG'] {
  return w().GAME_CONFIG;
}

class UpgradeTrackImpl {
  private _tracks: Record<UpgradeTrackType, Map<string, number>> | null = null;

  reset(): void {
    this._tracks = {
      weapons: new Map(),
      skills: new Map(),
      factions: new Map(),
    };
  }

  private ensure(): Record<UpgradeTrackType, Map<string, number>> {
    if (!this._tracks) this.reset();
    return this._tracks as Record<UpgradeTrackType, Map<string, number>>;
  }

  getLevel(type: UpgradeTrackType, id: string): number {
    const map = this.ensure()[type];
    return map ? (map.get(id) ?? 0) : 0;
  }

  /** 累加一级，返回新等级。跨里程碑时触发提示与加成。 */
  increment(type: UpgradeTrackType, id: string): number {
    const map = this.ensure()[type];
    if (!map) return 0;
    const lvl = (map.get(id) ?? 0) + 1;
    map.set(id, lvl);
    this._checkMilestone(type, id, lvl);
    return lvl;
  }

  /** 当前所有轨道的只读快照（门禁与 UI 用）。 */
  snapshot(): Record<UpgradeTrackType, Record<string, number>> {
    const tracks = this.ensure();
    const out = { weapons: {}, skills: {}, factions: {} } as Record<UpgradeTrackType, Record<string, number>>;
    for (const t of TRACK_TYPES) {
      for (const [k, v] of tracks[t]) out[t][k] = v;
    }
    return out;
  }

  private _milestoneBonus(level: number): MilestoneBonus | null {
    const cfg = config();
    const table = cfg?.WEAPON_UPGRADE?.milestoneBonuses;
    const bonus = table ? table[level] : null;
    if (!bonus || !bonus.type) return null;
    return bonus as MilestoneBonus;
  }

  private _displayName(type: UpgradeTrackType, id: string): string {
    const cfg = config();
    if (type === 'weapons' && cfg?.WEAPONS?.[id]) return cfg.WEAPONS[id].name ?? id;
    if (type === 'skills' && Array.isArray(cfg?.SKILLS)) {
      for (const s of cfg.SKILLS) {
        if (s && s.id === id) return s.name ?? id;
      }
    }
    return id;
  }

  private _checkMilestone(type: UpgradeTrackType, id: string, level: number): void {
    if (!(UPGRADE_MILESTONES as readonly number[]).includes(level)) return;

    // 里程碑真实加成（仅武器）：写入武器槽状态，由 WeaponManager 开火时消费。
    if (type === 'weapons') this._applyWeaponMilestone(id, level);

    const label = type === 'weapons' ? '武器' : type === 'skills' ? '技能' : '流派';
    const name = this._displayName(type, id);

    const ui = w().ui;
    if (ui && typeof ui.showToast === 'function') {
      const bonusText = this._milestoneBonusText(type, level);
      let msg = `⭐ ${label} [${name}] 达到 Lv.${level} 里程碑`;
      if (bonusText) msg += `:${bonusText}`;
      msg += '！';
      ui.showToast(msg, 2500, '#ffdd00');
    }

    const bus = w().eventBus;
    if (bus && typeof bus.emit === 'function') {
      bus.emit('upgradeMilestone', { type, id, level });
    }
  }

  /**
   * 把武器里程碑加成写入武器槽状态。
   * 配置驱动（WEAPON_UPGRADE.milestoneBonuses）：Lv3 弹数+1 / Lv5 特殊×1.5 / Lv8 终极清屏。
   */
  private _applyWeaponMilestone(id: string, level: number): void {
    const bonus = this._milestoneBonus(level);
    if (!bonus) return;
    const wm = w().weaponManager;
    const slots = wm?.weaponSlots as WeaponSlotLike[] | undefined;
    if (!Array.isArray(slots)) return;
    for (const slot of slots) {
      if (!slot || slot.weaponId !== id) continue;
      if (!slot.milestoneBonuses) slot.milestoneBonuses = {};
      slot.milestoneBonuses[bonus.type] = bonus.value;
      return;
    }
  }

  private _milestoneBonusText(type: UpgradeTrackType, level: number): string {
    if (type !== 'weapons') return '';
    const bonus = this._milestoneBonus(level);
    if (!bonus) return '';
    if (bonus.type === 'bulletCount') return `弹数+${bonus.value}`;
    if (bonus.type === 'specialMult') return `特殊属性×${bonus.value}`;
    if (bonus.type === 'ultimate') return '解锁终极清屏';
    return '';
  }

  isFusionReady(weaponId: string): boolean {
    const req = config()?.FUSION_RECIPES?.requiredLevel ?? 5;
    return this.getLevel('weapons', weaponId) >= req;
  }

  getFusionReadyPairs(): FusionRecipe[] {
    if (!this._tracks) return [];
    const cfg = config();
    const recipes = (cfg?.FUSION_RECIPES?.weapons ?? []) as FusionRecipe[];
    const cores = w()._fusionCores ?? 0;
    if (cores < 1) return [];
    const req = cfg?.FUSION_RECIPES?.requiredLevel ?? 5;
    const ready: FusionRecipe[] = [];
    for (const r of recipes) {
      if (this.getLevel('weapons', r.ingredientA) >= req &&
          this.getLevel('weapons', r.ingredientB) >= req) {
        ready.push(r);
      }
    }
    return ready;
  }
}

export const UpgradeTrack = new UpgradeTrackImpl();
