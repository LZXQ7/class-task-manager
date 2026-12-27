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
  ruleIds: ['R01', 'R02', 'R03', 'R04', 'R05', 'R06', 'R07', 'R08', 'R09', 'R10', 'R11', 'R12', 'R13'],
  titles: {
    R01: '组件 properties 禁 id/class/style/slot（含分包组件）',
    R02: '数组默认禁 () => []',
    R03: '禁空 catch（存量按文件计数棘轮）',
    R04: '禁对象重复键',
    R05: 'WXSS 禁 @media prefers-color-scheme',
    R06: 'WXSS 无兜底 var(--*) 须有真源定义',
    R07: '禁恢复小程序更新日志入口/页/数据',
    R08: '脚本禁全量部署函数与 -A 全量暂存',
    R09: 'admin-web currentWeek 下划线入参契约',
    R10: 'AGENTS.md ≤80 行且无模板回流',
    R11: 'WXML 禁非法 HTML 标签（存量按文件计数棘轮）',
    R12: 'WXML 模板 {{}} 禁方法调用',
    R13: '文档结构守卫（HANDOFF 体积/版本对齐、DECISIONS 说明头置顶）'
  },
  forbiddenComponentProps: ['id', 'class', 'style', 'slot'],
  // R11 非法 HTML 标签（小程序 WXML 只认原生组件，禁 HTML 语义标签）
  forbiddenWxmlTags: ['span', 'div', 'b', 'p', 'i', 'a', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'table', 'tr', 'td', 'th', 'img', 'section', 'article', 'header', 'footer', 'nav', 'main'],
  // R12 模板内禁调用的方法（WXML 表达式不支持）
  forbiddenWxmlMethods: ['join', 'map', 'filter', 'reduce', 'forEach', 'slice', 'splice', 'split', 'replace', 'indexOf', 'toFixed', 'toString', 'substring', 'substr', 'charAt', 'concat', 'sort', 'reverse', 'push', 'pop', 'shift', 'unshift', 'some', 'every', 'find'],
  // R13 文档结构阈值（与 check-neat-text-rules.js N05 同源）
  handoffMaxBytes: 100 * 1024,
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
