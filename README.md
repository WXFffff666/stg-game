# 🎮 星域战机 (Star Domain STG)

> HTML5 Canvas 弹幕飞行射击游戏 | 无尽波次 | 87流派 × 200+技能 × 50+武器 × 融合系统

[![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-HTML5-orange.svg)]()

🕹️ **在线试玩**: [https://game1.the37777777.top](https://game1.the37777777.top)

**当前版本：v6.0.4（星航机库 · 正式站离线重定向修复）**：TypeScript + Vite 全量重构 + 引擎性能重构（单 RAF 主循环 / 空间网格 / 设备分级），Cloudflare Pages 纯静态部署。

---

## 2027-01-01 · 6.0.4 生产离线补丁

- 正式站 `/index.html` 重定向到 `/` 后缓存响应带 redirected 标记，Chromium 离线导航可能拒绝。以根路径正确取得本代首页并构造独立离线 HTML 响应，不影响实时在线游戏。
- [v6.0.4 变更与补测](docs/RELEASE-v6.0.4.md)

## 2027-01-01 · 6.0.3 启动维护

- 修复旧缓存将 HTML 当作 JavaScript 的启动故障，静态资源缺失返回真正 404；入口独立恢复，不清理用户游戏存档。
- 在线优先最新首页，离线保留经过 SHA256 校验的完整游戏资源；安全迁移既有 PWA 缓存。
- [v6.0.3 变更与旧缓存实测](docs/RELEASE-v6.0.3.md)

## 2027-01-01 · 6.0.2 图标维护

- 浏览器标签、苹果主屏幕、PWA 安装图标均使用新原创先锋战机剪影，与星航机库一致。新版本文件名避免旧图标缓存，旧 URL 保持兼容。
- [v6.0.2 变更与验证](docs/RELEASE-v6.0.2.md)

## 2027-01-01 · 6.0.1 操控维护

- 修复战斗按 B 商店打开后立即关闭、Esc 关闭界面却额外暂停，以及长按 P/F/B 等重复触发。
- 切换浏览器页面自动暂停；尺寸重排保持按键和相对拖动，真正暂停时释放指针捕获。
- 鼠标/触控跟随按实际帧时间计算，在 60/120/144Hz 保持相近响应；继续保留 6.0.0 的三端布局、玩法及存档。
- [v6.0.1 变更与测试](docs/RELEASE-v6.0.1.md)

## 2027-01-01 · 星航机库

- 原创深空机库界面、战斗/档案分区、真实 HUD 任务提示、友机与敌机方向识别增强。
- 快速出航直接使用既有先锋战机、攻速流和默认武器，在第三波引入首领，成功击破即任务完成、有独立胜利结算与一键重试；自选出战保留战机、流派、天赋、武器全部流程。
- WASD / 方向键按住移动；鼠标跟随光标；触屏相对拖动，不再首次按下吸附到指尖；支持多指操作中的主指锁定。
- 切走窗口自动暂停、重开不重复包裹无尽敌机逻辑；完整保留现有存档/图鉴/排行榜/赛季通行证。
- 竖屏、横屏、平板、电脑适应安全区与可滚动菜单；角色滑动栏、116 个现有流派（运行时含扩展）的分组内搜索、清晰触控 HUD，不要求下载外部素材。

[v6.0.0 完整更新记录及实测边界](docs/RELEASE-v6.0.0.md)

## 🎯 游戏特色

### 87 种流派
每个流派拥有核心被动、3 个专属技能、终极被动；缺失配置的流派会在运行时自动补全。

### 天赋树（3 通用 + 2 流派专属）
- **战斗 / 生存 / 功能** 三条通用主干
- **流派攻击链 / 流派终极链** 随所选流派变色联动

### 武器升级与融合
- 重复选择同一武器可升级至 **Lv.8**（里程碑 3/5/8）
- 两把武器材料等级 ≥ **Lv.3**（`requiredLevel` 3）消耗融合核心可融合进化
- 技能融合、商店/波次奖励/升级三选一 统一升级轨道
- 内置**图形化融合合成表**（见下）：配方可查、可高亮、可预览

### 融合合成表（v3 新增）
- 局内按 **`F`** 打开「🔮 融合合成表」（`F`/`ESC` 关闭）
- **查询**：按武器/技能分栏展示全部配方（材料 → 结果、名称、描述、缺失条件）
- **高亮可合成**：材料等级达标且持有融合核心的配方标记「可合成」，已融合的标记「已融合」，条件不足的显示红色缺项清单
- **点击合成**：点「合成」先弹出**结果预览确认**，确认后才执行融合；融合后界面即时刷新
- 融合要求：两种材料等级 ≥ **requiredLevel 3**，且消耗 **1 融合核心**（部分配方额外消耗融合剂）
- 融合核心获取：局内商店购买（150 金币）+ **Boss 击杀保底直给**

### 多流派附加（v3 新增）
- 一架飞机不再只属于一个流派：本局内可付出代价把其他流派**附加**到当前飞机
- **解锁双路径**（任一达成即可）：大额金币（2 万 / 4 万 / 8 万）或本局 Boss 击杀数（3 / 6 / 9）
- 最多附加 3 个流派；附加流派的被动效果按 **×0.5 衰减**叠加到玩家身上，仅叠加、绝不覆盖主流派

### 掉落直给（v3 新增）
- 击杀敌人**直接发放金币与经验**，不再生成掉落物（GoldCoin / XP 经验球 / 磁铁已全面移除）
- 金币 = 击杀基准 × 波次增长系数；经验随击杀直接结算
- 无掉落捡拾：经济链路更短，也消除了掉落实体/磁铁的系统开销

### 赛季通行证（v2 新增，100% 免费）
- 主菜单「赛季通行证」入口
- 对局结束自动结算赛季经验
- 无付费、无内购，纯本地进度

### 性能优化（v3，引擎重构）
- **单 RAF 主循环**：新 `GameLoop` 单一 requestAnimationFrame 自链，防叠加、dt 钳制、异常隔离
- **可观测对象池**：`ObjectPool` 泛型池 + acquire/release 契约 + active/idle/created/dropped 统计
- **统一生命周期**：`Entity` 基类协议（category/active/drawLayer/update/draw），`PoolRegistry` 统一注册
- **空间网格全相位**：16×24 网格查询覆盖碰撞、AOE、连锁、反向寻敌全部相位
- **反向寻敌场（flow-field）**：12×18 场每 2 帧重建（O(敌数×9)），追踪弹 O(1) 读场，替代逐弹扫描
- **设备分级 + DPR 上限**：PC/平板/手机三档，DPR 上限 3 / 2 / 1.5，高分屏像素成本封顶
- **预测降档**：FPS 滑动窗口低于阈值 2s 自动降特效档，恢复后回档，替代"卡 3 秒才降级"
- **性能监控面板（默认关闭）**：设置中开启或按 **`F2`** 切换，实时显示帧率 / update·draw 耗时 / 实体与池统计
- 保持既有：HUD 值缓存差量更新、BGM 前瞻调度降载、Vite 代码分包
- **无尽模式有界成长**：30 波后改用平滑、封顶的难度/生命成长和刷怪加速，敌人数量仍受场上上限约束，避免指数膨胀把长局变成常驻怪潮
- **实体上限安全回收**：粒子、普通敌机或弹幕达到上限而被拒收时，清理状态并归还对应对象池；满载时粒子效果提前跳过
- **战场背景修复**：星空背景在清屏后、实体绘制前绘制，战斗场景可见渐变星空，不再被主循环每帧擦除
- **背景渐变缓存**：星空底色渐变按画布高度缓存复用，`resize` 后自动重建；长局不再每帧分配 `CanvasGradient`
- **HUD 高频刷新瘦身**：HP 颜色、低血量警告、武器冷却均改为分段/百分比缓存，同值不写 DOM；武器冷却计算从每 tick 新建闭包改为方法 + 每 tick 射速缓存
- **武器冷却可见**：武器槽冷却遮罩改为增量同步（原先每 3 帧重建时被删除，冷却动画实际不可见）

### 敌人系统
- 58+ 敌人类型（基础配置 59 项 + 内容扩展新敌）、12 类 BOSS 模板
- 首领按威胁机制使用专属舰体轮廓（重装、虚空、暗影、元素、虫巢、时间等），不再回退到普通小战机外形
- Guardian、Summoner、Titan、Colossus、Fortress、Hive 已增加专属 Canvas 轮廓；隐形战机保留可追踪的淡轮廓，同时正确叠加隐身透明度
- 分裂者、神射手、飞行蜂群、定时炸弹不再借用通用绘制函数，各有可辨识的专属轮廓（分裂舱段 / 长轨炮管与瞄准环 / 三机纵列振翅 / 引信刻度环）
- 波次制：每 5 关精英波，每 10 关 BOSS；固定障碍物（陨石/水晶/残骸）参与战场
- HUD 波次公告与进度条已接入实际波次生成器（此前因全局引用缺失而静默失效），精英词缀系统也按波次正常触发
- 精英词缀（13 种：狂暴/护盾/分裂/吸血/传送/反射/治愈/光环/再生/迅捷/坚韧/易爆/幽灵）按配置权重加权抽取，不再是等概率；5 波起与精英波触发，每个敌人最多 2 个且不重复
- 词缀按威胁语义分形，仅凭外形即可判断应对方式：进攻=上三角、防御=方框、自身回血=单十字、群体治愈=三叉环、吸血=斜叉下钩、威胁=菱形、位移=双弧、分裂=双三角、增益=同心环；指示器跟随敌人透明度，隐身单位不会被标记暴露


---

## 🚀 快速开始

### 开发

```bash
npm install
npm run dev
# 浏览器打开 http://localhost:5173
```

### 构建与校验

```bash
npm run verify   # 39 个脚本串行回归（数据/性能/设备/玩法/词缀/长局负载一致性）
npm run build    # 输出 dist/
npm run preview  # 预览 dist/
npm run smoke    # 真机浏览器压测（本机 Chrome + CDP，需先 preview）
```

`npm run smoke` 会跑完整流程：加载 → 角色/流派/天赋/武器 → 战斗 → 词缀验证 →
13 种词缀图案取样 → 40 秒高负载压测（真实注入混合敌机至同屏 90），
并输出 `artifacts/affix-glyphs.png` 供肉眼复核。

`npm run verify` 中的长局项默认仿真到第 60 波；可用
`node tools/verify-endless-load.mjs --waves 120` 加长压力区间。

### 本地静态服务（构建后）

```bash
npm run build
npm run preview   # 预览 dist/，默认 http://localhost:4173
```

---

## 🎮 操作说明

| 操作 | 按键 |
|------|------|
| 移动战机 | 鼠标移动 / 触摸滑动 |
| 射击 | 自动 |
| 暂停/恢复 | `P` 或 `ESC` |
| 全屏切换 | `F11`（局内 `F` 为融合合成表） |
| 融合合成表 | `F`（局内） |
| 聚焦武器 | `1`-`6`（该武器射速 +30%；再次按下取消；可点击 HUD 武器槽） |
| 使用一次性道具 | `Q` / `E` / `7` / `8` / `9` |
| 战斗商店 / 状态面板 | `B` / `C` |
| 性能监控面板 | `F2`（默认关闭） |
| 选择技能 | 点击技能卡片 |

---

## 📁 项目结构（v3）

```
stg-game/
├── index.html              # 精简 HTML 壳（DOM + Vite 入口）
├── package.json
├── vite.config.ts
├── tsconfig.json
├── public/
│   ├── manifest.json       # PWA 清单
│   ├── icon.svg
│   └── _headers            # Cloudflare Pages 缓存头
├── src/
│   ├── main.ts             # 入口：样式、legacy 模块、引擎补丁、设备分级接入
│   ├── loading.ts
│   ├── core/               # 新架构骨架（v3）
│   │   ├── GameLoop.ts     # 单一 RAF 主循环（防叠加/dt 钳制/异常隔离）
│   │   ├── DeviceProfile.ts# 设备分级（三档 + DPR 上限 + FPS 降/回档）
│   │   ├── Renderer.ts     # 渲染降负（状态缓存/分桶分层/渐变缓存）
│   │   ├── EventBus.ts / Time.ts
│   ├── pools/              # 可观测对象池（acquire/release + 统计）
│   │   ├── ObjectPool.ts
│   │   └── PoolRegistry.ts
│   ├── entities/Entity.ts  # 统一实体生命周期协议
│   ├── data/               # 类型化数据层（config.js 机械迁移，verify-data 比对）
│   ├── adapters/           # legacy GAME_CONFIG 与新数据聚合的兼容层
│   ├── engine/
│   │   ├── balance.ts      # 平衡参数补丁
│   │   └── bootstrap.ts    # 性能启动补丁
│   ├── features/
│   │   └── season-pass.ts  # 免费赛季通行证
│   ├── styles/
│   │   ├── main.css
│   │   └── season-pass.css
│   └── legacy/             # 游戏逻辑（原 js/，19+ 个模块）
│       ├── config.js       # 数据配置
│       ├── core.js         # 引擎循环/碰撞/Canvas
│       ├── main.js         # 集成入口
│       ├── obstacles.js    # 固定障碍物系统（v3）
│       ├── secondary-factions.js # 多流派附加（v3）
│       └── …
├── tools/
│   ├── verify-*.mjs        # 36 个 verify 脚本（含 verify-data/device/recalc 等）
│   └── validate-factions.js
└── wrangler.toml             # Cloudflare Pages 本地预览（可选）
```

> **注意**：v1 的 `js/` 与根目录 `sw.js` 已移除。Service Worker 由 `vite-plugin-pwa` 在构建时生成至 `dist/sw.js`。

---

## 🛠️ 技术栈

| 层级 | 技术 |
|------|------|
| 构建 | TypeScript 5 · Vite 6 · vite-plugin-pwa |
| 运行时 | HTML5 Canvas 2D · Web Audio API · localStorage |
| 部署 | Cloudflare Pages（纯静态 `dist/`，无 Worker） |
| 游戏逻辑 | `src/legacy/*.js`（数据/池/循环逐步迁移至 `src/data` + `src/core` + `src/pools`） |

---

## 📊 游戏数据

| 类别 | 数量 |
|------|------|
| 流派 | 87（配置驱动，部分自动补全） |
| 技能 | 200+ |
| 武器/弹道 | 50+ |
| 融合配方 | 45（武器 35 + 技能 10，部分消耗融合剂） |
| 敌人类型 | 58+（基础 59 项，含 12 类 BOSS；内容扩展另加 22 种新敌） |
| BOSS | 12 类模板（波次轮换） |

---

## ✅ 功能迁移清单

| 功能 | 状态 |
|------|------|
| 主菜单 / 开始游戏 | ✅ |
| 每日挑战 / 无尽 / 挑战模式 | ✅ |
| 角色选择 / 天赋树 | ✅ |
| 图鉴 / 元商店 / 排行榜 | ✅ |
| 设置 / 重置数据 | ✅ |
| 对局 HUD / 暂停 / 局内商店 | ✅ |
| 升级三选一 / 波次商店 | ✅ |
| 武器融合 / 背包 | ✅ |
| 教程 / 倒计时 | ✅ |
| 结算 / 分享 | ✅ |
| 赛季通行证（免费） | ✅ v2 新增 |
| 融合合成表（可查询/高亮/预览） | ✅ v3 新增 |
| 多流派附加（金币/Boss 解锁，×0.5 衰减） | ✅ v3 新增 |
| 掉落直给（击杀直接发放金币经验） | ✅ v3 新增 |
| 固定障碍物 / 多怪种多方向波次 | ✅ v3 新增 |
| 设备分级（DPR 上限）/ 预测降档 | ✅ v3 新增 |
| 性能监控面板（默认关闭，F2/设置开启） | ✅ v3 新增 |
| PWA 离线缓存 | ✅ Workbox |
| 性能补丁（导弹/碰撞/HUD） | ✅ |
| 回放 / 成就 / 每日任务扩展 | ⏳ 后续迭代 |

运行 `npm run verify`（36 个脚本）可自动检查模块、DOM、赛季钩子、目录结构、数据一致性（`verify-data`）、性能、设备分级与聚焦射击断言。

---

## 🌐 Cloudflare Pages 部署（推荐）

> v3 是 **Vite 项目**，必须先 `npm run build` 生成 `dist/`，**不能只上传仓库根目录**。  
> 若控制台出现 `main.ts` MIME 为 `video/mp2t`，说明部署了源码而非 `dist/`。

### 在 CF 控制台连接 GitHub（无需 GitHub API Token）

1. [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**
2. 选择仓库 `WXFffff666/stg-game`
3. 构建设置：

| 配置项 | 值 |
|--------|-----|
| Production branch | `master` |
| Framework preset | **Vite**（或 None） |
| Build command | `npm ci && npm run build` |
| Build output directory | **`dist`** |
| Environment variable | `NODE_VERSION` = `20` |

4. **Save and Deploy**，等构建日志显示成功

5. 自定义域名：项目 → **Custom domains** → 添加 `game1.the37777777.top`

### 手动上传（不连 Git）

```bash
npm install
npm run build
```

CF → **Upload assets** → 只拖入 **`dist` 文件夹里的内容**（含 `index.html`、`assets/`、`sw.js`）。

### 本地 Wrangler 上传

```bash
npm run build
npx wrangler login
npx wrangler pages deploy dist --project-name=stg-game
```

### 上线地址规范化

- 线上规范地址为 **https://game1.the37777777.top**（根路径）
- 旧链接 `.../ulw` 及 `.../ulw/*` 会由 `public/_redirects` 中的 301 规则自动跳转回根路径
- 若部署后自定义域名仍显示子路径（如 `/ulw`），请在 CF 控制台确认自定义域名绑定的是 **stg-game 项目本身**（而非带路径的项目）

#### 部署后验证（301 跳转冒烟）

- 浏览器访问 `https://game1.the37777777.top/ulw` → 应 301 到 `https://game1.the37777777.top/`（根路径）并正常进入游戏
- 访问 `https://game1.the37777777.top/ulw/something` → 同样 301 回根路径，不出现 404
- 确认方式：DevTools → Network 面板查看首个响应状态码为 `301`、`Location` 指向根路径；或直接访问旧书签确认自动跳转
- 若未跳转：确认 `public/_redirects` 已随构建进入 `dist/`（`dist/_redirects` 存在），且部署的是 `dist` 目录而非源码

### 故障排查

| 现象 | 原因 | 解决 |
|------|------|------|
| `main.ts` MIME `video/mp2t` | 部署了源码 | 输出目录改为 **`dist`** |
| 界面无样式、按钮无效 | JS/CSS 未加载 | 同上，确认构建成功 |
| `kaspersky-labs.com` 404 | 杀毒插件注入 | 可忽略，或换浏览器试 |
| `cloudflareinsights` blocked | 广告拦截插件 | 可忽略 |

---

## 📝 License

MIT

---

**Enjoy the bullet hell! 🎆**
