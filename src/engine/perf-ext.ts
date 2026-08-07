/**
 * 性能补丁：飘字预算、子弹回收、移动端检测
 */
export function applyPerfExtension(): void {
  patchDamageNumberBudget();
  patchMobileDetect();
  patchBulletRecycle();
}

function patchMobileDetect(): void {
  const tryPatch = (): void => {
    const g = (window as StgWindow).game;
    if (!g) return;
    if (g._mobileDetectDone) return;
    // T38: deviceProfile(engine 接入)已接管移动端检测 —— 档位判定/质量档/
    // DPR 上限全部以它为准, 此处不再硬编码 isMobile/effectsQuality, 避免冲突
    if ((window as StgWindow).deviceProfile) {
      g._mobileDetectDone = true;
      return;
    }
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    const narrow = window.innerWidth < 1024;
    if (coarse || narrow) g.isMobile = true;
    g._mobileDetectDone = true;
    if (g.isMobile) {
      g.effectsQuality = 'low';
      try { localStorage.setItem('stg_effects_quality', 'low'); } catch (_e) { /* ignore */ }
    }
  };
  let n = 0;
  const id = window.setInterval(() => {
    tryPatch();
    if (++n > 40) window.clearInterval(id);
  }, 100);
}

function patchDamageNumberBudget(): void {
  const tryPatch = (): void => {
    const ps = (window as StgWindow).ParticleSystem;
    if (!ps || ps._dmgBudgetPatched) return;
    const orig = ps.damageNumber.bind(ps);
    ps.damageNumber = function (
      x: number,
      y: number,
      value: number | string,
      color?: string,
      isCrit?: boolean,
      isReact?: boolean,
    ) {
      const g = (window as StgWindow).game;
      const cfg = (window as StgWindow).GAME_CONFIG?.BALANCE;
      const maxOnScreen = g?.isMobile
        ? (cfg?.MAX_DAMAGE_NUMBERS_MOBILE as number) || 28
        : (cfg?.MAX_DAMAGE_NUMBERS as number) || 45;
      const active = ps._countActiveDamageNumbers?.() ?? 0;
      if (active >= maxOnScreen) return;

      const cellKey = `${Math.floor(x / 48)},${Math.floor(y / 48)}`;
      const now = performance.now();
      const minGap = (cfg?.DAMAGE_NUMBER_CELL_MS as number) || 70;
      ps._dmgCellTimes = ps._dmgCellTimes || {};
      if (ps._dmgCellTimes[cellKey] && now - ps._dmgCellTimes[cellKey] < minGap) return;
      ps._dmgCellTimes[cellKey] = now;

      if (typeof value === 'number' && value < 2 && !isCrit && !isReact) return;

      orig(x, y, value, color, isCrit, isReact);
    };
    ps._dmgBudgetPatched = true;
  };
  let n = 0;
  const id = window.setInterval(() => {
    tryPatch();
    if (++n > 80) window.clearInterval(id);
  }, 100);

  // 每 30s 清理超过 5s 未更新的 cell key，防止 _dmgCellTimes 键数无界增长
  window.setInterval(() => {
    const ps = (window as StgWindow).ParticleSystem;
    const times = ps?._dmgCellTimes;
    if (!times) return;
    const cutoff = performance.now() - 5000;
    for (const key of Object.keys(times)) {
      if (times[key] < cutoff) delete times[key];
    }
  }, 30_000);
}

function patchBulletRecycle(): void {
  const tryPatch = (): void => {
    const g = (window as StgWindow).game as GameLike | undefined;
    if (!g || !g.addEntity || g._bulletRecyclePatched) return;
    const orig = g.addEntity.bind(g);
    g.addEntity = function (entity: { category?: string; active?: boolean }) {
      if (entity.category === 'playerBullet') {
        // 玩家子弹上限: 只回收玩家侧,不挤占敌方弹幕上限(敌方保底可见)
        const lim = g.ENTITY_LIMITS?.playerBullets ?? 200;
        while (g.playerBullets.length >= lim && g.playerBullets.length > 0) {
          const old = g.playerBullets[0];
          if (!old) break;
          // 驱逐旧子弹: 优先调用 _deactivate() 完整归还对象池
          // (bullets.js 内部已执行 removeEntity + returnToPool, 无需手动移除)
          if (typeof old._deactivate === 'function') {
            old._deactivate();
          } else {
            old.active = false;
            g.removeEntity(old);
          }
        }
      }
      orig(entity);
    };
    g._bulletRecyclePatched = true;
  };
  let n = 0;
  const id = window.setInterval(() => {
    tryPatch();
    if (++n > 80) window.clearInterval(id);
  }, 100);
}

interface GameLike {
  addEntity: (entity: { category?: string; active?: boolean }) => void;
  removeEntity: (entity: { active?: boolean }) => void;
  playerBullets: Array<{ active?: boolean; _deactivate?: () => void }>;
  ENTITY_LIMITS?: { playerBullets?: number; enemyBullets?: number };
  _bulletRecyclePatched?: boolean;
}

interface StgWindow extends Window {
  game?: { isMobile?: boolean; _mobileDetectDone?: boolean; effectsQuality?: string };
  deviceProfile?: { tier?: string };
  GAME_CONFIG?: { BALANCE?: Record<string, unknown> };
  ParticleSystem?: {
    damageNumber: (x: number, y: number, value: number | string, color?: string, isCrit?: boolean, isReact?: boolean) => void;
    _dmgBudgetPatched?: boolean;
    _dmgCellTimes?: Record<string, number>;
    _countActiveDamageNumbers?: () => number;
  };
}

declare const window: StgWindow;
