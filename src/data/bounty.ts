/**
 * v3.3 战术悬赏目标系统（纯函数核心 + 轻量状态控制器）：
 * 每隔一定时间在场上活跃敌机中锁定一名高价值悬赏目标（脉冲金色准星标识）；
 * 在限定时间内击杀悬赏目标将获得爆发金币、经验、+35% 过载充能及全屏击杀反馈。
 */

export interface BountyTuning {
  spawnIntervalMs: number;
  durationMs: number;
  goldBonus: number;
  xpBonus: number;
  overdriveEnergyBonus: number;
}

export const DEFAULT_BOUNTY_TUNING: BountyTuning = {
  spawnIntervalMs: 22000,
  durationMs: 15000,
  goldBonus: 85,
  xpBonus: 45,
  overdriveEnergyBonus: 35,
};

export interface BountyState {
  target: any | null;
  remainingMs: number;
  cooldownMs: number;
  completedCount: number;
}

export interface BountyClaimResult {
  claimed: boolean;
  goldBonus: number;
  xpBonus: number;
  overdriveEnergyBonus: number;
  completedCount: number;
}

export function createBountyController(tuning: Partial<BountyTuning> = {}) {
  const cfg: BountyTuning = { ...DEFAULT_BOUNTY_TUNING, ...tuning };
  const state: BountyState = {
    target: null,
    remainingMs: 0,
    cooldownMs: 8000, // 首局开局 8 秒触发首个悬赏，快速建立目标感
    completedCount: 0,
  };

  function clearTarget() {
    if (state.target) {
      state.target._isBountyTarget = false;
      state.target = null;
    }
    state.remainingMs = 0;
  }

  function reset() {
    clearTarget();
    state.cooldownMs = 8000;
    state.completedCount = 0;
  }

  function tick(dtMs: number, enemies: any[] | null | undefined): any | null {
    if (dtMs <= 0) return null;

    if (state.target) {
      if (!state.target.active || state.target.hp <= 0) {
        clearTarget();
        state.cooldownMs = cfg.spawnIntervalMs;
        return null;
      }
      state.remainingMs -= dtMs;
      if (state.remainingMs <= 0) {
        clearTarget();
        state.cooldownMs = cfg.spawnIntervalMs;
      }
      return null;
    }

    state.cooldownMs -= dtMs;
    if (state.cooldownMs > 0) return null;

    if (!enemies || enemies.length === 0) return null;

    // 挑选血量较高且在屏幕内活跃的非 Boss 敌机（若只有 Boss 则选 Boss）
    let best: any = null;
    let bestScore = -1;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (!e || !e.active || e.hp <= 0) continue;
      if (e.y < 20 || e.y > 540) continue;
      const weight = (e.maxHp || 50) * (e.isBoss ? 0.4 : 1.0);
      if (weight > bestScore) {
        bestScore = weight;
        best = e;
      }
    }

    if (!best) return null;

    best._isBountyTarget = true;
    state.target = best;
    state.remainingMs = cfg.durationMs;
    return best;
  }

  function onEnemyKilled(enemy: any): BountyClaimResult {
    if (!enemy || enemy !== state.target) {
      return {
        claimed: false,
        goldBonus: 0,
        xpBonus: 0,
        overdriveEnergyBonus: 0,
        completedCount: state.completedCount,
      };
    }
    clearTarget();
    state.completedCount += 1;
    state.cooldownMs = cfg.spawnIntervalMs;
    return {
      claimed: true,
      goldBonus: cfg.goldBonus,
      xpBonus: cfg.xpBonus,
      overdriveEnergyBonus: cfg.overdriveEnergyBonus,
      completedCount: state.completedCount,
    };
  }

  function getState(): Readonly<BountyState> {
    return state;
  }

  return {
    tuning: cfg,
    reset,
    tick,
    onEnemyKilled,
    getState,
  };
}
