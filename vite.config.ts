import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

/**
 * 构建拓扑：按「首帧是否需要」分环，而不是按文件大小随便切。
 *
 * 关键约束（踩过的坑，别改回去）：
 *   legacy 模块之间有强初始化顺序依赖 —— config 必须最先执行（它设置
 *   window.GAME_CONFIG），core 依赖 config，player/bullets/enemies 依赖 core。
 *   把 config 拆到另一个 chunk 会让 core 先执行，直接报 GAME_CONFIG undefined。
 *
 * 因此切分策略是：**入口 chunk 保留所有同步执行的 legacy 初始化序列**，
 * 只把「确定不在首帧路径上」的部分独立出去。这样：
 *   - 首帧不需要等待额外请求即可进入菜单
 *   - 大体积内容表（i18n / 扩展内容）可以在菜单之后并行拉取
 *
 * 另外仍禁止对 legacy 做 manualChunks 拆分 —— 见下方注释。
 */
export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    target: 'es2020',
    cssCodeSplit: true,
    // legacy 模块之间有 window 全局 + 严格初始化顺序（config 必须最先），
    // 按模块名拆出去会让初始化顺序失效（GAME_CONFIG undefined）。
    // 所以这里不做 manualChunks —— 首帧成本改由 verify-bundle-budget 守住。
    rollupOptions: {
      output: {
        // 稳定文件名，避免每次构建都让 SW 预缓存清单变动
        chunkFileNames: 'assets/[name]-[hash].js',
        entryFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
    // 超预算由 tools/verify-bundle-budget.mjs 判失败，这里不要再只警告
    chunkSizeWarningLimit: 1500,
  },
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'manifest.json', 'favicon.ico', 'stg-mark-v6.0.2*', 'manifest-v6.0.2.json'],
      manifest: false,
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,svg,png,json}'],
        navigateFallback: 'index.html',
        // 仅预缓存同源资源，不拦截第三方脚本（避免 CF Insights / 插件导致 SW 报错）
      },
    }),
  ],
});
