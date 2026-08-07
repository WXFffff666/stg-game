import './styles/main.css';
import './styles/season-pass.css';
import { startLoadingScreen } from './loading';
import { bootstrapEngine } from './engine/bootstrap';
import { initSeasonPass } from './features/season-pass';
import { deviceProfile } from './core/DeviceProfile';
import { poolRegistry } from './pools/PoolRegistry';

// Legacy modules — config MUST be first (sets window.GAME_CONFIG)
import './legacy/config.js';
import './legacy/codex.js';
import './legacy/faction-effects.js';
import './legacy/faction-talents.js';
import './legacy/faction-weapon-mods.js';
import './legacy/homing.js';
import './legacy/upgrade-track.js';
import './legacy/core.js';
import './legacy/pool-adapters.js'; // T40: legacy 池 -> 新架构 poolRegistry 的桥接(依赖 core.js 的 window.game)
import './legacy/storage.js';
import './legacy/audio.js';
import './legacy/particles.js';
import './legacy/player.js';
import './legacy/bullets.js';
import './legacy/weapons.js';
import './legacy/enemies.js';
import './legacy/obstacles.js'; // T21: 固定障碍物系统(Obstacle + ObstacleSpawner)
import './legacy/items.js';
import './legacy/skills.js';
import './legacy/ui.js';
import './legacy/main.js';
import './legacy/secondary-factions.js'; // T36: 多流派附加系统(挂在 window.SecondaryFactionSystem)

// /ulw 旧路径客户端重定向: SW navigateFallback 会本地返回 index.html 掩盖服务器 301,此处确保 URL 栏离开 /ulw
if (window.location.pathname.startsWith('/ulw')) {
  window.location.replace(window.location.origin + '/');
}

// PWA manifest (avoid Vite hashing the link in index.html)
{
  const href = './manifest.json';
  if (!document.querySelector('link[rel="manifest"]')) {
    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = href;
    document.head.appendChild(link);
  }
}

window.addEventListener('error', (event) => {
  console.error('[STG] Uncaught error:', event.error ?? event.message);
  const err = document.getElementById('error-screen');
  const loading = document.getElementById('loading-screen');
  if (loading) loading.style.display = 'none';
  if (err) err.style.display = 'flex';
});

startLoadingScreen();

// T38: 设备分级接入 —— detect(档位/DPR上限/默认质量) + load(持久化质量偏好)。
// 必须在渲染前完成, 以便 core.js 的 _onResize/_draw 读取 effectiveDpr()。
// 失败不崩溃: 任何环境异常均被吞掉, legacy 检测继续兜底。
try {
  deviceProfile.detect();
  deviceProfile.load();
  (window as StgWindow).deviceProfile = deviceProfile;
  // 同步 legacy 字段: isMobile/effectsQuality 以 deviceProfile 判定为准
  // (core.js 运行期 _checkLowPerformance 亦会持续同步, 此处为首帧对齐)
  const g = (window as StgWindow).game;
  if (g) {
    g.isMobile = deviceProfile.tier !== 'pc';
    g.effectsQuality = deviceProfile.effectsQuality;
  }
  // T38-fix: core.js 的 new Game() 在 import 期执行, 早于本处 detect(),
  // 首次 _onResize() 按默认 pc 档(DPR 上限 3)背衬, 手机端画布被错误放大。
  // detect() 后强制重算画布尺寸, 使 effectiveDpr() 生效(phone<=1.5)。
  // 守卫兜底: 方法缺失/异常不崩溃。
  if (g && typeof g._onResize === 'function') {
    try {
      g._onResize();
    } catch (e2) {
      console.warn('[STG] deviceProfile re-resize failed:', e2);
    }
  }
} catch (e) {
  console.warn('[STG] deviceProfile init failed, falling back to legacy detect:', e);
}

// T40: 新架构对象池注册表接线 —— 挂载全局 poolRegistry(性能面板 main.js:3061
// 的 poolRegistry 分支依赖 window 全局), 并把 legacy 对象池桥接注册进去,
// 使面板池统计从旧回退变为注册表真实数据。失败不崩溃(面板自动回退旧逻辑)。
try {
  (window as StgWindow).poolRegistry = poolRegistry;
} catch (e) {
  console.warn('[STG] poolRegistry mount failed:', e);
}
try {
  (window as StgWindow).registerLegacyPoolAdapters?.();
} catch (e) {
  console.warn('[STG] legacy pool adapters init failed:', e);
}

bootstrapEngine();
initSeasonPass();

// Status panel close
document.getElementById('btn-close-status')?.addEventListener('click', () => {
  const ui = (window as StgWindow).ui;
  ui?.closeStatusPanel?.();
});

interface StgWindow extends Window {
  ui?: { closeStatusPanel?: () => void };
  game?: { isMobile?: boolean; effectsQuality?: string; _onResize?: () => void };
  deviceProfile?: { tier: string; effectsQuality: string };
  poolRegistry?: typeof poolRegistry;
  registerLegacyPoolAdapters?: () => boolean;
}

declare const window: StgWindow;
