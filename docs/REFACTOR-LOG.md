# REFACTOR-LOG：星域战机 (Star Domain STG) 重构阶段日志

> 日志用途：每次重构阶段记录"改了哪些文件 / 为什么改 / 怎样验证 / 当前风险 / 下一步"。
> 模板要求：五要素模板（见下）。每条记录独立成节，追加到本文件末尾。
> 基线状态：见文末「基线记录」（首次审计时 `npm run build` 与 `npm run verify` 的实际退出码）。

---

## 五要素模板

```
## [日期] [阶段名] [改了什么的一句话标题]

### 改了哪些文件
- 文件路径:行号 — 具体改动说明（增/删/改）

### 为什么改
- 关联审计项（REFACTOR-AUDIT.md 编号）/ 触发现象 / 用户诉求

### 怎样验证
- 验证命令与预期退出码
- 手工/自动验证动作与通过标准
- 证据（日志片段 / file:line）

### 当前风险
- 残留风险与缓解

### 下一步
- 下一动作（对应审计第 6 节迁移阶段）
```

---

## [2026-08-07] P0 基线冻结：审计前快照

### 改了哪些文件
- 无（本次为纯审计，未改任何 `src/`、`README.md`、`package.json`，未执行 git 操作）
- 新增文档：`docs/REFACTOR-AUDIT.md`、`docs/REFACTOR-LOG.md`

### 为什么改
- 重构前置：先冻结当前"能构建、能通过 verify"的基线，作为后续每个阶段回归对照。
- 依据：REFACTOR-AUDIT.md 第 2 节（死亡螺旋根因）与第 6 节（迁移顺序 P0）。

### 怎样验证
- `npm run build`（= `tsc --noEmit && vite build`）：**退出码 0**，构建成功
  - 产物：`dist/index.html`、`assets/index-*.js`（1,275.10 kB，gzip 302.63 kB）、`assets/index-*.css`（75.60 kB）、`sw.js`、`workbox-*.js`
  - vite 警告（非错误）：主 chunk > 500 kB，提示拆包
- `npm run verify`（= 18 个 `tools/verify-*.mjs` 串行 `&&`）：**退出码 0**，全部 PASS
  - 已执行脚本数：18 / 18（verify-responsive、verify-migration、verify-content-ext、verify-faction-bullet-mods、verify-skills、verify-content-new、verify-dodge、verify-perf、verify-i18n、verify-catalysts、verify-active-items、verify-bulletcount、verify-bulletcaps、verify-shop-afford、verify-bossbar-audio、verify-char-select、verify-hazard、verify-blind）
  - 失败项：0
  - 抽样输出：`Perf verification passed`（7 处每帧 O(n) 扫描已节流）、`Migration verification passed`（19 模块齐全）、`Bullet caps verification passed`、`Hazard verification passed`、`✅ 全部通过 (blind 弱化)`
- 说明：`npm run verify` 在当前环境完整运行 18 个脚本，未出现环境阻断；未假装通过。

### 当前风险
- 基线虽绿，但 verify 均为 grep/正则断言，无法发现性能/内存/行为退化（REFACTOR-AUDIT.md 第 3 节第 5 条）。
- 已确认审计期文件在读取过程中被外部进程增量改动（skills.js 行数 11501→11503、core.js 1394→1370、checkCollisionWithGrid 已消失、_applyTempStatMod 已注册 _activeTimers、pendingRemove 已改为先 flush）。本日志以"最后一次读取时的磁盘状态"为准，后续阶段需以 git diff 重新核对基线。

### 下一步
- 进入 P1 数据层迁移（REFACTOR-AUDIT.md 第 6 节）：`data/config.ts`、`data/skills.ts` 等类型化迁移。
- 迁移前先对 config.js / skills.js 建立行号快照，防止外部改动干扰。

---

## 基线记录（首次审计，2026-08-07）

| 命令 | 退出码 | 结果 |
|---|---|---|
| `npm run build` | **0** | ✅ 通过（tsc --noEmit + vite build；1 个 chunk 体积警告，非失败） |
| `npm run verify` | **0** | ✅ 通过（18/18 脚本 PASS，0 失败） |

环境备注：
- 平台 win32 / PowerShell 5.1；`npm` 需经 `cmd /c "npm.cmd ..."` 调用（npm.ps1 被执行策略拦截，非脚本失败）。
- Node v24.17.0（`node --version` 实测）。
- `npm run verify` 完整跑完 18 个脚本，未因环境问题中断；若后续阶段新增脚本请同步更新此表。
