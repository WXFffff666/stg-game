import './styles/main.css';
import './styles/season-pass.css';
import './styles/mission-control.css';
import { startLoadingScreen } from './loading';
import { deviceProfile } from './core/DeviceProfile';
import { poolRegistry } from './pools/PoolRegistry';

// /ulw 旧路径客户端重定向: SW navigateFallback 会本地返回 index.html 掩盖服务器 301,此处确保 URL 栏离开 /ulw
if (window.location.pathname.startsWith('/ulw')) {
  window.location.replace(window.location.origin + '/');
}

// PWA manifest (avoid Vite hashing the link in index.html)
{
  const href = './manifest-v6.0.2.json';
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

/**
 * 首帧与游戏体分离。
 *
 * 背景: 全部 legacy 模块曾经是静态 import，入口 chunk 因此打成 1327 KB
 * raw / 315 KB gzip —— 浏览器必须先下载并解析全部游戏逻辑才看得到菜单，
 * 而 CF 的文件数/单文件限额远未触及（13 个文件、最大 1.3 MB）。所以真正
 * 的成本是首屏等待，不是平台限制。
 *
 * 约束: legacy 模块之间靠 window 全局按**严格顺序**初始化（config 必须最先，
 * 它设置 window.GAME_CONFIG）。因此这串初始化被打包进 src/app/runtime.ts
 * 这一个 chunk，按序执行；入口只保留加载屏 + 设备检测 + 错误处理。
 */
async function loadGameRuntime(): Promise<void> {
  const runtime = await import('./app/runtime');
  // v3.1.19：startGameRuntime 现在是异步的 —— 它要先加载 legacy 模块，
  // 而 legacy 段用动态 import 保证 GAME_CONFIG 等注入早于它们求值。
  await runtime.startGameRuntime();
}

// T38: 设备分级接入 —— detect(档位/DPR上限/默认质量) + load(持久化质量偏好)。
// 必须在渲染前完成, 以便 core.js 的 _onResize/_draw 读取 effectiveDpr()。
// 失败不崩溃: 任何环境异常均被吞掉, legacy 检测继续兜底。
try {
  deviceProfile.detect();
  deviceProfile.load();
  (window as StgWindow).deviceProfile = deviceProfile;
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

/** 组装完成后把设备档位同步进刚创建的 game 实例。 */
function syncDeviceProfileToGame(): void {
  try {
    const g = (window as StgWindow).game;
    if (!g) return;
    g.isMobile = deviceProfile.tier !== 'pc';
    g.effectsQuality = deviceProfile.effectsQuality;
    // T38-fix: core.js 的 new Game() 在动态 import 期执行, 早于 detect(),
    // 首次 _onResize() 按默认 pc 档(DPR 上限 3)背衬, 手机端画布被错误放大。
    // detect() 后强制重算画布尺寸, 使 effectiveDpr() 生效(phone<=1.5)。
    if (typeof g._onResize === 'function') {
      try {
        g._onResize();
      } catch (e2) {
        console.warn('[STG] deviceProfile re-resize failed:', e2);
      }
    }
  } catch (e) {
    console.warn('[STG] deviceProfile sync failed:', e);
  }
}

// Status panel close（纯 DOM，随入口一起注册，早于游戏体可用）
document.getElementById('btn-close-status')?.addEventListener('click', () => {
  const ui = (window as StgWindow).ui;
  ui?.closeStatusPanel?.();
});

// 启动游戏体：加载屏已显示，先让浏览器并行拉取 runtime chunk。
loadGameRuntime()
  .then(() => {
    syncDeviceProfileToGame();
    try {
      (window as StgWindow).registerLegacyPoolAdapters?.();
    } catch (e) {
      console.warn('[STG] legacy pool adapters init failed:', e);
    }
  })
  .catch((err) => {
    console.error('[STG] game runtime load failed:', err);
    (window as StgWindow & {__stgBootFailure?:()=>void}).__stgBootFailure?.();
    const loading = document.getElementById('loading-screen');
    const errorScreen = document.getElementById('error-screen');
    if (loading) loading.style.display = 'none';
    if (errorScreen) {
      errorScreen.style.display = 'flex';
      const msg = errorScreen.querySelector('.error-message');
      if (msg) msg.textContent = '资源加载失败，请检查网络后刷新重试。';
    }
  });

interface StgWindow extends Window {
  ui?: { closeStatusPanel?: () => void };
  game?: { isMobile?: boolean; effectsQuality?: string; _onResize?: () => void };
  deviceProfile?: { tier: string; effectsQuality: string };
  poolRegistry?: typeof poolRegistry;
  registerLegacyPoolAdapters?: () => boolean;
}

declare const window: StgWindow;
