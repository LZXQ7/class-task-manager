# Stage 4C 执行进度（后端 12 合 1 核心热单体与消 16 份 common 副本 · 1.0.9.51）

> 本文档为 Stage 4C（2026-12-14 · 1.0.9.51）历史进度存档，所列任务已全部完成；当前主线状态见 `HANDOFF.md`【主线状态】（版本号以其为准，此处不写死）。

## 任务 0 开工回执（2026-12-14）
- 基线核对：`main = origin/main = e9dceee`（`1.0.9.50`），已派生独立分支 `autoloop/feat-20261214-1700`；全量门禁 **174 通过 / 0 失败（263 规则 / 6,487 断言 / 1,385 变异）**；本地/远端均无 `v1.0.9.51` tag。
- 理解目标：新建 12 合 1 `cloudfunctions/core/`（路由 12 模块 + `bootstrap` 单鉴权聚合，0 复制，禁入 4 模块）与 `scripts/build-core.js`，消灭源码树 16 份 `cloudfunctions/*/common/` 物理副本（净删 ≥68,000 行），升级 `sync-common.js` 与关联门禁，前端 `request.js` 接入默认关闭的双轨灰度与 `41001`/`-504002` 无感回退。
- 执行顺序：① 迁出 `admin-web/common/` 2 私有文件、消 16 份副本、补本地回退并无损升级 12+ 门禁 → ② 升级 `guard.js` 并新建 `cloudfunctions/core/` 与 `scripts/build-core.js` → ③ 改造前端 `request.js`/`api.js`/`pages/home/index.js`、新建 `check-core-monolith.js`（红→绿自证）并扩 `bench-perf.js` (K8) → ④ 升版 `1.0.9.51`、全量门禁 + `wcsc` + 后台与小程序双录屏独立验收 → ⑤ 提交切回 `main` 并派 `miniprogram.sync_main`。
- 最大风险：`admin-web/common/` 含 2 份非真源私有文件须先迁至 `lib/`；既有静态门禁与沙盒 stub 依赖 `require('./common/...')` 字面量，须用零侵入 `../common/` 回退机制保护门禁锚点不缩水。

## 实时进度
- [x] 任务 0：基线核验、落盘 `TASK_BRIEF-Stage4C-CoreMonolith.md`、派生分支 `autoloop/feat-20261214-1700`
- [x] 任务 1：迁 `admin-web` 2 私有文件至 `lib/`、消 16 份 `common/` 副本（净删 68,435 行）、补 16 云函数本地回退、升级 `sync-common.js` 与全部关联门禁
- [x] 任务 2：升级 `guard.js` Symbol 单鉴权复用，新建 `cloudfunctions/core/`（12 模块 + `bootstrap`）与 `scripts/build-core.js`（自检全绿，源码 840 KB）
- [x] 任务 3：前端 `request.js`/`api.js`/`pages/home/index.js` 双轨灰度与回退接线、新建 `scripts/check-core-monolith.js`（45/0 + 6 组变异 + 实盘红→绿验证）与 `bench-perf.js` (K8 9/9 全绿)
- [x] 任务 4：升版 `1.0.9.51`、发版文档、全量门禁（175/0）、wcsc（44/44）与后台/小程序双录屏独立验收（9420 已释放）
