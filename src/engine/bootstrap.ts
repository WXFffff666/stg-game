/**
 * 引擎启动补丁：武器限流、可见性时间戳、自动画质
 */
import { applyBalancePatch } from './balance';
import { applyContentExtension } from './content-ext';
import { registerI18n } from './i18n';
import { applyMassContentExtension } from './mass-content-ext';
import { applyPerfExtension } from './perf-ext';
import { computeDifficulty, tuningFromBalance } from '../data/difficulty';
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
  applyPerfExtension();
  patchVisibilityReset();
  patchWeaponMissileCap();
  patchAutoQuality();
  installDifficultyCurve();
  installFrenzyCurve();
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
