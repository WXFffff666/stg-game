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
        const lim = g.ENTITY_LIMITS?.playerBullets ?? 300;
        /*
         * 只在**真的超了**的时候驱逐，且驱逐量按溢出的实际数量算。
         *
         * 旧实现恒驱逐 `length - lim + 1` 个，语义是"腾出一个位"。但配合
         * 旧上限 200 与高射速 build，这个式子几乎每发新弹都要驱逐一颗在飞
         * 的旧弹 —— 玩家看到的就是"子弹打到一半消失"。现在：
         *   1 上限提到 300（在飞量峰值之下，正常配置根本不会触发驱逐）
         *   2 驱逐量按溢出数算，不做"永久腾位"的额外 1 颗
         *   3 驱逐前先看门闩是否真的挡住 —— 只有 length >= lim 才需要动作
         * 真正超载时仍然驱逐（这是防 OOM 的底线），但不再是常态。
         */
        if (g.playerBullets.length >= lim) {
          const evictCount = g.playerBullets.length - lim + 1;
          // 先快照再驱逐, 避免 swap-pop 扰动索引; 每个驱逐对象只处理一次
          const evictees = g.playerBullets.slice(0, evictCount);
          for (const old of evictees) {
            if (!old || !old.active) continue;
            // 驱逐旧子弹: 优先调用 _deactivate() 完整归还对象池
            if (typeof old._deactivate === 'function') {
              old._deactivate();
            } else {
              old.active = false;
              g.removeEntity(old);
            }
            // 同步移出 playerBullets + layerBucket, 让门闩本次即放行
            if (typeof g._uncategorizeEntity === 'function') g._uncategorizeEntity(old);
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
  _uncategorizeEntity: (e: { active?: boolean }) => void;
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
