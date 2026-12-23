#!/usr/bin/env node
/**
 * 门禁：两处自检零 AI 痕迹 + 失败脱敏 + 诊断码往返还原（2026-12-20 · feishu-mp-model-selfcheck）
 * ============================================================
 * 静态锁住：
 *   ① 值日/课表两处自检界面零模型/代理/出口/密钥/环境变量字段，只显示成败+中文原因；
 *   ② 失败原因确定性脱敏映射（零 DeepSeek/AI/proxy/URL 字样）；
 *   ③ 模型锁定 deepseek-chat（不再读 ai_setting.model / DEEPSEEK_MODEL 覆盖）；
 *   ④ 诊断码 DIAG1:<base64url> 往返还原 + 编码串零敏感明文 + 严格白名单 + 零密钥。
 * 变异自证：改坏任一判据必须翻红（M2）；Node Buffer 独立解码做往返（非同源，防自证假绿）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const MOD = require(path.join(ROOT, 'miniprogram/utils/ai-diag.js'));
const MOD_SRC = read('miniprogram/utils/ai-diag.js');

let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } }

const S = {
  dutyWxml: read('miniprogram/pages/duty/index.wxml'),
  dutyJs: read('miniprogram/pages/duty/index.js'),
  ttJs: read('miniprogram/pages/timetable/index.js'),
  sched: read('cloudfunctions/schedule/index.js')
};

function dutyDiagOf(w) {
  const clean = w.replace(/<!--[\s\S]*?-->/g, '');
  const i = clean.indexOf('class="ai-diag"');
  return i < 0 ? '' : clean.slice(i, clean.indexOf('class="ai-actions"'));
}
/* 2026-12-23：值日一键生成弹层已去 AI 化（仅保留按序号轮转单主按钮 + 排班方式入口），
 * 原自检面板从 wxml 移除；以整段弹层为信号源做反向锁，禁止自检/AI 输入/智能排班按钮复原。 */
function dutyAiSheetOf(w) {
  const clean = w.replace(/<!--[\s\S]*?-->/g, '');
  const i = clean.indexOf('show="{{aiShow}}"');
  if (i < 0) return '';
  const end = clean.indexOf('</bottom-sheet>', i);
  return clean.slice(i, end > i ? end : undefined);
}
function ttCheckOf(j) { const i = j.indexOf('onAiCheck() {'); return i < 0 ? '' : j.slice(i, j.indexOf('\n  },', i)); }
function dutyDiagJsOf(j) { const i = j.indexOf('onAiDiag() {'); return i < 0 ? '' : j.slice(i, j.indexOf('\n  },', i)); }
function dutyOpenJsOf(j) { const i = j.indexOf('onAiOpen() {'); return i < 0 ? '' : j.slice(i, j.indexOf('\n  },', i)); }
function dutyDataOf(j) { const i = j.indexOf('data: {'); return i < 0 ? '' : j.slice(i, j.indexOf('\n  },', i)); }
function aiCheckSegOf(s) {
  const a = s.indexOf('aiCheck: {');
  const b = s.indexOf('aiPrompt: {', a);
  return a < 0 ? '' : s.slice(a, b > a ? b : undefined);
}

function audit(X) {
  const bad = [];
  const need = (c, k) => { if (!c) bad.push(k); };
  const dd = dutyDiagOf(X.dutyWxml), ds = dutyAiSheetOf(X.dutyWxml), tc = ttCheckOf(X.ttJs);
  /* 值日侧：2026-12-23 一键生成弹层已收敛为「按序号轮转」单主按钮，自检面板与 AI 输入移除；
   * 反向锁钉死「值日弹层零自检入口/零 AI 输入/零智能排班按钮」，课表侧自检断言全保留。 */
  need(!!ds && !/aiDiag\.(route|egress|httpStatus|hasKey|hasSeqOf|model|env|reply|probeMs|error)/.test(ds), 'dutyTechFields');
  need(!!ds && !/通路|出口|密钥|真实往返|部署包含|环境变量|HTTP/.test(ds), 'dutyTechWords');
  need(!!ds && /bindtap="onGenerate"/.test(ds) && /ai-btn-solo/.test(ds) && !/bindtap="onAiDiag"/.test(ds), 'dutyBrief');
  need(!!ds && !/复制诊断码|ai-diag/.test(ds) && !/智能排班/.test(ds), 'dutyCopy');
  need(/const model = 'deepseek-chat';/.test(X.sched), 'modelLocked');
  need(!/const model = cfg\.model \|\| AI_MODEL;/.test(X.sched), 'noCfgModel');
  need(!!tc && !/通道：|模型：|出口：|密钥：|公共模块：|错误：/.test(tc), 'ttTechFields');
  need(tc.indexOf('aiDiag.brief') >= 0, 'ttBrief');
  need(tc.indexOf('复制诊断码') >= 0, 'ttCopy');
  need(/showCancel: bad/.test(tc), 'ttSuccessNoCopy');
  /* 1.0.9.65 退回整改新增五契约（断言只增不减） */
  const dc = dutyDiagJsOf(X.dutyJs), as = aiCheckSegOf(X.sched);
  need(!!as && !/out\.model = aiCfg\.model/.test(as) && /out\.configuredModel = aiCfg\.model/.test(as), 'aiCheckConfiguredOnly');
  need(!!as && !/out\.reasoningModel = looksReasoning\(out\.model\)/.test(as) && !/out\.error = '当前模型/.test(as), 'aiCheckNoReasoningError');
  need(!!tc && tc.indexOf('aiError: (e && e.errMsg)') < 0 &&
    tc.indexOf('show(null,') >= 0 &&
    tc.indexOf('aiDiag.brief(d, errText)') >= 0 &&
    tc.indexOf("aiDiag.payload(d, errText, 'timetable', '/pages/timetable/index')") >= 0, 'ttCatchSafe');
  need(!!dc && dc.indexOf('aiError: this._errText(e)') < 0 &&
    dc.indexOf('this._diagErr = this._errText(e)') >= 0 &&
    dc.indexOf('aiDiag.brief(null, this._diagErr)') >= 0, 'dutyCatchSafe');
  need(!!ds && !/class="ai-input"/.test(ds) && !/class="ai-diag"/.test(ds) && !/class="ai-result"/.test(ds), 'dutyNoEmptyExpand');
  /* 1.0.9.65-AI-rework-2 退回整改：重开弹层清空失败态锁死（断言只增不减） */
  const dao = dutyOpenJsOf(X.dutyJs), ddinit = dutyDataOf(X.dutyJs);
  need(!!ddinit && /aiDiagFailed: false/.test(ddinit), 'dutyDiagFailedInit');
  need(!!dao && dao.indexOf("this._diagErr = ''") >= 0 && /aiDiagFailed: false/.test(dao), 'dutyOpenReset');
  return bad;
}

console.log('===== ① 两处自检界面零 AI/模型/代理痕迹 =====');
const base = audit(S);
ok(base.length === 0, '主线静态判据全过（' + (base.length ? base.join(',') : '14 项') + '）');
ok(!/DeepSeek|deepseek|推理模型|proxy|API_KEY/.test(dutyAiSheetOf(S.dutyWxml)), '值日一键生成弹层零技术词');
ok(!/DeepSeek|deepseek|推理模型|proxy|API_KEY/.test(ttCheckOf(S.ttJs)), '课表页自检弹窗零技术词');

console.log('===== ② 失败原因确定性脱敏映射 =====');
const REASON_CASES = [
  [{ error: 'DEEPSEEK_API_KEY 未配置' }, ''],
  [{ error: 'request timeout after 15s' }, ''],
  [{ error: 'proxy auth 401 forbidden' }, ''],
  [{ error: 'service busy 503' }, ''],
  [{ error: 'network fail' }, ''],
  [{ error: 'ECONNREFUSED' }, ''],
  [{ egress: 'fail', error: '出口函数无法访问 https://api.deepseek.com' }, '']
];
const EXPECT = ['服务尚未配置', '连接超时，请稍后重试', '服务鉴权失败', '服务繁忙，请稍后重试', '网络或服务异常，请稍后重试', '网络或服务异常，请稍后重试', '网络或服务异常，请稍后重试'];
REASON_CASES.forEach((c, i) => ok(MOD.reason(c[0], c[1]) === EXPECT[i], '脱敏映射 ' + (i + 1) + ' → ' + EXPECT[i]));
ok(MOD.brief({}, '') === '自检成功', '自检成功仅显示成功');
ok(MOD.brief({ error: 'timeout' }, '') === '自检失败：连接超时，请稍后重试', '自检失败显示中文原因');
ok(!/deepseek|ai|proxy|http|key|model/i.test(MOD.brief({ error: 'DEEPSEEK_API_KEY invalid at https://api.deepseek.com' }, '')), '失败摘要零技术词泄露');
ok(MOD.failed({}, '') === false && MOD.failed({ error: 'x' }, '') === true && MOD.failed({}, 'err') === true, '成败判定：成功不生成、失败才生成');

console.log('===== ②b 失败判定确定性与「自检成功」零拼接（退回整改） =====');
const FAIL_CASES = [
  [{ egress: 'fail', error: '' }, 'egress失败无error'],
  [{ egress: 'skip', error: '' }, 'egress跳过无error'],
  [{ egress: 'ok', hasKey: false, error: '' }, '缺key'],
  [{ egress: 'ok', hasSeqOf: false, error: '' }, '缺公共模块']
];
FAIL_CASES.forEach((c) => {
  ok(MOD.failed(c[0], '') === true, '确定性失败：' + c[1]);
  ok(MOD.brief(c[0], '').indexOf('自检成功') < 0, '失败摘要绝不拼「自检成功」：' + c[1]);
});
ok(MOD.reason({ egress: 'ok', hasKey: false, error: '' }, '') === '服务尚未配置', '缺key 归因「服务尚未配置」');
ok(MOD.reason({ egress: 'ok', hasSeqOf: false, error: '' }, '') === '服务部署不完整，请联系管理员', '缺公共模块归因「服务部署不完整，请联系管理员」');
ok(MOD.brief({ egress: 'fail', error: '' }, '') === '自检失败：网络或服务异常，请稍后重试', '出口失败无error 归因「网络或服务异常」');
ok(MOD.brief({}, '') === '自检成功', '真成功态仍显示「自检成功」');
/* 1.0.9.65-AI-rework-2：空响应 null/undefined 不得假绿 + rawError 密钥脱敏 */
ok(MOD.failed(null, '') === true && MOD.failed(undefined, '') === true && MOD.failed({}, '') === false, '空响应 null/undefined 判失败、空对象仍兼容成功');
ok(MOD.reason(null, '') === '网络或服务异常，请稍后重试' && MOD.brief(null, '').indexOf('自检成功') < 0, '空响应不假显「自检成功」');
const MASKED = MOD.payload({ error: 'key sk-abcdefgh12345678 and Bearer abcdefghijklmnop' }, '', 'duty', '/x');
ok(MASKED.rawError.indexOf('sk-abcdefgh12345678') < 0 && MASKED.rawError.indexOf('Bearer abcdefghijklmnop') < 0, 'rawError 密钥与 Bearer 令牌已掩码');
ok(MASKED.rawError.indexOf('sk-***') >= 0 && MASKED.rawError.indexOf('Bearer ***') >= 0, 'rawError 掩码占位可见');

console.log('===== ③ 诊断码往返还原 + 零敏感明文 + 白名单 =====');
const P = MOD.payload({
  route: 'proxy:ai-proxy', model: 'deepseek-flash', modelSource: 'ai_setting', egress: 'fail',
  httpStatus: 503, hasKey: true, hasSeqOf: false, probeMs: 321, error: 'DEEPSEEK_API_KEY invalid 401 at https://api.deepseek.com/v1/chat',
  env: { DB_HOST: true, AI_PROXY_TOKEN: false }
}, '', 'duty', '/pages/duty/index');
const CODE = MOD.encode(P);
ok(CODE.indexOf('DIAG1:') === 0, '中性前缀 DIAG1:');
ok(CODE.length > 20 && !/[\u4e00-\u9fa5]/.test(CODE), '编码串为纯 ASCII（人看不懂）');
ok(!/deepseek|ai-proxy|DEEPSEEK|https?:|api[_-]?key|model|proxy|openid|学号/i.test(CODE), '编码串零明文技术词/敏感词');
const WHITE = ['v', 'ts', 'page', 'route', 'model', 'modelSource', 'egress', 'httpStatus', 'hasKey', 'hasSeqOf', 'probeMs', 'errCode', 'rawError', 'envFlags'];
let decoded = null;
try { decoded = JSON.parse(Buffer.from(CODE.slice(6), 'base64url').toString('utf8')); } catch (e) { decoded = null; }
ok(!!decoded, 'Node Buffer 独立解码成功（非同源验证）');
ok(!!decoded && decoded.model === 'deepseek-flash' && decoded.httpStatus === 503 && decoded.hasKey === 1 && decoded.hasSeqOf === 0, '往返还原：模型/状态/布尔一致');
ok(!!decoded && decoded.page === 'duty' && decoded.route === '/pages/duty/index', '往返还原：页面与来源路由一致');
ok(!!decoded && Object.keys(decoded).every((k) => WHITE.indexOf(k) >= 0), '载荷严格白名单（无越界字段）');
ok(!!decoded && !Object.keys(decoded).some((k) => /apiKey|api_key|token|openid|student|sno|密钥|学号/i.test(k)), '载荷零 PII/密钥字段');
const MASK_FREE = MOD_SRC.replace(/function maskSecret\(s\) \{[\s\S]*?\n\}/, '');
ok(!/apiKey|DEEPSEEK_API_KEY|Bearer|sk-[a-z0-9]{8}/i.test(MASK_FREE), '诊断模块源码零密钥字面量（脱敏函数体除外）');
ok(!/btoa\s*\(|Buffer\.from|new Buffer/.test(MOD_SRC), '编码不依赖小程序缺失的 btoa/Buffer');

console.log('===== ④ 内存变异自证（改坏必翻红）=====');
const MUTANTS = [
  { n: '值日页自检技术字段复原', f: (X) => { X.dutyWxml = X.dutyWxml.replace('class="ai-actions ai-actions-solo"', '<text>{{aiDiag.route}}</text>\n<view class="ai-actions ai-actions-solo"'); }, e: 'dutyTechFields' },
  { n: '值日页自检技术字样复原', f: (X) => { X.dutyWxml = X.dutyWxml.replace('class="ai-actions ai-actions-solo"', '<text>出口状态</text>\n<view class="ai-actions ai-actions-solo"'); }, e: 'dutyTechWords' },
  { n: '课表页自检技术字段复原', f: (X) => { X.ttJs = X.ttJs.replace('aiDiag.brief(d, errText)', "'模型：' + (d && d.model)"); }, e: 'ttTechFields' },
  { n: '模型锁定撤销', f: (X) => { X.sched = X.sched.replace("const model = 'deepseek-chat';", 'const model = cfg.model || AI_MODEL;'); }, e: 'modelLocked' },
  { n: '值日页自检面板复原', f: (X) => { X.dutyWxml = X.dutyWxml.replace('class="ai-actions ai-actions-solo"', '<view class="ai-diag"><text>复制诊断码</text></view>\n<view class="ai-actions ai-actions-solo"'); }, e: 'dutyCopy' },
  { n: '课表页成功态也显示复制', f: (X) => { X.ttJs = X.ttJs.replace('showCancel: bad', 'showCancel: true'); }, e: 'ttSuccessNoCopy' },
  { n: 'aiCheck 库配置写回 out.model', f: (X) => { X.sched = X.sched.replace('if (aiCfg && aiCfg.model) out.configuredModel = aiCfg.model;', 'if (aiCfg && aiCfg.model) { out.model = aiCfg.model; out.configuredModel = aiCfg.model; }'); }, e: 'aiCheckConfiguredOnly' },
  { n: 'aiCheck 推理模型误报恢复', f: (X) => { X.sched = X.sched.replace('if (aiCfg && aiCfg.model) out.configuredModel = aiCfg.model;', "out.reasoningModel = looksReasoning(out.model); if (out.reasoningModel) out.error = '当前模型'; if (aiCfg && aiCfg.model) out.configuredModel = aiCfg.model;"); }, e: 'aiCheckNoReasoningError' },
  { n: '课表 catch 泄露原始错误', f: (X) => { X.ttJs = X.ttJs.replace("show(null, (e && e.errMsg) || '自检失败');", "this.setData({ aiError: (e && e.errMsg) || '自检失败' });"); }, e: 'ttCatchSafe' },
  { n: '值日 catch 泄露原始错误', f: (X) => { X.dutyJs = X.dutyJs.replace('this._diagErr = this._errText(e);', 'this.setData({ aiError: this._errText(e) });'); }, e: 'dutyCatchSafe' },
  { n: '值日一键生成弹层 AI 输入框复原', f: (X) => { X.dutyWxml = X.dutyWxml.replace('class="ai-actions ai-actions-solo"', '<textarea class="ai-input" />\n<view class="ai-actions ai-actions-solo"'); }, e: 'dutyNoEmptyExpand' },
  { n: '值日智能排班按钮复原', f: (X) => { X.dutyWxml = X.dutyWxml.replace('class="ai-actions ai-actions-solo"', '<view class="ai-btn primary">智能排班</view>\n<view class="ai-actions ai-actions-solo"'); }, e: 'dutyCopy' },
  { n: '值日 aiDiagFailed 未初始化', f: (X) => { X.dutyJs = X.dutyJs.replace('aiDiag: null,\n    aiDiagFailed: false,', 'aiDiag: null,'); }, e: 'dutyDiagFailedInit' },
  { n: '值日重开弹层残留失败态', f: (X) => { X.dutyJs = X.dutyJs.replace(/(onAiOpen\(\) \{[\s\S]*?)\n  \},/, (m, g1) => g1.replace("      this._diagErr = '';\n", '').replace(/, aiDiagFailed: false/, '') + '\n  },'); }, e: 'dutyOpenReset' }
];
let caught = 0;
MUTANTS.forEach((mu) => {
  const V = Object.assign({}, S);
  mu.f(V);
  const b = audit(V);
  if (b.indexOf(mu.e) >= 0) { caught++; console.log('  ✓ 变异「' + mu.n + '」被抓到'); }
  else console.log('  ✗ 变异「' + mu.n + '」没被抓到（假绿）');
});
ok(caught === MUTANTS.length, '变异自证 ' + caught + '/' + MUTANTS.length + ' 全部抓到');

console.log('===== ④b 纯函数变异自证（失败判定改坏必翻红）=====');
function loadDiag(src) {
  const m = { exports: {} };
  new Function('module', 'exports', src)(m, m.exports);
  return m.exports;
}
const mutHasKey = loadDiag(MOD_SRC.replace('if (d.hasKey === false) return true;', '/* mutated */'));
ok(mutHasKey.failed({ egress: 'ok', hasKey: false, error: '' }, '') === false &&
  MOD.failed({ egress: 'ok', hasKey: false, error: '' }, '') === true,
  '变异：删 hasKey 失败判定后回放翻红');
const mutReason = loadDiag(MOD_SRC.replace(
  "if (!s) return (badInput || (d && d.egress && d.egress !== 'ok')) ? '网络或服务异常，请稍后重试' : '自检成功';",
  "if (!s) return '自检成功';"));
ok(mutReason.reason({ egress: 'fail', error: '' }, '') === '自检成功' &&
  MOD.reason({ egress: 'fail', error: '' }, '') === '网络或服务异常，请稍后重试',
  '变异：reason 恢复假绿后回放翻红');
/* 1.0.9.65-AI-rework-2 纯函数变异自证 */
const mutNull = loadDiag(MOD_SRC.replace("if (!d || typeof d !== 'object') return true;", 'if (!d) return false;'));
ok(mutNull.failed(null, '') === false && MOD.failed(null, '') === true, '变异：删空响应失败判定后回放翻红');
const mutBadReason = loadDiag(MOD_SRC.replace('return (badInput || (d && d.egress', 'return ((d && d.egress'));
ok(mutBadReason.reason(null, '') === '自检成功' && MOD.reason(null, '') === '网络或服务异常，请稍后重试', '变异：reason 假绿恢复后回放翻红');
const mutMask = loadDiag(MOD_SRC.replace(/function maskSecret\(s\) \{[\s\S]*?\n\}/, 'function maskSecret(s) { return String(s || ""); }'));
ok(mutMask.payload({ error: 'sk-abcdefgh12345678' }, '', 'duty', '/x').rawError.indexOf('sk-abcdefgh12345678') >= 0 &&
  MOD.payload({ error: 'sk-abcdefgh12345678' }, '', 'duty', '/x').rawError.indexOf('sk-abcdefgh12345678') < 0, '变异：掩码移除后密钥明文回放翻红');

console.log('\n通过=' + pass + ' 失败=' + fail);
process.exit(fail ? 1 : 0);
