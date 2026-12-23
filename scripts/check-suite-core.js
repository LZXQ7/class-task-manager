#!/usr/bin/env node
'use strict';
const { runSuite } = require('./gates/engine');
const RULES = [
  ["check-ai-pair-avoid", async (fs, path, ROOT, console, process, E) => {
const Module = require('module'); const FILE_RR = path.join(ROOT, 'cloudfunctions/common/round-robin.js'); const FILE_CORE = path.join(ROOT, 'cloudfunctions/common/schedule-core.js');
const FILE_SCHEDULE = path.join(ROOT, 'cloudfunctions/schedule/index.js'); const core = require(FILE_CORE); const { buildState } = require(FILE_RR); const validatePlan = core.validatePlan;
const parseStartSeqs = core.parseStartSeqs; const applyStartFrom = core.applyStartFrom; const parseAvoidPairs = core.parseAvoidPairs; let fail = 0;
function check(label, cond, extra) { const okFlag = !!cond; if (!okFlag) fail++; console.log((okFlag ? 'PASS  ' : 'FAIL  ') + label + (extra ? '   -> ' + extra : '')); }
function buildCtx(mut) { const roster = []; const idBySeq = new Map(); for (let seq = 1; seq <= 12; seq++) { idBySeq.set(seq, 100 + seq); roster.push({ seq, name: '学生' + seq, group: seq % 2 === 1 ? 'A' : 'B' }); }
const sessions = [ { sessionId: 1, date: '2026-11-09', dayText: '周一', period: 1, course: '课1', room: '410', groupScope: null, dutyCount: 2, existingDutySeqs: mut === 'keep' ? [1] : [], busySameDaySeqs: [] },
{ sessionId: 2, date: '2026-11-09', dayText: '周一', period: 2, course: '课2', room: '410', groupScope: null, dutyCount: 2, existingDutySeqs: [], busySameDaySeqs: [] },
{ sessionId: 3, date: '2026-11-10', dayText: '周二', period: 1, course: '课3', room: '410', groupScope: null, dutyCount: 2, existingDutySeqs: [], busySameDaySeqs: [] }
]; return { roster, sessions, ctx: { cfg: {}, roster, sessions, idBySeq, weekStart: '2026-11-09', state: buildState(roster, { A: 0, B: 0 }), startCursors: { A: 0, B: 0 }, avoidSameDay: false
}
}; }
const seqs = buildCtx().roster.map(r => r.seq); const hasPair = (plan, a, b) => plan.some(p => p.memberSeqs.indexOf(a) >= 0 && p.memberSeqs.indexOf(b) >= 0); const runPlan = (vp, text, raw, subMap, mut) => {
const { ctx, roster, sessions } = buildCtx(mut); const pairs = parseAvoidPairs(text, roster.map(r => r.seq)); applyStartFrom(ctx, parseStartSeqs(text, roster));
return { v: vp(ctx, raw, subMap || {}, pairs), pairs, sessions }; }; console.log('\n=== ① parseAvoidPairs：各种口语写法 ==='); const positives = [ ['1号和2号不安排在同一节课的值日', [[1, 2]]], ['1号2号不要排一起', [[1, 2]]],
['1号、2号不能同时值日', [[1, 2]]], ['5号和6号分开', [[5, 6]]], ['1号跟2号不排一节', [[1, 2]]], ['3号和4号不要排在一起', [[3, 4]]]
]; positives.forEach(([t, want]) => { const got = parseAvoidPairs(t, seqs); check('识别「' + t + '」', want.every(w => got.some(p => p[0] === w[0] && p[1] === w[1])), JSON.stringify(got)); });
const multi = parseAvoidPairs('1号和2号、3号和4号不要排一起', seqs); check('一句里两对互斥只产生 2 对（不过度两两组合）', multi.length === 2, JSON.stringify(multi)); const negatives = [ 'A组从53开始，b组从52开始', '1号替换9号', '5号这周不值日', '从1号开始往后排', '3号请假',
'A组23号之前全部排过了'
]; negatives.forEach(t => check('不误判「' + t + '」', parseAvoidPairs(t, seqs).length === 0, JSON.stringify(parseAvoidPairs(t, seqs)))); check('名册外的序号被丢弃', parseAvoidPairs('1号和99号不要排一起', seqs).length === 0);
console.log('\n=== ② 用户症状：1 号 2 号不得同课次 ==='); const TEXT = '从1号开始，1号和2号不安排在同一节课的值日'; const main = runPlan(validatePlan, TEXT, { assignments: [], unchanged: [], skipSeqs: [], notes: '' });
console.log('  计划: ' + main.v.plan.map(p => '#' + p.sessionId + '[' + p.memberSeqs.join(',') + ']').join(' ')); check('USER SYMPTOM：没有任何课次同时排 1 号和 2 号', !hasPair(main.v.plan, 1, 2));
const flat = main.v.plan.reduce((a, p) => a.concat(p.memberSeqs), []); check('1 号、2 号仍都排上值日（没被当成 skip）', flat.indexOf(1) >= 0 && flat.indexOf(2) >= 0); check('每个课次人数仍等于 dutyCount（约束不造成缺人）',
main.v.plan.every(p => p.memberSeqs.length === p.dutyCount)); check('计划覆盖全部 3 个课次', main.v.plan.length === main.sessions.length);
check('warnings 里明确告知已分开', main.v.warnings.some(w => /分开/.test(w)), main.v.warnings.join(' | ')); const baseline = runPlan(validatePlan, '', { assignments: [], unchanged: [], skipSeqs: [], notes: '' });
check('不传约束时行为不变：第一节仍是 [1,2]（连续取号）', JSON.stringify(baseline.v.plan[0].memberSeqs) === JSON.stringify([1, 2])); const skipCase = runPlan(validatePlan, TEXT, { assignments: [], unchanged: [], skipSeqs: [2], notes: '' });
check('模型误写 skipSeqs=[2] 时，2 号仍被排上', skipCase.v.plan.some(p => p.memberSeqs.indexOf(2) >= 0)); check('误写 skip 时仍不违反互斥', !hasPair(skipCase.v.plan, 1, 2)); const keepCase = runPlan(validatePlan, TEXT,
{ assignments: [], unchanged: [], skipSeqs: [], notes: '' }, {}, 'keep'); check('keep=[1] 的课次补人时避开其互斥伙伴 2 号', !hasPair(keepCase.v.plan, 1, 2), JSON.stringify(keepCase.v.plan[0].memberSeqs));
const pairsCase = runPlan(validatePlan, '1号和2号、3号和4号不要排一起', { assignments: [], unchanged: [], skipSeqs: [], notes: '' }); check('两对互斥都不被违反', !hasPair(pairsCase.v.plan, 1, 2) && !hasPair(pairsCase.v.plan, 3, 4),
pairsCase.v.plan.map(p => p.memberSeqs.join(',')).join(' | ')); const subCase = runPlan(validatePlan, TEXT, { assignments: [], unchanged: [], skipSeqs: [], notes: '' }, { 3: 2 });
check('替班把 2 号换进来时不会与 1 号同课次', !hasPair(subCase.v.plan, 1, 2), subCase.v.plan.map(p => p.memberSeqs.join(',')).join(' | ')); console.log('\n=== ③ 预览与落库同源 ==='); const schedSrc = fs.readFileSync(FILE_SCHEDULE, 'utf8');
const vpCalls = schedSrc.match(/validatePlan\([\s\S]*?\);/g) || []; check('aiPlan 与 aiApply 两处 validatePlan 都传入 avoidPairs', vpCalls.filter(c => /avoidPairs/.test(c)).length >= 2, 'calls=' + vpCalls.length);
check('aiApply 也把 subMap 传给 validatePlan（原来漏传，落库与预览不一致）', vpCalls.some(c => /subMap, avoidPairs/.test(c))); check('两处都从原始 text 解析 avoidPairs', (schedSrc.match(/parseAvoidPairs\(text, seqs\)/g) || []).length >= 2);
check('AI 提示词明确禁止把互斥两人写进 skipSeqs', /不要.*skipSeqs|不要.*写进 skipSeqs/.test(schedSrc) && /规则 8/.test(schedSrc)); console.log('\n=== ④ 变异自证（去掉承重代码必须翻红） ===');
function loadCoreWith(rrSrc, coreSrc) { const rr = new Module(FILE_RR, module); rr.filename = FILE_RR; rr.paths = Module._nodeModulePaths(path.dirname(FILE_RR)); rr._compile(rrSrc, FILE_RR);
const cached = require.cache[FILE_RR]; require.cache[FILE_RR] = rr; try { delete require.cache[FILE_CORE]; const cm = new Module(FILE_CORE, module); cm.filename = FILE_CORE;
cm.paths = Module._nodeModulePaths(path.dirname(FILE_CORE)); cm._compile(coreSrc, FILE_CORE); return cm.exports; } finally { if (cached) require.cache[FILE_RR] = cached; else delete require.cache[FILE_RR];
delete require.cache[FILE_CORE]; }
}
const rrSrc = fs.readFileSync(FILE_RR, 'utf8'); const coreSrc = fs.readFileSync(FILE_CORE, 'utf8'); const mutRR = rrSrc.replace('&& !blockedByPair(m.seq)', ''); check('变异 A 确实改到了源码', mutRR !== rrSrc);
const mutCoreA = loadCoreWith(mutRR, coreSrc); const mA = runPlan(mutCoreA.validatePlan, TEXT, { assignments: [], unchanged: [], skipSeqs: [], notes: '' });
check('变异 A：去掉 pickBySeq 的互斥过滤 → 症状重现（断言承重）', hasPair(mA.v.plan, 1, 2)); const mutCoreSrc = coreSrc.replace('pairAvoid, sectionTaken: new Set(keep)', ''); check('变异 B 确实改到了源码', mutCoreSrc !== coreSrc);
const mutCoreB = loadCoreWith(rrSrc, mutCoreSrc); const mB = runPlan(mutCoreB.validatePlan, TEXT, { assignments: [], unchanged: [], skipSeqs: [], notes: '' });
check('变异 B：去掉 validatePlan 的约束传参 → 症状重现（断言承重）', hasPair(mB.v.plan, 1, 2)); console.log('\n=== ' + (fail ? 'RED: ' + fail + ' 项失败' : 'GREEN: 全部通过') + ' ==='); process.exit(fail ? 1 : 0);
  }],
  ["check-ai-setting-deepseek", async (fs, path, ROOT, console, process, E) => {
const FILES = { wxml: 'miniprogram/pages/mine/index.wxml', js: 'miniprogram/pages/mine/index.js', wxss: 'miniprogram/pages/mine/index.wxss'
}; const S = {}; for (const k of Object.keys(FILES)) S[k] = fs.readFileSync(path.join(ROOT, FILES[k]), 'utf8');
function has(s, x) { return String(s).indexOf(x) >= 0; }
function audit(X) { const bad = []; const need = (name, cond) => { if (!cond) bad.push(name); }; const W = X.wxml, J = X.js, C = X.wxss; const aiRow = /wx:if="\{\{canSchedule\}\}"[^>]*bindtap="onMoreAi"/.exec(W);
need('entryCanSchedule', !!aiRow); need('guideBlock', has(W, 'class="an-guide"') && has(W, '如何获取密钥')); need('guidePlatform', has(W, 'platform.deepseek.com') && has(W, '注册并登录')); need('guideRecharge', has(W, '「充值」页充值'));
need('guideApiKey', has(W, '「API Keys」') && has(W, '创建 API key')); need('guidePaste', has(W, '粘贴到下方「密钥」')); need('noGLM', !has(W, '智谱') && !has(J, 'glm-4-flash')); need('noQwen', !has(W, '千问') && !has(J, 'qwen-turbo'));
need('noBaseUrlInput', !has(W, 'value="{{aiBaseUrl}}"') && !has(W, 'onAiBaseUrl')); need('noPresetChips', !has(W, 'onAiPreset') && !has(W, 'an-preset'));
need('defaultsDeepSeek', has(J, "const AI_DEFAULTS = { provider: 'deepseek', baseUrl: '' };")); const keyLabel = W.indexOf('>密钥</text>'); const modelLabel = W.indexOf('>模型（可留空=默认 deepseek-chat）</text>');
need('keyBeforeModel', keyLabel > 0 && modelLabel > 0 && keyLabel < modelLabel); need('saveUsesDefault', /aiSettingSave\(p/.test(J) && (J.match(/baseUrl: AI_DEFAULTS\.baseUrl/g) || []).length >= 3);
need('providerPinned', (J.match(/provider: AI_DEFAULTS\.provider/g) || []).length >= 2); need('noAiBaseUrl', !has(J, 'this.data.aiBaseUrl') && !has(J, 'aiBaseUrl:'));
need('modelIsPicker', has(W, 'mode="selector"') && has(W, 'range="{{aiModelOptions}}"') && has(W, 'bindchange="onPickModel"')); need('noInlineModelList', !has(W, 'wx:for="{{aiModels}}"') && !has(W, 'an-models-scroll'));
need('pickByIndex', has(J, 'Number(e.detail.value)') && has(J, 'aiModelIndex: idx, aiModel: opts[idx]')); need('listKept', !/aiModel:\s*m,\s*aiModels:\s*\[\]/.test(J) && has(J, "aiModelOptions: ['deepseek-chat']"));
need('optionsComputed', has(J, '_setModelOptions(models)') && has(J, "['deepseek-chat'].concat(list)")); need('pickerCss', has(C, '.an-model-picker {') && has(C, '.an-model-pick-arrow'));
need('guideCss', has(C, '.an-guide {') && has(C, '.an-guide-tx') && has(C, 'color: var(--text-2)')); return bad; }
const MUTANTS = [
{ key: 'entryCanSchedule', file: 'wxml', from: 'wx:if="{{canSchedule}}" class="mn-row" hover-class="tap-hover" hover-start-time="0" hover-stay-time="60" bindtap="onMoreAi"', to: 'class="mn-row" hover-class="tap-hover" hover-start-time="0" hover-stay-time="60" bindtap="onMoreAi"' },
{ key: 'guideBlock', file: 'wxml', from: 'class="an-guide"', to: 'class="an-guide-x"' }, { key: 'guidePlatform', file: 'wxml', from: 'platform.deepseek.com', to: 'platform.example.com' },
{ key: 'defaultsDeepSeek', file: 'js', from: "const AI_DEFAULTS = { provider: 'deepseek', baseUrl: '' };", to: "const AI_DEFAULTS = { provider: 'glm', baseUrl: '' };" },
{ key: 'noGLM', file: 'js', from: "const AI_DEFAULTS = { provider: 'deepseek', baseUrl: '' };", to: "const AI_DEFAULTS = { provider: 'deepseek', baseUrl: '' };\nconst LEGACY = 'glm-4-flash';" },
{ key: 'noAiBaseUrl', file: 'js', from: 'baseUrl: AI_DEFAULTS.baseUrl,', to: 'baseUrl: this.data.aiBaseUrl,' }, { key: 'modelIsPicker', file: 'wxml', from: 'range="{{aiModelOptions}}"', to: 'range="{{aiModels}}"' },
{ key: 'pickByIndex', file: 'js', from: 'aiModelIndex: idx, aiModel: opts[idx]', to: 'aiModelIndex: idx, aiModel: e.currentTarget.dataset.m' },
{ key: 'listKept', file: 'js', from: "aiModelOptions: ['deepseek-chat']", to: "aiModelOptions: ['glm-4-flash']" }, { key: 'guideCss', file: 'wxss', from: '.an-guide {', to: '.an-guide-x {' }
]; await (async function main() { const real = audit(S); if (real.length) { console.log('✗ 主线源码未通过：' + real.length + ' 项'); real.forEach((k) => console.log('  ✗ ' + k)); process.exit(1); }
console.log('✓ 主线源码审计通过'); let caught = 0; for (const mu of MUTANTS) { const src = S[mu.file]; if (!has(src, mu.from)) { console.log('  ✗ 变异锚点失效（判据已漂移）: ' + mu.key); process.exit(1); }
const X = Object.assign({}, S, { [mu.file]: src.split(mu.from).join(mu.to) }); const bad = audit(X); if (!bad.length) { console.log('  ✗ 变异未被抓到: ' + mu.key + '（注入的坏样本未触发任何判据）'); process.exit(1); }
caught++; console.log('  ✓ 变异 ' + mu.key + ' → 抓到 ' + bad.slice(0, 3).join(',')); }
console.log('✓ 变异自证 ' + caught + '/' + MUTANTS.length + ' 全部抓到'); })().catch((e) => { console.error('门禁自身异常：', e && e.stack); process.exit(1); });
  }],
  ["check-api", async (fs, path, ROOT, console, process, E) => {
const MP = path.join(ROOT, 'miniprogram'); const CF = path.join(ROOT, 'cloudfunctions'); const apiSrc = fs.readFileSync(path.join(MP, 'utils/api.js'), 'utf8'); const apiKeys = new Set(); let m;
const reApi = /^\s{2}([A-Za-z_$][\w$]*)\s*:\s*C\(/gm; while ((m = reApi.exec(apiSrc))) apiKeys.add(m[1]); const used = new Map();
function walk(d) { fs.readdirSync(d).forEach((n) => { const p = path.join(d, n); if (fs.statSync(p).isDirectory()) return walk(p); if (!/\.(js|wxml)$/.test(n)) return; const t = fs.readFileSync(p, 'utf8');
const re = /\bapi\.([A-Za-z_$][\w$]*)\s*\(/g; let r; while ((r = re.exec(t))) { if (!used.has(r[1])) used.set(r[1], p); }
}); }
walk(MP); const missApi = [...used.keys()].filter((k) => !apiKeys.has(k)); console.log('api.js 暴露:', apiKeys.size, '| 页面调用:', used.size);
console.log('缺少 api 封装:', missApi.length ? missApi.map((k) => k + ' @ ' + used.get(k)) : 'none'); const pairs = []; const reC = /^\s{2}([A-Za-z_$][\w$]*)\s*:\s*C\(\s*'([^']+)'\s*,\s*'([^']+)'/gm;
while ((m = reC.exec(apiSrc))) pairs.push({ fn: m[2], action: m[3], key: m[1] }); const missing = []; pairs.forEach(({ fn, action, key }) => { const file = path.join(CF, fn, 'index.js');
  if (!fs.existsSync(file)) { missing.push(`云函数不存在: ${fn} (api.${key})`); return; }
const s = fs.readFileSync(file, 'utf8'); if (s.indexOf("'" + action + "'") < 0 && s.indexOf(action + ':') < 0 && s.indexOf('"' + action + '"') < 0) {
    missing.push(`路由缺失: ${fn}.${action} (api.${key})`);
}
}); console.log('api → 云函数映射:', pairs.length); console.log('映射问题:', missing.length ? missing : 'none');
  }],
  ["check-contract", async (fs, path, ROOT, console, process, E) => {
const MINI = path.join(ROOT, 'miniprogram'); const CF = path.join(ROOT, 'cloudfunctions'); let pass = 0; let fail = 0; const ok = (m) => { pass++; console.log('PASS  ' + m); };
const bad = (m) => { fail++; console.log('FAIL  ' + m); }; const rel = (p) => path.relative(ROOT, p).replace(/\\/g, '/'); const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const stripJs = (s) => s
.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
.replace(/(^|[^:'"\\])\/\/[^\n]*/g, (m0, p1) => p1 + ' '.repeat(Math.max(0, m0.length - p1.length)));
function walk(dir, ext, out = []) { if (!fs.existsSync(dir)) return out; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, ext, out);
else if (e.name.endsWith(ext)) out.push(p); }
return out; }
console.log('── ① 生命周期不得重复定义'); const LIFECYCLE = [ 'onLoad', 'onReady', 'onShow', 'onHide', 'onUnload', 'onPullDownRefresh', 'onReachBottom', 'onPageScroll', 'onResize',
'onShareAppMessage', 'onShareTimeline', 'onAddToFavorites', 'onTabItemTap', 'onSaveExitState'
]; const jsFiles = walk(path.join(MINI, 'pages'), '.js')
.concat(walk(path.join(MINI, 'components'), '.js')); let dupFound = 0; for (const f of jsFiles) { const body = stripJs(fs.readFileSync(f, 'utf8')); for (const name of LIFECYCLE) { const hits = [];
const re = new RegExp('^\\s{2,4}(?:async\\s+)?' + name + '\\s*\\([^)]*\\)\\s*\\{', 'gm'); for (const m of body.matchAll(re)) hits.push(body.slice(0, m.index).split('\n').length); if (hits.length > 1) {
bad('① ' + rel(f) + ' 的 ' + name + '() 定义了 ' + hits.length + ' 次（第 ' + hits.join(' / ') + ' 行）—— 后者会静默覆盖前者'); dupFound++; }
}
}
if (!dupFound) ok('① 页面 / 组件里的生命周期都只定义一次（' + jsFiles.length + ' 个文件）'); { const src = stripJs(fs.readFileSync(path.join(MINI, 'pages', 'home', 'index.js'), 'utf8'));
const mut = src + '\nPage({\n  onHide() { /* 变异副本 */ },\n});\n'; const hits = []; for (const m of mut.matchAll(/^\s{2,4}(?:async\s+)?onHide\s*\([^)]*\)\s*\{/gm)) hits.push(m.index);
ok('① 自证：人为塞第二个 onHide 后能被数到 2 次（判据不是恒真空转）', hits.length === 2); }
console.log('\n── ② api 映射必须指向真实存在的 action'); const apiSrc = stripJs(fs.readFileSync(path.join(MINI, 'utils', 'api.js'), 'utf8')); const pairs = [];
for (const m of apiSrc.matchAll(/^\s{2}([A-Za-z_$][\w$]*)\s*:\s*C\(\s*'([^']+)'\s*,\s*'([^']+)'\s*\)/gm)) { pairs.push({ api: m[1], fn: m[2], action: m[3] }); }
for (const m of apiSrc.matchAll(/^\s{2}([A-Za-z_$][\w$]*)\s*:\s*\(\s*[^)]*\)\s*=>\s*req\.call\(\s*'([^']+)'\s*,\s*'([^']+)'/gm)) { pairs.push({ api: m[1], fn: m[2], action: m[3] }); }
ok('② api.js 解析出映射 ' + pairs.length + ' 条（解析不到就直接判失败，防止判据空转）', pairs.length > 100); const cache = {}; const fnSrc = (fn) => { if (cache[fn] === undefined) { const p = path.join(CF, fn, 'index.js');
cache[fn] = fs.existsSync(p) ? fs.readFileSync(p, 'utf8') : null; }
return cache[fn]; }; const hasAction = (src, action) => { const objRe = new RegExp('(^|[\\s{,])[\'"]?' + action + '[\'"]?\\s*:\\s*(\\{|async|function|\\()', 'm');
const ifRe = new RegExp('action\\s*={2,3}\\s*[\'"]' + action + '[\'"]'); return objRe.test(src) || ifRe.test(src); }; let miss = 0; const seen = new Set(); for (const p of pairs) { const key = p.fn + '.' + p.action;
if (seen.has(key)) continue; seen.add(key); const src = fnSrc(p.fn); if (src === null) { bad('② ' + 'cloudfunctions/' + p.fn + ' 不存在（api.' + p.api + '）'); miss++; continue; }
if (!hasAction(src, p.action)) { bad('② ' + p.fn + ' 里没有 action「' + p.action + '」（api.' + p.api + '）—— 调用会得到「未知操作」'); miss++; }
}
if (!miss) ok('② ' + seen.size + ' 条映射全部能在对应云函数里找到 handler'); ok('② 自证：hasAction 对不存在的名字返回 false', hasAction(fnSrc('fee') || '', 'definitelyNotAnAction') === false
&& hasAction(fnSrc('fee') || '', 'addExpense') === true); console.log(''); console.log('通过=' + pass + ' 失败=' + fail); if (fail) process.exit(1);
  }],
  ["check-cron-triggers", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const strip = (s) => s
.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
.replace(/(^|[^:])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length)); const CFG = 'cloudfunctions/cron-weekly/config.json'; const IDX = 'cloudfunctions/cron-weekly/index.js'; const EXPECT = {
weekly: '0 0 20 * * 0 *', daily: '0 0 6 * * * *', remind: '0 0 21 * * * *', remindAM: '0 0 7 * * * *'
}; const src = { cfg: read(CFG), idx: read(IDX) }; let bad = 0; const ok = (m) => console.log('PASS  ' + m); const fail = (m) => { bad += 1; console.log('FAIL  ' + m); }; const chk = (c, m) => (c ? ok(m) : fail(m));
function judge(o) { o = o || {}; const cIdx = strip(o.idx != null ? o.idx : src.idx); let n = 0; const push = (x) => { if (!x) n += 1; }; const notes = []; let cfg = null;
try { cfg = JSON.parse(o.cfg != null ? o.cfg : src.cfg); } catch (e) { cfg = null; }
push(!!cfg); if (cfg) { const tg = cfg.triggers || []; push(tg.length === Object.keys(EXPECT).length); if (tg.length !== Object.keys(EXPECT).length) {
notes.push('triggers 数量=' + tg.length + '（期望 ' + Object.keys(EXPECT).length + '）'); }
Object.keys(EXPECT).forEach((name) => { const hit = tg.find((t) => t && t.name === name); push(!!hit); if (!hit) { notes.push('缺触发器 ' + name + ' ⇒ 下次部署会把它从线上覆盖掉'); return; }
push(String(hit.config) === EXPECT[name]); if (String(hit.config) !== EXPECT[name]) { notes.push(name + ' cron=' + hit.config + '（线上是 ' + EXPECT[name] + '）'); }
push(hit.type === 'timer'); }); }
['weekly', 'daily', 'remind', 'remindAM'].forEach((name) => { push(new RegExp("trigger === '" + name + "'").test(cIdx)); }); push(/hourlyJobs\(pool\)/.test(cIdx));
push(/result\.attachmentAudit = await hourlyJobs\(pool\)/.test(cIdx)); push(/const rmode = String\(process\.env\.REMIND_MODE \|\| 'evening'\);/.test(cIdx)); push(/rmode === 'morning' \|\| rmode === 'both'/.test(cIdx));
push(/skipped: true, reason: 'REMIND_MODE='/.test(cIdx)); const amBranch = /trigger === 'remindAM'\) \{([\s\S]*?)\n    \} else/.exec(cIdx); push(!!amBranch); if (amBranch) push(/REMIND_MODE/.test(amBranch[1]));
push(/const templateId = process\.env\.TEMPLATE_REMIND;/.test(cIdx)); if (n > 0 && notes.length) notes.forEach((s) => console.log('      · ' + s)); return n; }
console.log('── cron-weekly 触发器与额度优化'); const n0 = judge(); console.log(n0 === 0 ? 'PASS  全部判据通过' : 'FAIL  ' + n0 + ' 条判据未通过'); if (n0 !== 0) bad += 1; console.log(''); console.log('── 变异自证（内存副本，不落盘）'); const MUT = [ {
name: 'M1 删掉 remindAM 触发器（**这就是线上即将发生的事**：下次部署会覆盖掉 07:00 提醒）', apply: () => { const c = JSON.parse(src.cfg); c.triggers = c.triggers.filter((t) => t.name !== 'remindAM'); return { cfg: JSON.stringify(c, null, 2) }; }
}, {
    name: 'M2 weekly 的 cron 写回 `SUN`（本地写法，云端实为 `0`，整体覆盖后可能解析失败）',
apply: () => ({ cfg: src.cfg.replace('"0 0 20 * * 0 *"', '"0 0 20 * * SUN *"') })
}, { name: 'M3 去掉额度开关（恢复成两条都发 ⇒ 额度需求回到每天 2 个，优化等于没做）', apply: () => ({ idx: src.idx.replace(
/const rmode = String\(process\.env\.REMIND_MODE \|\| 'evening'\);\s*\n\s*if \(rmode === 'morning' \|\| rmode === 'both'\) \{\s*\n\s*result\.remindAM = await remindDuty\(pool, 'today'\);\s*\n\s*\} else \{[\s\S]*?\n\s*\}/,
"result.remindAM = await remindDuty(pool, 'today');"
)
})
}
]; let caught = 0; MUT.forEach((c) => { if (judge() !== 0) { fail('变异「' + c.name + '」跑之前基线就不为 0 ⇒ 判据与实现已漂移，先修判据'); bad += 1; return; }
let over = {}; try { over = c.apply(); } catch (e) { fail('变异「' + c.name + '」构造失败：' + e.message); bad += 1; return; }
const touched = Object.keys(src).some((k) => over[k] && over[k] !== src[k]); if (!touched) { fail('变异「' + c.name + '」**没有真的改到源码**（锚点失效）⇒ 先修锚点'); bad += 1; return; }
let n; try { n = judge(over); } catch (e) { fail('变异「' + c.name + '」跑挂了：' + e.message); bad += 1; return; }
if (n > 0) { ok('变异「' + c.name + '」被门禁抓到（' + n + ' 条判据翻红）'); caught += 1; }
else { fail('变异「' + c.name + '」**没被抓到** —— 判据失效'); bad += 1; }
}); if (caught === MUT.length) ok(MUT.length + '/' + MUT.length + ' 条变异全部被抓'); console.log(''); if (bad) { console.log('[FAIL] ' + bad + ' 项未通过'); process.exit(1); }
console.log('[PASS] cron-weekly 触发器 / 额度优化门禁全部通过');
  }],
  ["check-danger-confirm", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const stripJs = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1'); const stripXml = (s) => s.replace(/<!--[\s\S]*?-->/g, '');
let failed = 0;
function check(cond, msg) { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) failed += 1; }
const F = { dutyJs: 'miniprogram/pages/duty/index.js', dutyWxml: 'miniprogram/pages/duty/index.wxml', dutyJson: 'miniprogram/pages/duty/index.json'
}; const SRC = {}; Object.keys(F).forEach((k) => { SRC[k] = read(F[k]); });
function methodBody(js, name) { const re = new RegExp('\\n  ' + name + '\\('); const hm = re.exec(js); if (!hm) return ''; const rest = js.slice(hm.index); const next = rest.slice(1).search(/\n {2}[a-zA-Z_$][\w$]*\(/);
return next < 0 ? rest : rest.slice(0, next + 1); }
const DUTY_ACTS = [ { handler: 'onClear', act: 'clearDuty' }, { handler: 'onSpClear', act: 'clearSpeech' }, { handler: 'onUnpublish', act: 'unpublishDuty' }, { handler: 'onSpUnpublish', act: 'unpublishSpeech' }
];
function evalAll(s) { const j = stripJs(s.dutyJs); const w = stripXml(s.dutyWxml); const json = s.dutyJson; const handlersOk = DUTY_ACTS.every((x) => { const body = methodBody(j, x.handler); if (!body) return false;
const opens = /this\.onDanger\(/.test(body) && new RegExp("act:\\s*'" + x.act + "'").test(body); const noApi = !/api\.(scheduleClear|speechClear|scheduleUnpublish|speechPublish)\s*\(/.test(body);
const noNative = !/wx\.showModal|confirmStrict|util\.confirm\(/.test(body); return opens && noApi && noNative; }); const cfgBlock = j.slice(j.indexOf('DANGER_ACTIONS:'), j.indexOf('  onDanger(e)'));
const cfgOk = DUTY_ACTS.every((x) => new RegExp('(^|\\n)\\s{4}' + x.act + ':\\s*\\{').test(cfgBlock)); const runHasApi =
/clearDuty:[\s\S]*?run\(that\)[\s\S]*?api\.scheduleClear\s*\(/.test(cfgBlock) &&
/clearSpeech:[\s\S]*?run\(that\)[\s\S]*?api\.speechClear\s*\(/.test(cfgBlock) &&
/unpublishDuty:[\s\S]*?run\(that\)[\s\S]*?api\.scheduleUnpublish\s*\(/.test(cfgBlock) &&
/unpublishSpeech:[\s\S]*?run\(that\)[\s\S]*?api\.speechPublish\s*\(/.test(cfgBlock); const textOk =
/删除后不可恢复/.test(cfgBlock) &&
/全班将看不到/.test(cfgBlock) &&
/进度会回滚/.test(cfgBlock); const dialogBind = /<dialog[\s\S]*?show="\{\{dangerShow\}\}"[\s\S]*?bind:confirm="onDangerConfirm"[\s\S]*?bind:cancel="onDangerCancel"/.test(w);
const registered = /"dialog"\s*:\s*"\.\.\/\.\.\/components\/dialog\/index"/.test(json); const confirmRoutes = /onDangerConfirm\(\)\s*\{[\s\S]*?this\.DANGER_ACTIONS\[act\][\s\S]*?cfg\.run\(this\)/.test(j);
const pagesRoot = path.join(ROOT, 'miniprogram/pages'); const bare = []; const CONFIRM = /onDanger|confirmStrict|util\.confirm\(|wx\.showModal|Show\s*:\s*true|show\s*=\s*\{\{/;
const DANGEROUS_NAME = /^(onClear|onDelete|onDeleteClass|onDeleteCourse|onDeleteElective|onUnbind|onStaffUnbind|onStaffDelete|onRemoveMember|onToggleStatus|onUnpublish|onSpUnpublish|onFeeDeleteConfirm|onHolidayDel|onWithdraw|onReject|onSwapCancel|onRecycleClear|onClearAll|onRevertTap|onLeaveCancelTap|onHistDelete|onPendingAgree|onPendingReject|onSwapAgree|onSwapReject)$/;
const mpAll = require('./lib/mp-paths').allAppPages(fs.readFileSync(path.join(ROOT, 'miniprogram/app.json'), 'utf8'));
mpAll.forEach((p) => { const jp = path.join(ROOT, 'miniprogram', p + '.js'); if (!fs.existsSync(jp)) return; const d = p.split('/')[1];
const src = stripJs(fs.readFileSync(jp, 'utf8')); const re = /\n  ([a-zA-Z_$][\w$]*)\(/g; let m; while ((m = re.exec(src))) { const name = m[1]; if (!DANGEROUS_NAME.test(name)) continue;
if (/Confirm$/.test(name)) continue; const rest = src.slice(m.index); const nx = rest.slice(1).search(/\n {2}[a-zA-Z_$][\w$]*\(/); const body = nx < 0 ? rest : rest.slice(0, nx + 1);
if (/api\.[a-zA-Z]+\s*\(/.test(body) && !CONFIRM.test(body)) bare.push(d + '.' + name); }
}); return { handlersOk, cfgOk, runHasApi, textOk, dialogBind, registered, confirmRoutes, noBare: bare.length === 0, bare: bare
}; }
const S = evalAll(SRC); console.log('\n── ① 值日页四处危险 handler'); check(S.handlersOk, '清空/撤回四处 handler 只开弹窗、不直接发请求、不用原生弹窗'); check(S.cfgOk, 'DANGER_ACTIONS 四个动作条目齐备'); check(S.runHasApi, '真实请求只在确认后的 run 里执行');
console.log('\n── ② 文案与接线'); check(S.textOk, '文案讲清不可恢复 / 全班可见性 / 进度回滚'); check(S.dialogBind, 'wxml 站内 dialog 绑定 confirm/cancel'); check(S.registered, 'duty/index.json 注册 dialog 组件');
check(S.confirmRoutes, 'onDangerConfirm 按 act 分派'); console.log('\n── ③ 全站裸奔扫描'); check(S.noBare, '无「危险 handler 直接发请求且无确认」的入口' + (S.bare.length ? '：' + S.bare.join(', ') : '')); console.log('\n── ④ 变异自证（改坏 → 判据必须翻红）');
const MUT = [ { name: '清空值日直接发请求（绕过确认）', probe: 'handlersOk', file: 'dutyJs', from: "  onClear() { this.onDanger({ currentTarget: { dataset: { act: 'clearDuty' } } }); },",
to: "  onClear() { api.scheduleClear({ week: this.data.week }); }," }, { name: '撤回演讲发布直接发请求', probe: 'handlersOk', file: 'dutyJs',
from: "  onSpUnpublish() { this.onDanger({ currentTarget: { dataset: { act: 'unpublishSpeech' } } }); },", to: "  onSpUnpublish() { api.speechPublish({ week: this.data.week, status: 'DRAFT' }); }," },
{ name: '删掉清空值日的 DANGER_ACTIONS 条目', probe: 'cfgOk', file: 'dutyJs', from: '    clearDuty: {', to: '    _clearDuty: {' }, { name: '文案删空（用户看不懂后果）', probe: 'textOk', file: 'dutyJs',
apply: (src) => src.replace(/删除后不可恢复/g, '确定吗') }, { name: 'wxml 去掉 dialog 绑定', probe: 'dialogBind', file: 'dutyWxml', from: 'bind:confirm="onDangerConfirm"', to: 'bind:confirm="noop"' },
{ name: 'json 反注册 dialog', probe: 'registered', file: 'dutyJson', from: '"dialog": "../../components/dialog/index",', to: '' }, { name: '确认回调不分派 act', probe: 'confirmRoutes', file: 'dutyJs',
from: '    if (cfg && cfg.run) cfg.run(this);', to: '    /* dropped */' }
]; MUT.forEach((mu) => { const src = SRC[mu.file]; if (!mu.apply && src.indexOf(mu.from) < 0) { console.log('  ✗ 变异「' + mu.name + '」锚点没命中'); failed += 1; return; }
const nextSrc = mu.apply ? mu.apply(src) : src.replace(mu.from, mu.to); if (nextSrc === src) { console.log('  ✗ 变异「' + mu.name + '」未改变源码'); failed += 1; return; }
const next = Object.assign({}, SRC, { [mu.file]: nextSrc }); check(evalAll(next)[mu.probe] === false, '变异被抓：' + mu.name); }); console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ 危险按钮二次确认检查全部通过'));
process.exit(failed ? 1 : 0);
  }],
  ["check-impersonate-guard", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/^\s*\/\/.*$/gm, ' '); let failed = 0;
function ok(msg) { console.log('PASS  ' + msg); }
function bad(msg) { failed += 1; console.log('FAIL  ' + msg); }
function chk(cond, msg) { if (cond) ok(msg); else bad(msg); }
function braceBlock(src, from) { const s = src.indexOf('{', from); if (s < 0) return null; let depth = 0; for (let i = s; i < src.length; i += 1) { if (src[i] === '{') depth += 1; else if (src[i] === '}') { depth -= 1;
if (!depth) return src.slice(s + 1, i); }
}
return null; }
function bodyOf(src, nameRe) { const m = nameRe.exec(src); if (!m) return null; return braceBlock(src, m.index + m[0].length - 1); }
const TABS = [ { key: 'home', label: '首页', json: 'miniprogram/pages/home/index.json' }, { key: 'tt', label: '课表', json: 'miniprogram/pages/timetable/index.json' },
{ key: 'duty', label: '值日', json: 'miniprogram/pages/duty/index.json' }, { key: 'mine', label: '我的', json: 'miniprogram/pages/mine/index.json' }
];
function audit(s) { const p = []; const wxmlOf = { home: s.homeWxml, tt: s.ttWxml, duty: s.dutyWxml, mine: s.mineWxml }; const jsOf = { home: s.homeJs, tt: s.ttJs, duty: s.dutyJs, mine: s.mineJs };
const jsonOf = { home: s.homeJson, tt: s.ttJson, duty: s.dutyJson, mine: s.mineJson }; TABS.forEach(({ key, label }) => { const wxml = wxmlOf[key]; if (!/impersonateBanner/.test(wxml)) {
p.push(label + '：没有渲染「模拟中」横幅（离开「我的」页就完全无感知）'); return; }
if (!/<notice-bar[\s\S]{0,240}?type="danger"[\s\S]{0,240}?text="\{\{impersonateBanner\}\}"[\s\S]{0,240}?btnText="恢复本人"/.test(wxml)) { p.push(label + '：横幅不是 danger 醒目样式，或缺 text/btnText（护栏不够醒目 = 等于没加）'); }
if (!/bind:action="onRecoverSelf"/.test(wxml)) { p.push(label + '：横幅没接 bind:action="onRecoverSelf"，「恢复本人」点了没反应'); }
const bi = wxml.indexOf('impersonateBanner'); const si = wxml.indexOf('<spring-scroll'); if (si >= 0 && bi > si) { p.push(label + '：横幅落在 spring-scroll 之内（会被 .ss-content 的 transform 建包含块、还会跟着内容滚走）'); }
}); TABS.forEach(({ key, label }) => { if (!/"notice-bar"\s*:/.test(jsonOf[key])) { p.push(label + '：index.json 没注册 notice-bar 组件（横幅会静默不渲染）'); }
}); { const homeApply = bodyOf(strip(s.homeJs), /_\s*applyIdentity\s*\([^)]*\)\s*\{/); if (!homeApply || !/impersonate\.sync\s*\(\s*this\s*\)/.test(homeApply)) {
p.push('首页：_applyIdentity 里没有 impersonate.sync(this)（登录晚到时横幅不会出现）'); }
['tt', 'duty'].forEach((key) => { const label = key === 'tt' ? '课表' : '值日'; const apply = bodyOf(strip(jsOf[key]), /applyAuth\s*=\s*\([^)]*\)\s*=>\s*\{/)
|| bodyOf(strip(jsOf[key]), /applyAuth\s*\([^)]*\)\s*\{/); if (!apply || !/impersonate\.sync\s*\(\s*this\s*\)/.test(apply)) { p.push(label + '：applyAuth 里没有 impersonate.sync(this)（app.ready() 补套身份时横幅不会出现）'); }
}); const mineJs = strip(s.mineJs); const mineOnShow = bodyOf(mineJs, /onShow\s*\([^)]*\)\s*\{/) || ''; const mineAfter = bodyOf(mineJs, /_\s*afterSwitch\s*\([^)]*\)\s*\{/) || '';
if (!/impersonate\.bannerText\s*\(\s*\)/.test(mineOnShow)) { p.push('我的：onShow 没有 impersonate.bannerText()，切回来横幅不刷新'); }
if (!/impersonate\.bannerText\s*\(\s*\)/.test(mineAfter)) { p.push('我的：_afterSwitch 没有 impersonate.bannerText()，刚切换完横幅不出现'); }
if (/onSwitchBack/.test(s.mineJs) || /点此恢复本人/.test(s.mineWxml)) { p.push('我的：卡片里还留着第二个「恢复本人」入口，与顶部横幅重复'); }
}
{ const rec = bodyOf(strip(s.impersonate), /function\s+recover\s*\([^)]*\)\s*\{/); if (!rec) { p.push('utils/impersonate.js 缺 recover()'); } else {
if (!/memberId\s*:\s*0/.test(rec)) p.push('recover() 没有传 memberId: 0（清不掉 impersonation 映射）'); if (!/refreshAuth\s*\(/.test(rec)) p.push('recover() 没有刷新登录态（globalData.switched 仍为 true）');
if (!/reLaunch\s*\(/.test(rec)) p.push('recover() 不是 reLaunch：模拟态切走后权限/可见范围整体变了，原地补丁会漏页面'); }
if (!/function\s+bannerText\s*\(/.test(s.impersonate) || !/g\.switched/.test(s.impersonate)) { p.push('utils/impersonate.js 的 bannerText() 没有读 globalData.switched（横幅永远不出现）'); }
}
{ const sw = bodyOf(strip(s.auth), /switchAccount\s*:\s*\{/); if (!sw || !/ctx\.realMember/.test(sw)) { p.push('auth.switchAccount 不再用 ctx.realMember 鉴权：切到测试账号后会被模拟身份的权限锁死、切不回来'); }
if (!/FROM\s+impersonation\s+WHERE\s+openid\s*=\s*\?/.test(s.guard)) { p.push('guard.getContext 的 impersonation 查询不再按调用者 openid 键：会波及目标账号本人（真人在用会串号）'); }
}
return p; }
console.log('── 「切换测试账号」模拟态护栏体检'); const SRC = { homeWxml: read('miniprogram/pages/home/index.wxml'), homeJs: read('miniprogram/pages/home/index.js'), ttWxml: read('miniprogram/pages/timetable/index.wxml'),
ttJs: read('miniprogram/pages/timetable/index.js'), dutyWxml: read('miniprogram/pages/duty/index.wxml'), dutyJs: read('miniprogram/pages/duty/index.js'), mineWxml: read('miniprogram/pages/mine/index.wxml'),
mineJs: read('miniprogram/pages/mine/index.js'), impersonate: read('miniprogram/utils/impersonate.js'), auth: read('cloudfunctions/auth/index.js'), guard: read('cloudfunctions/common/guard.js'),
homeJson: read('miniprogram/pages/home/index.json'), ttJson: read('miniprogram/pages/timetable/index.json'), dutyJson: read('miniprogram/pages/duty/index.json'), mineJson: read('miniprogram/pages/mine/index.json')
}; const problems = audit(SRC); if (problems.length) problems.forEach(x => bad(x)); else ok('① 4 个 tab 页（首页/课表/值日/我的）都渲染 danger 横幅 + 「恢复本人」'); if (!problems.length) ok('② 4 页 json 都注册了 notice-bar 组件');
if (!problems.length) ok('③ 横幅在身份套用处同步（登录晚到也补上）'); if (!problems.length) ok('④ 横幅在 spring-scroll 之外（不被 transform 包含块吞掉、不跟着滚）'); if (!problems.length) ok('⑤ recover() = 清 impersonation → refreshAuth → reLaunch');
if (!problems.length) ok('⑥ switchAccount 用 realMember 鉴权 + impersonation 按调用者 openid 键'); console.log('\n── 自证：拆掉任一环必被抓（变异必抓 + 好样本不误报）'); { chk(audit(SRC).length === 0, '好样本：现有源码无问题（不误报）');
const m1 = Object.assign({}, SRC, { dutyWxml: SRC.dutyWxml.replace(/<notice-bar[\s\S]*?bind:action="onRecoverSelf"\s*\/>/, '')
}); chk(m1.dutyWxml !== SRC.dutyWxml && audit(m1).length > 0, '变异 1：值日页摘掉横幅 → 被抓住'); const m2 = Object.assign({}, SRC, { ttJs: SRC.ttJs.replace('impersonate.sync(this);', '')
}); chk(m2.ttJs !== SRC.ttJs && audit(m2).length > 0, '变异 2：课表页 applyAuth 不同步横幅 → 被抓住'); const m3 = Object.assign({}, SRC, { homeWxml: '<spring-scroll class="x">' + SRC.homeWxml });
chk(audit(m3).length > 0, '变异 3：横幅落进 spring-scroll 之内 → 被抓住'); const m4 = Object.assign({}, SRC, { mineJson: SRC.mineJson.replace(/"notice-bar"\s*:\s*"[^"]*"\s*,?/, '') });
chk(m4.mineJson !== SRC.mineJson && audit(m4).length > 0, '变异 4：我的页漏注册 notice-bar → 被抓住'); const m5 = Object.assign({}, SRC, { impersonate: SRC.impersonate.replace(/wx\.reLaunch\([^)]*\);/, '// noop')
}); chk(m5.impersonate !== SRC.impersonate && audit(m5).length > 0, '变异 5：recover() 不再 reLaunch → 被抓住'); const m6 = Object.assign({}, SRC, { auth: SRC.auth.replace('const me = ctx.realMember;', 'const me = ctx.member;')
}); chk(m6.auth !== SRC.auth && audit(m6).length > 0, '变异 6：switchAccount 用 ctx.member 鉴权 → 被抓住'); const m7 = Object.assign({}, SRC, {
guard: SRC.guard.replace(/FROM impersonation WHERE openid = \?/g, 'FROM impersonation WHERE member_id = ?')
}); chk(m7.guard !== SRC.guard && audit(m7).length > 0, '变异 7：impersonation 查询不再按 openid 键 → 被抓住'); }
console.log('\n' + (failed ? `✗ ${failed} 项未通过` : '✓ 模拟态护栏体检全部通过'));
process.exit(failed ? 1 : 0);
  }],
  ["check-inline-style-join", async (fs, path, ROOT, console, process, E) => {
const MINI = path.join(ROOT, 'miniprogram'); let bad = 0; const ok = (m) => console.log('PASS  ' + m); const fail = (m) => { bad++; console.log('FAIL  ' + m); };
function walk(dir, out) { fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => { const f = path.join(dir, e.name); if (e.isDirectory()) { if (e.name !== 'node_modules') walk(f, out); }
else if (e.name.endsWith('.wxml')) out.push(f); }); return out; }
const read = (p) => fs.readFileSync(p, 'utf8');
function styleAttrs(src) { const out = []; const re = /style\s*=\s*"([^"]*)"/g; let m; while ((m = re.exec(src))) out.push(m[1]); return out; }
console.log('── ① 全仓 WXML：`\'}}{{` 形态（三元空串收尾 + 紧接插值 = 缺分隔符）');
const BAD_JOIN = /'?\s*\}\}\s*\{\{/; const files = walk(MINI, []).filter(f => fs.existsSync(f)); let scanned = 0; const hits = []; files.forEach((f) => { styleAttrs(read(f)).forEach((v) => { scanned++;
if (/'?\}\}\{\{/.test(v) || /''\}\}\s*\{\{/.test(v)) hits.push(path.relative(ROOT, f) + ' → ' + v); }); }); if (!scanned) fail('没有扫到任何 style 属性 —— 文件遍历或正则有误（防空转）');
else if (hits.length) hits.forEach(h => fail('内联 style 拼接缺分隔符：' + h));
else ok('扫过 ' + scanned + ' 个内联 style，未发现 `\'}}{{` 形态');
console.log('\n── ② bottom-sheet：{{capStyle}} 前必须紧邻 `;`');
const SHEET = path.join(MINI, 'components', 'bottom-sheet', 'index.wxml'); const sheetSrc = read(SHEET); const panel = /class="sheet-panel[^"]*"\s+style="([^"]*)"/.exec(sheetSrc);
if (!panel) fail('没找到 sheet-panel 的 style 属性（正则失配）'); else { const v = panel[1]; if (!/\{\{capStyle\}\}/.test(v)) fail('sheet-panel 的 style 里没有 {{capStyle}}（胶囊上限丢了？）');
  else if (/;\s*\{\{capStyle\}\}/.test(v)) ok('{{capStyle}} 前有 `;`（height 与 max-height 不会粘连）');
  else fail('{{capStyle}} 前缺少 `;` —— 会拼成 `height:1040rpxmax-height:…`，整条声明被丢弃');
if (!/\{\{height\s*\?/.test(v)) fail('sheet-panel 的 style 里没有 height 插值（模板被改写？）'); }
console.log('\n── ③ 自证（内存变异 + 好样本 + 注释不误判）'); const mutated = sheetSrc.replace(/;\s*\{\{capStyle\}\}/, '{{capStyle}}'); const mv = /class="sheet-panel[^"]*"\s+style="([^"]*)"/.exec(mutated);
if (mv && !/;\s*\{\{capStyle\}\}/.test(mv[1])) ok('变异（删掉 `;`）→ ② 的判据会判死');
else fail('变异自证失败：删掉 `;` 后判据仍然放行（判据被削弱）');
const good = 'style="border-radius:24rpx;{{a ? \'x:1px;\' : \'\'}};{{b}}"'; if (!/'?\}\}\{\{/.test(styleAttrs(good)[0]) && /;\s*\{\{b\}\}/.test(styleAttrs(good)[0])) ok('好样本（有分隔符）→ 不误报'); else fail('好样本被误报');
const withComment = '<!-- height:1040rpxmax-height:calc(100vh - 68px); -->\n<view style="width:{{w}}rpx"></view>';
if (styleAttrs(withComment).length === 1 && !/'?\}\}\{\{/.test(styleAttrs(withComment)[0])) ok('注释里的坏样本不被误判（只扫 style 属性）'); else fail('注释内容被当成 style 属性扫描了'); console.log('');
if (bad) { console.log('[FAIL] ' + bad + ' 项未通过'); process.exit(1); }
console.log('[PASS] 内联 style 拼接体检通过');
  }],
  ["check-jiaoshi-label", async (fs, path, ROOT, console, process, E) => {
let failed = 0; const ok = m => console.log('  ✓ ' + m); const bad = m => { failed++; console.log('  ✗ ' + m); }; const chk = (c, m) => (c ? ok(m) : bad(m));
// ① 正向：13 处用户可见文案必须是「主教室」（两处啰嗦标签按 1.0.9.54 自然口径润色）
const CASES = [ ['cloudfunctions/cron-weekly/index.js', '值日（18点前主教室）', 'cron 日程提醒正文'],
['miniprogram/pages/duty/index.wxml', '（18:10 打扫的房间，留空显示', '值日页主教室说明'], ['miniprogram/pages/duty/index.wxml', '已配过主教室课次的天不会重复建', '值日页主教室提示'],
['cloudfunctions/admin-web/lib/mod-duty.js', "kind === 'CLEAN' ? '主教室'", '后台值日记录默认课次名'], ['cloudfunctions/admin-web/lib/mod-swap.js', "kind === 'CLEAN' ? '主教室'", '后台换班记录默认课次名'],
['cloudfunctions/admin-web/public/app.js', "'不含主教室'", '后台概览统计说明'], ['cloudfunctions/admin-web/public/app.js', "['CLEAN', '主教室']", '后台课次类型下拉'], ['cloudfunctions/admin-web/public/app.js', "stat('主教室课次'", '后台班级规模统计'],
['cloudfunctions/admin-web/public/app.js', '主教室（值日按此房间，如 410）', '后台主教室表单标签'], ['cloudfunctions/admin-web/public/app.js', '主教室排第几节', '后台帮助文案'], ['cloudfunctions/course/index.js', '仅主教室行不会导入', '课程导入错误提示'],
['cloudfunctions/schedule/index.js', '主教室按轮转补齐', '排班原因说明']
];
// ② 反向：同一批位置一律不得回退为「助教室」或旧词「保洁」（精确上下文，不动无关注释）
const NO_STALE = [
['cloudfunctions/cron-weekly/index.js', '值日（18点前助教室）', 'cron 日程提醒正文'], ['cloudfunctions/cron-weekly/index.js', '18点前保洁', 'cron 日程提醒正文'],
['miniprogram/pages/duty/index.wxml', '值日助教室（{{aiCleaningPlan.length}}', '值日页 AI 计划标题'], ['miniprogram/pages/duty/index.wxml', '>值日保洁（', '值日页 AI 计划标题'],
/* 2026-12-23：值日一键生成预览确认区（含「值日主教室（{{aiCleaningPlan.length}}」标题）已按用户要求移除，
 * 反向锁钉死不回退；「主教室」用词口径由下方其余 12 处正向断言继续承载。 */
['miniprogram/pages/duty/index.wxml', '值日主教室（{{aiCleaningPlan.length}}', '值日页 AI 计划预览标题（已移除）'],
['miniprogram/pages/duty/index.wxml', '（18:10 助教室的房间，留空显示', '值日页主教室说明'], ['miniprogram/pages/duty/index.wxml', '已配过助教室课次的天不会重复建', '值日页主教室提示'],
['cloudfunctions/admin-web/lib/mod-duty.js', "kind === 'CLEAN' ? '助教室'", '后台值日记录默认课次名'], ['cloudfunctions/admin-web/lib/mod-swap.js', "kind === 'CLEAN' ? '助教室'", '后台换班记录默认课次名'],
['cloudfunctions/admin-web/public/app.js', "'不含助教室'", '后台概览统计说明'], ['cloudfunctions/admin-web/public/app.js', "'不含保洁'", '后台概览统计说明'],
['cloudfunctions/admin-web/public/app.js', "['CLEAN', '助教室']", '后台课次类型下拉'], ['cloudfunctions/admin-web/public/app.js', "stat('助教室课次'", '后台班级规模统计'],
['cloudfunctions/admin-web/public/app.js', '主教室（助教室值日按此房间', '后台主教室表单标签'], ['cloudfunctions/admin-web/public/app.js', '助教室排第几节', '后台帮助文案'],
['cloudfunctions/course/index.js', '仅助教室行不会导入', '课程导入错误提示'], ['cloudfunctions/course/index.js', '仅保洁行不会导入', '课程导入错误提示'],
['cloudfunctions/schedule/index.js', '助教室按轮转补齐', '排班原因说明'], ['cloudfunctions/schedule/index.js', '保洁按轮转补齐', '排班原因说明']
];
const files = [...new Set([...CASES, ...NO_STALE].map(c => c[0]))]; const SRC = {}; files.forEach(f => { SRC[f] = fs.readFileSync(path.join(ROOT, f), 'utf8'); });
const judge = (S) => { let n = 0; CASES.forEach(([f, needle]) => { if (!(S[f] || '').includes(needle)) n++; }); NO_STALE.forEach(([f, stale]) => { if ((S[f] || '').includes(stale)) n++; }); return n; };
console.log('── ① 用户可见文案已改「主教室」'); CASES.forEach(([f, needle, label]) => chk(SRC[f].includes(needle), label + '（' + f + '）'));
console.log('── ② 这些位置不再残留「助教室 / 保洁」（精确上下文，不动注释）'); NO_STALE.forEach(([f, stale, label]) => chk(!SRC[f].includes(stale), label + ' 不含残留文案「' + stale + '」'));
console.log('── ③ 变异自证：任一处回退为「助教室 / 保洁 / 啰嗦标签」必须翻红');
const MUT = [
['cron 正文回退助教室', 'cloudfunctions/cron-weekly/index.js', '值日（18点前主教室）', '值日（18点前助教室）'],
['后台下拉回退助教室', 'cloudfunctions/admin-web/public/app.js', "['CLEAN', '主教室']", "['CLEAN', '助教室']"],
['后台表单标签回退啰嗦', 'cloudfunctions/admin-web/public/app.js', '主教室（值日按此房间，如 410）', '主教室（主教室值日按此房间，如 410）'],
['值日页说明回退助教室', 'miniprogram/pages/duty/index.wxml', '（18:10 打扫的房间，留空显示', '（18:10 助教室的房间，留空显示'],
['值日页提示回退保洁', 'miniprogram/pages/duty/index.wxml', '已配过主教室课次的天不会重复建', '已配过保洁课次的天不会重复建'],
['值日 AI 计划预览标题复原', 'miniprogram/pages/duty/index.wxml', '<view class="ai">', '<view class="ai"><view class="ai-result">值日主教室（{{aiCleaningPlan.length}}']
]; let caught = 0;
MUT.forEach(([name, f, from, to]) => { if (!SRC[f].includes(from)) { bad('变异「' + name + '」锚点失效（判据漂移）'); return; }
const X = Object.assign({}, SRC, { [f]: SRC[f].split(from).join(to) }); if (X[f] === SRC[f]) { bad('变异「' + name + '」未改到源码'); return; }
if (judge(X) > 0) { ok('变异「' + name + '」被抓到'); caught++; } else bad('变异「' + name + '」没被抓到 —— 判据失效'); });
if (caught !== MUT.length) failed++;
console.log(failed === 0
? '\nOK · 用户可见文案统一「主教室」门禁通过（含 ' + MUT.length + ' 组变异自证）'
: '\nFAIL · 文案门禁 ' + failed + ' 项未通过'); process.exit(failed === 0 ? 0 : 1);
  }],
  ["check-perf", async (fs, path, ROOT, console, process, E) => {
const MINI = path.join(ROOT, 'miniprogram'); let failed = 0; const ok = (m) => console.log('PASS  ' + m); const bad = (m) => { failed += 1; console.log('FAIL  ' + m); };
const read = (rel) => fs.readFileSync(path.join(MINI, rel), 'utf8');
function stripComments(src, kind) { let s = src.replace(/\/\*[\s\S]*?\*\//g, ''); if (kind === 'wxml') s = s.replace(/<!--[\s\S]*?-->/g, ''); else s = s.replace(/^\s*\/\/.*$/gm, ''); return s; }
function indexAfter(src, anchor, needle) { const i = src.indexOf(anchor); if (i < 0) return -1; const j = src.indexOf(needle, i); return j < 0 ? -1 : j - i; }
console.log('--- R1 tabBar 乐观选中与按下反馈 ---'); { const js = stripComments(read('custom-tab-bar/index.js'), 'js'); const wxml = stripComments(read('custom-tab-bar/index.wxml'), 'wxml');
const wxss = stripComments(read('custom-tab-bar/index.wxss'), 'css'); const aSet = indexAfter(js, 'onChange(e)', 'setData({ active: index'); const aSw = indexAfter(js, 'onChange(e)', 'wx.switchTab(');
if (aSet > 0 && aSw > 0 && aSet < aSw) ok('onChange 先乐观 setData({active}) 再 switchTab（点下去图标立刻就亮）'); else bad('onChange 未做到「先乐观选中再切页」（顺序反了 = 空窗期仍然没有反馈）');
if (/_syncActiveFromRoute\s*\(\)/.test(js) && /fail\s*:/.test(js)) { ok('switchTab fail 分支回退选中态（不会让图标停在一个没打开的页上）'); } else bad('switchTab 缺少 fail 分支 / 未回退选中态');
if (/curRoute\s*&&\s*curRoute\s*===\s*item\.url/.test(js)) ok('同页守卫走「真实路由」而非组件内部 active'); else bad('同页守卫不是基于真实路由（active 脱节时会静默失效）'); if (/hover-class="tab-item-hover"/.test(wxml) && /hover-start-time="0"/.test(wxml)) {
ok('tabBar 项配了 hover-class + hover-start-time=0（按下立刻有反馈）'); } else bad('tabBar 项缺按下反馈（hover-class / hover-start-time）'); if (/\.tab-item-hover\s*\{/.test(wxss)) ok('hover 样式已定义');
else bad('hover-class="tab-item-hover" 没有对应样式（按下不会有任何变化）'); }
console.log(''); console.log('--- R2 导航关键路径上的同步 IPC ---'); { const app = stripComments(read('app.js'), 'js'); if (/navMetrics\s*\(\)/.test(app) && /sheetMetrics\s*\(\)/.test(app)) {
ok('app.js 提供 navMetrics() / sheetMetrics()（度量算一次、全局缓存）'); } else bad('app.js 缺 navMetrics() / sheetMetrics()'); if (/mb\s*&&\s*mb\.left\s*>\s*0/.test(app) && /if\s*\(valid\)\s*g\._navMetrics\s*=/.test(app)) {
ok('navMetrics 仅在拿到有效胶囊位置时才缓存（不会把 0 锁死）'); } else bad('navMetrics 未做「有效才缓存」保护（过早调用会把 padRight=0 固化）'); const targets = [ { rel: 'components/nav-bar/index.js', fn: 'navMetrics' },
{ rel: 'components/bottom-sheet/index.js', fn: 'sheetMetrics' }
]; targets.forEach((t) => { const src = stripComments(read(t.rel), 'js'); const syncCalls = [ ['wx.getMenuButtonBoundingClientRect(', /wx\.getMenuButtonBoundingClientRect\(/],
['wx.getWindowInfo(', /wx\.getWindowInfo\(/], ['wx.getSystemInfoSync(', /wx\.getSystemInfoSync\(/]
].filter(x => x[1].test(src)).map(x => x[0]); const viaApp = new RegExp('app\\.' + t.fn + '\\(').test(src); const skipsSame = /===\s*this\.data\.|this\.data\.[A-Za-z]+\s*===/.test(src);
if (!syncCalls.length && viaApp) ok(t.rel + '：不再自己调同步 API，改走 app.' + t.fn + '()'); else if (!viaApp) bad(t.rel + '：没有走 app.' + t.fn + '()（度量仍在各实例里各算一遍）');
else bad(t.rel + '：attached 里仍有同步跨线程调用 ' + syncCalls.join(' / ')); if (skipsSame) ok(t.rel + '：值相同则跳过 setData（省掉一次二次渲染）'); else bad(t.rel + '：没有「值相同不 setData」的判断'); }); { const FORBIDDEN = [
['wx.getWindowInfo(', /wx\.getWindowInfo\(\s*\)?/], ['wx.getSystemInfoSync(', /wx\.getSystemInfoSync\(\s*\)?/], ['wx.getMenuButtonBoundingClientRect(', /wx\.getMenuButtonBoundingClientRect\(\s*\)?/]
]; targets.concat([{ rel: 'components/nav-bar/index.js', fn: 'navMetrics' }])
.filter((v, i, arr) => arr.findIndex((x) => x.rel === v.rel) === i)
.forEach((t) => { const src = stripComments(read(t.rel), 'js'); const hits = FORBIDDEN.filter((f) => f[1].test(src)).map((f) => f[0]); if (!hits.length) {
ok(t.rel + '：全文无同步度量 API（连 methods 里也没有—— 加动效要窗口尺寸请走 app.' + t.fn + '()'); } else { bad(t.rel + '：methods 里仍有同步度量 API ' + hits.join(' / ')
+ ' —— 需要窗口尺寸请让 app.' + t.fn + '() 多带一个字段，不要在组件里自己取'); }
}); const appRaw = read('app.js'); const navM = (appRaw.match(/navMetrics\s*\(\)\s*\{[\s\S]*?\n  \}/) || [''])[0]; if (/windowWidth/.test(navM) && /windowHeight/.test(navM)) {
ok('app.navMetrics() 带出 windowWidth / windowHeight（组件要窗口尺寸有正规出口，不必自己同步取）'); } else bad('app.navMetrics() 没有带出 windowWidth / windowHeight —— 组件会为了拿尺寸去调同步 API');
const mutated = stripComments(read('components/nav-bar/index.js'), 'js')
.replace('_centerX() {', '_centerX() { const _w = wx.getWindowInfo().windowWidth;'); const mutantHits = FORBIDDEN.filter((f) => f[1].test(mutated)).map((f) => f[0]);
if (mutated !== stripComments(read('components/nav-bar/index.js'), 'js') && mutantHits.length) { ok('自证：methods 里塞回 wx.getWindowInfo() 会被 R2b 抓到（' + mutantHits.join(' / ') + '）');
} else bad('自证失败：methods 里塞回同步 API 没被抓到 ⇒ R2b 判据是装饰品'); }
const setTabSrc = (app.match(/setTabBar\s*\(index\)\s*\{[\s\S]*?\n  \}/) || [''])[0]; if (/getCurrentPages\(\)/.test(setTabSrc) && /cur\.getTabBar\(\)/.test(setTabSrc)) {
ok('app.setTabBar 从「当前页」取 tabBar（App 实例上没有 getTabBar，用 this.getTabBar() 会静默空转）'); } else bad('app.setTabBar 没走 getCurrentPages() 取当前页的 tabBar（会静默空转，选中态不同步）');
if (!/typeof\s+this\.getTabBar/.test(setTabSrc)) ok('app.setTabBar 没有误用 this.getTabBar'); else bad('app.setTabBar 仍在使用 this.getTabBar —— App 实例上该方法不存在，恒为 false');
if (/tb\.syncActive\s*\(index\)/.test(setTabSrc) && !/tb\.data\.active\s*===\s*index/.test(setTabSrc)) { ok('app.setTabBar 无条件委托 syncActive（同值跳过下沉到组件：旧守卫会吃掉跨页指示器交接 → 指示器瞬移）');
} else bad('app.setTabBar 仍在用「active 同值就跳过」当守卫 —— 它会吃掉跨页指示器交接，指示器只能瞬移'); { const tbJs = stripComments(read('custom-tab-bar/index.js'), 'js');
const syncBody = (tbJs.match(/syncActive\s*\(index\)\s*\{[\s\S]*?\n    \}/) || [''])[0]; if (/this\.data\.active\s*===\s*index/.test(syncBody) && /indLeft/.test(syncBody)) {
ok('syncActive 自带「状态已一致则不 setData」判重（跨页交接之外仍省掉二次渲染）'); } else bad('syncActive 没有判重 —— 每次 onShow 都会白 setData 一次'); }
const tabKeys = (JSON.parse(read('app.json')).tabBar.list || [])
.map((it) => String(it.pagePath || '').replace(/^pages\//, '').replace(/\/index$/, '')); tabKeys.forEach((p, i) => { const src = stripComments(read('pages/' + p + '/index.js'), 'js');
const usesApi = new RegExp('app\\.setTabBar\\(' + i + '\\)').test(src); const legacy = /getTabBar\(\)\.setData\(\{\s*active/.test(src); if (usesApi && !legacy) ok('pages/' + p + ' 用 app.setTabBar(' + i + ') 同步选中态');
else bad('pages/' + p + ' 未统一走 app.setTabBar(' + i + ')'
+ (legacy ? '（仍有 getTabBar().setData({active}) 旧写法）' : '')); }); }
console.log(''); console.log('--- R3 数据页「有内容就不退回骨架」 ---'); { const mp = require('./lib/mp-paths'); const pages = ['home', 'duty', 'manual']; pages.forEach((p) => { const src = stripComments(read(mp.pageRel(p, 'index.js')), 'js');
const unconditional = /load\s*\([^)]*\)\s*\{\s*this\.setData\(\{\s*loading:\s*true/.test(src); const definesFlag = /const hasContent\s*=/.test(src); const guarded = definesFlag && (
/loading:\s*!\s*hasContent/.test(src)
|| /if\s*\(\s*!\s*hasContent\s*\)/.test(src)
|| /if\s*\(\s*hasContent\s*\)/.test(src)
); if (!unconditional && guarded) ok('pages/' + p + '：load() 先判 hasContent，有内容则保持内容并静默刷新'); else if (unconditional) bad('pages/' + p + '：load() 仍然无条件 loading: true（每次进页都会闪骨架）');
else bad('pages/' + p + '：没有 hasContent 守卫'); }); const duty = stripComments(read('pages/duty/index.js'), 'js'); const applyBlock = /_applyWeek\(wk\)\s*\{([\s\S]*?)\n {2}\},/.exec(duty);
if (/onWeekChange\(e\)\s*\{[\s\S]{0,500}?_applyWeek/.test(duty)
&& applyBlock && /this\._hasData\s*=\s*false/.test(applyBlock[1])) { ok('值日页换周时（onWeekChange → _applyWeek）重置 _hasData（不会用上一周名单冒充本周）'); } else bad('值日页换周未重置 _hasData（会显示上一周的内容）');
const manual = stripComments(read('pkg-manage/manual/index.js'), 'js'); if (/require\('\.\.\/\.\.\/utils\/mem'\)/.test(manual) && /mem\.read\(key\)/.test(manual) && /mem\.write\(key,\s*r\)/.test(manual)) {
ok('手动排班页走 utils/mem 内存缓存（二级页销毁后仍能立刻渲染上次内容）'); } else bad('手动排班页没有接内存缓存（再进必然重等一次云函数）'); if (/mem\.keys\.manual\(this\.data\.week\)/.test(manual)) { ok('手动排班缓存键走 mem.keys.manual(week)（带周次，跨周自动失效）');
} else bad('手动排班缓存键没走 mem.keys.manual(week)（可能拿上周名单冒充本周，或与预热不同源）'); }
console.log(''); console.log('--- R4 utils/mem.js ---'); { const memSrc = stripComments(read('utils/mem.js'), 'js');
const hasApi = /function read\(/.test(memSrc) && /function write\(/.test(memSrc) && /function clear\(/.test(memSrc); const onGlobal = /app\.globalData/.test(memSrc);
const noStorage = !/setStorageSync|setStorage\(/.test(memSrc); if (hasApi && onGlobal) ok('utils/mem.js 提供 read/write/clear，挂在 app.globalData 上'); else bad('utils/mem.js 接口不全或没有挂在 app.globalData 上');
if (noStorage) ok('utils/mem.js 不落 storage（班务数据不在本地留副本）'); else bad('utils/mem.js 写了 storage（与 utils/notice.js 的策略不一致）'); }
console.log(''); console.log('--- R5 按下反馈样式 ---'); { const appCss = stripComments(read('app.wxss'), 'css'); const mineWxml = stripComments(read('pages/mine/index.wxml'), 'wxml');
if (/\.tap-hover\s*\{/.test(appCss)) ok('app.wxss 定义了全局 .tap-hover'); else bad('app.wxss 缺 .tap-hover（hover-class 指过去没有样式）'); const rows = (mineWxml.match(/class="mn-row"/g) || []).length;
const hooked = (mineWxml.match(/class="mn-row"\s+hover-class="tap-hover"/g) || []).length; if (rows > 0 && rows === hooked) ok('「我的」页 ' + rows + ' 个入口行全部带按下反馈'); else bad('「我的」页入口行按下反馈漏了：' + hooked + '/' + rows); }
console.log(''); console.log('--- 自证 ---'); { const badTabJs = 'onChange(e) { wx.switchTab({ url: x }); this.setData({ active: index }); }';
const badOrder = indexAfter(badTabJs, 'onChange(e)', 'setData({ active: index })')
> indexAfter(badTabJs, 'onChange(e)', 'wx.switchTab('); if (badOrder) ok('自证：「先 switchTab 再选中」的样本会被判为问题'); else bad('自证失败：顺序写反的样本没被识别'); const badLoad = 'load() { this.setData({ loading: true, failed: false }); }';
const caught = /load\s*\([^)]*\)\s*\{\s*this\.setData\(\{\s*loading:\s*true/.test(badLoad); if (caught) ok('自证：无条件 loading: true 的样本会被抓到'); else bad('自证失败：无条件骨架的样本没被抓到');
const badSheet = 'attached() { const w = wx.getWindowInfo(); this.setData({ w }); }'; const sheetCaught = /wx\.getWindowInfo\(/.test(badSheet); if (sheetCaught) ok('自证：组件里自带 wx.getWindowInfo() 的样本会被抓到');
else bad('自证失败：同步 IPC 的样本没被抓到'); }
console.log(''); console.log('--- R6 写操作后作废缓存 ---'); { const MUT = /api\.schedule(Generate|Publish|Unpublish|Clear|AiApply|AddManual|Reassign|Remove)\(/g; const LOOKBACK = 600;
const mp6 = require('./lib/mp-paths'); [['duty', '_invalidateManual'], ['manual', '_invalidateDuty']].forEach(([p, fn]) => { const src = stripComments(read(mp6.pageRel(p, 'index.js')), 'js'); const hits = []; let m; MUT.lastIndex = 0;
while ((m = MUT.exec(src))) { const before = src.slice(Math.max(0, m.index - LOOKBACK), m.index); if (!/(mem\.(clear|invalidateSchedule)\(|_invalidate(Manual|Duty)\()/.test(before)) hits.push(m[1]); }
if (!hits.length) ok('pages/' + p + '：所有改动值日表的写操作都先作废了缓存'); else bad('pages/' + p + '：这些写操作没有作废缓存 → ' + hits.join(' / ')); if (new RegExp(fn + '\\(\\)').test(src)) ok('pages/' + p + ' 定义了 ' + fn + '()');
else bad('pages/' + p + ' 缺 ' + fn + '()'); }); const memSrc = stripComments(read('utils/mem.js'), 'js'); if (/function invalidateSchedule[\s\S]{0,260}keys\.duty\(week\)[\s\S]{0,120}keys\.manual\(week\)/.test(memSrc)) {
ok('mem.invalidateSchedule 同时作废值日页与手动排班页两个键'); } else bad('mem.invalidateSchedule 没有把两个键都作废（会留下一个旧名单）'); const duty = stripComments(read('pages/duty/index.js'), 'js');
if (/onSheetChanged\(\)\s*\{\s*this\._invalidateManual\(\)/.test(duty)) { ok('duty-sheet 的 changed 事件汇流处也作了作废（换人 / 请假不会被漏掉）'); } else bad('onSheetChanged 没有作废手动排班页的缓存（换人 / 请假后会看到旧名单）'); }
console.log(''); console.log('--- R7 Tab 数据预热 ---'); { const app = stripComments(read('app.js'), 'js'); if (/_prefetchTabs\s*\(\)/.test(app) && /this\._prefetchTabs\(\)/.test(app)) {
ok('登录成功后调用 _prefetchTabs()（把冷启动等待挪到用户还在首页的时候）'); } else bad('登录成功后没有预热 Tab 数据'); if (/api\.scheduleListWeek\(/.test(app) && /mem\.keys\.duty\(/.test(app)) { ok('预热的是值日页那一次 schedule.listWeek（课表本地渲染、我的无骨架，都不需要）');
} else bad('预热目标不是值日页数据（要么没预热，要么预热了不需要预热的页）'); if (/\.catch\(\(\)\s*=>\s*\{\s*\}\)/.test(app) || /\.catch\(\(\)\s*=>\s*\{\}\).*$/m.test(app)) { ok('预热失败被吞掉（纯优化，不能影响启动）'); } else bad('预热没有吞掉失败（可能把启动搞挂）');
const memSrc = stripComments(read('utils/mem.js'), 'js'); const keyUsers = ['app.js', 'pages/duty/index.js', 'pkg-manage/manual/index.js']; const rawKeys = keyUsers.filter((rel) => { const s = stripComments(read(rel), 'js');
return /'duty:'\s*\+|'manual:'\s*\+|"duty:"\s*\+|"manual:"\s*\+/.test(s); }); if (/keys\s*=\s*\{/.test(memSrc) && !rawKeys.length) { ok('缓存键只在 utils/mem 的 keys 里定义（页面 / 预热都引用同一套）');
} else bad('有地方自己拼缓存键（' + (rawKeys.join(', ') || 'keys 未定义') + '）→ 预热会写过、页面读不到'); }
console.log(''); if (failed) { console.log('❌ ' + failed + ' 项不通过'); process.exit(1); }
console.log('✅ 导航延迟相关不变量检查全部通过');
  }],
  ["check-positions-sync", async (fs, path, ROOT, console, process, E) => {
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8'); let failed = 0; const ok = m => console.log('  ✓ ' + m); const bad = m => { failed++; console.log('  ✗ ' + m); };
function extractPositions(src, label) { const m = /const\s+POSITIONS\s*=\s*\[([\s\S]*?)\]/.exec(src); if (!m) return null; const list = (m[1].match(/'([^']*)'/g) || []).map(s => s.slice(1, -1));
if (!list.length) { bad(label + ' 的 POSITIONS 解析为空'); return null; }
return list; }
console.log('── ① 前后端职位清单逐字一致'); const beSrc = read('cloudfunctions/member/index.js'); const feSrc = read('miniprogram/utils/util.js'); const be = extractPositions(beSrc, 'cloudfunctions/member');
const fe = extractPositions(feSrc, 'utils/util.js'); if (!be) bad('cloudfunctions/member/index.js 找不到 POSITIONS'); if (!fe) bad('miniprogram/utils/util.js 找不到 POSITIONS'); if (be && fe) {
if (be.length === fe.length && be.every((x, i) => x === fe[i])) { ok('两份清单一致（' + be.length + ' 项：' + be.join(' / ') + '）'); } else { bad('职位清单不一致！\n      后端: ' + be.join(' / ') + '\n      前端: ' + fe.join(' / ')); }
const EXPECT = ['班长兼团支书', '副班长', '学习委员', '生活委员', '组织宣传委员', '文体委员', '心理委员']; if (be && EXPECT.every((x, i) => be[i] === x) && be.length === EXPECT.length) { ok('与库内实际职位口径一致'); } else if (be) {
bad('与库内实际职位口径不一致（期望 ' + EXPECT.join(' / ') + '）'); }
}
console.log('\n── ② 前端不得再各写一份职位字面量'); [['miniprogram/pkg-manage/roster/index.js', 'posList']].forEach(([p, name]) => { const s = read(p); if (/util\.POSITIONS/.test(s)) ok(p + ' 复用 util.POSITIONS');
else bad(p + ' 没有使用 util.POSITIONS（职位清单禁止在本页硬编码）'); const literal = /\[[^\]]*'班长兼团支书'[^\]]*\]/.test(s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')); if (literal) bad(p + ' 仍存在职位字面量数组（应改为 util.POSITIONS）');
else ok(p + ' 无硬编码职位数组（' + name + '）'); }); console.log('\n── ③ member.setPosition 存在且带保护');
function braceBlockOf(src, anchor) { const i = src.indexOf(anchor); if (i < 0) return ''; const open = i + anchor.length - 1; if (src[open] !== '{') return ''; let depth = 0; for (let k = open; k < src.length; k++) {
if (src[k] === '{') depth++; else if (src[k] === '}') { depth--; if (depth === 0) return src.slice(open, k + 1); }
}
return ''; }
function judgeGrant(src) { const out = []; const blk = braceBlockOf(src, '\n  setPosition: {'); if (!blk) { out.push('route'); return out; }
if (!/requireSuperOrCounselor\(ctx\)/.test(blk)) out.push('base-tier'); if (!/guard\.isGrantedPosition\(\s*position\s*\)/.test(blk)) out.push('grant-new');
if (!/guard\.isGrantedPosition\(\s*t\.position\s*\)/.test(blk)) out.push('grant-target'); if (!/guard\.requirePositionGrant\(\s*ctx\s*\)/.test(blk)) out.push('grant-only-super');
const gi = blk.indexOf('isGrantedPosition'); const ui = blk.indexOf('UPDATE member SET role'); if (gi < 0 || ui < 0 || gi > ui) out.push('order'); return out; }
const grantFails = judgeGrant(beSrc); const grantOk = code => !grantFails.includes(code); if (grantOk('route')) ok('member 有 setPosition 路由'); else bad('member 缺少 setPosition 路由');
if (/position\s*&&\s*POSITIONS\.indexOf\(position\)\s*<\s*0/.test(beSrc)) ok('setPosition 校验职位是否在枚举内'); else bad('setPosition 没有校验职位枚举'); if (/is_super\s*===\s*1\)\s*throw/.test(beSrc)) ok('setPosition 拒绝修改超级管理员');
else bad('setPosition 缺少「不改超管」保护'); if (/group_tag\s*===\s*'X'\)\s*throw/.test(beSrc)) ok('setPosition 拒绝修改辅导员'); else bad('setPosition 缺少「不改辅导员」保护'); if (grantOk('base-tier')) ok('setPosition 基础权限为超管 + 辅导员');
else bad('setPosition 基础权限校验缺失（requireSuperOrCounselor 须在函数体内）'); if (grantOk('grant-new')) ok('setPosition 对新职位取授予权校验'); else bad('setPosition 缺授予权：新职位是授权职位时未走 isGrantedPosition');
if (grantOk('grant-target')) ok('setPosition 对「目标当前职位」也取授予权校验（堵撤职后门）'); else bad('setPosition 只看新职位 → 辅导员可把已有生活委员改掉（间接撤权后门）'); if (grantOk('grant-only-super')) ok('授权职位（生活委员 / 班长兼团支书）仅超管可授予');
else bad('授权职位授予权未收紧到超管（requirePositionGrant 缺失）'); if (grantOk('order')) ok('授予权校验在写库之前'); else bad('授予权校验晚于写库（先更新再校验 = 后门仍可通）'); console.log('\n── ④ 变异自证（判据真的能抓到回归吗）');
if (grantFails.length === 0) ok('真实源码零失败（好样本不误报）'); else bad('真实源码被判红 → 判据写错了：' + grantFails.join(', ')); const once = (src, from, to) => { const i = src.indexOf(from); if (i < 0) return null;
return src.slice(0, i) + to + src.slice(i + from.length); }; const onceIn = (anchor, from, to) => { const s = beSrc.indexOf(anchor); if (s < 0) return null; const head = beSrc.slice(0, s); const tail = beSrc.slice(s);
if (tail.indexOf(from) < 0) return null; return head + tail.replace(from, to); }; const POS_ANCHOR = '\n  setPosition: {'; const MUT = [ ['grant-target', '删掉「目标当前职位」判定（复原撤职后门）',
onceIn(POS_ANCHOR, ' || guard.isGrantedPosition(t.position)', '')], ['grant-only-super', '把授予权校验摘掉（辅导员即可任命生活委员）', onceIn(POS_ANCHOR, 'guard.requirePositionGrant(ctx);', ';')], ['grant-new', '新职位不再判授权职位',
onceIn(POS_ANCHOR, 'guard.isGrantedPosition(position) || ', '')], ['base-tier', '基础权限校验被整段删除', onceIn(POS_ANCHOR, 'requireSuperOrCounselor(ctx);', ';')], ]; MUT.forEach(([code, label, mutated]) => {
if (mutated === null) { bad('自证：[' + code + '] 变异锚点未命中（源码已变，需同步判据）'); return; }
const f = judgeGrant(mutated); if (f.includes(code)) ok('自证：' + label + ' → 判据翻红 ✓'); else bad('自证：' + label + ' 竟未翻红（期望 ' + code + '，实得 [' + f.join(',') + ']）'); }); console.log('');
if (failed) { console.log('❌ 失败 ' + failed + ' 项'); process.exit(1); }
console.log('OK · 职位清单同步校验通过');
  }],
  ["check-remote-config", async (fs, path, ROOT, console, process, E) => {
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8'); let failed = 0; const ok = m => console.log('  ✓ ' + m); const bad = m => { failed++; console.log('  ✗ ' + m); };
const has = (s, re, msg) => (re.test(s) ? ok(msg) : bad(msg)); console.log('── ① 云函数 config.get（公开读 app_config）'); let cfgSrc; try { cfgSrc = read('cloudfunctions/config/index.js'); }
catch (e) { bad('cloudfunctions/config/index.js 不存在'); cfgSrc = ''; }
if (cfgSrc) { has(cfgSrc, /'SELECT k, v FROM '\s*\+\s*TABLE/, 'config 从 app_config 表读取 k,v（SELECT … + TABLE）'); has(cfgSrc, /TABLE\s*=\s*'app_config'/, "config 的 TABLE 常量 = 'app_config'");
has(cfgSrc, /auth:\s*null/, 'config.get 路由 auth: null（公开读，不绑身份）'); has(cfgSrc, /get:\s*\{/, 'config 定义了 get action'); has(cfgSrc, /exports\.main\s*=/, 'config 导出 main（exports.main）');
has(cfgSrc, /items\[r\.k\]\s*=\s*decodeValue\(r\.v\)/, 'config 把每行拼成 {k:v} 返回'); }
console.log('\n── ② 前端 remote-config.js 封装'); let rcSrc; try { rcSrc = read('miniprogram/utils/remote-config.js'); }
catch (e) { bad('miniprogram/utils/remote-config.js 不存在'); rcSrc = ''; }
if (rcSrc) { has(rcSrc, /module\.exports\s*=\s*\{\s*loadRemoteConfig,\s*getRemote/, '导出 loadRemoteConfig + getRemote'); has(rcSrc, /STORAGE_KEY\s*=\s*'app\.remoteConfig'/, '用 storage 缓存（键 app.remoteConfig）');
has(rcSrc, /api\.configGet\(\{\},\s*\{\s*toast:\s*false\s*\}\)/, 'loadRemoteConfig 调 api.configGet'); has(rcSrc, /writeCache\(items\)/, '拉取成功后写入缓存'); }
console.log('\n── ③ api.js 登记 configGet'); const apiSrc = read('miniprogram/utils/api.js'); has(apiSrc, /configGet:\s*C\('config',\s*'get'\)/, "api.js 登记 configGet: C('config','get')"); console.log('\n── ④ app.js 接入');
const appSrc = read('miniprogram/app.js'); has(appSrc, /require\('\.\/utils\/remote-config'\)/, 'app.js require remote-config'); has(appSrc, /function pullRemoteConfig\(\)/, 'app.js 定义 pullRemoteConfig');
has(appSrc, /pullRemoteConfig\(\)/, 'app.js 调用 pullRemoteConfig（启动 / 回前台）'); const pullCount = (appSrc.match(/pullRemoteConfig\(\)/g) || []).length; if (pullCount >= 2) ok('pullRemoteConfig 至少两处调用（onLaunch + onShow）');
else bad('pullRemoteConfig 调用点不足（期望 ≥2，实际 ' + pullCount + '）'); console.log('\n── ⑤ 首页消费方已下线（homeBanner / 作业播报均不渲染）'); const homeJs = read('miniprogram/pages/home/index.js');
const homeWxml = read('miniprogram/pages/home/index.wxml'); const homeWxss = read('miniprogram/pages/home/index.wxss'); if (!/require\('\.\.\/\.\.\/utils\/remote-config'\)/.test(homeJs)) {
ok('首页已不 require remote-config（不再消费 homeBanner）'); } else { bad('首页仍在 require remote-config —— 静态欢迎语会与顶部内容抢同一个位置，删掉'); }
if (!/\{\{homeBanner\}\}/.test(homeWxml)) { ok('首页 wxml 不再渲染 homeBanner（静态欢迎语已下线）'); } else { bad('首页 wxml 仍在渲染 homeBanner —— 那是被替换掉的静态欢迎语'); }
if (!/class="home-feed/.test(homeWxml)) ok('首页 wxml 不再有作业播报条 .home-feed'); else bad('首页 wxml 仍有作业播报条（功能已下线）'); if (!/api\.homeworkFeed\(/.test(homeJs)) ok('首页不再调用 api.homeworkFeed'); else bad('首页仍在拉作业播报数据（云函数已删除）');
if (!/\.home-feed[\s-]/.test(homeWxss)) ok('home wxss 不再定义 .home-feed 系列样式'); else bad('home wxss 仍有作业播报样式残留'); console.log('\n── ⑥ cloudbaserc.json 部署登记'); let rc; try { rc = JSON.parse(read('cloudbaserc.json')); }
catch (e) { bad('cloudbaserc.json 非合法 JSON'); rc = { functions: [] }; }
const cfgFn = (rc.functions || []).find(f => f.name === 'config'); if (!cfgFn) bad('cloudbaserc.json 未登记 config 函数'); else { ok('cloudbaserc.json 已登记 config 函数');
if (cfgFn.vpc && cfgFn.vpc.vpcId) ok('config 含 vpc（' + cfgFn.vpc.vpcId + '）⇒ 可连库'); else bad('config 缺少 vpc 配置（无法连生产库）'); if (cfgFn.runtime === 'Nodejs18.15') ok('config runtime = Nodejs18.15');
else bad('config runtime 异常：' + cfgFn.runtime); }
console.log(''); if (failed) { console.log('❌ 失败 ' + failed + ' 项'); process.exit(1); }
console.log('OK · 远程配置下发（config 云函数 + remote-config 封装）校验通过');
  }],
  ["check-segmented", async (fs, path, ROOT, console, process, E) => {
const MINI = path.join(ROOT, 'miniprogram'); const COMP = path.join(MINI, 'components', 'segmented'); let failed = 0; const ok = (m) => console.log('PASS  ' + m);
const bad = (m) => { failed += 1; console.log('FAIL  ' + m); };
function walk(dir, out, ext) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) { if (e.name === 'node_modules') continue; walk(p, out, ext);
} else if (e.name.endsWith(ext)) { out.push(p); }
}
return out; }
const rel = (p) => path.relative(ROOT, p).replace(/\\/g, '/'); console.log('--- ① segmented 组件的事件契约 ---'); const compJs = fs.readFileSync(path.join(COMP, 'index.js'), 'utf8'); const emits = [];
const emitRe = /triggerEvent\(\s*'([^']+)'\s*,\s*\{([^}]*)\}/g; let m; while ((m = emitRe.exec(compJs))) emits.push({ name: m[1], payload: m[2] }); if (!emits.length) { bad('segmented 组件里找不到任何 triggerEvent —— 组件被改坏了？');
} else { emits.forEach((e) => { const hasKey = /\bkey\b/.test(e.payload); const hasValue = /\bvalue\b/.test(e.payload); if (e.name === 'change' && hasKey && !hasValue) {
      ok(`emit '${e.name}' payload = {${e.payload.trim()}}（只有 key，符合契约）`);
} else {
      bad(`emit '${e.name}' payload = {${e.payload.trim()}} —— change 事件必须只带 { key }`);
}
}); }
function stripComments(src) { return String(src || '').replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ' ')); }
function findSegmentedTags(src) { const out = []; const re = /<segmented\b([\s\S]*?)\/?>/g; const clean = stripComments(src); let x; while ((x = re.exec(clean))) { const attrs = x[1]; out.push({ attrs,
raw: x[0].replace(/\s+/g, ' ').slice(0, 120), line: src.slice(0, x.index).split(/\r?\n/).length
}); }
return out; }
function extractMethodBody(src, name) { const re = new RegExp('(^|[^\\w$])' + name.replace(/[$]/g, '\\$&') + '\\s*[:(]'); const hit = re.exec(src); if (!hit) return null;
let i = src.indexOf('{', hit.index + hit[0].length - 1); if (i < 0) { const end = src.indexOf('\n', hit.index); return src.slice(hit.index, end < 0 ? src.length : end); }
let depth = 0; for (let j = i; j < src.length; j += 1) { if (src[j] === '{') depth += 1; else if (src[j] === '}') { depth -= 1; if (depth === 0) return src.slice(i, j + 1); }
}
return src.slice(i); }
const wxmls = walk(MINI, [], '.wxml'); const problemList = []; let tagCount = 0; for (const wxml of wxmls) { const src = fs.readFileSync(wxml, 'utf8'); const tags = findSegmentedTags(src); if (!tags.length) continue;
const jsPath = wxml.replace(/\.wxml$/, '.js'); const pageJs = fs.existsSync(jsPath) ? fs.readFileSync(jsPath, 'utf8') : ''; for (const t of tags) { tagCount += 1; const where = rel(wxml) + ':' + t.line;
const bindM = /bind:change\s*=\s*"([^"]+)"/.exec(t.attrs); if (!bindM) {
      problemList.push(`${where}  这个 <segmented> 没有绑 bind:change（点它不会有任何反应）`);
      bad(`${where} 缺 bind:change  →  ${t.raw}`);
continue; }
const handler = bindM[1].trim(); const body = extractMethodBody(pageJs, handler); if (!body) {
      problemList.push(`${where}  bind:change="${handler}"，但在 ${rel(jsPath)} 里找不到这个方法`);
      bad(`${where} 找不到 handler ${handler}()`);
continue; }
const readsKey = /\.detail\.key\b/.test(body); const readsValue = /\.detail\.value\b/.test(body); if (readsKey && !readsValue) {
      ok(`${where}  bind:change="${handler}" → 读 e.detail.key ✔`);
} else if (readsValue) { bad(
        `${where}  bind:change="${handler}" 读了 e.detail.value —— ` +
        `segmented emit 的是 { key }，会拿到字符串 "undefined"（就是「点了没反应」的根因）`
);
      problemList.push(`${where}  ${handler}() 误读 e.detail.value`);
} else {
      bad(`${where}  bind:change="${handler}" 里看不到 e.detail.key —— 确认一下它怎么取选中值`);
      problemList.push(`${where}  ${handler}() 未使用 e.detail.key`);
}
}
}
if (!tagCount) bad('全项目没有找到任何 <segmented> —— 检查正则是否失效'); console.log('\n--- 自证（故意写错必须报警） ---');
const badSample = `
Page({
  onBadScope(e) {
    const scope = String(e.detail.value);
    this.setData({ noticeScope: scope });
  }
});`;
const badBody = extractMethodBody(badSample, 'onBadScope'); if (!badBody) { bad('自证失败：extractMethodBody 抽不出方法体'); } else if (/\.detail\.value\b/.test(badBody) && !/\.detail\.key\b/.test(badBody)) {
ok('自证：误读 e.detail.value 的 handler 会被抓到'); } else { bad('自证失败：误读 value 的样本没被判成问题'); }
const goodSample = `
Page({
  onGoodScope(e) {
    const key = String((e.detail && e.detail.key) || '');
  }
});`;
const goodBody = extractMethodBody(goodSample, 'onGoodScope'); if (goodBody && /\.detail\.key\b/.test(goodBody)) { ok('自证：读 e.detail.key 的 handler 判为正常'); } else { bad('自证失败：读 key 的样本没被识别'); }
const commentOnly = [
  '<!-- 复用全站 `<segmented>`（与值日页同款） -->',
'<view class="x">hello</view>'
].join('\n'); if (findSegmentedTags(commentOnly).length === 0) { ok('自证：注释里提到的 segmented 不会被当成真标签'); } else { bad('自证失败：注释里的 <segmented> 仍被扫成标签（stripComments 没生效）'); }
const realTag = [ '<!-- 说明：下面这个是真的 -->', '<segmented items="{{a}}" bind:change="onX" />'
].join('\n'); if (findSegmentedTags(realTag).length === 1) { ok('自证：真标签不受 comment stripping 影响（仍扫到 1 处）'); } else { bad('自证失败：真标签被误剥了，findSegmentedTags 扫不到它'); }
console.log(''); console.log('检查 <segmented> 标签 ' + tagCount + ' 处'); if (failed) { console.log('❌ ' + failed + ' 项不通过：'); problemList.forEach((p) => console.log('   · ' + p)); process.exit(1); }
console.log('✅ 全部通过：segmented 的事件契约一致');
  }],
  ["check-tap-layer-zindex", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const WXSS = 'miniprogram/pages/mine/index.wxss'; const WXML = 'miniprogram/pages/mine/index.wxml'; const JS = 'miniprogram/pages/mine/index.js';
const wxss = read(WXSS); const wxml = read(WXML); const js = read(JS);
function btnInner(src) { const m = /<button class="avatar-btn"[^>]*>([\s\S]*?)<\/button>/.exec(src); return m ? m[1] : null; }
function rule(src, sel) { const m = new RegExp(sel.replace(/[.\-:]/g, (c) => '\\' + c) + '\\s*\\{([^}]*)\\}').exec(src); return m ? m[1] : null; }
function checks(vX, vM, vJ) { const out = []; const add = (ok, msg) => out.push({ ok: !!ok, msg }); const btns = vM.match(/<button class="avatar-btn"[^>]*>/g) || []; const inner = btnInner(vM);
const slot = rule(vX, '.avatar-slot'); const btn = rule(vX, '.avatar-btn'); add(/<view class="avatar-slot">/.test(vM), '有 .avatar-slot 定宽槽位（头像贴左的布局锚点）'); add(btns.length === 1, '恰好一个 avatar-btn（多一个就会出现一个幽灵空框）');
add(/<button class="avatar-btn" bindtap="onPickAvatar"/.test(vM), '🔴⚠️⚠️ <button bindtap="onPickAvatar">（点击从相册/拍摄选图设为头像，不再取微信头像）'); add(!/open-type=/.test(btns[0] || ''),
'🔴 avatar-btn 不再用 open-type=chooseAvatar（改为本地选图，避免取微信头像）'); add(inner !== null && inner.trim() === '', '🔴⚠️⚠️ button 必须**留空**——任何子节点都会把按钮重新撑成 ~121rpx 空框');
add(/<image[^>]*class="avatar-img"/.test(vM) && /<view[^>]*class="avatar-fallback"/.test(vM), '头像图 + 姓氏色块回落都在（无头像 / 加载失败不留空）'); add(!/<avatar-tag/.test(vM.split('<!-- 我的申请')[0] || ''),
'🔴 头像位上不用 avatar-tag 自定义组件（本页弹层里照常可用，但别放回头像位）'); add(slot !== null, 'wxss 有 .avatar-slot 规则'); if (slot) { add(/position:\s*relative/.test(slot), '🔴 .avatar-slot 是 relative（否则 absolute 按钮无处可依）');
add(/width:\s*96rpx/.test(slot) && /height:\s*96rpx/.test(slot), '🔴 .avatar-slot 固定 96rpx（头像尺寸 = 点击区，不缩水也不膨胀）'); add(/flex-shrink:\s*0/.test(slot), '⚠️ flex-shrink:0（窄屏下别把头像压扁）'); }
add(btn !== null, 'wxss 有 .avatar-btn 规则'); if (btn) { add(/position:\s*absolute/.test(btn), '🔴⚠️⚠️ .avatar-btn 必须 absolute（回文档流 ⇒ 121rpx 空框 + 头像右移复现）'); add(/left:\s*0/.test(btn) && /top:\s*0/.test(btn), '绝对定位贴槽位左上角');
add(/width:\s*96rpx/.test(btn) && /height:\s*96rpx/.test(btn), '🔴 点击区 96rpx（= 头像尺寸）'); add(/background:\s*transparent/.test(btn), '按钮背景透明'); add(/border:\s*none/.test(btn), '去掉 button 默认边框');
add(/padding:\s*0/.test(btn), '🔴 padding 归零（默认 14px 横向 padding 是空框变宽的直接来源）'); }
add(/\.avatar-btn::after\s*\{[^}]*border:\s*none/.test(vX), '⚠️ 去掉 button::after 默认描边'); add(!/\.avatar-btn\s*\.avatar-(img|fallback)/.test(vX), '⚠️ 头像图/回落块已移出 button，不要再写后代选择器（那是旧结构的残留）');
add(/\.avatar-slot\s+\.avatar-img\s*\{[^}]*width:\s*96rpx[\s\S]*?height:\s*96rpx/.test(vX), '头像图 96rpx 圆形（scoped 在 .avatar-slot 下，避免泄漏进组件）'); const pick = /onPickAvatar\(\)\s*\{([\s\S]*?)\n {2}\},/.exec(vJ);
const pbody = pick ? pick[1] : ''; const up = /_uploadAvatar\(tempPath\)\s*\{([\s\S]*?)\n {2}\},/.exec(vJ); const ubody = up ? up[1] : ''; add(/onPickAvatar\(\)\s*\{/.test(vJ), 'js 有 onPickAvatar');
add(/wx\.chooseMedia/.test(pbody), 'onPickAvatar 调 wx.chooseMedia 选本地图（相册/拍摄）'); add(/this\._uploadAvatar\(tempPath\)/.test(pbody), '选图后调用 _uploadAvatar 存库');
add(/_uploadAvatar\(tempPath\)\s*\{/.test(vJ), 'js 有 _uploadAvatar'); add(/wx\.cloud\.uploadFile/.test(ubody), '上传到云存储（image 组件直接支持 cloud:// 显示）'); add(/api\.updateAvatar\(\{ avatarUrl: fileID \}/.test(ubody),
'🔴 调 api.updateAvatar 存库（字段名 avatarUrl，与后端 auth.updateAvatar 对齐）'); add(/app\.refreshAuth\(\)/.test(ubody), '⚠️ 保存后 refreshAuth()（否则 profile 还是旧头像）');
add(/this\.setData\(\{ profile: app\.globalData\.profile[,}]/.test(ubody), '⚠️ 用 globalData.profile 刷新页面 profile（不刷则 UI 停在旧头像）'); add(/onAvatarImgError\s*\(/.test(vJ), '图片加载失败有兜底处理（onAvatarImgError）');
add(/avatarChar/.test(vJ), '回落字符 avatarChar 由 JS 预计算（WXML 不支持方法调用）'); let auth = ''; try { auth = read('cloudfunctions/auth/index.js'); } catch (e) { auth = ''; }
add(/updateAvatar:\s*\{/.test(auth), '🔴 后端 auth.updateAvatar action 存在（api 打到 auth 函数）'); add(/UPDATE member SET avatar_url = \? WHERE id = \?/.test(auth), '后端真的写库');
add(/avatarUrl: m\.avatar_url \|\| ''/.test(auth), '⚠️ auth.login 回 avatarUrl（refreshAuth 后能拿到新头像）'); return out; }
console.log('── ① 结构 / ② 样式 / ③ 链路 / ④ 后端'); const live = checks(wxss, wxml, js); live.forEach((c) => console.log((c.ok ? 'PASS  ' : 'FAIL  ') + c.msg)); let bad = live.filter((c) => !c.ok).length; console.log('');
console.log('── ⑤ 变异自证：改坏一处必须被抓到（内存副本，不落盘）'); const MUT = [ { name: 'M1 去掉 bindtap="onPickAvatar"（按钮点了没反应）',
apply: () => ({ wxml: wxml.replace('<button class="avatar-btn" bindtap="onPickAvatar">', '<button class="avatar-btn">') })
}, { name: 'M2 去掉 wx.chooseMedia（选不了本地图）', apply: () => ({ js: js.replace('wx.chooseMedia', 'wx.chooseImage') })
}, { name: 'M3 去掉 this._uploadAvatar(tempPath)（选了也不存库）', apply: () => ({ js: js.replace('this._uploadAvatar(tempPath);', 'void tempPath;') })
}, { name: 'M4 .avatar-btn 去掉 position:absolute（回文档流 ⇒ 121rpx 空框复现）', apply: () => ({ wxss: wxss.replace('  position: absolute;\n  left: 0;\n  top: 0;\n  z-index: 2;\n', '  left: 0;\n  top: 0;\n  z-index: 2;\n')
})
}, { name: 'M5 往空 button 里塞 <image>（内容撑大按钮的空框复现）', apply: () => ({ wxml: wxml.replace('bindtap="onPickAvatar"></button>', 'bindtap="onPickAvatar"><image class="avatar-img" src="{{profile.avatarUrl}}" /></button>')
})
}, { name: 'M6 .avatar-slot 去掉 position:relative（绝对按钮失去定位上下文，乱飘压住别处）', apply: () => ({ wxss: wxss.replace('.avatar-slot {\n  position: relative;\n', '.avatar-slot {\n')
})
}
]; let caught = 0; MUT.forEach((c) => { const before = checks(wxss, wxml, js).filter((x) => !x.ok).length; if (before !== 0) { bad += 1; console.log('FAIL  变异「' + c.name + '」跑之前基线就不为 0（' + before + ' 条）—— 判据与实现已漂移');
return; }
let over = {}; try { over = c.apply(); } catch (e) { bad += 1; console.log('FAIL  变异「' + c.name + '」构造失败：' + e.message); return; }
const touched = (over.wxss && over.wxss !== wxss) || (over.wxml && over.wxml !== wxml) || (over.js && over.js !== js); if (!touched) { bad += 1; console.log('FAIL  变异「' + c.name + '」**没有真的改到源码**（锚点失效）⇒ 门禁测的是原文件，先修锚点');
return; }
const n = checks(over.wxss || wxss, over.wxml || wxml, over.js || js).filter((x) => !x.ok).length; if (n > 0) { caught += 1; console.log('PASS  变异「' + c.name + '」被抓到（' + n + ' 条判据翻红）'); }
else { bad += 1; console.log('FAIL  变异「' + c.name + '」**没被抓到** —— 判据失效'); }
}); if (caught === MUT.length) console.log('PASS  ' + MUT.length + '/' + MUT.length + ' 条变异全部被抓'); console.log(''); if (bad) { console.log('[FAIL] ' + bad + ' 项未通过'); process.exit(1); }
console.log('[PASS] 头像点击层体检通过');
  }],
  ["check-ui-polish-10872", async (fs, path, ROOT, console, process, E) => {
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8'); const exists = (p) => fs.existsSync(path.join(ROOT, p)); const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
let failed = 0;
function check(cond, msg) { console.log((cond ? '  ✓ ' : '  ✗ ') + msg); if (!cond) failed += 1; }
const F = { appWxss: 'miniprogram/app.wxss', tabbarWxss: 'miniprogram/custom-tab-bar/index.wxss', sheetWxml: 'miniprogram/components/bottom-sheet/index.wxml', sheetWxss: 'miniprogram/components/bottom-sheet/index.wxss',
candWxml: 'miniprogram/components/duty-sheet/index.wxml', candWxss: 'miniprogram/components/duty-sheet/index.wxss', dutyWxml: 'miniprogram/pages/duty/index.wxml', dutyWxss: 'miniprogram/pages/duty/index.wxss',
dutyJs: 'miniprogram/pages/duty/index.js', appJs: 'miniprogram/app.js', adjustJs: 'cloudfunctions/adjust/index.js', dutyFn: 'cloudfunctions/duty/index.js'
}; const S = {}; Object.keys(F).forEach((k) => { S[k] = exists(F[k]) ? read(F[k]) : ''; });
function evalAll(s) { const app = strip(s.appWxss); const btnBlock = (app.match(/\.btn\s*\{[^}]*backdrop-filter:\s*var\(--glass-blur[^}]*\}/) || [''])[0]; const tabs = strip(s.tabbarWxss);
const tabBlock = (tabs.match(/\.tabbar\s*\{[^}]*\}/) || [''])[0]; const sheetCss = s.sheetWxss; const maskBlock = (sheetCss.match(/\.sheet-mask\s*\{[^}]*\}/) || [''])[0]; const candCss = s.candWxss;
const candGrid = (candCss.match(/\.ds-cand-grid\s*\{[^}]*\}/) || [''])[0]; const candItem = (candCss.match(/\.ds-cand\s*\{[^}]*\}/) || [''])[0]; const dutyCss = s.dutyWxss;
const swapList = (dutyCss.match(/\.sp-swap-list\s*\{[^}]*\}/) || [''])[0]; const spInput = (dutyCss.match(/\.sp-input\s*\{[^}]*\}/) || [''])[0];
const fActions = (dutyCss.match(/\.f-actions\s*\{[^}]*display:\s*flex[^}]*\}/) || [''])[0]; const detailFn = (strip(s.dutyFn).match(/detail:\s*\{[\s\S]*?\n  \},/) || [''])[0];
const prefetch = (strip(s.appJs).match(/_prefetchTabs\(\)\s*\{[\s\S]*?\n  \}/) || [''])[0]; return { btnNoGradient: !/linear-gradient/.test(btnBlock),
btnGlass: /backdrop-filter:\s*var\(--glass-blur/.test(btnBlock) && /background:\s*var\(--glass-bg/.test(btnBlock),
btnBrandText: /color:\s*var\(--brand\)/.test(btnBlock) && /border:\s*1rpx solid var\(--brand-disable\)/.test(btnBlock), strongBlurToken: /--glass-blur-strong:\s*blur\(38px\)/.test(app),
btnFallback: /@supports not \(\(backdrop-filter/.test(app) && /\.btn\s*\{[^}]*background:\s*var\(--brand-light\)/.test(app),
tabGlass: /backdrop-filter:\s*var\(--glass-blur-strong/.test(tabBlock) && /var\(--tabbar-bg/.test(tabBlock),
maskNoPress: !/hover-class="press-shrink"/.test((s.sheetWxml.match(/class="sheet-mask[^"]*"[^>]*>/) || [''])[0])
&& !/data-pressable/.test((s.sheetWxml.match(/<view[^>]*class="sheet-mask[^>]*>/) || [''])[0]), maskRadial: /radial-gradient/.test(maskBlock) && /--bg-mask-soft/.test(maskBlock)
&& /\)\s+0rpx,/.test(maskBlock) && /\)\s+1000rpx\)/.test(maskBlock), maskToken: /--bg-mask-soft:/.test(app), fActionsPad: /padding:\s*0 32rpx/.test(fActions),
dutyGrid: /flex-wrap:\s*wrap/.test(candGrid) && /width:\s*calc\(\(100% - 28rpx\) \/ 3\)/.test(candItem), swapGrid: /flex-wrap:\s*wrap/.test(swapList) && /width:\s*calc\(\(100% - 28rpx\) \/ 3\)/.test(dutyCss),
sortByStudentNo: /ORDER BY student_no/.test(s.adjustJs) && !/ORDER BY duty_count, id/.test(s.adjustJs), detailParallel: /Promise\.all\(\[/.test(detailFn) && /week\.getConfig\(pool, classId\)/.test(detailFn)
&& /week\.loadSessionShifts\(pool, classId\)/.test(detailFn), inputFixed: /height:\s*68rpx/.test(spInput) && /line-height:\s*68rpx/.test(spInput),
prefetchFixed: /this\.globalData \|\| \{\}/.test(prefetch) && !/\bg\.profile\b/.test(prefetch), orphanGone: !exists(F.appWxss) ? false : !exists('miniprogram/pages/my-timetable/index.js')
}; }
const A = evalAll(S); console.log('── ① 按钮玻璃化（A2）'); check(A.btnNoGradient, '全局 .btn 去掉蓝紫粉渐变'); check(A.btnGlass, '.btn 玻璃底 + backdrop 模糊'); check(A.btnBrandText, '.btn 品牌蓝字 + 品牌色细边（主次靠蓝字 vs 灰字）');
check(A.btnFallback, '降级路径里 .btn 有实心兜底（@supports not 双层括号）'); console.log('\n── ② 底栏玻璃增强（A1）'); check(A.strongBlurToken, '新增 --glass-blur-strong: blur(38px) 令牌'); check(A.tabGlass, '底栏用强模糊令牌 + tabbar-bg 玻璃底');
console.log('\n── ③ 遮罩柔化（A3）'); check(A.maskNoPress, '遮罩去掉 press-shrink/data-pressable（灰矩形根因）'); check(A.maskRadial, '遮罩改径向渐变，且色标用 rpx 非百分比（组件渐变铁律）'); check(A.maskToken, '新增 --bg-mask-soft 令牌（深浅各一份）');
check(A.fActionsPad, '.f-actions 补左右 32rpx padding（按钮不再贴边）'); console.log('\n── ④ 换人列表网格 + 排序（B）'); check(A.dutyGrid, '值日换人候选 3 列网格'); check(A.swapGrid, '演讲换人候选 3 列网格');
check(A.sortByStudentNo, '值日候选按学号升序（不再按 duty_count,id）'); console.log('\n── ⑤ 性能（C/E）'); check(A.detailParallel, 'duty/detail 独立查询改 Promise.all 并行');
check(A.prefetchFixed, 'app.js _prefetchTabs 修 g 未定义（改 this.globalData）'); check(A.orphanGone, '删除空壳孤儿页 my-timetable'); console.log('\n── ⑥ 变异自证（改坏 → 判据必须翻红）'); const MUT = [
{ name: '按钮渐变回来', probe: 'btnNoGradient', file: 'appWxss', apply: (x) => x.replace('background: var(--glass-bg-strong);', 'background: linear-gradient(135deg, #7C5CFF 0%, #3370FF 55%, #F472B6 100%);') },
{ name: '遮罩按压态回来（灰矩形）', probe: 'maskNoPress', file: 'sheetWxml',
apply: (x) => x.replace('<view class="sheet-mask {{active ? \'in\' : \'\'}}"', '<view hover-class="press-shrink" data-pressable class="sheet-mask {{active ? \'in\' : \'\'}}"') },
{ name: '遮罩渐变色标改百分比（真机整条丢弃）', probe: 'maskRadial', file: 'sheetWxss', apply: (x) => x.replace('rgba(0,0,0,0.26)) 0rpx, var(--bg-mask, rgba(0,0,0,0.45)) 1000rpx)',
'rgba(0,0,0,0.26)) 0%, var(--bg-mask, rgba(0,0,0,0.45)) 100%)') }, { name: '排序退回混乱口径', probe: 'sortByStudentNo', file: 'adjustJs', from: 'ORDER BY student_no', to: 'ORDER BY duty_count, id' },
{ name: '详情查询退回串行', probe: 'detailParallel', file: 'dutyFn', from: 'await Promise.all([', to: 'await Promise.allSettledMaybe([' }, { name: '预 bug 复原（g 未定义）', probe: 'prefetchFixed', file: 'appJs',
from: 'const gd = this.globalData || {};', to: 'const gd = g || {};' }, { name: '输入框去掉固定行高（又贴顶）', probe: 'inputFixed', file: 'dutyWxss', from: 'height: 68rpx; line-height: 68rpx;', to: 'height: auto;' },
{ name: '按钮间距去掉（又贴边）', probe: 'fActionsPad', file: 'dutyWxss', from: 'padding: 0 32rpx 20rpx;', to: 'padding: 0;' }
]; MUT.forEach((mu) => { const src = S[mu.file]; const next = mu.apply ? mu.apply(src) : src.replace(mu.from, mu.to); if (next === src) { console.log('  ✗ 变异「' + mu.name + '」锚点失配/未改变源码'); failed += 1; return; }
check(evalAll(Object.assign({}, S, { [mu.file]: next }))[mu.probe] === false, '变异被抓：' + mu.name); }); console.log('\n' + (failed ? '✗ ' + failed + ' 项未通过' : '✓ v1.0.8.72 界面打磨与性能检查全部通过')); process.exit(failed ? 1 : 0);
  }],
  ["check-upcoming-privacy", async (fs, path, ROOT, console, process, E) => {
const media = fs.readFileSync(path.join(ROOT, 'cloudfunctions/media/index.js'), 'utf8'); let failed = 0; const ok = m => console.log('  ✓ ' + m); const bad = m => { failed++; console.log('  ✗ ' + m); };
const chk = (c, m) => (c ? ok(m) : bad(m)); const strip = t => t.replace(/\/\*[\s\S]*?\*\//g, '');
function probes(M) { const s = strip(M); const msgList = (/msgList:\s*\{[\s\S]*?\n  \},/.exec(s) || [])[0] || ''; return { titlePrefix: /日程提醒（%/.test(msgList),
guard: /n\.title NOT LIKE '日程提醒（%'\s*OR\s*EXISTS\s*\([\s\S]{0,160}notice_msg_target[\s\S]{0,120}t2\.member_id\s*=\s*\?/.test(msgList), paramOrder: (() => {
const tail = /me\.id,\s*\/\/.*?删除可见性约束[\s\S]{0,120}?me\.id,\s*\/\/.*?日程提醒隐私约束[\s\S]{0,160}?me\.id,\s*\/\/.*?请假待审批[\s\S]{0,160}?me\.id,\s*\/\/.*?请假审批结果[\s\S]{0,80}?\.\.\.\(isDemo/.exec(M); return !!tail; })()
}; }
console.log('── ① 契约：日程提醒仅当事人可见'); const p = probes(media); chk(p.titlePrefix, 'msgList 用「日程提醒（」标题前缀识别个人提醒'); chk(p.guard, 'WHERE 链有独立约束：非提醒放行 / 提醒须 target 含 viewing member');
chk(p.paramOrder, '新增 me.id 参数在 delete 约束之后、bind_time 之前（占位符不错位）'); console.log('── ② 变异自证（改坏必翻红）');
function mutate(src, from, to) { if (src.indexOf(from) < 0) return null; return src.split(from).join(to); }
const mutants = [ { name: '移除日程提醒可见性约束（退回旧行为）', expect: 'guard', build: () => mutate(media, "n.title NOT LIKE '日程提醒（%'", "1 = 1")
}, { name: '日程提醒约束改为恒真（等于没约束）', expect: 'guard', build: () => mutate(media, "n.title NOT LIKE '日程提醒（%' OR EXISTS", "1 = 1 OR EXISTS")
}
]; mutants.forEach(mt => { const badSrc = mt.build(); if (badSrc === null) { bad('变异锚点没命中：' + mt.name); return; }
chk(probes(badSrc)[mt.expect] === false, '变异被抓：' + mt.name); }); console.log(failed === 0
? '\nOK · 日程提醒仅当事人可见门禁通过'
: '\nFAIL · 日程提醒可见性门禁 ' + failed + ' 项未通过'); process.exit(failed === 0 ? 0 : 1);
  }],
  ["check-upcoming-reminder", async (fs, path, ROOT, console, process, E) => {
const read = p => fs.readFileSync(path.join(ROOT, p), 'utf8').replace(/\r\n/g, '\n'); const stripJs = t => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const js = stripJs(read('cloudfunctions/cron-weekly/index.js')); const media = stripJs(read('cloudfunctions/media/index.js'));
function bodyOf(name) { const start = js.indexOf('async function ' + name + '('); if (start < 0) return ''; const end = js.indexOf('\n}', start); return end < 0 ? '' : js.slice(start, end + 2); }
function plainBodyOf(name) { const start = js.indexOf('function ' + name + '('); if (start < 0) return ''; const end = js.indexOf('\n}', start); return end < 0 ? '' : js.slice(start, end + 2); }
function dailyBranch() { const a = js.indexOf("} else if (trigger === 'daily') {"); const b = js.indexOf("} else if (trigger === 'remind') {", a + 1); return (a < 0 || b < 0) ? '' : js.slice(a, b); }
const remind = bodyOf('remindUpcoming'); const valid = bodyOf('upcomingValidItems'); const content = plainBodyOf('upcomingContent'); const daily = dailyBranch();
function buildProbes(S) { const p = {}; p.fnExists = /async function remindUpcoming\(pool\) \{[\s\S]*?\n\}/.test(S.js); p.requireHelper = /require\('\.\/common\/system-notice'\)/.test(S.js) &&
/systemNotice\.writeNotice\(pool/.test(S.remind); p.notSubscribe = !/subscribeMessage\.send/.test(S.remind); p.needAck0 = /needAck:\s*0/.test(S.remind); p.lead3 = /UPCOMING_LEAD_DAYS\s*=\s*3/.test(S.js) &&
/UPCOMING_LEAD_DAYS \* DAY_MS/.test(S.remind) &&
/week\.fmtDate\(new Date\(Date\.now\(\) \+/.test(S.remind); p.bothTables = /FROM duty d\b/.test(S.valid) && /FROM speech sp\b/.test(S.valid); p.notTestBoth = (S.valid.match(/NOT_TEST\('m'\)/g) || []).length >= 2;
p.publishedGate = /schedule_publish/.test(S.valid) && /speech_publish/.test(S.valid) &&
(S.valid.match(/status === 'PUBLISHED'/g) || []).length >= 2; p.canonicalFilters = (S.valid.match(/status <> 'SWAPPED_OUT'/g) || []).length >= 2 &&
(S.valid.match(/group_tag <> 'X'/g) || []).length >= 2; p.weekdayText = /week\.weekdayOf\(targetDate\)/.test(S.js) &&
/upcomingWeekday\(targetDate\)/.test(S.content) && /你有：/.test(S.content); p.contentExact = /'3天后（' \+ targetDate \+ '）' \+ upcomingWeekday\(targetDate\) \+ '，'/.test(S.content);
p.upsertSelfHeal = /SELECT n\.id, n\.content, t\.member_id/.test(S.remind) &&
/n\.title = \?/.test(S.remind) &&
/String\(row\.content \|\| ''\) !== content/.test(S.remind) &&
/UPDATE notice_msg SET content = \?/.test(S.remind); p.noDelete = !/DELETE FROM notice_msg/.test(S.js); p.dedupKeyHasDate = /function upcomingTitle\(targetDate\)[\s\S]*?String\(targetDate\)\.slice\(0, 10\)/.test(S.js);
p.wiredDaily = /result\.upcomingReminder = await remindUpcoming\(pool\);/.test(S.daily); p.errorIsolated = /try \{[\s\S]*?await remindUpcoming\(pool\)/.test(S.daily) &&
/console\.error\('\[cron-weekly\] upcoming reminder failed'/.test(S.daily); p.systemNoticeVisible = /LEFT JOIN member m ON m\.id = n\.publisher_id/.test(S.media) &&
/COALESCE\(m\.name, '系统通知'\) AS publisherName/.test(S.media) &&
!/JOIN member m ON m\.id = n\.publisher_id/.test(S.media.replace(/LEFT JOIN member m ON m\.id = n\.publisher_id/g, '')); return p; }
const SRC = { js, remind, valid, content, daily, media }; const PROBES = buildProbes(SRC); let failed = 0; const ok = m => console.log('  ✓ ' + m); const bad = m => { failed++; console.log('  ✗ ' + m); };
const check = (c, m) => (c ? ok(m) : bad(m)); console.log('── ① 实现契约（锚定具体结构）'); Object.keys(PROBES).forEach(k => check(PROBES[k], '契约 ' + k)); console.log('── ② 变异自证（抽掉即须翻红）');
function mutateOnce(src, anchor, replacement) { const n = src.split(anchor).length - 1; if (n !== 1) return null; return src.split(anchor).join(replacement); }
function mutateAll(src, anchor, replacement, expectedCount) { const n = src.split(anchor).length - 1; if (n !== expectedCount) return null; return src.split(anchor).join(replacement); }
const mutants = [ { name: '提醒改成 need_ack=1（污染待确认角标）', expect: 'needAck0', key: 'remind', build: () => mutateOnce(SRC.remind, 'needAck: 0', 'needAck: 1')
}, { name: '改走订阅消息（耗额度，违背拍板口径）', expect: 'requireHelper', key: 'remind', build: () => mutateOnce(SRC.remind, 'systemNotice.writeNotice(pool', 'cloud.openapi.subscribeMessage.send(')
}, { name: '提前天数从 3 改成 7', expect: 'lead3', key: 'js', build: () => mutateOnce(SRC.js, 'UPCOMING_LEAD_DAYS = 3', 'UPCOMING_LEAD_DAYS = 7')
}, { name: '漏扫课前演讲（M1 同源漏改）', expect: 'bothTables', key: 'valid', build: () => mutateOnce(SRC.valid, 'FROM speech sp', 'FROM speech_other sp')
}, { name: '两处查询都漏过滤测试账号', expect: 'notTestBoth', key: 'valid', build: () => mutateAll(SRC.valid, "AND m.status = 'ACTIVE' AND m.openid IS NOT NULL AND m.group_tag <> 'X' AND ${NOT_TEST('m')}",
"AND m.status = 'ACTIVE' AND m.openid IS NOT NULL AND m.group_tag <> 'X'", 2)
}, { name: '去掉已发布门禁（草稿行又被当成「你有」）', expect: 'publishedGate', key: 'valid', build: () => mutateAll(SRC.valid, "status === 'PUBLISHED'", "status === 'DRAFT'", 2)
}, { name: '去掉 SWAPPED_OUT 规范过滤', expect: 'canonicalFilters', key: 'valid', build: () => mutateOnce(SRC.valid, "AND d.status <> 'SWAPPED_OUT'", '')
}, { name: '文案去掉星期几（用户原话不满足）', expect: 'contentExact', key: 'content', build: () => mutateOnce(SRC.content, " + upcomingWeekday(targetDate)", " + ''")
}, { name: '文案去掉「你有：」', expect: 'weekdayText', key: 'content', build: () => mutateOnce(SRC.content, "'你有：'", "'安排：'")
}, { name: '去掉自愈 UPDATE（陈旧提醒永不纠正）', expect: 'upsertSelfHeal', key: 'remind', build: () => mutateOnce(SRC.remind, 'UPDATE notice_msg SET content = ? WHERE id = ?', 'SELECT 1 WHERE id = ?')
}, { name: '去重键不带日期（换日后被误判已发）', expect: 'dedupKeyHasDate', key: 'js', build: () => mutateOnce(SRC.js, "return '日程提醒（' + String(targetDate).slice(0, 10) + '）';", "return '日程提醒';")
}, { name: '不再挂到每日任务（功能永不触发）', expect: 'wiredDaily', key: 'daily', build: () => mutateOnce(SRC.daily, 'result.upcomingReminder = await remindUpcoming(pool);', '')
}, { name: '新任务异常拖垮既有每日任务', expect: 'errorIsolated', key: 'daily', build: () => mutateOnce(SRC.daily, "console.error('[cron-weekly] upcoming reminder failed', e);", 'void e;')
}, { name: '系统通知被 INNER JOIN 丢掉（写入成功但不可见）', expect: 'systemNoticeVisible', key: 'media', build: () => mutateAll(SRC.media, 'LEFT JOIN member m ON m.id = n.publisher_id', 'JOIN member m ON m.id = n.publisher_id', 2)
}
]; mutants.forEach(mt => { const badSrc = mt.build(); if (badSrc === null) { bad('变异锚点未唯一命中：' + mt.name); return; }
const next = Object.assign({}, SRC); next[mt.key] = badSrc; check(buildProbes(next)[mt.expect] === false, '变异被抓：' + mt.name); }); console.log(failed === 0
? '\nOK · 提前 3 天站内提醒门禁通过（17 契约 + 14 变异）'
: '\nFAIL · 提前 3 天站内提醒门禁 ' + failed + ' 项未通过'); process.exit(failed === 0 ? 0 : 1);
  }],
];
runSuite('check-suite-core', RULES);
