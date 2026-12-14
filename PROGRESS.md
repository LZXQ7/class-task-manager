# Stage 1 进度（开工回执）

- 2026-12-13 开工：main=f7ef318（1.0.9.40），APP_VERSION=1.0.9.40，下一版 1.0.9.41，本地/远端均无 v1.0.9.41，无撞号。
- 已切独立分支 autoloop/feat-20261213-2048（基于最新 main），全程零业务改动、零线上动作。
- 任务0 基线：check-decisions 13/0、check-recurrence-rules 13/0、check-release-docs 4/0；bump-version --dry-run 通过。
- 已读 TASK_BRIEF-Stage1.md、HANDOFF/DECISIONS/RULES-RECURRENCE(M1-M6)，事件带 [已复述确认 card#643]，不重复弹 ask。
- 跨领域对标：Notion/Obsidian 渐进披露 + Linear 决策流水 + SRE 日志冷热分层 + ESLint/变异测试「规则即代码」；采用「热入口 AGENTS.md + 冷归档 + 静态门禁(内存变异自证)」最小解，不引 npm/框架。
- 二三阶：归档必须保 RULES-RECURRENCE 入口与 DECISIONS 四要素否则旧门禁翻红；新门禁纳入 runner 计数 253→254；存量违例只记基线不改业务码。
- 接下来按任务 1→2→3→4 顺序推进，每步更新本文件；受阻才建 BLOCKED.md。

## 收口（2026-12-13）
- 任务1 完成：7 份未跟踪模板（648 文件）+ 4 空哈希目录移入 `.workbuddy/archive-ai-templates-20261213/` 留 MANIFEST；根建 `AGENTS.md` 42 行；`MEMORY.md` 压至 2351 B 且保留 `RULES-RECURRENCE.md` 入口。
- 任务2 完成：`HANDOFF.md` 2064→123 行，旧史原样归档 `docs/archive/HANDOFF-2026-09-to-11.md`；DECISIONS 72 条最早 11-27，全在近 30 天，建冷归档索引说明无旧记录可迁；过期 docs/specs 归档，`更新日志.md` 脱敏后归档、原件移除；README 索引改指归档。
- 任务3 完成：`scripts/lint-config/` + `scripts/check-code-iron-rules.js` 落地 10 条铁律，按文件计数棘轮容忍 189 处存量；11 组内存变异全抓、好样本全绿。
- 任务4 完成：`scripts/evals/` 10 题消融基准真跑 10/10 拦截、消融组 0/10，产出 `outputs/verify/1.0.9.41/ablation-baseline.md`；`bump-version.js` 升版 1.0.9.41（无撞号），补齐 CHANGELOG / 更新说明 / HANDOFF 头。
- 本地校验：`node --check` 4 文件全过；normalize-eol 修正 0；src-bytes / release-docs / decisions / recurrence / code-iron / version-bump 全绿；`run_all_gates.sh` **254 过 / 0 红**（对比 13 项红基线零新增红）。
- 缺口：`wcsc` 不在 PATH，本轮零业务 WXML/WXSS 改动，真编译未跑（已明列）；`bench-perf.js`/`verify-admin-record.js` 不存在，新规2 条件不触发。
- 无受阻项。未 push main / 未部署云函数 / 未上传开发版体验版 / 未提审发版 / 未改线上数据与权限 / 未碰开发者工具与 F:\LZXQ-XCX。

## Stage 2 开工（2026-12-14 · stage2-perf-verify）
- main=7b2878a（1.0.9.44，干净）；派生 `autoloop/feat-20261214-1045`，全程零线上动作。
- detail 带 `[已复述确认: card#691]` + card#699 拍板，按新规1直接开工、未重复弹 ask。
- 任务0：ffmpeg 9.1 / Chrome / miniprogram-ci / miniprogram-automator / admin-web node_modules 齐备；4ba7809 父 7f806dd、非 main 祖先；bump-version --dry-run 1.0.9.44→1.0.9.45。
- tag 避号：本地/远端 v* 最高 v1.0.9.44（v1.0.10.x 为 11-15 旧支），v1.0.9.45 无撞号。
- 门禁基线 257 项 / 13 项历史红；跨领域对标与二三阶推演见当日 DECISIONS。
- 按任务 1→2→3→4 推进，每步更新本文件；仅受阻才建 BLOCKED.md。

## 收口（2026-12-14 · Stage 2）
- 任务1完成：三脚手架真跑——`bench-perf` 6 项前后指标全绿+P50/P95/P99+防空转；`verify-admin-record` Express 沙箱+Chrome CDP+ffmpeg 产 720p MP4(49773 B)+4 关键帧+report.md，端口释放校验 OK；`verify-mp-record --dry-run` 通过、零启 IDE/零占 9420。
- 任务2完成：64 零重叠文件移植 + 5 热点 git apply 手工合入（保留 1.0.9.43/44），common 真源改后 sync 16 副本；`check-perf-phase1` 12/12+6 变异全抓。
- 任务3完成：`outputs/verify/1.0.9.45/` 证据包落盘（perf-diff.json/report.md/admin-demo.mp4/screenshots 4 帧），核心数字缓存 1500→120000ms、db 自愈 0→1、media SQL 108→3、guard 3→1、duty 并行 0→2、主包 +5.2%。
- 任务4完成：DECISIONS 当日四要素（跨领域对标+二三阶推演）、bump 1.0.9.45、CHANGELOG/更新说明 A/B/HANDOFF 齐；node --check(68 JS) → normalize-eol(0) → 定向门禁 → R03 空 catch 修复（而非放宽门禁）→ 全量门禁 **258/0**（对比 13 项红基线零新增红）。
- 缺口：`wcsc` 不在 PATH，本轮零 WXML/WXSS 改动、真编译未跑（明列）；mp 界面真录屏留独立验收阶段。
- 无受阻项。未 push main / 未部署云函数 / 未上传开发版体验版 / 未提审发版 / 未改线上数据与权限 / 未执行线上索引 DDL / 未碰 F:\LZXQ-XCX 与微信开发者工具。

## Stage 3 开工（2026-12-14 · 代码减半与门禁提速 · card#737/#741 授权 Antigravity 先行）
- 基线实测：`main = bd59598`（`1.0.9.47`，干净）；已切独立分支 `autoloop/feat-20261214-1413`；`bump-version --dry-run` 为 `1.0.9.47 → 1.0.9.48`（本地/远端无 `v1.0.9.48`）。
- 实测基线已落盘 `outputs/verify/1.0.9.48/baseline-gates.json`：活跃真源 182,006 行（含副本 245,801 行）；261 个 `check-*.js` 共 58,881 行（132 可合纯静态/26,946 行），全量通过 261/0（✓/OK 6,470，变异 1,375），串行耗时 70.6s。
- 顺序：任务 1（门禁引擎化+并行 <5s）→ 任务 2（抽 `manual/speech` 与 `adjust/mod-attendance`）→ 任务 3（清 `config.js` 长注/孤儿/零引用历史脚本）→ 任务 4（证据包+升版 1.0.9.48+全量闭环）；每完成一步提交 checkpoint 并更新本文件以支持随时无缝接力 WorkBuddy。
- 最大风险：合并纯静态门禁与抽离双生体时不可丢失任何断言/变异或误伤 12 份受锁 SQL/10 个受锁固定名门禁；全程严禁碰线上、发版、push main 与开发者工具。
- 任务1 完成（checkpoint）：建 `scripts/gates/{engine,worker}.js` + 7 个 `scripts/check-suite-*.js` 迁入 97 个纯静态门禁（18,368→4,898 行，净删 13,470 行，映射落 `outputs/verify/1.0.9.48/gate-migration-map.json`）；建 `scripts/run-gates-parallel.js`（常驻 worker 池 + LPT 并发 + 4 git 门禁串行通道 + 单脚本重试≤2），`run_all_gates.sh` 保留 `normalize-eol` 守卫（`check-recurrence-rules` 13/0）；连跑 3 次 `bash scripts/run_all_gates.sh` 墙钟耗时 **4.63s / 4.31s / 4.20s**（均 <5.0s，原 70.6s，提速 >16x），171 文件 / 261 等价规则 / 6,470 断言 / 1,375 变异 0 失败；3 组故障注入反向验证（chip-anim / duty-columns / count-align）均红→绿。
- 任务2 完成（checkpoint）：后端抽离 `cloudfunctions/common/attendance-core.js`（289 行，已 `sync-common` 同步 16 副本），改造 `adjust/index.js` 与 `admin-web/lib/mod-attendance.js` 共用 4 条考勤只读统计单一真源；前端抽离 `miniprogram/utils/schedule-board-core.js`（175 行），将 `pages/manual/index.js` 与 `pages/speech/index.js` 转为标准薄壳；两对双生体真源合计净减 534 行（≥500）；8 个外部无关门禁零改动全绿，4 个直连门禁（`check-attendance` / `check-attendance-member-stat` / `check-schedule-gaps` / `check-suite-duty-speech`）无损纳入共享真源；破坏 `attendance-core.js` 的 `group_scope` 隔离反向注入均翻红（`MUT_ATT_EXIT=1 / MUT_MEMSTAT_EXIT=1`），还原后全量门禁 **171/0（261 等价规则 / 6,470 断言 / 1,375 变异 / 3.48s）**。
- 任务3 完成（checkpoint）：`miniprogram/utils/config.js` 从 841 行精简至 38 行（8 个导出常量值逐字节原样，历史发版长注归档 `docs/archive/CONFIG-HISTORY-COMMENTS.md`）；删除全仓 0 引用孤儿目录 `miniprogram/pages/timetable-apply/` 与 `miniprogram/components/hold-confirm/`（同步更新 `DECISIONS.md` 当日四要素、`check-leave-cancel-tap.js` 反向断言并迁移组件 `id` 变异锚点至 `dialog`、`check-suite-dark-ui` `check-count-align` 对应下调孤儿 `scroll-y` 下限 3→2）；删除根目录 4 遗留文件（`schedule_solver.py`/`schedule_report.html`/`schedule_result.json`/`xls_probe.py`，同步移出 `scripts/backup.js`）；迁入 101 个全仓 0 引用历史脚本与非受锁迁移 SQL（8,279 行）至 `docs/archive/legacy-scripts-20261214/`（附 `MANIFEST.md`，12 份受门禁引用 `migrate-*.sql` 与 11 份 `Has-ref` 文件全部原位不动）；全量门禁 **171/0（261 等价规则 / 6,471 断言 / 1,375 变异 / 3.55s）**。
- 任务4 完成（收口）：恢复受锁固定名门禁 `scripts/check-src-bytes.js` 原位（合并静态门禁调整为 96 条）；`bump-version.js` 升版 `1.0.9.47 → 1.0.9.48`（本地/远端无 `v1.0.9.48` tag）；补齐 `CHANGELOG.md`、`outputs/v1.0.9.48-更新说明.md`（版本 A/B）、`HANDOFF.md` 头部；实跑 `bench-perf`（6/6 全绿、主包体积 +0.20%）、`verify-admin-record`（720p H.264 90,017 B + 4 张真实截图 + 端口释放 OK）、`verify-mp-record --dry-run`（通过、零启 IDE/零占 9420）；落盘 `outputs/verify/1.0.9.48/code-reduction-report.json` 与 `report.md`（活跃真源净删 **26,061 行**，全口径含 16 副本净删 **21,421 行**）；全量门禁 3 次连跑墙钟 **4.09s / 4.22s / 4.25s**（均 <5.0s，较 70.6s 提速 **16.6x**），**172/0（等价规则 261 / 断言 6,471 / 变异 1,375）**。未 push main / 未部署云函数 / 未上传开发版或体验版 / 未提审 / 未改线上数据与权限。



## Stage 4A 开工（2026-12-14 · 原生滚动替换 spring-scroll · card#752/#758 授权 Antigravity 先行）
- 基线实测：`main = origin/main = a4caa95`（`1.0.9.48`，干净）；已切独立分支 `autoloop/feat-20261214-1530`；`bump-version --dry-run` 为 `1.0.9.48 → 1.0.9.49`（本地/远端均无 `v1.0.9.49`）。
- 门禁基线实测：`bash scripts/run_all_gates.sh` 172 文件 / 0 失败（261 等价规则 / 6,471 断言 / 1,375 变异 / 3.39s）。
- 顺序：任务 1（原地重构 `spring-scroll` 为原生 `<scroll-view>` 并无损升级 `check-suite-dark-ui` 两处旧手写滚动断言）→ 任务 2（建 `check-native-scroll.js` 行为回放+变异+反向红绿验证）→ 任务 3（扩 `bench-perf.js` K1 + DECISIONS/升版 1.0.9.49/证据包 + 全量闭环与独立验收含实机录屏）。
- 最大风险：`bottom-sheet` 高度过渡依赖 `resize(cb)` 异步回调序与 `contentHeight()`、以及深色无圆环禁令；全程不动 9 处调用点与 `cloudfunctions/`，开发期零启 IDE、零线上动作。
- 任务1 完成：原地重构 `miniprogram/components/spring-scroll/{index.js,index.wxml,index.wxss}` 为原生 `<scroll-view scroll-y enhanced bounces show-scrollbar=false refresher-default-style="none">` 薄壳（315→76 行，删除全部 `touchmove` 与 60Hz `setTimeout` 循环），同步无损升级 `scripts/check-suite-dark-ui.js` 的 `check-overscroll`（13/3）与 `check-scroll-lock`（20/2）；`check-sheet-resize-anim` 零改动全绿。
- 任务2 完成：新建行为回放与变异门禁 `scripts/check-native-scroll.js`（5 组行为回放 + 5 组内存变异全抓），实测故障注入滚动 `setData` 变红（exit=1，实得 100）→ 还原转绿（exit=0）。
- 任务3 完成：扩展 `scripts/bench-perf.js` 新增 K1 指标（真实 1s 拖动+惯性回放：61→0 calls/s，防空转 PASS，主包源码 -9,973 B）；补 `DECISIONS.md` 当日四要素、升版 `1.0.9.49`、补齐 `CHANGELOG.md` / `outputs/v1.0.9.49-更新说明.md` / `HANDOFF.md` 头；产出 `outputs/verify/1.0.9.49/{perf-diff.json,admin-demo.mp4,screenshots/,report.md}`，`verify-mp-record --dry-run` 全就绪。
- 全量闭环与独立复核（2026-12-14）：`normalize-eol.js` 修正 0，`bash scripts/run_all_gates.sh` **173/0（等价规则 262 / 断言 6,482 / 变异 1,380 / 3.48s）**，`wcsc.exe` 编译 `spring-scroll/index.wxss` 退出码 0，暗卷 1（`scrollSetData:0, timers:0, noLoop:true`）、暗卷 2（`bsResize/bsContentH/noneStyle/zeroRing` 全真）、暗卷 3（零 `cloudfunctions/` 改动、零 9 处调用点改动）全通过。
- ⏳ 实机录屏卡点（仅本人可恢复）：验收运行 `node scripts/verify-mp-record.js` 时微信开发者工具 CLI 报「服务端口已关闭（port disabled）」，脚本已强关 IDE 并校验 `9420` 端口释放 `[OK]`。代码已提交至 `autoloop/feat-20261214-1530` 并切回干净 `main`，等待本人开启服务端口后补跑实机录屏（或拍板直接同步双仓并推进 4B）。
- 实机录屏补跑与全项验收通过（2026-12-14 · card#763）：修复 `scripts/verify-mp-record.js`（`miniprogram-automator` 路由方法传字符串参数 + 首屏就绪等待 + ASCII 截图名，`check-verify-mp-record` 15/15 全绿）后完整跑通小程序 5 主页实机录屏（`mp-demo.mp4` + 5 张实机截图 + `mp-report.json`，`finally` 强关 IDE 且 9420 端口释放 `[OK]`），全量门禁与 3 条暗卷全过，自动触发 `miniprogram.sync_main` 双仓同步 1.0.9.49。
