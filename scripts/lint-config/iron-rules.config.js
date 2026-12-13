#!/usr/bin/env node
/**
 * 首批 10 条代码铁律的静态配置（Stage 1，2026-12-13）
 * ============================================================
 * 这里是**配置数据**，不是审计逻辑：审计逻辑唯一真源在 scripts/check-code-iron-rules.js。
 * 存量违例用「按文件计数基线」做棘轮（ratchet）：基线内数量容忍，新增一处即翻红；
 * 这样既守住「禁改业务码」，又不让 182 处历史空 catch 把门禁淹掉（M2 假红）。
 */
'use strict';

module.exports = {
  id: 'code-iron-rules',
  version: 1,
  ruleIds: ['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07', 'R08', 'R09', 'R10'],
  titles: {
    R01: '组件 properties 禁 id/class/style/slot',
    R02: '数组默认禁 () => []',
    R03: '禁空 catch（存量按文件计数棘轮）',
    R04: '禁对象重复键',
    R05: 'WXSS 禁 @media prefers-color-scheme',
    R06: 'WXSS 无兜底 var(--*) 须有真源定义',
    R07: '禁恢复小程序更新日志入口/页/数据',
    R08: '脚本禁全量部署函数与 -A 全量暂存',
    R09: 'admin-web currentWeek 下划线入参契约',
    R10: 'AGENTS.md ≤80 行且无模板回流'
  },
  forbiddenComponentProps: ['id', 'class', 'style', 'slot'],
  forbiddenChangelogPaths: [
    'miniprogram/data/changelog.js',
    'scripts/check-changelog-sync.js'
  ],
  forbiddenChangelogTokens: ['data/changelog', 'type=changelog', 'check-changelog-sync', 'changelogPage'],
  // 用拼接避免配置文件自身出现连续字面量被 R08 扫到（M2 自证污染）
  forbiddenScriptCommands: ['git add' + ' -A', 'tcb deploy' + ' --only functions'],
  agentsMaxLines: 80,
  refluxTokens: ['.codebuddy/skills/', '/.agents/', '`rules/`', '`.roo/`', '`.lingma/`', '`.rules/`', '`codebuddy-plugin/`', '`CODEBUDDY.md`'],
  baseline: require('./iron-rules.baseline.json')
};
