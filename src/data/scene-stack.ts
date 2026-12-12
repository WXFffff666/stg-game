/**
 * SceneStack —— 场景状态机（v3.1.1 新增）。
 *
 * 解决的问题：
 *   现状里 `SCENES.LEVEL_UP` / `SCENES.LEADERBOARD` 有 **0 次** `setScene` 使用。
 *   也就是说「升级选三选一」「排行榜」这些覆盖式界面从来没有被建模成场景，
 *   而是靠 `window._isLevelingUp` 这类旁路布尔 + 直接改 DOM 的 `display` 撑着。
 *   后果：
 *     - 无法回答「现在到底在哪个界面」（多个布尔可能同时为真）
 *     - 暂停/恢复的判定散落在各处，新增界面必须再插一个布尔
 *     - 场景切换没有守卫，可以从结算界面直接跳进战斗
 *
 * 设计：
 *   - **栈**而不是单值：`gameplay` 之上可以压 `levelUp`（暂停覆盖）、
 *     `inGameShop`，退出时自然弹回 `gameplay`，不需要记住上一个状态。
 *   - **守卫表**而不是散落 if：哪些转换合法在表里声明，非法转换被拒绝并计数
 *     （计数暴露在快照里，门禁可以断言"没有非法转换"）。
 *   - **每个场景声明自己的语义**：是否暂停模拟、DOM 上谁可见、是否可被弹出。
 *     新增界面只加一条声明，不改任何调用方。
 *   - 纯逻辑，不碰 DOM；DOM 显隐通过 `onApply` 回调交给外部（runtime 接线）。
 *
 * 与 legacy 的边界：
 *   - 仍由 runtime 注入到 `window.sceneStack`；
 *   - legacy 的 `game.setScene()` 保持不变（大量调用点），SceneStack 作为**并行**
 *     的权威状态，二者通过 `syncFromLegacy()` 对齐，不强行改写 legacy。
 *     这是刻意的：一次性替换会牵动 200+ 处调用，风险远大于收益。
 */

/** 场景 id。与 GAME_CONFIG.SCENES 对齐，另加三个此前未建模的覆盖场景。 */
export type SceneId =
  | 'menu'
  | 'characterSelect'
  | 'gameplay'
  | 'levelUp'
  | 'inGameShop'
  | 'pause'
  | 'codex'
  | 'settings'
  | 'leaderboard'
  | 'gameOver';

/** 单个场景的语义声明。 */
export interface SceneSpec {
  /** 该场景是否让模拟暂停。 */
  pausesSimulation: boolean;
  /** 是否可压栈（true = 覆盖层，能弹回下层）。 */
  overlay: boolean;
  /** 该场景激活时应可见的 DOM 根（供外部 apply 使用）。 */
  domRoot: string | null;
  /** 人类可读名，用于 toast / 调试。 */
  label: string;
}

export const SCENE_SPECS: Record<SceneId, SceneSpec> = {
  menu:            { pausesSimulation: true,  overlay: false, domRoot: 'menu-screen',        label: '主菜单' },
  characterSelect: { pausesSimulation: true,  overlay: false, domRoot: 'character-select',   label: '角色选择' },
  gameplay:        { pausesSimulation: false, overlay: false, domRoot: 'hud',               label: '战斗' },
  levelUp:         { pausesSimulation: true,  overlay: true,  domRoot: 'level-up',          label: '升级选择' },
  inGameShop:      { pausesSimulation: true,  overlay: true,  domRoot: 'in-run-shop',       label: '局内商店' },
  pause:           { pausesSimulation: true,  overlay: true,  domRoot: 'pause-overlay',     label: '暂停' },
  codex:           { pausesSimulation: true,  overlay: true,  domRoot: 'codex-screen',      label: '图鉴' },
  settings:        { pausesSimulation: true,  overlay: true,  domRoot: 'settings-screen',   label: '设置' },
  leaderboard:     { pausesSimulation: true,  overlay: true,  domRoot: 'leaderboard-screen', label: '排行榜' },
  gameOver:        { pausesSimulation: true,  overlay: false, domRoot: 'game-over',         label: '结算' },
};

/**
 * 合法转换表：from → 允许进入的 to 集合。
 *
 * 明确拒绝的典型错误：
 *   - gameplay → menu（必须经 gameOver 或 pause，别让一局静默消失）
 *   - gameOver → gameplay（必须先回 menu 重建状态，否则残局实体泄漏）
 *   - menu → levelUp（升级只发生在战斗内）
 */
export const SCENE_TRANSITIONS: Record<SceneId, readonly SceneId[]> = {
  menu:            ['characterSelect', 'codex', 'settings', 'leaderboard'],
  characterSelect: ['gameplay', 'menu'],
  gameplay:        ['levelUp', 'inGameShop', 'pause', 'gameOver'],
  levelUp:         ['gameplay'],
  inGameShop:      ['gameplay'],
  pause:           ['gameplay', 'menu', 'settings'],
  codex:           ['menu'],
  settings:        ['menu', 'pause'],
  leaderboard:     ['menu'],
  gameOver:        ['menu', 'leaderboard'],
};

/** 转换失败的原因。 */
export type TransitionRejection =
  | 'not-in-table'
  | 'overlay-needs-base'
  | 'stack-full';

export interface SceneStackSnapshot {
  /** 栈底 → 栈顶。 */
  stack: SceneId[];
  /** 栈顶场景（当前可见的权威界面）。 */
  active: SceneId;
  /** 是否因为栈中存在暂停语义的场景而暂停模拟。 */
  paused: boolean;
  /** 全部可见的 DOM 根（栈内自下而上，覆盖层叠加）。 */
  visibleRoots: string[];
  /** 被拒绝的转换记录（门禁断言其为空）。 */
  rejections: Array<{ from: SceneId | null; to: SceneId; reason: TransitionRejection }>;
}

export interface SceneStackOptions {
  /** 初始场景，默认 menu。 */
  initial?: SceneId;
  /** 栈深上限，默认 4（menu/gameplay/overlay 足够，留一层余量）。 */
  maxDepth?: number;
  /** 场景变化后的应用回调（DOM 显隐、暂停模拟等）。 */
  onApply?: (snapshot: SceneStackSnapshot, reason: 'push' | 'pop' | 'reset' | 'sync') => void;
}

const DEFAULT_MAX_DEPTH = 4;

export class SceneStack {
  private stack: SceneId[] = [];
  private rejections: Array<{ from: SceneId | null; to: SceneId; reason: TransitionRejection }> = [];
  private readonly maxDepth: number;
  private readonly onApply?: SceneStackOptions['onApply'];

  constructor(opts: SceneStackOptions = {}) {
    this.maxDepth = Math.max(1, opts.maxDepth ?? DEFAULT_MAX_DEPTH);
    this.onApply = opts.onApply;
    this.stack = [opts.initial ?? 'menu'];
    this.emit('reset');
  }

  /** 当前栈顶。 */
  get active(): SceneId {
    return this.stack[this.stack.length - 1];
  }

  /** 当前栈深。 */
  get depth(): number {
    return this.stack.length;
  }

  /** 当前是否应暂停模拟：栈中**任意**场景要求暂停即暂停。 */
  get paused(): boolean {
    for (const id of this.stack) {
      if (SCENE_SPECS[id].pausesSimulation) return true;
    }
    return false;
  }

  snapshot(): SceneStackSnapshot {
    const visibleRoots: string[] = [];
    for (const id of this.stack) {
      const root = SCENE_SPECS[id].domRoot;
      if (root && !visibleRoots.includes(root)) visibleRoots.push(root);
    }
    return {
      stack: [...this.stack],
      active: this.active,
      paused: this.paused,
      visibleRoots,
      rejections: this.rejections.slice(),
    };
  }

  /** 该转换是否合法（不执行）。 */
  canEnter(to: SceneId): boolean {
    const from = this.active;
    if (from === to) return true;
    const allowed = SCENE_TRANSITIONS[from];
    if (!allowed || !allowed.includes(to)) return false;
    if (this.stack.length >= this.maxDepth && !SCENE_SPECS[to].overlay) return false;
    return true;
  }

  /**
   * 进入场景。
   *
   * 语义：
   *   - 同场景重复进入是幂等的（返回 true，不压栈）
   *   - 覆盖层（overlay=true）压栈，弹回时下层状态自动恢复
   *   - 非覆盖层**重置整栈**为一层新屏 —— 进入新的一屏不该保留旧屏，
   *     也不该把战斗期间残留的覆盖层（升级/商店/暂停）带进结算界面。
   */
  enter(to: SceneId, reason: 'push' | 'pop' = 'push'): boolean {
    const from = this.active;
    if (from === to) return true;

    const allowed = SCENE_TRANSITIONS[from];
    if (!allowed || !allowed.includes(to)) {
      this.rejections.push({ from, to, reason: 'not-in-table' });
      return false;
    }

    const spec = SCENE_SPECS[to];
    if (spec.overlay) {
      if (this.stack.length >= this.maxDepth) {
        this.rejections.push({ from, to, reason: 'stack-full' });
        return false;
      }
      this.stack.push(to);
      this.emit(reason);
      return true;
    }

    // 非覆盖层：丢弃整栈（含残留覆盖层），进入新的一屏。
    this.stack = [to];
    this.emit(reason);
    return true;
  }

  /** 弹出栈顶覆盖层，返回是否真的弹出了。栈底不可弹出。 */
  back(): boolean {
    if (this.stack.length <= 1) {
      this.rejections.push({ from: this.active, to: this.active, reason: 'overlay-needs-base' });
      return false;
    }
    const top = this.stack[this.stack.length - 1];
    if (!SCENE_SPECS[top].overlay) {
      this.rejections.push({ from: top, to: top, reason: 'overlay-needs-base' });
      return false;
    }
    this.stack.pop();
    this.emit('pop');
    return true;
  }

  /** 强制重置到某场景（不校验转换表；用于开新局 / 回主菜单）。 */
  reset(to: SceneId = 'menu'): void {
    this.stack = [to];
    this.emit('reset');
  }

  /**
   * 与 legacy 的 `game.scene` 对齐。
   *
   * legacy 仍以单值为准，且大量代码读它。这里做**单向吸收**：
   * 当 legacy 的值与栈顶不一致时，以 legacy 为准重置栈。
   * 目的不是双向同步（会产生回环），而是保证 SceneStack 不会与事实脱节。
   */
  syncFromLegacy(legacyScene: string | undefined | null): boolean {
    if (!legacyScene) return false;
    if (!(legacyScene in SCENE_SPECS)) return false;
    const id = legacyScene as SceneId;
    if (this.active === id) return false;
    this.stack = [id];
    this.emit('sync');
    return true;
  }

  /** 清空拒绝记录（门禁在一段操作后断言"无拒绝"，再清空进入下一段）。 */
  clearRejections(): void {
    this.rejections = [];
  }

  /**
   * 把 SceneStack 的状态投影到 legacy 的旁路布尔上。
   *
   * 为什么不是直接删除这些布尔：`_isLevelingUp` / `_isWaveShopOpen` 被
   * main.js 的 5 处输入守卫和 skills.js 的 5 处流程控制读取，直接删会立刻
   * 破坏输入屏蔽。改成**由 SceneStack 单向写入**，它们就从"独立状态"变成
   * "视图"，不会再出现两个布尔同时为真、或与真实界面不一致的情况。
   */
  projectToLegacy(): void {
    const w = window as unknown as {
      _isLevelingUp?: boolean;
      _isWaveShopOpen?: boolean;
      sceneStack?: unknown;
    };
    w._isLevelingUp = this.active === 'levelUp';
    w._isWaveShopOpen = this.active === 'inGameShop';
  }

  private emit(reason: 'push' | 'pop' | 'reset' | 'sync'): void {
    this.projectToLegacy();
    if (!this.onApply) return;
    try {
      this.onApply(this.snapshot(), reason);
    } catch {
      /* 应用回调失败不得让场景栈进入不一致状态 */
    }
  }
}
