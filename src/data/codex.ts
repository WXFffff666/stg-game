/**
 * 图鉴进度管理器。
 *
 * TS 化说明（v3.1.1）：原先在 src/legacy/codex.js。选它作为第二批迁移对象，
 * 原因是它的依赖面极小（只读 GAME_CONFIG 取显示名 + 调 ui.showToast），
 * 且核心是**存档读写**——这类逻辑最需要类型与测试，也最容易在重构中悄悄坏掉。
 *
 * 行为契约（门禁 verify-codex.mjs 锁死）：
 *   1. 同一 (category, id) 首次发现返回 true，之后返回 false
 *   2. 按 category 分桶存储，互不冲突
 *   3. localStorage 不可用 / 内容损坏时回落空对象，绝不抛
 *   4. 首次发现才提示 toast（重复发现不打扰）
 *   5. 名字优先取 GAME_CONFIG，缺失时回落 id
 */

import { stgWindow, type GameConfigLike } from './legacy-bridge';

/** 图鉴分类。 */
export type CodexCategory = 'enemies' | 'weapons' | 'factions' | 'bosses' | 'skills';

/** 单条发现记录。 */
export interface CodexEntry {
  id: string;
  name: string;
  discoveredAt: number;
}

/** 全部发现记录：category → id → entry。 */
export type CodexDiscoveries = Partial<Record<CodexCategory, Record<string, CodexEntry>>>;

export const CODEX_STORAGE_KEY = 'stg_codex_discoveries';

export interface CodexOptions {
  /** 可注入的存储（默认 localStorage）；门禁用内存实现替换。 */
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  /** 可注入的配置（默认 window.GAME_CONFIG）。 */
  config?: GameConfigLike;
  /** 可注入的 toast（默认 window.ui.showToast）。 */
  toast?: (msg: string, durationMs?: number) => void;
  /** 可注入的时钟（默认 Date.now）。 */
  now?: () => number;
}

function defaultStorage(): Pick<Storage, 'getItem' | 'setItem'> | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export class CodexProgress {
  private readonly storage: Pick<Storage, 'getItem' | 'setItem'> | null;
  private readonly config: GameConfigLike | undefined;
  private readonly toast: ((msg: string, durationMs?: number) => void) | undefined;
  private readonly now: () => number;

  constructor(opts: CodexOptions = {}) {
    this.storage = opts.storage !== undefined ? opts.storage : defaultStorage();
    this.config = opts.config ?? stgWindow().GAME_CONFIG;
    this.toast = opts.toast ?? (stgWindow().ui?.showToast
      ? (msg, ms) => stgWindow().ui!.showToast!(msg, ms)
      : undefined);
    this.now = opts.now ?? (() => Date.now());
  }

  /** 读取全部发现记录。存储缺失或内容损坏时返回空对象，不抛。 */
  getDiscoveries(): CodexDiscoveries {
    if (!this.storage) return {};
    try {
      const raw = this.storage.getItem(CODEX_STORAGE_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      return parsed as CodexDiscoveries;
    } catch {
      return {};
    }
  }

  saveDiscoveries(data: CodexDiscoveries): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(CODEX_STORAGE_KEY, JSON.stringify(data));
    } catch {
      /* 存储不可用或超额：图鉴不是关键路径，静默降级 */
    }
  }

  isDiscovered(category: CodexCategory, id: string): boolean {
    const d = this.getDiscoveries();
    return !!(d[category] && d[category]![id]);
  }

  /** 标记已发现。首次返回 true，重复返回 false。 */
  discover(category: CodexCategory, id: string, name: string): boolean {
    if (!id) return false;
    const discoveries = this.getDiscoveries();
    if (!discoveries[category]) discoveries[category] = {};
    const bucket = discoveries[category]!;
    if (bucket[id]) return false;
    bucket[id] = { id, name: name || id, discoveredAt: this.now() };
    this.saveDiscoveries(discoveries);
    return true;
  }

  private announce(name: string): void {
    if (this.toast) this.toast(`📖 图鉴解锁: ${name}`, 3000);
  }

  discoverEnemy(type: string, name?: string): boolean {
    const label = name || type;
    if (!this.discover('enemies', type, label)) return false;
    this.announce(label);
    return true;
  }

  discoverWeapon(weaponId: string): boolean {
    const name = this.config?.WEAPONS?.[weaponId]?.name ?? weaponId;
    if (!this.discover('weapons', weaponId, name)) return false;
    this.announce(name);
    return true;
  }

  discoverFaction(factionId: string): boolean {
    const name = this.config?.FACTIONS?.[factionId]?.name ?? factionId;
    if (!this.discover('factions', factionId, name)) return false;
    this.announce(name);
    return true;
  }

  discoverBoss(bossId: string, bossName?: string): boolean {
    const name = bossName || bossId;
    if (!this.discover('bosses', bossId, name)) return false;
    this.announce(name);
    return true;
  }

  discoverSkill(skillId: string): boolean {
    let name = skillId;
    const list = this.config?.SKILLS;
    if (Array.isArray(list)) {
      for (const s of list) {
        if (s && s.id === skillId) { name = s.name ?? skillId; break; }
      }
    }
    if (!this.discover('skills', skillId, name)) return false;
    this.announce(name);
    return true;
  }

  /** 各分类已发现数量（UI 用）。 */
  counts(): Record<CodexCategory, number> {
    const d = this.getDiscoveries();
    const out = { enemies: 0, weapons: 0, factions: 0, bosses: 0, skills: 0 } as Record<CodexCategory, number>;
    for (const key of Object.keys(d) as CodexCategory[]) {
      const bucket = d[key];
      if (bucket) out[key] = Object.keys(bucket).length;
    }
    return out;
  }
}

/** 全局单例（legacy 通过 window.CodexProgressManager 访问）。 */
export const codex = new CodexProgress();

/**
 * legacy 的静态式调用面 → 实例方法。
 * 保留 `CodexProgressManager.discoverEnemy(...)` 这种静态调用写法，
 * 使 12 处 legacy 调用点无需改动。
 */
export const CodexProgressManager = {
  STORAGE_KEY: CODEX_STORAGE_KEY,
  getDiscoveries: () => codex.getDiscoveries(),
  saveDiscoveries: (d: CodexDiscoveries) => codex.saveDiscoveries(d),
  isDiscovered: (c: CodexCategory, id: string) => codex.isDiscovered(c, id),
  discover: (c: CodexCategory, id: string, name: string) => codex.discover(c, id, name),
  discoverEnemy: (t: string, n?: string) => codex.discoverEnemy(t, n),
  discoverWeapon: (id: string) => codex.discoverWeapon(id),
  discoverFaction: (id: string) => codex.discoverFaction(id),
  discoverBoss: (id: string, n?: string) => codex.discoverBoss(id, n),
  discoverSkill: (id: string) => codex.discoverSkill(id),
  counts: () => codex.counts(),
};
