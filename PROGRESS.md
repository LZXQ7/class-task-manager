# Stage 4B 执行进度（前端 4 分包 · 1.0.9.50）

## 任务 0 开工回执（2026-12-14）
- 基线核对：`main = origin/main = 9cbf242`（`1.0.9.49`），已派生独立分支 `autoloop/feat-20261214-1620`；全量门禁 **173 通过 / 0 失败（262 规则 / 6,482 断言 / 1,380 变异，3.51s）**；本地/远端均无 `v1.0.9.50` tag。
- 理解目标：拆分为「1 主包（6 页）+ 3 分包（`pkg-manage`/`pkg-affairs`/`pkg-tools`，13 页+5 独占组件+8 独占工具）」，主包未压缩源码 ≤1,460 KB（降 ≥33%），零死链、零跨包非法引用、零门禁缩水、零后端改动。
- 执行顺序：① `git mv` 迁文件并配 `app.json` + 更新导航与内部相对引用 → ② 建 `scripts/lib/mp-paths.js`、同步 50+ 门禁路径并建 `check-subpackages.js`（红→绿自证）→ ③ 扩展 `bench-perf.js` (K7)、升版 `1.0.9.50` 与文档 → ④ 全量门禁 + `wcsc` + 后台与小程序双录屏独立验收 → ⑤ 提交切回 `main` 并派 `miniprogram.sync_main`。
- 最大风险：50+ 门禁脚本及 `check-suite-*.js` 硬编码旧路径，同步时须保原断言与变异锚点零缩水；`schedule-board-core.js` 内部 `./util` 与分包组件深一层 `../` 须精准调整。

## 实时进度
- [x] 任务 0：基线核验、落盘 `TASK_BRIEF-Stage4B-Subpackages.md`、派生分支 `autoloop/feat-20261214-1620`
- [x] 任务 1：迁移 13 页 + 5 组件 + 8 工具至 3 分包，更新 `app.json`（含 `subpackages`/`preloadRule`）与全仓 22 导航、`NOTICE_PAGE`、内部相对引用及 `verify-mp-record.js`
- [x] 任务 2：建 `scripts/lib/mp-paths.js`，无损同步 52 个旧路径门禁并升级全量 19 页覆盖，新建 `scripts/check-subpackages.js`（25/0 + 实盘故障注入红→绿）
- [x] 任务 3：扩展 `bench-perf.js` (K7 主包 2,145.6→1,426.6 KB 降 33.51%，8/8 全绿)、升版 `1.0.9.50`、补齐 `DECISIONS.md`/`CHANGELOG.md`/`HANDOFF.md`/`outputs/v1.0.9.50-更新说明.md`
- [x] 任务 4：全量门禁 174/0（263 规则/6,487 断言/1,385 变异）、`wcsc` 44/44、3 暗卷全过、后台与小程序 5 页双录屏证据包落盘（退出强关 IDE 且 9420 释放 `[OK]`），无受阻项
