# 星域战机 v6.0.4 · 生产离线重定向补丁（2027-01-01）

在 v6.0.3 已正式上线的在线游戏、真实404、旧缓存故障修复基础上，生产离线实测发现 Cloudflare Pages `/index.html` 重定向至 `/`。已缓存的 HTML 响应 `redirected=true`，Chromium 从 Service Worker 返回该响应进行离线 navigation 时拒绝（`net::ERR_FAILED`）。同一生产浏览器在线刷新正常，缓存完整20条。

- 安装阶段直接取本代根路径首页，仍验证本代入口和 SHA256 静态资源。
- 离线回退将已验证的 HTML 字节包装为独立响应，移除旧重定向和已解码的传输压缩头。另保留可能同时进行的其他安装缓存，完成标记后才清理过旧已完成代，防止并发升级误删除新SW缓存。既有数据、控制、任务及图标不变。
- 升级夹具现在模拟真实 `/index.html` 308，并特意把真实 redirected 首页写入隔离应用缓存后断网，复验在线修复及离线出航。

构建：`npm ci && npm run build`；验证：`npm run verify`、`node tools/verify-upgrade-cdp.mjs`。旧历史SW及6.0.2夹具准备见 [v6.0.3](RELEASE-v6.0.3.md)。

## 本地真实浏览器验收

四组独立 Windows Edge 实测通过：6.0.2 旧 Workbox 入口200伪JS故障迁移（含人工写入合法但 redirected 的缓存HTML后断网出航）、57de016 真实历史SW迁移、6.0.3真实发行包在308环境中复现离线失败到6.0.4接管后20条已验证资源＋断网刷新出航、一次真实伪JS网络响应自动恢复。测试按浏览器实际 worker 消息中的版本摘要和完整资源数量确认接管，存档测试标记和无关 Cache 均保留。
