# 星域战机 v6.0.3 · 启动与 PWA 更新稳定性（2027-01-01）

用户反馈部署后无法启动。旧版本在缺失的 JavaScript 路径上返回状态 200、JavaScript MIME 和 HTML 首页，并允许缓存一年；旧 Workbox 也会将此响应收入缓存。真实隔离浏览器复现 `Unexpected token '<'`、`window.game` 不存在、加载卡住。

## 修复

- 移除任意路径返回首页的通配规则和静态脚本强制 MIME，添加真实 404 页面。历史 `/ulw` 和既有屏幕入口仍可访问；未知静态文件不得成为长期缓存的假脚本。HTTP 不保留错误脚本，离线由已验证的 SW 缓存承担。
- 新 SW 只收录本代资源清单（SHA256）；安装时检查 MIME、实际内容、摘要及首页引用的本代哈希资源。任意不匹配则重试带恢复参数的同源URL，仍失败不影响旧可用代。
- 在线导航获取实际最新HTML；离线回退到本代已验证完整首页。只管理本应用命名缓存，保留上一代缓存供已打开的旧游戏页请求资源，其他缓存和 localStorage/IndexedDB 不受影响。
- 入口 `<script>` 资源或动态代码实际失败时，页面内无模块依赖的启动保障进行一次自动更新重试。网络不可达或更新失败保留旧SW/离线资源，25秒慢网只提示；不会自动清缓存、强制注销或无限重载。已进入战斗的旧页面不会被新worker强制刷新。

## 复验

```sh
npm ci
npm run build
npm run verify
# 测试前用已发布6.0.2 ZIP解压至 artifacts/upgrade-fixtures/v602
# 真实旧版源：git archive --format=zip 57de016 index.html sw.js js manifest.json icon.svg
# 解压到 artifacts/upgrade-fixtures/legacy
node tools/verify-upgrade-cdp.mjs
```

隔离 Windows Edge 三组迁移测试：真实6.0.2 Workbox 入口缓存污染后新版迁移及离线出航；真实历史57de016 service worker v6 向新版迁移；首次脚本真实返回200 HTML伪JS后自动恢复出航。三组保留真实测试标记，未修改用户存档。历史胜负/重开与控制专项仍独立通过浏览器验证。保留 v6.0.2 统一先锋图标。
