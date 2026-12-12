/**
 * layer-binding.ts —— 把 legacy 实体的 drawLayer 绑定到 LayerTable。
 *
 * 目的：消除 18 处散落的 `this.drawLayer = N` 字面量。
 *
 * 为什么不能直接改成"运行时查表"：
 *   这些赋值点分布在 6 个 legacy 文件里，其中 4 处（particles.js 的
 *   `config.drawLayer` 逐实例决定、bullets.js 的三元、DamageZone、
 *   Destructible）的层**确实依赖实例数据**，无法纯静态化。
 *
 * 所以本模块提供**双向保障**，而不是简单替换：
 *   1. `bindLayer(entity, kind, subtype)` —— legacy 构造器调用它，
 *      从 LayerTable 取层并写到 `entity.drawLayer`（去掉字面量）
 *   2. `verifyBoundLayer(entity, kind, subtype)` —— 门禁用：断言
 *      `entity.drawLayer` 与层表一致；不一致说明该构造类的层漂移了
 *
 * 关键约束：**保持 legacy 的写入语义**。legacy 各构造器仍写
 * `entity.drawLayer`，只是值来自层表而非字面量。这样：
 *   - 运行时行为不变（`core.js` 的 `_normalizeLayer` 照旧读它）
 *   - 层表的单一事实源地位成立（改层只改表）
 *   - 不需要在 legacy 里引入 import（仍走 window 全局）
 *
 * 由 src/app/runtime.ts 注入到 `window.__layerBinding`。
 */

import { layerOf, LAYER_DEFAULT_BY_KIND } from './layer-table';
import type { DrawLayerIndex } from './entity-id';

/** 最小实体形状（只需能写 drawLayer）。 */
export interface LayerBindable {
  drawLayer?: number;
  category?: string;
  [k: string]: unknown;
}

/** 从 legacy category 推导 kind（与 shadow-mirror 的映射保持一致）。 */
const KIND_BY_CATEGORY: Record<string, string> = {
  player: 'player',
  enemy: 'enemy',
  playerBullet: 'playerBullet',
  enemyBullet: 'enemyBullet',
  item: 'item',
  particle: 'particle',
  obstacle: 'obstacle',
  damageNumber: 'damageNumber',
};

export interface LayerBindingApi {
  /**
   * 设定实体的绘制层（从层表派生）。
   *
   * @param entity 目标实体（会被写入 `drawLayer`）
   * @param subtype 构造类型名（见 layer-table 表头注释）
   * @param explicitOverride 个别实例需要覆盖时传入（如 particles 的 config.drawLayer）
   * @returns 写入的层
   */
  bind(entity: LayerBindable, subtype?: string, explicitOverride?: number): number;

  /** 只取层，不写入（调用方自己赋值时用）。 */
  layerFor(entity: LayerBindable, subtype?: string): number;

  /**
   * 校验某实体的 `drawLayer` 是否与层表一致。
   * @returns true = 一致；false = 漂移（门禁据此报警）
   */
  verify(entity: LayerBindable, subtype?: string): boolean;

  /** 诊断：本进程内 bind 与 verify 的统计。 */
  stats(): { binds: number; overrides: number; verifyFailures: number; samples: string[] };
}

export class LayerBinding implements LayerBindingApi {
  private binds = 0;
  private overrides = 0;
  private verifyFailures = 0;
  private samples: string[] = [];

  layerFor(entity: LayerBindable, subtype?: string): number {
    const cat = entity.category ?? '';
    const kind = KIND_BY_CATEGORY[cat] ?? 'effect';
    return layerOf(kind, subtype);
  }

  bind(entity: LayerBindable, subtype?: string, explicitOverride?: number): number {
    const base = this.layerFor(entity, subtype);
    // explicitOverride 用于"实例数据决定层"的场景（particles 的 config.drawLayer）。
    // 仍把它限制在合法区间，防止把非法值写回去。
    const value = typeof explicitOverride === 'number' && isFinite(explicitOverride)
      ? Math.max(0, Math.min(7, explicitOverride | 0))
      : base;
    if (value !== base) {
      this.overrides++;
      if (this.samples.length < 32) {
        this.samples.push(`override ${entity.category}/${subtype ?? '-'}: table=${base} → ${value}`);
      }
    }
    entity.drawLayer = value;
    this.binds++;
    return value;
  }

  verify(entity: LayerBindable, subtype?: string): boolean {
    const expect = this.layerFor(entity, subtype);
    const actual = entity.drawLayer;
    // 允许实例覆盖（particles 等），只在"没有覆盖却仍不一致"时报警
    if (typeof actual !== 'number') {
      this.verifyFailures++;
      if (this.samples.length < 32) this.samples.push(`verify ${entity.category}/${subtype ?? '-'}: drawLayer 非数字`);
      return false;
    }
    if (actual === expect) return true;
    // 覆盖路径：只要层值合法且与 kind 默认一致或已知显式值，视为可接受
    const kindDefault = LAYER_DEFAULT_BY_KIND[KIND_BY_CATEGORY[entity.category ?? ''] ?? ''];
    if (actual === kindDefault) return true;
    this.verifyFailures++;
    if (this.samples.length < 32) {
      this.samples.push(`verify ${entity.category}/${subtype ?? '-'}: drawLayer=${actual} ≠ table=${expect}`);
    }
    return false;
  }

  stats(): { binds: number; overrides: number; verifyFailures: number; samples: string[] } {
    return {
      binds: this.binds,
      overrides: this.overrides,
      verifyFailures: this.verifyFailures,
      samples: this.samples.slice(),
    };
  }

  reset(): void {
    this.binds = 0;
    this.overrides = 0;
    this.verifyFailures = 0;
    this.samples = [];
  }
}

/** 全局单例（runtime 注入到 window.__layerBinding）。 */
export const layerBinding = new LayerBinding();
