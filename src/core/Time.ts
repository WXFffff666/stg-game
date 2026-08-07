/**
 * Time.ts — 新架构核心：帧时间小工具
 *
 * 供迁移后使用；旧 legacy 使用 window.game，本模块独立。
 *
 * 统一时间约定：游戏逻辑 dt 单位为「秒」（与旧 core.js 的
 * `dt = ms * 0.001` 换算一致）；原始时间戳一律用 performance.now()（ms）。
 */

/** 当前时间（ms）。performance.now 别名：单调递增，不受系统时钟调整影响 */
export function now(): number {
  return performance.now();
}

/**
 * 将数值钳制到 [min, max] 区间。
 * 用于 dt 钳制（如 rawDt 上限 50ms）、进度条、坐标边界等场景。
 */
export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** 将数值钳制到 [0, 1] 区间（归一化进度/透明度常用） */
export function clamp01(value: number): number {
  return clamp(value, 0, 1);
}

/** 秒 → 毫秒（游戏 dt 约定为秒；HUD 展示、计时器等场景需转回 ms） */
export function dtToMs(dt: number): number {
  return dt * 1000;
}

/** 毫秒 → 秒（与旧 core.js dt 换算一致：ms * 0.001） */
export function msToSeconds(ms: number): number {
  return ms * 0.001;
}
