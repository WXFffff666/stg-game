# 星域战机 v6.0.2 · 星航先锋标识（2027-01-01）

此前标签页仍使用黑底火箭 emoji。此版从 6.0.1（16ec095）继续，**只更新识别图标、图标缓存与 PWA 资源**，不改动战斗、界面玩法、存档或部署域名。

- 原创深蓝色底、薄荷色尾焰与亮色先锋机，延续机库的星空配色和机体轮廓；16/32px 简洁可辨，SVG 不依赖字体或系统 emoji。
- ICO 支持多个尺寸；32px PNG、SVG、180px Apple touch icon、192/512px 安装图标，以及带安全区的 maskable 512px 共同使用同一标识。旧 URL (`icon.svg`、`icon-192.png` 等) 保留兼容。
- 页面和 PWA manifest 引用版本化的新 URL 以避开浏览器旧图标缓存，manifest 保持既有 `start_url`、显示方式及方向，明确与旧默认 start URL 一致的应用 ID；所有新资源纳入离线预缓存。

## 验证

```sh
npm ci
npm run build
npm run verify
npm run preview -- --host 127.0.0.1 --port 4173
# 另开终端
node tools/verify-brand-cdp.mjs http://127.0.0.1:4173/
```

测试从 Windows Edge 独立浏览器上下文确认实际标签链接、Apple/PWA manifest、返回内容类型、光栅/ICO 字节一致（SVG/JSON 文本比较归一 Windows 与 Linux 换行）、图片解码像素与 maskable 尺寸，并进入真实快速出航。未在物理手机上安装 PWA；既有系统主屏幕快捷方式图标更新时间由系统控制。需要重画资源时使用 `python tools/generate-brand-icons.py`（Pillow），普通构建无需 Python。
