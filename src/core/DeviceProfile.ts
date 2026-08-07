/**
 * 设备分级模块（DeviceProfile）
 *
 * 自动识别 PC / 平板 / 手机三档设备，并按设备档位、devicePixelRatio 与
 * 实时 FPS 反馈动态调整渲染质量（粒子缩放、渐变、阴影、DPR 上限），
 * 在不改变核心玩法的前提下为低端设备降档保帧率。
 *
 * 设计要点：
 * - 纯逻辑部分（档位计算 / DPR 上限 / 质量映射 / FPS 判定）不依赖 DOM，
 *   通过注入 DeviceEnv 即可在无 window 环境（Node / 单测）运行；
 * - 检测部分（detect）惰性读取浏览器全局对象，缺失时安全回退为 PC 档；
 * - 与 legacy 检测（src/legacy/core.js isMobile、src/engine/perf-ext.ts）
 *   完全解耦——本轮仅为全新骨架，后续阶段再接入并驱动质量降档。
 */

/** 设备档位 */
export type DeviceTier = 'pc' | 'tablet' | 'phone';

/** 特效质量档 */
export type EffectsQuality = 'low' | 'medium' | 'high';

/** 质量等级：0=低 1=中 2=高 */
export type QualityLevel = 0 | 1 | 2;

/** 设备检测所需的最小环境接口（可整体注入，便于测试与无 DOM 环境） */
export interface DeviceEnv {
  /** 视口宽度（CSS px） */
  innerWidth: number;
  /** 设备像素比 */
  devicePixelRatio: number;
  /** matchMedia 查询（返回值为宽松的 matches 结构即可） */
  matchMedia(query: string): { matches: boolean };
  /** 最大触摸点数 */
  maxTouchPoints: number;
  /** localStorage（可选；缺失时持久化自动禁用） */
  localStorage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
}

/** 惰性读取浏览器全局对象的最小环境视图（Node 下各字段缺省） */
interface LazyEnv {
  innerWidth?: number;
  devicePixelRatio?: number;
  matchMedia?: (query: string) => { matches: boolean };
  navigator?: { maxTouchPoints?: number };
  localStorage?: Storage;
}

/**
 * 纯函数：按屏幕宽度与触控能力计算设备档位。
 *
 * 规则（与 legacy core.js 的 isMobile=<768 一致，并扩展平板档）：
 * - phone：触控设备 && 宽度 < 768
 * - tablet：触控设备 && 宽度 768-1199
 * - pc：其余（fine pointer 或宽度 >= 1200）
 */
export function computeTier(
  width: number,
  coarsePointer: boolean,
  maxTouchPoints: number,
): DeviceTier {
  const touch = coarsePointer || maxTouchPoints > 0;
  if (touch && width < 768) return 'phone';
  if (touch && width < 1200) return 'tablet';
  return 'pc';
}

/** 构造默认环境：惰性读取 globalThis（浏览器全局），缺失时回退安全值 */
function defaultEnv(): DeviceEnv {
  const g = globalThis as unknown as LazyEnv;
  return {
    innerWidth: typeof g.innerWidth === 'number' ? g.innerWidth : 1024,
    devicePixelRatio: typeof g.devicePixelRatio === 'number' ? g.devicePixelRatio : 1,
    matchMedia: (query: string) =>
      typeof g.matchMedia === 'function' ? g.matchMedia(query) : { matches: false },
    maxTouchPoints: g.navigator?.maxTouchPoints ?? 0,
    localStorage: typeof g.localStorage !== 'undefined' ? g.localStorage : undefined,
  };
}

/**
 * 设备分级器。
 *
 * 生命周期建议：
 * 1. new DeviceProfile()（或使用全局单例 deviceProfile）
 * 2. detect() —— 判定档位、写入 tier/dpr、按档位应用默认质量
 * 3. load() —— 若有持久化偏好则覆盖质量档（可选）
 * 4. 运行期每帧/每 N 帧调用 feedFps(fps)，周期调用 qualityTier() 触发降/回档
 */
export class DeviceProfile {
  /** 滑动窗口大小（最近帧数） */
  private static readonly FPS_WINDOW_SIZE = 60;
  /** localStorage 键名（与 legacy 版 stg_effects_quality 保持一致） */
  private static readonly STORAGE_KEY = 'stg_effects_quality';
  /** 各档位默认质量等级：pc=2 tablet=1 phone=0 */
  private static readonly DEFAULT_QUALITY: Record<DeviceTier, QualityLevel> = {
    pc: 2,
    tablet: 1,
    phone: 0,
  };

  /** 当前设备档位 */
  tier: DeviceTier = 'pc';
  /** 生效 DPR（受 maxDpr 上限约束，由 detect() 写入） */
  dpr = 1;
  /** 特效质量档 */
  effectsQuality: EffectsQuality = 'high';
  /** 质量等级 0=低 1=中 2=高（默认 pc=2 tablet=1 phone=0） */
  qualityLevel: QualityLevel = 2;

  /** 低帧阈值：平均帧率低于该值判定性能不足 */
  lowFpsThreshold = 35;
  /** 低帧持续判定时长（ms）：平均 fps < 阈值持续该时长才降档 */
  lowFpsDurationMs = 2000;
  /** 恢复阈值：平均帧率达到该值判定性能已恢复 */
  recoverFpsThreshold = 55;
  /** 恢复持续判定时长（ms）：平均 fps 达标持续该时长才回档 */
  recoverDurationMs = 3000;
  /** 降档冷却（ms）：降档后至少间隔该时长才允许再次降档，防抖防振荡 */
  downgradeCooldownMs = 1000;

  /** 注入的环境（检测数据源；缺省时惰性读取浏览器全局） */
  private readonly _env: DeviceEnv;
  /** 各档位 DPR 上限（phone 1.5 / tablet 2 / pc 3，pc 可配） */
  private readonly _maxDprs: Record<DeviceTier, number> = { pc: 3, tablet: 2, phone: 1.5 };
  /** FPS 滑动窗口 */
  private _fpsWindow: number[] = [];
  /** 低帧计时起点（null=当前不在低帧状态） */
  private _lowSince: number | null = null;
  /** 恢复计时起点（null=当前不在恢复状态） */
  private _highSince: number | null = null;
  /** 降档冷却截止时间戳 */
  private _downgradeCooldownUntil = 0;
  /** 是否已按档位应用过默认质量（仅首次 detect 应用） */
  private _defaultsApplied = false;

  /**
   * @param env 可选的环境注入（Partial 合并进默认环境）。
   *   测试可传入 { innerWidth: 375, maxTouchPoints: 5, devicePixelRatio: 3 } 等。
   */
  constructor(env?: Partial<DeviceEnv>) {
    this._env = Object.assign(defaultEnv(), env);
  }

  /** 当前注入的环境（只读访问，供调试/测试） */
  get env(): Readonly<DeviceEnv> {
    return this._env;
  }

  /**
   * 设备检测：按触控指针 + 屏幕宽度判定档位，写入 tier / dpr，
   * 并在首次调用时按档位应用默认质量等级（随后可被 load() 或 FPS 反馈覆盖）。
   */
  detect(): void {
    const env = this._env;
    const coarse = env.matchMedia('(pointer: coarse)').matches;
    this.tier = computeTier(env.innerWidth, coarse, env.maxTouchPoints);
    this.dpr = this.effectiveDpr();
    if (!this._defaultsApplied) {
      this._defaultsApplied = true;
      this.setQualityLevel(DeviceProfile.DEFAULT_QUALITY[this.tier]);
    }
  }

  // ============ DPR ============

  /** 当前档位的 DPR 上限：phone <= 1.5、tablet <= 2、pc 默认 3（可配置） */
  maxDpr(): number {
    return this._maxDprs[this.tier];
  }

  /**
   * 配置指定档位的 DPR 上限（如 PC 高性能机可放宽到 4）。
   * @param tier 目标档位
   * @param value 新上限（须为有限正数，否则忽略）
   */
  setMaxDpr(tier: DeviceTier, value: number): void {
    if (Number.isFinite(value) && value > 0) this._maxDprs[tier] = value;
  }

  /** 生效 DPR：min(devicePixelRatio || 1, maxDpr()) */
  effectiveDpr(): number {
    return Math.min(this._env.devicePixelRatio || 1, this.maxDpr());
  }

  // ============ FPS 反馈 ============

  /**
   * 喂入一帧实测 FPS（通常由主循环按 RAF 时间差换算后调用），
   * 存入最近 60 帧滑动窗口。非法值（NaN/<=0）忽略。
   */
  feedFps(fps: number): void {
    if (!Number.isFinite(fps) || fps <= 0) return;
    const w = this._fpsWindow;
    w.push(fps);
    if (w.length > DeviceProfile.FPS_WINDOW_SIZE) w.shift();
  }

  /**
   * 评估当前质量档（0=低 1=中 2=高），按窗口平均 FPS 判定是否降/回档：
   * - 平均 fps < lowFpsThreshold 持续 lowFpsDurationMs → 降一档
   *   （受 downgradeCooldownMs 防抖，避免临界帧率反复振荡）；
   * - 平均 fps >= recoverFpsThreshold 持续 recoverDurationMs → 回一档（可配置）；
   * - 阈值与时长均可通过实例字段调整。
   *
   * @returns 判定后的当前质量等级
   */
  qualityTier(): QualityLevel {
    const w = this._fpsWindow;
    if (w.length === 0) return this.qualityLevel;
    const now = Date.now();
    const avg = w.reduce((a, b) => a + b, 0) / w.length;

    if (avg < this.lowFpsThreshold) {
      // 低帧状态
      this._highSince = null;
      if (this._lowSince === null) this._lowSince = now;
      if (now - this._lowSince >= this.lowFpsDurationMs) {
        this._lowSince = null; // 重置计时，等待下一次完整低谷窗口
        if (now >= this._downgradeCooldownUntil && this.qualityLevel > 0) {
          this.setQualityLevel((this.qualityLevel - 1) as QualityLevel);
          this._downgradeCooldownUntil = now + this.downgradeCooldownMs;
        }
      }
    } else if (avg >= this.recoverFpsThreshold) {
      // 恢复状态
      this._lowSince = null;
      if (this._highSince === null) this._highSince = now;
      if (now - this._highSince >= this.recoverDurationMs && this.qualityLevel < 2) {
        this._highSince = null; // 重置计时，避免连续回档
        this.setQualityLevel((this.qualityLevel + 1) as QualityLevel);
      }
    } else {
      // 中间地带：两个计时均重置
      this._lowSince = null;
      this._highSince = null;
    }
    return this.qualityLevel;
  }

  /** 清空 FPS 窗口与判定计时（如重开新对局时） */
  resetFps(): void {
    this._fpsWindow = [];
    this._lowSince = null;
    this._highSince = null;
  }

  // ============ 质量档映射 ============

  /** 粒子缩放系数：low 0.4 / medium 0.7 / high 1.0 */
  particleScale(): number {
    switch (this.effectsQuality) {
      case 'low':
        return 0.4;
      case 'medium':
        return 0.7;
      default:
        return 1.0;
    }
  }

  /** 渐变（发光/混合渐变）是否启用：仅 low 关闭 */
  gradientEnabled(): boolean {
    return this.effectsQuality !== 'low';
  }

  /** 阴影是否启用：仅 high 开启 */
  shadowEnabled(): boolean {
    return this.effectsQuality === 'high';
  }

  /**
   * 设置质量等级并同步 effectsQuality（0→low、1→medium、2→high）。
   * FPS 反馈与 detect() 均经由本方法修改，保证两字段始终一致。
   */
  setQualityLevel(level: QualityLevel): void {
    this.qualityLevel = level;
    this.effectsQuality = level === 0 ? 'low' : level === 1 ? 'medium' : 'high';
  }

  // ============ 持久化 ============

  /**
   * 从 localStorage 读取持久化的特效质量（键：stg_effects_quality）。
   * @param pref 显式偏好值；缺省时读取 localStorage（读取失败静默忽略）
   */
  load(pref?: string): void {
    try {
      const raw = pref ?? this._env.localStorage?.getItem(DeviceProfile.STORAGE_KEY);
      if (raw === 'low' || raw === 'medium' || raw === 'high') {
        this.setQualityLevel(raw === 'low' ? 0 : raw === 'medium' ? 1 : 2);
      }
    } catch {
      /* 存储不可用时静默忽略 */
    }
  }

  /** 将当前特效质量写入 localStorage（写入失败静默忽略） */
  save(): void {
    try {
      this._env.localStorage?.setItem(DeviceProfile.STORAGE_KEY, this.effectsQuality);
    } catch {
      /* 存储不可用时静默忽略 */
    }
  }
}

/** 全局设备分级单例（默认使用真实浏览器环境） */
export const deviceProfile = new DeviceProfile();
