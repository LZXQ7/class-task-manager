# 口径决策记录（DECISIONS.md）

> 目的：把「动手前钉死的需求口径」落成可追溯记录，防止 M4（用户口径未钉死就动手，返工量最大）复发。
> 与 `RULES-RECURRENCE.md` 的关系：那六节是**规则**，本文件是**规则的实例流水**——每条都对应一次真实确认，供 `check-decisions.js` 核对「有可追溯记录」，供人回看「当时为什么这么做」。
>
> ⚠️ 能力边界：`check-decisions.js` **只查记录存在性与结构**，不查记录内容对不对。正确性靠用户在动手前点头（AskUserQuestion），不靠正则。这是刻意的设计——把一个无法自动化的判断伪装成自动检查，只会制造 M2 假绿。

## 记录格式

每条决策一个 `## <YYYY-MM-DD> · <短标题>` 段，必含四行：

- **需求原话**：用户提出诉求的原话（不改写、不美化）。
- **我理解的口径**：动手前复述的、经用户确认的目标与边界。
- **触发文件**：本次口径覆盖的呈现类文件路径（wxml/wxss/admin-web public 等），供门禁关联。
- **确认结果**：用户明确的答复原文（如「确认，开始执行」「按推荐来」）。

> 纯逻辑修复、门禁脚本、发版脚本、文档改动**不需要**记录——它们不改用户可感知的呈现/行为，不属于 M4 返工源。

---

## 2026-11-27 · 用 grilling 追问「别默认我的问题定义正确」这条要求本身

- **需求原话**：「不要默认我提出的问题定义就是正确的。你先分析我真正想解决的底层需求，判断我有没有把症状误认为原因、把手段误认为目标。如果存在更值得解决的问题，直接指出来。」
- **我理解的口径**：用户不是要「我以后每次都质疑」，而是要「别因方向错而返工」。表层要求（让我先质疑）是手段，真实目标是减少返工。更值得解决的问题是上一轮复盘里 M4 我自己写下的「自动化承载：无」——返工量最大的一类却留着纯文本规则。经三轮追问确认：
  - Q1：作为长期原则，但**只在关键分叉触发**，不是每轮都质疑（避免弹窗疲劳与拖慢）。
  - Q2：目标是补 **M4 自动化承载为空** 的缺口，不是改「我回答前先分析」这个行为。
  - Q3：采用**分层承载**——正向预防靠关键分叉前置确认 + 决策落盘；自动化只做两件真事（查记录可追溯性、反向门禁钉死已回退特性），不造假绿门禁。
- **触发文件**：`DECISIONS.md`（新建）、`scripts/check-decisions.js`（新建）、`scripts/run_all_gates.sh`（接入）、`RULES-RECURRENCE.md`（M4 自动化承载更新）、双仓 `README.md`。
- **确认结果**：「按推荐来」→「我不知道三个都有什么区别，按最优的来」→「确认，开始执行 (Recommended)」。

---

## 2026-11-27 · 从第一性原理修「门禁检测信号源错配」

- **需求原话**：「从第一性原理出发，找到最本质原因，修复一下」。
- **我理解的口径**：不是再叠一个门禁，而是找检测层本身的错配。用 diagnosing-bugs 建隔离回路实测：门禁用 `git diff --name-only HEAD` 作信号源，而 `git diff` **看不见未跟踪文件**；「口径未钉死就动手」最高发场景恰是**新建页面/新交互**（返回 untracked）⇒ 最该触发时反而假绿。A/B 对照锁因：A 未跟踪新 wxml 假绿（exit 0），B `git add -N` 后同一文件立刻抓到（exit 1）。本质 = **表征（git 看见的变化）≠ 实体（用户可感知的呈现改动）**，防护装在最不会触发的地方。
- **触发文件**：`scripts/check-decisions.js`（信号源扩为 `git diff ∪ git ls-files --others --exclude-standard`，加信号源守卫 + 2 条变异自证）。
- **确认结果**：用户「修复一下」授权；diagnosing-bugs Phase 1 红色回路已实测、Phase 5 回归测试已固化、Phase 6 探针已清除。
- **修复后回路复测**：A/B 均 exit 1 并命中 `covered::`；门禁 11/11 自证全抓，零误报。

---

## 2026-11-27 · 二阶推演后发现「信号源修了、判定通道没修」，抽共享原语收口

- **需求原话**：「不要只考虑这个改动产生的直接效果。继续推演它的二阶、三阶影响，尤其关注对其他模块、用户行为、系统复杂度和长期维护成本的潜在影响。」→「我点错了，没看到选项，按推荐来」→ 选「抽共享原语并修残留 (Recommended)」。
- **我理解的口径**：不是继续叠门禁，而是把反复出现的同一根因（表征≠实体的信号源错配）收敛到一个实现。推演实证：① `git diff HEAD -- <未跟踪文件>` 输出 0 字节，而 `ls-files --others` 能看到它 ⇒ 上一轮虽然把未跟踪文件纳入 `changedFiles()`，但 `addedLinesOf()` 仍走 `git diff` ⇒ **新建 js 含 `wx.navigateTo` 依旧假绿**；② `check-no-api-key.js` 只用 `git ls-files -z`（受跟踪），未跟踪文件里硬编码 key 在私有仓门禁假绿；③ `normalize-eol.js` 早在 11-16 自行补过 `--others`，同根因第三次各写各的。经用户确认按推荐执行。
- **触发文件**：`scripts/lib/changed-files.js`（新建共享原语）、`scripts/check-decisions.js`、`scripts/check-no-api-key.js`、`scripts/normalize-eol.js`、`scripts/check-recurrence-rules.js`（守卫三处接入）。
- **确认结果**：「我点错了，没看到选项，按推荐来」→ 选择「抽共享原语并修残留 (Recommended)」。
- **落地与回路**：A/B 真实文件系统验证 —— 新建未跟踪导航 js ⇒ 口径门禁翻红且命中 `covered::`，删除后转绿；新建未跟踪硬编码 key 文件 ⇒ 密钥门禁红且命中文件，删除后转绿。三门禁自证 13/13、13/13、5/5 全抓。

---

## 2026-11-28 · 课表长按菜单按钮失效 + 遮罩矩形边缘

- **需求原话**：「课程表页，长按课程后的按钮没作用，并且点击边上后，按钮消失过程中，灰色遮罩边缘太明显了一个矩形。」（附 4 张真机截图：按钮已展开但点击无响应；遮罩淡出时露矩形边）
- **我理解的口径**：这是明确的 bug 修复，无口径分歧——① 格子长按菜单的三个圆形按钮点击必须生效（进入对应调课设置）；② 菜单出现/消失时遮罩边缘要柔和、不露矩形；③ 保持深浅色安全与既有「左下角悬浮按钮菜单」的拖动松手选中行为不变。诊断确认两个独立根因：按钮不可点是 `.rm-root` 的 `pointer-events:none` 继承到 `.rm-item` 致其 `bindtap` 收不到；矩形边缘是遮罩的 `press-shrink` 按压缩放 + 纯色背景（1.0.8.72 已在弹层遮罩修过、本组件漏同步）。
- **触发文件**：`miniprogram/components/radial-menu/index.wxml`、`miniprogram/components/radial-menu/index.wxss`（按钮 `pointer-events:auto` + 遮罩去按压缩放、改径向渐变）。
- **确认结果**：用户以 bug 报告形式授权修复，并在模式切换后明确「请继续完成未完成的任务」。诊断回路（真实 week.js 症状回放 + 门禁判据）先行判红，修复后转绿，未引入新的交互口径。

---

## 2026-11-28 · 演讲名单顺序改为轮转出场序 + 课程长按改为拖拽松手选中

- **需求原话**：①「先是 56，完了才是 2 号，56 在前面」（附截图：演讲卡上午 B 组显示「示例成员02 2 / 示例成员56 56」）；②「课程长按也是和左下角的按钮一样，而不是现在长按后再点按钮」（附截图：格子长按后弹出三个圆形按钮，仍需再点一下）。
- **我理解的口径**：① 组内顺序是**轮转出场序**，不是学号升序——游标走到 56 后回绕到 2，所以 56 必须排在 2 前面；AUTO 行按 `plan.rows` 顺序 `INSERT`，`speech.id` 递增即出场序，按 `student_no` 排会把回绕场景翻成 2→56。② 课程格子长按的交互口径**与左下角 FAB 完全一致**：按住展开、手指拖到选项上高亮、松手即选中、拖到空白处松手收回——不是当前「长按展开后再点一下按钮」。两处都要保持深浅色安全与既有弹层行为不变。
- **触发文件**：`cloudfunctions/schedule/index.js`（speechList 与 loadSpeechSessions 两处 SQL 的 `ORDER BY` 由 `m.student_no` 改 `sp.id`）、`miniprogram/pages/timetable/index.wxml`（page-meta 加 `rmShow` 锁滚动；有课格 + 空格子绑 `touchstart/catchtouchmove/touchend/touchcancel`；课程菜单加 `id="rm-cell"`）、`miniprogram/pages/timetable/index.js`（新增 `onCellTouchStart/Move/End` 转发给 `#rm-cell` 的 `moveTo/release`）。两处 SQL 与两处格子属同源，必须一起改（M1 同源漏改）。
- **确认结果**：用户以 bug 报告 + 体验口径形式直接授权，无需选择。两个反馈回路均先判红再修：`check-speech-rotate-order.js`（症状回放按学号复现 2→56、按 id 得 56→2 + 两处 SQL 接线 + 4 变异，红→绿）、`check-radial-menu.js` 扩展 `cellTouchForward`（判据红 + 3 变异，红→绿）。诊断阶段向用户展示了根因定位（SQL 排序字段 / 格子缺 touch 转发），用户未要求改口径。

---

## 2026-11-28 · 信息页班费显示「剩余班费」 + 后台单独授予「临时调课」

- **需求原话**：①「小程序信息页，班费下面……当前班费显示剩余班费」（附截图圈出「当前班费 ¥2800」）；②「后台管理页面，成员页，编辑成员可增加权限，设置课程表、调课」；追问后收窄为「仅调课权限吧」；③「后台页面要和小程序相照应，就是我在后台给谁权限，谁的小程序页面就会有相应权限的按钮，而不是每次都要更新小程序再上传审核」。
- **我理解的口径**：① 信息页那行读数必须是**余额**（后端 `feeSummary.class.balance = total − 已消费`）而不是总额，文案同步改「剩余班费」；字段名 `feeTotal` → `feeBalance`，避免状态语义漂移（M5）。② 只做**临时调课**一项，不做「设置课程表」；沿用 `speech_perm` 的「后台单独授予 + 登录实时下发」模式：写 `member.shift_perm`，`auth.login` 每次下发 `profile.canShift`，小程序课表页入口只读下发值——**后台改权限后无需发版/审核**。③ 不放宽 `requireCommittee`（还守着请假登记等），只给 `course.shiftSet/shiftRemove` 新增 `needShiftAuth`；原有班委的后端调课权不变，小程序入口仍维持「超管 + 被授权者」的窄口径，避免一次改动让所有班委突然多按钮。
- **触发文件**：`miniprogram/pages/classinfo/index.wxml`（文案 + `feeBalance` 绑定）、`miniprogram/pages/classinfo/index.js`、`cloudfunctions/admin-web/public/app.js`（成员编辑「单独授予权限（临时调课）」勾选框、列表 `+临时调课` 标签）、`cloudfunctions/admin-web/lib/mod-member.js`、`cloudfunctions/common/guard.js`、`cloudfunctions/course/index.js`、`cloudfunctions/auth/index.js`、`miniprogram/pages/timetable/index.{js,wxml}`、`scripts/migrate-shift-perm.sql`。
- **确认结果**：两处 AskUserQuestion 明确收窄：授权层级选「小程序端能力」；课表动作从「发布个人课表到全班」改「仅调课权限」。门禁先判红后修绿：`check-classinfo-fee.js`（20/20）、`check-classinfo-switch.js`（71/0）、`check-shift-perm.js`（12/12，5 变异全抓）。呈现类改动已按当日记录覆盖。

---

## 2026-11-28 · 调课交互四项玻璃弹层 + A/B 分组筛选 + 通知动作

- **需求原话**：「长按某个课程格子……长按后是这个样式，图片中白色底改成类似于底部导航栏的玻璃样式，仅本周调是这个样式，无需开始节次和结束节次，直接就是节次，一共五大节，1、2、3、4、5，无需调课原因。」「选择课次现在不清晰，ab组都混在一起比较杂乱，要筛选区分 A 组和 B 组，大课默认 AB 组都显示，调大课不论选的 A 组还是 B 组，都会一起调。」「调课应用后下面弹出存在 5 秒的提醒条，可选提醒条点击可同步更新值日和课前演讲。」「信息页增加通知……普通成员的信息页-通知，提醒调课，班费登记新的消费后也会写入通知。再检查还有无其他可以通知的。」
- **我理解的口径**：① 课程长按不再展开三项弧形菜单，改为一步进入四项玻璃弹层：仅本周调 / 多个周次 / 本周不上 / 编辑课程；左下角 FAB 的弧形菜单保持不变。② 单周次调课只保留五大节 1~5 的落位选择，不出现开始节次 / 结束节次 / 调课原因。③ 临时调课课次选择器默认「全部」，另可筛 A / B；全班课（`group_scope` 为空）在三种筛选下都显示；独立 A/B session 仍按各自节次独立调，不按课程名联动。④ 调课成功后的 5 秒提醒条是可选动作，点击才强制按当前游标重排值日与课前演讲；重排范围为源周 + 目标周，目标周仅在其前一周已有排班时继续轮转。⑤ 通知复用 `notice_msg` + `notice_msg_target` 双记录；调课按能力位分别定向，班费新增消费双记录分层，请假审批仅通知申请人；信息页恢复通知入口。⑥ 动作通知需后端二次鉴权、一次性消费，防止双击与并发重复消耗游标。
- **触发文件**：`miniprogram/pages/timetable/index.js`、`miniprogram/pages/timetable/index.wxml`、`miniprogram/pages/timetable/index.wxss`、`miniprogram/pages/classinfo/index.js`、`miniprogram/pages/classinfo/index.wxml`、`miniprogram/pages/notice/index.js`、`miniprogram/pages/notice/index.wxml`、`miniprogram/pages/notice/index.wxss`、`miniprogram/utils/notice.js`、`miniprogram/utils/api.js`、`cloudfunctions/common/system-notice.js`、`cloudfunctions/course/index.js`、`cloudfunctions/schedule/index.js`、`cloudfunctions/fee/index.js`、`cloudfunctions/common/review-demo.js`、`scripts/check-shift-ui-v2.js`、`scripts/check-shift-resync.js`、`scripts/check-system-notice.js`、`scripts/check-radial-menu.js`。
- **确认结果**：用户通过多轮 AskUserQuestion 明确选择「长按直接进入图二弹层」「全班课=空 group_scope」「强制按当前游标重排」「复用 notice_msg 双记录」「请假审批仅通知当事人」「重排源周+目标周且目标周看前一周是否已排」「按能力位分别定向」「班费双记录分层」「A/B 筛选默认全部」，并两次要求继续完成未完成任务。口径录于此，门禁只查可追溯性，不替代正确性判断。

---

## 2026-11-28 · 调整课程弹层三档吸附 + 弧形菜单避底栏 + 加号几何居中

- **需求原话**：「调整课程页显示不全，可以上下拖动，到30%、50%、顶部的位置有弹性吸附。」「临时调课会被底部导航栏遮挡，不要重合了。」「右边加号不在圆形中心。」「改动的所有功能都可以正常使用吗，例如调课，通知等，检测一下确保全部可用再出结果。」（附三张真机截图）
- **我理解的口径**：① 长按课程的「调整课程」弹层要一次容纳四项，并支持 Drag + Spring 的 snap points：可见 30% / 50% / 顶部三档；detents 用面板下移比例表达，分别是 0.7 / 0.5 / 0，非顶部档保留轻微 overshoot，边界超额继续 Rubber-banding。② 左下角弧形菜单的「临时调课」不得压到悬浮 tabBar：radial-menu 接收真实 `tabbarPx` 作为底部让位，仍整条弧平移，保持等间距与拖拽命中一致。③ 右下角「＋」不再依赖全角字形重心，改为横竖两条绝对居中的几何线。④ 「确保全部可用」按项目纪律只能做到确定性门禁、真函数回放、云函数线上包核验与路由冒烟；真机视觉与手势仍需用户设体验版验收，不得声称已完成真机验证。
- **触发文件**：`miniprogram/pages/timetable/index.js`、`miniprogram/pages/timetable/index.wxml`、`miniprogram/pages/timetable/index.wxss`、`miniprogram/components/radial-menu/index.js`、`miniprogram/components/bottom-sheet/index.js`、`scripts/check-timetable-polish-1093.js`。
- **确认结果**：用户以真机截图 + 明确诉求直接授权，无口径分歧；先建 `check-timetable-polish-1093.js` 判红（16 红），再修绿，并保留三组变异自证。

---

## 2026-11-28 · 启动预热五 Tab 首屏数据，切页秒显

- **需求原话**：「小程序打开后，五个页面都开始加载，而不是点到课程表、信息等页面后才开始加载。」澄清后用户明确：「是我需要让五个页面都开始加载，现在是我点开哪个页面，哪个页面才加载，这样首页加载完了，我想看值日或者课程表，还要再等加载。」
- **我理解的口径**：这是性能诉求，不是 bug 报告。微信小程序原生机制下 tabBar 页只有被点开时才创建实例，「启动就渲染五个页面」做不到（除非启动时静默轮转 switchTab，会闪屏 + 埋点污染 + 落地页抖动，已排除）。可行解 = 登录后后台预热五个 tab 页首屏数据到 req-cache / mem / notice，使切页时命中缓存直接渲染、不再等云函数。用户通过 AskUserQuestion 明确选择「五页首屏数据全预热」，而非「只预热慢的页」或「预热+页面预创建」。预热必须是纯优化：全部 `toast:false`、失败一律 catch 吞掉、不 await、不阻塞登录与首屏。按身份/权限门控预热（辅导员/超管/班委各自的数据范围），不得越权预热。
- **触发文件**：`miniprogram/app.js`（`_prefetchTabs()` 从 3 项扩到五页首屏）、`scripts/check-startup-prefetch-tabs.js`（新建，vm 真跑 + 变异自证）。
- **确认结果**：用户明确选「五页首屏数据全预热」。先建 `check-startup-prefetch-tabs.js` 判红（现状只见 3 项预热、10 红），再修绿，保留四组变异自证（去掉任一页关键预热必须翻红）。

---

## 2026-11-28 · 后台新增课前演讲页 + 班级通知页

- **需求原话**：「后台管理页面增加课前演讲页，检查一下小程序有什么可以增加到后台管理查看的。」
- **我理解的口径**：后台 admin-web 现有 14 页签完全无演讲、无通知明细视图；小程序端演讲数据（speech/speech_cursor/speech_publish/speech_setting，线上 84 行活跃）与通知（notice_msg 系列 33 行）教师端想核查却看不到。经 AskUserQuestion 四轮确认：①本轮加「课前演讲」+「班级通知」两页；②演讲页 = 只读 + 后台发布/撤回，通知页 = 只读；③演讲页独立 `speech` 权限位、默认学习委员+生活委员（+超管），与小程序端演讲排班权一致；④学生标识显示「姓名 + 学号尾 2 位」；⑤通知页独立 `notice` 权限位、默认超管+辅导员，回执只给数字不给逐人已读明细。发布/撤回是写操作，必须与小程序 `schedule.speechPublish` 共用同一套游标快照逻辑（`startCursorsOf` / `saveSpeechCursors` / cursor_snapshot 回滚 + 旧记录 pending 兼容），后台不得自造第二套（M1 同源漏改高危）。
- **触发文件**：`cloudfunctions/admin-web/lib/perms.js`、`cloudfunctions/admin-web/index.js`、`cloudfunctions/admin-web/lib/mod-speech.js`（新建）、`cloudfunctions/admin-web/lib/mod-notice.js`（新建）、`cloudfunctions/admin-web/public/app.js`、`cloudfunctions/admin-web/public/index.html`、`cloudfunctions/common/speech-core.js`（抽共享游标逻辑）、`cloudfunctions/schedule/index.js`（改为引共享）、`scripts/check-admin-nav-order.js`、`scripts/check-admin-speech-notice.js`（新建）。
- **确认结果**：用户逐项确认页面范围 / 操作范围 / 权限归属 / 学号口径 / 通知页权限。先建 `check-admin-speech-notice.js` 判红，再修绿并保留变异自证；部署前下载线上包 diff，code update 后复核 DB_* + VPC。

---

## 2026-11-28 · 修 1.0.8.96 演讲页「缺少周次」首次加载失败

- **需求原话**：真机截图「课前演讲」页报错——加载失败 / 缺少周次 / 重试。
- **我理解的口径**：这是 1.0.8.96 演讲页的负载 bug，不是新功能。根因两层：①前端 `renderSpeech` 首次 `state.spWeek=0`，拼 query 时 `state.spWeek ? '&week=' : ''` 省掉 week；②后端 `mod-speech.listSpeech` 的 `if (!wk) throw 缺少周次` 直接拒绝。管理视角「不填 = 本周」，与前端输入框 placeholder「本周」同义，故采用**后端缺省周次兜底**（H1），而非前端硬编码默认值（假修复）或前端自行算周次（前端无班级配置数据）。周次真源 = `common/week.currentWeek`，按班级 `term_start` + `total_weeks` 算；`getConfig` 返回驼峰 `termStart/totalWeeks`，`currentWeek` 读下划线 `term_start/total_weeks`，**必须显式映射**（传整 cfg 会得到 NaN 周次）。后端回传 `week` 让前端回填 `state.spWeek`，否则发布按钮 `if (!state.spWeek)` 守卫仍误拦。
- **触发文件**：`cloudfunctions/admin-web/lib/mod-speech.js`（缺省周次兜底 + 回传 week）、`cloudfunctions/admin-web/public/app.js`（回填 state.spWeek）、`scripts/check-admin-speech-week.js`（新建，真跑后端函数体 + 真实 week 模块，6 项判据 + 2 组变异）。
- **确认结果**：先建 `check-admin-speech-week.js` 判红 4 项（复现「缺少周次」），再修绿 7/7。回路用真实 `week.js` 替掉 stub，专门抓「getConfig 驼峰 vs currentWeek 下划线」契约错配（传整 cfg → NaN）。真实生产库回放：当前周算出 11、该周 17 条名单。用户选完整发版 1.0.8.97。

---

## 2026-11-28 · 后台补齐小程序内容编辑入口（服务端票据桥接）

- **需求原话**：「小程序内容能在后台页面编辑的，都加上编辑入口。」
- **我理解的口径**：先盘点小程序端所有写操作与后台 16 个页签的真实增删改能力，列出 A 类（已有页签但只读/半只读）、B 类（完全无页签）、C 类（个人私有/原生能力，不搬后台）。用户通过两轮 AskUserQuestion 确认：①覆盖 A 类全部门窗 + 新增作业页，不含 app_config 与教职工管理页；②个人私有数据保持只读；③高影响写操作仅超管且必须二次确认；④走完整发版闭环。技术路线上用户明确选择「服务端票据桥接」——在共用鉴权层开一条仅服务端可用的票据通道，后台调用现有云函数 action，逻辑零复制；代价是改动安全核心并全量重新部署 13 个云函数。
- **触发文件**：`cloudfunctions/common/admin-bridge.js`（新建）、`cloudfunctions/common/guard.js`、`cloudfunctions/admin-web/lib/bridge.js`（新建）、`cloudfunctions/admin-web/index.js`、`cloudfunctions/admin-web/lib/perms.js`、`cloudfunctions/admin-web/public/app.js`、`cloudfunctions/admin-web/public/index.html`、13 个云函数 `index.js` 入口、`scripts/check-admin-bridge-edits.js`（新建）、`scripts/check-admin-nav-order.js`、`scripts/check-demo-backend-readonly.js`。
- **确认结果**：链路安全口径 = 票据只由后台服务端用 HttpOnly Cookie 中的 sid 签发、60 秒过期、验票回查 admin_session/admin_user/member 三表、票据 memberId 必须与会话一致、非超管不能跨班覆盖 class_id；权限判定仍在后台路由 requirePerm / requireSuperSession，云函数侧只负责「这是一个有效后台账号」。后台页签权限与小程序内部角色判定不一致时，按小程序端真实能力收敛按钮可见性（学习委员不列作业页、调课与备注仅相应角色可见），避免「可点却 403」。

---

## 2026-11-28 · 作业功能彻底下线 + 新增编辑按钮统一到现有 UI

- **需求原话**：「新 ui、按钮那些和现有 ui 统一；删掉作业，包括小程序。」
- **我理解的口径**：上一轮 1.0.8.98 给后台新增的编辑入口中，表格行内操作误用了 `btn btn-sm` / `btn btn-sm btn-danger`，而 `admin.css` 从未定义 `.btn-sm`，导致渲染成常规填充按钮，与全站表格操作列的 `.link` / `.link-danger` 文字按钮不一致 ⇒ 统一为 link 体系。作业是用户明确要删的整条产品线，经 AskUserQuestion 定口径：①小程序作业页 + 首页播报/入口 + 后台作业页签 + `homework` 云函数 + 公共限制模块 + `cron-weekly` 的附件回收逻辑全部删除，**数据库历史作业记录与云存储附件保留不清理**（不可逆操作不做）；②首页「张三 提交了《XXX》」播报一并删除；③走完整发版闭环。删除采用「先建判红门禁 → 断后端依赖 → 删前端 → 清门禁断言 → 全量回归」，避免漏改运行时死引用与门禁新红。
- **触发文件**：`miniprogram/pages/homework/`（整个目录）、`miniprogram/pages/home/index.js`（播报与快捷入口）、`miniprogram/pages/home/index.wxml`、`miniprogram/pages/home/index.wxss`、`miniprogram/app.json`、`miniprogram/app.js`、`miniprogram/app.wxss`、`miniprogram/utils/api.js`、`miniprogram/utils/homework-limits.js`、`miniprogram/utils/req-cache.js`、`cloudfunctions/admin-web/public/app.js`（作业页/VIEWS/埋点标签 + 按钮统一）、`cloudfunctions/admin-web/public/index.html`、`cloudfunctions/admin-web/index.js`、`cloudfunctions/admin-web/lib/perms.js`、`cloudfunctions/homework/`（整个目录）、`cloudfunctions/common/homework-limit.js`、`cloudfunctions/common/review-demo.js`、`cloudfunctions/cron-weekly/index.js`、`scripts/check-homework-removed.js`（新建）、`scripts/check-admin-ui-consistency.js`（新建）、6 个作业专项门禁与 8 处断言修改。
- **确认结果**：先建 `check-homework-removed.js`（67 红）与 `check-admin-ui-consistency.js`（7 红）判红，再逐项修绿。三个最高风险点已纳入判据：`cron-weekly` 对已删 `homework-limit.js` 的 require、`sync-common.js` 只复制不删除旧副本（16 份需手清）、`check-admin-web.js` 用 `homework_open` 行做变异锚点（删后必须换锚）。历史版本记录（CHANGELOG/HANDOFF/DECISIONS 旧条目）保留不回改。

---

## 2026-11-30 · 通知页两条修复线合流（审批展示 + 分类筛选/已读/动效）

- **需求原话**：「体验版通知页缺少'某某已审批'展示，需合并审批展示与通知页修复两条代码线并回归全部通知功能。1.0.8.100 发布包包含请假待审批通知显示'某某已审批'的实现；通知筛选/已读/删除等修复构建自另一条分支，未完整包含该展示，导致两个体验包功能不一致。必须同时保留：审批展示的 canApprove 权限门控和普通成员不可见规则；通知分类筛选、点开已读、一键已读、左滑删除/回收站、下拉刷新、切班重进、删除飞行动效与堆叠动效；系统通知、调课通知和请假通知的现有语义。」
- **我理解的口径**：这是历史已定口径两条代码线的**合并基线**，不是新需求、不改呈现规则——①审批展示沿用 11-29 已确认「按现有审批权、仅审批人可见、approvedByName 后端按 canApprove 门控下发、普通成员恒空」；②分类筛选/点开已读/一键已读沿用 11-29 已拍板的方案2及真机回归三条修正（needAck/动作通知跳过、hasContent 取 `_all`、onFilter 显式传 key）；③两项动效沿用当日 card91「授权按文字自行定动画方案」已落地的飞行期高度收拢 + 堆叠淡入。主工作区 22 个文件是行尾差异（git blob 与 HEAD 一致、无内容改动），不 reset/checkout 覆盖，新工作只在独立分支；本轮只落本地源码与门禁，不 push main、不部署云函数、不上传体验版、不碰线上数据。
- **触发文件**：`miniprogram/pages/notice/index.js`、`miniprogram/pages/notice/index.wxml`、`miniprogram/pages/notice/index.wxss`、`miniprogram/utils/notice.js`、`cloudfunctions/adjust/index.js`、`cloudfunctions/media/index.js`、`scripts/check-notice-center.js`、`scripts/check-notice-filter-sync.js`、`scripts/check-leave-approved-display.js`、`scripts/check-notice-motion.js`、`scripts/check-notice.js`、`DECISIONS.md`（本条）。
- **确认结果**：呈现口径均由既往决定钉死（card91 动效方案自定、card40/79 请假审批显示与上传、11-29 通知中心方案2与三条真机回归、11-29 审批展示仅审批人可见），本轮按「小程序修Bug」规则派单的明确保留清单执行机械合流，无新增产品方向分歧；真机验收由本人在体验版完成，本轮不做线上/真机取舍。

---

## 2026-11-30 · 全量有效修复线单一本地整合基线（feishu-mp-code-merge）

- **需求原话**：「将当前未提交改动、体验版已有功能和近期仍有效的修复整理为单一可上传本地基线，排除备份与废弃分支；完成全量门禁和真机验收清单，不部署、不上传、不发布。」「以用户体验版应具备的完整功能为业务目标，而不是按版本号外观或盲目合并所有分支。」
- **我理解的口径**：跨领域对标后选**发布列车式单一基线**：消费级 App 走「切发布分支→只挑已验证修复→冻结→全量回归→单一包交付」；效率工具/协作产品（Linear/Notion）走「主干合并 + 远程开关」，但小程序无远程配置、开关会留永久代码分支，长期维护成本更高；包管理器用「版本号即契约」，仅在全量绿后 bump。对个人主体微信小程序，最优解 = 在通知基线 `e1296ce` 上合入四条已验证修复线（请假审批即时移除+幂等、首页班委行动卡、临时调课目标周次、06:00 日程提醒只认已发布且星期四文案），保留各自源码分支以便单条回退，历史备份/旧实验/已替代分支（含 1622 被 1513 重写替代）不并入。二三阶推演：①审批展示与幂等同改 `adjust/index.js` 是 M1 同源高危，须以现网 CAS + linkName 语义逐项合并并用两条门禁双向钉死；②四条线合入一个包使真机一次验收覆盖全部，但任一回归会阻塞整批，故保留源分支可单独摘除；③新增门禁脚本会抬高全量门禁数量，须与红基线对比确认零新增红；④版本号收敛到 1.0.9.1（1424 已定），避免与已上传的 1.0.8.100 开发版错位。本轮只落本地源码与门禁，不 push main、不部署云函数、不上传开发版/体验版、不送审发布、不改线上数据。
- **触发文件**：`miniprogram/pages/notice/index.js`、`miniprogram/pages/notice/index.wxml`、`miniprogram/pages/notice/index.wxss`、`miniprogram/pages/home/index.js`、`miniprogram/pages/home/index.wxml`、`miniprogram/pages/home/index.wxss`、`miniprogram/pages/leave/index.js`、`miniprogram/pages/timetable/index.js`、`cloudfunctions/admin-web/public/app.js`、`miniprogram/utils/notice.js`、`cloudfunctions/adjust/index.js`、`cloudfunctions/media/index.js`、`cloudfunctions/cron-weekly/index.js`、`miniprogram/utils/config.js`。
- **确认结果**：呈现口径均为既往决定钉死（card113 合流范围、card98 动效、card32/28 审批展示、card29 站内提醒、card91 动效方案自定、11-29 通知中心方案2），本轮按规则派单的执行清单做机械合流，无新增产品方向分歧，故不再发 ask；真机验收由本人设体验版后完成，本轮不做线上/真机取舍。
---

## 2026-11-30 · 请假审批通过后卡片即时消失 + 审批通知幂等

- **需求原话**：「请假审批页面，点击通过后，卡片未消失，再次点击后，通知页面就会多出一个‘你的请假申请已通过审批’，修复，并且将多出的‘你的请假申请已通过审批’卡片清掉，因为请假数据就没有这个。」验收要求覆盖单次通过、快速连点、网络重试及通知页无重复。
- **我理解的口径**：① 审批请求成功（含后端返回 `already`）后该待批卡片必须立即从列表移除，失败时保留并给出准确提示；② 快速连点 / 请求超时重试只允许产生一条真实审批通知，不允许重复写入 `notice_msg`；③ 通知与请假状态一致，只保留真实成功审批对应的那一条，历史多出的孤儿通知需**精确识别**后清理，禁止误删正常记录（清理涉及线上数据，单独请本人拍板后才动）；④ 审批人和申请人的其它列表、值日 LEAVE 标记、真实通知文案与展示口径均不变，不新增界面元素。
- **触发文件**：`miniprogram/pages/leave/index.js`（审批成功即时移除 + 待批列表强制拉新）、`miniprogram/utils/request.js`（`approve/reject` 纳入写动作判定）、`cloudfunctions/adjust/index.js`（`leaveApprove` 条件 UPDATE 原子闸门）、`scripts/check-leave-approve-idempotency.js`（新建门禁）。
- **确认结果**：用户以 bug 报告 + 明确验收口径直接授权修复，未新增呈现口径；线上多余通知清理与云函数部署/开发版上传列入本轮 ask 卡片，待本人决定后执行，不默认已授权。
---

## 2026-11-30 · 首页班委行动卡（待审批请假 / 待确认换班）

- **需求原话**：「首页新增角色化班委行动卡，汇总待审批请假与待确认换班并提供直达入口。」用户拍板选择「实装方案1：班委行动卡」（card 69）。
- **我理解的口径**：在首页加一张仅角色可见的「待你处理」卡：只汇总**需要本人决策**的两类动作——待审批请假数（数据源 `leavePendingList`，由 `app.canApprove()` 门控）与待确认换班数（数据源 `adjust.pendingList`，由 `app.canSchedule()` 门控）；显示最近更新时间与刷新状态；点击分别直达请假审批页与「我的」页已有的换班确认弹层。只在本人具备对应能力且至少一项待办大于 0 时展示，普通成员不得看到空卡。沿用后端既有班级与权限口径（超管全库、班长/副班长/生活委员本班），不放大任何接口权限，不用 `dutyToday.pendingSwapCount` 冒充待本人确认的队列，不新增表/不新增第二套待办数据，不把计数写进 homeSnap 等持久缓存。汇总请求独立静默加载、不阻塞 dutyToday 首屏，并防止 onShow 重复并发；切换账号、切班、返校、下拉刷新、审批/确认处理后重新拉取；网络失败保留上次成功数字与更新时间并标注失败，不清零伪装成「暂无」。与通知中心职责分开。跨领域对标：待办工具 Today 视图、邮箱待处理收件箱、客服待分配队列——只聚合需本人决策的动作、给数字+直达，不复制通知流。二阶/三阶推演：① 独立请求避免拖慢首屏与并发放大；② 数字只来自现有接口，不改审批/换班状态机；③ 失败保留旧值避免「0 待办」误导与串号；④ 身份/班级指纹变化时丢弃在途响应，避免串行残留；⑤ 不持久化降低切号隐私风险；⑥ 不加弹层，避免动 page-meta 滚动锁与入场动画档位（M1 同源多点漏改）。
- **触发文件**：`miniprogram/pages/home/index.js`、`miniprogram/pages/home/index.wxml`、`miniprogram/pages/home/index.wxss`、`cloudfunctions/admin-web/public/app.js`（两个直达入口埋点补中文映射，避免后台统计页裸奔英文 key）
- **确认结果**：用户拍板选择「实装方案1：班委行动卡」（card 69），需求口径已给定，无需再问。
---

## 2026-11-30 · 06:00「日程提醒」错误归属 / 排班变更后陈旧提醒

- **需求原话**：「用户补发截图确认：06:00日程提醒显示其12-03有值日/课前演讲，但本人明确两项均无。请核对cron-weekly生成提醒、duty/speech、接收人映射及通知页展示，修正错误归属或排班变更后的陈旧提醒；只显示本人当前有效事项，文案含『3天后（2026-12-03）星期四，你有：』，补回归测试；不部署、不改线上数据，勿再以缺截图退回。」
- **我理解的口径**：线上 06:00 的「日程提醒（YYYY-MM-DD）」来自**从未并入 main 的功能分支**（`autoloop/feat-20261129-1622` 的 `remindUpcoming`，线上已部署、仓库 main 没有），它把目标日（今天+3）当天的 `duty` / `speech` **原始草稿行**冻结成通知正文，且按标题去重 ⇒ 排班重排 / 未发布草稿导致的错误归属永久无法自愈。修复口径：①在 `cron-weekly` 以**发布态门禁**（`schedule_publish` / `speech_publish` 均须 `PUBLISHED`，与 `schedule.listWeek` / `speechList` 学生可见口径同源）+ 规范过滤（`status<>SWAPPED_OUT`、`group_tag<>'X'`、`NOT_TEST`、ACTIVE、有 openid）只取**当前有效事项**；②文案按用户给定原话加星期几：`3天后（YYYY-MM-DD）星期四，你有：…`；③把「按标题 INSERT 跳过」改为**按（标题, 接收人）upsert**：内容变化就 UPDATE 自愈，无有效事项就改成「当前没有安排」文案，不新增行、不删行；④`media.msgList` 把 `publisher_id=0` 系统通知从 INNER JOIN 漏掉改为 LEFT JOIN + `COALESCE(...,'系统通知')`。本轮只改仓库代码，不部署云函数、不改线上数据、不删任何通知行；线上存量错误通知留待下次部署后的 06:00 运行自愈，由本人决定是否部署。
- **触发文件**：`cloudfunctions/cron-weekly/index.js`（提醒生成与文案）、`cloudfunctions/media/index.js`（系统通知可见性）、`scripts/check-upcoming-reminder.js`（回归门禁）、`scripts/check-clean-label.js`（require stub）、`DECISIONS.md`。
- **确认结果**：用户本轮以 bug 报告形式直接下达修复指令并给出确切文案；card 90 要求的「补发当时那条提醒的截图或原文」已由本轮事件确认满足，且明确「勿再以缺截图退回」。呈现文案口径即上述用户原话，无需另行拍板；部署、设为体验版、改线上数据均不在本轮授权内。
---

## 2026-11-30 · 体验版四项呈现修复（通知堆叠 / 已审批标签去重 / 助教室文案 / 日程提醒隐私）

- **需求原话**：①「通知页往下滑动，卡片到上面这个位置就固定住了，很奇怪」「现在看不出来堆叠效果，只能感觉卡片突然固定住了，然后也没有多个卡片堆叠的效果，仅能看到最后固定住的卡片，而且不要放在底层，可以放在顶层」；②「这些日程提醒，我在3天后并没有课前演讲和值日」「将所有『保洁』改为『助教室』」；③「右上角的已审批和卡片下面都有显示已审批，仅保留下面的，并且样式和右上角这个绿色的一样」；④「首页的『待你处理』行动卡现在是否正常」。
- **我理解的口径**：①通知堆叠旧实现 `top=TOP-d*STEP` 让旧卡跑到新卡上方却被低 z 盖住、三层只差 32rpx ⇒ 只看到一张「固定住的卡」；改为 `top=TOP+d*STEP`（最新贴顶、旧卡往下错开 48rpx 露出顶边），堆卡层级从 10 起（高于未进堆卡 5、低于飞行卡 60）⇒ 钉住的卡在最上层可见、看得出一摞。②线上 10 条 11-30 日程提醒经逐条核对**完全对应 12-03 已发布真实排班**（发给示例成员13/示例成员53等当事人，非发给示例成员01），属有效通知，**不删数据**；用户看到是因「按班查看」让管理者看到本班同学的 PICK 通知 ⇒ 在 msgList 的 WHERE 链加独立约束：非日程提醒放行，日程提醒（`title LIKE '日程提醒（%'`）只在 target 含 viewing member 时可见；其它通知逐字不变。用户可见文案「保洁」全部改「助教室」（小程序值日页、网页后台、cron 提醒正文、course/schedule 错误提示/原因），代码标识符/函数名/注释不动。③删除通知卡片右上角的「某某已审批」标签，只在底部保留一处，底部样式改成右上角同款绿色胶囊（`--success`/`--success-bg`）。④首页班委行动卡逻辑核查结论为正常（门禁 8/8、0 待办隐藏、权限门控、串号防护、失败保留、接口链路完整），本轮不改。
- **触发文件**：`miniprogram/pages/notice/index.js`（堆叠参数/公式/层级）、`miniprogram/pages/notice/index.wxml`（去右上角标签、底部加 approved 类）、`miniprogram/pages/notice/index.wxss`（绿色胶囊样式、层级注释）、`miniprogram/pages/duty/index.wxml`（助教室文案）、`cloudfunctions/cron-weekly/index.js`（提醒文案）、`cloudfunctions/media/index.js`（日程提醒隐私约束+参数）、`cloudfunctions/admin-web/lib/mod-duty.js`、`cloudfunctions/admin-web/lib/mod-swap.js`、`cloudfunctions/admin-web/public/app.js`、`cloudfunctions/course/index.js`、`cloudfunctions/schedule/index.js`（助教室文案）、`scripts/check-notice-motion.js`、`scripts/check-leave-approved-display.js`、`scripts/check-upcoming-privacy.js`、`scripts/check-jiaoshi-label.js`（4 门禁）。
- **确认结果**：三项呈现口径经 AskUserQuestion 拍板：①堆叠选「保留但改成不钉住、多层可见顶层在上」（用户自由文本细化：看不出堆叠、钉住的卡放顶层）；②日程提醒选「两者都做」，但线上核对证明数据有效后用户改口「不删、只修可见性」（避免误删 10 位同学真实提醒）；③文案替换选「全部用户可见文案」。首页行动卡仅核查不改。真机效果由本人设体验版验收，本轮视觉不靠门禁判定。
---

## 2026-11-30 · 通知堆叠锁定（最多 3 张，继续下滑不重堆）

- **需求原话**：「最新卡片贴顶，卡片依次向下错开，最多显示3个，就可以，继续往下滑不重新堆叠，现在一直向下滑会反复堆叠。」
- **我理解的口径**：1.0.9.9 的多层堆叠已做到「最新贴顶、旧卡往下错开、最多 3 张」，但堆成员按 `from = max(0, passed - MAX_STACK)` 随 `passed` 滚动持续更新，导致一摞卡片不断拆了又堆（用户说的「反复堆叠」）。修复：堆一旦凑满 MAX_STACK 张就**锁定成员**，后续下滑不再重算；只有**列表整体变更**（load / 切分类 / 一键已读 / 删除 / 切班恢复）才解锁重堆——这些都是显式操作而非滚动，不该受「不重堆」约束。用户没有要求改变层级方向（最新贴顶、向下错开）与张数上限（3 张），这两点保持 1.0.9.9 口径不动。
- **触发文件**：`miniprogram/pages/notice/index.js`（`_applyPile` 加 `_pileLocked` 守卫与锁定；onFilter / onReadAll / load / _doDelete 四处解锁）、`scripts/check-notice-motion.js`（锁定契约 + 数值回放 + 变异自证）。
- **确认结果**：用户以明确的界面行为口径直接下达，无方向分歧，不再发 ask。真机效果由本人设体验版确认；门禁只保证「堆满后下滑不再换成员」的逻辑契约，不判定视觉。
---

## 2026-11-30 · 通知堆叠口径二次修正（撤销锁定，改滑动窗口）

- **需求原话**：「三张后剩下的也继续堆叠但是不用刷新重堆，视觉上最大就三张。」
- **我理解的口径**：上一条「堆满锁定 + 刷新解锁」是对「反复堆叠」的过度纠正——用户真正要的是：堆成员**随下滑持续前进**（三张之后剩下的卡片也继续入堆，滑动窗口 `from = passed - MAX_STACK`），但**视觉上始终最多 3 张**、且**不靠刷新触发重堆**（去掉 load / 切分类 / 一键已读 / 删除四处的锁定解锁），全程沿用增量 patch 不整批重建。层级方向（最新贴顶 top24rpx、旧卡下错 48rpx）、上限 3 张保持 1.0.9.9 口径。「不用刷新重堆」= 滚动自然推进，不是「不许列表刷新时重算」（列表整体变更仍要按新下标从头算，这是 `_passed` 重置的职责，与锁定无关）。
- **触发文件**：`miniprogram/pages/notice/index.js`（移除 `_pileLocked` 守卫、锁定语句与 4 处解锁，恢复滑动窗口）、`scripts/check-notice-motion.js`（判据从「锁定」改为「滑动窗口前进 + 上限 MAX_STACK + 无锁定守卫」，数值回放验证成员随滚动前进而每帧最多 3 张）。
- **确认结果**：用户连续两轮细化同一处视觉行为，本轮以最新原话为准，撤销 1.0.9.10 的锁定实现；上一版 DECISIONS 保留作历史，不回改。真机效果由本人设体验版确认，门禁只保证逻辑契约不判定视觉。

---

## 2026-12-01 · 请假预览与排班冲突预警（假条就地预览 + 已发布冲突软提示 + 站内驳回弹层）

- **需求原话**：用户 2026-12-01 在「小程序每日体验洞察」卡片拍板实装【方案3：请假预览与排班冲突预警】，原文要点：「假条上传就地预览……在上传假条后就地展示假条缩略图卡片，支持点击调用 wx.previewImage 查看大图核对，并保留重传操作，避免盲传拍糊/错图」「区间已发布值日/课前演讲冲突提示……只做提示，不自动改写或回退值日/演讲轮转游标」「将驳回确认从原生 wx.showModal……升级为站内 bottom-sheet / dialog 弹层，提供常用快捷理由芯片 + 可选短句输入；不填原因也允许直接确认驳回」。
- **我理解的口径**：①**假条就地预览**：沿用表单已有 `imageThumb`（本地临时路径），上传成功后展示可点击放大的缩略图卡片，并重申「重新上传」入口；这是对 2026-11-12「删掉表单缩略图」口径的**显式反转**（旧问题是静态黄底图无核对手段，新诉求是即传即看+放大核对），因此同步改写 `check-leave-jiatiao-image` 的判据并注明新旧决策日期；仍**不提供删除链接/onRemoveImage**，重传即覆盖。②**冲突软预警**：新增只读 action `leaveScheduleConflicts`，用 SQL `JOIN schedule_publish/speech_publish ... status='PUBLISHED'` 把未发布周的行直接挡在结果外（不靠「先算周再查状态」两段式，杜绝草稿泄露），只数当前有效行（`duty.status IN ('PENDING','ONGOING')` / `speech.status='PENDING'` 且 `<>'SWAPPED_OUT'`）；提单页日期变更后提示本人命中项，审批 Tab 的 `leavePendingList` 每项回带申请人冲突摘要。单一后端 helper 同时服务两处（M1 同源防漂移），纯提示、不动值日 LEAVE 标记与演讲游标、不阻断提交。③**站内驳回**：leave 页新增唯一 `<page-meta>` 滚动锁（覆盖 `rejectSheetShow`）与全站 `bottom-sheet` 弹层（footer 固定操作条），快捷理由芯片 + 可选短句；后端 `leaveApprove` 驳回分支读 `rejectReason`，去换行/压缩空白、限 30 字，非空时拼入「请假未通过」站内通知正文，**不新增数据库列**、不动 CAS 幂等与班级隔离。跨领域对标：效率工具（Linear/Todoist）的提交前软冲突 inline 提示、日历工具（Calendly）只暴露已确认档期不暴露草稿、消费级 OA（钉钉/企微）的即传即看与快捷驳回理由、协作工具（Notion）的可选理由低摩擦交互。对个人主体微信小程序的最优解 = **零新表/零新云函数/零游标改动**，全部落在现有 `adjust` 一函数 + 三个前端文件：每多一张表/一个云函数就多 17 份 common 副本同步、多一条部署链、多一组门禁，长期维护成本远高于「把摘要塞进既有通知正文」的收益。二三阶推演：① 表单缩略图回归与旧门禁直接冲突 → 改门禁必须写明来源与日期，避免被当成「删测试求绿」；② 日期每次变更都发只读请求 → 加请求序号防旧响应覆盖新选择（串号），日期非法时清提示；③ 待批列表每项多摘要 → 用**批量 2 查询 + 前端按各自区间过滤**，不做 N+1，摘要限 3 项防包体膨胀；④ 已发布门禁极严 → 预览后到提交前若有新发布，审批侧在服务端**现算**，保证审批人看到的是最新已发布态；⑤ 驳回理由写入通知正文 → 限制长度并清洗换行，沿用通知既有截断样式；⑥ 新增 page-meta 与弹层 → `check-scroll-lock` 会强制覆盖性，须一次写对；⑦ 门禁数量上升 → 全量对比红基线确认零新增。
- **触发文件**：`miniprogram/pages/leave/index.js`、`miniprogram/pages/leave/index.wxml`、`miniprogram/pages/leave/index.wxss`、`miniprogram/pages/leave/index.json`、`miniprogram/utils/api.js`、`cloudfunctions/adjust/index.js`、`scripts/check-leave-jiatiao-image.js`、`scripts/check-leave-conflict-preview.js`（新建）、`DECISIONS.md`（本条）。
- **确认结果**：方案范围与三处呈现口径已由用户 2026-12-01 卡片拍板（方案3），无新增产品方向分歧，本轮按规则派单执行机械落地；**不部署云函数、不上传开发版/体验版、不送审、不改线上数据**——部署与真机验收由本人在回执中另行拍板。真机效果由本人设体验版确认，门禁只保证逻辑契约与草稿隔离，不判定视觉。
---

## 2026-12-02 · 值日/演讲本人聚焦 + 我的页换班申请入口闭环

- **需求原话**：用户拍板「方案一和方案二。方案一不要一键群发文案。」——方案一 = 值日与课前演讲的「本人聚焦」（仅本人高亮 + 只看我的，明确裁掉「复制排班 / 一键群发文案」且本期不实装方案 3）；方案二 = 我的页换班申请入口闭环（修复生活委员看不到「换班待确认」、普通成员提交后无追踪/撤销入口的断链）。本轮为纯前端改动，不部署云函数、不上传开发版/体验版、不改线上数据。
- **我理解的口径**：跨领域对标后取最优解——①「只看我的」借鉴 Todoist/Things 的「Assigned to me」与日历类 App「只看我的日程」：一个视图级轻量开关就地重筛当前列表，不另开页面、不保存为持久模式（避免切号后残留）；演讲本人高亮借鉴值日页既有 `.dt-row.mine` 的 `brand-light` 令牌底色，只在姓名胶囊加一层内描边环，深浅色共用令牌，不动 `speechNameCells` / `speechSlotGroups` 既有门禁锚点（isMine 在加载后单独派生，不塞进分组函数的入参）。②换班入口借鉴钉钉/企微审批中心「待我审批 / 我发起的」双视角收敛：复用现有 st-3 卡片与现有 appShow 弹层，按 canSchedule 互斥展示「换班待确认」或「我的换班申请」，不新增页面/请求/云函数。二三阶推演：①筛选一律走展示层 `wx:if`，底层 `days`/`activeDays`/`speechDays` 不动，「已结束」弹层与切周/切班/切视图继续用原数据，避免陈旧视图；②isMine 在 `loadSpeech()` 里按 `memberId === profile.id` 现算，身份重校变更时补一次 `loadSpeech()`，防止模拟切号后还高亮旧身份；③外层卡片同时放宽到 `canSchedule` 与普通成员（非辅导员），但辅导员无管理行时整卡不渲染，避免空卡；④弹层内「我的申请」标题与空态改按 `apps` 判定，普通成员不再看到无标题的裸列表；⑤不加 page-meta 新标志、不动 st-1~st-5 连续档位、不新增剪贴板/群发按钮，长期维护成本近零；⑥新增两条专项门禁并跑全量对比红基线，零新增红。
- **触发文件**：`miniprogram/pages/duty/index.js`、`miniprogram/pages/duty/index.wxml`、`miniprogram/pages/duty/index.wxss`、`miniprogram/pages/mine/index.wxml`。
- **确认结果**：用户已以「方案一和方案二。方案一不要一键群发文案。」明确拍板范围与裁剪项，无新增产品方向分歧；本轮按规则派单机械落地，不再发 ask；真机效果由本人设体验版验收，门禁只保证逻辑契约与结构不判定视觉。

---

## 2026-12-01 · 1.0.9.12 两条已验证修复线合并发车

- **需求原话**：用户已在飞书 card 128 拍板选项 0：「等请假优化做完一起并入，更新请假后台服务并备份上传开发版」——授权范围为合入 main、升版 1.0.9.12、全量门禁、本地备份与双仓同步、部署 `cloudfunctions/adjust`、无头上传开发版；**不含线上提审与正式发版**。
- **我理解的口径**：这是**已验证修复线的单人一次交付**，不是新需求、不改任何呈现规则——①前置硬闸：必须先确认 312-1 产出的 `autoloop/feat-20261201-0849` 已提交、工作区干净且自身全量门禁零新增红，未过则停止，不合并半成品；②两条线按**发布列车式单一基线**合流：通知页三处纯逻辑修复（`autoloop/bug-20261201-0841`）与请假预览/冲突预警（`autoloop/feat-20261201-0849`）一起进同一开发版，用户只需设一次体验版即可覆盖全部验收点；保留各自源分支，任一回归可单线摘除。跨领域对标：消费级 App 走「切发布分支→只挑已验证修复→冻结→全量回归→单一包交付」；效率工具与协作产品（Linear/Notion）走「主干合并 + 远程开关」，但微信小程序无远程配置能力、开关会留永久代码分支，长期维护成本更高；包管理器以「版本号即契约」，只在全量绿后 bump。对个人主体微信小程序，最优解 = **发布列车 + 语义化版本契约**，零新表、零新云函数（仅更新既有 `adjust`）、零远程开关。二三阶推演：① 两线改动文件不重叠（通知 js/门禁 vs 请假页面/api/adjust/门禁），但仍以合并后全量门禁为准，不凭局部绿；② 前端开发版与后端 `adjust` 必须同批生效，否则请假新功能缺后端接口，故部署前先回下载线上包比对、防覆盖热修，部署后核验 DB_* 与 VPC 保留；③ 一次上传覆盖两条线，任一回归会阻塞整批，源分支保留使单线回退可行；④ 版本号需同时对齐 `APP_VERSION`、CHANGELOG、更新说明、tag 与上传备注，错位会让「关于」页与后台备注对不上（M6）；⑤ 双仓同步必须先脱敏再推公开仓，新增门禁脚本不含 PII；⑥ 门禁数量随新脚本上升，须与 `.workbuddy/closeout-red-baseline.txt` 对比确认零新增红。
- **触发文件**：`miniprogram/utils/config.js`（APP_VERSION）、`CHANGELOG.md`、`outputs/v1.0.9.12-更新说明.md`、`HANDOFF.md`、`DECISIONS.md`（本条）；合流源码 `miniprogram/pages/notice/index.js`、`miniprogram/pages/leave/index.{js,wxml,wxss,json}`、`miniprogram/utils/api.js`、`cloudfunctions/adjust/index.js`；门禁 `scripts/check-notice-center.js`、`scripts/check-notice-motion.js`、`scripts/check-leave-jiatiao-image.js`、`scripts/check-leave-conflict-preview.js`。
- **确认结果**：card 128 已拍板，定过的事不再问，本轮不再发 ask；312-1 的呈现口径由当日上方条目覆盖，bug 线为纯逻辑修复（无导航 API、无 wxml/wxss 改动）无需新增呈现记录。部署、上传、双仓同步按该授权执行；线上提审/发版、改线上数据均不在授权内，不做。
---

## 2026-12-02 · 历史请假可编辑 + 值日页「只看我的」收进按钮行

- **需求原话**：「1、有请假权限的人，在历史页面点击对应的人可以设置时间、日期、假条类型（公假、病假等）等。2、值日页『只看我的』按钮单独一行很奇怪。撤回发布在我的-更多-值日排班／演讲排班中有了，所以在值日页的两个页面中不需要撤回发布，将『只看我的』放在现在撤回发布中。完成后和上一次的三项修复一起上传。」
- **我理解的口径**：①**历史请假编辑**：落点经 AskUserQuestion 拍板 = 成员页「请假登记」弹层的「历史」tab（班委代登记场景），不是请假页；权限 = canLeave（班委/超管，辅导员只读，与登记/撤销同口径）。点未撤销记录进编辑弹层，改日期区间 / 时段（多选）/ 事由（公假/病假/事假/其他）；**status 不可改**（撤销不能靠编辑绕过），CANCELLED 记录不可编辑。后端新增 `adjust.leaveHistEdit`：班级隔离 + 只改 APPROVED + 事由白名单（OTHER 必填说明）+ 日期变化时先恢复旧区间被本条覆盖的 LEAVE（排除仍被另一条生效假覆盖者）再按新区间重标，避免脏标记。编辑字段用 `ed*` 前缀与今日登记表单完全隔离；日期/时段/事由控件复用今日表单同款结构。②**按钮合并**：「只看我的」原在未合流分支 `dfef0c1` 上（用户体验版来自该分支，当前 main 没有），经拍板「整支并入主线再改」——以补丁方式把该分支 7 文件（本人聚焦 + 我的页换班入口 + 2 门禁）应用进工作区，不动 git 历史；再把值日页两个视图的「撤回发布」按钮删除（入口已在「我的 → 更多 → 值日排班/演讲排班」），腾出的格位放「只看我的」。关键约束：普通成员没有 canSchedule/canSpeech 却最需要这个开关，故按钮行容器条件从 `canSchedule||canSpeech||pastDays.length` 放宽为 `!isCounselor`（辅导员整行不渲染），每个排班动作按钮仍各自带能力位防越权。跨领域对标：Todoist「Assigned to me」就地筛选、钉钉/企微审批中心「待我审批/我发起的」双视角收敛；对个人主体小程序最优解 = 零新表/零新云函数，编辑落在既有 adjust 一函数、按钮合并纯前端。二三阶推演：①日期变化重算值日必须「先恢复再重标」，否则旧区间留 LEAVE 脏标记；②恢复时要排除仍被另一条生效假覆盖的日期，否则撤一条会抹掉另一条的效力；③编辑改 status 会被用来绕过撤销语义，后端只 UPDATE 日期/时段/事由；④2026-12-01 起历史假条图片 7 天归档，编辑不改 image 列；⑤按钮行放宽容器后若不给每个按钮挂能力位，普通成员会看到可点的清空/发布——逐按钮校验继续守住；⑥两处 wxml/wxss 改动触发 check-decisions 覆盖门禁，须写本条口径；⑦新 action 必须进 17 份 review-demo 写名单，否则演示班写会穿透。
- **触发文件**：`cloudfunctions/adjust/index.js`（leaveHistEdit action + leaveHistory 下发 reason/reason_note）、`cloudfunctions/*/common/review-demo.js` 17 副本（写名单）、`miniprogram/utils/api.js`（leaveHistEdit 注册）、`miniprogram/pages/roster/index.js`（ed* 字段 + 编辑方法群）、`miniprogram/pages/roster/index.wxml`（历史行编辑入口 + 编辑 bottom-sheet + 滚动锁）、`miniprogram/pages/roster/index.wxss`（.lv-edit + .f-actions）、`miniprogram/pages/duty/index.wxml`（删两处撤回发布 + 只看我的进按钮行 + 容器放宽）、`miniprogram/pages/duty/index.wxss`（.dt-mine-btn 替换 .dt-mine-pill）、`scripts/check-leave-hist-edit.js`（新建）、`scripts/check-duty-mine-focus.js`、`scripts/check-permission-delegate.js`、`scripts/check-speech-perms.js`、`scripts/check-duty-ended.js`（判据同步）、`DECISIONS.md`（本条）。
- **确认结果**：两项方向经 AskUserQuestion 拍板——历史页面 = 成员页请假登记「历史」tab；只看我的 = 整支并入主线再改。用户已明确「和上一次三项修复一起上传」，即本轮含前端上传（bump 版本 + 无头上传开发版）；后端 adjust 新 action 需部署方能生效。真机效果由本人设体验版验收，门禁只保证逻辑契约与权限隔离，不判定视觉。
---

## 2026-12-02 · 值日详情弹层增加「复制值日详情」按钮

- **需求原话**：「生活委员在值日页，点击对应的值日详情后，在弹层下方增加复制值日详情按钮。上课时间：/任课教师：/上课班级：/打扫卫生：。举例：上课时间 12.2 1-2节；任课教师：示例老师05；上课班级：示例专业A1班；打扫卫生：示例成员52 示例成员54。」
- **我理解的口径**：①**权限**：复制是只读动作，用 `app.canSchedule()`（超管 | 本班生活委员）而非 `isSuper`——项目里「生活委员」是 `position='生活委员'` 的排班权、与超管身份不等同，`canSchedule` 才是后端权威下发的口径（前端可伪造入口、真正拦截在云函数侧，但此处不写库故无安全边界）。②**班级名来源**：`duty.detail` 首批并行里多查一行 `class.name`（前端其它常驻接口都不返回班级名，首页 home action 已有同款做法），随返回体新增顶层 `className` 下发；不新增云函数/表。③**文案**：四行纯文本，日期 `M.D`（去前导零）+ 节次复用 `util.whenText`（保洁显示「18点前」），教师用 `detail.duty.teacher`，班级用下发 `className`（空兜底「本班」），打扫卫生名单 = 本人 + `peers` 同节次同伴、按姓名去重，保持 WXML 展示顺序。④**布局**：按钮挂 `duty-sheet` 具名 footer slot，`wx:if="{{canCopy && !adjusting && detail}}"`（调整中藏起，避免干扰换班流程）；`.ds-btn.copy` 用 `flex-basis:100%` 独占一行，footer 开 `flex-wrap:wrap`，不与「取消值日/换人/双向对调/添加值日」挤在一行。⑤**复用**：组件在值日页与首页同时挂载，复制能力两处一致生效（首页同样由 canSchedule 控制），不做页面级差异。跨领域对标：日历/排班工具（Calendly、Google Calendar）的「复制日程详情」给协作者、OA（钉钉）值班表一键转发文本；对个人主体小程序最优解 = 零新表/零新云函数/零永久开关，仅给既有 detail 接口加一列下发 + 既有组件加一个按钮。二三阶推演：① `detail` 首批并行加 class 查询必须放数组**末尾**，插错位置会让 `rowsResult` 错位取到班级名 → 整页数据错乱；② 名字去重是防止本人既在主体又在 peers 里被复制两遍；③ footer 观察器原本 `canAct||adjusting||reassign` 三门都不含 canCopy，普通值日（非本人非超管）本无操作按钮，不纳入会让生活委员看不到复制入口；④ 门禁变异锚点若只写 `className,` / `pool.query(class...)` 会命中 home action 同款文本而非 detail → 变异假绿，必须用带上下文的唯一锚点；⑤ wxml/wxss 改动触发 check-decisions 覆盖门禁，须写本条口径；⑥新增门禁须变异自证全抓并跑全量对比红基线，零新增红。
- **触发文件**：`cloudfunctions/duty/index.js`（detail 首批并行加 class 查询 + 返回 className）、`miniprogram/components/duty-sheet/index.js`（canCopy 权限 + 观察器纳入 + onCopyDetail 文案拼装）、`miniprogram/components/duty-sheet/index.wxml`（footer 复制按钮）、`miniprogram/components/duty-sheet/index.wxss`（.ds-btn.copy 独占行 + flex-wrap）、`scripts/check-duty-copy-detail.js`（新建）、`DECISIONS.md`（本条）。
- **确认结果**：用户以文字明确四行文案格式与举例，无产品方向分歧；本轮按规则派单机械落地，不再发 ask。真机效果由本人设体验版验收，门禁只保证逻辑契约与权限隔离，不判定视觉。上传/发版与云函数部署由用户另行拍板，不擅自执行。
---

## 2026-12-02 · 复制值日详情权限口径修正：所有班委

- **需求原话**：「复制值日详情，所有班委都有权限」。
- **我理解的口径**：这是对同日上一条口径的**修正**，只换权限位、四行文案/班级名来源/footer 布局/组件复用全部保持不变。①**权限真源**：改用 `app.canLeave()` —— `auth.login` 权威下发的 `canLeave = guard.isSuper(m) || guard.isCommittee(m)`，即超管 + 全部学生班委（role ∈ {ADMIN, MONITOR} 且 group_tag<>'X'），班长 / 副班长 / 生活委员 / 学习委员 etc. 全覆盖，普通成员与教职工辅导员看不到。②**为什么不选其它口径**：`canSchedule()` 只含超管 | 本班生活委员，漏掉班长和学习委员等，正是用户要修的缺陷；`isAdmin()` 只看 role、把 X 组辅导员也算进来，与 guard 明写「别混用」的学生班委口径冲突；`isSuper()` 更窄。③**安全边界**：复制是只读动作、不写库，前端只决定入口显隐，无需新增云函数校验；后端 `duty.detail` 本身不区分身份（普通成员也能打开值日详情），所以本次只做按钮可见性收敛，不收紧详情接口。④**门禁**：`check-duty-copy-detail.js` 判据从 canSchedule 改钉 canLeave，新增两条变异自证——退回 canSchedule（漏班长/学习委员）与误用 isAdmin（误含辅导员）都必须翻红；旧变异（isSuper / 去权限判断）继续保留。⑤**生效条件**：纯前端改动，auth 已下发 canLeave（1.0.9.8 起），无需重部署云函数，前端上传后即生效。
- **触发文件**：`miniprogram/components/duty-sheet/index.js`（canCopy 改 app.canLeave + 注释同步）、`miniprogram/components/duty-sheet/index.wxml`（按钮注释同步）、`scripts/check-duty-copy-detail.js`（判据与变异自证同步）、`DECISIONS.md`（本条）。
- **确认结果**：用户以单句明确修正口径，无产品方向分歧，按规则直接落地。真机效果由本人设体验版验收；门禁只保证逻辑契约，不判定视觉。
---

## 2026-12-02 · 本班请假类型标签与筛选 / 审批待办卡疑问排查

- **需求原话**：「这里面要显示请假类型，公假、病假、事假等，可以做分类；辅导员账号首页点击班级请假也是一样的。」以及「首页的待办卡，有类似请假审批权限的都在主页显示待办卡，我给后台管理页面增加了可给其他成员开通请假审批权限，开通后发现有人请假后，首页并没有待办卡。是不是bug」。
- **我理解的口径**：①**类型数据源**：后端 `adjust.leaveBoard` 早已在行映射里下发 `reason`（白名单 PUBLIC/SICK/PERSONAL/OTHER，与 `LEAVE_REASONS` 逐字同口径），但不下发 `reason_note` —— 所以 OTHER 胶囊只显示「其他」，不伪造备注。②**分类方案**：按用户拍板走「类型标签 + 筛选」——每行姓名右侧显示类型胶囊（公假/病假/事假/其他，不同语义色），弹层顶部加「全部/公假/病假/事假/其他」筛选；**保留原 A/B 组二级分组与假条入口**，筛选只作用于 `leaveHomeListA/B` 两份展示列表，`leaveHomeRaw` 仍是日期口径全列，课堂情况的应到/实到计算完全不受影响。③**老数据兜底**：空串或白名单外的值一律归 OTHER，避免「筛全部能看见、筛其他反而消失」的漏项。④**双入口同源**：班委「本班请假」与辅导员点班级两条入口都走同一套 `decorateLeaveType` + `leaveHomeRaw`；每次打开弹层重置筛选为 ALL，避免上次选择残留。⑤**待办卡排查结论（不是 bug，不改代码）**：`diagnosing-bugs` 纪律先建可变红回路 `scripts/check-leave-approval-action-card.js`，静态锁住 approve_perm → guard.isLeaveApprover → auth.canApprove → 首页门控 → api.leavePendingList → actLeaveShow，并直接执行源码门控行回放症状（旧缓存 → 无卡；新身份 + 1 待审批 → 有卡），7/7 变异全抓；生产库只读核验：`approve_perm=1` 有 1 人、`PENDING` 请假 **0 条**（63 条代登记 APPROVED / 27 条申请 APPROVED / 1 条驳回 / 1 条撤销），线上 `auth` 包回下载确认含 `guard.hasApprovePerm(m)`。结论：单独授权后对方**重新进入小程序**刷新身份，且存在「成员自申请、状态仍 PENDING」的请假时，待办卡必然出现；当前无卡是队列为空的正确表现。用户拍板保持「0 待办隐藏」设计不变。⑥二三阶推演：其一，筛选若直接改 `leaveHomeRaw` 会污染课堂情况名单 ⇒ 只改展示列表；其二，OTHER 备注后端不下发，强行显示会留空胶囊 ⇒ 只显示类型名；其三，授权后不重进小程序时 profile 缓存旧值，前端不会请求队列 ⇒ 在答复中明确重进条件，不改 onShow 刷新策略。
- **触发文件**：`miniprogram/pages/home/index.js`（类型常量/纯函数、data 筛选位、行映射、筛选方法、双入口重置、辅导员同源）、`miniprogram/pages/home/index.wxml`（筛选胶囊行、两处类型标签、空态文案）、`miniprogram/pages/home/index.wxss`（`.lv-filters/.lv-filter.on/.lv-reason-*`）、`scripts/check-leave-type-filter.js`（新建，9/9 变异自证）、`scripts/check-leave-approval-action-card.js`（新建排查回路，7/7 变异自证）、`DECISIONS.md`（本条）。
- **确认结果**：AskUserQuestion 拍板两项——请假类型走「类型标签+筛选」；待办卡保持 0 待办隐藏，本轮只解释授权后的生效条件、不改待办卡逻辑。纯前端改动，云函数与数据库均无需部署；真机效果由本人设体验版验收。

## 2026-12-02 · 请假审批结果通知仅当事人可见（真实 bug 修复）

- **需求原话**：「我用示例成员13的微信测试请假，然后用示例成员11的微信驳回，但是我的号却通知『你的请假申请未通过审批』，这条通知应该仅给当事人通知的」。
- **我理解的口径**：审批结果（已通过 / 未通过）是**高度私人通知**，谁申请谁收到；超管的 oversight 与"发布者自己可见"两条通用可见性通道**都不越过**这类通知。审批人作为发布者也不该看到结果卡（他刚点完按钮，不需要回看）。普通通知（含班级全体、其它 PICK/COMMITTEE/POSITION）的超管 oversight **逐字不变**。
- **排查证据（`diagnosing-bugs` 纪律）**：①先建可变红回路 `scripts/check-leave-result-notice-privacy.js`，静态锁住写入端 `memberIds:[memberId]` + 展示端 `msgList` 收窄 + 操作端 `noticeTouchable` 收窄，并回放生产库 #110 的可见性判定；未修前 5 项契约/回放中 4 项红，精确复现"超管看到别人的驳回结果"。②生产库只读核验：`notice_msg #110` 标题「请假未通过」，发布者示例成员11(23)、target=[示例成员13(25)]，而超管示例成员01(13) 非 target 却能看到 ⇒ 写入端正确，根因在读取端。③四个假设按证据排序：A 读取端超管短路缺隐私收窄（坐实）、B 写入端误把审批人写进 target（target 只有 25，排除）、C 前端缓存串号（后端 SQL 明确放行超管，排除）、D 读/删接口同样绕过（成立，一并修）。
- **触发文件**：`cloudfunctions/media/index.js`（`msgList` WHERE 链在"请假待审批"约束后新增同款 target 收窄，`noticeTouchable` 同步收窄防直接调 API 绕过；两处各补一个 `me.id` 绑定）、`scripts/check-leave-result-notice-privacy.js`（新建，4/4 变异自证）、`scripts/check-upcoming-privacy.js`（参数锚点由三个 `me.id` 扩到四个，防假红掩盖真错位）、`DECISIONS.md`（本条）。
- **确认结果**：用户只给一句修正口径、无产品方向分歧，按规则直接落地。写入端 `adjust.leaveApprove` 本就发给申请人，无需改；本轮是**纯云端可见性修复**，前端零改动。真机效果由本人设体验版验收（超管号与审批人号不再看到发给别人的审批结果，申请人本人仍可见）。`media` 云函数须部署后线上才生效；全量门禁 214 过 / 11 存量红、零新增红。

## 2026-12-02 · 全量门禁 11 项存量红清零（1 真红 + 10 判据漂移）

- **需求原话**：「11红是什么，有影响吗，修复」。
- **我理解的口径**：先按 `diagnosing-bugs` 逐项定性，绝不靠削弱判据刷绿——红分两类：①**真实缺陷（1 项）**：`check-sheet-arrow-slot-arc` 的「漏接 sheet-open」在 leave 页为真——2026-12-01 新增驳回弹层时，`pages/leave/index.wxml` 的 nav-bar 带 show-back 且有 bottom-sheet，却没接 `sheet-open`，真机弹层左上角会透出返回箭头（遮罩/玻璃物理上遮不住亮色图标，见该门禁头注）。②**判据漂移的假红（10 项，对线上零影响）**：`notice/publish` 整页早在 2797566 按 UGC 审核决策删除，但 6 个门禁（chip-anim / notice-class / positions-sync / roster-hidden-staff / notice / notice-v2）仍读该页 → ENOENT；icp 写死 `#3370FF` 而源码已令牌化为 `var(--brand)`；home-personal-course 钉旧「选修课浅蓝底」而 11-02 用户改口「未到的课不上色、靠角标区分」；perf 锁 `onWeekChange` 方法体而 `_hasData=false` 已挪到换周动画回调 `_applyWeek`；leave-tag-realtime 钉内联三元而已抽成更强的 `inLeaveWindowFront`（多时段+跨天首中末日）。另 `check-sheet-arrow-slot-arc` 的请假时段段：UI 从四选一 segmented（leaveSlot/LEAVE_SLOTS/slotOf/slotLabel）改为多时段 chips（am/pm/eve 任意组合 + all 清空，periods 数组为权威、后端 PERIOD_DEFS 与之前端同源），旧判据全假红，按新实现重写并保留同等拦截强度。逐项修正时**不删除保护**：发布页相关判据反转为「保持移除（误恢复翻红）」，各漂移判据改钉同一不变量的现行写法，全部补/保变异自证。
- **触发文件**：`miniprogram/pages/leave/index.wxml`（真红修复：nav-bar 接 `sheet-open="{{rejectSheetShow}}"`）、`scripts/check-chip-anim.js`、`scripts/check-home-personal-course.js`、`scripts/check-icp.js`、`scripts/check-leave-tag-realtime.js`、`scripts/check-notice-class.js`、`scripts/check-notice-v2.js`、`scripts/check-notice.js`、`scripts/check-perf.js`、`scripts/check-positions-sync.js`、`scripts/check-roster-hidden-staff.js`、`scripts/check-sheet-arrow-slot-arc.js`（以上 11 个门禁判据与变异自证随现行实现校正）、`DECISIONS.md`（本条）。
- **确认结果**：用户明确要求「修复」，无产品方向分歧，按排查纪律直接落地。真红（leave 返回箭头）属呈现改动，真机效果由本人设体验版验收；10 项假红对线上零影响，只是恢复门禁的回归拦截能力。全量门禁由 214 过 / 11 红 → **225 过 / 0 红**（历史首次零红），全部变异自证保留或增强。云函数与数据库零改动；真红是纯前端，上传后即生效。
---

- **需求原话**：「切换筛选，弹层高度没有过渡动画，而是直接变低／变高到位的」（附两张真机截图：全部 5 人 vs 公假 3 人，弹层高度瞬变）。
- **我理解的口径**：这不是组件缺陷——bottom-sheet 的高度过渡机制（`resizeAnim` + `resizeScroll`）早已存在且 roster 的请假弹层用得好好的。真因是**首页「本班请假」弹层三处都没接**：① 标签没开 `resizeAnim`；② 没 id（拿不到实例）；③ `_applyLeaveHomeType()` 的 setData 回调只刷图片、没调 `resizeScroll()`。内容行数一变，面板 `height:auto` 就被直接撑高/压低，无补间。修复=补齐这三处，与 roster 同款接法（在 setData 回调里调，此刻内容已重排才量得到新高度）。纯前端、只读交互，不动后端。
- **触发文件**：`miniprogram/pages/home/index.wxml`（请假弹层加 `id="leaveHomeSheet"` + `resizeAnim="{{true}}"`）、`miniprogram/pages/home/index.js`（`_applyLeaveHomeType` 的 setData 回调内 `selectComponent('#leaveHomeSheet').resizeScroll()`）、`scripts/check-leave-home-filter-resize.js`（新建门禁：8 判据 + 5 组变异自证）、`scripts/check-sheet-resize-anim.js`（判据从「其它页面零处」更新为「只有 home 一处合规接入、其它零处」，10 组变异）、`scripts/check-leave-no-morph.js`（贴底抽屉 tag 判据与变异锚点随现行写法更新，仍禁 float/origin-rect/face slot）、`DECISIONS.md`（本条）。
- **确认结果**：用户以截图 + 单句描述明确的动效缺失，无产品方向分歧，按排查纪律先建可变红回路（新门禁 6 项红复现）→ 修复 → 转绿 → 变异全抓。判据更新均为「钉同一不变量的现行写法」而非削弱：新增接入点被"只有 home 一处"反向锁死，no-morph 的禁止项一字未删。全量门禁 **226 过 / 0 红**（新增 1 门禁，225→226）。真机效果由本人设体验版验收（切筛选时弹层高度平滑补间、非瞬变）；云函数与数据库零改动。
---

## 2026-12-02 · 请假弹层小横条拖高锁定 + 触底回弹

- **需求原话**：「过渡动画要有一点触底回弹的感觉，并且我可以拖动上面小横条，固定位置。现在切换筛选，忽高忽低，很难受。」
- **我理解的口径**：①用户否定的不是"有动画"，而是**面板高度由内容行数决定**这件事本身——1.0.9.19 的 220ms 补间只是让忽高忽低变顺滑，没有消除起伏；因此给出手动档：**拖顶部小横条把面板定住一个高度，之后切任何筛选都不再改高度**，多出来的行由 body 内部滚动承接，绝不裁内容。②回弹术语对齐：用户说的「触底回弹」= **Bounce**（低阻尼 spring 的 overshoot 落位），不是无限振荡；实现为 `cubic-bezier(.22, 1.1, .36, 1)`，y1 仅略大于 1，260ms 内过冲一点再收回，同时把 JS 的 `RESIZE_ANIM_MS` 从 220 改 260 与之逐字对齐。③**手势隔离**：原 `.sheet-drag`（grabber + 标题栏）负责下拉关闭/半开，新 `.sheet-grab-resize`（仅可拖高弹层渲染）用 `catchtouch*` 把小横条手势收口，只成对改 `min/max-height` 夹紧值、不碰 transform，两套手势互不打断；普通弹层仍走原 `class="sheet-grab"` 分支，零影响。④**锁定语义**：`_userH` 一旦落定，`_animateResize` 与 300ms 铺初值都早退，关闭时保留夹紧值、重开沿用；高度经 `resize` 事件回传首页存本地，下次启动读回。边界：下限 240px、上限取 `_capPx()`（78vh / 92vh 与胶囊上限取小），越界用既有 `rubber()` 顶住、松手夹回；拖高主要服务首页「本班请假」，不扩到所有弹层（默认关）。跨领域对标：iOS sheet 的 grabber 拖曳停靠、BottomSheet 的 detent 手动档；对个人主体小程序最优解 = 零新表/零新云函数/零永久开关，只改通用组件 + 一个调用点。二三阶推演：其一，锁定后内容变多必须靠内部滚动，故 `bodyMaxH` 的头部扣减随小横条 28→44rpx 同步 +16rpx；其二，`initialHeight` 观察器若把拖完回传的同一个高度再铺一次"无动画夹紧值"，会当场掐掉刚起播的回弹，因此加 `h === this._userH` 早退；其三，回弹曲线过冲过大会让面板明显戳穿目标再被拽回，反而像抽搐，故只取 1.1；其四，切筛选的 `resizeScroll()` 保留（仍负责重测滚动范围），只是不再改面板高度；其五，新增门禁须变异自证全抓，旧门禁的 220ms / 旧 tag 判据同步钉到现行写法，防 ENOENT 假红。
- **触发文件**：`miniprogram/components/bottom-sheet/index.js`（resizeHandle/initialHeight 属性、拖高三方法、_userH 三处守卫、常量 260/240、bodyMaxH 同步）、`miniprogram/components/bottom-sheet/index.wxml`（小横条独立手势分支 + 普通分支保留）、`miniprogram/components/bottom-sheet/index.wxss`（回弹曲线 .animating + .sheet-grab-resize 命中区）、`miniprogram/pages/home/index.js`（高度持久化 read/write + onLeaveHomeResize）、`miniprogram/pages/home/index.wxml`（请假弹层接 resizeHandle/initialHeight/bind:resize）、`scripts/check-sheet-grab-resize.js`（新建：17 静态/行为判据 + 8 组变异）、`scripts/check-sheet-resize-anim.js`（时长/曲线判据与变异锚点同步）、`scripts/check-leave-no-morph.js`（tag 判据改钉不变量、变异锚点同步）、`DECISIONS.md`（本条）。
- **确认结果**：用户只给一句体验修正，无产品方向分歧，按规则直接落地，不再发 ask。**能力边界**：本轮只解决"弹层被内容牵着忽高忽低"与"落位缺回弹"，不改请假数据/权限/通知，不把手动定高扩到其它弹层；真机手感（回弹幅度、小横条跟手）由本人设体验版验收，门禁只保证逻辑契约与越界夹取，不判定视觉。纯前端改动，云函数与数据库零改动。
---

## 2026-12-02 · 请假弹层改为三档磁吸停靠、默认回到内容自适应

- **需求原话**：「本班请假弹层默认位置是刚好显示全部请假人员的位置，并且拖动上面的小条，不要随意停下，可以要有固定的位置，例如 30% 50% 70%，接近设定的位置后有磁吸效果，松手会吸到固定位置并且上下弹一下。」
- **我理解的口径**：这是对 1.0.9.20 的定向修正，不是推翻。①**默认**：不再沿用上次拖的高度、也不固定某个百分比，而是按「全部」筛选的实际内容高度自适应，打开即刚好把所有请假人员露全（名单异步回来后补量一次，班委与辅导员两入口同源）；关闭即清档，下次打开回默认。②**锁定**：首次切类型筛选时把当前「全部」高度固化下来，之后切任何类型面板都不动，多出的行由 body 内部滚动承接——这样既保住 1.0.9.19 消除「忽高忽低」的成果，又不牺牲首开「刚好露全」。③**档位**：小横条拖动只许停在窗口高 30% / 50% / 70% 三档，接近档位按距离渐进磁吸（留 15% 跟手余量、不硬贴死），松手按位置 + 速度投影选最近档，用既有 Bounce 曲线 `cubic-bezier(.22, 1.1, .36, 1)` 260ms 落位，上下弹一下。④**手势边界不变**：小横条仍 `catchtouch*`，只成对改 `min/max-height`，不碰 transform；标题栏下拉关闭/半开、普通弹层零影响。术语对齐：磁吸 = **Snap / Detent**，上下弹一下 = **Bounce**（低阻尼 spring overshoot），非无限振荡；未传档位的调用方仍走 1.0.9.20 自由夹取，兼容不破。
- **触发文件**：`miniprogram/components/bottom-sheet/index.js`（新增 `resizeDetents` 属性与 `_detentPx()` / `lockHeight()`、磁吸常量、三档吸附落位、关闭清档、保留无档位兼容分支）、`miniprogram/components/bottom-sheet/index.wxml` / `index.wxss`（沿用小横条命中区与回弹曲线，未改）、`miniprogram/pages/home/index.js`（档位 `[0.3,0.5,0.7]`、去掉本地缓存读写、切筛选前 `lockHeight()`、名单到位后补量高度）、`miniprogram/pages/home/index.wxml`（传 `resizeDetents`、去掉 `initialHeight`）、`scripts/check-sheet-grab-resize.js`（重写：26 静态/行为判据 + 12 组变异自证，含 win=800 → 档位 240/400/560 数值回放）、`scripts/check-leave-home-filter-resize.js`（M3/M4 探针改为只在目标方法体内替换——同款语句多处出现会让全局 replace 打偏、造成假绿）、`scripts/check-leave-no-morph.js`（SHEET_LINE 变异锚点随现行 tag 同步，防 ENOENT 假绿）、`DECISIONS.md`（本条）。
- **确认结果**：用户只给体验修正，无产品方向分歧，按规则直接落地，不发问。**能力边界**：只改弹层停靠与首页请假弹层接线，不改请假数据/权限/通知/后端，不把三档扩到其它弹层；真机手感（磁吸强度、回弹幅度、档位是否够用）由本人设体验版验收，门禁只保证逻辑契约、数值回放与变异自证，不判定视觉。全量门禁 **227 过 / 0 红**（门禁文件数不变、判据增强），node --check / normalize-eol / wcsc 真编译 / src-bytes / release-docs 4/4 / decisions 13/13 全过。纯前端改动，云函数与数据库零改动。
---

## 2026-12-03 · 跨周快选与一键回本周 + 班费记录可编辑与月度汇总（方案一、方案二）

- **需求原话**：用户于飞书卡片 193「小程序每日体验洞察（2026-12-03）」拍板「方案一和方案二」，明确**不包含方案三**（通知回执未确认名单下钻）。方案一 = 跨周快选与一键回本周；方案二 = 班费记录可编辑与月度汇总。
- **我理解的口径**：动手前按「先分析底层需求、别默认问题定义正确」复核，两项都不是新增业务线，而是**把已有能力补齐到成熟工具的基本水位**。跨领域对标后取最优解：
  - **方案一**：日历类 App（Google Calendar / iOS 日历）的「回到今天」按钮 + Linear/Todoist 的「Today 视图」+ 消费级 App 的底部周次选择器。对个人主体微信小程序，**最优解 = 复用现成 week-switcher 的「本周」槽位放「回本周」胶囊（一跳直达）+ 复用 timetable 现成 bottom-sheet 周次网格（点日期卡展开、1~totalWeeks 高亮当前周）**，零新组件、零新页面、零云函数、零持久化状态。不选「周历/月历弹层」（要新写日历网格与爪哇日期算法，长期维护成本高），不选「记住上次周次」（切号/切班残留，M5 状态语义漂移）。
  - **方案二**：消费级记账 App（支付宝/微信账单）的「账单可改备注金额 + 按月分组月小计 + 搜索」+ Notion/Excel 的就地编辑。最优解 = **复用现有内联表单加 `feeEditId` 区分新建/编辑态**，只改金额与备注（凭证图保持原样、不重发消费通知），搜索与「YYYY年M月」分组是**纯展示层派生**，不新增云函数/表、不改 `feeClass`/`feeLeague` 底层数组与余额口径。不选「删除重加」（会丢原图、重发通知、破坏余额），不选「后台页面编辑」（教师端不能替学生实时改、且要新增后台页签与权限）。
  - **二三阶推演**：① 回本周胶囊与日期卡 `bindtap="onPick"` 同处一卡，必须用 `catchtap` 防冒泡，否则点回本周同时弹周次网格；② 新增 `weekPickerShow` 弹层必须进三页 `page-meta` 滚动锁，manual/speech 二级页还要进 nav-bar 的 `sheet-open`，否则背景滚动/返回箭头透出（M1 同源多点）；③ 值日页值日/演讲双视图共用 `week`，选周必须统一走 `onWeekChange` → `swipe.shift` → `_applyWeek`（已含 `load()` + 演讲守卫 `loadSpeech()`），否则标题换周、卡片旧周（历史真 bug）；④ `weekList` 在点选时按当前 `totalWeeks` 现算，避免切班后总周数变化的陈旧列表；⑤ 编辑态把云端凭证图塞进 `feeImages` 会让「移除/提交上传」误处理，故编辑态凭证图只读可放大、增删图仍走卡片既有「追加图片」；⑥ 新增 `updateRecord` 写 action 必须进 17 份 `review-demo.js` 写名单，否则演示班写穿透（M1）；⑦ 编辑改金额会改余额，保存后必须 `_loadFee(true)` 重拉、搜索/分组随之重算，但余额语义仍由后端 `total − SUM(amount)` 决定；⑧ 新增两条专项门禁并跑全量对比红基线，零新增红。
  - **能力边界**：本轮只落本地源码与门禁；**不部署 `fee` 云函数、不上传开发版/体验版、不送审发版、不改线上数据库、不删数据**。部署与真机验收由本人在回执中另行拍板。
- **触发文件**：`miniprogram/components/week-switcher/index.js`、`miniprogram/components/week-switcher/index.wxml`、`miniprogram/components/week-switcher/index.wxss`、`miniprogram/pages/duty/index.js`、`miniprogram/pages/duty/index.wxml`、`miniprogram/pages/duty/index.wxss`、`miniprogram/pages/manual/index.js`、`miniprogram/pages/manual/index.wxml`、`miniprogram/pages/manual/index.wxss`、`miniprogram/pages/speech/index.js`、`miniprogram/pages/speech/index.wxml`、`miniprogram/pages/speech/index.wxss`、`miniprogram/pages/fee/index.js`、`miniprogram/pages/fee/index.wxml`、`miniprogram/pages/fee/index.wxss`、`miniprogram/utils/api.js`、`cloudfunctions/fee/index.js`、`cloudfunctions/common/review-demo.js` 及其 17 副本、`scripts/check-week-quickpick.js`（新建）、`scripts/check-fee-edit-summary.js`（新建）。
- **确认结果**：飞书卡片 193 用户拍板「方案一和方案二」（不含方案三），需求范围已给定，本轮按规则派单机械落地，不再重复发 ask；真机效果由本人设体验版验收，门禁只保证逻辑契约与结构不判定视觉。部署 `fee` 云函数与上传开发版须本人另行拍板后才执行。
---

## 2026-12-03 · 成员与分组页「考勤」替换导入名单 + 独立考勤页 + 首页课堂情况联动

- **需求原话**：用户从飞书发起：「班级成员中，成员与分组。将导入名单换成考勤。里面显示所有成员，可筛选全体、A组或B组，可选择课次进行考勤。考勤页，成员显示学号后两位和姓名，自适应大小矩形小卡片显示。考勤页点击对应成员可选缺勤、迟到（可选迟到几分钟），记录每节课的考勤状况（包含请假，旷课、迟到等，请假标明请假类型）。每节课如果有进行考勤（确认有人缺勤或旷课等），首页点击今日课次后进入的课程详情，请假人员最下方显示考勤，也是和原格式一样：xx月xx日星期x / 上/下午/晚上第x大节 / 课程: / 请假人员：/ 姓名 学号 / 公假人员: / 姓名 学号 / 迟到：/ 姓名 学号 / 旷课：/ 姓名 学号。若无请假/迟到/旷课则不显示该条内容，若无迟到和旷课则显示无迟到旷课情况。」另明确：班级管理页（pages/classes）的批量导入名单功能与后端导入接口保持不动。
- **我理解的口径**：动手前按「别默认问题定义正确」复核——表层是「换个按钮 + 加一页」，底层目标是**让班委一节课内完成点名，并让缺席信息原样出现在可直接转发的课堂情况文本里**。跨领域对标后取最优解：
  - **点名交互**：效率工具（Linear/Todoist/Things）的状态芯片适合个人任务流，但对 40+ 人的班级点名过于密集；轻量协作（Notion/Airtable）表格网格在手机端要横滑、单手难用；消费级签到 App（钉钉考勤、雨课堂/学习通花名册）普遍是「自适应卡片网格 + 状态色/角标 + 点击弹轻量操作面板」的单手范式。对无框架、无 npm 构建的原生微信小程序，最优解 = **多列自适应矩形小卡（学号后两位 + 姓名）+ 底部 bottom-sheet 点名面板**，复用现有 `bottom-sheet` 与 `segmented`，零新组件、零新依赖。
  - **数据架构**：日历工具（Calendly/Google Calendar）按日期选场次、明示适用范围，与项目现成 `course.allSessions` + `week` 落位同构。最优解 = **复用三个现成只读源**（`memberList` 成员 / `course.allSessions` 课次 / `adjust.leaveBoard` 请假），只新增**一张极简表 `attendance`（class_id + session_id + class_date + member_id + status + late_minutes）**与**在现有 `adjust` 云函数加两个 action**。不新建云函数：那会多一条部署链、多一轮 17 份 common 同步，长期维护成本远高于收益。请假**不落考勤表**，由 `leaveBoard` 现算带出并标明类型（单一真源，撤销后自动消失，避免 M1 同源漂移）。
  - **课堂情况**：沿用既有纯函数 `_buildCourseInfo` 作为唯一真源，只在 `请假/公假` 两段之后追加 `迟到/旷课` 两段；四段均「空则整段省略」；仅当迟到与旷课**都为空**时输出「无迟到旷课情况」。预览行与复制文本同源不变。
  - **二三阶推演**：① 成员页删掉「导入名单」后，导入能力仍在班级管理页，不是功能丢失，验收时需说明；② 考勤记录主键必须含 `class_date`——调课/补课会让同一 `sessionId` 落到不同日期，只按 sessionId 会串日期（M5 状态语义漂移）；③ 保存走按主键 upsert 覆盖，不做历史堆叠，控制表膨胀；④ 请假与考勤并存时按 memberId 去重，请假如已审批为权威状态，不重复扣减实到；⑤ 新增写 action 必须进 17 份 `review-demo.js` 写名单，否则演示班写穿透（M1）；⑥ 权限双闸：入口 `canLeave || canRosterEdit` 显隐 + 后端守卫拦截，普通成员直接调接口也被拒；⑦ 首页多拉一次考勤记录但失败要降级为「无考勤」，不能让整个课堂情况打不开；⑧ 新页面进 `app.json` 触发 `check-page-registry`，`page-meta`/`nav-bar sheet-open` 必须接全，否则背景滚动与返回箭头透出（M3/M4）；⑨ 筛选态不落本地存储，避免切号残留（M5）；⑩ 新门禁需变异自证全抓、全量对比红基线零新增红。
  - **能力边界**：本轮只落本地源码、SQL 迁移脚本与门禁；**不执行线上建表、不部署云函数、不上传开发版/体验版、不送审发版、不改线上数据、不删数据**。这些须本人在回执中拍板后才执行。
- **触发文件**：`miniprogram/pages/roster/index.wxml`、`miniprogram/pages/roster/index.js`、`miniprogram/pages/attendance/index.js`（新建）、`miniprogram/pages/attendance/index.wxml`（新建）、`miniprogram/pages/attendance/index.wxss`（新建）、`miniprogram/pages/attendance/index.json`（新建）、`miniprogram/app.json`、`miniprogram/pages/home/index.js`、`miniprogram/data/legal.js`、`miniprogram/utils/api.js`、`cloudfunctions/adjust/index.js`、`cloudfunctions/common/review-demo.js` 及其 17 副本、`cloudfunctions/admin-web/public/app.js`（使用统计中文映射）、`scripts/migrate-attendance.sql`（新建）、`scripts/check-attendance.js`（新建）、`scripts/check-courseinfo-template.js`、`scripts/check-leave-realtime-courseinfo.js`、`DECISIONS.md`（本条）。
- **确认结果**：用户经飞书给出详尽原话与验收口径，产品方向无新增分歧，本轮按规则派单机械落地，不再就呈现口径发 ask；代码分支与本地校验先完成，上线建表 / 云函数部署 / 开发版上传由本人在回执中另行拍板。真机效果由本人设体验版验收，门禁只保证逻辑契约与结构不判定视觉。
---
