/** 用户可见文案去字眼兜底：上游未部署也保证界面中性；不改标识符/错误码/路由名。 */
'use strict';

function clean(s) {
  if (typeof s !== 'string' || !s) return s;
  return s
    // 吸收中文与后续 AI 之间的多余空格：「自己的 AI 密钥」→「自己的AI 密钥」；
    // 仅当 AI 后跟中文/中文标点时吸收，AI_PROXY_TOKEN 等英文标识符不受影响。
    .replace(/([\u4e00-\u9fa5])\s+(?=AI(?=[\s\u4e00-\u9fa5，。、）「」]))/gi, '$1')
    .replace(/AI\s*排班/gi, '智能排班')
    .replace(/AI\s*调课/gi, '智能调课')
    .replace(/AI\s*解析/gi, '智能解析')
    .replace(/AI\s*设置/gi, '智能排班设置')
    .replace(/AI\s*密钥/gi, '服务密钥')
    .replace(/AI\s*代理/gi, '智能服务')
    .replace(/AI\s*出口函数/gi, '智能服务')
    .replace(/AI\s*返回/gi, '智能返回')
    .replace(/AI\s*建议/gi, '智能建议')
    .replace(/AI\s*生成/gi, '智能生成')
    .replace(/AI\s*未配置/gi, '服务未配置')
    .replace(/AI\s*(?=[\s\u4e00-\u9fa5，。、）「」])/gi, '智能');
}

function cleanList(arr) { return Array.isArray(arr) ? arr.map(clean) : arr; }

module.exports = { clean, cleanList };
