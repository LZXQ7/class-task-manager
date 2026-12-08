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

## 2026-12-03 · 考勤页分组切换去重 + 人数居中 + 历史考勤 + 点名弹层留白 + 后台考勤页

- **需求原话**：飞书派单「小程序考勤页分组去重与人数居中、新增历史考勤查看、优化点名弹层边距与安全区，并同步在后台管理补齐考勤等管理页面」——①「删除下方重复的分组切换按钮（.at-filter 里的 segmented），仅保留上方'选择课次'区域的分组切换作为唯一入口；'应点 XX 人'文案随所选分组的实际成员人数动态更新（全体 56 人、单组 28 人），并改为居中显示」；②「增加'历史考勤'查询入口与展示页面/面板，按日期/课次/分组筛查，展示出勤/请假/迟到/旷课汇总及异常明细，云函数若无接口则补齐只读查询并完善加载态/空态」；③「点名弹层'标记状态'标题与三个状态按钮不要紧贴边缘，底部'取消/标记'按钮增加底部留白并适配手势条安全区」；④「admin-web 新增考勤后端模块与路由、权限注册、前端导航/页面，并排查其它未同步的班级管理页面」。
- **我理解的口径**：跨领域对标后取最优解（个人主体、原生无框架小程序优先零新组件/零新云函数/零新依赖/零持久状态）：
  - **分组去重**：对标 Linear/Todoist 的「单一视图选择器 + 派生计数」、微信通讯录/支付宝账单的「一处筛选、结果自带计数」。最优解 = 上方 segmented 升为**唯一分组真源** `groupFilter`，同时驱动课次显示、成员显示与「应点 N 人」；删除下方 segmented，人数改为居中。不采用「两处双向同步」（会引入 M1 同源多点与循环更新）、不采用「记住上次分组」（M5 切号残留）。**课次适用组优先**的边界：点选 A/B 组课时分组开关自动吸附到该组（名单/人数/保存范围随之收敛），点选全班课时分组开关保持用户当前选择；这样「切分组 → 课次/名单/人数同步」与「保存只覆盖当前可见组」两个不变量同时成立，避免 A 组课给 B 组写 NORMAL 或切组后名单不变。
  - **历史考勤**：对标钉钉/飞书考勤的「按场次汇总 + 点开看明细」、账单 App 的「按月/日分组」。最优解 = **独立只读历史页**（不塞进已承载点名弹层的考勤页，避免两个 bottom-sheet 共用 `sheetShow` 的 M3 静默冲突）：日期区间 + 分组 + 课次筛选 → 场次汇总卡（出勤/请假/迟到/旷课）→ 卡内展开成员级异常明细（迟到分钟、旷课、请假类型）。**不新建云函数**，只在现有 `adjust` 加两个只读 action（沿用 `attendance` + `leave_request` 两张现成表，请假/撤销以 leave 表为权威），零新表、零新部署链、零 common 同步；筛选态只存活于页面 data，不落本地（M5）。
  - **弹层留白**：对标 iOS/Android 标准 BottomSheet 的内边距与 `env(safe-area-inset-bottom)`；只改本页 `.at-act` / `.at-status` / `.at-act-footer`，不动通用组件，其它弹层零影响。
  - **后台考勤页**：对标 Notion/Airtable 的「只读表格 + 过滤」；新增 `mod-attendance.js` 只读模块 + 一条 `requirePerm('attendance')` 路由 + 前端 `attendance` 视图，权限只注册 key 并随超管全量自动获得，**不改写任何既有职位模板**（不为存量账号提权）。其余班级管理能力缺失项以清单形式在交付报告说明，不在本轮扩大实现范围。
  - **二三阶推演**：① 删下方 segmented 后 `onFilterChange` 不再有调用点，必须同步改 `check-attendance.js` 的旧接线判据为「唯一分组 handler 接线 + 下方无第二 segmented」并保留变异自证，不能留下死 handler 刷绿；② 历史页新页面要进 `app.json`，`page-meta`/`nav-bar sheet-open` 必须接全（M3/M4）；③ 历史查询必须带 `class_id` 且 `leave_request` 只认 APPROVED，否则跨班串数据、撤销请假仍显示（M5）；④ 历史只读，不复用 `attendanceSave` 写路径，避免误改线上数据；⑤ 后台新增页签会撞 `check-admin-nav-order` 的 16/15 项硬编码与字数升序断言，必须同步计数与相对位置并保留变异自证（M2 假绿防线）；⑥ `cloudfunctions/common` 未改，无需 `sync-common.js`；⑦ 部署/上传/发版/改线上数据一律不在本轮执行，须本人拍板。
- **触发文件**：`miniprogram/pages/attendance/index.wxml`、`miniprogram/pages/attendance/index.wxss`、`miniprogram/pages/attendance/index.js`、`miniprogram/pages/attendance-history/index.wxml`（新建）、`miniprogram/pages/attendance-history/index.wxss`（新建）、`miniprogram/pages/attendance-history/index.js`（新建）、`miniprogram/pages/attendance-history/index.json`（新建）、`miniprogram/app.json`、`miniprogram/utils/api.js`、`cloudfunctions/adjust/index.js`、`cloudfunctions/admin-web/index.js`、`cloudfunctions/admin-web/lib/perms.js`、`cloudfunctions/admin-web/lib/mod-attendance.js`（新建）、`cloudfunctions/admin-web/public/app.js`、`cloudfunctions/admin-web/public/admin.css`、`cloudfunctions/admin-web/public/index.html`、`scripts/check-attendance.js`、`scripts/check-attendance-date.js`、`scripts/check-admin-nav-order.js`、`DECISIONS.md`（本条）。
- **确认结果**：用户派单给出逐条改动要求与验收口径，产品方向无新增分歧，本轮按规则在独立分支机械落地并跑完整本地校验闭环；云函数部署、后台部署、开发版上传、体验版/正式发版与线上数据改动**本轮一律不做**，由本人在回执中拍板。真机效果由本人设体验版验收，门禁只保证逻辑契约与结构不判定视觉。

## 2026-12-03 · 迟到分钟改为选填 + 历史考勤明细只显示请假/迟到/旷课

- **需求原话**：飞书派单「考勤，迟到时间选择非必选。历史考勤，点击对应课程仅显示请假、迟到、旷课。」
- **我理解的口径**：动手前先做跨领域对标与基线复核。①**基线纠正**：事件里的「现状核查」只读了 main（b23310a / 1.0.9.26），漏看分支 `autoloop/feat-20261203-1653`——该分支已承载 1.0.9.27「历史考勤只读页 + 后台考勤模块」并已上传开发版（开卡 236 待本人设体验版）。本轮是其**增量修正**，必须从该分支派生，禁止从 main 另起一套并行历史页（M1 同源多点）。②**迟到选填**：对标 Linear/Todoist 的可选元数据字段（空即无值、不自动补默认）、钉钉/企业微信手动异常标记的「选填备注」范式。对个人主体原生小程序最优解 = 复用现成档位 chips + 自定义输入，默认 `actLateMinutes=0`/`actLateCustom=''`（仅编辑既有 >0 记录时回显），点击已选档位可取消，文案标「选填 / 可不填」，容忍 `LATE + 0 分钟`。零新组件、零新表、零新云函数。不选「默认 5 分不可取消」（正是本次要修的痛点），不选「时长滑块/时间选择器」（重组件、单手难用、长期维护成本高）。③**历史明细只显示三类**：对标钉钉/飞书考勤「异常记录」视图、支付宝/微信账单「按类型筛选」、Linear「Overdue 只列逾期项」。最优解 = **保留汇总卡计数（含出勤，是聚合统计不是人员清单），但点开后的成员级明细仅列请假/迟到/旷课**，后端 `attendanceHistoryDetail` 在 SQL 收口 + 前端再做一层防御过滤（兼容后端尚未部署的旧版，保证上传开发版即可真机验收）；请假仍以 `leave_request` 为单一真源，三类皆空显示「本节课全勤，无请假、迟到、旷课」。不采用「在考勤页塞 segmented 切换」的建议写法——该页已有 `sheetShow` 点名弹层，两个 bottom-sheet 共用一个开关会静默打架（M3），且 1.0.9.27 的 DECISIONS 已钉死独立只读页，保留入口跳转即可满足「点击对应课程看明细」。④**二三阶推演**：其一，后端放宽 `LATE+0` 后首页 `_buildCourseInfo` 迟到段仍只拼「姓名 学号」不拼分钟，否则 0 分会渲染成「迟到 0 分」破首页门禁；其二，`_decorate()` 卡片角标必须 `lateMinutes>0` 才拼「X 分」、为 0 只显示「迟到」，否则真机出现「迟到 0 分」；其三，历史明细 `extraText` 同样要 `>0` 才拼分钟；其四，防御过滤只作用于明细 `detailList`，不动 `stat`/汇总行，避免把「出勤计数」误删导致信息丢失；其五，新增门禁判据须锁具体实现结构并补变异自证（M2），`check-attendance.js` 的变异计数随新增项同步，全量对比红基线零新增红；其六，`cloudfunctions/common` 本轮未改，无需 `sync-common.js`。
- **触发文件**：`miniprogram/pages/attendance/index.js`、`miniprogram/pages/attendance/index.wxml`、`miniprogram/pages/attendance/index.wxss`、`miniprogram/pages/attendance-history/index.js`、`miniprogram/pages/attendance-history/index.wxml`、`cloudfunctions/adjust/index.js`、`scripts/check-attendance.js`、`scripts/check-attendance-date.js`、`DECISIONS.md`（本条）。
- **确认结果**：用户两句修正口径明确、无产品方向分歧，本轮按规则在独立分支机械落地并跑完整本地校验闭环，不再发 ask。**能力边界**：本轮只落本地源码与门禁，**不部署 `adjust` 云函数、不上传开发版/体验版、不送审发版、不改线上数据库、不删数据、不改权限**；这些须本人在回执中拍板后才执行。真机效果由本人设体验版验收，门禁只保证逻辑契约与结构不判定视觉。
---

## 2026-12-05 · 名册筛选栏改单行横向滚动，消除「未绑定」孤行

- **需求原话**：用户飞书反馈「小程序班级成员页，未绑定单独一行很难看很奇怪，改」。本轮派单给定现状与根因：1.0.9.35 给 `.mb-filters` 加 `flex-wrap: wrap` 后，超管/辅导员视角 5 个胶囊（全班 / 仅班委 / A 组 / B 组 / 未绑定）在常规手机宽度下前 4 个占满第一行，第 5 个「未绑定」被挤到第二行单独落单，视觉割裂；要求彻底消除孤行、保持单行整洁，并同步更新 `scripts/check-roster-unbound-filter.js`（原第 54 行硬要求 `flex-wrap: wrap`），保证门禁真实有效且全绿。
- **我理解的口径**：①**问题定性**：这是纯呈现层布局病，不是筛选逻辑病——权限双闸（wxml `wx:if` + `onFilterScope` 入口拦截）、顶部「已绑定」统计格直切 UNBOUND、身份降权回落 ALL、纯展示层 `_applyFilter` 列表动画、空态文案全部一字不动，本轮只换容器与排布。②**跨领域对标与最优解**：效率工具（Linear / Jira / Todoist）的筛选条一律单行 chip 行，超宽时横滑而非折行；轻量协作（Notion / Airtable）移动端视图切换器同样是单行可横滑的分段控件；消费级 App（微信 / 支付宝 / 淘宝）顶部筛选条是「单行横滑胶囊 + 隐藏滚动条 + 选中态高亮」的单手范式。对个人主体、原生无框架无构建的微信小程序，最优解 = **把 `.mb-filters` 容器换成 `scroll-view scroll-x enhanced show-scrollbar="{{false}}"`，配 `white-space: nowrap` + 胶囊 `inline-block`，并用 `scroll-into-view` 在直切 UNBOUND 时把最右侧「未绑定」胶囊滚入视野**。零新组件、零新页面、零新云函数/表、零本地持久状态。不选「紧凑单行不滚动」——无框架真机不可在本轮验证 375px 及更窄屏、两位数人数与任意 `.on` 选中态变宽下绝对不溢出，条件不成立即应优先滚动方案；不选「第二行折行」（正是本次要修的病）；不选「收进『更多』折叠」（多一次点击、藏起筛选入口，与用户要的「一行」相反）。③**二三阶推演**：其一，5 胶囊内容宽约 700rpx + 左右内边距 64rpx ≈ 764rpx > 375px 屏的 750rpx，必然要滚动才能保持单行；更宽屏自然排得下，视觉零变化。其二，`.chip-motion.on` 的 padding 变宽在 `inline-block` 下只做水平让位、不再触发折行，邻项仍平滑过渡；但 `scroll-into-view` 同值不会二次触发，故离开 UNBOUND 时必须把锚点清空，下次再切才能重新滚入。其三，`scroll-view` 只吃横向手势，页面纵向滚动不经过它，也不在页内新增纵向 `scroll-view`，避免两个滚动容器抢手势（M3 静默失败）。其四，滚动容器只是壳，不能改变胶囊显隐——`wx:if="{{isSuper || isCounselor}}"` 与 `onFilterScope` 的 UNBOUND 权限闸原样保留，普通成员/班委仍不可见不可触发。其五，顶部「已绑定」统计格的 `data-scope="UNBOUND"` 与直切链路原样保留，只补「选中后看得见」，不改筛选语义。其六，`check-roster-unbound-filter.js` 第⑤项从「允许折行」反转为「单行不折行 + 横向滚动 + 滚入视野」并补变异自证；旧判据若留着会把错误口径锁死成门禁（M2 假绿）。其七，普通成员/班委 4 胶囊视角同样单行左对齐、无滚动条、无孤行，视觉一致。④**能力边界**：本轮只落本地源码与门禁，**不部署云函数、不上传开发版/体验版、不送审发版、不改线上数据库、不删数据、不改权限，不碰微信开发者工具/模拟器/自动化端口**；真机效果由本人设体验版验收，门禁只保证逻辑契约与结构不判定视觉。
- **触发文件**：`miniprogram/pages/roster/index.wxml`（筛选行换 scroll-view + 未绑定胶囊加锚点 id）、`miniprogram/pages/roster/index.wxss`（`.mb-filters` 去 `flex-wrap` 改 `white-space:nowrap`；`.mb-chip` 改 `inline-block`）、`miniprogram/pages/roster/index.js`（data 增 `filterIntoView`；`onFilterScope` 按作用域设置/清空滚入锚点）、`scripts/check-roster-unbound-filter.js`（第⑤项判据与变异自证同步反转）、`DECISIONS.md`（本条）。
- **确认结果**：派单已给定根因、推荐方案与验收口径，无产品方向分歧，按规则在独立分支机械落地，不再发 ask。基线取含 1.0.9.35 改动的 `autoloop/feat-20261205-1007`（`main` 仍是 1.0.9.28 回退版，不从旧 main 另起并行改动）。上传开发版/设体验版须本人在回执中另行拍板，本轮不擅自执行。
---

## 2026-12-04 · 考勤点名防误丢与首页直达 + 历史考勤按成员汇总与快捷时段（方案一、方案二）

- **需求原话**：本机 `miniprogram.feature idea-20261204`；来源 2026-12-04 小程序每日体验洞察（飞书卡片 287 本人拍板「方案一和方案二」，明确不含方案三）。方案一 = 课堂情况弹层「去考勤」1 跳直达 + 点名页实时状态计数/学号尾号或姓名搜索/仅看异常 + 未保存变更拦截（切课/切日期/切组/返回）；方案二 = 历史考勤「本周/本月/本学期」快捷区间 + 「按课次/按成员」双视图 + 成员异常课次行内展开，后台同步只读按成员汇总。协同卡另指出 1.0.9.28 考勤链路 4 处口径/样式缺陷（请假人默认 NORMAL 重复算出勤、单组课串组、历史异常标签类名失效、后台明细缺日期/迟到 0 分/请假英文码），本轮新增代码必须不把这些旧隐患带进新视角。
- **我理解的口径**：动手前按「先分析底层需求、别默认问题定义正确」复核，两项都不是新业务线，而是把已有考勤能力补齐到成熟工具的基本水位；跨领域对标后取最优解：
  - **方案一（纯前端、零云函数）**：对标文档/表单编辑器的脏状态守卫（Google Docs「未保存的更改」、VS Code 脏标签、Linear/Todoist 离开确认）与日历/日程 App 的「今日事件 → 1 跳直达操作」（Google Calendar / iOS Calendar）。对个人主体原生无框架微信小程序，**最优解 = 只在考勤页做页面级 Dirty Guard（基线快照 + dirtyCount + 站内 dialog），用官方 `wx.enableAlertBeforeUnload` 兜系统返回，首页复用现成课堂情况弹层 footer 加一个「去考勤」次按钮携带 date/sessionId/scope 直达**。不采用「全局路由拦截/自定义 router」（小程序无可靠路由阻塞点，过度设计且长期维护成本高），不采用原生 `wx.showModal`（1.0.8.85 已定深色白板禁令，必须站内 dialog 接 page-meta 滚动锁 + nav-bar `sheet-open`），不把搜索/筛选/脏态写本地存储（M5 切号残留）。
  - **方案二（前端 + adjust/admin-web 只读扩展）**：对标教务报表与轻量协作工具的「时间胶囊快捷选 + 场次/人物双视角 Segmented」（钉钉/飞书考勤、支付宝账单按月分组、Notion/Airtable 只读表格）。**最优解 = 复用现有 `adjust` 云函数加两个只读 action（按成员聚合 + 成员异常明细），不新建云函数/表/列；沿用 attendance + leave_request 两张现成表，请假以 leave_request 为权威、撤销即消失，与迟到/旷课分列不混加；小程序与后台同源口径**。不选「前端逐条拉明细再本地汇总」（N+1、大数据量卡死），不选「请假混进迟到/旷课」（与 `_buildCourseInfo` 既有口径冲突），不选「后台编辑考勤」（只读需求且不提权）。
  - **二三阶推演**：① 展示层搜索/仅看异常只作用于 `viewMembers`，`onSaveAll` 保存集合必须从 `members` 按 `groupFilter` 派生、绝不漏人或写错组；状态计数栏从「未搜索过滤的本组卡片」派生，不随搜索跳变（保存/人数真源不污染）。② 请假人（leaveMap 命中 APPROVED）在 `onSaveAll` 中跳过、不写 NORMAL，否则历史把同一人既算出勤又算请假（协查缺陷①）；后端新成员聚合只从 attendance 收 ABSENT/LATE、不收 NORMAL，请假单独从 leave_request 计数，即使存量 NORMAL 行也不会重复。③ 成员聚合 SQL 必须 JOIN session 且 `s.group_scope IN ('', m.group_tag)` 做课次适用组隔离，单组课不串组、无分组课不误写（协查缺陷②）。④ 历史异常标签类名改为 JS 算好的小写 `statusKey`，配齐 `.hs-d-tag.leave/.late/.absent` 样式（协查缺陷③：`d.status` 大写导致类名全失效）。⑤ 后台明细补 `classDate`、LATE 仅 `>0` 才拼分钟、请假 reason 映射中文（协查缺陷④）。⑥ 首页「去考勤」与课堂情况弹层同处 footer，必须 `catchtap` 收口防冒泡关弹层；跳转后弹层先关，避免返回看到旧文案。⑦ 考勤页新增站内 dialog 与点名 bottom-sheet 共用 `sheetShow` 会静默打架 ⇒ 独立 `guardShow`，`page-meta` 与 `nav-bar sheet-open` 都覆盖 `guardShow || sheetShow`（M1/M3）。⑧ `wx.enableAlertBeforeUnload` 仅在 dirtyCount>0 时 enable、保存/切成功后 disable，避免误拦正常返回；切号/重载重置搜索词、仅看异常、脏态基线。⑨ 新页面筛选态只活页内 data，不落本地（M5）。⑩ `cloudfunctions/common` 本轮未改，无需 `sync-common.js`；新增只读 action 进 api.js 而不进演示班写名单（不写库）。⑪ 新增专项门禁须锁具体结构并变异自证，全量对比红基线零新增红。
  - **能力边界**：本轮只落本地独立分支源码与门禁；**不部署 `adjust` / `admin-web` 云函数、不上传开发版/体验版、不提审/发正式版、不改线上数据库、不删数据、不改权限**。部署与真机验收由本人在回执中另行拍板；门禁只保证逻辑契约与结构，不判定视觉与真机手感。
- **触发文件**：`miniprogram/pages/home/index.js`、`miniprogram/pages/home/index.wxml`、`miniprogram/pages/home/index.wxss`、`miniprogram/pages/attendance/index.js`、`miniprogram/pages/attendance/index.wxml`、`miniprogram/pages/attendance/index.wxss`、`miniprogram/pages/attendance/index.json`、`miniprogram/pages/attendance-history/index.js`、`miniprogram/pages/attendance-history/index.wxml`、`miniprogram/pages/attendance-history/index.wxss`、`miniprogram/utils/api.js`、`cloudfunctions/adjust/index.js`、`cloudfunctions/admin-web/lib/mod-attendance.js`、`cloudfunctions/admin-web/index.js`、`cloudfunctions/admin-web/public/app.js`、`scripts/check-attendance.js`、`scripts/check-attendance-dirty.js`（新建）、`scripts/check-attendance-member-stat.js`（新建）、`DECISIONS.md`（本条）。
- **确认结果**：卡片 287 已拍板「方案一和方案二（不含方案三）」，需求范围给定、无产品方向新增分歧，本轮按规则在独立分支机械落地并跑完整本地校验闭环，不再重复发 ask。部署 `adjust` / `admin-web`、上传开发版与设体验版须本人另行拍板；真机效果由本人设体验版验收。
---

## 2026-12-04 · 考勤新内容云端只读部署 + 开发版上传（落实 card 291 拍板）

- **需求原话**：本机 card.answered「考勤新内容要不要更新云端并上传开发版给你验收？」本人选选项 0「两个云端服务都更新，再上传开发版给我设体验版（推荐）」。
- **我理解的口径**：这是上一条 `8e396e0` 功能线的**部署/上传执行**，不是新需求、不改任何呈现规则——① 只无头更新 `adjust` / `admin-web` 两个云函数的**只读代码**（新增 `attendanceMemberStats` / `attendanceMemberDetail` 只读 action 与 admin-web 两条只读路由，均 SELECT、不写库、不提权、不改权限模板）；② bump APP_VERSION 到下一个空闲号 1.0.9.32 并补 CHANGELOG / 更新说明；③ 无头上传 1.0.9.32 开发版供本人设体验版真机验收。部署前回下载线上包比对确认无热修可覆盖，部署后复核 DB_* 五件套 + VPC，invoke 冒烟确认新 action 在线（40001 鉴权拦截而非 41001 未知操作）。**不写线上业务数据、不删数据、不改权限、不提审/发正式版**。定过的事不再发 ask。
- **触发文件**：`miniprogram/utils/config.js`（APP_VERSION）、`CHANGELOG.md`、`outputs/v1.0.9.32-更新说明.md`、`HANDOFF.md`、`DECISIONS.md`（本条）；部署对象 `cloudfunctions/adjust/index.js`、`cloudfunctions/admin-web/{index.js,lib/mod-attendance.js,public/app.js}`（代码源自 `8e396e0`，本轮不改其内容）。
- **确认结果**：card 291 已拍板选项 0，定过的事不再问，本轮不再发 ask；设体验版与真机效果由本人完成，门禁只保证逻辑契约与部署一致性，不判定视觉。
## 2026-12-04 · 课堂考勤全链路 4 处缺陷修复（请假权威 / 课次 scope 硬边界）

- **需求原话**：飞书卡片 288 用户拍板「批准派给 WorkBuddy 修复（含更新两项云端服务与重传开发版）」，派单原文点名 4 处：① 请假人被 `onSaveAll` 默认写 NORMAL，汇总把出勤与请假分别累加致重复计数，明细 `a.status <> 'NORMAL'` 把显式点 NORMAL 的到场者回退成 LEAVE，后台因 NORMAL 行命中 byId 把请假人全盖成「正常」；② 单组课查请假未按课次 group_scope 过滤致跨组串入，前端首屏不吸附 groupFilter 致无分组账号把另一组误写进单组课；③ 历史异常标签 WXML 大写状态绑 class、WXSS 小写定义致样式全失效；④ admin-web 明细标题读 `classDate` 但后端返回 `date`、迟到 0 分照拼、请假原因英文枚举未映射。
- **我理解的口径**：动手前按「先分析底层需求、别默认问题定义正确」复核，四处同属一条语义链——**请假以 leave_request 为权威真源，课次适用组（group_scope）是保存与查询的硬边界**。跨领域对标钉钉/飞书考勤的「异常视图 + 请假单一真源」与消费级记账 App 的「枚举中文映射 / 可选字段空即不显示」，对个人主体原生小程序取最优解：零新表、零新云函数、零新列、零数据迁移。
  - **写入端**：`onSaveAll` 对当日有生效请假且本次未显式点选状态的成员**不写 attendance 行**；只有点名人显式点选 NORMAL/LATE/ABSENT 才落库。保存范围以**当前课次 scope 为硬边界**（单组课只写该组），groupFilter 只是展示与全班课的收敛条件。
  - **读取端（请假权威，两端同源）**：attendance 的 NORMAL 行与当日生效请假并存时统一按**请假**处理——汇总把这类成员从「出勤」扣除、只计请假一次，明细把他们显示为请假；LATE/ABSENT 视为异常保留。**这是为兼容历史已被误写 NORMAL 的请假数据而钉死的口径**：代价是「上午请假下午到场、显式标 NORMAL」在本版仍按请假展示；要彻底区分须新增标记列并做数据迁移，属高复杂度且触碰线上数据，不在本轮。若本人真机验收要求到场覆盖请假，下一轮单独拍板。
  - **自动吸附边界**：首屏 / 切日期 / 切课次时，单组课自动把 groupFilter 吸附到课次适用组；用户**手动**切 groupFilter 时绝不吸附，保证能切到 ALL/A/B 查看其它组课次（M5）。
  - **呈现修复**：历史明细在 JS 算出完整小写类名 `hs-d-tag <status>` 再绑 `class="{{d.statusClass}}"`，避开静态门禁把动态前缀判成未定义类；后台明细只修 `date` 字段读取、`迟到分钟>0` 才拼分钟、请假枚举映射中文（PUBLIC/SICK/PERSONAL/OTHER → 公假/病假/事假/其他，未知兜底请假），后端返回字段保持 `date` 不动（避免影响 listHistory 表格既有 `classDate`）。
  - **二三阶推演**：① 写入端跳过请假人后新数据不再产生冲突行，读端请假兜底只服务存量，二者配合才同时消除重复计数与「盖成正常」；② adjust 与 admin-web 两条读链都按课次 scope 过滤请假，否则「全体」筛选仍串组（M1）；③ admin-web listHistory 本就无请假列，本轮不新增列，只保证 normal 不重复计数、detail 不串组；④ 新增门禁断言必须配变异自证（M2），`check-attendance-date.js` 的 `_applySessions` 方法体抽取正则须随签名同步；⑤ 部署仅 `tcb fn code update`，先回下载比对并复核 DB_* 与 VPC，开发版不提审不发正式版，线上数据零改动。
- **触发文件**：`miniprogram/pages/attendance/index.js`、`miniprogram/pages/attendance-history/index.js`、`miniprogram/pages/attendance-history/index.wxml`、`cloudfunctions/adjust/index.js`、`cloudfunctions/admin-web/lib/mod-attendance.js`、`cloudfunctions/admin-web/public/app.js`、`scripts/check-attendance.js`、`scripts/check-attendance-date.js`、`DECISIONS.md`（本条）。
- **确认结果**：飞书卡片 288 用户选择「批准派给 WorkBuddy 修复（含更新两项云端服务与重传开发版）」（定过的事不再问）。本轮按该批准在独立分支机械落地并跑完整本地校验闭环；按卡片口径部署 `adjust` 与 `admin-web`、上传新开发版，严禁提审 / 发正式版 / 改线上业务数据 / 删数据。真机效果由本人设体验版验收，门禁只保证逻辑契约与结构不判定视觉。
---

## 2026-12-04 · 考勤两版合一（card 297 选项一：两版合成一版，一次更新云端和开发版）

- **需求原话**：本机 card.answered「考勤两版都要上，先合哪个？」本人选选项一「两版合成一版，一次更新云端和开发版（推荐）」。
- **我理解的口径**：两线同起 `f361be4`——`55ed73e`（1.0.9.32 功能线，已部署两云端只读接口 + 上传开发版，card 295 待本人设体验版）与 `ea1b855`（4 处缺陷修复线）。本轮从 `55ed73e` 派生分支合并 `ea1b855`，保留双方能力，无新增呈现口径：① 保留功能线的 `attendanceMemberStats`/`attendanceMemberDetail` 只读接口、历史按成员汇总/快捷时段、点名防误丢与首页直达；② 保留修复线的「请假权威（存量 NORMAL 按请假兜底）/ 课次 scope 硬边界 / 标签小写类名 / 后台明细三修」；③ 语义交叉消解——写入端采用修复线的「请假人未显式点选不写 NORMAL、显式点选可覆盖」，删除功能线的无条件跳过（否则显式覆盖成死代码）；`_applySessions` 同时保留首页直达 `_targetSessionId` 与单组课自动吸附 `snapGroup`，并补上合并后才需要的 `eff` 声明防 ReferenceError；④ 门禁 `check-attendance.js` 合并两线变异集，判据按合并后的现行写法锁同一不变量、不删保护。跨领域对标发布列车式单一基线（一次部署、一次真机验收覆盖全部验收点），零新表/零新云函数/零新依赖。二三阶推演：其一，任一处漏合会让已上线的 1.0.9.32 前端历史按成员汇总静默失效（M1/M3）；其二，写入端两条件并存会让显式覆盖永不生效，必须二选一；其三，门禁判据若仍钉合并前写法会假红掩盖真错位；其四，部署仅 `tcb fn code update`，先回下载比对并复核 DB_*/VPC，开发版不提审不发正式版。
- **触发文件**：`DECISIONS.md`（本条）、`cloudfunctions/admin-web/public/app.js`、`miniprogram/pages/attendance-history/index.js`、`miniprogram/pages/attendance-history/index.wxml`、`miniprogram/pages/attendance/index.js`、`scripts/check-attendance.js`（以上为 6 处冲突的消解）；另外 `cloudfunctions/adjust/index.js`、`cloudfunctions/admin-web/lib/mod-attendance.js`、`scripts/check-attendance-date.js` 为 git 自动合并、逐行复核确认双方能力均在。
- **确认结果**：card 297 已拍板选项一，定过的事不再问，本轮不再发 ask；按该选项在独立分支合并、跑完整本地校验闭环、部署 `adjust`/`admin-web`、无头上传新开发版并 bump 版本补发版文档，交本人设体验版。严禁提审/发正式版/改线上业务数据/删数据；真机效果由本人验收，门禁只保证逻辑契约与结构不判定视觉。

---

## 2026-12-04 · 复制值日详情移到课次成员首弹层 + 更新日志改为随任务结束附文字版

- **需求原话**：飞书用户原话「1. 小程序，复制值日详情，不要放在点击具体成员后的页面，而是在值日页点击对应课程的值日后第一个弹层，也就是下面显示两个成员的弹层。2. 每次更新完，做一个更新日志，简要说明更新了什么内容。」随后本人纠偏：「更新日志不要放在小程序。而是文字版跟随任务结束，让我看。」
- **我理解的口径**：两条都不是新增业务线，而是「把操作放回它所属的那一层」+「把发版说明同步给使用者」。第二句是对上一句第 2 点的**显式纠偏**，以纠偏为准：更新日志不进小程序页面、入口或前端代码包，改为每次更新任务结束时以简明文字版直接随汇报与飞书结束通知发给使用者；仓库 `CHANGELOG.md` 与 `outputs/v<版本>-更新说明.md` 只作文字归档。动手前按 M4 先钉死口径，并做跨领域对标与二三阶推演：
  - **复制入口（跨领域对标）**：效率工具（Linear/Todoist）把「复制整批」放在列表层、个体操作放在详情层；轻量协作（飞书/钉钉群公告）的「复制转发」出现在看到名单的那个界面；消费级 App（微信/支付宝账单）的整单复制也与明细复制分离。对本个人主体、原生无框架小程序，**最优解 = 复制按钮只放值日页课次成员弹层（`groupShow`）顶部，duty-sheet 彻底移除**；零新组件、零新云函数、零新表、零持久状态。不选「两处都留」（M1 同源多点，权限与文案两处维护、用户困惑）、不选「只留个体详情」（正是本次要修的痛点）。权限口径不变：沿用 `app.canLeave()`（超管 | 全体学生班委），普通成员与辅导员不可见；四行格式不变。
  - **内容透传**：`groupMembers` 来自 `schedule.listWeek` 的 `duties`，已含 `teacher`/`classDate`/`whenText` 但**没有班级名**（后端该接口不返回 className，且本轮不改云函数）。为保证与原实现 100% 一致，**复制时复用现有只读接口 `api.dutyDetail`（第一人 dutyId）取 `className`/`teacher`/`whenText`/四行文本唯一真源**，名单仍取弹层可见的 `groupMembers` 全部姓名（所见即所得）。把四行拼装抽成共享纯函数 `utils/duty-copy.js`，duty-sheet 与值日页都调用它（M1 单一真源），不在两处各写一份。
  - **单人课次边界（保持不变）**：`onRow` 现仅在 `members.length > 1` 时开 `groupShow`，1 人直进 duty-sheet；若直接移除复制按钮，班委遇单人课次将失去入口。处理口径：**班委（canLeave）的单人课次也先开课次成员弹层**，普通成员维持直进；`onGroupPick` 继续进 duty-sheet，请假/换班/调整不受影响。该边界属交互分叉，已发 ask 卡片请本人拍板（截至本轮该卡片仍开着，不重复提问）；若改口径下一轮按答复精确调整。
  - **更新日志交付（纠偏后的跨领域对标）**：消费级 App 的版本更新页、效率工具（Linear Changelog）、SaaS（GitHub Releases）的成熟范式是「单一数据源 + 版本倒序 + 人话要点 + 与发版绑定」；但本人已明确不要小程序内页面或入口。**最优解 = 把同一份人话要点直接随任务结束贴在回复与飞书通知里，仓库 `CHANGELOG.md` + `outputs/v<版本>-更新说明.md` 只作文字归档**；小程序端零页面、零入口、零数据文件、零门禁、零持久状态。不选「小程序内日志页 / 入口 / 数据文件」（本人明确不要，且多一层维护）、不选「云函数下发日志」（多一条部署链与一次请求，个人主体不划算）、不选「独立新页面」（重复 nav-bar / 主题 / 滚动逻辑）、不选富文本 / 图片（复杂且非必要）。超管「发送更新公告」的一键带入同步撤除，公告内容仍手动填写。
  - **二三阶推演**：① 复制按钮移走后 duty-sheet 的 footer 观察器必须同步去掉 canCopy，否则班委点开他人值日会渲染空操作条（M1）；② 复制发生在弹层内，读接口需防连点并给用户可见提示，失败不静默（M3）；③ 撤除日志入口后本轮仍改了 `mine/index.js`（去日志入口与带入逻辑）、`mine/index.wxml`、`mine/index.wxss`、`doc/index.js`，均须当日口径覆盖；`check-decisions.js` 的「页面 js 导航 API 无记录」探针保留虚构路径，避免真实路径被本条覆盖后假绿（M2 变异样本污染）；④ 删除 `data/changelog.js` 与 `check-changelog-sync.js` 后，升版只要求 `CHANGELOG.md` + `outputs/v<版本>-更新说明.md`（`check-release-docs` 继续守），前端包体与长期维护成本下降，且不会再出现「升版漏写前端日志」的静默缺失；⑤ `APP_VERSION` 保持 1.0.9.34（本轮不升版），1.0.9.34 的 CHANGELOG 与更新说明只保留复制入口改动；⑥ 本轮不改 `cloudfunctions/common`，无需 `sync-common.js`；⑦ 云函数部署、开发版上传、体验版/正式发版、线上数据与权限一律不在本轮执行，须本人拍板。
- **触发文件**：`miniprogram/components/duty-sheet/index.js`、`miniprogram/components/duty-sheet/index.wxml`、`miniprogram/components/duty-sheet/index.wxss`、`miniprogram/pages/duty/index.js`、`miniprogram/pages/duty/index.wxml`、`miniprogram/pages/duty/index.wxss`、`miniprogram/utils/duty-copy.js`（新建）、`miniprogram/pages/mine/index.js`、`miniprogram/pages/mine/index.wxml`、`miniprogram/pages/mine/index.wxss`、`miniprogram/pages/doc/index.js`、`CHANGELOG.md`、`HANDOFF.md`、`scripts/check-duty-copy-detail.js`（重写）、`scripts/check-decisions.js`（变异探针去污染）、`outputs/v1.0.9.34-更新说明.md`（新建）、`DECISIONS.md`（本条）。
- **确认结果**：用户先给出复制入口原话，随后明确纠偏「更新日志不要放在小程序。而是文字版跟随任务结束，让我看」——产品方向已定，以纠偏为准，本轮据此撤除前端更新日志入口 / 数据 / 门禁，改为随任务结束附文字版更新日志，不再就呈现细节发 ask。**能力边界**：本轮只落本地源码、文档与门禁，不部署云函数、不上传开发版/体验版、不提审/发正式版、不改线上数据库、不删数据、不改权限；单人课次边界与是否上传开发版的卡片仍开着，不重复提问。真机效果由本人设体验版验收，门禁只保证逻辑契约与结构不判定视觉。

---

## 2026-12-04 · 单人值日课次分支按本人答复撤销

- **需求原话**：本机 card.answered 对「单人值日课次的复制入口按哪种来？」的答复：「哪有单人课次，单人课次都是选修课吧，选修课好像不进行同步，同学自行添加自己的选修课，选修课没有卫生安排。选修课每个人时间地点课程都不一样。」
- **我理解的口径**：这是对当日上一条「单人课次边界（保持不变）」的显式纠正——值日课次均为多人，单人课次属于选修课（个人自行添加、不同步、无卫生安排），不在值日体系内。`onRow` 中 `members.length === 1 && canCopy` 是为不存在场景写的死分支，应撤销：复制入口继续只放值日页课次成员首弹层（`groupShow`），仅合并行（>1 人）开该弹层；1 人（异常 / 历史数据）直进 `duty-sheet`，不在成员详情恢复复制按钮（与「详情不显示复制」口径一致）。权限 `app.canLeave()`（超管 + 全体学生班委）、四行文案、共享真源 `utils/duty-copy.js`、`onGroupCopy` 取 `duty.detail` 权威字段全部不变。跨领域对标：日历 / 排班工具（Google Calendar、Calendly）的「复制日程」始终在日程卡片层，不为「只有 1 位参与人」单开分支；Todoist / Things 的列表层批量操作不为单条任务另设视图；电商订单复制与订单项数无关。对个人主体原生小程序，最优解 = 删掉死分支、保留单一入口；不选「保留死分支」（误导后续维护、多一条门禁断言与文档口径）、不选「所有课次都先弹成员列表」（平白多一步）、不选「详情恢复复制」（M1 双入口，且与既定口径冲突）。二三阶推演：① `canCopy` 从 `onRow` 退出但仍在 `onGroupCopy` 与 WXML 按钮持有，权限门控不减弱；② 若出现单人值日脏数据，班委直进详情无复制按钮——本人已确认该场景不存在于值日，接受；③ 门禁须从「断言单人分支存在」反转为「断言无单人分支」并保留变异自证（重新加回分支必须翻红），防止口径回潮（M4）；④ CHANGELOG 与 `outputs/v1.0.9.34-更新说明.md` 中「单人课次也可复制」文案必须同步撤掉，否则上传备注 / 公告对使用者说谎（M6）；⑤ 本轮只改前端页面 js、门禁与文档，不动 `cloudfunctions/common`，无需 `sync-common.js`；⑥ 版本仍为 1.0.9.34，不升版；⑦ 云函数部署、线上数据与权限不变。
- **触发文件**：`miniprogram/pages/duty/index.js`（`onRow` 删单人分支 + 注释）、`scripts/check-duty-copy-detail.js`（判据反转 + 变异自证同步）、`CHANGELOG.md`、`outputs/v1.0.9.34-更新说明.md`、`HANDOFF.md`、`DECISIONS.md`（本条）。
- **确认结果**：本人对 card 303 以自由文本明确答复，产品口径已给定，无新增方案取舍，本轮按答复精确调整、不再发 ask。上传开发版由 card 304 已拍板「上传开发版，我来设体验版验收（推荐）」授权，定过的事不再问。真机效果由本人设体验版验收，门禁只保证逻辑契约与结构不判定视觉。
## 2026-12-03 · 信息页倒数日卡改「小工具」双入口 + 随机抽奖 / 随机排序两独立工具页

- **需求原话**：「小程序信息页，倒数日改成工具栏，现在的倒数日卡片，标题倒数日三个字改为小工具，下面的框原本是添加的自己的日期，现在改为：新增随机抽奖、随机排序，变成两个工具按钮左右排列放在框里。两个功能先再其他领域里看有没有类似的方案，用跨领域的方式全面思考，找到最优解。」派单细则另要求：两工具均三合一数据源（班级名单/数字范围/自定义）、Fisher-Yates 无偏、抽奖不放回+复制结果、排序顺序/均衡分组双模式+进度勾选+本地暂存+带时间戳复制发群；严格不动 `countdown_event` 表与 `adjust` 三条倒数日接口及后台倒数日模块；全量门禁零新增红。
- **我理解的口径**：表层是「换一张卡、加两个按钮」，底层目标是**让班委在班里现场一分钟内完成点名/抽签/排队/分组，并把结果原样发群公示**，同时不牺牲历史倒数日数据。动手前做跨领域对标与取舍：①**点名/抽奖**：雨课堂/学习通花名册靠名单勾选，活动大转盘人多时文字糊成一团、公信力差，random.org 类抽签工具用 Fisher-Yates 无偏 + 不放回；最优解 = **名单勾选 + 高速滚动视窗 + 指数减速定格 + 轻震动 + 高亮结果卡**，不用大转盘（无需 canvas、3~100 人都清楚）。②**排序/分组**：答辩抽签要完整顺序，敏捷分组要均衡队；Notion/Airtable 的表格在手机端横滑难单手用；最优解 = **两种输出模式一键切换 + 余数摊到前几组的均衡算法**，结果逐条可勾「已完成/已发言」当进度单。③**数据源**：Linear/Todoist 的「筛选视图 + 临时排除」与记账 App 的「快捷模板 + 记住上次输入」同构；最优解 = **一个共享 `tool-source` 组件 + 一个纯函数 `random-tools.js` 作为唯一真源**，两个工具页只消费它发出的 `{items, mode, label}`，禁止各写一份解析/洗牌/分组（M1）。④**持久化**：只对「自定义文本」与「最近一次结果/进度」做本地 storage，且结果按 classId 校验后恢复；不建新表、不新增云函数、不改任何线上数据（M5 状态语义）。⑤**信息页**：倒数日卡整体替换为「小工具」卡（标题改字、去掉 +添加/体验版常驻/倒数列表/添加弹层），保留 `countdown_event` 表、`adjust` 三条按人隔离接口与 admin-web 倒数日模块原样不动；`check-countdown.js` 只更新**前端**校验口径（不再要求 classinfo 接倒数日 UI 与 cdSheetShow），后端按人隔离校验与变异自证一字不削。
  **二三阶推演**：其一，信息页删掉 bottom-sheet 后必须同步摘掉 `page-meta` 与 nav-bar 的 `sheet-open`，否则 check-scroll-lock/视觉都留残迹；其二，新工具页若再用一个 bottom-sheet 就会和点名/输入面板抢同一个 show 标志（M3 静默打架），故两页**不引入 bottom-sheet**，自定义输入/模板直接内联；其三，教职工切班进工具必须带 `classId`，且 `memberList` 用只读口径过滤 X 组教职工，否则工具名单与信息页看到的不一致；其四，成员被临时排除只活在内存，切出微信再回来重新拉名单，不写回任何班级数据；其五，复制文本的时间戳必须在 JS 侧算好再 setData，WXML 不能调函数（项目铁律）；其六，两项工具都靠本地 storage 暂存结果，必须限制容量并按 classId 校验，避免切号/切班串结果；其七，均衡分组的「每组 N 人」若余 1 人会留下孤组，算法需在组数>1 时回退为「分成 N-1 组」重摊；其八，新页面与组件要进 app.json/usingComponents 且根节点挂 `{{tClass}}`、onLoad mount / onUnload unmount，否则深色首帧与页面注册表门禁翻红；其九，新增门禁必须自带变异自证，全量对比 `.workbuddy/closeout-red-baseline.txt` 零新增红才算完成。
  **能力边界**：本轮只落本地源码、门禁与交接文档；**不部署任何云函数、不上传开发版/体验版、不提审发版、不改线上数据库、不删数据、不改权限**。是否上传开发版交真机验收由本人在回执中另行拍板。
- **触发文件**：`miniprogram/pages/classinfo/index.js`、`miniprogram/pages/classinfo/index.wxml`、`miniprogram/pages/classinfo/index.wxss`、`miniprogram/pages/tool-lottery/index.js`、`miniprogram/pages/tool-lottery/index.wxml`、`miniprogram/pages/tool-lottery/index.wxss`、`miniprogram/pages/tool-lottery/index.json`、`miniprogram/pages/tool-shuffle/index.js`、`miniprogram/pages/tool-shuffle/index.wxml`、`miniprogram/pages/tool-shuffle/index.wxss`、`miniprogram/pages/tool-shuffle/index.json`、`miniprogram/components/tool-source/index.js`、`miniprogram/components/tool-source/index.wxml`、`miniprogram/components/tool-source/index.wxss`、`miniprogram/components/tool-source/index.json`、`miniprogram/utils/random-tools.js`、`miniprogram/app.json`、`scripts/check-countdown.js`、`scripts/check-mini-tools.js`、`HANDOFF.md`、`DECISIONS.md`（本条）。
- **确认结果**：用户派单已给出逐条功能与验收口径，跨领域取舍由本轮按「最优解」授权判断，产品方向无新增分歧，本轮按规则在独立分支机械落地并跑完整本地校验闭环，不发 ask；真机效果由本人设体验版验收，门禁只保证逻辑契约与结构不判定视觉。倒数日后端与历史数据保持原样，上传/部署/线上数据改动一律等本人拍板。
---

## 2026-12-03 · 小工具四项反馈修复（结果卡对齐 / 分组名单与尾号 / 自定义抽取人数 / 分段边距）

- **需求原话**：飞书用户反馈（针对 1.0.9.29 随机抽奖与随机排序小工具）四项：①「抽奖结果」卡片框过宽，宽于上下 `.lt-card`；②切换全体 / A 组 / B 组时下方姓名没跟着切，且成员要显示学号后两位；③抽取设置只能点 − / ＋ 逐次加，要能直接填人数；④「参与名单」与「排序方式」分段按钮左右边距不对称、右侧溢出。派单另定：纯前端、不动云函数/线上库/main；深浅色走既有令牌，组件内禁 `.t-dark` 后代；更新并跑通 `check-mini-tools.js` 零新增红；逐项核验两页表现。
- **我理解的口径**：这是 1.0.9.29 的**增量修正**，基线必须从 `autoloop/feat-20261203-1830`（359d7c0，1.0.9.29）派生——已核实 main（f361be4，1.0.9.28）根本没有 `tool-lottery` / `tool-shuffle` / `tool-source` 三个目录，从 main 起分支等于修一套不存在的旧页（M1 同源多点）。四项逐条钉死：① `.lt-stage` 补齐与 `.lt-card` 完全一致的 `margin: 24rpx 32rpx 0` + `padding: 28rpx 32rpx`；②共享组件 `tool-source` 维护按当前 group 过滤的**展示数组** `displayMembers`，切组即时同步、空组显示空态；成员 chip 独立 `tail` 字段显示「尾号 姓名」，优先取 `studentNo` 末两位、无则取 `seq` 补零，因 2026-11-18 隐私闸拿不到则只显示姓名——严禁改后端隐私策略；③抽奖页加 `type="number"` 输入框，编辑态用独立 `countInput` 字符串承载「删空重填」，权威 `drawCount` 始终是合法整数，失焦/开抽时收敛到 `1 ~ min(20, 可用人数)` 并回写输入框，与快捷标签、− / ＋ 双向同步；④ `.ts` 左右内边距统一 32rpx，两处主 `<segmented>` 由 `width="{{660}}"` 改为按卡片净宽的 `width="{{622}}"`，顺带给 `.sh-sec-t` 留下间距，不改 `segmented` 组件本身。
  **二三阶推演**：其一，`displayMembers` 只按 group 过滤、**不能过滤 `excluded`**——被临时排除的人要保留可见但置灰（沿用 `excluded[item.id] ? 'off'`），若连同排除一起滤掉，用户会以为人没了；抽取池仍走 `rt.memberItems` 真源，展示与抽取互不污染。其二，尾号必须是**独立字段**，绝不拼进 `name`——一旦拼进去会污染抽奖结果、复制发群文本与 `c:` 自定义前缀语义（M5 状态语义漂移）。其三，`countInput` 若直接写进 `drawCount`，删空时 `Number('')||0` 会让 `rt.pick` 抽 0 人、界面静默无结果（M3 静默失败），故编辑态与权威值分离、在失焦/开抽两个边界做单次归一化。其四，人数上限必须与既有 − / ＋ 步进按钮同一公式 `min(20, max(1, sourceItems.length))`，不搞两套上限（M1）；开抽前再 clamp 一次，避免「填 5 只抽到 2」的不一致。其五，`.ts` padding 与 `width` 必须**成对改**：只改 width 不改 padding，净宽 638rpx 配 622rpx 控件仍会右偏 16rpx，对称性问题没真解决。其六，`segmented` 内 `cell = width / items.length` 自动等分、指示器几何随 width 同步，改传参不动组件，不需要碰 `check-segmented.js` 的动画契约。其七，两页共用 `tool-source`，分组过滤与尾号一次修两页同步受益；`check-mini-tools.js` 新增判据须锁具体实现结构并补变异自证（M2），全量对比红基线零新增红。
  **能力边界**：本轮只落本地源码与门禁；不部署云函数、不上传开发版/体验版、不提审发版、不改线上数据库、不删数据、不改隐私权限。真机视觉与手感由本人设体验版验收，门禁只保证逻辑契约与结构不判定视觉。
- **触发文件**：`miniprogram/components/tool-source/index.js`、`miniprogram/components/tool-source/index.wxml`、`miniprogram/components/tool-source/index.wxss`、`miniprogram/pages/tool-lottery/index.js`、`miniprogram/pages/tool-lottery/index.wxml`、`miniprogram/pages/tool-lottery/index.wxss`、`miniprogram/pages/tool-shuffle/index.wxml`、`miniprogram/pages/tool-shuffle/index.wxss`、`scripts/check-mini-tools.js`、`DECISIONS.md`（本条）。
- **确认结果**：飞书派单四项均给出明确现状与目标（含尾号格式二选一、隐私闸回退、`width="{{622}}"` 示例与「零新增红」验收口径），无呈现方向或产品方向分歧，按「小程序修Bug」规则派单机械落地，不再发 ask。分支从 1.0.9.29 特性分支派生（main 无该目录，已实测确认）；真机效果由本人设体验版验收。

---

## 2026-12-03 · 随机抽奖/随机排序下方成员列表改为等宽网格对齐

- **需求原话**：「随机抽奖和随机排序，下方成员显示要对齐，名字三个字和两个字都要对齐」（飞书反馈；派单要求：`.ts-members` 改等宽多列网格，两字/三字姓名含尾号上下左右对齐，尾号与姓名拆独立元素、尾号定宽 `tabular-nums`，超长安全省略不破框；保持临时排除、深浅色令牌与点击反馈；核查两页其它姓名展示区；补 `check-mini-tools.js` 断言，全量门禁零新增红）。
- **我理解的口径**：动手前跨领域对标后取最优解——① 效率工具（Linear/Todoist）的列表用固定列宽 + 等宽数字，轻量协作（Notion/Airtable）的表格用定宽单元格 + 超长省略，消费级 App（微信通讯录、钉钉/雨课堂花名册、支付宝账单）普遍是「等宽卡片网格 + 定宽序号/尾号 + 居中姓名」的单手范式。对个人主体、原生无框架无构建的微信小程序，最优解 = **共享组件 `tool-source` 内用 CSS Grid 固定 3 列（`minmax(0,1fr)` + `gap`），chip 内拆 `<text>` 尾号（定宽 2em + `font-variant-numeric:tabular-nums`）与姓名（定宽 4em + 居中 + `text-overflow:ellipsis`）**；零新组件、零新依赖、零 JS 量宽、零云函数/表/权限改动，沿用既有主题令牌。不选「JS 量宽再 setData」（字体加载后回流、真机抖动、长期维护成本高）、不选「flex + min-width 自适应」（仍按内容变宽，正是本次要修的根因）、不选「4/5 列」（小屏每列过窄）、不选「横向滚动表格」（单手难用）。② 二三阶推演：其一 `tool-source` 是两页唯一名单源（M1），一次改两页同步受益，结果列表 `.lt-winner`/`.sh-row` 已是「固定序号列 + 左对齐姓名」结构，两字/三字不导致后续列错位，本轮不碰；其二尾号元素**始终渲染**（无尾号时空占位）保证有/无 `studentNo` 的同学姓名落在同一列线，不横向跳动；其三姓名区预留 4em 使四字复姓完整显示、超长安全省略且不破网格；其四 chip 的 margin 改由 grid `gap` 统一承担，`off` 置灰与 `hover-class="press-dim"` 不受影响；其五尾号/姓名仅改展示，抽取与复制文本仍取 `items[].name` 权威值（M5 状态语义）；其六组件 wxss 禁 `.t-dark` 后代选择器，颜色全走 `--fill-soft`/`--line-1`/`--text-1`/`--text-3` 令牌；其七 `check-mini-tools.js` 旧判据钉的是「单文本节点拼尾号」，须同步改为钉拆分结构与网格契约并补变异自证（M2 假绿防线），全量对比 `.workbuddy/closeout-red-baseline.txt` 零新增红。
- **触发文件**：`miniprogram/components/tool-source/index.wxml`、`miniprogram/components/tool-source/index.wxss`、`scripts/check-mini-tools.js`、`DECISIONS.md`（本条）；同步核查 `miniprogram/pages/tool-lottery/index.{wxml,wxss}`、`miniprogram/pages/tool-shuffle/index.{wxml,wxss}` 其它姓名展示区（结论：无需改动）。
- **确认结果**：用户以飞书反馈明确给出对齐目标与约束，无呈现方向或产品方向分歧，按规则在独立分支机械落地，不再发 ask。基线为 `autoloop/bug-20261203-1906`（5912b8e，含 1.0.9.29 小工具及四项反馈修复），从 `autoloop/feat-20261203-1948` 修改；**不部署云函数、不上传开发版/体验版、不送审发版、不改线上数据库、不删数据、不改权限**。真机视觉效果由本人设体验版验收，门禁只保证逻辑契约与结构不判定视觉；是否上传开发版由本人在回执中另行拍板。

---

## 2026-12-03 · 参与名单网格由固定 3 列改为最少 4 列 + 按屏宽自适应

- **需求原话**：「小工具名单对齐，自适应手机大小分辨率，现在一横排三个有点少，最少四个」（飞书反馈；派单要求：`.ts-members` 从固定 3 列改为最少一横排 4 个的等宽网格，窄屏/标准屏稳显 4 列不横向溢出，大屏/折叠屏可自然加到 5~6 列避免留白；4 列以上微调 gap / chip 内边距 / 字号 / 尾号与姓名宽度占比及单行省略，保证 375px 常见机型「两位尾号 + 2~3 字姓名」不换行不挤压；保留点击排除 `.off` 态与足够热区；深浅色走令牌、组件内禁 `.t-dark` 后代；保持随机抽奖/排序、全体/A/B 切换、临时排除、尾号不污染抽取与复制文本；同步更新 `check-mini-tools.js` 断言与变异自证，全量门禁零新增红）。
- **我理解的口径**：动手前先做跨领域对标——① 效率工具（Linear / Todoist）的密集列表用「固定列宽 + 等宽数字 + 断点重排」而非连续流体列；② 轻量协作（Notion / Airtable）的卡片网格用固定基准列数（手机 4 列）+ 宽屏断点加列，超长内容单行省略；③ 消费级 App（微信通讯录、钉钉/雨课堂花名册、支付宝账单）单手场景普遍是「等宽卡片 + 定宽序号 + 居中姓名」，宽屏（平板/折叠展开）通过断点增列铺满而非拉伸字距。小程序里 rpx 已按 750rpx = 屏宽做分辨率归一，固定 rpx 列数在任意手机比例一致，因此「自适应」的正确落点是**断点增列**而不是 JS 量宽。综合最优解 = 共享组件 `tool-source` 内：基础 `grid-template-columns: repeat(4, minmax(0, 1fr))`（保底 4 列，`minmax(0,1fr)` 保证不溢出）+ `@media (min-width: 480px)` 升 5 列 + `@media (min-width: 680px)` 升 6 列；`gap` 由 12rpx 收到 8rpx，chip 水平内边距 8→4rpx、字号 24→22rpx、高度保留 76rpx 维持热区；尾号保留 `flex:0 0 2em` + `tabular-nums` 定宽，姓名改为 `flex:1 1 auto` + `min-width:0` + 居中 + `text-overflow:ellipsis`，在 4 列及以上把剩余宽度全给姓名、3 字名完整、4 字名安全省略。零新组件、零新依赖、零 JS 量宽、零云函数/表/权限改动，颜色全走既有令牌。不选「JS 量宽再 setData 列数」（字体加载后回流、真机抖动、setData 时序与切组竞争、长期维护成本高）；不选「`repeat(auto-fit, minmax(…))` 单条声明」（min 取大值窄屏掉到 3 列违反保底 4，取小值宽屏飙到 7~8 列超出 5~6 目标，且 `min()`/`calc()` 嵌 `minmax()` 在旧基础库 WXSS 编译有兼容风险）；不选「flex + min-width 自适应」（按内容变宽，正是本轮要修的根因）；不选「横向滚动表格」（单手难用）。② 二三阶推演：其一 `tool-source` 是抽奖/排序两页唯一名单源（M1），一处改两页同步受益；已 `grep` 确认 `ts-members`/`ts-chip` 仅此组件一份，`pages/timetable` 的 `.ts-chip` 是 flex 纵列的不同语义、页面样式隔离，本轮不碰。其二结果列表 `.lt-winner`/`.sh-row` 是「固定序号列 + 左对齐姓名」结构，2/3 字名不导致后续列错位，本轮不碰。其三尾号元素**始终渲染**（无尾号时空占位）保证有/无 `studentNo` 同学姓名落在同一列线；尾号/姓名只改展示，抽取与复制仍取 `items[].name` 权威值（M5）。其四 4 列后每列变窄，若沿用 12rpx gap + 8rpx 内边距 + 24rpx 字号，「2 位尾号 + 3 字姓名」会挤压换行，故 gap/内边距/字号按上收窄、姓名用剩余空间 + 单行省略兜底。其五 chip 高度保留 76rpx、grid `gap` 承担间距，`off` 置灰与 `hover-class="press-dim"` 不受影响，点击热区不缩水。其六组件 wxss 禁 `.t-dark` 后代选择器，深浅色仅靠 `--fill-soft`/`--line-1`/`--text-1`/`--text-3` 令牌。其七 `check-mini-tools.js` 旧判据钉死 `repeat(3, …)`，须同步改为钉「保底 4 列 + 两个断点增列 + 紧凑 chip 契约」并补变异自证（M2 假绿防线），全量对比 `.workbuddy/closeout-red-baseline.txt` 零新增红。
- **触发文件**：`miniprogram/components/tool-source/index.wxss`、`scripts/check-mini-tools.js`、`DECISIONS.md`（本条）；同步核查 `index.wxml`/`index.js` 无需改动（尾号与姓名已是拆分结构、tail 始终渲染），`pages/tool-lottery/index.{wxml,wxss}`、`pages/tool-shuffle/index.{wxml,wxss}` 其它姓名展示区无需改动。
- **确认结果**：用户飞书原话明确给出「最少四个 + 自适应分辨率 + 4 列可读」目标与全部约束，无呈现方向或产品方向分歧，按「小程序新内容」规则在独立分支机械落地，不再发 ask。基线为 `autoloop/feat-20261203-1948`（ef419a4，含 3 列等宽网格），从其派生独立分支 `autoloop/feat-20261203-2025`；**不部署云函数、不上传开发版/体验版、不送审发版、不改线上数据库、不删数据、不改权限**。真机视觉效果由本人验收，门禁只保证逻辑契约与结构不判定视觉。
---

## 2026-12-03 · 小工具「全体」名单改按学号序号统一升序（不再先 A 后 B）

- **需求原话**：「筛选为全体时，按序号排列，而不是上面a组序号下面b组序号」。
- **我理解的口径**：动手前按「先分析底层需求、别默认问题定义正确」复核——表层是排列顺序，底层目标是**现场点名/抽签时名单与花名册序号一致、目视可逐号核对**。根因不在前端筛选，而在后端 `cloudfunctions/member/index.js` 的 `memberList` 默认 `ORDER BY group_tag, student_no`（先全 A 组再全 B 组）；`tool-source` 共享数据源组件把这份顺序原样透传给展示数组 `displayMembers` 与候选 `items`，而成员页/考勤页早已各自提取 `seq` 并按序号升序。跨领域对标（花名册/签到表/账单一律按序号或时间线性排列）后取最优解 = **不动后端排序，在唯一共享数据源里按成员页/考勤页同源口径提取数值序号并升序重排一次**：优先有效 `x.seq`，否则 `util.seqOf(x.studentNo)`；同序号用 `studentNo`/`id` 兜底防抖动；隐私闸拿不到序号（0/NaN）安全降到末尾、不报错。排序抽成 `random-tools.js` 纯函数 `orderedMembers` 作为单一真源，供门禁真跑回放（M1/M5）。零新组件、零新云函数、零新表、零新依赖、零持久化状态。不选「改后端 `memberList` 全局排序」——影响成员页/考勤页/后台等所有消费方，副作用远大于收益且需部署云函数；不选「在两个工具页各排一次」——同源多点漏改（M1）。
  **二三阶推演**：其一，`tool-source` 是随机抽奖/随机排序两页唯一名单源，一处排序两页同时受益，无需改两页；其二，`pick`/`balancedGroups` 内部都是 Fisher-Yates 洗牌，随机性与公平性不依赖入参顺序，排序只改变展示与候选的初始顺序，不改变中奖概率；其三，复制文本仍取 `items[].name` 权威值，`tail` 仍是独立展示字段、不拼进 `name`，抽奖结果/复制文本不被序号污染（M5）；其四，点击排除按 `m:<id>` 生效，与数组顺序无关，置灰保留可见的口径不变；其五，筛选 A/B 组时各自仍按序号升序，「全体」才跨组连续；其六，隐私闸无序号成员排末尾而非报错，避免名单整页空白（M3 静默失败）；其七，`check-mini-tools.js` 原「尾号来源」变异锚点因新增 `x.studentNo` 出现两次而假绿，须把判据与变异锚点收窄到 `tailOf` 内那一处，并补 4 组序号变异自证（M2 假绿防线）。
- **触发文件**：`miniprogram/components/tool-source/index.js`（提取 `seq` + 调用 `rt.orderedMembers`）、`miniprogram/utils/random-tools.js`（新增纯函数 `orderedMembers` 并导出）、`scripts/check-mini-tools.js`（序号升序用例 + 变异自证、尾号锚点收窄）、`DECISIONS.md`（本条）。
- **确认结果**：用户一句修正口径明确、无产品方向分歧，本轮按规则在独立分支机械落地，不再发 ask。**基线纠正**：`main` 尚未合入小工具、且根本不含 `tool-source/index.js`，故本轮从最新小工具分支 `autoloop/feat-20261203-2025`（216e358，1.0.9.30，是 main 的干净后代）派生 `autoloop/bug-20261203-2039`，不从 main 拉分支以免丢失小工具改动（M1）。**能力边界**：本轮只落本地源码与门禁，不部署任何云函数、不上传开发版/体验版、不送审发版、不改线上数据库、不删数据、不改权限；真机效果由本人设体验版验收，门禁只保证逻辑契约不判定视觉。是否上传开发版由本人在回执中另行拍板。
---

## 2026-12-05 · 两条修复线合流为一个开发版（card 321 拍板）

- **需求原话**：本机 card.answered「三处修复要不要上传开发版交你真机验收？」本人选「把两条修复线合并到本地基线，再上传一个开发版给我设体验版（推荐）」。
- **我理解的口径**：这是已拍板的交付，不是新需求、不改任何呈现规则——① 两条线 `ef70469`（值日复制补节次与失败反馈、考勤无课次串显与保存后残留）与 `4ba6ccd`（小工具临时排除成员标识键名双读兼容）tip 提交业务文件零重叠，仅 CHANGELOG / DECISIONS / HANDOFF / config.js 重叠，逐处保留双方内容；② 版本号沿用 1.0.9.34（该版此前只在本地闭环、从未上传），不升版、不新增发版文档契约；③ 上传备注显式写明三处修复，避免与已上传的 1.0.9.31 小工具开发版混淆；④ 只上传一个开发版供本人设体验版一次验收，不设体验版、不部署云函数、不推线上、不改线上数据。跨领域对标发布列车式单一基线（切分支→只挑已验证修复→冻结→全量回归→单一包交付）；对个人主体微信小程序最优解 = 一次上传覆盖全部验收点，两条源分支保留使单线回退可行，零新表、零新云函数、零新开关。二三阶推演：其一，合流后任一处回归会阻塞整批，但源分支独立可单独摘除；其二，云端服务已在 1.0.9.32 / 1.0.9.33 就位，本轮 tip 均为前端，无需新增部署；其三，门禁数量随两条线合流上升，须全量对比 `.workbuddy/closeout-red-baseline.txt` 确认零新增红；其四，版本沿用未上传号不与已上传 1.0.9.31 冲突，但备注须点明三处修复以免本人误认。呈现口径均由既往决定钉死（12-04 值日复制 / 撤销单人分支，12-03 小工具四线与名单升序），机械合流无新增产品方向分歧。
- **触发文件**：`miniprogram/pages/duty/index.js`、`miniprogram/pages/attendance/index.js`、`miniprogram/utils/duty-copy.js`、`miniprogram/components/tool-source/index.js`、`miniprogram/utils/random-tools.js`、`scripts/check-attendance-dirty.js`、`scripts/check-duty-copy-detail.js`、`scripts/check-mini-tools.js`、`CHANGELOG.md`、`HANDOFF.md`、`DECISIONS.md`（本条）、`miniprogram/utils/config.js`。
- **确认结果**：card 321 已拍板选项 0，定过的事不再问，本轮不再发 ask；只上传开发版，设体验版与真机效果由本人完成，门禁只保证逻辑契约与结构不判定视觉。

## 2026-12-05 · 首页今日课次「下一节预告」与普通成员只读课次卡

- **需求原话**：本机 `miniprogram.feature idea-20261205` 拍板结果：实装「方案2：首页下节预告与全员轻量课次信息」和「方案3：未绑定筛查与周次快选」，不实装方案1；两项均纯前端，仅在本地独立分支实现与全量校验，严禁擅自部署云函数、上传开发版、提审或改动线上数据。方案2 要点：距开课 ≤60 分钟显示「XX分后」、否则「下一节」；进行中显示「进行中 · 剩XX分」；已结束保持完成态；复用 `_doneTimer` 单一调度链、单一 onHide/onUnload 清理；homeSnap 缓存首屏渲染后立即重算一次；普通成员（!canCourseInfo）点击今日课次弹轻量只读 bottom-sheet（课程名/节次时间/教师/教室/分组），新增 show 标志纳入 page-meta 滚动锁。
- **我理解的口径**：动手前跨领域对标——① 效率工具（Linear/Todoist/Things）的「相对时间 + 状态标签」是单任务流标配，但不解决「一个班一天多节课谁先谁后」；② 轻量协作（Notion/Airtable）有「下一个」聚合字段，但要配视图、重；③ 消费级 App（WakeUp 课表、iOS 日历时间轴、Apple Calendar 只读浮层、飞书日历）普遍是「时间轴 + 当前/下一场高亮 + 点卡片只读详情」的单手范式。对个人主体、原生无框架无构建的微信小程序，最优解 = **零后端、复用 duty.today 已下发的 teacher/room/periodTime/groupScope，用纯函数派生「下一节/进行中/分后」，扩展既有 `_doneTimer` 链按分钟边界自排推进，普通成员点卡片走只读 bottom-sheet、班委保持直达课堂情况**。不选新页面/新组件/新云函数/本地持久倒计时状态（切号与跨时段残留、长期维护成本高）。二三阶推演：其一，倒计时若只在上课/下课点刷新会停在「50分后」不动 ⇒ 同一条 `_doneTimer` 链在倒计时窗口内须按分钟边界自排，且不得新增第二个定时器或第二个生命周期钩子（`check-lifecycle-unique`）；其二，homeSnap 缓存首屏是上一时刻的 done/current，秒显后必须立即重算，否则冷启动闪现过期「进行中」（M5 状态语义漂移）；其三，班委 `canCourseInfo` 直达行为不得改变 ⇒ 只在「非班委」那份渲染分支加 `bindtap`，两份渲染严格分开（M1 同源多点）；其四，`onCourseTap` 对 `isPersonal` 个人选修课的 guard 与列表 `wx:key='key'` 一字不动（`check-home-personal-course`）；其五，新弹层 show 标志同步进 `page-meta` 滚动锁（`check-scroll-lock`），首页 nav-bar 无 show-back，不接 sheet-open（与现有弹窗一致）；其六，新增状态标签与弹层文案一律走主题令牌，不写死字色；其七，新增门禁须自带变异自证并全量对比红基线零新增红。
- **触发文件**：`miniprogram/pages/home/index.js`、`miniprogram/pages/home/index.wxml`、`miniprogram/pages/home/index.wxss`、`scripts/check-home-next-course.js`（新建）、`DECISIONS.md`（本条）。
- **确认结果**：事件给出拍板结论与完整验收口径，无产品方向分歧，按规则在独立分支机械落地，不再发 ask。基线纠正：`main`（f361be4）仍是 1.0.9.28 回退版，不含近期值日/小工具改动；按既往 DECISIONS「main 保持干净、从最新功能分支派生」惯例，本轮基线取 `autoloop/bug-20261205-0950`（1.0.9.34，两线合流并已上传开发版）。**不部署云函数、不上传开发版/体验版、不送审发版、不改线上数据库、不删数据、不改权限**；真机效果由本人设体验版验收，门禁只保证逻辑契约与结构不判定视觉。

## 2026-12-05 · 名册「未绑定」筛查 + 课表两处周次快选

- **需求原话**：本机 `miniprogram.feature idea-20261205` 方案3：名册页仅对 `isSuper || isCounselor` 在现有筛选行新增「未绑定 N」芯片，并与顶部「已绑定」统计格联动可点击直切；筛选完全走 `_applyFilter` 纯展示层，不修改原始 `members` 全量数组；身份切换/模拟态降权导致不再具备权限时，若停留在未绑定筛选须自动回落 ALL；普通成员与普通班委完全不可见且无法触发；补空态文案。课表页在「课程/选修课表单（weekBtns）」与「临时调课多周次（shiftWeekBtns）」两处周次网格上方，共用同一纯函数提供「全选/单周/双周/清空」四个快捷胶囊，按当前班级 `totalWeeks` 动态生效，点完可继续单周微调并正常提交保存。
- **我理解的口径**：跨领域对标——① 企业微信/飞书管理后台的「未激活成员一键直筛 + 顶部统计格可点下钻」；② WakeUp 课表/日程 App 的「全选 / 单周 / 双周 / 清空」快捷胶囊。对个人主体原生小程序最优解 = **名册新增 `UNBOUND` 作用域复用既有 `_filterRows`/`_applyFilter`/过渡动画；课表两处网格共用纯函数 `weekQuickRange(kind,totalWeeks)` 只改写 `form.weeks` / `shiftWeeks` 并同步按钮态**。零新页面、零新云函数/表、零本地持久筛选态。不选「按绑定态重新生成 members 数组」（污染详情查找与统计）、不选「两处各写一份周次算法」（M1 口径漂移）、不选「记住上次筛选」（M5 切号残留）。二三阶推演：其一，权限降权必须在身份补算与 recheck 两处都做回落，否则普通成员被模拟态降权后仍停在未绑定视图（越权可见）；其二，`onFilterScope` 入口须再挡一道 `UNBOUND` 权限，防止直接构造 data-scope 触发；其三，未绑定计数与 `boundCount` 同源都从 `members` 现算，搜索态不统计（与既有口径一致）；其四，两处周次快选共用纯函数，`totalWeeks` 每次现算，切班后不残留旧周（`check-week-swipe` 横向手势约束不碰）；其五，点胶囊后 `form.weeks`/`shiftWeeks` 可继续单选微调，保存链路完全不变；其六，紧凑胶囊走主题令牌、不挤换行、不遮底部操作区；其七，新增门禁须变异自证全抓、全量零新增红。
- **触发文件**：`miniprogram/pages/roster/index.js`、`miniprogram/pages/roster/index.wxml`、`miniprogram/pages/roster/index.wxss`、`miniprogram/pages/timetable/index.js`、`miniprogram/pages/timetable/index.wxml`、`miniprogram/pages/timetable/index.wxss`、`scripts/check-roster-unbound-filter.js`（新建）、`scripts/check-week-quick-range.js`（新建）、`DECISIONS.md`（本条）。
- **确认结果**：事件给出拍板结论与逐条验收口径，无产品方向分歧，按规则在独立分支机械落地，不再发 ask。基线同本日首页条目取 `autoloop/bug-20261205-0950`。**不部署云函数、不上传开发版/体验版、不送审发版、不改线上数据库、不删数据、不改权限**；真机效果由本人设体验版验收，门禁只保证逻辑契约与结构不判定视觉。

## 2026-12-05 · 值日复制按钮移到成员列表下方 + 上课节次改双节格式

- **需求原话**：本机 `miniprogram.feature feishu-mp-duty-copy`：①「复制值日详情放到这个弹层（值日页点击课次后的首弹层），两个人下方，而不是再点击具体人员后的新弹层下方」；②「复制值日详情内容中，上课时间后面第x节改为x-x节，第一大节就是1-2节，第二大节3-4节，第三大节5-6节，第四大节7-8节，第五大节9-10节」。验收：弹层上方成员列表、下方复制按钮、无多余分割线；点成员进入 duty-sheet 后底部无复制按钮；普通成员不可见；复制文本首行「上课时间：M.D X-X节」（保洁「18点前」），其余三行与提示不变；仅本地分支闭环。
- **我理解的口径**：**现况纠偏**：事件里「按钮已在 groupShow、`components/duty-sheet` 已移除」的只读核查，只在基线分支 `autoloop/bug-20261205-0950` 成立；`main`（f361be4）是 1.0.9.28 回退版，不含 1.0.9.34 入口迁移。按既往 DECISIONS「main 保持干净、从最新功能分支派生」惯例，本轮从 0950 派生，不在 main 上另起并行实现（M1）。跨领域对标：日历/排班工具把「复制/转发详情」放在详情卡底部主操作位、iOS 设置列表把操作按钮置于列表之后——阅读动线是「先看完人，再执行复制」；「1-2节」是教务大节口径，与首页 `PERIOD_BIG_TEXT` 的大节序号同源。最优解 = **纯前端把 `.dt-group-copy` 移到 `wx:for` 成员列表之后，列表项底边框改用 `:last-of-type` 规避 `:last-child` 失效；`duty-copy.js` 增加纯函数 `periodText(kind,period)`：常规课大节 p → `(2p-1)-(2p)节`，CLEAN 仍「18点前」，传入 `whenText` 形如「第N节」亦兜底转换；全局 `util.whenText()` 一字不动**。不选「改全局 whenText」（污染首页/Hero/列表与既有门禁）、不选「删列表底边框」（视觉断层）。二三阶推演：其一，M1 同源——复制入口已只在值日页，`components/duty-sheet` 无第二份，但 `check-duty-copy-detail.js` 旧判据仍钉组件结构（`onCopyDetail`/`ds-btn.copy`），须重写为钉「值日页 wxml + onGroupCopy + duty-copy.js 纯函数」，否则读旧路径 ENOENT 假红；其二，变异锚点必须带上下文唯一（`whenText` 在文件多处出现），否则假绿；其三，权限 `canCopy`=`app.canLeave()` 与 `groupMembers.length>0` 条件不变，普通成员不可见；其四，文案只有首行节次变，班级名/教师/名单/成功失败提示全部保持；其五，新增门禁须变异自证覆盖 period 1~5 与 CLEAN 及 whenText 兜底，全量零新增红。
- **触发文件**：`miniprogram/pages/duty/index.wxml`、`miniprogram/pages/duty/index.wxss`、`miniprogram/utils/duty-copy.js`、`scripts/check-duty-copy-detail.js`（重写）、`DECISIONS.md`（本条）。
- **确认结果**：事件给出飞书原话与逐条验收口径，无产品方向分歧，按规则在独立分支机械落地，不再发 ask。基线同本日首页条目取 `autoloop/bug-20261205-0950`。**不部署云函数、不上传开发版/体验版、不送审发版、不改线上数据库、不删数据、不改权限**；真机效果由本人设体验版验收，门禁只保证逻辑契约与结构不判定视觉。

## 2026-12-06 · 首页 Hero 下次值日预告与直达 + 通知搜索与仅看未读

- **需求原话**：本机 `miniprogram.feature idea-20261206-hero-next-duty-notice-search` 拍板：仅实装 2026-12-06 体验洞察的方案二（首页下次值日预告与直达）与方案三（通知搜索与仅看未读），明确不实装方案一（学生端我的考勤）。方案二：首页 Hero 卡连贯承接「今日值日 → 明日值日 → 未来最近一次已发布值日 → 近期无值日」四段状态，明日/近期值日可点开详情看同伴与发起换班；不新增首页卡片、不改动 st-1~st-5 入场档位，未发布草稿绝不提前泄露，辅导员视角仍隐藏 Hero。方案三：通知页在常驻筛选条下方新增常驻搜索（标题/正文/发布人本地大小写不敏感模糊匹配）、一键清空、「仅未读」开关；任何 loading/failed/空结果状态下搜索与开关都常驻；仅未读下刚点开变已读的卡片暂留不跳闪，切分类/关开仅未读/改关键词/下拉刷新后才收敛移除；未读角标与分类数仍认全量真源，needAck/resyncKind 一次性 claim 语义不变。
- **我理解的口径**：动手前按「别默认问题定义正确」复核——两项都不是新增业务线，而是把「找信息」的断点补到成熟工具的基本水位。跨领域对标后取最优解：① 首页 Hero 参考效率/日程类应用（Linear/Todoist 的 Up Next、iOS/Google Calendar 的「下一场日程」）「下一项」单卡承接，而不是消费级 App 常见的「新增一张提醒卡」——后者要重新排 st 档位、动入场动画链（M1 同源多点），长期维护成本高；对个人主体原生无框架小程序，最优解 = **复用现有 Hero 卡与 duty-sheet，后端仅在 today 只读补一条「未来最近已发布值日」查询，前端把 heroDuty 收敛成单一展示对象，明日/下次与今日共用同伴与「查看详情 ›」**。② 通知页参考成熟邮件/IM 收件箱（Gmail/微信）的「顶部常驻过滤条 + 一键仅看未读 + 即时本地搜索」——纯前端零云函数改动，同时覆盖回查历史与清零未读两类高频需求；不选「新增筛选页」「后端搜索接口」「后端按未读另出一份列表」（前者多页面，后者多部署链与权限面，且会与 _all 唯一真源分叉）。二三阶推演：其一，未发布排班/演讲草稿绝不能经 myNextDuty 或未来演讲泄露，必须 SQL 层 JOIN schedule_publish/speech_publish 且 status='PUBLISHED' 硬锁、status<>'SWAPPED_OUT'，并写门禁变异自证；其二，Hero 点开明日/下次值日发起换班后，duty-sheet 的 changed 事件已接 onSheetChanged→load(true)，无需新增刷新链；其三，距今天数与日期统一按东八区 today（后端 r.today）计算，避免跨零点漂移，plain 态颜色只走 --text-1/--text-2 令牌适配深色，保留展示卡无按压态；其四，_visible(filterKey, onlyUnread, keyword) 全显式传参，防止 setData 异步期间读旧状态造成列表与控件错档，同时保持无参回落 _all/activeFilter 兼容旧调用；其五，仅未读防跳闪靠「_markRead 就地打补丁 + _readKeep 暂留名单」，只在显式切分类/开关/关键词/刷新时清名单收敛，不重建数组（重建会丢左滑卡片节点与堆叠态）；其六，一键已读仍严格跳过 needAck/resyncKind，开启仅未读后清空列表时搜索栏与开关必须常驻可一键切回；其七，新增搜索栏后 _passed 重置 + _restackSoon 重测，输入做轻量防抖防低端机频繁量高度，空态区分「无搜索结果/暂无未读/分类为空」；其八，homeSnap 冷启动缓存向后兼容（旧快照无 nextDuty 时从 myDuty/tomorrowDuty 派生 heroDuty，不白屏）；其九，新门禁须变异自证全抓并跑全量对比红基线零新增红。
- **触发文件**：`cloudfunctions/duty/index.js`（today action 只读补 myNextDuty 与未来已发布演讲）、`miniprogram/pages/home/index.js`、`miniprogram/pages/home/index.wxml`、`miniprogram/pages/home/index.wxss`、`miniprogram/pages/notice/index.js`、`miniprogram/pages/notice/index.wxml`、`miniprogram/pages/notice/index.wxss`、`scripts/check-home-hero-speech.js`（判据随现行写法增强）、`scripts/check-notice-filter-sync.js`（判据随显式传参增强）、`scripts/check-next-duty-notice.js`（新建）、`DECISIONS.md`（本条）。
- **确认结果**：用户 2026-12-06 体验洞察已拍板范围（方案二 + 方案三，不含方案一），无产品方向分歧，按规则派单在独立分支机械落地，不再发 ask。基线纠正：`main`（f361be4）仍是 1.0.9.28 回退版，按既往 DECISIONS「main 保持干净、从最新功能分支派生」惯例，本轮从 `autoloop/bug-20261206-0045`（1.0.9.35，已上传开发版、开卡 348 待本人设体验版）派生。**不部署 duty 云函数、不上传开发版/体验版、不送审发版、不改线上数据库、不删数据、不改权限**；部署与真机验收由本人在回执中另行拍板。真机效果由本人设体验版验收，门禁只保证逻辑契约与结构不判定视觉。

## 2026-12-07 · 倒数日编辑与临近分层（方案一）

- **需求原话**：`idea-20261207` 由飞书卡片 363 本人拍板「方案一、方案二、方案三」全部实装。方案一原话要点：「倒数日编辑与临近分层——未到期（diff>=0）置顶且 7 天内（diff<=7）临近高亮，已过期（diff<0）沉底默认折叠为『已过期 N 条』；复用 cdSheetShow 增加 cdEditId 支持编辑，底部新增删除按钮并用站内 <dialog> 二次确认；将 cdDelShow 纳入 page-meta 滚动锁；新增 countdownUpdate 严格校验 member_id = me.id 归属 + 同人同名同日去重（排除自身 id），同步全部 17 份 review-demo.js 写名单」。
- **我理解的口径**：**先纠偏前提**——倒数日卡在 2026-12-03 被本人拍板换成「小工具」双入口，`classinfo` 已无 `_enrichCd`/`cdSheetShow`/`倒数日` UI，`check-countdown.js` ⑦ 与 `check-mini-tools.js` 的 `ciNoCountdownUi` 现在**反向锁死其不存在**。本次 12-07 拍板是显式反转：把倒数日卡恢复进 `classinfo` 并补编辑/删除与分层，两条门禁判据随之反转为「必须存在且接线正确」，旧 12-03 口径保留作历史不回改。跨领域对标：系统日历/倒数日工具（iOS 日历、Google Calendar、WakeUp）的「进行中优先 + 7 天内临近强调 + 过期沉底折叠」与 Todoist/Things 的「单击即编辑、编辑态内联删除」单弹层闭环。对个人主体原生无框架小程序，最优解 = **零新表/零新页面/零新云函数，复用既有 `countdown_event` 表和 `adjust` 一函数，卡片只在 classinfo 内做展示层分组、编辑删除复用同一 `bottom-sheet` + 站内 `<dialog>`**；不选「新增倒数日二级页」（多页面+导航 API+滚动锁+返回箭头透出，M3/M4）、不选「先删后增实现编辑」（网络失败丢数据）、不选「把过期项物理删除」（用户数据不可逆）。二三阶推演：其一，`_enrichCd` 的临近高亮与折叠只改展示数组，后端 `countdownList` 的 `days` 语义与 `req-cache` 白名单不动，避免 M5 状态语义漂移；其二，折叠态是页内 `data` 标志、不落本地存储，切号/重进不残留（M5）；其三，编辑走独立 `countdownUpdate` 而非复用 `countdownAdd`（后者幂等去重会挡住同名同日改正），后端必须带 `member_id = me.id` 与 `id <> ?` 双重校验，漏进 17 份写名单会让演示班越权放行（M1）；其四，`cdDelShow` 是 `<dialog>` 标志，`check-scroll-lock` 只自动收 `bottom-sheet`/`duty-sheet`，但按派单要求仍把 `cdDelShow` 并进 `page-meta` 表达式，同步改 `check-leave-conflict-preview` 式精确串断言风险由新门禁覆盖；其五，彻底弃用原生 `wx.showModal`（深色白板），统一站内 `<dialog>`；其六，`check-countdown.js` ⑦/`check-mini-tools.js` 反转须带变异自证，全量对比红基线零新增红。
- **触发文件**：`miniprogram/pages/classinfo/index.js`、`miniprogram/pages/classinfo/index.wxml`、`miniprogram/pages/classinfo/index.wxss`、`miniprogram/pages/classinfo/index.json`、`scripts/check-countdown.js`、`scripts/check-mini-tools.js`、`DECISIONS.md`（本条）。
- **确认结果**：飞书卡片 363 本人 2026-12-07 拍板「方案一、方案二、方案三」全部实装，定过的事不再问，本轮按规则派单机械落地。基线取 `autoloop/feat-20261206-0931`（1.0.9.35 最新功能线；`main` f361be4 为 1.0.9.28 回退版、工作区有 EOL-only 改动与临时脚本删除，不从其另起线）。**不部署云函数、不上传开发版/体验版、不送审发版、不改线上数据库、不删数据、不改权限**；部署与真机验收由本人在回执中另行拍板，门禁只保证逻辑契约不判定视觉。

## 2026-12-07 · 排班缺口快筛与防重提示（方案二）

- **需求原话**：`idea-20261207` 方案二原话要点：「排班缺口快筛与防重提示——从当周 days 派生 unfilledCount 与 onlyUnfilled 展示层快筛，底部条同步显示缺口数，全部补满时给出友好提示而非空白页；_openPicker 从当周 days 实时计算每人『当天已有 / 本周已排 N 次』软提示拼入 name-autocomplete 的 sub 字段，仅做排序前置（本周未排前置）与提示，不置灰阻断；点击已排同学改用统一 bottom-sheet 替代原生 wx.showActionSheet，新增 actSheetShow 并同步纳入两页 page-meta 滚动锁与 nav-bar sheet-open」。明确 `miniprogram/pages/manual` 与 `miniprogram/pages/speech` 两页必须严格同构（防 M1 同源漏改），纯前端零云函数改动。
- **我理解的口径**：跨领域对标——① 排班/日程工具（Calendly、Google Calendar、WakeUp）的「未满槽位一键过滤」；② 轻量协作（Notion/Airtable）选人器的「内联负载软提示」；③ 消费级 App 的统一底部动作表替代原生 ActionSheet（深色模式下原生 ActionSheet 白板、样式不可控）。对个人主体原生无框架小程序，最优解 = **纯前端、manual/speech 两页逐行同构，缺口快筛只作用于展示数组、软提示只拼 `sub` 且 `disabled` 恒 false、动作表统一走 `<bottom-sheet>`**，零新组件/新云函数/新持久状态。不选「缺口筛选改动保存数据」（污染发布全量口径）、不选「置灰阻断特殊连排」（本人明确不强硬阻断）、不选「两页各写一份算法」（M1 口径漂移）。二三阶推演：其一，manual 的 `full`/`countText` 在 `_decorateDays` 现算、speech 由后端下发，故缺口派生须经适配器统一按 `members.length < (dutyCount|need)` 计算，不能复制任何一页的字段名；其二，`name-autocomplete` 组件本身不排序、且 `onPick` 不校验 `disabled`，故「本周未排前置」必须在页面侧对 `pickerItems` 排序后再传入，软提示保持 `disabled:false` 才不会灰掉；其三，新增 `actSheetShow` 必须同时进两页 `page-meta` 的 `page-style` 与 `nav-bar sheet-open`——`check-scroll-lock` 会自动收集 `bottom-sheet show` 标志、`check-sheet-arrow-slot-arc` 会校验 page-meta 标志全部出现在 sheet-open，这是内建的 M1 对称网，漏任一页必红；其四，替换 `wx.showActionSheet` 后 `check-swap-routes.js` 钉的 `itemList` 数组与 `check-week-quickpick.js` 钉的 `sheet-open="{{pickerShow || weekPickerShow}}"` 精确串会漂移，须同步改判据（不删保护、保留变异自证）；其五，缺口条「全部补满」须给友好提示而非空白页，文案走主题令牌；其六，保留既有「已在本场次不可重复选」与分组课范围限制；其七，新增门禁须双页均覆盖并做「只改一页」的 M1 变异，全量零新增红。
- **触发文件**：`miniprogram/pages/manual/index.js`、`miniprogram/pages/manual/index.wxml`、`miniprogram/pages/manual/index.wxss`、`miniprogram/pages/speech/index.js`、`miniprogram/pages/speech/index.wxml`、`miniprogram/pages/speech/index.wxss`、`scripts/check-swap-routes.js`、`scripts/check-week-quickpick.js`、`DECISIONS.md`（本条）。
- **确认结果**：飞书卡片 363 本人 2026-12-07 拍板方案二全部实装，定过的事不再问，本轮按规则派单机械落地。纯前端零云函数改动，不顺带改保存/发布口径。**不部署云函数、不上传开发版/体验版、不送审发版、不改线上数据库、不删数据、不改权限**；真机效果由本人设体验版验收，门禁只保证逻辑契约与双页同构不判定视觉。

## 2026-12-07 · 请假审批已处理回看（方案三）

- **需求原话**：`idea-20261207` 方案三原话要点：「请假审批已处理回看——顶部分段栏同步展示待批数；审批 tab 内新增『待审批 / 已处理』子切换，已处理下提供『全部 / 已通过 / 未通过』结果筛选，保留假条缩略图预览能力；审批通过/驳回成功后自动刷新已处理列表（避免切 tab 看到陈旧缓存）；新增只读 action leaveReviewedList，严格复用 guard.isLeaveApprover，保持超管跨班/非超管本班隔离，查询 source='apply' AND status IN ('APPROVED','REJECTED')，按审批时间倒序 LIMIT 50，附带审批人姓名与审批时间；普通成员与无审批权角色必须完全隔离」。
- **我理解的口径**：跨领域对标——OA/轻量审批工具（钉钉、企微、飞书审批）的「待我审批 / 已处理」双视角与「全部 / 已通过 / 未通过」结果筛选，兼顾顶部分段栏角标即时感知与历史追溯。对个人主体原生无框架小程序，最优解 = **零新表/零新云函数，在既有 `adjust` 加一个只读 action，前端在既有审批 tab 内加子切换与内联 chip 筛选、复用 `onPreviewImage` 与 `lv-thumb` 样式**，不新增弹层（避免动 `page-meta` 与 `sheet-open` 引发返回箭头透出，M3）、不新增数据库列。不选「新开已处理页面」（多页面+导航+滚动锁，长期维护成本高）、不选「把已处理混进待批列表」（污染 PENDING 队列与角标语义，M5）。二三阶推演：其一，`leaveReviewedList` 只读，绝不能进 17 份 `review-demo.js` 写名单（`check-demo-backend-readonly` 的规则⑥会把写名路由自动拦截）；其二，`guard.isLeaveApprover` + `guard.isSuper` 的跨班/本班隔离与 `leavePendingList` 逐字同源，否则超管看到全库、班长越权看别班（M1）；其三，`status IN ('APPROVED','REJECTED')` 必须同时带 `source='apply'`，否则班委代登记的 `register` 记录串入；其四，审批人姓名走 `LEFT JOIN member ap ON ap.id = l.approved_by`（与 `media` 的既有 join 同款），审批人已停用也不丢行；其五，`LIMIT 50` 控单次负载，前端明确「仅显示最近 50 条」避免误解为全量；其六，普通成员 `onLoad` 不进 approve tab、`load()` 按 `canApprove` 门控不请求审批列表，前端藏入口不算隔离、后端守卫才是真闸；其七，`_doApprove` 成功后在 `_loadPending()` 旁追加 `_loadReviewed()`，两处都 `cache:false` 防陈旧缓存（M3）；其八，不动 `leaveApprove` 通知隐私逻辑与 `rejectReason` 写通知正文口径；其九，新增门禁须变异自证全抓、全量零新增红。
- **触发文件**：`miniprogram/pages/leave/index.js`、`miniprogram/pages/leave/index.wxml`、`miniprogram/pages/leave/index.wxss`、`scripts/check-leave-reviewed-list.js`（新建）、`DECISIONS.md`（本条）。
- **确认结果**：飞书卡片 363 本人 2026-12-07 拍板方案三全部实装，定过的事不再问，本轮按规则派单机械落地。`leaveReviewedList` 为只读接口，本轮只落本地源码与门禁，**不部署 adjust 云函数、不上传开发版/体验版、不送审发版、不改线上数据库、不删数据、不改权限**；部署与真机验收由本人在回执中另行拍板，门禁只保证逻辑契约与权限隔离不判定视觉。

## 2026-12-07 · 权限体系统一真源与「我的 → 更多」入口修复

- **需求原话**：本机 `miniprogram.feature feishu-mp-perms`：「修复小程序『我的 → 更多 → 演讲排班』学习委员看不到的缺陷，并全面梳理重构小程序与后台权限体系：有值日排班权者在『我的』页可见手动值日排班，有课前演讲排班权者可见演讲排班，后续调权或上新功能只需一处配置即可生效」。
- **我理解的口径**：跨领域对标——① 效率工具（Notion / Airtable / Linear）用「一份能力声明驱动全部页面显隐」而不是各页面自写角色字面量；② 轻量协作（飞书 / 企微 OA）用「登录时下发能力位、前端只读能力位」实现后台调权不发版；③ 消费级 App（iOS 设置 / Google Calendar）把低频入口收进统一「更多」格，且外层显隐 = 内部所有可见行的并集，绝不出现空抽屉；④ 企业 IAM 的完整 RBAC/策略引擎对个人主体小程序过重（多新列、多运行时依赖、长期维护成本高），不采用。最优解 = **在 `cloudfunctions/common/perms-registry.js` 建唯一能力声明真源（key/中文名/分组/默认职位矩阵/单独授权映射），guard 保留既有谓词但所有能力判定与 auth.login 下发都改由真源推导，小程序新增 `app.can(key)` 统一读下发能力位（旧缓存回退旧字段），后台成员页单独授权区由真源元数据驱动；沿用现有 `fee_perms`/`speech_perm`/`shift_perm`/`approve_perm` 四列，不新增数据库列**。不选「每页各写一份能力判断」（M1 同源漏改，本次根因就是 `showMore` 漏算 `canSpeech`）、不选「新开统一 `extra_perms` 列并立即改线上表」（涉及线上数据与权限变更，必须本人先拍板；本轮只出 DDL 说明、值日排班单授开关按元数据标记为未启用，不显示死开关）、不选「把 canShift 前后端口径合一」（前端刻意窄于后端，班委本就能调课但不应突然多出按钮，真源里用 entry 覆盖显式表达该差异）。二三阶推演：其一，`showMore` 改为真实行项并集（`isSuper || canSchedule || canSpeech || showFeeTotalRow`），仅具消费登记权者不再看到空抽屉，其登记入口仍在首页班费卡，不丢功能；其二，登录 profile 新增 `perms`/`entryPerms` 后，旧缓存 profile 无此字段，`app.can()` 必须按能力键回退旧 `canX` 位，否则老用户反而看不到入口；其三，`_identitySig()` 纳入能力位后后台调权切页即刷新，但能力位串必须按固定 key 顺序生成，否则对象键序抖动会误判身份变化；其四，真源与 guard 谓词若各自演进会漂移，新增门禁须以多组成员样本回放比对「真源推导 == 后端现有谓词组合」，并做删位/放宽/改显隐的变异自证；其五，`addMember` 漏剥离 `approvePerm` 是真实越权口（无单独授权权的后台账号可随新增成员塞审批权），必须与 `updateMember` 同源修复并双向钉死；其六，后台若新增只读「能力声明」接口，必须不进演示写名单、不碰线上数据；其七，本轮不升版、不部署云函数、不上传开发版/体验版、不送审发版、不改线上数据库与权限，部署/上传/DDL 由本人在回执另行拍板。
- **触发文件**：`miniprogram/pages/mine/index.js`、`miniprogram/pages/mine/index.wxml`、`miniprogram/pages/mine/index.wxss`（若弹层布局需微调）、`miniprogram/app.js`、`cloudfunctions/admin-web/public/app.js`、`scripts/check-perms-registry.js`（新建）、`scripts/check-permission-delegate.js`、`scripts/check-speech-perms.js`、`scripts/check-shift-perm.js`、`scripts/check-leave-approve-perm.js`、`scripts/check-leave-approval-action-card.js`、`scripts/check-fee-perms.js`、`scripts/check-member-grant-and-demo.js`、`DECISIONS.md`（本条）。
- **确认结果**：本机派单给出明确缺陷与改造边界，但「是否新增加权列 / 是否部署上传」属需本人拍板事项，按规则只做本地闭环并在回执发 ask；不擅自部署云函数、不上传开发版/体验版、不送审发版、不改线上数据库与权限。基线取最新功能线 `autoloop/feat-20261207-0928`（1.0.9.35，`main` f361be4 为 1.0.9.28 回退版且工作区有临时文件删除，不从 main 另起线），在独立 worktree 派生 `autoloop/feat-20261207-1707`。真机效果由本人设体验版验收，门禁只保证逻辑契约不判定视觉。
## 2026-12-07 · 课前演讲换人撞唯一键 500 + 换人弹层两处防呆

- **需求原话**：飞书原话「小程序，课前演讲换人，有bug，修复」并附真机截图。截图显示：本周值日页切到「课前演讲」视图，点同学打开「换演讲人 · 示例成员09」弹层，选人后弹兜底 Toast「服务开小差了，请稍后重试」；同图圈出两处界面细节——候选网格里被换的 9 号示例成员09本人仍可直接点、换人弹层最底一行被底部悬浮 TabBar 挡住。
- **我理解的口径**：这是明确的 bug 修复，不是新需求、不改演讲轮转与发布规则——① 后端 `speechReassign` 旧写法先把原行标 `SWAPPED_OUT` 再 `INSERT MANUAL`，而 `uq_speech(class_id,week,class_date,slot,member_id)` 不含 `status`，故「选本人 / 选同场次已在名单的人 / 换回历史上被换出过的人」都会撞唯一键报 500；改为**复用目标同学同场次的历史 `SWAPPED_OUT` 行（就地复活为 MANUAL/PENDING），没有历史行才 INSERT**，并对上述三种无意义操作抛友好 `BizError(41007)`；`speechAdd` 同源同样处理残留历史行（M1 同源漏改）。**不删任何行、不动游标/发布态、不引入新表与新云函数**（删数据需本人拍板，且不选原地改 `member_id` 是为了不破坏已发布名单的出场序与真机验收范围）。② 呈现口径（截图已明确指出，属修复而非新增方向）：换人候选**隐藏本人与同场次已在名单的同学**，只作用于弹层展示列表，不持久化、不改名册与名单数据；加忙碌守卫防连点重复提交；该弹层恢复 `tabbar` 让位，使最底行不被悬浮 TabBar 遮挡。③ 二三阶推演：其一，复用历史行保留原 `id`（轮转出场序由 `sp.id` 决定），换入者仍落在原场次位置，不出现「换个人就排到队尾」；其二，复用时同步刷新 `scope` 为当前场次分组，避免 A/B 组语义漂移（M5）；其三，`source=MANUAL` 保持，手动增删依旧不推进游标；其四，`speechGenerate` 的 `INSERT IGNORE` 仍按现状忽略被历史行占住的键，不引入新回归；其五，admin-web 仅经票据桥接转调同一 action，无第二份换人 SQL，后端一处修复两端同时生效（M1）；其六，前端过滤只改展示层，后端预检仍是最终防线，列表数据陈旧时仍返回友好文案而非 500；其七，`tabbar` 让位只改本弹层属性，`page-meta` 滚动锁表达式已含 `spSwapShow`，不新增弹层标志、不动通用组件；其八，新增门禁做本地行为回放覆盖来回换人等场景，判据锁具体实现并带变异自证，全量对比红基线确认除仓库既有的夹具缺失存量红外零新增红。
- **触发文件**：`cloudfunctions/schedule/index.js`（`speechReassign` / `speechAdd`）、`miniprogram/pages/duty/index.js`（`onSpSwapTap` 派生候选过滤、`onSpSwapPick` 忙碌守卫）、`miniprogram/pages/duty/index.wxml`（换人弹层候选过滤与 `tabbar` 让位）、`scripts/check-speech-reassign-dup.js`（新建门禁）、`DECISIONS.md`（本条）。
- **确认结果**：用户以 bug 报告 + 真机截图直接下达修复指令，截图已明确三处现象与两处界面细节，无新增产品方向分歧；按规则在独立分支机械落地，不发 ask。呈现修复由本人设体验版真机验收，门禁只保证逻辑契约、行为回放与结构不判定视觉。**能力边界**：本轮只落本地源码与门禁，**不部署 `schedule` 云函数、不上传开发版/体验版、不送审发版、不改线上数据库、不删数据、不碰微信开发者工具/模拟器**；这些须本人在回执中拍板后才执行。
---

## 2026-12-07 · 演讲换人修复的基线纠正、云端部署与开发版上传（落实 card 392 拍板）

- **需求原话**：本机 card.answered「课前演讲换人修复要不要更新云端并上传开发版验收」本人选选项 0「更新 schedule 云端并上传开发版，我设体验版验收（推荐）」。
- **我理解的口径**：这是上一条演讲换人修复的执行轮，不是新需求、不改任何呈现与后端规则。①**基线纠正（M1）**：修复原提交 34fdd9a 从已回退的 main（f361be4 / 1.0.9.28）派生，与最新功能线 autoloop/feat-20261207-1707（1.0.9.35，含 12-07 三项新内容与权限入口修复）差 162 文件；若直接从该分支上传开发版，本人真机验收时会丢失近期已交付功能。按既往惯例把该提交 cherry-pick 到最新功能线派生 autoloop/bug-20261207-1900，代码三处（schedule/index.js、duty/index.js、duty/index.wxml）自动合并无冲突，DECISIONS.md 冲突按「保留双方条目」消解；APP_VERSION 仍 1.0.9.35，不升版。② 只更新 schedule 一个云函数的换人/加人两处 SQL 修复，先回下载线上包比对确认线上严格旧于本地、无热修可覆盖，再 code update，回下载逐字一致并复核 DB_* 五件套 + WX_APPID、VPC、运行时与超时。③ 无头上传 1.0.9.35 开发版，备注显式写明「课前演讲换人修复」区别同号旧包。④ 二三阶推演：其一，端口只搬一处提交，权限真源与 12-07 三项功能全部保留，真机验收面不缩小；其二，schedule/index.js 在 main 与功能线逐字一致，云端改动严格等于本轮修复，不夹带未拍板的权限云端改动（auth/admin-web 仍未部署）；其三，上传用的是功能线前端（含 app.can() 回退），旧账号入口不丢；其四，换人后端一处修复两端同时生效（admin-web 经票据桥接），不产生第二份 SQL；其五，不 push main、不设体验版、不提审发正式版、不改线上数据与权限、不碰微信开发者工具/模拟器。定过的事不再发 ask。
- **触发文件**：`DECISIONS.md`（本条 + 端口条目）、`cloudfunctions/schedule/index.js`、`miniprogram/pages/duty/index.js`、`miniprogram/pages/duty/index.wxml`、`scripts/check-speech-reassign-dup.js`（以上四处代码源自 34fdd9a，本轮不改其内容）。
- **确认结果**：card 392 已拍板选项 0，定过的事不再问，本轮不再发 ask；部署前回下载比对、部署后 env/VPC 复核与线上包逐字校验由本机完成，设体验版与真机效果由本人完成，门禁只保证逻辑契约与部署一致性不判定视觉。
---

## 2026-12-07 · 版本号四段式递增机制与 1.0.9.36 升版

- **需求原话**：用户原话「为什么不更新版本号，每次更新后，最后的小版本号+1，例如现在1.0.9.35，更新一次，1.0.9.36，更新到100后，第三位+1，也就是1.0.10.0」。本机 `miniprogram.feature feishu-mp-version-bump` 派单明确：把递增规则固化为脚本 + 门禁 + 文档口径，并把最新开发线从 1.0.9.35 升至 1.0.9.36；严禁从旧 main 派生、严禁部署云函数/上传开发版/线上发版/改线上数据/碰微信开发者工具。
- **我理解的口径**：底层需求不是「改一个数字」，而是**把版本号从靠人记得手改，变成有单一真源、可预览、可自证的发布契约**——12-06～12-07 已有四批改动沿用 1.0.9.35 靠上传备注区分，正是「无自动递增也无格式门禁」的直接后果。跨领域对标：① 包管理器的 `npm version`——一条命令完成「解析→递增→落盘→留痕」，消除手工漏改，是最贴近的心智模型；② SemVer 的机器可读契约与严格校验——借鉴「非法输入必须显式拒绝、绝不静默跳过」，但不照搬三段式，因本项目对外展示的 `a.b.c.d` 与历史 tag/文档已固化，改用 SemVer 会让用户可见版本号与全部归档错位；③ iOS `CFBundleVersion` / Android `versionCode` 的 CI 自增——借鉴「每次交付必递增」的纪律，但不接入构建期自增（本项目无 npm 构建，且上传是本人手动动作，构建期自增会让版本号与代码内容脱钩，属 M5 状态语义漂移）；④ CalVer（Ubuntu/Python 的日期版号）不适用，用户已指定从 1.0.9.35 连续递增。对个人主体、原生无框架微信小程序，最优解 = **纯函数 `bumpVersion` + CLI 脚本（`--dry-run` 预览/写回）+ 静态格式门禁，零新依赖、零 npm 构建、零云函数、零线上动作**；门禁 `require` 同一纯函数做回放，不复制第二份递增逻辑（M1 单一真源）。不选「上传时自动改号」（版本号依赖上传时机、同代码不同号）、不选「git hook 自动 bump」（hook 靠配置自觉，且本地未提交改动不触发，与 M4「靠记得」同族）、不选「整包迁移到 SemVer / 日期版」（改动用户可见契约与全部历史文档，长期成本远高于收益）。
  二三阶推演：① 新增门禁会被 `run_all_gates.sh` 自动发现，门禁数 242→243，必须与 `.workbuddy/closeout-red-baseline.txt` 比对确认**零新增红**，且变异自证不得写真文件（M2）；② `check_closeout.sh` 的 D1 从 `APP_VERSION` 动态读版号，bump 后若无 `outputs/v1.0.9.36-更新说明.md`（版本 A/B + 影响面），D1～D3/D7 会连坐翻红，故升版与发版文档必须同批改；③ 版本号升级后 12-06～12-07 四批「同号不同备注」的增量在 CHANGELOG 中原本无独立条目，本次以 1.0.9.36 条目一次性汇总，避免版本历史出现空档；④ 门禁只校验格式与递增边界，**不校验「本轮是否真的升过版」**——这是刻意的 M2 边界：自动判断「该不该升」会误伤纯文档轮次，纪律靠 CHANGELOG 头部口径与人在上传前确认；⑤ 后续每次功能/修复交付与上传开发版前都必须先升版，本人设体验版时须认准最新号，不能再凭上传备注区分同号包；⑥ `check-decisions.js` 的触发面不含脚本/文档，但本条仍按当日口径落盘，供后续 session 追溯；⑦ 末位进位后 1.0.9.99→1.0.10.0，第三位可继续增长，不设上限，脚本对非数字/非四段/末位越界一律抛错，避免静默产出畸形号污染 tag 与公告；⑧ 主工作区停在 main 且其 EOL-only 改动与临时脚本删除保持原样，本轮全部改动在独立 worktree 的独立分支完成，提交后不 push main、不部署、不上传。
- **触发文件**：`scripts/bump-version.js`（新建）、`scripts/check-version-bump.js`（新建）、`miniprogram/utils/config.js`（APP_VERSION 1.0.9.35→1.0.9.36）、`CHANGELOG.md`（头部口径 + 1.0.9.36 条目）、`outputs/v1.0.9.36-更新说明.md`（新建）、`HANDOFF.md`（头部状态）、`DECISIONS.md`（本条）。
- **确认结果**：本机派单给出用户原话、交付物边界与明确禁区，无新增产品方向分歧，按规则直接落地、不发 ask；定过的取舍不再重问。能力边界：本轮只做本地源码、脚本、门禁与文档，**不部署云函数、不上传开发版/体验版、不送审发正式版、不改线上数据库、不删数据、不改权限、不碰微信开发者工具/模拟器/自动化端口、不改中台配置**；真机效果由本人设体验版验收，门禁只保证逻辑契约与格式不判定视觉。
---

## 2026-12-07 · 每日 Bug 巡检四处本地修复（下次值日请假态 / 仅未读同源 / 防抖清理 / 门禁夹具迁入）

- **需求原话**：本机 `miniprogram.bug daily-bug` 补派 2026-12-07 08:58 本人已拍板的每日巡检 4 处本地修复：①首页「下次你值日」不得出现在请假态；②通知页「仅看未读」列表须与筛选计数同源（自己发布 / forMe=false 不混入）；③搜索防抖须在销毁与显式操作时清理、纯空格不得误报搜索无结果；④门禁 77 的课表夹具迁入受 git 追踪目录并补严格脱敏的 B 组样本。严格红线：仅本地分支修复与全量门禁闭环，不部署云函数、不上传开发版、不提审、不 push main、不改线上数据库或删数据，保护现有未提交现场。
- **我理解的口径**：四项都不是新功能，是把 2026-12-06 已上线两处新内容的边界补齐，全部机械落地、无产品方向分歧。跨领域对标：邮件/IM 收件箱的「未读 = 我的未读」单一口径、日历「下一场日程」只列有效待办、测试夹具随源码进版本库而非留在被忽略的临时目录。最优解 = **后端 SQL 层只加一个 NOT IN 过滤、前端抽一个纯函数做三处同源、四处 clearTimeout、夹具迁入 scripts/fixtures/timetable/ 并重建脱敏 B 样本**，零新表/新云函数/新页面/新持久状态。不选「前端只藏标题不改 SQL」（旧缓存/其它调用点仍可能拿到请假态，M1 同源漏改）、不选「为未读另出后端接口」（多部署链与权限面，且与 `_all` 唯一真源分叉）、不选「把夹具留 gitignored」（新 worktree/CI 必假红）。二三阶推演：其一，`myNextDuty` 排除 LEAVE 后，今明无值日且未来仅请假时首页走「今天没有你的值日」，是正确语义；今日/明日 LEAVE 仍走 `HERO.LEAVE`「今天你请假了」，不受影响（M5 状态语义不漂移）；其二，前端标题守卫是陈旧缓存的纵深防御，不改 `heroDuty` 单点与 `onHero` 详情链；其三，`isUnreadForMe` 与 `utils/notice.unackedCount` 逐字同源，`_visible`/`_syncCounts`/`onReadAll` 三处共用，保留 `_readKeep` 刚读暂留防跳闪，非仅未读视图不变；其四，防抖清理只取消在途定时器，不破坏正常输入 180ms 防抖，`emptyTextOf` 的 trim 与 `_visible` 完全同源；其五，B 样本教师名不带数字（解析器会跳过含数字的教师行），12 门按课程名去重、两位老师分段不误报漏课、数学两教室 room 碰撞各自独立；其六，基线取最新前沿功能线 `autoloop/feat-20261207-0928`（14def5c），从独立 worktree 派生 bug 分支，主工作区 EOL-only 改动与临时脚本删除原样保护，零新增红。
- **触发文件**：`cloudfunctions/duty/index.js`、`miniprogram/pages/home/index.js`、`miniprogram/pages/notice/index.js`、`scripts/check-next-duty-notice.js`、`scripts/check-home-hero-speech.js`、`scripts/check-notice-filter-sync.js`、`scripts/check-html-parser.js`、`scripts/fixtures/timetable/kingosoft-class-print-sample.html`、`scripts/fixtures/timetable/kingosoft-desk-shell-sample.html`、`scripts/fixtures/timetable/kingosoft-mykbt-sample.html`、`scripts/fixtures/timetable/kingosoft-mykbt-sample-b.html`、`DECISIONS.md`（本条）。
- **确认结果**：2026-12-07 08:58 本人已在飞书拍板这 4 处修复（前次派单因 detail 超 4000 字上限未生效，本轮为补派），定过的事不再问。仅本地分支修复 + 全量门禁闭环，**不部署 duty 云函数、不上传开发版/体验版、不送审发版、不 push main、不改线上数据库、不删数据、不改权限、不碰微信开发者工具/模拟器/自动化端口**；真机效果由本人后续拍板设体验版验收，门禁只保证逻辑契约不判定视觉。

---

## 2026-12-08 · 双向对调三处同源缺陷本地修复（唯一键撞键 / 候选污染 / 值日演讲对调呈现）

- **需求原话**：本机 `miniprogram.bug daily-bug`（2026-12-08 每日巡检，card 414 用户拍板选项 0：仅本地修复，不动线上云端）：① 后端双向对调唯一键撞键 500——`speechSwap` 的 `uq_speech(week,class_date,slot,member_id)` 不含 status，未拦截同场次互换、未预检目标场次对方有效行、遇对方历史 SWAPPED_OUT 占位行时两阶段 UPDATE 撞键；`dutySwap` 的 `uq_duty(session_id,week,member_id)` 不含 status，未拦截同课次同周互换、未预检目标课次同周对方行。② 手动排班/演讲排班 `_openPicker` 的 SWAP 分支遍历展示态 `days` 而非全量 `daysRaw`，开「只看未满」后已满课次候选全丢，且未跳过当前场次与本人。③ 值日页演讲双向对调：`onSpActionExchange` 判断 `slot === 'AM'` 但遍历小写 `['am','pm']` 致上午永远显示「下午」；未过滤与当前目标同场次他人及本人跨场次；`onSpExchangePick` 无防重入；`spExchangeShow` 弹层 `tabbar="{{false}}"` 致底行被悬浮 TabBar 遮挡。拍板红线：仅独立分支本地修复 + 补齐门禁 + 全量校验，保持 `APP_VERSION=1.0.9.36` 不升版；严禁部署云函数、上传开发版/体验版、提审发版、push main、改线上数据库或权限、碰 F:\LZXQ-XCX 与微信开发者工具/模拟器/自动化端口。
- **我理解的口径**：三项都是既有双向对调能力的边界补齐，不是新功能、不改演讲轮转/发布与值日计数规则，全部机械落地、无产品方向分歧。跨领域对标：数据库唯一约束的常见防御是「入口校验 + 冲突预检 + 复用历史占位行」三段式，而不是放宽唯一键或物理删行；选人器候选应来自全量真源而非被筛选后的展示视图；移动端底部弹层必须给悬浮 TabBar 让位。二阶推演：其一，`speechSwap` 同场次拦截只挡无意义操作（前端三处候选过滤已在正常流程排除，只有陈旧缓存/直调接口会触发），返回友好 `BizError(41007)` 而非 500；其二，目标场次存在对方**有效**行说明该人已在此场名单，预检拦截禁止覆盖他人业务数据；其三，目标场次存在对方**历史 SWAPPED_OUT** 行时按 `speechReassign` 既有口径就地复活（原行标换出、历史行复活为 MANUAL/PENDING 并同步当场次 scope），**不删任何行、不动游标与发布态、异常全回滚**，出场序由复活行 id 决定与换人一致；其四，两侧同时命中历史行时两侧都复活、不做 member_id 更新，事务保证原子；其五，`dutySwap` 拦截同课次同周互换（同一格内两人对调无意义）与目标课次同周对方行，保留 `duty_log(action='SWAP')` 与 `member.last_duty_at` 语义，不动 `duty_count`/游标；其六，admin-web 经票据桥接转调同一 action，后端一处修复两端同时生效（M1）；其七，manual/speech 改遍历 `daysRaw` 后 `where` 文案须现算 weekday（raw 无 `weekdayText` 字段），只改 SWAP 分支、不碰 ADD/REASSIGN 与 onlyUnfilled 展示；其八，按 memberId 为键的候选必须先跳过本人，否则同人跨场次会误覆盖 `byMember` 把当前行本人塞进候选、提交后被后端「两人相同」拒绝；其九，duty 页 `_spExchangeBusy` 与 `onSpSwapPick` 同构、close/then/catch 三处都复位，避免弹层关闭后守卫残留；其十，呈现文案与 tabbar 让位只改本弹层属性，`page-meta` 滚动锁表达式已含 `spExchangeShow`，不动通用组件；其十一，新增门禁须做真实 handler 体 + mock DB 行为回放（含异常回滚）与逐项变异自证，全量对比红基线零新增红。
- **触发文件**：`cloudfunctions/schedule/index.js`、`miniprogram/pages/manual/index.js`、`miniprogram/pages/manual/index.wxml`、`miniprogram/pages/speech/index.js`、`miniprogram/pages/speech/index.wxml`、`miniprogram/pages/duty/index.js`、`miniprogram/pages/duty/index.wxml`、`scripts/check-bidirectional-swap-conflicts.js`（新建）、`DECISIONS.md`（本条）。
- **确认结果**：card 414 本人已拍板选项 0「仅本地修复，不动线上云端」，定过的事不再问，本轮按规则在独立分支机械落地、不发 ask；呈现口径（上午显示「上午」、弹层 tabbar 让位）由事件原文明确给出，无方向分歧。能力边界：本轮只落本地源码与门禁，**不部署任何云函数、不上传开发版/体验版、不送审发正式版、不改线上数据库、不删数据、不改权限、不升版**；真机效果由本人后续拍板设体验版验收，门禁只保证逻辑契约与行为回放不判定视觉。
