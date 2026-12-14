#!/bin/bash
# 全量门禁 runner（2026-10-06）
# ⚠️ 为什么需要它：Windows 上**连续快速** spawn 大量 node 进程会让个别门禁
#    偶发非 0 退出（同一份代码单跑必绿），实测 check-component-paths /
#    check-timetable-import / check-wxss 三个最易中招 ⇒ 误报会让人以为改坏了。
#    做法：每个门禁**最多重试 3 次**（间隔 1s），全绿才算过；仍红才输出详情。
#
# ⚠️ 2026-11-27 起：跑门禁前**强制归一化行尾**。
#    本机编辑器/git stash/git checkout 反复把文件写成 CRLF（30 天内至少 4 次），
#    而多个门禁的变异锚点是按 `\n` 拼的多行串 ⇒ 锚点静默失配 ⇒ 自证变成
#    「拿好样本当坏样本」的假通过。此前靠「记得手动跑 normalize-eol」这条文本规则，
#    实测仍复发；现改为 runner 内强制，规则不再依赖人记住。
# 用法：bash scripts/run_all_gates.sh
export PATH="/c/Program Files/Git/usr/bin:/c/Program Files/Git/bin:$PATH"
export USERPROFILE="C:\Users\PC"
cd "$(dirname "$0")/.." || exit 1

if ! node scripts/normalize-eol.js >/dev/null 2>&1; then
  echo "[FATAL] normalize-eol 失败——行尾未归一前跑门禁会得到假结果，已中止"
  exit 1
fi

# 2026-12-14 Stage 3：接入多核 LPT 并行执行器（保留 4 个 git 门禁串行通道与单脚本重试≤2防抖）
exec node scripts/run-gates-parallel.js
