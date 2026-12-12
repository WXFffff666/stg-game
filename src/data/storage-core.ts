/**
 * 安全存储封装 + CRC32（存档完整性基础设施）。
 *
 * TS 化说明（v3.1.4）：原先在 src/legacy/storage.js 顶部（`_safeStorage` +
 * `_crc32`）。这两个是 storage 全部 8 个管理器的共同底座，先单独迁出来，
 * 因为它们是**纯逻辑 + 明确的失败语义**，最需要类型与测试。
 *
 * 失败语义（历史行为，必须保持 —— 由 verify-storage-core.mjs 锁死）：
 *   1. 初始化时侦测 localStorage：不可用 → 全程走内存（数据不持久，但不崩）
 *   2. 写入遇 QuotaExceededError → **不静默回退内存**，而是警告玩家。
 *      理由：静默回退会让玩家以为保存成功，刷新后数据消失，比直接报错更糟。
 *   3. 写入遇其它错误（会话中途被禁用）→ 切内存并保留本次写入，保持读写对称。
 *   4. 读取永不抛（失败返回 null）。
 *
 * 与浏览器 API 的边界：`StorageLike` 让测试可以注入抛错实现，
 * 不必假装 localStorage 可用。
 */

import { stgWindow } from './legacy-bridge';

/** 最小存储接口（与 localStorage 同形，便于注入）。 */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** 判定"配额已用尽"的三种表现。 */
export function isQuotaError(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const err = e as { name?: string; code?: number };
  return err.name === 'QuotaExceededError'
    || err.name === 'NS_ERROR_DOM_QUOTA_REACHED'
    || err.code === 22;
}

/** 存储空间的告警（配额耗尽时提醒玩家，而不是静默丢数据）。 */
export interface StorageDeps {
  /** 底层存储；null 表示完全没有 localStorage（全程内存）。 */
  storage?: StorageLike | null;
  /** 告警输出（默认 console.warn）。 */
  warn?: (msg: string) => void;
  /** 玩家可见提示（默认 window.ui.showToast）。 */
  toast?: (msg: string, durationMs?: number, color?: string) => void;
}

export interface SafeStorage extends StorageLike {
  /** 当前是否已降级到内存（诊断用）。 */
  readonly usingMemory: boolean;
  /** 内存后备的直接读取（诊断/测试用）。 */
  peekMemory(key: string): string | undefined;
}

/**
 * 创建安全存储。
 *
 * 与原始实现的差异只有一处：原实现是 IIFE 单例，这里工厂化以便注入测试依赖。
 * 默认行为（不传 deps）与原实现完全一致。
 */
export function createSafeStorage(deps: StorageDeps = {}): SafeStorage {
  const memoryStore: Record<string, string> = {};
  let useMemory = false;

  const warn = deps.warn ?? ((m: string) => { try { console.warn(m); } catch { /* ignore */ } });
  const toast = deps.toast ?? ((msg, ms, color) => {
    try {
      stgWindow().ui?.showToast?.(msg, ms, color);
    } catch { /* ignore */ }
  });

  // 解析底层存储：显式传入优先；否则取全局 localStorage 并做可写探测
  let backing: StorageLike | null;
  if (deps.storage !== undefined) {
    backing = deps.storage;
    if (!backing) useMemory = true;
  } else {
    try {
      const ls = typeof localStorage !== 'undefined' ? localStorage : null;
      if (!ls) {
        backing = null;
        useMemory = true;
      } else {
        const probe = '__stg_test__';
        ls.setItem(probe, '1');
        ls.removeItem(probe);
        backing = ls;
      }
    } catch {
      backing = null;
      useMemory = true;
      warn("localStorage unavailable, using memory fallback (data won't persist)");
    }
  }

  const warnQuota = (): void => {
    warn('localStorage quota exceeded — write rejected');
    toast('存储空间不足，进度可能无法保存', 3000, '#ff6644');
  };

  return {
    get usingMemory() { return useMemory; },

    getItem(key: string): string | null {
      if (useMemory) {
        return Object.prototype.hasOwnProperty.call(memoryStore, key) ? memoryStore[key] : null;
      }
      try {
        return backing ? backing.getItem(key) : null;
      } catch {
        return null;
      }
    },

    setItem(key: string, value: string): void {
      if (useMemory) {
        memoryStore[key] = value;
        return;
      }
      try {
        backing?.setItem(key, value);
      } catch (e) {
        if (isQuotaError(e)) {
          // 配额耗尽：警告玩家，**不**静默回退内存（否则看起来保存成功、刷新后丢失）
          warnQuota();
          return;
        }
        // 其它失败（会话中途禁用）：切内存并保留本次写入，保持读写对称
        useMemory = true;
        memoryStore[key] = value;
      }
    },

    removeItem(key: string): void {
      if (useMemory) {
        delete memoryStore[key];
        return;
      }
      try {
        backing?.removeItem(key);
      } catch {
        useMemory = true;
        delete memoryStore[key];
      }
    },

    peekMemory(key: string): string | undefined {
      return memoryStore[key];
    },
  };
}

// ====================================================================
//  CRC-32 (IEEE 802.3, 反射多项式 0xEDB88320)
// ====================================================================

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

/**
 * 计算字符串的标准 CRC-32。
 * 按字节处理 code unit（与原实现一致的朴素实现，不做 UTF-8 编码）。
 */
export function crc32(str: string): number {
  let crc = 0xFFFFFFFF;
  for (let i = 0; i < str.length; i++) {
    crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ str.charCodeAt(i)) & 0xFF];
  }
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

/** base64 编码（带 UTF-8 安全转换，与原实现同形）。 */
export function encodePayload(jsonStr: string): string {
  return btoa(unescape(encodeURIComponent(jsonStr)));
}

/** base64 解码（与 encodePayload 对称）。 */
export function decodePayload(b64: string): string {
  return decodeURIComponent(escape(atob(b64)));
}
