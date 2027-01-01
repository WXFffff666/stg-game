import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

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
      manifest: false,
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,svg,png,json}'],
        globIgnores: ['**/404.html'],
        manifestTransforms: [async (manifest) => ({manifest: manifest.map(entry => ({...entry, revision: createHash('sha256').update(readFileSync(resolve('dist',entry.url))).digest('hex')})), warnings: []})],
      },
    }),
  ],
});
