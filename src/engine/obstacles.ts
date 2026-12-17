/**
 * 固定障碍物：类型数据 + 生成算法 + 实体。
 *
 * TS 化说明（v3.1.5）：原先在 src/legacy/obstacles.js（382 行，4 个 window 引用）。
 *
 * 迁移时按职责拆成三层，而不是整块搬：
 *   1. **数据层** `OBSTACLE_DEFS` / `OBSTACLE_WEIGHTS` —— 纯表
 *   2. **算法层** `pickObstacleType()` / `computeSpawnCount()` / `planPlacement()`
 *      —— 纯函数，注入随机源即可确定性测试。原来这三个逻辑全埋在
 *      `spawnField` 里跟 `game.addEntity` 纠缠，无法单测。
 *   3. **实体层** `Obstacle` —— 保留原生命周期与绘制，行为不变
 *
 * 为什么值得拆：障碍物的类型权重、数量曲线、放置间距规则是**可调平衡量**，
 * 埋在带副作用的函数里就只能靠玩来验证。拆成纯函数后，门禁可以直接断言
 * "第 1 波至少 3 个、第 N 波不超过 8 个"、"放置不重叠"、"底部出生区留白"。
 *
 * 保留的既有语义（不得改变，门禁 verify-obstacles.mjs 已锁）：
 *   - 全部障碍可破坏（hp 恒为数值），无 indestructible
 *   - category='obstacle'、drawLayer=5、active 生命周期
 *   - 触碰冷却 1000ms；子弹扫描每 4 帧节流、每实例复用缓冲
 *   - blocksBullets=true 命中即消耗子弹；false 时每次扫描最多结算一颗
 *   - 每 5 波清场重刷；场上同时存在封顶 20
 */

import { stgWindow } from '../data/legacy-bridge';

// ====================================================================
//  数据层
// ====================================================================

/** 障碍物理/外观定义。 */
export type ObstacleKind = 'asteroid' | 'crystal' | 'debris' | 'explosive' | 'ice' | 'barrier' | 'gravity' | 'emp' | 'repair';

export interface ObstacleDef {
  radius: number;
  hp: number;
  speed: number;
  blocksBullets: boolean;
  color: string;
  fill: string;
  type: ObstacleKind;
  effectRadius?: number;
  effectPower?: number;
}

export const OBSTACLE_DEFS: Record<string, ObstacleDef> = {
  asteroidSmall:  { radius: 20, hp: 50,  speed: 22, blocksBullets: true,  color: '#8d8d8d', fill: '#5c5c5c', type: 'asteroid' },
  asteroidMedium: { radius: 35, hp: 150, speed: 16, blocksBullets: true,  color: '#7d7d7d', fill: '#505050', type: 'asteroid' },
  asteroidLarge:  { radius: 55, hp: 400, speed: 12, blocksBullets: true,  color: '#6d6d6d', fill: '#454545', type: 'asteroid' },
  crystal:        { radius: 24, hp: 800, speed: 20, blocksBullets: true,  color: '#aaddff', fill: '#4488ff', type: 'crystal' },
  debris:         { radius: 15, hp: 50,  speed: 18, blocksBullets: false, color: '#a08a6a', fill: '#7a6a52', type: 'debris' },
  // v3.2 战术交互型障碍物（全部可破坏）
  mineBarrel:     { radius: 22, hp: 90,  speed: 14, blocksBullets: true,  color: '#ffaa44', fill: '#cc3322', type: 'explosive', effectRadius: 115, effectPower: 85 },
  iceShard:       { radius: 24, hp: 140, speed: 18, blocksBullets: true,  color: '#bbf2ff', fill: '#3399cc', type: 'ice',       effectRadius: 135, effectPower: 0.45 },
  energyBarrier:  { radius: 26, hp: 260, speed: 10, blocksBullets: true,  color: '#44ffee', fill: '#116688', type: 'barrier',   effectRadius: 90,  effectPower: 15 },
  gravityCore:    { radius: 25, hp: 220, speed: 12, blocksBullets: false, color: '#cc88ff', fill: '#441177', type: 'gravity',   effectRadius: 125, effectPower: 95 },
  // v3.3 战术补给与电磁信标障碍（全部可破坏）
  empBeacon:      { radius: 23, hp: 160, speed: 13, blocksBullets: true,  color: '#ffee55', fill: '#665511', type: 'emp',       effectRadius: 185, effectPower: 70 },
  repairPod:      { radius: 21, hp: 110, speed: 15, blocksBullets: false, color: '#55ff99', fill: '#115533', type: 'repair',    effectRadius: 0,   effectPower: 22 },
};

export const OBSTACLE_TYPE_IDS = Object.keys(OBSTACLE_DEFS);

/** 场上同时存在上限。 */
export const MAX_ACTIVE_OBSTACLES = 20;

/** 每 N 波清场重刷。 */
export const REPOSITION_EVERY_WAVES = 5;

/** 玩家底部出生区留白（y > 此值不生成）。 */
export const PLAYER_SPAWN_ZONE_Y = 750;

// ====================================================================
//  算法层（纯函数）
// ====================================================================

/** 类型权重条目。 */
export interface ObstacleWeight {
  type: string;
  weight: number;
}

/**
 * 按波次计算类型权重。
 *
 * 权重随波次递增：重型（large）8 波起解锁并逐渐变重，水晶随波次微增。
 * 这是原实现 `_pickType` 里的池子构造，抽出来以便测试与调参。
 */
export function obstacleWeights(waveNumber: number): ObstacleWeight[] {
  const w = Math.max(1, Number(waveNumber) || 1);
  return [
    { type: 'asteroidSmall', weight: 5 },
    { type: 'asteroidMedium', weight: Math.min(4, 1 + Math.floor(w / 4)) },
    { type: 'asteroidLarge', weight: w >= 8 ? Math.min(3, 1 + Math.floor((w - 8) / 5)) : 0 },
    { type: 'crystal', weight: 2 + Math.floor(w / 8) },
    { type: 'debris', weight: 2 },
    { type: 'mineBarrel', weight: 2 + Math.floor(w / 6) },
    { type: 'iceShard', weight: w >= 3 ? Math.min(3, 1 + Math.floor((w - 3) / 5)) : 0 },
    { type: 'energyBarrier', weight: w >= 4 ? Math.min(3, 1 + Math.floor((w - 4) / 6)) : 0 },
    { type: 'gravityCore', weight: w >= 6 ? Math.min(2, 1 + Math.floor((w - 6) / 6)) : 0 },
    { type: 'empBeacon', weight: w >= 3 ? Math.min(2, 1 + Math.floor((w - 3) / 7)) : 0 },
    { type: 'repairPod', weight: w >= 2 ? 2 : 1 },
  ];
}

/** 按权重选类型（注入随机源，可确定性测试）。 */
export function pickObstacleType(waveNumber: number, rand: () => number = Math.random): string {
  const pool = obstacleWeights(waveNumber);
  let total = 0;
  for (const p of pool) total += p.weight;
  if (total <= 0) return 'asteroidSmall';
  let roll = rand() * total;
  for (const p of pool) {
    roll -= p.weight;
    if (roll <= 0) return p.type;
  }
  return pool[pool.length - 1].type;
}

/**
 * 按波次计算本次应生成数量（未考虑场上余量）。
 *
 * 曲线：3 个起，每 2 波 +1，封顶 8；无尽模式每 10 波额外 +3。
 */
export function computeSpawnCount(waveNumber: number, endless = false): number {
  const w = Math.max(1, Number(waveNumber) || 1);
  let count = Math.min(8, 3 + Math.floor((w - 1) / 2));
  if (endless && w % 10 === 0) count += 3;
  return count;
}

/** 一个已放置障碍的位置/半径（用于间距判定）。 */
export interface PlacedCircle {
  x: number;
  y: number;
  radius: number;
  active?: boolean;
}

/** 放置计划中的一项。 */
export interface Placement {
  x: number;
  y: number;
  type: string;
}

export interface PlacementOptions {
  /** 场地宽（默认 BALANCE.CANVAS_WIDTH 或 600）。 */
  width?: number;
  /** 场地高（默认 BALANCE.CANVAS_HEIGHT 或 900）。 */
  height?: number;
  /** 已有障碍（用于间距判定）。 */
  existing?: PlacedCircle[];
  /** 最大尝试次数倍率（默认 15 × count）。 */
  attemptsFactor?: number;
  /** 随机源。 */
  rand?: () => number;
}

/**
 * 计算一批障碍的放置位置（纯函数）。
 *
 * 规则与实现一致：
 *   - x 落在 [radius+20, width-(radius+20)]
 *   - y 落在 [radius+30, PLAYER_SPAWN_ZONE_Y-60-radius]
 *   - 与已有障碍的圆心距 ≥ 两者半径和 + 30
 *
 * 注意：`existing` 用于避让，返回的 Placement 之间**也**互相避让
 * （原实现是在循环中逐个 addEntity 后由 obstacles 数组天然包含，
 * 这里改成显式累积，语义等价但可测）。
 */
export function planPlacement(
  count: number,
  waveNumber: number,
  opts: PlacementOptions = {},
): Placement[] {
  const rand = opts.rand ?? Math.random;
  const width = opts.width ?? 600;
  const height = opts.height ?? 900;
  void height;
  const existing = (opts.existing ?? []).filter((o) => o && o.active !== false);
  const attemptsFactor = opts.attemptsFactor ?? 15;

  const n = Math.max(0, Math.floor(Number(count) || 0));
  const out: Placement[] = [];
  const placed: PlacedCircle[] = existing.slice();
  let attempts = 0;
  const maxAttempts = n * attemptsFactor;

  while (out.length < n && attempts < maxAttempts) {
    attempts++;
    const type = pickObstacleType(waveNumber, rand);
    const def = OBSTACLE_DEFS[type] ?? OBSTACLE_DEFS.asteroidSmall;
    const padX = def.radius + 20;
    const padY = def.radius + 30;
    const spanX = Math.max(0, width - padX * 2);
    const spanY = Math.max(0, PLAYER_SPAWN_ZONE_Y - 60 - def.radius * 2);
    const x = padX + rand() * spanX;
    const y = padY + rand() * spanY;

    let tooClose = false;
    for (const o of placed) {
      const dx = o.x - x;
      const dy = o.y - y;
      const minDist = o.radius + def.radius + 30;
      if (dx * dx + dy * dy < minDist * minDist) { tooClose = true; break; }
    }
    if (tooClose) continue;

    out.push({ x, y, type });
    placed.push({ x, y, radius: def.radius, active: true });
  }
  return out;
}

// ====================================================================
//  实体层
// ====================================================================

/** 构造选项（兼容旧签名 `new Obstacle(x, y, radius, hp)`）。 */
export interface ObstacleOptions {
  x?: number;
  y?: number;
  type?: string;
  radius?: number;
  hp?: number;
  speed?: number;
  blocksBullets?: boolean;
  damageOnTouch?: number;
  touchCooldownMs?: number;
  color?: string;
  fill?: string;
}

interface ShapePoint { a: number; r: number }

/** 最小 game 形状。 */
interface GameLike {
  scene?: string;
  width?: number;
  height?: number;
  player?: { x: number; y: number; hitRadius?: number; active?: boolean; invincibleTimer?: number; takeDamage?: (n: number) => void };
  playerTakeDamage?: (n: number, src?: string) => void;
  playerBullets?: unknown[];
  obstacles?: Obstacle[];
  __endlessMode?: boolean;
  addEntity?: (e: unknown) => void;
  removeEntity?: (e: unknown) => void;
  _getNearbyInRadius?: (x: number, y: number, r: number, cat: string, out: unknown[]) => unknown[];
}

export class Obstacle {
  type: ObstacleKind;
  subType: string;
  x: number;
  y: number;
  radius: number;
  hp: number;
  indestructible: boolean;
  maxHp: number | null;
  speed: number;
  blocksBullets: boolean;
  damageOnTouch: number;
  touchCooldownMs: number;
  color: string;
  fill: string;
  effectRadius: number;
  effectPower: number;

  // 实体通用协议
  active = true;
  category = 'obstacle';
  /**
   * 绘制层由 LayerTable 派生（src/sim/layer-table.ts）。
   *
   * 这里是**声明默认值**，构造器里会用绑定层重新赋值 —— 保持"层有单一
   * 事实源"同时不破坏 TS 的字段初始化要求。未注入绑定层时（单元测试、
   * 独立加载）仍是 5，与历史行为一致。
   */
  drawLayer = 5;
  hitRadius: number;
  // 内部状态
  private _hitFlash = 0;
  private _touchCooldown = 0;
  private _bulletScanTimer = 0;
  private _bulletScanBuf: unknown[] = [];
  private _effectScanBuf: unknown[] = [];
  private _gravityPulseTimer = 0;
  private _animPhase = Math.random() * Math.PI * 2;
  private _driftX: number;
  private _driftY: number;
  private _shape: ShapePoint[] = [];

  constructor(opts: ObstacleOptions | number, y?: number, radius?: number, hp?: number) {
    let o: ObstacleOptions;
    if (typeof opts === 'number') {
      o = { x: opts, y, radius, hp };
    } else {
      o = opts ?? {};
    }
    const def = OBSTACLE_DEFS[o.type ?? ''] ?? OBSTACLE_DEFS.asteroidSmall;

    this.type = def.type;
    this.subType = o.type ?? 'asteroidSmall';
    this.x = o.x ?? 0;
    this.y = o.y ?? 0;
    this.radius = o.radius ?? def.radius;
    this.hp = (o.hp !== undefined && o.hp !== null) ? o.hp : (def.hp || 100);
    this.indestructible = (this.hp === null || this.hp === Infinity);
    this.maxHp = this.indestructible ? null : this.hp;
    this.speed = o.speed !== undefined ? o.speed : def.speed;
    this.blocksBullets = o.blocksBullets !== undefined ? !!o.blocksBullets : def.blocksBullets;

    const bal = stgWindow().GAME_CONFIG?.BALANCE;
    const collisionDmg = typeof bal?.COLLISION_DAMAGE === 'number' ? bal.COLLISION_DAMAGE : 12;
    this.damageOnTouch = o.damageOnTouch !== undefined ? o.damageOnTouch : collisionDmg;
    this.touchCooldownMs = o.touchCooldownMs !== undefined ? o.touchCooldownMs : 1000;
    this.color = o.color ?? def.color;
    this.fill = o.fill ?? def.fill;
    this.effectRadius = def.effectRadius ?? 0;
    this.effectPower = def.effectPower ?? 0;

    this.hitRadius = this.radius;

    // debris 漂移方向（随机单位向量，防止近零）
    this._driftX = Math.random() - 0.5;
    this._driftY = Math.random() - 0.5;
    if (Math.abs(this._driftX) < 0.3) this._driftX = this._driftX < 0 ? -0.7 : 0.7;
    if (Math.abs(this._driftY) < 0.3) this._driftY = this._driftY < 0 ? -0.7 : 0.7;

    // 外形（预生成固定抖动，避免逐帧随机闪烁）
    const points = this.radius >= 30 ? 10 : 7;
    for (let i = 0; i < points; i++) {
      const ang = (Math.PI * 2 / points) * i;
      this._shape.push({ a: ang, r: 0.65 + Math.random() * 0.35 });
    }
  }

  private game(): GameLike | undefined {
    return stgWindow().game as unknown as GameLike | undefined;
  }

  private inGameplay(): boolean {
    const g = this.game();
    const scenes = stgWindow().GAME_CONFIG?.SCENES as Record<string, string> | undefined;
    const gameplay = scenes?.GAMEPLAY ?? 'gameplay';
    return !!g && g.scene === gameplay;
  }

  update(dt: number): void {
    if (!this.active) return;
    const game = this.game();
    if (!game) return;
    // 离开对局场景自动失效（由引擎实体循环清理，防止跨局残留）
    if (!this.inGameplay()) {
      this.active = false;
      return;
    }

    if (this._hitFlash > 0) this._hitFlash -= dt;
    this._animPhase += dt * 3.0;

    // --- 引力畸变核：每 4 帧牵引周围敌人向中心聚拢（零分配复用缓冲）---
    if (this.type === 'gravity' && this.effectRadius > 0 && typeof game._getNearbyInRadius === 'function') {
      this._gravityPulseTimer++;
      if (this._gravityPulseTimer >= 4) {
        this._gravityPulseTimer = 0;
        const nearbyEnemies = game._getNearbyInRadius(this.x, this.y, this.effectRadius, 'enemy', this._effectScanBuf);
        for (const raw of nearbyEnemies) {
          const e = raw as { x: number; y: number; active?: boolean; isBoss?: boolean };
          if (!e || !e.active || e.isBoss) continue;
          const gx = this.x - e.x;
          const gy = this.y - e.y;
          const d2 = gx * gx + gy * gy;
          if (d2 > 144) {
            const inv = 1 / Math.sqrt(d2);
            e.x += gx * inv * 1.4;
            e.y += gy * inv * 1.4;
          }
        }
      }
    }

    // --- 漂移（场地内反弹）---
    if (this.speed > 0) {
      const dlen = Math.sqrt(this._driftX * this._driftX + this._driftY * this._driftY) || 1;
      this.x += (this._driftX / dlen) * this.speed * dt;
      this.y += (this._driftY / dlen) * this.speed * dt;
      const w = game.width ?? 600;
      const h = game.height ?? 900;
      if (this.x < this.radius || this.x > w - this.radius) {
        this._driftX = -this._driftX;
        this.x = Math.max(this.radius, Math.min(w - this.radius, this.x));
      }
      if (this.y < this.radius || this.y > h - this.radius) {
        this._driftY = -this._driftY;
        this.y = Math.max(this.radius, Math.min(h - this.radius, this.y));
      }
    }

    // --- 玩家本体触碰伤害（冷却 touchCooldownMs）---
    if (this._touchCooldown > 0) this._touchCooldown -= dt * 1000;
    const p = game.player;
    if (p && p.active && this._touchCooldown <= 0) {
      const dx = p.x - this.x;
      const dy = p.y - this.y;
      const rr = this.radius + (p.hitRadius ?? 8);
      if (dx * dx + dy * dy < rr * rr) {
        if (!((p.invincibleTimer ?? 0) > 0)) {
          if (game.playerTakeDamage) {
            game.playerTakeDamage(this.damageOnTouch, 'normal');
          } else if (typeof p.takeDamage === 'function') {
            p.takeDamage(this.damageOnTouch);
          }
        }
        this._touchCooldown = this.touchCooldownMs;
      }
    }

    // --- 玩家子弹命中（每 4 帧节流，经空间网格查询邻域候选）---
    if (!this.indestructible || this.blocksBullets) {
      this._bulletScanTimer++;
      if (this._bulletScanTimer >= 4) {
        this._bulletScanTimer = 0;
        const r2 = this.radius * this.radius;
        if (typeof game._getNearbyInRadius !== 'function') return;
        const nearby = game._getNearbyInRadius(this.x, this.y, this.radius + 6, 'playerBullet', this._bulletScanBuf);
        for (const raw of nearby) {
          const b = raw as { x: number; y: number; active: boolean; damage?: number; _deactivate?: () => void };
          if (!b || !b.active || !b.damage) continue;
          const bdx = b.x - this.x;
          const bdy = b.y - this.y;
          if (bdx * bdx + bdy * bdy < r2) {
            if (!this.indestructible) {
              this.hp -= b.damage;
              this._hitFlash = 0.1;
            }
            if (this.blocksBullets) {
              if (typeof b._deactivate === 'function') b._deactivate();
              else {
                b.active = false;
                game.removeEntity?.(b);
              }
            }
            if (!this.indestructible && this.hp <= 0) {
              this.hp = 0;
              this._onDestroy();
              return;
            }
            if (!this.blocksBullets) break; // 放行型：每次扫描最多结算一颗
          }
        }
      }
    }
  }

  private _onDestroy(): void {
    this.active = false;
    const w = stgWindow() as Record<string, any>;
    const ps = (w.__particleSystem || w.ParticleSystem) as {
      explosion?: (x: number, y: number, size?: string) => void;
      damageNumber?: (x: number, y: number, text: string | number, color?: string) => void;
    } | undefined;
    const game = this.game() as (GameLike & { addShake?: (n: number) => void }) | undefined;

    if (ps && typeof ps.explosion === 'function') {
      ps.explosion(this.x, this.y, this.type === 'explosive' || this.type === 'gravity' ? 'large' : 'small');
    }

    // 战术障碍物击破连锁效果
    if ((this.type === 'explosive' || this.type === 'gravity') && game && typeof game._getNearbyInRadius === 'function') {
      const r = this.effectRadius || 115;
      const dmg = this.effectPower || 85;
      const enemies = game._getNearbyInRadius(this.x, this.y, r, 'enemy', this._effectScanBuf);
      for (const raw of enemies) {
        const e = raw as { active?: boolean; takeDamage?: (n: number) => void };
        if (e && e.active && typeof e.takeDamage === 'function') {
          e.takeDamage(dmg);
        }
      }
      if (typeof game.addShake === 'function') game.addShake(4);
      ps?.damageNumber?.(this.x, this.y - 12, this.type === 'explosive' ? '💥 爆破!' : '🌀 坍缩!', this.color);
    } else if (this.type === 'ice' && game && typeof game._getNearbyInRadius === 'function') {
      const r = this.effectRadius || 135;
      const slow = this.effectPower || 0.45;
      const enemies = game._getNearbyInRadius(this.x, this.y, r, 'enemy', this._effectScanBuf);
      for (const raw of enemies) {
        const e = raw as { active?: boolean; applySlow?: (a: number, d: number) => void; slowFactor?: number; slowTimer?: number; frozenTimer?: number };
        if (!e || !e.active) continue;
        e.frozenTimer = Math.max(e.frozenTimer ?? 0, 1800);
        if (typeof e.applySlow === 'function') e.applySlow(slow, 2800);
        else { e.slowFactor = Math.min(e.slowFactor ?? 1, 1 - slow); e.slowTimer = Math.max(e.slowTimer ?? 0, 2800); }
      }
      ps?.damageNumber?.(this.x, this.y - 12, '❄️ 极寒冻结!', '#aaeeff');
    } else if (this.type === 'barrier' && game?.player && game.player.active) {
      const p = game.player as any;
      const gain = this.effectPower || 15;
      if (p.maxShield > 0) {
        p.shield = Math.min(p.maxShield, (p.shield || 0) + gain);
      } else if (typeof p.heal === 'function') {
        p.heal(Math.round(gain * 0.7));
      }
      if (w.grazeOverdrive && typeof w.grazeOverdrive.addEnergy === 'function') {
        w.grazeOverdrive.addEnergy(12);
      }
      ps?.damageNumber?.(this.x, this.y - 12, '💠 充能!', '#44ffee');
    } else if (this.type === 'emp' && game && typeof game._getNearbyInRadius === 'function') {
      const r = this.effectRadius || 185;
      const dmg = this.effectPower || 70;
      const enemies = game._getNearbyInRadius(this.x, this.y, r, 'enemy', this._effectScanBuf);
      for (const raw of enemies) {
        const e = raw as { active?: boolean; takeDamage?: (n: number) => void; _paralyzeTimer?: number };
        if (!e || !e.active) continue;
        e._paralyzeTimer = Math.max(e._paralyzeTimer ?? 0, 1400);
        if (typeof e.takeDamage === 'function') e.takeDamage(dmg);
      }
      if (typeof w.__clearEnemyBulletsNear === 'function') {
        w.__clearEnemyBulletsNear(this.x, this.y, r);
      }
      if (typeof game.addShake === 'function') game.addShake(4);
      ps?.damageNumber?.(this.x, this.y - 12, '⚡ 脉冲清屏!', '#ffee55');
    } else if (this.type === 'repair' && game?.player && game.player.active) {
      const p = game.player as any;
      const pct = (this.effectPower || 22) / 100;
      const healAmt = Math.max(15, Math.round((p.maxHp || 100) * pct));
      if (typeof p.heal === 'function') p.heal(healAmt);
      if (p.maxShield > 0) p.shield = Math.min(p.maxShield, (p.shield || 0) + Math.round(p.maxShield * 0.25));
      if (w.grazeOverdrive && typeof w.grazeOverdrive.addEnergy === 'function') {
        w.grazeOverdrive.addEnergy(20);
      }
      ps?.damageNumber?.(this.x, this.y - 12, '💚 应急修复 +' + healAmt, '#55ff99');
    }
  }

  draw(ctx: CanvasRenderingContext2D): void {
    if (!this.active) return;
    const flash = this._hitFlash > 0;
    const pulse = 0.5 + 0.5 * Math.sin(this._animPhase);

    if (this.type === 'crystal') {
      // 阻挡型水晶（菱形）
      ctx.save();
      ctx.translate(this.x, this.y);
      const s = this.radius;
      ctx.fillStyle = flash ? '#88ccff' : this.fill;
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.8);
      ctx.lineTo(s * 0.55, 0);
      ctx.lineTo(0, s * 0.8);
      ctx.lineTo(-s * 0.55, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = this.color;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.3)';
      ctx.beginPath();
      ctx.arc(0, -s * 0.15, s * 0.22, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (this.type === 'explosive') {
      // 高爆能量桶（八角柱体 + 脉动警示核）
      ctx.save();
      ctx.translate(this.x, this.y);
      const s = this.radius;
      ctx.fillStyle = flash ? '#ffeecc' : this.fill;
      ctx.strokeStyle = this.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 / 8) * i + Math.PI / 8;
        const px = Math.cos(a) * s;
        const py = Math.sin(a) * s;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 警示条纹与脉动核心
      ctx.fillStyle = '#221111';
      ctx.fillRect(-s * 0.55, -s * 0.16, s * 1.1, s * 0.32);
      ctx.fillStyle = pulse > 0.5 ? '#ffdd44' : '#ff5522';
      ctx.beginPath();
      ctx.arc(0, 0, s * (0.28 + pulse * 0.12), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (this.type === 'ice') {
      // 寒冰晶簇（六芒冰棱）
      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.rotate(this._animPhase * 0.12);
      const s = this.radius;
      ctx.fillStyle = flash ? '#ffffff' : this.fill;
      ctx.strokeStyle = this.color;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      for (let i = 0; i < 12; i++) {
        const a = (Math.PI * 2 / 12) * i;
        const r = i % 2 === 0 ? s : s * 0.48;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (this.type === 'barrier') {
      // 脉冲力场柱（六边形能量塔 + 呼吸护盾环）
      ctx.save();
      ctx.translate(this.x, this.y);
      const s = this.radius;
      ctx.strokeStyle = this.color;
      ctx.globalAlpha = 0.25 + pulse * 0.25;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, s * (1.15 + pulse * 0.1), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = flash ? '#ccffff' : this.fill;
      ctx.strokeStyle = this.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI * 2 / 6) * i;
        const px = Math.cos(a) * s * 0.88;
        const py = Math.sin(a) * s * 0.88;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#aaffff';
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.28, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (this.type === 'gravity') {
      // 引力畸变核（深紫旋涡 + 双轨道环）
      ctx.save();
      ctx.translate(this.x, this.y);
      const s = this.radius;
      ctx.strokeStyle = this.color;
      ctx.globalAlpha = 0.22 + pulse * 0.2;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, s * (1.35 - pulse * 0.18), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = flash ? '#eeccff' : this.fill;
      ctx.strokeStyle = this.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.78, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // 旋转轨道点
      const oa = this._animPhase * 1.4;
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(Math.cos(oa) * s * 0.52, Math.sin(oa) * s * 0.52, 2.5, 0, Math.PI * 2);
      ctx.arc(Math.cos(oa + Math.PI) * s * 0.52, Math.sin(oa + Math.PI) * s * 0.52, 2.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (this.type === 'emp') {
      // 电磁脉冲信标（旋转线圈 + 闪烁闪电核心）
      ctx.save();
      ctx.translate(this.x, this.y);
      const s = this.radius;
      ctx.strokeStyle = this.color;
      ctx.globalAlpha = 0.3 + pulse * 0.3;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, s * (1.22 + pulse * 0.14), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = flash ? '#ffffff' : this.fill;
      ctx.strokeStyle = this.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, -s * 0.9);
      ctx.lineTo(s * 0.78, -s * 0.35);
      ctx.lineTo(s * 0.78, s * 0.35);
      ctx.lineTo(0, s * 0.9);
      ctx.lineTo(-s * 0.78, s * 0.35);
      ctx.lineTo(-s * 0.78, -s * 0.35);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // 闪电核心
      ctx.fillStyle = '#ffee55';
      ctx.beginPath();
      ctx.moveTo(s * 0.08, -s * 0.48);
      ctx.lineTo(-s * 0.25, s * 0.05);
      ctx.lineTo(s * 0.02, s * 0.05);
      ctx.lineTo(-s * 0.1, s * 0.48);
      ctx.lineTo(s * 0.25, -s * 0.05);
      ctx.lineTo(-s * 0.02, -s * 0.05);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (this.type === 'repair') {
      // 应急修复舱（翠绿六边补给箱 + 脉动医疗十字）
      ctx.save();
      ctx.translate(this.x, this.y);
      const s = this.radius;
      ctx.fillStyle = flash ? '#ddffee' : this.fill;
      ctx.strokeStyle = this.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, s * 0.85, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#66ffaa';
      ctx.fillRect(-s * 0.16, -s * 0.48, s * 0.32, s * 0.96);
      ctx.fillRect(-s * 0.48, -s * 0.16, s * 0.96, s * 0.32);
      ctx.restore();
    } else {
      // 小行星 / 碎片（抖动岩石多边形）
      ctx.save();
      ctx.translate(this.x, this.y);
      ctx.beginPath();
      for (let i = 0; i < this._shape.length; i++) {
        const pt = this._shape[i];
        const px = Math.cos(pt.a) * this.radius * pt.r;
        const py = Math.sin(pt.a) * this.radius * pt.r;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fillStyle = flash ? '#c9c9c9' : this.fill;
      ctx.fill();
      ctx.strokeStyle = flash ? '#ededed' : this.color;
      ctx.lineWidth = 2;
      ctx.stroke();
      if (this.type === 'asteroid') {
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.beginPath();
        ctx.arc(-this.radius * 0.2, -this.radius * 0.15, this.radius * 0.18, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(this.radius * 0.25, this.radius * 0.1, this.radius * 0.13, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // 血条（可破坏型且受损时）
    if (!this.indestructible && this.maxHp !== null && this.hp < this.maxHp) {
      const barW = this.radius * 1.5;
      const barH = 4;
      const barX = this.x - barW / 2;
      const barY = this.y - this.radius - 10;
      ctx.fillStyle = 'rgba(255,0,0,0.8)';
      ctx.fillRect(barX, barY, barW, barH);
      ctx.fillStyle = 'rgba(0,255,0,0.8)';
      ctx.fillRect(barX, barY, barW * Math.max(0, this.hp / this.maxHp), barH);
    }
  }

  /** 只读诊断（门禁/调试用）。 */
  get hitFlash(): number { return this._hitFlash; }
  get touchCooldown(): number { return this._touchCooldown; }
  get shapePointCount(): number { return this._shape.length; }
}

// ====================================================================
//  生成器
// ====================================================================

export class ObstacleSpawner {
  readonly MAX_ACTIVE = MAX_ACTIVE_OBSTACLES;
  private _lastRepositionWave = 0;

  private game(): GameLike | undefined {
    return stgWindow().game as unknown as GameLike | undefined;
  }

  /**
   * 按波次生成障碍场。
   * @returns 实际生成数量
   */
  spawnField(waveNumber?: number, count?: number): number {
    const game = this.game();
    if (!game) return 0;
    const scenes = stgWindow().GAME_CONFIG?.SCENES as Record<string, string> | undefined;
    const gameplay = scenes?.GAMEPLAY ?? 'gameplay';
    if (game.scene !== gameplay) return 0;

    const wave = Math.max(1, Math.floor(Number(waveNumber) || 1));

    // 波次换位：每 N 波清场重刷
    if (wave >= this._lastRepositionWave + REPOSITION_EVERY_WAVES) {
      this._clearField();
      this._lastRepositionWave = wave;
    }

    let want: number;
    if (typeof count === 'number') {
      want = count;
    } else {
      want = computeSpawnCount(wave, !!game.__endlessMode);
    }

    const obstacles = game.obstacles ?? [];
    let active = 0;
    for (const o of obstacles) if (o && o.active) active++;
    const room = this.MAX_ACTIVE - active;
    if (room <= 0) return 0;
    want = Math.min(Math.max(0, Math.floor(want)), room);

    const bal = stgWindow().GAME_CONFIG?.BALANCE;
    const width = typeof bal?.CANVAS_WIDTH === 'number' ? bal.CANVAS_WIDTH : 600;

    const placements = planPlacement(want, wave, {
      width,
      existing: obstacles.filter((o) => o && o.active),
    });

    let spawned = 0;
    for (const pl of placements) {
      game.addEntity?.(new Obstacle({ x: pl.x, y: pl.y, type: pl.type }));
      spawned++;
    }
    return spawned;
  }

  /** 清场：删除场上全部障碍实体。 */
  private _clearField(): void {
    const game = this.game();
    if (!game) return;
    const obstacles = game.obstacles ?? [];
    for (let i = obstacles.length - 1; i >= 0; i--) {
      const o = obstacles[i];
      if (o && o.active) {
        o.active = false;
        if (typeof game.removeEntity === 'function') game.removeEntity(o);
      }
    }
  }

  /** 当前记录的换位波次（诊断用）。 */
  get lastRepositionWave(): number { return this._lastRepositionWave; }

  reset(): void {
    this._lastRepositionWave = 0;
  }
}

/** 全局单例（legacy 通过 window.ObstacleSpawner 访问）。 */
export const obstacleSpawner = new ObstacleSpawner();
