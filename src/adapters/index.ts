/**
 * ============================================================================
 * src/adapters —— 新旧架构兼容层（Adapter Contract）
 * ============================================================================
 *
 * 【为什么存在】
 *   stg-game 正处于「legacy 全局（window.*）」→「新 TS 模块（src/core、src/data、
 *   src/systems、src/ui）」的迁移期。迁移期间游戏必须持续可玩，因此旧代码
 *   （src/legacy/*.js 经由 main.ts 顺序 import）照常运行，window.* 全局照旧可用。
 *
 * 【契约（Adapter Contract）】
 *   1. 迁移期 window.* 全局照旧可用：本层不删除、不修改任何旧全局；
 *      旧模块仍通过 main.ts 导入，游戏行为与迁移前完全一致。
 *   2. 每迁移一个系统，其 window.* 导出重定向到新模块：
 *      某个系统迁移完成后，由新模块（或其接入点）调用 installGlobal() /
 *      installGlobalForce()，把同名全局指向新实现；旧实现不再被读取。
 *   3. 全部迁移完成后（T37）：删除 src/legacy 与 monkey-patch 层，删除本
 *      兼容层，main.ts 改为纯新模块装配；届时 window.* 全局仅作浏览器
 *      调试入口保留（可选）。
 *
 * 【不变量】
 *   - 兼容层不得修改 src/legacy/、main.ts、package.json；
 *   - 兼容层不引入 npm 依赖；仅使用标准 TS/DOM 类型；
 *   - 兼容层自身不被 main.ts 导入（本轮不接线），仅由新模块侧引用。
 *
 * ============================================================================
 * Adapter 映射表（旧全局 → 新模块）
 * ============================================================================
 * | 旧全局（window.*）        | 来源（legacy）        | 新模块（迁移目标）                 | 状态   |
 * |---------------------------|-----------------------|------------------------------------|--------|
 * | game                      | core.js               | src/core/GameLoop + systems        | TODO   |
 * | eventBus                  | core.js               | src/core/EventBus                  | TODO   |
 * | ObjectPool                | core.js               | src/core/ObjectPool                | TODO   |
 * | EventEmitter              | core.js               | src/core/EventBus                  | TODO   |
 * | GAME_CONFIG               | config.js             | src/data（见 game-config.ts）      | T15    |
 * | audio                     | audio.js              | src/core/AudioSystem               | TODO   |
 * | ParticleSystem / Particle | particles.js          | src/systems/ParticleSystem         | TODO   |
 * | WeaponManager             | weapons.js            | src/systems/WeaponSystem           | TODO   |
 * | SkillManager              | skills.js             | src/systems/SkillSystem            | TODO   |
 * | Bullet / BulletPatterns   | bullets.js            | src/systems/BulletSystem           | TODO   |
 * | Enemy / WaveSpawner       | enemies.js            | src/systems/EnemySystem            | TODO   |
 * | Obstacle / DamageZone     | enemies.js            | src/systems/EnemySystem            | TODO   |
 * | Destructible              | enemies.js            | src/systems/EnemySystem            | TODO   |
 * | EventManager              | enemies.js            | src/systems/EventSystem            | TODO   |
 * | HomingTargetManager       | homing.js             | src/systems/HomingSystem           | TODO   |
 * | homingTargets             | homing.js             | src/systems/HomingSystem           | TODO   |
 * | UpgradeTrack              | upgrade-track.js      | src/systems/UpgradeSystem          | TODO   |
 * | CodexProgressManager      | codex.js              | src/systems/CodexSystem            | TODO   |
 * | FactionEffects            | faction-effects.js    | src/systems/FactionSystem          | TODO   |
 * | FactionTalents            | faction-talents.js    | src/systems/FactionSystem          | TODO   |
 * | FACTION_BULLET_MODS       | faction-weapon-mods.js| src/data（武器改造数据）           | TODO   |
 * | ui                        | ui.js                 | src/ui                             | TODO   |
 * | getWeaponSlotCap 等工具   | main.js               | 随各系统迁移内联，不再挂全局       | TODO   |
 * | _getInRunGold 等私有钩子  | main.js               | 迁移完成后删除（monkey-patch 层）  | T37    |
 * ============================================================================
 */

/**
 * 写入浏览器全局（window.*）。
 *
 * 带「已存在守卫」：若同名全局已被旧实现（legacy）占用，默认跳过写入并输出
 * 警告——迁移期以旧实现为准，保证游戏持续可玩；新模块接入某系统后，应显式
 * 调用 `installGlobal(name, value, { force: true })` 完成重定向。
 *
 * @param name  全局名（如 'game'、'ui'、'GAME_CONFIG'）
 * @param value 新模块的导出对象
 * @param options.force 为 true 时覆盖已存在的旧全局（迁移重定向用）
 * @returns 是否实际写入了 window
 */
export function installGlobal(
  name: string,
  value: unknown,
  options: { force?: boolean } = {},
): boolean {
  const target = globalThis as Record<string, unknown>;
  if (name in target) {
    if (options.force) {
      // 迁移重定向：旧实现已被新模块取代，允许覆盖
      console.warn(`[adapter] 覆盖已存在的全局 window.${name}（迁移重定向，旧实现下线）`);
      target[name] = value;
      return true;
    }
    console.warn(
      `[adapter] 全局 window.${name} 已存在，跳过写入（迁移期旧实现优先，保持游戏可玩）；` +
        `如需重定向请使用 installGlobal('${name}', value, { force: true })`,
    );
    return false;
  }
  target[name] = value;
  return true;
}

/**
 * 读取浏览器全局（window.*），不存在时返回 undefined。
 *
 * @param name 全局名
 */
export function getGlobal<T = unknown>(name: string): T | undefined {
  return (globalThis as Record<string, unknown>)[name] as T | undefined;
}
