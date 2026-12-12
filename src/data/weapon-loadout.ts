/**
 * weapon-loadout.ts —— 武器配置持久化。
 *
 * 迁移自 src/legacy/storage.js 的 WeaponLoadoutManager（v3.1.18）。
 *
 * ⚠️ **刻意不复用 VersionedStore**：
 *   其他 6 个管理器存的是 `{ v, d, c }` 包装（版本 + base64 + 校验和），
 *   而武器配置直接存**裸 JSON 数组** `["standard","laser"]`。
 *
 *   这不是疏漏，是历史格式。改成包装会让所有玩家已保存的配置读不出来
 *   （load 里 `Array.isArray(data)` 判 false → 返回空数组 → 玩家发现
 *   "我的武器配置没了"）。所以迁移只换语言，**不动存储格式**。
 *
 *   想统一格式的话需要写显式迁移：读到裸数组 → 转成包装再写回。
 *   那是一次独立的、需要版本判断的改动，不该混在语言迁移里做。
 *
 * 契约（由 verify-weapon-loadout.mjs 锁死）：
 *   - load 永远返回数组（失败/损坏/非数组 → []）
 *   - 最多 6 个槽位（_MAX_SLOTS）
 *   - save 只接受字符串元素，非字符串被丢弃
 *   - save 超长自动截断到 6
 *   - 存储异常不抛（load 返回 []，save 静默失败并 warn）
 */

/** 底层存储的最小接口（注入 storage-core 的 safeStorage）。 */
export interface LoadoutStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface WeaponLoadoutOptions {
  storage: LoadoutStorage;
  /** 告警输出（默认 console.warn）。 */
  warn?: (msg: string) => void;
  /** 槽位上限（默认 6，与 legacy 一致）。 */
  maxSlots?: number;
  /** 存储键（默认 stg_weapon_loadout）。 */
  key?: string;
}

const DEFAULT_KEY = 'stg_weapon_loadout';
const DEFAULT_MAX_SLOTS = 6;

export class WeaponLoadoutStore {
  private readonly storage: LoadoutStorage;
  private readonly warn: (msg: string) => void;
  private readonly maxSlots: number;
  private readonly key: string;

  constructor(opts: WeaponLoadoutOptions) {
    this.storage = opts.storage;
    this.warn = opts.warn ?? ((m: string) => { try { console.warn(m); } catch { /* ignore */ } });
    this.maxSlots = opts.maxSlots ?? DEFAULT_MAX_SLOTS;
    this.key = opts.key ?? DEFAULT_KEY;
  }

  /** 可用的武器槽位数。 */
  getMaxSlots(): number {
    return this.maxSlots;
  }

  /**
   * 加载已保存的武器配置。
   *
   * 任何异常都返回空数组（与 legacy 一致）—— 配置丢失是可接受的，
   * 但让开局崩掉不可接受。
   */
  load(): string[] {
    try {
      const raw = this.storage.getItem(this.key);
      if (!raw) return [];
      const data: unknown = JSON.parse(raw);
      if (!Array.isArray(data)) return [];
      // 只保留字符串，且截断到上限（防御手工编辑/旧版本残留）
      const out: string[] = [];
      for (let i = 0; i < data.length && out.length < this.maxSlots; i++) {
        if (typeof data[i] === 'string') out.push(data[i] as string);
      }
      return out;
    } catch {
      return [];
    }
  }

  /**
   * 保存武器配置。
   *
   * 非字符串元素被丢弃、超长自动截断 —— 调用方不需要预先清洗。
   */
  save(weaponIds: unknown): void {
    try {
      const sanitized: string[] = [];
      if (Array.isArray(weaponIds)) {
        for (let i = 0; i < weaponIds.length && sanitized.length < this.maxSlots; i++) {
          if (typeof weaponIds[i] === 'string') sanitized.push(weaponIds[i] as string);
        }
      }
      this.storage.setItem(this.key, JSON.stringify(sanitized));
    } catch (e) {
      this.warn('WeaponLoadoutManager.save failed: ' + (e instanceof Error ? e.message : String(e)));
    }
  }

  /** 清除已保存的配置。 */
  clear(): void {
    try {
      this.storage.removeItem(this.key);
    } catch {
      /* 删除失败不该影响调用方 */
    }
  }
}

/**
 * 存档槽管理（迁移自 StorageManager）。
 *
 * 只有 clearSave / hasSave 两个方法 —— 它本来就是 safeStorage 的薄包装，
 * 真正的存/读走 `game.saveGame()` / `loadGame()`（已在 v3.1.4 迁走）。
 * 保留这个薄层是因为有 6 处调用方按 window.StorageManager 访问。
 */
export class SaveSlotStore {
  private readonly storage: LoadoutStorage;
  private readonly key: string;
  private readonly version: number;

  constructor(opts: WeaponLoadoutOptions) {
    this.storage = opts.storage;
    this.key = opts.key ?? 'stg_save';
    this.version = 2;
  }

  /** 存档键（供诊断/迁移用）。 */
  getKey(): string {
    return this.key;
  }

  /** 存档 schema 版本。 */
  getVersion(): number {
    return this.version;
  }

  /** 删除已保存的游戏。 */
  clearSave(): void {
    try {
      this.storage.removeItem(this.key);
    } catch {
      /* 忽略 */
    }
  }

  /** 检查存档是否存在（**不校验内容**）。 */
  hasSave(): boolean {
    try {
      return this.storage.getItem(this.key) !== null;
    } catch {
      return false;
    }
  }
}
