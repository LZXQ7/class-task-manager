# 更新日志（简版）

> **当前版本：1.1.0.7-rework-2（独立验收退回就地整改：CRLF 干净名单归一化同源 / 合法分隔名单误弹「去除 0 处」与误清结果 · 严格保持 1.1.0.7 不升版不跳号）**（2027-01-02 · 承接本机 `miniprogram.bug 1.1.0.7-rework-2`，事件 `rework-1.1.0.7-solitaire-clean-crlf-20270102-2`，资料 `5033-1`，源分支 `autoloop/bug-20270102-1014` / `01257fc`，`detail` 首行 `[已复述确认: card#1413]` 且承接 `card#1413`/`card#693` 已决口径，按新规 1 直接开工未重复弹 ask）。基于源分支派生独立分支 `autoloop/bug-20270102-1025`，严格保持 `APP_VERSION = 1.1.0.7` 不升版不跳号（本地/远端均无 `v1.1.0.7` tag），完整保留 1.1.0.6 全部修复、1.1.0.7 三方合流与 rework-1 全部已通过改动及门禁；严禁改 `cloudfunctions/`、wxml/wxss、`random-tools.js`、`outputs/v1.1.0.6-更新说明.md`（与 main 一字不差）、`bump-version.js`/`check-version-bump.js`，主包源码 0 B 额外增量。对照 M1/M5 根治暗卷只读 Node 真实加载生产源码 100% 复现的 2 项必改（均在 `pkg-tools/components/tool-source/index.js` `onSolitaireClean`）：① 干净判据与 `cleanSolitaireText` 首行同源做 `\r\n` 归一化 `const normBefore = before.replace(/\r\n?/g, '\n').trim();`，`r.text === normBefore` 时提示「名单已是干净格式」并直接 return，不写回不触发 `_emit({ reset: true })` 误清抽奖/分组结果（根治 `'张三\r\n李四\r\n'`/`'张三\r\n李四'` 绕过判据）；② 仅当清洗前后候选项序列实质变化（按 `rt.parseCustom(before)` 与 `r.items` 比对长度或任一 name 变化）才 `_emit({ reset: true })`、否则仅 `_emit()` 不清空未变奖池，且 `r.removed > 0` 报「已清洗 N 项（去除 M 处）」、`r.removed === 0` 报「已整理为 N 项（每行一项）」，杜绝任何路径弹「去除 0 处」。`scripts/check-tool-source-solitaire.js` 补 2 组生产源码真实回放（CRLF 干净名单 / 空格与中英文逗号合法分隔名单）与真清洗仍 `reset:true` 断言，补 3 组反向变异自证（去 `\r\n` 归一化 / 退回无条件「去除 0 处」文案 / 无条件 reset 必红）并校准 `mB` 锚点（断言只增不减零假绿，55 PASS）。**二三阶推演**：仅改既有 1 处分包 JS 的 toast 文案与 `reset` 触发条件、1 门禁与文档，不改 `cleanSolitaireText`/`parseCustom`/`_emit` 契约，候选池实质变化时抽奖/排序双页清空行为完全不变；零 wxml/wxss、零新呈现口径、主包源码 0 B 额外增量（1494226 B = 1459.21 KB ≤ 1460 KB）、零 `cloudfunctions/`、零数据库/权限/接口字段/新埋点键与线上写动作；全量门禁 249/0 对比红基线 13 项零新增红、`bench-perf` 9/9（P50/P95/P99=46.614/47.358/47.358 ms）、`local-ci-pack` 366 文件 / 2507832 B / 431 条目 / 10190 ms，证据包 `outputs/verify/1.1.0.7/` 刷新；未 push main / 未部署 / 未上传 / 未提审 / 未改线上数据与权限，完成后切回干净 main 以全新 events id 派 1.1.0.7-rework-2 独立验收。面向使用者的文字版更新日志见 `outputs/v1.1.0.7-更新说明.md`。
>
> **历史版本：1.1.0.7-rework-1（独立验收退回就地整改：历史发版文档还原 / 群接龙清洗 3 处 / 通知看图同步异常兜底 · 严格保持 1.1.0.7 不升版不跳号）**（2027-01-02 · 承接本机 `miniprogram.bug 1.1.0.7-rework-1`，事件 `rework-1.1.0.7-solitaire-notice-doc-20270102-1`，资料 `5030-1`，源分支 `autoloop/feat-20270102-0954` / `26aba3e`，`detail` 首行 `[已复述确认: card#1413]` 且承接 `card#1413`/`card#693` 已决口径，按新规 1 直接开工未重复弹 ask）。基于源分支派生独立分支 `autoloop/bug-20270102-1014`，严格保持 `APP_VERSION = 1.1.0.7` 不升版不跳号（本地/远端均无 `v1.1.0.7` tag），完整保留 1.1.0.6 全部修复与 1.1.0.7 全部已通过改动及门禁；严禁改 `cloudfunctions/`、wxml/wxss、`bump-version.js`/`check-version-bump.js`，主包源码 0 B 额外增量。对照 M1/M3/M5 根治暗卷只读 Node 真实加载生产源码 100% 复现的 3 项必改：① 将三方合流时被误拼入旁支新功能说明、出现重复「## 版本 B（公告版）」且与 `v1.1.0.6`（`1cf8bc5`）实际内容不符的 `outputs/v1.1.0.6-更新说明.md` 完全还原为与 main（`1cf8bc5`）一字不差（`git diff main..HEAD` 不含该文件）；② `pkg-tools/utils/random-tools.js` `cleanSolitaireText` 先对首尾空白/纯换行归一化（尾部空行不计入 `removed`），逐行精确统计行首序号、行尾括号状态备注、标题/空行与重复/超限剔除处数，并把清洗文本交给 `parseCustom` 单一真源拆项去重产出 `text`/`items`/`count`（`cleanSolitaireText(s).items` 与 `parseCustom(cleanSolitaireText(s).text)` 100% 相等）；`pkg-tools/components/tool-source/index.js` `onSolitaireClean` 干净判据改按归一化后 `r.text === before.trim()`，对干净名单（含仅首尾换行）提示「名单已是干净格式」且不触发 `_emit({ reset: true })` 误清抽奖/分组结果，根治 (a) 计数失真、(b) 尾换行误清、(c) 与 `parseCustom` 语义分裂（M1/M5）；③ `pkg-affairs/notice/index.js` `onViewerNative` 用 `try { Promise.resolve(wx.previewImage({ current: cur, urls })).catch(...); } catch (err) { console.error(...); util.toast('原图打开失败，请长按图片保存'); }` 兜底同步抛错（禁空 catch，M3）。两份门禁 `scripts/check-{tool-source-solitaire,notice-viewer-gestures}.js` 补 3 组 + 同步抛错生产源码真实回放断言与对应反向变异自证（断言只增不减零假绿）。**二三阶推演**：仅 3 处既有分包 JS + 2 门禁 + 文档，零 wxml/wxss、零新呈现口径、主包源码 0 B 额外增量（1494226 B = 1459.21 KB ≤ 1460 KB）、零 `cloudfunctions/`、零数据库/权限/接口字段/新埋点键与线上写动作；全量门禁 249/0 对比红基线 13 项零新增红、`bench-perf` 9/9（P50/P95/P99=46.942/47.612/47.612 ms）、`local-ci-pack` 366 文件 / 2507548 B / 431 条目 / 9537 ms，证据包 `outputs/verify/1.1.0.7/` 刷新；未 push main / 未部署 / 未上传 / 未提审 / 未改线上数据与权限，完成后切回干净 main 以全新 events id 派 1.1.0.7-rework-1 独立验收。面向使用者的文字版更新日志见 `outputs/v1.1.0.7-更新说明.md`。
>
> **历史版本：1.1.0.7（旁支三方合流 + 2 处暗卷独立验收缺陷就地整改）**（2027-01-02 · 承接本机 `miniprogram.feature sidebranch-auto-merge`，事件 `auto-sync-sidebranch-20270102`，资料 `5026-1`，`detail` 首行 `[已复述确认: card#693]` 按新规 1 直接开工未重复弹 ask）。基于最新干净 `main = 1cf8bc5`（tag `v1.1.0.6`）与旁支 `autoloop/feat-20270102-0915` / `9c20e74`（merge-base `42e7b18`）三方合流，独立分支 `autoloop/feat-20270102-0954`，按 `scripts/bump-version.js` 避号升 `APP_VERSION = 1.1.0.7`（本地/远端 `v*` 实号最高均 `v1.1.0.6`、无撞号）。完整保留两线全部提交与门禁：main 侧 1.1.0.6 每日巡检 5 处 + rework-1 3 处 + rework-2 1 处，旁支侧每日洞察三项纯前端分包增强（SWAP 按日快筛直选 / 通知看图手势页码原图 / 群接龙清洗与号码排除号）。针对旁支独立验收暗卷真实加载生产源码复现的 2 处缺陷就地整改：① `pkg-affairs/utils/notice-viewer.js` 新增 `nativeCurrentUrl(images, index)`，`notice/index.js` `onViewerNative` 按当前图映射过滤后 URLs 并校验命中，根治 `viewerImages` 含空项时下标错位打开错图；② `pkg-tools/utils/random-tools.js` 抽 `LEADING_INDEX_RE`、`cleanSolitaireText` 首个编号行前一律剔除标题/活动说明行，根治多行接龙说明混入名单（无编号纯人名名单仍保留）。两份门禁各补暗卷回放与反向变异自证（`mCur`/`mHead`，校准 `mTitle` 无编号场景），断言只增不减零假绿。**二三阶推演**：仅三分包内增量，主包除 `config.js` 版本号外 0 B 业务增量，零 `cloudfunctions/`、零 wxml/wxss 呈现口径新增（三项呈现口径已于 1.1.0.6 当日入 `DECISIONS.md`）、零数据库/权限/接口字段/新埋点键与线上写动作；HANDOFF 双线旧【主线状态】冷归档 `docs/archive/HANDOFF-2026-12-30-to-2027-01-01.md` 以守 R13 体积与版本对齐；全量门禁对比红基线 13 项零新增红、`bench-perf` 与 `local-ci-pack` 证据包 `outputs/verify/1.1.0.7/`；未 push main / 未部署 / 未上传 / 未提审 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.1.0.7-更新说明.md`。
>
> **历史版本：1.1.0.6（独立验收退回就地整改 rework-2：classinfo 同班在飞去重死锁 / 文档旧口径同步 · 严格保持 1.1.0.6 不升版不跳号）**（2027-01-02 · 承接本机 `miniprogram.bug 1.1.0.6-rework-2`，事件 `rework-1.1.0.6-classinfo-deadlock-20270102-2`，资料 `5019-1`，源分支 `autoloop/bug-20270102-0915` / `133fa65`，基线 `main = 42e7b18`；承接每日巡检明确根因单 `daily-bug-20270102-1` 属新规 1 豁免范围、直接开工未重复弹 ask）。基于源分支派生 `autoloop/bug-20270102-0934`，严格保持 `APP_VERSION = 1.1.0.6` 不升版不跳号（本地/远端均无 `v1.1.0.6` tag），完整保留 1.1.0.6 全部 5 处与 rework-1 全部 3 处已通过修复及门禁；严禁改 `cloudfunctions/`、wxml/wxss、`bump-version.js`/`check-version-bump.js`。对照 M1/M3/M5 根治暗卷 100% 复现的 2 项必改：① `pages/classinfo/index.js` `_loadClassData(classId, force)` 把 `_dataSeq` 推进从函数开头移出——仅在新鲜缓存命中早退分支内推进 `_dataSeq` 并清 `_inflightCid` 后 return（保留 rework-1 切班早退防串台）、同班在飞去重改 `if (!force && this._inflightCid === cid) return;`（不递增 `_dataSeq` 且 `force=true` 可穿透）、真正发起请求前再推进 `const seq = (this._dataSeq = (this._dataSeq || 0) + 1); this._inflightCid = cid;`（根治普通成员无缓存冷启动 `onShow->app.ready` 与教职工 `load->classList->_applyClass(2)` 两条 100% 必现永久骨架屏死锁）；② 同步修正 `outputs/v1.1.0.6-更新说明.md`「手动排班 / 演讲看板」行旧描述（删除「旧周回包仍可按原周 key 写缓存」残句，与 rework-1 守卫前置 `mem.write` 一致）。**二三阶推演**：仅 1 处既有主包 JS 函数体内调整 + 1 门禁 + 文档，零 wxml/wxss、零新呈现口径、零 `cloudfunctions/`、零数据库/权限/接口字段/新埋点键与线上写动作；`scripts/check-daily-bug-20270102.js` 补 3 组真实回放（普通成员冷启动、教职工同 cid、force 穿透）与 2 组新增反向变异（仅 `_dataSeq++` 放回去重前必死锁、去掉 `!force` 必翻红），并校准变异 6a/6b 锚点、断言只增不减零假绿（14 回放 + 20 变异全抓）；全量门禁 246/0 对比红基线 13 项零新增红、`bench-perf` 9/9（P50/P95/P99=46.736/48.178/48.178 ms，主包源码 1494226 B = 1459.21 KB ≤ 1460 KB）、`local-ci-pack` 365 文件 / 2493954 B / 10915 ms，证据包 `outputs/verify/1.1.0.6/` 刷新；未 push main、未部署、未上传、未提审、未改线上数据与权限，完成后切回干净 main 以全新 events id 派 1.1.0.6 独立验收。面向使用者的文字版更新日志见 `outputs/v1.1.0.6-更新说明.md`。
>
> **历史版本：1.1.0.6（独立验收退回就地整改 rework-1：切班新鲜缓存早退串台 / 旧回包污染全局 mem / 考勤卸载守卫 · 严格保持 1.1.0.6 不升版不跳号）**（2027-01-02 · 承接本机 `miniprogram.bug 1.1.0.6-rework-1`，事件 `rework-1.1.0.6-daily-bug-20270102-1`，资料 `5015-1`，源分支 `autoloop/bug-20270102-0841` / `17aa467`，基线 `main = 42e7b18`；承接每日巡检明确根因单 `daily-bug-20270102-1` 属新规 1 豁免范围、直接开工未重复弹 ask）。基于源分支派生 `autoloop/bug-20270102-0915`，严格保持 `APP_VERSION = 1.1.0.6` 不升版不跳号（本地/远端均无 `v1.1.0.6` tag），完整保留 1.1.0.6 已通过的全部 5 处修复与门禁；严禁改 `cloudfunctions/`、wxml/wxss、`bump-version.js`/`check-version-bump.js`。对照 M1/M3/M5 根治暗卷只读 Node 加载生产源码 100% 复现的 3 项缺陷：① `pages/classinfo/index.js` `_loadClassData` 开头推进 `const seq = (this._dataSeq = (this._dataSeq || 0) + 1);`、新鲜缓存早退前清 `this._inflightCid = null;`、目标班校验改实时比对当前态 `const ok = () => !this._unloaded && seq === this._dataSeq && (Number(this.data.viewClassId) || 0) === cid;`（根治教职工切班 `cid > 0` 时局部常量短路致目标班校验恒真，以及 2 班命中新鲜缓存早退未推进 seq 致 1 班慢回包覆写当前 2 班页面为 30/100 且 `_lastClassId=1`），精简本轮冗长注释使主包源码 1495014→1494022 B（1459.01 KB ≤ 1460 KB）；② `pkg-manage/manual/index.js` 与 `speech/index.js` `load()` 将 `if (this._unloaded || seq !== this._loadSeq) return;` 提前到 `mem.write(key, r)` 之前（根治同周写后读旧 R1 迟到覆写新缓存、卸载切号后旧 R3 无视 `_unloaded` 写回全局 `app.globalData._mem` 跨账号污染）；③ `pkg-manage/attendance/index.js` `_loadMembers` 补 `if (this._unloaded) return;` 与非空 `.catch((e) => { if (this._unloaded) return; console.error(...); ... })`（消除卸载后 setData 与空 catch）。**二三阶推演**：全为既有 4 份前端 JS 状态守卫收口，普通成员 `cid=0`/`viewClassId=0` 恒等零回归、教职工切班 `setData` 与 `cid` 同源；守卫前置后旧周切回重拉一次（正确且代价小）并彻底阻断写后读与跨账号污染；零 wxml/wxss、零新呈现口径、主包精简净减 992 B、零 `cloudfunctions/`、零数据库/权限/接口字段/新埋点键与线上写动作；`scripts/check-daily-bug-20270102.js` 补 4 组真实回放断言与 7 组新增反向变异（共 11 组回放 + 18 组反向变异全抓零假绿）、校准变异 5b 锚点不放宽断言；全量门禁 246/0 对比红基线 13 项零新增红、`bench-perf` 9/9（P50/P95/P99=46.167/47.419/47.419 ms，主包 1494022 B）、`local-ci-pack` 365 文件 / 2493904 B / 430 条目 / 9190 ms，证据包 `outputs/verify/1.1.0.6/` 刷新；未 push main、未部署、未上传、未提审、未改线上数据与权限，完成后切回干净 main 以全新 events id 派 1.1.0.6 独立验收。面向使用者的文字版更新日志见 `outputs/v1.1.0.6-更新说明.md`。
>
> **历史版本：1.1.0.6（每日巡检 5 处纯前端并发与冷启动缺陷修复 · 零 cloudfunctions/）**（2027-01-02 · 承接本机 `miniprogram.bug daily-bug`，事件 `daily-bug-20270102-1`，基线 `main = 42e7b18` / `APP_VERSION = 1.1.0.5`，全量门禁 245/0 全绿、0 漏网旁支，5 处均经只读 Node 真实加载生产源码 100% 复现，属新规 1「每日巡检已明确根因的自动化修复单」豁免直接开工、未重复弹复述确认 ask）。基于干净 `main = 42e7b18` 派生 `autoloop/bug-20270102-0841`，按 `scripts/bump-version.js` 避号升 **1.1.0.6**（本地/远端 `v*` 实号最高均 `v1.1.0.5`、无撞号）。对照 M1/M3/M5 根治：① `pkg-manage/attendance/index.js` 冷启动 `authChecked===false` 不误踢出、不提前 `_loadAll()`，`app.ready()` 就绪后守卫卸载并重判权限（仍无权才 toast + 900ms 返回且定时器存 `_kickTimer` 在 onUnload 清理；有权则同步身份与尊重直达 `scopeParam` 的 groupFilter 并齐拉），三加载加 `_sessSeq`/`_leaveSeq`/`_attSeq` 代次守卫；② `pages/classinfo/index.js` `_loadClassData` 加 `_dataSeq` 与目标班校验、同班局部 `slot` 缓存隔离（绝不拿 `this.data` 跨班混拼），onUnload/onShow ready 守卫；③ `pkg-affairs/fee/index.js` `_loadFee` 加 `_feeSeq` 代次守卫与 `_feeLoading` 归属，`_loadFeeClassList` 补 `_destroyed` 守卫与 `console.error`；④ `pkg-affairs/leave/index.js` `onReasonTap` 与名册同口径严格校验非空非负整数下标，onUnload/回调置 `_unloaded` 守卫并消空 catch；⑤ `pkg-manage/manual/index.js` 与 `speech/index.js` 抽同源 `_syncConfigFromApp()` + `load()` `_loadSeq` 代次与 `_unloaded` 守卫 + `_weekManual` 防弹回 + ready `.catch(console.error)`。**二三阶推演**：全为既有 6 份前端 JS 逻辑补漏，零 wxml/wxss、零新呈现口径、零 `cloudfunctions/`、零数据库、零权限、零接口字段、零新埋点键与线上写动作；主包仅 classinfo 极精简增量并严守 1460 KB 预算、config.js 等长升版；新增 `scripts/check-daily-bug-20270102.js`（7 组真实回放 + 11 组反向变异全抓零假绿），校准 `check-{attendance-dirty,cold-start-ready,leave-approve-ready,leave-quick-apply}.js` 变异锚点不放宽断言；全量门禁对比红基线 13 项零新增红、bench-perf 9/9、证据包 `outputs/verify/1.1.0.6/`；未 push main、未部署、未上传、未提审、未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.1.0.6-更新说明.md`。
>
> **历史版本：1.1.0.5-rework-1（自习室授权指纹负号非法串修复 · card#1401 口径钉死）**（2027-01-01 · 承接本机 `miniprogram.bug 1.1.0.5-rework-1` 与 `card#1401` 答复「学号，card#1401 指定的两个账号」，基于源分支 `autoloop/bug-20270101-1447` 就地整改，严格保持 `APP_VERSION = 1.1.0.5` 不升版不跳号、本地/远端均无 `v1.1.0.5` tag、不重复发版）。针对 1.1.0.5-rework-1 第 3 项「`h1` 补 `>>>0` 且目标指纹常量 `4ddbcd6fa4eed09f` 不变」会把授权同学（姓名指纹旧值 `4ddbcd6fa4eed09f`）锁在自习室外的问题，按推荐选项 1 修正：`miniprogram/app.js` `reviewNameFp` 返回处 `h1` 改 `Math.abs(h1)`、常量 `4ddbcd6fa4eed09f` 完全不变——与旧算法对全部合法输出逐一等价（两位授权对象：本人真实超管走 `isSuper() && isRealSuper()`、一位已授权同学走指纹命中，均照常进入），同时消除 `|h1|` 不足 8 位时的负号非法串、零功能回退；前端 profile 仅有脱敏学号 `studentNoMasked` 无法用学号区分两人，改用学号判据须改云函数下发并部署（红线），故不采用。`scripts/check-review-page.js` 同步断言/注释/变异 88 并新增变异 99（绝对值改无符号右移必红），门禁 100/0 全抓零假绿。**二三阶推演**：仅 `app.js` 返回处一行算法修正 + 门禁同步，零 wxml/wxss、零呈现口径变化、零主包额外膨胀、零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作；1.1.0.5-rework-1 其余整改（冷启动占位放行、`_identitySig` 布尔位、pkg-review `app.ready` 异步复核）完整保留；未 push main、未部署、未上传、未提审、未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.1.0.5-更新说明.md`。
> **当前版本：1.1.0.6（每日洞察三项纯前端分包增强 · 排班对调直选与按日快筛 / 通知看图手势页码与原图保存 / 群接龙清洗与数字排除号）**（2027-01-02 · 承接本机 `miniprogram.feature idea-20270102`，资料 `5018-1`，`detail` 首行 `[已复述确认: card#1413]` 且承接已决卡片「全部实装（推荐·方案1+2+3，全落三分包零主包增量）」，按新规 1 直接开工、未重复弹复述确认 ask）。基于最新干净 `main = 42e7b181`（tag `v1.1.0.5`）派生独立分支 `autoloop/feat-20270102-0915`，按 `scripts/bump-version.js` 避号升 **1.1.0.6**（本地/远端 `v*` 实号最高均为 `v1.1.0.5`、无撞号）。**跨领域对标与二三阶推演**：方案 1 对标排班调换市场与看板按日列选，方案 2 对标微信/飞书看图器的滑动切图、页码指示与长按原生原图，方案 3 对标抽奖/接龙名单提取与号码池预设＋缺席排除；三项均以共享纯函数单一真源（M1）落地：① `pkg-manage` `utils/schedule-gaps.js` 新增 `deriveSwapQuickView(candidates, dayKey)`、`utils/schedule-board-core.js` 增 `switchSwapQuickDay`/`resetSwapQuick` 且 `filterPicker` 与搜索同源联动，`manual`/`speech` 两页新增 SWAP 专属按日快筛胶囊与直选列表（`onPickSwapQuick` `/^\d+$/` fail-closed 守卫），与 ADD/REASSIGN `pickerQuick*` 状态隔离；② `pkg-affairs` 新增 `utils/notice-viewer.js`（`swipeDirection`/`pageText`/`nativeUrls`），`notice/index.js` 增 `_vSwipe` 手势状态、`onViewerSwipeStart/End`、`onViewerNative` 原生原图预览与 `viewerPageText` 同步，`index.{wxml,wxss}` 加触摸绑定、长按菜单、页码与原图入口；③ `pkg-tools` `utils/random-tools.js` 新增 `parseExcludedNumbers`、`cleanSolitaireText` 并向后兼容扩展 `numberItems(start,end,excludedRaw)` 返回 `excludedCount`，共享组件 `tool-source` 增号码常用档位、排除号码实时计数与「清洗接龙」按钮。新增三份带反向变异自证的门禁 `check-{swap-quick-view,notice-viewer-gestures,tool-source-solitaire}.js`，校准两份既有 board 门禁桩；当日呈现口径已入 `DECISIONS.md`。主包除 `config.js` 版本号外 0 B 业务增量，零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作，既有 SWAP/ADD 契约、通知两段式动画与 `parseCustom`/两参 `numberItems` 契约不变；未 push main、未部署、未上传、未提审、未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.1.0.6-更新说明.md`。
>
> **当前版本：1.1.0.5-rework-1（自习室授权指纹负号非法串修复 · card#1401 口径钉死）**（2027-01-01 · 承接本机 `miniprogram.bug 1.1.0.5-rework-1` 与 `card#1401` 答复「学号，card#1401 指定的两个账号」，基于源分支 `autoloop/bug-20270101-1447` 就地整改，严格保持 `APP_VERSION = 1.1.0.5` 不升版不跳号、本地/远端均无 `v1.1.0.5` tag、不重复发版）。针对 1.1.0.5-rework-1 第 3 项「`h1` 补 `>>>0` 且目标指纹常量 `4ddbcd6fa4eed09f` 不变」会把授权同学（姓名指纹旧值 `4ddbcd6fa4eed09f`）锁在自习室外的问题，按推荐选项 1 修正：`miniprogram/app.js` `reviewNameFp` 返回处 `h1` 改 `Math.abs(h1)`、常量 `4ddbcd6fa4eed09f` 完全不变——与旧算法对全部合法输出逐一等价（两位授权对象：本人真实超管走 `isSuper() && isRealSuper()`、一位已授权同学走指纹命中，均照常进入），同时消除 `|h1|` 不足 8 位时的负号非法串、零功能回退；前端 profile 仅有脱敏学号 `studentNoMasked` 无法用学号区分两人，改用学号判据须改云函数下发并部署（红线），故不采用。`scripts/check-review-page.js` 同步断言/注释/变异 88 并新增变异 99（绝对值改无符号右移必红），门禁 100/0 全抓零假绿。**二三阶推演**：仅 `app.js` 返回处一行算法修正 + 门禁同步，零 wxml/wxss、零呈现口径变化、零主包额外膨胀、零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作；1.1.0.5-rework-1 其余整改（冷启动占位放行、`_identitySig` 布尔位、pkg-review `app.ready` 异步复核）完整保留；未 push main、未部署、未上传、未提审、未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.1.0.5-更新说明.md`。
>
> **当前版本：1.1.0.5（自习室新增授权同学入口 · 纯前端单一真源守卫 + 哈希脱敏）**（2027-01-01 · 承接本机 `miniprogram.feature feishu-mp-review-perm-authorized`，事件 `feishu-b6411cb938-review-authorized`，资料 `4887-1`，`detail` 首行 `[已复述确认: card#1393]` 且承接已决卡片，按新规 1 直接开工、严禁重复弹复述确认 ask）。基于最新干净 `main = a3e5012`（tag `v1.1.0.3`，`APP_VERSION = 1.1.0.4`）派生 `autoloop/feat-20270101-1424`，按 `scripts/bump-version.js` 避号升 **1.1.0.5**（本地/远端 `v*` 实号最高均为 `v1.1.0.3`、无撞号）。在本人真实超管原有权限不变的前提下给一位同学开放「自习室」入口与进入权限：① `miniprogram/app.js` 新增模块级确定性不可逆双路哈希 `reviewNameFp` 与目标指纹常量 `REVIEW_TARGET_FP`（公开仓 0 明文 PII）及 `App.canOpenReview()` 单一真源（fail-closed：演示态/模拟态/未绑定/空与异常 profile 一律 false；本人真实超管或真实绑定非教职工学生且姓名指纹命中目标才放行）；② `pages/mine/index.{js,wxml}` data 默认 `canReview:false`、4 处身份初始化/刷新路径（含冷启动 `app.ready().then`）同步写入 `canReview`、入口改 `wx:if="{{canReview}}"`、`openReview()` 改调真源；③ `pkg-review/index.js` `onLoad()` 同口径改调真源、未授权提示改「仅已授权账号可进入自习室」、保留 navigateBack 失败回首页兜底；④ `scripts/check-review-page.js` 迁移旧守卫断言并 `vm` 真实加载生产 `app.js` 回放全部权限面 + 12 组反向变异自证（共 87 组全抓、断言只增不减零假绿）。**二三阶推演**：三处守卫同源收口防 M1 漂移、授权主体以不可逆指纹脱敏、自习室内题库/标星/进度全在本机零改动；零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作，全量门禁对比红基线 13 项零新增红；未 push main、未部署、未上传、未提审、未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.1.0.5-更新说明.md`。
>
> **历史版本：1.1.0.4-rework-2（独立验收退回就地整改：名册 SWR 回包快筛撕裂 / 待批清单漏滤 falsy）**（2027-01-01 · 承接本机 `miniprogram.bug 1.1.0.4-rework-2`，事件 `rework-1.1.0.4-idea-20270101-2`，资料 `4855-1`，`detail` 首行 `[已复述确认: card#1376]` 且承接已决卡片，按新规 1 直接开工、严禁重复弹复述确认 ask）。基于源分支 `autoloop/bug-20270101-0932`（`3d86bc2`，已含 1.1.0.4 合流基线 `0e39d21`、1.1.0.3/1.1.0.3-rework-1 冷启动修复与 1.1.0.4-rework-1 全部 4 项整改）派生 `autoloop/bug-20270101-0945`，严格保持 `APP_VERSION = 1.1.0.4` 不升版不跳号（本地/远端无 `v1.1.0.4` 撞号、不重复发版）。对照 M1/M3/M5 根治暗卷只读 Node 真实加载生产源码 100% 复现的 2 项缺陷：① `miniprogram/pkg-manage/roster/index.js` 扩展 `_deriveLeaveCands(mapOverride, rowsOverride)`（`rowsOverride` 缺省回落 `d.members`），第 1826 行 `_applyMemberRows` SWR 回包改 `this._deriveLeaveCands(null, rows)` 与第 1154 行 `_applyLeaveRows` 同源收口，根治弹层开且选分组/隐藏已请假后后台 member.list 回包把已请假与异组成员覆写回 `leaveCands`（`[2] -> [1,2,3]`）而顶部胶囊仍高亮的界面撕裂；② `miniprogram/pkg-affairs/utils/leave-view-stats.js` `pendingBatchCopyText` 首行改 `const arr = Array.isArray(shownList) ? shownList.filter(Boolean) : [];` 与同文件 `filterReviewByRange` 同源，根治 `[null, undefined]` 返回空壳「共 2 条」与混合 null 序号从 2. 开始。`scripts/check-roster-leave-quick-date.js` 补 `_applyMemberRows` SWR 回包回放断言与退回 `_leaveFilter`/`rowsOverride` 缺失必红变异，`scripts/check-leave-view-stats.js` 补 null/混合 null 回放断言、校准旧变异锚点与反向变异自证（共 +5 组变异全抓、断言只增不减零假绿）。**二三阶推演**：仅 2 处既有分包 JS + 2 门禁与文档，零 wxml/wxss、零新呈现口径、主包源码 0 B 增量（无 config.js 变动）、零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作，不改 `members`/`leaveMap`/`pendingShown` 真源与既有契约；未 push main、未部署、未上传、未提审、未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.1.0.4-更新说明.md`。
>
> **历史版本：1.1.0.4-rework-1（独立验收退回就地整改：AA 编辑分摊人同源 / 请假切 tab 筛选复位 / 名册事由下标严格校验 / AA 样式去重）**（2027-01-01 · 承接本机 `miniprogram.bug 1.1.0.4-rework-1`，事件 `rework-1.1.0.4-idea-20270101-1`，资料 `4851-1`，`detail` 首行 `[已复述确认: card#1376]` 且承接已决卡片，按新规 1 直接开工、严禁重复弹复述确认 ask）。基于 1.1.0.4 合流基线 `autoloop/feat-20270101-0928`（`0e39d21`，已并 `main = 70be482` 与源分支 `autoloop/feat-20270101-0857` / `a6704ad`、完整保留 1.1.0.3 与 rework-1 冷启动修复及 `check-cold-start-ready.js`/`outputs/v1.1.0.3-更新说明.md`）派生 `autoloop/bug-20270101-0932`，严格保持 `APP_VERSION = 1.1.0.4` 不升版不跳号（本地/远端均无 `v1.1.0.4` 撞号、不重复发版）。对照 M1/M3/M5 根治暗卷只读 Node 真实加载生产源码 100% 复现的 4 项必改问题：① `pkg-tools/tool-aa/index.js` `onMultiItemEdit` 回填 `multiPartIds` 后回调同步 `_recomputeMulti()` 刷新 `multiPartChips`、`onMultiItemEditCancel` 复位全员并刷新胶囊、`onMultiItemAdd` 写入 `multiPartIds: partIds` 与实际 `participantIds`/胶囊三者同源（根治局部消费界面撕裂与取消编辑后静默按局部参与人错账）；② `pkg-affairs/leave/index.js` `onTabChange` 复位 `reviewRange: 'ALL'` 后回调同步 `_applyReviewFilter()`（核查 `onSubTab` 正交无需改），根治高亮与列表/统计撕裂及再点「全部」早退死锁；③ `pkg-manage/roster/index.js` `onLeaveReasonTap`/`onEdReasonTap` 严格校验原始 `dataset.i` 为非空非负整数且匹配 `/^\d+$/` 并在 `REASON_OPTS` 合法下标内，非法入参直接 return，根治 `Number("")===0` 命中公假并清空手填说明；④ `pkg-tools/tool-aa/index.wxss` 合并去重末尾重复两遍的方案3 规则块为单一干净块（全用已定义主题令牌）。**二三阶推演**：仅 3 处既有分包 JS + 1 处分包 wxss + 3 门禁与文档，零新呈现口径、主包源码 0 B 业务增量（无 config.js 变动）、零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作；三门禁补齐 4 项问题真实生产源码回放断言与 8 组反向变异自证（断言只增不减、零假绿）；未 push main、未部署、未上传、未提审、未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.1.0.4-更新说明.md`。
>
> **历史版本：1.1.0.4（旁支变基合流：每日洞察三项纯前端分包增强，名册请假快捷代登/编辑 · 审批时间快筛与待批清单复制 · AA 明细回填与逐笔结清，与 1.1.0.3 / 1.1.0.3-rework-1 两线并存）**（2027-01-01 · 承接本机 `miniprogram.feature sidebranch-auto-merge`，事件 `auto-sync-sidebranch-20270101`，资料 `4850-1`，`detail` 首行 `[已复述确认: card#693]` 且承接已决卡片，按新规 1 直接开工、严禁重复弹复述确认 ask）。基于当前干净 `main = 70be482`（tag `v1.1.0.3`）派生 `autoloop/feat-20270101-0928`，以 merge-base `e319d96` 三方合流未合入旁支 `autoloop/feat-20270101-0857`（`a6704ad`，APP_VERSION=1.1.0.3，相对 main 三点差异 23 文件 +1075/-62），业务代码两线零重叠（main 改 `fee`/`notice`/`classinfo`/`tool-source` 4 处就绪补刷与 rework-1，旁支改 `roster`/`leave`/`tool-aa` 三分包三项增强），冲突仅 4 个文档按两线并存手工合并；按 `scripts/bump-version.js` 从 1.1.0.3 避号升 **1.1.0.4**（本地/远端 `v*` 实号最高均为 `v1.1.0.3`、无撞号）。**跨领域对标与二三阶推演**：对标 Git Flow / Trunk-based「并行短分支各自过门禁后汇聚到集成分支」，三方合流保留双线历史与各自门禁证据优于 rebase 逐个重放（免改写提交、免证据错位）；三项功能对标飞书/钉钉低基数平铺表单与日期联动时长、钉钉/企微审批台时间快筛与当前视图脱敏导出、Splitwise/群收款明细行内编辑与结清核销清单，取最适合个人主体小程序的最优解，均否后端/接口/推送。二阶——1.1.0.3 两线全部修复（冷启动就绪补刷 4 处 + rework-1 4 处 app.ready 回调误用与教职工并发覆盖班名）与旁支三项增强完整并存，门禁脚本为两线并集；三阶——全落 `pkg-manage`/`pkg-affairs`/`pkg-tools` 三分包、主包源码 0 B 业务增量（仅 `config.js` 升版），零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作，全量门禁对比红基线零新增红；未 push main、未部署、未上传、未提审、未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.1.0.4-更新说明.md`。
>
> **历史版本：1.1.0.3-rework-1（独立验收退回就地整改：4 处 app.ready 回调误用致生产 100% 失效 + 门禁假绿，及教职工冷启动并发覆盖班名）**（2027-01-01 · 承接本机 `miniprogram.bug 1.1.0.3-rework-1`，事件 `rework-1.1.0.3-cold-start-ready-20270101-1`，资料 `4842-1`，源分支 `autoloop/bug-20270101-0839` / `59e7de0` 暗卷真实加载生产 `miniprogram/app.js` 与 4 份业务源码回放 100% 复现 2 项实质缺陷，属新规 1 明确根因豁免范围、直接开工未重复弹 ask）。基于源分支派生 `autoloop/bug-20270101-0855`，严格保持 `APP_VERSION = 1.1.0.3` 不升版不跳号（本地/远端均无 `v1.1.0.3` tag），严禁改动 `cloudfunctions/` 与 wxml/wxss。根治：① `app.js:575` 真实 `ready()` 为无参 Promise 方法（全仓其余 11 处均 `app.ready().then(...)`），4 处误写回调式 `app.ready(() => ...)` 致 100% 失效——`pkg-affairs/fee/index.js:127`、`pkg-affairs/notice/index.js:267`、`pages/classinfo/index.js:126`、`pkg-tools/components/tool-source/index.js:148` 全部改为 `app.ready().then(() => { ... }).catch((e) => console.error(...))`（不写空 catch，fee/notice/tool-source 补卸载守卫，notice 仍在 `notice.read(0, vc)` 之后守 900 字窗口）；`scripts/check-cold-start-ready.js` 4 处桩由伪造回调桩改严格无参 Promise 契约 `ready: () => new Promise(...)` 并加生产 `app.js` 真源断言与 4 组「退回回调式必红」反向变异（M2 假绿根治）；② `pages/classinfo/index.js` 普通成员分支 `api.classList({ all: true }).then(...)` 顶部加 `if (this.data.isStaff) return;` 守卫，仅 `memberId && name` 写 `myClass` 缓存、`!name && this.data.className` 不覆写空串，根治教职工冷启动并发乱序把已渲染班名覆盖为空串；门禁补教职工并发乱序回放与整体退回原实现必红变异（11 组反向变异全抓零假绿）。**二三阶推演**：仅 4 处既有前端 JS + 1 门禁脚本 + 文档，零 wxml/wxss、零呈现口径变化、零主包额外膨胀、零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作；全量门禁 245/0 对比红基线 13 项零新增红、`bench-perf` 9/9、`local-ci-pack` 全绿、证据包 `outputs/verify/1.1.0.3/` 刷新；未 push main / 未部署 / 未上传 / 未提审 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.1.0.3-更新说明.md`。
>
> **历史版本：1.1.0.3（每日巡检 4 处纯前端冷启动就绪补刷与状态同源缺陷修复）**（2027-01-01 · 承接本机 `miniprogram.bug daily-bug`，事件 `daily-bug-20270101-1`，资料 `4837-1`，基线 `main = e319d96` / `APP_VERSION = 1.1.0.2`，全量门禁 244/0 零新增红、0 实质漏网旁支，4 处均经 Node 真实加载生产源码 100% 复现，属新规 1「每日巡检已明确根因的自动化修复单」豁免直接开工、未重复弹 ask）。基于干净 `main = e319d96` 派生 `autoloop/bug-20270101-0839`，按 `bump-version.js` 避号升 **1.1.0.3**（本地/远端 `v*` 实号最高均 `v1.1.0.2`、无撞号）。对照 M1/M3/M5 根治：① `pkg-affairs/fee/index.js` `_loadFee` 成功 `setData` 同步写入 `feeNoteCaps: feeMoney.topNotes(feeActive && feeActive.records, 6)` 并在回调补调 `_refreshPreview()`，`onFeeClassPick` 切班同步清空 `feeSearch: ''`，`onShow` 订阅一次 `app.ready()` 就绪后重跑 `_applyIdentity()` 与 `_loadFee(true)`；② `pkg-affairs/notice/index.js` 抽 `_syncRole()` 单一真源，`onLoad` 的 `notice.read(0, vc)` 之后订阅一次 `app.ready()` 就绪后先 `_syncRole()` 再 `this.load()`（严守 900 字窗口红线、递增 `_loadGen` 作废 cid=0 在途请求、解除骨架屏）；③ `pages/classinfo/index.js` `onShow` 补第 5 个 Tab 页唯一遗漏的 `app.ready()` 订阅就绪后补调 `load()`；④ `pkg-tools/components/tool-source/index.js` 抽 `_canManage()` 单一真源、`attached()` 订阅 `app.ready()` 重算 `canLeaveView`/`canManage`，任一翻转补调 `_maybeLoadLeave()` 与 `_loadMembers()`。**二三阶推演**：全为纯前端 JS 逻辑补刷与同源收口，零 wxml/wxss、零呈现口径变化、零 `cloudfunctions/`、零数据库/权限/接口字段/新埋点键与线上写动作；主包仅 `pages/classinfo/index.js` 增 6 行守卫与 `config.js` 等长升版，其余 3 处全落分包；新增 `scripts/check-cold-start-ready.js`（4 处真实回放 + 8 组反向变异全抓零假绿），校准 `check-mini-tools.js` 夹具与 `check-fee-voucher-summary.js` 锚点，全量门禁 245/0 全绿、bench-perf 9/9、证据包 `outputs/verify/1.1.0.3/`；未 push main / 未部署 / 未上传 / 未提审 / 未改线上数据与权限。
>
> **历史版本：1.1.0.2（每日洞察三项纯前端分包增强 + rework-1 4 类暗卷实锤缺陷整改 + rework-2 抽奖替补同轮去重）**（2026-12-31 · 承接本机 `miniprogram.bug 1.1.0.2-rework-2`，事件 `rework-1.1.0.2-lottery-dup-20261231-2`，资料 `4699-1`，`detail` 首行 `[已复述确认: card#1347]` 且承接已决卡片，按新规 1 直接开工、严禁重复弹复述确认 ask）。基于源分支 `autoloop/bug-20261231-1019`（`4de846a`）派生 `autoloop/bug-20261231-1034`，严格保持 `APP_VERSION = 1.1.0.2` 不升版不跳号（本地/远端均无 `v1.1.0.2` 撞号），严禁改动 `scripts/bump-version.js` 与 `scripts/check-version-bump.js`。暗卷只读 Node 真实加载生产源码 100% 复现 1 项抽奖替补实质缺陷：`miniprogram/pkg-tools/utils/random-tools.js` `replaceLotteryWinner` 候选池原仅排除 `oldId`，未排除本轮其余在位中奖者（`last.winners` 全部成员），违背 `pick()` 单轮互不重复契约（2 人池一轮抽 2 人换第 0 位 100% 产出 `[m:2, m:2]` 同轮重复，3 人池 30 轮出现 13 次；`noRepeat=false` 与 `false->true` 切换/旧缓存 `drawnIds` 缺本轮其余中奖者两场景均复现）。修复：构造本轮全部在位中奖者 ID 集合 `curWinnerIds`（覆盖 `winners` 全部元素，自然含 `oldId` 与同轮其余中奖者），候选池排除所有 `curWinnerIds`（排除后为空返回 `null` fail-closed）；`noRepeat === true` 时同步将 `Object.keys(curWinnerIds)` 全部原 winners 的 ID 与新补抽 `winner.id` 补齐写入 `nextDrawn`（`drawnSet` 去重不重复追加），确保 `false->true` 切换后下一轮也不再抽回本轮在位中奖者。`scripts/check-lottery-replace.js` 补齐场景 A/B 真实回放断言（2 人池返回 `null`、3 人池 30 轮 0 次同轮重复、`noRepeat=true` 补齐本轮其余中奖者入 `nextDrawn`）与反向内存变异自证（退回仅排除 `oldId`/仅补 `oldId` 必红），校准 3 处旧变异锚点，断言只增不减零假绿。**二三阶推演**：仅改 `pkg-tools` 1 纯函数与对应门禁，主包源码 0 B 增量、零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作，不改页面 wxml/wxss/`STORE_LOTTERY` 键结构与 `remainingCandidates`/`pick` 契约；全量门禁对比 `.workbuddy/closeout-red-baseline.txt` 零新增红、`bench-perf` 9/9、`local-ci-pack` 全绿，证据包 `outputs/verify/1.1.0.2/` 刷新。面向使用者的文字版更新日志见 `outputs/v1.1.0.2-更新说明.md`。
>
> **历史版本：1.1.0.2-rework-1（每日洞察三项纯前端分包增强 + 4 类暗卷实锤缺陷整改）**（2026-12-31 · 承接本机 `miniprogram.bug 1.1.0.2-rework-1`，事件 `rework-1.1.0.2-idea-20261231-1`，资料 `4695-1`，`detail` 首行 `[已复述确认: card#1347]` 且承接已决卡片，按新规 1 直接开工、严禁重复弹复述确认 ask）。基于当前干净 `main = b005dcb`（tag `v1.1.0.1`）派生 `autoloop/bug-20261231-1019`，合入每日洞察方案 1+2+3 的纯前端三分包改动（源分支 `autoloop/feat-20261231-0852` / `4ad5c85` 与合流未过审旁支 `autoloop/feat-20261231-0958` / `c361f4f` 的业务与门禁脚本），完整保留 main 中 1.1.0.0 全部纯前端修复（含 `schedule-board-core.js` SWAP 双向分组/互占/同课次预筛）与 1.1.0.1 全部云函数修复及 `outputs/v1.1.0.0-更新说明.md`、`outputs/v1.1.0.1-更新说明.md`，严禁覆盖或删改；严禁修改 `scripts/bump-version.js` 与 `scripts/check-version-bump.js`（保持现行 0..99 规范）、严禁引入废弃文件 `outputs/v1.0.9.100-更新说明.md`；严格按 `scripts/bump-version.js` 从 1.1.0.1 递增为 `APP_VERSION = 1.1.0.2`（本地/远端均无 `v1.1.0.2` 撞号）。对照 M1/M3/M5 根治暗卷只读 Node 真实加载生产源码 100% 复现的 4 类实质缺陷：① `pkg-affairs/fee/index.js` `_deriveGroups` 与 `utils/fee-money.js` `normalizeNoteKey` 同源匹配（导出 `normalizeNoteKey` 作单一真源），根治「活动-零食」「打印 10份 资料」「班会（投影）」「购买 20元 物料」4/5 合法类别点击后 `feeMatchCount=0` 空屏；② `pkg-tools/tool-lottery/index.js` `onReplaceWinner` 与 `utils/random-tools.js` `replaceLotteryWinner` 严格校验原始 `dataset.idx`/`idx` 为非空非负整数（同 `onCopyGroup` 口径），根治 `Number("")===0` 静默篡改第 0 位中奖者；③ `replaceLotteryWinner` 候选池始终排除被替换原中奖者 `old.id`（`noRepeat===false` 禁止自换/抽回原中奖者、无候选 `null` fail-closed；`noRepeat===true` 同时排除 `old.id` 并补写 `nextDrawn`，杜绝抽回刚弃权者）；④ `pkg-manage/utils/schedule-gaps.js` `derivePickerQuickList` 过滤 null/undefined 空元素防 `weekOf(it)` 裸读 `it.id` 抛 TypeError。三门禁 `check-{fee-category-summary,lottery-replace,picker-quick-list}` 补齐 4 类缺陷真实回放断言与反向变异自证（断言只增不减、零假绿）。**二三阶推演**：全落 `pkg-manage`/`pkg-affairs`/`pkg-tools` 三分包、主包源码 0 B 业务增量（仅 `config.js` 等长升版），零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作，不改底层真源与呈现布局，SWAP 分支完全不动与 1.1.0.0 预筛修复正交；全量门禁对比 `.workbuddy/closeout-red-baseline.txt`（13 项）零新增红、`bench-perf` 9/9、`local-ci-pack` 全绿，证据包 `outputs/verify/1.1.0.2/`；未 push main、未部署、未上传、未提审、未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.1.0.2-更新说明.md`。
>
> **历史版本：1.1.0.1（独立验收退回就地变基合流：基于 main=b19c215 / v1.1.0.0 加速快进并保留 1.1.0.0 全部纯前端修复）**（2026-12-31 · 承接本机 `miniprogram.bug 1.1.0.1-rework-1`，事件 `rework-1.1.0.1-duty-slot-rebase-1`，资料 `4687-1`，`detail` 首行 `[已复述确认: card#1348]` 且承接已决卡片，按新规 1 直接开工、严禁重复弹复述确认 ask）。源分支 `autoloop/bug-20261231-0900`（`46c681c`，1.1.0.1）暗卷复核确认云函数 `dutySlotOf` 五参 + 4 云函数 8 处调用点补全与门禁/实证逻辑均无缺陷，但派生自旧 `main=f25b9ac`（v1.0.9.99），而主线已推进至 `main=b19c215`（tag v1.1.0.0），致 `git merge-base --is-ancestor main <源分支>` 为 False 无法快进、`check-release-docs.js` 缺 `outputs/v1.1.0.0-更新说明.md` 翻红。整改：基于当前干净 `main=b19c215`（tag v1.1.0.0）派生 `autoloop/bug-20261231-0952`，三方合流 `46c681c` 的全部云函数修复（`cloudfunctions/common/week.js`、`cloudfunctions/{duty,schedule,export,cron-weekly}/index.js`）与门禁脚本（`scripts/check-duty-rework3.js`、`scripts/check-{duty-music-p5,clean-label}.js`），与 1.1.0.0 纯前端业务文件零重叠；完整保留 1.1.0.0 全部 4 处纯前端修复、4 个新门禁、`DECISIONS.md`/`CHANGELOG.md`/`HANDOFF.md` 记录及 `outputs/v1.1.0.0-更新说明.md`，严禁合入未过审旁支 `autoloop/feat-20261231-0852`（`4ad5c85`）。严格保持 `APP_VERSION = 1.1.0.1` 不升版不跳号（双边无 v1.1.0.1 tag、沿用 1.1.0.0 → 1.1.0.1 规范），校准 `outputs/v1.1.0.1-更新说明.md` 基线为 `main=b19c215 / v1.1.0.0`、版本 A/B 齐全、受影响云函数清单如实。重跑完整本地闭环与实证刷新 `outputs/verify/1.1.0.1/`；纯云函数后端逻辑零前端业务码、零数据库/权限/接口字段/线上写动作，需本人确认后再部署受影响云函数生效；未 push main、未部署、未上传体验版/提审、未改线上数据与权限。
>
> **历史版本：1.1.0.0（每日巡检 4 处纯前端分包实锤缺陷修复 · 避号进位）**（2026-12-31 · 承接本机 `miniprogram.bug daily-bug`，事件 `daily-bug-20261231-1`，资料 `4673-1`，基线 `main = f25b9ac` / 1.0.9.99，全量门禁 236/0 零新增红，4 处均已 Node 真实加载生产源码 100% 复现，根因与方案已明确、属新规 1「每日巡检已明确根因的自动化修复单」豁免直接开工、未重复弹复述确认 ask）。基于干净 `main = f25b9ac` 派生 `autoloop/bug-20261231-0843`，按 `bump-version.js` 口径从 1.0.9.99 进位；因本地/远端历史旧支已占用 `v1.0.10.0`~`v1.0.10.7`，按「1.0.9.100 后进位为 1.1.0.0」避号升 **1.1.0.0**（本地/远端均无 v1.1.0.0 tag、无撞号）。对照 M1/M3/M5 就地根治 4 处缺陷：① `pkg-tools/tool-shuffle/index.js` `onOutputChange`/`onGroupByChange`（补 `stampText: ''`）/`_clearResultForParamChange` 与 `onSourceChange` 同源写空缓存，根治切模式/改分组/改参数退出重进复活旧结果；② `pkg-manage/attendance-history/index.js` `_applyMemberView` 与 `_applySessionView` 同源判 `keep`，筛除已展开成员时递增 `_memberDetailSeq` 并清空展开态/在途明细，根治取消筛选后莫名自动展开与脏回包；③ `pkg-manage/utils/schedule-board-core.js` `openPicker` 的 `SWAP` 分支用 roster 建 `id->groupTag` 映射，预筛双向分组/互占/值日同 `sessionId`/演讲同 `date`+`slot` 冲突，与 `duty-sheet._dualCandidates` 及后端同构，与 card#1347 方案 1 完全正交；④ `pkg-affairs/leave/index.js` `onLoad` 记 `_wantApproveTab`/`_manualTabSwitched`，`authChecked === false` 订阅一次 `app.ready()`，`canApprove` 翻真补「审批」分段项、按意图切 tab 并补拉待批/已处理列表，与 `mine`/`roster`/`classes` 同源。**二三阶推演**：四处全落三分包、主包源码 0 B 增量，零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作，不改底层真源与呈现布局；新增 `check-{shuffle-clear-cache,attendance-member-expand,board-swap-candidates,leave-approve-ready}.js` 四门禁（16 组反向变异全抓）并校准 4 处既有门禁锚点与回放桩（断言只增不减零假绿），全量门禁 **240/0** 对比 `.workbuddy/closeout-red-baseline.txt`（13 项）零新增红、`bench-perf` 9/9（P50/P95/P99=46.605/47.367/47.367 ms）、`local-ci-pack` 2452111 B / 430 条目 / 365 文件，证据包 `outputs/verify/1.1.0.0/`；未 push main、未部署、未上传、未提审、未改线上数据与权限，完成后切回干净 main 以全新 events id 派独立验收。面向使用者的文字版更新日志见 `outputs/v1.1.0.0-更新说明.md`。
>
> **历史版本：1.1.0.1（法定节假日调休周叠加跨周补课时 dutySlotOf 落位失配修复 · 纯云函数后端逻辑）**（2026-12-31 · 承接本机 `miniprogram.bug daily-bug`，事件 `daily-bug-20261231-2`，资料 `4678-1`，`detail` 首行 `[已复述确认: card#1348]` 且承接已决卡片，按新规 1 直接开工、严禁重复弹复述确认 ask）。基于干净 `main = f25b9ac`（tag `v1.0.9.99`）派生 `autoloop/bug-20261231-0900`，避号升 **1.1.0.1**（`v1.0.9.99` 已打 tag，并行分支已占 `1.0.9.100` 与 `1.1.0.0`，历史旧支 `v1.0.10.0~v1.0.10.7` 占位，本地/远端无 `v1.1.0.1` 撞号）。对照 M1 同源漏改根治写入侧/读取侧不一致：1.0.9.99-rework-2 已在写入侧 `common/schedule-core.js` `manualSlotOf` 改按 `classDateOf(cfg, wk, Number(o.toDay), cal) === date` 匹配调休周，但读取侧唯一真源 `common/week.js` `dutySlotOf` 仍按 `actualDow = weekdayOf(d.class_date)` 比 `toDay`，当调休周（周三 10-07 调休至周六 10-10）叠加跨周调入到周三的补课时 `actualDow=6 !== toDay=3` 恒失配，原课 OFF/调出时返回 null 丢弃补课值日、原课未停时错退回原节次并丢失临时教室 `toRoom`。整改：① `common/week.js` `dutySlotOf` 向后兼容扩展 `(d, shifts, wk, cfg, cal)`，传 `cfg && cal` 时按 `classDateOf(cfg, wk, Number(o.toDay) || Number(d.day_of_week), cal) === date` 匹配，未传时回落旧 `actualDow` 口径，保留 `b = base || {}` 兜底与补课落位优先；② 4 个云函数共 8 处调用点补传 `cfg`、`cal`（`duty` 5 处并行或复用、`schedule.loadWeekDuties` 增可选参数透传、`export.weekCsv` 并行取回、`cron-weekly.remindDuty` 补公共 cal 与按 `class_id` 缓存 cfg）。**二三阶推演**：纯云函数后端逻辑改动，零小程序前端业务码、零 wxml/wxss、零主包业务体积增量、零数据库表结构/权限/接口字段（新增可选参数向后兼容）/新埋点键/线上写动作，严守 Stage 4C 源码树 0 副本（`sync-common --check` 通过）；无跨周调入时 `resolveSlot` 等价零回归，其余读取端经 `dutySlotOf` 同源受益。新增 `scripts/check-duty-rework3.js`（真实加载生产 `week.js` 回放调休周叠加跨周补课两态 + 旧签名兼容 + 零回归 + 异课次隔离 + 8 处调用点静态契约 + 4 组反向变异全抓零假绿），校准 `check-duty-music-p5.js` 与 `check-clean-label.js` 锚点/桩。**需本人确认后再部署受影响云函数生效**（只 `tcb fn code update`，禁 `tcb deploy --only functions`）；未 push main、未部署、未上传体验版/提审、未改线上数据与权限。
>
> **历史版本：1.0.9.99-rework-2（独立验收退回就地整改 · 保持 1.0.9.99 不升版不跳号）**（2026-12-31 · 承接本机 `miniprogram.bug feishu-mp-wed-music-duty-rework-2`，事件 `rework-1.0.9.99-wed-music-duty-rework-2`，资料 `4663-1`，`detail` 首行 `[已复述确认: card#1331]` 且承接已决卡片，按新规 1 直接开工、严禁重复弹复述确认 ask）。基于源分支 `autoloop/bug-20261231-0749`（`179c3fe`，已含 1.0.9.98 主线 `9ce695d` 与 rework-1 改动）派生 `autoloop/bug-20261231-0800`，严格保持 `APP_VERSION = 1.0.9.99`（本地/远端均无 v1.0.9.99 tag、无撞号），严禁合入已作废旁支 `autoloop/feat-20261231-0758`（`c1cb6ca`）。独立验收 Node 实跑与证据包核查实锤 4 项必改问题并就地根治：① `cron-weekly/index.js` `manualFilled` 归组/扣减/槽位去重 3 处同源漏改（M1），改按 `session_id#date` 复合键与 `manualSet`，与 `schedule.generate` 逐字同口径，根治同课次兼有常规课（手动排满 2 人）与跨周补课时 `created:0` 静默漏排整节补课；② `common/schedule-core.js` `manualSlotOf` 移除多余 `Number(o.toDay) === weekdayOf(date)` 校验，改按 `classDateOf(...) === date` 匹配，根治 `cal.shiftFrom` 把周三(10-07)调休到周六(10-10)后 `weekdayOf=6 !== toDay=3` 致 `addManual` 误抛 41001；③ 前端 `scheduleAddManual` 三处调用点（`components/duty-sheet/index.js` 补 `d.classDate`、`pages/duty/index.js` 补 `this.data.addDate`、`pkg-manage/manual/index.js` 已有 `session.classDate`）同口径透传 `classDate`，根治从详情弹层加人落回 `regularSlot` 写错日期/查错天请假；④ 如实更新 `outputs/v1.0.9.99-更新说明.md` 的全部 5 个云函数改动文件清单与 11 个待确认部署云函数清单并重刷证据包。**二三阶推演**：全部为既有口径对齐（复合键归组、调休落位匹配、前端日期透传），不改接口契约/数据库结构/呈现样式/线上状态；零主包业务体积增量、零数据库、零权限、零接口字段（新增可选参数向后兼容）、零新埋点键、零线上写动作，需本人确认后再部署受影响云函数生效。新增 `scripts/check-duty-rework2.js`（`cron-weekly.generateWeek` 同场景实跑回放 created=2 vs 变异 created=0 + `manualSlotOf` 调休回放 + 前端 3 处接线 + 3 组反向变异全抓），校准 `check-schedule-generate-runtime.js` D4b 判据同步复合键口径；全量门禁 **236/0** 对比 `.workbuddy/closeout-red-baseline.txt`（13 项）零新增红、`bench-perf` 9/9 全绿（P50/P95/P99=46.875/48.058/48.058 ms）、`local-ci-pack` 2450754 B / 430 条目 / 365 文件，证据包 `outputs/verify/1.0.9.99/` 已刷新；未 push main、未部署、未上传、未提审、未改线上数据与权限，完成后切回干净 main，以全新 events id 派独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.99-更新说明.md`。
>
> **历史版本：1.0.9.98（信息页「添加/编辑倒数日」弹层底部按钮被导航栏遮挡修复）**（2026-12-31 · 承接本机 `miniprogram.bug feishu-mp-bug`，事件 `feishu-mp-bug-countdown-sheet-footer-a4ace8d926`，资料 `4651-1`，`detail` 首行 `[已复述确认: card#1329]`，按新规 1 直接开工、严禁重复弹 ask）。基线 `main = 1b3bb49`（`v1.0.9.97`），派生 `autoloop/bug-20261231-0726`，按 `bump-version.js` 升 **1.0.9.98**（本地/远端 `v*` 实号最高均 v1.0.9.97、双边无 v1.0.9.98 撞号），呈现类口径已在 `DECISIONS.md` 登记当日四要素。根因：信息页是带原生悬浮 `custom-tab-bar`（占位 98rpx）的 Tab 页，倒数日弹层 `<bottom-sheet footer="{{true}}">` 的 `.sheet-footer` 只提供上/左右留白（`padding: 20rpx 32rpx 0`），底部让位归页面 footer 自声明；而 `pages/classinfo/index.wxss` 的 `.f-actions` 仅 `padding: 16rpx 32rpx 32rpx;`，底部按钮落入悬浮底栏遮挡区。修复：① `.f-actions` 按全站同源双行兼容公式（同 `duty-sheet/index.wxss` `.ds-foot`、`pages/home/index.wxss` `.ci-foot`）补 `padding-bottom: calc(114rpx + env(safe-area-inset-bottom));` 与 `padding-bottom: calc(114rpx + max(env(safe-area-inset-bottom), 32px));`（老引擎回退行 + 安卓无安全区 32px 兜底行），左右由 32rpx 改 0 防与 `.sheet-footer` 重复叠加使按钮偏窄；② 经核实 `check-speech-board-page.js`（1.0.9.75 M1 反向锁）禁止 Tab 页 `<bottom-sheet>` 写死 `tabbar="{{false}}"`（防 body 内容落入悬浮底栏），故弹层保留默认底栏让位、`index.wxml` 不动。新增 `scripts/check-classinfo-countdown-footer.js`（8 组反向变异全抓零假绿），钉住底部边界隔离、左右不重复叠加与 Tab 页不写死 `tabbar="{{false}}"`，防再退回固定 32rpx。**二三阶推演**：只改本页 wxss 作用域内的 `.f-actions` 与该弹层一行 `tabbar` 调用参数，不改 `components/bottom-sheet` / `custom-tab-bar` 通用样式（全站其余 4 处 `footer="{{true}}"` 均位于无底栏分包二级页、保持原样），不改倒数日接口/云函数/数据库/历史数据与按钮点击逻辑；零 `cloudfunctions/`、权限、接口字段、新埋点键与线上写动作，主包业务体积近乎 0 增量；无待决策事项、风险可控。面向使用者的文字版更新日志见 `outputs/v1.0.9.98-更新说明.md`。
> **历史版本：1.0.9.99-rework-1（跨周调入闭环 4 处实跑缺陷整改 · 衔接 1.0.9.98 主线）**（2026-12-31 · 承接本机 `miniprogram.bug feishu-mp-wed-music-duty-rework-1`，事件 `rework-1.0.9.99-wed-music-duty-1`，资料 `4658-1`，`detail` 首行 `[已复述确认: card#1331]` 且承接已决卡片，按新规 1 直接开工、严禁重复弹 ask）。1.0.9.99 源分支 `autoloop/bug-20261231-0734`（`f097fc4`）独立验收退回：明卷 234/0 与证据包通过，暗卷只读 Node 实跑 100% 复现 4 处跨周调入闭环缺陷，且与已验收 1.0.9.98（`9ce695d`）同源分叉于 `1b3bb49`。基于最新 `main = 9ce695d`（tag `v1.0.9.98`）派生 `autoloop/bug-20261231-0749` 三方合流源分支、保留两线全部提交与门禁，严格保持 `APP_VERSION = 1.0.9.99` 不升版不跳号（本地/远端无 v1.0.9.99 tag、无撞号）。对照 M1/M3/M5 根治：① `common/schedule-core.js` 新增单一真源 `manualSlotOf`（`addManual` 支持可选 `payload.classDate` 向后兼容老调用、同源查 `incomingOf` 定跨周调入落位与正确 classDate，无 classDate 时常规课 `matchesWeeks` 为假或 `resolveSlot` 为空自动回落本周 `incomingOf`），根治跨周调入写错位日期/请假查错天与原课 OFF+跨周调入 41001 双失效；② `common/week.js` `dutySlotOf` 先按 `actualDow` 匹配 `incomingOf`，命中即返回补课落位（含 `toRoom`/`roomChanged`），未命中再走 `resolveSlot`；③ `schedule/index.js` `manualBoard` `bySession` 与 `generate` `manualFilled` 按 `${session_id}#${date}` 精确归组/扣减（向后兼容无日期兜底），根治常规课人数串补课格与手动排班误扣补课名额；④ `incomingDutyPlan` slot 透传 `toRoom`/`roomChanged`；⑤ `course/index.js` 撞车预检 `loadSessionShifts(pool, cfg.classId || 1)` 按班隔离。前端仅 `pkg-manage/manual/index.js` 透传 `session.classDate`（纯分包零主包增量）。**二三阶推演**：`common/` 唯一真源码树 0 副本（`sync-common --check` 必过），`duty`/`export`/`cron-weekly`/`schedule` 等读取端经 `dutySlotOf`/`incomingDutyPlan` 同源受益、常规课落位零回归；零数据库、零权限、零接口字段（新增可选参数向后兼容）、零新埋点键、零线上写动作，需本人确认后再部署 `schedule`/`cron-weekly`/`course` 云函数生效；`check-duty-music-p5.js` 补 ⑤ 15 项闭环真实回放 + ⑥ 6 组反向变异、`check-duty-crossweek-shift.js` 补临时教室透传断言与变异（断言只增不减、零假绿），校准 `check-schedule-generate-runtime.js` 假池夹具 `class_date` 与 D5 判据、`check-shift-room.js` 的 `dutySlotOf` 锚点（不放宽断言），全量门禁 **235/0** 对比 `.workbuddy/closeout-red-baseline.txt`（13 项）零新增红，`bench-perf` 9/9 全绿（P50/P95/P99=46.981/47.797/47.797 ms）、`local-ci-pack` 2450704 B / 365 文件 / 430 条目，证据包 `outputs/verify/1.0.9.99/` 已刷新；未 push main、未部署、未上传、未提审、未改线上数据与权限，完成后切回干净 main，以全新 events id 派 1.0.9.99 独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.99-更新说明.md`。
>
> **历史版本：1.0.9.99（周三第5节《音乐基础》值日缺失修复 · 云函数后端逻辑）**（2026-12-31 · 承接本机 `miniprogram.bug feishu-mp-wed-music-duty`，事件 `feishu-mp-wed-music-duty-card1331`，资料 `4653-1`，`detail` 首行 `[已复述确认: card#1331]` 且承接已决卡片，按新规 1 直接开工未重复弹 ask）。基于干净 `main = 1b3bb49`（`v1.0.9.97`）派生 `autoloop/bug-20261231-0734`，以已占用 `1.0.9.98`（并行分支 `autoloop/bug-20261231-0726`）为基准按 `bump-version.js` 避号升 **1.0.9.99**（本地/远端 `v*` 实号最高 v1.0.9.97、无 v1.0.9.99 撞号）。同源收口两处根因：①`cloudfunctions/schedule/index.js` `generate` 与 `cloudfunctions/cron-weekly/index.js` `generateWeek` 原将 `matchesWeeks` 过滤后的 `sessions` 传给 `incomingDutyPlan`，导致原周次 `weeks` 不含本周的跨周调入课次（如周三第5节《音乐基础》补课）按 id 找不到、静默漏排，`manualBoard` 亦漏补 `incomingOf` 跨周调入；改为传原始未过滤 `rawSessions`/`sessRows`，`manualBoard` 补 `incomingDutyPlan(sessRows, ...)`，与 `buildAiContext` 四处同源。②`schedule` 10 处 + `cron-weekly.generateWeek` 调用 `week.loadSessionShifts` 漏传 `classId`，读全表调课致别班串台误隐藏/误挪动本班课次；全部按班传 `classId`，与 `course`/`duty` 同源（`remindDuty` 全库维度保持）。**二三阶推演**：仅 2 个云函数后端 JS + 2 个门禁脚本 + 版本/发版文档改动，零小程序前端业务码、零数据库、零权限、零接口字段、零新埋点键、零线上写动作，严守 Stage 4C（源码树 0 份 `common/` 副本），需本人确认后再部署 `schedule`/`cron-weekly` 云函数生效；新增 `check-duty-music-p5.js`（常规/调课/跨周调入/多班隔离/岗位槽 + 反向变异自证）、校准 `check-duty-crossweek-shift.js`（四处接线传原始数组 + 6 变异，消除 M2 假绿），全量门禁 **234/0** 对比 `.workbuddy/closeout-red-baseline.txt`（13 项）零新增红，`bench-perf` 9/9 全绿（P50/P95/P99=46.605/47.559/47.559 ms）、`local-ci-pack` 2450068 B / 430 条目，证据包 `outputs/verify/1.0.9.99/`；未 push main、未部署、未上传、未提审、未改线上数据与权限，完成后切回干净 main，以全新 events id 派 1.0.9.99 独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.99-更新说明.md`。

> **历史版本：1.0.9.97（1.0.9.96 两条并行旁支变基合流）**（2026-12-30 · 承接本机 `miniprogram.feature sidebranch-auto-merge`，事件 `auto-sync-sidebranch-20261230`，资料 `4571-1`，`detail` 首行 `[已复述确认: card#693]` 且承接已决卡片、按新规 1 直接开工未重复弹 ask）。1.0.9.96 双仓同步后巡检发现实质漏网旁支 `autoloop/bug-20261230-0922`（`41338df`，含父提交 `81647b7` / `autoloop/feat-20261230-0856`，「每日洞察三项纯前端分包增强 + 1.0.9.96-rework-1 4 类缺陷整改」）与当前 `main = 505ce6e`（`v1.0.9.96`，「自习室纯选择题 + 1.0.9.96-rework-1 2 处旧主观题计数兼容」）同为 1.0.9.96 且分叉、无法快进。基于干净 main 派生 `autoloop/feat-20261230-1945`，以三方合流把旁支功能全量并入、保留两线全部提交与门禁脚本，按 `bump-version.js` 升 **1.0.9.97**（本地/远端 `v*` 实号最高 v1.0.9.96、双边无 v1.0.9.97 撞号；历史 v1.0.10.0~v1.0.10.7 属 1.0.8.x 时代旧口径已收口）。业务代码两线几乎不重叠，唯一重叠 `pkg-tools/tool-shuffle/index.js`（main 改 onLoad/onSourceChange/_save 的 sourceLabel 跨源核对、旁支末尾追加 onReshuffleUndone/onCopyUndone/onCopyGroup）自动合并且改动区域互不冲突，呈现类合流口径已在 `DECISIONS.md` 登记当日四要素。**跨领域对标与二三阶推演**：对标 Git Flow / Trunk-based「并行短分支各自过门禁后汇聚到集成分支」，三方合流保留双线历史与可追溯性优于 rebase 逐个重放（避免改写提交、分批冲突、门禁证据错位）；两线功能落在不同分包页面天然隔离、唯一重叠点靠语义叠加而非二选一；二阶——版本升 1.0.9.97 避让已占用 tag，发版文档覆盖两线内容，门禁脚本为两线并集（`run_all_gates.sh` 自动发现新增 `check-shuffle-undone-relay.js`）；三阶——两线各自 rework-1 修复（main 的 `stars.js`/`views.js` 计数兼容 + 旁支的请假/考勤/排序 4 类整改）必须同时保留，不因冲突解决丢失任一线修复。零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作、主包源码 0 B 增量；面向使用者的文字版更新日志见 `outputs/v1.0.9.97-更新说明.md`。

> **历史版本：1.0.9.96-rework-1（自习室线 · 旧主观题残留标星幽灵计数与类似题已背分子超分母）**（2026-12-30 · 承接本机 `miniprogram.bug feishu-mp-review-choice-only-rework-1`，事件 `rework-1.0.9.96-review-choice-only-rework-1`，资料 `4567-1`，源分支 `autoloop/feat-20261230-1915` / commit `948dd5b`，`detail` 首行 `[已复述确认: card#1312]` 且承接已决卡片、按新规 1 直接开工未重复弹 ask）。1.0.9.96 独立验收不通过：明卷 232/0、快进与证据包均通过，暗卷只读 Node 实跑 100% 复现 2 处旧本地存档（`xigai_review_v1`）向后兼容计数缺陷（M1/M5）。基于源分支派生 `autoloop/bug-20261230-1933`，严格保持 `APP_VERSION = 1.0.9.96`（本地/远端均无 `v1.0.9.96` tag、无撞号），呈现类口径已在 `DECISIONS.md` 登记当日整改四要素。①`pkg-review/utils/stars.js` `starCount(S)` 对 `q:` 开头键按 `C.isActiveQuestionId(k.slice(2))` 过滤，仅计活跃题目标星，`c:` 概念卡与 `claim:` 论断计数不变；作为顶部「★ 标星」/`metrics.star`/概念卡与论断「仅看已标星」总数三处单一真源，一处收口消除幽灵标星数，与 `starredQuestionIds(S)` 对齐。②`pkg-review/utils/views.js` `buildGen()` 的 `doneMem` 仅统计 `G.gqById(k) && D.isActiveType(q.type)` 的活跃类似题池（`D.GEN_POOL`）已背 ID，保证 `0 <= doneMem <= 108`，消除「背诵已标记 196 / 108」分子超分母；绝不物理删除 `S.stars` / `S.gen.memorized` 旧数据。**二三阶推演**：仅 `pkg-review` 独立分包 2 个纯函数改动、主包源码 0 B 增量，零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作，不改 `S`/`normState`/题库判分/存储结构/权限守卫真源与页面布局；`check-review-algorithms.js` 补 2 处真实回放断言与 2 组反向内存变异自证（现 71/0，70 组变异全抓、断言只增不减零假绿）；`node --check` 0 错、`normalize-eol` 修正 0 个 CRLF、wcsc 真编译通过、`check-src-bytes`、`check-release-docs` 4/0、全量门禁 **232/0** 对比 `.workbuddy/closeout-red-baseline.txt`（13 项）零新增红，`bench-perf` 9/9 全绿（P50/P95/P99=46.622/48.087/48.087 ms）、`local-ci-pack` 本地出包 2435562 B / 365 文件，证据包 `outputs/verify/1.0.9.96/{perf-diff.json,report.md,miniprogram-ci.zip,miniprogram-ci-metrics.json}`；未 push main、未部署、未上传、未提审、未改线上数据与权限，完成后切回干净 main，以全新 events id 派 1.0.9.96 独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.96-更新说明.md` 本轮回归点。

> **历史版本：1.0.9.96**（2026-12-30 · 自习室答题与练习仅保留单选/多选，移除写作/材料分析/论述，保留背诵模块，零云函数/零数据库/零权限/零接口字段/零呈现方向变更）：承接本机 `miniprogram.feature feishu-mp-review-choice-only`（事件 `feishu-mp-review-choice-only-card1312`，基线 `main = 9df5f61` / 1.0.9.95，全量门禁 232/0 零新增红，`detail` 首行 `[已复述确认: card#1312]`，按新规 1 直接开工未重复弹 ask）。基于干净 main 派生 `autoloop/feat-20261230-1915`，按 `bump-version.js` 升 **1.0.9.96**（本地/远端 `v*` 实号最高均 v1.0.9.95、双边无 v1.0.9.96 撞号），呈现类口径已在 `DECISIONS.md` 登记当日四要素。①`data/index.js` 新增单一真源 `ACTIVE_TYPES = ['single','multi']` 派生 `QUESTIONS`（103→92）、`ACTIVE_GEN_TYPES`/`GEN_ORDER`/`GEN_TYPE`/`GEN_REQ`/`GEN_POOL`（162→108），保留 `RAW_QUESTIONS`（103）与 `GEN_QUESTIONS`（196）母题溯源，`data/meta.js` `TYPE_LABEL` 收敛单选/多选；②`utils/core.js` `allActivePool`/`findAnyQuestion` 与 `utils/quiz.js` `startSessionPool` 双重过滤，新增 `isActiveQuestionId`/`activeStatIds` 对旧 `xigai_review_v1` 残留主观题 ID 在统计/错题/标星向后兼容忽略、不物理删数据；③`utils/mock.js` `PLAN` 改 `[['single',12],['multi',8]]`（23→20 题、90 分钟不变）、`isValidDraft` 对旧 23 题或含主观题草稿 fail-closed；④`utils/gen.js`/`blitz.js`/`views.js`/`extras.js`/`stars.js` 随活跃池收口，保留「答题练习/背诵复习」双模式与全部 12 背诵知识辅助板块；⑤更新 `index.js` 模拟卷 toast 与 `index.wxml` 练习/模拟/类似题口径文案。**跨领域对标与二三阶推演**：对标 Linear/Notion「筛选器选项与数据池单一真源」、飞书/腾讯文档「筛选收敛 + 旧记录向后兼容过滤」、Anki/Duolingo「练习卡片 vs 学习资料库分离」，双库活跃池 265→200、模拟卷 23→20、类似题池 162→108；`pkg-review` 独立分包零主包业务增量、不进 preloadRule、保留仅本人真实超管守卫，零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作。**门禁与证据**：`check-review-algorithms.js`（69/0，68 组变异）、`check-review-page.js`（76/0，75 组变异）按纯选择题口径校准并新增反向锁与 14 组内存变异全抓、断言只增不减零假绿；`node --check` 0 错、`normalize-eol` 修正 0 个 CRLF、wcsc 真编译通过、`check-src-bytes`、`sync-common --check` 源码树 0 副本、`check-decisions` 13/0、`check-release-docs` 4/0、`check-subpackages` 31/0、全量门禁 **232/0** 对比 `.workbuddy/closeout-red-baseline.txt`（13 项）零新增红，`bench-perf` 9/9 全绿（P50/P95/P99=46.913/47.650/47.650 ms）、`local-ci-pack` 本地出包 2435460 B / 365 文件，证据包 `outputs/verify/1.0.9.96/{perf-diff.json,report.md,miniprogram-ci.zip,miniprogram-ci-metrics.json}`；未 push main、未部署、未上传、未提审、未改线上数据与权限，完成后切回干净 main，以全新 events id 派 1.0.9.96 独立验收。

> **历史版本：1.0.9.95**（2026-12-30 · 每日巡检 4 处纯前端实锤缺陷修复，零云函数/零数据库/零权限/零接口字段/零呈现口径变动）：承接本机 `miniprogram.bug daily-bug`（`daily-bug-20261230-1`，基线 `main = 4fa271d` / 1.0.9.94，全量门禁 232/0 零新增红，属新规 1「每日巡检已明确根因的自动化修复单」豁免直接开工、未重复弹 ask）。基于干净 main 派生 `autoloop/bug-20261230-0839`，按 `bump-version.js` 升 **1.0.9.95**（本地/远端 `v*` 实号最高均 v1.0.9.94、双边无 v1.0.9.95 撞号），呈现类口径已在 `DECISIONS.md` 登记当日四要素。对照 M1/M3/M5 根治 4 处缺陷：①`pages/mine/index.js` `load()` 统计缓存键由不存在的 `p.class_id` 改按 `Number(p.classId || p.class_id || 0)` 分域，根治所有账号共用 `mnStats:undefined:<id>` 串缓存；②`pkg-affairs/notice/index.js` `onShow()` 切班分支同步重置 `_all`/`_readKeep`/`_retriedOnce`/`_passed` 并调用 `_syncCounts()` 后再 `load()`，根治误判 `hasContent=true` 闪假空态、失败跳过自动重试与筛选/已读串旧班及顶栏未读计数残留；③`tool-lottery` `onSourceChange` 清空内存态同步写空 `STORE_LOTTERY` 缓存（带 `sourceLabel`），`tool-shuffle` `_save()` 补 `sourceLabel`、`onLoad` 记 `_restoredSourceLabel`（旧缓存有非空且不等于当前 label 才判 `cacheMismatch`，平滑兼容老缓存）、`onSourceChange` 清空分支同步 `_save()` 写空缓存，杜绝退出重进复活旧 `drawnIds`/`rows` 与跨源恢复旧数字范围；④`pkg-manage/classes/index.js` `_syncRole()` 记录 `prevSuper`/`prevClassId`（`_load()` 回包同源记 `_myClassId`），身份翻真且教职工未加载时补调 `_loadStaff()`，本班 `classId` 变化时重算 `_allClasses`/`allClasses` 的 `isMine` 并重跑 `_applyFilter()`。**二三阶推演**：四处全落 4 个既有前端 JS，主包仅 `pages/mine/index.js` 1 行键名修正（零体积膨胀），零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作，不改既有纯函数契约与呈现口径。**门禁与证据**：四门禁共新增 14 组反向变异全抓，另校准 `check-mini-tools`（+1 变异）与 `check-shuffle-order-callout` 锚点，断言只增不减零假绿；`node --check` 0 错、`normalize-eol` 修正 0 个 CRLF、wcsc 真编译通过、`check-src-bytes`、`sync-common --check` 源码树 0 副本、`check-decisions` 13/0、`check-release-docs` 4/0、`check-subpackages` 31/0、全量门禁 **232/0** 对比 `.workbuddy/closeout-red-baseline.txt`（13 项）零新增红，`bench-perf` 9/9 全绿（P50/P95/P99=46.182/47.078/47.078 ms）、`local-ci-pack` 本地出包 2435964 B / 365 文件，证据包 `outputs/verify/1.0.9.95/{perf-diff.json,report.md,miniprogram-ci.zip,miniprogram-ci-metrics.json}`；未 push main、未部署、未上传、未提审、未改线上数据与权限，完成后切回干净 main，以全新 events id 派 1.0.9.95 独立验收。
> **历史版本：1.0.9.96-rework-1（每日洞察线 · 已通过假条误显修改重提 / 复制组下标 0 误操作 / 考勤课程汇总空元素崩溃与空态误导 / 组标题浮动布局）**（2026-12-30 · 承接本机 `miniprogram.bug 1.0.9.96-rework-1`（`rework-1.0.9.96-idea-20261230-1`，资料 `4499-1`），源分支 `autoloop/feat-20261230-0856` / `81647b7`，`detail` 首行 `[已复述确认: card#1296]` 且承接已决卡片，按新规 1 直接开工未重复弹 ask）。基于源分支派生 `autoloop/bug-20261230-0922`，严格保持 `APP_VERSION = 1.0.9.96`（本地/远端均无 `v1.0.9.96` tag、无撞号），呈现类改动动手前已在 `DECISIONS.md` 登记当日整改四要素。对照 M1/M3/M5 根治暗卷只读 Node 实跑 100% 复现的 4 类缺陷：①`pkg-affairs/leave/index.wxml` 第 216 行「修改重提」`wx:else` 改 `wx:elif="{{item.status === 'REJECTED' || item.status === 'CANCELLED'}}"`，已通过（APPROVED）假条不再误显 `onRefill` 静默 return 的死按钮、仅余「复制报备」；②`pkg-tools/tool-shuffle/index.js` `onCopyGroup` 校原始 `rawGi` 为非空非负整数（非 null/空串/布尔、`/^\d+$/`、0<=gi<groups.length），非法提示「该组暂无成员」且不写剪贴板，根治空串/null/空白/false 经 `Number()` 得 0 静默误复制第 1 组；③`pkg-manage/attendance-history` 三处——`utils/attendance-history-copy.js` `aggregateByCourse` 首行 `if (!r) return;` fail-closed 防 null/undefined 元素崩溃，`index.wxml` 按课次空态 `desc` 按 `onlyAnomalySession` 区分「当前区间无异常课次，关掉『仅看异常课次』试试」与「换日期区间或课次试试」，`index.js` `_applySessionView` 在已展开 `expandedKey` 不在新 `viewSessionList` 时递增 `_detailSeq` 并同步清空 `expandedKey:''/detailList:[]` 防展开态与明细残留；④`pkg-tools/tool-shuffle/index.wxss` `.sh-group-t` 改 `display:flex; align-items:center; justify-content:space-between;`、`.sh-group-copy` 去 `float:right` 消除浮动溢入下方行。**二三阶推演**：四处全落三分包、主包源码 0 B 增量，零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作；不改审批流、`onRowTap` 明细展开与异步竞态契约、主题令牌与 preloadRule；同源核对 `onRefill` 全仓唯一接线、`onRowTap` 的 `Number(ds.gi)` 来自 `wx:for` 下标非同类风险。**门禁与证据**：`check-leave-view-stats`（36 组变异）、`check-shuffle-undone-relay`（20 组变异）、`check-attendance-history-rank-rate`（22 组变异）共新增 8 组反向变异全抓、断言只增不减零假绿；`node --check` 0 错、`normalize-eol` 修正 0 个 CRLF、`check-src-bytes`、`check-release-docs` 4/0、`check-decisions` 13/0、全量门禁 **233/0** 对比 `.workbuddy/closeout-red-baseline.txt`（13 项）零新增红，`bench-perf` 9/9 全绿（P50/P95/P99=46.249/47.727/47.727 ms）、`local-ci-pack` 本地出包 2449590 B / 430 条目 / 365 文件，证据包 `outputs/verify/1.0.9.96/{perf-diff.json,report.md,miniprogram-ci.zip,miniprogram-ci-metrics.json}`；未 push main、未部署、未上传、未提审、未改线上数据与权限、未碰未跟踪空文件 `=`（card#1301 待本人拍板），完成后切回干净 main，以全新 events id 派 1.0.9.96 独立验收。**面向使用者的简明文字版更新日志**：本版为 1.0.9.96 三类新功能的验收整改——已通过假条不再出现点不动的「修改重提」、分组「复制本组」不再因空下标误复制第一组、历史考勤课程汇总与空态/展开态更稳、组标题排版更整齐，功能与 1.0.9.96 一致。

> **历史版本：1.0.9.96（每日洞察三项纯前端分包增强 · 历史考勤低出勤异常排序与课程汇总排行 / 请假快捷时长事由与一键报备 / 随机排序未完成接力与单组复制）**（2026-12-30 · 承接本机 `miniprogram.feature idea-20261230`（`4494-1`），源分支 `autoloop/feat-20261230-0856`，`detail` 首行 `[已复述确认: card#1296]` 且承接已决卡片，按新规 1 直接开工未重复弹 ask）。按 `scripts/bump-version.js` 升 **1.0.9.96**（本地/远端 `1.0.9.x` 实号最高 v1.0.9.94，并行分支 `autoloop/bug-20261230-0839` 已占 1.0.9.95、本分支主动避号杜绝撞号；历史早期 v1.0.10.0~v1.0.10.7 属 1.0.8.x 时代旧口径已收口），呈现类改动动手前已在 `DECISIONS.md` 登记当日四要素。三项全落既有独立分包、主包源码 0 B 增量（仅 `config.js` 等长升版），零 `cloudfunctions/`、零数据库、零权限、零接口字段、零新埋点键与零线上写动作。
>
> **面向使用者的简明文字版更新日志**：①历史考勤新增「仅看异常课次 / 低出勤优先 / 旷课降序」三种课次查看方式与「按课程汇总排行 · 低出勤优先」一键复制汇总；②请假表单选开始日期后可一键选 1/2/3 天自动算结束日期、「其他」事由新增常用事由胶囊、本人「我的申请」待审批/已通过卡新增「复制报备」；③随机排序新增「仅重排未完成」（已完成原位锁死）、「复制未完成」与分组模式每组「复制本组」。详见 `outputs/v1.0.9.96-更新说明.md`。

> **当前版本：1.0.9.94-rework-1（独立验收退回就地整改，保持 1.0.9.94 不升版、不跳号、不重复发版）**（2026-12-29 · 承接本机 `miniprogram.bug 1.0.9.94-rework-1`（`rework-1.0.9.94-idea-20261229-1`，资料 `4344-1`），源分支 `autoloop/feat-20261229-1030` / `9e6aac8`，`detail` 首行 `[已复述确认: card#1275]` 且承接已决卡片，按新规 1 直接开工未重复弹 ask）。基于源分支派生 `autoloop/bug-20261229-0933`，严格保持 `APP_VERSION = 1.0.9.94`（本地/远端无 `v1.0.9.94` tag、无撞号），呈现类改动动手前已在 `DECISIONS.md` 登记当日整改四要素。对照 `RULES-RECURRENCE.md` 根治 6 类缺陷（重点 M1 同源多点漏改、M3 静默失败、M5 状态语义漂移）：①`pkg-manage/classes/index.{js,wxml}` 新增只读全量 `allClasses`（`_load()` 同步，`onRandomToken()` 同步 `_allClasses` 并重跑 `_applyFilter()`），两处教职工绑班多选 `wx:for` 改遍历 `allClasses` 防被顶部快搜裁剪，同时根治重置口令后快搜命中旧口令，顶部班级卡 `classes`、`page-meta` 锁滚与 `#cl-card-` 锚点不动；②`pkg-affairs/notice/index.js` 抽 `_deriveSummary(rows,f,ou,kw)` 为摘要单一真源，`onCopyBatchSummary` 从当前 `list` 现算且 0 条拒复制，`onShow` 切班即清旧摘要，六处列表变更出口同步刷新，根治复制过期摘要与跨班串台；③`pkg-tools/components/tool-source/index.js` `_emit(opts)` 透传 `reset`，`onInvertExcluded`/`onPresetApply`/`onTemplateTap` 传 `{reset:true}`，`tool-lottery`/`tool-shuffle` 的 `onSourceChange` 遇 `d.reset` 同源清空旧结果/中奖记录/drawnIds，杜绝同名候选被旧 drawnIds 锁死；④`pkg-tools/utils/random-tools.js` `addPreset`/`normalizePresets` 拒纯分隔符空名单、`invertManualExcluded` 排除 X 组；⑤`onPresetApply`/`onPresetDelete` 严格校验 `dataset.i` 非负整数，根治非法下标误操作 0 号；⑥`onInvertExcluded` 空组弹「当前无可反选成员」不发 change。**二三阶推演**：六处全落三分包、主包 0 B 增量，零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作，不改既有真源与搜索四入口 `_syncDisplay()` 契约。**门禁与证据**：`check-classes-view.js`（基础+14 变异）、`check-notice-batch-summary.js`（基础+14 变异）、`check-tool-source-presets.js`（基础+19 变异）共新增 17 组变异全抓，校准 `check-notice-filter-sync.js`（13/0）与 `check-tool-source-search.js`（15 变异），断言只增不减零假绿；`node --check` 0 错、`normalize-eol` 修正 0 个 CRLF、wcsc 真编译通过、`check-src-bytes`、`sync-common --check` 源码树 0 副本、`check-decisions` 13/0、`check-release-docs` 4/0、`check-subpackages` 31/0、全量门禁 **232/0** 对比 `.workbuddy/closeout-red-baseline.txt`（13 项）零新增红，`bench-perf` 9/9 全绿（P50/P95/P99=46.995/47.660/47.660 ms）、`local-ci-pack` 本地出包 2435084 B / 430 条目 / 365 文件，证据包 `outputs/verify/1.0.9.94/{perf-diff.json,report.md,miniprogram-ci.zip,miniprogram-ci-metrics.json}`；未 push main、未部署、未上传、未提审、未改线上数据与权限，完成后切回干净 main，以全新 events id 派 1.0.9.94 独立验收。

> **历史版本：1.0.9.94（每日洞察三项纯前端分包增强：班级原生开学日/快搜周次/一键指引 · 通知筛选汇总重置/批量汇总/@催办 · 抽奖排序名单一键反选/常用名单本机收藏）**（2026-12-29 · 承接本机 `miniprogram.feature idea-20261229`，基线 `main = 3fef894` / 1.0.9.93，全量门禁 229/0，`detail` 首行 `[已复述确认: card#1275]`，用户已一次性拍板「全部实装方案1+2+3，全落三分包零主包增量」、按新规 1 直接开工未重复弹 ask）。基于干净 `main = 3fef894` 派生独立分支 `autoloop/feat-20261229-1030`，按 `bump-version.js` 升 **1.0.9.94**（本地/远端 `1.0.9.x` 实号最高均 v1.0.9.93、双边无 v1.0.9.94 撞号），呈现类改动动手前已在 `DECISIONS.md` 登记当日四要素。三项：①`pkg-manage/classes` 新建单一真源纯函数 `utils/classes-view.js`，原生 `<picker mode="date">` 开学日（默认今天）、派生「第 N/M 周 / 未开学 / 已结课」徽章、叠加教职工筛选的班名/口令/邀请码快搜与分场景空态、脱敏「入班指引」「教职工邀请话术」一键复制（后者双闸 `staffCodeShow`+`staffCode`），`_allClasses` 真源与 `page-meta` 锁滚/`#cl-card-` 锚点不动；②`pkg-affairs/notice` 扩展 `utils/notice-unread-copy.js` 增 `buildUnreadRemindCopy`（@脱敏姓名催办）与 `buildNoticeBatchSummary`（序号+标题+日期+60 字脱敏摘要），`_applyFilter` 派生筛选摘要条与 `onResetFilter` 复位四重筛选、`onCopyBatchSummary`、`onUnreadRemindCopy`（`ackDetailCanCopy`+`item.canSeeAck` 双闸），`_all`/`isUnreadForMe`/`withSwipe` 链与左滑手势不动；③`pkg-tools` 扩展 `utils/random-tools.js` 增 `invertManualExcluded`（严格锁定今日请假自动排除、仅翻当前组手动排除、不改入参）与独立键 `tool_custom_presets_v1` 的常用名单纯函数（最多 5 套、名称 ≤12 字、损坏 fail-closed），`tool-source` 组件 `onInvertExcluded`（复位 `onlyExcluded`/`searchKw` 并 `_emit()` 同步抽奖/排序双页）与 `onPresetSave/onPresetApply/onPresetDelete`（套用走 `_emit()` 防跨源串池），`TEMPLATES`/`tool_custom_items_v1` 与搜索四入口 `_syncDisplay()` 契约不动。**跨领域对标与二三阶推演**：对标 Notion/Linear 轻量派生标签与列表筛选、效率工具「当前视图即时摘要 + 一键复制发群」、消费级 App「视图快捷操作 + 本地预设收藏」，均否后端/接口/消息推送方案；三项全落三分包、主包源码 0 B 增量（仅 `config.js` 等长升版），零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作；新建 `check-{classes-view,notice-batch-summary,tool-source-presets}.js`（各 11/0、10 变异全抓）与校准 `check-next-duty-notice.js`（46/0），断言只增不减零假绿，全量 232/0 对比 `.workbuddy/closeout-red-baseline.txt` 零新增红，`bench-perf` 9/9 全绿、`outputs/verify/1.0.9.94/` 证据包（P50/P95/P99=46.392/47.458/47.458 ms、miniprogram-ci 出包 2433664 B / 365 文件）。**改动文件**：`miniprogram/pkg-manage/classes/index.{js,wxml,wxss}`、`miniprogram/pkg-manage/utils/classes-view.js`（新）、`miniprogram/pkg-affairs/notice/index.{js,wxml,wxss}`、`miniprogram/pkg-affairs/utils/notice-unread-copy.js`、`miniprogram/pkg-tools/components/tool-source/index.{js,wxml,wxss}`、`miniprogram/pkg-tools/utils/random-tools.js`、`scripts/check-{classes-view,notice-batch-summary,tool-source-presets}.js`（新）、`scripts/check-{notice-filter-sync,notice-unread-copy,tool-presets-clear,next-duty-notice}.js`、`miniprogram/utils/config.js`；文档 `DECISIONS.md`/`CHANGELOG.md`/`outputs/v1.0.9.94-更新说明.md`/`outputs/verify/1.0.9.94/{perf-diff.json,report.md,miniprogram-ci.zip,miniprogram-ci-metrics.json}`/`HANDOFF.md`。

> **历史版本：1.0.9.93（每日巡检 4 处纯前端实锤缺陷修复）**（2026-12-29 · 承接本机 `miniprogram.bug daily-bug`（`daily-bug-20261229-1`），基线 `main = eae62e1` / 1.0.9.92，全量门禁 229/0，4 处缺陷均经 Node 实跑 100% 复现，根因与方案已明确、属新规 1「每日巡检已明确根因的自动化修复单」豁免直接开工、未重复弹 ask）。基于干净 `main = eae62e1` 派生独立分支 `autoloop/bug-20261229-0841`，按 `bump-version.js` 升 **1.0.9.93**（本地/远端 `v*` 实号最高均 v1.0.9.92、双边无 v1.0.9.93 撞号），呈现类改动动手前已在 `DECISIONS.md` 登记当日四要素。四处：①`pkg-review/index.js` `searchHit` 命中 `visualTab==='claims' || claimsCh` 时复位 `claimStarOnly=false`（与 `_openCards` 复位 `cardStarOnly=false` 同源，根治仅看已标星态下搜未标星论断 0 条空屏 M1/M5）；②`_startSession` 仅 `Q.startSessionPool` 返回非空 `res` 后回写 `quizCh/quizType/quizLevel` 缺省归一 `'ALL'`（跨入口「再来一组」不串题、不错弹无题，失败保持原筛选 M1/M5）；③`pkg-review/utils/stars.js` `validStateShape` 补 `bOk` 中 `options` 字符串数组/`answer` 字符串与 `wOk` 中 `reasons` 逐项字符串校验（损坏备份 fail-closed 不崩类似题页 M3）；④冷启动 `authChecked=false` 异步登录就绪后 `pages/mine/index.js` 补 `bindOpen/selfTag/selfTier` + `setData` 回调 `this.load()` + `cs` 真补 `_loadAiSetting()` + `s` 真补 `_loadTestAccounts()`，`pkg-manage/roster/index.js` 记录旧 `prevManage/prevSeeNo` 仅权限翻转时补调 `_loadMembers()`（复用 `_rosterGen` 守卫，根治全员误显「未绑定」与值日负荷排序失效 M1/M5）。**二三阶推演**：四处全落 `pkg-review`、`pkg-manage/roster`、`pages/mine`，主包源码 0 B 增量、零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与呈现口径变化，不改 `S`/normState/题库判分/名册真源与既有权限判定真源。**门禁与证据**：`check-review-algorithms.js`（61/0，60 变异）、`check-review-page.js`（70/0，69 变异）、`check-mine-switch-sync.js`（10/0，9 变异）、`check-roster-copy-clear.js`（25 变异）共 15 组新增变异全抓、断言只增不减零假绿；`node --check` 0 错、`normalize-eol` 修正 0 个 CRLF、wcsc 真编译通过、`check-src-bytes`、`sync-common --check` 源码树 0 副本、`check-decisions` 13/0、`check-release-docs` 4/0、`check-subpackages` 31/0、全量门禁 **229/0** 对比 `.workbuddy/closeout-red-baseline.txt`（13 项）零新增红，`bench-perf` 9/9 全绿（P50/P95/P99=46.506/47.594/47.594 ms）、`local-ci-pack` 本地出包 2419171 B / 364 文件 / 12715 ms，证据包 `outputs/verify/1.0.9.93/{perf-diff.json,report.md,miniprogram-ci.zip,miniprogram-ci-metrics.json}`；未 push main、未部署、未上传、未提审、未改线上数据与权限，完成后切回干净 main，以全新 events id 派 1.0.9.93 独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.93-更新说明.md`。

> **历史版本：1.0.9.92-rework-1（独立验收退回就地整改，保持 1.0.9.92 不升版、不跳号、不重复发版）**（2026-12-28 · 承接本机 `miniprogram.bug 1.0.9.92-rework-1`（`rework-1.0.9.92-idea-20261228-1`），detail 首行 `[已复述确认: card#1260]` 且承接已决 card#1260，按新规 1 直接开工、未重复弹复述确认 ask）。1.0.9.92（源分支 `autoloop/feat-20261228-0929` / `4c71994`）独立验收不通过，暗卷只读 Node 实跑复现 6 处实质缺陷，基于源分支派生 `autoloop/bug-20261228-0957` 就地整改，严格保持 `APP_VERSION = 1.0.9.92` 不升版不跳号（本地/远端均无 v1.0.9.92 tag、无撞号），呈现类改动动手前已在 `DECISIONS.md` 登记当日整改四要素。六处：①`pkg-affairs/leave/index.{js,wxml}` 双胶囊显式传 `data-only="0"/"1"`、`onPendingOnlyConflict(e)` 按目标态幂等赋值，根治默认态点「冲突置顶」反被取反切进「仅看冲突」；②`pkg-review/utils/quiz.js` 补 `MODE_LABEL.starred` 与 `startSessionPool` starred 过滤（基于 `allActivePool()` 按 `S.stars['q:'+q.id]===true`、兼容章/题型/层级、空池返回 null），`index.js` `_startStarredSession` 复用 `_startSession('starred',...)`，使下拉开练/`quizAgain`/`starPractice` 三入口单一真源对齐；③`pkg-review/index.js` `_openCards` 复位 `cardStarOnly=false`、`starGo` 复用 `_openCards('ALL','')` 清旧筛选后再置 `cardStarOnly=true`，根治跨入口与 starGo 空屏；④`pkg-review/index.wxml` 备份恢复 textarea 显式 `maxlength="{{-1}}"` 解除微信默认 140 字截断；⑤`backupRestore` 同步 `_clearTimers()` 与 `case 'reset'` 同源；⑥`pkg-review/utils/stars.js` `validStateShape` 加固 `gen.batches` 每项 plain object 且 `no` 正整数、`items` 数组且每项含字符串 `id`、`usedIds` 字符串数组、`memorized` 布尔 map，损坏备份 fail-closed 不崩页。**二三阶推演**：六处全落 `pkg-affairs/leave` 与 `pkg-review` 两个独立分包、主包 0 B 增量，零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作；不改 `S` 学习进度/`normState`/`gensure`/题库判分契约与其余 6 种组卷模式。**门禁与证据**：`check-leave-view-stats.js`（31 组变异）、`check-review-page.js`（65/0，64 变异）、`check-review-algorithms.js`（54/0，53 变异）共 15 组新增变异全抓、断言只增不减零假绿；`node --check` 0 错、`normalize-eol` 修正 0 个 CRLF、wcsc 真编译 46 个 wxss 通过、`check-src-bytes`、`sync-common --check` 源码树 0 副本、`check-release-docs` 4/0、`check-subpackages` 31/0、全量门禁 **229/0** 对比 `.workbuddy/closeout-red-baseline.txt`（13 项）零新增红，`bench-perf` 9/9 全绿（P50/P95/P99=46.554/47.421/47.421 ms）、`local-ci-pack` 本地出包 2418531 B / 364 文件 / 10537 ms，证据包 `outputs/verify/1.0.9.92/{perf-diff.json,report.md,miniprogram-ci.zip,miniprogram-ci-metrics.json}`；未 push main、未部署、未上传、未提审、未改线上数据与权限，完成后切回干净 main，以全新 events id 派 1.0.9.92 独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.92-更新说明.md`。

> **历史版本：1.0.9.92（每日洞察三项纯前端分包增强：名册排序与脱敏复制 / 请假冲突快筛与报备 / 自习室标星与备份恢复）**（2026-12-28 · 承接本机 `miniprogram.feature idea-20261228`（`daily-idea-20261228-1`），detail 首行 `[已复述确认: card#1260]`，用户已一次性拍板「全部实装（方案1+2+3，全落三分包零主包增量）」，按新规 1 直接开工、未重复弹复述确认 ask）。基于干净 `main = f97baef`（1.0.9.91，本地/远端 `v*` 实号最高均 v1.0.9.91、双边无 v1.0.9.92 撞号）派生独立分支 `autoloop/feat-20261228-0929`，按 `bump-version.js` 升 **1.0.9.92**，呈现类改动动手前已在 `DECISIONS.md` 登记当日四要素。① **`pkg-manage/roster` 名册值日负荷排序 + 当前视角名单一键脱敏复制**：扩展 `utils/roster-copy.js` 单一真源，管理视图「按学号 / 值日最少 / 值日最多」三态排序（同次数学号升序稳排、教职工 X 组固定末尾，纯函数派生 `viewMembers` 不改 `members` 真源与 `listTransition`），非 UNBOUND 视角「复制当前名单（N 人）」`canSeeNo` 双闸（普通只读成员仅姓名；UNBOUND 原「复制未绑定名单」专属胶囊一字不动）；② **`pkg-affairs/leave` 待审批冲突置顶快筛 + 冲突报备一键复制**：扩展 `utils/leave-view-stats.js` 纯函数派生 `pendingShown`，顶部「共 N 条待审 · 含 M 条排班冲突」摘要与「冲突置顶 / 仅看冲突」切换、多班按班快筛，冲突归零自动退出「仅看冲突」防空态死锁、切 tab/subTab 与重载复位，冲突卡「复制冲突报备」`catchtap` 防误触假条预览、脱敏仅姓名/日期时段/冲突场次、失败有 toast；③ **`pkg-review` 标星收藏夹 + 本机进度备份恢复**：`core.js` 为 `S` 向后兼容扩展可选 `stars`（`normState` 缺省补空对象、重置同步清空），新建 `utils/stars.js` 标星/紧凑备份/严格 schema 校验恢复纯函数（坏串 fail-closed 不覆盖现存进度），概念卡/重点论断/练习题轻点标星持久化、概念卡与导航「仅看已标星」快筛与标星集一键速刷，顶部「备份/恢复」弹层纳入 `page-meta` 锁滚、严守 `check-review-page` 契约与 1.0.9.89 仅本人真实超管守卫。**跨领域对标与二三阶推演**：排序/导出对标飞书多维表格与 Notion 只读视图、审批快筛对标 Linear/飞书风险工单高亮与结构化抄送、标星与备份对标 Anki 聚焦队列与 Obsidian 纯文本备份严格恢复，详见当日 `DECISIONS.md`；三项均只在展示副本派生与本机存储补漏，主包源码 0 B 增量、pkg-review 不进 preloadRule，零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作。**门禁与证据**：`check-roster-copy-clear.js`（40 项回放/变异）、`check-leave-view-stats.js`（28 组变异）、`check-review-page.js`（59/0，含 9 组新增变异）、`check-review-algorithms.js`（48/0，含 4 组新增变异）与校准 `check-suite-notice-roster.js` 的 `_viewRows` 锚点，断言只增不减、零假绿；`node --check` 0 错、`normalize-eol` 修正 0 个 CRLF、wcsc 真编译通过、`check-src-bytes`、`sync-common --check` 源码树 0 副本、`check-release-docs` 4/0、全量门禁 **229/0** 对比 `.workbuddy/closeout-red-baseline.txt`（13 项）零新增红，`bench-perf` 9/9 全绿（P50/P95/P99=46.545/47.182/47.182 ms）、`local-ci-pack` 本地出包 2418279 B / 364 文件 / 9365 ms，证据包 `outputs/verify/1.0.9.92/{perf-diff.json,report.md,miniprogram-ci.zip,miniprogram-ci-metrics.json}`；未 push main、未部署、未上传、未提审、未改线上数据与权限，完成后切回干净 main，以全新 events id 派 1.0.9.92 独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.92-更新说明.md`。

> **历史版本：1.0.9.91（每日巡检 4 处纯前端实锤缺陷修复）**（2026-12-28 · 承接本机 `miniprogram.bug daily-bug`（`daily-bug-20261228-1`），基线 `main = 876bf58` / 1.0.9.90，全量门禁 228/0，均经 Node 实跑复现，根因与方案已明确、属新规 1「每日巡检已明确根因的自动化修复单」豁免直接开工、未重复弹 ask）。基于干净 `main = 876bf58` 派生独立分支 `autoloop/bug-20261228-0840`，按 `bump-version.js` 升 **1.0.9.91**（本地/远端 `v*` 实号最高均 v1.0.9.90、双边无 v1.0.9.91 撞号），呈现类改动动手前已在 `DECISIONS.md` 登记当日四要素。① **信息页跨班进入通知页静默丢短班名（M3）**：`pages/classinfo/index.js` `onOpen('notice')` 误读不存在的 `this.data.classList`，改读 `this.data.classChips` 并数值对齐 `Number(c.id) === Number(this.data.viewClassId)`，URL 带上 `&name=<短班名>` 供通知页导航标题与空态使用；② **类似题收起解析后切背诵/重答/重排答案静默隐藏（M1/M5）**：`pkg-review/index.js` `_clearGenAnswer()` 与 `utils/gen.js` `gReshuffleOptions()` 补 `fold = {}`，单选 `pick` 反选取消删 `g.fold[q.id]`、改选置 `g.fold[q.id] = false`；③ **全局检索直达单题残留上轮本组统计（M1/M5）**：`pkg-review/index.js` `case 'searchHit'` 的 `singleId` 分支补 `sessionRight = 0; sessionTotal = 0;`；④ **「我的」页切换测试账号/体验版漏刷身份徽章与值日统计（M1/M5）**：`pages/mine/index.js` `_afterSwitch(tip)` 同步取 `p`/`rt` 补齐 `isCounselor/selfTag/selfTier` 并在 setData 回调 `this.load()`。**二三阶推演**：四处均属同源补漏与状态复位，不改 `classChips` 构造/notice 解析/题库判分/存储结构/`S` 进度/`canSchedule/canSpeech/realIsSuper/demo/_feeFlags()` 与 `isOtherClass` 语义，页面布局、文案、交互口径与权限判定真源全不变；零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作。**门禁与证据**：`check-classinfo-switch.js`（75/0，8 组变异全抓，含「退回 classList 丢 name 必红」）、`check-review-algorithms.js`（44/0，43 组变异全抓）、`check-review-page.js`（50/0，49 组变异全抓）、新建 `check-mine-switch-sync.js`（5/0，辅导员/普通成员双态回放 + 4 组变异全抓），断言只增不减、零假绿；`node --check` 0 错、`normalize-eol` 修正 0 个 CRLF、`sync-common --check` 源码树 0 副本、全量门禁 **228/0** 对比 `.workbuddy/closeout-red-baseline.txt`（13 项）零新增红，`bench-perf` 9/9 全绿（P50/P95/P99=46.785/48.007/48.007 ms）、证据包 `outputs/verify/1.0.9.91/{perf-diff.json,report.md}`；未 push main、未部署、未上传、未提审、未改线上数据与权限，完成后切回干净 main，以全新 events id 派 1.0.9.91 独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.91-更新说明.md`。

> **历史版本：1.0.9.90（每周洁癖分支退回整改：补升版本 + 修 R13/R11 门禁误报）**（2026-12-27 · 承接本机 `miniprogram.bug neat-20261227-rework-1`（`rework-neat-20261227-1`），detail 首行 `[已复述确认: card#1250]`，按新规 1 直接开工、未重复弹 ask）。基于源分支 `autoloop/neat-20261227-2112`（`dc66937`）派生独立分支 `autoloop/bug-20261227-2137`，按 `bump-version.js` 升 **1.0.9.90**（本地/远端 `v*` 实号最高 v1.0.9.89、双边无 v1.0.9.90 撞号）。**本次为文档与代码铁律门禁维护，无界面或业务逻辑变更**：① R13（`scripts/check-code-iron-rules.js`）原正则扫描整个 HANDOFF.md，历史摘要段落含旧 `APP_VERSION` 时下一次升版即误报「主线版本不一致」——改为仅提取「## 【主线状态】」到下一个「## 」标题之间的正文区间校验，体积上限仍按全文；② R11 原未剔除 `{{...}}` 模板表达式，`<view wx:if="{{idx<a && b>0}}">` 被误报为非法 HTML 标签 `<a && b>`——改为先去注释、再以等长空格剥 `{{...}}` 后执行标签匹配（行号不变），`miniprogram/pages/duty/index.wxml` 的 3 处真实 `<span>` 基线棘轮保持不变；③ 自证补 2 条正向断言与 2 条变异断言（22/0 全抓），暗卷实跑复现两类误报均已消除。**二三阶推演**：R13 收口主线版本单一真源，R11 与 R12 同源先剥注释再解析表达式、等长空格保行号；仅改门禁脚本与文档/版本，零小程序业务码、零呈现口径、零 cloudfunctions/、数据库、权限、接口字段、埋点键与线上写动作。**本地校验与证据**：`node --check` 0 错、`normalize-eol` 修正 0 个 CRLF、wcsc 真编译通过、`check-src-bytes`、`check-release-docs`、全量门禁 **228/0** 对比 `.workbuddy/closeout-red-baseline.txt`（13 项）零新增红，`outputs/verify/1.0.9.90/{perf-diff.json,report.md}` 实证证据包；未 push main、未部署、未上传、未提审、未改线上数据与权限，完成后切回干净 main，以全新 events id 派 1.0.9.90 独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.90-更新说明.md`。

> **历史版本：1.0.9.89（小工具一行三列缩小布局 + 自习室迁至「我的」且仅本人真实超管可见）**（2026-12-27 · 承接本机 `miniprogram.feature feishu-mp-tools-review-layout`（`feishu-mp-tools-review-layout-card1241`，detail 首行 `[已复述确认: card#1241]`，按新规 1 直接开工、严禁重复弹复述确认 ask）。用户原话「小工具横着放一排，可以把现在的工具缩小。自习室仅我自己的账号可以看就行了，放在『我的』里面」。基于干净 `main = 9f61408`（1.0.9.88，本地/远端 `v*` 实号最高 v1.0.9.88、双边无 v1.0.9.89 撞号）派生独立分支 `autoloop/feat-20261227-1641`，按 `bump-version.js` 升 **1.0.9.89**，呈现类改动动手前已在 `DECISIONS.md` 登记当日四要素。① **信息页小工具一行三列缩小**：`pages/classinfo/index.wxml` 移除「自习室」（`data-key="review"`），保留抽奖/排序/AA 三格且图标 `size="{{32}}"`；`index.wxss` 改 `repeat(3, minmax(0, 1fr))`/`gap:12rpx`、卡片 padding `18rpx 8rpx`/圆角 `18rpx`、图标容器 `52rpx`、主副标题 `24rpx/20rpx` 并 `white-space:nowrap`，375px 及更窄屏单排整齐不换行不溢出；`index.js` `onToolTap` 移除 review 分支，三工具仍带 `classId` 跳转。② **「我的」页仅本人超管可见入口**：管理卡新增「自习室」行（`isSuper && realIsSuper && !demo`，`bindtap="openReview"`），`openReview()` 运行时三重身份校验后跳 `/pkg-review/index`，`onShow`/异步 `app.ready()`/`recheckAuth`/`_afterSwitch` 回调均同步下发 `isSuper/realIsSuper/demo`，普通学生/班委/辅导员/演示访客/切普通测试账号均不可见无残留（M5）。③ **自习室页面守卫**：`pkg-review/index.js` `onLoad` 加同口径守卫（`app.isSuper() && app.isRealSuper() && !demo`），非本人账号深链或异常路径直跳友好提示并 `navigateBack`，失败回退首页。④ **门禁校准**：`check-review-page.js` 由 2×2+自习室入口校准为 3 格单排缩小+已移除 review+「我的」页三重门控入口+守卫，45 组变异全抓；`check-review-algorithms.js` 校准入口断言与回放 getApp 桩并补 3 类守卫拒绝回放 + 3 组变异，38 组全抓。**跨领域对标与二三阶推演**：一行三列对标 iOS 控制中心/Google Drive 一行轻量快捷操作、入口收敛与权限对标消费级 App「管理入口收进『我的』按真实账号 gate」与单一真源 `isRealSuper()`，详见当日 `DECISIONS.md`；只在入口与呈现层改动，自习室 12 板块与题库、三工具内部逻辑、倒数日、`st-1~st-7` 档位、页面锁滚集合全不动，主包仅 +754 B、`pkg-review` 仍不进 `preloadRule`。**本地校验与证据**：`node --check` 0 错、`normalize-eol` 修正 0 个 CRLF、wcsc 真编译通过、`check-src-bytes` 631 文件通过、`check-release-docs` 4/0、全量门禁 **228/0** 对比 `.workbuddy/closeout-red-baseline.txt`（13 项）零新增红；刷新 `outputs/verify/1.0.9.89/`（bench-perf 9/9 全绿 P50/P95/P99=46.359/47.442/47.442ms、miniprogram-ci.zip 2398604 B / 编译 363 文件 / 39445 ms）；纯前端零 `cloudfunctions/`、数据库、权限、接口字段、新埋点键与线上写动作；未 push main、未部署、未上传、未提审、未改线上数据与权限，完成后切回干净 main，以全新 events id 派 1.0.9.89 独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.89-更新说明.md`。

> **历史版本：1.0.9.88-rework-1（独立验收退回就地整改，保持 1.0.9.88 不升版、不跳号、不重复发版）**（2026-12-27 · 承接本机 `miniprogram.bug 1.0.9.88-rework-1`（`rework-1.0.9.88-idea-20261227-1`），detail 首行 `[已复述确认: card#1226]` 且承接已决需求 card#1226，按新规 1 直接开工、未重复弹 ask）。基于源分支 `autoloop/feat-20261227-1130`（`c6d2af2`，本地/远端均无 v1.0.9.88 tag、无撞号、零 cloudfunctions/）派生 `autoloop/bug-20261227-1153`，就地根治暗卷只读 Node 实跑复现的 4 类实质缺陷：① **方案3双页致命回归**：`pkg-manage/manual/index.js`、`pkg-manage/speech/index.js` 的 `_applyView()` 改 `gaps.deriveBoardConflicts(g.activeDays, kind)` 串接 `deriveGaps` 展示副本，保留 `need/gap/unfilled` 并叠加冲突字段（仍不污染 `daysRaw`），根治「缺 N」徽章全消失与「只看未满」恒空态；② **方案3空态死锁与同日连排计数口径**：双页 `index.wxml` 仅看冲突胶囊 `wx:if` 改 `conflictCount > 0 || onlyConflict` 消除零冲突空态按钮隐藏死锁；`utils/schedule-gaps.js` 的 `sameDayPairs` 改按 `d.date + ':' + id` 计处数（对齐「N 处同日连排」文案，`sameDayMemberIds` 仍按人去重）；`check-board-conflict-guard.js` 去 `deriveBoardConflicts(this.data.daysRaw, ...)` 错误硬编码、补双页 s.gap>0 与 `onToggleUnfilled()` 留存缺口课次回放，11 组变异全抓；③ **方案2逐字加人必现漏分摊**：`pkg-tools/tool-aa/index.js` 的 `onMultiNamesInput` 将本次新增成员（不在旧 `multiMembers` 中）自动并入 `multiPartIds`（仅保留对旧成员的手动取消态），`onMultiMemberDel` 剔除后 `partIds` 归零与 `onMultiNamesInput` 同源回落全员 `members.map(m => m.id)`；`check-aa-multi-settle.js` 补逐字加人全员默认选中回放（40 元四人分摊丁应担 10.00 元）与 2 组变异，现 28 组全抓；④ **方案1退出丢草稿与损坏崩页**：`pkg-review/index.js` 的 `onUnload()`（清定时器前）与 `_startMock()`（起表后）补 `this._saveMockDraft(false)`，根治小程序点返回走 onUnload 不走 onHide 致草稿丢失；`utils/mock.js` `isValidDraft` 补 `pick` 各项字符串数组 / `text` 各项字符串 / `flags` 各项布尔值深层类型校验确保 fail-closed；`check-review-algorithms.js` 现 35 组、`check-review-page.js` 现 36 组变异全抓。**二三阶推演**：全链只在展示副本派生与草稿落盘补漏，不改 `daysRaw`/发布全量/提交字段契约，双页同源防 M1、fail-closed 防 M3、计数口径同源防 M5；呈现类改动动手前已在 DECISIONS.md 登记当日四要素。**本地校验与证据**：`node --check` 0 错、`normalize-eol` 修正 0 个 CRLF、wcsc 46 个 wxss 真编译通过、`check-src-bytes` 631 文件通过、`check-release-docs` 4/0、全量门禁 **228/0** 对比 `.workbuddy/closeout-red-baseline.txt`（13 项）零新增红；刷新 `outputs/verify/1.0.9.88/`（bench-perf 9/9 全绿 P50/P95/P99=46.747/47.587/47.587ms、miniprogram-ci.zip 2397953 B / 编译 363 文件 / 18809 ms）；主包 0 B 增量、纯前端零 cloudfunctions/、数据库、权限、接口字段、新埋点键与线上写动作；未 push main、未部署、未上传、未提审、未改线上数据与权限，完成后切回干净 main，以全新 events id 派 1.0.9.88 独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.88-更新说明.md`。

> **历史版本：1.0.9.88（每日洞察三项纯前端分包增强：模考断点续答与错题快筛 · AA 按笔部分分摊 · 排班冲突预警与发布体检）**（2026-12-27 · 承接本机 `miniprogram.feature idea-20261227`（`daily-idea-20261227-1`），`[已复述确认: card#1226]` 用户已一次性拍板「全部实装（方案1+2+3，全落三分包零主包增量）」，严禁重复弹复述确认 ask）。基于干净 `main`（v1.0.9.87，`_syncTimers()` 与 `_openCards()` 单一真源、26+28 组既有门禁断言只增不减）派生 `autoloop/feat-20261227-1130`，按 `bump-version.js` 升 **1.0.9.88**（本地/远端 `v*` 实号最高 v1.0.9.87、双边无 v1.0.9.88 撞号），呈现类改动动手前已在 DECISIONS.md 登记当日四要素。三项全落三个独立分包（`pkg-review` / `pkg-tools` / `pkg-manage`），主包 0 B 增量、严守 `check-subpackages ≤1460 KB` 与 `preloadRule` 不含新增分包；纯前端、零 `cloudfunctions/`、零数据库/权限/接口字段改动、零新埋点键。①**`pkg-review` 模考断点续答草稿 + 错题按章快筛**：`utils/mock.js` 新增独立 storage 键 `xigai_mock_draft_v1` 的纯函数草稿序列化/结构校验/恢复（不改 `xigai_review_v1`），模考选选项/输文本（节流）/标旗/切题/暂停/切板块/onHide 自动落盘，重进 intro 显示「继续上次模考（已答 X/23 · 剩 MM:SS）」与「放弃草稿重新组卷」，恢复复用 `_syncTimers()`，交卷/主动退出/重置学习记录同步清理，草稿损坏 fail-closed 回落 intro；`utils/views.js` 错题回顾区增按章节、来源（全部/练习场/类似题库）与「仅看未写三问归因」快筛（只过滤展示、保留全量 `S.wrong` 统计与原「立即重做全部错题」），每道错题增「单题重做」直达练习场单题模式；`check-review-algorithms.js` 补 7 条真跑回放断言 + 6 组变异（现 32 组全抓）、`check-review-page.js` 补 6 条静态契约 + 5 组变异（现 33 组全抓）。②**`pkg-tools` AA 多笔按笔勾选参与人（部分分摊）**：`utils/aa-split.js` `settleMulti` 支持每笔 `participants`（缺省或全员与旧行为 100% 兼容，全员走原一次性总额均摊，存在局部笔时逐笔整数分均摊、余数给该笔参与顺序前 R 人），严格守恒 `sum(paidCents)===sum(fairCents)===totalCents`、`sum(netCents)===0`、转账笔数 ≤ N-1 且 `sum(transfers)===sum(creditors)`；`buildMultiCopyText` 对局部消费标「仅 X、Y 分摊」、全员保持简洁人均，复用 `maskLongDigits` 连续 6+ 位打码；`tool-aa` 记一笔区增「分摊人」成员胶囊多选（默认全选、至少 1 人防除零、一键全选），删成员时 `_pruneItems` 单一真源同步剔除其余明细参与人、归零笔直接清理防孤儿/NaN；`check-aa-multi-settle.js` 补部分分摊回放 + 6 组变异（现 26 组全抓）。③**`pkg-manage` 值日/演讲排班看板冲突预警 + 发布体检**：`utils/schedule-gaps.js` 双页同源纯函数 `deriveBoardConflicts(daysRaw, kind)` 基于已下发 `day.leaveIds`（演讲页缺省 [] 降级）与当日各课次 members 识别「先排后批假」与「同日连排（≥2 场）」，只在展示副本挂红「请假」/橙「同日×N」徽章，绝不改 `daysRaw` 与 `openPicker` 全量候选；`schedule-board-core.js` 提供 `toggleOnlyConflict` 与 `publishWithCheck` 单一真源，双页顶部增「仅看冲突 · N」胶囊（0 冲突自动隐藏、与「只看未满」「按人查排」严格互斥、切周复位、0 冲突空态友好），点发布存在请假冲突/同日连排/空缺任一项时弹一次 `util.confirm` 摘要、零异常保持一键直发；新增 `scripts/check-board-conflict-guard.js`（静态契约 + 冲突纯函数/双页状态流回放 + 8 组变异自证）。全量门禁对比 `.workbuddy/closeout-red-baseline.txt` 零新增红，不 push main、不部署、不上传/提审、不改线上数据与权限。

> **历史版本：1.0.9.87（每日巡检自习室分包 4 项实锤缺陷修复）**（2026-12-27 · 承接本机 `miniprogram.bug daily-bug`（`daily-bug-20261227-1`）每日定时只读 Bug 巡检派单，基线 `main = 089b06d` / v1.0.9.86，根因与方案已明确、属新规 1「每日巡检已明确根因的自动化修复单」豁免直接开工、未重复弹 ask）。基于干净 `main = 089b06d` 派生 `autoloop/bug-20261227-0150`，按 `bump-version.js` 升 **1.0.9.87**（本地/远端 `v*` 实号最高 v1.0.9.86、双边无 v1.0.9.87 tag、无撞号）。呈现类改动动手前已在 DECISIONS.md 登记当日四要素。①**闪电战结算回前台崩溃 + 切页计时器冻死 + 恢复重置 15 秒（M3/M5）**：`utils/blitz.js` `pickBlitz()` 加 `if (!q) return null;` 越界守卫；`index.js` 抽 `onShow()` 与 `_switch(v)` 共用的 `_syncTimers()` 单一真源（仅在 `view==='blitz' && active && picked===null && idx<list.length` 时以 `_startBlitzClock(false)` 按剩余 leftMs 续计、仅在 `view==='mock' && active && !submitted && !paused && leftSec>0` 时恢复 `_startMockClock()`），`_startBlitzClock(reset)` 参数化（新开局/下一题传 true 重置 15000，恢复传 false 反推 startAt 不白嫖时限）。②**练习场空选静默判错 + 提交/自评缺防重入（M3/M5）**：`quizSubmit` 开头加 `if (this.ui.submitted) return;` 与仅客观题 `selection.length===0` toast 拦截（主观题仍可提交自评，`core.gradeObjective` 纯函数不动既有变异 2），`quizGradeShort` 开头加 `if (!this.ui.grading) return;`。③**三处跨入口跳概念卡旧筛选残留空屏（M1/M5）**：抽 `_openCards(ch, kw)` 统一复位 `cardCh/cardLevel/cardKnown/cardKw` 后收口 `searchHit`/`chCards`/`quizToCard` 三处入口（保留 `defaultUi` 原行与 WXML `data-act="chCards"` 锚点）。④**类似题「展开全部解析」撕裂与收起失灵（M5）**：`revealAll` 同步清 `g.fold[s.id]=false`、`gen.js` 单选 graded 改 `picked.length > 0 && !!f.revealed[q.id]`、`index.wxml` 客观题在 `item.graded || item.showAns` 显示收起/展开解析按钮，并补 `case 'fold'` 对未 graded 客观题切换 `revealed` 的最小闭环（防「按钮可见但点击无效」M3）。两门禁断言只增不减：`check-review-algorithms.js` 补 4 类真实 Page 交互回放断言 + 9 组内存变异（现 26 组全抓）、`check-review-page.js` 补 9 条静态契约断言 + 10 组内存变异（现 28 组全抓），全量门禁对比 `.workbuddy/closeout-red-baseline.txt` 零新增红、刷新 `outputs/verify/1.0.9.87/`。**跨领域对标与二三阶推演**见当日 DECISIONS.md；全改动收口 `pkg-review` 独立分包、主包 0 B 增量，零 cloudfunctions/、数据库、权限、接口字段、新埋点键与线上写动作；未 push main、未部署、未上传、未提审、未改线上数据与权限，完成后切回干净 main，以全新 events id 派 1.0.9.87 独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.87-更新说明.md`。

> **历史版本：1.0.9.86-rework-1（独立验收退回就地整改，保持 1.0.9.86 不升版、不跳号、不重复发版）**（2026-12-27 · 承接本机 `miniprogram.bug 1.0.9.86-rework-1`，detail 首行 `[已复述确认: card#1217]` 且承接已决需求 card#1217，按新规 1 直接开工、未重复弹 ask）。基于源分支 `autoloop/feat-20261227-0102`（`a5bb249`，本地/远端均无 v1.0.9.86 tag、无撞号、零 cloudfunctions/）派生 `autoloop/bug-20261227-0126`，就地根治暗卷只读实跑复现的 6 类阻断缺陷：① `utils/views.js` `buildView()` 由 6 参一律透传改 12 视图显式分发对应参数（home/quiz/wrong/progress→nowMs、blitz→uiBlitz、mock→uiMock、gen→uiGen），实跑 home.due/srsLabel 恢复考前压缩、blitz 进 playing、mock 进 exam（M1/M3/M5）；② 16 处 `<picker>` 的 `onPicker` 改由 `data-opt` 指向 options[idx].value（batchNo 取 batches[idx].no）解析真值并绑定当前下标 value，根治概念卡归零、quiz 无题、count 20→3、乱序开关反转（M3）；③ WXML 去 4 处 `.join('、')`（`core.analyzeRubric` 单一真源预拼 hit/missKeywordsText）、非法 `<b>` 改 `<text class="rv-bold">`、`width` 补 `%`、JS 4 处裸类名与 WXML 11 处裸色改 `rv-*` 并补 `.rv-sheet-num.flag`；④ `defaultUi()` 补 `claimsCh:'ALL'`、错题「回看本章概念卡」改绑 `chCards`、摘抄本 16 条唯一 `idx` 同步 `clozeAll`、`threeDirections` 取 `d.source`、progress 分母改 `C.allActivePool().length`（265）；⑤ `index.js` 补 `onShow()` 计时器恢复与 `_startMockClock()` 复用、`mockPause` 重建 timer、`mockFlag/Opt/Text` 与 mock 答题卡判对空项守卫；⑥ `check-review-algorithms.js` 补真实 Page 交互回放 + 新增 10 组变异（17 组全抓）、`check-review-page.js` 补 WXML/JS 静态契约 + 新增 13 组变异（18 组全抓），断言只增不减、35 组新增变异全部精确捕获零假绿（M2）。全量门禁 227/0 对比 `.workbuddy/closeout-red-baseline.txt` 零新增红、刷新 `outputs/verify/1.0.9.86/`（bench-perf 9 项全绿 P50/P95/P99=46.544/47.587/47.587ms、miniprogram-ci.zip 2379982 B / 编译 363 文件 / 15988 ms）。**跨领域对标与二三阶推演**见当日 DECISIONS.md；纯前端零 cloudfunctions/、数据库、权限、接口字段、新埋点键与线上写动作；未 push main、未部署、未上传、未提审、未改线上数据与权限，完成后切回干净 main，以全新 events id 派 1.0.9.86 独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.86-更新说明.md`。

> **历史版本：1.0.9.86（新增「自习室」按需独立分包，完整复刻习概期末复习助手 12 模块与全量题库）**（2026-12-27 · 承接本机 `miniprogram.feature feishu-mp-study-room-xigai`，`mp-feature-study-room-xigai-card1217`，detail 首行 `[已复述确认: card#1217]`，用户原始需求「将本机《习概期末复习助手.html》完整复刻到小程序用于期末复习」、card#1217 确认口径「入口名由『习概复习』改为『自习室』，其余方案全部确认准确、立即开工」，按新规 1 直接开工、未重复弹 ask）。基于干净 `main = 074e10d`（1.0.9.85）派生独立分支 `autoloop/feat-20261227-0102`，按 `bump-version.js` 升 **1.0.9.86**（本地/远端 `v*` 实号最高 v1.0.9.85、双边无 v1.0.9.86 tag、无撞号）。呈现类改动动手前已在 DECISIONS.md 登记当日四要素（含跨领域对标与二三阶推演）。新建独立按需分包 `pkg-review`（**不加入 app.json 的 preloadRule**，零拖慢首页/信息页与 pkg-tools 预加载），完整提取并复刻 708 KB 离线 HTML 的全部 12 板块与全量数据：18 章地图、62 概念卡、27 核心论断、22 易混辨析、16 时间线、11 对比表、5 流程图、5 答题模板、103 练习题、419 参考母题、196 精编生成题、25 档案依据、8 待核对清单。① 入口：信息页「小工具」区新增第 4 格「自习室」（副标题「习概 · 期末复习」），网格由 3 列改 2×2 整齐排布，不动抽奖/随机排序/AA 分账与 5 个底部导航栏；② 架构：数据拆 `pkg-review/data/` 8 模块（汇总 254 KB）、算法拆 `pkg-review/utils/` 纯函数内核（考前自适应 SRS、客观判分、主观采分点关键词、Cloze 遮词、模拟组卷、类似题生成、全局秒搜、急救小抄），单页 12 视图切换仅 setData 当前视图最小字段；③ 浏览器能力平替：localStorage→`wx.setStorageSync`（单一键 `xigai_review_v1`）、导出 txt/JSON→`wx.setClipboardData`、window.print→全屏考前急救小抄弹层+一键复制、Cmd+K→顶部全局搜索弹层；④ 门禁：新建 `check-review-algorithms.js`（全量算法与数据真跑 + 7 组内存变异自证）、`check-review-page.js`（呈现契约与 setData 最小载荷 + 5 组变异自证），校准 `check-subpackages.js` 与 `scripts/lib/mp-paths.js` 纳入第 4 分包并钉死「pkg-review 不进 preloadRule」反向锁（6 组变异自证）；全量门禁对比 `.workbuddy/closeout-red-baseline.txt` 零新增红、主包 1451.7 KB ≤1460 KB、pkg-review 707.9 KB <2048 KB、真跑证据包 `outputs/verify/1.0.9.86/`。零 cloudfunctions/、数据库、权限、接口字段、新埋点键与线上写动作；未 push main、未部署、未上传、未提审、未改线上数据与权限，以全新 events id 派独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.86-更新说明.md`。

> **历史版本：1.0.9.85（消除 5 主页面切换黑闪与强化顺方向横滑 + 底部通长底线改醒目红线）**（2026-12-26 · 承接本机 `miniprogram.feature feishu-mp-tabbar-redline-transition`，detail 首行 `[已复述确认: card#1207]`，用户原话「小程序五个主页面切换，还是会有一瞬间的黑色闪烁，而不是类似左右滑动的切换。并且底部导航栏下方的线是红线，要和视频一模一样」，按新规 1 直接开工、未重复弹 ask）。基于干净 `main = ebe5b15`（1.0.9.84）派生独立分支 `autoloop/feat-20261226-1550`，按 `bump-version.js` 升 **1.0.9.85**（本地/远端 `v*` 实号最高 v1.0.9.84、双边无 v1.0.9.85 tag、无撞号）。呈现类改动动手前已在 DECISIONS.md 登记当日四要素（含跨领域对标与二三阶推演）。① **根治 5 主页面切换瞬间黑闪**：`utils/theme.js` 新增 `WINDOW_BG`（`#F1F4F9`/`#0B0E13`，与 `app.wxss` `.t-light`/`.t-dark` 的 `background-color` 严格同源）与 `syncBackgroundColor()`（含 backgroundColor/Top/Bottom、try/catch 降级），在 `init`/`setMode`/`resync`/`onThemeChange` 四处与 `app.js onShow` 同步窗口底层底色，根治 `theme.json` 深色窗口 `#0E1116` 未同步致原生 switchTab 切换 5 个独立 WebView 瞬间露黑底；首帧就绪兜底 `READY_MS` 由 400ms 收敛至 160ms（保留 `loading===false` 秒出、数据就绪门控与降级语义），窗口底色与页面同源 + 首帧骨架直接可见消除空白闪黑再弹出；回访 lite 的 `will-change` 收窄为 `transform` 减少合成层重绘暗闪。② **顺方向明显横滑切页**：`app.wxss` 的 `paInLiteA/B/AR/BR` 由 `translateX(±6px)/.14s` 升为 `translateX(±40px)/.22s cubic-bezier(.22,.61,.36,1)`（约 375px 屏宽 10.7%，肉眼清晰顺滑），无 opacity 整页淡入、无错峰抖动，顶栏 nav-bar 与底栏稳固不动，`utils/page-anim.js` 的 `LITE_X/LITE_MS/LITE_TOTAL_MS` 同源同步，尊重 `prefers-reduced-motion`；5 Tab 原生路由与顺序、课表/值日切周手势零改动。③ **底部通长红线 + 深化弹线落点动效**：`app.wxss` 的 `--tab-track` 深浅双真源由浅灰改与 `--tab-line`（`#F53F3F`/`#FF6B6B`）同色系的醒目红线 `rgba(245,63,63,.45)`/`rgba(255,107,107,.48)`，`custom-tab-bar/index.wxss` 的 `.tab-track` 高度 2→3rpx 加辉光、`.tab-elastic-line` 渐隐端点 20%/80%→8%/92% 更饱满连贯加辉光，与既有 `stretch` 拉伸 / `settle` 弹簧回弹 / `tabLandDot` 落点圆点弹跳构成「一整条红色弹线随点击拉弹并在落点弹出圆点」质感；胶囊 92rpx / 占位 98rpx / `SIDE_RPX=85` / 580rpx 内容宽 / `TABBAR_LIFT_PX=32` / 全站 6 处让位 / 垂直分层不压字 / 5 Tab 路由 / HANDOFF 跨页交接 / 双图层红图标全稳定。门禁：`check-tab-enter-direction.js`、`check-suite-dark-ui.js` 校准横滑幅度/时长/就绪兜底并补变异自证，`check-tabbar-liquid.js` 补红线双真源正向断言与「退回灰线必红」变异、`diag-tabbar-motion.cjs` 补 H6 红线信号、新建 `check-window-bg-sync.js`（真跑 4 路径 + 6 组变异），断言只增不减；全量门禁对比 `.workbuddy/closeout-red-baseline.txt` 零新增红、主包 ≤1460 KB、真跑证据包 `outputs/verify/1.0.9.85/`。零 cloudfunctions/、数据库、权限、接口字段、新埋点键与线上写动作；未 push main、未部署、未上传、未提审、未改线上数据与权限，以全新 events id 派独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.85-更新说明.md`。

> **1.0.9.85-rework-1（独立验收退回就地整改，保持 1.0.9.85 不升版、不跳号、不重复发版）**（2026-12-26 · 承接本机 `miniprogram.bug 1.0.9.85-rework-1`，detail 首行 `[已复述确认: card#1207]` 且承接已决卡片 card#1207，按新规 1 直接开工、未重复弹 ask）。基于源分支 `autoloop/feat-20261226-1550`（`273d520`，本地/远端均无 v1.0.9.85 tag、无撞号）派生 `autoloop/bug-20261226-1810`，就地整改暗卷只读实跑复现 3 项缺陷：①**补齐页级窗口底色同步链路（M1/M3）**——`wx.setBackgroundColor` 是当前页级 API、5 Tab 间 switchTab 不触发 App.onShow，故在 `miniprogram/utils/theme.js` 的 `mount(page)` 与 `miniprogram/app.js` 的 `setTabBar(index)` 内同步调用 `theme.syncBackgroundColor()`，确保 5 Tab 首次加载及每次切换（含跨页切深浅后切回旧 Tab）均对齐当前页窗口底色；②**静态首帧与揭示底色三处同源（M1）**——`miniprogram/theme.json` light/dark 的 `backgroundColor` 与 `navigationBarBackgroundColor` 对齐 `WINDOW_BG`/`app.wxss`（`#F1F4F9` / `#0B0E13`），`miniprogram/components/nav-bar/index.js` 圆形揭示 `revealColor` 改读同源 `theme.WINDOW_BG.dark/light`，消除原生新建 WebView 首帧露 `#0E1116` 旧黑底；③**课表横滑防溢出（M2）**——`miniprogram/pages/timetable/index.wxss` 为 `.tt` 补 `overflow-x: hidden`（其余 4 主页已有 `overflow:hidden`，不破坏纵向滚动与 fixed 按钮）。门禁同步补强：`check-window-bg-sync.js` 新增 theme.json/WINDOW_BG/app.wxss 三处同源断言、`mount+setTabBar+resync` 八路径真跑回放与 5 组新增变异自证，`check-tab-enter-direction.js` 补 5 主页横向溢出防护 + 2 组变异，`check-dark-mode.js` 校准遮罩色判据为同源 `theme.WINDOW_BG`（断言只增不减、变异自证不降）；全量门禁 225/0 对比红基线零新增红、刷新 `outputs/verify/1.0.9.85/`。**跨领域对标与二三阶推演**见当日 DECISIONS.md；纯前端、零 cloudfunctions/、数据库、权限、接口字段、新埋点键与线上写动作；未 push main、未部署、未上传、未提审、未改线上数据与权限，完成后切回干净 main，以全新 events id 派 1.0.9.85 独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.85-更新说明.md`。

> **历史版本：1.0.9.84（停用验收录屏截图并清除历史媒体）**（2026-12-26 · 承接本机 `miniprogram.feature feishu-mp-drop-media-verify`，detail 首行 `[已复述确认: card#1198]`，用户原话「以后不用再录屏和截图了，清除所有录屏和截图，只需确认确保验收无问题即可」，按新规 1 直接开工、未重复弹 ask）。基于干净 `main = c6b4291`（1.0.9.83）派生独立分支 `autoloop/feat-20261226-1418`，按 `bump-version.js` 升 **1.0.9.84**（本地/远端 `v*` 实号最高 v1.0.9.83、双边无 v1.0.9.84 tag、无撞号）。本次为**验收证据链治理**，非业务功能或呈现改动：① 改中台 `C:\Users\PC\.agent-autoloop\rules.json` 三条规则（小程序新内容、小程序修Bug、小程序目标拆解与验收），彻底移除 Chrome+ffmpeg 录屏 `admin-demo.mp4`、`verify-mp-record.js` 模拟器录屏、`screenshots/` 与 `demo.mp4` 截图强制要求，仅保留代码门禁、report.md 文字报告、perf-diff.json 性能数据与逻辑验收确认（三条规则已核全文件录屏/截图关键词零残留）；② 清空 `outputs/verify/` 下全部历史录屏与截图（650 个 .mp4/.png、47.05 MB，含 1.0.9.45/1.0.9.48 等 18 个 git 跟踪文件用 `git rm` 移除）与 `preview/` 下 24 张历史调试 .png（4.63 MB），完整保留 169 个 report.md、perf-diff.json、ablation-baseline.md 等纯文字与数据报告及 `outputs/v*.md` 更新说明；③ 下线 `scripts/{verify-admin-record,verify-mp-record,check-verify-mp-record}.js`，全仓活跃脚本零引用残留，确保后续不再产生任何录屏或截图。**跨领域对标与二三阶推演**见当日 DECISIONS.md；纯前端业务代码零改动、零 cloudfunctions/、数据库、权限、接口字段、新埋点键与线上写动作，未 push main、未部署、未上传、未提审、未改线上数据与权限、未碰 `F:\LZXQ-XCX` 与微信开发者工具/模拟器/自动化端口，以全新 events id 派独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.84-更新说明.md`。

> **历史版本：1.0.9.83（底栏通长弹线轨线 + 课表按周调课提示 + 5 Tab 同向左右平滑转场）**（2026-12-26 · 承接本机 `miniprogram.feature feishu-mp-tabbar-tt-transition`，detail 首行 `[已复述确认: card#1193]`，按新规 1 直接开工、未重复弹 ask）。基于干净 `main = 30261a4`（1.0.9.82）派生独立分支 `autoloop/feat-20261226-1351`，按 `bump-version.js` 升 **1.0.9.83**（本地/远端 `v*` 实号最高 v1.0.9.82、双边无 v1.0.9.83 tag、无撞号）。呈现类改动动手前已在 DECISIONS.md 登记当日四要素（含跨领域对标与二三阶推演）。① **底栏通长弹线轨线**：`custom-tab-bar/index.{wxml,wxss}` 新增贯穿整排 5 个 Tab 的浅色半透明通长轨线 `.tab-track`（`left:0;right:0;bottom:6rpx;height:2rpx;pointer-events:none`，`app.wxss` 深浅双真源 `--tab-track`），红色弹性弧线 `.tab-elastic-line` 与落点圆点叠在其上按既有 `lineLeft/stretchLeft/stretchWidth` 与 `HANDOFF` 三拍滑动，视觉上是一条贯穿整排按钮的长线而非仅选中格下一小段，切 Tab 保持拉伸-回弹-圆点弹跳手感与跨页交接；胶囊高 92rpx / 总占位 98rpx / `SIDE_RPX=85` / `TABBAR_LIFT_PX=32` / 全站 6 处让位 / 垂直分层不压字一字不动。② **课表按天调课提示按周统计**：根因是 `tt.shifts()` 全学期数组经 `shList.length` 直接拼「本周有 N 处」；新建纯函数 `utils/timetable-shift-tip.js`（`weekShiftCount/weekShiftTip`），`pages/timetable/index.js` 的 `datesAll` 带 `date:ds` 后基于本周周一至周日 7 天日期集合过滤，仅统计 `from` 或 `to` 落在本周的去重条数，本周 0 处不展示；校历/调课弹层/其余提示零回归。③ **5 Tab 同向左右平滑转场与消除切页闪烁**：已向用户说明并确认边界（微信 WebView 原生 tabBar 不支持浏览器 View Transitions API，且课表/值日页已有左右滑切周手势，不改单页 swiper 壳子、不破坏切周手势）；`custom-tab-bar/index.js` 的 `HANDOFF` 增加 `dir`（`to>from` 左进场 `'l'` / `to<from` 右进场 `'r'`）并在 `syncActive` 消费交接时下发 `app.globalData.tabEnterDir`，`utils/page-anim.js` 的 `playReady` 从单一真源取走即清、`loading===false` 本地/缓存秒出立即开播不白等 `app.ready()`，5 个 Tab 页根节点挂 `{{paDir}}`；回访切页从原「上下错峰抖动」改为整块顺方向水平轻滑 ±6px（`app.wxss` 的 `paInLiteA/B` + 方向类 `.pa-dir-r` 覆盖的 `paInLiteAR/BR`，无错峰无 opacity 淡入、顶栏 nav-bar 与底栏稳固不动、`prefers-reduced-motion` 降级覆盖方向类）。门禁：`check-tabbar-liquid.js` 补通长轨线与方向断言及 3 组新增变异自证、新建 `check-timetable-week-shift-tip.js`（纯函数回放 + 4 组变异）与 `check-tab-enter-direction.js`（5 页接线 + 真跑回放 + 6 组变异）、`check-suite-dark-ui.js` 与 `diag-tabbar-motion.cjs` 校准回访 lite 为 X 轴顺方向无错峰并补左右镜像与方向交接断言（断言只增不减）；全量门禁对比 `.workbuddy/closeout-red-baseline.txt` 零新增红、主包 ≤1460 KB、真跑证据包 `outputs/verify/1.0.9.83/`。零 cloudfunctions/、数据库、权限、接口字段、新埋点键与线上写动作；未 push main、未部署、未上传、未提审、未改线上数据与权限，以全新 events id 派独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.83-更新说明.md`。

> **历史版本：1.0.9.82-rework-1（独立验收退回就地整改，保持 1.0.9.82 不升版、不跳号）**（2026-12-26 · 承接本机 `miniprogram.bug 1.0.9.82-rework-1`，detail 首行 `[已复述确认: card#1184]` 且承接已决需求「弹线落点」，按新规 1 直接开工、未重复弹 ask）。基于源分支 `autoloop/feat-20261226-1244`（`a0fedab`，本地/远端均无 v1.0.9.82 tag、无撞号）派生 `autoloop/bug-20261226-1301` 就地整改暗卷实跑 4 项缺陷：①`miniprogram/custom-tab-bar/index.js` `stretchLeft`/`stretchWidth` 改双向镜像对称预冲（向左切 `i<from` 左缘预冲至 `lineLeft(i)-OVER_RPX`=`36-14=22>=0` 不越界、右缘锚 `lineLeft(from)+LINE_W_RPX`，`stretchWidth=|lineLeft(i)-lineLeft(from)|+LINE_W_RPX+OVER_RPX` 恒等全跨距+14rpx；`4->0` 得 `[22,544]` width=522 与 `0->4` `[36,558]` width=522 镜像对称，原地轻拉伸 58rpx），根治向左切无左预冲反在右端倒缩 14rpx（M2 门禁与业务同源写错公式）；②`miniprogram/custom-tab-bar/index.wxss` `.tab-landing-dot` 基础规则 `opacity:1`（冷启动/二级页返回/切失败回退/reduced-motion 静态可见），仅 `.tab-ind.stretch .tab-landing-dot` 隐藏（`opacity:0;transform:scale(.4)`）、settle 期继续播 `tabLandDot`（0% opacity:0 弹跳到 100% opacity:1），根治无交接时首屏落点圆点永久隐身（M5）；③92rpx 胶囊内重新拉开垂直分层（弧线 `[4,10]` 回弹顶沿 11.68rpx / 圆点 `[11,17]` 弹跳峰值 18.3rpx 均 <= 文字下沿 20rpx / 文字 `[20,44]` bottom:20+line-height:24 / 选中图标 `[47,85]` translateY(-20rpx) 与文字留 3rpx 间隙、峰值顶沿 87rpx 距顶 5rpx 不顶出），根治弧线与圆点叠团压字；④`scripts/diag-tabbar-motion.cjs` H2 首帧判定由旧 `nL(0)=0` 改 `lineLeft(0)=36` 并补 H5 向左跨页 `4->0` 双向拉伸中间帧回放，根治「输出 indLeft=36rpx 却误判未发现」（M1/M2）。`scripts/check-tabbar-liquid.js` 校准旧单向预冲/关键帧断言并补「向左切左端预冲+双向对称宽度+向左 4->0 三拍真跑」「常态/无交接圆点可见+stretch 隐藏+settle 弹跳」「92rpx 垂直坐标不重叠」正向断言与 5 组新增内存变异自证（13 组全抓、断言只增不减）。胶囊 92rpx、总占位 98rpx、`TABBAR_LIFT_PX=32`、全站 6 处让位、5 Tab 路由与跳转、深浅配色真源一字不动；纯前端、零 cloudfunctions/、数据库、权限、接口字段、新埋点键与线上写动作。面向使用者的文字版更新日志见 `outputs/v1.0.9.82-更新说明.md`。

> **历史版本：1.0.9.82（底部导航栏改版为「弹线落点」悬浮圆角动效）**（2026-12-26 · 承接本机 `miniprogram.feature feishu-mp-tabbar-elastic`，detail 首行 `[已复述确认: card#1184]`，按新规 1 直接开工、未重复弹 ask）。基于干净 `main = a44a3b8`（1.0.9.81）派生独立分支 `autoloop/feat-20261226-1244`，按 `bump-version.js` 升 **1.0.9.82**（本地/远端 `v*` 实号最高 v1.0.9.81、双边无 v1.0.9.82 tag、无撞号）。把 5 个 Tab 的选中装饰从「蓝色液态满格遮罩块」改为「底部红色弹性弧线 + 落点小圆点」：切换时弧线像橡皮筋从旧格拉伸到新格（先拉伸再回弹，`lineLeft`/`stretchLeft`/`stretchWidth` 格内居中 + 覆盖 from→to + `OVER_RPX=14` 预冲 + settle 弹簧 overshoot 曲线），落点圆点由 `@keyframes tabLandDot` 随 `.settle` 挂类即播轻微弹跳震动；5 个 tab 图标 `on` 态经 `gen-icons.js` 统一改红 `#F53F3F`（86/86 云端清单零新增文件、零体积增量，nav-bar 返回首页图标同步呼应），`.tab-text.on` 与弧线/圆点同源 `--tab-line`（深色 `#FF6B6B`）；沿用 `HANDOFF`/`INSTANCES`/`syncActive`/`_preplace` 跨页交接，首页→我的跨多格与快速连点完整播放三拍无瞬移；胶囊占位 98rpx、`TABBAR_LIFT_PX=32`、`z-index:900`、全站 6 处让位、值日红点与 `prefers-reduced-motion` 降级一字不动。`scripts/check-tabbar-liquid.js` 校准为弹线落点几何并补 8 组内存变异自证、`scripts/diag-tabbar-motion.cjs` 补 H5 跨页换实例弹线中间帧回放；纯前端、零 cloudfunctions/、零数据库、零权限与接口字段改动。

> **历史版本：1.0.9.81-rework-1（独立验收退回就地整改，保持 1.0.9.81 不跳号、不重复发版）**（2026-12-26 · 承接本机 `miniprogram.bug 1.0.9.81-rework-1`，detail 首行 `[已复述确认: card#1167]` 且承接已决需求「去团费留班费 + 每日洞察三项增强」，按新规 1 直接开工、未重复弹 ask）。基于已显式合流 `78d6b73` 并升版 1.0.9.81 的干净基线 `959a13c`（完整保留 `main = 115f404` 三项修复与 `outputs/v1.0.9.80-更新说明.md`，本地/远端均无 v1.0.9.81 tag、无撞号）派生 `autoloop/bug-20261226-0941`，就地修复暗卷实跑复现 5 项缺陷：①`pkg-manage/attendance/index.js` `_decorate` 先算 `dc` 与局部 `onlyDirty = !!(this.data.onlyDirty && dc > 0)`，过滤与 setData 同用局部变量，根治保存/还原后改动归零空屏（M5）；②`pkg-affairs/fee/index.{js,wxml,wxss}` `onFeeMiniBarTap` 精确定位 `#fee-m-{{grp.key}}`（原通用 `.fee-month` 永远滚第 1 月）、聚焦态同步进 data `feeMiniFocusKey` 驱动 `.fee-mini-item.focus` 高亮且仅「按月非排行态再点同柱」取消聚焦、新增 `_clearMiniFocus` 单一真源在切按人/切班/切类型/搜索/凭证/最大单笔/排行开关复位，根治切视图/切班后重点击静默失效（M3/M5）；③`onFeeBigBadgeTap` 移除 `feeMonthOpen: {}` 保用户折叠态并核对 DECISIONS.md `.fee-rank` 只读排行浏览口径不虚标编辑/追加/删除/预览（M5）；④`onFeeRankCopy` 按 `feeAmountRank` 选 `feeRankedRows`（排行）/ `feeGroups` 展平（按月时间倒序）与屏幕同源、空明细 `util.toast('暂无可复制的消费明细')`（M3/M5）；⑤`pkg-tools/tool-shuffle/index.js` `onRowTap` 顺序模式调用 `_clearDefer()` 且 `onSourceChange`/`onOutputChange`/`onGroupByChange`/`onGroupValueInput`/`_clearResultForParamChange` 清结果同步置 `callout: null`，根治撤销顺延覆盖后续手动勾选与旧叫号台残留（M5）。三门禁 `check-{attendance-diff,fee-amount-rank,shuffle-order-callout}.js` 补行为回放与 11/15/13 组内存变异自证（断言只增不减，仅校准旧错误口径）。**跨领域对标与二三阶推演**见当日 DECISIONS.md；纯三分包主包 0 B 增量、零 cloudfunctions/、数据库、权限、接口字段、新埋点键与线上写动作；未 push main、未部署、未上传、未提审、未改线上数据与权限，以全新 events id 派 1.0.9.81 独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.81-更新说明.md`。

> **历史版本：1.0.9.81（显式合流漏网旁支：去团费留班费 + 每日洞察三项增强 + 每日巡检三项修复）**（2026-12-26 · 承接本机 `miniprogram.feature sidebranch-auto-merge`（`auto-sync-sidebranch-20261226`，detail 首行 `[已复述确认: card#693]`，按新规 1 直接开工、未重复弹 ask）。1.0.9.80 双仓同步后巡检发现实质漏网旁支 `autoloop/feat-20261226-0901`（`78d6b73`，去团费留班费 + 点名快标迟到与改动核对 / 班费迷你柱钻取与大额排行 / 顺序排队现场叫号台），与同为 1.0.9.80 的 `main = 115f404`（每日巡检三项纯前端分包缺陷修复）同基点 `ed67575` 分叉、无法快进。基于干净 `main = 115f404` 派生 `autoloop/feat-20261226-0932`，`--no-ff` 显式合流保留双方溯源，业务代码零重叠并集零丢失，仅 `CHANGELOG.md`/`HANDOFF.md`/`outputs/v1.0.9.80-更新说明.md` 三处文档冲突按「两边都留」消解；按 `bump-version.js` 从 1.0.9.80 升 **1.0.9.81**（本地/远端 `v*` 实号最高 v1.0.9.80、双边无 v1.0.9.81 tag、无撞号）。**跨领域对标**：合流对标 Git 三方合并与 Monorepo 单一真源（M2 三证：并集零丢失 + 各支原门禁已绿 + 合流后复跑全绿），版本对标 SemVer 发布唯一性；**二三阶推演**：二阶——两支业务文件零重叠自动并集、三处文档冲突「两边都留」、presentational 口径旁支已在 DECISIONS.md 登记、本轮不新引入呈现改动；三阶——复跑全量门禁对比 `.workbuddy/closeout-red-baseline.txt` 零新增红 + 真跑离线证据包 `outputs/verify/1.0.9.81/`，一次性交付独立验收，双仓同步属 `miniprogram.sync_main` 专属通道不在本单权限内；零 cloudfunctions/、数据库、权限、接口字段、新埋点键与线上写动作。
> **历史版本：1.0.9.80（每日巡检三项纯前端分包缺陷修复）**（2026-12-26 · 承接本机 `miniprogram.bug daily-bug`（`daily-bug-20261226-1`）每日定时只读巡检派单，基线 `main = ed67575` / v1.0.9.79，根因与方案已明确、属新规 1「每日巡检已明确根因的自动化修复单」豁免直接开工。基于干净 `main = ed67575` 派生 `autoloop/bug-20261226-0840`，按 `bump-version.js` 升 **1.0.9.80**（本地/远端 `v*` 实号最高 v1.0.9.79、双边无 v1.0.9.80 tag、无撞号）。经 Node 实跑复现三处纯前端分包缺陷，全落 `pkg-manage`/`pkg-affairs`/`pkg-tools`、主包源码 0 B 增量、零 cloudfunctions/数据库/接口/权限/WXML 呈现口径改动：①`pkg-manage/attendance-history/index.js` 引入单调递增请求序号 `_listSeq`/`_detailSeq`/`_memberDetailSeq`，`_resetExpand()` 与收起行同步递增作废在途请求，`.then`/`.catch` 双分支校验 seq 匹配且展开目标未变（`expandedMemberId===id`/`expandedKey===key`）才 setData，根治切人/切课次异步竞态串人串课致「复制此人记录」「复制本场异常」张冠李戴（M1/M3/M5）；②`pkg-affairs/leave/index.js` `_refreshImages` 的 apply() 改为实时读最新 `cur=this.data[listName]||[]` 按 cache 补写 imgUrl（保留 `reviewList` 调 `_applyReviewFilter`、`myList` 调 `_refreshMyView`），根治换链途中审批/删除/撤回卡片回流；`_doApprove` 即时移卡同步 `pendingCount` 与 `_syncSegText(nextPending.length)`；`_refreshMyView`/`onMyFilter`/`onTabChange` 复位 `_openId=null` 前一行清 `this._swipe=null`（保 `check-leave-view-stats.js` 锚点完整）；③`pkg-tools/tool-lottery/index.js` `onRedraw` 构造弹出后剩余 rounds 已中奖 id 集 `keepIds`，过滤改为 `!ids[String(id)] || keepIds[String(id)]`，根治跨模式重抽误抹早先轮次 drawnIds；`onCountTap`/`onStep`/`onCountInput`/`onCountBlur`/`onNoRepeatChange` 五处补 `if (this.data.rolling) return;` 防滚动期改参数撕裂。**跨领域对标与二三阶推演**：请求序号/代次守卫对标异步竞态「最新请求胜出」与 HTTP 请求取消（M3 静默失败），只读展示副本实时读真源对标「不变量单一真源」（M5），不放回中奖集合取剩余轮次并集对标「状态语义由权威记录派生」（M1/M5）；否「加全局 loading 锁死交互」（牺牲体验）与「在复制时再按当前人重新拉一次」（多一次请求且仍可能串）；二阶——展开/收起/切筛选/切课次/切视图的在途旧回包一律丢弃、审批即时同步分段待批数、滚动期参数冻结，单轮重抽与原不放回两轮行为零回归；三阶——三份定向门禁 `check-{attendance-history-rank-rate,leave-view-stats,lottery-rounds}.js` 补 5 类异步乱序回包、换链期间审删卡不回流、跨模式重抽与滚动期拦截回放及 12+16+10 组内存变异自证（断言只增不减，仅校准 `check-lottery-rounds.js` c3 旧错误夹具），钉成反向锁防复发；零 cloudfunctions/、数据库、权限、接口字段、新埋点键与线上写动作。**未做**：未 push main、未部署云函数/admin-web、未上传开发版/体验版、未提审发版、未改线上数据与权限、未碰 `F:\LZXQ-XCX` 与微信开发者工具/模拟器/9420 端口；待本人设体验版后真机验收，本轮以全新 events id 派独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.80-更新说明.md`。
> **历史版本：1.0.9.80（去团费留班费 + 每日洞察三项增强）**（2026-12-26 · 承接本机 `miniprogram.feature idea-20261226` `daily-idea-20261226-1`，detail 首行 `[已复述确认: card#1167]`，用户原话「三个方案都做，不要团费了，保留班费去掉团费」，按新规 1 直接开工、未重复弹 ask）。基于干净 `main = ed67575`（1.0.9.79）派生独立分支 `autoloop/feat-20261226-0901`，按 `bump-version.js` 升 **1.0.9.80**（本地/远端 `v*` 实号最高 v1.0.9.79、双边无 v1.0.9.80 tag、无撞号）。呈现类改动动手前已在 DECISIONS.md 登记当日四要素（含跨领域对标与二三阶推演）。**附加要求·去团费留班费**：`pkg-affairs/fee/index.{js,wxml}` 移除 `fee-seg` 切换条、`feeType` 恒锁 `'class'`（入参 `?type=league` 亦回落班费）、`navTitle` 与导出文案全走「班费」；`pages/mine/index.{js,wxml}`「班/团费总额」改「班费总额」、去分段切换与团费输入、`showFeeTotalRow` 仅看 `feeCanSetTotalClass`、保存固定传 `type:'class'`；`utils/util.js` `feeRights.showLeagueCard` 置 false（权限位与入参兼容），`utils/notice.js` 历史通知分类正则保留老团费归类不删库；校准 5 份班费门禁并补 `check-fee-perms.js` 反向锁（前端恢复团费入口必翻红）。**方案1（点名快标迟到预设分钟 + 未保存改动核对）**：新建纯函数 `pkg-manage/utils/attendance-diff.js`（与 `_dirtyOf` 同源比对 `_savedAtt`/`attMap`，派生 `isDirty`/`dirtyTip`「原正常→旷课」/`dirtyCount`/`changes`），`attendance/index.{js,wxml,wxss}` 加 `quickLateMinutes:0`（0/1/2/3/5/10/15 胶囊，默认 0 兼容原行为）、`_quickMark` 内联 Math.min/max/round 归一、`onlyDirty` 与 `onlyAbnormal`/`statusFilter` 严格互斥仅滤 `viewMembers` 不碰 `statusCounts` 与 `onSaveAll`，切日/切课/切组/保存/还原复位；新门禁 `check-attendance-diff.js` 9 组变异自证。**方案2（班费迷你柱钻取与最大单笔 + 大额排行脱敏复制）**：`fee-money.js` 新增 `sortByAmountDesc`（整数分降序、时间倒序、id 稳排、附 rank/pct/pctText、分母 0 兜底 0%）与 `filteredDetailCopyText`（复用 `maskDigits` 6+ 位打码、整数分合计守恒），`fee/index.{js,wxml,wxss}` 余额卡迷你柱 `onFeeMiniBarTap` 钻取定位对应月（再点取消聚焦、不破坏筛选态折叠守卫）、最大单笔 `onFeeBigBadgeTap` 开排行定位首位、按月区「按金额排序」开关与「复制当前明细」；新门禁 `check-fee-amount-rank.js` 8 组变异自证。**方案3（顺序排队现场叫号台与暂缓顺延）**：`random-tools.js` 新增 `deriveOrderCallout`（首/次未完成项与 allDone）与 `deferOrderRow`（目标未完成项移未完成区队尾并重编 no:1..N、已完成原位不动、未完成<2/已完成/越界 fail-closed 不改入参），`tool-shuffle/index.{js,wxml,wxss}` 仅在 `hasResult && outputMode==='order'` 顶部渲染叫号台（当前+下一位预告+「完成并叫下一位」+「暂缓顺延」+一步内存「撤销顺延」），与列表/复制发群读写同一 rows 真源并同步 `_recomputeProgress`+`_save`，切源/切模式/再排/重置勾选/完成推进清撤回栈；新门禁 `check-shuffle-order-callout.js` 8 组变异自证。**跨领域对标与二三阶推演**：去团费对标「前端入口彻底收口 + 后端历史只读兼容不删库」、点名对标分诊台/门店盘点「默认标签预设 + 变更清单复核」、班费对标财务看板「图表点击钻取 + 大额审计榜」、排序对标叫号屏与答辩主持台「当前进行 + 下一位预告 + 过号顺延」，详见当日 DECISIONS.md。三项全落三分包、主包只减不增、严守 `check-subpackages ≤1460 KB`；零 cloudfunctions/、数据库、权限、接口字段、新埋点键与线上写动作；全量门禁对照 `.workbuddy/closeout-red-baseline.txt` 零新增红、真跑证据包 `outputs/verify/1.0.9.80/`。**未 push main / 未部署 / 未上传 / 未提审 / 未改线上数据与权限**；待本人设体验版后真机验收，本轮以全新 events id 派独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.80-更新说明.md`。
>
> **历史版本：1.0.9.79（显式合流两项）**（2026-12-25 · 独立验收退回合流：把同占 1.0.9.79 的「课前演讲一键生成收敛」与「请假登记自适应弹层滑动修复」两分支合为一版，保持 **1.0.9.79 不跳号**，本地/远端 `v*` 实号最高 v1.0.9.78、双边无 v1.0.9.79 tag、无撞号。基于干净 `main = 4f3b6e0` 派生单一独立分支，`--no-ff` 显式合流 `autoloop/feat-20261225-1554`（72656fb）与 `autoloop/bug-20261225-1600`（7fc69bf），业务代码与 6 份门禁脚本并集零丢失）：
> - **① 课前演讲一键生成弹层收敛为「按序号轮转」单主按钮 +「排班方式」**（严格对齐值日侧 1.0.9.72/1.0.9.73 形态，承接 `[已复述确认: card#1155]`）：纯前端改造 `miniprogram/pages/duty/index.wxml` 的 `spAiShow` 弹层，移除自然语言描述标签与 `textarea.sp-ai-input`、`sp-form-note`、`spAiError`、「智能排班」按钮与预览确认区（`spAiRows`/`sp-ai-actions`），仅留单全宽主按钮「按序号轮转」（`.ai-btn.primary.ai-btn-solo`，`onSpGenerate` + `spAiBusy` 忙碌禁用态/「生成中…」与防连点）+「排班方式 · 设置 ›」入口（`.ai-slot` 展示 `{{spGridSummary}}`，`onSpGenSlotOpen` 进入既有 `spSettingShow`）；去掉写死 `height="{{1280}}"` 交由 `bottom-sheet` 自适应高度并保留底栏安全让位。`onSpAiParse`/`onSpAiApply` 方法壳与文案清洗原位保留。校准 `scripts/check-{speech-need-rule,suite-dark-ui,speech-ai-pins,speech-slot-split}.js`（断言只增不减、补变异自证）。
> - **② 请假登记等自适应高度弹层无法上下滑动修复**（M3 静默失败，承接 `[已复述确认: card#1156]`）：`bottom-sheet/index.js` 的 `attached()` 抽出同源 `viewportMax = 'calc(72vh/92vh/78vh - (124+grabExtra)rpx)'`，同时以 `max-height` 与 CSS 变量 `--ss-viewport-maxh` 下发到宿主 `<spring-scroll>`；`spring-scroll/index.wxss` 的 `.ss-viewport` 增 `max-height: var(--ss-viewport-maxh, none)` 穿透 isolated 边界约束滚动视口。请假登记 `leaveSheet`/`leaveViewSheet`/`leaveEditShow`/首页 `leaveHomeSheet` 四处同源受益；固定 height 弹层与页面级 `<spring-scroll>` 兜底 `none` 零回归。合流另加固「灵动岛/刘海机型 `sheetCapStyle` 胶囊上限严于 92vh/78vh 时同源夹紧」，同步补 `scripts/check-sheet-scroll-viewport.js` 行为回放与内存变异自证；`check-dark-sweep.js` 纳入 `--ss-viewport-maxh` 运行时变量。
> - **共同边界**：纯前端改造，零 cloudfunctions/、数据库、权限、接口字段、新埋点键与线上写动作；全量门禁对照 `.workbuddy/closeout-red-baseline.txt` 零新增红、真跑证据包 `outputs/verify/1.0.9.79/`。**未 push main / 未部署 / 未上传 / 未提审 / 未改线上数据与权限**；待本人设体验版后真机验收，本轮以全新 events id 派独立验收。面向使用者的文字版更新日志见 `outputs/v1.0.9.79-更新说明.md`。
>
> **历史版本：1.0.9.78-rework-1**（2026-12-25 · 独立验收退回就地合流整改，保持 **1.0.9.78 不升版、不重复发版**：基于 `main = 43f7fd2` 显式合流 `888fffa` 的 `autoloop/feat-20261225-0937`（92e71df，四处文档/版本冲突「两边都留」完整保留 1.0.9.77 三项业务修复与 `outputs/v1.0.9.77-更新说明.md`）派生 `autoloop/bug-20261225-0945`，本地/远端均无 `v1.0.9.78` tag、无撞号）。5 项暗卷实跑缺陷全修：①[P0·M1] `pkg-affairs/leave/index.js` `_refreshImages` 的 apply() 补 `if (listName === 'myList') this._refreshMyView()`，换完临时图 URL 后同步重派生 `myShown`（保留当前 `myFilter`），根治假条缩略图空白；②[P0·M5] `pkg-affairs/utils/leave-view-stats.js` `filterMyList` 新增 `cleanRow` 浅克隆并强制复位 `offset:0, swiping:false` 隔离真源，根治真实微信 `setData({ ['myShown[i].offset']: -88 })` 原地写脏共享对象致切筛选/切 tab 卡死；`leave/index.js` `_loadMy()` 重载复位 `myFilter:'ALL'`（与 `_refreshImages('myList')` 仅同步图片保留筛选区分），根治已通过筛选下提交新待审批申请被隐藏；③[P1·M5] `pkg-tools/tool-lottery/index.js` `onLoad` 恢复旧缓存 result 补 `key:'cur_'+i`，`onRedraw` 的 history 与 roundGroups 统一取 `derived.history`、`drawnIds` 以弹出轮次 `last.winners` 退回，根治旧缓存降级单轮重抽 rounds/roundGroups 为 0 但 history 残留 2 条的顶部人次与列表撕裂；④[P1] `pkg-tools/utils/random-tools.js` `lotterySummaryText` 对留空自动标签「第 1 轮」不再重复拼「第1轮·」，仅自定义标签拼「第N轮·<label>」；⑤[P2] `pkg-manage/utils/attendance-history-copy.js` `memberAnomalyText` 对 `c.noText` 同步过 `maskLongDigits` 脱敏。三门禁 `check-{leave-view-stats,lottery-rounds,attendance-history-rank-rate}.js` 补 4/3/1 组行为回放与 10/7/7 组内存变异自证（断言只增不减，仅校准旧错误拼接断言），纯三分包主包 0 B 增量、零 cloudfunctions/、数据库、权限、接口字段、新埋点键与线上写动作。**跨领域对标与二三阶推演**见当日 DECISIONS.md。未 push main / 未部署 / 未上传 / 未提审 / 未改线上数据与权限，完成后以全新 events id 派回独立验收。
>
> **历史版本：1.0.9.78**（2026-12-25 · 显式合流漏网旁支 `autoloop/feat-20261225-0915`（`888fffa`）每日洞察三项分包增强：抽奖轮次标签归档与全量复制 / 请假状态筛选统计与已处理汇总复制 / 历史考勤多维排序与单人复制出勤率；四处冲突「两边都留」完整保留主线 1.0.9.77 与旁支 1.0.9.78 两批改动，按 `bump-version.js` 从 1.0.9.77 升 **1.0.9.78**，本地/远端 `v*` 实号最高 v1.0.9.77、双边无 v1.0.9.78 tag、无撞号，纯三分包零主包增量；未 push main / 未部署 / 未上传 / 未提审 / 未改线上数据与权限）：承接本机 `miniprogram.feature sidebranch-auto-merge`（`auto-sync-sidebranch-20261225`，detail 首行 `[已复述确认: card#693]`，按新规 1 直接开工、未重复弹 ask）。基于最新 `main = 43f7fd2`（1.0.9.77）派生 `autoloop/feat-20261225-0937`，`--no-ff` 显式合流旁支 `autoloop/feat-20261225-0915`（`888fffa`，merge-base `9781b71`），CHANGELOG／DECISIONS／HANDOFF／config.js 四处冲突按「两边都留」消解、19 个业务/门禁文件并集零丢失；三方合流后复跑全量门禁对比 `.workbuddy/closeout-red-baseline.txt` 零新增红与真跑证据包 `outputs/verify/1.0.9.78/`，一次性交付独立验收。零 cloudfunctions/、数据库、权限、接口字段、新埋点键与线上写动作。**跨领域对标与二三阶推演**见当日 DECISIONS.md。
>
> **历史版本：1.0.9.77**（2026-12-25 · 每日只读巡检三项纯前端分包缺陷修复：通知回执两位尾号 01~09 搜索命中 / AA 多笔删至 1 人状态撕裂 / 辅导员请假只读弹层同步与按人汇总 memberId=0 撞键）：承接本机 `miniprogram.bug daily-bug`（`daily-bug-20261225-1`）每日定时只读巡检派单（基线 `main = 9781b71` / v1.0.9.76，216 项门禁 0 失败，Node 实跑复现 3 处风险可控的纯前端分包明确代码缺陷，根因与方案已明确、属新规 1「每日巡检已明确根因的自动化修复单」，直接开工、未重复弹复述确认 ask）。基于干净 `main = 9781b71` 派生 `autoloop/bug-20261225-0902`，按 `bump-version.js` 升 **1.0.9.77**（本地/远端 `v*` 实号最高 v1.0.9.76、双边无 v1.0.9.77 tag、无撞号）。①`pkg-affairs/utils/notice-ack-view.js`：`_hitOne` 对后端 `partitionAck` 仅产出的单位数数字 `seq`（1~9，无 `studentNo/seqText`）派生两位补零串 `"01"~"09"` 参与纯数字匹配（仅 `digits.length >= 2` 时启用，避免单数字 "0" 误命中；中文/拼音/混合词守卫与 `seq/seqText/studentNo` 兼容零回归）；`check-notice-ack-search.js` 夹具改为真实后端 `{name,seq,key}` 结构（清除虚构 `studentNo` 致门禁假绿 M2），补 "07"/"03"/"7"/"0"/"07 不误中 70" 回放与 2 组变异自证。②`pkg-tools/tool-aa/index.js`：`onMultiMemberDel` 删至不足 2 人与 `onMultiNamesInput` 同源 fail-closed（保留剩余 1 人姓名到输入框便于继续补人，清空 `multiMembers/multiItems/multiPayerId` 再重算），`onMultiItemAdd` 补 `(this.data.multiMembers || []).length < 2` 守卫，`onCopy` multi 模式无文案提示「请先填写至少 2 位成员」；`check-aa-multi-settle.js` 补删至 1 人零孤儿明细、总花费 0.00 且 itemsLen=0、1 人态记账被拦回放与 2 组变异自证。③`pkg-manage/roster/index.js` 与 `utils/leave-summary.js`：`_applyLeaveRows` 回包一次写齐 `leaveViewListA/leaveViewListB` 与 `leaveListA/B`，`onLeaveViewOpen` 补调 `this._loadLeaveBoard(true)` 主动刷新；`buildPersonSummary` 改 `const mid = Number(x.memberId) || 0; const key = mid > 0 ? ('id_' + mid) : ('n_' + name);` 并存 `memberId: mid`，消除 `memberId=0/''` 撞键 `id_0` 错并他人统计（与 `onHistPersonTap` 的 `if (hit.memberId)` 同源）；`check-roster-leave-summary.js` 补辅导员弹层同步与 `memberId=0/''` 独立汇总回放及 3 组变异自证。**跨领域对标与二三阶推演**：补零串归一化对标「匹配前统一输入格式」、AA 下限 fail-closed 对标 `onMultiNamesInput` 单一真源、请假双弹层同源对标「打开即刷新 + 回包一次写齐双视图」，详见当日 DECISIONS.md；三门禁断言只增不减钉成反向锁（15/20/16 组变异自证全绿），全落三分包、主包 0 B 增量；零 cloudfunctions/、数据库、权限、接口字段、新埋点键与线上写动作。**未做**：未 push main、未部署云函数/admin-web、未上传开发版/体验版、未提审发版、未改线上数据与权限、未碰 `F:\LZXQ-XCX` 与微信开发者工具/模拟器/9420 端口。面向使用者的文字版更新日志见 `outputs/v1.0.9.77-更新说明.md`。
>
> **合流旁支原版 · 1.0.9.78**（2026-12-25 · 每日洞察三项分包增强：抽奖轮次标签归档与全量复制 / 请假状态筛选统计与已处理汇总复制 / 历史考勤多维排序与单人复制出勤率，全落三分包零主包增量）：承接本机 `miniprogram.feature idea-20261225`（`[已复述确认: card#1140]`，本人一次性拍板「全部实装方案1+2+3，全落三分包零主包增量」，按新规 1 直接开工、未重复弹复述确认 ask）。基线干净 `main = 9781b71`（1.0.9.76，本地/远端 `v*` 实号最高 v1.0.9.76），因今日巡检分支 `autoloop/bug-20261225-0902` 已占 1.0.9.77，按避号惯例以 `bump-version.js` 顺延升 **1.0.9.78**（双边均无 tag、无撞号），派生 `autoloop/feat-20261225-0915`。呈现类改动前已在 DECISIONS.md 登记当日四要素（含跨领域最优解对标与二三阶推演）。①`pkg-tools`：扩展 `random-tools.js` 纯函数 `autoRoundLabel/normalizeRoundLabel/appendLotteryRound/popLastLotteryRound/lotteryGroups/lotterySummaryText/normalizeLotteryRounds`，`tool-lottery` 抽取设置区加「本轮标签」（4 枚快捷胶囊再点取消 + 12 字内输入，留空自动「第 N 轮」），已中奖按轮次倒序分组、每条展示项唯一渲染键 `roundNo_idx` 根治放回模式 `wx:key='id'` 重复，头部「复制全部中奖」按轮次正序导出整场清单、底部「复制结果」仍仅当轮、重抽仅弹最新整轮并同步退回 drawnIds/rounds/扁平 history，旧缓存缺 rounds 平滑降级，切源/重置清空 rounds。②`pkg-affairs`：新建 `utils/leave-view-stats.js` 纯函数（复用 `leave-range-check.rangeDays` 含首尾与主包 `leave-copy.maskLongDigits` 连续 6+ 位打码），「我的申请」顶部个人汇总条（已通过 N 次 · 共 M 天 · 待审批 K 条）+ 四态胶囊，只派生 `myShown` 不改 `myList` 与重叠提醒，左滑全程按 `myShown` 索引与 leaveId 定位、切筛选/tab/重载自动复位筛选与滑开态，APPROVED 禁左滑契约不动；「审批→已处理」顶部当前筛选统计行（共 N 条 · 已通过 X · 未通过 Y · 共 Z 天）+ catchtap「复制当前汇总」；我的申请/已处理跨天卡片同步补「共 N 天」短标。③`pkg-manage`：扩展 `utils/attendance-history-copy.js` 纯函数 `maskLongDigits/attendanceRate/rateText/MEMBER_SORT_OPTS/sortMembers/memberAnomalyText`，`phaseSummaryText` 同步附出勤率；历史考勤按成员展开明细底部加 catchtap「复制此人记录」（阻断冒泡、loading 态拦截、脱敏零完整学号、与屏幕同源），按成员筛选区加 5 维排序胶囊（总异常/旷课/迟到分/请假/学号，只重排 `viewMemberList` 不改 `memberList` 与 `memberStat`，排序态不落 Storage），按课次顶部汇总卡与单场卡片展示出勤率百分比与主题令牌进度条（分母 0 兜底 0% 不出现 NaN）。**跨领域最优解对标**：①活动大屏/课堂抽签「预设奖项标签 + 分轮中奖榜 + 总榜导出」；②钉钉/飞书 OA「个人假期汇总 + 状态胶囊 + 筛选视图脱敏汇总导出」；③企业微信/钉钉考勤月报「出勤率进度条 + 多维排序 + 单人明细导出」，三者均「单一纯函数真源 + 只读展示副本 + 零后端接口/数据库/权限」。**二三阶推演**：唯一渲染键消放回渲染错乱、旧缓存降级不丢状态、重抽精准撤最新整轮；筛选只派生不改真源与重叠提醒、左滑按 leaveId 精准定位不串行、脱敏零 PII；出勤率与进度条同源、排序复位不落 Storage、catchtap 防误折叠；三新门禁各 4+6+6 组变异自证并校准 3 处既有门禁（仅补注入/全局变异锚点，断言只增不减）钉成反向锁。主包源码 0 B 增量、check-subpackages ≤1460.0 KB、界面零技术字眼；零 cloudfunctions/、数据库、权限、接口字段、新埋点键与线上写动作。**未做**：未 push main、未部署云函数/admin-web、未上传开发版/体验版、未提审发版、未改线上数据与权限、未碰 F:\LZXQ-XCX 与微信开发者工具/模拟器/9420 端口。面向使用者的文字版更新日志见 `outputs/v1.0.9.78-更新说明.md`。
>
> **历史版本：1.0.9.76**（2026-12-24 · 每日洞察三项纯前端分包增强：AA 分账多笔垫付与最少转账结算 / 通知回执已读率进度条与跨池拼音秒查 / 成员页今日请假脱敏汇报复制与历史按人频次汇总，全落三分包零主包增量）：承接本机 `miniprogram.feature idea-20261224`（`[已复述确认: card#1122]`，本人已一次性拍板「全部实装方案1+2+3，全落三分包零主包增量」，按新规 1 直接开工、未重复弹 ask）。基线干净 `main = 1d53708`（1.0.9.74，本地/远端 v* 实号最高 v1.0.9.74），因近期旁支 `autoloop/bug-20261224-0839` 已占 1.0.9.75，按避号惯例以 `bump-version.js` 升 **1.0.9.76**（本地/远端均无 v1.0.9.76 tag、无撞号），派生 `autoloop/feat-20261224-0855`。呈现类改动前已在 DECISIONS.md 登记当日四要素（含跨领域最优解对标与二三阶推演）。①`pkg-tools`：扩展单一真源 `aa-split.js` 新增 `normalizeNames/maskLongDigits/settleMulti/buildMultiCopyText`，`tool-aa` 顶部加「单笔均摊 / 多笔结算」轻切换（默认单笔入口、字段与门禁一字不动），多笔支持 2~20 位简称与最多 30 笔消费，整数分算总花费/人均（余数前 N 人）/每人实付/净额（代数和恒 0），贪心撮合 ≤N-1 笔最少转账并校验总额守恒，删成员先清绑定明细防孤儿，复制文本 6+ 位连续数字打码、零学号手机号收款码外链，重开清空零 storage 零请求；②`pkg-affairs`：新增 `utils/notice-ack-view.js` 纯函数（整数百分比进度、分母 0 兜底 0%、全读绿标；复用主包 `utils/member-search.matchName` + 纯数字尾号守卫跨未读/已读双池检索），`notice` 回执弹层加顶部进度条与跨池搜索框（非空合并展示命中项标「未读/已读」徽章、catchtap 一键清空），只派生只读副本，绝不篡改 `ackDetailUnacked/ackDetailAcked` 与 `onUnreadCopy` 真源，关弹层/换通知/切班自动复位，接口降级仅已读缓存亦可搜；③`pkg-manage`：新增 `utils/leave-summary.js` 纯函数（今日在位与请假脱敏汇报文本，人数与顶部 `leaveStat` 同源、A/B 组姓名时段事由、6+ 位连续数字打码零完整学号；历史筛选切片按人频次与累计自然天数降序汇总、剔除 CANCELLED），`roster` 班委 `leaveShow` 与辅导员 `leaveViewShow` 双弹层今日段加「复制今日请假汇报」（catchtap 防冒泡），历史段加「按日期 / 按人」切换、点按人汇总行联动带入该人筛选看明细，不新增 bottom-sheet、不动真源与撤销/编辑/传假条/删除按钮。**跨领域最优解对标**：①Splitwise / 多人记账本「多笔实付 + 贪心最少转账次数」；②飞书已读回执「顶部触达进度条 + 跨池全局秒查」；③校务日报一键生成与考勤「流水/按人」双视角，三者均「单一纯函数真源 + 只读展示副本 + 零后端接口/数据库/权限」。**二三阶推演**：单笔路径零回归与删人防孤儿、脱敏零 PII；只读派生不碰未读红点与确认链路、接口降级不报错；双弹层同源与人数口径对齐、历史视图开/关弹层与清筛选复位；三新门禁各 10/9/10 组内存变异自证把不变量钉成反向锁（断言只增不减），既有 `check-history-filter` 同步注入按人汇总真源并补断言、断言只增不减。主包源码 0 B 增量、check-subpackages 严守 ≤1460.0 KB、界面零技术字眼；零 cloudfunctions/、数据库、权限、接口字段、新埋点键与线上写动作。**未做**：未 push main、未部署云函数/admin-web、未上传开发版/体验版、未提审发版、未改线上数据与权限、未碰 F:\LZXQ-XCX 与微信开发者工具/模拟器/9420 端口。面向使用者的文字版更新日志见 `outputs/v1.0.9.76-更新说明.md`。
>>
> **1.0.9.76-rework-1 独立验收退回就地整改（2026-12-24 · 保持 1.0.9.76 不升版、基于 main=7c78c18 合流并集、7 项暗卷缺陷全修、三门禁 18+13+13 变异自证全绿、纯三分包主包 0 B 增量；未 push main / 未部署 / 未上传 / 未提审 / 未改线上数据与权限）**：承接 `miniprogram.bug 1.0.9.76-rework-1`（`[已复述确认: card#1122]`，承接已决方案 1+2+3、按新规 1 直接开工）。①基线：`autoloop/feat-20261224-0911`（096e267，main 7c78c18 显式合流 bf701c4，CHANGELOG/DECISIONS/HANDOFF/config.js「两边都留」完整保留 1.0.9.75 与 1.0.9.76）；②AA 五项：`normalizeNames` 首次出现顺序去重（修财务守恒与重复 `wx:key`）、`onMultiNamesInput` 直接传 `raw` 走单一真源（含 `\s`）、`payerId` 改字符串口径（编辑成员不再重置垫付人）、`onClear` 补清 `multiTotalText/multiPerText/multiTransferSumText` 归 `'0.00'`、`settleMulti` 每轮撮合最大债权与最大债务（4 人对称净额仅 2 笔）；③通知回执：引入 `ackDetailFull`（仅 `msgAckDetail` 成功回包置 true），加载中/降级缺未读名单不标 `allRead`、不刷 100% 绿条，概览与进度条同源 `ackOverviewText`；④成员请假：`onHistPersonTap` 保留 `histRange/histFrom/histTo`、有 `memberId` 置 `histMembers:[hit.memberId]` 且 `histKw:''`、无 `memberId` 置 `histMembers:[]` 且 `histKw:hit.name`，双弹层 `<view wx:if="{{!leaveHistCount}}" class="lv-empty">` 均加 `histView === 'date' &&` 守卫消双空态。三门禁 `check-{aa-multi-settle,notice-ack-search,roster-leave-summary}.js` 补 7 项行为回放与 18/13/13 组变异自证（断言只增不减，仅校准原无条件 N/N 概览断言为完整回包守卫）；跨领域对标与二三阶推演见当日 DECISIONS.md。`cloudfunctions/` 零改动；未 push main、未部署、未上传、未提审、未改线上数据与权限、未碰 IDE/模拟器/9420；独立验收全新 events id 派发。
>
> **历史版本：1.0.9.75**（2026-12-24 · 值日演讲动作菜单恢复底栏让位 + 随机分组跨组互换保持每组唯一组长，纯前端修复）：承接本机 `miniprogram.bug daily-bug`（`daily-bug-20261224-1`）每日定时只读 Bug 巡检派单（基线 `main = 1d53708` / v1.0.9.74，根因与方案已明确、属新规 1 豁免直接开工、未重复弹 ask）。基于干净 `main = 1d53708` 派生 `autoloop/bug-20261224-0839`，按 `bump-version.js` 升 1.0.9.75（本地/远端 `v*` 实号最高 v1.0.9.74，双边均无 v1.0.9.75 tag、无撞号）。**根因**：①`miniprogram/pages/duty/index.wxml:806` 的 `spActionShow` 演讲动作菜单误写 `tabbar="{{false}}"` 且未隐藏常驻自定义悬浮底栏（98rpx≈49px），同页其余 10 个 `<bottom-sheet>` 均开启让位，致第 3 项「取消该场」落入底栏遮挡区、既遮挡又易误触切 Tab（M1 同源多点漏改）；②`miniprogram/pkg-tools/utils/random-tools.js` 的 `swapGroupMembers` 直接交换含 `leader` 的整个人对象，抽组长后跨组互换出现「某组 0 组长、另一组 2 组长」，页面与 `shuffleText` 复制文案同步错乱，而 `check-shuffle-leader-swap.js` 只断言总组长数不变（M5 状态语义漂移）。**修复**：①移除 `spActionShow` 的 `tabbar="{{false}}"` 回归组件默认 true，恢复 `.sheet-body-inner` 的 `safeBottom + tabbarPx` 留白；②`swapGroupMembers` 克隆互换双方后交换成员身份与个人状态（含 `done`），但把原 `la[ia].leader` / `lb[ib].leader` 归属留在各自原组槽位（无 leader 则 `delete`，绝不写 `leader:undefined` 脏键）；③`check-speech-board-page.js` 补 5 个 Tab 页 `<bottom-sheet>` 禁 `tabbar="{{false}}"` 反向断言 + 1 组变异自证，`check-shuffle-leader-swap.js` 补「组长↔非组长 / 组长↔组长 / 非组长↔非组长」三类跨组互换回放（每非空组严格 1 位组长、无脏键、入参零污染、复制文本每组恰 1 个「（组长）」、done 随人走）+ 2 组变异自证（断言只增不减）。**跨领域对标与二三阶推演**：①对标 Bottom Sheet「悬浮导航栏让位由容器统一推导」，否「手动加高 `.dt-group` 底部 padding」（第二套留白口径、M1）与「弹层期间隐藏 tabbar」（牵动全局导航语义），取与同页 10 个弹层严格同源；②对标「组长是组内角色槽位而非人的固有属性」，否「互换后重抽组长」（无故改选未参与互换者）与「禁止组长互换」（牺牲功能），取组长归属留原槽位、身份与个人状态随人走；二阶——仅恢复让位留白、按钮事件/权限/演示态一字不动，未抽组长时行为与旧版 100% 一致、人数守恒与 fail-closed 越界拒收不变，主包净减约 18 B 且分包改动主包 0 B 增量；三阶——两门禁反向断言与变异自证钉成不变量反向锁（断言只增不减），零云函数/数据库/接口/权限/埋点键/线上写动作。**明确不动**：不动 `bottom-sheet` 与 `custom-tab-bar` 本体、不动演讲动作按钮事件与权限、不动 `pickGroupLeaders` 与 `shuffleText` 既有口径、不动分包内非 Tab 页的合法贴底用法；未 push main / 未部署云函数或 admin-web / 未上传开发版或体验版 / 未提审 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.75-更新说明.md`。
>
> **历史版本：1.0.9.74**（2026-12-23 · 课表顶栏三枚按钮收进左插槽，根治与「课表」标题重合 + 修导航胶囊门禁假阴性，纯前端呈现修复）：承接本机 `miniprogram.bug feishu-mp-bug-timetable-nav`（`[已复述确认: card#1115]`，按新规 1 直接开工、未重复弹 ask）。基于干净 `main = a809a68`（1.0.9.73）派生 `autoloop/bug-20261223-2306`，按 `bump-version.js` 升 1.0.9.74（本地/远端 `v*` 实号最高 v1.0.9.73，双边均无 v1.0.9.74 tag、无撞号）。**根因**：`miniprogram/pages/timetable/index.wxml` 的「校历」「课程」「冲突N」三枚 `.tt-nav-btn` 并排塞在 `slot="right"`，叠加微信胶囊避让 `padRight`（px 单位，320px 屏在 750rpx 坐标系下占 232rpx），按钮左沿越过绝对居中标题「课表」右沿致 320~393px 机型重合；且 `scripts/check-nav-capsule.js` 在第一个 `</text>` 处提前截断只估「校历」2 字，漏算其余按钮产生假阴性漏报。**修复**：三枚按钮整体收进空闲 `slot="left"`、内边距 `0 16rpx→0 12rpx`（最坏「校历+课程+冲突99」总宽 312rpx < 标题左沿 341rpx 扣 16rpx 左内边距），右侧留空避让胶囊；因 WXML 全用 rpx、标题恒居中于 375rpx，左插槽几何与机型无关，320~768px 全机型零重叠、零压胶囊、零裁切。同步重写 `check-nav-capsule.js` 完整解析左右插槽全部按钮、按真实 wxss 字号/内边距与最坏两位冲突数估宽，覆盖 10 档机型 70 组判决 + 7 项源码契约 + 3 组内存变异自证（放回原重合布局必红 10/10、放宽左插槽 padding 撞标题必红 10/10、旧截断解析反证假阴性）。**跨领域对标与二三阶推演**：对标微信原生 / iOS UINavigationBar「左动作区 + 居中标题 + 右侧胶囊独占」，否「调小 `.nav-title` 内缩」（重叠更糟）与「右插槽内缩字号」（320px 空间根本不够、牺牲可点面积）；二阶——门控 `hasTimetable`/`conflictCount`、`.tt-nav-btn` class 与 `onCalOpen`/`onCourseOpen`/`onConflictOpen` 一字不动，权限与弹层逻辑零变化；三阶——变异自证钉成反向锁（断言只增不减），主包源码净增仅注释与样式微调、无超 1460 KB 红线风险。**明确不动**：不动校历/课程总览/冲突清单弹层内部逻辑与写权限、不动 `nav-bar` 组件与 `app.js navMetrics()`、不动其余无关页面与 `cloudfunctions/`；零云函数/数据库/呈现新口径/权限/埋点键/线上写动作；未 push main / 未部署云函数或 admin-web / 未上传开发版或体验版 / 未提审 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.74-更新说明.md`。
>
> **历史版本：1.0.9.73**（2026-12-23 · 值日「一键生成值日表」弹层去写死高度、自适应露出「排班方式」并补底部安全边界，纯前端呈现修复）：承接本机 `miniprogram.bug feishu-mp-duty-sheet-overlap`（`[已复述确认: card#1105]`，按新规 1 直接开工、未重复弹 ask）。基于干净 `main = 38768f0`（1.0.9.72）派生 `autoloop/bug-20261223-1256`，按 `bump-version.js` 升 1.0.9.73（本地/远端 `v*` 实号最高 v1.0.9.72，双边均无 v1.0.9.73 tag、无撞号）。**根因**：`miniprogram/pages/duty/index.wxml` 的 aiShow 弹层写死 `height="{{420}}"`，面板被锁死 420rpx，下方「排班方式」整行落入 `bottom-sheet` 底部悬浮导航栏遮挡区且无底部安全边界（同页 `weekPickerShow` / `groupShow` 均不写死 height，走自适应高度）。**修复**：移除该固定 height，交由 `bottom-sheet` 自适应高度（`height:auto + max-height:calc(78vh - 124rpx)` + `bodyMaxH` 滚动兜底）并保持 `tabbar` 默认开启，`.sheet-body-inner` 的 `padding-bottom:{{safeBottom + (tabbar ? tabbarPx : 0)}}px` 同源托住 iPhone 安全区 / Android 32px 兜底，使「排班方式」整行完整露出在悬浮底栏上方且保留清晰底部边界；`.ai` 底部 48rpx 留白与 `.ai-slot` 样式不动。**跨领域对标与二三阶推演**：对标移动端 Bottom Sheet「内容自适应 + 系统安全区/底栏留白由容器统一推导」，否「调大到某个固定值」（跨机型仍撞栏或留白、M1）与「关 tabbar 贴底」（被底栏盖住、丢安全区），取与同页两处弹层同源的自适应写法；二阶——`resizeAnim` 默认 false 不触发额外动画，tabbar 默认 true 与同页无 height 弹层同源，`app.sheetMetrics()` 一处提供 safeBottom/tabbarPx；三阶——`check-duty-slot.js` 补「不写死 height + 不关 tabbar + 排班方式入口在位」断言 + 2 组反向变异自证（写回 `height="{{420}}"` 或 `tabbar="{{false}}"` 必翻红）+ `bottom-sheet` 底部留白真源断言，钉成反向锁（断言只增不减，57/0 全绿），防 M4 复发；主包源码净减约 16 B，无超 1460 KB 红线风险。**明确不动**：不动按序号轮转逻辑、不动「排班方式」内部表单与游标逻辑、不动 `bottom-sheet` 组件与同页其他弹层、不动 `cloudfunctions/` 与线上数据、不扩改非本单范围。零云函数/数据库/呈现新口径/权限/埋点键/线上写动作；未 push main / 未部署云函数或 admin-web / 未上传开发版或体验版 / 未提审 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.73-更新说明.md`。

> **同版整改 · 1.0.9.72-rework-1**（2026-12-23 · 独立验收退回就地整改，保持 1.0.9.72 不升版、不重复发版）：承接本机 `miniprogram.bug 1.0.9.72-rework-1`（`[已复述确认: card#1090]`，同步承接 card#1086 与 card#693 已决口径，按新规 1 直接开工、未重复弹 ask）。独立验收官复核源分支 `autoloop/feat-20261223-0913`（648f68a）暗卷实测复现 5 项实锤缺陷，基于该源分支派生 `autoloop/bug-20261223-0940` 就地整改（本地/远端均无 `v1.0.9.72` tag、无撞号）：①[P0] `pkg-tools/utils/random-tools.js` 的 `pickGroupLeaders` 非抽中项清除旧 `leader` 标（原 `Object.assign({}, it)` 保留历史 `leader:true`，重抽同组出现 2 名组长），确保任意非空组每次抽/重抽后严格仅 1 位组长且不改入参；②[P0] `cloudfunctions/schedule/index.js` 的 `setSlots` 事务内先读 `oldA/oldB`，仅当 `curA !== oldA || curB !== oldB` 时才更新 `class.round_cursor_a/b`、清空 `duty_week_cursor` 并插 `week=0` 哨兵，原样提交当前游标保存不再销毁已有周快照（违背 DECISIONS.md「仅游标真变化才清快照」与同周幂等不变量）；③[P1] `pkg-tools/tool-shuffle/index.js` 的 `onOnlyUndoneTap` 仅退出互换态、不得改写 `leaderOn`，消除按钮退回「抽组长」而列表仍标「（组长）」的状态分裂；④[P1] `pkg-affairs/fee/index.js` 的 `_refreshGroups` 直接按 `!!hOpen[row.name]` 派生、`onFeeHandlerTap` 基于 `!row.open` 翻转写回，与筛选变更入口已清 `feeHandlerOpen` 严格同源，消除筛选态展开后刷新再点静默失效；⑤[P1] 完整还原 `outputs/v1.0.9.71-更新说明.md` 与 main（1a4c05d）一致，三项分包增强仅归属 `outputs/v1.0.9.72-更新说明.md`。**跨领域对标**：组长唯一性/游标状态/展开态均收口为单一真源派生（M1/M5），游标真变化守卫对标「状态变化才触发失效」的幂等语义。**二三阶推演**：二阶——`pickGroupLeaders` 清除旧标后 `shuffleText` 与 wxml「（组长）」始终每组恰 1 处、跨组长抽/互换/暂存恢复零残留；`setSlots` 仅游标真变化清快照使同周原样保存幂等保留第 8 周起点 10/12，仅单组变化仍插新哨兵；fee 派生与翻转同源使筛选态任意刷新后再点必生效；三阶——`check-shuffle-leader-swap`（12 组变异）、`check-duty-cursor-rotation`（5 组变异 + 3 新增回放）、`check-fee-handler-detail`（12 组变异）补连续重抽/原样提交/筛选态刷新回放与内存变异反向锁（断言只增不减），零新增呈现口径/云函数副本/数据库/权限/埋点键/线上写动作。全量门禁 213/0 对比红基线零新增红、主包 1457.7 KB ≤ 1460 KB、`sync-common --check` 0 副本、收尾 13/0；真跑证据包 `outputs/verify/1.0.9.72/` 整套刷新（report.md、perf-diff.json 9 项全绿、admin-demo.mp4 90193 B + 4 截图、miniprogram-ci.zip 1629889 B）。**本版含 `cloudfunctions/schedule/index.js` 改动，线上生效须本人另行确认授权部署；严禁改线上 ai_setting / 环境变量**。未 push main / 未部署云函数或 admin-web / 未上传开发版或体验版 / 未提审 / 未改线上数据与权限。

> **当前版本：1.0.9.72**（2026-12-23 · 值日一键生成收敛为「按序号轮转」单主按钮 + 排班方式新增 A/B 组已排到学号游标，并合流每日洞察三项旁支）：承接本机 `miniprogram.feature feishu-mp-duty-cursor-no-ai`（`[已复述确认: card#1090]`）与 `miniprogram.feature sidebranch-auto-merge`（`[已复述确认: card#693]`）两单，合并为单一独立分支 `autoloop/feat-20261223-0913`，按 `bump-version.js` 升 1.0.9.72（本地/远端 `v*` 实号最高 v1.0.9.71，双边均无 v1.0.9.72、无撞号）。①值日一键生成弹层（aiShow）去掉自然语言输入、自检入口与结果面板、未配置/错误块、智能排班按钮与预览确认区，打开时不再调 `_checkAi()`；仅保留全宽居中「按序号轮转」单主按钮 + 排班方式入口，收紧弹层高度。②值日排班方式弹层（slotShow）参照课前演讲新增「A组/B组已排到学号序号」type=number 输入与说明，`_loadSlots` 回填 `cursorA/cursorB`、`onSlotSave` 校验非负整数随 scheduleSetSlots 提交，演示模式只读提示不报错。③后端 `schedule.getSlots` 一并返回 `cursorA/cursorB`（`class.round_cursor_a/b`），`setSlots` 字段缺省=不改、传入时在事务内校验非负整数并更新全局游标，同时清空全部按周快照并插 week=0 哨兵快照（start=end=新游标），使 `loadWeekCursors` ② 命中新游标、③ 反推永不触发，保证手动设游标后紧接「按序号轮转」从新进度往后排且同周重排幂等（零改 `schedule-core.js`）。④合流 `autoloop/feat-20261223-0854`（58e35c6）每日洞察三项纯前端分包增强（班费按人明细与报销单复制 / 排班负荷速查抽屉 / 随机分组抽组长与跨组微调互换），业务代码并集零丢失、保留 1.0.9.71 选人搜索修复。**跨领域对标与二三阶推演见当日 DECISIONS.md**；新门禁 `check-duty-cursor-rotation.js`（10 回放 + 4 变异 + 9 静态锚点全绿），校准 `check-no-ai-label`/`check-duty-slot`/`check-selfcheck-diag` 为值日弹层去 AI 反向锁（断言只增不减）。**本版含 `cloudfunctions/schedule/index.js` 改动，线上生效须本人另行确认授权部署；严禁改线上 ai_setting / 环境变量**。未 push main / 未部署云函数或 admin-web / 未上传开发版或体验版 / 未提审 / 未改线上数据与权限。

> **当前版本：1.0.9.71**（2026-12-23 · 全站选人搜索混合词抠数字误命中全班修复，纯前端）：承接本机 `miniprogram.bug daily-bug` 每日定时只读 Bug 巡检派单（根因与方案已明确、非外部直投，按新规 1 直接开工、未重复弹 ask）。基于干净 `main = 4b5c68d`（1.0.9.70）派生 `autoloop/bug-20261223-0842`，按 `bump-version.js` 升 1.0.9.71（本地/远端 `v*` 实号最高 v1.0.9.70，1.0.9.71 双边无 tag、无撞号）。**根因（M1 同源多点漏改）**：1.0.9.69 独立验收整改（0a133cf）已把 `pkg-tools/components/tool-source/index.js:57` 数字提取收紧为 `const digits = /^\d+$/.test(kw) ? kw : '';`，但全站共享单一真源 `miniprogram/utils/member-search.js:56` 仍保留旧写法 `kw.replace(/\D/g, '')`；Node 实跑复现输入 "不存在2" / "z6" / "a8" 时抠出单数字 2/6/8 匹配公共学号前缀，误命中全班 3 人（真实班级即全班）。修复：①`member-search.js:56` 收紧为纯数字守卫与 tool-source 严格同源，并精简 1 行冗余注释使主包净减 0.2 KB（1459.6 KB ≤ 1460 KB）；②`scripts/check-member-search.js` 补混合词零误命中回放（'不存在2'/'z6'/'a8' 空列表，纯数字 '9956'/'07' 仍准确命中）+ 1 组内存变异自证（退回旧写法必翻红，15/15 变异全抓，断言只增不减），与 `check-tool-source-search.js` 形成防 M1 漂移双锁。**二三阶推演**：二阶——`displayMembers` 单一真源使值日单换人/补位/对调、演讲换人/双向对调、值日页按人快查、手动/演讲排班看板按人查排、历史考勤按成员搜索、抽奖/排序名单快搜六处同时受益，纯数字/中文子串/拼音首字母与多音字/空词原样返回引用零回归；三阶——回放与变异反向锁钉死纯数字守卫，零云函数/数据库/呈现口径/权限/埋点键/线上写动作。未 push main / 未部署云函数或 admin-web / 未上传开发版或体验版 / 未提审发版 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.71-更新说明.md`。
> **当前版本：1.0.9.71**（2026-12-23 · 每日洞察三项纯前端分包增强，全落 pkg-affairs / pkg-manage / pkg-tools、主包零增量）：承接本机 `miniprogram.feature idea-20261223` 派单（detail 首行 `[已复述确认: card#1086]`，本人在飞书卡片一次性授权「全部实装（推荐·方案1+2+3，全落三分包零主包增量）」，按新规 1 直接开工、未重复弹 ask）。基于干净 `main = 4b5c68d`（1.0.9.70）派生 `autoloop/feat-20261223-0854`，按 `bump-version.js` 升 **1.0.9.71**（本地/远端 `v*` 实号最高 v1.0.9.70，v1.0.9.71 双边无 tag、无撞号）。呈现类改动动手前已在 DECISIONS.md 补当日四要素（含跨领域对标与二三阶推演）。三项：①班费/团费按人视图点击展开明细 + 单人报销单复制——扩展单一真源 `pkg-affairs/utils/fee-money.js` 的 `byHandlerSummary` 同源派生每名经手人的只读 `details`（精确按 operatorName 归属，逐笔整数分之和恒等于汇总行小计，图片浅拷贝复用 `onFeePreviewImage`），新增 `handlerCopyText(row, fundLabel)` 脱敏纯函数（仅经手人/日期/金额/备注/合计，连续 6+ 位数字打码、零学号手机号）；`fee/index` 汇总行 catchtap 手风琴展开、复制 catchtap 阻断冒泡防误折起，展开态只活页内内存不落 storage，切班/切班费团费/改搜索/改凭证筛选/切回按月自动复位，绝不修改 `feeClass`/`feeLeague` 真源与 `feeSearch`。②手动值日 & 演讲排班本周负荷分布与未排人员速查抽屉——共享纯函数 `pkg-manage/utils/schedule-gaps.js` 新增单一真源 `deriveWorkload(daysRaw, roster, group)` 派生本周已排（次数降序、序号稳排，≥2 次 heavy 标）、本周未排（过滤 X 组/无效项，支持 ALL/A/B 切换）与负荷摘要；`schedule-board-core.js` 承载 `openWorkload`/`switchWorkloadGroup`/`pickWorkloadMember`/`refreshWorkload` 双页同源编排，manual 与 speech 底栏统计区加轻量「负荷」胶囊（catchtap 不误触发布），复用 bottom-sheet 展示抽屉，双页新增 `workloadShow` 同步进 page-meta 滚动锁、nav-bar sheet-open 与 swipe 守卫；点已排同学关抽屉并写入 `personKw` + 关 `onlyUnfilled` 复用按人查排高亮定位；切周或拉数自动关闭并复位，绝不改动 `daysRaw` 与发布全量口径。③随机排序均衡分组一键抽组长 + 点击两两跨组微调互换——扩展共享真源 `pkg-tools/utils/random-tools.js` 新增 `pickGroupLeaders(groups, rnd)`（可注入 rnd 供回放、每组无偏抽 1 位 leader:true、不改入参）与 `swapGroupMembers(groups, a, b)`（严格校验不同组与合法下标、返回新数组、人数守恒、fail-closed），向后兼容扩展 `shuffleText`（有 leader 附「（组长）」，无 leader 与旧版一字不差）；`tool-shuffle` 分组结果区加「抽组长/重抽组长」与「调组互换」开关（默认关闭，与勾选已完成严格互斥；开互换点首位高亮「待互换」、再点同人取消、点另一组人原地互换并轻震动写本地暂存；开只看未完成、切模式/分组/组数/数据源自动复位）。**跨领域最优解对标**：①标记账 App 账单点击钻取明细与在线表格分组展开——汇总行即交互入口、原地手风琴不污染全局搜索；②团队看板成员工作量面板与排班工具发布前负荷体检——按次数降序标高负荷、零负荷分组可筛、点人联动；③课堂分组与赛事编排工具——随机生成后保留局部微调权。三者均取「单一纯函数真源 + 只读展示副本 + 零后端接口/数据库/权限」。**二三阶推演**：二阶——按人明细与汇总行同源杜绝金额漂移，脱敏复制零 PII，展开态切班/筛选自动复位；双页负荷抽屉新增 show 标志同步滚动锁与 swipe 守卫防穿透，点人联动复用按人查排高亮；抽组长与互换不改底层 groups、人数守恒、与已完成/只看未完成严格互斥。三阶——三项各配确定性回放 + 内存变异门禁 `check-fee-handler-detail.js`（10 组）/`check-board-workload.js`（10 组）/`check-shuffle-leader-swap.js`（10 组）把不变量钉成反向锁（断言只增不减）；全量门禁 212 过 / 0 红（对比红基线零新增红）、subpackages 28/0、主包 1459.8 KB ≤ 1460 KB 且主包源码 0 B 增量；零云函数/数据库/权限/接口字段/新埋点键/线上写动作，界面文案零 AI 字眼。未 push main / 未部署云函数或 admin-web / 未上传开发版或体验版 / 未提审发版 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.71-更新说明.md`。
>
> **历史版本：1.0.9.70**（2026-12-22 · 演示班一键生成固定名单 + 全链路去字眼）：承接本机 `miniprogram.feature feishu-mp-feature-demo-fixed-plan` 派单（detail 首行 `[已复述确认: card#1075]`，按新规 1 直接开工、未重复弹 ask）。基于干净 `main = 0a133cf`（1.0.9.69）派生 `autoloop/feat-20261222-1041`，按 `bump-version.js` 升 1.0.9.70（本地/远端 `v*` 实号最高 v1.0.9.69，双边无 tag、无撞号）。①演示班级一键生成固定名单：新建纯前端确定性真源 `utils/demo-fixed-plan.js`（沿用 `scripts/gen-demo-class.js` 虚构名单：赵子涵、钱雨桐、孙嘉禾、李思远、周语嫣、吴柏舟等，提供固定值日 + 保洁 `plan/cleaningPlan`、演讲 `rows`、调课 `preview/operations`，深拷贝返回防真源污染）；值日页 `_checkAi`/`onAiDiag`/`onAiRun`/`onSpAiParse` 与课表页 `onAiPlan`/`onAiCheck` 在 `util.isDemo()` 时短路到真源、零云函数与大模型调用；`onAiApply`/`onGenerate`/课表 `onAiApply` 演示态直接 `util.readonlyHint()` 拦截，只读硬闸不削弱。②全链路去字眼：新建纯函数 `utils/ai-text-clean.js`，在值日 `_errText`/演讲解析与应用的 catch、课表 `onAiPlan` catch/`onAiApply` 错误/`onAiCheck` show 内部、我的页设置四项 catch 做展示层兜底清洗；同步清理 `cloudfunctions/schedule/index.js`（28 处）、`common/schedule-core.js`、`ai-proxy/index.js` 面向用户的 BizError/fail/warnings 文案（错误码、路由名、`AI_PROXY` 等标识符与正式班算法、deepseek-chat 锁定一律不动）。**跨领域最优解对标**：演示模式对标 SaaS Sandbox（Stripe 测试模式）——单一确定性 fixture 真源短路替代真实后端，否「写进云函数」（违反零云函数且被只读闸拦）与「各按钮散落 `if(isDemo())`」（M1 同源多点）；去字眼对标消费级 App「能力中性化」——用户感知功能不感知模型，取「用户可见文案全覆盖 + 标识符零改动 + 展示层兜底清洗」；兜底清洗对标 Web 输出净化层（DOMPurify）。**二三阶推演**：二阶——演示班四入口短路后零网络请求、体验版不再因模拟态 40003 报错且固定名单可复现，展示层清洗在错误出口统一处理使云端未部署界面也不出现该字眼；三阶——`check-demo-fixed-plan.js`（23 判据 + 9 组变异）与扩展的 `check-no-ai-label.js`（8/8 变异）把确定性与零接口钉成反向锁，主包 1459.9 KB ≤ 1460 KB（仅精简说明性注释腾空间）。**改动含云函数源码，云端生效须本人另行拍板部署 `schedule`（及 `core`）与 `ai-proxy`；严禁改线上 `ai_setting` / 环境变量。** 未 push main / 未部署云函数或 admin-web / 未上传开发版或体验版 / 未提审发版 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.70-更新说明.md`。
>
> **同版整改 · 1.0.9.70（2026-12-22 · 独立验收退回就地整改 rework-1，保持 1.0.9.70 不升版、不重复发版）**：承接本机 `miniprogram.bug 1.0.9.70.demo-fixed-plan-rework-1` 派单（detail 首行 `[已复述确认: card#1075]` 且承接已决卡片，按新规 1 直接开工、未重复弹 ask）。独立验收官复核源分支 `autoloop/feat-20261222-1041`（fefd906，main 0a133cf 直系后继）判不通过，暗卷实测复现三项实锤缺陷，基于该源分支派生独立修复分支就地整改：①[P0] 未部署云端仍露技术字眼——`request.js` 增 `cleanText` 单一真源对用户可见报错 toast/errMsg 兜底清洗（沙盒无 require 安全降级），duty/timetable/mine 的 `aiWarnings/aiNotes/spAiError/spAiNotes/d.error` 回包全接入 `clean/cleanList`，`ai-text-clean` 正则改大小写不敏感 + 吸收中文前多余空格（`AI_PROXY_TOKEN`/`DEEPSEEK_API_KEY` 等英文标识符原样不动），`schedule/index.js:301` 去多余空格；②[P0] 课表演示班空输入被拦 + 真调云函数——`onAiPlan` 把 `util.isDemo()` 短路提前到 `!text` 之前（空输入也能一键出固定名单），`_loadAiPrompt`/`onAiPromptReset` 加演示短路置固定提示词、零网络请求，duty `onSpAiApply`/`onSpGenerate` 补入口只读守卫（消除闪 loading 与 M1 漂移）；③[P1] 固定名单深拷贝漏洞——`demo-fixed-plan.copy` 仅克隆确实存在的数组字段（names/memberSeqs/sessionIds 等），彻底隔离真源且不向演讲 rows/调课 preview 写入 `names:undefined` 脏键。**跨领域对标**：展示层清洗对标 DOMPurify 输出净化层（单一真源边界净化）；演示短路对标 SaaS Sandbox；深拷贝对标「按字段类型克隆」而非写死清单。**二三阶推演**：云端未部署界面亦不露字眼、演示班四入口零网络且空输入可出方案、固定名单任意字段修改不污染真源；`check-demo-fixed-plan.js`（18 组变异）与 `check-no-ai-label.js`（13 组变异）补齐断言与变异反向锁（只增不减），主包精简 request.js 注释压回 1459.8 KB ≤ 1460 KB。`cloudfunctions/common/` 零改动、sync-common 0 副本。未 push main / 未部署云函数或 admin-web / 未上传开发版或体验版 / 未提审发版 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.70-更新说明.md`。
>
> **同版整改 · 1.0.9.69（2026-12-22 · 独立验收退回就地整改 rework-1，保持 1.0.9.69 不升版、不重复发版）**：承接本机 `miniprogram.bug 1.0.9.69-rework-1` 派单（detail 首行 `[已复述确认: card#1062]` 且承接已决卡片，按新规 1 直接开工、未重复弹 ask）。独立验收官复核源分支 `autoloop/feat-20261222-0857`（3ac68ab0，main caa6bc5 直系后继）判不通过，基于该源分支派生独立修复分支就地整改四项暗卷实锤缺陷：①[P0] 通知星标跨班/体验演示班串槽并清空正式班星标——`pkg-affairs/notice/index.js` 收口 `_starScope()` 单一真源（班号优先 `_viewClassId` 回落 `profile.classId`，结合 `globalData.demo` 隔离演示域），`notice-star.js` 的 `keyOf(classId, demo)` 区分 `noticeStars_demo_<cid>` 与 `noticeStars_<cid>`，onLoad 缓存块 / `_syncStars` / `onStarTap` / `load` 四处读写与对账全部走该真源，首页与班级信息页进本班同域、体验演示班与正式班零串槽；②[P0] onShow 切班未复位星标视图态且 load / `_loadRecycleCount` 缺代次/域守卫——onShow 切班递增 `_loadGen` 并复位 `_onlyStarred=false` / `_starSet={}` / `onlyStarred:false`，`_staleGen(gen, scope)` 双重守卫使在途回包按代次与发起时域静默丢弃，`onRecycleClear` 成功后按当前域对账清理过期星标；③[P1] `tool-source` 混合词强抠数字误命中——仅纯数字（`/^\d+$/`）匹配 tail/seq，杜绝搜「不存在1」「z1」误命中无关同学；④[P1] 纯视图筛选中断抽奖滚动 + 纯空格误入空态——抽离 `viewOf(d)` 单一派生真源与 `_syncDisplay()` 纯视图刷新，onSearchInput / onSearchClear / onToggleOnlyExcluded / onViewClear 四处只刷新展示数组、不 triggerEvent('change')、不打断抽奖滚动，WXML 专属空态改判 `hasSearchKw || onlyExcluded`（清空按钮仍判 `searchKw`）。**跨领域对标**：单一真源消灭同源多点漂移（M1）+ 请求代次/域守卫消灭切班在途回包竞态（M5）+ fail-closed 纯数字 guard 消灭假阳性（M3）+ 视图刷新与真源上报分离（M3）。**二三阶推演**：二阶——首页不带 classId 回落 profile.classId 与班级信息页同域共享星标，演示域独立前缀隔离正式班，切班在途回包不再清空新班星标，onRecycleClear 后再对账清过期星标；纯视图刷新不触发 change，抽奖滚动中搜索不中断且奖池 items/selectedCount/excludedCount 真源零变化，hasSearchKw 按 trim 判定使纯空格走正常空态。三阶——`check-notice-star.js`（17 组变异）与 `check-tool-source-search.js`（15 组变异）补齐四项行为回放与内存变异反向锁（断言只增不减）；改动全落 pkg-affairs / pkg-tools 分包、主包 1460.0 KB ≤ 1460.0 KB；零云函数/数据库/权限/埋点键/线上写动作。全量门禁 208/0 对比红基线零新增红、wxss 45 真编译通过、收尾 13/0、真跑证据包 `outputs/verify/1.0.9.69/` 刷新（miniprogram-ci.zip 时间戳晚于最终代码改动）。未 push main / 未部署云函数或 admin-web / 未上传开发版或体验版 / 未提审发版 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.69-更新说明.md`。
>
> **当前版本：1.0.9.69**（2026-12-22 · 每日洞察三项纯前端分包增强，全落 pkg-affairs / pkg-tools、主包零增量）：承接本机 `miniprogram.feature idea-20261222` 派单（detail 首行 `[已复述确认: card#1062]`，本人在飞书卡片拍板「全部实装（方案1+2+3，全落分包零主包增量）」，一次性授权直接开工、未重复弹 ask）。基于干净 `main = caa6bc5`（1.0.9.68）派生 `autoloop/feat-20261222-0857`，按 `bump-version.js` 升 1.0.9.69（本地/远端 `v*` 实号最高 v1.0.9.68，v1.0.9.69 双边无 tag、无撞号）。三项：①请假表单「天数即时统计 + 已有假条重叠软提醒」——`pkg-affairs/utils/leave-range-check.js` 纯函数真源按含首尾自然天数（1 天 / 共 N 天）、倒挂行内红字「结束日期早于开始日期」，直接消费已加载 myList（零新请求）仅比对 PENDING/APPROVED 本人假条、日期交叠且同日按 periods 交集（空数组=全天与任意时段交叠、同日异时段不报），命中温和软提醒列出日期/状态/时段且不阻断提交；审批「待审批」跨天卡片同行「共 N 天」短标，严守 `onDateChange` 锚点不破坏 check-leave-conflict-preview，REJECTED/CANCELLED 绝不判重叠（修改重提不误报）。②抽奖与随机排序「名单拼音快搜 + 仅看已排除」——共享组件 `pkg-tools/components/tool-source` 一次改造使 tool-lottery/tool-shuffle 双页同源受益（M1），班级模式顶部紧凑搜索框 + catchtap 清空，复用主包 `utils/member-search.matchName`（中文/拼音首字母/多音字/学号尾号前缀），「已排除 N 人」升级为可点胶囊「只看已排除」（N=0 自动复位全量）且与搜索叠加，严格状态分层（M5）仅过滤展示数组不改 items 奖池与 selectedCount/excludedCount 真源，无命中专属空态引导一键清空，切组/切模式/切班/全部恢复全部自动复位。③班级通知「重要通知本机星标收藏 + 仅看星标」——`pkg-affairs/utils/notice-star.js` 纯函数真源，卡片底部「复制通知」旁轻量「星标/已星标」按钮（catchtap 阻断冒泡）、顶部搜索栏「仅未读」旁常驻「仅星标」开关，本机 storage 按 classId 分域仅存数字 ID 数组（上限 200 FIFO、零正文 PII），不修改 `_all` 真源与未读口径，每次拉回全量列表（含回收站 ID 并集）对账保留软删恢复的星标、清理过期 ID（M3），空态与开关常驻防困死。**跨领域对标**：①钉钉/飞书 OA 请假单「实时时长汇总 + 已有假单重叠软预警」与航旅日期选择器「倒挂即时标红」；②微信群选人/飞书选人控件「行内瞬时搜索 + 仅看已排除视角」；③Gmail/飞书消息「单条星标 + 顶部仅看星标过滤」。三者均取「单一纯函数真源 + 只读展示副本 + 零后端接口/数据库/权限」，不引拼音库、不建云端星标表、不存正文 PII。**二三阶推演**：二阶——leave 所有日期/时段/重提/刷新入口统一重算，两套软提示并存不互斥不阻断提交，审批 daysText 由 `_decorate` 单一出口派生；tool-source 的搜索/仅看已排除只缩展示副本，搜 1 人点排除后直接开抽其余仍在奖池，N=0 自动复位防困死，classId observer 同步复位防跨班串号；notice 星标字段在 `_all` 装饰层派生、withSwipe 单一出口透传，回收站 ID 并集对账保住软删恢复星标。三阶——三项各配离线回放 + 内存变异门禁（断言只增不减）把倒挂/状态过滤/periods 交集/锚点、展示副本不污染奖池/复位/双页同源、catchtap 隔离/对账/FIFO/分域钉成反向锁；全部改动落 pkg-affairs / pkg-tools 分包、主包源码 0 B 增量，零云函数/数据库/权限/接口字段/新埋点键/线上写动作；界面文案零 AI 字眼。未 push main / 未部署云函数或 admin-web / 未上传开发版或体验版 / 未提审发版 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.69-更新说明.md`。
>
> **历史版本：1.0.9.68**（2026-12-22 · 排班选人弹层按课次/分组搜索点选静默失效修复，纯前端、零云函数）：承接本机 `miniprogram.bug daily-bug` 每日巡检派单（根因与方案已明确，按新规 1 直接开工、未重复弹 ask）。基于干净 `main = 661541c`（1.0.9.67）派生 `autoloop/bug-20261222-0840`，按 `bump-version.js` 升 1.0.9.68（本地/远端 `v*` 实号最高 v1.0.9.67，v1.0.9.68 双边无 tag、无撞号）。两项纯前端修复：①M1 双实现漂移 + M3 静默失效——`pkg-manage/components/name-autocomplete/index.js` 的 `_hit` 按 `matchName(name,q) || sub.indexOf(q)>=0` 匹配并高亮，但 `pkg-manage/utils/schedule-board-core.js` 的 `filterPicker` 仅按姓名/序号过滤、完全忽略 sub，且 `pickMember` 在过滤后的 `page.data.list` 查 id 而非全量 `page.pickerAll`，致 SWAP 搜「周二」与 ADD 搜「b 组」出现「下拉列出高亮项、点选提交为 null」静默失败；另 SWAP 下 `x.seq` 为 undefined，`String(x.seq)` 得 "undefined" 致输入 "u" 误命中全量。现 `openPicker` 两分支全量候选同步落入与 pickerItems 同源的 sub（SWAP=x.where，ADD/REASSIGN=withSub），`filterPicker` 与 `_hit` 完全同源（姓名 matchName + 序号前缀且 x.seq!=null 守卫 + sub 大小写不敏感包含），`pickMember` 优先查全量 pickerAll 并保留 disabled/badge 拦截；manual/speech 双页共用 board 单一真源同受益。②R02 真机隐患——`name-autocomplete/index.js` 与 `components/radial-menu/index.js` 的 `items` 默认值由 `() => []` 改为 `[]`（微信基础库不支持工厂函数、会把函数对象直接赋给属性；两组件均只读 items 不原地写），并从 `scripts/lint-config/iron-rules.baseline.json` 移除 R02 两条存量豁免、棘轮收紧为 0。**跨领域对标**：单一真源消灭双实现漂移（M1）、fail-closed 式全量查找兜底消灭静默失效（M3）、表单默认值用空数组而非函数。**二三阶推演**：二阶——sub 同源后下拉高亮与过滤结果一致、点选必成；x.seq 守卫消除 undefined 误命中；pickMember 查全量后任何过滤竞态/失配都不静默；disabled/badge 仍拦已在此课次/已请假/跨组者；两组件只读 items 故共享默认数组无副作用。三阶——`check-picker-pinyin.js` 补 sub 回放、disabled 拦截、竞态提交与 5 组变异自证（断言只增不减），把不变量钉成反向锁；改动全落 pkg-manage 分包 + 主包 radial-menu 净减 6 B，主包 1460.0 KB ≤ 1460 KB；零云函数/数据库/接口/权限/新埋点键/线上写动作。全量门禁对比红基线零新增红。未 push main / 未部署云函数或 admin-web / 未上传开发版或体验版 / 未提审发版 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.68-更新说明.md`。
>
> **历史版本：1.0.9.67**（2026-12-21 · 全站人名搜索支持拼音首字母与多音字，纯前端离线、单一真源）：承接本机 `miniprogram.feature feishu-mp-pinyin-search` 派单（detail 首行 `[已复述确认: card#1051]`，按新规 1 直接开工、未重复弹 ask）。用户原话：「人名搜索，增加用拼音首字母也可以搜索，例如示例成员01，可以用 syl 或 sal，示例成员13可以用 my，适配多音字的首字母」。新增离线纯函数 `miniprogram/utils/pinyin-initials.js`（单字→可能首字母数组，字表按首字母分组、多音字多组并集去重，覆盖常见姓氏／人名高频字／生僻人名用字与派单钉死的姓氏多音口径），`utils/member-search.js` 统一导出 `matchName`／`matchNameRange`／`displayMembers`，拼音匹配仅在关键词全为字母时启用、按连续汉字区间首字母组合判定并用前缀剪枝防爆，保持原 candidates 不可变语义与中文／学号／序号原行为零改动。已复用 `displayMembers` 的值日／值日单／duty-filter／考勤历史／按人查排五处自动受益；此前自写 `indexOf` 的绑定页／名单页／点名页与含人名混合搜索的请假／经费／通知／课程总览统一增补 `matchName` 作为附加 OR；自动补全组件接入 `matchNameRange` 在拼音命中时高亮对应中文汉字区间（`parts:[{t,hl}]` 结构与 WXML 零改动）。**跨领域最优解对标**：微信通讯录／Linear Assignee 过滤／Notion 视图过滤——「单一纯函数真源 + 只读展示副本 + 前缀剪枝多音展开 + 高亮区间派生」；不引入 pinyin npm 库（主包体积爆 1460KB）、不用全量汉字表（14KB 越预算）、不改后端存拼音列（零云函数／零数据库／零线上写）。**二三阶推演**：`displayMembers` 单一真源使五处消费方同时受益并实证「HAN」不误命中「韩梅梅」；主包新增 3.9KB 字表按仓库惯例精简 4 个 util 文件的冗余注释抵消，`check-subpackages` 仍 1459.8 KB ≤ 1460 KB；多个门禁以 vm 载入 member-search／组件，补 require 桩防运行期 TypeError；混合搜索页关键词含日期／事由等非姓名文本，`matchName` 仅作附加 OR；名单页 `memberKw` 纯字母关键词改拉全量后本地 `matchName` 过滤。新增 `check-pinyin-initials.js`（42 字真值表 + 23 组 + 非汉字零命中 + 2 组变异自证），扩展 `check-member-search.js`（拼音回放 + 2 组变异）、`check-name-autocomplete.js`（拼音命中与高亮 + 2 组变异），校准全部受影响门禁断言只增不减；全量门禁 **204 过 / 0 红**（对比 `.workbuddy/closeout-red-baseline.txt` 零新增红）、wxss 真编译通过。**严格不动**：云函数、数据库表结构与存量数据、接口字段、权限、新埋点键、页面排版；未 push main / 未部署云函数或 admin-web / 未上传开发版或体验版 / 未提审发版 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.67-更新说明.md`。
>
> **同版整改 · 1.0.9.67**（2026-12-21 · 独立验收退回就地整改，保持 1.0.9.67 不升版、不重复发版）：承接本机 `miniprogram.bug 1.0.9.67-pinyin-search-rework` 派单（detail 首行 `[已复述确认: card#1051]` 且承接已决卡片，按新规 1 直接开工、未重复弹 ask）。基于源分支 `autoloop/feat-20261221-1010`（e95c458）派生 `autoloop/bug-20261221-1026`，本地／远端 `v*` 实号最高 v1.0.9.66、v1.0.9.67 双边无 tag、无撞号。三项 P0 实锤缺陷就地整改：①`pkg-manage/utils/schedule-board-core.js` 的 `filterPicker` 漏接拼音（仍 `x.name.indexOf(kw)`），输入 `syl` 时 name-autocomplete 列出高亮「示例成员01」但 `filterPicker` 把 `page.data.list` 清空，`pickMember` 查无 id 静默 return（M1+M3）——现统一复用 `member-search.matchName`（与 name-autocomplete 同源），序号仍前缀匹配；②离线字表仅 670 字、60 常见名漏 48——以 GB2312 一级 3,755 常用字为底（gbk 解码器现算、拼音排序锚点分组取标准读音）重制，共 3,771 唯一字，60 名 96 字 100% 命中；③字表大量常用字归入错音/古音（丁/董/童/宁→z、彭/潘/平/封→b 等）、误命中率 100%——单音字严格单首字母清除古音/错音，多音字仅保留 card#1051 钉死清单，另补曦梓睿玥宸萱妍昊翊淼茜楠雯薇璐璇等生僻人名用字。`check-pinyin-initials.js` 补常用字覆盖率（GB2312 L1 3,755 全覆盖）/28 错音单音字/60 名前 96 字断言与 4 组变异自证，新增 `check-picker-pinyin.js`（输入拼音→filterPicker→pickMember 成功提交链路、manual/speech 双页同源 + 2 组变异），断言只增不减。主包从 1469.1KB 精简 `motion.js`/`list-transition.js` 纯叙述注释约 10KB 压回 1460.0KB（零业务逻辑删减、零门禁放宽）。全量门禁 **205 过 / 0 红**（对比红基线零新增红）、收尾 13/0、subpackages 28/0、wxss 真编译通过、两个新门禁变异自证全绿。仍为零云函数／零数据库／零接口／零权限／零新埋点键／零线上写动作。未 push main／未部署云函数或 admin-web／未上传开发版或体验版／未提审发版／未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.67-更新说明.md`。
>
> **同版整改 · 1.0.9.67 锚点偏移（rework-2，保持 1.0.9.67 不升版、不重复发版）**（2026-12-21）：承接本机 `miniprogram.bug 1.0.9.67-pinyin-search-rework-2` 派单（detail 首行 `[已复述确认: card#1051]` 且承接已决卡片，按新规 1 直接开工、未重复弹 ask）。基于源分支 `autoloop/bug-20261221-1026`（d30f970，main 749357d 直系后继）派生 `autoloop/bug-20261221-1049`，本地／远端 `v*` 实号最高均 v1.0.9.66、v1.0.9.67 双边无 tag、无撞号。两项实锤缺陷就地整改：①`miniprogram/utils/pinyin-initials.js` 切分 GB2312 一级字表时锚点错设为「八/洒/西」，致「芭捌扒叭吧笆」（物理序 36~41，应为 b）、「撒」（2341，应为 s）、「昔熙析」（2903~2905，应为 x）共 10 个标准常用字错归邻组；标准 23 锚点应为「啊芭擦搭蛾发噶哈击喀垃妈拿哦啪期然撒塌挖昔压匝」，现将三处错归字分别移至 b/s/x 组开头（净增 0 B），`matchName('撒贝宁','sbn')`／`matchName('陈熙','cx')` 由 false 变 true、`rbn`／`cw` 由误命中变不命中。②主包预算内补 18 个现代高频二级姓氏／人名用字（琪q／闫y／窦d／缪m／岑c／晏y／滕t／闵m／裘q／瑜y／瑾j／皓h／昕x／茗m／沐m／奕y／煜y／琛c），均不在 GB2312 L1、加各组开头不影响锚点基准。`scripts/check-pinyin-initials.js` 补强：用 `TextDecoder('gbk')` 现算 GB2312 L1 全 3,755 字并按 23 锚点逐字校验标准首字母必在 `initialsOf` 中（唯一豁免 card#1051 钉死的「单」=cs），补 10 字严格单首字母定点、陈熙 cx 命中/cw 不命中与撒贝宁 sbn 命中/rbn 不命中回放、2 组锚点回退变异（熙移回 w、撒移回 r 必翻红），断言只增不减（6 组变异全抓）。主包未压缩源码 1460.0 KB ≤ 1460.0 KB（零业务删减）。仍为零云函数／零数据库／零接口／零权限／零新埋点键／零线上写动作；未 push main／未部署云函数或 admin-web／未上传开发版或体验版／未提审发版／未改线上数据与权限。
>
> **历史版本：1.0.9.66**（2026-12-21 · 手动排班与演讲排班新增按人查排 + 命中芯片高亮，纯前端双页同源）：承接本机 `miniprogram.feature idea-20261221` 派单（detail 首行 `[已复述确认: card#1035]`，本人已拍板「仅实装方案3：排班看板按人查排与高亮」，严禁实装未选中的方案1计时器与方案2历史考勤复制排序，一次性授权直接开工、不再重复弹 ask），按新规 1 直接开工、未重复弹 ask。对标 Jira/Linear 看板按负责人过滤命中计数与 Notion/Airtable「视图过滤不改源」，在两页共享纯函数真源 `pkg-manage/utils/schedule-gaps.js` 新增 `filterBoardByPerson(days, kw)`，复用全站 `utils/member-search` 姓名/序号匹配口径，只返回含命中课次的展示副本并为命中成员打 `matched:true`、派生命中人次与场次计数，绝不改动 `daysRaw` 与发布数据；`manual/index` 与 `speech/index` 双页同源接入，`schedule-board-core.initData` 统一初始化 `personKw/personMatchCount/personSessionCount`。两页在「只看未满」栏下加紧凑查人输入栏 + 命中计数 + 非空 `catchtap` 一键清空；查人关键词与只看未满严格互斥、切周自动清空复位、查无此人走「本周未安排该同学」专属空态、底部统计与发布条改判 `daysRaw.length` 保持整周全量、命中成员芯片用主题令牌高亮兼容深浅色。新增 `check-board-person-filter.js` 门禁（静态锁 + 双页状态流回放 + 纯函数零变异回放 + 12 组内存变异自证），全量门禁对比 `.workbuddy/closeout-red-baseline.txt` 零新增红。**严格不动**：云函数、数据库、接口、权限、新埋点键、发布/撤回/换人对调读 `daysRaw` 的既有契约；全部改动落在 pkg-manage 分包，主包零增量。未 push main / 未部署云函数或 admin-web / 未上传开发版或体验版 / 未提审发版 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.66-更新说明.md`。
>
> **同版整改 · 1.0.9.66**（2026-12-21 · 独立验收退回就地整改，保持 1.0.9.66 不升版、不重复发版）：承接本机 `miniprogram.bug 1.0.9.66-board-person-filter-rework` 派单（detail 首行 `[已复述确认: card#1035]` 且承接已决卡片，按新规 1 直接开工、未重复弹 ask）。基于源分支 `autoloop/feat-20261221-0857`（65afe15c，main 4c60e1e 直系后继）派生 `autoloop/bug-20261221-0909`，本地／远端均无 v1.0.9.66 tag、无撞号。两项暗卷实锤缺陷就地整改：①`filterBoardByPerson` 原把命中课次 `s.members` 替换为 `hits`（裁掉同场未命中搭档），致 `openPicker` 读 `page.data.days` 构建 `inSession` 丢失同场搭档 → manual/speech 双页换人／添加弹层该搭档不再置灰标「已在此课次／场次」、可重复选中撞错；`manual._decorateDays` 按裁剪后 `members.length` 把 2/2 满员错算成 1/2 且 `full=false`（与 `gap=0` 矛盾、与 speech 页 `countText=2/2` 分裂）。整改：仅做课次级收窄（只保留含命中成员的课次与日期），保留命中课次内完整 `s.members` 副本，用 `Set(hits)` 仅给命中成员打 `matched:true`、未命中搭档打 `matched:false`（不裁剪）。②纯空格 `"   "` 时下方展示整周全量却上方显示「命中 0 人次／0 场」，且在只看未满态敲空格误关筛选。整改：`board.initData` 增 `personHasKw:false`，双页 `_applyView` 写回 `personHasKw: person.hasKw`，清空／切周／互斥复位 `personHasKw:false`；双页 WXML 命中计数条与查人专属空态改判 `personHasKw`（清空按钮保持判 `personKw` 以便清除空格）；`onPersonKw` 仅 `kw.trim()` 非空时关 `onlyUnfilled`。`check-board-person-filter.js` 补齐同场搭档保留／`countText`·`full` 不篡改／仅命中芯片 `matched:true`／筛选态 `openPicker` 同场搭档 `disabled:true` 标已在此课次／场次／纯空格回放与内存变异自证（断言只增不减、20 组变异全绿），全量门禁 203/0 对比红基线零新增红、收尾 13/0、主包 1459.9 KB ≤ 1460 KB。仍为零云函数／零数据库／零接口／零权限／零新埋点键、主包零增量。未 push main／未部署云函数或 admin-web／未上传开发版或体验版／未提审发版／未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.66-更新说明.md`。
>
> **历史版本：1.0.9.65**（2026-12-20 · 模型统一 deepseek-chat 与两处自检零 AI 痕迹 + 出错编码诊断码）：承接本机 `miniprogram.feature feishu-mp-model-selfcheck` 派单（detail 首行 `[已复述确认: card#1020]`，本人已在飞书卡片拍板、一次性授权直接开工、未重复弹 ask），按新规 1 直接开工。①模型统一：`cloudfunctions/schedule/index.js` 的 `callAi` 在代码层锁定实际调用模型为 `deepseek-chat`，不再读 `ai_setting.model`、不受 `DEEPSEEK_MODEL` 环境变量覆盖，确保永不走推理模型；`mine` 页默认口径本就是 deepseek-chat，保持不动。②值日页与课表页两处自检界面全面精简：自检结果只显示「自检成功」或「自检失败」+ 通俗中文失败原因，彻底移除通路 / 出口 / HTTP 状态 / 模型名 / 密钥 / 部署包含 seqOf / 环境变量 / 真实往返原文等技术行；失败原因由确定性纯函数映射为纯中文业务原因（服务尚未配置 / 连接超时 / 服务鉴权失败 / 服务繁忙 / 网络或服务异常），零 DeepSeek / AI / proxy / URL / 密钥字样。③仅在出错时提供编码诊断码：值日页自检失败展开区与课表页自检失败弹窗（cancel「复制诊断码」）支持一键复制 `DIAG1:<base64url>` 编码串，人看不懂但 AI 可解码定位；载荷严格白名单（v/ts/page/route/model/modelSource/egress/httpStatus/hasKey/hasSeqOf/probeMs/errCode/rawError/envFlags），零 apiKey / token / openid / 学号 PII，纯 JS UTF-8 Base64URL 不依赖 btoa/Buffer；自检成功不生成、不展示。新增 `check-selfcheck-diag.js` 门禁（静态锁 + 脱敏回放 + Buffer 独立解码往返 + 零敏感明文 + 6 组变异自证全绿），校准既有门禁断言只增不减，全量门禁对比红基线零新增红、主包源码 1459.6 KB ≤ 1460 KB。**本轮改动含云函数 schedule/index.js，云端生效须本人另行拍板部署 schedule（及 core）；严禁改线上数据库 ai_setting 或环境变量。** 未 push main / 未部署云函数 / 未上传开发版或体验版 / 未提审发版 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.65-更新说明.md`。
>
> **同版整改 · 1.0.9.65**（2026-12-20 · 独立验收退回就地整改，保持 1.0.9.65 不升版）：承接本机 `miniprogram.bug 1.0.9.65-AI-rework` 派单（detail 首行 `[已复述确认: card#1020]`、承接已决卡片，按新规 1 直接开工），基于 `autoloop/feat-20261220-1654`（da1088e）派生 `autoloop/bug-20261220-0906`，保持 1.0.9.65 不升版、不重复发版（本地/远端 `v*` 最高 v1.0.9.64，v1.0.9.65 双边无 tag、无撞号）。六项整改：① `aiCheck` 实际生效模型锁定 deepseek-chat，库配置只落 `configuredModel` 诊断字段，删除「推理模型不可用」误报 error，`AI_MODEL` 常量硬锁使 aiPlan/aiShiftPlan/aiShiftPrompt/aiPrompt 返回字段全部对齐；② `ai-diag` 把 `hasKey=false`（服务尚未配置）/`hasSeqOf=false`（服务部署不完整，请联系管理员）/出口非 ok 且无 error（网络或服务异常，请稍后重试）纳入确定性失败与脱敏原因，`brief` 加兜底根除「自检失败：自检成功」荒谬拼接；③ 课表页 `onAiCheck().catch` 不再把原始 errMsg 写 `aiError`，统一弹「链路自检」失败弹窗并附「复制诊断码」；④ 值日页 `onAiDiag().catch` 原始错误只存 `_diagErr` 供诊断码编码、不再写 `aiError` 红框，`aiDiagBrief` 统一走 `aiDiag.brief(null, errText)`；⑤ 值日页自检成功态不显示「展开」箭头、不允许展开空白 `ai-diag-body`，仅失败态可展开复制诊断码；⑥ 还原 `bump-version.js` / `check-version-bump.js` 到 main（0b284ec）的 0..99 / 99 进位规范（card#1020 未授权改版本号规则）。同步翻转 `check-ai-token-budget` 两条与新口径冲突的旧断言，扩展 `check-selfcheck-diag` 至 14 项静态判据 + 11 组静态变异 + 2 组纯函数变异自证（全部抓到、断言只增不减），定向门禁 39/0 + ai-token 全过 + version-bump 28/0。未 push main / 未部署云函数 / 未上传开发版或体验版 / 未提审发版 / 未改线上数据与权限。
>
> **历史版本：1.0.9.64**（2026-12-20 · 每日体验洞察三项纯前端实装 · 独立验收退回就地整改后重验）：承接本机 `miniprogram.feature idea-20261220-rework` 派单（独立验收官复核 9c90b63 判不通过，detail 带 `[已复述确认: card#995]` 且承接已决卡片，按新规 1 直接开工、不重复弹 ask）。基于已过验的 1.0.9.63（3d32eb9）无损变基、9 个重叠文件逐行核验互不覆盖、1.0.9.63 关键内容（去 AI 字眼 / 换班整改 / 按天时间轴）完整保留；未读复制工具迁入 `pkg-affairs` 分包压回主包体积；AA 分账修删空金额生成 0 元账单缺陷、回到输入空态并补门禁断言（只增不减）。保持版本号 1.0.9.64 不升版（本地/远端 `v*` 最高 v1.0.9.63，v1.0.9.64 双边无、无撞号）。三项均纯前端只读展示层增强，零云函数／零数据库／零接口／零权限／零新埋点键／零线上写动作：①课表新增「同日课程时间冲突检测」——按当周已加载课程逐日派生，时刻取本班 periodTime、缺失回退节次号；仅全体↔全体／同 A／同 B／同人选修判冲突，A/B 同时段、跨人选修、放假／调出不报；冲突格加轻角标、页头「本周 N 处冲突」点开只读清单，不改课程真源、零新请求，切周／切班／切组随 load() 自动复位。②小工具新增「AA 分账计算器」——`pkg-tools` 分包独立页，整数分均摊、余数分给前 N 人（10 元 3 人 → 3.34/3.33/3.33），改人数／总额即时重算、一键清空、结果 catchtap 一键复制脱敏文本；零请求、零库、零 storage、零收款／外链／群发，重开清空。③通知新增「未读名单脱敏复制 + 已读概览」——就地复用既有 `onAckDetail`／`ackDetailShow` 回执明细弹层，不另造第二套；卡脚「已收到 x/y」与弹层「已读 x/y」同源，未读段仅发布人／管理员可见「复制未读名单」（仅姓名、脱敏无学号／手机号，0 人隐藏），权限 wxml + handler 双闸、catchtap 严防误触 onOpen 消费未读或 onResync，接口失败静默降级，切班／删通知后关闭复位弹层。三个新门禁各配静态锁、行为回放与 8 组内存变异自证，全量门禁对比红基线零新增红、主包源码 1459.9 KB ≤ 1460 KB。未 push main / 未部署云函数或 admin-web / 未上传开发版或体验版 / 未提审发版 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.64-更新说明.md`。
>
> **历史版本：1.0.9.63**（2026-12-20 · 三条未合入旁支变基合流：课表同步范围 / 去 AI 字眼 / 每日洞察四项，同号撞号收口）：承接本机 `miniprogram.feature daily-sidebranch-merge` 派单（detail 带 `[已复述确认: card#693]`，按新规 1 直接开工、未重复弹 ask）。从干净 `main = 752a9e0f`（1.0.9.62）派生 `autoloop/feat-20261220-0839`，按①`autoloop/feat-20261218-1312`（课表同步范围钉死：普通课全班 / 个人选修仅本人，两处班级级读路由补 classId + `check-timetable-sync-scope` 门禁）、②`autoloop/feat-20261218-1559`（全局去 AI 字眼 + 一键排班弹层去模型名与灰注 + `check-no-ai-label` 门禁）、③`autoloop/feat-20261219-0842`（每日洞察四项：通知按天时间轴 / 班费按经手人汇总 / 今日课次一键请假换班 / 午休间换教室细带不显示）顺序带 merge commit 显式合流，保留双方溯源、文档冲突取 main 既有口径并新增合流记录，逐行核验②③同改 `pages/timetable/index.js` 不同区块互不覆盖（M1/M2）。②③原各称 1.0.9.63，按 `bump-version.js` 避号后只保留本条正式版本记录（本地/远端 v1.0.9.63 双边无、无撞号）。①涉及 `cloudfunctions/course/index.js` 两处读路由补 classId，云端生效须本人另行批准部署；其余纯前端 / 文案改动。零数据库 / 零权限 / 零新埋点键 / 零线上写动作。面向使用者的文字版更新日志见 `outputs/v1.0.9.63-更新说明.md`。
>
> **同版功能组 · 1.0.9.63**（2026-12-18 · 全局去 AI 字眼 + 一键排班弹层去模型名与灰注）：承接本机 `miniprogram.feature feishu-mp-feature-981` 派单（来源飞书 `feishu-173af46724`，detail 首行 `[已复述确认: card#981]`，本人已点选「理解准确，立即开工」），按新规 1 直接开工、不重复弹 ask。**用户可见文案层全量移除「AI」字眼**：值日「一键生成值日表」弹层去掉上方灰注与「模型 DeepSeek」展示行（保留「自检」入口）、提示/toast/loading 与预览「AI 说明」前缀全部中性化；课表「AI 调课」tab 改「智能调课」、按钮/toast/错误兜底/调课备注默认值/自检标题中性化；「我的」页「AI 排班设置」标题与入口名改「智能排班设置」、密钥引导提示去「AI 生成」；隐私政策正文「AI 服务密钥」「AI 排班的第三方传输」改中性表述（依法披露的第三方服务商「深度求索 DeepSeek」保留）。**严格不动**业务逻辑与算法、不删除任何文件——代码标识符（`AI_DEFAULTS`/`aiBusy`/`onAiRun`/云函数 `ai-proxy`/门禁脚本名）与注释里引用的技术常量保留（改它们等于动逻辑/门禁锚点，违反派单③）；新增 `check-no-ai-label.js` 门禁（用户可见层零 AI 字眼静态 + 弹层结构 + 5 组变异自证全绿），全量门禁对比红基线零新增红。纯文案改动、零云函数／零数据库／零权限／零新埋点键。未 push main / 未部署云函数或 admin-web / 未上传开发版或体验版 / 未提审发版 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.63-更新说明.md`。>
> **历史版本：1.0.9.62**（2026-12-18 · 三项纯前端体验优化）：承接本机 `miniprogram.feature idea-20261218` 派单（detail 带 `[已复述确认: card#934]`，本人已拍板选项0「全部实装（推荐·三项纯前端）」，三项全做，零云函数／零数据库／零权限／零新埋点键），按新规 1 直接开工。三项均纯前端只读展示层增强：①首页今日课次相邻两节教室不同时插「换教室·课间X分钟」细带，分钟数按前一节下课到后一节上课计算，末节／同教室／单节／个人选修／周末不显示；派生自已有 `room` 与 `periodTime`，不改课表真源、零新增云请求，两份渲染分支（班委与普通成员）同源。②班费余额卡下新增近 3 月消费迷你柱 + 最大单笔角标，复用当前经费记录按 YYYY-MM 聚合、金额走整数分杜绝浮点漂移，折叠／搜索／凭证筛选／切班／切班费团费随 `_refreshGroups` 自动复位，不回写 `feeMonthOpen` 与搜索态。③首页值日同伴名字可点直达成员详情，复用已挂载的 `member-detail`，`catchtap` 阻断冒泡不误触值日卡 `onHero`；仅 `canCourseInfo`（班长／副班长／超管）可见可点，辅导员视图本就隐藏 Hero，身份降权随班级上下文自动隐藏；后端同伴数据只下发姓名，按零云函数口径不改 SELECT，点名时用现成只读 `memberList` 解析 id，跨班传真实 classId、本班传 0，带代次守卫防串人，失败有可见提示。三个新门禁各配静态锁、行为回放与 8 组内存变异自证，全量门禁对比红基线零新增红、主包 ≤ 1460 KB。未 push main / 未部署云函数或 admin-web / 未上传开发版或体验版 / 未提审发版 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.62-更新说明.md`。
>
> **历史版本：1.0.9.61**（2026-12-17 · 按周临时换教室 + 改课表权限统一收口与后台单独授权）：承接本机 `miniprogram.feature feishu-mp-single-session-room` 派单（detail 带 `[已复述确认: card#912]`，本人已拍板权限口径与功能范围），按新规 1 直接开工。**功能一**：沿用按周例外表 `session_shift` 新增可选列 `to_room`，仿 `to_week` 做老库三档降级；`common/week.js` 的 load/resolve/dutySlotOf/incoming 全链路透传 `toRoom/roomChanged`，course 的 shiftSet 支持「仅换教室」（时间不变、不挪值日、不误报撞车，但备注+教室必走 msgSecCheck）与「调时间同时换教室」，撤销自动恢复原教室；duty/schedule/adjust/export/cron-weekly 消费端与前端课表网格、详情、复制文案全部优先显示本周临时教室，并保留 8 秒撤回浮条与结果页一键撤销。**功能二**：`member.timetable_perm` 后台单独授权列 + 幂等迁移；`common/guard.js` 新增 `hasTimetablePerm/canEditTimetable/requireTimetableEdit` 并注册 PREDICATES，`perms-registry.js` 新增 `course.edit` 能力（`canEditTimetable` 下发），`course.upsert/delete` 统一收口，后台成员权限勾选与列表标签由真源驱动；只有改课表权者仅能换教室与编辑课次，不越权开放整表调时间，与既有 canShift 严格同源分离。新增 `check-shift-room.js` / `check-timetable-perm.js` 两门禁（真源回放 + 内存变异自证），同步升级 8 份既有门禁的锁定判据，全量 **186 过 / 0 红**、`sync-common --check` 0 副本、`build-core --check` 全绿。未 push main / 未部署云函数或 admin-web / 未上传开发版或体验版 / 未提审发版 / 未执行线上 DDL / 未改线上数据与权限。**独立验收退回整改（2026-12-17 就地整改，保持 1.0.9.61 不升版）**：仅换教室不再打回值日草稿 / 不发重排提醒、撤销纯换教室不动值日；仅改课表权者越权撤销含时间变动记录被 40003 拦截、前端只留换教室三页签并隐藏整表调时间与「撤销本周全部」，补 8 秒浮条后的直达撤销入口；调课弹层不再残留旧教室态；DECISIONS.md 历史标题已恢复；两门禁补齐整改断言与变异自证。上线前须**先**执行 `migrate-shift-room.sql` / `migrate-timetable-perm.sql` 两份迁移 SQL，**再**更新受影响云端服务（含 12 合 1 核心热单体 `core`，其包含本次改动的 `common/{week,guard,perms-registry}.js` 与 auth / duty / schedule / adjust / export，另含 course / duty / schedule / adjust / export / cron-weekly / auth / admin-web）；`shiftSet` 在 `toRoom===null` 且老库无 `to_room` 列时回退无列 INSERT，防误序打挂常规调课。面向使用者的文字版更新日志见 `outputs/v1.0.9.61-更新说明.md`。
>
> **同版第二组功能 · 1.0.9.61**（2026-12-17 · 每日洞察三项纯前端方案 + 移除值日/演讲「复制本周」）：承接本机 `miniprogram.feature idea-20261217` 派单（detail 带 `[已复述确认: card#918]`，本人已拍板方案1+2+3 全部实装并移除「复制本周」），按新规 1 直接开工。三项均纯前端、零云函数 / 零接口 / 零数据库 / 零权限 / 零埋点键改动：①课表「课程总览」抽屉新增「课程列表 / 本周空课」双段切换，本周空课按当周全量课程派生，过滤放假与调出的课，支持全部 / A 组 / B 组筛选与单条时段一键复制，关抽屉 / 切周 / 切班复位；②值日与课前演讲双视图新增按姓名 / 学号即时快查与一键清空，两视图关键词独立、与「只看我的」互斥，只替换渲染数组不改底层真源，切视图 / 切周 / 切班复位；③课堂考勤新增「连续快标」（关 / 旷课 / 迟到），未请假卡片点一下即切换状态并轻震动，请假卡片仍走原详情弹层守住请假权威，切日 / 切课 / 切组复位，完整复用未保存计数、脏态守卫与一键还原。另按用户明确意见移除值日与演讲页「复制本周」按钮及入口，清理已无消费方的复制真源与旧门禁，并立反向门禁防误接回。三项各配确定性回放 + 内存变异门禁，全量 187 过 / 0 红（对比红基线零新增红）、主包源码 1459.9 KB ≤ 1460 KB。未 push main / 未部署云函数 / 未上传开发版或体验版 / 未提审发版 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.61-更新说明.md`。

> **历史版本：1.0.9.60**（2026-12-16 · 每日巡检四处缺陷修复）：承接本机 `miniprogram.bug daily-bug` 派单（detail 带 `[已复述确认: card#888]`，本人已批准本地修复并更新受影响的云端服务），按新规 1 直接开工。四处均为实锤缺陷：①数据库瞬时断连 50003 最终失败彻底静默（M3）——前端 `request.js` 最终失败分支只判 -1，现补齐 50003 的友好中文提示（写请求首次、读请求重试耗尽均弹一次，`toast:false` 后台调用仍静默），云端 `common/db.js` 的 `markTransient` 同步补默认 `errMsg`，云函数回传不再 `undefined`；②名册 `member.importBatches` 纯 SELECT 被前后端双重误判为写接口（M1 同源）——前端 `READ_ONLY_ACTIONS` 补入、后端 `DEMO_WRITE_ACTIONS` 移除、门禁 `READ_FALSE_POSITIVE` 补入三处同源，消除进名册页拉导入记录后误清缓存、演示班双重拦截、弱网不重试；③在途读请求去重键 `dedupeKey` 缺身份维度（M1/M5 跨班切号竞态）——现复用 `req-cache.identity()` 的 mid/cid/demo/switched 四元组，无 cache 沙盒安全回退；④分域缓存失效 `domainsFor` 跨域缺口——`member.*` 写补清 schedule/leave、`class.*` 补清 schedule、`config.*` 补清 schedule，消除 120s 内首页/排班/课表/请假读旧缓存。四门禁断言只增不减、均配内存变异自证。未 push main / 未上传开发版或体验版 / 未提审发版 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.60-更新说明.md`。

> **历史版本：1.0.9.59**（2026-12-16 · 体验洞察三项纯前端效率增强）：承接本机 `miniprogram.feature idea-20261216-all`（detail 带 `[已复述确认: card#876]`，本人已拍板「方案1+2+3 全部实装、纯前端零后端变动」）。①值日 / 课前演讲页新增「复制本周」次按钮，按当前视图（含「只看我的」与草稿态）导出整周脱敏纯文本摘要，复用 `duty-copy` 统一大节口径，空数据友好提示、剪贴板失败不静默。②课程总览新增「全部 / 本周有课 / 未结课 / 选修」四枚快筛胶囊，与关键词叠加、只筛展示不改源数据，关抽屉 / 切班 / 切组自动复位；首页「课次信息」只读弹层新增「复制上课信息」，与课表页共用同一复制真源。③班费新增「全部 / 有凭证 / 无凭证」筛选与整数分对账汇总复制，搜索 / 筛选态不破坏月度折叠；随机排序新增分组预设胶囊与步进器，自定义名单一键清空并可靠清掉旧结果。全程未 push main / 未部署云函数 / 未上传开发版或体验版 / 未提审发版 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.59-更新说明.md`。

> **历史版本：1.0.9.58**（2026-12-15 · 今日两条未合入分支一次性无损合流 + 三处缺陷修复 + 文档冷热归档）：承接本人飞书卡片 card#848 拍板「把今天所有未合入分支一起合流、升版后再同步」，一次性合流 `autoloop/bug-20261215-1010` 与 `autoloop/feat-20261215-0844` 两条业务零重叠分支。**修复三处缺陷**：①请求层写动作判定收敛为唯一真源 `isWrite` 并显式排除 `swapCandidates`/`aiSettingGet`/`aiSettingModels`/`getApplyList`/`downloadApply` 五个纯读接口，消除演示班打不开换班候选与 AI 设置、弱网读请求不重试、读成功误清缓存；②演示班写硬闸与后端 `DEMO_WRITE_ACTIONS` 补入 `msgPopupSeen`/`appNoticeSeen` 两个真实写库标记，堵住弹窗已看绕过；③订阅消息默认落地页由旧路径 `pages/notice/index` 改为已迁移的分包 `pkg-affairs/notice/index`。**文档治理**：场景路由表精简至本小程序 + CloudBase 5 行（≤80 行、无模板回流），把 11-27~11-28 早期口径与 11-30~12-07 早期交接记录分别冷归档至 `docs/archive/`，逐行原样保留、0 丢失；main 上 1.0.9.55/56/57 及 12-14/12-15 全部新增口径与交接记录完整保留。全程未 push main / 未部署云函数 / 未上传开发版 / 未提审发版 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.58-更新说明.md`。

> **历史版本：1.0.9.57**（2026-12-15 · 三项纯前端效率增强）：①首页请假名单弹层底部新增「复制请假名单」，内容为班级、日期与 A/B 组姓名、事由、时段的脱敏摘要，不含完整学号与手机号，且随事由筛选联动；审批「已处理」区新增按姓名、日期、事由的本地快搜与一键清空。②通知卡片底部新增「复制通知」，折叠状态下亦可复制标题、发布时间、完整正文与外链，不触发未读消费或重排动作；倒数日添加弹层新增六枚校园常用节点胶囊，点击即可回填事件名称。③课堂考勤日期行新增「今天 / 昨天 / 前天」三枚快捷日期，存在未保存点名时沿用原有的离开确认；底部保存条仅在有未保存修改时显示「还原」，经确认后恢复到上次保存状态并同步关闭离开拦截。三项均为纯前端改动，未改接口、数据库与权限；同步前未 push main / 未部署云函数 / 未上传开发版 / 未提审发版。面向使用者的文字版更新日志见 `outputs/v1.0.9.57-更新说明.md`。

> **历史版本：1.0.9.56**（2026-12-15 · 两项纯前端体验优化）：①成员名册搜索栏尾新增一键清空（阻止冒泡误触搜索折叠，清空后立即重刷全班名单，并加请求代次守卫防止旧关键词在途回包覆盖清空态）；超管 / 辅导员在「未绑定」视图可一键复制只读名单，仅含姓名与学号后两位，不暴露完整学号与手机号、不群发、不写云端。②课表「课次详情」新增全员可见的「复制上课信息」次按钮，一段式摘要含课程名、周次节次（有起止时间则附带）、教室、教师、分组与本周值日，缺失字段 / 无值日 / 个人选修自动省段；直接消费弹层已有详情，零新增云请求，管理员「删除 / 编辑」主次不变。两份文案各抽单一真源纯函数并配行为回放与变异门禁。纯前端改动，未改接口、数据库与权限；同步前未 push main / 未部署云函数 / 未上传开发版 / 未提审发版。面向使用者的文字版更新日志见 `outputs/v1.0.9.56-更新说明.md`。

> **历史版本：1.0.9.55**（2026-12-15 · 缓存分域与写接口同源漏判修复）：修复三处每日巡检检出的 M1/M5 缺陷——① `duty.detail` 在可缓存白名单却漏挂分域表，值日签收/撤销/换班/改派与请假审批后 2 分钟内重开详情会看到旧状态，现补入 schedule 与 leave 域；② 请求层写动作正则漏判 9 个真实写接口（通知恢复/标记已读、历史假条编辑、课表同步、调课后重排、重开提醒、教职工码、测试提醒、重置入班口令），现精确补齐词元，对全部 181 个 API 接口零误伤读接口；③ 演示班后端写硬闸漏列 `randomToken`（重置入班口令会写库），现补入唯一真源写名单。同步扩展三个门禁断言（分域归属全覆盖、9 个写接口零误伤、写名单完整性）并附内存变异自证。未改呈现口径、接口字段、数据库与权限；同步前未 push main / 未部署云函数 / 未上传开发版 / 未提审发版。面向使用者的文字版更新日志见 `outputs/v1.0.9.55-更新说明.md`。

> **历史版本：1.0.9.54**（2026-12-15 · 全项目「助教室」误写修正为「主教室」并全量用户可见文案巡检）：修正 1.0.9.9 历史误替换遗留的「助教室」文案，全项目用户可见位置统一为「主教室」，并对两处重复啰嗦标签作自然润色——后台班级设置「主教室（值日按此房间，如 410）」、小程序值日页「主教室（18:10 打扫的房间，留空显示「打扫主教室」）」；覆盖超管网页后台、小程序主包与 3 分包、其余云函数返回提示语，同步把文案门禁翻转为「主教室」正向 + 「助教室/保洁」反向防回退断言并补 5 组变异自证。仅改用户可见文案，未改任何业务逻辑、接口字段、`kind=CLEAN` 值、数据库与权限；同步前未 push main / 未部署云函数 / 未上传开发版 / 未提审发版。面向使用者的文字版更新日志见 `outputs/v1.0.9.54-更新说明.md`。

> **历史版本：1.0.9.53**（2026-12-14 · 网页管理后台按钮视觉与主次语义统一）：统一超管后台全站按钮的视觉风格与语义层级——工具栏内清空类危险操作改为轻量浅红描边，确认弹层保留实底警示，区分「日常清理」与「最终确认」；修正课程表、值日记录、课前演讲、通知四页工具栏的主次按钮，发布类主操作统一为唯一主蓝按钮、清理类保持危险色，课前演讲已发布态的「撤回发布」降为常规按钮；统一工具栏与行内字段的输入框样式，消除周次、课次 ID 等输入框的浏览器原生直角黑框；全站表格操作列补齐统一对齐样式，班级删除按钮补危险色标识。仅涉及网页管理后台呈现样式与按钮类名，未改后端接口、权限逻辑与小程序端页面；同步前未 push main / 未部署云函数 / 未上传开发版 / 未提审发版。面向使用者的文字版更新日志见 `outputs/v1.0.9.53-更新说明.md`。

> **历史版本：1.0.9.52**（2026-12-14 · 四条历史旁支合流结论核实与版本收尾）：逐文件核对 `autoloop/bug-20261207-1838`（演讲换人撞唯一键修复）、`autoloop/feat-20261208-0843`（小工具一键排除请假 / 选人即时搜索 / 请假快捷日期）、`autoloop/bug-20261210-0904`（建班参数错位 / 本班详情 40003 / 班费搜索破坏折叠态）、`autoloop/feat-20261214-1045`（通知红点缺参 500 与三层脚手架证据）四条历史旁支，确认其业务修复、门禁脚本与口径记录均已等价存在于 1.0.9.51 主线，本版不重复合流任何业务代码，仅完成合流结论确认、四段式升版、门禁闭环与真跑实证。全部既有功能、界面、数据与权限规则不变；未 push main / 未部署云函数 / 未上传开发版 / 未提审 / 未发版。面向使用者的文字版更新日志见 `outputs/v1.0.9.52-更新说明.md`。

> **历史版本：1.0.9.51**（2026-12-14 · 第 4 阶段第三批 4C 后端 12 合 1 核心热单体与消灭 16 份公共代码副本）：新建 12 合 1 核心热单体云函数 `core`（零业务代码复制薄路由 12 个核心业务模块，不并入网页后台、定时任务、公网代理与课表导入模块），新增首屏单鉴权聚合接口 `core.bootstrap`（5 项首屏请求合并为 1 次鉴权并发返回）；彻底消灭代码库中 16 份 `cloudfunctions/*/common/` 物理副本（净删 68,435 行，仅保留唯一真源 `cloudfunctions/common/`，部署期按需物化并清理）；前端统一请求层接入默认关闭的 `core` 双轨灰度开关及 `41001`/`-504002` 无感回退旧函数保护，12 个旧云函数全部保留兼容现网。未 push main / 未提前部署 / 未上传 / 未提审 / 未发版。面向使用者的文字版更新日志见 `outputs/v1.0.9.51-更新说明.md`。

> **历史版本：1.0.9.50**（2026-12-14 · 第 4 阶段第二批 4B 前端 4 分包）：将小程序由单包结构拆分为「1 主包 + 3 分包」（主包保留 5 个底部导航页、绑定页与共享基座；13 个二级页及 5 个独占组件、8 个独占工具按业务域迁入教务管理 `pkg-manage`、班务事务 `pkg-affairs`、课堂工具 `pkg-tools` 三个分包），主包未压缩源码体积由 2,145.6 KB 降至 1,426.6 KB（降幅 33.51%），单分包均远低于 2 MB 限制，并在首页/信息/我的页配置后台预加载规则实现二级页快速打开；同步建立全仓路径真源与分包防回归门禁，零死链、零跨包非法引用。纯前端优化，零云函数/数据库/权限改动，未 push main / 未部署 / 未上传 / 未提审 / 未发版。面向使用者的文字版更新日志见 `outputs/v1.0.9.50-更新说明.md`。

> **历史版本：1.0.9.49**（2026-12-14 · 第 4 阶段首批 4A 原生滚动替换）：将全站滚动容器 `components/spring-scroll` 原地重构为微信原生 `<scroll-view>` 增强弹性滚动薄壳，彻底消除滚动期间每帧跨线程刷新（1 秒滑动与惯性期 `setData` 由 61 次降至 0 次，组件代码 315 行缩至 76 行），完整保留全站 9 处引用、弹层平滑高度过渡及无下拉圆环视觉约束；纯前端改动，零云函数/数据库/权限改动，未 push main / 未部署 / 未上传 / 未提审 / 未发版。面向使用者的文字版更新日志见 `outputs/v1.0.9.49-更新说明.md`。

> **历史版本：1.0.9.48**（2026-12-14 · 第 3 阶段工程瘦身与门禁提速）：完成工程治理第 3 阶段——纯静态离线门禁按业务域合入共享引擎并接入多核并行执行器，全量本地自检耗时由 70.6 秒降至 5 秒以内（提速超过 15 倍），等价规则数、断言与变异保护全量保留；抽离小程序与后台共用的考勤只读统计真源（`common/attendance-core.js`）及值日/演讲排班页共享编排核心（`utils/schedule-board-core.js`）；精简 `config.js` 历史长注（归档留存）、移除未注册孤儿页面/废弃长按组件与根目录 4 个历史脚本，冷归档 101 个零引用历史脚本至 `docs/archive/legacy-scripts-20261214/`，活跃代码与脚本真源净删逾 24,000 行。业务功能与界面交互零变更；未 push main / 未部署云函数 / 未上传 / 未提审 / 未发版 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.48-更新说明.md`。

> **历史版本：1.0.9.47**（2026-12-14 · 独立验收退回整改）：把 `29f4b09`（通知红点缺参 500 修复 + 三层脚手架证据瑕疵修正）无损移植到最新 main（1.0.9.46），修复 `media.msgBadge` 在演示班缺参 500（ER_WRONG_ARGUMENTS）与辅导员角标口径缺陷，并修正三处脚手架真缺陷：版本号从 `config.js` 动态读取（M1 单一真源）、`verify-mp-record.js` 改用 `cmd.exe /c` 拉起规避 Node CVE-2024-27980、深色主题改用 `mp.evaluate` 安全探测；`check-perf-phase1` 14/14 全绿。未 push main / 未部署云函数 / 未上传 / 未提审 / 未发版 / 未改线上数据与权限。面向使用者的文字版更新日志见 `outputs/v1.0.9.47-更新说明.md`。

> **用途**：每次**发版 / 上线**时在这里写一条。只写「用户能感知到的变化」，不写实现细节。  
> **格式**：一个版本一节 —— 标题「v版本 · 日期 · 主题」，下面按 `新增 / 调整 / 修复 / 移除` 分组列要点，每条一行。  
> **配套**：详细版（背景 / 根因 / 改动文件 / 影响面 / 门禁 / 部署）写在 `CHANGELOG-DETAIL.md`；开发全过程细则在 `.workbuddy/memory/DETAILS.md`。  
> **约定**：不发布不写；同一版本的多次提交合并进同一条，不产生多节。  
> **发版必备**：每个版本**必须**同时产出 `outputs/v<对外版本>-更新说明.md`，含两版 ——  
> **版本 A 提审版**（功能枚举，用于 mp 后台「版本描述」）+ **版本 B 公告版**（**只列标题**、一条一句、不写解释，用于「发送更新公告」或发群）。  
> **措辞**：一律使用严谨书面语，不使用口语化或比喻式表达（如「收到了 / 更准了 / 加得爽快、减得挑食」）。  
> ⚠️ 公告正文是**纯文本**渲染（换行生效、加粗不生效）→ 公告版**不带 Markdown 符号**，可整段直接复制粘贴。
>
> **版本号口径（2026-12-07 固化）**：对外版本号为**四段式 `a.b.c.d`**，唯一真源 = `miniprogram/utils/config.js` 的 `APP_VERSION`。**每次功能开发 / Bug 修复交付、以及上传开发版前必须先升版**：末位 `d` 每次 +1；`d` 为 99 时进位——第三位 `c` +1、`d` 归零（如 `1.0.9.35 → 1.0.9.36`、`1.0.9.99 → 1.0.10.0`）。**不得沿用同号旧版仅靠上传备注区分**；非四段式、非数字或末位不在 `0..99` 一律拒绝。统一用 `node scripts/bump-version.js`（加 `--dry-run` 可先预览）升版，`scripts/check-version-bump.js` 守格式与进位边界。
>
> **对外版本号**：用户可见版本号 = `1.0.x`（热修时为 `1.0.x.y`）—— 小程序「我的 → 关于」展示；唯一来源 = `miniprogram/utils/config.js` 的 `APP_VERSION`。  
> ⚠️ 超管「发送更新公告」的版本号由**客户端**读 `APP_VERSION`（`pages/mine/index.js` `onAnncSend`）→ 落库版本号与「关于」页一致，均为当前代码内置值；若需发出早于代码版本号的公告，须在正文里手写补足。  
> **口径**：**`1.0.4.1` 为开发批次**（2026-09-27 定，囊括 v0.7.25 收尾之后的全部改动）—— 其**后端已在线上生效、前端此前未上传**；**`1.0.4.2` 为合并发布版**（2026-09-28 定）—— 一并把 1.0.4.1 的前端随版上传，并叠加本批新增（AI 接口预设 / 获取模型列表 / 设置弹层按钮并排 / 输入框与获取按钮观感修复），**前端已随本版上传**。后续**新加功能**时再 bump 版本号（1.0.5、1.0.6…）。  
> **当前 1.0.4.2**（内部 **v0.7.27** 一节，合并 v0.7.26 全部 + 本批新增）—— 线上小程序此前**已发布**版本为 **1.0.4**（= 内部 v0.7.22 + v0.7.23 + v0.7.24 + v0.7.25 合并提审），1.0.4.1 仅后端生效、前端未传；  
> 1.0.4.2 **前端已重新上传**，1.0.4.1 阶段累积的全部前端改动（模拟态护栏 / 通知一次性弹窗 / 课表隔离 / 自动检测更新 / 权限下放入口 / AI 自带密钥设置页 / 本批按钮布局与观感修复）与「关于」页版本号均在本版真机可见。  
> 下列明细按**内部迭代**（v0.7.x）记录；v0.7.26 一节覆盖 1.0.4 → 1.0.4.1 的全部变化，v0.7.27 一节覆盖 1.0.4.2 的本批新增与合并发布口径。
>
> **当前版本：1.0.6.5**（内部 **v0.7.39**，2026-10-13）—— 值日页视觉与首页请假刷新优化：值日卡合并行序号牌收小、姓名加粗放大、课次间灰色分割线、4 人保洁自动 2×2 布局；首页「当前请假」按时段起止自动翻面。**纯前端改动，无需重部署云函数**；**前端待上传**。上一已发版为 1.0.6.4（内部 v0.7.38，备案展示版）。  
> （**已被 1.0.6.7 取代**，保留作历史记录；最新见上方 v0.7.40 一节。）

> （**已被 1.0.6.8 取代**，保留作历史记录。）
>
> **当前 1.0.6.7**（内部 **v0.7.40**，2026-10-14）—— 值日状态口径 + 保洁主教室 + 课表节次放开：值日课次在下课后 10 分钟即标记「已值日」（此前要等下一节课开始，下午无课时会一直显示「进行中」）；新增班级「主教室」配置，保洁值日按该房间走并自动同步课次名与房间；大节数改为跟随班级时间配置（不再固定 5 节），可加 45 分钟等短课，课次值日人数支持填 0 表示不排值日；首页今日课次课程名称对齐、后台「第 x 节」不折行。**云函数已全部部署生效**，前端待上传。

> **当前版本：1.0.6.8**（内部 **v0.7.41**，2026-10-15）—— 班费/团费 + 「我的 → 更多」收纳：新增班费与团费模块（首页卡片查看余额与消费明细、登记消费含金额/备注/最多 9 张凭证图、删除记录；总额设置收在「我的 → 更多 → 班/团费总额」，分段控件切换班费 ⇄ 团费后编辑）；「我的」页新增「更多」入口，收纳切换测试账号、班级绑定入口、AI 排班设置、手动排班；首页「成员与分组 / 发布通知」移到「本班请假」下方；修复设置总额后首页余额刷新滞后；首页课次行视觉微调（间距收紧、课程名过长两行显示、靠上对齐）。**新增 fee 云函数（已部署）+ 两张表（已建）**，前端待上传。上一已发版为 1.0.6.5（内部 v0.7.39，1.0.6.7 仅后端生效未上传）。

> **当前 1.0.6.9**（内部 **v0.7.42**，2026-10-15）—— 课表编辑与周次细节 + 值日页精简：课表页新增**编辑课次**（课程名/教师/教室/星期/大节/值日人数都能改，不必删除重加）；课表**行数随周次自适应**（平时五节，短课周才多出该行，无空格子）；课次「具体周次」支持**区间写法** `6-13`；短课与既有大节**时间重叠**时归入那一节（一格两课属预期）；值日页移除「+ 加值日生」快捷入口；班费弹层移除重复的「仅查看」灰底横幅。**云函数已部署生效**，前端待上传。上一已发版为 1.0.6.5（内部 v0.7.39；1.0.6.7 / 1.0.6.8 均已合入本次一并上传）。  
> **本版已并入 v0.7.43**（2026-10-16）：**班费 / 团费支持辅导员 / 超管切换查看其他班级**——辅导员（含多班绑定）首页班费卡上方出现「查看班级」切换条，可切到其负责的其他班级查看该班余额与明细（仅查看，无法修改）；超管可切到任意活动班级并保有管理权。**fee 云函数 5 处取班方式由 `classIdOf` 改为 `resolveClassId`**（认传入班级、按 staffClassIds / 超管收口越权），前端 `_loadFee` 携带当前选中班级。前端待上传。

> **当前 1.0.7.0**（内部 **v0.7.44**，2026-10-16）—— 移除失效提醒入口 + 「我的」头像可换 + 后台使用统计：移除从未生效的「添加值日到系统日历」「值日微信提醒」入口与首页「打开微信通知页」悬浮胶囊；「我的」头像改为 `button open-type="chooseAvatar"` 直接包裹头像（按钮内只放内置 `<image>` + 姓氏色块回落，点击即换微信头像；此前透明叠层偶发不响应），后台新增「使用统计」页，按功能/页面统计浏览/点击次数（PV）与使用人数（UV），并提供每日活跃总览。**`usage_event` 表已建（2026-10-18）、`stat` 与 `admin-web` 云函数已部署生效**（同日另修复后台刷新闪现登录页、绑定页摘要行对齐、统计页「全部」范围按钮失效、以及真机上头像占位被自定义组件撑大等问题，均属本版交付的一部分）；前端待上传。本版另含两项收尾：① 值日页去掉按日/按人切换（仅留按日）；② 手动排版放开重复排班（当天或当周已有值日的人亦可再次被安排）。

> **当前 1.0.8.0**（内部 **v0.7.46**，2026-10-24）—— **作业模块上线**：首页新增「作业」入口，全员可查看与提交班级作业；班委/超管可发布作业（标题、说明、截止时间精确到时分、按分组布置、要求上传图片/文件）、查看提交名单并按状态筛选、查看与保存成员提交的文件、单条批阅（标记已完成/有问题并写批语）；成员提交后状态自动流转，被打回可覆盖重交；发布者可左滑删除作业。云函数 `homework` 与三张表已于 2026-10-24 上线，本版完成前端交付；**前端待上传**。上一已发版为 1.0.7.1（内部 v0.7.45）。

> **当前 1.0.8.1**（内部 **v0.7.47**，2026-10-28）—— **排班方式 + 保洁主教室 + 入口精简 + 只读名单修复 + 班级信息页切班**：值日页新增「排班方式」，生活委员按本班制度自定义「星期 + 第几节 + 几人」，保存后每周一键生成沿用（空表走原轮转逻辑，现有班零影响）；新增「每天 18:10 打扫主教室」开关，人数**逐天可设**（周二大扫除 4 人、其余 2 人）；排班方式内可设本班主教室（与后台同一字段，课次名自动同步）；超管 / 辅导员可在班级信息页概况卡内切换班级（点班名开弹层），班名、人数、班费随选同步，进成员 / 班费 / 作业页也按所选班级展示（后端零改动，两个接口本来就支持 `classId`），**通知同样按所选班级展示**（`media.msgList` 新增按班查看，超管任意活动班 / 辅导员限绑定班，通知页标题显示当前班，发布页预选该班）；班级信息页「课程表」子卡与首页「查看课表」入口下线（都只是切到 tabBar 已有课表页）；修复普通成员看不到本班成员名单与人数统计、首页 `onHide` 重复导致请假定时器不清理、`api.homeworkPurge` 指向不存在的 action。**前端待上传**；云函数 `schedule` / `cron-weekly` / `member` / `course` / `media` 已于 10-28 部署。**1.0.8.0 前端一直未上传**，本版一并补齐，线上对外仍是 1.0.7.1。

> **当前 1.0.9.42**（2026-12-14）—— 后台使用统计中文名全覆盖与埋点门禁升级，纯显示名映射与门禁/规范治理，小程序上报行为与线上数据零改动；仅本地分支交付，未 push main、未部署后台、未上传开发版或体验版、未提审发版、未改线上数据与权限。
>
> **当前 1.0.9.43**（2026-12-14）—— 每日巡检三处缺陷本地修复：被驳回或撤回的请假可按原日期时段重新提交、我的请假与待审批队列的组别正常显示、小工具名单点击放回一次到位且快速切班与切数据源不再串池；纯逻辑与显示修正，未 push main、未部署 adjust 云函数、未上传开发版或体验版、未提审发版、未改线上数据与权限（后端查重修复须本人另行批准部署后才在线上生效）。
>
> **当前 1.0.9.44**（2026-12-14）—— 三项体验优化：发布通知的人可点「已收到」查看未读与已读成员明细；「我的」页「本学期」值日数可点开全览并从条目直达详情；班费记账时实时预览提交后余额、提供常用备注快捷选择与搜索一键清空。仅本地分支交付，未 push main、未部署 media 云函数、未上传开发版或体验版、未提审发版、未改线上数据与权限（回执明细后端须本人另行批准部署后才在线上生效）。

---

## 1.0.9.52 · 2026-12-14 · 四条历史旁支合流结论核实与版本收尾

- **核实范围**：`autoloop/bug-20261207-1838`、`autoloop/feat-20261208-0843`、`autoloop/bug-20261210-0904`、`autoloop/feat-20261214-1045` 四条与主线的历史冲突旁支。
- **结论**：逐文件核对确认四条旁支的业务修复、门禁脚本与决策口径均已等价存在于 1.0.9.51 主线，无净新增业务代码需要合流，避免重复合流造成同源多点与证据包覆盖。
- **改动**：仅版本号由 1.0.9.51 升至 1.0.9.52，补齐本条与发版说明，跑通完整本地门禁闭环与真跑实证；不重复合流任何业务代码。
- **影响面**：既有功能、界面、数据、权限与云函数零变动；未 push main / 未部署云函数 / 未上传开发版或体验版 / 未提审发版 / 未改线上数据与权限。

## 1.0.9.47 · 2026-12-14 · 通知红点缺参修复与脚手架兼容加固

### 修复
- 演示班成员的首页通知红点不再因轻量角标接口缺少查询参数而失效：接口补齐演示班查询参数，避免触发数据库参数数量错误导致角标请求失败。
- 辅导员首页通知角标不再计入其本人发布的通知，与通知列表的可见口径保持一致（列表此前不展示本人发布的通知，角标却可能计入）。

### 调整
- 三套验证脚手架的版本号统一从小程序配置读取，升版后不再写错证据目录；录屏脚本在 Windows 与新版 Node 环境下改用系统命令拉起开发者工具，深色主题探测无对应钩子时明确跳过、不再生成伪造截图。

### 说明
- 本版为独立验收退回后的整改合流：将 `29f4b09` 的业务与脚手架修复无损移植到最新主线并升版，不涉及新增页面、数据结构、权限或产品方向，未触及 common 真源、无需同步云函数副本。
- 本版未部署云函数、未上传开发版或体验版、未提审、未发版、未改线上数据与权限，线上用户不受影响；上述修复须经管理员另行批准部署后方可在线上生效。

---

## 1.0.9.46 · 2026-12-14 · 两批合流发版（性能治理 + 三条旁支 + 三项体验优化）

### 调整
- 首页通知未读数改走轻量角标接口，旧版云端自动回退通知列表方式，红点不失效；通知列表改单条批量预聚合加载，打开更快，回执与收件人口径不变。
- 请求遇瞬时断连按指数退避自动重试，并发断连合并为单次重建；换班申请改读时判定过期。
- 后台读取与通知角标减负，补充断连自愈与落盘索引脚本，减少数据库往返。

### 新增
- 通知页「已收到 x/y」可分段查看未读与已读成员明细，仅发布人、超管与按班辅导员可见，接口未部署或异常时沿用既有回执展示。
- 「我的」页「本学期」值日数可点开全览并从条目直达详情；班费/团费记账实时预览提交后余额、常用备注胶囊与搜索一键清空。
- 值日详情弹层（换班/换人/加人/双向对调）与课前演讲选人弹层新增按姓名或学号即时搜索；班委代登请假新增今明后快捷日期，区间非法自动顺延。

### 说明
- 本版由本人拍板「两批合成一版、统一升 1.0.9.46 再双仓同步」，把 `autoloop/feat-20261214-1045` 与 `autoloop/feat-20261214-1023` 合流升版；冲突按「保留双方口径」消解，代码侧仅日志文案差异。
- 涉及 `cloudfunctions/common/` 真源改动已同步 16 个业务云函数副本；本版未部署云函数、未上传开发版或体验版、未提审、未发版、未改线上数据与权限，索引脚本仅落盘未执行，线上用户不受影响。

---

## 1.0.9.44 · 2026-12-14 · 通知回执明细、值日全览直达与班费记账提速

### 新增
- 通知页「已收到 x/y」可点击查看未读与已读成员名单，分两段切换；仅发布人、超管与按班管理的辅导员可见，接口未部署或网络失败时沿用既有回执展示，不弹错。
- 「我的」页统计卡「本学期」值日数可点开本学期值日全览，点条目直接查看该条值日详情；在详情里修改后返回，「我的」与值日页、首页都会同步刷新。
- 班费/团费记账时，输入金额即显示提交后的预计余额；编辑已有记录时按原金额差额计算，提交后余额可能为负时只给温和提示，不阻断保存。
- 班费记账备注新增常用备注快捷胶囊（从已有记录派生，最多 6 枚），点一下即可填入；消费明细搜索框在非空时显示一键清空，清空后恢复原来的月份展开状态。

### 说明
- 三项均为展示与交互增强，不新增页面、不改变发布通知、值日排班与班费保存的既有操作方式，不改动数据与权限。
- 通知回执明细的只读后端能力须经本人另行批准部署后才会在真机生效；本版未部署、未上传、未提审，线上用户不受影响。
> **当前 1.0.9.44**（2026-12-14）—— 合流三条漏网旁支至最新 main：选人即时搜索与名册代登快捷日期、周度洁癖文档对齐、性能优化第一期（配置/名单缓存 + 写路径回源、角标降查、断连自愈、索引脚本）。涉及共享模块已同步全部 16 个业务云函数、本地零新差异；未 push main、未部署云函数、未上传开发版或体验版、未提审发版、未改线上数据与权限，线上用户不受影响。

---

## 1.0.9.44 · 2026-12-14 · 合流三条漏网旁支（选人搜索 / 洁癖文档 / 性能第一期）

### 新增
- 值日详情与课前演讲的换人、双向对调、加人弹层新增按姓名或学号即时搜索候选；搜索只影响展示，不改可选范围与提交结果，关闭、取消、提交成功或重新打开时自动清空关键词。
- 班委代登请假新增「今天 / 明天 / 后天」快捷日期，点选起止同日，手选开始晚于结束时自动顺延结束日期。

### 调整
- 后台使用统计、班级数据等读路径的配置与名单查询改走轻量缓存，写路径强制回源；通知角标改为高频聚合降查，减少数据库往返。
- 补充落盘索引脚本与断连自愈逻辑，供管理员在批准后于云端执行。

### 修复
- 缓存误清、数据库连接断开后不自愈、通知角标查询过频三处性能与稳定性问题。
- 周度洁癖文档对齐，README 场景路由与归档口径更新。

### 说明
- 本版为三条既有旁支向最新 main 的机械合流与版本治理，无新增产品方向；所有呈现口径已在各原分支当日决策记录中钉死。
- 涉及共享模块 `cloudfunctions/common/`，已执行同步脚本至全部 16 个业务云函数，本地零新差异；未部署云函数、未上传开发版或体验版、未提审发版、未改线上数据与权限，线上用户不受影响。
- 缓存与角标优化的实际收益需管理员后续设体验版真机验收确认；本仓库无自动测速与录屏校验脚本，本轮不产出性能证据包。

---

## 1.0.9.42 · 2026-12-14 · 后台使用统计中文名全覆盖与埋点门禁升级

### 修复
- 后台「使用统计」的访问来源榜、成员使用明细与 CSV 导出中，历史考勤页上报的 `attendanceHistory` 不再显示为英文键，统一显示「历史考勤」；历史遗留记录 `home_feed_tap`、`homework_open` 分别显示「首页动态点击」「打开作业」，仅作显示名兼容，不恢复已下线功能。
- 埋点中文全覆盖门禁升级：现可识别驼峰键名、带第二参数的入口调用、`dutyViewEvent` 动态返回字面量，并校验中文映射非空且不等于英文键；新增埋点漏配中文名必翻红。

### 说明
- 本版改动只在超管后台显示名映射与本地门禁/规范；小程序上报行为、功能、数据、权限与操作方式均与 1.0.9.41 一致。
- 后台页面显示更新需经本人批准后另行部署 admin-web 才会生效；本版未部署、未上传、未提审，线上用户不受影响。

---

## 1.0.9.41 · 2026-12-13 · 仓库文档瘦身与 10 条铁律代码化

### 说明
- 本版不包含使用者可感知的新功能或界面变化；功能、数据、权限与操作方式均与 1.0.9.40 一致。
- 仓库维护：未纳入版本管理的编辑器模板与历史空目录归入本机冷备份并留存清单；根目录新增精简入口文件；交接记录、口径记录与历史更新日志按冷热分层归档，历史日志归档前已脱敏。
- 新增 10 条代码铁律静态门禁，附「改坏必红」自证与 10 题消融基准；历史写法按文件计数设基线，仅拦截新增违例，不影响既有功能。
- 纯仓库治理：未改业务代码与云函数、未改数据库结构与线上数据、未部署、未上传开发版或体验版、未提审发正式版、未 push main。

---

## 1.0.9.41 · 2026-12-13 · 选人即时搜索与名册代登快捷日期

### 新增
- 值日详情弹层的换班、换人、加人与双向对调选人列表新增即时搜索，可按姓名或学号（含尾号、带前导零的序号）过滤候选；无匹配时给出明确提示，搜索不改变候选数据与提交结果。
- 值日页课前演讲的换人弹层与双向对调选人弹层新增同样的即时搜索，关闭、取消或提交成功后清空关键词，不残留上一次的筛选。
- 班委代登请假弹层新增「今天 / 明天 / 后天」快捷胶囊，点选即把起止日期设为同一天；手动选择开始日期晚于结束日期时，结束日期自动顺延对齐。

### 说明
- 本版三项改动均为纯前端，未改云函数、数据库结构与权限，未改「我的申请」页与课堂小工具的既有交互；仅本地分支交付并完成全量门禁校验。未 push main、未部署云函数、未上传开发版或体验版、未提审发正式版、未改线上数据与权限。真机效果待本人设体验版后按更新说明逐项验收。

---

## 1.0.9.40 · 2026-12-13 · 课堂小工具实战增强与请假提速

### 新增
- 随机抽奖与随机排序的参与名单新增「已排除 N 人」计数与「全部恢复」按钮；有请假查看权限的账号可开启「排除今日请假」，把今日已通过请假的同学并入临时排除，关闭时只撤回该项、保留手动排除；无权限、接口失败或今日无人请假时不显示该开关。
- 随机抽奖新增「重抽本轮」：只退回最近一轮的中奖者并重抽，保留此前各轮记录与不放回约束；名单增删、排除或恢复后剩余候选数即时按当前名单重算。
- 随机排序新增「已完成 X/N」进度条、「只看未完成」开关与「重置勾选」按钮；两项均只作用于展示，不改队列序号与复制的完整名单。
- 请假日期选择新增「今天 / 明天 / 后天」单日快捷胶囊，点选即设为当天并即时刷新排班冲突提示；手动改动日期后仅在仍匹配时保留高亮。
- 请假事由由下拉选择改为公假 / 病假 / 事假 / 其他四枚平铺单选，选「其他」仍需填写说明。
- 未通过或已撤回的请假申请新增「修改重提」：一键回填日期、时段、事由与说明，假条照片必须重新上传，提交接口与字段不变。

### 说明
- 本版两项改动均为纯前端，未改云函数、数据库结构与权限；仅本地分支交付并完成全量门禁校验。未 push main、未部署云函数、未上传开发版或体验版、未提审发正式版、未改线上数据与权限。真机效果待本人设体验版后按更新说明逐项验收。

---

## 1.0.9.39 · 2026-12-13 · 课程总览与首页直达四处修复

### 修复
- 课程总览按当前分组视图隔离：A 组、B 组、无组账号打开课程抽屉只看到本组与全体课，切组后总览同步重算；个人选修课按可见范围门控，不再把本人选修课带入他人班级。
- 临时调课周次计算修正：同周调课不再误删该周；跨周调课不再把别的课错加到本课周次；个人选修课不再误吃班级调课。
- 课次详情「学期进度」不再被值日名单异步回包清空为「—」。
- 首页演讲直达定位周次按当前班级开学日计算，修正跨班开学日不同导致的周次偏差；值日页消费直达意图时立即锁定周次，不再被冷启动或周日自动纠周拉偏，并丢弃过期加载回包；临近倒数日提醒条不再残留上一身份的数据。

### 说明
- 本版为纯前端修复，未改云函数、数据库结构与权限；仅本地分支交付并完成全量门禁校验。未 push main、未部署云函数、未上传开发版或体验版、未提审发正式版、未改线上数据与权限。真机效果待本人设体验版后按更新说明逐项验收。

---

## 1.0.9.38 · 2026-12-09 · 三处修复与两项新功能合流

### 新增
- 考勤页顶部四种点名状态计数格可点选筛选，再点取消回全部，与「仅看异常」互斥；搜索框非空时可一键清空并立即重算。
- 考勤页新增「复制考勤汇报」，按当前日期与课次生成汇报，与首页课堂情况同源；存在未保存的点名时先提示保存。
- 班费余额卡新增消耗进度条，空余额、超支、低余额与深浅色模式均有确定显示。
- 班费明细按月折叠，默认只展开最近一月，搜索时全部展开，月份头新增「复制本月」。

### 修复
- 值日详情双向对调候选：同一人本周多节值日时，首条不可对调不再连累后续可对调场次；候选在组件侧排除本人与同场次同学后再去重。
- 跨班还原越权：非超管生活委员不可再伪造记录还原他班值日，后端按记录所属班级硬校验。
- 班级管理越权：辅导员只能查看与操作自己管辖的班级，超管不受影响。

### 说明
- 本版把今早两条本地交付线合流，版本号由 1.0.9.37 升至 1.0.9.38；按飞书拍板部署 schedule 与 class 两个云函数并上传开发版。未设体验版、未提审、未发正式版，线上数据与权限零改动。

---

## 1.0.9.37 · 2026-12-08 · 双向对调缺陷修复同步

### 修复
- 值日与课前演讲双向对调：同一场次、同一课次同一周的两人对调改为友好提示，不再报错；对方已排在目标场次时提示无法对调，不覆盖已有安排。
- 修复历史换出占位记录导致对调失败的问题：对调时复用历史记录就地生效，不删除任何排班数据。
- 手动排班与课前演讲选人：开启「只看未满」后，双向对调候选不再丢失已满课次的同学；候选自动跳过当前场次与本人。
- 值日页演讲对调：上午场次正确显示「上午」；选人跳过同场次他人与本人；连点只提交一次；底部弹层不再被导航遮挡。

### 说明
- 本版把 12-08 本地完成的双向对调修复随代码仓库同步（私有完整仓 + 公开脱敏仓），版本号由 1.0.9.36 升至 1.0.9.37。
- 本轮只同步代码仓库，未部署云函数、未上传开发版、未提审、未发正式版，未改线上数据与权限；云端修复效果待本人后续部署并在真机验收。

## 1.0.9.36 · 2026-12-07 · 版本号递增机制固化与近期改动汇总

### 新增
- 班级倒数日恢复：未到期置顶、7 天内临近高亮、过期沉底折叠为「已过期 N 条」；单击进入编辑弹层，删除需二次确认。
- 手动排班与课前演讲页底部显示缺口数，可只看未满；选人时提示「今天已有 / 本周已排 N 次」，点击已排同学弹出统一底部动作表。
- 请假审批新增「已处理」回看，可按全部 / 已通过 / 未通过筛选，带审批人与审批时间；普通成员看不到入口。
- 学习委员及单独授予演讲排班权者，在「我的 → 更多」可见演讲排班入口；后台调权后切页即刷新。

### 调整
- 版本号统一按四段式递增：末位每次 +1，满 100 向第三位进位并归零，升版改由脚本执行，避免同号旧版靠备注区分。
- 课前演讲换人候选不再显示本人与同场次已排同学，换人弹层最底行不再被底部导航遮挡。

### 修复
- 首页「下一节」预告在开课前 60 分钟临界点准时切换，不再整小时停留在「下一节」。
- 名册「未绑定 0」空态显示正确文案，不再错显「没有匹配的成员」。
- 课前演讲换人选中本人、已排同学或历史换出者时给出友好提示，不再报错。
- 值日复制缺少节次或复制失败时给出明确提示；考勤未选课次不再串显其它课次记录；小工具临时排除成员兼容两种成员标识。

### 说明
- 本版汇总 12-06～12-07 已落地但尚未升版的增量；其中班级倒数日与请假已处理回看的云端只读 / 写接口此前已更新，权限能力清单与后台动态授权接口本版未部署云端。
- 本轮固化升版规则并把版本号从 1.0.9.35 升至 1.0.9.36，未上传开发版、未提审、未发正式版、未改线上数据与权限；真机验收由本人设体验版完成，认准最新版本号。

## 1.0.9.34 · 2026-12-04 · 复制值日详情换位置与三处修复合流

### 调整
- 「复制值日详情」从点开具体成员后的值日详情弹层，移到值日页点开某节课值日后的第一个弹层（课次成员列表）；仅班委可见。
- 复制内容与权限口径不变：上课时间、任课教师、上课班级、打扫卫生名单四行文本，复制成功提示「已复制值日详情」；点开具体成员后的请假、换班、调整功能不变。

### 修复
- 复制值日详情补齐上课节次，复制失败时给出明确提示，不再无反馈。
- 考勤页未选择课次时不再串显其它课次记录，保存变更后列表不再残留已修改状态。
- 小工具临时排除个别成员时兼容两种成员标识键名，排除状态不再丢失。

### 说明
- 本次更新要点随任务结束以文字版直接发给使用者，小程序内不设更新日志页面或入口；本文件仅作仓库内文字归档。
- 本版合流值日/考勤线与小工具线两条修复分支，只上传一个开发版供真机一次验收；纯前端改动，不部署云函数、不改线上数据、不提审、不发正式版；真机效果由本人设体验版验收。

## 1.0.9.33 · 2026-12-04 · 考勤两版合一与四处缺陷修复

### 修复
- 请假以请假审批记录为准：被误标为正常的请假人不再重复计入出勤，只计请假一次。
- 单组课的点名保存与历史查询只认本组成员，切到全体筛选也不串入另一组。
- 历史考勤异常状态标签样式恢复，请假按公假 / 病假 / 事假 / 其他分列显示。
- 超管后台考勤明细补齐上课日期与请假类型中文，迟到未填分钟时只显示「迟到」。

### 说明
- 本版在 1.0.9.32 功能线上一并合入上述修复，保留点名未保存拦截、首页去考勤直达、历史快捷时段与按成员汇总。
- 本次更新 adjust 与 admin-web 两个云端服务并上传开发版，不写线上业务数据、不改权限、不提审、不发正式版。

## 1.0.9.32 · 2026-12-04 · 考勤点名防误丢与首页直达、历史按成员汇总

### 新增
- 首页课堂情况弹层增加「去考勤」按钮，一跳直达对应课次，普通成员不可见。
- 点名页增加未保存变更拦截：改状态后未保存就切课、切日期、切组或返回时提示，保存按钮实时显示未保存处数。
- 点名页增加学号尾号 / 姓名搜索与「仅看异常」筛选；搜索只影响查看，保存仍覆盖本组全员。
- 历史考勤增加「本周 / 本月 / 本学期」快捷区间与「按课次 / 按成员」双视图；按成员视图异常降序、行内可展开成员异常课次明细。
- 超管后台考勤页新增「按成员」只读汇总与异常明细，口径与小程序一致。

### 说明
- 请假仍以请假审批记录为准并标明类型，撤销后自动从按成员汇总与明细中消失。
- 本次更新 adjust 与 admin-web 两个云端只读服务并上传开发版，不写线上业务数据、不改权限、不提审、不发正式版。

## 1.0.9.31 · 2026-12-03 · 小工具「全体」名单按学号序号统一升序

### 修复
- 随机抽奖与随机排序在筛选「全体」时，参与名单改按学号序号统一升序（01、02、03…）跨组连续展示，不再先列完 A 组再列 B 组；筛选 A / B 组时各自仍按序号升序。
- 名单来源于共享数据源组件，两页同时受益；抽取、排序与复制的结果内容、临时排除置灰均不受展示顺序调整影响。

### 说明
- 本次只上传开发版供真机验收，不提审、不发正式版、不部署云函数、不改动线上业务数据。

## 1.0.9.30 · 2026-12-03 · 小工具参与名单保底四列与宽屏自适应

### 调整
- 随机抽奖与随机排序下方的「参与名单」由固定三列改为最少四列等宽网格，窄屏与标准屏稳定显示四列，超出屏宽时按分辨率自然增加至五列或六列，减少大块留白。
- 名单卡片收紧列间距与内边距、调整字号，学号尾号定宽、姓名占剩余宽度并单行省略，保证常见机型「两位尾号 + 两到三字姓名」一行内完整可读、不换行不挤压。
- 深浅色显示、临时排除置灰与点击反馈保持不变；抽取与复制的结果内容不受展示调整影响。

### 说明
- 本次只上传开发版供真机验收，不提审、不发正式版、不部署云函数、不改动线上业务数据。

## 1.0.9.29 · 2026-12-03 · 信息页小工具双入口与随机抽奖、随机排序

### 新增
- 信息页原倒数日卡改为「小工具」卡，卡内左右并排「随机抽奖」「随机排序」两个按钮，按当前所在班级进入对应工具页。
- 随机抽奖：支持班级名单（全体/A/B 组筛选 + 临时排除个别成员）、数字范围、自定义文本三种来源；无偏洗牌逐条抽取，已抽中不放回，可重置，结果可复制发群。
- 随机排序：支持完整顺序与均衡分组双模式（余数回退重摊避免落单组）；结果可逐条勾选进度，按班级本地暂存，结果可带时间戳复制发群。

### 说明
- 倒数日数据表、三条云端接口与后台倒数日模块保持原样，历史倒数日数据不受影响。
- 本次只上传开发版供真机验收，不提审、不发正式版、不部署云函数、不改动线上业务数据。

## 1.0.9.35 · 2026-12-05 · 首页下课预告、未绑定筛查、周次快选与值日复制调整

### 新增
- 首页「今日课次」按当前时刻标示下一节课：临近开课时显示距开课分钟数，上课中显示进行中及剩余分钟，已结束保持完成态；倒计时随分钟推进自动更新。
- 普通成员点击今日课次改为弹出只读课次信息（课程名、节次时间、教师、教室、分组），班委仍直达课堂情况。
- 成员与分组页对超管、辅导员新增「未绑定」成员筛选芯片，与顶部已绑定统计联动，可一键切换查看尚未绑定微信的成员。
- 课程表课程编辑与临时调课的多周次选择处，新增全选、单周、双周、清空四个快捷选择，按本班总周数生效，点选后仍可逐周微调。

### 调整
- 值日课次成员首弹层中的「复制值日详情」按钮移到成员列表下方，进入具体成员详情后不再重复显示。
- 复制文本中的上课节次由「第X节」改为教务大节格式（第1-2节至第9-10节），保洁值日仍显示「18点前」。

### 说明
- 本次只上传开发版供真机验收，不提审、不发正式版、不部署云函数、不改动线上业务数据。

## 1.0.9.28 · 2026-12-03 · 考勤迟到分钟选填与历史明细收敛

### 调整
- 点名时迟到分钟改为选填：不填写也可标记迟到并记录，填写时仍限制为 1～120 分钟的整数；已选档位可再次点击取消。
- 历史考勤点开某节课后的成员明细只显示请假、迟到、旷课三类异常，正常出勤者不再逐行罗列；汇总卡仍保留全部出勤人数。

### 说明
- 请假仍以请假审批记录为准并标明类型，撤销后自动从历史明细中消失。
- 本次更新 adjust 云端服务并上传开发版，不提审、不发正式版、不改线上业务数据。

## 1.0.9.27 · 2026-12-03 · 考勤页分组去重与人数居中、历史考勤、后台考勤模块

### 新增
- 新增「历史考勤」只读页：按日期区间、课次与分组筛查，展示各场次出勤/请假/迟到/旷课汇总，并可展开查看成员级异常明细（迟到分钟、旷课、请假类型）。
- 超管后台新增「考勤」管理模块与只读页面，只注册权限键，不改动任何既有职位模板。

### 调整
- 考勤页删除下方重复的分组切换，上方「选择课次」区域的分组切换成为唯一入口；「应点 N 人」随所选分组的实际成员人数动态更新并居中显示。
- 点名弹层「标记状态」标题与状态按钮增加内边距，底部「取消/标记」按钮增加底部留白并适配手势条安全区。

### 说明
- 历史考勤查询为只读，不修改任何考勤数据；请假以请假审批表为权威，撤销后自动从历史中消失。
- 本次更新 adjust、admin-web 两个云端服务并上传开发版，不提审、不发正式版；线上业务数据零改动。

## 1.0.9.26 · 2026-12-03 · 修复考勤页课次列表为空

### 修复
- 修复 1.0.9.25 上线后考勤页课次列表完全不显示、「选择课次」处只显示一个「周」字的问题。
- 根因是上一版改造课次筛选时，星期文案仍引用了已移除的变量，导致页面脚本在渲染课次前中断。现改为直接根据所选日期计算星期，课次列表恢复正常显示。

### 说明
- 本次为纯前端修复，云函数与数据库无变更；不提审、不发正式版。

## 1.0.9.25 · 2026-12-03 · 修复考勤课次列出了不属于当天的课

### 修复
- 修复考勤页把不属于所选日期的课次列为可点名课次的问题。例如 12 月 3 日（周四）曾列出只在奇数周或第 13 周才上的习近平课，以及仅前 4 周开设的全班语文课。
- 课次改按课程表真源判定：同时依据学期周次、单双周规则、临时调课与法定放假，只显示所选日期当天实际生效的课次；分组标注也随周次正确显示（如第 5 周起上午第二节语文为 B 组课）。
- 切换上课日期跨周时自动重新获取该周课次；冷启动登录信息晚到时也会补拉一次，避免首次进入课次为空。

### 说明
- 本次为纯前端修复，云函数与数据库无变更；不提审、不发正式版。

## 1.0.9.24 · 2026-12-03 · 课堂考勤只显示当天课次与分组筛选默认本组

### 调整
- 考勤页课次列表只显示所选日期对应星期几的课次；切换上课日期后课次列表与对应考勤记录同步刷新。
- 课次区新增全体 / A 组 / B 组筛选，与下方成员筛选一样默认取当前账号所在分组；无 A/B 分组的账号默认全体。
- 选择分组课时成员筛选锁定该课次适用组；选择全班课时成员筛选回到当前账号分组。
- 底部状态颜色说明增加标题并上移，不再被「保存考勤」操作条遮挡。

### 说明
- 本次为纯前端调整，云函数与数据库无变更；不提审、不发正式版。

## 1.0.9.23 · 2026-12-03 · 课堂考勤点名与首页课堂情况联动

### 新增
- 「成员与分组」页原「导入名单」入口换成「考勤」；批量导入名单能力仍保留在班级管理页，未删除。
- 新增独立考勤页：可按全体 / A 组 / B 组筛选成员、选择课次；成员以自适应矩形小卡展示学号后两位与姓名，点开底部面板标记正常 / 迟到（可选迟到几分钟）/ 旷课。
- 考勤记录按班级 + 课次 + 实际上课日 + 成员保存，重复点名只覆盖同一行；请假由请假数据现算带出并标明类型，不写入考勤表、撤销后自动消失。
- 有进行考勤的课次，首页点今日课次进入的课程详情「课堂情况」在请假 / 公假两段之后追加迟到 / 旷课两段；四段均空段省略，迟到与旷课都为空时显示「无迟到旷课情况」。

### 说明
- 新增 `attendance` 单表（仅建表、不写历史数据），`adjust` 云函数新增 `attendanceList` / `attendanceSave` 两个入口，均需部署生效；不提审、不发正式版。
- 点名权限：超管 / 班委 / 辅导员 / 班长可点名，普通成员只读；考勤为班委现场点名记录，非学校官方考勤。

## 1.0.9.22 · 2026-12-03 · 跨周快选与班费记录编辑

### 新增
- 周次切换条在非本周查看时显示「回本周」胶囊，点击一次回到本周并同步刷新对应周数据；值日、手动排班、课前演讲三个页面统一生效。
- 点击周次日期卡可展开周次网格，直接选择本学期总周数范围内的任意一周。
- 班费与团费消费明细新增搜索，可按备注或经手人筛选记录。
- 消费明细按「YYYY年M月」分组展示，每组显示该月小计金额与笔数。
- 有班费管理权限的成员可编辑已有消费记录的金额与备注；原凭证图片保留、不重发消费通知、登记人与登记时间不改写，凭证图增删仍走记录卡片的「追加图片」。

### 说明
- 本次需更新班费云端服务（新增 `updateRecord` 编辑入口），数据库结构与线上数据均无变更；不提审、不发正式版。

## 1.0.9.21 · 2026-12-02 · 请假弹层三档磁吸停靠

### 调整
- 首页「本班请假」弹层的默认高度改为按内容自适应，打开时刚好显示全部请假人员；关闭后再次打开回到该默认位置。
- 顶部小横条改为 30% / 50% / 70% 三档停靠：拖动接近档位时产生磁吸，松手必定吸附到最近档位，不再停留在任意高度。
- 落档时保留轻微上下回弹；首次切换类型筛选即锁定当前高度，后续切换不再改变面板高度，超出内容在弹层内滚动。
- 弹层高度不再保存到本机，也不再跨次打开沿用。
- 本次为纯前端调整，云函数与数据库无变更。

## 1.0.9.20 · 2026-12-02 · 请假弹层支持拖动小横条固定高度与触底回弹

### 新增
- 首页「本班请假」弹层顶部小横条支持上下拖动：向下拖变矮、向上拖变高，松手后固定在该高度；高度保存在本机，下次打开沿用。
- 高度固定后，切换类型筛选（全部 / 公假 / 病假 / 事假 / 其他）不再改变弹层高度，超出部分在弹层内滚动查看。

### 调整
- 弹层高度变化（含拖动松手落位与筛选补间）改为带轻微触底回弹的过渡曲线，落位更自然。

### 说明
- 纯前端调整，云函数与数据库无变更。未拖动时仍保持上一版的按内容自适应高度。
---

## 1.0.9.19 · 2026-12-02 · 本班请假筛选切换时弹层高度平滑过渡

### 修复
- 修复首页「本班请假」弹层切换类型筛选（全部 / 公假 / 病假 / 事假 / 其他）时，面板高度直接变低／变高到位、没有过渡动画的问题。现在高度会平滑补间到新的内容高度。

### 说明
- 根因：bottom-sheet 的高度过渡机制（`resizeAnim` + `resizeScroll`）本已存在且 roster 请假弹层在用，但首页这处弹层未开启 `resizeAnim`、未带 id、筛选回调里也未调用 `resizeScroll()`，内容行数一变面板 `height:auto` 即瞬变。本版按 roster 同款接法补齐三处。
- 本版为纯前端改动，云函数与数据库无变更；上传后即生效。

### 验证
- 新增「首页请假筛选高度过渡」门禁（8 判据 + 5 组变异自证）；同步更新 resize 主门禁（接入点从「其它页面零处」改为「只有 home 一处合规」）与 no-morph 门禁（贴底抽屉 tag 判据随现行写法更新，禁止项未删）。
- 全量门禁 **226 过 / 0 红**；语法、真编译、源码字节、发版文档、决策口径校验全过。

## 1.0.9.18 · 2026-12-02 · 修复值日弹层返回箭头 + 门禁存量红清零

### 修复
- 修复「请假」页驳回弹层打开时，左上角返回箭头透过弹层显示的问题；弹层打开期间返回键自动隐藏，关闭后恢复。

### 说明
- 本版为纯前端改动，云函数与数据库无变更；上传后即生效。
- 另完成 11 项离线门禁存量红的逐项定性与判据校正：其中 1 项为上述真实缺陷，其余 10 项为功能迭代后判据未同步（发布通知页下线、主题令牌化、选修课配色口径调整、换周动画回调、时段多档改造等），对线上功能无影响。

### 验证
- 全量门禁由 214 过 / 11 红提升至 **225 过 / 0 红**（历史首次零红）；11 项门禁的变异自证全部保留或增强；语法、真编译、源码字节、发版文档、决策口径校验全过。

## 1.0.9.17 · 2026-12-02 · 审批结果通知仅当事人可见

### 修复
- 请假审批结果通知（已通过 / 未通过）现在只有申请人本人能看到；超管与审批人不再收到发给别人的审批结果通知。
- 审批结果的查看与删除同样收窄到当事人，避免绕过通知列表直接操作。

### 说明
- 其它通知（班级全体、普通指定成员、班委通知）的可见性与超管管理方式不变。
- 本版为云端可见性修复，无需重新进入小程序；`media` 云函数部署后线上生效。

### 验证
- 新增 `check-leave-result-notice-privacy.js`（4/4 变异全抓，含生产库 #110 症状回放）；全量门禁 214 过 / 11 存量红、零新增红。

## 1.0.9.16 · 2026-12-02 · 本班请假类型标签与筛选

### 新增
- 首页「本班请假」弹层每行姓名右侧显示请假类型：公假、病假、事假、其他；辅导员点班级请假进入的同一弹层同样生效。
- 弹层顶部新增类型筛选：全部 / 公假 / 病假 / 事假 / 其他，保留原 A/B 组分组与假条入口。

### 说明
- 类型数据来自请假接口已有的事由字段，历史无事由的记录归入「其他」，不会在筛选中漏项。
- 筛选只改变名单展示，不影响首页请假人数与课堂情况统计口径。
- 经核查，单独授予请假审批权后待办卡会正常显示（需重新进入小程序刷新身份，且存在成员自申请且仍待审批的请假）；本次保持「0 待办隐藏」设计不变。

### 验证
- 新增 `check-leave-type-filter.js`（9/9 变异全抓）与 `check-leave-approval-action-card.js`（7/7 变异全抓，含源码门控行症状回放）；纯前端改动，云函数与数据库无需更新。
---

## 1.0.9.15 · 2026-12-02 · 值日详情复制权限扩至全体班委

### 调整
- 「复制值日详情」按钮由生活委员 / 超管可见，调整为全体班委（超管及学生班委，含班长、副班长、生活委员、学习委员）可见；普通成员与教职工辅导员不显示。
- 权限判定采用登录接口下发的班委能力位，与请假登记等班委能力同口径，避免只覆盖生活委员造成入口遗漏。

### 验证
- 专项门禁 `check-duty-copy-detail.js` 新增「退回生活委员口径」「误用含辅导员的身份判定」两组变异自证，12/12 全通过；纯前端改动，无需重新部署云函数。
---

## 1.0.9.14 · 2026-12-02 · 值日详情一键复制

### 新增
- 值日详情弹层底部新增「复制值日详情」按钮，仅生活委员 / 超管（排班权）可见；普通成员看不到。
- 点击复制四行纯文本：上课时间（M.D + 节次）、任课教师、上课班级全称、打扫卫生名单（本人 + 同节次同伴、去重），可直接发给任课教师。

### 改动
- `duty.detail` 首批并行查询新增班级全称下发（顶层 `className`），前端文案填入真实班名而非兜底。
- `duty-sheet` footer 观察器纳入 `canCopy`，普通值日（非本人、非超管）也能撑起复制按钮；复制按钮独占一行，不与「取消值日 / 换人 / 双向对调 / 添加值日」挤在一起。

### 验证
- 新门禁 `check-duty-copy-detail.js` 9/9 变异全抓；全量门禁 211 过 / 11 红（零新增红）；node --check、wcsc 真编译、src-bytes、decisions 13/13 全过。
- 数据库无结构变更；云函数 `duty` 需部署后方能下发班级名。

---

## 1.0.9.13 · 2026-12-02 · 历史请假可编辑 + 值日页按钮整合 + 三项体验修复

### 新增
- 成员页「请假登记 → 历史」中，有请假管理权限者可点选未撤销记录，修改请假日期、时段与事由（公假 / 病假 / 事假 / 其他）；已通过记录的日期变更后，值日标记同步重算。
- 「我的申请」支持左滑删除本人申请，已通过的申请不可删除以保留值日记录依据。

### 调整
- 值日页「只看我的」按钮并入顶部操作行，不再单独占一行。
- 移除值日与课前演讲视图中重复的「撤回发布」入口，统一在「我的 → 更多 → 值日排班 / 演讲排班」中操作。

### 修复
- 请假待审批通知仅发送给有审批权限者，申请人不再收到自己发起的待审批通知。
- 首页「明天你值日」卡片在深色模式下文字看不清，改为随主题自动切换。

---

## 1.0.9.12 · 2026-12-01 · 通知页三处修复 + 请假预览与排班冲突预警

### 新增
- 请假上传假条后就地显示缩略图，可点击查看大图核对、可重新上传覆盖。
- 选择请假日期时，对本人已发布的值日与课前演讲给出冲突软提示，不自动改写排班与轮转。
- 请假驳回改为站内弹层，提供常用理由芯片与可选短句，理由写入驳回通知正文。

### 修复
- 通知页一键已读不再把需要确认的通知一并已读，确认按钮不被批量消掉。
- 通知页删除通知后，筛选栏未读数与角标立即重算。
- 通知页切到空分类再切回时，卡片堆叠状态正确重置并恢复正常。

---

## 1.0.9.11 · 2026-11-30 · 通知堆叠改滑动窗口（后续卡片持续入堆）

### 调整
- 通知卡片堆叠改为滑动窗口：后续卡片随下滑继续入堆，视觉上始终最多显示 3 张；堆叠随滚动自然推进，不靠刷新触发。

---

## 1.0.9.10 · 2026-11-30 · 通知堆叠锁定（下滑不再反复重堆）

### 修复
- 通知卡片堆叠在凑满 3 张后锁定成员：最新一张贴顶、更早的依次向下错开；继续下滑不再反复拆开重堆。
- 切分类、一键已读、删除通知、切班刷新等显式操作后，堆叠按新列表重新计算，不受锁定影响。

---

## 1.0.9.9 · 2026-11-30 · 通知堆叠与已审批标签、日程提醒隐私、助教室文案

### 修复
- 通知页卡片堆叠改为多层可见：最新卡贴顶、旧卡依次向下错开露出顶边，层级清晰；钉住的卡显示在最上层不再被盖住。
- 请假「某某已审批」标签去除右上角重复项，只在卡片底部显示一处，样式统一为绿色胶囊。
- 日程提醒严格仅当事人可见：管理者按班查看时不再看到发给本班同学的日程提醒。

### 调整
- 用户可见文案统一：所有「保洁」改为「助教室」（值日页、网页后台、日程提醒正文、课程导入提示等）。

---

## 1.0.9.8 · 2026-11-30 · 请假审批与通知、日程提醒、调课修复

### 调整
- 请假通知的「已收到」回执改为「某某已审批」，仅班长、副班长、生活委员等有审批权限的成员可见；普通成员不显示该标签。
- 06:00 日程提醒改为只列已发布且当前有效的值日 / 课前演讲事项，文案带星期（如「3天后（2026-12-03）星期四」）；排班变更后旧提醒自动失效。
- 通知页左滑删除后下方卡片改为平滑上移补位；列表底部卡片改为堆叠淡入，不再突然固定。

### 新增
- 首页新增「待你处理」班委行动卡（待审批请假 / 待确认换班），仅班委及有权限者可见，点开直达对应处理页。
- 值日、课前演讲提前 3 天向当事人自动发站内提醒，严格隔离，仅通知本人。

### 修复
- 请假审批通过后卡片延迟消失、可重复点击：点通过即锁定并即时移出待审列表，后端加条件更新，连点只生效一次、只发一条通知。
- 审批人误以为收到本人请假申请的问题；「我的请假」仍只列本人真实申请。
- 临时调课「调到哪一周」下拉空白：目标周次随本周刷新，显示「本周（第 N 周）」及第 1~N 周。
- 系统通知发布人显示与指定成员通知的接收范围、已读回执口径保持一致。

---

## 1.0.8.99 · 2026-11-28 · 作业功能下线，后台按钮样式统一

### 移除
- 小程序移除作业列表页、作业详情页、首页「作业提交播报」横幅与作业快捷入口，首页顶部恢复无横幅。
- 网页后台移除「作业」页签及其发布、批改、删除入口。
- 下线 homework 云函数、作业上传限制公共模块与每日作业附件回收任务；历史作业数据与云存储附件保留，不做清理。

### 调整
- 后台表格行内操作统一使用既有文字按钮样式，危险操作统一使用红色文字按钮，与其余页签保持一致。

## 1.0.8.98 · 2026-11-28 · 后台补齐小程序内容编辑入口

### 新增
- 后台「通知」页可发布班级通知、删除通知、清空本人回收站；回执仍只显示人数。
- 后台新增「作业」页，可查看作业与提交名单、发布作业、逐人批改、删除作业。
- 后台「课前演讲」页可生成本周名单、换人、删除单条、清空、设置 A/B 游标。
- 后台「值日记录」页可生成、发布、撤回发布、清空指定周次。
- 后台「课程表」页可发布个人课表到全班、临时调课、撤销调课、登记节假日。
- 后台「账号班级」页可重置入班口令；「成员」页可写备注、超管可解除微信绑定。
- 新增服务端票据桥接：后台编辑一律调用小程序云函数原有 action，写库逻辑只有一份。

### 调整
- 清空、覆盖、解绑、口令重置等高影响操作仅超管可见，且必须二次确认。
- 生活委员、学习委员等角色的后台按钮按小程序端真实能力收敛，避免出现可点却报 403 的入口。

## 1.0.8.97 · 2026-11-28 · 修复后台演讲页首次加载报「缺少周次」

### 修复
- 后台「课前演讲」页首次进入不再报「加载失败 · 缺少周次」；未指定周次时按班级学期自动显示当前教学周名单。
- 周次输入框与标题显示真实周次，发布/撤回按钮不再被「请先填写周次」误拦。

## 1.0.8.96 · 2026-11-28 · 后台新增课前演讲页与班级通知页

**主题：网页管理后台新增「课前演讲」与「通知」两个页签，教师可在后台查看演讲名单、发布/撤回排班、查看通知回执。**

### 新增
- **课前演讲页**：按班级和周次查看本周演讲名单（日期、时段、组别、演讲人、来源）、发布状态与 A/B 双游标；发布本周排班、撤回（游标回滚到本周生成前），后台操作与小程序端同一套逻辑。
- **班级通知页**：按班级查看已发通知、发布人、范围与回执统计；回执只显示人数，不列具体成员。

### 调整
- **权限**：新增独立的「课前演讲」权限位（默认学习委员、生活委员可见）与「通知」权限位（默认辅导员可见），超管始终可见；按账号实时生效。

## 1.0.8.95 · 2026-11-28 · 启动预热五 Tab 首屏数据，切页秒显

**主题：登录后后台预热五个页面的首屏数据，切到课程表、信息、值日、我的时不再等待加载。**

### 调整
- **五 Tab 预加载**：登录完成后在首帧渲染后错峰预热首页、课程表、信息、值日、我的五个页面首屏读接口（共 13 路），结果写入请求缓存。切到任一页面时命中缓存直接渲染，不再「点开才转圈」。
- **预热口径**：按当前身份与班级预热，payload 与页面首次打开时逐字对齐，确保缓存命中；全部请求静默执行、失败不影响启动，不阻塞登录与首屏。

### 验证
- 新增 `check-startup-prefetch-tabs.js`：先判红 10 项，修复后 24/0 全绿，含 4 组变异自证；真跑 `_prefetchTabs` 并记录预热调用，核对五页首屏接口覆盖与 req-cache key 一致性。
- 启动竞态、口径覆盖、源码字节门禁均通过；全量门禁 192 过 / 16 存量红（零新增）。纯前端改动，云函数无需重部署。切页秒显的最终体感仍需用户体验版真机验收。

---

## 1.0.8.94 · 2026-11-28 · 调整课程弹层三档吸附 + 菜单避底栏 + 加号居中

**主题：修正真机反馈的三处细节，并复核调课、同步排班与通知链路。**

### 调整
- **调整课程弹层**：长按课程后的四项弹层高度由 620rpx 提到 900rpx，四项内容完整可见；支持上下拖动，松手按可见 30% / 50% / 顶部三档弹性吸附。
- **弧形菜单**：左下角菜单按真实 tabBar 占位整体上移，「临时调课」不再与底部导航重合；拖拽命中随按钮一起移动，等间距保持不变。
- **右下角加号**：改成两条品牌色几何线，不再依赖全角字形重心，圆心严格居中。

### 验证
- 新增 `check-timetable-polish-1093.js`（先判红 16 项，修复后 19/0，含 3 组变异自证），更新 `check-dark-ui-fixes.js` 的加号口径。
- 调课交互、5 秒重排、一次性动作通知、班费分层通知、请假审批通知、信息页通知入口与角标均通过真函数回放门禁；云端 `course.shiftSet` / `schedule.resyncAfterShift` / `fee.addExpense` 冒烟仍为 40001（鉴权拦截），路由未丢失。
- 全量门禁 191 过 / 16 存量红（零新增）；纯前端改动，云函数无需重部署。真机视觉与手势仍需用户体验版验收。

---

## 1.0.8.93 · 2026-11-28 · 调课交互改版 + 同步排班 + 通知体系补全

**主题：长按课程一步进入四项玻璃弹层；调课后可同步更新值日/演讲；信息页恢复通知并补全调课、班费、请假通知。**

### 新增
- **调课后同步排班**：调课成功后底部出现 5 秒提醒条，可点击同步更新值日与课前演讲；未点击时可在信息页通知中继续处理。重排按当前轮转游标覆盖源周与目标周，目标周仅在其前一周已有排班时继续轮转；动作通知需后端二次鉴权且只能消费一次。
- **系统事件通知**：调课、班费新增消费、请假审批结果均写入通知。普通成员收到班级提醒；值日、演讲、班费管理人按能力位收到可处理的动作或明细提醒；请假审批结果只通知申请人。
- **临时调课分组筛选**：选择课次支持「全部 / A 组 / B 组」，默认全部；全班课在三种筛选下都显示。

### 调整
- **课表长按交互**：长按课程格子不再展开三项弧形菜单，直接打开「仅本周调 / 多个周次 / 本周不上 / 编辑课程」四项玻璃弹层；左下角 FAB 弧形菜单保持不变。
- **单周次调课**：只保留五大节 1—5 的落位选择，不再填写开始节次、结束节次与调课原因。
- **信息页入口**：恢复「通知」入口与未读角标，按当前查看班级深链。

### 验证
- 新增 `check-shift-ui-v2.js`、`check-shift-resync.js`、`check-system-notice.js`，均先判红再修绿并带变异自证；更新 `check-radial-menu.js`、`check-classinfo-switch.js`、`check-decisions.js` 相关旧口径。
- 全量门禁 190 过 / 16 存量红（红清单与基线逐项一致、零新增）；node 语法检查、官方 wxss 真编译、源码字节、发版文档门禁全过。
- 需重新部署 `course` / `schedule` / `fee` 云函数；前端改动随本版上传。

---

## 1.0.8.92 · 2026-11-28 · 班费余额口径 + 后台可调课授权 + 启动切页连接失败优化

**主题：班级信息页班费改显「剩余班费」；后台可单独授予成员「临时调课」权、改完即时生效无需重新发版；优化冷启动切页偶发的「连接失败」。**

### 新增
- **后台单独授予「临时调课」权**：后台「成员管理 → 编辑成员」的单独授权区新增「临时调课」开关，勾选后该成员在小程序课表页即出现「临时调课」入口。授权由登录时下发，后台改完即时生效，无需重新发版。学习委员/生活委员/超管本就自带该权限，无需勾选。

### 调整
- **班费显示口径**：班级信息页「当前班费 ¥（收缴总额）」改为「剩余班费 ¥（余额）」，余额 = 收缴总额 − 已消费，与实际可用金额一致。

### 修复
- **首页没加载好就切页偶发「连接失败」**：冷启动时登录尚未完成，首页就向未热的云函数容器发首屏请求；登录完成后仅在「身份指纹变化」时才重拉，老用户缓存身份指纹不变，导致失败的那次没有兜底重拉、卡在「数据没加载出来」。现在登录未就绪时先不发首屏请求，登录完成后无条件补拉一次；同时读请求增加 in-flight 去重，登录 / 首页 / 预热 / 切页对同一接口的并发请求合并为一次，避免超时后各自重试叠加。

### 验证
- 新增 `check-shift-perm.js`（授权链路 + 守卫 + 下发 + 后台写列 + 变异自证）、`check-startup-race.js`（真实 `onShow` 函数体时序 harness + request 去重 + 3 变异自证），均先判红再修绿；扩展 `check-fee-perms`、`check-member-grant-and-demo`、`check-classinfo-fee`、`check-classinfo-switch`、`check-decisions` 相应判据。
- 全量门禁 187 过 / 16 存量红（零新增）；`check-wxml`、`check-scroll-lock`、`check-timetable-local`、官方 `wcsc` 真编译全过；DECISIONS 已补当日口径。
- 需重新部署 `auth` / `course` / `admin-web` 云函数（授权下发与守卫变更），生产库 `member` 表新增 `shift_perm` 列（已迁移）；前端改动随本版上传。

---

## 1.0.8.91 · 2026-11-28 · 演讲名单按轮转出场序 + 课程长按改为拖拽松手选中

**主题：同场演讲人按「轮转出场顺序」显示；课程长按菜单与左下角按钮一致，按住滑到选项松手即选中**

### 修复
- **演讲名单顺序颠倒**：同一场里出现「示例成员02 2 / 示例成员56 56」，但轮转实际是排到 56 后回绕到 2，正确顺序应是 56 在前。根因：演讲列表与草稿预览两处 SQL 都按 `student_no` 升序排，把回绕后的 2 排到了 56 前面；AUTO 行按生成顺序逐条落库，`speech.id` 递增才是出场序。两处统一改为按 `sp.id` 排序。
- **课程长按还要再点一下按钮**：长按课表格子弹出「本周调整 / 指定日期 / 取消」后，必须再点一次按钮才生效，而左下角悬浮按钮是「按住滑到选项、松手即选中」。根因：课程菜单组件没有 `id`，页面也没有 touch 转发，组件的拖拽命中逻辑收不到事件，只剩按钮点击一条路径。现在课程格子与左下角按钮同构：按住展开、拖动高亮、松手选中、拖到空白处松手收回；拖动时不再带着课程表滚动。

### 验证
- 新增 `check-speech-rotate-order.js`（症状回放：学号排复现 2→56、id 排得 56→2；两处 SQL 接线；4 变异自证）；扩展 `check-radial-menu.js` 的 `cellTouchForward` 判据（组件 id + 两类格子的 touch 转发 + 页面 handler + 禁滚动 + 3 变异自证），均先判红再修绿。
- 全量门禁 185 过 / 16 存量红（零新增）；`check-wxml`、`check-scroll-lock`、`check-timetable-local`、官方 `wcsc` 真编译全过；DECISIONS 已补当日口径。
- `schedule` 云函数需重新部署（两处 SQL 排序变更生效）；前端改动随本版上传。

---

## 1.0.8.90 · 2026-11-28 · 跨周调课补课进入值日生成链路

**主题：跨周调入的补课同样参与值日一键生成、AI 值日上下文与每周自动草稿**

### 修复
- **跨周调课后值日漏排补课**：把第 8 周某节课调到第 13 周后，课前演讲已能排到这节补课（1.0.8.89），但值日的一键生成、AI 值日上下文与每周自动生成草稿仍只按「源周调出」解析场次，漏掉「目标周调入」的补课，导致这节课没有值日安排。根因同源：`resolveSlot` 只处理调出，`incomingOf` 在值日生成链路三处入口全部缺失（此前只有值日读取端 `duty/index.js` 有）。现在抽出共享纯函数统一追加跨周调入的补课并归一为「每周生效」，三处入口全部改为调用它。

### 验证
- 新增门禁 `check-duty-crossweek-shift.js`：真跑共享纯函数（落位 / incoming 标记 / weeks 归一 / 放假跳过 / 脏数据跳过 / 无工具降级）+ 三处接线同源 + 17 份 common 副本无漂移 + 4 变异自证，21 项全绿。
- 全量门禁 184 过 / 16 存量红（红清单与基线逐项一致，零新增红）；`node --check` 四个改动 JS 全过。
- `schedule` 与 `cron-weekly` 云函数需重新部署（值日生成口径变更生效）；`sync-common` 同步的其余 15 份副本虽带新增导出但无调用方，无需重部署。

---

## 1.0.8.89 · 2026-11-28 · 跨周调课补课进入演讲排班 + 课表长按菜单按钮修复

**主题：调课后的补课能被课前演讲排到；课表长按菜单的三个圆形按钮恢复可点击、遮罩不再露出矩形边缘**

### 修复
- **跨周调课后课前演讲漏排补课**：把第 8 周某节课调到第 13 周第 1 节后，课表能看到「自第 8 周调入」，课前演讲按序号轮转时第一节却没安排人。根因：演讲场次骨架三处（一键生成 / 智能排班预览 / 设置页与排班板）只用 `resolveSlot` 解析「源周调出」，漏了 `incomingOf` 追加「目标周调入」的补课；且补课课次的 `weeks` 只写了源周，即便追加也会被隔周课过滤再次挡掉。现在统一追加跨周调入的补课、并归一为「每周生效」，三处共用同一份落位逻辑。
- **课表长按菜单按钮点击无响应**：长按课表格子弹出「本周调整 / 指定日期 / 取消」后，点击圆形按钮没有反应。根因：菜单根节点为防误触设了 `pointer-events:none`，该属性会继承，导致按钮也变成不可点击；此前左下角悬浮按钮的菜单靠「拖动松手」选中掩盖了这一点，格子长按菜单只有点击一条路径，于是完全失效。现在显式恢复按钮的可点击属性。
- **长按菜单消失时遮罩露出明显矩形**：点击按钮或空白处后遮罩淡出过程中出现生硬灰色矩形边缘。根因：遮罩带按压缩放效果，按住时整块遮罩缩放露边；且遮罩为纯色。现在去掉按压缩放、改为柔和径向遮罩（中心更透、边缘聚拢），与弹层遮罩同一套配色，深浅色自动适配。

### 验证
- 新增两项门禁：跨周调课演讲场次（症状回放 + 三处同源接线 + 变异自证）、弧形菜单按钮可点/遮罩柔化（3 项判据 + 变异自证）；`check-speech-board-week-filter` 判据改为绑定共享落位函数、不再绑实现细节。
- 全量门禁 182 过 / 17 存量红（与 pristine HEAD 基线比对，零新增红）；`wcsc` 真编译、`check-src-bytes`、`check-wxml`、`check-glass` 全过。
- `schedule` 云函数需重新部署（演讲场次口径变更生效）；前端改动随本版上传。

---

## 1.0.8.88 · 2026-11-27 · 历史包袱清理 + 发版收尾体检假绿修复

**主题：按跨领域分析结论清理死代码，修掉长期制造假绿的收尾体检脚本（零功能变动）**

### 移除
- `course` 云函数 `diag` 自诊断端点 + 错位孤立注释：10-05 排查 `-504005` 超时临时加的性能打点，注释原文「定位后请删」。真因（VPC 内云存储下载慢）早已改为前端直传云存储，全仓零调用；端点还带鉴权 + 云存储探测，属纯攻击面。
- `config.js` 的 `SUBSCRIBE_PAGE` 死常量：全仓零读取方，页面跳转由各处硬编码承担。
- `duty` 页 `onSpAiOpen` 兼容别名：v4 起统一走 `onSpGenOpen`，小程序随包热更新，不存在「外部旧调用」。

### 修复
- `DARK_MODE_ENABLED` 注释：值在 11-03 已改为 `true`，注释仍写「当前 false/关闭」，按当前开启态重写（此前读注释会误判深色仍关闭）。
- `check_closeout.sh` 重写（此前被文档两次点名「未修」）：REL 从 `APP_VERSION` 动态读取，彻底消除「bump 时忘改 REL/MIN 两行」导致的 D1 恒假红；废弃停更 33 版的 MIN 内部迭代号；D1/D2/D3/D7 按当前更新说明格式重设（此前 D2/D3/D7 因 REL 停在 1.0.8.0 一直在验旧版文件 = 假绿）；D4 从「失败=0」（在 16 存量红下恒假红）改为「零新增红」基线比对。修复后体检从 14 过/2 红变为 13 过/0 红真绿。

### 验证
- D1 首行版本号判据真实变异自证：改坏→红、还原→绿；D4「零新增红」comm 判据验证可识别新增项。
- 全量门禁 182 过 / 16 存量红（清单一致、零新增）；`wcsc` 真编译、`check-src-bytes`、`check-release-docs` 全过。
- 云函数 `course` 需重部署（diag 端点删除生效）；纯后端端点删除 + 前端死代码清理，无用户可感知功能变化。

---

## 1.0.8.54 · 2026-11-17 · 智能排班真正认「点名到号」

**主题：说「周三上午 b组12号14号」就排 12/14，不再自顾自往下轮转**

### 修复
- 智能排班输入「从周三上午开始，b组12号14号，周三下午a组17号19号」，预览却给出 52/54、7/9 —— 号数被完全忽略。根因：v2 的 AI 只解析「起点/某课人数」，`start_seq` 仅用于组别校验、从未进入选人逻辑，号数根本没有字段可落。
- 「从第N号开始」同样是摆设：解析了但游标没动。现在会把握手场的游标搬到 N-1，下一个取到的就是 N 号。

### 新增
- AI 指令新增 `pins`（点名到号）：`{"weekday":3,"slot":"AM","seqs":[12,14]}`，每场一条，`seqs` 是**序号（学号后两位）**。
- 排班内核 `assign(…, {pins})`：命中场次直接用指定的人（`source='PIN'`），并把该组游标**落在钉住的最大号**上 —— 其后场次从 16/18（B）、21/23（A）续排；钉住的人不再参与自动轮转，同一周不重复。
- 预览行对指定场次打「指定」标签，姓名后统一显示「（12 号）」。
- 红字校验（说明原因，不静默忽略）：号不在名册 / 组别与课不符（单号=A、双号=B）/ 一场超过 2 人 / 当天没这节课 / 在「从周X开始」之前。

---

## 1.0.8.53 · 2026-11-17 · 修复请假「撤销」点了没用

**主题：撤销按钮改回「点一下就生效」，并拆掉「组件属性叫 id」这个静默失效的雷区**

### 修复
- 请假登记弹层「今日」名单里的「撤销」点了没反应（长按走满也不执行，且无任何报错）。根因是 1.0.9.0 把它改成 `<hold-confirm bare id="{{item.leaveId}}">`：`id` 是 WXML **保留属性**（官方《组件属性》：id / class / style / slot 虽然可以设为组件属性，但无法在 WXML 中对它们赋值），父级赋值永远进不到 `properties` ⇒ 组件里 id 恒为空串 ⇒ confirm 回传 `{ id: '' }` ⇒ 页面 `Number('') = 0` → 静默 return。
- 撤销入口改回**点一下** → `util.confirmStrict` 二次确认 → `leaveCancel`（二次确认保留：撤销会恢复区间内标记「已请假」的值日，属危险操作）；业务 id 改走 `data-id`（页面自身 dataset），不再经组件属性；补 `press-shrink` 按压反馈。
- `hold-confirm` 组件的业务主键属性 `id` 改名 `pk`（组件属性永远不要取名 id，否则父级赋值静默失效、零日志）；bare 模式补 `overflow: visible` —— 原来 `.hc-btn` 的 `overflow: hidden` 把下方 `::after` 进度条整条裁掉，按住期间零反馈，同属「以为按钮坏了」的原因之一。
- 删除 `onLeaveCancelHold` 与 roster 页对 `hold-confirm` 的注册，全站只保留一条撤销链路。

### 门禁
- 新增 `scripts/check-leave-cancel-tap.js`：A/B 两组 tap 入口 / data-id / 按压反馈 / 无长按残留 / 二次确认 / 全站单链路 / 组件禁 id 属性，共 8 条判据 + 5 组变异自证全抓。
- 全量 144 过 / 17 红（新增 1 项通过），红项与基线逐项一致，零新增回归。

---

## 1.0.8.52 · 2026-11-17 · 课前演讲排班权下放给学习委员

**主题：课前演讲排班从「超管 / 生活委员」扩到「学习委员」与后台单独授予；后台成员编辑新增「可排课前演讲」开关；值日排班权不动**

### 新增
- 后台「成员」编辑弹层新增「单独授予权限（课前演讲）→ 可排课前演讲」勾选项：可给任意成员额外授予演讲排班权（像班费权限一样只额外给、不撤销职位自带权限）；成员列表在职位列显示「+课前演讲」标签。
- 数据库 `member` 表新增 `speech_perm`（0/1，默认 0），迁移脚本 `scripts/migrate-speech-perm.sql`；生产库已执行并复核（243 行存量全为 0）。
- 首课前演讲权限独立成域：`guard.canSpeech` / `guard.requireSpeechAuth` / `isStudyAdmin` / `hasSpeechPerm`。

### 调整
- **学习委员**获得课前演讲排班权：生成、单场换人、发布 / 撤回、清空、设进度、智能排班全部可用。
- 课前演讲 7 条写路由从 `scheduleAuth` 改为独立的 `speechAuth`（超管 / 生活委员 / 学习委员 / 后台单独授予）；**值日 23 条路由仍是 `scheduleAuth`**，学习委员不获得值日排班权。
- `auth.login` 新增下发 `canSpeech`，小程序值日页演讲按钮改按 `canSpeech` 显隐，值日按钮仍按 `canSchedule`；演讲视图的按钮容器放宽为 `canSchedule || canSpeech || pastDays.length`，否则只有演讲权的学习委员会看到空按钮排。
- 演讲草稿态可见性把「后台单独授予的普通成员」也算进来，避免他排完只看到「本周尚未发布」。

### 门禁
- 新增 `scripts/check-speech-perms.js`：守卫 / 路由 / 能力位 / 入口 / 后台开关 / common 副本六段成对校验 + 7 组变异自证。
- 同步 `check-permission-delegate`（排班域 30→23、演讲按钮改按 canSpeech 逐条校验）、`check-speech-schedule`（speechAuth）、`check-fee-perms`（INSERT 列清单）、`check-schedule-generate-runtime`（guard 桩补 canSpeech）。
- 全量 143 过 / 17 红，红项与基线逐项一致，零新增回归。

---

## 1.0.8.51 · 2026-11-17 · 智能排班弹窗：内容留白 + 按钮玻璃化

**主题：弹窗内容不再贴边，三个操作按钮换成底栏同款液态玻璃，「解析预览」去掉彩色渐变**

### 调整
- 弹窗表单容器左右留白从 8rpx 提到 32rpx（与页面主栏、底部操作条对齐）：「用一句话描述排班」及说明文字不再贴左沿；「演讲进度设置」弹层共用同一容器，一并变齐。
- 智能排班弹窗底部「取消 / 解析预览 / 确认排班」三个按钮改为与底部导航栏同款液态玻璃（半透明底 + 背景模糊 + 亮边 + 柔和投影 + 顶部内高光），深浅色自动跟随；三按钮等宽。
- 去掉 `.btn` 自带的紫→蓝→粉渐变叠加：解析预览为纯玻璃 + 次级灰字，确认排班为纯玻璃 + 品牌蓝字（主操作），不再有彩色渐变块。
- 不支持背景模糊的机型、系统开启「降低透明度」时，弹窗按钮退成不透明底。

### 门禁
- `scripts/check-duty-glass-view.js` 增加第 ④ 组判据（表单留白、按钮玻璃令牌、禁渐变、降级覆盖）与 4 组变异自证；全量 142 过 / 17 红，红项与基线一致。

---

## 1.0.8.50 · 2026-11-17 · 值日页按钮玻璃化 + 视图切换动画

**主题：值日页的「值日 / 课前演讲」分段控件与操作按钮统一为底部导航栏同款液态玻璃；视图切换加淡入上浮动画**

### 调整
- 「值日 / 课前演讲」分段控件轨道改为液态玻璃胶囊（半透明底 + 背景模糊 + 亮边 + 柔和投影 + 顶部内高光），与底部导航栏同一套材质；选中项改用品牌淡蓝 tint 配品牌色文字，深浅色自动跟随，不再是实底蓝块。
- 值日页操作按钮排（清空 / 一键生成 / 智能排班 / 发布给全班 / 撤回发布 / 历史）统一改为同款玻璃材质，各类按钮只以文字色区分语义，不再各铺一层实底。
- 点击分段标签与操作按钮时沿用全站按压回弹（按下压缩、松手弹回）。

### 新增
- 值日 ↔ 课前演讲 切换加淡入 + 轻微上浮动画（240ms）；首屏加载不播放，避免与页面入场动画叠加。减弱动效设置下自动关闭。

---

## 1.0.8.35 · 2026-11-14 · 课表加载态换网格 + 关注卡改横排

**主题：课表加载时的占位版式与真实课表同构；首页「关注的学生」改为横排四列**

调整
- 课程表加载时的占位改为课表网格样式（左侧节次标记 + 五列课格），加载完成时版式不再跳动。
- 首页「关注的学生」改为横排显示、每排四位，展示头像、姓名与所属班级；备注条数改为头像右上角角标。

> 纯前端改动，无需重部署云函数。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.8.35-更新说明.md`。

---

## 1.0.8.37 · 2026-11-14 · 首页主卡 3D 触摸倾斜与流光试点

**主题：新增 tilt-card 组件 —— 手指跟随的 3D 透视倾斜 / 径向反射流光 / Spring 阻尼回正，先在首页两张主卡试点**

新增
- 首页「关注的学生」与「今日课次」两张主卡按住时按触摸位置做 3D 透视倾斜，最大 9°，手指移动实时跟随。
- 卡片表面新增径向反射流光，光斑圆心跟随手指移动；深色主题下改为偏冷的蓝白反射。
- 松手后以弹簧阻尼回正并带一次轻微回摆，约 0.4 秒归位；回正途中再次按下可从当前姿态立即接管。

调整
- 手势、逐帧弹簧与样式更新全部在视图层闭环，触摸移动期间不做逻辑层通信；只改变变换与透明度，卡片材质、圆角、边框与内容结构不变。
- 系统开启「减少动态效果」时保持静止，开启「降低透明度」时隐藏流光；本版仅在首页两张主卡试点，其余页面卡片不受影响。

> 纯前端改动，无需重部署云函数。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.8.37-更新说明.md`。

---

## 1.0.10.3 · 2026-11-14 · 导航栏去掉「流光」

**主题：移除顶部导航栏的斜向扫过光带，玻璃质感与折射边缘保持不变**

移除
- 顶部导航栏的斜向扫过光带整段删除，导航栏背景不再有横向流动的明亮光带。

调整
- 导航栏的液态玻璃效果保持不变：上半部分聚亮渐变、下缘一道折射暗边，浅色与深色主题各配一套亮暗结构。
- 磨砂叠层、滚动后加亮与低端设备降级策略不变；关闭「减弱动态效果」时导航栏仍退回普通半透明样式。

> 纯前端改动，无需重部署云函数。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.10.3-更新说明.md`。

---

## 1.0.10.4 · 2026-11-14 · 成员详情头像转场修复 + 请假审批图标配色

**主题：修复成员详情头像的转场异常，并修正请假审批图标颜色**

修复
- 成员详情头像转场三处异常：详情卡姓名不再消失（姓名改为头像下方的独立文本，不再被 80rpx 圆形外壳压没）；打开详情时头像不再「先显示一下再消失才飞入」（改为打开瞬间隐藏真实头像、由过渡图层从列表行飞入、落地再显形）；关闭详情时头像正确收缩回列表行原位（重测当前列表行位置作落点、飞行期间隐藏真实头像避免重影）。
- 落点测量改在入场动画（面板缩放与卡片 3D 翻转）彻底静止后进行，修正此前量到动画中途视觉矩形导致的头像落点偏移。
- 请假审批卡片前的勾选图标由白色改为品牌蓝（此前因图标变体缺失静默回落为白色），与上方图标配色统一。

新增
- 图标变体门禁 `scripts/check-icon-variants.js`：扫描全部图标 `name+variant` 用法，断言所用变体均已生成，防止变体缺失静默回落。

> 纯前端改动，无需重部署云函数。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.10.4-更新说明.md`。

---

## 1.0.10.5 · 2026-11-15 · 头像转场取消 + 导航栏去暗边 + 弧形菜单弹性反馈

**主题：按用户反馈收敛三处视觉表现 —— 头像直接显示、导航栏去除暗边、弧形按钮悬停改为弹性缩放**

调整
- 课程表弧形菜单（全部 / A 组 / B 组 / 临时调课）的手指悬停反馈改为弹性缩放：手指滑到某个按钮上时放大并回弹一次，移开时缩回原尺寸并回弹一次，取代此前的瞬间尺寸跳变。
- 上述弹性在系统开启「减弱动态效果」时自动退化为短暂光效变化，不进行缩放与回弹。

移除
- 成员详情打开时的头像飞入转场：头像直接显示在详情卡中，不再从列表行移动；关闭详情也不再飞回列表行。班级卡片至成员页的色块过渡保留。
- 顶部导航栏下缘残留的深色边框与渐变暗尾，替换为浅色发丝线；深色主题下同步调为极淡下缘。镜面扫光带已于 1.0.10.3 移除，本版未新增流光效果。

新增
- 弧形菜单门禁补充「放大与缩回双向弹性」「减弱动效不弹」两项静态断言及三条变异自证，防止悬停反馈退回无过渡的尺寸跳变。

> 纯前端改动，无需重部署云函数。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.10.5-更新说明.md`。

---

## 1.0.10.6 · 2026-11-15 · 课表默认视图统一为「只看自己所在的组」

**主题：所有账号打开课表默认只显示本组课次与全体课，不再因无分组而显示 A 组 + B 组**

调整
- 课表默认分组视图改为按账号自身的组别下发：A 组账号显示 A 组课与全体课，B 组账号显示 B 组课与全体课；班委（含副班长）与普通成员规则一致。
- 没有 A/B 分组的账号（辅导员、超管、未分组班委）默认只显示全体课，与首页「今日课次 / 明日课次」的既有口径一致，不再显示两组课次。
- 左下角视图入口在无分组时显示「全体课」，避免误标成「A 组」。
- 弧形菜单「全部 / A 组 / B 组」的手动切换保持不变，用户仍可主动查看全班课次。

新增
- 门禁 `scripts/check-timetable-own-group.js`：真加载课表页的默认视图与分组过滤方法，断言全员默认归本组、无组只看全体课、手动切换能力保留，并配 6 条变异自证防止口径回退。

> 纯前端改动，无需重部署云函数。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.10.6-更新说明.md`。

---

## 1.0.10.7 · 2026-11-15 · 首页「本班请假」卡改为容器共享元素转场

**主题：点击请假卡后直接从原卡片框连续展开放大成详情，背景与容器同步平滑缩放**

新增
- 首页「本班请假」卡点击后由原来的底部抽屉升起改为**从卡片本身连续展开放大**：面板容器按源卡片的位置、宽度、高度做非等比缩放，展开起点与原卡框精确对齐，圆角同步过渡到面板圆角。
- 背景遮罩与卡片容器同一起点、同一 240ms、同一曲线渐入；关闭时对称缩回原卡片矩形并恢复源卡显示。
- 辅导员「各班请假人数」点击任一班级同样从请假卡整体展开，与班委入口共用同一套转场。
- 新增门禁 `scripts/check-leave-morph.js`：真跑几何闭环与静态契约，配 12 条变异自证，防止等比退化、终态量取被 transform 污染、超调曲线、源矩形与开弹层不同批等回归。

调整
- 变换期间内容交叉淡出/淡入，避免非等比缩放造成文字拉伸变形。
- 转场受共享元素动效开关与系统「减弱动效」控制；源矩形量取失败时自动回退为原有抽屉，功能不受影响。
- 仅首页请假弹层启用；其它弹层的开合、拖拽、下拉关闭与高度过渡行为不变。

> 纯前端改动，无需重部署云函数。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.10.7-更新说明.md`。

---

## 1.0.8.38 · 2026-11-15 · 版本口径收口 + 首页体验修复

**主题：对外版本号回到 `1.0.8.xx`；请假卡改为「从卡片本身展开」；深色首帧与关注学生弹卡一并修好**

调整
- **版本号口径收口**：正式版基线为 `1.0.8.31`，此后只更新后两位、保持 `1.0.8.xx`；`1.0.8.32`~`1.0.8.37`、`1.0.9.x`、`1.0.10.x` 均为**未正式发布的开发批次**，不再沿用。本版取 `1.0.8.38`，避开已占用的 6 个号（各有 tag 与更新说明，mp 后台亦有同名开发版）。
- **首页「本班请假」共享元素转场重做**：展开起点由一块空白玻璃面板改为与源卡共用同一份内容的卡面层；卡面按源卡尺寸排版并反向缩放，面板整体缩放后精确还原源卡，起点所见即原卡本身。转场期面板底色透明、卡面显形，落定时卡面淡出、详情淡入、容器底色长回主题令牌。
- **首页「关注的学生」就地弹卡**：点击后直接在首页弹出成员详情卡，不再跳转到「成员与分组」；弹卡去掉顶部小横线与关闭叉号，点击空白处即可关闭，保留退出动画。「成员与分组」页的成员详情弹卡同步去掉小横线与叉号。

修复
- 深色模式状态栏区域出现白色渐变横条：该渐变改为仅在浅色主题生效。
- 深色模式无缓存冷启动或切换新页面时首帧短暂显示浅色：17 个页面与自定义底栏的初始数据同步带上主题类名，消除首次渲染的空档。
- 真机上拖拽弹层松手时报 `ds.forEach is not a function`：弹层档位默认值由工厂函数改为数组字面量，四处读取补类型守卫。

新增
- `outputs/Gemini-对接手册.md`：面向另一台电脑 Gemini 的自包含接手文档，覆盖双仓、版本口径、门禁、开发者工具纪律、开发版/体验版上传、云函数部署与常见坑；严格脱敏，密钥只写路径。
- 门禁 `check-leave-face.js`（卡面几何闭环）、`check-dark-first-frame.js`（深色首帧 / 顶栏白块 / 档位默认值）、`check-pin-inline-detail.js`（首页就地弹卡），均配变异自证。

> 纯前端改动，无需重部署云函数；全量门禁 **127 过 / 14 历史存量红**，零新增回归。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.8.38-更新说明.md`。

---

## 1.0.8.39 · 2026-11-15 · 请假卡转场对齐修正 + 成员详情卡收口

**主题：修「展开时像凭空多出一张卡」的像素级错位；辅导员成员详情卡去掉停用、收紧保存备注留白**

修复
- 首页「本班请假」共享元素转场的起点不再向下错位：终态矩形改由弹层根容器的实测位置推导，与源卡落在同一视口坐标系，展开第一帧精确贴合原卡。根因是原实现用「可用窗口高」推算面板顶边，而弹层根容器覆盖的是整个自定义导航页面，两者相差一个状态栏高度。
- 关闭时的缩回落点跟随源卡当前位置：关闭前重新量取源卡矩形并同批下发，页面滚动过也不会缩回旧位置。
- 卡面淡出与详情内容淡入错开，避免转场中段两套文字半透明叠在一起；减弱动效时延迟归零。
- 转场期间把弹层层级临时抬高，避免被底部导航栏压住。
- 成员详情卡不再显示「停用 / 恢复」；该操作仍保留在「成员与分组」管理页，权限口径不变。
- 收紧「保存备注」区域的上下留白：居中悬浮卡不需要贴底抽屉的安全区让位，去掉多余空白后按钮与备注区更紧凑。

新增
- 门禁 `check-morph-align.js`：真跑终态矩形几何（含状态栏偏差复现）、守「只量无变换的根容器 / 不量带变换的面板」、关闭重算与淡入错开，配 11 条变异自证；`check-pin-inline-detail.js` 补停用权限与留白断言。

> 纯前端改动，无需重部署云函数；全量门禁 **128 过 / 14 历史存量红**，零新增回归。⚠️ 视觉与交互按纪律未启开发者工具取证，需设体验版真机确认。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.8.39-更新说明.md`。

---

## 1.0.8.40 · 2026-11-15 · 撤销共享元素转场，恢复底部抽屉

**主题：按用户要求回退首页「本班请假」的卡片展开放大效果，恢复为原来的从底部升起**

调整
- 首页「本班请假」点击后恢复标准贴底抽屉：从底部平滑升起、点空白处关闭，保留原有拖拽与滚动手感。
- 1.0.10.7 至 1.0.8.39 三版的共享元素转场整套移除，包括卡面层、源卡隐藏、源矩形测量与关闭缩回；页面不再出现两张卡重叠或弹层被底部导航遮挡。
- 弹层组件与几何工具精简为仅保留删除班级对话框所需的形态变换能力，去除无关逻辑。

移除
- 门禁 `check-leave-morph.js`、`check-leave-face.js`、`check-morph-align.js`（专守已删除的转场实现）。

新增
- 门禁 `check-leave-no-morph.js`：16 条静态契约与 15 条变异自证，防止共享元素转场再次被接回。

保留
- 1.0.8.38 / 1.0.8.39 的其余修复不受影响：深色模式顶部白块与首帧主题、首页就地弹成员详情卡、成员详情停用权限与备注留白、拖拽弹层崩溃修复。

> 纯前端改动，无需重部署云函数；全量门禁 **126 过 / 14 历史存量红**（门禁数 142 → 140），零新增回归。按纪律未启开发者工具取证，需设体验版真机确认。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.8.40-更新说明.md`。

---

## 1.0.8.41 · 2026-11-15 · 首页关注学生连续切换不串档 + 停用对接手册

**主题：修掉辅导员首页关掉学生 A 再点学生 B 时，详情卡先显示 A 的数据、约 500ms 后才刷成 B**

修复
- 首页「关注的学生」关掉 A 再点 B，详情卡展开首帧即显示「B · 正在加载」，不再残留 A 的姓名、学号、备注、草稿与固定状态；新数据到达后直接切换，不再有错档窗口。
- 打开 / 换人时在发请求**之前**同步清空上一个人的全部卡面数据；`show` / `memberId` / `classId` 改为多字段一次性监听，同批传参只触发一次加载，不再并发发两次请求。
- 每次输入变化递增请求代次，成员、备注、固定状态的所有异步回包都校验代次：快速连点或关闭后旧请求晚到，都不会覆盖新学生。
- 关闭时保留内容给 240ms 退出动画，仅作废旧请求；成员未找到或加载失败给明确提示，不再一直停在「正在加载」。
- 首页把被点学生姓名同步传给卡片，加载首帧显示的就是本次点的学生。

移除
- `outputs/Gemini-对接手册.md`：按用户要求不再使用 Gemini，后续发版链不再同步或重建该文档。历史 CHANGELOG 与旧版更新说明里的事实性提及保留不改。

新增
- 门禁 `scripts/check-pin-detail-swap.js`：vm 真跑组件 5 项行为探针（切人首帧 / 新数据到达 / 旧成员请求晚到 / 备注草稿串人 / 旧备注晚到）+ 7 条静态契约 + 8 条变异自证，钉死「不许再退回旧写法」。

保留
- 1.0.8.40 的底部抽屉回退、深色模式、成员详情停用权限与备注留白全部不变。

> 纯前端改动，无需重部署云函数；全量门禁 **127 过 / 14 历史存量红**（基线 126/14 + 新门禁 1 绿），零新增回归。按纪律未启开发者工具取证，需设体验版真机确认。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.8.41-更新说明.md`。

---

## 1.0.8.42 · 2026-11-15 · 深色模式弹窗与顶部白条 + 下拉圆环 + 卡片白光 + 玻璃按钮

**主题：修掉深色模式下三处仍然发白的地方，删掉下拉刷新的圆形指示器，消除卡片白光闪烁，统一课表圆形浮动按钮的玻璃材质**

修复
- 深色模式状态栏上方那条银白横条彻底消除：导航栏玻璃顶部的聚光渐变改为随主题切换，深色下不再有白色高光带（前两版写了规则但作用域不对，从未生效）。
- 深色模式下「切换测试账号」「切换为体验版」「班级绑定入口」三处不再是纯白面板：账号列表改为站内底部抽屉，并给当前身份加「当前」标记；两处二次确认改为站内玻璃对话框，均带进出动画、点空白可关闭。
- 首页卡片边缘白光不再闪烁：卡片柔光层取消无限循环的亮度呼吸动画，改为静态亮度并跟随卡片圆角裁切，按住滑动时不再抖动。
- 深色模式下若干处本该变深却仍是浅色值的地方一并修正：导航栏底部高光线、分段控件轨道、班级卡背光、居中弹卡投影、3D 卡描边。

调整
- 课表页右下角「＋」与长按展开的四个圆形按钮（全部 / A 组 / B 组 / 临时课表）改为同一套品牌蓝玻璃材质：半透明底 + 背景模糊 + 亮边 + 外投影，深浅色自动跟随主题；四字项与其他项字号统一，观感一致。
- 以上两处补齐两条降级路径：不支持背景模糊的机型退回实心品牌色，系统开启「降低透明度」时不做模糊。

移除
- 首页下拉刷新的圆形指示器（小圆环）整段删除；下拉刷新本身的行为不变，拉过阈值松手仍会刷新。

新增
- 门禁 `scripts/check-theme-token-scope.js`：禁止在组件样式里使用跨组件边界不生效的主题类选择器（本轮多处「深色规则写了却从未生效」的总根因），并断言主题令牌在浅色 / 深色各有一份；含 3 条变异自证。
- 门禁 `scripts/check-dark-ui-fixes.js`：钉死四件事 —— 该页不得再调用原生 ActionSheet / Modal、下拉圆环不得回潮、卡片柔光不得再加动画、两处圆形按钮必须用同一组玻璃令牌；含 8 条变异自证。

> 纯前端改动，无需重部署云函数；全量门禁 **129 过 / 14 历史存量红**（基线 127/14 + 新门禁 2 绿），零新增回归。按纪律未启开发者工具取证，需设体验版真机确认。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.8.42-更新说明.md`。

---

## 1.0.8.43 · 2026-11-15 · 圆形按钮玻璃对齐底栏 + 深色全量补漏 + 班级名简称

**主题：课表两处圆形浮动按钮改成与底栏同一套玻璃；把全小程序剩余未适配深色的位置一次补齐；首页关注学生的班级名按新规则缩写**

调整
- 课表页右下角「＋」与长按展开的四个圆形按钮（全部 / A 组 / B 组 / 临时课表）改为与底部导航栏**完全相同**的玻璃材质：共用底栏的半透明底、亮边、柔投影与内高光，深浅色自动跟随主题。
- 上述按钮文字改用品牌色；「＋」由白色图标改为品牌色符号（原白色图标在浅色玻璃上不可见）。

修复
- 班级管理页「批量导入名单」「教职工管理」两个按钮及顶部教职工筛选胶囊在深色模式下仍是浅色：改为跟随主题的软面板底色。
- 「绑定身份」页的同意区域与已选卡片、在线文档页的章节块：同类问题一并修正。
- 发布通知 / 作业等页面共用的整套表单样式（输入框、搜索框、面板、次要按钮、开关卡片、图片占位）在深色模式下整体发白：全部改为跟随主题。
- 值日状态与换班申请状态的状态标签在深色模式下仍是浅底深字：改为跟随主题，与页面同一色系。
- 学生头像的白色描边环在深色模式下形成一圈白光：改为跟随卡片底色。
- 11 个页面的原生窗口底色写死为浅色，系统深色下切换页面仍会闪一条浅色：改为跟随系统深浅色。

新增
- 首页「关注的学生」下的班级名按规则缩写：专升本一律不显示，本科显示为「（本）」，小学教育缩写为「小教」（例：示例专业B1班 → 示例班级C；小学教育（本科）示例班级C → 小教（本）示例班级C）。班级管理等有整行宽度的位置仍显示全名。
- 门禁 `scripts/check-dark-sweep.js`：反向断言「不许再写死浅底 / 浅色软面板 / 深色文字」，校验状态色走主题令牌、页面 json 不写死原生底色，并真跑班级名简称的 5 组用例；含 5 条变异自证。

> 纯前端改动，无需重部署云函数；全量门禁 **130 过 / 14 历史存量红**（基线 129/14 + 新门禁 1 绿），零新增回归。按纪律未启开发者工具取证，需设体验版真机确认。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.8.43-更新说明.md`。

---

## 1.0.8.44 · 2026-11-15 · 班费页深色整页发白 + 主题底色被页面样式覆盖

**主题：修掉「深色模式下整页发白」的根因（页面样式盖掉了主题底色），并扫清同类隐患**

修复
- 班费 / 团费页在深色模式下整页发白、文字几乎不可读：该页根节点上有一条无效的背景声明，导致主题的深色底被整体丢弃，只剩浅色底而文字是浅色；已移除，深色下恢复深色背景与正常对比度。
- 作业列表页在深色模式下背景为纯色、与其它页面不一致：去掉会把主题背景图一并重置的写法。
- 班费、请假两个页面与底部导航栏的首帧主题可能取不到（数据里同一字段写了两次，后一个空值生效）：已修正，冷启动首帧即为正确主题。
- 班级管理页某处分隔线在浅色下也一直不显示（引用了不存在的样式变量）：修正后正常显示。
- 深色模式下每个页面首次加载时的骨架屏是一道发亮的白条：改为跟随主题的深色骨架。

调整
- 补充底部导航栏「当前页指示块」的深浅色取值（此前只有浅色值，深色下一直沿用浅色）。

新增
- 门禁 `scripts/check-dark-sweep.js` 扩容：新增四类反向校验 —— 引用的样式变量必须真实存在（无兜底的会整条失效）、页面根节点不得自己设置背景、页面数据里不得重复定义主题字段、渐变中不得写死浅色；含 10 条变异自证。

> 纯前端改动，无需重部署云函数；全量门禁 **130 过 / 14 历史存量红**，零新增回归。按纪律未启开发者工具取证，需设体验版真机确认。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.8.44-更新说明.md`。

---

## 1.0.8.45 · 2026-11-15 · 班费删除恢复为弹窗二次确认

**主题：班费记录的「删除」从长按圆环改回「点一下 → 弹窗确认」，避免误删**

调整
- 班费 / 团费页每条消费记录右侧的「删除」不再是长按 700ms 的红色圆环按钮，改回普通的「删除」文字按钮；点击后弹出确认框，确认后才删除。
- 确认框使用与页面同主题的站内弹窗（深色模式下不会出现纯白面板），并明确提示「删除后不可撤回，该记录已上传的凭证图片也会一并删除」。

新增
- 门禁 `scripts/check-fee-delete-confirm.js`：钉死「点删除只打开确认框、真正的删除只发生在确认回调、页面不得再用长按圆环」三条契约；含 3 条变异自证。

> 纯前端改动，无需重部署云函数；全量门禁 **131 过 / 14 历史存量红**（新增门禁 1 项），零新增回归。按纪律未启开发者工具取证，需设体验版真机确认。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.8.45-更新说明.md`。

---

## 1.0.8.46 · 2026-11-16 · 体验版不再被误判为演示班级

**主题：修复微信体验版里操作真实班级时所有编辑操作被拦死、提示「演示班级仅预览」的问题**

修复
- 在微信体验版中使用真实班级时，值日调整（换人 / 取消值日 / 添加值日）、手动排班等编辑操作不再被拦截，可正常保存。
- 只读判定改为只认演示班身份，不再按运行环境（体验版 / 正式版）判断；此前整个体验版环境被当作只读，真机验收的写操作全部失效。
- 只读提示文案统一为同一口径，不再把环境原因误报成「演示班级」。

调整
- 新增统一文案口径 `util.readonlyHint()`，网络层与各页面守卫共用，避免调用处各写一句导致提示与实际原因不符。
- 演示班级仍保持只读预览（前端拦截 + 后端硬闸），行为不变。

新增
- 门禁 `check-demo-readonly.js` 判据升级：钉死「只读只看演示身份、不含运行环境」与「提示文案走统一口径」，并新增 2 条变异自证。

> 纯前端改动，无需重部署云函数；全量门禁 **141 过 / 14 历史存量红**，零新增回归。按纪律未启开发者工具取证，需设体验版真机确认。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.8.46-更新说明.md`。

---

## 1.0.9.0 · 2026-11-14 · 11 项动效改造 + 动效内核

**主题：新增动效内核 `utils/motion.js`（11 项动效唯一参数源），并实现 11 项全站动效改造**

新增
- 动效内核 `utils/motion.js`：统一时长令牌、曲线与弹簧求解；`FLAGS` 默认全开，支持远程配置 `motion_flags` 覆盖并随设备能力与系统「减弱动效」自动降级，根节点输出 `.m-*` 降级类。
- 弹层流体形态、Card→详情共享元素转场、底部抽屉三档吸附、Card 纯色动态背光描边、列表交错入场、按钮按压回弹、导航栏液态玻璃、辅导员首页 3D 翻转弹层、危险操作长按确认、课程表弧形菜单、搜索栏滚动收起（共 11 项）。

调整
- 11 项动效的参数只在内核定义，页面与组件统一取值，避免手感不一致。
- Card 动态背光描边按反馈由彩色改为纯色；共享转场与 3D 翻转弹层初版 bug 已修，各页「按住删除」误植已修。

> 纯前端改动，无需重部署云函数。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.9.0-更新说明.md`。

---

## 1.0.9.1 · 2026-11-14 · 首页全部主卡接入 3D 触摸倾斜

**主题：tilt-card 试点从两张主卡扩到首页全部 5 张 st-item 卡**

调整
- 首页「关注的学生 / 今日值日 Hero / 今日课次 / 明日课次 / 首页请假」五张卡统一接入 tilt-card：按住跟随手指做 3D 透视倾斜（最大 9°），表面径向反射流光随手指移动，松手弹簧阻尼回正带轻微回摆，回正途中再次按下可即时接管。
- 仅叠加深度与流光，卡片本体材质、圆角、边框、投影与内容结构不变，入场动画档位顺序不受影响，整层可摘掉、零回归。

> 纯前端改动，无需重部署云函数。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.9.1-更新说明.md`。

---

## 1.0.8.36 · 2026-11-14 · 班级下拉以当前选中项为中心展开

**主题：四处「查看班级」下拉统一交互 —— 展开居中、选中收回、内容同步**

调整
- 「查看班级」下拉展开时以当前选中班级为中心对齐，其余班级分列上下；靠近屏幕边缘时自动避让，避免列表被裁切。
- 选中后菜单缓出收回，字段立即回填新班级名称；班费余额与明细、课程表、值日安排、班级概况随之刷新。
- 点下拉空白处可收起菜单；班费 / 课程表 / 值日 / 班级信息四处共用同一组件，交互一致。

> 纯前端改动，无需重部署云函数。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.8.36-更新说明.md`。

---

## 1.0.8.34 · 2026-11-14 · 课程表切班修复 + 下拉宽度收口

**主题：修「切换身份后课程表只剩一个班」，并把班级下拉的宽度与裁切问题一并收口**

修复
- 课程表的「查看班级」在切换身份后只显示一个班级，现会列出全部可查看班级。
- 信息页的班级下拉被卡片边界裁切，班级较多时无法完整展开。

调整
- 班级下拉菜单的宽度改为按最长班级名称自适应（此前固定宽度，班级少时留白过多）。
- 下拉菜单展开后左右内边距保持一致。

> 纯前端改动，无需重部署云函数。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.8.34-更新说明.md`。

---

## 1.0.8.33 · 2026-11-14 · 辅导员视角收口（切班/导航/关注卡）

**主题：修「信息页选班后成员页空名单」，并收口辅导员日常用到的四处细节**

修复
- 信息页选择一个班级后，点「班级成员」显示空名单（同一入口从「班级管理」进去则正常）。
- 值日页的班级下拉被下方按钮与提示文字遮挡。
- 左侧导航栏在窄屏机型上右侧按钮被微信胶囊挤压：右插槽按胶囊实际宽度让位，导航行高按胶囊高度自适应。
- 值日页「历史」入口不再独占一行，与班级切换器同一行。
- 信息页班级名称改为居中显示；班名过长时自动缩小字号，保证一行显示完。
- 班级下拉菜单选中后不再瞬间消失，收起同样有过渡动画。

调整
- 信息页的切换入口移到「班级概况」右侧，标题下方只保留班级名称。
- 首页「关注的学生」改为紧凑单行（去掉备注摘要，备注点进详情查看）。

> 纯前端改动，无需重部署云函数。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.8.33-更新说明.md`。

---

## 1.0.8.32 · 2026-11-14 · 辅导员视角：关注卡回首页 + 班级切换统一为下拉

**主题：辅导员进入小程序后，第一屏能看到关注的学生；所有「切换班级」统一为下拉字段**

调整
- 「关注的学生」从「成员与分组」迁回**首页最上方**（仅辅导员可见）。
- 班费、课程表、值日、班级信息四处的班级切换统一改为下拉：点字段展开全部班级，按住高亮，选中后收起并刷新数据。
- 课程表在只负责一个班级时也显示班级切换（此前该行整体不渲染，看不出当前是哪个班）。

修复
- 「切换测试账号」名单里不再出现辅导员（更换辅导员后该条目消失）。

> 纯前端改动，无需重部署云函数。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.8.32-更新说明.md`。

---

## 1.0.8.31 · 2026-11-13 · 演示班权限收口

**主题：演示班级的写操作改为服务端拦截；超管专属入口不再对普通体验者显示**

修复
- 演示班级的写操作改由服务端直接拒绝（此前仅前端提示，旧客户端可绕过），演示态下上传与保存一律不落库。
- 演示班级内的两枚超管入口（切换正式版 / 返回登录页）只在「本人确实是超级管理员」时出现，普通体验者不再看到点不动的按钮。

> 涉及云函数：`auth`（已部署）。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.8.31-更新说明.md`。

---

## 1.0.8.30 · 2026-11-13 · 「我的」页赞赏组件

**主题：页尾新增「喜欢开发者」赞赏入口，并随版带上演示班只读守卫等前端修复**

新增
- 「我的」页底部新增「喜欢开发者」赞赏入口，与页面底色一致、不产生白底卡片；基础库低于 3.17.5 的设备自动隐藏，不留下空白占位。
- 该组件为微信官方内置标签，业务数据由后台按身份下发，前端零配置；同一小程序仅「我的」页放置。

随版带上（源码归档）
- 演示班级调整为只读预览：上传与保存操作提示「不会真实保存」，既有列表与图片仍可正常查看。
- 请假申请页移除假条黄色预览图；个人选修课仅显示在添加者所在组；教职工管理列表恢复可见（后端已上线，本版附带前端错误提示改进）。

> 纯前端改动，无需重部署云函数；组件在真机需基础库 ≥ 3.17.5 才显示。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.8.30-更新说明.md`。

---

## 1.0.8.29 · 2026-11-12 · 体验模式常驻化

**主题：体验模式下去期数据全部常驻展示（通知 / 请假 / 倒数日），并加「体验版常驻」标识**

调整
- 体验模式（演示态）下，通知 / 请假 / 倒数日三类带时间或截止的展示改为「常驻」：不再按「仅今天生效」「绑定之后发布」等条件过滤，演示班全部相关记录均返回，解决过期或历史记录在体验中看不到的问题。
- 作业模块保持原有「到点标记 closed / overdue」逻辑，不在本次常驻范围内。
- 体验模式下相关页面（首页请假卡、请假名单弹层、通知列表、倒数日区）新增「体验版常驻」橙色标识，明确提示用户当前看到的是演示常驻数据。

> 云函数 adjust / media 已部署；前端随本版上传。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.8.29-更新说明.md`。

---

## 1.0.8.28 · 2026-11-11 · 三项缺陷修复

**主题：选修课可编辑 / 调课后值日随课同步 / 深色模式补齐**

修复
- 课程表页已添加的个人选修课点击后可进入编辑与删除；拉取值日名单后选修课不再从课表网格消失。
- 调课后值日随课次同步：同周改到目标星期与节次，跨周整批搬到目标周目标格，人员不变；已过日期、已有值日记录的历史行保留不动。
- 跨周搬移的值日行标记手动锁定，撤销调课时完整复原；目标周同课次既有值日先让开，避免唯一键冲突导致整笔调课失败。
- 深色模式下课程表页 / 值日页顶部日期切换条不再显示浅色；分段控件选中项不再呈暗色凹陷。
- 「自动」外观模式在冷启动与从后台返回时均跟随手机系统深浅色；系统导航栏与底栏颜色接入主题变量。

> 云函数 course / duty / export / schedule / adjust / cron-weekly 已部署；前端随本版上传。
> 版本 A 提审版与版本 B 公告版见 `outputs/v1.0.8.28-更新说明.md`。

---

## v0.7.47 · 2026-10-28 · 对外 1.0.8.1

**主题：排班方式（岗位槽位）+ 18:10 保洁主教室 + 课表入口精简 + 只读名单修复 + 首页作业播报**

> 说明：本版**包含 1.0.8.0 的全部前端**（作业模块等）—— 1.0.8.0 的前端一直未上传，
> 线上对外仍是 1.0.7.1，所以这一版是用户侧的一次大更新。
> 云函数 `schedule` / `cron-weekly` / `member` / `course` / `media` / `homework` 已于 10-28 部署，
> `admin-web` 静态资源同步更新；**前端仍需上传**。

### 新增
- **值日「排班方式」**（生活委员自定义，新表 `duty_slot`）：按「星期 + 第几节 + 几人」建岗位，保存后每周「一键生成」沿用；不填节次 = 「全天一岗」承包当天；星期可多选、共用同一套岗位；**空表 = 走原轮转逻辑**，现有班零影响。
- **「每天 18:10 打扫主教室」开关**（同一弹层内）：保洁按 CLEAN 课次排在第四节课之后、第五节之前；人数**逐天可设**（周二大扫除 4 人、其余 2 人）；关掉开关只停排、不删课次（避免留孤儿子记录）；没开过的班完全不受影响。
- **主教室设置**（同一弹层内）：落 `class.main_room`，与后台「班级设置 · 主教室」是**同一个字段**；改名口径与后台 `syncMainRoomCleaning` 逐字一致（`410大扫除` / `打扫410` 两种写法互斥）。
- 门禁 `scripts/check-contract.js`：①同一文件生命周期不得同名重复 ②`api.js` 每条映射必须指向云函数真实存在的 action。
- **班级信息页「教职工切班」**（超管 / 辅导员）：点概况卡里的**班级名称**打开「切换班级」弹层选择，切完后班名、总人数 / A·B 组、班费金额同卡刷新；进入「班级成员 / 班费 / 作业」时自动带上所选班级（`?classId=`），**不需要在子页面各挂一个切换器**。班级列表来自 `class.list`（辅导员只返回 `staff_class` 绑定的班），绑定不足 2 个班时入口不出现（班名退化成纯文本）。弹层高度按班级数量算（`clsSheetH = 130 + n×96 + 40` rpx），不写死。后端零改动 —— `member.stats` 的 `targetClassId()` 与 `fee.getSummary` 的 `resolveClassId()` 本来就支持 `payload.classId` 并校验 `staffClassIds`。
  - 首版是横向滚动的 chips 条，同日按用户反馈「左右滑动不太好」改成弹层：5 个班要滑着找、只有 2 个班时又白占一行高度。
- **通知按班级归属查看（同日追加）**：`media.msgList` 新增可选 `classId` —— 超管可看任意**活动**班级的通知、辅导员限 `staff_class` 绑定的班，越权时静默回落老口径（不报错、不白屏）。班级视角按「归属」判定：`scope=ALL` 看 `class_id` / `notice_msg_class`，`COMMITTEE`·`POSITION`·`PICK` 看目标成员所在班；**不给「自己发布的」开裸口子**（否则超管在自己班发过的通知会跟着出现在别的班）。`msgRead` / `msgDelete` 的可见性判定抽成 `noticeTouchable`，与 `msgList` 同口径，消灭双份 SQL。前端：通知页读 `?classId=` 导航标题显示「示例班级C · 通知」，缓存按班级分槽（`utils/notice` 的 `byClass`），别班视图不推进未读游标；「确认收到」按钮改认后端新字段 `canAck`（辅导员看别班通知不是收件人，不给按钮），按班管理时可见该班回执。发布页读 `?classId=` 预选「发送班级」——此前在 2601 的通知页点「发布」会静默发到主班 示例班级A。
- **首页「作业提交播报」**（同日追加）：首页顶部原来那条静态欢迎语改成动态播报 —— 本班有同学交了作业，就在原位置逐条滚动显示「某某 提交了《作业名》」，播完自动淡出收起；已播过的记在本地（按键含 成员 + 班级，换号 / 换班各记各的），**不会每次进首页重播**；第一次进（本机没有记录）只记基线不播，避免新装用户被灌一屏历史提交；中途切走不算看过、下次重播。只对**班委 / 超管 / 辅导员**播报 —— 播报内容就是「谁交了」，而普通成员在作业详情里本来就看不到别人的提交状态，首页播出来等于绕过那道权限（普通成员调用时后端静默返回空，不抛错）。点一下播报条直接进作业页。数据源 `homework.feed`（新增 action）：最近 24 小时、最多 6 条，按 `GREATEST(submitted_at, updated_at)` 取「最近动作」——重交只刷 `updated_at`，只认 `submitted_at` 会让「被打回后重交」不播。原 `app_config.homeBanner` 不再在首页渲染（远程配置机制仍在 `app.js` 全局拉取，只是当前没有页面消费它）。

### 调整
- **「审核体验入口 / 审核口令」统一改名为「体验入口 / 体验口令」**（绑定页 + 「我的」页 + 口令弹层 + 相关提示语）。入口对普通用户也可见，「审核体验入口」读起来像后台功能；后端文案（`auth.reviewDemo` 的「体验入口未开放 / 体验口令不正确」）早就是这个口径，这次只把前端对齐。
- 班级信息页下线「课程表」子卡、首页「今日课次」下线右上角「查看课表 ›」—— 两者点击都是 `switchTab` 到底部导航本来就有的课表 tab，点完画面不变；课表入口保留在 tabBar，可达性不减少。子卡减少后入场动画档位重排为 st-1~st-5。
- AI 排班弹层的诊断信息**默认收起**（此前一打开弹层就摊开「通路 / 出口 HTTP / 密钥 / seqOf」一大块，看着像报错页）；改为主动点「自检」才出，且出时也是一行摘要、点开才看明细。
- 排班方式的人数口径修正：**槽位 `needN` 优先于课次 `duty_count`**（否则设 4 人会被排成 2 人）；`duty_count=0`（不排值日）优先级最高，连槽位都不排。
- 切班的口径边界：①**看本班时 roster / fee / homework 的 URL 不带 `classId`** —— roster 里写的是 `otherClass: classId > 0`，带自己班 id 会被误判成「查看别班」（通知例外：它的 `classId` 只表示「看哪个班」，本班也带）；②切到别班时「通知」子卡**不再置灰**（后端已支持按班查看，见「新增」最后一条）；③`load()` 默认选中「已选且仍在列表内」而非无条件回主班 —— 否则 `onShow` 每次重跑都会把用户切的班弹回去。

### 修复
- **首页 `onHide` 同名重复被后者覆盖**：请假时段翻面定时器（最长可跨小时的 `setTimeout`）从上线起从未在切走时清理 —— Tab 页切走只触发 onHide、不触发 onUnload，定时器在后台跑完再对隐藏页 setData。现合并为唯一一处 onHide。
- **普通成员看不到本班成员名单**：roster 恒调 `member.list({public:'manage'})`（后端 `requireAdmin`）⇒ 普通成员全部 403，前端空 catch 静默 ⇒ 空白名单无任何提示。现按 `canManage` 选 `'read' | 'manage'`，read 分支只回 姓名/组别/职务，并锁本班；`member.stats` 由 needAdmin 放宽到 needBind；只读态 `boundCount` 给 null（显示「—」）而不是 0（会误报「全班未绑定」）。
- **`api.homeworkPurge` 指向不存在的 action**：homework 云函数没有 `purge`，过期附件清理只走 `cron-weekly` 的 `purgeHomeworkFiles`。已删除该死映射。

---

## v0.7.46 · 2026-10-24 · 对外 1.0.8.0

**主题：作业模块上线（发布 / 提交 / 批阅全流程）**

> 说明：本版首次包含作业模块前端三页（列表 / 详情 / 发布）与首页「作业」入口；云函数 `homework`（publish/list/detail/submit/review/delete）与三张表（`homework` / `homework_file` / `homework_submit`）已于 2026-10-24 部署上线，生产库已执行 `migrate-homework-alter.sql`。作业模块在 1.0.8 开发阶段另按真机截图反馈做了多轮体验修复（提交弹层按提交要求控制按钮、名单竖排堆叠、筛选传参、提交按钮三态、批量下载仅在「已完成」筛选下展示、学生可看老师批语、批阅入口内移到成员提交弹层、查看弹层去掉关闭按钮并修复批阅层被遮挡、主按钮改主题蓝去艳丽渐变、列表卡片多行化），一并随本版上传。

### 新增
- **作业模块全流程**：首页新增「作业」快捷入口（全员可见）；班委/超管在作业列表底部「发布作业」（标题、说明、截止时间精确到小时和分钟、按分组布置、可要求上传图片/文件/图片或文件）；成员进入详情提交（图片直传云存储）；状态自动流转（未交/待批阅/已完成/有问题=打回可覆盖重交）；班委可查看提交名单、按状态筛选、查看与保存成员提交的文件、点进成员提交后单条批阅（标记已完成/有问题并写批语）；发布者/超管可左滑删除作业。
- **学生查看老师批语**：非班委成员在详情页「我的提交」卡片看到自己的提交状态、老师批语与本人提交的文件（点文件可预览/打开）；被打回时提交弹层也展示批语。
- **提交限制与清理**：单图 10MB、单文件 20MB、单次总量 50MB，图片最多 9 张、文件最多 3 个；视频一律走外链不进云存储；截止满 7 天的云存储文件自动清理，提交记录与状态保留。

### 调整
- 作业列表卡片改为多行展示：标题与状态标签一行、截止/分组/要求说明另起一行（此前全部横向挤在一行）。
- 作业相关主按钮（保存/标记/发布等）改用主题品牌蓝，去掉全局蓝紫粉高饱和渐变。
- 批阅入口从详情页底部操作条内移到「查看提交」弹层内：点进某成员的提交后才可标记已完成/有问题，外面不再展示；批量下载仍走名单勾选框。

### 修复
- 发布时要求上传图片，提交弹层仍出现「+ 文件」按钮——已按提交要求类型控制（图片/文件/图片或文件）。
- 作业详情「提交名单」竖排堆叠（跨页借用名册样式失效）——已按名册同规格在本页补齐横排样式。
- 详情页「已交/未交」筛选不生效（筛选条件从未随请求发送）——已随请求带上。
- 提交作业后底部按钮消失或变灰禁用——改为按状态展示（未交=提交作业可点/打回=重新提交可点/待批阅与已完成置灰提示）。
- 批量下载操作条此前勾选任何成员都展示——已收紧为仅在「已完成」筛选下勾选才出现。
- 成员行勾选框点不动（事件参数未写在绑定节点自身）——已修复，并新增「全选/取消全选」。
- 查看弹层多余的「关闭」按钮——已移除（支持点遮罩/右上角叉号关闭）。
- 点「标记已完成/有问题」后新弹层被旧弹层遮挡——已修复（先关闭查看弹层，批阅层置顶）。

### 移除
- 无。

### 备注
- 深色模式保持关闭（`utils/config.js` 的 `DARK_MODE_ENABLED = false`）。
- 云函数 `homework` 已部署（publish/list/detail/submit/review/delete）；`cron-weekly` 已挂 `purgeHomeworkFiles` 每日清理分支；生产库已执行 `migrate-homework-alter.sql`（`due_date` DATE→DATETIME、新增 `require_type` 列）。
- 门禁全量 **96/96 全绿**（新增 `check-homework` / `check-homework-list-page` / `check-homework-publish-page` / `check-homework-detail-page` / `check-homework-flow` / `check-notice-badge` 等门禁）。
- **前端需上传后真机可见**。

---

## v0.7.45 · 2026-10-21 · 对外 1.0.7.1

**主题：值日页去切换视图 + 手动排版放开重复排班（实测落地版）**

> 说明：本版把 1.0.7.0 框架内两项「已提交但未真上线」的改动正式落地——值日页去按日/按人切换、手动排版放开重复排班；并补做云函数 `schedule` / `adjust` 重部署与前端上传。**云函数 `schedule` + `adjust` 已于 2026-10-21 重部署生效**；前端随本版上传。

### 新增
- 无。

### 调整
- **值日页去掉按日 / 按人切换，仅留按日**：移除 segmented 切换控件、按人视图（`dt-personcard` 等）与对应 wxss 样式、json 组件声明；相关门禁 `check-duty-ended` / `check-count-align` / `check-permission-delegate` 同步改写并转绿。

### 修复
- **手动排版放开重复排班（三个入口全部放开）**：当天或当周已有值日的人亦可再次被安排到其他课次的值日。覆盖三处入口 —— ① P5「我的 → 手动排版」（`addManual` / `reassign`）；② 值日页「加值日生」（走 `schedule.addManual`，本就不挡同天）；③ 值日页 / 值日详情弹层「选人换班 / 换人 / 添加」（`components/duty-sheet` 走 `adjust.swapCandidates`）。云函数侧：`schedule.addManual`/`reassign` 移除同天 busy 硬判据，`adjust.swapCandidates` 候选列表不再剔除「当天已有值日」的人（仅保留请假剔除）；前端 `manual/index.js` 的 `sameDay` 置灰与「当天已有值日」badge、以及 `manual/index.wxml` 文案中的「/ 当天已有值日」一并移除。仍保留「同课次同周不重复 / 分组课分组 / 请假」三条硬规则（`uq_duty` 仍防同格两条记录）。

### 移除
- 无。

### 备注
- 深色模式已实装但当前关闭（`utils/config.js` 的 `DARK_MODE_ENABLED = false`）：切换按钮与「我的」页外观卡均不渲染、渲染锁浅色，用户看不到任何变化。
- `cloudfunctions/schedule/config.json` 的 `timeout` 由 30 对齐为 60（线上本就是 60；AI 排班单次约 55s，30s 会超时）；已随本版重部署 `schedule` 生效。
- **部署状态**：`schedule` + `adjust` 云函数已于 2026-10-21 22:08/22:09 重部署（本机 `tcb` 直部署，运行时 18.15 / timeout 60&20 / 内存 256 / 全部环境变量 均保留，源码已无旧 busy 拦截）；前端仍需在方便时上传以获取其余 1.0.7.0 前端改动（但该「当天已有值日」报错是服务端返回，现已修复，前端无需重传即可生效）。
- 门禁全量 **87/87 全绿**；本次沿用 1.0.7.0 既有门禁（含 batch 1/2 的 duty/adjust 相关 11 门禁），未新增门禁。

---

## v0.7.44 · 2026-10-16 · 对外 1.0.7.0

**主题：移除失效提醒入口 + 头像可更换 + 后台使用统计**

> 说明：新增 `stat` 云函数（落库 `usage_event` 表）与后台「使用统计」页（admin-web 新增 `/api/usage` + 前端页签）；前端在各页 `onShow` 与主功能入口埋点上报。**`usage_event` 表已于 2026-10-18 在生产库建好，`stat` 与 `admin-web` 云函数已部署生效**；同日对统计功能做了四轮修复（成员明细 JOIN 列名二义 1052、刷新恢复现场、刷新闪现登录页、绑定页摘要行对齐与统计页「全部」范围按钮失效），均属本版统计功能交付的一部分，一并纳入。前端需重新上传。

### 新增
- **后台「使用统计」页**：管理后台新增「使用统计」页签，按功能/页面统计「浏览/点击次数（PV）」与「使用人数（UV，去重成员）」排行，支持近 7 天 / 近 30 天 / 全部时间范围切换，并给出每日活跃总览柱状图。数据来自小程序端新增埋点（页面 `onShow` + 首页班费/团费/通知/班级/名册/请假、我的「关于 / 切换测试账号」等入口点击），落库至新表 `usage_event`（新增 `stat` 云函数 `track` 接口）。
- **头像可更换**：「我的」页头像改为 `button open-type="chooseAvatar"` 触发，点击即调起微信头像选择（隐私拦截走 `binderror`，不再红屏）；此前「透明按钮叠在自定义组件上 + z-index 抬层」的写法在真机偶发收不到点击。**按钮本身留空并绝对定位铺在头像槽位上**（`position:absolute` 脱离文档流），头像图（`<image>` 80rpx 圆）与姓氏色块回落 `<view>` 走正常流贴左渲染 —— 这样按钮再也撑不出空框，头像紧贴卡片左侧、姓名一行显示。

### 调整
- **值日页去掉按日 / 按人切换，仅留按日**：移除 segmented 切换控件、按人视图（dt-personcard 等）与对应 wxss 样式、json 组件声明；相关门禁 check-duty-ended / check-count-align / check-permission-delegate 同步改写并转绿。
- **手动排版放开重复排班（三个入口全部放开）**：当天或当周已有值日的人亦可再次被安排到其他课次的值日。覆盖三处入口 —— ① P5「我的 → 手动排版」（`addManual` / `reassign`）；② 值日页「加值日生」（走 `schedule.addManual`，原本只挡同课次）；③ 值日页 / 值日详情弹层「选人换班 / 换人 / 添加」（`components/duty-sheet` 走 `adjust.swapCandidates`）。云函数侧：`schedule.addManual`/`reassign` 移除同天 busy 硬判据，`adjust.swapCandidates` 候选列表不再剔除「当天已有值日」的人（仅保留请假剔除）；前端 `manual/index.js` 的 `sameDay` 置灰与「当天已有值日」badge、以及 `manual/index.wxml` 文案中的「/ 当天已有值日」一并移除。仍保留「同课次同周不重复 / 分组课分组 / 请假」三条硬规则（`uq_duty` 仍防同格两条记录）。

### 修复
- 无。

### 移除
- 移除**从未生效**的「添加值日到系统日历」「值日微信提醒」入口，以及首页右下角「打开微信通知页」悬浮胶囊（相关提醒链路本就未打通，保留只会造成误导）。后端 `remind_block` / `remind_reopen` 字段暂不删除，门禁继续看守。

### 备注

- 深色模式已实装但当前关闭（`utils/config.js` 的 `DARK_MODE_ENABLED = false`）：切换按钮与「我的」页外观卡均不渲染、渲染锁浅色，用户看不到任何变化，故未列入本版条目。
- 后台侧四轮修复（2026-10-18，均只影响网页管理后台、不影响小程序端）：① 成员使用明细查询 JOIN 后列名二义（Error 1052，选班级即报「服务内部错误」）——自建带表别名条件；② 后台刷新后保留当前页与所选班级（localStorage 三键）；③ 后台刷新闪现登录页——登录页默认隐藏 + 新增加载态 + 兜底定时器；④ 绑定页摘要行与卡片头对齐（补 `.summary` 样式）、统计工具栏改一行左右布局、修「全部」时间范围按钮失效（`0` 被 falsy 判断改回 30）。已重部署 admin-web 验证（线上 200、日志无错）。
- **2026-10-18 头像占位修复（小程序端，两次真机回归，截图量化定位）**：本版初版把 `<avatar-tag>` **自定义组件**放进了 chooseAvatar 按钮内，真机上它被渲染到按钮**右侧外面**、按钮按「内容宽 + 默认内边距」撑大、头像右移（用户第一次报「头像占位太大了」）。第一次修复（`c010544`）改为按钮内只放内置 `<image>` + 回落 `<view>`，用户复报「占位还是太大，头像要往左」——截图二次标定（464×937，卡片 x51..427 = 686rpx ⇒ 1rpx≈0.548px）证实：**卡片内容左边界 x≈68.5、头像左边界 x=137，中间 68.5px（≈125rpx）是纯卡片底色**（空区 7084 px 里 46 种颜色全为 `#e8f3ff` 系，无按钮底/描边），姓名被顶到 x≈268（≈365rpx）因此「示例成员01」折成两行。**定论：`button` 只要参与布局就必然被撑宽，与里面放什么无关。** 最终结构：`.avatar-slot`（80rpx 定宽 `position:relative`）+ 正常流里的头像图/回落色块 + **留空**的 `.avatar-btn`（`position:absolute` 铺满槽位、`padding:0`、`box-sizing:border-box`）—— 按钮脱离文档流后撑不大也推不动兄弟元素。门禁 `check-tap-layer-zindex.js` 整份重写：判据改为「button 必须留空 + 必须 absolute + 槽位必须 relative」，并升级为「共享判据 + 变异自证」6 组（含 M4 回文档流、M5 往空按钮塞 image）；全量门禁 87/87、该门禁 6/6 变异全抓；Chrome 无头 harness 叠加微信 button 默认样式后三场景 18 条断言全过（头像贴左、按钮与槽位零偏移、无描边）。头像图加载失败记 `avatarErrSrc` 回落姓氏色块，换头像后 src 变化自动恢复图片。

---

## v0.7.43 · 2026-10-16 · 对外 1.0.6.9（并入）

**主题：班费 / 团费支持辅导员 / 超管切换查看其他班级**

> 说明：本版仅扩展既有 `fee` 云函数的班级取数口径（已部署生效，`resolveClassId` 收口越权）与首页前端；不新增云函数、不新增数据表。前端需重新上传。

### 新增

- 点开**班费 / 团费**的弹层内新增「查看班级」切换条（**仅辅导员**、且其负责班级多于 1 个时显示；超管不在此列 —— 超管跨班走班级管理）：辅导员可切到其负责的其他班级查看该班班费 / 团费余额与消费明细。
- 跨班查看严格收口：后端 `fee` 云函数 5 个 action 的取班方式由 `classIdOf`（恒回本班、忽略传入班级）改为 `resolveClassId`——普通成员恒本班；辅导员仅能在 `staffClassIds` 范围内；超管任意活动班（前端未给超管开放切换条，故实际入口仅辅导员）；传入非法 / 越权班级自动回退或拒绝。消费登记、删记录、设总额、补图的「能否管理」判定仍由职位网关（`feeManager` / `feeTotalSetter`）把关，辅导员本就不具管理人身份，跨班只可读、不可改。

### 调整

- 班费 / 团费**消费明细的凭证图支持左右滑动切换**：点任意一张即进入原生预览，可直接左右滑动查看同一条记录的全部图片，无需退出后逐张重新点开。

### 修复

- 修复消费明细凭证图**预览定位不准**：点第 N 张却从第 1 张滑过去。改为**以被点击图片自身反查其在整条记录中的位置**（不再依赖嵌套列表的下标），并把 `wx.previewImage` 的 `current` 严格定位到该图 ⇒ 点哪张即直接打开哪张，可再左右滑动看其余。
- 修复辅导员**切换班级后班费 / 团费数据不变**：根因是线上 `fee` 云函数仍是旧版（`classIdOf`，忽略传入班级，恒回本班）——**已重部署（2026-10-16 20:46）**，线上现为 `resolveClassId`，切班即取对应班数据。

---

## v0.7.42 · 2026-10-15 · 对外 1.0.6.9

**主题：课表编辑与周次细节 + 值日页精简**

> 说明：本版含云函数改动（`course` / `admin-web` / `common` 等已部署生效）。前端需重新上传。门禁 **86/86 全绿**。

### 新增

- 首页「今日课次 / 明日课次」并入**本人的选修课**（仅本人可见）：今天有课的选修课出现在今日课次、明天有课的出现在明日课次，课程后带「选修」角标，与全班课区分。
- 课表页支持**直接编辑课次**：课程名称、教师、教室、上课星期、所在大节与每节值日人数均可修改保存，不必删除后重新添加。

### 调整

- 课程表页右下角加号**一律是添加个人选修课**（仅自己可见，含管理员与超管）；此前管理员点加号是新增全班课次。全班课次的增改统一由网页管理后台维护，小程序内仅支持编辑已有课次。
- 课表网格**行数随周次自适应**：平时显示五节大课，只有当某周确实排到短时课程时才多显示该行，不再出现整行空格子。
- 课次的「具体周次」支持**区间写法**（如 `6-13`），此前区间写法只取到起始周、其余周不显示该课次。
- 短时课程与既有大节**时间重叠**时归入那一节（如 45 分钟的「书香校园」并入第 4 / 3 / 1 节），一格显示两门课属预期表现。
- 值日页移除每天下方的「+ 加值日生」快捷入口，需要补人时使用每行右侧的「调整」。

### 修复

- 班费弹层移除与标题重复的「仅查看，无法修改或删除」灰底横幅（弹层标题已注明身份，权限口径不变）。
- 首页课次行的列表 key 由「WXML 表达式」改为 **JS 预计算字段**（`wx:key` 只接受属性名，写表达式会让渲染层报 `missing ) after argument list` 与框架内部错误；选修课的 `sessionId` 恒为 0，用前缀 `s…` / `p…` 区分两个 id 空间）。**本条属开发期自捕问题**（1.0.6.9 未上传，用户侧无感知）。

### 备注

- 深色模式已实装但当前关闭（`utils/config.js` 的 `DARK_MODE_ENABLED = false`）：切换按钮与「我的」页外观卡均不渲染、渲染锁浅色，用户看不到任何变化，故未列入本版条目。

---

## v0.7.41 · 2026-10-15 · 对外 1.0.6.8

**主题：班费 / 团费模块 + 「我的 → 更多」入口收纳**

> 说明：本版含**新增云函数 `fee`（已部署）与新增两张表 `class_fund` / `class_fund_record`（已建）**；其余为前端改动，前端需重新上传。门禁 **84/84 全绿**。

### 新增

- **班费 / 团费模块**：首页按权限展示班费卡（团费卡仅超管与班长兼团支书可见），可查看余额、总额与已消费，登记消费（金额 + 备注 + 最多 9 张凭证图片）、删除消费记录。班费管理开放给班长兼团支书 / 副班长 / 生活委员 / 超管，团费管理开放给班长兼团支书 / 超管；普通成员仅可查看班费卡，不可点开。
- 「班 / 团费总额」设置入口：**「我的 → 更多 → 班/团费总额」**，进入后用分段控件滑动切换班费 ⇄ 团费再编辑（与值日页「按日 / 按人」同一控件与动效）。班费总额由超管与生活委员设置，团费总额由超管与班长兼团支书设置。
- **「我的」页「更多」入口**：切换测试账号、班级绑定入口、AI 排班设置、手动排班四项收纳其中，管理卡更简洁。
- **审核体验入口改为超管开关**：入口位于「我的 → 审核体验入口」，超级管理员可一键开启与关闭。**开启时由系统自动随机生成一条新的仅预览口令**（旧口令当场作废），弹层里可复制用于提审；开启期间可再次查看口令。关闭后口令作废、正在体验的账号即时登出。演示身份无权操作此开关。

### 调整

- 首页「成员与分组」「发布通知」两张管理员入口卡移到「本班请假」下方。
- 首页课次行视觉：课程名称与时间 / 教室列的间距收紧、长课程名自动两行显示（超出省略）、上下靠上对齐，不再出现显示不全。

### 修复

- 设置班费 / 团费总额后，首页余额要等一段时间才更新 —— 改为进入页面即重新拉取，写操作后强制刷新。

### 备注

- 深色模式已实装但当前关闭（`utils/config.js` 的 `DARK_MODE_ENABLED = false`）：切换按钮与「我的」页外观卡均不渲染、渲染锁浅色，用户看不到任何变化，故未列入本版条目。

---

## v0.7.40 · 2026-10-14 · 对外 1.0.6.7

**主题：值日状态口径 + 保洁主教室 + 课表节次放开**

> 说明：本版含**云函数改动且已全部部署生效**（13 个函数；数据库新增 `class.main_room` 列并写入 示例班级A = 410，另修正 1 条课次的区间周次）。前端需重新上传。门禁 **84/84 全绿**；admin-web e2e **75 项全绿**。

### 调整

- 值日课次在**下课 10 分钟**后即标记「已值日」。此前口径是「下一节课开始才翻已完成」，最后一节兜底到 21:00 —— 下午没有课时，当天上午的课次会一路停留在「进行中」，现已按课程实际结束时间判断。
- 保洁值日的房间改为跟随班级「**主教室**」配置（周一、周三、周四、周五打扫，周二大扫除），更换主教室后课次名称与房间自动同步，历史值日记录同步显示新房间，无需重新排班。
- **大节数改为跟随班级时间设置**（不再固定 5 节），可添加 45 分钟等短时课程；课次的「每节值日人数」支持填写 **0**，表示该课次不参与值日排班。
- 课表网格的行数随周次自适应：**平时仍显示五节大课**，只有当某周确实排到了短课（如第 6 节的「书香校园」）时才多显示该行，不再出现整行空格子。
- 值日页移除每天下方的「+ 加值日生」快捷入口（手动补人的入口已由每行的「调整」承担）。
- 课次的「**具体周次**」支持区间写法（如 `6-13`），此前区间写法只取到起始周、其余周不显示该课次。
- 首页「今日课次」课程名称左对齐，长短课时不再错位；网页管理后台课程表「第 x 节」不再折行。

### 修复

- 课表详情中的「每节值日人数」按实际配置显示，设置为 0（不参与值日）的课次不再显示为 2 人。
- 网页管理后台「添加课次 / 编辑课次」的大节下拉不再固定 5 项，改为按当前班级的时间设置显示（此前即使已配置第 6 节及以后，下拉仍只有 5 项）。
- 网页管理后台保存班级配置后立即生效，无需刷新页面；编辑课次时不再出现「大节应为 1-5」而只能删除重加。

### 备注

- 深色模式已实装但当前关闭（`utils/config.js` 的 `DARK_MODE_ENABLED = false`）：切换按钮与「我的」页外观卡均不渲染、渲染锁浅色，用户看不到任何变化，故未列入本版条目。

---

## v0.7.39 · 2026-10-13 · 对外 1.0.6.5

**主题：值日卡视觉优化 + 首页请假按时段自动刷新（纯前端）**

> 说明：本版为**纯前端优化**（`pages/duty/index.{js,wxml,wxss}` + `pages/home/index.js`），云函数未改动、**无需重部署**。前端需重新上传（上传前先点一次「编译」）。门禁 **全量 83/83 全绿**（`check-leave-realtime-courseinfo.js` 扩变异覆盖时段翻面；`check-wxss` / `check-wxss-compile` / `check-wxml` / `check-tuesday-clean` 全绿）。

### 调整

- **值日卡合并行视觉优化**（`pages/duty/index.wxml` + `index.wxss` + `index.js`）：
  - 序号牌收小：`g.avatarSize` 56 → 48（序号数字字号随 `avatar-tag` 的 `FS_MAP` 同步收小，无需 `!important`）。
  - 姓名加粗放大：`.dt-nm-name` 22rpx → **26rpx**、加 `font-weight:600`、色 `#4E5969` → `#1D2129`。
  - 课次间灰色分割线：`.dt-row.merged` 取消底部线，改用 `.dt-row.merged + .dt-row.merged { border-top: 2rpx solid #E5E6EB }`，**只在相邻课次之间画**，不污染首行之上与末行（「本日 N 次值日」之前）的留白；`~` 选择器真机 fatal，故用 `+` 相邻兄弟。
  - 4 人保洁自动 2×2：合并行每人一格 `.dt-nm`（`width:96rpx` 固定宽、纵向 `flex`、内容居中），`.dt-names` 改 `flex-wrap:wrap; width:192rpx`（= 2 × 96rpx）⇒ 4 人自然 2×2，2~3 人仍并排。
  - **序号居中于姓名正上方、2/3 字姓名上下齐平**：`.dt-nm` 固定 96rpx 且内容 `align-items:center` ⇒ 序号牌与姓名共中线（序号落在姓名正上方中间），无论姓名 2 字还是 3 字，牌心恒等于格心 ⇒ 整列纵向对齐、首尾齐平；格宽 140→96rpx、两列间距收窄。

### 修复

- **首页「x 人当前请假」到点不翻面**：根因 `_scheduleLeaveWindowTimer()` 只认 12:00/18:00/00:00 三个写死边界，时段（如 19:00–20:40）起止都不在边界上 ⇒ 到点不重拉、卡片停旧值。改为候选刷新点 = 三个固定边界 ∪ 当天请假记录 `startTime`/`endTime`（零补成 `HH:MM` 后字符串比较）；`onShow` 补调一次本定时器（重拉已发生，再排下一次翻面）。其余 setTimeout 链 / 时钟比对 / 旧定时器清理逻辑未动。门禁 `check-leave-realtime-courseinfo.js` **14/14 变异全抓**。

### 门禁

- 全量 **83/83 全绿**（运行 `bash scripts/run_all_gates_bounded.sh`）。

### 说明

- **深色模式仍处于关闭状态**（`utils/config.js` 的 `DARK_MODE_ENABLED = false`）：切换按钮与外观卡均不渲染、渲染锁浅色，用户看不到任何变化，故未列入本版条目。
- **纯前端改动**：仅 `pages/duty/index.{js,wxml,wxss}`、`pages/home/index.js`；云函数本版未改、无需重部署。

---

## v0.7.38 · 2026-10-12 · 对外 1.0.6.4

**主题：小程序备案通过 —— 「关于」页展示 ICP 备案号；审核体验入口「演示身份降权」**

> 说明：本版含两项 —— ①**备案展示**（纯前端）；②**审核体验入口演示身份降权**（云函数 `member`/`class`/`auth`/`media`/`course` 需重部署）。前端需重新上传（上传前先点一次「编译」）。门禁全量 **82/82 全绿**（新增 `scripts/check-icp.js`；`check-review-demo.js` 扩到 7 组变异）。

### 新增

- **「我的 → 关于」展示 ICP 备案号**：合规要求备案号须在显著位置**真实展示**；此前「关于」页曾在 2026-09-24 因是**假占位号**（`苏ICP备00000000号-1`）被整块删除，现用真号重新挂上。
  - 备案号唯一来源 = `utils/config.js` 的 `ICP_NO`（页面只引用不硬编码，改号只需改一处）。
  - 值用**主色 + 下划线**（可点击的视觉暗示）；点击 = **复制工信部查询地址**（小程序无法 `web-view` 打开 `beian.miit.gov.cn` —— 非自有域名、配不了业务域名）。

### 安全

- **审核体验入口「演示身份降权」**（新增 `cloudfunctions/common/review-demo.js`）：审核入口绑的是 99 段**测试超管**（完整超管），口令一旦泄露即可做任何超管操作。本版给演示身份加「演示态」标记（`member.is_review_demo = 1`），演示态下**拦截「破坏性 / 授权性 / 全站性」写操作** —— 删成员 / 停用 / 解绑他人 / 授予与撤销职位 / 教职工名册 / 班级增删停用 / 绑定入口开关 / 清空通知 / 发全员公告 / 校历与调课配置 / 课表全量导入 / 撤回导入。命中即抛 `40010`，前端统一提示「演示模式：该操作不会真实执行」，**不落任何生产数据**。
  - **功能都展示（本版核心口径）**：演示身份照旧绑超管 ⇒ 前端**所有入口可见可点**，值日 / 换班、课表查看与编辑、请假登记、排班、通知等主功能可**完整体验**；只拦住真正碰生产数据的破坏性动作 —— 降权但不缺功能。
  - 拦截清单唯一真源 = `common/review-demo.js` 的 `DENY_ACTIONS`（`check-review-demo.js` 逐条钉死）。

### 说明

- **深色模式仍处于关闭状态**（`utils/config.js` 的 `DARK_MODE_ENABLED = false`）：切换按钮与外观卡均不渲染、渲染锁浅色，用户看不到任何变化，故未列入本版条目。
- **本版改动了审核体验入口机制**（新增演示态标记 + 破坏性动作拦截）。**再次提审前**需重新开启体验入口、**换新口令**，并给演示账号置 `is_review_demo = 1`；审核通过后关闭时一并清零（见 `outputs/v1.0.6.4-更新说明.md` 的开启/关闭 SQL）。

---

## v0.7.37 · 2026-10-11 · 对外 1.0.6.3

**主题：整改微信审核「存在登录受限问题」—— 首页新增审核体验入口；含 1.0.6.2 两处热修**

> 说明：本版为**审核合规整改版**。`auth` 云函数**已部署**，`class` 表已加两列并开启开关（备份表 `bak_class_pre_reviewdemo_20261011`）；前端需重新上传（上传前先点一次「编译」）。门禁 **全量 80/80 全绿**（新增 `scripts/check-review-demo.js`，含 4 组变异自证）。

### 新增

- **首页「审核体验入口」**：微信审核驳回「存在登录受限问题」（运营规范 3.3.3，2026-10-11 实拍）。常规绑定是**三步**（班级口令 → 名单选人 → 学号后 4 位），审核员没有口令、名单里也根本没有他的名字，**仅在首页加一个口令输入框并不能解决问题**。故新增一条**一键直达**旁路：凭审核口令绑定到 99 段测试超管（库里唯一 `role=ADMIN + is_super=1` 的测试账号），体验完整功能。
  - 入口由 `login` 下发的**布尔位** `config.reviewDemo` 控制，开关关闭时**整块不渲染**，审核员看到的是干净的口令页。
  - 口令**永不回传前端**；由超管填进 mp 后台「审核备注」，审核员在小程序里手输。
  - 口令与开关落 `class.review_demo_code` / `review_demo_on`（DDL 默认 0/空 = 关闭）—— 审核通过后一条 UPDATE 即关，**不必重新部署云函数**。

### 修复（同版带入 1.0.6.2）

- **值日页「已结束」入口经常失效、且进入时默认显示第 1 周**；**首页请假弹层把多天假误标「已过时段」**（详见 v0.7.36）。

### 门禁

- 全量 **80/80 全绿**。新增 `scripts/check-review-demo.js`：钉死「口令永不回传前端 / 开关默认关闭 / 绑定目标锁死 `is_super=1` / 绝不顶掉真人绑定 / 恒定时间比较」，4 组变异（去掉 is_super 锁、login 回传口令、前端去掉 `wx:if`、去掉真人保护）全部被抓。
- `scripts/check-test-account-hidden.js` 新增白名单条目：`auth.reviewDemo` 是唯一一条「按测试段反查身份」的 SQL（取的是自己要冒充的账号，不是给用户看的人员列表）。

### 说明

- 审核通过后**必须**关闭体验入口并清掉演示身份，否则等于留了一个公开的超级管理员通道：
  `UPDATE class SET review_demo_on = 0, review_demo_code = '' WHERE id = 3;` 且 `UPDATE member SET openid = NULL WHERE id = 69;`
- **深色模式已实装但当前关闭**（`utils/config.js` 的 `DARK_MODE_ENABLED = false`）：切换按钮与「我的」页外观卡均不渲染、渲染锁浅色，用户看不到任何变化，故未列入本版条目。

---

## v0.7.36 · 2026-10-10 · 对外 1.0.6.2

**主题：纯前端热修 —— 值日页「已结束」入口失效 + 默认显示第 1 周；首页请假「已过时段」把多天假误标**

> 说明：本版为**热修小补丁**（三段式 1.0.6.2），**仅前端改动**（`pages/duty/index.js` / `pages/home/index.js`），云函数无需重部署。前端需重新上传（上传前先点一次「编译」）。门禁 **全量 79/79 全绿**（`run_all_gates.sh` 实测 通过=79 失败=0；新增 `check-duty-week-sync.js`；`check-leave-realtime-courseinfo.js` 加 M15 变异）。

### 修复

- **值日页「已结束」入口经常失效、且进入时默认显示第 1 周**：根因 `App.onLaunch` 的 `_bootstrap()`（`api.login()`）异步写入 `globalData.config.currentWeek` 晚于 Tab 页 `onLoad`，页面读到 `null` 把 `week/current` 兜底成 `1` 且 `onShow` 从不重读 → 永远停在「week=1，current=真实周」。新增 `_syncWeek()`：每次 `onShow` 把 `current` 纠回真实当前周、未手动切周时把 `week` 也纠回并强刷；手动切周置 `_weekManual` 保留用户选择；冷启动极端场景在 `app.ready()` 补纠回。「已结束 N 天」入口（依赖 `pastDays`）恢复随真实当前周显隐。门禁 `check-duty-week-sync.js` 13 项 + 变异自证全绿。
- **首页请假弹层把多天假误标「已过时段」**：根因 `home/index.js` 的 `markOver` 只比 `util.clockNow()` 与 `[startTime,endTime]`、丢了日期区间，多天假（如 10-10~10-11 每天 13:00-18:00）在 10-10 晚 23:44 就被标已过。改为按 `endDate` 收口：「已过时段」= 该请假不再有任何未来时段（`today<endDate`→否；`today>endDate`→是；`today===endDate` 且整天假→否；`today===endDate` 且有时段→过 `endTime` 才算）。影响面：`over` 只驱动「已过时段」徽标，课堂情况缺席判定走独立 `overlap`（不受影响）。门禁 `check-leave-realtime-courseinfo.js` 加 M15 变异锁住，14/14 变异全抓。

### 说明

- **纯前端改动**：仅 `pages/duty/index.js`、`pages/home/index.js`（对应 wxml 无改动）；云函数本版未改、无需重部署。
- **前端需重新上传**：微信开发者工具打开仓库根目录 → 先点「编译」→ 再点「上传」。
- **数据侧无需用户操作**：本版无表结构变更、无云函数改动。
- ⚠️ **遗留**：深色模式已实装但当前关闭（`utils/config.js` 的 `DARK_MODE_ENABLED = false`），恢复前须先完成页面 wxss 硬编码色值 → `var(--token)` 迁移。

---

## v0.7.34 · 2026-10-10 · 网页管理后台（超管）

**主题：新增面向超级管理员的网页管理后台 —— 课程表 / 成员 / 账号班级 / 系统配置 / 操作审计**

> 说明：本项为**独立新增**，不影响小程序端（小程序代码零改动）。后台为**单个 HTTP 云函数同源托管**页面与接口，访问地址 `https://<YOUR_ENV_ID>-1306168169.ap-shanghai.app.tcloudbase.com/admin`。门禁 **75/75 全绿**（新增「课表导入路径零 DDL」门禁），后台 e2e **43/43 全绿**。

### 新增

- **网页管理后台（仅超级管理员可用）**：以网页形式管理课程表、成员、账号班级与系统配置，并留存完整操作审计。入口与操作说明见 `docs/网页管理后台-使用说明.md`。
- **登录与权限**：独立后台账号（口令采用 scrypt 加盐哈希），登录态经服务端会话表管理，可即时吊销；连续登录失败 8 次锁定 15 分钟，会话 12 小时滑动续期。**权限以成员的超管标记与状态为唯一依据**，后台账号被降权或停用后会话立即失效。
- **跨班管理**：小程序端超管为其他班做课表操作时会写入本人班级，网页后台不受此限制，可按班级独立设置与导入课表。
- **课表导入**：支持表格导入，提供「先预览影响范围再确认」两步操作，导入前自动备份原课次与课程，导入内容有变化时该班已发布周次自动退回草稿。
- **操作审计**：记录每一次写操作的模块、对象、结果与来源地址。

### 修复

- **后台登录异常**：修复首次部署后登录持续报错的问题（云函数缺少数据库连接环境变量），部署流程已改为自动注入且不在代码库中留存口令。
- **课表导入无法完成**：导入前的自动备份原需建表权限，而应用数据库账号仅有读写权限，导致导入失败。改为写入预置的备份表，备份改为按批次累积并可直接按批次回滚。

### 已知待办

- 示例班级A A 组未来周次值日（18 条）在验证过程中被清除，需在小程序端使用「一键生成」按轮转规则补齐。课表本身与发布状态已完整还原。

---

## v0.7.35 · 2026-10-10 · 网页管理后台「点登录没反应」线上故障修复

**主题：修复后台登录按钮完全无响应 —— 静态资源与 API 丢失 `/admin` 前缀导致 JS 未执行**

### 修复

- **登录按钮点击无任何响应**：后台页面把 JS/CSS 写成了根路径 `/app.js`、`/admin.css`，  
  而 CloudBase HTTP 云函数配置了 `gatewayPath="/admin"`，**网关只转发 `/admin` 前缀的路径**  
  （实测 `/admin/app.js` 返回 200，而 `/app.js`、`/admin.css` 返回 404）。  
  两个资源全 404 ⇒ `app.js` 未执行 ⇒ 登录表单的 `submit` 事件未绑定  
  ⇒ 点击退化为浏览器原生表单 GET 提交，页面原地刷新、无任何提示。  
  现已统一为带 `/admin` 前缀的引用，且前缀从页面地址**运行时推导**（同时兼容本地调试）。
- **口令被拼进 URL**：上述退化行为会把 `?username=…&password=…` 写入地址栏并落入浏览器历史记录，  
  修复后不再发生（线上验证已加断言长期看住）。
- **资源 404 被首页 HTML 冒充**：静态路由找不到文件时会落到页面兜底，  
  导致浏览器报 `Unexpected token '<'`。现在资源类请求**原样返回 404**，不再被首页糊弄。

### 变更

- 后台本地 e2e 改为从 `/admin` 路径进入，与线上路径形态保持一致；  
  此前的 e2e 跑在根路径，**测不到网关前缀这一层**，是本次故障能带着全绿测试发布出去的原因。
- 新增线上真机验证脚本，部署后可直接验证「点登录是否真的发出请求」。
- 新增门禁 31 项（含 6 组变异自证）看住网关前缀；门禁总数 75 → **76**，全绿。

---

## v0.7.33 · 2026-10-09 · 对外 1.0.6.1

**主题：课堂情况（班长一键发群）+ 已撤销请假可删除 + 课表多班查看与分组体验 + 人员搜索与状态口径修正**

> 说明：本版为**热修 + 新功能混合**（1.0.6.1 为三段热修号）。云端 `duty`、`adjust` 两个云函数**已部署**（部署前线上包与改前基线逐字比对，确认无他人热修；部署后下载包逐行核验一致）。**前端需重新上传**（上传前先点一次「编译」）。门禁 **73/73 全绿**（新增 4 个门禁：课堂情况实到人数、课堂情况实时口径、删除已撤销请假、请假中标签实时口径）。

### 修复

- **「我的」页点头像换微信头像报错红屏**：`chooseAvatar:fail api scope is not declared in the privacy agreement` —— 隐私接口检查在微信侧完成，失败**到不了** `onChooseAvatar`。①代码给 avatar-btn 补 `binderror` 兜底（转友好 toast，不再红屏）；②**需在小程序后台《用户隐私保护指引》声明「微信头像」**（平台配置，代码无法替代），声明生效后才能正常拉起选头像面板。第 73 门禁补 M5 变异钉住 binderror 兜底。
- **课表页每次切 Tab 都刷新闪烁**：根因 `onShow` 每次都重拉班级列表 + 云端课表真源，且 `_afterClassPicked` 先 `loading:true` 清空网格再重渲染。改为「已启动且班级 / 身份未变」时**本地即时渲染 + 后台静默同步**——切 Tab 直接读本地 Storage 出图（不进 loading、不重拉班级列表），云端同步在后台静默完成、回来再刷新；仅首次加载 / 切班 / 身份变化才显示 loading 并重拉。
- **辅导员查看含 A/B 组的班级（如 示例班级B）课表只显示一半**：根因 `viewGroup` 默认 `'A'`，`_filterByGroup` 把 B 组课次整组滤掉。新增「全部」分组视图（`viewGroup='ALL'` = 全体课 + A 组 + B 组全显示），无 A/B 分组的账号（辅导员等）默认看全部；fab 菜单新增「全部」选项（仅辅导员 / 超管可见），按钮文案随视图变化。有分组的账号则默认看本组（见上一条）。门禁 73/73 全绿。
- **课程表默认查看自己所在的组**：打开课表默认按本人所属分组过滤——A 组同学默认见 A 组课、B 组默认见 B 组（此前对辅导员/超管一律默认「全部」，与「默认看本组」口径不符）。仅当本人没有 A/B 分组（辅导员 / 超管无组标记）时才默认「全部」，以保证辅导员查看多组班级（如 示例班级B）时不会「只显示一半」。手动选过分组后不再被默认值覆盖。
- **切班条（切换查看其他班课表）按账号收窄**：账号持有者明确「本人真实超管账号只需看本班，不需要切换其他班」。改为切班条仅对「辅导员」与「超管且处于切换测试账号态（含测试超管）」展示；真实超管（本人、未切换）与学生一律隐藏、锁定本班。实现上新增长字段 `showClassSwitch = isCounselor || (isSuper && switched)`（switched = `app.globalData.switched`），**仅用于切班条 `wx:if`**；`canSwitchClass`（周次条 / fab 菜单 / 空态 / 值日名单）仍按 `isCounselor || isSuper` 放开，保证真实超管看本班时功能完整。后端切换能力（resolveClassId / onTimetableClass）未删。门禁 73/73 全绿。

### 新增

- **课堂情况一键发群（班长 / 副班长 / 超管）**：点击首页「今日课次」任意一行，弹出一段可直接复制发群的文本，含班级全称、课程、教师、应到 / 实到人数、课堂情况，以及每位请假同学的「学号+姓名+请假」明细。
- **删除已撤销的请假记录**：请假登记弹层的「历史」中，已撤销的记录行尾新增「删除」按钮，可清除该条记录及其假条照片。**该操作不可恢复**，需二次确认；仅超管与班委可用。
- **辅导员 / 超管可切换查看其他班级的课表**：课表页顶部新增班级切换标签（复用值日页班级筛选样式），列出当前账号绑定的全部班级（`class.list` 已按 `staff_class` 过滤），点击即切换并重新拉取该班课表真源。后端 `course.allSessions` / `course.listWeek` 改为按 `guard.resolveClassId` 取班级（普通学生恒本班、不可越权；辅导员仅可见绑定范围内的班；超管可见全部启用班）。`data/timetable.js` 改为按班级隔离本地缓存并按各班学期配置渲染，互不影响。

### 调整

- **课堂情况的「实到」按本节课时段计算**：只要请假时段与本节课的上课时段有交集即计入该节课缺勤，上午的请假在下午查看该节课时不再被漏计。
- **「请假中」状态改按当前时刻判断**：上午的请假到了下午显示为已结束，不再整天标注「请假中」；历史记录中的状态与之保持一致。
- **请假历史筛选支持按数字序号搜索**：搜索「1」与搜索「01」等效，可直接定位 1 号同学。

### 修复

- **课堂情况未显示班级名称与学号**：文本首行班级全称取不到值时显示为占位文字；请假明细行仅显示姓名、缺少完整学号。
- **请假状态与在位统计口径不一致**：同一页面上「在位统计」按实时判断而行尾标签按日期判断，导致同一名同学两处显示矛盾。
- **已撤销的请假仍影响课堂情况的实到人数**：已撤销的记录本不应计入，但此前会被误算为缺勤。
- **注释内的标记导致真机编译失败**：一处代码注释中写入了注释的结束标记，使真机编译报错。
- **课表页 `onShow` 因辅导员/超管切班逻辑引用未初始化变量而白屏**：`applyAuth` 的对象字面量在 `patch` 完成初始化前引用了它自身（`canSwitchClass: !!(firstCounselor || patch.isSuper)`），触发 TDZ 异常，课表页打开即崩溃。改为直接读取 `app.isSuper()`。
- **课表页切班标签入场动画档位不连续**：班级切换标签沿用 `st-item st-1` 与周次条重复，导致 Tab 入场错峰序列出现 `1,1,2`。改为 `st-2`（课表主体为 `st-3`），错峰恢复连续。
- **其他班级学生课表页误显示「课表待接入教务系统」**：页面此前把「本班有没有课表」写死为「是否默认课表班」，示例班级B导入课表后其学生仍被拦截进空态。现改为学生与辅导员/超管统一走「班级列表 → 云端同步」，该班有没有课表由云端同步结果决定（空列表才显示空态）；同步请求加令牌，防止快速切换班级时旧响应把旧班课次写进新班缓存。

### 说明

- **云端已部署 `duty` 与 `adjust`**，其余云函数本版未改动、无需重部署。
- **前端需重新上传**：微信开发者工具打开仓库根目录 → 先点「编译」→ 再点「上传」。
- **数据侧无需用户操作**：本版无表结构变更。
- **「课堂情况」仅班委 / 超管可见入口**：辅导员与普通同学点课次行不弹出该弹层（与既有权限口径一致）。
- ⚠️ **遗留**：深色模式已实装但当前关闭（`utils/config.js` 的 `DARK_MODE_ENABLED = false`），恢复前须先完成页面 wxss 硬编码色值 → `var(--token)` 迁移。

---

## v0.7.31 · 2026-10-08 · 对外 1.0.5.2

**主题：值日轮转重构（显式游标 + 落后组优先 + 只补空缺）+ 课表真源统一 + 调休周排序修复 + 主题发白修复**

> 说明：本版为**修复与调整版**。云端 **12 个云函数已全量重部署三轮**（`common/guard.js` / `common/round-robin.js` / `common/week.js` 三次真源改动），每次部署后 12 份线上包逐字复核一致；**本次发版无需再部署任何云函数**。前端改动**尚未上传**，需在微信开发者工具「上传」小程序代码（上传前先点一次「编译」）。门禁 **64/64 全绿**（含 WXSS 真编译 29 个文件）。⚠️ 中间态功能已回退、不在本版：课表页「4 步调课向导」已回退为分段标签形态；「个人课表独立页」已回退为仅保留全班课表；「青果课表导入 / 课表申请适配」入口已随课表页回退下线（云端能力仍在）。

### 新增

- **首页「今日课次」已下课的课整行置灰**并降透明度，随时间自动翻转，无需手动刷新。
- **本周值日页顶部新增「已结束 N 天」入口**：本周内早于今天的日子收进底部弹层查看，不再占用主列表；查看历史周时不折叠。
- **值日支持「指定不参与轮转」的成员**：名册标记后，自动排班、AI 排班、手动排班、换班候选人池均跳过该人。

### 调整

- **值日轮转改用独立的显式轮转游标**记录进度，不再以「个人累计值日次数」推算轮转位置；周次之间保存独立快照，中途切换周次不会打乱排班。
- **全体课的值日分配改为「落后组优先」**：某一组序号落后于另一组时，全体课优先安排落后组，使两组序号自动追平；一组已回绕时保留交替分配。
- **一键生成只补空缺**：已手动排满的课次不再追加人员，仅对未满的课次按差额补齐；手动排过的人计入本轮已排，同周内不会被重复排到其他课次。手动排班、AI 排班、周日自动生成三条链路口径统一。
- **换班不再改动值日统计**：换班后只更新「最近值日」日期，被换入 / 换出两人的值日次数与轮转位置均不变动。
- **请假不再自动调整值日**：排班时不再自动跳过请假的同学，请假后由本人申请换班处理。
- **课表以云端数据为唯一来源**，本地仅作断网兜底；班级发布课表或导入课表后，课程表页随之刷新，不再长期显示旧快照。
- **教室名称统一简写**（如「3号教学楼213」显示为「3号楼213」，去掉括号内的说明文字），课程表、首页课次、值日页三处一致。
- **课程表不再显示「打扫410」等保洁类课次**（保洁课次与值日安排不受影响）。
- **值日不安排指定成员后**，该成员仍正常出现在成员名单与班级页。

### 修复

- **辅导员点击「各班请假人数」中的班级提示「名单加载失败」**：改为走已上线的按班名单接口，A/B 分组名单正常展示。
- **各班列表排序不生效**：统一按「小教 → 英语 → 商务英语」的专业顺序、组内按班级编号升序排列；请假人数卡片、发通知选班、班级管理、值日教职工筛选、导入名单选班五处顺序一致。
- **撤回发布被「已超过 24 小时」卡死**：移除 24 小时时长限制，仅保留「本周已开始不能撤回」与重复撤回的幂等保护。
- **调休周值日顺序错乱**（国庆调休后出现 10 号、8 号、9 号的次序）：值日轮转改为按课表解析出的实际上课日期排序，一键生成、AI 排班、保洁补齐、周日自动生成四条链路顺序一致。已排错序的周次需重新生成一次。
- **首页 / 值日页多出一节课**（周四第二节同时出现 3号楼303 与 综合实验楼一区212）：修正「未指定周次」与「周次值非法」的判定语义，此前被隐藏的课次反而被判定为每周都上；多余的值日行已清理。
- **值日页与首页教室显示全称**：统一按简写规则显示。
- **第 3 周孤儿值日行**：9/29 上午第一节（29 号、31 号）在值日表里显示为空白，已重新指向等价课次。
- **调课后值日停留在旧日期**：课次挪动后值日按目标星期重新计算日期，避免出现孤儿值日；跨周搬课改为明确拦截并提示改用批量调课。
- **「按日期」调课必然失败**：走完调课流程后固定报「请选择改到星期几」（覆盖当前课表与新建课次后课表两种写入方式均同）；已按「未指定即保留原值」的口径修正。
- **AI 一键排课报「[40010] DeepSeek 返回内容为空」**：根因是所选模型为推理模型、思考过程占满输出预算导致返回空内容，已将模型改为非推理模型并将输出预算提至 8000；实测 20 个课次、40 个名额一次性通过排班校验。同时自检页面改为显示实际生效的模型，选到推理模型时当场告警。
- **淡蓝主题发白、玻璃质感消失**：主题底色补回首帧兜底，避免页面在主题类名挂载前整片纯白；玻璃拟态背后的颜色恢复。
- **「我的」页「待值日」最后才出现**：进入页面时先按上次成功的统计显示，接口返回后原位刷新；失败时保留旧值。统计按班级与成员隔离缓存，切换账号各读各的。
- **值日表数据恢复**：课表导入过程中被一并清空的值日记录已恢复至完整状态（第 3 至第 6 周排班与轮转游标一并对齐）。

### 移除

- 移除「邀请同学」页面（该页面已无任何入口进不去，属残留页面）；隐私政策中相关措辞同步调整。入班码二维码功能保留不变。

### 说明

- **云端已全部部署，本次无需再部署**。三轮全量重部署的触发点：`common/guard.js`（权限下放）、`common/round-robin.js`（轮转内核新增）、`common/week.js`（`weeks` 语义与教室简写）。
- **前端需重新上传**（本版用户可感知改动绝大多数是前端）。⚠️ 上传前先点一次「编译」—— `project.private.config.json` 优先级高于 `project.config.json`，基础库版本曾被本地覆盖，上传后仍跑旧基础库会误判「改了没生效」。
- **数据侧无需用户操作**：`timetable_apply` 表已建、课表已回退到青果导入前状态、轮转游标就位、隐藏课次与多余值日行已清理。建议对第 4、5 周点一次「一键生成」，让轮转按新游标重排。
- ⚠️ **遗留**：`miniprogram/data/timetable.js` 里仍有一份本地 `fmtRoom` 副本（与 `utils/util.js` 同源逻辑）。日后改教室简写规则时**两处都要同步改**，否则课程表页与首页 / 值日页会再次漂移。
- **深色模式已实装但当前关闭**（`utils/config.js` 的 `DARK_MODE_ENABLED = false`）：切换按钮与「我的」页外观卡均不渲染、渲染锁浅色。恢复前须先完成页面 wxss 硬编码色值 → `var(--token)` 迁移。

---

## v0.7.32 · 2026-10-08 · 对外 1.0.6

**主题：请假 v2 —— 假条图片 / 历史请假记录 / 可选时段（半天假）+ 首页两处修复**

> 说明：本版为**新功能版**。云端 `adjust`、`cron-weekly` 两个云函数**已部署**（部署前线上包与开工前基线逐字比对无热修，部署后下载包复核一致）；数据库 `leave_request` 新增 `start_time` / `end_time` / `leave_image` / `cancelled_at` 四列（已建备份表 `bak_leave_request_20261008`）。**前端需重新上传**（上传前先点一次「编译」）。门禁 **64/64 全绿**（含 WXSS 真编译与 WXML 表达式层数体检）。

### 新增

- **请假条图片**：登记请假后可补传一张假条照片，登记弹层内直接点开查看；换图会替换原图。仅班委 / 超管可上传，班委 / 超管 / 辅导员可查看。
- **历史请假记录**：请假登记弹层内新增「今日 / 历史」切换，历史按时间倒序列出本班全部请假记录，**已撤销的也列入**，并标注「进行中 / 已结束 / 已撤销 / 未开始」。
- **请假可选时段（半天假）**：登记时可指定每天的具体起止时刻（如 8:00–12:00），不填则按整天计算；同一区间内每天按同一时段生效。
- **假条到期自动清理**：请假结束次日起假条进入归档状态并显示「N 天后清除」倒计时，满 7 日后由系统自动清除；撤销的假条同样按 7 日清除。


### 调整
- **在位统计改按当前时刻计算**：只统计此刻真在请假时段内的人，半天假时段过后不再计入在位统计。
- **辅导员「各班请假人数」同步按当前时刻统计**；弹层「今日请假 · N 人」与名单行数保持同源，数字恒等于名单条数。

### 修复
- **首页请假卡「查看名单」点击无反应**：此前仅「N 人请假」可点，整卡现已可点击打开同一名单。
- **首页「查看班级」卡片缺少入场动画**：该卡此前不参与逐级上浮，与其他卡片不一致，已补齐。

### 说明
- **云端已部署 `adjust` 与 `cron-weekly`**，其余云函数本版未改动、无需重部署。
- **前端需重新上传**：微信开发者工具打开仓库根目录 → 先点「编译」→ 再点「上传」。
- **数据侧无需用户操作**：新列已加好，历史数据保持原样（整天假时段为空，等同于全天）。
- **排班规则未改动**：登记请假仍按现有规则自动标记区间内的值日，撤销后自动恢复；排班不跳过请假者。
- ⚠️ **遗留一**：**深色模式已实装但当前关闭**（`utils/config.js` 的 `DARK_MODE_ENABLED = false`）：切换按钮与「我的」页外观卡均不渲染、渲染锁浅色。恢复前须先完成页面 wxss 硬编码色值 → `var(--token)` 迁移。
- ⚠️ **遗留二**：`miniprogram/data/timetable.js` 里仍有一份本地 `fmtRoom` 副本（与 `utils/util.js` 同源逻辑）。日后改教室简写规则时**两处都要同步改**，否则课程表页与首页 / 值日页会再次漂移。

---

## v0.7.30 · 2026-09-29 · 对外 1.0.5（首版 + 追加三项，同号不 bump）
**主题：班委请假登记 + 在位统计（新功能）+ 三项体验修复（安卓底栏贴底 / 添加值日弹层不能滚 / 待值日数字对不上）+ 追加三项（首页请假人数卡片 / 辅导员班级页隐藏在位仅显请假人数 / 请假登记选人改头像网格）**

> 说明：本版为**新功能版**。首版后端 **12 个云函数已部署**、下载回填 `diff` **12/12 一致**；**追加四项搭车同号不 bump**（更新说明与提审 / 公告条目由 5 条扩到 9 条）。追加批次改动 `adjust` 新增 `leaveSummary` 路由 + `common/guard.js` 已 `sync-common` 同步 → **12 个云函数需重新部署**（流程见 `scripts/deploy.md` §2.1b）；前端待用户在微信开发者工具上传后，「关于」页与「发送更新公告」统一显示 **1.0.5**。门禁 **52/52 全绿**（含 WXSS 真编译 28 个文件）。

### 新增
- **班委请假登记**（「成员与分组」页）：班委 / 超管可为同学**按日期区间**登记请假（起止日期 + 选人，支持搜索）；区间内**已排的值日自动标记为「已请假」**，后续 AI 排班与手动加人也会自动跳过；登记错了可**撤销**，撤销时把该区间内被标记的值日恢复为待值日。
- **在位人数统计**：该页顶部新增一行「**请假人数 / A组在位 / B组在位 / 全体在位**」（按**今天**计算；在位 = 名册人数 − 当天请假人数）；名单里当天请假中的同学会带一个橙色的「请假中」标签。
- **首页请假人数卡片（追加）**：班委 / 超管的主页新增请假人数卡片，显示**本班当日请假人数**，点击弹出按 A/B 组分列的请假名单并可**撤销**；**辅导员**主页显示所带各班的**总请假人数**（不展示在位细节），点击查看只读名单（无撤销）。
- **辅导员班级视图精简（追加）**：辅导员进入具体班级的成员与分组页，**仅展示请假人数、不展示在位统计**，查看名单为只读（登记权仍在班委 / 超管）。
- **请假登记选人改头像网格（追加）**：「成员与分组」页请假登记的选人列表由「一人一行」改为**头像网格图标形式**（每行 4 个），更紧凑、更易点选。
- **「成员与分组」顶部重做（追加续）**：顶部统计收进一张**玻璃卡片**，分「名册概览」（总人数 / A组 / B组 / 已绑定）与「今日在位」（请假人数 / A组在位 / B组在位 / 全体在位）两组；搜索**独占一行**，添加 / 导入名单 / 请假改为**整行平分**按钮，与全站玻璃语言统一。

### 新增
- **弹层支持「下拉关闭」（追加续七）**：所有底部弹层现在都能**按住标题栏往下拖**关掉 —— 顶部有拖动指示条，向下完全跟手（松手按「拖过面板一半」或「快速下滑」判定关闭，否则弹回），向上拖有阻尼回弹，背景遮罩跟着拖动一起变淡；拖动中按住可随时接住继续拖。带表单 / 日期选择的弹层（如请假登记）已保留不动它的开关。同时把「值日详情」那套**独立弹层实现并入通用弹层**，全站只留一套。

### 新增
- **所有可滚动列表页的 iOS 式 overscroll 弹性拉伸 + 下拉刷新（追加续十）**：列表滚到顶 / 底再继续拉时，内容跟随手指继续位移，但按**指数衰减**越拉越沉（最多拉出 120px，绝不 1:1 跟手）；下拉时卡片容器做轻微 `scaleY` 拉伸（`transform-origin: top center`，最大 1.03），卡片位移约为手指位移的 0.6 倍（阻尼差，做出「有重量、被慢慢拉出」的手感）；松手把速度带入 **spring 回弹归位**（非固定时长匀速）。滚到底对称处理。拉过刷新阈值（60px）时，在拉伸出的空间里显示刷新指示，松手触发对应的列表**真实重载**（首页今日课次 / 值日周表 / 我的统计 / 绑定页名单 / 弹层列表），刷新完成后再收起。只在 `scrollTop===0` 或已滚到底时接管，正常滚动完全不受影响；刷新进行中不再叠加拉伸。覆盖页：首页 / 值日 / 我的 / 绑定（成员名单）/ 全部底部弹层（含拖拽关闭的弹层）。

### 修复
- **Tab 切换入场动画「几乎一起出现 / 个别卡片晚出现」**：错峰 20→**36ms**（回访 26ms），让「一片片来」看得出来；并新增**「就绪后统一播」**——未就绪时块先透明，等「身份 + 首屏数据」就绪（或 400ms 兜底）再统一按序开播，治「本班请假 / 我的·本学期统计」这类**异步门控**卡片首屏不在 DOM、独自晚出现。四个 tab 页统一。
- **首页请假卡不更新 / 点「查看名单」无反应**：根因是首页调用的 `leaveSummary`（追加新增路由）**未真正上线**（线上 `adjust` 仍是旧版），调用失败又被静默吞掉 → 卡片回落成「本班请假 / 0」。**修**：① 本班卡改用**已上线的 `leaveBoard`**（与「成员与分组」同源，不再依赖新路由）；② 主动动作（查看名单 / 登记 / 撤销）失败改为**可见提示**。辅导员「各班总数」卡仍走 `leaveSummary`，需后端真正更新 `adjust` 后生效。
- **「本班请假」仍晚出现 / 点开弹层慢 /「我的」切换账号弹层慢（追加续四）**：① **身份落本地缓存**（`{profile,switched}`，启动同步读回）→ 首屏就知道该不该显示这张卡 → 卡片**首帧即参与入场动画**（不再等身份回来才创建）；②③ 改为**点击立即开弹层**（用已拉到的名单 / 进页面预取的测试账号），不再等一次网络请求，弹层内先显示「加载中…」。
- **「成员与分组」两排按钮太近（追加续四）**：操作按钮行与筛选胶囊的间隔由 8rpx 加到 **28rpx**。
- **跨班查看「请假人数」串号（追加续五 · 真 bug）**：超级管理员查看**别的班**时，「请假人数」显示的却是**自己班（示例班级A）**的数。根因：云端 `adjust.leaveBoard` 仍是**用 `classIdOf`（忽略传入班级、恒取调用者自己的班）**的旧版 —— 仓库里早已改用 `resolveClassId`，**重部署追加批次即修好**；并**新增门禁**：查看类路由必须用 `resolveClassId`、禁止 `classIdOf`（含变异自证）。另**前端加了一层兜底**（追加续八）：成员与分组页用**本班名单交叉过滤**后端返回的请假行（只留本班的人，并按过滤后的行重算人数），**即便线上仍是旧版，该页也不再串**（含点开的「请假登记」名单）。
- **「成员与分组」进页面加载慢（追加续五）**：过去进页面一次并发 5 个云函数请求；其中「导入名单」用的两次（班级列表 / 撤回导入）改为**打开弹层时才拉**（首屏降到 2~3）；成员名单加**内存缓存 + 后台刷新**，同班回访秒开。
- **首页「今日/明日课次」串班（追加续六）**：查看别的班时，首页课次显示的是 示例班级A 的 —— 根因是聚合接口取课次的 SQL **漏了按班级过滤**，把各班课表混在一起返回（当时只有 示例班级A 有课）。已补上班级过滤（并让调课数据也按班读取），另**新增第 51 个门禁**守护「列课次必须按班过滤」，防止再漏。
- **设置班委后对方手机看不到班委专属按钮（追加续六）**：过去只在「回到前台」时才重校身份，切 tab 不触发 —— 对方不杀进程就一直是旧权限。现在**四个 tab 页切换时也会重校身份**，一变就自动刷新；同设备上改完职位则**立即**刷新首页。
- **安卓手机底部导航栏紧贴屏幕底**：底栏的底部留白此前只取系统安全区 —— iPhone（Home Indicator）≈34px 所以有留白，安卓为 0 所以紧贴屏幕底。现改为「无安全区时兜底 32px」，**安卓与 iPhone 观感一致，iPhone 完全不动**；配套的悬浮按钮 / 页脚让位值同步抬高。
- **「手动排班 → 添加值日」弹层无法上下滑动**：弹层的内联样式拼接漏了一个分号，使 `height` 与胶囊安全上限粘成一条非法声明、**整条被丢弃** ⇒ 四个固定高度的弹层（添加值日 / AI 生成 / 导入名单 / 加值日生）高度失控、长列表滚不动。已修好并加门禁守护。
- **「我的」页「待值日 / 已结束」数字与弹层明细对不上**（截图里显示「待值日 4 / 已结束 0」，弹层却是 3 / 1）：顶部数字过去是直接数数据库里那个「恒为待值日」的状态列，而弹层是按时点实时推导的 —— 两套口径。现在两者**同源**，数字与明细永远一致。

### 说明
- **多班隐患顺带修掉**：本人请假写入时漏了班级字段（靠数据库默认值蒙对，只有 示例班级A正确），其它班一旦启用就会「请假了照样被排到值日」；已补。另修「撤销一条请假会把同一天另一条请假的效力一起抹掉」的隐患。
- **后端部署（首版已部署；追加批次待重部署）**：首版 `auth` / `schedule` / `adjust` / `member` / `class` / `course` / `duty` / `export` / `media` / `cron-weekly` / `audit-receiver` / `poster` 共 **12 个**（`common/guard.js` 改了，全部依赖它的函数都要重部署）；部署前下载线上版与改动前基线比对（差异仅为「线上更早的草稿状态机」，被本版完整覆盖，无热修丢失），部署后回填 `diff` **12/12 一致**。**追加三项**改动 `adjust` 新增 `leaveSummary` 路由 + `common/guard.js` 已 `sync-common` 同步 → 同样需**全量重部署 12 个**（⚠️ 部署清单务必含 `poster`，首版曾漏）；流程见 `scripts/deploy.md` §2.1b。
- **门禁 50/50 → 52/52**：新增第 48（WXML 内联 style 拼接）、第 49（值日统计同源）、第 50（请假登记权限与多班隔离）三条；`check-tabbar-liquid` 扩展「无安全区兜底留白」一段；追加四项后全量门禁 **52/52 全绿**（含 WXSS 真编译 28 个文件，新增 `home`/`roster` 的 `lv-*` 样式补全）；本次另新增第 52 个 `check-overscroll.js`（列表 overscroll 弹性 + 下拉刷新，守 transform-only / 边界接管 / 速度 spring / 阻尼 0.6 / 底栏弹层复用 spring-scroll，3 组变异自证）。⚠️ 顺带纠正部署清单：原先漏了 `poster`（只列 11 个），已补齐 12 个。
- **令牌口径更正**：`app.wxss` 品牌是 **`--brand: #3370FF`（蓝）**、极光为 `135deg #EAF1FF→#DCE8FF→#F3F0FF` **蓝调**；此前记忆误记为粉紫 `#EC4899`，已更正。顶部重做**复用全局 `.card` 玻璃材质**（不自写 `backdrop-filter`，兜底由全局 `@supports not` / `prefers-reduced-transparency` 负责），重跑 `check-wxss` / `check-wxss-compile` / `check-glass` / `check-chip-anim` / `check-inline-style-join` 全过，全量仍 **50/50**。

---

## v0.7.29 · 2026-09-28 · 对外 1.0.4.4
**主题：值日体验修复 —— 课次时间统一 / 明细排序修正 / 值日状态自动变更（已值日·进行中）/ 同课次合并一行 / 换班后实时刷新**

> 说明：本版为体验修复。后端已部署 duty / schedule / adjust / export / course 五云函数（下载回填 diff 零差异核验通过）；前端待用户在微信开发者工具上传后，「关于」页与「发送更新公告」版本号统一显示 1.0.4.4。全部 47 个门禁校验通过（含 WXSS 真编译 28 个文件）。

### 修复
- **「我的」页点「待值日 / 已结束」弹层报「加载失败」**：`duty.myList` 的 SQL 误把 `kind` 当成 `duty` 表的列（写成 `d.kind`），而该列实际属于 `session` 表 → MySQL 直接抛 `1054 Unknown column 'd.kind'`，整个明细查询失败（列表空白 + 「暂无相关值日」）。改为显式 `s.kind AS sessionKind`；`duty.today` / `duty.detail` / `schedule.loadWeekDuties` 三处此前「读 `d.kind` 碰巧正确」的写法（JOIN 后结果属性名恰好是 `kind`）一并向 `s.kind AS sessionKind` 显式化，消除 `d`/`s` 列混读隐患。
- **弹层顶部被胶囊按钮遮挡**：`bottom-sheet` 面板统一增加胶囊安全上限（`max-height = 100vh − 胶囊底沿 − 12px`），「成员详情」等高面板不再顶进右上角胶囊；AI 生成 / 加值日生 / 导入名单等固定高度弹层在小屏机型上的同款隐患一并解决，取不到胶囊信息时回退原档位。
- **课次时间按 5 班统一写入**：课表大节时间改为五个班统一配置，消除班级间时间不一致导致的课次错位。
- **「我的」页值日明细排序错乱**：`duty.myList` 改为按课次（星期 / 节次）排序，明细列表与值日页顺序一致。
- **值日状态不自动变更**：新增状态机推导「已值日 / 进行中」—— 普通课次在下课后至下一节开课前进入打扫时段、到点翻转「已值日」；保洁课次 18:00 起显示「已值日」；过期日期显示「已结束」。状态纯派生、不回写库，不影响轮转游标与统计口径。

### 调整
- **值日页同课次多人合并一行**：同一节课的两 / 三人合并为一行（双 / 多名牌 + 汇总状态 pill），点整行弹出该课次成员列表，可分别点开单条操作；按人视图不受影响。
- **值日页序号牌尺寸缩小**：序号圆牌由 72rpx（36px）缩至 56rpx（28px），姓名与课次信息获得更多横向空间；「按日合并行 / 按人视图行 / 合并行成员弹层行」三处统一，同页切换视图时序号大小一致（子明细行与选人列表保持 64rpx 不变）。
- **值日页合并行左侧空位收窄**：去掉合并行名牌区多余的 24rpx 缩进，序号牌左沿由 56rpx 收到 32rpx，与「按人视图 / 子明细行 / 成员弹层」统一对齐到卡片内容左沿（同页四个视图切换不再跳位）；「本人行」蓝色竖条随之移入行左留白内（`left` 由 32rpx 改为 14rpx），不再占用内容宽度、也不被序号牌遮挡。

### 移除
- **值日页「导出」入口**：移除导出选择弹层与长图 / CSV 导出能力（值日安排以页内展示为准；`export` 云函数保留）。

### 新增
- **换班同意后实时刷新**：在「我的」页同意 / 拒绝 / 撤销换班后，置脏标记；值日页 / 首页 / 「我的」页下次 `onShow` 自动强刷，无需重进小程序。

### 说明
- **后端部署**：duty（myList 排序 + 状态机 + `sessionKind` 显式化）/ schedule（`loadWeekDuties` + `decorateDuty` 的 `sessionKind` 显式化）/ adjust / export / course 均同步 `common/week.js` 的 `effectiveStatus` 状态机；部署后下载回填 diff 零差异。本轮 myList 崩溃修复另单独重部署 duty / schedule 两函数（部署前已下载线上版与改动前基线比对，确认「仓库即真源」）。
- **门禁全绿**：47 个门禁全部通过；其中本次随改动更新的有 `check-week-swipe`（合并行成员弹层在动画容器外）、`check-scroll-lock`（page-meta 锁含 groupShow）、`check-wxml`（合并行名牌表达式去 `>`）、`check-count-align` / `check-notice`（page-meta 标志集随导出移除更新）、`check-permission-delegate`（排班入口计数随合并行「调整」入口 +1 → 6 处）；新增第 47 个 `check-duty-columns`（duty 表列名白名单，守本次 `d.kind` 事故）+ `check-clean-label` 的 kind 判据改为「锁意图（从 `s.kind AS <别名>` 解析别名再数读取点）」，换别名不误红、读错列仍翻红（5 组变异自证 5/5）。

---

## v0.7.28 · 2026-09-28 · 对外 1.0.4.3
**主题：Tab 页整页递进入场动画（封顶放宽至第 7 块）+ 「我的」页待值日 / 已结束可点开查看明细**

> 说明：本版为功能新增。两项改动均经门禁校验通过（Tab 入场动画门禁 / 滚动穿透门禁 / WXSS 真编译）。已 bump `APP_VERSION` → 1.0.4.3 并部署 `duty` 云函数（下载回填 diff 零差异核验通过）；前端待用户在微信开发者工具上传后，关于页与公告版本号统一显示 1.0.4.3。

### 新增
- **「我的」页统计可点开明细**：「待值日」「已结束」两项数字新增点击，弹出底部详情列表，逐条展示日期、时间段、课程、教室与状态标签（只读，不可点）；「本学期」保持纯展示。
- **Tab 页整页递进入场动画**：首页与「我的」页的内容块由原来仅前几块上浮，扩展为全部内容块按文档顺序递进淡入上浮；封顶档位由第 4 块放宽至第 7 块，错峰保持 20ms / 14ms，总时长 240ms → 300ms，仍在 300ms 导航预算内，层级感更明显。

### 说明
- **入场动画封顶放宽**：`utils/page-anim.js` 的 `ST_CAP` 由 4 改为 7，总时长公式自算（首次 300ms / 回访 224ms）；`app.wxss` 补 st-5 / st-6 / st-7 档位延迟规则与 reduced-motion 清零；`scripts/check-tab-enter.js` 同步放宽上限与注释。
- **首页 / 我的 / 值日页档位重排**：按文档顺序重排 `.st-item` 档位号，保证连续且封顶 st-7（值日页含三个原 st-4 块，已顺延为 st-4 / st-5 / st-6）。
- **后端新增 `duty.myList`**：按 `member_id` 查 duty 并 JOIN session / course，经临时调课解析真实节次，按 `effectiveStatus` 推导状态，`type=pending|past` 过滤，返回明细列表；`utils/api.js` 新增 `dutyMyList`。
- **门禁全绿**：Tab 入场动画门禁（封顶 st-7，首页 8 块 / 我的 5 块 / 值日 6 块序列连续）、滚动穿透门禁（新增 `dutyListShow` 已纳入 page-meta 锁）、WXSS 真编译（28 个 wxss 全部通过）均校验通过。

---

## v0.7.27 · 2026-09-28 · 对外 1.0.4.2（合并发布）
**主题：合并发布 —— 1.0.4.1 全部前端随版上传 + AI 排班设置增强（接口预设 / 拉取模型列表）+ 设置弹层按钮并排与观感修复**

> 说明：本版为**合并发布**。v0.7.26（对外 1.0.4.1）的前端改动此前一直未上传，故线上「关于」页仍显示 1.0.4、权限下放入口等亦未显形；本版**一并上传前端**，并叠加本批新增与修复。

### 新增
- **AI 排班设置支持接口预设**：「我的 → AI 排班设置」新增 DeepSeek / 智谱 GLM / 通义千问 三家一键预设，点击即填好接口地址与默认模型，之后仍可手改或由「获取」覆盖。
- **AI 排班设置支持拉取模型列表**：模型名输入框旁新增「获取」按钮，填入接口密钥后点击，即从服务商拉回可用模型列表供点选，免手敲模型名。

### 调整
- **AI 排班设置弹层按钮改为左右并排**：「测试连通」与「保存」由原来各占满一行、零间距，改为同一行内左右分布、主次分明（次要行动描边、主行动实心）。

### 修复
- **「获取」按钮文字不居中**：原按钮用行高撑高，真机文字偏位；改为 flex 双轴居中，与全局主按钮一致。
- **接口地址 / 模型名输入框文字视觉靠下**：输入框内边距写法导致输入域被下推；改为标准写法（`padding: 0 24rpx` + 固定高度居中），文字回归垂直居中。

### 说明
- **合并发布口径**：本版将 v0.7.26（1.0.4.1）的全部前端改动一并上传 —— 权限下放入口（生活委员排班 / 班长名册）、AI 自带密钥设置页、模拟态提示条、通知一次性弹窗、课表按班隔离、版本自动检测等均在本版真机可见；「关于」页版本号同步显示 1.0.4.2。
- **后端部署**：本批新增的「获取模型列表」（`schedule.aiSettingModels` + `ai-proxy.models`）已部署上线，线上实测可从 DeepSeek 真实拉回模型列表，端到端连通。
- **1.0.4 → 1.0.4.2**：内部迭代 v0.7.22 ~ v0.7.27 合并；本批涉及 `schedule` / `ai-proxy` 两云函数（已部署）+ 前端 `pages/mine` 相关文件 + 第 45 / 46 门禁（排班域路由计数随新增 action 由 20 → 21）。



---

## v0.7.26 · 2026-09-27 · 对外 1.0.4.1
**主题：本批全部内容 —— 值日轮转漏排修复（主修）+ 微信提醒字段对齐 + 测试账号切换提示条 + 通知弹窗提醒 + 值日次数口径 + 课表隔离与入口修复**

> 说明：原计划的「1.0.5」批次已取消，**本节完整覆盖 1.0.4 → 1.0.4.1 的全部变化**（内部 v0.7.25 收尾之后的改动）。

### 修复
- **值日「按序号轮转」存在漏排**（例：第 6 周未排入 1 号）：排班取人所依据的「轮转进度」计数存在**增减不对称** ——
  手工加入值日时计数加一，但取消手工值日时不予回退（仅系统自动排入的条目才回退）；调课过程中被顺带删除的值日同样不予回退。
  因此每执行一次「手工加入 → 取消」，该成员的进度即被永久多计 1，累计后被排列至队尾，导致整周未排入。
  现已修复：**值日一经取消或删除即回退进度**；同一周内反复增删亦不再累积偏差。
- **微信提醒无法送达**：值日提醒与班级通知的推送字段与微信模板的实际关键词不一致，被微信拒收
  （表现为已授权但收不到提醒）。现已按模板三格（日程主题 / 备注 / 课程名称）对齐，两路推送不再因缺字段失败。
- **课表页对辅导员误显示「切换周次 / 校历」入口**：该入口仅应出现于有课表的班级；此前判定条件遗漏一项
  （辅导员主班恰为课表班，使条件恒为真），已修复。
- **通知入口的提示位置有误**：提示语原为「我的 → 通知」，实际入口在**首页**，已更正。

### 新增
- **小程序启动时自动检查新版本**：检测到新版本即提示「立即重启」，无需等待下一次冷启动
  （此前表现为已发布但仍加载旧版本）。
- **测试账号切换提示条（模拟态护栏）**：切换身份后顶部常驻红色提示「模拟中 · 正在以 XX 的身份操作」，
  可点击「恢复本人」切回，避免以他人身份误操作。
- **发布通知支持「弹出一次性弹窗」**：发布时勾选后，接收人下次打开首页弹窗展示一次，关闭后不再提示
  （与「更新公告」为同一交互，两者互不覆盖、一次仅弹出一层）。
- **课表按班级隔离**：仅本班有课表时展示课表，其它班级显示「课表待接入教务系统」空态，不再显示他班课表。
- **值日排班权限开放至生活委员**：本班生活委员现可生成值日安排、发布与撤回发布、调整值日人员，并处理同学提交的换班申请；
  此前上述操作仅超级管理员可执行。
- **名册维护权限开放至班长**：班长现可添加成员、导入名单、调整分组，并可在导入后撤回最近一次导入；
  成员的移出与停用仍由超级管理员或辅导员执行。
- **AI 排班支持自带密钥**：具备排班权限者（超级管理员、本班生活委员）可在「我的 → AI 排班设置」中
  填写**自己**的接口地址与密钥，AI 生成值日表时使用该密钥的额度；未配置时仅超级管理员可继续使用平台密钥。
  密钥仅保存一份且**不回显**（界面只显示掩码），撤销职务不会清除，仅在该成员被移出班级时清除。

### 调整
- **「成员与分组」的值日次数改为按当前值日表实时统计**：此前采用「轮转进度」的内部计数，与值日页所示次数不一致
  （线上 60 人中 25 人不一致）；现统一以**实际在值日表中的人次**为准，已删除的值日不再计入。
- **「生活委员」「班长兼团支书」的任免收归超级管理员**：该两项职务现已关联实际操作权限，
  为避免权限被间接授予，仅超级管理员可任命或撤销；其余职务的任免维持不变（超级管理员或辅导员）。
- **名单导入限定在本班范围内**：非超级管理员、非辅导员导入名单时，仅可导入本人所属班级；
  表内属其它班级的分组将整组跳过，并在结果中列明原因，不再静默丢弃。

### 说明
- **已生成的周次无需重排**：该进度值在「全员轮转 + 每周 48 个名额」规则下本身正确，强制清零将导致下一周自 1 号重新开始。
  下次生成时名单自然接续，第 6 周遗漏的 1 号将回到名单。
- **本版发布方式**：后端（云函数）改动已在线上生效；小程序**前端改动尚未重新上传** ——
  模拟态护栏 / 一次性弹窗 / 课表隔离 / 自动检查更新 / 生活委员与班长的操作入口五项，
  以及「我的 → 关于」页的版本号，均须重新上传后在真机可见。
- **权限下放的生效时点差异（需注意）**：后端已即时生效，故在**前端重新上传之前**，
  辅导员若尝试任命或撤销「生活委员」「班长兼团支书」，将收到「该职位由超级管理员任命」的提示；
  前端重新上传后，该两项在界面中显示为不可选，此项提示不再出现。此为本版预期内的收紧，非异常。
- 1.0.4 → 1.0.4.1：前一批 **修改 29 / 新增 4 / 删除 1**（含文档；新增第 43、44 个门禁与新表 `notice_popup_seen`）；
  本批前半（权限下放）**修改 34 / 新增 1**（新增第 45 个门禁 `check-permission-delegate.js`）；
  本批后半（AI 自带密钥）新增表 `ai_setting` 与第 46 个门禁 `check-ai-proxy-guard.js`，重新部署 `schedule` / `member` / `ai-proxy` 三个云函数。
  三批均**不改动任何已有业务数据**；本批云函数共重新部署 15 次并逐项核验一致。

---

## v0.7.25 · 2026-09-27
**主题：换班申请「提醒有、列表无」根治（幽灵申请 + 跨班口径双修）+ 更新公告推送 + 成员备注独立滚动**

### 修复
- **主页提示「有 3 条换班申请待确认」、红点一直亮，但「我的 → 换班待确认」里没有记录**：两个根因都修了 ——
  ① **幽灵申请**：这 3 条申请指向的值日记录在排班重建时被删除（申请引用悬空），它们永远无法被确认，
  却一直被主页计数 —— 已把计数改为只数「值日仍存在」的申请，并把库里 3 条幽灵申请作废；
  ② **口径不一致**：主页计数是「全部班级」，待确认列表却只查「当前班级」—— 已统一为超管跨班可见，
  列表条目会带班名；确认换班也不再要求「申请所在班 = 当前所在班」。
- **成员详情的备注展示不全**：备注一多就被弹层截断。现在上方（头像 / 操作按钮 / 移出班级）固定不动，
  仅备注列表可以上下滑动，书写区固定在底部。

### 新增
- **更新公告**：超管在「我的」页新增「发送更新公告」—— 填版本号 / 标题 / 正文后发送，
  所有人下次打开小程序时主页弹窗展示一次，看过不再弹。

### 接通（v0.7.25 续 · 2026-09-27 02:4x）
- **微信通知推送接通**：通知模板 ID 已配置上线。发布通知后，点过「打开微信通知」的同学会收到微信服务通知
  （微信限制：一次授权只能推一条，属平台规则）。值日提醒（前一天晚上 21:00 / 当天早上 07:00）与通知
  现共用同一条「日程提醒」模板，字段映射已按模板的三个格子（日程主题 / 备注 / 课程名称）对齐，
  两路推送都不会再因缺字段被拒。
- **成员详情「保存备注」按钮常驻可见**：弹层底部新增固定操作条，无论备注多少条、怎么滚动，按钮都在
  弹层底部；弹层本身也加高了一档（成员详情专属），一屏能看到更多内容。

### 收尾（续 · 2026-09-27 03:xx · 清表路径级联补齐）
- **幽灵申请最后一个源头堵死**：上一轮把级联作废写进了 7/8 条删值日路径，唯独漏了「值日页清空值日表」
  （`schedule.clear` 整周删除）—— 这正是用户实测中制造悬空申请的操作。现已补齐：清空整周前先
  `UPDATE swap_request SET status='CANCELLED' WHERE ... AND duty_id IN (SELECT id FROM duty WHERE class_id=? AND week=?)`，
  与 generate / cron-weekly 同口径。**8/8 条删值日路径全部覆盖，换班申请不再因排班删除而悬空。**
- **运行时自证**：用临时数据（week 99 隔离、已清理）跑与清表完全一致的级联 SQL —— 引用待删值日的
  待确认申请被置 CANCELLED；清理后 `rawPending = validPending = 0`，计数与列表口径彻底一致。
- **「测试提醒失败」根因澄清（非代码缺陷）**：media 的 `testRemind` 字段映射 env 已正确落 thing1/thing2/thing3，
  推送三格全齐；失败是**换模板 ID 后旧的订阅授权随之失效**（微信一次性订阅绑定具体模板），需重新点
  「开启微信提醒」授权，弹窗里的「重新开启」即授权入口。已把被 `cut20` 截断的报错原文完整返回（≤200 字），
  下次失败能看到微信真实错误码。

---

## v0.7.24 · 2026-09-27
**主题：通知页两处观感缺陷修复（卡片四角灰斑 / 回收站空态图标不居中）**

### 修复
- **收到的通知卡片四个角有一块灰色**：卡片的投影被外层一个**方形**裁切容器（为了左滑时裁掉露出的删除区）整圈切掉了，
  只剩四个圆角缺口里各留一小块暗色 —— 看上去就是「卡片四角发灰」。已让裁切容器自带与卡片**同值**的圆角、并把投影改由它来画。
- **通知卡片右半边泛出一层粉**：左滑删除区（粉底）位于卡片后方，卡片改成半透明玻璃后粉底会透上来。
  已改为「手指往左带时才显形」，静止状态整块透明 —— 未左滑的卡片与原来一模一样。
- **通知回收站（空态）里的图标偏在左边**：容器原用「文字居中」的写法，而图标是一个整块的图形元素、不吃这套，
  于是图标贴左、只有下方的文字居中。已改为整列居中，图标与文字现在共用同一条中轴。
- 同族的班级列表卡片（左滑删除）一并按相同口径修正，避免两页观感不一致。

---

## v0.7.23 · 2026-09-27
**主题：值日「按序号轮转」不再从 1 号重排（第 5 周已排错的安排一并订正）**

### 修复
- **「一键生成值日表 · 按序号轮转」在第 5 周又从 1 号开始排**：生成逻辑里原有一句「全班都已经排过 → 把全班的排次清零、重新从 1 号开始」。
  但「全班都排过」并不等于「一轮刚好排满」—— 第 4 周排满 56 人之后又多排了新一轮开头的 1~8 号，此时全班标记都大于 0，
  被误判成「一轮刚排满」而清零，于是第 5 周从 1 号重排、与第 4 周**重复排了同一批人**。
  这句清零本身是多余的：轮转取人本来就「排得最少的优先」，排满一轮时自然取回序号最小的那批，不需要真的清零。
  删掉它即修复；**周日 20:00 自动生成那一路从来就没有这句**，手动生成与自动生成从此口径一致。
- **第 5 周已按错误结果生成的安排已订正**：原为 1~46 号，现改为从 **9 号接续**（9~54 号，46 人次 / 23 节课次），
  并同步校正了班级轮转进度，保证下一周继续从 55 号往后接。

---

## v0.7.22 · 2026-09-26
**主题：一键生成 50000 根治（云函数连接层加固 + 全量重部署）+ 教职工跨 5 班口径澄清 + 日期卡更圆并与星期行拉开间距 + 「我的」页通知入口下线**

### 修复
- 「一键生成值日表 · 按序号轮转」报「[50000] 服务器开小差了」：**两个根因都已修** ——
  ① 确定性根因：生成代码里 `roundFix` 变量声明在事务块内、却在事务块外被引用，导致每次生成
  「库里写入成功、响应却是失败」（修复后真机验证通过即为本条生效）；
  ② 偶发根因：云函数容器冻结期间数据库连接被静默断开（连接层加三层防御）。
  12 个云函数已全部重新部署；再出异常时超管的提示会直接带真实错误码。

### 调整
- 课程表 / 值日 / 手动排班三页顶部日期卡改为**胶囊形**（圆角拉满），日期卡与下方星期行之间加了间距。
- 「我的」页通知入口下线：通知只保留首页一处入口（含角标与缓存拉取职责一并收口到首页）。

### 澄清
- 教职工（辅导员）本就是跨班账号：绑定关系在「教职工管理」的多选绑班里维护，当前已绑全部 5 个班；各班「成员与分组」名册不包含教职工（后端口径一贯排除）。

---

## v0.7.21 · 2026-09-26
**主题：切周骨架不再闪大框 + 一键生成不再「点了没反应」+ 课表入口合并成一个按钮 + 成员详情调亮 + 三处视图切换加列表过渡**

新增
- **切视图有过渡了**：同一个列表换一种排法（值日「按日 / 按人」、课表「A 组 / B 组」、成员「全班 / 仅班委」）不再是「啪」地一下整块跳过去 —— 保留的条目自己飞到新位置（约 260ms，收尾轻微过冲），被筛掉的行**边渐隐边塌缩行高**（不留白再跳位），新出现的行从下方淡入上移。
- **普通管理员第一次能看到成员详情面板的底色了**：面板原来是灰玻璃，加上 45% 黑遮罩，合成出来就是一块暗板。现在面板底提亮到接近纯白。

调整
- **课程表的「A 组 / B 组」和「临时调课」合并成一个入口**：原来顶部一条 A/B 分段、左下角一个「临时调课」胶囊，两处各管一半。现在左下角就是一个按钮，上面写着**当前正在看的组**，点开向上展开「A 组 / B 组 / 临时调课」。顶部那条分段已移除。
- **成员详情里的姓名等三行文字提亮**（原来和灰玻璃底色几乎融在一起）。「调至 A / B 组」这类按钮**保持原样不动**。
- **切周时的等待骨架改成值日的真实版式**：原来切到下一周会先闪出三个高度不一的大空白块，很扎眼；现在的占位是「一张日期卡 + 两行头像行」，和真内容同构，数据回来时整块高度不跳。

修复
- **一键生成「点了没反应」**：点「按序号轮转」后如果确认弹窗没能弹出来（有别的弹层占着、页面正在转场等），旧代码把「你点了取消」和「弹窗根本没出来」压成了同一个「否」，调用方一律直接返回 —— 表现就是点了毫无动静、也不报错。现在这种情况会明确告诉你「弹窗没能打开，请重试」，另外加了 15 秒超时兜底，生成中再点也不会被静默卡住。
- **生成结果提示说反了**：第 4 周这种「本轮只剩 8 个人、却有 16 个名额」的情况，提示原先写「已从 1 号重新开始」，实际是**接着序号继续往下排**（49~56 排完接 01~08）。已改正措辞。

---

## v0.7.20 · 2026-09-26
**主题：分段切换改为与底栏一致的液态指示器 + 日期头改气泡箭头 + 课表左右切换有动画**

新增
- **课程表左右切换有动画了**：切上一周 / 下一周时，旧课表朝切换方向滑走、新课表从反方向滑入（约 0.4 秒），越界时播一次「到头了」的轻微回弹提示。上下周的切换不再「啪」地一下整块换掉。

调整
- **课表页的「A 组 / B 组」、值日页的「按日 / 按人」等分段切换，动画改成和底部导航栏一样**：原来只有选中项自己变白底，看着很硬；现在是一块白色胶囊在格子里**先冲过去、再弹回落位**（和底栏高亮同一个节奏），中途再点也能从当前位置接着走，不会闪回。
- **选中的那一项文字会稍微变大**：选中项字号 26 → 30rpx 并加重，切换过去变大、切走变小（格子等宽，变大不会把旁边挤开）。
- **课表 / 值日页顶部的日期头重新做版式**：去掉原来那条贯通整屏的白底横条（它把页面切成上下两半，是「丑」的主因），改成**左右两枚独立的圆形气泡箭头 + 中间一张日期卡**；日期区间放大加重升为视觉主体，下面一行是「第 N 周 · 单/双周」+ 本周圆点 + 草稿/已发布/已归档状态。箭头到第一周 / 最后一周边界时会自动压暗，按下有缩放反馈。

修复
- 无。

---

## v0.7.19 · 2026-09-26
**主题：配色回到蓝色系 + 值日页滑动阻尼手感 + 三处位置类故障修复 + 权限与跨周轮转修正**

新增
- **成员列表加载骨架屏**：进「成员与分组」时先出骨架，加载完再显示名单，不再先闪一下「没有匹配成员」。
- **值日页上下滑动手感重做**：自己实现了带物理感的滚动（边界橡皮筋回弹、松手惯性滑行、随时可按住打断），不再到顶/到底「咣」地硬停。

调整
- **配色回到原来的蓝色系**：上一版整站换成的粉紫调，按你的要求映射回原来的蓝（#3370FF 系）；**玻璃材质、大圆角、极光渐变背景这些结构保留不变**。
- **「停用 / 恢复」收紧为仅超管与辅导员可见**：普通管理员在成员列表和详情里不再看到「是否已绑定」徽标、不再看到「微信 已绑定/未绑定」，也点不到「停用」。

修复
- **一键生成跨周不接续**：清空某一周的值日后，轮转进度会被连坐清零 → 重新生成时又从 1 号开始。现在清空只回滚**那一周**的进度，跨周能正确接续（第 4 周从 49/50 号接着排）。
- **某几页顶部导航栏会被滚动带走**：导航栏被包进了带位移的滚动容器，固定定位失效。已把导航栏移出滚动容器。
- **值日页「AI 生成」等面板跑到页面上方**：同样是固定定位在滚动容器里失效，弹层随内容跑位。已把值日页全部弹层移到滚动容器外。
- **入班码生成失败（system error）**：二维码接口缺少「不校验页面存在性」参数，且两个版本的重试逻辑写反（正式版失败后体验版没机会试）。已修。
- **已绑定的人再扫码又落到口令页**：绑定页没有「已绑定」分流。现在已绑定的账号进到绑定页会直接跳回首页。
- **组件路径写错导致模拟器启动失败**：三页的星期切换组件路径指错了一层。已修正，并新增门禁防止再犯。

---

## v0.7.18 · 2026-09-26
**主题：整站重制为 Auroraqua-UI「冰态果冻」+ 主页关注收紧为仅辅导员 + 解释性文字去底色**

新增
- **整站换成 Auroraqua-UI 的「冰态果冻」视觉**：极光渐变背景（135° 粉 → 玫瑰 → 淡紫）、紫调中性阶、靛蓝文字、粉紫品牌色、**靛蓝色相的投影**（重阴影 + 大模糊，做出多层堆叠的空间感）；主按钮改成品牌渐变（紫 → 粉 → 浅粉），与参考项目一致。
- **圆角统一**：小元素 24rpx、卡片 32rpx、大面板 40rpx（原来卡片只有 12rpx，偏尖锐）；标签与按钮继续用胶囊。
- **「表面」统一成玻璃材质**：卡片、班级卡、筛选标签、周次切换条、大按钮行 —— 半透明白 + 白描边，压在极光背景上会透出底色。输入框 / 验证码格 / 复选框 / 骨架屏 / 二维码底这些**控件保持实心**（可读性与可操作性优先）。

调整
- **「关注的学生」改为仅辅导员账号可见**：超管不再显示首页这张卡，成员详情里也不再出现「固定到主页」；后端同步收紧（超管请求直接拒绝），前后端同口径。
- **解释性文字去掉背景底色，只留文字**：值日页的「仅超级管理员可操作」提示与 AI 排班说明、手动排班页说明、「我的」页解绑提示、通知页开启提示，共 5 处 —— 它们只是说明，不该长成告警卡片。

修复
- **修掉「编译 .wxss 文件错误」（真机/IDE 报错）**：批量换色脚本用 `#FFF` 做前缀匹配，把班级管理页里一处 `background: #FFF1F2;` 吃成了 `background: rgba(255,255,255,.55);1F2;` —— 多出来的残留片段让 WXSS 编译器直接报错。已修正该处（恢复成警告态的浅玫瑰底），并用**微信官方编译器**把全项目 27 个 wxss 真编译了一遍确认通过。
- **补上一道「真编译」门禁**：项目已经两次栽在「门禁全绿但编译不过」（上次是 `~` 选择器、这次是残留片段）。现在新增 `check-wxss-compile`：用开发者工具自带的官方编译器逐个真编译 wxss，并在文本层给 `check-wxss` 加了「声明里不许出现没有冒号的残留段」的兜底判据。
- **补齐非样式文件里漏改的颜色**：上一轮只换了 wxss，而头像色板与值日状态色（`utils/util.js`）、姓名牌（`avatar-tag`）、弹窗主按钮色（`dialog` / 成员 / 课表 / 班级管理）、**canvas 出图用的配色**（值日表导出、邀请同学海报）、`app.json` 与各页的窗口背景色都还是旧的蓝灰 —— 共 111 处，已全部对齐新配色（否则会「点开弹窗蹦出一个蓝按钮」）。
- **修掉一次行尾事故**：批量改色脚本把 12 个文件的行尾从 LF 变成了 CRLF，导致一条按行匹配的门禁误报。已全部还原为 LF，并在门禁侧加了行尾无关的判据（详见详细版）。

---

## v0.7.17 · 2026-09-26
**主题：全站液态玻璃材质 + 绑定名单提速 + 解绑后自动回口令页 + 辅导员关注学生固定到主页**

新增
- **全站液态玻璃材质**：卡片、弹层（底部面板 / 对话框 / 值日详情）、导航栏、悬浮按钮、底栏统一换成玻璃材质 —— 半透明底 + 背景模糊 + 亮边高光 + 柔投影四层合成。页面**布局、配色、字号、圆角、间距一律没动**，换的只是「材质」。另外给页面垫了一层极淡的环境色晕：玻璃要有东西可折射才像玻璃，纯白底上模糊出来的还是纯白。
- **底栏更透明**：底色 0.5 → **0.34**，模糊 30px → 38px、饱和度 → 200%。透明的那一半靠模糊和高光撑住可读性。
- **辅导员可以把学生固定到主页**：成员详情里新增「固定到主页」（教职工 / 超管可用），首页新增「关注的学生」卡片 —— 头像 + 姓名 + 班级 + **最新一条备注摘要** + 备注条数，点开直接进这个人的详情继续记录。最多 8 人，超出会提示先取消一个。适合家庭困难、需要长期跟踪的学生。

修复
- **绑定页「选择你自己」等太久**：以前是「先校验口令，拿到规范口令后再拉名单」两次云调用串行，两次冷启动叠加，进到选人页要干等好几秒。现在两条请求**同时发出**（后端本来就用同一个口令规则解析），并按口令缓存名单（返回上一步、输错重试、二次进入都是立刻出名字）；进页面时还会提前把成员云函数叫醒。
- **被解绑后不用再重启小程序**：「解绑」只发生在服务端，之前只有杀掉小程序重进才会回到输入口令页 —— 首页已经显示「未绑定」，而「我的」页还挂着旧账号。现在补齐了整条回退链：任何一次云调用发现「你已经不是绑定态」就清身份 + 清本地缓存 + 直接回口令页；回到前台时再核一次身份（课表页不发任何请求，只靠事件会漏掉它），所以停在课表上被解绑也会自动跳回去。
- **辅导员「我的」页不再显示「本学期 / 待值日 / 已结束」**：辅导员不参与值日，这三个数字对他全是 0。同时隐掉「添加值日到系统日历」「值日微信提醒」两行，以及只剩空壳的通知卡片。
- **成员备注的版式太小气**：原来正文 26rpx 挤在 14rpx 内边距的浅灰块里。现在备注是独立面板 + 标题（含条数）+ 说明，每条备注是白底卡片 + 左侧竖条（自己写的蓝、别人的灰蓝），正文 28rpx / 行高 1.6，元信息另起一行；书写区独立成块，带字数计数与「取消编辑」。

---

## v0.7.16 · 2026-09-26
**主题：教职工体系重构（全局账号 + 多班绑定）+ 调课防呆 + 值日生增减 + 通知准实时 + 成员备注**

新增
- **教职工管理独立入口（仅超管）**：班级管理页不再每个班下面都挂「教职工」按钮，改为页面下方的独立「教职工管理」入口 —— 录姓名 + 职位 + **班级多选** → 生成 8 位一次性绑定码（48h 有效、明文只显示一次）；行内可「绑班」（班级多选编辑器）、「生成码 / 重发」、「解绑微信」、「删除」。
- **教职工与班级多对多绑定**：教职工账号不再从属于单一班级（`class_id` 归 0），可见范围由 `staff_class` 映射表决定；每位教职工**只能看到自己被绑定的班级**（后端强制，不是前端遮挡）。
- **班级管理页顶部教职工筛选**：新增「教职工账号筛选」标签行（全部 / 各教职工，添加教职工后自动出现），选中即只看该教职工绑定的班级；选中项微放大、邻项平滑让位的「标签挤开」动画。
- **成员备注（仅教职工 + 超管可见）**：辅导员可以在成员详情里给学生写备注（学生信息 / 家庭情况等管理记录，多条带时间戳），学生和普通班委看不到；教职工只能给**自己绑定班级**的学生写。
- **值日页「加值日生」（超管）**：日视图每一天分组底部新增「加值日生」→ 选课次 →（可搜索）选人 → 直接挂到该课次；配合原有的「调整 › 移除」，值日生的增加 / 取消都能在值日页内完成。

修复
- **「10 月的值日多出一个 9 月 20 日」（根因 + 防呆）**：根因不是生成器，而是校历里误留了一条整日调课「10月6日 → 9月20日」，第 4 周的值日被如实生成到了已过去的 9/20（全部显示「已结束」）。已删除该记录；同时给「按天整体调课」加了防呆：**调入日期不得已过去**（否则值日一生成就是已结束）、**跨周调课弹确认**（值日记在调出周，确认两地课表对得上）。
- **「我的」页本学期 / 待值日数量更新慢**：原先有 20 秒静默窗（窗口内切回页面不重拉统计）。改为 SWR：旧数字先显示、每次进入页面都后台重拉，不再「要等几秒或来回切页」。

调整
- **通知与红点准实时**：微信小程序没有服务端推送通道，改为把拉取时机做足 —— 通知缓存新鲜度 60s → 15s；首页红点每次 onShow 后台重拉（旧值先显示）；发布通知成功后立即失效缓存。接收端切一下页面即可看到新通知。
- **回收站可清空**：回收站弹层头部新增「清空回收站（N）」，二次确认后彻底移除（只影响自己删掉的那些，清了不可再恢复）。
- **辅导员首页精简**：不再显示值日 Hero 卡、「今日课次」「明日课次」与学生微信提醒胶囊（教职工不值日）；「成员与分组」原位换成「查看班级」（只能看到自己绑定的班级，从班级管理里看特定人员）；值日页顶部新增**班级筛选标签**（同款挤开动画），逐班查看值日分配。

---

## v0.7.15 · 2026-09-26
**主题：底栏指示块跨页连续滑动 + 值日提醒「当天早上再提醒一次」（带课次与教室）**

修复
- **底栏选中指示块「跳着点」时不再瞬移**：相邻两个标签之间点，看着像滑过去；但**从首页直接点「我的」（隔 3 格）时，蓝色高亮块会瞬间出现在目标标签上**，滑动过程完全没有。原因是底栏是**每个页面各有一份实例**，切页动画起在「正要被换下去的那一页」上，页面一切走动画就跟着没了；屏幕上真正显示的那一份实例要么一出生就在终点（这个标签第一次打开），要么被「选中项没变就跳过」的判断挡在门外（之前打开过的标签）。现在把「从哪一格出发」跨页面交接给落地页那一份实例，**无论隔几格都从起点完整滑到终点**（先向目标方向越过 14rpx 再回落微回弹）。
- **点按弹跳现在落在屏幕上那一份实例上**：原先弹跳也起在马上要被换下去的实例上，等于没弹；现在「点哪个哪个弹」。
- **「我的 → 微信提醒」不会再白吃额度**：开启之后这一行原先变成「测试提醒」，每点一次反而**消耗**一条订阅额度（一天两条的额度永远攒不起来）。现在已开启后每次点击都是「再攒 1 条」；测试提醒移到单独一行。

新增
- **值日提醒从「一天一条」变成「一天两条」**：值日**前一晚 21:00** 先预告一次，值日**当天早上 07:00** 再提醒一次（文案说「今天有 N 项值日」）。
- **两条提醒都带上「具体课次 + 教室」**：例如「明天有 2 项值日 / 第2节410、18点前打扫410 / 大学英语」。教室取自课程表里的教室字段；课程名放在模板的「课程名称」格，与课次/教室分格装载，免得 20 字上限把内容截断。
- **「我的 → 值日微信提醒」可以继续「攒额度」**：微信的一次性订阅是「同意一次 = 只能发一条」，一天两条就意味着每人每天要两条额度 —— 已开启后连点几下即可攒够（弹窗里勾过「总是保持以上选择」之后不再弹窗、静默累积）。页面上同时新增一行「测试微信提醒」（它会消耗一条额度，所以与攒额度分开）。
- **提醒失效后能被看见、能挽回**：额度用尽后服务端发送会静默失败，以前学生毫无感知。现在系统会记下「这位同学的提醒已失效」，首页悬浮提示变成橙色的「微信提醒已失效，点此重新开启」、「我的」页提醒行显示「额度已用完」—— 点一下重新授权即可恢复，无需等别人发现收不到提醒。

调整
- 《隐私政策》《用户协议》里的订阅消息说明同步为「值日前一晚 21:00 与值日当天早上 07:00」，并把「教室」写进消息内容说明。
- 底栏、值日提醒相关自检口径全部收紧：底栏自检改为验证「点击 → 交接 → 落地页那一份实例完整播放三拍」，并加了一条**反证**（拿掉交接后实例必须落在终点格，证明断言真能区分新旧行为）；值日提醒自检新增「桩化依赖后真跑云函数入口」的端到端校验（含 21:00/07:00 两条、教室缺失兜底、无额度 43101 计数、无模板安全跳过）。

---


## v0.7.14 · 2026-09-26
**主题：全站动效统一（Apple 式单一节拍）+ 通知配图 + 悬浮液态玻璃底栏**

新增
- **Tab 入场重做为「分块淡入 + 轻微上浮」**：用户反馈上一版「极简 cross-fade」看不见动画、且点击首页感觉不到进入，本版重做——四个 Tab 页切进去时**首屏内容块自上而下依次浮现**（单块 180ms / 上浮 8px / 块间错开 20ms，延迟封顶第 4 块，整段 240ms）；在已看过的 Tab 间来回切时换更轻的一版（140ms / 5px / 14ms）。「轻微」是刻意的：位移只有 8px，不再是早期那种「整页展开」的大动作。开启「减弱动态效果」时压成纯淡入（零位移、零错峰）。
- **下方 Tab 栏改为「悬浮式液态玻璃胶囊」（三轮打磨：整条重做 → 横向收窄 → 贴边铺满）**：整条栏不再是通底白条，而是一枚**左右贴边、底部悬空 8rpx** 的玻璃胶囊 —— 半透明白 + 背景模糊（blur + saturate）+ 亮边高光 + 柔和投影，页面内容从胶囊四周与背后自然透出（参考 pidanai.com 顶部导航的液态玻璃）。选中态是胶囊内一枚**独立的玻璃高亮块**：切换时从旧位置起跳——前缘先快速拉长够向目标、后缘再收拢，落到新位置时带 overshoot 轻微回弹；连续点击从当前形态自然续接；文字与命中区不动。不支持背景模糊的环境自动降级为高不透明度白；系统开启「降低透明度」时同样转为不透明。
- **发布通知可添加图片（最多 3 张）**：选图后前端直传云存储（避开云函数 60s 与 VPC 下载慢），后端只收 `cloud://` fileID 白名单；通知详情页缩略图点击走 **shared-element 展开动画**——图片从缩略图位置连续放大到全屏、关闭时缩回原处。
- **新页转场（截图③精神）**：navigateTo 类入口按钮加 pointer-down 即时反馈；二级页（通知 / 名单 / 班级 / 绑定 / 文档 / 手册 / 海报 / 外链）整体淡入进场，右滑返回沿用系统手势。
- **find-animation-opportunities 审计落地的 4 条机会**：① 发布按钮按压反馈（缩放）；② 名单页全页行 hover；③ 名单筛选列表复用 `.fade-item` 淡入；④ 我的页申请按钮与关于行反馈。
- **辅导员（老师）专属入场方式：一次性绑定码**：辅导员既没有班级也没有学号，原有的「班级口令 → 从名单选人 → 填学号后 4 位」三步绑定对他完全不成立（他根本不在名单里，也没有可填的学号）。现在绑定页多了一个「我是老师 / 辅导员」入口 —— 超管或辅导员在班级页生成一枚 **8 位一次性码**（48 小时内有效、只显示这一次、用掉即作废），老师在小程序里输入即可完成绑定，**不校验学号、不走名单**。生成码时会自动避开容易看错的字符（I / O / 0 / 1），码本身只在生成的那一刻显示，之后的列表里只看得到「是否还有效、何时过期」。

调整
- 动效统一口径：按下反馈靠 `hover-class`（tap-hover / press-dim / scale 三选一）。**二级页进场只用 opacity**（不给 `fixed` 后代建包含块）；**Tab 页入场块带 `translateY`，因此 `.st-item` 内不得存在 `fixed` 后代**（`transform` 会创建包含块，动画那 180ms 内该元素会改用本块做定位基准而飞走）——这条由 `check-tab-enter` 逐页静态断言。
- 底栏几何口径：胶囊**左右各内缩 125rpx（内容宽 500rpx）**，由 JS 常量与 wxss `margin` 双向绑定（改一处会报错）；内容指示器改为**与胶囊等高铺满**（`top:0 / bottom:0`），不再写死 88rpx 高度 —— 修掉「蓝色遮罩比底栏矮一截、上方露白」；tab 文字由 `padding-top:16rpx` 改为 `justify-content:center`，修掉「内容整体下压、上方有空白」。
- **指示器常态宽改为「整格宽」（125rpx），两侧与胶囊边缘零留白**：首格「首页」左缘贴胶囊左缘、末格「我的」右缘贴胶囊右缘。液态手感改由「左缘预冲 14rpx 再回落」承担（原先靠宽度拉长，现已不适用）。
- **底栏玻璃改成真的半透明**：底色 `rgba(255,255,255,.72)` → `.5`，背景模糊 `20px` → `30px`；不支持模糊时的降级从 `.94` 降到 `.82`（`.94` 在浅色页面上和纯白栏没有区别）。
- 通知表 `notice_msg` 新增 `images` JSON 列；`scope` 枚举补齐 `POSITION`。
- **通知回收站改为卡片式**：每条只显示**标题 + 单行内容**（超出省略号），移除了发布人 / 时间等冗余信息，「恢复」按钮常驻右侧。
- **底栏改悬浮胶囊后的让位值同步**：底栏占位由 100rpx 增至 112rpx（胶囊高 104rpx + 底部留白 8rpx），一并调整了首页提醒胶囊（124→136rpx）、课表「＋」（140→152rpx）与「临时调课」（146→158rpx）、值日弹层底部内边距（116→128rpx）、课表行高预留（208→220rpx）与弹层度量（100→112rpx），保证按钮与内容不被悬浮胶囊压住。
- **底栏整体再缩小一号（第六轮）**：胶囊由 500rpx 收到 **464rpx**（左右各内缩 143rpx），高度 104→92rpx、圆角 52→46rpx；内部同步缩小 —— 图标 48→42rpx、文字 22→20rpx，指示器与文字上下间距等比收紧。底栏总占位随之从 112rpx 降到 **98rpx**，六处让位值（首页提醒胶囊、课表「＋」与「临时调课」、值日弹层底部内边距、课表行高预留、弹层度量）全部同步下调，保证按钮与内容仍不被压住。

修复
- **液态 Tab 指示器错位**：`app.setTabBar` 原只改 `active` 不改指示器位置，导致 attached 时若路由尚未刷新，指示器会停在旧 tab 上。新增 `custom-tab-bar/syncActive`，页面 onShow 调用时同步纠正 active 与 `indLeft`/`indWidth`。
- **Tab 栏「椭圆 + 指错位置」的整体观感问题**：旧指示器（高 68rpx 挤在 100rpx 通底栏里）比例失调、被看成扁椭圆。本次不再修补，而是**整条栏连同指示器一起重做**为悬浮玻璃胶囊。
- **通知配图「发布时有图、查看时没图」（反复反馈 3 次的根因）**：后端校验 `cloud://` fileID 的白名单写成 `/^cloud:\/\/[\w-]+\/\S+$/`，而真实 fileID 的 host 段是 `<envId>.<bucket>-<uin>`（**中间带点号**）——`[\w-]` 不含 `.`，于是**每一张合法图片都被判为非法并静默丢弃**（不报错、库里 `images` 存成 NULL，表现为「发布时明明有图，查看时一张都没有」）。改为 `/^cloud:\/\/[^\s/]+\/\S+$/`：真实 fileID 全部保留、外链与注入串仍被拒。已补门禁（`check-notice-v2` 的 R7 段用**真实 fileID 原文**做断言，并含「旧正则必须被判定为会丢掉真实图」的反向自证）。
- **Tab 指示器整体偏右（末格最多偏 84rpx）**：指示器位置按 `750/4 = 187.5rpx` 计算，但胶囊有左右外边距、内容宽只有 670rpx，导致「我的」格顶到胶囊右缘、与当前页脱节。改为按**胶囊内容宽**（`750 - 2×SIDE_RPX`）四等分，并把 `SIDE_RPX` 与 wxss 的 `margin` 双向绑定（改一处门禁即报错）。
- **底栏两侧的留白（第 5 轮更正）**：上一轮把「两边不要留白」理解成「胶囊贴屏幕边」→ 左右内缩归 0、胶囊铺满 750rpx，方向反了；实际所指是**指示器与胶囊边缘之间**的缝（首页那枚蓝色遮罩左缘离胶囊左缘约 26rpx）。本轮按用户圈出的红框**实测算出胶囊应为 502rpx**，取整 **500rpx（左右各内缩 125rpx）**，并把指示器宽度改为整格 125rpx，使首/末格与胶囊边缘零留白。
- **底栏「整体太宽」（第 5 轮）**：胶囊由铺满 750rpx 收窄为 **500rpx**，居中悬浮。
- **⚠️ 全站样式丢失（WXSS 编译失败，本版最严重的一次）**：上一轮为了「不用手工维护档位号」，把入场错峰改用 CSS **通用兄弟选择器 `~`**（`.st-item ~ .st-item`）——**WXSS 不支持 `~`**，真机编译直接报 `app.wxss(248:31): unexpected token ~`，**整个 app.wxss 编译失败 → 全站样式丢失**（不是只丢那一条规则）。已改为 **wxml 档位类** `st-1`~`st-4`（第 4 块起封顶），CSS 侧用 `.st-item.st-N`（权重 0-3-0）声明延迟，不受书写顺序影响。
  ⚠️ **当时 32 个离线门禁全绿却编不过** —— 门禁只做文本检查，**跑不了真正的 WCSS 编译器**。「门禁绿」≠「能编译」。已在 `check-wxss` 新增「全量 wxss 禁用 `~` 选择器」断言，把这条防线放到**正确的门禁归属**上（原来错放在动画门禁里、且只查一个文件）。
- **底栏「上方有多余空白」+「蓝色遮罩比底栏矮一截」**：分别由 `.tab-item` 的 `padding-top:16rpx`（内容整体下压、文字贴底）与指示器写死 `height:88rpx` 造成；已改为内容居中（`justify-content:center`）与指示器等高铺满（`top:0 / bottom:0`，不写高度）。

- **教职工记录会把「按学号前缀补全序号名册」整体废掉（潜在回归，已修）**：序号名册补学号依赖「全班学号同前缀」的推断。表里一旦多出教职工的占位学号（`STAFF…`），前缀 / 长度集合就被顶成两种 → 整班被判为「前缀不可推导」→ 补学号**静默失效**（不报错、不提示，只是补不上）。根因是四处按学号过滤的 SQL 都没有排除 `group_tag='X'`，现已统一加上。

实测 / 验证
- **33 个离线门禁脚本全部通过**（`check-tabbar-liquid` 覆盖指示器两拍换速、stretch 加速 / settle overshoot 曲线、双速时长与 JS 常量一致、连续点击清定时器、自证两拍接力；`check-wxss` / `check-wxml` 覆盖新增玻璃样式与降级分支）。
- **第六轮（底栏缩小 + 教职工码）新增一个门禁**：`check-staff-bind.js` —— ① 静态审计 `member`/`auth` 的发码与绑定实现（码字符集去 I/O/0/1、48h、一次性作废、`staffList` 不回码本身、`bindStaff` 不调全局熔断）；② 10 组变异（把码变可复用、去掉过期判断、`staffList` 回码、加回 `assertGlobalOk`、去掉 `AND group_tag <> 'X'` …）**必须逐个被抓**，且不得连带误报；③ 把 `auth/index.js` 原样 `new Function` eval（桩化 `require`），用假连接池真跑 7 条分支（格式非法 / 码不存在 / 已过期 / 被别人占用 / 同一微信已绑别的身份 / 正常绑定并一次性作废 / 同码复用被拒）。三段全过。
- **底栏缩小的联动值由门禁双向守着**：`check-tabbar-liquid` 第 ④ 段解析出胶囊占位（高度 + 底部留白）= 98rpx，再逐条校验 6 处让位值（4 处 wxss + 2 处 js 换算），任一处没跟着改就报错；同段还新增「格宽必须为整数」断言（内缩量取偶数会让 `750−2S` 不能被 4 整除）。
- **底栏几何按截图实测像素确定**：两张截图的屏幕宽均为约 403px（对应 750rpx），据此量出用户红框宽 270px ≈ **502rpx**、左右内缩各约 127rpx、当前胶囊高 54px ≈ 104rpx、指示器与胶囊左缘的缝约 14px ≈ **26rpx**；胶囊宽取整 500rpx。测量脚本为纯标准库实现（不引入新依赖）。
- 悬浮胶囊的几何自证：胶囊高 104rpx ≥ tab-item 实高 102rpx（`overflow: hidden` 不会裁掉文字）；指示器**与胶囊等高**（`top:0 / bottom:0`，不写死高度）；指示器位置按胶囊内容宽 `750 - 2×SIDE_RPX` 四等分，且 `SIDE_RPX` 与 wxss `margin` 绑定（含回归保护：JS 内缩量一旦与 CSS 不一致，末格偏心 70rpx 会被中心校验抓住）；底栏占位 112rpx < 首页 `.foot-space` 168rpx / 值日 `.dt-foot` 240rpx / 我的 `.mn-foot` 180rpx。胶囊四周 `pointer-events: none` 透传，不影响页面点击。
- `check-wxss` **新增「WXSS 选择器合法性」**：27 个 wxss 全量扫描，**禁止通用兄弟选择器 `~`**（WXSS 不支持，真机 fatal 且会让整个 wxss 编译失败）。带四条反向自证：`~` 必须被抓、`+` 相邻兄弟**不得**误报（项目 7 个页面在用且线上正常）、属性选择器 `~=` 不得误报、跨行注释里的 `~` 不算数。
- `check-tab-enter` **整文件重写**：新增 wxml 结构审计（栈式扫描，排除 `<block>` 虚拟节点）逐页断言「所有 `.st-item` 互为兄弟」「无 `.st-item` 落在 fixed 上」「**无 fixed 后代待在 `.st-item` 内**」；反向锁死位移只允许 `translateY`（出现 `translateX/scale/rotate/skew/matrix` 即失败）、JS/CSS 位移与时长双向比对；错峰改为**档位序列校验**（第 N 块必须是 `st-N`、从 `st-1` 起连续不跳号、封顶 `st-4`），并显式断言 **app.wxss 不得出现 `~`**。
  ⚠️ 顺带修掉它自己的两个缺陷：① 属性段贪婪匹配会吞掉 `<x ... />` 的收尾斜杠 → 自闭合被当成开标签 → 栈白涨一层 → `fixedInside` 集体假阳性（首跑误报 4 项），已加「源码以 `/>` 收尾必须判为自闭合」的硬断言与自证；② `pa-lite-b` 的基档断言会先命中 will-change 规则、检查错对象，已改为「取含 `animation:` 的那条」。
- 后端 `media` **已部署并核验**：`updateFunctionCode` 后 `tcb fn code download` 下载线上包，`index.js` / `common/*` / `config.json` 与本地**逐字节一致**（`diff` 无输出）；env（9 项）与 VPC `vpc-c4ga6fms/subnet-a5mkrg1l` 未被改动，状态 `Deployment completed`；冷启动调用返回 40001（MCP 无微信身份，属预期），模块图与路由正常。生产库已确认 `notice_msg.images json` 列与 `scope` 枚举含 `POSITION`。
- **配图根因的实证链**（三方互证，避免再次误归因）：① 云存储 `notice/` 下确有 3 个用户上传的文件（03:57:52 ×2、04:22:45 ×1）→ 排除前端上传；② `notice_msg` 全表 17 条 `images` 均为 `null`（含部署后的 04:22:46 那条）→ 定位到后端写入；③ 直接用**从线上包抽出的正则**跑这 3 个**真实 fileID 原文**：旧写法则 3/3 丢弃、新写法 3/3 保留、外链与注入串 0/4 放行 → 确认修复生效。
- ⚠️ **仍需人工确认的一步**：库内**修复前**发布的 17 条通知 `images` 全是 `null`（代码不会回填历史数据）。请**重新发布一次带图通知**做端到端确认；旧通知的图不会自动出现。前端改动需经微信开发者工具上传生效。

- **教职工码已在线上落地并三重核验**：① `scripts/migrate-staff-code.sql` 在生产库执行（`member` 表加 `staff_code` / `staff_code_expire` 两列 —— TDSQL 不支持 `ADD COLUMN IF NOT EXISTS`，脚本已注明并改用普通 `ALTER`）；② `member` / `auth` 两个云函数 `updateFunctionCode` 后 `tcb fn code download` 回下载线上包，`index.js` / `common/*` 与本地**逐字节一致**（`diff` 无输出），env 与 VPC 未被改动；③ 冷启动 `invokeFunction(bindStaff)` 返回 40001（MCP 无微信身份，属预期），对照组用未知 action 得 41001 → 证明新 action 已注册、路由正常。
- **底栏第六轮的尺寸是算出来的、不是估的**：胶囊 500 → **464rpx**（左右内缩 125 → **143rpx**）、高 104 → 92rpx、圆角 52 → 46rpx、总占位 112 → **98rpx**。⚠️ **内缩量必须取奇数**：`750 − 2S` 要能被 4 整除，而 750 ≡ 2 (mod 4)，只有 S 为奇数时才成立 —— 取偶数（如 142）会得到 466/4 = 116.5，格宽非整数，指示器与胶囊边缘再也对不齐。这条已写成门禁硬断言。

---

## v0.7.13 · 2026-09-26
**主题：通知页三处动效 + 全站多选标签「挤开」动画**

新增
- **通知正文超过 3 行折叠，展开时高度与文字同步展开**：点「展开全文」不再是一下子弹到位 —— 高度连续变化，下面的回执 / 下一条通知自然跟着下移；同一个箭头旋转 180° 表示已展开（原来是两个图标来回换）。折叠阈值也从 5 行收紧到 3 行。
- **通知页右下角回收站**：左滑删除后，卡片从它当前所在的位置**沿一条弧线**飞向回收站图标，边飞边缩小、旋转、变淡，最后钻进垃圾桶（垃圾桶会「接一下」）。点右下角垃圾桶可查看删掉的通知，并**一键恢复**。
- **通知过多时卡片堆叠**（超过 6 条才启用）：划过顶部的卡片不再直接划走，而是逐层压成一摞停在最上面 —— 越早的层越小、越暗、层级越低，一眼看得出读到哪了。短列表保持原样，不受影响。
- **所有多选标签都有「挤开」动画**：发布通知的选班级 / 选职位 / A·B 组、名册的「全班 / 仅班委」、课表表单的分组·星期·节次·周次等。选中的标签会**真的变宽**，同一行的邻项平滑让位，而不是瞬间跳到新位置。

修复
- 内容分块依次上浮**只动最上面两块**的回归：v0.7.12 回访时只有前 2 个区块有动画，其余块直接出现，被感知成「闪烁出来」。现在回访同样覆盖全部区块，只是强度更轻（6px / 180ms）。

实测 / 验证
- **31 个离线门禁脚本全部通过**（新增 2 个：`check-chip-anim` 覆盖 7 族标签、`check-notice-motion` 覆盖回收站 / 曲线飞入 / 卡片堆叠）。
- 云函数 `media` 已部署并核验：新增 `msgRecycleList` / `msgRestore`（回收站列表与恢复），线上包与本地 `cloudfunctions/media/index.js` 逐字节一致；回收站 SQL 已在生产库实跑验证。
- 前端改动需在微信开发者工具上传生效。

---

## v0.7.12 · 2026-09-26
**主题：Tab 切换不再「啪」地一下 —— 内容分块依次上浮**

新增
- **四个 Tab 页（首页 / 课表 / 值日 / 我的）切进去时，内容分块依次上浮淡入**：不再是整页一起变，而是首屏 3~4 个区块从上往下先后就位（上浮 12px，块间 50ms，延迟封顶第 4 块）——看得出层次，也不会再出现「整屏重来一遍」的闪烁感。
- **回访更轻**：在已经看过的 Tab 之间来回切时只播极轻的一版（只动最上面 2 块、6px、180ms），有「页面就位」的反馈，又不至于整页都在动。

调整
- 入场动画机制重写：首次播完整版，回访在两个轻量类名之间**轮换**（CSS animation 同名不会重播，换名字才会）。旧的「整页 opacity 淡入」（`page-anim-1 / -2`）已删除。

实测 / 验证
- **29 个离线门禁脚本全部通过**（新增 `check-tab-enter`，60+ 条断言：首次/回访轮换的真实行为自证、CSS 时长与位移与 JS 常量一致、入场标记不得落在固定定位元素上、二级页不得加入场标记）。
- 本版**纯前端**（无云函数改动，无需部署）；`utils/page-anim.js`、`app.wxss`、四个 Tab 页需经微信开发者工具上传生效。

---

## v0.7.11 · 2026-09-26
**主题：左右滑动切周加方向性过渡动画（含滑到头的回弹反馈）**

新增
- **切周有方向感了**：值日页 / 手动排班页左右滑动时，旧内容朝手指方向滑走并淡出（160ms），新的那一周从反方向滑入并淡入（220ms）—— 看得出「是往前翻还是往后翻」，不再是一下子换掉。
- **点顶部箭头 / 周次选择器也走同一条动画**：不再只有滑动才有动画，两条入口观感一致。
- **滑到头有反馈**：已经在第 1 周还往右滑、或已经在最后一周还往左滑时，内容会轻轻探一下再弹回（原先是完全没反应，容易被当成「没滑到」）。

调整
- 换周改成「先播动画、播完再换数据」：不会出现先白一下再动的割裂感。
- 尊重系统的「减弱动效」设置：开启后自动关闭这套动画（与列表淡入同一口径）。

实测 / 验证
- **28 个离线门禁脚本全部通过**。`check-week-swipe` 扩到 4 组共 60+ 条断言，含：动画时序真实自证（先滑走→再换数据→再滑入）、越界只回弹不换数据、页面销毁后定时器不再触发、CSS 时长与 JS 常量一致（改一处不同步就报错）、动画容器内不得放 fixed 元素。
- 本版**纯前端**（无云函数改动，无需部署）；`utils/swipe.js`、`app.wxss`、`pages/duty`、`pages/manual` 需经微信开发者工具上传生效。

---

## v0.7.10 · 2026-09-26
**主题：值日 / 手动排班支持左右滑动切周，去掉误导性提示**

新增
- **值日页、手动排班页左右滑动切换周次**：向左滑看下一周、向右滑看上一周，与顶部箭头按钮走同一条逻辑（第 1 周右滑、最后一周左滑会自动忽略）。斜着滑（以纵向滚动为主）不会被误判，不影响页面上下滚动。

移除
- **值日页去掉「长按周切换条可快速跳转」提示**：该提示是点周切换条中间弹出的浮层，文案本身就是错的（组件里其实是**点击**触发，不是长按），一并清除不再出现。

实测 / 验证
- **28 个离线门禁脚本全部通过**（新增 `check-week-swipe`，含手势判定的真实行为自证：左滑 / 右滑 / 位移过小 / 斜滑 4 种样例）。
- 本版**纯前端**（无云函数改动，无需部署）；`pages/duty`、`pages/manual`、`utils/swipe.js` 需经微信开发者工具上传生效。

---

## v0.7.9 · 2026-09-26
**主题：班委可视化与任命 + 全站弹层滚动穿透治本 + 手动排班可排测试账号**

新增
- **「查看人员」页新增「全班 / 仅班委」筛选**：一键只看班委（本班 7 人），chip 上直接带人数；筛选只影响显示，搜索与成员详情不受影响。
- **「设置班委」可精确到职位**：超管、辅导员在成员详情里把同学设为班委时，可直接选具体职位（班长兼团支书 / 副班长 / 学习委员 / 生活委员 / 组织宣传委员 / 文体委员 / 心理委员）；已是班委的可「改班委职位」或「取消班委」。
- **手动排班可排入测试账号**：超管的选人列表里出现测试账号（带「测试账号」标注），可以先把测试账号排进某个课次，再切进该测试账号发起换班，用来验证主账号能否收到换班通知。自动生成值日表**不受影响**，测试账号不会进入自动轮转。

修复
- **弹层滚动穿透全站治本**：「添加值日」把选人列表滑到最下面时，后面的页面会跟着一起滑 —— 这类问题此前在值日页修过，但其它页仍在。本版把含弹层的 **7 个页面**（班级管理 / 值日 / 首页 / 手动排班 / 我的 / 查看人员 / 课表）统一加上页面滚动锁，并新增**结构性门禁**：以后任何页面新增弹层而忘记加锁，或锁的表达式漏了某个弹层，都会在自检时直接报错。

调整
- **「设为管理员 / 取消管理员」按钮改为「设为班委 / 改班委职位」**：班委身份与职位一次设置到位，不再出现「有管理权限但没有任何职位」的中间态。
- 职位清单收敛为**唯一一份**（前端 `utils/util.js` 的 `POSITIONS` 与云函数 `member` 的 `POSITIONS` 强制同源），通知「按职位」预设与「设置班委」共用，改一处必须改另一处，由门禁比对。

实测 / 验证
- **27 个离线门禁脚本全部通过**（新增 `check-scroll-lock` / `check-positions-sync` / `check-committee`）；`check-api` 映射问题 none。
- 线上包核对：`member` / `schedule` 用 `tcb fn code download` 下载后与本地 `index.js`、`common/` **逐字节一致**。
- 线上库口径实测（示例班级A）：仅班委 **7** 人；手动排班名册 **59** 人（56 在校 + 3 个测试账号，辅导员已排除）；自动轮转名册仍 **56** 人（测试账号不进入）。
- 本版含云函数改动（`member` / `schedule` 已部署）；小程序端需经微信开发者工具上传生效。开工基线 `20260926-004046`。

---

## v0.7.8 · 2026-09-26
**主题：通知范围与红点收口 + 辅导员按身份收敛（学号 / 通知栏 / 课表）+ 正文折叠**

新增
- **通知正文超过 5 行自动折叠**：卡片只显示前 5 行，下方出「展开全文」；点开看全文，再点「收起」还原。折叠只裁显示、不改内容，展开后一个字都不会少。

调整
- **「全体成员」= 发布者当前班级的全体成员**（此前会发到**所有班级**）。跨班发送必须**显式勾选**班级；「全部班级」按钮改为一键全选（把每个班铺进去），不再依赖「不选 = 全部」的隐式行为。
- **通知红点改为「我还没看过的新通知」**：自己发的通知不再产生红点（原来发布者点不了「确认收到」，红点永远消不掉）；点进通知页后红点立即清零。
- **辅导员不再显示学号**：名册列表 / 成员详情 / 「我的」个人卡 / 绑定选人列表统一不再出现辅导员学号（辅导员是教职工，那个学号只是入库占位）。
- **辅导员「我的」页去掉「通知」栏**（他仍可从首页「查看通知」看自己发过的通知与回执）。
- **辅导员课表暂时清空**：课表页只留一条说明，等学校教务系统开通后接入，并支持按班级（A 组 / B 组 / 全体）切换查看。

修复
- **「仅发班委」不再把测试账号当收件人**：测试管理员（学号 99 段）此前会混进班委收件人与接收人数，已排除；「已收到 x/y」的分母也一并排除测试账号。
- **「全体」通知的接收人数不再跨班统计**：以前显示的是全部班级人数（199），现在只统计目标班级（本班 55）。

移除
- **「导出我的值日表」入口**：对所有身份移除（此前仅辅导员隐藏）。

实测 / 验证
- 21 个离线门禁脚本**全部通过**；`check-api` 映射问题 none。其中 `check-notice`（2）/ `check-notice-v2`（4）/ `check-count-align`（18）/ `check-perf`（1）四处**长期红着的过期断言**已按当前真实设计修正为真判据（不是放宽标准：每条都改成了「坏样本仍会被抓到」的真实形态断言）。
- 线上包核对：`media` / `member` 用 `tcb fn code download` 下载后与本地 `index.js`、`common/`、`xlsx-lite.js` **逐字节一致**。
- 线上库口径实测：本班（示例班级A）真实收件人 55 人，跨班全体 199 人 —— 确认「全体」已收窄到本班。
- 本版含云函数改动（`media` / `member` 已部署）；小程序端需经微信开发者工具上传生效。基线 `20260926-000913`。

---

## v0.7.7 · 2026-09-25
**主题：辅导员查看班级不再区分「本班」+ 通知「发送班级」高亮修复 + 按职位只留预设**

修复
- **通知「发送班级」勾了却没高亮**：班级 chip 的高亮判断写在模板表达式里（`{{ noticeClassIds.indexOf(item.id) >= 0 ? 'on' : '' }}`），而小程序模板表达式**不支持方法调用** —— 不报错、但恒为假，所以「已选 2 个班级」时一个班都不亮。改为在 JS 里预先算好高亮表再绑，选中即变蓝。
- 同类隐患已加静态门禁：模板表达式里再出现方法调用会直接报错，并带「坏样本必须被抓到 / 好样本不得误报」双向自证。

调整
- **辅导员查看班级不再显示「本班」**：辅导员管理所有班级，卡片不再打「本班」标签、不再高亮本班；同时「新建班级」按钮对辅导员开放（此前写死只给超管，与其权限和后端校验不一致）。
- **「按职位」只保留 7 个预设，去掉手动输入框**：手输框及「多个职位用逗号分隔」说明一并移除，点 chip 即选、再点取消；下方改为实时提示「已选 N 个职位（再点一下取消）/ 未选将无法发布」。

实测 / 验证
- `node --check` 通过 `pages/home/index.js` / `pages/classes/index.js`；`check-wxml`（含新增门禁）、`check-wxss`、`check-segmented`、`check-pages-runtime`、`check-roster-parse`、`check-popup-anim`、`check-today-course` 全 PASS。
- `check-notice`（2）/ `check-notice-v2`（4）/ `check-count-align`（18）/ `check-perf`（1）的失败项，用改动前基线 `20260925-234433` 复跑**完全一致** → 属既有失败，与本次无关。
- 本版**纯前端**（无云函数改动）；`pages/home`、`pages/classes` 需经微信开发者工具上传生效。基线 `20260925-234433`。

---

## v0.7.6 · 2026-09-25
**主题：我的页按身份收敛 + 通知「发送班级」修复与按职位预设 + 班级卡片左滑观感/按钮修复**

调整
- **「我的」页辅导员不再显示「导出我的值日表」**：辅导员（`groupTag='X'`）不参与值日轮转，该入口对其无意义，按身份隐藏（`mn` 任务卡只剩「通知」一行）。
- **通知「发送班级」仅辅导员可见**：多班级选班区由「辅导员 / 超管」收窄为**仅辅导员**（`noticeShowClasses = isCounselor`）；超管发布不再显示班级区（仍发全体）。

修复
- **通知「发送班级」选不了**：重做班级选择交互 —— 「全部班级」= 一键全选（清空显式 id，交由后端兜底全部启用班）、新增「清空」、单班 chip 全选态下点击 = 取消该班、非全选态 = 增删，回到全量自动折叠回「全部班级」；下方实时提示「已选 N 个班级 / 已验证不可发布时拦截」。此前「全部班级」是 toggle（再点变全不选）且单班高亮依赖 `noticeClassIds`，全选态下点单班看起来没反应。
- **班级管理卡片四个按钮（查看人员 / 邀请码 · 入班码 / 导入名单 / 改名）点了没反应**：根因是卡片手势用了 `catchtouchstart/move/end` —— `catchtouchstart` 会让卡片内子元素的 `tap` 无法正常生成（对照组：「通知」页卡片用的是 `bindtouchstart/move/end`，其内部按钮一切正常）。修复：卡片手势**改为 `bind`**（对齐「通知」实现）并补 `bindtouchcancel`；同时 `onSwipeEnd` 在**未横向移动**时不再 `setData`（避免重建 `classes` 数组替换掉按钮节点），加 6px 抖动阈值与纵向手势让位。

新增 / 调整
- **辅导员「按职位」一键选择**：发布通知切到「按职位」时，展示预设职位 chip（班长兼团支书 / 副班长 / 学习委员 / 生活委员 / 组织宣传委员 / 文体委员 / 心理委员，口径与 `member.position` 实际值一致），点一下加入 / 再点移除；下方仍保留手输框（逗号分隔）。可按班级一键缩小范围后按职位发送。
- **班级卡片左滑删除观感对齐「通知」**：删除区改为居中图标（trash）+ 文案的**圆角矩形**，上下右各留 12rpx 间距（与卡片之间出现可见间距），红色浅底 `#FFECE8` / 红字 `--danger`，圆角 20rpx；卡片过渡时长统一到 .2s。

实测 / 验证
- 本地 `node --check` 通过 `pages/home/index.js` / `pages/classes/index.js` / `pages/mine/index.js`；`check-wxss`（home 97 / classes 58 / mine 47 class 全定义）+ `check-wxml` + `check-segmented` + `check-pages-runtime` 全 PASS。
- DB 核对：`class` 仅 id 1/2/3（示例班级A / 示例班级C / 示例班级B，均启用），此前误建的 id 4–8 空班已不在；`member.position` 实际值 7 种（+辅导员），预设职位按此对齐。
- 本版**纯前端**（无云函数改动）；`pages/mine`、`pages/home`、`pages/classes` 需经微信开发者工具上传生效。
- 基线 `20260925-231719`。改动 8 文件（mine×2 / home×3 / classes×3）。

---

## v0.7.5 · 2026-09-25
**主题：班级管理「左滑删除」+ 「改名」放开到辅导员 + 导入空班预警**

新增 / 调整
- **班级管理左滑删除（超管 / 辅导员）**：`pages/classes` 班级卡片改为可左滑容器，滑开露出「删除」按钮（仅 `canDelete`=超管/辅导员渲染）。后端新增 `class.delete`：仅超管/辅导员可调用，**且仅能删「无人班级」**（成员数 >0 直接拒绝，避免成员 class_id 悬空）。
- **改名放开到辅导员**：`class.update` 拆分权限 —— 班级名可由**超管 / 辅导员**修改（改名即应用到全部成员，因为成员引用 class_id）；学期 / 周数 / 绑定开关 / 大节时间等敏感字段仍仅超管。前端卡片新增「改名」按钮（`canCreate`=超管/辅导员可见），弹层改班级名。
- **导入「只建班不导人」预警（修复用户反馈）**：整表导入预览阶段，若某「将新建」分组的所有成员学号都已属于其它班级（`stat.fresh===0 && stat.diff===0`），卡片显示橙色警示「勾选后只会新建空班级、不导入任何人」，且该组默认不勾选；确认导入后若新建了班级却 0 人导入，结果弹窗额外提示「如需合并请先删空班级再导入到已有班级」。根因是防串号保护：22:50 那次导入把同一份文件重复导入，新班级（全名）与已有班（短名）不匹配被标 `willCreate`，但每个学号都已归属别班 → 全部跳过 → 只留空班。

实测 / 验证
- 本地 `node --check` 通过 `pages/classes/index.js` / `cloudfunctions/class/index.js` / `utils/api.js`；`scripts/check-wxss.js` + `scripts/check-wxml.js` 对 `pages/classes` 全部 PASS（class 均有定义、结构/事件 OK）。
- 线上 `class` 函数 `updateFunctionCode` 部署成功；invoke 冒烟（未知操作 errCode 41001）确认模块图与路由正常。
- DB 探针确认：id 4–8 为 22:50 误建的空班级（各 0 成员），可经左滑删除；id 3（示例班级B）56 成员，受保护不可删。

---

## v0.7.4 · 2026-09-25
**主题：权限模型重构（超管 / 辅导员 / 普通班委三级）+ 自动建班根因修正**

新增 / 调整
- **三级权限模型（§41 重构）**：
  - 超管（is_super=1）：独占敏感权限（解绑他人 / 设为管理员 / 清空通知 / 停用班级 / 改班级信息）。
  - 辅导员（group_tag='X'）：新建班级 + 发所有班大通知（ALL/COMMITTEE/POSITION 跨班）+ 添加成员 + 自动建班。
  - 普通班委（ADMIN/MONITOR 非超管非辅导员）：仅管本班成员；发布通知可发「本班成员(ALL)」或「指定成员(PICK，限本班）」，不可跨班、不可 COMMITTEE/POSITION。
- **class.create 放宽到辅导员**：由 `needSuper` 改为 `needBind` + 显式 `requireSuperOrCounselor`（超管/辅导员）；`update`/`setActive` 仍仅超管。前端 `pages/classes` 新建入口由 `isSuper` 改为 `canCreate`（超管/辅导员）。
- **media.msgPublish 放开普通班委 PICK**：普通班委 `scope` 接受 ALL/PICK；PICK 后端校验 `class_id`，只能选本班成员，防越权选他班；辅导员不开放任意 PICK。前端 `pages/home` 发布页班委 scope 选项由「仅本班成员」增为「本班成员 / 指定成员」；选人列表经 `targetClassId` 已限本班。
- **自动建班根因修正（v0.7.3 记录错误）**：真实 bug 在 `buildGroups` 用 `resolveLabel` 按班号静默把新班级错配到已有同班号班（`willCreate=false`），已用「精确班级名匹配优先」修复；曾误加的 `requireManager`（超管+管理+辅导员）属错误方向，已删除（从未调用）。`createMissing` 始终保持 `requireSuperOrCounselor`（仅超管/辅导员）。

实测 / 验证
- 本地 `node --check` 三函数通过；`scripts/check-roster-parse.js` ⑥「自动建班 + 分组」全过。
- 线上 `updateFunctionCode` 成功部署 member / media / class；三函数 invoke 冒烟（未知操作 errCode 41001）确认模块图与路由正常、无语法/依赖错误。

---

## v0.7.3 · 2026-09-25
**主题：导入「其他班级选择后未自动新建」修复 + 班级名可编辑 + 权限口径**

修复 / 调整
- **根因（自动建班失败，与权限无关）**：`buildGroups` 在整表导入预览阶段走 `resolveLabel` 按「班号」把新班级标签（如「商务示例专业B2班」）**静默匹配**到已有同班号班级（如「示例班级C」id=2），导致 `willCreate=false`、预览显示成「→ 示例班级C」而非「将新建」，确认时走 mapping 而非建班。即使用超管账号导入同样失败。修复：预览分组改为「**精确班级名匹配**」优先（名字完全一致才算同班，避免「示例专业B3班」错配「示例专业B1班」），名字不在已有班级且 `autoCreate` 直接标 `willCreate=true` → 确认时真建。
- **权限口径澄清**：自动建班属「班级管理」，写入校验保持 `requireSuperOrCounselor`（仅**超管 + 辅导员**），**不放开给普通班委**。曾一度误判为权限拒绝、加了 `requireManager`（超管 + 管理员 + 辅导员）属错误方向，该函数从未被调用，已删除；真实 bug 在校验之前的 `buildGroups` 静默匹配。
- **班级名可编辑**：预览分组里「将新建」的班级现在带一个输入框，默认填系统推导名（如 `商务示例专业B2班`），确认前可改成想要的名字；后端用 `payload.createNames[label]` 覆盖默认名。`ensureClass` 仍按名查重，改名成已存在的班名会直接复用、不重复建。
- 确认导入入参新增 `createNames`（map: 原始班级标签 → 自定义班名）；`applyImport` 用 `createNames[label] || suggestName || label` 作为建班名。

实测 / 验证
- 逻辑链路核对：确认阶段 `buildGroups` 经 `createLabels` / 精确名匹配把新班级组标 `willCreate` → `applyImport` 建班并回填 `g.classId` → 逐行 INSERT 用 `g.classId`（全闭合）。
- 门禁 `scripts/check-roster-parse.js` ⑥「自动建班 + 分组」全部 PASS（含「勾选自动新建标 willCreate」「同班号不同专业仍标 weak 不静默导入」等）；线上真实文件探针确认新班级标签现在标 `willCreate=true`。
- `node --check` 通过；`requireManager` 已删除（`grep` 全仓仅剩定义处的历史引用已移除）。

---

## v0.7.2 · 2026-09-25
**主题：导入「一直解析中 / 很慢」根治 —— 跳过云存储往返**

修复 / 重构
- 根因：`member` 函数**绑定了 VPC**（vpc-c4ga6fms），原流程是「客户端上传文件到云存储 → 云函数在 VPC 内 `downloadFile` 再下载回来」，**VPC 出网到云存储极慢**（冷启动实测仅 ~1s、解析仅 3ms，慢点全在回下载）。表现为「一直解析中 / 网络错误」。
- 改为：**客户端选完文件直接读成 base64 传给云函数**（`payload.content`），云函数 `Buffer.from(content,'base64')` 直接解析，**不再走云存储往返**。大文件（>1MB）才回落 `uploadFile` + `fileId` 兜底。
- 后端 `importExcel` 同时兼容 `content` 与 `fileId` 两条入参；csv/xlsx 判定改用 `payload.name`（content 模式下没有 fileId 后缀）。

实测 / 验证
- 真实 199 行 xlsx：解析 3ms、sheetToText 0.2ms（本地）；`member` 冷启动 1013ms（`Coldstart` 日志确认，非 VPC ENI 慢）。
- 旁证：同一份名单用「成员与分组→导入名单**粘贴**」方式正常（粘贴路径无 downloadFile，DB 查询完全相同）→ 慢点确为 downloadFile。
- 线上 CodeInfo 已含 `payload.content` / `Buffer.from(content` 分支（ModTime 22:14:21），新代码确已生效。

---

## v0.7.1 · 2026-09-25
**主题：解析表格「网络异常」加固**

修复 / 加固
- `member` 云函数超时 20s → **60s**（冷启动 + 下载文件 + 解析 + 查库，20s 余量偏紧）。
- 解析失败若是**传输层**问题（网络抖动 / 超时），自动**退避重试一次**。
- 解析失败时把**原始原因**直接显示在弹层里（红底块），不再是一句笼统的「网络异常」。
- 选完文件后显式传递文件标识，不再依赖页面数据时序。
- 新增服务端分段计时日志（下载 / 解析 / 总耗时），便于在云函数日志里定位。

排查记录
- 已排除：解析器（真实 199 行表格门禁全过）、SQL（两条语句线上实跑正常）、函数部署（线上包已含新代码）。

---

## v0.7.0 · 2026-09-25
**主题：查看班级「批量导入名单」——一张表含多个班级，自动识别 / 自动建班 / 已有的先比对**

新增
- 「查看班级」底部新增「**批量导入名单（一张表含多个班级）**」：选一份 Excel 就能整表导入。
- 自动识别班级并按学号前缀归位；**库里没有的班级自动新建**（班名取自表里的班级列）。
- **库里已有的班级先比对再决定**：姓名与分组都一致 → 直接跳过（显示「已存在且完全一致，无需导入」）；有差异才更新，并列出差异人数。
- 预览里逐组显示「新增 N · 有差异 K · 已一致 M · 归它班 J」，可逐组勾选要不要导；全一致的组默认不勾。

修复
- 姓名里含「班」字（如姓氏「班」）会被误判成班级列，导致该行读不出姓名 → 现在「班」只认结尾（`示例班级C`），不会再把姓名当班级。

---

## v0.6.4 · 2026-09-25
**主题：从聊天选文件时「无文件可选」修复**

修复
- 导入名单选文件时，进了聊天却**一个文件都看不到**：`wx.chooseMessageFile` 的 `extension` 要求每一项**带点**（`.xlsx`），此前写成 `xlsx` 被当成过滤条件且匹配不到任何文件。现直接去掉过滤（只限定「文件」类型），选完再校验后缀，不会再出现选不了的情况。
- 用户取消选择不再弹「失败」提示；提示文案补充「列表为空说明该聊天没有文件，可先发给文件传输助手」。

---

## v0.6.3 · 2026-09-25
**主题：班级口令可随机重置 + 扫码自动填口令**

新增
- 入班码弹层里「班级口令」旁新增「**随机**」按钮：一键把口令换成新的随机 6 位数字（超管 / 辅导员可用），并立即生成带新口令的入班码。
- 入班码的 scene 改用**班级口令**（原来是固定数字邀请码）→ 扫码后绑定页会**自动填入口令**；同时兼容旧的邀请码二维码（两种都能解析）。

调整
- 重置口令前会二次确认（旧口令与已发出的旧二维码会失效）。

---

## v0.6.2 · 2026-09-25
**主题：入班码（班级邀请码小程序码）生成修复**

修复
- 入班码一直显示「生成失败」：代码把**云存储路径**当成**文件 ID** 去换临时链接，永远取不到 → 图片地址为空。已改用上传返回的文件 ID；万一仍取不到链接，直接用文件 ID 显示（不再空白）。
- 小程序未发布时 `release` 版码必然失败：现改为**先试正式码、失败自动换体验版码**；两者都不行才提示，且提示里明确「先用口令 / 邀请码」。
- 微信接口报错时有时**不抛异常**、只返回 `errCode`，旧代码会误报「empty buffer」；现在显式判错并如实回显原因。

调整
- 入班码弹层：生成体验版码时显示警示「只有体验成员扫码能进，正式版发布后自动换正式码」；文案改为「可扫码，或直接输入上面的口令 / 邀请码」。

---

## v0.6.1 · 2026-09-25
**主题：成员详情按钮间距 + 点名册（只有序号）也能导入**

修复
- 成员详情的操作按钮**中间没有间距**（`flex-grow` 把整行余量吃光、两个按钮贴在一起）→ 改用固定右外边距留缝，一行两个。

新增
- 导入名单支持**「序号 + 姓名」的点名册**（没有学号列时）：按该班学号前缀 + 序号自动补出完整学号（如 `0000000003` + `01` → `000000000301`），预览里会写明「将按班级学号补齐（如 …）」。
- 若该班没有可参照的学号前缀、或某行既无学号也无序号，会如实列为失败/跳过，不会写错数据。

---

## v0.6.0 · 2026-09-25
**主题：Excel 直接导入（自动建班）+ 解绑按钮修复 + 提醒入口收口**

新增
- 「成员与分组」→ 导入名单：可**直接从聊天选 Excel / CSV 文件**导入（.xlsx / .csv），不必再手动复制粘贴。
- 导入时若名单里有系统还没有的班级，可一键「**自动新建班级**」再导入（新建的班级可随本次导入一并撤回）。

修复
- 已绑定成员点开后**看不到「解除微信绑定」「设为管理员」按钮** —— 该页缺少身份字段（从「我的」拆出时漏带），现已补上。
- 成员详情的操作按钮改为**按内容自适应宽度**，不再固定 328rpx（长文案不再溢出、短文案不再被拉伸）。

调整
- 右下角「打开微信通知」胶囊**只在未开启时显示**；开启后自动隐藏（要再发测试提醒去「我的」）。

---

## v0.5.0 · 2026-09-25
**主题：名单导入增强（多格式 / 批量自动分类 / 可撤回）+ 班级成员增删**

新增
- 导入名单支持任意列序：「姓名,学号」「学号,姓名」，以及带班级列的整表（班级,学号,姓名,性别,指导员…）。
- 批量导入：一张含多个班级的名单可一次导入，自动按班级分类；导入前先「预览分组」，可逐个确认归属班级再写入。
- 撤回导入：每次导入都会记录批次，可一键「撤回」——删掉这次新增的人、还原被改过的姓名/分组。
- 超管 / 辅导员可单个「添加成员」「移出班级」（移出同时清掉未开始的值日）。

调整
- 「成员与分组」页顶部新增「添加」入口；导入弹层改为「粘贴 → 预览 → 确认」两步。
- 同班号不同专业（如示例专业B3班 vs 示例专业B1班）会标为「仅按班号匹配，请确认」，不会被静默串班。

修复
- 学号已属于其它班级时导入会**跳过并报告**，不再跨班改写归属（此前正是这类误导入的成因）。

---

## v0.4.0 · 2026-09-25
**主题：多班级系统 + 首页与课表体验调整**

新增
- 多班级：可新建班级、查看班级人员、生成邀请码 / 入班码、按班级导入名单。
- 超管 / 辅导员可跨班发布通知，支持「一键选某个班 / 全部班的班委」与「按职位」发送。
- 首页新增「查看班级」入口（超管 / 辅导员可见）。
- 新增 示例班级C（57 人已导入），示例班级B为空班待导名单。

调整
- 首页：管理员入口（成员与分组 / 发布通知）移动到「明日课次」正下方，其下依次为「查看通知」「查看班级」。
- 首页：值日提醒由整张卡片改为右下角悬浮胶囊，不再占用正文高度；入口文案改为「打开微信通知」。
- 课表：临时调课按钮移到左下角、新增课次按钮保留右下角；表格整体缩小并自适应屏幕宽高；没课时不显示周六日，调课后周末有课则自动显示。
- 班级管理页 UI 统一到全局设计规范（卡片 / 表单 / 按钮刻度与「发布通知」一致）。

修复
- 进入小程序首屏不显示「查看班级」，需切到其它页面再返回才出现。

---

<!-- 新版本请追加在本行上方（最新在上） -->

## v0.3.0 · 2026-09-23
**主题：通知与成员体验整合 + 性能优化 + 测试 / 正式隔离**

新增
- **通知完整闭环**：发布 / 接收 / 回执（发布人、超管可见确认人数与序号）；微信订阅消息提醒（值日 / 通知两类模板）。
- **成员与分组页**：查看全班、按分组筛选、设置班委与职位。
- **校历与临时调课**：临时换课、调课后周末自动显示。
- **自定义 tabBar**（原生小程序自定义底部栏）。

调整
- **首屏性能**：云函数预热、通知页缓存先渲染再后台刷新、Tab 切换无变化不重载。
- **测试 / 正式版隔离**：引入测试账号与辅导员账号体系；学号显示末两位；超管可切换测试账号以验证不同角色视角。

修复
- tabBar 闪烁、弹层滚动穿透、通知页打开慢等若干体验问题（详见 DETAILS.md §20 ~ §42）。

---

## v0.2.0 · 2026-09-18
**主题：值日轮转与排班自动化**

新增
- **值日自动排班**：学号末位奇偶分 A / B 组，每人按 `duty_count`、学号顺序轮转，跨周连续不重复，整班轮完才重置。
- **每日清扫 410 教室**（4 节课后、周一至周五）与课程值日共享同一轮转池，仅在值日页展示、不进课表。
- **AI 排班**：自然语言生成值日计划（DeepSeek），本地按「日期 + 节次」落库，保洁由轮转池统一补齐预览与落库。
- **换班申请 + 生活委员确认**；手动排班页（超管）。
- **绑定防爆破**：绑定入口开关 + 学号可推算防护三层防线。

---

## v0.1.0 · 2026-09-14
**主题：MVP 首发 —— 班级任务安排助理上线**

新增
- 原生小程序（WXML / WXSS / JS）+ CloudBase（MySQL 14 表、11 个云函数、78 个 SVG 图标）+ openid 登录。
- **示例班级A数据初始化**：示例学生、学期 16 周、加入口令 `<JOIN_TOKEN>`、邀请码 `<INVITE_CODE>`、`student_no` = 学号末 2 位。
- **两级管理员**：6 名 ADMIN 管课程 / 通知；示例成员01（学号 1）为唯一 SUPER，拥有解绑、值日、全课表管理权限。
- **可复现数据库脚本**：`init.sql`（含 `is_super` 列）+ `import_members.sql`（按 `student_no` 追加管理员 UPDATE）。
- 基础课表、值日提醒、通知雏形。

---

<!-- 早期逐轮修复（通知、值日轮转、换班、订阅消息、校历与临时调课、绑定防爆破、成员与分组等）的详细记录见 `.workbuddy/memory/DETAILS.md`（§1 ~ §42）。 -->
