/**
 * 引擎启动补丁：武器限流、可见性时间戳、自动画质
 */
import { applyBalancePatch } from './balance';
import { applyContentExtension } from './content-ext';
import { registerI18n } from './i18n';
import { applyMassContentExtension } from './mass-content-ext';
import { applyV32Expansion } from './v32-expansion';
import { applyV33Expansion } from './v33-expansion';
import { installV34Expansion } from './v34-expansion';
import { installV35Expansion } from './v35-expansion';
import { applyPerfExtension } from './perf-ext';
import { createBountyController } from '../data/bounty';
import { computeSynergies, previewItemSynergies, SYNERGY_DEFS } from '../data/synergy';
import { createCombatRecordTracker, evaluateCombatRank } from '../data/combat-record';
import { ENDLESS_MUTATORS, resolveEndlessMutator, resolveProtocolForWave, TACTICAL_PROTOCOLS } from '../data/anomalies';
import { applyFreeze, applyShock, applyBlind, applyArmorShred, computeEffectiveDamageWithStatus } from '../data/status-engine';
import {
  applyBossHitCap,
  applyDamageSoftCap,
  computeEnemyEvolution,
  computeEnemyWaveArmor,
  DAMAGE_TIERS,
  getMultiBossCount,
  sanitizeCombatNumber,
} from '../data/combat-scaling';
import { computeDifficulty, tuningFromBalance } from '../data/difficulty';
import { computePower } from '../data/power-score';
import { SceneStack } from '../data/scene-stack';
import {
  applyDashBulletClear,
  applyGraze,
  applyOverdriveKill,
  createGrazeOverdriveState,
  DEFAULT_GRAZE_OVERDRIVE_TUNING,
  grazeOverdriveEffects,
  tickGrazeOverdrive,
  tryActivateOverdrive,
  tryPhaseDash,
  type GrazeOverdriveEffects,
  type GrazeOverdriveState,
} from '../data/graze-overdrive';
import {
  arenaEffects,
  createArenaState,
  tickArena,
  type ArenaSpec,
  type ArenaState,
} from '../data/arena';
import {
  applyKill,
  createFrenzyState,
  frenzyTuningFromBalance,
  tickFrenzy,
  type FrenzyState,
  type FrenzyTuning,
} from '../data/frenzy';

interface GameLike {
  lastTime: number;
  effectsQuality: string;
  lowPerfMode: boolean;
  playerBullets: unknown[];
}

interface WeaponManagerLike {
  _fireWeapon?: (slot: number, x: number, y: number, stats: unknown) => void;
  _firesThisFrame?: number;
}

export function bootstrapEngine(): void {
  registerI18n();
  applyBalancePatch();
  applyContentExtension();
  applyMassContentExtension();
  applyV32Expansion();
  applyV33Expansion();
  installV34Expansion();
  installV35Expansion();
  applyPerfExtension();
  patchVisibilityReset();
  patchWeaponMissileCap();
  patchAutoQuality();
  installDifficultyCurve();
  installPowerScore();
  installFrenzyCurve();
  installSceneStack();
  installArena();
  installGrazeOverdrive();
  installBounty();
  installCombatScaling();
  installSynergyAndRecords();
}

function installSynergyAndRecords(): void {
  const w = window as StgWindow & {
    SynergySystem?: Record<string, unknown>;
    CombatRecord?: ReturnType<typeof createCombatRecordTracker>;
    evaluateCombatRank?: typeof evaluateCombatRank;
    TacticalAnomalies?: Record<string, unknown>;
    StatusEngine?: Record<string, unknown>;
  };
  if (!w.SynergySystem) {
    w.SynergySystem = { computeSynergies, previewItemSynergies, SYNERGY_DEFS };
  }
  if (!w.CombatRecord) {
    w.CombatRecord = createCombatRecordTracker();
  }
  w.evaluateCombatRank = evaluateCombatRank;
  if (!w.TacticalAnomalies) {
    w.TacticalAnomalies = { TACTICAL_PROTOCOLS, resolveProtocolForWave, ENDLESS_MUTATORS, resolveEndlessMutator };
  }
  if (!w.StatusEngine) {
    w.StatusEngine = { applyFreeze, applyShock, applyBlind, applyArmorShred, computeEffectiveDamageWithStatus };
  }
}

function installCombatScaling(): void {
  const w = window as StgWindow & { CombatScaling?: Record<string, unknown> };
  if (w.CombatScaling) return;
  w.CombatScaling = {
    DAMAGE_TIERS,
    applyDamageSoftCap,
    applyBossHitCap,
    computeEnemyWaveArmor,
    computeEnemyEvolution,
    getMultiBossCount,
    sanitizeCombatNumber,
  };
}

function installBounty(): void {
  const w = window as StgWindow & { bountyController?: ReturnType<typeof createBountyController> };
  if (w.bountyController) return;
  w.bountyController = createBountyController();
}

/**
 * 把擦弹与过载冲刺系统挂到 window，供 legacy main.js 与 player.ts 调用。
 */
function installGrazeOverdrive(): void {
  const w = window as StgWindow & {
    grazeOverdrive?: {
      onGraze: (opts?: { chargeMult?: number }) => { energyGain: number; readyNow: boolean; state: GrazeOverdriveState };
      onKill: (kind?: 'normal' | 'elite' | 'boss', opts?: { chargeMult?: number }) => { readyNow: boolean };
      onDashClear: (count: number, opts?: { chargeMult?: number }) => { readyNow: boolean };
      addEnergy: (amount: number) => { readyNow: boolean };
      tryDash: (opts?: { cooldownMult?: number }) => boolean;
      tryOverdrive: (opts?: { durationMult?: number; force?: boolean }) => boolean;
      tick: (dtMs: number) => { endedOverdrive: boolean; dashReadyNow: boolean };
      getState: () => GrazeOverdriveState;
      effects: () => GrazeOverdriveEffects;
      tuning: typeof DEFAULT_GRAZE_OVERDRIVE_TUNING;
      reset: () => void;
    };
  };
  if (w.grazeOverdrive) return;

  let state = createGrazeOverdriveState();
  w.grazeOverdrive = {
    onGraze(opts) {
      const res = applyGraze(state, opts);
      state = res.state;
      return { energyGain: res.energyGain, readyNow: res.readyNow, state };
    },
    onKill(kind = 'normal', opts) {
      const res = applyOverdriveKill(state, kind, opts);
      state = res.state;
      return { readyNow: res.readyNow };
    },
    onDashClear(count, opts) {
      const res = applyDashBulletClear(state, count, opts);
      state = res.state;
      return { readyNow: res.readyNow };
    },
    addEnergy(amount) {
      const add = Math.max(0, Number(amount) || 0);
      if (add <= 0 || state.overdriveActiveMs > 0) return { readyNow: false };
      const wasReady = state.meter >= DEFAULT_GRAZE_OVERDRIVE_TUNING.maxMeter;
      const meter = Math.min(DEFAULT_GRAZE_OVERDRIVE_TUNING.maxMeter, state.meter + add);
      state = { ...state, meter };
      return { readyNow: !wasReady && meter >= DEFAULT_GRAZE_OVERDRIVE_TUNING.maxMeter };
    },
    tryDash(opts) {
      const res = tryPhaseDash(state, opts);
      state = res.state;
      return res.dashed;
    },
    tryOverdrive(opts) {
      const res = tryActivateOverdrive(state, opts);
      state = res.state;
      return res.activated;
    },
    tick(dtMs) {
      const res = tickGrazeOverdrive(state, dtMs);
      state = res.state;
      return { endedOverdrive: res.endedOverdrive, dashReadyNow: res.dashReadyNow };
    },
    getState() { return state; },
    effects() { return grazeOverdriveEffects(state); },
    tuning: DEFAULT_GRAZE_OVERDRIVE_TUNING,
    reset() { state = createGrazeOverdriveState(); },
  };
}

/**
 * 把 Arena（局内多场景交互）挂到 window。
 *
 * 与既有 `EventManager`（enemies.js）的关系：那个是四类硬编码事件的随机池，
 * 节奏不可控也无法换场景。Arena 是它的纯函数内核替代 —— 这里有节奏收敛、
 * 权重、解锁时间、场景化参数包；EventManager 保留不动（其它代码仍读它）。
 */
function installArena(): void {
  const w = window as StgWindow & {
    arena?: {
      tick: (dtMs: number, elapsedMs: number) => { started: ArenaSpec | null; ended: string | null };
      getState: () => ArenaState;
      effects: () => ReturnType<typeof arenaEffects>;
      reset: () => void;
    };
  };
  if (w.arena) return;

  let state = createArenaState();
  w.arena = {
    tick(dtMs: number, elapsedMs: number) {
      const step = tickArena(state, dtMs, elapsedMs);
      state = step.state;
      return { started: step.started, ended: step.ended };
    },
    getState() { return state; },
    effects() { return arenaEffects(state); },
    reset() { state = createArenaState(); },
  };
}

/**
 * 把 SceneStack 挂到 window，并把 legacy 的 `_isLevelingUp` / `_isWaveShopOpen`
 * 从"独立状态"降级为它的投影。
 *
 * 不替换 legacy 的 `game.setScene()`：它被 200+ 处调用，一次性替换风险远大于收益。
 * 这里做的是"建立权威 + 单向投影"——不再出现两个布尔同时为真或与真实界面不符。
 */
function installSceneStack(): void {
  const w = window as StgWindow & { sceneStack?: SceneStack };
  if (w.sceneStack) return;
  w.sceneStack = new SceneStack({
    initial: 'menu',
    onApply: (snap) => {
      // 让 legacy 的 game.scene 跟上栈顶（legacy 只读单值，语义等价）
      const g = (w as { game?: { scene?: string; isPaused?: boolean } }).game;
      if (g && typeof g.scene === 'string' && g.scene !== snap.active) {
        // 只在目标值存在时才写，避免把非法场景名塞进 legacy
        const known = ['menu', 'characterSelect', 'gameplay', 'levelUp', 'gameOver', 'leaderboard'];
        if (known.includes(snap.active)) g.scene = snap.active;
      }
    },
  });
}

/**
 * 把「杀潮」挂到 window 供 legacy 调用。
 *
 * legacy 模块不参与 TS 依赖图，直接 import 会形成反向依赖；这里做单向注入。
 *
 * 暴露的接口刻意做得极窄：
 *   onKill(kind)    击杀时调用，返回 {tier, tierUp}
 *   tick(dtMs)      每帧推进；内部自己记 sinceLastKill
 *   getState()      只读快照（门禁与 HUD 用）
 *   fireRateMul()   当前射速倍率，供武器层乘算
 *   blast()         当前击杀爆裂参数（半径 0 表示无爆裂）
 */
function installFrenzyCurve(): void {
  const w = window as StgWindow & {
    frenzy?: {
      onKill: (kind?: 'normal' | 'elite' | 'boss') => { tier: string; tierUp: boolean };
      tick: (dtMs: number) => void;
      getState: () => FrenzyState;
      fireRateMul: () => number;
      blast: () => { radius: number; damageRatio: number };
      reset: () => void;
    };
  };
  if (w.frenzy) return;

  const balance = (w.GAME_CONFIG as { BALANCE?: Record<string, unknown> } | undefined)?.BALANCE;
  const tuning: FrenzyTuning = frenzyTuningFromBalance(balance);
  let state = createFrenzyState(tuning);
  let sinceLastKill = Number.POSITIVE_INFINITY;

  w.frenzy = {
    onKill(kind = 'normal') {
      const res = applyKill(state, { kind }, tuning);
      state = res.state;
      sinceLastKill = 0;
      return { tier: state.tier, tierUp: res.tierUp };
    },
    tick(dtMs: number) {
      sinceLastKill = Math.min(sinceLastKill + dtMs, Number.MAX_SAFE_INTEGER);
      state = tickFrenzy(state, dtMs, sinceLastKill, tuning);
    },
    getState() { return state; },
    fireRateMul() { return state.fireRateMultiplier; },
    blast() { return { radius: state.killBlastRadius, damageRatio: state.killBlastDamageRatio }; },
    reset() { state = createFrenzyState(tuning); sinceLastKill = Number.POSITIVE_INFINITY; },
  };
}

/**
 * 把难度曲线纯函数挂到 window，供 legacy main.js 每帧调用。
 *
 * 为什么走 window 而不是直接 import：legacy 模块是 IIFE 风格、不参与 TS
 * 依赖图，直接 import 会形成 TS↔legacy 反向依赖。这里做单向注入，
 * 并用 tuningFromBalance 把 BALANCE 的旋钮带进去，曲线参数仍只有一处。
 */
function installDifficultyCurve(): void {
  const w = window as StgWindow & { computeDifficulty?: typeof computeDifficulty };
  if (w.computeDifficulty) return;
  const tuning = tuningFromBalance(
    (w.GAME_CONFIG as { BALANCE?: Record<string, unknown> } | undefined)?.BALANCE,
  );
  w.computeDifficulty = (input) => computeDifficulty(input, tuning);
}

/**
 * 注入战力计算纯函数。
 *
 * main.js 每帧把"已装备武器等级 + 已学技能层数"喂进来，得到一个标量，
 * 再作为 computeDifficulty 的 power 输入 —— 难度因此跟着 build 走，
 * 而不是只跟着时间走（见 src/data/power-score.ts 的说明）。
 *
 * 同样走 window 单向注入：legacy 不参与 TS 依赖图。
 */
function installPowerScore(): void {
  const w = window as StgWindow & { computePower?: typeof computePower };
  if (w.computePower) return;
  w.computePower = computePower;
}

function patchVisibilityReset(): void {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    const g = (window as StgWindow).game;
    if (g) g.lastTime = performance.now();
  });
}

function patchWeaponMissileCap(): void {
  const tryPatch = (): void => {
    const wm = (window as StgWindow).weaponManager as WeaponManagerLike | undefined;
    const cfg = (window as StgWindow).GAME_CONFIG;
    if (!wm || !wm._fireWeapon || wm._firesThisFrame !== undefined) return;

    const cap = (cfg?.BALANCE?.MISSILE_FIRES_PER_FRAME as number) || 4;
    const orig = wm._fireWeapon.bind(wm);
    wm._firesThisFrame = 0;

    const gameLoop = (window as StgWindow).game;
    if (gameLoop) {
      const origUpdate = (gameLoop as { _update?: (dt: number) => void })._update;
      if (origUpdate && !(gameLoop as { _missileCapPatched?: boolean })._missileCapPatched) {
        (gameLoop as { _missileCapPatched?: boolean })._missileCapPatched = true;
        (gameLoop as { _update: (dt: number) => void })._update = function (dt: number) {
          wm._firesThisFrame = 0;
          return origUpdate.call(this, dt);
        };
      }
    }

    wm._fireWeapon = function (slot, x, y, stats) {
      if ((wm._firesThisFrame ?? 0) >= cap) return;
      wm._firesThisFrame = (wm._firesThisFrame ?? 0) + 1;
      return orig(slot, x, y, stats);
    };
  };

  let attempts = 0;
  const id = window.setInterval(() => {
    tryPatch();
    attempts++;
    if (attempts > 80) window.clearInterval(id);
  }, 100);
}

function patchAutoQuality(): void {
  const g = (window as StgWindow).game;
  if (!g || !(window as StgWindow).eventBus) return;
  (window as StgWindow).eventBus!.on('lowPerfMode', (payload: { enabled?: boolean }) => {
    if (payload?.enabled && g.effectsQuality !== 'low') {
      g.effectsQuality = 'low';
      try {
        localStorage.setItem('stg_effects_quality', 'low');
      } catch {
        /* ignore */
      }
    }
  });
}

interface StgWindow extends Window {
  game?: GameLike & { _update?: (dt: number) => void; _missileCapPatched?: boolean };
  GAME_CONFIG?: { BALANCE?: Record<string, unknown> };
  weaponManager?: WeaponManagerLike;
  eventBus?: { on: (ev: string, fn: (p: { enabled?: boolean }) => void) => void };
}

declare const window: StgWindow;
