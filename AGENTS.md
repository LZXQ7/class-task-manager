# AGENTS.md · 本仓库唯一热入口（≤80 行）
> 状态真源 `HANDOFF.md`【主线状态】；复发规则 `RULES-RECURRENCE.md`（M1~M6 六节齐全，严禁删节）；逐条口径 `DECISIONS.md`（需求原话/我理解的口径/触发文件/确认结果）；过程细节 `.workbuddy/memory/DETAILS.md`、`.workbuddy/memory/MEMORY-DETAIL.md`。换会话先读本文件，再按 `HANDOFF.md`【主线状态】续做（`PROGRESS.md` 已归档至 `docs/archive/`）。
> 冷备份 `.workbuddy/archive-ai-templates-20261213/`（旧编辑器模板、旧 CODEBUDDY.md 等 648 文件 + 4 空目录，含 MANIFEST；git 忽略，禁当真源）。本文件取代旧 CODEBUDDY.md 的导航职能。

## 场景路由（仅本小程序+CloudBase；多余模板不铺）
| 场景 | 先读 | 再读 | 禁止先读 |
|---|---|---|---|
| 小程序 + CloudBase | miniprogram-development | auth-wechat + no-sql-wx-mp-sdk | auth-web / web-development |
| 云函数 | cloud-functions | 领域技能 | cloudrun-development |
| 数据库 / 排障 / 运维 | ops-inspector | cloud-functions（后端资源先于前端） | ui-design / spec-workflow |
| UI 生成 | ui-design | 平台技能 | 后端技能 |
| 规格 / 架构 | spec-workflow | 平台指南 | 直接写码 |

## 开工与工程纪律
- 已有实现优先：先找 owner（backend/auth/service/路由守卫/提交处理），就地补 TODO；非改版需求不做 ui-design、不铺平行 demo。
- 环境先行：`queryEnv({action:"info"})`（无 MCP 用 `tcb env list/use`），全程用 canonical envId；别名先 `queryEnv(action=list, alias=..., aliasExact=true)` 解析，不直接塞进 SDK/URL/配置。
- 登录：先 auth-tool 配 provider，再平台 auth；Web 登录证据 = `auth.getSession()` 的 `data.session`，禁用 getLoginState/getUser；管理登录 ≠ 应用登录；平台 auth 不混用（Web SDK / 小程序 OPENID / Node 验票各归各）。
- 后端资源先于前端；优先 MCP，缺失则用 tcb CLI 并下次配 MCP；禁建根 `package.json`，禁 `any`/`ts-ignore` 绕过类型；禁空 catch、禁删失败测试换绿；自证静态 + 运行时，跑不了的层明说。
- 云函数 `common/` 是唯一真源且源码树 0 副本（Stage 4C）：部署前 `node scripts/sync-common.js --for <fn>` 物化、部署后 `--clean` 清理、`--check` 校验零残留，`core` 由 `build-core.js` 装配；部署只 `tcb fn code update`，严禁 `tcb deploy --only functions`（清空 DB_* 凭据）。
- 13 条代码铁律真源 `scripts/lint-config/` + `scripts/check-code-iron-rules.js`（内存变异自证）：组件属性（含分包组件）禁 `id/class/style/slot`；数组默认禁 `()=>[]`；禁空 catch；禁对象重复键；WXSS 禁 `@media prefers-color-scheme`；`var(--*)` 须有真源定义；禁恢复小程序更新日志入口；脚本禁 `tcb deploy --only functions`/`git add -A`；`currentWeek` 下划线入参契约；本文件 ≤80 行且无模板回流；WXML 禁非法 HTML 标签与模板方法调用；HANDOFF 体积/主线版本对齐 config.js，DECISIONS 说明头置顶。
- 呈现类改动（wxml/wxss、admin-web public、含导航 API 的页面 js）动手前必须在 `DECISIONS.md` 记当日四要素；部署云函数/上传体验版/线上发版/改线上库/删数据/改权限一律先问本人。

## 版本、门禁与收尾
- 版本号唯一真源 `miniprogram/utils/config.js` 的 `APP_VERSION`，四段式，按 `scripts/bump-version.js` 末位 +1（99 进位），先查 `git tag -l 'v*'` 与 `git ls-remote --tags origin 'refs/tags/v*'` 避号；升版补 `CHANGELOG.md`、`outputs/v<版本>-更新说明.md`（版本 A/B 齐全）、`HANDOFF.md` 头部。
- 本地闭环：`node --check` → `node scripts/normalize-eol.js` → `wcsc` / `check-src-bytes` / `check-release-docs` → `bash scripts/run_all_gates.sh`，对照 `.workbuddy/closeout-red-baseline.txt` 零新增红；全量门禁 runner 自动发现 `scripts/check-*.js`，禁 `.skip/.only`、放宽断言、`|| true`。
- 独立分支精准 `git add` 白名单后提交，切回 main 保持干净；严禁 push main、部署、上传/发版、改线上数据与权限。禁碰 `F:\LZXQ-XCX`、微信开发者工具/模拟器/自动化端口。

## 更新日志交付（本人 2026-12-04 纠偏固化）
小程序端**不设**更新日志页面/入口/数据/门禁（`data/changelog.js`、`pages/doc/index?type=changelog`、`scripts/check-changelog-sync.js` 已撤，不得恢复）。每次小程序更新任务结束，在回复与飞书通知里直接附**面向使用者的简明文字版更新日志**；`CHANGELOG.md` 与 `outputs/v<版本>-更新说明.md` 仅文字归档，不进小程序包。

## 完成前自检
① envId 一致 ② 场景技能已读 ③ 登录 provider 已配 ④ 仅视觉需求才出设计稿 ⑤ 静态 + 运行证据或明列缺口 ⑥ 纯 BaaS CRUD 不塞云函数 ⑦ 门禁零新增红、版本无撞号、线上零动作。
控制台链接：`https://tcb.cloud.tencent.com/dev?envId=${envId}#/{path}`（overview / db/doc / db/mysql / scf / platform-run / storage / static-hosting / identity / ai / env）。
