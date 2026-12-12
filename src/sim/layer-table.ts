/**
 * LayerTable —— 绘制层由（kind, subtype）派生，不可写。
 *
 * 为什么不能只是 `kind → layer`：
 *   上一版 `layerOfKind()` 假设"每个 category 一个固定层"，双写影子层实测
 *   证伪了它 —— 同一个 category 下存在子类型差异：
 *
 *     category       实际用到的层         来源
 *     ────────────────────────────────────────────────────────────
 *     enemy          3                    主战敌机 (enemies.js:175)
 *                    2                    可破坏物 Destructible (enemies.js:8609)
 *     enemyBullet    5                    敌方弹幕 (bullets.js:53)
 *     playerBullet   4                    玩家子弹 (bullets.js:53)
 *                    3                    玩家子弹主层
 *                    4                    僚机/轨道无人机 (items.js:1166, weapons.js:1796)
 *     particle       6                    普通特效 (particles.js:29)
 *                    1                    伤害区域 DamageZone (enemies.js:8550)
 *                    1 / 4                武器尾迹 laser/普通 (particles.js:984/994)
 *                    0                    背景星 (particles.js:1162)
 *                    6                    电弧粒子 (weapons.js:1919)
 *     obstacle       5                    (engine/obstacles.ts:253)
 *     item           1                    掉落物 (items.js:473)
 *     player         5                    (player.ts:1565)
 *
 *   ⚠️ **关于粒子的重要发现**：粒子的层不是由某个"子类型字段"派生的，
 *   而是由 `config.drawLayer` 在**构造时逐实例决定**（particles.js:80 与
 *   各 spawn 调用点直接传 drawLayer）。同一类粒子在不同武器下可以是 1 或 4。
 *   也就是说：**粒子层无法从 (kind, subtype) 完整静态派生**。
 *
 *   本表对此的处置：
 *     - 能静态识别的（背景星 0、伤害区域 1、尾迹 4）显式登记
 *     - 其余粒子走 kind 默认 6（占多数，实测最终不符项的绝大多数是这类）
 *     - Registry 的槽**缓存** spawn 时的实际层，所以即使这里派生的不够精确，
 *       运行时的层归属仍然正确；不精确只影响"影子层比对"的诊断精度
 *
 *   这条限制是"层必须由内容声明、而不是由运行时随意赋值"这一结论的证据 ——
 *   要彻底解决，需要把 `drawLayer` 从 20 处散落赋值收进内容元数据（后续工作）。
 */

import type { DrawLayerIndex } from './entity-id';

/** 未登记组合回落时的默认层（按 kind）。 */
export const LAYER_DEFAULT_BY_KIND: Readonly<Record<string, DrawLayerIndex>> = {
  backgroundParticle: 0,
  item: 1,
  enemyBullet: 2,
  playerBullet: 3,
  enemy: 4,
  player: 5,
  particle: 6,
  effect: 6,
  obstacle: 5,
  damageNumber: 7,
};

/**
 * (kind, subtype) → 层 的显式表。
 *
 * 键格式：`kind/subtype`。只登记**与 kind 默认层不同**的组合，
 * 其余走默认值 —— 这样表小、易读，且新增子类型不会因为漏登记而错层
 * （会走默认层，而不是掉到 0）。
 */
export const LAYER_BY_KIND_SUBTYPE: Readonly<Record<string, DrawLayerIndex>> = {
  // ── 敌机：可破坏物在 2 层（与敌方子弹同层，视觉上位于敌机之下）
  'enemy/destructible': 2,
  'enemy/crate': 2,
  'enemy/crystal': 2,

  // ── 玩家子弹：僚机与轨道无人机在 4 层（主子弹层之上）
  'playerBullet/wingman': 4,
  'playerBullet/orbital': 4,
  'playerBullet/teslaOrbital': 4,

  // ── 敌方子弹：默认 2 层，但主弹幕实际在 5 层
  //    （bullets.js:53 对 enemyBullet 取 5，与 playerBullet 的 4 相邻）
  'enemyBullet/default': 5,
  'enemyBullet/bullet': 5,

  // ── 粒子：多种子类型分布在 0/1/4/6
  'particle/backgroundStar': 0,
  'particle/damageZone': 1,
  'particle/weaponTrail': 4,
  'particle/laserTrail': 4,
  'particle/arc': 6,
  'particle/spark': 6,
  'particle/trail': 4,

  // ── 障碍物
  'obstacle/asteroid': 5,
  'obstacle/crystal': 5,
  'obstacle/debris': 5,
};

/** 层查询结果（带回落来源，便于诊断）。 */
export interface LayerResolution {
  layer: DrawLayerIndex;
  /** 'explicit' = 表里登记；'kind-default' = 回落到 kind 默认；'fallback' = 连 kind 都没有。 */
  source: 'explicit' | 'kind-default' | 'fallback';
}

/**
 * 解析绘制层。
 *
 * 三档回落，且**每一档都可观测**：
 *   1. (kind, subtype) 显式登记 → 精确
 *   2. kind 有默认层 → 用默认（新子类型漏登记也不会错层，只是不精确）
 *   3. 都查不到 → 特效层 6（绝不用 0；0 层会被背景覆盖 = 实体隐形）
 */
export function resolveLayer(kind: string, subtype?: string): LayerResolution {
  if (subtype) {
    const key = `${kind}/${subtype}`;
    const explicit = LAYER_BY_KIND_SUBTYPE[key];
    if (explicit !== undefined) return { layer: explicit, source: 'explicit' };
  }
  const byKind = LAYER_DEFAULT_BY_KIND[kind];
  if (byKind !== undefined) return { layer: byKind, source: 'kind-default' };
  return { layer: 6, source: 'fallback' };
}

/** 只要层号（大多数调用方用这个）。 */
export function layerOf(kind: string, subtype?: string): DrawLayerIndex {
  return resolveLayer(kind, subtype).layer;
}

/**
 * LayerTable 实例：带"未登记组合"计数。
 *
 * Registry 用它查层，并在遇到 kind-default / fallback 时记账 ——
 * 这样"新增子类型但忘记登记层"会变成可观测指标，而不是静默错层。
 */
export class LayerTable {
  private unknownKind = 0;
  private unknownSubtype = 0;
  private readonly seenUnknown = new Set<string>();

  resolve(kind: string, subtype?: string): DrawLayerIndex {
    const r = resolveLayer(kind, subtype);
    if (r.source === 'kind-default' && subtype) {
      // 子类型没登记：不是错，但值得记账
      this.unknownSubtype++;
      if (this.seenUnknown.size < 64) this.seenUnknown.add(`${kind}/${subtype}`);
    } else if (r.source === 'fallback') {
      this.unknownKind++;
      if (this.seenUnknown.size < 64) this.seenUnknown.add(kind);
    }
    return r.layer;
  }

  /** 诊断快照。 */
  stats(): { unknownKind: number; unknownSubtype: number; samples: string[] } {
    return {
      unknownKind: this.unknownKind,
      unknownSubtype: this.unknownSubtype,
      samples: [...this.seenUnknown],
    };
  }

  reset(): void {
    this.unknownKind = 0;
    this.unknownSubtype = 0;
    this.seenUnknown.clear();
  }
}

/** 全局单例。 */
export const layerTable = new LayerTable();
