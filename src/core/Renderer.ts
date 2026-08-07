/**
 * Renderer.ts — 新架构渲染管理模块（骨架）
 *
 * 设计目标（对齐旧版 src/legacy/core.js 语义，但为渲染降负重构）：
 * 1. 渲染降负：渐变/阴影/路径 不每帧重建；样式（fillStyle/strokeStyle/font/alpha 等）
 *    仅变化时赋值（状态缓存 + setter 比对）；save/restore 最小化（层间不 save，
 *    状态自管理，只有调用方需要临时变换时自行 save/restore）。
 * 2. 高 DPR 压力控制：resize(viewportW, viewportH, dpr) 统一维护
 *    「游戏坐标(600x900) → 设备像素」的持久变换（参照旧 core.js _onResize），
 *    绘制代码一律以游戏坐标书写，与 DPR 解耦。
 * 3. 分层绘制：Layers 对齐旧版 8 层；drawLayered() 单次遍历分桶、按层升序绘制，
 *    避免每帧排序与 8 次全量遍历。
 *
 * 本轮为全新骨架，不接入旧代码；后续阶段将 legacy 实体绘制迁移至此。
 * 迁移验收（verify-render.mjs）：不得出现每帧 createLinearGradient /
 * createRadialGradient —— 渐变一律经 GradientCache 走缓存。
 */

/** 2π 常量：避免每帧重复计算 Math.PI * 2 */
const TWO_PI = Math.PI * 2;

/**
 * 图层常量表（对齐旧版 8 层）。
 * 0=背景 / 1=物品 / 2=敌人子弹 / 3=玩家子弹 / 4=玩家 / 5=敌人 / 6=特效 / 7=UI
 * 绘制顺序即数值升序：数值越小越先绘制（越靠底层）。
 */
export const Layers = Object.freeze({
  0: 'background',
  1: 'items',
  2: 'enemyBullets',
  3: 'playerBullets',
  4: 'player',
  5: 'enemies',
  6: 'effects',
  7: 'ui',
} as const);

/** 图层数字 id（'0'..'7'，运行时即 number） */
export type LayerId = keyof typeof Layers;
/** 图层名称（'background' | 'items' | ...） */
export type LayerName = (typeof Layers)[LayerId];

/**
 * 可参与分层绘制的实体最小接口（后续迁移 legacy 实体时满足即可）。
 * 语义与旧版一致：drawLayer 缺省为 0（背景层），active === false 时跳过绘制。
 */
export interface LayeredEntity {
  /** 绘制图层（缺省 0=background） */
  drawLayer?: number;
  /** 是否存活；false 时跳过绘制 */
  active?: boolean;
}

/**
 * GradientCache — 按 key 缓存的 CanvasGradient 工厂。
 *
 * ctx 绑定问题（重要）：
 *  CanvasGradient 与创建它的 canvas/context 绑定，不能跨上下文复用。
 *  因此缓存以 ctx 实例为键（WeakMap<CanvasRenderingContext2D, Map<key, gradient>>），
 *  同一 GradientCache 实例可安全服务多个 ctx；ctx 被 GC 时其缓存条目随之回收。
 *  另外，渐变坐标通常依赖画布尺寸/变换，resize / DPR 变化后必须调用 clear()。
 *
 * 容量：每个 ctx 上限 256 条（MAX_PER_CTX），超出后淘汰最早插入的条目，
 *  防止动态 key（如随时间变化的光环半径）导致缓存无限增长。
 *
 * key 约定：由调用方提供自包含的唯一字符串（如 `${x},${y},${r},${c0},${c1}`），
 *  或业务语义串（如 'bg:vertical'）。同一 key 对应同一渐变参数组合，否则会错画。
 */
export class GradientCache {
  /** 每个 ctx 的缓存容量上限 */
  static readonly MAX_PER_CTX = 256;

  /** ctx → (key → CanvasGradient)。WeakMap：ctx 被回收时条目自动释放 */
  private _caches = new WeakMap<CanvasRenderingContext2D, Map<string, CanvasGradient>>();

  /** 取某 ctx 的缓存表（不存在则创建） */
  private _cacheFor(ctx: CanvasRenderingContext2D): Map<string, CanvasGradient> {
    let cache = this._caches.get(ctx);
    if (!cache) {
      cache = new Map<string, CanvasGradient>();
      this._caches.set(ctx, cache);
    }
    return cache;
  }

  /** 写入缓存；超过容量上限时淘汰最早插入的一条 */
  private _store(ctx: CanvasRenderingContext2D, cache: Map<string, CanvasGradient>, key: string, gradient: CanvasGradient): void {
    if (cache.size >= GradientCache.MAX_PER_CTX) {
      // Map 保持插入序：keys() 第一个即最旧条目
      const oldest = cache.keys().next();
      if (!oldest.done) cache.delete(oldest.value);
    }
    cache.set(key, gradient);
  }

  /**
   * 径向渐变：命中缓存直接返回，未命中执行 createFn 并缓存。
   * @param createFn 负责 addColorStop 等初始化（在已创建的渐变上执行）
   */
  radial(
    ctx: CanvasRenderingContext2D,
    x0: number, y0: number, r0: number,
    x1: number, y1: number, r1: number,
    key: string,
    createFn: (gradient: CanvasGradient) => void,
  ): CanvasGradient {
    const cache = this._cacheFor(ctx);
    const hit = cache.get(key);
    if (hit) return hit;
    const gradient = ctx.createRadialGradient(x0, y0, r0, x1, y1, r1);
    createFn(gradient);
    this._store(ctx, cache, key, gradient);
    return gradient;
  }

  /**
   * 线性渐变：命中缓存直接返回，未命中执行 createFn 并缓存。
   * （背景竖向渐变等固定渐变应使用本方法，避免每帧 createLinearGradient）
   */
  linear(
    ctx: CanvasRenderingContext2D,
    x0: number, y0: number, x1: number, y1: number,
    key: string,
    createFn: (gradient: CanvasGradient) => void,
  ): CanvasGradient {
    const cache = this._cacheFor(ctx);
    const hit = cache.get(key);
    if (hit) return hit;
    const gradient = ctx.createLinearGradient(x0, y0, x1, y1);
    createFn(gradient);
    this._store(ctx, cache, key, gradient);
    return gradient;
  }

  /** 清空全部 ctx 的缓存（resize / DPR 变化 / 画布尺寸变化时调用） */
  clear(): void {
    this._caches = new WeakMap();
  }

  /** 某 ctx 的当前缓存条数（调试用） */
  count(ctx: CanvasRenderingContext2D): number {
    return this._caches.get(ctx)?.size ?? 0;
  }
}

/**
 * Renderer — 新架构渲染管理模块。
 *
 * 职责：
 *  - 维护 canvas 尺寸（含 DPR）与持久变换（游戏坐标 → 设备像素）；
 *  - 提供图层化的绘制辅助（withLayer / drawLayered）；
 *  - 提供原子绘制方法（fillCircle 等），内部做样式状态缓存，
 *    避免每帧重复 set 样式、重复 beginPath、重复 save/restore；
 *  - 持有 GradientCache，渐变绘制走缓存，不每帧创建。
 *
 * globalAlpha 用法约束：
 *  原子绘制方法（fillCircle/fillRect/...）不触碰 globalAlpha；
 *  需要整体透明度的绘制一律用带 alpha 的颜色字符串，或包在 withAlpha() 内 ——
 *  后者退出时自动还原前值，无需 save/restore。
 *  禁止在原子方法调用之间直接改 ctx.globalAlpha 而不还原，会污染后续图层。
 */
export class Renderer {
  /** 游戏区域宽度（旧版 GAME_CONFIG.BALANCE.CANVAS_WIDTH） */
  static readonly GAME_WIDTH = 600;
  /** 游戏区域高度（旧版 GAME_CONFIG.BALANCE.CANVAS_HEIGHT） */
  static readonly GAME_HEIGHT = 900;

  private _canvas: HTMLCanvasElement;
  private _ctx: CanvasRenderingContext2D;
  /** 当前 devicePixelRatio */
  private _dpr = 1;
  /** 游戏 → 视口 等比缩放系数（min(w/600, h/900)） */
  private _gameScale = 1;
  /** 居中偏移（CSS 像素，游戏区在视口中的位置） */
  private _offsetX = 0;
  private _offsetY = 0;
  /** 当前图层（-1 = 未分层上下文） */
  private _currentLayer = -1;

  /** 渐变缓存：resize/DPR 变化后由 resize() 自动 clear() */
  readonly gradients = new GradientCache();

  // —— 样式状态缓存：记录"上次赋给 ctx 的值"，仅变化时重新赋值 ——
  private _fillStyle: string | CanvasGradient | CanvasPattern | null = null;
  private _strokeStyle: string | CanvasGradient | CanvasPattern | null = null;
  private _lineWidth: number | null = null;
  private _alpha = 1;
  private _font: string | null = null;
  private _textAlign: CanvasTextAlign | null = null;
  private _textBaseline: CanvasTextBaseline | null = null;
  private _shadowBlur = 0;
  private _shadowColor = 'rgba(0,0,0,0)';
  private _composite: GlobalCompositeOperation = 'source-over';

  constructor(canvas: HTMLCanvasElement) {
    this._canvas = canvas;
    this._ctx = Renderer._requireCtx(canvas);
  }

  private static _requireCtx(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Renderer: 无法获取 2D 渲染上下文');
    return ctx;
  }

  get canvas(): HTMLCanvasElement { return this._canvas; }
  get ctx(): CanvasRenderingContext2D { return this._ctx; }
  get dpr(): number { return this._dpr; }
  get gameScale(): number { return this._gameScale; }
  get offsetX(): number { return this._offsetX; }
  get offsetY(): number { return this._offsetY; }
  get currentLayer(): number { return this._currentLayer; }

  /**
   * 更换绑定 canvas（单例复用场景）。ctx 变化后：
   *  渐变缓存全部失效 → clear()；新 ctx 状态为默认值 → 状态缓存重置。
   */
  attach(canvas: HTMLCanvasElement): void {
    if (canvas === this._canvas) return;
    this._canvas = canvas;
    this._ctx = Renderer._requireCtx(canvas);
    this.gradients.clear();
    this._resetStateCaches();
  }

  /**
   * 设置画布尺寸与持久变换（参照旧版 core.js _onResize 语义）。
   *
   * @param viewportW 视口逻辑宽度（CSS 像素，通常为容器 clientWidth）
   * @param viewportH 视口逻辑高度（CSS 像素）
   * @param dpr 设备像素比（window.devicePixelRatio）
   *
   * 持久变换：setTransform(dpr*gameScale, 0, 0, dpr*gameScale, dx*dpr, dy*dpr)，
   * 其中 gameScale = min(viewportW/600, viewportH/900)，dx/dy 为居中偏移。
   * 之后所有以游戏坐标 (0..600, 0..900) 的绘制调用均自动映射到设备像素。
   */
  resize(viewportW: number, viewportH: number, dpr: number): void {
    const w = Math.max(1, Math.round(viewportW * dpr));
    const h = Math.max(1, Math.round(viewportH * dpr));

    // 注意：给 canvas.width/height 赋值会重置 2D 上下文的全部状态
    // （变换、样式、alpha、shadow、composite 等）。尺寸未变时跳过赋值，
    // 既省一次状态清空，也避免无谓的位图重建。
    const sizeChanged = w !== this._canvas.width || h !== this._canvas.height;
    if (sizeChanged) {
      this._canvas.width = w;
      this._canvas.height = h;
      this._resetStateCaches();
    }

    // CSS 尺寸与视口 1:1（画布无信箱模式，与旧版一致）
    this._canvas.style.width = viewportW + 'px';
    this._canvas.style.height = viewportH + 'px';

    // 游戏区(600x900)等比缩放并居中于视口
    const gameScale = Math.min(viewportW / Renderer.GAME_WIDTH, viewportH / Renderer.GAME_HEIGHT);
    const offsetX = (viewportW - Renderer.GAME_WIDTH * gameScale) / 2;
    const offsetY = (viewportH - Renderer.GAME_HEIGHT * gameScale) / 2;
    this._gameScale = gameScale;
    this._offsetX = offsetX;
    this._offsetY = offsetY;
    this._dpr = dpr;

    // 持久变换：游戏坐标 → 设备像素（含 DPR）
    this._ctx.setTransform(
      dpr * gameScale, 0, 0,
      dpr * gameScale,
      dpr * offsetX, dpr * offsetY,
    );

    // 渐变坐标常依赖画布尺寸/DPR，变化后必须清空缓存
    this.gradients.clear();
  }

  /**
   * 清空整帧：以设备像素坐标覆盖全画布为 clearColor（默认旧版底色 #050515），
   * 随后恢复持久变换。用 getTransform/setTransform 而非 save/restore，
   * 避免与调用方栈上的 save（如屏幕震动 translate）相互干扰。
   */
  clearFrame(clearColor = '#050515'): void {
    const ctx = this._ctx;
    const t = ctx.getTransform();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    this._setFill(clearColor);
    ctx.fillRect(0, 0, this._canvas.width, this._canvas.height);
    ctx.setTransform(t.a, t.b, t.c, t.d, t.e, t.f);
  }

  // ===== 图层 =====

  /** 图层数字 → 名称（未知图层返回 undefined） */
  layerName(layer: number): LayerName | undefined {
    return (Layers as unknown as Record<number, LayerName | undefined>)[layer];
  }

  /**
   * 在指定图层上下文内执行 fn。仅切换 _currentLayer 记录，
   * 不进行 ctx.save()/restore() —— 状态由原子方法自管理（见 class 注释的
   * globalAlpha 约束）；需要整层临时变换（如屏幕震动 translate）时由
   * 调用方自行 save/restore，必须严格成对。
   */
  withLayer(layer: number, fn: (renderer: Renderer) => void): void {
    const prev = this._currentLayer;
    this._currentLayer = layer;
    fn(this);
    this._currentLayer = prev;
  }

  /**
   * 按 drawLayer 分层绘制实体数组：单次遍历分桶（Map<layer, entities>），
   * 再按图层升序逐桶绘制 —— 避免每帧排序与多趟全量遍历（旧版 8 桶思路）。
   * 桶内按数组原序绘制。active === false 的实体跳过。
   */
  drawLayered<T extends LayeredEntity>(
    entities: readonly T[],
    drawFn: (entity: T, renderer: Renderer) => void,
  ): void {
    const buckets = new Map<number, T[]>();
    for (const entity of entities) {
      if (entity.active === false) continue;
      const layer = entity.drawLayer ?? 0;
      let bucket = buckets.get(layer);
      if (!bucket) {
        bucket = [];
        buckets.set(layer, bucket);
      }
      bucket.push(entity);
    }
    const layers = [...buckets.keys()].sort((a, b) => a - b);
    const prev = this._currentLayer;
    for (const layer of layers) {
      this._currentLayer = layer;
      const bucket = buckets.get(layer)!;
      for (const entity of bucket) drawFn(entity, this);
    }
    this._currentLayer = prev;
  }

  // ===== 渐变（走 GradientCache，不每帧创建） =====

  /** 径向渐变：命中缓存直接返回（key 见 GradientCache 约定） */
  radialGradient(
    x0: number, y0: number, r0: number,
    x1: number, y1: number, r1: number,
    key: string,
    createFn: (gradient: CanvasGradient) => void,
  ): CanvasGradient {
    return this.gradients.radial(this._ctx, x0, y0, r0, x1, y1, r1, key, createFn);
  }

  /** 线性渐变：命中缓存直接返回（背景渐变等固定渐变应走这里） */
  linearGradient(
    x0: number, y0: number, x1: number, y1: number,
    key: string,
    createFn: (gradient: CanvasGradient) => void,
  ): CanvasGradient {
    return this.gradients.linear(this._ctx, x0, y0, x1, y1, key, createFn);
  }

  // ===== 原子绘制方法（样式状态缓存 + 路径复用） =====
  // 原则：
  //  - 仅样式变化时才给 ctx 赋值（_setFill 等缓存 setter）；
  //  - 不做无谓 save/restore；beginPath 仅在有路径需求的方法内使用，
  //    fillRect 等直接调用不经 beginPath，不受既有路径影响；
  //  - 单个 Path2D 对象不复用为"当前路径"（fill/stroke 会消费它），
  //    因此圆/线用 beginPath+arc/lineTo 的即时路径——开销低于 save/restore
  //    变换堆栈，且不产生每帧对象分配。

  /** 设置 fillStyle（仅变化时赋值） */
  private _setFill(style: string | CanvasGradient | CanvasPattern): void {
    if (this._fillStyle !== style) {
      this._fillStyle = style;
      this._ctx.fillStyle = style;
    }
  }

  /** 设置 strokeStyle（仅变化时赋值） */
  private _setStroke(style: string | CanvasGradient | CanvasPattern): void {
    if (this._strokeStyle !== style) {
      this._strokeStyle = style;
      this._ctx.strokeStyle = style;
    }
  }

  /** 设置 lineWidth（仅变化时赋值） */
  private _setLineWidth(width: number): void {
    if (this._lineWidth !== width) {
      this._lineWidth = width;
      this._ctx.lineWidth = width;
    }
  }

  /** 填充圆形（r <= 0 直接跳过 —— arc 负半径会抛 IndexSizeError） */
  fillCircle(x: number, y: number, r: number, style: string | CanvasGradient | CanvasPattern): void {
    if (r <= 0) return;
    this._setFill(style);
    const ctx = this._ctx;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TWO_PI);
    ctx.fill();
  }

  /** 描边圆形 */
  strokeCircle(
    x: number, y: number, r: number,
    style: string | CanvasGradient | CanvasPattern,
    lineWidth = 1,
  ): void {
    if (r <= 0 || lineWidth <= 0) return;
    this._setStroke(style);
    this._setLineWidth(lineWidth);
    const ctx = this._ctx;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TWO_PI);
    ctx.stroke();
  }

  /** 填充矩形（不经 beginPath，不受当前路径影响） */
  fillRect(
    x: number, y: number, w: number, h: number,
    style: string | CanvasGradient | CanvasPattern,
  ): void {
    if (w <= 0 || h <= 0) return;
    this._setFill(style);
    this._ctx.fillRect(x, y, w, h);
  }

  /** 绘制线段 */
  line(
    x1: number, y1: number, x2: number, y2: number,
    style: string | CanvasGradient | CanvasPattern,
    lineWidth = 1,
  ): void {
    if (lineWidth <= 0) return;
    this._setStroke(style);
    this._setLineWidth(lineWidth);
    const ctx = this._ctx;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  /** 填充文本。opts 缺省时沿用上次设置的 font/align/baseline（或 ctx 默认值） */
  fillText(
    text: string,
    x: number, y: number,
    style: string | CanvasGradient | CanvasPattern,
    opts?: { font?: string; align?: CanvasTextAlign; baseline?: CanvasTextBaseline },
  ): void {
    this._setFill(style);
    if (opts) {
      if (opts.font !== undefined && this._font !== opts.font) {
        this._font = opts.font;
        this._ctx.font = opts.font;
      }
      if (opts.align !== undefined && this._textAlign !== opts.align) {
        this._textAlign = opts.align;
        this._ctx.textAlign = opts.align;
      }
      if (opts.baseline !== undefined && this._textBaseline !== opts.baseline) {
        this._textBaseline = opts.baseline;
        this._ctx.textBaseline = opts.baseline;
      }
    }
    this._ctx.fillText(text, x, y);
  }

  // ===== 全局状态（alpha / shadow / composite）=====
  // 约束见 class 注释：这些状态一律通过本类方法管理，退出时自动还原前值，
  // 不依赖 save/restore。禁止在原子方法之间直接改 ctx.globalAlpha 等。

  /**
   * 设置 globalAlpha（仅变化时赋值）。
   * 约束：调用后必须还原（用 withAlpha，或手动 setAlpha(前值)），
   * 否则会污染后续图层绘制。
   */
  setAlpha(alpha: number): void {
    if (this._alpha !== alpha) {
      this._alpha = alpha;
      this._ctx.globalAlpha = alpha;
    }
  }

  /** 在指定 alpha 下执行 fn，退出自动还原前值（无 save/restore） */
  withAlpha(alpha: number, fn: () => void): void {
    const prev = this._alpha;
    this.setAlpha(alpha);
    fn();
    this.setAlpha(prev);
  }

  private _setShadowBlur(blur: number): void {
    if (this._shadowBlur !== blur) {
      this._shadowBlur = blur;
      this._ctx.shadowBlur = blur;
    }
  }

  private _setShadowColor(color: string): void {
    if (this._shadowColor !== color) {
      this._shadowColor = color;
      this._ctx.shadowColor = color;
    }
  }

  /**
   * 在指定阴影下执行 fn，退出自动还原前值。
   * 注意：shadowBlur 在低端设备开销较大，光环类效果优先考虑
   * 径向渐变（走 GradientCache）替代。
   */
  withShadow(blur: number, color: string, fn: () => void): void {
    const prevBlur = this._shadowBlur;
    const prevColor = this._shadowColor;
    this._setShadowBlur(blur);
    this._setShadowColor(color);
    fn();
    this._setShadowBlur(prevBlur);
    this._setShadowColor(prevColor);
  }

  /** 设置 globalCompositeOperation（仅变化时赋值），退出需还原 */
  setComposite(op: GlobalCompositeOperation): void {
    if (this._composite !== op) {
      this._composite = op;
      this._ctx.globalCompositeOperation = op;
    }
  }

  /** 在指定混合模式下执行 fn，退出自动还原前值 */
  withComposite(op: GlobalCompositeOperation, fn: () => void): void {
    const prev = this._composite;
    this.setComposite(op);
    fn();
    this.setComposite(prev);
  }

  /**
   * ctx 状态被重置（canvas 尺寸赋值 / attach 新 canvas）后调用：
   * 将状态缓存同步回 ctx 的默认值，保证后续「仅变化时赋值」正确。
   */
  private _resetStateCaches(): void {
    this._fillStyle = null;
    this._strokeStyle = null;
    this._lineWidth = null;
    this._alpha = 1;
    this._font = null;
    this._textAlign = null;
    this._textBaseline = null;
    this._shadowBlur = 0;
    this._shadowColor = 'rgba(0,0,0,0)';
    this._composite = 'source-over';
  }
}

// ===== 单例 =====

let _singleton: Renderer | null = null;

/**
 * 惰性初始化渲染器单例（后续阶段由接线代码在获得 canvas 后调用）。
 * 重复调用：同一 canvas 直接复用；不同 canvas 则 attach 到新 canvas
 * （渐变缓存与状态缓存随之重置）。
 */
export function initRenderer(canvas: HTMLCanvasElement): Renderer {
  if (_singleton) {
    _singleton.attach(canvas);
  } else {
    _singleton = new Renderer(canvas);
  }
  return _singleton;
}

/** 获取已初始化的渲染器单例（未初始化时抛错） */
export function getRenderer(): Renderer {
  if (!_singleton) throw new Error('Renderer 尚未初始化：请先调用 initRenderer(canvas)');
  return _singleton;
}
