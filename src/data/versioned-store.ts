/**
 * VersionedStore —— 带版本与校验和的本地存储包装（泛型）。
 *
 * 背景：`src/legacy/storage.js` 里 8 个管理器（Leaderboard / Upgrade /
 * Achievement / Stats / Unlock / Settings / WeaponLoadout / Storage）各自
 * 重复实现了同一套三件事：
 *
 *   1. payload 形状 `{ v: _VERSION, d: base64(json), c: checksum }`
 *   2. 读：版本校验 → base64 解码 → checksum 校验 → 失败回落默认值
 *   3. 写：JSON → base64 → checksum → 打包
 *
 * 8 份复制意味着：改一处校验逻辑要改 8 遍，漏一遍就有一个 key 的防篡改失效。
 * 本模块把它收成一个泛型实现，各管理器只需提供 `key` / `version` /
 * `checksum` / `defaultValue`。
 *
 * 失败语义（与 legacy 完全一致，由 verify-versioned-store.mjs 锁死）：
 *   - key 不存在 → 返回 default
 *   - payload 形状不合法（缺 v/d/c 或类型不对）→ default
 *   - 版本不匹配 → default（**不做自动迁移**，迁移由调用方显式处理）
 *   - base64 解码失败 → default
 *   - 校验和不匹配 → default + warn（防篡改）
 *   - 任何异常 → default，绝不抛
 *   - 写入失败 → 返回 false（不静默吞掉配额错误，见 storage-core）
 *
 * 与 storage-core 的分工：storage-core 负责"底层存储是否可用/配额如何",
 * 本模块负责"payload 的形状与完整性"。两者都不碰业务字段。
 */

import type { StorageLike } from './storage-core';

/** 一个可持久化的值。 */
export type ChecksumFn<T> = (value: T) => number;

export interface VersionedStoreOptions<T> {
  /** localStorage key。 */
  key: string;
  /** schema 版本；payload 里的 `v` 必须严格等于它。 */
  version: number;
  /** 校验和函数（必须与历史实现逐位一致，否则旧存档会全部失效）。 */
  checksum: ChecksumFn<T>;
  /** 读取失败时的返回值（每次调用返回新对象，避免共享可变默认值）。 */
  defaultValue: () => T;
  /** 底层存储（注入 storage-core 的 safeStorage）。 */
  storage: StorageLike;
  /** 告警输出（默认 console.warn）。 */
  warn?: (msg: string) => void;
}

/** payload 形状。 */
export interface StorePayload {
  v: number;
  /** base64(utf8 json) */
  d: string;
  /** checksum */
  c: number;
}

/** base64 编解码（UTF-8 安全，与 legacy 的 btoa(unescape(encodeURIComponent)) 同形）。 */
export function encodeJson(json: string): string {
  return btoa(unescape(encodeURIComponent(json)));
}

export function decodeJson(b64: string): string {
  return decodeURIComponent(escape(atob(b64)));
}

export class VersionedStore<T> {
  private readonly opts: VersionedStoreOptions<T>;

  constructor(opts: VersionedStoreOptions<T>) {
    this.opts = opts;
  }

  get key(): string {
    return this.opts.key;
  }

  get version(): number {
    return this.opts.version;
  }

  /** 读取。任何失败都返回 defaultValue，绝不抛。 */
  load(): T {
    const warn = this.opts.warn ?? ((m: string) => { try { console.warn(m); } catch { /* ignore */ } });
    try {
      const raw = this.opts.storage.getItem(this.opts.key);
      if (!raw) return this.opts.defaultValue();

      let payload: unknown;
      try {
        payload = JSON.parse(raw);
      } catch {
        return this.opts.defaultValue();
      }
      if (!this.isValidPayload(payload)) return this.opts.defaultValue();

      let value: T;
      try {
        value = JSON.parse(decodeJson(payload.d)) as T;
      } catch {
        return this.opts.defaultValue();
      }

      if (this.opts.checksum(value) !== payload.c) {
        warn(`${this.opts.key}: checksum mismatch`);
        return this.opts.defaultValue();
      }
      return value;
    } catch {
      return this.opts.defaultValue();
    }
  }

  /** 写入。成功返回 true；失败返回 false（不抛）。 */
  save(value: T): boolean {
    const warn = this.opts.warn ?? ((m: string) => { try { console.warn(m); } catch { /* ignore */ } });
    try {
      const json = JSON.stringify(value);
      const payload: StorePayload = {
        v: this.opts.version,
        d: encodeJson(json),
        c: this.opts.checksum(value),
      };
      this.opts.storage.setItem(this.opts.key, JSON.stringify(payload));
      return true;
    } catch {
      warn(`${this.opts.key}: save failed`);
      return false;
    }
  }

  /** 删除该 key。 */
  clear(): void {
    try {
      this.opts.storage.removeItem(this.opts.key);
    } catch {
      /* 忽略：删除失败不该影响调用方 */
    }
  }

  /** key 是否存在（**不校验内容**，与 legacy 的 hasSave 一致）。 */
  exists(): boolean {
    try {
      return this.opts.storage.getItem(this.opts.key) !== null;
    } catch {
      return false;
    }
  }

  /** 校验 payload 形状。 */
  private isValidPayload(p: unknown): p is StorePayload {
    if (!p || typeof p !== 'object') return false;
    const o = p as Record<string, unknown>;
    return o.v === this.opts.version
      && typeof o.c === 'number'
      && typeof o.d === 'string';
  }
}

/**
 * 常用校验和：条目的 score/kills/level/time 逐项 XOR 再叠条目数。
 *
 * **必须与 legacy LeaderboardManager._checksum 逐位一致** ——
 * 一旦改变，玩家已有的排行榜全部被判为篡改而清空。
 */
export function checksumEntries(entries: Array<Record<string, unknown>>): number {
  let hash = entries.length;
  for (const e of entries) {
    if (!e || typeof e !== 'object') continue;
    if (typeof e.score === 'number') hash ^= e.score;
    if (typeof e.kills === 'number') hash ^= e.kills;
    if (typeof e.level === 'number') hash ^= e.level;
    if (typeof e.time === 'number') hash ^= Math.floor(e.time);
  }
  return hash >>> 0;
}

/**
 * 常用校验和：星币 + 各升级等级 ×7 的 XOR。
 *
 * 同样必须与 legacy UpgradeManager._checksum 逐位一致。
 */
export function checksumUpgrades(data: {
  starCoins?: number;
  upgrades?: Record<string, number>;
}): number {
  let hash = 0;
  if (typeof data.starCoins === 'number') hash ^= data.starCoins;
  if (data.upgrades) {
    for (const k in data.upgrades) {
      if (Object.prototype.hasOwnProperty.call(data.upgrades, k)) {
        hash ^= (data.upgrades[k] as number) * 7;
      }
    }
  }
  return hash >>> 0;
}
