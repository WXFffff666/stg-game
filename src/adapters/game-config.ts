/**
 * ============================================================================
 * game-config.ts —— GAME_CONFIG 数据适配器
 * ============================================================================
 *
 * 【职责】
 *   旧架构中配置数据挂在 window.GAME_CONFIG（src/legacy/config.js 末尾
 *   `window.GAME_CONFIG = GAME_CONFIG` 整体赋值）。数据迁移期两份数据共存：
 *   - 旧：window.GAME_CONFIG（legacy config.js，main.ts 最先导入，先于一切生效）
 *   - 新：src/data 模块导出的 GAME_CONFIG（数据迁移目标）
 *   本适配器保证两份数据值一致、提供类型化访问，并在迁移完成（T15）后
 *   把 window.GAME_CONFIG 重定向到 src/data。
 *
 * 【当前状态】
 *   src/data 尚未创建（由并行 worker 负责，T15）。因此对 '../data' 的导入
 *   以注释占位，保证本文件在 tsc --noEmit 下独立编译通过；数据模块就绪后，
 *   取消注释并删除 TODO 即可完成接入，适配器其余逻辑无需改动。
 *
 * 【契约】
 *   1. installGameConfigGlobal()：守卫写入 window.GAME_CONFIG——
 *      - 若旧值已存在（config.js 已设置）：不覆盖，仅记录差异警告；
 *      - 若不存在：写入 src/data 的新值（当前 TODO，数据未就绪时跳过）。
 *   2. getGameConfig()：类型化访问器，业务代码经由此处读取配置。
 * ============================================================================
 */

// TODO: T15 数据迁移就绪后接入（src/data 由并行 worker 创建；就绪后取消注释）
// import { GAME_CONFIG as DATA_GAME_CONFIG } from '../data';

/** 局部 window 视图：仅声明本适配器关心的全局，避免污染全局 Window 类型（与 main.ts 的 StgWindow 模式一致） */
interface ConfigWindow extends Window {
  GAME_CONFIG?: GameConfigData;
}

/**
 * GAME_CONFIG 数据类型（宽松骨架）。
 *
 * 数据迁移完成后以 src/data 中真正的类型为准；当前仅固定 VERSION 等
 * 少量关键字段，其余字段保留 unknown（legacy config.js 为 JS 且 checkJs
 * 关闭，无法获得精确类型）。
 */
export interface GameConfigData {
  VERSION?: string;
  /** 其余配置字段（BALANCE、FACTIONS、SKILLS、WEAPONS 等），迁移完成后由 src/data 精确化 */
  [key: string]: unknown;
}

/** 读取 window.GAME_CONFIG（旧全局），未初始化时返回 undefined */
function readWindowConfig(): GameConfigData | undefined {
  return (window as ConfigWindow).GAME_CONFIG;
}

/**
 * 类型化配置访问器。
 *
 * 迁移期返回 window.GAME_CONFIG（旧实现优先，保证游戏可玩）；T15 后若
 * 旧值缺失则回退到 src/data 新值（随 installGameConfigGlobal 写入）。
 *
 * @returns 游戏配置对象；未初始化时返回 undefined（调用方应自行兜底）
 */
export function getGameConfig(): GameConfigData | undefined {
  const existing = readWindowConfig();
  if (existing !== undefined) {
    return existing;
  }
  // TODO: T15 数据迁移就绪后：
  // return DATA_GAME_CONFIG as GameConfigData;
  return undefined;
}

/**
 * 安装 window.GAME_CONFIG 全局（带守卫）。
 *
 * 在数据迁移期被新模块接入点调用（本轮不接线）：
 * - window.GAME_CONFIG 已存在（legacy config.js 已设置）→ 不覆盖，记录差异
 *   警告；迁移期双份数据共存，但两者值应保持一致，由数据 worker 保证。
 * - 不存在 → 写入 src/data 新值（当前占位，数据未就绪时仅输出提示日志）。
 *
 * 调用时机注意：legacy config.js 必须仍最先导入（main.ts 现状），否则
 * 旧模块会在本函数写入后被覆盖——因此本函数默认守卫、绝不覆盖旧值。
 */
export function installGameConfigGlobal(): void {
  const existing = readWindowConfig();
  if (existing !== undefined) {
    // 双份数据共存期：新值应在此处与旧值比对；数据未就绪，先以日志占位。
    // TODO: T15 数据迁移就绪后，改为与 DATA_GAME_CONFIG 逐项比对并输出差异警告：
    //   const dataCfg = DATA_GAME_CONFIG as GameConfigData;
    //   if (dataCfg.VERSION !== existing.VERSION) {
    //     console.warn('[adapter] GAME_CONFIG 双份数据不一致: legacy VERSION=' +
    //       existing.VERSION + ', src/data VERSION=' + dataCfg.VERSION);
    //   }
    console.warn(
      '[adapter] window.GAME_CONFIG 已存在（legacy config.js 已设置），不覆盖；' +
        '迁移期双份数据共存，值应保持一致（见 TODO: T15 差异比对）。',
    );
    return;
  }
  // TODO: T15 数据迁移就绪后：
  // import 就绪后替换为真实写入：installGlobal('GAME_CONFIG', DATA_GAME_CONFIG, { force: false });
  console.warn('[adapter] src/data 尚未就绪（T15），暂不写入 window.GAME_CONFIG；旧全局配置照常生效。');
}
