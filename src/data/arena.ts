/**
 * Arena —— 局内多场景交互（竞技场事件）。
 *
 * 现状：`enemies.js` 里已有一个 `EventManager`，四类事件（金币雨/经验增益/
 * 敌群暴走/首领提前）随机触发。问题不是"没有事件"，而是：
 *   - 事件池是硬编码数组，加一类事件要改 `enemies.js`
 *   - 触发间隔 `120-240s` 纯随机，节奏不可控（可能连出两个，也可能 10 分钟没有）
 *   - 无法在同一局里「换场景」——所有事件都在同一块画布上叠加
 *
 * 本模块把 Arena 做成纯函数内核，解决三件事：
 *   1. **节奏可控**：冷却 + 间隔都随时间收敛，且不会连续重复同一事件
 *   2. **权重可配**：每个事件带权重与"最早可用时间"，靠数据扩展
 *   3. **场景化**：每个 Arena 事件声明自己的视觉/规则包（背景色调、
 *      敌人生成倍率、掉落倍率、时间缩放），不再只是"叠加一个 buff"
 *
 * 纯函数、无副作用、可注入随机源 —— 因此可以确定性地测。
 */

/** Arena 场景 id。 */
export type ArenaId =
  | 'nebulaDrift'
  | 'asteroidBelt'
  | 'ionStorm'
  | 'gravityWell'
  | 'salvageField'
  | 'blackout'
  | 'solarFlare'
  | 'quantumRift'
  | 'mechSiege';

/** 一个 Arena 场景的完整声明。 */
export interface ArenaSpec {
  id: ArenaId;
  /** 显示名（含 emoji，直接进 toast）。 */
  label: string;
  /** 一句话说明。 */
  description: string;
  /** 主题色，供 UI 与屏幕色调使用。 */
  color: string;
  /** 背景色覆盖（null = 不覆盖）。 */
  backgroundTint: string | null;
  /** 敌人 HP 倍率。 */
  enemyHpMultiplier: number;
  /** 敌人生成速率倍率。 */
  spawnRateMultiplier: number;
  /** 敌人子弹速度倍率。 */
  enemyBulletSpeedMultiplier: number;
  /** 掉落倍率。 */
  dropMultiplier: number;
  /** 经验倍率。 */
  xpMultiplier: number;
  /** 时间缩放（1 = 正常）。 */
  timeScale: number;
  /** 玩家受到的伤害倍率。 */
  playerDamageMultiplier: number;
  /** 持续时长（毫秒）。 */
  durationMs: number;
  /** 权重（越大越常出现）。 */
  weight: number;
  /** 最早可出现的本局时间（毫秒），用于"渐进入池"。 */
  minElapsedMs: number;
}

/**
 * 六个 Arena 场景。
 *
 * 设计意图：每个都要让玩家**改变打法**，而不只是数值 ups/downs。
 *   - 星云漂流：慢、软、经验多 → 攒 build 的喘息窗
 *   - 碎石带：硬、密 → 逼玩家走位与清场效率
 *   - 离子风暴：子弹变快 → 逼玩家拉开距离
 *   - 引力井：时间变慢 + 敌人变肉 → 逼玩家打持久
 *   - 打捞场：掉落翻倍但敌人更多 → 风险/收益选择
 *   - 灯火管制：时间加速 + 伤害翻倍 → 高压纯技术段
 */
export const ARENA_SPECS: Record<ArenaId, ArenaSpec> = {
  nebulaDrift: {
    id: 'nebulaDrift',
    label: '🌌 星云漂流',
    description: '敌人变软、经验翻倍，但移动缓慢',
    color: '#8899ff',
    backgroundTint: 'rgba(60,70,160,0.22)',
    enemyHpMultiplier: 0.8,
    spawnRateMultiplier: 0.8,
    enemyBulletSpeedMultiplier: 0.85,
    dropMultiplier: 1.0,
    xpMultiplier: 2.0,
    timeScale: 1.0,
    playerDamageMultiplier: 0.85,
    durationMs: 25_000,
    weight: 3,
    minElapsedMs: 0,
  },
  asteroidBelt: {
    id: 'asteroidBelt',
    label: '☄️ 碎石带',
    description: '敌人更硬更密，但掉落提升',
    color: '#cc9966',
    backgroundTint: 'rgba(120,90,60,0.24)',
    enemyHpMultiplier: 1.35,
    spawnRateMultiplier: 1.4,
    enemyBulletSpeedMultiplier: 1.0,
    dropMultiplier: 1.6,
    xpMultiplier: 1.2,
    timeScale: 1.0,
    playerDamageMultiplier: 1.0,
    durationMs: 22_000,
    weight: 4,
    minElapsedMs: 60_000,
  },
  ionStorm: {
    id: 'ionStorm',
    label: '⚡ 离子风暴',
    description: '敌方弹速大幅提升，但经验翻倍',
    color: '#66ddff',
    backgroundTint: 'rgba(40,120,160,0.22)',
    enemyHpMultiplier: 1.0,
    spawnRateMultiplier: 1.1,
    enemyBulletSpeedMultiplier: 1.55,
    dropMultiplier: 1.0,
    xpMultiplier: 2.0,
    timeScale: 1.0,
    playerDamageMultiplier: 1.1,
    durationMs: 20_000,
    weight: 3,
    minElapsedMs: 120_000,
  },
  gravityWell: {
    id: 'gravityWell',
    label: '🕳️ 引力井',
    description: '时间变慢、敌人变肉，容错更低',
    color: '#aa66ff',
    backgroundTint: 'rgba(70,40,120,0.26)',
    enemyHpMultiplier: 1.45,
    spawnRateMultiplier: 0.9,
    enemyBulletSpeedMultiplier: 0.9,
    dropMultiplier: 1.2,
    xpMultiplier: 1.4,
    timeScale: 0.78,
    playerDamageMultiplier: 0.9,
    durationMs: 24_000,
    weight: 3,
    minElapsedMs: 180_000,
  },
  salvageField: {
    id: 'salvageField',
    label: '💎 打捞场',
    description: '掉落翻倍，但敌人成群涌来',
    color: '#44ffcc',
    backgroundTint: 'rgba(30,120,110,0.22)',
    enemyHpMultiplier: 1.0,
    spawnRateMultiplier: 1.8,
    enemyBulletSpeedMultiplier: 1.0,
    dropMultiplier: 2.2,
    xpMultiplier: 1.0,
    timeScale: 1.0,
    playerDamageMultiplier: 1.0,
    durationMs: 20_000,
    weight: 3,
    minElapsedMs: 240_000,
  },
  blackout: {
    id: 'blackout',
    label: '🌑 灯火管制',
    description: '时间加速、伤害翻倍，纯技术段',
    color: '#ff4466',
    backgroundTint: 'rgba(20,10,20,0.5)',
    enemyHpMultiplier: 1.2,
    spawnRateMultiplier: 1.2,
    enemyBulletSpeedMultiplier: 1.25,
    dropMultiplier: 1.4,
    xpMultiplier: 1.6,
    timeScale: 1.22,
    playerDamageMultiplier: 2.0,
    durationMs: 18_000,
    weight: 2,
    minElapsedMs: 300_000,
  },
  solarFlare: {
    id: 'solarFlare',
    label: '☀️ 太阳耀斑',
    description: '高能辐射加快节奏，敌人变脆但攻势更猛，掉落大增',
    color: '#ffaa33',
    backgroundTint: 'rgba(180,80,20,0.24)',
    enemyHpMultiplier: 0.85,
    spawnRateMultiplier: 1.35,
    enemyBulletSpeedMultiplier: 1.2,
    dropMultiplier: 1.8,
    xpMultiplier: 1.5,
    timeScale: 1.12,
    playerDamageMultiplier: 1.35,
    durationMs: 20_000,
    weight: 3,
    minElapsedMs: 90_000,
  },
  quantumRift: {
    id: 'quantumRift',
    label: '🌀 量子裂隙',
    description: '敌弹减速便于擦弹充能，敌潮加密且经验暴涨',
    color: '#33ffee',
    backgroundTint: 'rgba(20,110,140,0.24)',
    enemyHpMultiplier: 1.1,
    spawnRateMultiplier: 1.5,
    enemyBulletSpeedMultiplier: 0.72,
    dropMultiplier: 1.3,
    xpMultiplier: 2.2,
    timeScale: 0.92,
    playerDamageMultiplier: 1.0,
    durationMs: 22_000,
    weight: 3,
    minElapsedMs: 150_000,
  },
  mechSiege: {
    id: 'mechSiege',
    label: '🤖 机甲围城',
    description: '重装机兵集群压境，生命厚重但金币收益极高',
    color: '#ff6644',
    backgroundTint: 'rgba(120,35,35,0.25)',
    enemyHpMultiplier: 1.55,
    spawnRateMultiplier: 1.25,
    enemyBulletSpeedMultiplier: 1.1,
    dropMultiplier: 2.4,
    xpMultiplier: 1.7,
    timeScale: 1.0,
    playerDamageMultiplier: 1.15,
    durationMs: 24_000,
    weight: 3,
    minElapsedMs: 210_000,
  },
};

/** 节奏参数。 */
export interface ArenaTuning {
  /** 首次触发最早时间（毫秒）。 */
  firstDelayMs: number;
  /** 事件之间的基础冷却（毫秒）。 */
  baseCooldownMs: number;
  /** 冷却随时间收敛到什么值（越到后期越密）。 */
  minCooldownMs: number;
  /** 冷却收敛速度（每秒缩短多少毫秒）。 */
  cooldownDecayPerSec: number;
  /** 同一事件的最小重复间隔（毫秒）。 */
  sameEventGapMs: number;
}

export const DEFAULT_ARENA_TUNING: ArenaTuning = {
  firstDelayMs: 90_000,
  baseCooldownMs: 150_000,
  minCooldownMs: 65_000,
  cooldownDecayPerSec: 60,
  sameEventGapMs: 240_000,
};

/** 一次 Arena 的运行时状态。 */
export interface ArenaState {
  /** 当前激活的 Arena（null = 无）。 */
  active: ArenaId | null;
  /** 当前 Arena 剩余时间（毫秒）。 */
  remainingMs: number;
  /** 距离下一次可触发还有多久（毫秒）。 */
  cooldownMs: number;
  /** 最近一次触发的事件（用于避免连续重复）。 */
  lastEvent: ArenaId | null;
  /** 每个事件上次触发的本局时间（毫秒）。 */
  lastFiredAt: Partial<Record<ArenaId, number>>;
}

export function createArenaState(t: ArenaTuning = DEFAULT_ARENA_TUNING): ArenaState {
  return {
    active: null,
    remainingMs: 0,
    cooldownMs: t.firstDelayMs,
    lastEvent: null,
    lastFiredAt: {},
  };
}

/** 可用的 Arena 列表（按本局时间解锁 + 排除冷却中的）。 */
export function availableArenas(
  state: ArenaState,
  elapsedMs: number,
  t: ArenaTuning = DEFAULT_ARENA_TUNING,
): ArenaSpec[] {
  const out: ArenaSpec[] = [];
  for (const spec of Object.values(ARENA_SPECS)) {
    if (elapsedMs < spec.minElapsedMs) continue;
    // 避免连续重复
    if (state.lastEvent === spec.id) continue;
    const last = state.lastFiredAt[spec.id];
    if (last !== undefined && elapsedMs - last < t.sameEventGapMs) continue;
    out.push(spec);
  }
  return out;
}

/**
 * 按权重选一个 Arena。
 *
 * @param state 当前状态
 * @param elapsedMs 本局已进行时间
 * @param rand 随机源（默认 Math.random，测试可注入固定序列）
 */
export function pickArena(
  state: ArenaState,
  elapsedMs: number,
  rand: () => number = Math.random,
  t: ArenaTuning = DEFAULT_ARENA_TUNING,
): ArenaSpec | null {
  const pool = availableArenas(state, elapsedMs, t);
  if (pool.length === 0) return null;
  let total = 0;
  for (const s of pool) total += s.weight;
  if (total <= 0) return pool[0];
  let roll = rand() * total;
  for (const s of pool) {
    roll -= s.weight;
    if (roll <= 0) return s;
  }
  return pool[pool.length - 1];
}

/** 推进结果。 */
export interface ArenaStep {
  state: ArenaState;
  /** 本帧是否有新 Arena 开始（需要 UI/音效）。 */
  started: ArenaSpec | null;
  /** 本帧是否有 Arena 结束。 */
  ended: ArenaId | null;
}

/**
 * 推进 Arena 状态。
 *
 * 语义：
 *   - 有激活事件时倒计时，归零则结束并进入冷却
 *   - 无激活事件时冷却递减，归零则尝试触发
 *   - 冷却随本局时间线性收敛（越后期事件越密），但不低于 minCooldownMs
 *   - 池为空时不消耗冷却（保持 ready，等解锁）
 */
export function tickArena(
  prev: ArenaState,
  dtMs: number,
  elapsedMs: number,
  rand: () => number = Math.random,
  t: ArenaTuning = DEFAULT_ARENA_TUNING,
): ArenaStep {
  const dt = Math.max(0, Math.min(Number(dtMs) || 0, 1000));
  const elapsed = Math.max(0, Number(elapsedMs) || 0);
  const state: ArenaState = {
    active: prev?.active ?? null,
    remainingMs: Math.max(0, prev?.remainingMs ?? 0),
    cooldownMs: Math.max(0, prev?.cooldownMs ?? 0),
    lastEvent: prev?.lastEvent ?? null,
    lastFiredAt: { ...(prev?.lastFiredAt ?? {}) },
  };

  // 1. 有激活事件：倒计时
  if (state.active) {
    state.remainingMs -= dt;
    if (state.remainingMs > 0) return { state, started: null, ended: null };
    const ended = state.active;
    state.active = null;
    state.remainingMs = 0;
    state.cooldownMs = Math.max(t.minCooldownMs, t.baseCooldownMs - elapsed / 1000 * t.cooldownDecayPerSec);
    return { state, started: null, ended };
  }

  // 2. 无激活事件：冷却递减
  //
  // 这里的时序细节容易写错：若先把 dt 整个扣掉再判断，那么当 dt 跨越
  // 冷却零点时，触发时刻会**早于**冷却真正到期（实测 89900ms 就触发了
  // 90000ms 的首次延迟）。正确做法是先看本帧结束时是否到期，到期后只把
  // 冷却推到 0，并把余量留给下一次冷却，而不是提前触发。
  const nextCooldown = state.cooldownMs - dt;
  if (nextCooldown > 0) {
    state.cooldownMs = nextCooldown;
    return { state, started: null, ended: null };
  }
  state.cooldownMs = 0;

  // 3. 冷却到期：尝试触发
  const spec = pickArena(state, elapsed, rand, t);
  if (!spec) {
    // 池为空：保持 ready，不消耗
    state.cooldownMs = 0;
    return { state, started: null, ended: null };
  }
  state.active = spec.id;
  state.remainingMs = spec.durationMs;
  state.lastEvent = spec.id;
  state.lastFiredAt[spec.id] = elapsed;
  return { state, started: spec, ended: null };
}

/**
 * 汇总当前 Arena 的生效参数（无激活时返回单位值）。
 * 调用方乘进自己的数值，不需要知道具体是哪个 Arena。
 */
export interface ArenaEffects {
  enemyHpMultiplier: number;
  spawnRateMultiplier: number;
  enemyBulletSpeedMultiplier: number;
  dropMultiplier: number;
  xpMultiplier: number;
  timeScale: number;
  playerDamageMultiplier: number;
  backgroundTint: string | null;
}

const NEUTRAL: ArenaEffects = {
  enemyHpMultiplier: 1,
  spawnRateMultiplier: 1,
  enemyBulletSpeedMultiplier: 1,
  dropMultiplier: 1,
  xpMultiplier: 1,
  timeScale: 1,
  playerDamageMultiplier: 1,
  backgroundTint: null,
};

export function arenaEffects(state: ArenaState): ArenaEffects {
  if (!state?.active) return { ...NEUTRAL };
  const spec = ARENA_SPECS[state.active];
  if (!spec) return { ...NEUTRAL };
  return {
    enemyHpMultiplier: spec.enemyHpMultiplier,
    spawnRateMultiplier: spec.spawnRateMultiplier,
    enemyBulletSpeedMultiplier: spec.enemyBulletSpeedMultiplier,
    dropMultiplier: spec.dropMultiplier,
    xpMultiplier: spec.xpMultiplier,
    timeScale: spec.timeScale,
    playerDamageMultiplier: spec.playerDamageMultiplier,
    backgroundTint: spec.backgroundTint,
  };
}
