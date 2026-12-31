/**
 * 云函数：schedule —— 排班管理（开发文档 8.2 #4 / 8.3 生成算法）
 * action: listWeek / manualBoard / generate / reassign / addManual / remove / clear / publish / unpublish / getRules / setRules
 */
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

/* Stage 4C 本地回退：无 ./common 时解析上级唯一真源 ../common（云端物化 ./common 时不触发） */
try { const _f = require('fs'), _p = require('path'), _M = require('module'), _rc = _p.resolve(__dirname, '..', 'common'); if (!_f.existsSync(_p.join(__dirname, 'common')) && _f.existsSync(_rc) && !_M._lzxqCommonHooked) { const _o = _M._resolveFilename; _M._resolveFilename = function (r, pt, im, op) { try { return _o.call(this, r, pt, im, op); } catch (er) { if (pt && pt.filename) { if (/^\.{1,2}\/common\//.test(r)) { const m = _p.resolve(_p.dirname(pt.filename), r).replace(/\\/g, '/').match(/\/cloudfunctions\/[^/]+\/common\/(.+)$/); if (m) return _o.call(this, _p.join(_rc, m[1]), pt, im, op); } if (!r.startsWith('.') && !_p.isAbsolute(r) && pt.filename.replace(/\\/g, '/').includes('/cloudfunctions/common/')) { for (let p = pt.parent; p; p = p.parent) { try { return _o.call(this, r, p, im, op); } catch (_e2) { void _e2; } } } } throw er; } }; _M._lzxqCommonHooked = true; } } catch (_e) { void _e; }
const { getPool } = require('./common/db');
const guard = require('./common/guard');
const week = require('./common/week');
const { BizError, ok, fail } = require('./common/resp');
const reviewDemo = require('./common/review-demo');   // 演示班级写操作硬闸（2026-11-13）
/* 轮转取人内核：唯一实现在 common/round-robin.js，经 common/schedule-core.js 再导出，
 * cron-weekly 的每周自动生成与 AI 计划校验共用同一份 —— 三条链路必须给出同样的名单。
 * 2026-10-07 v2：轮转位置 = 独立游标（class.round_cursor_a/b），不再用 duty_count 推断。 */
const {
  pickBySeq, buildState, loadDayBlocks, incomingDutyPlan, manualSlotOf, loadCursors, saveCursors, toSeqSet,
  loadWeekCursors, saveWeekCursors, syncGlobalCursors, dropWeekCursorsFrom,
  bumpCursorForManual, resolveNeed, loadSlots, slotOf, fillByRotation,
  parseSubMap, parseStartSeqs, parseAvoidPairs, applyStartFrom, validatePlan
} = require('./common/schedule-core');
/* 课前演讲排班内核（2026-11-16）：唯一实现在 common/speech-core.js，
 * 与 check-speech-schedule.js 门禁共用同一份源码。游标独立于值日体系。 */
const speechCore = require('./common/speech-core');
/* 测试账号唯一真源（见 common/test-account.js）。铁律：所有人员列表一律不展示，
 * 唯一例外是「超管手动排班」三处（名册 / 手动加人 / 换人）—— 需求④：把测试账号
 * 手动排进课次后登进去换班，验证主账号能否收到换班通知。
 * 自动生成（generate / 保洁 / cron）必须过滤，见 NOT_TEST 的四处用法。 */
const { TEST_NO_PREFIX, NOT_TEST, isTestNo } = require('./common/test-account');

const DAY_MS = 86400000;
const DAY_TEXT = ['一', '二', '三', '四', '五', '六', '日'];

/** 名册序号：统一实现见 common/week（000000000301 → 1） */
const seqOf = week.seqOf;

/* ============================================================
 * AI 排班 · DeepSeek
 * ------------------------------------------------------------
 * 两条调用路径：
 *   ① 默认走出口函数 ai-proxy（AI_PROXY 环境变量，默认 "ai-proxy"）。
 *      本环境的 VPC 路由表没有任何 0.0.0.0/0 路由，绑定 VPC 的 schedule
 *      访问不了公网，所以必须借道不绑定 VPC 的 ai-proxy；密钥也只放在 ai-proxy。
 *   ② AI_PROXY 置空字符串则直连 DeepSeek（仅用于函数本身能出网的环境）。
 *
 * 分工：「模型负责理解自然语言要求」+「本地负责硬规则校验与补齐」——
 * 任何模型输出都必须通过 validatePlan 才能落库，模型漏排/排错由本地规则兜底。
 * ============================================================ */
const AI_PROXY = process.env.AI_PROXY === undefined ? 'ai-proxy' : String(process.env.AI_PROXY);
const AI_BASE = String(process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com').replace(/\/+$/, '');
// 实际调用模型在 callAi 内硬锁 deepseek-chat；展示值同步锁定，避免 DEEPSEEK_MODEL 配置漂移（2026-12-20）。
const AI_MODEL = 'deepseek-chat';
const AI_TIMEOUT_MS = Number(process.env.DEEPSEEK_TIMEOUT_MS || 15000);

/** 走代理时密钥在 ai-proxy 侧，这里只关心代理是否可用 */
function aiAvailable() {
  return AI_PROXY ? true : !!process.env.DEEPSEEK_API_KEY;
}

/**
 * 默认提示词。
 * 客户端可覆盖（payload.prompt），但无论怎么改，落库前都会跑 validatePlan，
 * 因此提示词只管语义，不需要为「防错」负责。
 */
const DEFAULT_AI_PROMPT = [
  '你是「班级值日排班助手」。使用者会用一句自然语言描述要求。',
  '',
  '# 你的职责（很重要，先看这里）',
  '「谁配到哪节课次」由程序决定 —— 它会按课次的先后顺序，依次取序号最小的同学，',
  '所以「一轮里每人只排一次」「一路往后排、排完再从头」这些规则你不用操心，写错也不会落库。',
  '你要重点判断的只有三件事：',
  '① 哪些课次**保持原样、不要重排** → 写进 unchanged；',
  '② 哪些同学**本轮跳过、不要再排** → 写进 skipSeqs；',
  '③ assignments 里给出你理解的人选（程序可能不采用，但能让使用者核对你的理解）。',
  '',
  '# 输入说明',
  'user 消息里带一段 JSON：',
  '- sessions[]：本周要排的课次。sessionId 课次编号；date 日期；dayText 星期；period 第几节；',
  '  course 课程名；room 教室；groupScope 为 "A"/"B" 表示分组课（只对该组开放），null 表示全体课；',
  '  dutyCount 该课次需要几个人；existingDutySeqs 该课次现在已排的人（序号）；',
  '  busySameDaySeqs 当天已被别节课占用的人。（请假信息不再提供，见规则 4）',
  '- roster[]：全班名册。seq 是「序号」（就是使用者口中的「N 号」）；group 是 A/B 组；',
  '  dutyCountThisRound 本轮已经被排过几次（0 = 本轮还没排过，≥1 = 本轮已排过）。',
  '',
  '# 必须遵守的硬性规则（优先级最高，与使用者描述冲突时以本节为准）',
  '1. 每个课次的安排人数必须恰好等于 dutyCount，不多不少。',
  '2. groupScope 为 "A" 或 "B" 的课次只能安排该组的同学；groupScope 为 null 的课次任何人都可以。',
  '3. 同一名同学在同一天（同一个 date）最多只出现一次，即使当天有多节课。',
  '4. 【请假不再影响排班】有同学请假也照样给他排 —— 值日先排、之后才知请假，',
  '   请假的同学自行找人换班（小程序内申请换班）。绝对不要因为请假把他排除或跳过，',
  '   也不要为了「避开请假的人」而改别人。',
  '5. busySameDaySeqs 里的同学当天已被占用，只有该课次人数实在凑不齐时才可重复。',
  '6. 公平轮转：优先选 dutyCountThisRound 最小的同学（0 最优先），同一档内按 seq 从小到大取。',
  '7. 【一轮里每人最多排一次】同一个人绝对不能出现在两个课次里，即使这两天不是同一天。',
  '   排班像发号一样一直往后走：本周从「最小的、还没排过的号」开始连续取号，',
  '   下周接着从本周用到的最大号之后继续；直到全班 56 人都排过一次，才重新从 1 号开始。',
  '   dutyCountThisRound ≥ 1 的同学本轮已经排过，程序会自动跳过他们，不要再给他们排',
  '   （除非同组可用的人真的不够）。⚠️ 不要把他们写进 skipSeqs —— 见规则 A。',
  '8. 【X号和Y号不排同一节课】使用者说「1号和2号不安排在同一节课的值日」「3号4号不要排一起」时，',
  '   程序会把两人分到不同课次 —— 你【不要】为此做任何处理：既不要写进 skipSeqs',
  '   （那等于「本轮不值日」，会把人从候选池删掉），也不要为避开他们改 assignments',
  '   （assignments 本来就不采信）。照常输出 unchanged / skipSeqs / notes 即可。',
  '',
  '# 五句最常见的口语该怎么理解（务必照此执行）',
  'A. 「A 组 23 号之前全部排过了」「b 组 20 号之前全部排过了」这类话 = 这些同学本轮已排过，',
  '   本次不要再给他们排。⚠️ 这类情况**不要写进 skipSeqs**：轮转游标本来就从他们之后开始排，',
  '   程序会自动跳过；写进 skipSeqs 会把他们从候选池里删掉，反而导致后面的课次排不满。',
  '   按组判断的话也一样：A 组看 group="A" 且 seq<=23，B 组看 group="B" 且 seq<=20。',
  'B. 「从周四第二节开始排」这类话 = 周四第二节**之前**的所有课次保持原样、不要重排；',
  '   把那些 sessionId 写进 unchanged 数组，只给周四第二节及之后的课次出 memberSeqs。',
  '   「周四第二节」= dayText 为「周四」或日期是周四，且 period >= 2（含第 2 节本身）。',
  'C. 「一直往后排」「这周排到 40 号，下周从 41 号继续」= 使用者在陈述轮转规则，',
  '   程序本身就会照做。你不用为此做任何额外处理（既不用写 unchanged，也不用写 skipSeqs）。',
  'D. 「A 组从 53 开始」「b 组从 52 开始」= 只是指定**本轮起点**，程序会把该组游标直接推到 52 / 51，',
  '   你什么都不用做 —— 尤其【不要】写进 skipSeqs（写了会把 1~51 号踢出候选池，后面的课次就排不满了）。',
  'E. 「1号和2号不安排在同一节课」「3号4号不要排一起」= 见硬规则 8，程序自动分开，',
  '   你什么都不用做 —— 尤其【不要】把其中任何一人写进 skipSeqs。',
  '',
  '# 输出要求',
  '只输出一个严格 JSON 对象，不要输出任何解释文字，不要用 Markdown 代码块包裹。结构如下：',
  '{',
  '  "assignments": [ { "sessionId": 8, "memberSeqs": [9, 11] } ],',
  '  "unchanged": [1, 2, 3],',
  '  "skipSeqs": [2, 4, 6],',
  '  "notes": "一句话说明本次排班思路，不超过 60 字"',
  '}',
  '',
  '字段说明：',
  '- assignments：数组。memberSeqs 用「序号」表示，不要写姓名，不要写 id。',
  '  必须覆盖**所有没有出现在 unchanged 里的** sessionId，一个都不能漏。',
  '  ⚠️ 这只是你的理解：程序会按「课次先后 + 序号从小到大」重新配对，顺序写偏了不影响结果，',
  '  但**不许漏课次、不许编造序号、不许把「本轮跳过」的人写进来**。',
  '- unchanged：使用者要求「从某处开始排」时，该处之前那些**保持不动**的课次 sessionId。没有就返回空数组。',
  '- skipSeqs：**只有使用者明确点名「这个人本周/本次不值日」时**才写（如「5 号这周不值日」）。',
  '  ⚠️ 「N 号之前都排过了」「本轮已排过的人」一律【不要】写进这里 —— 程序已经知道，',
  '  写了反而会把候选池抽干、造成大片课次排不满。没有就返回空数组。',
  '  注意：skipSeqs 里的人【绝对不要】写进 assignments（系统会自动排除，但请直接别列，以免浪费）。',
  '- notes：给使用者看的一句话说明。'
].join('\n');

/**
 * 「临时调课」的默认提示词。
 * 与排班提示词分开：这里只让模型输出「哪几节课怎么办」，不涉及人员。
 * 同样地，模型只会给出候选操作，真正的合法性由 validateShiftPlan 兜底。
 */
const DEFAULT_SHIFT_PROMPT = [
  '你是「班级课表调课助手」。使用者会用一句自然语言说明这一周的课要临时怎么调。',
  '你只输出「哪几节课怎么办」，不要输出完整课表。',
  '',
  '# 输入说明',
  'user 消息里带一段 JSON：',
  '- week：这是第几周。',
  '- sessions[]：这一周按原定周次应该上的课次。',
  '  sessionId 课次编号；dayText 原来星期几；dayOfWeek 原来星期几(1-7)；period 原来第几节；',
  '  course 课程名；room 教室；groupScope 为 "A"/"B" 表示分组课（只对该组开放），null 表示全体课；',
  '  date 这一周实际上课的日期（"YYYY-MM-DD"）；',
  '  off=true 表示这节课本周已被临时取消，不要再对它输出操作。',
  '',
  '# 可以做的两种操作',
  '1. OFF  —— 这一周这节课不上（调休、放假补课冲突、老师有事等）。',
  '2. MOVE —— 这一周这节课改到同周的另外一天 / 另外一节（toDay 1-7，toPeriod 1-5）。',
  '',
  '# 必须遵守的规则（优先级最高，与使用者描述冲突时以本节为准）',
  '1. sessionIds 必须是 sessions[] 里出现过的编号，绝对不要编造。',
  '2. MOVE 的 toDay 必须是 1-7，toPeriod 必须是 1-5。不要跨周调课。',
  '3. 使用者说「某一天不上」时，把那天所有课次的 sessionId 都放进同一个 OFF 操作里，不要一节课一个操作。',
  '4. 使用者说「周四第二节开始」这类相对位置时，先在 sessions[] 里按 dayText / period 找到起点，再照做。',
  '5. 使用者说「原来的某些课不动」时，那些课次不要出现在 operations 里。',
  '6. 同一周同一个「星期 + 节次」只能有一门课。如果调过去会和别的课次撞车，在 warnings 里说明，但仍然输出该操作。',
  '',
  '# 输出要求',
  '只输出一个严格 JSON 对象，不要输出任何解释文字，不要用 Markdown 代码块包裹。结构如下：',
  '{',
  '  "operations": [',
  '    { "sessionIds": [12, 13], "kind": "OFF", "note": "一句话原因" },',
  '    { "sessionIds": [7], "kind": "MOVE", "toDay": 5, "toPeriod": 1, "note": "一句话原因" }',
  '  ],',
  '  "warnings": ["可能撞车的地方"],',
  '  "notes": "一句话说明本次调课思路，不超过 60 字"',
  '}',
  '',
  '字段说明：',
  '- operations：数组，没有要改的就给空数组。kind 只能是 "OFF" 或 "MOVE"；OFF 不需要 toDay/toPeriod。',
  '- warnings：数组，没有就给空数组。',
  '- notes：给使用者看的一句话说明。'
].join('\n');

function parseJsonLoose(raw) {
  let t = String(raw || '').trim();
  t = t.replace(/^```(?:json)?/i, '').replace(/```\s*$/, '').trim();
  const i = t.indexOf('{');
  const j = t.lastIndexOf('}');
  if (i >= 0 && j > i) t = t.slice(i, j + 1);
  return JSON.parse(t);
}

/** 直连 DeepSeek（仅当函数自身能出网时可用）。apiKey 为本班自带密钥，缺省回落平台密钥 */
async function callDeepSeekDirect(body, timeoutMs, apiKey) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs || AI_TIMEOUT_MS);
  try {
    const res = await fetch(AI_BASE + '/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + (apiKey || process.env.DEEPSEEK_API_KEY)
      },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
    const text = await res.text();
    if (!res.ok) throw new BizError(40010, 'DeepSeek HTTP ' + res.status + '：' + text.slice(0, 180));
    const data = JSON.parse(text);
    const choice = (data && data.choices && data.choices[0]) || null;
    const content = choice && choice.message && choice.message.content;
    if (!content) {
      // 与 ai-proxy 同一套归因：空内容必须说清是被截断、被过滤、还是只回了思考
      const fr = String((choice && choice.finish_reason) || '');
      const usage = data && data.usage;
      const rt = usage && usage.completion_tokens_details && usage.completion_tokens_details.reasoning_tokens;
      const why = fr === 'length'
        ? '模型输出被 max_tokens 截断（推理模型会把思考算进预算），请调大预算或改用非推理模型'
        : (fr === 'content_filter' ? '内容被模型的安全策略拦截'
          : (rt ? '模型只返回了思考过程、没有正文（推理模型预算不足或 prompt 未给出输出要求）'
            : '上游未给出任何内容'));
      console.error('[schedule] DeepSeek empty content', 'finish_reason=' + (fr || '(none)'),
        'usage=' + JSON.stringify(usage || null));
      throw new BizError(40010, 'DeepSeek 返回内容为空：' + why);
    }
    return { content, usage: (data && data.usage) || null };
  } catch (e) {
    if (e && e.name === 'AbortError') throw new BizError(40010, 'DeepSeek 响应超时，请缩短描述后重试');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

/* ---------------- 智能排班设置（需求 D：各班自带密钥） ---------------- */

/** 密钥掩码：明文在库里只存一次，**接口永不回传明文** */
function maskKey(key) {
  const s = String(key || '');
  if (!s) return '';
  if (s.length <= 10) return s.slice(0, 2) + '****';
  return s.slice(0, 6) + '****' + s.slice(-4);
}

/**
 * 读某人的 AI 配置（**一人一条，跟随本人而非班级**）。
 * 排班仍按班进行，但「用谁的钥匙」按**生效身份**取 —— 所以 AI 排班路由禁模拟态
 * （否则会消耗被模拟者本人的额度、操作还记在他名下）。
 */
async function loadAiSetting(pool, memberId) {
  const [rows] = await pool.query('SELECT * FROM ai_setting WHERE member_id = ? LIMIT 1', [memberId]);
  return rows[0] || null;
}

/**
 * 接口地址**本地快拦**（只做不需要 DNS 的那部分）：协议 / 禁带参数 / 端口 / 内网 IP 字面量。
 * DNS 级校验（域名解析后复判）放在 ai-proxy —— 本函数绑了 VPC，**没有公网 DNS**，做不了解析。
 * 两处都拦是纵深防御：保存时立刻拦下明显非法的地址，出口函数再终拦一次。
 */
function assertBaseUrlLite(raw) {
  const s = String(raw || '').trim();
  if (!s) return;
  let u;
  try { u = new URL(s); } catch (e) { throw new BizError(41002, '接口地址格式不正确'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new BizError(41002, '接口地址仅支持 http/https');
  if (/[?#]/.test(s)) throw new BizError(41002, '接口地址不能带参数（? 或 #）');
  if (u.port !== '' && u.port !== '80' && u.port !== '443' && u.port !== '8080' && u.port !== '8443') {
    throw new BizError(41002, '接口端口仅允许 80 / 443 / 8080 / 8443');
  }
  const h = u.hostname;
  if (/^(localhost|.*\.local|.*\.internal)$/i.test(h)) throw new BizError(41002, '不允许填写内网地址');
  if (h === '::1' || h === '::') throw new BizError(41002, '不允许填写内网地址');
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 0 || a === 10 || a === 127 || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168) || (a === 169 && b === 254)) {
      throw new BizError(41002, '不允许填写内网地址');
    }
  }
}

/**
 * 解析本次 AI 调用要用的配置（按**生效身份**所属班级读取，故 AI 路由禁模拟态）。
 *
 * ⚠️ 「平台密钥仅超管兜底」：本班没有自带密钥时，只有超管可以借用平台那一份 ——
 *    否则生活委员一键就把平台额度借走了，还无法归因到班。
 */
async function resolveAiCfg(pool, ctx) {
  const me = ctx.member;
  const s = await loadAiSetting(pool, me && me.id);
  const key = (s && s.api_key) || '';
  if (!key && !guard.isSuper(me)) {
    throw new BizError(40009, '你还没有配置自己的服务密钥；平台密钥仅超级管理员可用');
  }
  return { baseUrl: (s && s.base_url) || '', apiKey: key, model: (s && s.model) || '' };
}

/**
 * token 预算（max_tokens）。
 *
 * 🔴 2026-10-07 线上事故「[40010] DeepSeek 返回内容为空」的根因：
 * 这里原先对所有模型一律 `max_tokens: 2000`，注释写「值日表 JSON 实测 ~150 token，
 * 2000 足够宽松」—— 这个估算**只对非推理模型成立**。
 * reasoning 模型（deepseek-flash / deepseek-v4-pro）会把 thinking 计入 max_tokens：
 * 预算被思考吃光 → finish_reason='length'、content 为空 → 上游照样HTTP 200 + 合法 JSON，
 * 本地只能报无信息量的「返回内容为空」。
 *
 * 🔴🔴 下面是**三次实测**的结论（真实 prompt + 真实规模上下文 ≈ 3.6k prompt tokens）。
 *    中途这个结论被推翻过两次，务必留住最终版：
 *   · 第 1 版（错）：只跑了一次 flash+8000 成功（reasoning 3126、16s），就下了
 *     「8000 留 2.5倍余量、够用」的结论 ⇒ 端到端复验时 flash+8000 直接空（reasoning=8000 占满、35s）。
 *     **教训：推理模型的思考长度不能用单次抽样估算。**
 *   · 第 2 版（也错）：「那给 16000 总能收尾」⇒ 实测 reasoning=13531、**耗时 60.7s**，
 *     而 schedule→ai-proxy 链路超时是 55s、ai-proxy 自身 45s ⇒ 必然超时。
 *   · 最终（flash 跑 3 次：reasoning 2779 / 4410 / 13531，耗时 8.8s~60.7s，失败率约 1/3；
 *      v4-pro 跑 3 次：reasoning 4208 / 5266 / 7890，耗时 48.5~92.3s，首跑就length 截断成非法 JSON；
 *      chat 跑 5 次：无 reasoning、completion ≈ 330、耗时 1.2~1.6s、**0 失败**）：
 *     **推理模型的思考长度不可控，而函数间调用超时是硬上限。给小预算→思考吃光→空返回；
 *      给大预算→撞超时。没有任何 token 预算能让推理模型可靠工作——这是架构约束，不是参数问题。**
 *     ⇒ 唯一正解：ai_setting.model 配**非推理模型**（2026-10-07 已把生产库从
 *       deepseek-flash 改为 deepseek-chat；改前状态留在 bak_ai_setting_20261007）。
 *
 * 8000 的作用：给正文留足余量的**必要条件**（值日表 JSON ≈ 150~900 token），
 * 对非推理模型**零成本**（max_tokens 是上限不是预留，实测只用 330）。
 * ⚠️ 但它**不能**让推理模型变可用 —— 别再拿「预算加大就没事」去试。
 */
const AI_MAX_TOKENS = Number(process.env.DEEPSEEK_MAX_TOKENS || 8000);

/**
 * 已知推理模型（thinking 计入 max_tokens、耗时不可控）。
 *
 * 判定用「模型名含 flash / pro / reasoning / r1 / think」这类**保守前缀**：
 * 宁可多警告一次，也不要让用户排到一半才失败。
 * 命中时在错误里直接给出可执行建议（换 deepseek-chat），而不是干巴巴的「返回内容为空」。
 */
const REASONING_HINT = /(flash|pro|reason|r1|think)/i;
function looksReasoning(model) { return REASONING_HINT.test(String(model || '')); }

/** 调 DeepSeek：默认经 ai-proxy 转发，密钥不落在本函数（aiCfg 来自本班自带配置） */
async function callAi(messages, timeoutMs, aiCfg) {
  const cfg = aiCfg || {};
  // 实际调用模型统一锁定 deepseek-chat（2026-12-20）：不再读 ai_setting.model、
  // 也不受 DEEPSEEK_MODEL 环境变量覆盖，确保永不走推理模型/其它模型。
  const model = 'deepseek-chat';
  const body = {
    model,
    temperature: 0.2,
    // 必须显式限长：DeepSeek 默认 completion 上限 4096 token，
    // 而 schedule → ai-proxy 的链路只有 55s，长回答会直接撞超时。
    // 预算取值见上方AI_MAX_TOKENS 注释（reasoning 模型会把思考算进来）。
    max_tokens: AI_MAX_TOKENS,
    response_format: { type: 'json_object' },
    messages
  };
  if (!AI_PROXY) {
    // 直连模式没有出口函数兜底：自带密钥直接带上，否则仍需平台密钥
    const key = cfg.apiKey || process.env.DEEPSEEK_API_KEY || '';
    if (!key) throw new BizError(40009, '服务未配置：请设置 DEEPSEEK_API_KEY 或为本班配置密钥');
    return callDeepSeekDirect(body, timeoutMs, key);
  }
  // 客户端云函数调用最多等 20s，后端不能拖到 45s 才报错 —— 那时客户端早已断开，
  // 用户只看到「连接服务器失败」，拿不到任何归因。15s 内没结果就快速中止，
  // 前端还能自动重试一次（deepseek-chat 实测 1.2~1.6s，完全不受影响）。
  const AI_CALL_TIMEOUT_MS = 15000;
  let res;
  try {
    res = await cloud.callFunction({
      name: AI_PROXY,
      data: {
        action: 'chat',
        token: process.env.AI_PROXY_TOKEN || '',
        body,
        // 自带配置（留空则由 ai-proxy 回落到平台密钥）
        baseUrl: cfg.baseUrl || '',
        apiKey: cfg.apiKey || ''
      },
      timeout: AI_CALL_TIMEOUT_MS
    });
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (/timed?\s*out|timeout/i.test(msg)) {
      throw new BizError(40010, '模型 15 秒内没有返回（客户端最多等 20 秒，已提前中止）。'
        + '请检查「我的 → 智能排班设置」是否选了推理模型，改用 deepseek-chat；'
        + '若只是偶发，直接再点一次「智能排班」即可自动重试。');
    }
    throw e;
  }
  const r = (res && res.result) || {};
  if (r.errCode !== 0) {
    // 代理侧可能附带诊断（finish_reason / token 用量），拼进错误信息便于归因
    const d0 = r.data || {};
    const diag = d0.finishReason
      ? '（finish_reason=' + d0.finishReason + (d0.reasoningTokens ? '，思考 ' + d0.reasoningTokens + ' token' : '') + '）'
      : '';
    // 选到推理模型时把**根因**说出来：本架构 55s 链路超时是硬上限，
    // 推理模型的思考长度不可控（实测 flash 2779~13531、耗时 8.8~60.7s，失败率约 1/3），
    // 调大预算只会从「空返回」变成「撞超时」。唯一出路是换非推理模型。
    if (looksReasoning(model) && d0.finishReason === 'length') {
      throw new BizError(40010, '你配置的模型「' + model + '」是推理模型，'
        + '思考会吃掉输出预算，而本架构的调用超时是 55s 硬上限，加预算也救不了。'
        + '请到「我的 → 智能排班设置」把模型改成 deepseek-chat（非推理模型，实测 1~2 秒、结果稳定）。'
        + diag);
    }
    throw new BizError(r.errCode || 40010, (r.errMsg || '智能服务调用失败') + diag);
  }
  const d = r.data || {};
  if (!d.content) throw new BizError(40010, '智能返回内容为空');
  return { content: d.content, usage: d.usage || null };
}

/**
 * 本周自己的 AUTO 值日数（按成员）。
 *
 * 为什么需要：「本轮已排次数」复用 `member.duty_count`，而重新生成某一周时，
 * 这一周的 AUTO 值日会被整批删掉再重建（`writePlan` / `generate`）。若不先把它们扣掉，
 * 计算轮转位置时就会把这些人当成「本轮已排过」——既导致「重新生成同一周会换一批人」，
 * 也会让标记被重复累加（旧行 1 次 + 新行 1 次 = 2 次，凭空烧掉一轮名额）。
 *
 * @param {string[]} [excludeSessions] 不参与扣除的课次（`unchanged` 保持原样的课次不会被删）
 */
async function loadWeekAutoCounts(conn, wk, excludeSessions, classId) {
  const ex = (excludeSessions || []).map(Number).filter(Boolean);
  const sql = "SELECT member_id, COUNT(*) AS n FROM duty WHERE class_id = ? AND week = ? AND source = 'AUTO'"
    + (ex.length ? ' AND session_id NOT IN (' + ex.map(() => '?').join(',') + ')' : '')
    + ' GROUP BY member_id';
  const [rows] = await conn.query(sql, [classId, wk].concat(ex));
  const map = new Map();
  rows.forEach(r => map.set(Number(r.member_id), Number(r.n) || 0));
  return map;
}

/** 组装本周排班上下文（只喂必要信息，控制 token） */
async function buildAiContext(pool, wk, classId) {
  const cfg = await week.getConfig(pool, classId, { fresh: true });
  const cal = await week.loadCalendar(pool);
  const shifts = await week.loadSessionShifts(pool, classId);
  // 岗位槽（排班方式）：AI 链路必须与一键生成/cron 读同一份 duty_slot，否则改排班方式 AI 不生效
  const slots = await loadSlots(pool, classId);
  // 同天不重复规则（schedule_rules.avoid_same_day）：与一键生成同口径
  const [ruleRows] = await pool.query(
    'SELECT avoid_same_day FROM schedule_rules WHERE class_id = ? ORDER BY id LIMIT 1', [classId]
  );
  const avoidSameDay = !!(ruleRows[0] && ruleRows[0].avoid_same_day);

  const [rawSessions] = await pool.query(
    `SELECT s.id, s.day_of_week, s.period, s.group_scope, s.duty_count, s.weeks, s.week_rule, s.kind,
            c.name AS courseName, c.room
       FROM session s JOIN course c ON c.id = s.course_id
      WHERE s.class_id = ?
      ORDER BY s.day_of_week, s.period`, [classId]
  );

  const [mems] = await pool.query(
    "SELECT id, name, group_tag, student_no, last_duty_at FROM member WHERE class_id = ? AND status = 'ACTIVE' AND " + NOT_TEST() + " AND group_tag <> 'X' AND duty_off = 0", [classId]
  );
  /* 轮转起点 = 本周快照（重复生成同一周要幂等）；没有快照就接着全局游标走。
   * ⚠️ 不再从 duty_count 反推 —— 那列现在是「累计值日次数」的统计口径，
   *    被压平/被换班弄脏后推不出游标（用户 2026-10-07 第五次反馈的根因）。 */
  const start = await loadWeekCursors(pool, classId, wk, loadCursors(cfg));
  const cursorOf = (g) => (g === 'B' ? start.B : start.A);
  const seqById = new Map();
  const idBySeq = new Map();
  const roster = mems.map(m => {
    const seq = seqOf(m.student_no);
    seqById.set(m.id, seq);
    idBySeq.set(seq, m.id);
    return {
      seq,
      name: m.name,
      group: m.group_tag,
      // 给模型看的「本轮已排」= 序号在游标之前（与 pickBySeq 口径完全一致）
      dutyCountThisRound: seq > 0 && seq <= cursorOf(m.group_tag) ? 1 : 0,
      lastDutyAt: m.last_duty_at ? String(m.last_duty_at).slice(0, 10) : null
    };
  }).sort((a, b) => a.seq - b.seq);
  // 取人状态：buildState 会把「序号 ≤ 游标」的人填成「本轮已排」
  const state = buildState(roster, start);

  const [duties] = await pool.query(
    `SELECT d.session_id, d.class_date, d.member_id, d.source
       FROM duty d WHERE d.class_id = ? AND d.week = ? AND d.status <> 'SWAPPED_OUT'`, [classId, wk]
  );
  /* 请假不再参与排班（2026-10-07 产品口径变更）：AI 上下文与轮转取人都用不到
   * leave_request 了 —— 请假的同学照常排上，之后自己在小程序里申请换班。 */

  const sessions = [];
  /* 保洁课次：**不进 AI 上下文**（避免模型把它当普通课次调动），但必须和课程值日
   * 走**同一条轮转流**（见 validatePlan 的 items 合并）。旧实现把保洁摘到整周课程
   * 排完之后再补，导致保洁只能捡周尾号 —— 用户 2026-10-31 实锤：周二第 2 节 9、11，
   * 下午打扫 410 却从 35 号起。 */
  const cleanSessions = [];
  const addRow = (s, slot, date) => {
    const dayDuties = duties.filter(d => String(d.class_date).slice(0, 10) === date);
    const row = {
      sessionId: s.id,
      date,
      dayOfWeek: slot.day,
      dayText: '周' + (DAY_TEXT[slot.day - 1] || ''),
      period: slot.period,
      course: s.courseName,
      room: slot.roomChanged ? slot.toRoom : (s.room || ''),
      groupScope: s.group_scope || null,
      // 🔴 每节应排人数单一真源：duty_count=0=不排值日（?? 窄化，0 保持 0）、否则取槽位 needN；
      //    之前 AI 用 `|| 1` 把不排值日误排成 1 人，且不读 duty_slot（排班方式改了无效）
      dutyCount: resolveNeed(s, slots, 0, slot.day, slot.period, s.kind === 'CLEAN' ? 'CLEAN' : 'NORMAL'),
      /* ⚠️ 2026-10-31 修复（用户截图「示例成员56、示例成员56 + 大面积未排」）：
       *   AI 预览的「已有值日」**只取 MANUAL**（用户手动预排的人），与 generate 的
       *   「DELETE AUTO / 保留 MANUAL」口径一致（见 writePlan / generate 的 DELETE 语句）。
       *   旧实现把 AUTO 也塞进来 → validatePlan 会「原样保留」上一次自动生成的旧安排
       *   （脏数据里的重复行被原样带出），并把它们的序号全量并入去重集合把候选池抽干
       *   （症状：大片「未排 / 候选人不足」）。AUTO 本就该整批重建，不能当既有保留。 */
      existingDutySeqs: dayDuties.filter(d => d.session_id === s.id && d.source === 'MANUAL').map(d => seqById.get(d.member_id)).filter(Boolean),
      busySameDaySeqs: dayDuties.filter(d => d.source === 'MANUAL').map(d => seqById.get(d.member_id)).filter(Boolean)
    };
    if (s.kind === 'CLEAN') cleanSessions.push(row); else sessions.push(row);
  };
  for (const s of rawSessions) {
    if (!week.matchesWeeks(s.weeks, wk, s.week_rule)) continue;
    // 临时调课优先：OFF → 本周不上；MOVE → 用调课后的星期 / 节次
    const slot = week.resolveSlot(s.id, s.day_of_week, s.period, wk, shifts);
    if (!slot) continue;
    const date = week.classDateOf(cfg, wk, slot.day, cal);
    if (!date) continue;   // 法定放假且无调课 → 本周不上
    addRow(s, slot, date);
  }
  /* 2026-11-28：跨周调入的补课也要进 AI 上下文，否则 AI 计划里没有这一场、
     一键生成与 AI 生成给出的名单会不一致（与 generate / duty 读取端同源）。 */
  incomingDutyPlan(rawSessions, wk, cfg, cal, shifts, week).forEach(x => addRow(x.s, x.slot, x.classDate));

  return {
    cfg, roster, sessions, cleanSessions,
    seqById, idBySeq,
    /* 取人状态（会被 validatePlan 就地推进：游标前进、roundUsed 增补）。
     * 生成结束后由调用方 saveWeekCursors + syncGlobalCursors 落库。 */
    state,
    // 同天不重复规则（与一键生成同口径）；fillByRotation 据此硬护栏，避免 53/55 类反复排
    avoidSameDay,
    // 本次生成的起点游标（写快照时用：start 只在首次生成时写入，保证重复生成幂等）
    startCursors: { A: start.A, B: start.B },
    weekStart: sessions.length ? sessions[0].date : week.weekStart(cfg.termStart, wk)
  };
}

/**

/* ============================================================
 * AI 临时调课 · 上下文与校验
 * ------------------------------------------------------------
 * 模型只负责把「一句自然语言」翻译成「哪几节课不上 / 改到哪」；
 * 课次是否存在、目标位子是否合法、有没有撞车，全部由本地判定。
 * ============================================================ */

/** 组装「本周所有课次」的现状，供模型判断 */
async function buildShiftContext(pool, wk, classId) {
  const cfg = await week.getConfig(pool, classId, { fresh: true });
  const cal = await week.loadCalendar(pool);
  const shifts = await week.loadSessionShifts(pool, classId);
  const [rows] = await pool.query(
    `SELECT s.id, s.weeks, s.week_rule, s.day_of_week, s.period, s.group_scope,
            c.name AS courseName, c.room, c.teacher
       FROM session s JOIN course c ON c.id = s.course_id
      WHERE s.class_id = ? AND s.kind <> 'CLEAN'
      ORDER BY s.day_of_week, s.period`, [classId]
  );
  const sessions = [];
  rows.forEach((s) => {
    if (!week.matchesWeeks(s.weeks, wk, s.week_rule)) return;
    const slot = week.resolveSlot(s.id, s.day_of_week, s.period, wk, shifts);
    sessions.push({
      sessionId: Number(s.id),
      course: s.courseName,
      room: slot.roomChanged ? slot.toRoom : (s.room || ''),
      teacher: s.teacher || '',
      dayOfWeek: Number(s.day_of_week),
      period: Number(s.period),
      dayText: '周' + (DAY_TEXT[s.day_of_week - 1] || '?'),
      groupScope: s.group_scope || null,
      // 原定日期（不含临时调课）——模型用它理解「周四」指的是哪天
      baseDate: week.getDateOfWeekDay(cfg.termStart, wk, s.day_of_week),
      // 现状：已被临时取消 → off=true；已被挪走 → date/现在是调课后的落位
      off: !slot,
      nowDay: slot ? slot.day : null,
      nowPeriod: slot ? slot.period : null,
      date: slot ? (week.classDateOf(cfg, wk, slot.day, cal) || '') : ''
    });
  });
  return { cfg, sessions };
}

/** 校验模型输出 → 可直接交给 course.shiftSet 落库的操作列表 */
function validateShiftPlan(ctx, raw) {
  const warnings = [];
  const byId = new Map(ctx.sessions.map(s => [s.sessionId, s]));
  const ops = [];
  const touched = new Set();

  (Array.isArray(raw && raw.operations) ? raw.operations : []).forEach((o) => {
    const kind = o && o.kind === 'MOVE' ? 'MOVE' : (o && o.kind === 'OFF' ? 'OFF' : '');
    if (!kind) { warnings.push('智能返回了无法识别的操作类型，已忽略一条'); return; }
    const rawIds = (Array.isArray(o.sessionIds) ? o.sessionIds : []).map(Number).filter(Boolean);
    const miss = rawIds.filter(id => !byId.has(id));
    if (miss.length) warnings.push('智能提到了本周不存在的课次 #' + miss.join('、') + '，已忽略');
    let toDay = null;
    let toPeriod = null;
    if (kind === 'MOVE') {
      toDay = Number(o.toDay);
      toPeriod = Number(o.toPeriod);
      if (!(toDay >= 1 && toDay <= 7) || !(toPeriod >= 1 && toPeriod <= 5)) {
        warnings.push('智能给的调课目标「周' + o.toDay + ' 第' + o.toPeriod + '节」不合法，已忽略该操作');
        return;
      }
    }
    const keep = [];
    rawIds.filter(id => byId.has(id)).forEach((id) => {
      if (touched.has(id)) { warnings.push('课次 #' + id + ' 被智能安排了多次，只保留第一条'); return; }
      touched.add(id);
      keep.push(id);
    });
    if (!keep.length) return;
    ops.push({ sessionIds: keep, kind, toDay, toPeriod, note: String((o && o.note) || '').slice(0, 64) });
  });

  // 撞车预检：把操作套进去后，同一周同一「星期 + 节次」是否挤了两门课
  const after = {};
  ctx.sessions.forEach((s) => {
    after[s.sessionId] = { day: s.dayOfWeek, period: s.period, name: s.course, off: !!s.off };
  });
  ops.forEach(op => op.sessionIds.forEach((id) => {
    const a = after[id];
    if (!a) return;
    if (op.kind === 'OFF') { a.off = true; return; }
    a.off = false;
    a.day = op.toDay;
    a.period = op.toPeriod;
  }));
  const seen = {};
  Object.keys(after).forEach((id) => {
    const a = after[id];
    if (a.off) return;
    const key = a.day + '-' + a.period;
    if (seen[key] && seen[key] !== a.name) {
      warnings.push('周' + (DAY_TEXT[a.day - 1] || '?') + '第' + a.period + '节会同时有《'
        + seen[key] + '》和《' + a.name + '》两门课');
    }
    seen[key] = a.name;
  });
  (Array.isArray(raw && raw.warnings) ? raw.warnings : []).forEach((w) => {
    const t = String(w || '').trim().slice(0, 80);
    if (t && warnings.indexOf(t) < 0) warnings.push(t);
  });

  const preview = [];
  ops.forEach(op => op.sessionIds.forEach((id) => {
    const s = byId.get(id);
    preview.push({
      sessionId: id,
      name: s.course,
      room: s.room || '',
      fromDay: s.dayOfWeek,
      fromPeriod: s.period,
      fromText: '周' + (DAY_TEXT[s.dayOfWeek - 1] || '?') + '第' + s.period + '节',
      kind: op.kind,
      toDay: op.toDay,
      toPeriod: op.toPeriod,
      effect: op.kind === 'OFF' ? '本周不上'
        : ('改到 周' + (DAY_TEXT[op.toDay - 1] || '?') + '第' + op.toPeriod + '节'),
      note: op.note
    });
  }));

  return {
    operations: ops,
    preview,
    warnings,
    notes: String((raw && raw.notes) || '').slice(0, 120)
  };
}

/** 落库：删除本周 AUTO → 回滚这些人的轮转标记 → 写入计划 → 回写标记 */
async function writePlan(pool, wk, ctx, plan, skipSeqs, operatorId) {
  const op = Number(operatorId) || 0;
  const classId = ctx && ctx.cfg ? (ctx.cfg.classId || 1) : 1;
  const conn = await pool.getConnection();
  let created = 0;
  try {
    await conn.beginTransaction();
    // 「保持原样」的课次：一行都不动（duty.id 不变，打卡照片与日志不会断链），
    // 因此要从「删除 AUTO」的范围里排除掉。
    const keptSessions = Array.from(new Set(
      plan.filter(p => p.kept).map(p => Number(p.sessionId)).filter(Boolean)
    ));
    const KEEP = keptSessions.length
      ? (' AND session_id NOT IN (' + keptSessions.map(() => '?').join(',') + ')')
      : '';

    // ① 回滚本周 AUTO 占用的轮转标记（保持原样的那些不在其中，标记也不动）
    const [oldAuto] = await conn.query(
      "SELECT member_id, COUNT(*) AS n FROM duty WHERE class_id = ? AND week = ? AND source = 'AUTO'" + KEEP + ' GROUP BY member_id',
      [classId, wk].concat(keptSessions)
    );
    for (const r of oldAuto) {
      await conn.query('UPDATE member SET duty_count = GREATEST(duty_count - ?, 0) WHERE id = ?', [Number(r.n) || 0, r.member_id]);
    }
    await conn.query(
      "DELETE FROM duty_log WHERE duty_id IN (SELECT id FROM duty WHERE class_id = ? AND week = ? AND source = 'AUTO'" + KEEP + ')',
      [classId, wk].concat(keptSessions)
    );
    // v0.7.25：删值日前先作废引用中的待确认申请 —— 否则申请悬空成幽灵，
    // 永远无法确认却一直计入「待确认」提醒（§73）
    await conn.query(
      `UPDATE swap_request SET status = 'CANCELLED'
        WHERE status IN ('PENDING_PEER','PENDING_ADMIN')
          AND duty_id IN (SELECT id FROM duty WHERE class_id = ? AND week = ? AND source = 'AUTO'` + KEEP + ')',
      [classId, wk].concat(keptSessions)
    );
    await conn.query("DELETE FROM duty WHERE class_id = ? AND week = ? AND source = 'AUTO'" + KEEP, [classId, wk].concat(keptSessions));

    // ② 已存在的手动值日视为占位，不重复排
    const [manual] = await conn.query(
      "SELECT session_id, member_id, class_date FROM duty WHERE class_id = ? AND week = ? AND source = 'MANUAL'", [classId, wk]
    );
    const manualKeys = new Set(manual.map(m => m.session_id + '#' + Number(m.member_id)));
    const manualDays = {};
    manual.forEach(m => {
      const d = String(m.class_date).slice(0, 10);
      (manualDays[d] = manualDays[d] || new Set()).add(Number(m.member_id));
    });

    const markDelta = new Map();   // memberId -> 本次新增次数

    for (const p of plan) {
      const day = manualDays[p.date] = manualDays[p.date] || new Set();
      for (let i = 0; i < p.memberIds.length; i++) {
        const mid = p.memberIds[i];
        if (!mid) continue;
        if (manualKeys.has(p.sessionId + '#' + mid)) continue;
        const ins = await conn.query(
          `INSERT IGNORE INTO duty (class_id, session_id, week, class_date, member_id, status, source)
           VALUES (?, ?, ?, ?, ?, 'PENDING', 'AUTO')`,
          [classId, p.sessionId, wk, p.date, mid]
        );
        if (!ins[0] || !ins[0].affectedRows) continue;   // 已存在同课次同人 → 幂等跳过
        await conn.query('UPDATE member SET last_duty_at = ? WHERE id = ?', [p.date, mid]);
        await conn.query(
          'INSERT INTO duty_log (duty_id, operator_id, action, to_member) VALUES ((SELECT id FROM duty WHERE class_id=? AND session_id=? AND week=? AND member_id=?), ?, ?, ?)',
          [classId, p.sessionId, wk, mid, op, 'CREATE', mid]
        );
        markDelta.set(mid, (markDelta.get(mid) || 0) + 1);
        created += 1;
      }
    }

    // ③ 被「本轮跳过」的人：不给值日，但消耗掉本轮名额
    for (const seq of (skipSeqs || [])) {
      const mid = ctx.idBySeq.get(seq);
      if (mid) markDelta.set(mid, (markDelta.get(mid) || 0) + 1);
    }
    /* ④（2026-10-07 删除）旧版在这里给「序号断层补上的那批人」也 +1 duty_count。
     *    那是 duty_count 兼作轮转游标留下的包袱：这批人根本没值过日，却被记成已值，
     *    「值日次数统计」因此虚高。现在轮转位置由 class.round_cursor_* 承载，
     *    duty_count **只反映真实的值日次数**，所以这段必须删掉。 */
    for (const [mid, delta] of markDelta) {
      await conn.query('UPDATE member SET duty_count = duty_count + ? WHERE id = ?', [delta, mid]);
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
  return created;
}

/**
 * 保洁课次轮转补齐的核心计算（apply 与 preview 共用同一份逻辑）。
 *
 * 为什么需要它：保洁与课次值日【共用同一序号轮转】，但 AI 上下文（buildAiContext /
 * buildShiftContext）里刻意【不含保洁】（避免模型误把保洁当普通课次去调动），
 * 因此 AI 计划里没有保洁，writePlan 也不会写保洁。而 writePlan 又会删除本周全部
 * AUTO 值日（含历史保洁），所以 AI 生成后保洁会「被清空却没补回」。
 *
 * - apply（writePlan 之后）调用：直接用已被 AI 计划更新过的 member.duty_count 继续轮转。
 * - preview（aiPlan）调用：dryRun=true 不写库，并通过 opt.markMap / opt.dayBusy
 *   模拟 AI 计划对「轮转池」与「当天已排」的影响，让预览里也能看到保洁安排。
 *
 * @param {object} conn 数据库连接（apply 时调用方需已在事务里）
 * @param {number} wk   周次
 * @param {object} opt  { operatorId, dryRun, markMap:Map<id,delta>, dayBusy:{date:Set<id>}, startFrom, keepSessions:number[] }
 * @returns {{created:number, rows:Array}} rows 可直接给前端渲染预览
 */
/**
 * AI 计划的「起点边界」：最早一条「非保持原样」课次的 (date, period)。
 * 使用者说「从周四第二节开始排」时，周四第二节之前的课次会被标 kept，
 * 于是边界 = 周四第二节 → 保洁也必须从这一刻起才排（否则会出现
 * 「课次从周四起、保洁却从周一起」这种自相矛盾的结果）。
 * @returns {null|{date:string, period:number}} null = 没有任何需要新排的课次
 */
function planStartBoundary(plan) {
  let best = null;
  (plan || []).forEach((p) => {
    if (!p || p.kept) return;
    const date = String(p.date || '').slice(0, 10);
    const period = Number(p.period);
    if (!date || !period) return;
    if (!best || date < best.date || (date === best.date && period < best.period)) {
      best = { date, period };
    }
  });
  return best;
}

async function buildCleaningPlan(conn, wk, opt = {}) {
  const operatorId = Number(opt.operatorId) || 0;
  const dryRun = !!opt.dryRun;
  const classId = Number(opt.classId) || 1;
  // 起点边界：null = 本周没有要新排的课次 → 保洁也不排
  const startFrom = opt.startFrom || null;
  const cfg = await week.getConfig(conn, classId, { fresh: true });
  const cal = await week.loadCalendar(conn);
  const shifts = await week.loadSessionShifts(conn, classId);
  const rules = await loadRules(conn, classId);

  const [sessRows] = await conn.query(
    `SELECT s.id, s.weeks, s.week_rule, s.day_of_week, s.period, s.group_scope, s.duty_count,
            c.name AS courseName, c.room
       FROM session s JOIN course c ON c.id = s.course_id
      WHERE s.class_id = ? AND s.kind = 'CLEAN'
      ORDER BY s.day_of_week, s.period, s.id`, [classId]
  );
  const sessions = sessRows.filter(s => week.matchesWeeks(s.weeks, wk, s.week_rule));
  if (!sessions.length) return { created: 0, rows: [] };

  const [memRows] = await conn.query(
    "SELECT id, name, student_no, group_tag, duty_count FROM member WHERE class_id = ? AND status = 'ACTIVE' AND " + NOT_TEST() + " AND group_tag <> 'X' AND duty_off = 0", [classId]
  );
  const markMap = opt.markMap || new Map();
  // preview：本周现有的 AUTO 行还没被删，但应用后会被删掉/重建 → 先从 base 里扣掉，
  // 否则保洁会跳过「本来可用的人」（这批人的标记马上就会被回滚）。
  // apply 不扣：那时 writePlan 已经执行完，duty_count 就是最新值。
  const roundBase = dryRun ? await loadWeekAutoCounts(conn, wk, opt.keepSessions, classId) : new Map();
  const roster = memRows.map(m => ({
    id: m.id,
    name: m.name,
    group: m.group_tag,
    seq: seqOf(m.student_no),
    // apply：直接用库里的 duty_count；preview：还原到「不含本周」再叠加 AI 计划带来的增量
    mark: Math.max(0, (Number(m.duty_count) || 0) - (roundBase.get(Number(m.id)) || 0))
      + (Number(markMap.get(m.id)) || 0)
  }));
  roster.sort((a, b) => (a.seq - b.seq) || (a.id - b.id));
  /* rosters[].mark 现在**只是 duty_count 的搬运工**（累计值日次数，用来维持
   * 「duty_count 与实际 duty 行对称」），**不参与选人**。
   * 旧版靠它的相对大小推断轮转位置（repairRoundMarks），2026-10-07 已废弃。 */
  const memberById = new Map(memRows.map(m => [m.id, m]));
  /* 轮转状态：AI 链路会把 validatePlan 推进过的 state 传进来（保洁必须接着课程值日排，
   * 不能从库里另读一份游标，否则同一周里保洁和课程值日会排到同一批人）。 */
  const state = opt.state || buildState(roster, await loadWeekCursors(conn, classId, wk, loadCursors(cfg)));
  const seqById = new Map(roster.map(r => [r.id, r.seq]));
  const groupBySeq = new Map(roster.map(r => [r.seq, r.group]));

  // 本周已有的保洁占用（手动 + 自动都算，避免重复排）
  const [existRows] = await conn.query(
    "SELECT session_id, member_id FROM duty WHERE class_id = ? AND week = ? AND status <> 'SWAPPED_OUT' AND session_id IN (?)",
    [classId, wk, sessRows.map(s => s.id)]
  );
  const bySession = {};
  existRows.forEach(d => {
    (bySession[d.session_id] = bySession[d.session_id] || new Set()).add(Number(d.member_id));
  });

  /**
   * 本周已经值过日的人（含全部课程值日、保洁与手动排班），用于保证
   * 「一轮里每人最多排一次」——课程值日与保洁值日共用同一个轮转池，
   * 不能同一个人在周一扫教室、周三又打扫 410。
   * preview（dryRun）时 DB 里还是上一轮的 AUTO 行，不能直接用查询结果，
   * 由调用方通过 opt.inWeek 传入「应用之后」的占用。
   */
  let inWeek = opt.inWeek;
  if (!(inWeek instanceof Set)) {
    const [weekRows] = await conn.query(
      "SELECT DISTINCT member_id FROM duty WHERE class_id = ? AND week = ? AND status <> 'SWAPPED_OUT'", [classId, wk]
    );
    inWeek = new Set(weekRows.map(r => Number(r.member_id)));
  }

  const rows = [];
  let created = 0;

  /* 轮转取人顺序 = 实际上课日期顺序（同日按节次、课次 id）。
   * ⚠️ 与 generate 同一道坑：不能按 day_of_week 迭代 —— 调休（MOVE）后 session 的
   * day_of_week 不变，调来的那天会被提前分配序号（2026-10-05 国庆调休 10/7→10/10 实锤）。 */
  const rotatePlan = [];
  for (const s of sessions) {
    const slot = week.resolveSlot(s.id, s.day_of_week, s.period, wk, shifts);
    if (!slot) continue;                       // 本周临时调成「不上」
    const classDate = week.classDateOf(cfg, wk, slot.day, cal);
    if (!classDate) continue;                  // 法定假日当天不上
    rotatePlan.push({ s, slot, classDate });
  }
  rotatePlan.sort((a, b) => (
    a.classDate < b.classDate ? -1
      : a.classDate > b.classDate ? 1
        : (Number(a.slot.period) - Number(b.slot.period)) || (a.s.id - b.s.id)
  ));

  for (const { s, slot, classDate } of rotatePlan) {
    // 跟随 AI 计划的起点：边界之前的保洁不排（对齐「从周四第二节开始排」这类要求）
    if (!startFrom) continue;
    if (classDate < startFrom.date
      || (classDate === startFrom.date && Number(slot.period) < startFrom.period)) continue;

    const taken = bySession[s.id] || new Set();
    const assigned = [];                       // 已有 + 本次新排（按展示顺序）
    taken.forEach((mid) => {
      const m = memberById.get(mid);
      if (m) assigned.push({ id: m.id, name: m.name, seq: seqOf(m.student_no) });
    });

    const need = Number(s.duty_count ?? 2) - taken.size;
    // 本周已有的保洁/手动占用：占掉本轮名额（保洁与课程值日共用同一个轮转池）
    taken.forEach((mid) => {
      const q = seqById.get(Number(mid));
      if (q) state.used[groupBySeq.get(q) === 'B' ? 'B' : 'A'].add(q);
    });
    if (need > 0) {
      const blocks = await loadDayBlocks(conn, classDate);
      // preview：把 AI 计划当天刚排的人也计入「当天已有值日」
      const extra = opt.dayBusy && opt.dayBusy[classDate];
      if (extra) extra.forEach(id => blocks.busy.add(Number(id)));
      const busySeqs = toSeqSet(blocks.busy, seqById);
      /* 取人：与 generate / AI 校验同源（common/round-robin.js）。
       * avoidSeqs = 本节已排；busySeqs = 当天已值日（avoidSameDay 时启用）；
       * softSeqs = 本周任何一天已值过日的人（含课程值日），优先不排、没人时才用。 */
      const picked = pickBySeq(roster, s.group_scope, need, state, {
        avoidSeqs: toSeqSet(taken, seqById),
        busySeqs,
        inBatchSeqs: busySeqs,
        avoidSameDay: !!rules.avoidSameDay,
        softSeqs: toSeqSet(inWeek, seqById)
      });
      for (const m of picked.chosen) {
        m.mark += 1;                           // duty_count 搬运：保洁也算一次值日
        if (!dryRun) {
          await conn.query(
            `INSERT IGNORE INTO duty (class_id, session_id, week, class_date, member_id, status, source)
             VALUES (?, ?, ?, ?, ?, 'PENDING', 'AUTO')`,
            [classId, s.id, wk, classDate, m.id]
          );
          await conn.query('UPDATE member SET last_duty_at = ? WHERE id = ?', [classDate, m.id]);
          await conn.query(
            'INSERT INTO duty_log (duty_id, operator_id, action, to_member) VALUES ((SELECT id FROM duty WHERE class_id=? AND session_id=? AND week=? AND member_id=?), ?, ?, ?)',
            [classId, s.id, wk, m.id, operatorId, 'CREATE', m.id]
          );
        }
        created += 1;
        taken.add(m.id);
        inWeek.add(m.id);
        assigned.push({ id: m.id, name: m.name, seq: m.seq });
      }
    }

    rows.push({
      sessionId: s.id,
      date: classDate,
      dayOfWeek: slot.day,
      dayText: '周' + (DAY_TEXT[slot.day - 1] || '?'),
      period: slot.period,
      course: s.courseName || '打扫410',
      room: slot.roomChanged ? slot.toRoom : (s.room || ''),
      groupScope: s.group_scope || null,
      dutyCount: Number(s.duty_count ?? 2),
      memberIds: assigned.map(a => a.id),
      memberSeqs: assigned.map(a => a.seq),
      names: assigned.map(a => a.name),
      isClean: true,
      kept: false,
      reason: need > 0 ? '主教室按轮转补齐' : '已有主教室，保持不变'
    });
  }

  if (!dryRun && roster.length) {
    const caseSql = 'UPDATE member SET duty_count = CASE id '
      + roster.map(r => `WHEN ${Number(r.id)} THEN ${Number(r.mark)}`).join(' ')
      + ' END WHERE id IN (' + roster.map(r => Number(r.id)).join(',') + ')';
    await conn.query(caseSql);
  }
  return { created, rows };
}

/** apply 用：AI 计划落库后，把本周保洁课次补成 AUTO 值日（startFrom = AI 计划的起点边界） */
async function fillCleaningByRotation(pool, wk, operatorId, startFrom, classId, state) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    /* opt.state 由调用方（AI 应用链路）传入 —— 保洁必须接着课程值日推进后的游标排，
     * 不能从库里另读一份。没有传（独立调用）时由 buildCleaningPlan 自行按周快照加载。 */
    const { created } = await buildCleaningPlan(conn, wk, { operatorId, dryRun: false, startFrom, classId, state });
    await conn.commit();
    return created;
  } catch (e) {
    await conn.rollback();
    throw e;
  } finally {
    conn.release();
  }
}

/**
 * aiPlan 预览用：模拟「先应用 AI 计划、再按轮转补齐保洁」的结果，不写库。
 * markMap 模拟 AI 计划给这些人新增的轮转次数，dayBusy 模拟 AI 计划当天的占用，
 * 这样预览里看到的保洁人选才和实际点击「应用到本周」后的结果一致。
 */
async function previewCleaning(pool, wk, ctx, v) {
  const conn = await pool.getConnection();
  const classId = ctx && ctx.cfg ? (ctx.cfg.classId || 1) : 1;
  try {
    const markMap = new Map();
    const dayBusy = {};
    (v.plan || []).forEach(p => {
      if (p.kept) return;                      // 保持原样：库里已有，duty_count 已反映
      (p.memberIds || []).forEach((mid) => {
        if (!mid) return;
        markMap.set(mid, (markMap.get(mid) || 0) + 1);
        const set = dayBusy[p.date] = dayBusy[p.date] || new Set();
        set.add(mid);
      });
    });
    (v.skipSeqs || []).forEach((seq) => {
      const mid = ctx.idBySeq.get(seq);
      if (mid) markMap.set(mid, (markMap.get(mid) || 0) + 1);
    });
    /**
     * 「应用之后」本周会值过日的人：AI 计划里的所有人（含保持原样的课次）
     * + 本轮跳过的人 —— 保洁轮转要避开他们，保证一轮里每人只排一次。
     * 不能直接用 DB 查询：此刻库里还躺着上一轮的 AUTO 行，马上就会被整批删掉。
     */
    const inWeek = new Set();
    (v.plan || []).forEach(p => (p.memberIds || []).forEach((mid) => { if (mid) inWeek.add(Number(mid)); }));
    (v.skipSeqs || []).forEach(seq => { const mid = ctx.idBySeq.get(seq); if (mid) inWeek.add(Number(mid)); });
    const [manualRows] = await conn.query(
      "SELECT DISTINCT member_id FROM duty WHERE class_id = ? AND week = ? AND source = 'MANUAL' AND status <> 'SWAPPED_OUT'", [classId, wk]
    );
    manualRows.forEach(r => inWeek.add(Number(r.member_id)));
    // 保洁跟随 AI 计划的起点（「从周四第二节开始排」→ 只从周四起排保洁）
    const startFrom = planStartBoundary(v.plan);
    // 「保持原样」的课次不会被删，它们现有的人要照旧算进轮转标记，不能一起扣掉
    const keepSessions = (v.plan || []).filter(p => p.kept).map(p => Number(p.sessionId)).filter(Boolean);
    /* 🔴 预览必须拿一份**副本**：buildCleaningPlan 会就地推进 state（游标前进、
     *    used 增补）。直接用 ctx.state 的话，光是「预览一次」就把游标推走了，
     *    随后真正应用时会从预览的终点接着排 —— 预览与应用结果不一致，
     *    而且每预览一次游标就多跑一段。 */
    const previewState = ctx.state ? {
      cursors: { A: ctx.state.cursors.A, B: ctx.state.cursors.B },
      used: { A: new Set(ctx.state.used.A), B: new Set(ctx.state.used.B) },
      allTurn: ctx.state.allTurn
    } : null;
    const { rows } = await buildCleaningPlan(conn, wk, {
      dryRun: true, markMap, dayBusy, startFrom, keepSessions, inWeek, classId, state: previewState
    });
    return rows;
  } catch (e) {
    // 保洁预览失败不该拖垮主计划：宁可不显示，也不要让整个生成报错
    console.error('[schedule] aiPlan cleaning preview fail', String((e && e.message) || e).slice(0, 200));
    return [];
  } finally {
    conn.release();
  }
}


async function loadRules(pool, classId) {
  const [rows] = await pool.query('SELECT * FROM schedule_rules WHERE class_id = ? ORDER BY id LIMIT 1', [Number(classId) || 1]);
  const r = rows[0] || {};
  return {
    sortByCount: !!r.sort_by_count,
    avoidSameDay: !!r.avoid_same_day,
    avoidBackToBack: !!r.avoid_back_to_back,
    cronEnabled: !!r.cron_enabled,
    cronWeekday: r.cron_weekday || 0,
    cronHour: r.cron_hour || 20,
    makeupDays: (r.makeup_days === undefined || r.makeup_days === null) ? 3 : Number(r.makeup_days)
  };
}

/* ---------------- 排班岗位槽（2026-10-28） ----------------
 * 背景：各班生活委员的值日制度不同（每节换人 / 一人包全天 / 某人固定周几），
 * 原先"按课程节次排"写死在 generate 主循环里，改制度就得改代码。
 * 做法：把"要排哪些岗位"抽成 duty_slot 表让生活委员自己填，系统只负责在
 * 每个槽上按序号轮转取人。
 *
 * ⚠️ 兼容铁律：**槽位表为空 = 未启用槽位制 = 完全走原逻辑**。
 *    现有班级一条记录都没有，生成行为与改动前逐字节一致。
 */

/** 读某班的槽位模板；返回空数组表示未启用 */
// loadSlots / slotOf 已收口到 common/schedule-core.js（与 cron-weekly 共用，单一真源，2026-10-30）

/**
 * 保洁课次是「事实」、岗位槽是「配置」—— 两者必须同时存在才排得出值日。
 *
 * 生活委员在弹层里勾了「每天 18:10 打扫主教室」，只写 duty_slot 是不够的：
 * 生成主循环遍历的是 session，没有 CLEAN 课次就一天也排不出来。而全系统
 * **没有任何入口能新建 CLEAN 课次**（后台 addSession 写死 'COURSE'、
 * course/upsert 不写 kind、课表导入明确只管 COURSE），所以在这里补齐。
 *
 * 幂等：该天已有 CLEAN 课次就跳过（绝不动用户已配好的保洁，例如周二的
 * 4 人大扫除）；主教室留空时课次名退化成「打扫主教室」。
 * @returns {Promise<number>} 本次新建的课次条数
 */
async function ensureCleanSessions(conn, classId, weekdays, needN) {
  const days = Array.from(new Set((weekdays || []).map(Number).filter(d => d >= 1 && d <= 7)));
  if (!days.length) return 0;
  const [had] = await conn.query(
    "SELECT DISTINCT day_of_week FROM session WHERE class_id = ? AND kind = 'CLEAN'", [classId]
  );
  const hadSet = new Set(had.map(r => Number(r.day_of_week)));
  const missing = days.filter(d => !hadSet.has(d));
  if (!missing.length) return 0;
  const [roomRows] = await conn.query('SELECT main_room FROM `class` WHERE id = ? LIMIT 1', [classId]);
  const room = String((roomRows[0] && roomRows[0].main_room) || '').trim();
  /* 复用本班已有保洁课次引用的课程；没有才新建。
   * 与后台「同课不同教室 = 两条 course 行」口径一致，避免把别的教室的
   * 保洁课程名字覆盖掉。 */
  const [ex] = await conn.query(
    "SELECT c.id FROM session s JOIN course c ON c.id = s.course_id WHERE s.class_id = ? AND s.kind = 'CLEAN' LIMIT 1",
    [classId]
  );
  let courseId = ex[0] ? Number(ex[0].id) : 0;
  if (!courseId) {
    const [ins] = await conn.query(
      'INSERT INTO course (class_id, name, teacher, room, course_type, created_by) VALUES (?, ?, ?, ?, ?, ?)',
      [classId, '打扫' + (room || '主教室'), '', room, 'ALL', 0]
    );
    courseId = Number(ins.insertId);
  }
  const n = Math.min(10, Math.max(1, Number(needN) || 1));
  for (const d of missing) {
    /* period=4 就是 18:10 —— class.period_time 里第 4 节是 16:30–18:10，
     * 系统里 CLEAN 一律排在第 4 节之后、第 5 节之前，前端文案统一显示「18 点前」。
     * 不要写成 5 或 null：展示顺序与轮转顺序都按 period 排（见 rotatePlan.sort）。 */
    await conn.query(
      "INSERT INTO session (class_id, course_id, kind, week_rule, weeks, day_of_week, period, group_scope, duty_count) " +
      "VALUES (?, ?, 'CLEAN', 'ALL', '', ?, 4, NULL, ?)",
      [classId, courseId, d, n]
    );
  }
  return missing.length;
}

/**
 * 主教室改名：把本班 CLEAN 课次引用的 course 名 / 房间同步成新主教室。
 *
 * 🔴 与后台 admin-web · lib/mod-course.js 的 syncMainRoomCleaning **同口径**：
 *    「大扫除」房间在前（410大扫除），「打扫」房间在后（打扫410），两者互斥。
 *    改一处必须同步另一处，否则后台改和小程序改会给同一批课次起两个名字。
 *
 * 幂等：已是目标名 / 房间就跳过。主教室**清空**时直接返回 —— 保留原课次名，
 * 不能退化成「打扫」（把 410 抹成空字符串是纯损失，没有收益）。
 */
async function renameCleanRoom(conn, classId, room) {
  const next = String(room == null ? '' : room).trim();
  if (!next) return 0;
  /* ⚠️ SQL 必须是**单个字面量**且自带 class_id：check-class-isolation 逐字面量扫描，
   *    拆成 "…FROM session…" + "WHERE s.class_id…" 两段会被判成「列课次没按班过滤」。 */
  const [rows] = await conn.query(
    "SELECT DISTINCT c.id, c.name, c.room FROM session s JOIN course c ON c.id = s.course_id WHERE s.class_id = ? AND s.kind = 'CLEAN'",
    [classId]
  );
  let n = 0;
  for (const c of rows) {
    let name = null;
    if (/大扫除/.test(c.name)) name = next + '大扫除';
    else if (/打扫/.test(c.name)) name = '打扫' + next;
    if (!name) continue;                                     // 非主教室保洁课次，跳过
    if (name === c.name && (c.room || '') === next) continue;  // 已是目标，跳过（幂等）
    await conn.query('UPDATE course SET name = ?, room = ? WHERE id = ?', [name, next, c.id]);
    n += 1;
  }
  return n;
}

async function loadPublish(pool, wk, classId) {
  const [rows] = await pool.query('SELECT * FROM schedule_publish WHERE class_id = ? AND week = ? LIMIT 1', [Number(classId) || 1, wk]);
  return rows[0] || null;
}

/**
 * 值日内容发生变更（生成 / AI 重排）后，如果本周已发布，则退回草稿。
 * 否则班级看到的仍是「已发布」状态，但内容已经和当初发布的不一致了。
 * 退回后需要超级管理员重新点「发布」，班群才会再收到一次通知。
 */
async function toDraftIfPublished(pool, wk, classId) {
  const pub = await loadPublish(pool, wk, classId);
  if (!pub || pub.status !== 'PUBLISHED') return false;
  await pool.query("UPDATE schedule_publish SET status = 'DRAFT', published_at = NULL WHERE class_id = ? AND week = ?", [Number(classId) || 1, wk]);
  return true;
}

/**
 * 读本周值日。@param shifts week.loadSessionShifts() 的结果（可省）
 *
 * duty 表**不存节次**，课次的星期 / 节次都是 JOIN session 得来的。临时调课
 * 把某节课挪走之后，session 那一行并没有变，所以这里必须再用 resolveSlot
 * 解析一次，否则值日页会显示「老时间」。日期不用在这里改：class_date 已经
 * 在写入调课时同步改过了。
 */
async function loadWeekDuties(pool, wk, shifts, classId, cfg, cal) {
  const [rows] = await pool.query(
    `       SELECT d.id, d.session_id, d.week, d.class_date, d.member_id, d.status, d.source, d.done_at,
              s.day_of_week, s.period, s.group_scope, s.kind AS sessionKind,
              c.name AS courseName, c.room,
              m.name AS memberName, m.group_tag AS memberGroup, m.student_no AS memberNo
       FROM duty d
       JOIN session s ON s.id = d.session_id
       JOIN course c ON c.id = s.course_id
       JOIN member m ON m.id = d.member_id
      WHERE d.class_id = ? AND d.week = ?
      /* 🔴 打扫410（kind='CLEAN'）按**节次**定位（它就是第4节），只在「同节次内」压到课次后面：
       *   ORDER BY class_date, period, (kind='CLEAN') —— 节次相同时课先行、保洁后，
       *   顺序即 第4节课 → 打扫410 → 第5节课（用户 2026-10-25 纠正：
       *   「打扫410不是每天最后，第一/二/三/四节、打扫410、第五节」）。
       * ⚠️ 绝不能把 (kind='CLEAN') 提到 period 前面：那会把保洁压到当天末尾（第5节之后），
       *    已实证错误（曾按此实现并被用户打回）。同节次内仅靠 d.id（插入序）定先后，
       *    会偶发「保洁跑到课次前面」。 */
      ORDER BY d.class_date, s.period, (s.kind = 'CLEAN'), s.id, d.id`, [Number(classId) || 1, wk]
  );
  return rows.map((d) => {
    // 2026-11-11：跨周调课搬过来的值日行，session_shift 仍挂在源周 key，
    // 裸 resolveSlot(目标周) 查不到会退回原星期 / 节次 ⇒ 必须用 dutySlotOf。
    // 2026-12-31：补传 cfg/cal 以匹配法定调休周叠加跨周补课的真实上课日期。
    const slot = week.dutySlotOf(d, shifts, wk, cfg, cal);
    if (!slot) return d;
    // 2026-12-17：仅换教室时日期/节次不变，但要把生效教室带下去给值日详情展示
    const roomPatch = slot.roomChanged
      ? { room: slot.toRoom, originRoom: d.room, roomChanged: true }
      : {};
    return Object.assign({}, d, { day_of_week: slot.day, period: slot.period }, roomPatch);
  });
}

function decorateDuty(d, periods, meId) {
  return {
    id: d.id,
    dutyId: d.id,
    sessionId: d.session_id,
    week: d.week,
    classDate: String(d.class_date).slice(0, 10),
    dayOfWeek: d.day_of_week,
    period: d.period,
    courseName: d.courseName,
    room: d.room || '',
    originRoom: d.originRoom || d.room || '',
    roomChanged: !!d.roomChanged,
    // kind 是 session 表的列（duty 表没有 kind 列），SQL 里必须 AS sessionKind，别写成 d.kind（会 1054）
    kind: d.sessionKind || 'COURSE',
    groupScope: d.group_scope,
    memberId: d.member_id,
    name: d.memberName,
    groupTag: d.memberGroup,
    seq: seqOf(d.memberNo),
    status: week.effectiveStatus({ status: d.status, class_date: d.class_date, period: d.period }, periods),
    rawStatus: d.status,
    source: d.source,
    isMine: d.member_id === meId
  };
}

/** 当日已有值日者 / 已请假者 —— 实现见 common/schedule-core.js（与 cron-weekly 共用） */


/**
 * 轮转取人（核心规则）—— 唯一实现已抽到 `common/schedule-core.js`，
 * 与 `cron-weekly` 的每周自动生成共用同一份，禁止再写第二份。
 * 规则摘要：一轮 = 全班每人各值一次；一轮里每人最多排一次（跨天也算重复）；
 * 本周排到 40 号 → 下周从 41 号继续 → 56 人排完重置回 1 号。
 */

/* ============================================================
 * 课前演讲：「每场人数规则」持久化（v3，2026-11-17）
 *   用户口径：「课前演讲设置规则，每周五下午的儿童文学只安排一个人课前演讲」。
 *   此前 `course_need` 只活在智能排班那一次指令里 —— 下周再排又回到每场 2 人。
 *   现在落库到 `speech_setting.slot_rules`，一键生成 / 智能排班 / 设置页三处同源。
 * ============================================================ */

/**
 * 把一行 session 按「本周实际落位」加工成演讲场次骨架项；返回 null 表示本周不上 / 非演讲节次。
 * 🔴 2026-11-28 跨周调课：唯一实现，speechGenerate / speechAiParse / loadSpeechSessions
 *    三处共用，杜绝「一处改了别处没改」（M1 同源漏改）。此前三处都是内联复制，
 *    全用 resolveSlot（只解析源周调出），漏了 incomingOf（跨周调入的补课），
 *    导致「第8周B组课调到第13周第1节」后课表显示补课、演讲却排不到那一场。
 * @param s        session 行（需含 id/day_of_week/period/group_scope/weeks/week_rule）
 * @param wk        当前周
 * @param cfg/cal   班级配置 / 校历
 * @param shifts    week.loadSessionShifts() 结果
 * @param extra     附加字段（courseName 等，原样带出）
 */
function speechSessionSlot(s, wk, cfg, cal, shifts, extra) {
  const slot = week.resolveSlot(s.id, s.day_of_week, s.period, wk, shifts);
  if (!slot) return null;
  /* 1.0.8.68：课次本周是否生效（隔周课：单周课/双周课各一条 session，本周只该出一条）。
     与生成端 speechCore.buildSlots 第 47 行同一口径 —— 少了这层，
     speechBoard 会把单周+双周两条都列出来（用户看到的「同一时段两节课」）。 */
  if (!week.matchesWeeks(s.weeks, wk, s.week_rule)) return null;
  const p = Number(slot.period);
  if (p !== speechCore.AM_PERIOD && p !== speechCore.PM_PERIOD) return null;
  const classDate = week.classDateOf(cfg, wk, slot.day, cal);
  if (!classDate) return null;
  return Object.assign({
    id: s.id, day_of_week: slot.day, period: p, group_scope: s.group_scope,
    weeks: s.weeks, week_rule: s.week_rule, class_date: classDate
  }, extra || {});
}

/**
 * 追加「从别的周调入本周」的补课场次（2026-11-28）。
 * 跨周 MOVE 的调入侧不属于该课次本周的常规落位 —— resolveSlot(sid, 目标周) 查不到
 * shiftKey(sid, 源周)，会退回课次原本的星期/节次（甚至被 weeks 过滤掉），必须像
 * 课表端 course/index.js 的 incomingOf 那样显式追加，否则演讲永远排不到补课那一场。
 * ⚠️ 只处理 AM(1)/PM(3) 演讲节次；补课的 group_scope 沿用原 session（跟课走）。
 * @param out      输出数组（原地 push）
 * @param sessRows 本周查出的原始 session 行（按 id 找补课对应课次）
 */
function appendIncomingSpeechSessions(out, sessRows, wk, cfg, cal, shifts) {
  week.incomingOf(shifts, wk).forEach((ov) => {
    const s = (sessRows || []).filter(x => Number(x.id) === Number(ov.sessionId))[0];
    if (!s) return;                       // 补课的课次不存在（脏数据），跳过
    const day = Number(ov.toDay) || Number(s.day_of_week);
    const p = Number(ov.toPeriod) || Number(s.period);
    if (p !== speechCore.AM_PERIOD && p !== speechCore.PM_PERIOD) return;  // 演讲只盯第1/3节
    const classDate = week.classDateOf(cfg, wk, day, cal);
    if (!classDate) return;
    /* weeks/week_rule 用课次原值保留给 AI 课名映射；buildSlots 里还有一层 matchesWeeks，
       但补课落位是本团队显式指定到本周的「多一次」课，不能用源周 weeks 再过滤 —— 见下行。 */
    out.push({
      id: s.id, day_of_week: day, period: p, group_scope: s.group_scope,
      // 🔴 补课必须用「未指定周次」= 每周生效，避免 buildSlots 的 matchesWeeks 把
      //    「weeks 只写了源周(如 8)」的补课在目标周(13)再次过滤掉（这是本 bug 的第二层）。
      weeks: '', week_rule: 'ALL', class_date: classDate,
      courseName: s.courseName || '', shiftedIn: true
    });
  });
}

/**
 * 本周可排演讲的场次（带课名）。
 * 与 speechGenerate / speechAiParse 原来的内联查询同一口径，抽出来给设置页复用，
 * 避免「设置页看到的场次」与「实际排的场次」对不上。
 */
async function loadSpeechSessions(db, classId, wk) {
  const cfg = await week.getConfig(db, classId, { fresh: true });
  const cal = await week.loadCalendar(db);
  const [rows] = await db.query(
    `SELECT s.id, s.day_of_week, s.period, s.group_scope, s.weeks, s.week_rule, c.name AS courseName
       FROM session s JOIN course c ON c.id = s.course_id
      WHERE s.class_id = ? AND s.kind = 'COURSE' ORDER BY s.day_of_week, s.period`, [classId]
  );
  const shifts = await week.loadSessionShifts(db, classId);
  const out = [];
  rows.forEach(s => {
    const item = speechSessionSlot(s, wk, cfg, cal, shifts, { courseName: s.courseName || '' });
    if (item) out.push(item);
  });
  appendIncomingSpeechSessions(out, rows, wk, cfg, cal, shifts);
  return out;
}

/**
 * 解析 slot_rules →「格子 map」`{"day|slot": 1}`（只认 need=1，2 人=默认不落库）。
 * v4（2026-11-20）：规则从「按课次 sid」升级为「周几 × 上午/下午」格子 —— 用户口径
 *   「可单独设置周几的上午或下午课前演讲安排几个人」。一个格子命中该时段**所有**课次。
 *   兼容旧格式 {sid,need:1}：借 sessions 把 sid 反查成其 day/period 再落格子，
 *   这样升级前已配的「儿童文学周五下午 1 人」不会突然失效（无需动生产数据）。
 * ⚠️ 脏 JSON / 空值一律当「没有规则」：设置坏了不能让整周排不了班。
 * @param {string|Array} raw    speech_setting.slot_rules
 * @param {Array} sessions      本周课次（含 id/day_of_week/period），仅旧格式兼容时用
 * @returns {{[cellKey:string]:1}} cells  key = `${day}|${'AM'|'PM'}`
 */
function parseSlotRules(raw, sessions) {
  const cells = {};
  if (!raw) return cells;
  let arr = raw;
  if (typeof raw === 'string') {
    try { arr = JSON.parse(raw); } catch (e) { return cells; }
  }
  const sess = Array.isArray(sessions) ? sessions : [];
  const cellOf = (s) => {
    const d = Number(s && s.day_of_week);
    const p = Number(s && s.period);
    const sl = p === speechCore.AM_PERIOD ? 'AM' : (p === speechCore.PM_PERIOD ? 'PM' : '');
    return (d >= 1 && d <= 5 && sl) ? (d + '|' + sl) : '';
  };
  (Array.isArray(arr) ? arr : []).forEach(it => {
    if (!it || Number(it.need) !== 1) return;   // 只认 need=1；need=2 是默认，不落库
    const slot = it.slot === 'AM' || it.slot === 'PM' ? it.slot : '';
    const day = Number(it.day);
    if (day >= 1 && day <= 5 && slot) {          // 新格式：周几 + 上下午
      cells[day + '|' + slot] = 1;
      return;
    }
    const sid = Number(it.sid);                  // 旧格式：sid → 借 session 反查格子
    if (sid > 0) {
      const s = sess.filter(x => Number(x.id) === sid)[0];
      const key = s ? cellOf(s) : '';
      if (key) cells[key] = 1;
    }
  });
  return cells;
}

/**
 * 把「格子 map」展开成 buildSlots 需要的 `{[sessionId]:1}` override：
 * 某课次所在格子命中 need=1 ⇒ 该课次排 1 人。规则按格子走，调课后仍跟周几时段。
 */
function gridToSidMap(cells, sessions) {
  const map = {};
  (Array.isArray(sessions) ? sessions : []).forEach(s => {
    const d = Number(s.day_of_week);
    const p = Number(s.period);
    const sl = p === speechCore.AM_PERIOD ? 'AM' : (p === speechCore.PM_PERIOD ? 'PM' : '');
    if (d >= 1 && d <= 5 && sl && cells[d + '|' + sl] === 1) map[s.id] = 1;
  });
  return map;
}

/** 读本班规则格子 map（无行 / 无列 / 脏值都返回空对象） */
async function loadSlotRules(db, classId, sessions) {
  const [rows] = await db.query('SELECT slot_rules FROM speech_setting WHERE class_id = ?', [classId]);
  return parseSlotRules(rows[0] && rows[0].slot_rules, sessions);
}

/* 演讲游标与发布/撤回（2026-11-28 抽共享层）：四个纯函数 + publishWeek
 * 唯一实现在 common/speech-core.js，与 admin-web 后台共用同一份真源（M1 同源防漂移）。
 * 门禁 check-speech-cursor-advance / check-speech-stale-base 也从该文件取函数体真跑。 */
const { parseCursorPair, startCursorsOf, generationStartOf, saveSpeechCursors } = speechCore;

/**
 * 调课后重排周计划（2026-11-28）：源周必排；目标周只有在「前一周已排班」时
 * 才继续按当前游标轮转。纯函数，门禁用真实函数体回放四种边界。
 */
function resyncWeekPlan(weeks, srcWeek, hasPrev) {
  const src = Number(srcWeek) || Number((weeks || [])[0]) || 0;
  const list = Array.from(new Set((weeks || []).map(Number).filter(Boolean)));
  const ordered = [src].concat(list.filter(w => w !== src));
  const out = [];
  for (const wk of ordered) {
    if (wk !== srcWeek && !hasPrev(wk - 1)) continue;
    out.push(wk);
  }
  return out;
}

/** 某周是否已有排班行：目标周「前一周排过了」才继续轮转的判据 */
async function hasScheduledRows(pool, kind, classId, wk) {
  const table = kind === 'speech' ? 'speech' : 'duty';
  const [rows] = await pool.query('SELECT COUNT(*) AS n FROM ' + table + ' WHERE class_id = ? AND week = ?', [classId, wk]);
  return Number(rows[0] && rows[0].n) > 0;
}

const routes = {
  listWeek: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const wk = Number(payload.week);
      if (!wk) throw new BizError(41001, '参数错误');
      const pool = getPool();
      // v0.7.16：教职工可传 classId 查看自己绑定班级的值日（resolveClassId 做范围校验）
      const classId = await guard.resolveClassId(pool, ctx, payload);
      const cfg = await week.getConfig(pool, classId, { fresh: true });
      const periods = week.periodMap(cfg);
      const me = guard.requireBind(ctx);
      const admin = guard.isAdmin(ctx.member);
      const pub = await loadPublish(pool, wk, classId);
      const published = !!(pub && pub.status === 'PUBLISHED');
      if (!admin && !published) {
        return { status: 'DRAFT', unpublished: true, days: [], warnings: [] };
      }
      const [shifts, cal] = await Promise.all([
        week.loadSessionShifts(pool, classId),
        week.loadCalendar(pool)
      ]);
      const rows = await loadWeekDuties(pool, wk, shifts, classId, cfg, cal);
      const dayMap = {};
      rows.forEach(d => {
        const date = String(d.class_date).slice(0, 10);
        if (!dayMap[date]) {
          dayMap[date] = { date, weekday: week.weekdayOf(date), duties: [] };
        }
        dayMap[date].duties.push(decorateDuty(d, periods, me.id));
      });
      const days = Object.keys(dayMap).sort().map(k => dayMap[k]);
      return {
        status: published ? 'PUBLISHED' : 'DRAFT',
        unpublished: false,
        archived: wk < week.currentWeek(cfg),
        days,
        warnings: []
      };
    }
  },

  /**
   * 手动排班板（超级管理员）：返回本周「全部课次」——包括尚无值日的空课次——
   * 以及名册与当天的占用 / 请假信息，供手动把成员安排到某节课值日。
   *
   * 与 listWeek 的关键区别：listWeek 是按「已有值日」反推日期分组，没有值日的课次
   * 根本不会出现，所以无法给空课次安排第一个人。手动排班必须看到全部课次。
   */
  manualBoard: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const wk = Number(payload.week);
      if (!wk) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      const cfg = await week.getConfig(pool, classId, { fresh: true });
      const periods = week.periodMap(cfg);
      const cal = await week.loadCalendar(pool);
      const pub = await loadPublish(pool, wk, classId);
      const shifts = await week.loadSessionShifts(pool, classId);

      const [sessRows] = await pool.query(
        `SELECT s.id, s.weeks, s.week_rule, s.day_of_week, s.period, s.group_scope, s.duty_count, s.kind,
                c.name AS courseName, c.room, c.teacher
           FROM session s JOIN course c ON c.id = s.course_id
          WHERE s.class_id = ?
          ORDER BY s.day_of_week, s.period, s.id`, [classId]
      );
      // 先按周次过滤，再套临时调课：本周临时不上的课次不该出现在排班板里
      const sessions = [];
      sessRows.forEach((s) => {
        if (!week.matchesWeeks(s.weeks, wk, s.week_rule)) return;
        const slot = week.resolveSlot(s.id, s.day_of_week, s.period, wk, shifts);
        if (!slot) return;
        sessions.push(Object.assign({}, s, {
          day_of_week: slot.day, period: slot.period, shifted: slot.shifted,
          room: slot.roomChanged ? slot.toRoom : s.room,
          originRoom: s.room, roomChanged: !!slot.roomChanged
        }));
      });
      /* 跨周调入的补课也要出现在手动排班板：常规 resolveSlot 只解析源周调出，
       * 目标周查不到 shiftKey(sid, 源周)，会退回原落位/被 weeks 挡 —— 课表显示
       * 「自第 N 周调入」而手动板看不到、无法给它安排第一个人（M1 同源，与
       * generate / buildAiContext / cron-weekly 的 incomingDutyPlan 一致）。
       * 传原始 sessRows（含 weeks 不含本周的课次），落位直接取 x.slot。 */
      incomingDutyPlan(sessRows, wk, cfg, cal, shifts, week).forEach(x => {
        sessions.push(Object.assign({}, x.s, {
          day_of_week: x.slot.day, period: x.slot.period, shifted: true,
          room: x.slot.roomChanged ? x.slot.toRoom : x.s.room,
          originRoom: x.s.room, roomChanged: !!x.slot.roomChanged
        }));
      });

      // 本周已排值日（换出的不计入：这些人已经不再负责该课次）
      const duties = (await loadWeekDuties(pool, wk, shifts, classId, cfg, cal)).filter(d => d.status !== 'SWAPPED_OUT');
      // 2026-12-31：按 `${session_id}#${date}` 精确归组课次日期（向后兼容无日期兜底）。
      // 旧实现只按 session_id 归组，同一课次本周既有常规课又有跨周调入补课时，
      // 会把常规课已排的人复制显示到补课格（两格 filled 相同）。
      const bySession = {};
      duties.forEach(d => {
        const date = String(d.class_date || '').slice(0, 10);
        const key = date ? d.session_id + '#' + date : String(d.session_id);
        (bySession[key] = bySession[key] || []).push(d);
      });
      const membersOfSession = (sid, date) => bySession[sid + '#' + date] || bySession[String(sid)] || [];

      const dayMap = {};
      sessions.forEach(s => {
        const date = week.classDateOf(cfg, wk, s.day_of_week, cal);
        if (!date) return;   // 放假且无调课：本周不上，不排值日
        if (!dayMap[date]) {
          dayMap[date] = { date, weekday: week.weekdayOf(date), busyIds: [], leaveIds: [], sessions: [] };
        }
        const members = membersOfSession(s.id, date)
          .map(d => decorateDuty(d, periods, 0))
          .sort((a, b) => (a.seq || 0) - (b.seq || 0));
        dayMap[date].sessions.push({
          sessionId: s.id,
          period: s.period,
          courseName: s.courseName,
          room: s.room || '',
          teacher: s.teacher || '',
          // CLEAN = 保洁课次（打扫 410）→ 前端显示「18点前」，与值日页口径一致
          kind: s.kind || 'COURSE',
          groupScope: s.group_scope || null,
          dutyCount: Number(s.duty_count ?? 1),
          classDate: date,
          members,
          filled: members.length
        });
      });
      // 🔴 每个日期内的课次按「节次」排序，同节次内打扫410(CLEAN)压在课次后面：
      //    顺序 = 第4节课 → 打扫410 → 第5节（用户 2026-10-25 纠正：保洁不是每天最后，
      //    其节次本就是第4节）。节次是主键，CLEAN 只是同节次内的 tie-breaker，
      //    绝不能提到 period 前面（那会把它压到第5节之后）。
      Object.keys(dayMap).forEach((date) => {
        dayMap[date].sessions.sort((a, b) =>
          (Number(a.period) - Number(b.period))
          || ((a.kind === 'CLEAN') ? 1 : 0) - ((b.kind === 'CLEAN') ? 1 : 0)
          || (a.sessionId - b.sessionId)
        );
      });
      const days = Object.keys(dayMap).sort().map(k => dayMap[k]);

      // 同日占用（含当天别节课的人）：手动添加/换人时的硬规则之一
      duties.forEach(d => {
        const date = String(d.class_date).slice(0, 10);
        const day = dayMap[date];
        if (day && day.busyIds.indexOf(d.member_id) < 0) day.busyIds.push(d.member_id);
      });

      // 请假（按天匹配，同一人可能只请其中几天）
      const dates = days.map(d => d.date);
      if (dates.length) {
        const [leaveRows] = await pool.query(
          `SELECT member_id, start_date, end_date FROM leave_request
            WHERE class_id = ? AND status = 'APPROVED' AND end_date >= ? AND start_date <= ?`,
          [classId, dates[0], dates[dates.length - 1]]
        );
        const leaves = leaveRows.map(r => ({
          memberId: r.member_id,
          from: week.dateStr(r.start_date),
          to: week.dateStr(r.end_date)
        }));
        days.forEach(day => {
          day.leaveIds = leaves.filter(l => l.from <= day.date && day.date <= l.to).map(l => l.memberId);
        });
      }

      // 名册（可安排的人）：只取在用成员。
      // 例外：测试账号状态是 LEAVE，但超管手动排班需要它们（需求④：排进课次后登进去换班，
      // 验证主账号能否收到换班通知），所以这里对 0000000000% 放行。
      const [memRows] = await pool.query(
        "SELECT id, name, student_no, group_tag, duty_count FROM member WHERE class_id = ? "
        + "AND (status = 'ACTIVE' OR student_no LIKE '" + TEST_NO_PREFIX + "%') AND group_tag <> 'X' AND duty_off = 0", [classId]
      );
      const roster = memRows.map(m => ({
        id: m.id,
        name: m.name,
        groupTag: m.group_tag,
        seq: seqOf(m.student_no),
        dutyCount: Number(m.duty_count) || 0,
        test: isTestNo(m.student_no)
      })).sort((a, b) => (a.seq - b.seq) || (a.id - b.id));

      const allMembers = [];
      days.forEach(d => d.sessions.forEach(s => s.members.forEach(m => allMembers.push(m))));
      const people = new Set(allMembers.map(m => m.memberId)).size;

      return {
        week: wk,
        published: !!(pub && pub.status === 'PUBLISHED'),
        days,
        roster,
        stats: { total: allMembers.length, people, sessions: sessions.length }
      };
    }
  },

  /** 一键生成 / 重新生成 / 沿用上周（幂等：先删本周 AUTO） */
  generate: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const wk = Number(payload.week);
      if (!wk) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      const cfg = await week.getConfig(pool, classId, { fresh: true });
      const rules = await loadRules(pool, classId);
      const cal = await week.loadCalendar(pool);
      const conn = await pool.getConnection();
      const warnings = [];
      let created = 0;
      let roundReset = false;    // 本次生成中是否开过新一轮（1→56 排完）
      let holidaySkipped = 0;    // 因法定放假跳过的课次数
      let shiftSkipped = 0;      // 因「临时调课 · 本周不上」跳过的课次数
      let keptManualSessions = 0; // 因「已手动排满」而被原样保留的课次数（2026-10-08）
      /*
       * v0.7.22 需求②实锤：「按序号轮转」每次都报 50000 的真凶 ——
       * roundFix 原先 `const` 在 try 块**内**声明，而 try/finally **之后**的
       * console.log 与 return 都引用它 → 块级作用域外引用 = ReferenceError:
       * 「roundFix is not defined」。此时事务**已经 commit**（库里落了行），
       * 但响应仍是 50000 —— 表现为「生成成功却报错、每次都失败」。
       * 修法：声明提到 try 外（与其它计数器同层），try 内只做赋值。
       * （cron-weekly 的同名声明本就在 try 外，无需改；超管 toast 里那句
       *   「（roundFi…」就是这次靠 v0.7.22 的诊断透出第一眼看到的。）
       */
      /* 本次生成的起止游标：start 用于写按周快照（幂等），end 用于推进全局游标。
       * 2026-10-07 起轮转位置显式化，不再由 duty_count 反推。 */
      let curStart = { A: 0, B: 0 };
      let curEnd = { A: 0, B: 0 };
      try {
        await conn.beginTransaction();
        /* 跨周调入课次的源周 weeks 可能不含本周（如某周把周三第5节《音乐基础》补到本周），
         * 故 incomingDutyPlan 必须用**未过滤**的 rawSessions 按 sessionId 找到它；
         * 常规轮转循环仍用 matchesWeeks 过滤后的 sessions（与 buildAiContext 同源，M1）。 */
        const rawSessions = (await conn.query(
          `SELECT s.id, s.week_rule, s.weeks, s.day_of_week, s.period, s.group_scope, s.duty_count, s.kind
             FROM session s WHERE s.class_id = ? ORDER BY s.day_of_week, s.period`, [classId]
        ))[0];
        const sessions = rawSessions.filter(s => week.matchesWeeks(s.weeks, wk, s.week_rule));
        /*
         * 需求 D：无课次时**必须报错**，不能静默返回 0 条。
         * 原先没有这道守卫 —— 本班没有课程表（无 session 骨架）时会走正常返回路径，
         * 前端提示「生成成功」而值日表依旧空白，属「点了没反应」类缺陷。
         * 对照：buildCleaningPlan 早有 `if (!sessions.length) return { created: 0, rows: [] }`，
         * aiPlan 也早有 41002 —— 只有 generate 是漏的。抛出即回滚（此时尚未写入任何行）。
         */
        if (!sessions.length) {
          throw new BizError(41002, '本班尚未录入课程表，无法生成值日安排（请等教务系统接入或联系超级管理员录入课次）');
        }
        // 临时调课：conn 也有 .query，直接当 pool 用，保证与本次事务同一个快照；按班取防跨班串台
        const shifts = await week.loadSessionShifts(conn, classId);

        // ── 轮转名册 ──
        const [memRows] = await conn.query(
          "SELECT id, student_no, group_tag, duty_count FROM member WHERE class_id = ? AND status = 'ACTIVE' AND " + NOT_TEST() + " AND group_tag <> 'X' AND duty_off = 0", [classId]
        );
        // 本周已有的 AUTO 值日马上会被下面的 DELETE 删掉，所以 duty_count 要先扣掉它们，
        // 否则「重新生成同一周」会把这批次数算重（duty_count 必须与实际 duty 行对称）。
        const ownAuto = await loadWeekAutoCounts(conn, wk, null, classId);
        const roster = memRows.map(m => ({
          id: m.id,
          group: m.group_tag,
          seq: seqOf(m.student_no),
          /* mark 现在**只是 duty_count 的搬运工**（累计值日次数），**不参与选人**。
           * 轮转位置由下面的 state（游标）承载。 */
          mark: Math.max(0, (Number(m.duty_count) || 0) - (ownAuto.get(Number(m.id)) || 0))
        }));
        roster.sort((a, b) => (a.seq - b.seq) || (a.id - b.id));
        const seqById = new Map(roster.map(r => [r.id, r.seq]));
        const seqGroupOf = new Map(roster.map(r => [r.seq, r.group === 'B' ? 'B' : 'A']));
        /* 岗位槽模板（2026-10-28）：空数组 = 未启用槽位制，下面完全走原逻辑。
         * 与 sessions 同一个事务快照读，保证本次生成看到的是同一份制度。 */
        const slots = await loadSlots(conn, classId);
        /* 保洁（18:10 打扫主教室）一旦配过槽，本班保洁的排班权就**完全交给槽位**：
         * 没配的星期一律不排，而不是回落到 duty_count 硬排 2 人。
         * 否则生活委员在弹层里取消某天后，那天仍会冒出值日，用户以为设置没生效。 */
        const cleanMode = slots.some(x => x.kind === 'CLEAN');
        /* 同一 (日期, 槽) 只取一次人 —— 一人包全天时当天每节都要写同一个人，
         * 不能每节重新轮转一次（那会退化成「每节换人」）。
         * key = `${classDate}|${slotId}`，value = 该槽这批人（roster 元素）。 */
        const slotCache = new Map();
        /* 轮转起点 = 本周快照（重复生成同一周 ⇒ 幂等）；无快照则接着全局游标。 */
        // 1.0.8.93 调课后强制重排：跳过同周幂等快照，直接以当前全局游标起跑，名单按预期后移。
        curStart = payload.forceFromCurrent
          ? loadCursors(cfg)
          : await loadWeekCursors(conn, classId, wk, loadCursors(cfg));
        const state = buildState(roster, curStart);
        /*
         * ⚠️ v0.7.23 删掉了这里原有的「全员 mark > 0 → 全班 duty_count 清零，从 1 号重开」；
         *    v0.7.31（2026-10-07）进一步把轮转位置从 duty_count 里彻底搬走 ——
         *    现在游标是一个显式数字（class.round_cursor_a/b + duty_week_cursor 快照），
         *    相对大小、连续段推测这些都不存在了，「清零」这类事故也就没有发生的土壤。
         *
         * 铁律（沿用）：**duty_count 是统计口径**（累计值日次数，须与实际 duty 行对称），
         * 任何人任何路径都不要把它整体归零；**轮转位置由游标承载**，只增不回退
         * （除非回绕开新一轮）。该约束由 scripts/check-round-robin.js 守着（含变异自证）。
         */

        // 沿用上周：上周 session -> member 映射
        let carryMap = {};
        if (payload.fromWeek) {
          const [prev] = await conn.query(
            `SELECT d.session_id, d.member_id, d.status FROM duty d WHERE d.class_id = ? AND d.week = ? AND d.status != 'SWAPPED_OUT'`,
            [classId, Number(payload.fromWeek)]
          );
          prev.forEach(p => {
            if (!carryMap[p.session_id]) carryMap[p.session_id] = [];
            carryMap[p.session_id].push(p.member_id);
          });
        }

        await conn.query("DELETE FROM duty WHERE class_id = ? AND week = ? AND source = 'AUTO'", [classId, wk]);
        // v0.7.25：作废全部悬空申请（§73 —— 引用的 duty 已不存在的待确认申请永远无法确认）
        await conn.query(
          `UPDATE swap_request SET status = 'CANCELLED'
            WHERE status IN ('PENDING_PEER','PENDING_ADMIN')
              AND NOT EXISTS (SELECT 1 FROM duty d WHERE d.id = duty_id)`
        );
        const [manualDuties] = await conn.query(
          "SELECT DISTINCT session_id, class_date, member_id FROM duty WHERE class_id = ? AND week = ? AND source = 'MANUAL' AND status <> 'SWAPPED_OUT'",
          [classId, wk]
        );
        const assignedByDate = {};
        /**
         * 本周已经值过日的人（含手动排班）。轮转时要把他们排除掉，保证
         * 「一轮里每人最多排一次」——否则同一个人会在周一、周三各值一次。
         */
        const assignedWeek = new Set();
        /* 每个课次已被手动排班的人数（课次 id -> 人）。
         * 🔴 2026-10-08 用户口径「若我已经有手动排班，则一键生成的值日接着我已有排班继续生成」：
         *   手动排过的课次**要原样保留、只补空缺名额**，不能被generate 追加成双倍人数。
         *   （旧实现直接 `const n = s.duty_count` 无视已有手动行 ⇒ 一课次排 2 人手动 + 2 人自动 = 4 人。）*/
        // 2026-12-31：按 `${session_id}#${classDate}` 精确扣减手动已排名额（向后兼容无日期兜底）。
        // 旧实现只按 session_id 归组，同一课次本周既有常规课又有跨周调入补课时，
        // 常规课的手动排班会误扣跨周补课的名额。
        const manualFilled = {};
        manualDuties.forEach(m => {
          const date = String(m.class_date || '').slice(0, 10);
          (assignedByDate[date] = assignedByDate[date] || new Set()).add(m.member_id);
          assignedWeek.add(m.member_id);
          const sid = Number(m.session_id);
          const key = date ? sid + '#' + date : String(sid);
          (manualFilled[key] = manualFilled[key] || new Set()).add(Number(m.member_id));
          /* 手动排的人**算「本轮已排」**：并进 state.used，轮转就从他之后接着往下走，
           * 而不是把同一周里剩下的课次再排一遍同一个人（这才是「接着已有排班继续」）。*/
          const q = seqById.get(Number(m.member_id));
          if (q) state.used[seqGroupOf.get(q) || 'A'].add(q);
        });

        /* ① 先把每个课次「实际上课的日期」算出来（含临时调课 MOVE 的落位与法定假日跳过） */
        const rotatePlan = [];
        for (const s of sessions) {
          // 临时调课优先：OFF → 本周这节课不上，不排值日；
          // MOVE → 用调课后的星期 / 节次算日期。
          const slot = week.resolveSlot(s.id, s.day_of_week, s.period, wk, shifts);
          if (!slot) { shiftSkipped += 1; continue; }
          // 法定假日当天不上课 → 不排值日；有调课记录 → 用调课后的日期
          const classDate = week.classDateOf(cfg, wk, slot.day, cal);
          if (!classDate) { holidaySkipped += 1; continue; }
          rotatePlan.push({ s, slot, classDate });
        }
        /* 2026-11-28：跨周调课的调入侧（别的周把课补到本周）——常规 resolveSlot 解析不到
           （shiftKey 用的是源周），必须单独追加，否则课表显示「自第8周调入」、值日却不排。
           与课表/演讲/duty 读取端同源，统一走共享内核 incomingDutyPlan。 */
        incomingDutyPlan(rawSessions, wk, cfg, cal, shifts, week).forEach(x => rotatePlan.push(x));
        /* ② 轮转取人顺序 = **实际上课日期**顺序（同日再按节次、课次 id）。
         * ⚠️ 不能按 SQL 的 day_of_week 顺序迭代：调休（MOVE）只是把「周三的课」挪到周六上，
         * session 行的 day_of_week 仍是 3 —— 按 星期几 迭代会让调来的那天（如 10/10）
         * 排在 10/8、10/9 **前面**被分配轮转序号（2026-10-05 用户实锤：
         * 国庆调休 10/7→10/10 后，序号轮转顺序变成 10 号、8 号、9 号）。
         * 与 aiPlan 的 plan.sort(date, period) 同一口径；buildCleaningPlan 同步修复。 */
        rotatePlan.sort((a, b) => (
          a.classDate < b.classDate ? -1
            : a.classDate > b.classDate ? 1
              /* 🔴 先按节次；同节次内打扫410（CLEAN）压在课次后面，即
               *   第4节课 → 打扫410 → 第5节（用户 2026-10-25 纠正：保洁节次就是第4节，
               *   「不是每天最后」）。⚠️ CLEAN 只是同节次 tie-breaker，绝不能提到 period 前。
               *   轮转取人顺序必须与展示顺序同口径，否则人对了、位置仍错。 */
              : (Number(a.slot.period) - Number(b.slot.period))
                || ((a.s.kind === 'CLEAN') ? 1 : 0) - ((b.s.kind === 'CLEAN') ? 1 : 0)
                || (a.s.id - b.s.id)
        ));
        for (const { s, slot, classDate } of rotatePlan) {
          /* 本课次名额 = 课次应排人数 − **已被手动排班占用的人数**。
           * 🔴 2026-10-08 用户口径「若我已经有手动排班，则一键生成的值日接着我已有排班继续生成」：
           *   手动排过的人已经占了这个课次的坑，自动生成只**补剩下的空缺**。
           *   旧实现直接取 `s.duty_count` 无视已有手动行 ⇒ 手动排 2 人的课次又被自动追加 2 人 = 4 人。*/
          const manualKey = Number(s.id) + '#' + classDate;
          const manualSet = manualFilled[manualKey] || manualFilled[String(Number(s.id))] || new Set();
          const alreadyFilled = manualSet.size;
          /* ── 槽位模式（2026-10-28）─────────────────────────────────
           * 本课次匹配到岗位槽时按槽取人，一套逻辑覆盖三种制度：
           *   全天槽(period=null) → 当天所有课次复用 slotCache 同一批人
           *   精确槽(period=n)     → 每节各一槽，等价于原「每节换人」
           *   固定槽(fixedSeq)     → 直接指定，不推进轮转游标
           * 匹配不到槽 → 走下面的原逻辑（槽位与自由排班可共存）。 */
          const slotRec = slots.length ? slotOf(slots, slot.day, slot.period, s.kind) : null;
          /* 保洁由槽位定义：配了 CLEAN 槽的班，保洁课次只认 CLEAN 槽 ——
           * 没配到槽、或只蹭到普通课次槽（那种槽的人已经在上大课值日了），都不排。 */
          if (s.kind === 'CLEAN' && cleanMode && (!slotRec || slotRec.kind !== 'CLEAN')) continue;
          /* 🔴 人数口径（两条规则，别混）：
           *   ① duty_count = 0 = 课次级显式「不排值日」（书香校园那类，生产库现有 5 节）
           *      —— 最具体的设置，连槽位也不排，否则用户给那天建了槽就把「不排」冲掉了；
           *   ② 其余一律以槽位 needN 为准：duty_count 只是课次级默认值（生产库 80 节全是 2），
           *      拿它兜底会把 needN=3/4 截成 2 人 —— 用户在弹层里填的人数当场失效。 */
          // 每节应排人数单一真源 resolveNeed：duty_count=0=不排值日，否则取槽位 needN，再减手动已排
          const n = resolveNeed(s, slots, alreadyFilled, slot.day, slot.period, s.kind);
          /* 手动排满（或超额）⇒ 这个课次整个跳过：一行都不动，
           * 轮转游标也**不为它前进**（它没消耗轮转名额，是手工插队的）。 */
          if (n <= 0) { keptManualSessions += 1; continue; }
          const blocks = await loadDayBlocks(conn, classDate);
          const inBatch = assignedByDate[classDate] || new Set();

          // 沿用上周：先尝试把上周同课次的人原样带过来
          let chosen = [];
          const exclude = new Set();
          if (payload.fromWeek && carryMap[s.id]) {
            const byId = new Map(roster.map(r => [r.id, r]));
            carryMap[s.id].forEach(id => {
              const m = byId.get(id);
              if (!m || exclude.has(m.id)) return;
              if (s.group_scope && m.group !== s.group_scope) return;
              // 请假不再过滤（2026-10-07 口径）：沿用人选时也不因请假剔除
              if (assignedWeek.has(m.id)) return;          // 本周已经值过日，不再重复
              if (rules.avoidSameDay && (blocks.busy.has(m.id) || inBatch.has(m.id))) return;
              chosen.push(m);
              exclude.add(m.id);
              /* 沿用人选同样算「本轮已排」，否则序号在游标之后的这批人
               * 会被后续课次当成没排过再排一次。 */
              state.used[m.group === 'B' ? 'B' : 'A'].add(m.seq);
            });
            chosen.forEach(m => { m.mark += 1; });
          }
          if (slotRec) {
            /* ── 槽位取人（2026-11-09 修两处「重复的人」）────────────────────────
             * ① 缓存只在**全天槽**（period === null）复用：那种槽的语义是「这一批人
             *    承包当天」，当天各节本来就该是同一批人。
             *    **精确槽（period = n）绝不能跨课次复用** —— 同一节可以同时有 A 组和
             *    B 组两门课（本班周五第1节：A 组「小学综合实践活动设计」+ B 组「三笔字」），
             *    两门课命中同一个槽（duty_slot 没有分组维度），复用缓存 = 同一人在
             *    同一节的两门课里各值一次。用户 2026-11-09 实锤：33 号（A 组）在第1节
             *    两门课里各出现一次，且原本该排在 B 组课的 35 号被挤掉。
             * ② 取人数的口径：全天槽取满 needN（缓存给当天各节复用）；精确槽只取
             *    **本课次还缺的人数**（n − 已占）。旧版一律传 needN —— 手动已占 1 个
             *    名额的课次仍取 2 人，多出那个被下面的 slice 丢掉，但游标与 used 已经
             *    推进（幽灵消耗），序号被推过本该轮到的人 ⇒ 后续课次只剩「补漏」可选，
             *    把本周已值过日的人补回来（用户实锤：38 号周四手动、周五又被自动排上）。 */
            const reuseAllDay = slotRec.period === null;
            const ck = classDate + '|' + slotRec.id;
            let people = reuseAllDay ? slotCache.get(ck) : null;
            if (!people) {
              if (slotRec.fixedSeq) {
                /* 固定人槽：不参与轮转，也不推进游标 —— 「这个岗位本来就是他的」 */
                const fm = roster.find(r => Number(r.seq) === Number(slotRec.fixedSeq));
                people = fm ? [fm] : [];
                if (!fm) {
                  warnings.push({
                    type: 'SLOT_FIXED_MISSING',
                    sessionId: s.id,
                    dayOfWeek: slot.day,
                    period: slot.period,
                    message: '周' + (DAY_TEXT[slot.day - 1] || '?') + ' 的固定值日生（序号 ' + slotRec.fixedSeq + '）不在名册，本周跳过'
                  });
                }
              } else {
                const wantN = reuseAllDay ? slotRec.needN : Math.max(0, n - chosen.length);
                if (wantN > 0) {
                  const p = pickBySeq(roster, s.group_scope, wantN, state, {
                    avoidSeqs: toSeqSet(exclude, seqById),
                    busySeqs: toSeqSet(blocks.busy, seqById),
                    inBatchSeqs: toSeqSet(inBatch, seqById),
                    avoidSameDay: !!rules.avoidSameDay,
                    softSeqs: toSeqSet(assignedWeek, seqById)
                  });
                  if (p.wrapped) roundReset = true;
                  people = p.chosen;
                  if (p.short > 0) {
                    warnings.push({
                      type: 'SHORTAGE',
                      sessionId: s.id,
                      dayOfWeek: slot.day,
                      period: slot.period,
                      need: wantN,
                      left: roster.length,
                      message: '周' + (DAY_TEXT[slot.day - 1] || '?') + ' 岗位槽候选不足（还需 ' + p.short + ' 人）'
                    });
                  }
                } else {
                  people = [];   // 本课次已排满（手动/沿用上周占满）→ 不取人
                }
              }
              if (reuseAllDay) slotCache.set(ck, people);
            }
            /* 只补「本课次还缺的名额」：手动排过的人已在 chosen 里，不重复追加。
             * 🔴 名额要减掉 chosen.length（「沿用上周」已占的坑），
             *    n 只减过 alreadyFilled（手动排的人），两者不是一回事，
             *    直接 slice(0, n) 会超员（沿用 2 人 + 槽位再塞 2 人 = 4 人）。 */
            const add = people
              .filter(m => !chosen.some(x => x.id === m.id))
              .filter(m => !manualSet.has(m.id))
              .slice(0, Math.max(0, n - chosen.length));
            add.forEach(m => { m.mark += 1; });
            chosen = chosen.concat(add);
          } else if (chosen.length < n) {
            // 自动排班 = 按序号连续轮转（排到 56 自动回绕开新一轮）
            const picked = pickBySeq(roster, s.group_scope, n - chosen.length, state, {
              avoidSeqs: toSeqSet(exclude, seqById),
              busySeqs: toSeqSet(blocks.busy, seqById),
              inBatchSeqs: toSeqSet(inBatch, seqById),
              avoidSameDay: !!rules.avoidSameDay,
              // 本周已值过日的人（含手动排班）优先不排，没人时才用
              softSeqs: toSeqSet(assignedWeek, seqById)
            });
            if (picked.wrapped) roundReset = true;
            picked.chosen.forEach(m => { m.mark += 1; });
            chosen = chosen.concat(picked.chosen);
            if (picked.short > 0) {
              warnings.push({
                type: 'SHORTAGE',
                sessionId: s.id,
                dayOfWeek: slot.day,
                period: slot.period,
                need: n,
                left: roster.length,
                message: '周' + (DAY_TEXT[slot.day - 1] || '?') + '第' + slot.period + '节候选不足（还需 ' + picked.short + ' 人）'
              });
            }
          }
          // 本周已经值过日的人：后续课次不再重复排（一轮里每人最多排一次）
          chosen.forEach(m => { assignedWeek.add(m.id); });
          for (const m of chosen) {
            try {
              await conn.query(
                `INSERT IGNORE INTO duty (class_id, session_id, week, class_date, member_id, status, source)
                 VALUES (?, ?, ?, ?, ?, 'PENDING', 'AUTO')`,
                [classId, s.id, wk, classDate, m.id]
              );
              await conn.query('UPDATE member SET last_duty_at = ? WHERE id = ?', [classDate, m.id]);
              await conn.query(
                'INSERT INTO duty_log (duty_id, operator_id, action, to_member) VALUES ((SELECT id FROM duty WHERE class_id=? AND session_id=? AND week=? AND member_id=?), ?, ?, ?)',
                [classId, s.id, wk, m.id, ctx.member.id, 'CREATE', m.id]
              );
              created += 1;
              (assignedByDate[classDate] = assignedByDate[classDate] || new Set()).add(m.id);
            } catch (e) {
              // UNIQUE 冲突跳过（幂等）
            }
          }
        }

        // ① 回写 duty_count（统计口径：累计值日次数，须与实际 duty 行对称）
        //    TDSQL 一次只允许一条语句，所以用 CASE 拼一条。
        if (roster.length) {
          const caseSql = 'UPDATE member SET duty_count = CASE id '
            + roster.map(r => `WHEN ${Number(r.id)} THEN ${Number(r.mark)}`).join(' ')
            + ' END WHERE id IN (' + roster.map(r => Number(r.id)).join(',') + ')';
          await conn.query(caseSql);
        }
        /* ② 落游标：先写本周快照（start 只在首次落，保证重复生成幂等），
         *    再把全局游标对齐到「已生成的最大周次的结束游标」。 */
        curEnd = { A: state.cursors.A, B: state.cursors.B };
        await saveWeekCursors(conn, classId, wk, curStart, curEnd);
        await syncGlobalCursors(conn, classId);
        await conn.commit();
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
      console.log(JSON.stringify({
        fn: 'schedule', action: 'generate', member: ctx.member.id, classId, week: wk, created,
        roundReset, holidaySkipped, shiftSkipped, keptManualSessions,
        cursor: curStart.A + '/' + curStart.B + ' → ' + curEnd.A + '/' + curEnd.B,
        warnings: warnings.length
      }));
      const resetPublish = await toDraftIfPublished(pool, wk, classId);
      return { created, warnings, roundReset, holidaySkipped, shiftSkipped, keptManualSessions, resetPublish };
    }
  },

  /* ---------------- AI 排班（DeepSeek） ---------------- */

  /**
   * 自检（超级管理员排障用）：
   * ① 走代理时有出口函数负责探测：给出「函数能否访问外网」「出口有没有配密钥」；
   * ② 直连模式则用一次不含密钥的探测，只要拿到 HTTP 状态码就说明能出网；
   * ③ payload.probe=true 时再跑一次真实的极短对话，端到端验证。
   * 只回报布尔与状态码，绝不回传任何密钥。
   */
  aiCheck: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const out = {
        route: AI_PROXY ? ('proxy:' + AI_PROXY) : 'direct',
        // 模型已硬锁定 deepseek-chat（callAi 内），这里只回显实际生效值；
        // 库中配置仅作诊断参考字段 configuredModel，绝不写进 out.model / out.error。
        base: AI_BASE, model: AI_MODEL, modelSource: 'locked', configuredModel: '',
        egress: 'skip', httpStatus: 0, hasKey: aiAvailable(), error: '', reply: '',
        hasSeqOf: typeof week.seqOf === 'function',
        env: {
          DB_HOST: !!process.env.DB_HOST,
          DB_USER: !!process.env.DB_USER,
          DB_PWD: !!process.env.DB_PWD,
          WX_APPID: !!process.env.WX_APPID,
          AI_PROXY_TOKEN: !!process.env.AI_PROXY_TOKEN
        }
      };
      // 读一次本班/本人配置，仅作诊断参考（读失败不影响自检其它项）
      let aiCfg = null;
      try {
        aiCfg = await resolveAiCfg(getPool(), ctx);
        if (aiCfg && aiCfg.model) out.configuredModel = aiCfg.model;
        if (aiCfg && aiCfg.baseUrl) out.base = String(aiCfg.baseUrl).replace(/\/+$/, '');
      } catch (e) {
        out.error = '读取服务配置失败：' + String((e && e.errMsg) || (e && e.message) || e).slice(0, 120);
      }
      if (AI_PROXY) {
        try {
          const res = await cloud.callFunction({ name: AI_PROXY, data: { action: 'ping' }, timeout: 20000 });
          const r = (res && res.result) || {};
          if (r.errCode !== 0) { out.egress = 'fail'; out.hasKey = false; out.error = r.errMsg || '出口函数调用失败'; return out; }
          const d = r.data || {};
          out.egress = d.egress || 'fail';
          out.httpStatus = d.httpStatus || 0;
          out.hasKey = !!d.hasKey;
          // ⚠️ 用累加而非覆盖：上面已写入的「推理模型不可用」警告不能被 ping 结果抹掉
          // （出口 ping 一切正常，恰恰就是推理模型场景下自检「全绿但排课失败」的由来）。
          out.error = [out.error, d.error || ''].filter(Boolean).join(' | ');
          if (out.egress !== 'ok') {
            out.hasKey = false;
            out.error = '出口函数无法访问 ' + (d.base || AI_BASE) + '：' + (d.error || '未知原因');
          }
        } catch (e) {
          out.egress = 'fail';
          out.hasKey = false;
          out.error = '调用出口函数失败：' + String((e && e.message) || e).slice(0, 200);
          return out;
        }
      } else {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 10000);
        try {
          const res = await fetch(AI_BASE + '/models', {
            headers: { Authorization: 'Bearer ' + (process.env.DEEPSEEK_API_KEY || 'probe') },
            signal: ctrl.signal
          });
          out.egress = 'ok';
          out.httpStatus = res.status;
        } catch (e) {
          out.egress = 'fail';
          out.error = '无法访问 ' + AI_BASE + '：' + String((e && e.message) || e).slice(0, 200);
        } finally {
          clearTimeout(timer);
        }
      }

      // 真实往返：验证「schedule → 出口函数 → DeepSeek → 回来」整条链
      if (payload && payload.probe) {
        try {
          const t0 = Date.now();
          // 复用上面已读的配置（aiCfg 为 null 说明读取失败，这里给明确原因）
          if (!aiCfg) throw new BizError(40009, out.error || '无法读取服务配置');
          const r = await callAi([
            { role: 'system', content: '你是测试助手。' },
            { role: 'user', content: '请只回复一个 JSON：{"ok":true}' }
          ], 45000, aiCfg);
          out.reply = String(r.content || '').slice(0, 80);
          out.probeMs = Date.now() - t0;
        } catch (e) {
          out.error = (out.error ? out.error + ' | ' : '') +
            '真实往返失败：' + String((e && e.errMsg) || (e && e.message) || e).slice(0, 200);
        }
      }
      return out;
    }
  },

  /** 返回默认提示词（供客户端展示 / 编辑） */
  aiPrompt: {
    auth: { scheduleAuth: true },
    handler: async () => ({
      prompt: DEFAULT_AI_PROMPT,
      hasKey: aiAvailable(),
      model: AI_MODEL,
      route: AI_PROXY ? ('proxy:' + AI_PROXY) : 'direct'
    })
  },

  /**
   * AI 生成排班（只算不写库）。
   * payload: { week, text, prompt? }
   * 返回计划 + 校验告警；由前端确认后再调 aiApply 落库。
   */
  aiPlan: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const wk = Number(payload.week);
      if (!wk) throw new BizError(41001, '参数错误');
      const text = String(payload.text || '').trim().slice(0, 600);
      const t0 = Date.now();
      try {
        // 部署自检：common/week 是同步进去的副本，漏了 seqOf 会变成
        // 一个「无 errCode 的 TypeError」，被顶层兜底成「服务开小差了」，
        // 极难排查。这里提前给出明确原因。
        if (typeof week.seqOf !== 'function') {
          throw new BizError(40008, '部署包里的 common/week.js 缺少 seqOf，请重新执行 sync-common 并部署 schedule');
        }
        const pool = getPool();
        const ctx2 = await buildAiContext(pool, wk, guard.classIdOf(ctx));
        if (!ctx2.sessions.length) throw new BizError(41002, '本周没有需要值日的课次（可能整周放假）');

        const prompt = String(payload.prompt || '').trim() || DEFAULT_AI_PROMPT;
        // 只喂必要字段：名册不带姓名（validatePlan 用不到，能省一大截 token）
        const modelPayload = {
          week: wk,
          weekStart: ctx2.weekStart,
          sessions: ctx2.sessions,
          roster: ctx2.roster.map(r => ({
            seq: r.seq,
            group: r.group,
            dutyCountThisRound: r.dutyCountThisRound
          }))
        };
        const userMsg = [
          '【使用者要求】',
          text || '（没有特别要求，请按硬性规则给出最公平的排班）',
          '',
          '【本周上下文 JSON】',
          JSON.stringify(modelPayload),
          '',
          // DeepSeek 的 json_object 模式要求对话里必须出现 "json" 字样，
          // 使用者可能把提示词改得没有这个词，这里兜一句，避免 400。
          '请只回复符合上述结构的 JSON，不要输出任何其他文字。'
        ].join('\n');

        const r = await callAi([
          { role: 'system', content: prompt },
          { role: 'user', content: userMsg }
        ], undefined, await resolveAiCfg(pool, ctx));

        let raw;
        try { raw = parseJsonLoose(r.content); } catch (e) {
          throw new BizError(40010, '智能返回的不是合法 JSON，请重试或把描述写得更明确');
        }
        const seqs = ctx2.roster.map(r => r.seq);
        // 「X号替换Y号」类替班指令从使用者自由文本里解析（仅 AI 指令临时说，无持久配置）
        const subMap = parseSubMap(text, seqs);
        /* 「1号和2号不排同一节课」：模型输出结构里没有这个字段、assignments 又不采信，
         * 只能本地确定性解析（与起点指令同理），预览与落库各解析一次、结果必须一致。 */
        const avoidPairs = parseAvoidPairs(text, seqs);
        /* 「A组从53开始 / B组从52开始」这类**起点**指令确定性解析并推进游标：
         * 不能指望模型 —— 它会把这句理解成「53 号之前都排过了」，写进 skipSeqs 把候选池抽干
         * （2026-10-31 用户截图：19 节里 16 节「未排」）。游标只前进不后退。 */
        const bumped = applyStartFrom(ctx2, parseStartSeqs(text, ctx2.roster));
        const v = validatePlan(ctx2, raw, subMap, avoidPairs);
        if (bumped.length) {
          v.warnings.unshift('已按你的要求把轮转起点移到 ' + bumped.join(' / ') + ' 号');
        }
        // 保洁不进 AI 上下文（避免模型把它当普通课次调动），但预览里必须能看到它，
        // 否则用户会以为「没有安排打扫 410」。这里 dryRun 复算一次应用后的保洁结果。
        /* 保洁已并入同一条轮转流（validatePlan 返回的 cleaningPlan），直接用它 ——
         * 不再「课程排完再补一遍」，否则保洁只能捡周尾号。
         * 兜底：上下文里没有 cleanSessions 时才走旧的 previewCleaning（结果等价为空）。 */
        const cleaningRows = (v.cleaningPlan && v.cleaningPlan.length)
          ? v.cleaningPlan
          : await previewCleaning(pool, wk, ctx2, v);
        console.log(JSON.stringify({
          fn: 'schedule', action: 'aiPlan', week: wk, ms: Date.now() - t0,
          sessions: ctx2.sessions.length, kept: v.plan.filter(p => p.kept).length,
          skip: v.skipSeqs.length, tokens: (r.usage && r.usage.total_tokens) || 0,
          warnings: v.warnings.length, cleaning: cleaningRows.length
        }));
        return {
          plan: v.plan,
          cleaningPlan: cleaningRows,
          warnings: v.warnings,
          notes: v.notes,
          skipSeqs: v.skipSeqs,
          promptUsed: prompt,
          model: AI_MODEL,
          usage: r.usage
        };
      } catch (e) {
        if (e && e.errCode) {
          console.error('[schedule] aiPlan biz fail', e.errCode, e.errMsg);
          throw e;
        }
        // 关键：把真实原因带出去，别让前端只看到「服务开小差了」
        const msg = String((e && e.message) || e).slice(0, 200);
        console.error('[schedule] aiPlan unhandled after ' + (Date.now() - t0) + 'ms', msg, (e && e.stack) || '');
        throw new BizError(40011, '智能排班失败：' + msg);
      }
    }
  },

  /** 把 AI（或手工编辑过）的计划落库：替换本周全部自动排班，保留手动值日 */
  aiApply: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const wk = Number(payload.week);
      if (!wk) throw new BizError(41001, '参数错误');
      const incoming = Array.isArray(payload.plan) ? payload.plan : [];
      if (!incoming.length) throw new BizError(41001, '没有可应用的排班');
      try {
        const pool = getPool();
        const classId = guard.classIdOf(ctx);
        const built = await buildAiContext(pool, wk, classId);
        // 替班 / 起点 / 互斥对指令都从使用者原始文本里重新解析，确保落库与预览一致
        const text = String(payload.text || '');
        const seqs = built.roster.map(r => r.seq);
        const subMap = parseSubMap(text, seqs);
        const avoidPairs = parseAvoidPairs(text, seqs);
        // 起点指令（「A组从53开始」）同样重放，落库结果必须与预览一致
        applyStartFrom(built, parseStartSeqs(text, built.roster));
        // 服务端二次校验：客户端传来的序号必须重新过一遍硬规则
        const v = validatePlan(built, {
          assignments: incoming.map(p => ({ sessionId: p.sessionId, memberSeqs: p.memberSeqs || [] })),
          // 「保持原样」由服务端重新判定（客户端传的 kept 标志不可信）
          unchanged: Array.isArray(payload.unchanged)
            ? payload.unchanged
            : incoming.filter(p => p.kept).map(p => p.sessionId),
          skipSeqs: Array.isArray(payload.skipSeqs) ? payload.skipSeqs : [],
          notes: ''
        }, subMap, avoidPairs);
        /* 保洁已并进同一条轮转流（v.cleaningPlan），与课程值日一起由 writePlan 落库。
         * 旧实现是「落完课程再补一遍保洁」，导致保洁只能捡整周课程排完后的周尾号
         * （用户 2026-10-31 实锤：周二第 2 节 9、11，下午打扫 410 却从 35 号起）。 */
        const cleanPlan = Array.isArray(v.cleaningPlan) ? v.cleaningPlan : [];
        const created = await writePlan(pool, wk, built, v.plan.concat(cleanPlan), v.skipSeqs, ctx.member.id);
        const cleanCreated = cleanPlan.length;
        /* 游标落库：课程值日 + 保洁都排完之后，state 才是这一周的最终游标。
         * 先写本周快照（start 只在首次落 ⇒ 重复应用幂等），再对齐全局游标。 */
        const endCursors = { A: built.state.cursors.A, B: built.state.cursors.B };
        await saveWeekCursors(pool, classId, wk, built.startCursors, endCursors);
        await syncGlobalCursors(pool, classId);
        const resetPublish = await toDraftIfPublished(pool, wk, classId);
        console.log(JSON.stringify({
          fn: 'schedule', action: 'aiApply', member: ctx.member.id, week: wk,
          created, cleanCreated, kept: v.plan.filter(p => p.kept).length, resetPublish,
          cursor: built.startCursors.A + '/' + built.startCursors.B + ' → ' + endCursors.A + '/' + endCursors.B
        }));
        return { created: created + cleanCreated, warnings: v.warnings, resetPublish };
      } catch (e) {
        if (e && e.errCode) throw e;
        const msg = String((e && e.message) || e).slice(0, 200);
        console.error('[schedule] aiApply unhandled', msg, (e && e.stack) || '');
        throw new BizError(40012, '写入值日表失败：' + msg);
      }
    }
  },

  /**
   * AI 智能调课（只算不写库）。
   * payload: { week, text, prompt? }
   * 返回「操作清单 + 预览 + 告警」，由前端确认后调 course.shiftSet 落库。
   *
   * 为什么放在 schedule 而不是 course：DeepSeek 的调用链（ai-proxy 出口、
   * 超时预算、密钥）都在这边，搬过去要复制一整套。这里只产出计划，不碰数据。
   */
  aiShiftPlan: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const wk = Number(payload.week);
      if (!wk) throw new BizError(41001, '参数错误');
      const text = String(payload.text || '').trim().slice(0, 600);
      if (!text) throw new BizError(41001, '请先说说要怎么调课');
      const t0 = Date.now();
      try {
        if (typeof week.resolveSlot !== 'function') {
          throw new BizError(40008, '部署包里的 common/week.js 缺少 resolveSlot，请重新执行 sync-common 并部署 schedule');
        }
        const pool = getPool();
        const ctx2 = await buildShiftContext(pool, wk, guard.classIdOf(ctx));
        if (!ctx2.sessions.length) throw new BizError(41002, '这一周没有课次（可能整周放假）');

        const prompt = String(payload.prompt || '').trim() || DEFAULT_SHIFT_PROMPT;
        const modelPayload = {
          week: wk,
          weekStart: week.weekStart(ctx2.cfg.termStart, wk),
          sessions: ctx2.sessions.map(s => ({
            sessionId: s.sessionId,
            dayText: s.dayText,
            dayOfWeek: s.dayOfWeek,
            period: s.period,
            course: s.course,
            room: s.room,
            groupScope: s.groupScope,
            date: s.date,
            off: s.off
          }))
        };
        const userMsg = [
          '【使用者要求】',
          text,
          '',
          '【本周课次 JSON】',
          JSON.stringify(modelPayload),
          '',
          '请只回复符合上述结构的 JSON，不要输出任何其他文字。'
        ].join('\n');

        const r = await callAi([
          { role: 'system', content: prompt },
          { role: 'user', content: userMsg }
        ], 45000, await resolveAiCfg(pool, ctx));

        let raw;
        try { raw = parseJsonLoose(r.content); } catch (e) {
          throw new BizError(40010, '智能返回的不是合法 JSON，请把要求写得更明确后重试');
        }
        const v = validateShiftPlan(ctx2, raw);
        console.log(JSON.stringify({
          fn: 'schedule', action: 'aiShiftPlan', week: wk, ms: Date.now() - t0,
          sessions: ctx2.sessions.length, ops: v.operations.length,
          items: v.preview.length, tokens: (r.usage && r.usage.total_tokens) || 0
        }));
        return {
          week: wk,
          operations: v.operations,
          preview: v.preview,
          warnings: v.warnings,
          notes: v.notes,
          promptUsed: prompt,
          model: AI_MODEL,
          usage: r.usage
        };
      } catch (e) {
        if (e && e.errCode) {
          console.error('[schedule] aiShiftPlan biz fail', e.errCode, e.errMsg);
          throw e;
        }
        const msg = String((e && e.message) || e).slice(0, 200);
        console.error('[schedule] aiShiftPlan unhandled after ' + (Date.now() - t0) + 'ms', msg, (e && e.stack) || '');
        throw new BizError(40013, '智能调课失败：' + msg);
      }
    }
  },

  /** 返回「临时调课」的默认提示词（供客户端展示 / 编辑） */
  aiShiftPrompt: {
    auth: { scheduleAuth: true },
    handler: async () => ({
      prompt: DEFAULT_SHIFT_PROMPT,
      hasKey: aiAvailable(),
      model: AI_MODEL,
      route: AI_PROXY ? ('proxy:' + AI_PROXY) : 'direct'
    })
  },

  /**
   * 手动换人（超级管理员）：**直接替换，不提交申请、不需要对方确认**。
   * **原地替换** —— 直接改这条 duty 的 member_id，不新建行、也不把原行标成 SWAPPED_OUT，
   * 一个课次永远只有一条值日记录。同时写一条 duty_reassign 记录（保留操作留痕），
   * 供「换错了能一键还原」（见下面的 reassignUndo）。
   */
  reassign: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const dutyId = Number(payload.dutyId);
      const toMemberId = Number(payload.toMemberId);
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      const [duties] = await pool.query(
        `SELECT d.*, s.group_scope, s.id AS sid FROM duty d JOIN session s ON s.id = d.session_id WHERE d.id = ? AND d.class_id = ?`, [dutyId, classId]
      );
      const duty = duties[0];
      if (!duty) throw new BizError(41001, '值日不存在');
      if (!['PENDING', 'ONGOING', 'EXPIRED'].includes(duty.status)) throw new BizError(41001, '该值日当前不可换人');
      const [targets] = await pool.query('SELECT * FROM member WHERE id = ? AND class_id = ?', [toMemberId, classId]);
      const target = targets[0];
      // 测试账号（status=LEAVE）也允许当替补 —— 需求④：登进测试账号验证换班通知链路
      if (!target || (target.status !== 'ACTIVE' && !isTestNo(target.student_no))) throw new BizError(41001, '替补不可用');
      if (duty.group_scope && target.group_tag !== duty.group_scope) throw new BizError(41001, '替补与该课次分组不符');
      const classDate = String(duty.class_date).slice(0, 10);
      // 手动排版放开重复排班（2026-10-21）：不再拦截「当天已有值日」的替补。
      // 仅保留「同一课次同一周不重复」（下面 UPDATE 撞 uq_duty 后抛错提示）。
      const [leaves] = await pool.query(
        "SELECT id FROM leave_request WHERE class_id = ? AND member_id = ? AND status = 'APPROVED' AND start_date <= ? AND end_date >= ?",
        [classId, toMemberId, classDate, classDate]
      );
      if (leaves.length) throw new BizError(41001, '该同学当天已请假');

      /**
       * **原地换人**：直接改这条值日的 member_id —— 不新建行、也不把原行标成 SWAPPED_OUT。
       * 旧做法是「原行 → SWAPPED_OUT + 插一条 MANUAL」，同一个课次会同时出现
       * 「旧人（标记换班）」和「新人」两条记录，看起来像是排重了（用户 2026-09-25 反馈要求合并成一条）。
       * 原地改的好处：duty.id 不变 → 值日详情、duty_log 操作记录、导出全部不断链，
       * 一个课次永远只有一条值日记录，换过几次人都只是一条。
       */
      try {
        await pool.query(
          "UPDATE duty SET member_id = ?, source = 'MANUAL', status = 'PENDING', done_at = NULL WHERE id = ?",
          [toMemberId, dutyId]
        );
      } catch (e) {
        // 撞 uq_duty(session_id, week, member_id)：该同学本周在这个课次已经有一条值日了
        throw new BizError(41001, '该同学本周已有此课次值日');
      }
      /* 换人不碰 duty_count（2026-10-07 用户口径，与 adjust 的两处换班一致）：
       * 轮转位置只由「自动排班」决定；事后换一个来干活的人，不改队列。
       * 只更新 last_duty_at（他确实值了日）。删行才回滚标记（见 rollbackDutyMarkers）。 */
      await pool.query('UPDATE member SET last_duty_at = ? WHERE id = ?', [classDate, toMemberId]);
      await pool.query(
        'INSERT INTO duty_log (duty_id, operator_id, action, from_member, to_member) VALUES (?,?,?,?,?)',
        [dutyId, ctx.member.id, 'SWAP', duty.member_id, toMemberId]
      );
      // 记录本次换人（供还原）。new_duty_id 与 duty_id 相同 —— 原地替换后只有这一条。
      const [rec] = await pool.query(
        `INSERT INTO duty_reassign (duty_id, new_duty_id, session_id, week, from_member, to_member, operator_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [dutyId, dutyId, duty.session_id, duty.week, duty.member_id, toMemberId, ctx.member.id]
      );
      return { reassignId: rec.insertId, dutyId };
    }
  },

  /**
   * 还原换人（超级管理员）：把 reassign 的结果原样回滚 —— 人换回被换下的那位。
   * 原地替换后「还原」就是再一次原地改人，不涉及增删行。
   * 幂等：同一记录只能还原一次（undone 标记），重复点击返回明确错误。
   */
  reassignUndo: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const reassignId = Number(payload.reassignId);
      const dutyId = Number(payload.dutyId);   // 允许「从这条值日反查最近一次未还原的换人」
      if (!reassignId && !dutyId) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const sql = reassignId
        ? 'SELECT * FROM duty_reassign WHERE id = ? LIMIT 1'
        : 'SELECT * FROM duty_reassign WHERE duty_id = ? AND undone = 0 ORDER BY id DESC LIMIT 1';
      const [rows] = await pool.query(sql, [reassignId || dutyId]);
      const rec = rows[0];
      if (!rec) throw new BizError(41001, '没有可还原的换人记录');
      if (rec.undone) throw new BizError(41001, '这次换人已经还原过了');

      const [cur] = await pool.query('SELECT * FROM duty WHERE id = ?', [rec.duty_id]);
      const duty = cur[0];
      if (!duty) throw new BizError(41001, '该值日已被删除，无法还原');
      /* 🔴 跨班隔离（2026-12-09）：duty_reassign 表没有 class_id 列，按 rec.duty_id 查出的
         duty 才是权威归属。超管保留跨班（admin-web 票据桥接 / 超管切班还原）；非超管
         生活委员只可还原本班，伪造他班 reassignId / dutyId 一律拒绝。
         校验必须在任何 UPDATE 之前，拒绝时零写入。 */
      if (!guard.isSuper(ctx.member || ctx.realMember)
        && Number(duty.class_id) !== Number(guard.classIdOf(ctx))) {
        throw new BizError(40003, '无权操作其他班级值日');
      }
      // 只有当前确实还是「换上来的那个人」才允许还原，否则会覆盖掉之后的操作
      if (duty.member_id !== rec.to_member) throw new BizError(41001, '这条值日后来又被改过，无法还原这次换人');

      try {
        await pool.query(
          "UPDATE duty SET member_id = ?, status = 'PENDING', done_at = NULL WHERE id = ?",
          [rec.from_member, rec.duty_id]
        );
      } catch (e) {
        throw new BizError(41001, '被换下的同学本周已有此课次值日，无法还原');
      }
      /* 还原**不动 duty_count**（2026-10-07 口径）：换人时就没改过计数，
         * 这里若再「+1 / −1」回滚，等于凭空给被换下的人多加了一次值日。
         * 换句话说：换人 → 还原 是一对镜像操作，两边都不碰轮转标记。 */
      await pool.query(
        'INSERT INTO duty_log (duty_id, operator_id, action, from_member, to_member) VALUES (?,?,?,?,?)',
        [rec.duty_id, ctx.member.id, 'UNDO', rec.to_member, rec.from_member]
      );
      await pool.query('UPDATE duty_reassign SET undone = 1, undone_at = ? WHERE id = ?', [week.nowStamp(), rec.id]);
      return { dutyId: rec.duty_id, restoredMemberId: rec.from_member };
    }
  },

  /**
   * 双向对调值日（1.0.8.69）：A 这节课有事，跟其他课已排的 B 对调 ——
   * A 去 B 的课、B 去 A 的课。两条 duty 行的 member_id 互换，不动游标/duty_count。
   * ⚠️ uq_duty(session_id, week, member_id) 不含 status ⇒ 两行直接互换有中间态撞键，
   *    先把 A 行临时挪到负值，再归位。全程事务，异常回滚。
   * 分组校验：分组课（session.group_scope=A/B）双方必须都是对应组（对调后仍各守其组）。
   */
  dutySwap: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const dutyIdA = Number(payload.dutyIdA);
      const dutyIdB = Number(payload.dutyIdB);
      if (!dutyIdA || !dutyIdB || dutyIdA === dutyIdB) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [duties] = await conn.query(
          `SELECT d.*, s.group_scope FROM duty d JOIN session s ON s.id = d.session_id
            WHERE d.id IN (?, ?) AND d.class_id = ? AND d.status IN ('PENDING','ONGOING','EXPIRED')`, [dutyIdA, dutyIdB, classId]
        );
        if (duties.length !== 2) throw new BizError(41001, '两条值日必须都在本班且可换人');
        const a = duties.find(d => d.id === dutyIdA);
        const b = duties.find(d => d.id === dutyIdB);
        if (!a || !b) throw new BizError(41001, '值日不存在');
        if (a.member_id === b.member_id) throw new BizError(41001, '两人相同，无需对调');
        /* 🔴 uq_duty(session_id,week,member_id) 不含 status：同一课次同一周内两人对调无意义，
           且两阶段 UPDATE 会撞中间态唯一键报 500 ⇒ 事务内友好拒绝（M3）。 */
        if (a.session_id === b.session_id && a.week === b.week) {
          throw new BizError(41001, '两位同学在同一课次同一周，无需对调');
        }
        /* 🔴 目标课次同周预检：uq_duty 唯一键不含 status，若对方同学已占用目标课次同周
           （含历史 SWAPPED_OUT 占位行），直接两阶段 UPDATE 必撞键 500 ⇒ 友好拒绝，
           不覆盖他人业务数据。全程事务，异常回滚。 */
        const [conflicts] = await conn.query(
          `SELECT id FROM duty WHERE class_id = ?
             AND ((session_id = ? AND week = ? AND member_id = ?)
               OR (session_id = ? AND week = ? AND member_id = ?))`,
          [classId, a.session_id, a.week, b.member_id, b.session_id, b.week, a.member_id]
        );
        if (conflicts.length) throw new BizError(41001, '对方同学已在该课次该周值日，无法对调');
        /* 分组校验：A 课只能换进 A 组的人、B 课换进 B 组的人（全体课不限） */
        for (const pair of [[a, b.member_id], [b, a.member_id]]) {
          const duty = pair[0], incoming = pair[1];
          if ((duty.group_scope === 'A' || duty.group_scope === 'B')) {
            const [m] = await conn.query(
              "SELECT group_tag FROM member WHERE id = ? AND class_id = ? AND " + NOT_TEST(), [incoming, classId]);
            if (!m.length || m[0].group_tag !== duty.group_scope) throw new BizError(41001, '对方与该课次分组不符');
          }
        }
        /* 两阶段换人：① A 行临时负值 → ② B 行换成 A 原 member → ③ A 行换成 B 原 member */
        const tmpMember = -dutyIdA;
        await conn.query('UPDATE duty SET member_id = ? WHERE id = ? AND class_id = ?', [tmpMember, dutyIdA, classId]);
        await conn.query('UPDATE duty SET member_id = ? WHERE id = ? AND class_id = ?', [a.member_id, dutyIdB, classId]);
        await conn.query('UPDATE duty SET member_id = ? WHERE id = ? AND class_id = ?', [b.member_id, dutyIdA, classId]);
        /* 只更新 last_duty_at（两人确实值了各自那天），不动 duty_count/游标 */
        await conn.query('UPDATE member SET last_duty_at = ? WHERE id = ?', [a.class_date, b.member_id]);
        await conn.query('UPDATE member SET last_duty_at = ? WHERE id = ?', [b.class_date, a.member_id]);
        await conn.query('INSERT INTO duty_log (duty_id, operator_id, action, from_member, to_member) VALUES (?,?,?,?,?)',
          [dutyIdA, ctx.member.id, 'SWAP', a.member_id, b.member_id]);
        await conn.query('INSERT INTO duty_log (duty_id, operator_id, action, from_member, to_member) VALUES (?,?,?,?,?)',
          [dutyIdB, ctx.member.id, 'SWAP', b.member_id, a.member_id]);
        await conn.commit();
        console.log(JSON.stringify({ fn: 'schedule', action: 'dutySwap', member: ctx.member.id, classId,
          a: { id: dutyIdA, from: a.member_id, to: b.member_id }, b: { id: dutyIdB, from: b.member_id, to: a.member_id } }));
        return {};
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    }
  },

  /**
   * 空槽手动添加（超级管理员）：把某成员安排到某节课值日。
   * 与 reassign 共用「分组课只在对应组内、请假不排」两条硬规则；
   * 「同一天/同一周不重复」已由手动排版放开（2026-10-21，见本函数内 busy 判据移除注释），
   * 仅保留「同一课次同一周不重复」避免同一格出现两条记录撞 uq_duty。
   * 注：自动生成与 AI 排班仍各自遵守轮转规则，手动排班是人工兜底、允许灵活补排。
   */
  addManual: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const sessionId = Number(payload.sessionId);
      const wk = Number(payload.week);
      const memberId = Number(payload.memberId);
      if (!sessionId || !wk || !memberId) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      const cfg = await week.getConfig(pool, classId, { fresh: true });
      const cal = await week.loadCalendar(pool);
      const [sessions] = await pool.query('SELECT * FROM session WHERE id = ? AND class_id = ?', [sessionId, classId]);
      const s = sessions[0];
      if (!s) throw new BizError(41001, '课次不存在');

      const [targets] = await pool.query('SELECT * FROM member WHERE id = ? AND class_id = ?', [memberId, classId]);
      const target = targets[0];
      // 测试账号（status=LEAVE）也允许被手动安排 —— 需求④：排进课次后再登进去发起换班
      if (!target || (target.status !== 'ACTIVE' && !isTestNo(target.student_no))) throw new BizError(41001, '该同学当前不可安排');
      if (s.group_scope && target.group_tag !== s.group_scope) {
        throw new BizError(41001, '此课次是 ' + s.group_scope + ' 组的分组课，只能安排 ' + s.group_scope + ' 组同学');
      }

      // 与 generate / manualBoard / dutySlotOf 同源：临时调课优先，且识别跨周调入补课。
      // 2026-12-31：旧实现只调 resolveSlot 查不到源周 key 的跨周调入，会把补课写到原星期日期、
      // 请假检查查错天，且原课 OFF/调出时直接 41001 拒绝有效补课。改用共享纯函数 manualSlotOf，
      // 支持可选 payload.classDate 精确定位常规/补课格，无 classDate 时向后兼容老端回落匹配 incomingOf。
      const shifts = await week.loadSessionShifts(pool, classId);
      const placed = manualSlotOf(s, wk, cfg, cal, shifts, week, payload.classDate);
      if (!placed) throw new BizError(41001, '该课次本周已临时取消，不需要安排值日');
      const { slot, classDate } = placed;
      if (!classDate) throw new BizError(41001, '该日放假不上课，无需安排值日');

      const [existing] = await pool.query(
        'SELECT id, status FROM duty WHERE class_id = ? AND session_id = ? AND week = ? AND member_id = ? LIMIT 1',
        [classId, sessionId, wk, memberId]
      );
      if (existing.length && existing[0].status !== 'SWAPPED_OUT') {
        throw new BizError(41001, '该同学本周已在此课次值日');
      }

      // 手动排版放开重复排班（2026-10-21）：不再拦截「当天已有其他值日」。
      // 仅保留「同一课次同一周不重复」（上面 existing 判据），避免同一格出现两条记录撞 uq_duty。
      // 分组课分组 / 请假 两条硬规则不变（见下方 leaves 判据）。

      const [leaves] = await pool.query(
        "SELECT id FROM leave_request WHERE class_id = ? AND member_id = ? AND status = 'APPROVED' AND start_date <= ? AND end_date >= ?",
        [classId, memberId, classDate, classDate]
      );
      if (leaves.length) throw new BizError(41001, '该同学当天已请假');

      let dutyId;
      if (existing.length) {
        // 曾被换出过：直接恢复这一条，避免撞 (session, week, member) 唯一键
        await pool.query("UPDATE duty SET status = 'PENDING', source = 'MANUAL', class_date = ? WHERE id = ?", [classDate, existing[0].id]);
        dutyId = existing[0].id;
      } else {
        const [ins] = await pool.query(
          `INSERT INTO duty (class_id, session_id, week, class_date, member_id, status, source)
           VALUES (?, ?, ?, ?, ?, 'PENDING', 'MANUAL')`, [classId, sessionId, wk, classDate, memberId]
        );
        dutyId = ins.insertId;
      }
      await pool.query(
        'INSERT INTO duty_log (duty_id, operator_id, action, to_member) VALUES (?,?,?,?)',
        [dutyId, ctx.member.id, 'CREATE', memberId]
      );
      // 手动加人也算「本轮已排」，避免后续自动生成时被重复安排
      await pool.query('UPDATE member SET duty_count = duty_count + 1, last_duty_at = ? WHERE id = ?', [classDate, memberId]);
      // 2026-10-23：手动排班计入轮转游标，使紧接着的自动生成从「该同学之后」续排，不再重复
      await bumpCursorForManual(pool, classId, memberId, wk);
      return {};
    }
  },

  /** 取消值日 */
  remove: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const dutyId = Number(payload.dutyId);
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      const [rows] = await pool.query('SELECT * FROM duty WHERE id = ? AND class_id = ?', [dutyId, classId]);
      if (!rows.length) throw new BizError(41001, '值日不存在');
      // v0.7.25：删除前先作废引用该值日的待确认申请（§73）
      await pool.query(
        `UPDATE swap_request SET status = 'CANCELLED'
          WHERE status IN ('PENDING_PEER','PENDING_ADMIN') AND duty_id = ?`,
        [dutyId]
      );
      await pool.query('DELETE FROM duty WHERE id = ? AND class_id = ?', [dutyId, classId]);
      await pool.query(
        'INSERT INTO duty_log (duty_id, operator_id, action, from_member) VALUES (?,?,?,?)',
        [dutyId, ctx.member.id, 'CANCEL', rows[0].member_id]
      );
      /*
       * v0.7.16（需求③「取消值日生」）：移除值日要回滚该成员的轮转标记 duty_count（-1），
       * 否则这一轮轮转池会「少排一个人」却被记成已排过。duty_count 只在 0 以上才减。
       *
       * ⚠️ v0.7.26 修正：旧版写成 `if (rows[0].source === 'AUTO')`，与写入侧不对称：
       *   · `addManual`（手动加人）**无条件** `duty_count + 1`（注释原话「手动加人也算本轮已排」）；
       *   · `reassign`（换人）把该行 source 改成 'MANUAL'，并给换上的人 `+1`。
       *   于是「手动加人 → 取消」这条再普通不过的操作，每次都会让该成员游标**永久 +1**。
       *   2026-09-27 线上实锤（用户报「第 6 周为什么没有 1 号」）：
       *     1 号 示例成员01 `duty_count` = 3，而 02~54 号是 2 → 按
       *     `(duty_count ASC, 序号 ASC)` 取人时被排到 56 人队列的**队尾**；
       *     第 6 周只有 48 个名额，取到 47 号就满了 → 1 号整周消失。
       *     旁证：1 号全班唯一有 3 条 CANCEL（CANCEL 只由本路由写出），
       *     且它的 `last_duty_at` 停在 2026-09-28（第 3 周周一）却没有任何第 3 周存活行 ——
       *     那正是「手动加进第 3 周某课次 → 又取消」留下的化石。
       *
       * 现行口径：**只要这一行占过轮转标记，删掉就回滚**。
       * 唯一例外是 status = 'SWAPPED_OUT' 的历史行 —— 它在换出时已经回滚过（见 reassign）。
       * 该不变量由 scripts/check-duty-marker-symmetry.js 守着（含变异自证）。
       */
      if (rows[0].status !== 'SWAPPED_OUT') {
        await pool.query(
          'UPDATE member SET duty_count = duty_count - 1 WHERE id = ? AND duty_count > 0',
          [rows[0].member_id]
        );
      }
      return {};
    }
  },

  /** 清空本周：删除全部值日（含手动）与对应日志，并回滚【本周】消耗的轮转标记。
   *  ⚠️ 只回滚本周涉及的人、每次减去本周占用数 —— 绝不能全班清零！
   *  2026-09-26 实测踩坑：旧实现 `UPDATE member SET duty_count = 0 WHERE class_id=?`
   *  把其它周已推进的轮转进度一起抹掉（清空第 1/2 周测试后，第 4 周生成从 1 号重排，
   *  而不是接续第 3 周的 49/50 号）。想要「整个轮转池归零」，把每一周都清空即可 ——
   *  每周各自回滚，合起来就是全量归零，不会误伤仍保留的周。 */
  clear: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const wk = Number(payload.week);
      if (!wk) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        // ① 先数清楚本周每个人占用了几个标记（AUTO + MANUAL 都算；SWAPPED_OUT 旧行不占）
        const [used] = await conn.query(
          "SELECT member_id, COUNT(*) AS n FROM duty WHERE class_id = ? AND week = ? AND status <> 'SWAPPED_OUT' GROUP BY member_id",
          [classId, wk]
        );
        // ② 再删日志与值日（此时 duty 行仍在，日志才能跟着删干净）
        // v0.7.25：清空整周值日前先作废引用这些值日的待确认申请（§73 —— 这正是「值日页清空值日表」路径，
        // 不处理会让申请悬空成幽灵，永远无法确认却一直计入提醒；与 generate / cron-weekly 同口径）
        await conn.query(
          `UPDATE swap_request SET status = 'CANCELLED'
            WHERE status IN ('PENDING_PEER','PENDING_ADMIN')
              AND duty_id IN (SELECT id FROM duty WHERE class_id = ? AND week = ?)`,
          [classId, wk]
        );
        await conn.query('DELETE FROM duty_log WHERE duty_id IN (SELECT id FROM duty WHERE class_id = ? AND week = ?)', [classId, wk]);
        await conn.query('DELETE FROM duty WHERE class_id = ? AND week = ?', [classId, wk]);
        // ③ 逐人回滚：duty_count 减去本周占用数（跨周进度保留）；
        //    last_duty_at 重算为「剩余值日里最近的一次」，没有剩余则为 NULL（TDSQL 一次一条）
        for (const r of used) {
          const mid = Number(r.member_id);
          await conn.query('UPDATE member SET duty_count = GREATEST(duty_count - ?, 0) WHERE id = ?', [Number(r.n) || 0, mid]);
          await conn.query(
            'UPDATE member SET last_duty_at = (SELECT MAX(d.class_date) FROM duty d WHERE d.member_id = ?) WHERE id = ?',
            [mid, mid]
          );
        }
        /* ④ 作废本周及其之后的游标快照。
         *    被清那周之后的周次，其 start 是沿着「被清掉那周排过的人」串下来的；
         *    留着会让他们跳过一批根本没值过日的人。清完自动把全局游标
         *    回落到「剩下最大周次的结束游标」（见 dropWeekCursorsFrom）。 */
        const cur = await dropWeekCursorsFrom(conn, classId, wk);
        await conn.commit();
        console.log(JSON.stringify({ fn: 'schedule', action: 'clear', member: ctx.member.id, classId, week: wk, affected: used.length, cursor: cur.A + '/' + cur.B }));
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
      return {};
    }
  },

  /** 发布草稿给全班 */
  publish: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const wk = Number(payload.week);
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      const [count] = await pool.query('SELECT COUNT(*) AS n FROM duty WHERE class_id = ? AND week = ?', [classId, wk]);
      if (!count[0].n) throw new BizError(41001, '本周还没有排班，请先生成');
      await pool.query(
        `INSERT INTO schedule_publish (class_id, week, status, published_at, published_by) VALUES (?, ?, 'PUBLISHED', ?, ?)
         ON DUPLICATE KEY UPDATE status = 'PUBLISHED', published_at = VALUES(published_at), published_by = VALUES(published_by)`,
        [classId, wk, week.nowStamp(), ctx.member.id]
      );
      console.log(JSON.stringify({ fn: 'schedule', action: 'publish', member: ctx.member.id, classId, week: wk }));
      // 订阅消息：无模板 ID 时静默跳过（43101 静默）
      try {
        if (process.env.TEMPLATE_PUBLISH) {
          const cloud = require('wx-server-sdk');
          const [members] = await pool.query("SELECT openid FROM member WHERE class_id = ? AND status = 'ACTIVE' AND openid IS NOT NULL AND group_tag <> 'X' AND student_no NOT LIKE '0000000000%' LIMIT 60", [classId]);
          for (const m of members) {
            try {
              await cloud.openapi.subscribeMessage.send({
                touser: m.openid,
                templateId: process.env.TEMPLATE_PUBLISH,
                page: 'pages/duty/index',
                data: {}
              });
            } catch (e) { /* 43101 静默 */ }
          }
        }
      } catch (e) { console.error('[schedule] subscribe send skipped', e && e.errMsg); }
      return {};
    }
  },

  /**
   * 撤回发布（2026-10-05 需求：不限发布后时长）
   * 旧版曾限制「发布后 24h 内才能撤回」—— 实际场景里管理员常在发布后才发现排错、
   * 甚至先清空了值日表再想撤回（此时 24h 早过了），被 40008 卡死只能干瞪眼。
   * 现在只要还是 PUBLISHED 且不是历史周，随时可撤；撤回只把状态回 DRAFT，不动 duty 行。
   */
  unpublish: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const wk = Number(payload.week);
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      const cfg = await week.getConfig(pool, classId, { fresh: true });
      const pub = await loadPublish(pool, wk, classId);
      if (!pub || pub.status !== 'PUBLISHED' || !pub.published_at) throw new BizError(40008, '本周未发布，无需撤回');
      // 24 小时限制已按需求移除；保留「历史周不可撤」—— 已开始的过去周是事实记录，撤了会破坏历史视图
      if (wk < week.currentWeek(cfg)) throw new BizError(40008, '本周已开始，不能撤回');
      await pool.query("UPDATE schedule_publish SET status = 'DRAFT', published_at = NULL WHERE class_id = ? AND week = ?", [classId, wk]);
      return {};
    }
  },

  /* ============================================================
   * 课前演讲排班（2026-11-16）—— 独立表 / 独立游标 / 独立发布态，与值日体系完全隔离。
   *   演讲时段固定：AM=上午第1节前 8:00-8:10，PM=下午第3节前 14:30-14:40。
   *   场次判定：当天课表有第1节/第3节集体课才排（选修课不进 session，天然排除）。
   *   选人口径与轮转内核见 common/speech-core.js（门禁 check-speech-schedule.js 真跑同源码）。
   * ============================================================ */

  /** 读取设置（管理员配置页用）+ 本周演讲表（学生/管理员共用，草稿态对非管理员隐藏） */
  speechList: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const wk = Number(payload.week);
      if (!wk) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const classId = await guard.resolveClassId(pool, ctx, payload);
      /* 草稿态可见性：班委（role=ADMIN）本来就看得见；
         ⚠️ 2026-11-17：后台「单独授予」的普通成员 role 仍是 MEMBER，必须按 canSpeech
            也算进来 —— 否则他生成完只看到「本周尚未发布」，等于排了看不见。 */
      const admin = guard.isAdmin(ctx.member) || guard.canSpeech(ctx.member);
      const [pubRows] = await pool.query(
        "SELECT status FROM speech_publish WHERE class_id = ? AND week = ?", [classId, wk]
      );
      const published = !!(pubRows[0] && pubRows[0].status === 'PUBLISHED');
      /* v2：起点=当前进度双游标（直接读 speech_cursor），不再有固定起始设置 */
      const [curRows] = await pool.query('SELECT grp, cursor_val FROM speech_cursor WHERE class_id = ?', [classId]);
      const setting = { cursorA: 0, cursorB: 0 };
      curRows.forEach(c => { if (c.grp === 'A') setting.cursorA = Number(c.cursor_val) || 0; if (c.grp === 'B') setting.cursorB = Number(c.cursor_val) || 0; });
      /* 管理员换人用的候选名册（只在有排班权时回，学生看不到多余数据）
         ⚠️ 2026-11-17：改用 canSpeech —— 学习委员能排演讲就必须能换人，
            否则「能生成但点不动姓名」是个半残入口。 */
      let roster = [];
      if (guard.canSpeech(ctx.member)) {
        const [rm] = await pool.query(
          "SELECT id, name, student_no FROM member WHERE class_id = ? AND status = 'ACTIVE' AND " + NOT_TEST() + " AND group_tag <> 'X' ORDER BY student_no",
          [classId]
        );
        roster = rm.map(m => ({ id: m.id, name: m.name, studentNo: m.student_no, seq: week.seqOf(m.student_no) }));
      }
      /* 排班方式（设置页要显示）：固定「周几 × 上午/下午」10 格 + 当前 need（没规则 = 2 人）。
         v4：按格子而非按课次 —— 用户口径「单独设置周几的上午或下午安排几个人」。
         兼容旧 sid 规则：loadSlotRules 借本周场次把旧规则反查成格子。 */
      let slotRules = [];
      if (guard.canSpeech(ctx.member)) {
        const weekSlots = await loadSpeechSessions(pool, classId, wk);
        const cellMap = await loadSlotRules(pool, classId, weekSlots);
        slotRules = [];
        for (let d = 1; d <= 5; d += 1) {
          ['AM', 'PM'].forEach((sl) => {
            slotRules.push({ day: d, slot: sl, need: cellMap[d + '|' + sl] === 1 ? 1 : 2 });
          });
        }
      }
      if (!admin && !published) {
        return { status: 'DRAFT', unpublished: true, days: [], setting, canSpeech: false, roster: [], slotRules: [] };
      }
      /* 组内顺序 = 轮转出场序，不是学号序（2026-11-28 用户口径：「先是 56，完了才是 2 号」）。
         AUTO 行按 plan.rows 顺序逐条 INSERT ⇒ sp.id 递增即出场序；游标到 56 后回绕到 2，
         按 student_no 排会翻成 2→56。改 ORDER BY 时勿换回 m.student_no（门禁 check-speech-rotate-order 守）。 */
      const [rows] = await pool.query(
        `SELECT sp.id, sp.class_date, sp.slot, sp.member_id, sp.scope, sp.source, sp.status,
                m.name, m.student_no
           FROM speech sp LEFT JOIN member m ON m.id = sp.member_id
          WHERE sp.class_id = ? AND sp.week = ? AND sp.status <> 'SWAPPED_OUT'
          ORDER BY sp.class_date, sp.slot, sp.id`, [classId, wk]
      );
      const dayMap = {};
      rows.forEach(r => {
        const date = String(r.class_date).slice(0, 10);
        if (!dayMap[date]) dayMap[date] = { date, weekday: week.weekdayOf(date), am: [], pm: [] };
        const item = {
          id: r.id, memberId: r.member_id, name: r.name, studentNo: r.student_no,
          scope: r.scope, source: r.source, time: r.slot === 'AM' ? '08:00-08:10' : '14:30-14:40'
        };
        dayMap[date][r.slot === 'AM' ? 'am' : 'pm'].push(item);
      });
      const days = Object.keys(dayMap).sort().map(k => dayMap[k]);
      return {
        status: published ? 'PUBLISHED' : 'DRAFT',
        unpublished: false,
        days,
        setting,
        /* 1.0.8.84：演讲「已演讲/未演讲」的权威时钟。
           客户端设备时间可能被改 / 模拟器时间漂移 ⇒ 过去的日子仍显示「未演讲」。
           这里用服务端东八区墙钟下发，前端只做字符串比较，零时区歧义。 */
        clock: { today: week.todayStr(), hhmm: week.nowHHmm() },
        canSchedule: guard.isSuper(ctx.member) || guard.isDutyAdmin(ctx.member),
        canSpeech: guard.canSpeech(ctx.member),
        slotRules,
        roster
      };
    }
  },

  /**
   * 演讲排班页读接口（1.0.8.67）：列出本周**全部演讲场次**（含还没排人的空场），
   * 供演讲排班页做「添加 / 取消 / 换人」——与值日 manualBoard 对齐。
   * 场次骨架复用 loadSpeechSessions（与生成同源：调课/放假/第1·3节集体课口径一致），
   * 再把本周 speech 行按 (class_date, slot) 挂到场次上。挂 speechAuth（与演讲写路由同权）。
   * 草稿/已发布状态由 speech_publish 给出，前端同值日排班页展示徽章。
   */
  speechBoard: {
    auth: { speechAuth: true },
    handler: async (payload, ctx) => {
      const wk = Number(payload.week);
      if (!wk) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      const [pubRows] = await pool.query(
        'SELECT status FROM speech_publish WHERE class_id = ? AND week = ?', [classId, wk]
      );
      const published = !!(pubRows[0] && pubRows[0].status === 'PUBLISHED');
      /* ① 本周全部场次骨架（含空场） */
      const sessions = await loadSpeechSessions(pool, classId, wk);
      /* ② 本周已排的人（有效行）
         组内顺序同 speechList：按 sp.id = 轮转出场序，勿改回 m.student_no
         （游标回绕场景下 56→2 会被翻成 2→56，用户 2026-11-28 实锤）。 */
      const [rows] = await pool.query(
        `SELECT sp.id, sp.class_date, sp.slot, sp.scope, sp.member_id,
                m.name, m.student_no, m.group_tag
           FROM speech sp LEFT JOIN member m ON m.id = sp.member_id
          WHERE sp.class_id = ? AND sp.week = ? AND sp.status <> 'SWAPPED_OUT'
          ORDER BY sp.class_date, sp.slot, sp.id`, [classId, wk]
      );
      /* ③ 按 (date|slot|scope) 归组；组内的人带 seqText 给前端胶囊。
         1.0.8.68：key 必须带 scope —— 同一天同一时段可能既有全体课又有 A 组课
         （如周三 afternoon 心理健康：单周全体 335 + 双周 A 组 336）。原来只按 date|slot
         归组，两场会共享同一批人。scope 与 speech 表 / session.group_scope 同口径 A/B/ALL。 */
      const byKey = {};
      rows.forEach(r => {
        const date = String(r.class_date).slice(0, 10);
        const scope = r.scope === 'A' ? 'A' : (r.scope === 'B' ? 'B' : 'ALL');
        const key = date + '|' + r.slot + '|' + scope;
        if (!byKey[key]) byKey[key] = [];
        const seq = week.seqOf(r.student_no);
        byKey[key].push({
          id: r.id, memberId: r.member_id, name: r.name || '',
          seqText: seq ? String(seq) : '·', scope
        });
      });
      /* ④ 组成本周场次：一个 session = 一场（AM/PM），人挂在其 date|slot 下。
             need 按「周几 × 上下午」格子取（v4）：格子规则覆盖该时段所有课次。 */
      const cellMap = await loadSlotRules(pool, classId, sessions);
      const ruleMap = gridToSidMap(cellMap, sessions);
      const dayMap = {};
      sessions.forEach(s => {
        const date = String(s.class_date).slice(0, 10);
        if (!dayMap[date]) dayMap[date] = { date, sessions: [] };
        const slot = s.period === speechCore.AM_PERIOD ? 'AM' : 'PM';
        const scope = s.group_scope === 'A' ? 'A' : (s.group_scope === 'B' ? 'B' : 'ALL');
        const members = byKey[date + '|' + slot + '|' + scope] || [];
        const need = ruleMap[s.id] === 1 ? 1 : 2;
        dayMap[date].sessions.push({
          sessionId: s.id,
          slot,
          scope,
          groupScope: s.group_scope || '',
          whenText: slot === 'AM' ? '上午 · 课前 08:00-08:10' : '下午 · 课前 14:30-14:40',
          courseName: s.courseName || '',
          room: '',
          need,
          members,
          countText: members.length + '/' + need,
          full: members.length >= need
        });
      });
      const days = Object.keys(dayMap).sort().map(k => dayMap[k]);
      /* ⑤ 候选名册（加人/换人用，与 speechList 同口径） */
      const [rm] = await pool.query(
        "SELECT id, name, student_no, group_tag FROM member WHERE class_id = ? AND status = 'ACTIVE' AND " + NOT_TEST() + " AND group_tag <> 'X' ORDER BY student_no",
        [classId]
      );
      const roster = rm.map(m => ({
        id: m.id, name: m.name, studentNo: m.student_no,
        seq: week.seqOf(m.student_no), groupTag: m.group_tag || ''
      }));
      const total = days.reduce((n, d) => n + d.sessions.reduce((x, s) => x + s.members.length, 0), 0);
      const people = new Set();
      days.forEach(d => d.sessions.forEach(s => s.members.forEach(m => people.add(m.memberId))));
      return {
        published, days, roster,
        stats: { total, people: people.size, sessions: sessions.length }
      };
    }
  },

  /** 生成一周演讲（按序号轮转，消费一次起始设置；重排同周幂等） */
  speechGenerate: {
    auth: { speechAuth: true },
    handler: async (payload, ctx) => {
      const wk = Number(payload.week);
      if (!wk) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      const cfg = await week.getConfig(pool, classId, { fresh: true });
      const cal = await week.loadCalendar(pool);
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        /* ① 取本周集体课次（只认 COURSE；CLEAN 不是课，选修不进表）。
         *    调课：本周 OFF 的课不算、MOVE 的课用调课后的星期/节次。 */
        const [sessionRows] = await conn.query(
          'SELECT id, day_of_week, period, group_scope, weeks, week_rule, kind FROM session WHERE class_id = ? AND kind = ?',
          [classId, 'COURSE']
        );
        const shifts = await week.loadSessionShifts(conn, classId);
        const sessions = [];
        sessionRows.forEach(s => {
          /* 2026-11-28：统一走共享落位函数（与 loadSpeechSessions / speechAiParse 同一口径，
             含 matchesWeeks 隔周课过滤），杜绝三处 drift。 */
          const item = speechSessionSlot(s, wk, cfg, cal, shifts);
          if (item) sessions.push(item);
        });
        /* 跨周调入的补课（源周把课移到本周）也要排演讲 —— 与课表 incomingOf 同源。 */
        appendIncomingSpeechSessions(sessions, sessionRows, wk, cfg, cal, shifts);
        if (!sessions.length) throw new BizError(41002, '本班尚未录入课程表，无法生成演讲安排');

        /* ② 取名册（排除教职工/测试号），按序号升序
         *    ⚠️ 2026-11-17 用户报：1 号示例成员01排不到演讲。
         *    根因是这条 SQL 从值日那份整段复制过来，把 `duty_off = 0` 也带了过来 ——
         *    「不排值日」是**卫生**的开关，不该连课前演讲一起排除。此处刻意不读 duty_off。 */
        const [memRows] = await conn.query(
          "SELECT id, student_no, group_tag FROM member WHERE class_id = ? AND status = 'ACTIVE' AND " + NOT_TEST() + " AND group_tag <> 'X'",
          [classId]
        );
        const roster = memRows.map(m => ({ id: m.id, seq: week.seqOf(m.student_no), group: m.group_tag }))
          .filter(m => m.seq > 0).sort((a, b) => a.seq - b.seq || a.id - b.id);
        if (!roster.length) throw new BizError(41003, '本班没有可排演讲的同学');

        /* ③ 起点游标（v3）：本周已经生成过 ⇒ 起点回到 base_cursors（重排同周还是同一批人）；
         *    本周第一次生成 ⇒ 起点 = speech_cursor，并把它记成 base。见 startCursorsOf 注释。 */
        const [curRows] = await conn.query('SELECT grp, cursor_val FROM speech_cursor WHERE class_id = ?', [classId]);
        const current = { A: 0, B: 0 };
        curRows.forEach(c => { if (c.grp === 'A' || c.grp === 'B') current[c.grp] = Number(c.cursor_val) || 0; });
        const [pubRows] = await conn.query('SELECT base_cursors FROM speech_publish WHERE class_id = ? AND week = ?', [classId, wk]);
        /* v4：权威起点取「上一已生成周」的 pending（不是本周可能被提前生成写脏的 base） */
        const [prevRows] = await conn.query(
          'SELECT pending_cursors FROM speech_publish WHERE class_id = ? AND week < ? AND pending_cursors IS NOT NULL ORDER BY week DESC LIMIT 1',
          [classId, wk]
        );
        // 1.0.8.93 调课后强制重排：不再回 base/prevPending，直接按当前 speech_cursor 起跑。
        const start = payload.forceFromCurrent
          ? { start: current, base: current }
          : generationStartOf(pubRows[0] && pubRows[0].base_cursors, prevRows[0] && prevRows[0].pending_cursors, current);
        if (start.stale) console.log(JSON.stringify({ fn: 'schedule', action: 'speechGenerate', classId, week: wk, staleBase: true, ignoredBase: pubRows[0].base_cursors, usedPrev: prevRows[0].pending_cursors, current }));

        /* ④ 筛场次骨架 + 轮转选人（默认每场 2 人；「排班方式」里 need=1 的格子只排 1 人） */
        const cellMap = await loadSlotRules(conn, classId, sessions);
        const ruleMap = gridToSidMap(cellMap, sessions);
        const slots = speechCore.buildSlots(sessions, wk, { override: ruleMap }, week);
        if (!slots.length) throw new BizError(41004, '本周第1节/第3节没有集体课，无需排演讲');
        const plan = speechCore.assign(slots, roster, start.start, {});

        /* ⑤ 清掉本周 AUTO 行（保留 MANUAL 换人），重写 */
        await conn.query("DELETE FROM speech WHERE class_id = ? AND week = ? AND source = 'AUTO'", [classId, wk]);
        for (const r of plan.rows) {
          await conn.query(
            `INSERT IGNORE INTO speech (class_id, week, class_date, slot, member_id, scope, source, status)
             VALUES (?, ?, ?, ?, ?, ?, 'AUTO', 'PENDING')`,
            [classId, wk, r.date, r.slot, r.memberId, r.scope]
          );
        }
        /* ⑥ v3：生成即推进游标（不再等发布），并把「本周之前的游标」记进 base_cursors。
         *    这样下一周生成读到的是本周排完后的位置，不会再从同一个起点重排一批相同的人；
         *    同一周重排则回到 base，仍是同一批人（幂等）。 */
        await saveSpeechCursors(conn, classId, plan.cursors);
        await conn.query(
          `INSERT INTO speech_publish (class_id, week, status, pending_cursors, base_cursors)
           VALUES (?, ?, 'DRAFT', ?, ?)
           ON DUPLICATE KEY UPDATE status = 'DRAFT', published_at = NULL, published_by = NULL,
             pending_cursors = VALUES(pending_cursors), base_cursors = VALUES(base_cursors)`,
          [classId, wk, JSON.stringify(plan.cursors), JSON.stringify(start.base)]
        );
        await conn.commit();
        console.log(JSON.stringify({ fn: 'schedule', action: 'speechGenerate', member: ctx.member.id, classId, week: wk, sessions: slots.length, rows: plan.rows.length, short: plan.short, pending: plan.cursors }));
        return { created: plan.rows.length, slots: slots.length, short: plan.short };
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    }
  },

  /** 单场换人：完全自由（可从全班任选，无视序号/是否已排），不动游标 */
  speechReassign: {
    auth: { speechAuth: true },
    handler: async (payload, ctx) => {
      const id = Number(payload.id);
      const memberId = Number(payload.memberId);
      if (!id || !memberId) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [old] = await conn.query('SELECT * FROM speech WHERE id = ? AND class_id = ?', [id, classId]);
        if (!old.length) throw new BizError(41005, '演讲安排不存在');
        const o = old[0];
        /* 目标人必须在本班可演讲名册内（排除教职工/测试号；不排值日的人照样能演讲） */
        const [m] = await conn.query(
          "SELECT id, group_tag FROM member WHERE id = ? AND class_id = ? AND status = 'ACTIVE' AND " + NOT_TEST() + " AND group_tag <> 'X'",
          [memberId, classId]
        );
        if (!m.length) throw new BizError(41006, '所选同学不可排演讲');
        /* 🔴 uq_speech(class_id,week,class_date,slot,member_id) 不含 status：
           选本人 / 同场次已在名单的人 / 历史上被换出过的人，INSERT 都会撞唯一键报 500（M3）。
           先读目标同学本场次的全部行（含历史换出行），无意义操作转友好文案。 */
        if (memberId === o.member_id) throw new BizError(41007, '该同学已经是本场演讲人，无需换人');
        const [targetRows] = await conn.query(
          "SELECT id, status FROM speech WHERE class_id = ? AND week = ? AND class_date = ? AND slot = ? AND member_id = ?",
          [classId, o.week, o.class_date, o.slot, memberId]
        );
        const reused = targetRows[0];
        if (reused && reused.status !== 'SWAPPED_OUT') {
          throw new BizError(41007, '该同学已在这场演讲名单里');
        }
        /* 原行标记换出；目标如有历史 SWAPPED_OUT 行则就地复活为 MANUAL。
           不删数据、不动游标与发布态，也不破坏已发布名单的出场序（id 不变）。 */
        await conn.query("UPDATE speech SET status = 'SWAPPED_OUT' WHERE id = ?", [id]);
        if (reused) {
          await conn.query(
            "UPDATE speech SET status = 'PENDING', source = 'MANUAL', scope = ? WHERE id = ? AND class_id = ?",
            [o.scope, reused.id, classId]
          );
        } else {
          await conn.query(
            `INSERT INTO speech (class_id, week, class_date, slot, member_id, scope, source, status)
             VALUES (?, ?, ?, ?, ?, ?, 'MANUAL', 'PENDING')`,
            [classId, o.week, o.class_date, o.slot, memberId, o.scope]
          );
        }
        await conn.commit();
        console.log(JSON.stringify({ fn: 'schedule', action: 'speechReassign', member: ctx.member.id, classId, from: o.member_id, to: memberId }));
        return {};
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    }
  },

  /**
   * 双向对调演讲人（1.0.8.69）：A 这节课有事，跟其他课已排的 B 对调 ——
   * A 去 B 的场次、B 去 A 的场次。两条 speech 行的 member_id 互换，不动游标/发布态。
   * ⚠️ uq_speech(class_id,week,class_date,slot,member_id) 不含 status，
   *    两行直接互换 member_id 会有中间态撞键 ⇒ 先把 A 行临时挪到负值，
   *    再把 B 行设成 A 原 member、A 行设成 B 原 member。全程事务，异常回滚。
   */
  speechSwap: {
    auth: { speechAuth: true },
    handler: async (payload, ctx) => {
      const idA = Number(payload.idA);
      const idB = Number(payload.idB);
      if (!idA || !idB || idA === idB) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const [rows] = await conn.query(
          `SELECT sp.*, m.group_tag FROM speech sp LEFT JOIN member m ON m.id = sp.member_id
            WHERE sp.id IN (?, ?) AND sp.class_id = ? AND sp.status <> 'SWAPPED_OUT'`, [idA, idB, classId]
        );
        if (rows.length !== 2) throw new BizError(41005, '两条演讲安排必须都在本班且有效');
        const a = rows.find(r => r.id === idA);
        const b = rows.find(r => r.id === idB);
        if (!a || !b) throw new BizError(41005, '演讲安排不存在');
        if (a.member_id === b.member_id) throw new BizError(41001, '两人相同，无需对调');
        /* 🔴 uq_speech(class_id,week,class_date,slot,member_id) 不含 status：
           同场次（week+class_date+slot 全同）对调无意义，且两阶段 member_id 互换会撞
           中间态唯一键报 500 ⇒ 事务内友好拒绝（M3）。 */
        if (a.week === b.week && a.class_date === b.class_date && a.slot === b.slot) {
          throw new BizError(41007, '两条演讲在同一场次，无需对调');
        }
        /* 🔴 目标场次预检：一次性读出对方同学在本场的全部行（含历史 SWAPPED_OUT 占位行）。
           uq_speech 不含 status，直接 UPDATE member_id 会撞键报 500：
           · 已有有效行 ⇒ 对方已在这场名单里，友好拒绝，不覆盖他人业务数据；
           · 仅历史 SWAPPED_OUT 行 ⇒ 按 speechReassign 既有口径就地复活，
             不删数据、不动游标与发布态，异常全回滚。 */
        const [aTargets] = await conn.query(
          "SELECT id, status FROM speech WHERE class_id = ? AND week = ? AND class_date = ? AND slot = ? AND member_id = ?",
          [classId, a.week, a.class_date, a.slot, b.member_id]
        );
        const [bTargets] = await conn.query(
          "SELECT id, status FROM speech WHERE class_id = ? AND week = ? AND class_date = ? AND slot = ? AND member_id = ?",
          [classId, b.week, b.class_date, b.slot, a.member_id]
        );
        const aReuse = aTargets[0];
        const bReuse = bTargets[0];
        if (aReuse && aReuse.status !== 'SWAPPED_OUT') {
          throw new BizError(41007, '对方同学已在该场次演讲名单里，无法对调');
        }
        if (bReuse && bReuse.status !== 'SWAPPED_OUT') {
          throw new BizError(41007, '对方同学已在该场次演讲名单里，无法对调');
        }
        /* 分组校验：A 组/B 组的课只能换同组的人（ALL 全体课不限）。
           换入方必须是本班可演讲名册内的人（活跃、非教职工/测试号）。 */
        for (const pair of [[a, b.member_id], [b, a.member_id]]) {
          const target = pair[0], incoming = pair[1];
          const [m] = await conn.query(
            "SELECT id, group_tag FROM member WHERE id = ? AND class_id = ? AND status = 'ACTIVE' AND " + NOT_TEST() + " AND group_tag <> 'X'",
            [incoming, classId]
          );
          if (!m.length) throw new BizError(41006, '对方不可排演讲');
          if ((target.scope === 'A' || target.scope === 'B') && m[0].group_tag !== target.scope) {
            throw new BizError(41006, '对方与该场次分组不符');
          }
        }
        /* 两阶段换人：无历史占位行的一侧照旧「临时负值 → 归位」；有历史 SWAPPED_OUT 行的
           一侧改为「原行标换出 + 历史行就地复活为 MANUAL/PENDING」（与 speechReassign 同口径，
           scope 取当场次，避免 A/B 组语义漂移）。不删任何行、不动游标与发布态，异常全回滚。 */
        if (aReuse) {
          await conn.query("UPDATE speech SET status = 'SWAPPED_OUT' WHERE id = ?", [idA]);
          await conn.query(
            "UPDATE speech SET status = 'PENDING', source = 'MANUAL', scope = ? WHERE id = ? AND class_id = ?",
            [a.scope, aReuse.id, classId]
          );
        }
        if (bReuse) {
          await conn.query("UPDATE speech SET status = 'SWAPPED_OUT' WHERE id = ?", [idB]);
          await conn.query(
            "UPDATE speech SET status = 'PENDING', source = 'MANUAL', scope = ? WHERE id = ? AND class_id = ?",
            [b.scope, bReuse.id, classId]
          );
        }
        if (!aReuse && !bReuse) {
          const tmpMember = -idA;
          await conn.query('UPDATE speech SET member_id = ? WHERE id = ? AND class_id = ?', [tmpMember, idA, classId]);
          await conn.query('UPDATE speech SET member_id = ? WHERE id = ? AND class_id = ?', [a.member_id, idB, classId]);
          await conn.query('UPDATE speech SET member_id = ? WHERE id = ? AND class_id = ?', [b.member_id, idA, classId]);
        } else if (!aReuse) {
          /* A 侧键已预检为空，直接归位即可；B 侧的历史占位行已复活承担该场次 */
          await conn.query('UPDATE speech SET member_id = ? WHERE id = ? AND class_id = ?', [b.member_id, idA, classId]);
        } else if (!bReuse) {
          await conn.query('UPDATE speech SET member_id = ? WHERE id = ? AND class_id = ?', [a.member_id, idB, classId]);
        }
        await conn.commit();
        console.log(JSON.stringify({ fn: 'schedule', action: 'speechSwap', member: ctx.member.id, classId,
          a: { id: idA, from: a.member_id, to: b.member_id }, b: { id: idB, from: b.member_id, to: a.member_id } }));
        return {};
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
    }
  },

  /**
   * 单场添加演讲人（1.0.8.67，演讲排班页用）：把某同学加到某课次的演讲场次。
   * 与 speechReassign「换人」互补 —— 这里处理「原本空着 / 想再加一人」。
   * 场次由 sessionId + week 解析出 (class_date, slot, scope)，与 speechGenerate 同源
   * （loadSpeechSessions 已处理调课/放假），保证手动加的人和可生成的人落在同一场。
   * ⚠️ 不动游标（与换人一致）：手动增删不推进轮转，下次生成接着原进度排。
   */
  speechAdd: {
    auth: { speechAuth: true },
    handler: async (payload, ctx) => {
      const sessionId = Number(payload.sessionId);
      const wk = Number(payload.week);
      const memberId = Number(payload.memberId);
      if (!sessionId || !wk || !memberId) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      /* 从本班课次解析出本周的 class_date / slot / scope —— 与生成走同一份场次口径 */
      const slots = await loadSpeechSessions(pool, classId, wk);
      const sl = slots.find(s => s.id === sessionId);
      if (!sl) throw new BizError(41001, '该课次本周没有演讲场次（可能已调课/放假，或非演讲时段）');
      const slot = sl.period === speechCore.AM_PERIOD ? 'AM' : 'PM';
      const scope = sl.group_scope === 'A' ? 'A' : (sl.group_scope === 'B' ? 'B' : 'ALL');
      /* 目标人必须在本班可演讲名册内（排除教职工/测试号；不排值日的人照样能演讲） */
      const [m] = await pool.query(
        "SELECT id FROM member WHERE id = ? AND class_id = ? AND status = 'ACTIVE' AND " + NOT_TEST() + " AND group_tag <> 'X'",
        [memberId, classId]
      );
      if (!m.length) throw new BizError(41006, '所选同学不可排演讲');
      /* 同一人同一场不重复（uq_speech 唯一键，先读后写给出友好文案） */
      const [dup] = await pool.query(
        "SELECT id FROM speech WHERE class_id = ? AND week = ? AND class_date = ? AND slot = ? AND member_id = ? AND status <> 'SWAPPED_OUT'",
        [classId, wk, sl.class_date, slot, memberId]
      );
      if (dup.length) throw new BizError(41007, '该同学已在这场演讲名单里');
      /* 🔴 与 speechReassign 同源：历史 SWAPPED_OUT 行仍占 uq_speech（唯一键不含 status），
         直接 INSERT 会撞键报 500。认领旧行就地复活，不删数据、不动游标。 */
      const [oldRows] = await pool.query(
        "SELECT id FROM speech WHERE class_id = ? AND week = ? AND class_date = ? AND slot = ? AND member_id = ? AND status = 'SWAPPED_OUT'",
        [classId, wk, sl.class_date, slot, memberId]
      );
      if (oldRows.length) {
        await pool.query(
          "UPDATE speech SET status = 'PENDING', source = 'MANUAL', scope = ? WHERE id = ? AND class_id = ?",
          [scope, oldRows[0].id, classId]
        );
      } else {
        await pool.query(
          `INSERT INTO speech (class_id, week, class_date, slot, member_id, scope, source, status)
           VALUES (?, ?, ?, ?, ?, ?, 'MANUAL', 'PENDING')`,
          [classId, wk, sl.class_date, slot, memberId, scope]
        );
      }
      console.log(JSON.stringify({ fn: 'schedule', action: 'speechAdd', member: ctx.member.id, classId, week: wk, sessionId, to: memberId, slot, scope }));
      return {};
    }
  },

  /**
   * 单场取消演讲人（1.0.8.67，演讲排班页 / 课前演讲页点人名取消用）：真删这一行。
   * ⚠️ 不动游标、不动发布态（与值日 remove 回滚 duty_count 不同 —— 演讲轮转只走游标，
   *    手动增删不碰游标才不会让「取消后再生成」跳人）。
   */
  speechRemove: {
    auth: { speechAuth: true },
    handler: async (payload, ctx) => {
      const id = Number(payload.id);
      if (!id) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      const [rows] = await pool.query('SELECT id, member_id FROM speech WHERE id = ? AND class_id = ?', [id, classId]);
      if (!rows.length) throw new BizError(41005, '演讲安排不存在');
      await pool.query('DELETE FROM speech WHERE id = ? AND class_id = ?', [id, classId]);
      console.log(JSON.stringify({ fn: 'schedule', action: 'speechRemove', member: ctx.member.id, classId, id, from: rows[0].member_id }));
      return {};
    }
  },

  /** 清空本周演讲（不动游标与设置——下次生成接着续排） */
  speechClear: {
    auth: { speechAuth: true },
    handler: async (payload, ctx) => {
      const wk = Number(payload.week);
      if (!wk) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      await pool.query('DELETE FROM speech WHERE class_id = ? AND week = ?', [classId, wk]);
      /* v3：清空 = 本周没排过。游标回滚到生成前的 base（重排得同一批人，原 v2 口径），
       * 并把 base 置空 —— 下次生成重新以「当时游标」为起点。base 不可信时不回滚。 */
      const [pub] = await pool.query('SELECT base_cursors FROM speech_publish WHERE class_id = ? AND week = ?', [classId, wk]);
      const cur = startCursorsOf(pub[0] && pub[0].base_cursors, { A: 0, B: 0 });
      if (cur.reuse) await saveSpeechCursors(pool, classId, cur.start);
      await pool.query(
        `INSERT INTO speech_publish (class_id, week, status, pending_cursors, base_cursors) VALUES (?, ?, 'DRAFT', NULL, NULL)
         ON DUPLICATE KEY UPDATE status = 'DRAFT', published_at = NULL, published_by = NULL,
           pending_cursors = NULL, base_cursors = NULL`,
        [classId, wk]
      );
      console.log(JSON.stringify({ fn: 'schedule', action: 'speechClear', member: ctx.member.id, classId, week: wk }));
      return {};
    }
  },

  /** 发布/撤回（一个路由，status='PUBLISHED'|'DRAFT'） */
  speechPublish: {
    auth: { speechAuth: true },
    handler: async (payload, ctx) => {
      const wk = Number(payload.week);
      const status = payload.status === 'DRAFT' ? 'DRAFT' : 'PUBLISHED';
      if (!wk) throw new BizError(41001, '参数错误');
      await speechCore.publishWeek(getPool(), {
        classId: guard.classIdOf(ctx), week: wk, status,
        actorId: ctx.member.id, now: week.nowStamp
      });
      console.log(JSON.stringify({ fn: 'schedule', action: 'speechPublish', member: ctx.member.id, classId: guard.classIdOf(ctx), week: wk, status }));
      return {};
    }
  },
  speechSetSettings: {
    auth: { speechAuth: true },
    handler: async (payload, ctx) => {
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      const a = Math.max(0, Number(payload.cursorA));
      const b = Math.max(0, Number(payload.cursorB));
      if (!Number.isFinite(a) || !Number.isFinite(b)) throw new BizError(41001, '游标必须是数字');
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        for (const g of ['A', 'B']) {
          await conn.query(
            `INSERT INTO speech_cursor (class_id, grp, cursor_val) VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE cursor_val = VALUES(cursor_val)`,
            [classId, g, g === 'A' ? a : b]
          );
        }
        /* v3：手动改起点后，旧的 base 快照全部作废 —— 否则重排本周仍从旧 base 起跑，手动设置白设。
         * v4：同理由一并清 pending_cursors —— 否则「上一已生成周 pending」会把手动起点冲掉。 */
        await conn.query('UPDATE speech_publish SET base_cursors = NULL, pending_cursors = NULL WHERE class_id = ?', [classId]);
        await conn.commit();
      } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
      console.log(JSON.stringify({ fn: 'schedule', action: 'speechSetSettings', member: ctx.member.id, classId, cursorA: a, cursorB: b }));
      return { cursorA: a, cursorB: b };
    }
  },

  /**
   * 排班方式 · 格子人数规则（v4，2026-11-20）：只存 need=1 的格子，2 人 = 默认不落库。
   * 前端传全量 [{day, slot, need}]（周几 1-5 + AM/PM），归一后**整体覆盖写** —— 幂等。
   * 「周五下午只安排一个人」= 这条规则里 {day:5, slot:'PM', need:1}，
   * 该时段所有课次都按 1 人排，调课后仍跟周几时段走。
   */
  speechSetSlotRules: {
    auth: { speechAuth: true },
    handler: async (payload, ctx) => {
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      const list = Array.isArray(payload.rules) ? payload.rules : [];
      /* 只认本班合法格子：day 1-5 / slot AM|PM / need 1|2；越权/脏值静默丢弃 */
      const kept = [];
      const seen = new Set();
      list.forEach(it => {
        const day = Number(it && it.day);
        const slot = (it && it.slot) === 'AM' ? 'AM' : ((it && it.slot) === 'PM' ? 'PM' : '');
        const n = Number(it && it.need);
        if (!(day >= 1 && day <= 5) || !slot || (n !== 1 && n !== 2)) return;
        const key = day + '|' + slot;
        if (n === 1 && !seen.has(key)) { seen.add(key); kept.push({ day, slot, need: 1 }); }
      });
      await pool.query(
        `INSERT INTO speech_setting (class_id, slot_rules) VALUES (?, ?)
         ON DUPLICATE KEY UPDATE slot_rules = VALUES(slot_rules)`,
        [classId, JSON.stringify(kept)]
      );
      console.log(JSON.stringify({
        fn: 'schedule', action: 'speechSetSlotRules', member: ctx.member.id, classId,
        kept: kept.length, dropped: list.length - kept.length
      }));
      return { rules: kept };
    }
  },

  /* ============================================================
   * AI 智能排班（v2 2026-11-17）—— 自然语言 → 结构化指令 → 预览。
   * ★ AI 只做"听懂人话"（解析起始落点/起始学号/某课人数），排班仍由 speech-core
   *   确定性内核执行；AI 不写库、不决定姓名。组别校验在本地做（单=A双=B），
   *   不匹配返回字段级 redError，前端红字展示，不生成。
   * speechAiParse 只预览不落库；speechAiApply 才把预览 rows 写成草稿。
   * ============================================================ */
  speechAiParse: {
    auth: { speechAuth: true },
    handler: async (payload, ctx) => {
      const wk = Number(payload.week);
      const text = String(payload.text || '').trim();
      if (!wk || !text) throw new BizError(41001, '缺少周次或描述');
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      const cfg = await week.getConfig(pool, classId, { fresh: true });
      const cal = await week.loadCalendar(pool);
      /* ① 本周课表（带课名，供 AI 把"儿童文学"映射到 sessionId） */
      const [sessionRows] = await pool.query(
        `SELECT s.id, s.day_of_week, s.period, s.group_scope, s.weeks, s.week_rule, s.kind, c.name AS courseName
           FROM session s JOIN course c ON c.id = s.course_id
          WHERE s.class_id = ? AND s.kind = 'COURSE' ORDER BY s.day_of_week, s.period`, [classId]
      );
      const shifts = await week.loadSessionShifts(pool, classId);
      const sessions = [];
      sessionRows.forEach(s => {
        /* 2026-11-28：与 speechGenerate / loadSpeechSessions 共用落位函数（含 matchesWeeks）。 */
        const item = speechSessionSlot(s, wk, cfg, cal, shifts, { courseName: s.courseName || '' });
        if (item) sessions.push(item);
      });
      /* 跨周调入的补课也要让 AI 看到（否则说「把那节课调到周X」时预览里没这节课）。 */
      appendIncomingSpeechSessions(sessions, sessionRows, wk, cfg, cal, shifts);
      if (!sessions.length) throw new BizError(41002, '本周第1节/第3节没有集体课，无需排演讲');

      /* ② 让 AI 只解析"指令"，输出 JSON；姓名由内核决定 */
      let cmd;
      try {
        const r = await callAi([
          { role: 'system', content: [
            '你是课前演讲排班指令解析器。只把用户的话解析成 JSON，不做排班、不编造姓名。',
            '输出 JSON 结构：',
            '{"start_weekday": 数字|null, "start_slot": "AM"|"PM"|null, "start_seq": 数字|null,',
            ' "pins": [{"weekday": 3, "slot": "AM", "seqs": [12, 14]}],',
            ' "course_need": [{"course":"课名关键字","need":1|2}]}',
            '字段口径：',
            '- start_weekday/start_slot：话里"从周X上午/下午开始"→首场落点；没说就 null。',
            '- start_seq：只有话里说"从第N号开始"且**没有**点名具体某天某场的人号时才填；否则 null。',
            '- pins：话里点名"周X上午/下午 + 号数"→每场一条；seqs 是**序号**（= 学号后两位，2 位数字），',
            '  不是完整学号；号数按用户原话逐个填，一个都不要自己加。',
            '  例：「周三上午 b组12号14号」→ {"weekday":3,"slot":"AM","seqs":[12,14]}；',
            '      「周三下午 a组17号19号」→ {"weekday":3,"slot":"PM","seqs":[17,19]}；',
            '  组别词（A组/B组）只用于人话表达，不进 JSON（组别由排班内核按课表判定）。',
            '- course_need：话里"XX课只安排一个人/两 人"→课名关键字和人数；没说给 []。',
            '只回复符合上述结构的 JSON，不要输出任何其他文字。'
          ].join('\n') },
          { role: 'user', content: '用户说：' + text }
        ], undefined, await resolveAiCfg(pool, ctx));
        cmd = parseJsonLoose(r.content);
      } catch (e) {
        if (e && e.errCode) throw e;
        throw new BizError(40010, '智能解析失败：' + String((e && e.errMsg) || (e && e.message) || e).slice(0, 120));
      }

      /* ③ 本地确定性校验 + 映射：课名关键字 → sessionId 人数覆盖 */
      const weekdays = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日'];
      const startDay = Number(cmd.start_weekday) || 0;
      const startSlot = cmd.start_slot === 'PM' ? 'PM' : (cmd.start_slot === 'AM' ? 'AM' : '');
      const startSeq = Number(cmd.start_seq) || 0;
      /* ③c 点名到号（2026-11-17 用户实锤缺失项）：只做语法归一，
       *     语义校验（号在不在名册 / 组别对不对 / 那天有没有课）放到 ⑥ —— 那里才有 slots 与名册。 */
      const pins = [];
      (Array.isArray(cmd.pins) ? cmd.pins : []).forEach(item => {
        if (!item) return;
        const day = Number(item.weekday);
        const slot = item.slot === 'PM' ? 'PM' : (item.slot === 'AM' ? 'AM' : '');
        const seqs = (Array.isArray(item.seqs) ? item.seqs : [])
          .map(n => Number(n)).filter(n => Number.isInteger(n) && n > 0);
        const uniq = [];
        seqs.forEach(n => { if (uniq.indexOf(n) < 0) uniq.push(n); });
        if (!(day >= 1 && day <= 7) || !slot || !uniq.length) return;
        pins.push({ day, slot, seqs: uniq });
      });
      /* 已保存的「排班方式」（周几×上下午格子）是本场的底；本次话里说的「XX课只安排1人」再盖上去
         （指令优先，但**不写回**规则 —— 否则一次随口的话会变成永久规则）。
         格子先展开成 sid override 交给 buildSlots，notes 仍按课次名展示。 */
      const cellMap = await loadSlotRules(pool, classId, sessions);
      const override = gridToSidMap(cellMap, sessions);
      const notes = [];
      Object.keys(override).forEach(sid => {
        const s = sessions.filter(x => String(x.id) === String(sid))[0];
        if (s) notes.push('规则：' + (s.courseName || ('课次 ' + sid)) + ' 每场 ' + override[sid] + ' 人');
      });
      (Array.isArray(cmd.course_need) ? cmd.course_need : []).forEach(item => {
        const key = String((item && item.course) || '').trim();
        const n = Number(item && item.need);
        if (!key || !(n === 1 || n === 2)) return;
        const hit = sessions.filter(s => s.courseName.indexOf(key) >= 0);
        hit.forEach(s => { override[s.id] = n; });
        notes.push(key + ' → 每场 ' + n + ' 人' + (hit.length ? '' : '（未找到该课名，已忽略）'));
      });

      /* ④ 组别校验（仅「从第N号开始」且**没有**点名到号时）：起点号必须与首场组别一致 */
      let redError = '';
      if (!pins.length && startSeq > 0 && startDay > 0) {
        const first = sessions.filter(s => s.day_of_week === startDay &&
          (!startSlot || (startSlot === 'AM' ? s.period === speechCore.AM_PERIOD : s.period === speechCore.PM_PERIOD)))
          .sort((a, b) => (a.period - b.period))[0];
        if (first && first.group_scope) {
          const seqGroup = (startSeq % 2 === 1) ? 'A' : 'B';   // 按学号单双号：奇数=A / 偶数=B（用户口径）
          if (seqGroup !== first.group_scope) {
            redError = weekdays[startDay] + (startSlot === 'AM' ? '上午第1节' : (startSlot === 'PM' ? '下午第3节' : ''))
              + '是 ' + first.group_scope + ' 组课，而 ' + startSeq + ' 号是' + (seqGroup === 'A' ? '单号（A组）' : '双号（B组）')
              + '，组别不匹配，不能从 ' + startSeq + ' 号开始。';
          }
        }
      }

      /* ⑤ 读双游标+名册，生成预览（buildSlots 带落点+覆盖；assign 只选人不落库）
       *    名册不读 duty_off：「不排值日」只影响卫生，演讲照常参与轮转。 */
      const [curRows] = await pool.query('SELECT grp, cursor_val FROM speech_cursor WHERE class_id = ?', [classId]);
      const cursors = { A: 0, B: 0 };
      curRows.forEach(c => { if (c.grp === 'A' || c.grp === 'B') cursors[c.grp] = Number(c.cursor_val) || 0; });
      const [memRows] = await pool.query(
        "SELECT id, student_no, group_tag, name FROM member WHERE class_id = ? AND status = 'ACTIVE' AND " + NOT_TEST() + " AND group_tag <> 'X'",
        [classId]
      );
      const roster = memRows.map(m => ({ id: m.id, seq: week.seqOf(m.student_no), group: m.group_tag, name: m.name }))
        .filter(m => m.seq > 0).sort((a, b) => a.seq - b.seq || a.id - b.id);

      /* ⑥ 场次骨架 + 点名到号的语义校验（用户要的是「红字说明原因」，不是静默忽略） */
      const slots = speechCore.buildSlots(sessions, wk, {
        start_weekday: startDay, start_slot: startSlot, override
      }, week);
      const dayName = (d) => weekdays[d] || ('周' + d);
      const slotName = (sl) => (sl === 'AM' ? '上午第1节' : '下午第3节');
      const rosterBySeq = {};
      roster.forEach(m => { const n = Number(m.seq); if (n > 0 && !rosterBySeq[n]) rosterBySeq[n] = m; });
      pins.forEach(p => {
        if (redError) return;
        const tag = dayName(p.day) + slotName(p.slot);
        if (p.seqs.length > 2) {
          redError = tag + '最多排 2 人，你现在点了 ' + p.seqs.length + ' 个号（' + p.seqs.join('、') + '）。';
          return;
        }
        const hit = slots.filter(s => s.day === p.day && s.slot === p.slot)[0];
        if (!hit) {
          /* 区分「本来就无课」与「被「从周X开始」筛掉了」—— 后者说清楚才不会被当成 bug */
          const exist = sessions.filter(s => s.day_of_week === p.day &&
            s.period === (p.slot === 'AM' ? speechCore.AM_PERIOD : speechCore.PM_PERIOD))[0];
          redError = exist
            ? (tag + '在「' + (startSlot ? (dayName(startDay) + slotName(startSlot)) : '起点') + '」之前，不参与本次排班。')
            : (tag + '本周没有这节课，排不了演讲。');
          return;
        }
        p.seqs.forEach(n => {
          if (redError) return;
          const m = rosterBySeq[n];
          if (!m) { redError = tag + '找不到 ' + n + ' 号（不在本班演讲名册，或已停用/免排值日）。'; return; }
          if (hit.scope !== 'ALL' && m.group !== hit.scope) {
            redError = tag + '是 ' + hit.scope + ' 组课，而 ' + n + ' 号（' + m.name + '）是 ' + m.group + ' 组（'
              + (n % 2 === 1 ? '单号' : '双号') + '），组别不匹配，不能排。';
          }
        });
        if (!redError) {
          notes.push(tag + '：指定 ' + p.seqs.map(n => {
            const m = rosterBySeq[n];
            return n + ' 号' + (m ? '（' + m.name + '）' : '');
          }).join('、'));
        }
      });

      /* ⑦ 只说了「从第N号开始」：把首场那一组的游标搬到 N-1，下一个就被取成 N 号 */
      if (!redError && !pins.length && startSeq > 0 && slots.length) {
        const first = slots[0];
        const g = first.scope === 'B' ? 'B' : 'A';
        const from = Math.max(0, startSeq - 1);
        if (first.scope === 'ALL') { cursors.A = from; cursors.B = from; }
        else cursors[g] = from;
      }

      let preview = { rows: [], cursors, short: 0, slots: 0 };
      if (!redError && slots.length) {
        const plan = speechCore.assign(slots, roster, cursors, { pins });
        preview = { rows: plan.rows, cursors: plan.cursors, short: plan.short, slots: slots.length };
      }
      /* 预览里补姓名/学号（内核只给 memberId/seq；用上面已读的名册映射） */
      const nameMap = {};
      roster.forEach(m => { nameMap[m.id] = { name: m.name, studentNo: m.seq }; });
      const rows = preview.rows.map(r => Object.assign({}, r, {
        name: (nameMap[r.memberId] || {}).name || '',
        studentNo: (nameMap[r.memberId] || {}).studentNo || r.seq,
        time: r.slot === 'AM' ? '08:00-08:10' : '14:30-14:40'
      }));
      console.log(JSON.stringify({ fn: 'schedule', action: 'speechAiParse', member: ctx.member.id, classId, week: wk, redError: !!redError, rows: rows.length }));
      return {
        ok: !redError, redError,
        text, notes,
        parsed: { start_weekday: startDay || null, start_slot: startSlot || null, start_seq: startSeq || null, pins: pins.length },
        rows, pending: preview.cursors, short: preview.short, slots: preview.slots
      };
    }
  },

  /** 确认 AI 预览：把 rows 写成草稿（与 generate 同口径：只写 speech + pending_cursors，不落真实游标） */
  speechAiApply: {
    auth: { speechAuth: true },
    handler: async (payload, ctx) => {
      const wk = Number(payload.week);
      const rows = Array.isArray(payload.rows) ? payload.rows : [];
      const pending = payload.pending || null;
      if (!wk || !rows.length) throw new BizError(41001, '没有可确认的预览安排');
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        /* v3：与一键生成同一口径 —— 起点优先取本周的 base（重排幂等），落库后推进游标。 */
        const [curRows] = await conn.query('SELECT grp, cursor_val FROM speech_cursor WHERE class_id = ?', [classId]);
        const current = { A: 0, B: 0 };
        curRows.forEach(c => { if (c.grp === 'A' || c.grp === 'B') current[c.grp] = Number(c.cursor_val) || 0; });
        const [pubRows] = await conn.query('SELECT base_cursors FROM speech_publish WHERE class_id = ? AND week = ?', [classId, wk]);
        const [prevRows] = await conn.query(
          'SELECT pending_cursors FROM speech_publish WHERE class_id = ? AND week < ? AND pending_cursors IS NOT NULL ORDER BY week DESC LIMIT 1',
          [classId, wk]
        );
        const start = generationStartOf(pubRows[0] && pubRows[0].base_cursors, prevRows[0] && prevRows[0].pending_cursors, current);
        if (start.stale) console.log(JSON.stringify({ fn: 'schedule', action: 'speechAiApply', classId, week: wk, staleBase: true, ignoredBase: pubRows[0].base_cursors, usedPrev: prevRows[0].pending_cursors, current }));
        await conn.query("DELETE FROM speech WHERE class_id = ? AND week = ? AND source = 'AUTO'", [classId, wk]);
        for (const r of rows) {
          if (!r || !r.memberId || !r.date || !r.slot) continue;
          await conn.query(
            `INSERT IGNORE INTO speech (class_id, week, class_date, slot, member_id, scope, source, status)
             VALUES (?, ?, ?, ?, ?, ?, 'AUTO', 'PENDING')`,
            [classId, wk, r.date, r.slot, r.memberId, r.scope || 'ALL']
          );
        }
        if (pending && (pending.A !== undefined || pending.B !== undefined)) {
          await saveSpeechCursors(conn, classId, { A: Number(pending.A) || 0, B: Number(pending.B) || 0 });
        }
        await conn.query(
          `INSERT INTO speech_publish (class_id, week, status, pending_cursors, base_cursors)
           VALUES (?, ?, 'DRAFT', ?, ?)
           ON DUPLICATE KEY UPDATE status = 'DRAFT', published_at = NULL, published_by = NULL,
             pending_cursors = VALUES(pending_cursors), base_cursors = VALUES(base_cursors)`,
          [classId, wk, pending ? JSON.stringify(pending) : null, JSON.stringify(start.base)]
        );
        await conn.commit();
      } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
      console.log(JSON.stringify({ fn: 'schedule', action: 'speechAiApply', member: ctx.member.id, classId, week: wk, rows: rows.length }));
      return { created: rows.length };
    }
  },

  getRules: {
    auth: { needAdmin: true },
    handler: async (payload, ctx) => loadRules(getPool(), guard.classIdOf(ctx))
  },

  setRules: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      const r = payload.rules || {};
      const b = v => (v === true || v === 1 || v === '1') ? 1 : 0;
      const rawMd = Number(r.makeupDays);
      const makeupDays = (rawMd >= 0 && rawMd <= 60) ? rawMd : 3;
      // 多班级：每班一行 schedule_rules（uk_class 唯一索引，按 class_id upsert）
      await pool.query(
        `INSERT INTO schedule_rules (class_id, sort_by_count, avoid_same_day, avoid_back_to_back, cron_enabled, cron_weekday, cron_hour, makeup_days)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE sort_by_count=VALUES(sort_by_count), avoid_same_day=VALUES(avoid_same_day),
           avoid_back_to_back=VALUES(avoid_back_to_back), cron_enabled=VALUES(cron_enabled),
           cron_weekday=VALUES(cron_weekday), cron_hour=VALUES(cron_hour), makeup_days=VALUES(makeup_days)`,
        [classId, b(r.sortByCount), b(r.avoidSameDay), b(r.avoidBackToBack), b(r.cronEnabled), Number(r.cronWeekday) || 0, Number(r.cronHour) || 20, makeupDays]
      );
      return loadRules(pool, classId);
    }
  },

  /* ---------------- 排班岗位槽（2026-10-28） ----------------
   * 权限与 setRules 同域（scheduleAuth = 超管 | 本班生活委员）：
   * 谁能排班，谁就该能定自己班的制度。
   * 语义是**整体覆盖** —— 前端一次提交该班全部槽位，后端事务内先删后插。
   * ⚠️ 改槽位**只影响之后新生成的周**；已生成/已发布的周原样保留
   *    （值日记录是既成事实，重排会让「上周谁值过日」说不清）。
   */
  getSlots: {
    auth: { scheduleAuth: true },
    /* 返回 { slots, mainRoom } —— mainRoom 和槽位一起给，是因为「18:10 打扫
     * 哪个教室」本来就是这套排班规则的一部分，生活委员在同一张弹层里配。
     * ⚠️ 前端两种形状都要吃得下（数组 / {slots}），改形状不留兼容会白屏。 */
    handler: async (payload, ctx) => {
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      const [roomRows] = await pool.query('SELECT main_room, round_cursor_a, round_cursor_b FROM `class` WHERE id = ? LIMIT 1', [classId]);
      return {
        slots: await loadSlots(pool, classId),
        mainRoom: String((roomRows[0] && roomRows[0].main_room) || '').trim(),
        /* 轮转进度游标（2026-12-23）：与排班方式一起回显，单号 A 组 / 双号 B 组，0 = 从头。
         * 老前端不认这两字段，向后兼容；字段缺省时不改游标。 */
        cursorA: Number((roomRows[0] && roomRows[0].round_cursor_a) || 0) || 0,
        cursorB: Number((roomRows[0] && roomRows[0].round_cursor_b) || 0) || 0
      };
    }
  },

  setSlots: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const pool = getPool();
      const classId = guard.classIdOf(ctx);
      const raw = Array.isArray(payload.slots) ? payload.slots : [];
      /* 上限 200：一个班一周最多 7 天 × 十几个节次，200 足够，
       * 主要是防「误把整个数组塞进来」造成一次写几千行。 */
      if (raw.length > 200) throw new BizError(41001, '岗位槽过多（上限 200 个）');
      const clean = [];
      for (let i = 0; i < raw.length; i += 1) {
        const it = raw[i] || {};
        const weekday = Number(it.weekday);
        if (!(weekday >= 1 && weekday <= 7)) {
          throw new BizError(41001, '第 ' + (i + 1) + ' 个岗位的星期不合法（应为 1–7）');
        }
        /* period 留空 = 承包全天。⚠️ 不能用 `!period` 判断 —— 0 是非法值但
         * 「留空」必须是 null，这里显式区分 null/undefined/'' 三种空。 */
        const hasPeriod = it.period !== null && it.period !== undefined && it.period !== '';
        const period = hasPeriod ? Number(it.period) : null;
        if (hasPeriod && !(period >= 1 && period <= 12)) {
          throw new BizError(41001, '第 ' + (i + 1) + ' 个岗位的节次不合法（应为 1–12，或留空表示全天）');
        }
        const needN = Math.min(10, Math.max(1, Number(it.needN) || 1));
        const hasFixed = it.fixedSeq !== null && it.fixedSeq !== undefined
          && it.fixedSeq !== '' && Number(it.fixedSeq) > 0;
        const fixedSeq = hasFixed ? Number(it.fixedSeq) : null;
        const kind = it.kind === 'CLEAN' ? 'CLEAN' : 'NORMAL';
        /* sort_order 用下标：前端列表顺序即生成时的遍历顺序，避免另传一遍 */
        clean.push({ weekday, period, needN, fixedSeq, kind, sortOrder: i });
      }
      /* 主教室（2026-10-28）：与槽位一起提交，因为「18:10 打扫哪个教室」就是
       * 这套排班规则的一部分。语义与 patch 一致 —— **字段缺省 = 不改**，
       * 传 '' = 清空（课次名保留原样，见 renameCleanRoom）。 */
      const hasRoom = payload.mainRoom !== undefined;
      const mainRoom = hasRoom ? String(payload.mainRoom == null ? '' : payload.mainRoom).trim().slice(0, 32) : '';
      /* 轮转进度游标（2026-12-23）：与课前演讲排班方式同口径，字段缺省 = 不改。
       * 单号为 A 组、双号为 B 组，0 = 从头开始；非负整数校验在事务内做。 */
      const hasCursorA = payload.cursorA !== undefined && payload.cursorA !== null && payload.cursorA !== '';
      const hasCursorB = payload.cursorB !== undefined && payload.cursorB !== null && payload.cursorB !== '';
      let nextCursorA = null;
      let nextCursorB = null;
      if (hasCursorA) {
        nextCursorA = Number(payload.cursorA);
        if (!Number.isInteger(nextCursorA) || nextCursorA < 0) {
          throw new BizError(41001, 'A组已排到学号序号必须是非负整数');
        }
      }
      if (hasCursorB) {
        nextCursorB = Number(payload.cursorB);
        if (!Number.isInteger(nextCursorB) || nextCursorB < 0) {
          throw new BizError(41001, 'B组已排到学号序号必须是非负整数');
        }
      }
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        /* 轮转进度游标（2026-12-23）：字段缺省 = 不改，传入则更新 class.round_cursor_a/b。
         * 🔴 关键避坑：只改全局游标不够 —— loadWeekCursors 的兜底链是
         *    ① 本周快照 → ② 上周快照 end → ③ inferStartFromPrevWeek 反推 → ④ 全局游标。
         *    用户手动设了新游标后，若旧周快照或上周排班仍在，紧接「按序号轮转」会被
         *    ①②③ 顶回旧进度（旧周快照 start 或上周反推）。因此只要本次显式传了游标，
         *    就在同一事务内清空本班全部按周快照，并插入一条 week=0 的哨兵快照
         *    （start=end=新游标）：
         *      · 对本周/任意新周首次生成：① 无快照 → ② 命中哨兵 end = 新游标 → 从新进度排；
         *      · ③ 反推因 ② 恒命中而永不触发；
         *      · 首次生成写入该周真实快照后，同周重复生成命中 ① 沿用同一起点 ⇒ 幂等保留。
         *    这样与 schedule-core.loadWeekCursors 的现有优先级链完全兼容，零改内核。 */
        if (hasCursorA || hasCursorB) {
          const [curRows] = await conn.query(
            'SELECT round_cursor_a, round_cursor_b FROM `class` WHERE id = ? LIMIT 1', [classId]
          );
          const oldA = Number((curRows[0] || {}).round_cursor_a) || 0;
          const oldB = Number((curRows[0] || {}).round_cursor_b) || 0;
          const curA = hasCursorA ? nextCursorA : oldA;
          const curB = hasCursorB ? nextCursorB : oldB;
          /* 🔴 仅游标真变化才更新全局游标并清空按周快照：前端 onSlotSave 每次保存都会
           *    原样提交当前 cursorA/cursorB，若无条件清空，仅改主教室/岗位也会销毁全部
           *    周快照，使重排起点跳变到全局游标（M5 状态语义漂移）。未变化时保留所有
           *    周快照不动，同周重排继续命中本周快照起点（幂等不变量）。 */
          if (curA !== oldA || curB !== oldB) {
            await conn.query(
              'UPDATE `class` SET round_cursor_a = ?, round_cursor_b = ? WHERE id = ?',
              [curA, curB, classId]
            );
            await conn.query('DELETE FROM duty_week_cursor WHERE class_id = ?', [classId]);
            await conn.query(
              'INSERT INTO duty_week_cursor (class_id, week, start_a, start_b, end_a, end_b) VALUES (?, 0, ?, ?, ?, ?)',
              [classId, curA, curB, curA, curB]
            );
          }
        }
        /* 关掉「18:10 打扫」开关前的原状态，必须在大局覆盖前读 ——
         * 决定要不要停掉已建的保洁课次（见下面的 hadClean 分支）。 */
        const [beforeClean] = await conn.query(
          "SELECT COUNT(*) AS n FROM duty_slot WHERE class_id = ? AND kind = 'CLEAN'", [classId]
        );
        const hadClean = Number((beforeClean[0] || {}).n) > 0;
        const [beforeRoom] = await conn.query('SELECT main_room FROM `class` WHERE id = ? LIMIT 1', [classId]);
        const roomBefore = String((beforeRoom[0] && beforeRoom[0].main_room) || '').trim();
        /* 🔴 必须**先改 class.main_room 再建课次**：ensureCleanSessions 是按
         *    class.main_room 给新课程命名的，顺序反了会把新主教室名写丢，
         *    只能等下面 renameCleanRoom 补，而那条只在「值变化」时才会跑。 */
        if (hasRoom && mainRoom !== roomBefore) {
          await conn.query('UPDATE `class` SET main_room = ? WHERE id = ?', [mainRoom || null, classId]);
        }
        await conn.query('DELETE FROM duty_slot WHERE class_id = ?', [classId]);
        for (const s of clean) {
          await conn.query(
            "INSERT INTO duty_slot (class_id, weekday, `period`, need_n, fixed_seq, kind, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)",
            [classId, s.weekday, s.period, s.needN, s.fixedSeq, s.kind, s.sortOrder]
          );
        }
        /* 保洁槽要排出值日，必须先有 18:10 的 CLEAN 课次 —— 同一事务内补齐，
         * 避免「槽写进去了、课次没建」导致下次生成静默少一天保洁。 */
        const cleanSlots = clean.filter(s => s.kind === 'CLEAN');
        if (cleanSlots.length) {
          await ensureCleanSessions(conn, classId, cleanSlots.map(s => s.weekday), cleanSlots[0].needN);
          /* 之前被「关掉开关」置 0 的保洁课次要恢复，否则重新打开也一天不排。
           * 只捞 duty_count=0 的行，不覆盖用户单独调过的人数。 */
          await conn.query(
            "UPDATE session SET duty_count = ? WHERE class_id = ? AND kind = 'CLEAN' AND duty_count = 0",
            [cleanSlots[0].needN, classId]
          );
        } else if (hadClean) {
          /* 🔴 用户主动关掉了保洁开关。光删槽不够：课次还在，生成时会回落按
           * duty_count 排人 —— 用户以为关了，值日照样冒出来。
           * 处理：所有保洁课次 duty_count 置 0（= 既有语义「这节不排值日」）。
           * ⚠️ 不删课次：它可能已经被 duty / session_shift 引用，删了会留下孤儿行，
           *    而留着只是课表里多一条没人排的保洁，无害且可在后台删。 */
          await conn.query(
            "UPDATE session SET duty_count = 0 WHERE class_id = ? AND kind = 'CLEAN'", [classId]
          );
        }
        /* 主教室变了 → 已建保洁课次的名称 / 房间跟着改（否则值日表里还是
         * 「打扫410」，而生活委员刚把它改成了别的教室）。放在补建之后：
         * 新建的那条已经用新名字了，这里只负责改旧的。 */
        if (hasRoom && mainRoom && mainRoom !== roomBefore) {
          await renameCleanRoom(conn, classId, mainRoom);
        }
        await conn.commit();
      } catch (e) {
        await conn.rollback();
        throw e;
      } finally {
        conn.release();
      }
      const [afterRoom] = await pool.query('SELECT main_room, round_cursor_a, round_cursor_b FROM `class` WHERE id = ? LIMIT 1', [classId]);
      return {
        slots: await loadSlots(pool, classId),
        mainRoom: String((afterRoom[0] && afterRoom[0].main_room) || '').trim(),
        cursorA: Number((afterRoom[0] && afterRoom[0].round_cursor_a) || 0) || 0,
        cursorB: Number((afterRoom[0] && afterRoom[0].round_cursor_b) || 0) || 0
      };
    }
  },

  /* ---------------- 智能排班设置（需求 D：各班自带密钥） ----------------
   * 权限按**排班域**（超管 | 本班生活委员）：谁能排班，谁就该能配本班的 AI。
   * ⚠️ 密钥明文在库里只存一次，故**接口永不回传明文**（只回掩码）——
   *    前端保存时用「覆盖写入」语义，不需要也不应该拿到明文。
   */

  /** 读取**本人**的 AI 配置（密钥只回掩码） */
  aiSettingGet: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const s = await loadAiSetting(getPool(), ctx.member && ctx.member.id);
      return {
        configured: !!(s && s.api_key),
        enabled: !!(s && s.enabled),
        provider: (s && s.provider) || 'deepseek',
        baseUrl: (s && s.base_url) || '',
        model: (s && s.model) || '',
        keyMask: maskKey(s && s.api_key),
        updatedAt: (s && s.updated_at) || '',
        // 平台那一份密钥只能由超管借用，生活委员必须自带
        canFallback: !!guard.isSuper(ctx.member || ctx.realMember)
      };
    }
  },

  /**
   * 保存**本人**的 AI 配置。
   * 字段缺省 = **不改**（保留原值）；`clear: true` = 清空密钥与启用标记。
   * 地址在这里做一次快拦，ai-proxy 出口还会再做一次 DNS 级终拦。
   */
  aiSettingSave: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const pool = getPool();
      const me = ctx.member;
      const memberId = me && me.id;
      const cur = await loadAiSetting(pool, memberId);
      const str = (v, d) => (v === undefined || v === null ? d : String(v).trim());

      const baseUrl = str(payload.baseUrl, (cur && cur.base_url) || '');
      if (baseUrl) assertBaseUrlLite(baseUrl);
      const model = str(payload.model, (cur && cur.model) || '');
      const provider = str(payload.provider, (cur && cur.provider) || 'deepseek') || 'deepseek';

      let apiKey = (cur && cur.api_key) || '';
      if (payload.clear === true) apiKey = '';
      else if (payload.apiKey !== undefined && str(payload.apiKey, '')) apiKey = str(payload.apiKey, '');

      // 平台密钥仅超管可借用：没配自带密钥的生活委员保存时直接拦下
      if (!apiKey && !guard.isSuper(me)) {
        throw new BizError(40009, '请填写你自己的密钥；平台密钥仅超级管理员可用');
      }
      const enabled = payload.enabled === undefined ? (apiKey ? 1 : 0) : (payload.enabled ? 1 : 0);

      await pool.query(
        `INSERT INTO ai_setting (member_id, provider, base_url, api_key, model, enabled)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE provider = VALUES(provider), base_url = VALUES(base_url),
           api_key = VALUES(api_key), model = VALUES(model), enabled = VALUES(enabled)`,
        [memberId, provider, baseUrl, apiKey, model, enabled]
      );
      return { configured: !!apiKey, enabled: !!enabled, keyMask: maskKey(apiKey), baseUrl, model, provider };
    }
  },

  /** 连通性测试：用（待保存的）本班配置 ping 一次出口，不消耗额度 */
  aiSettingTest: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const pool = getPool();
      const s = await loadAiSetting(pool, ctx.member && ctx.member.id);
      const baseUrl = payload.baseUrl === undefined
        ? ((s && s.base_url) || '') : String(payload.baseUrl || '').trim();
      let apiKey = payload.apiKey === undefined
        ? ((s && s.api_key) || '') : String(payload.apiKey || '').trim();
      if (baseUrl) assertBaseUrlLite(baseUrl);
      if (!apiKey && !guard.isSuper(ctx.member || ctx.realMember)) {
        throw new BizError(40009, '请先填写你自己的密钥再测试；平台密钥仅超级管理员可用');
      }
      if (!AI_PROXY) throw new BizError(40009, '未配置智能服务（AI_PROXY）');
      const res = await cloud.callFunction({
        name: AI_PROXY,
        data: { action: 'ping', baseUrl, apiKey },
        timeout: 30000
      });
      const r = (res && res.result) || {};
      if (r.errCode !== 0) throw new BizError(r.errCode || 40010, r.errMsg || '连通性测试失败');
      return r.data || {};
    }
  },

  /**
   * 列出接口的可用模型（输入密钥后点「获取」调用）。
   * 走 ai-proxy 的 /models（OpenAI 兼容），只回模型 id 列表，**不消耗额度**。
   * 与 aiSettingTest 同理：用（待保存的）本班自带配置，未配密钥的非超管被拦下。
   */
  aiSettingModels: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const pool = getPool();
      const s = await loadAiSetting(pool, ctx.member && ctx.member.id);
      const baseUrl = payload.baseUrl === undefined
        ? ((s && s.base_url) || '') : String(payload.baseUrl || '').trim();
      let apiKey = payload.apiKey === undefined
        ? ((s && s.api_key) || '') : String(payload.apiKey || '').trim();
      if (baseUrl) assertBaseUrlLite(baseUrl);
      if (!apiKey && !guard.isSuper(ctx.member || ctx.realMember)) {
        throw new BizError(40009, '请先填写你自己的密钥再获取模型；平台密钥仅超级管理员可用');
      }
      if (!AI_PROXY) throw new BizError(40009, '未配置智能服务（AI_PROXY）');
      const res = await cloud.callFunction({
        name: AI_PROXY,
        data: { action: 'models', baseUrl, apiKey },
        timeout: 30000
      });
      const r = (res && res.result) || {};
      if (r.errCode !== 0) throw new BizError(r.errCode || 40010, r.errMsg || '获取模型列表失败');
      return r.data || {};
    }
  },

  /**
   * 清空**本人**的 AI 配置。
   * ⚠️ 密钥明文只存一次 → 清掉**不可逆**（没人能再读出来），需重新填写。
   * 所以只在这里（本人显式操作）清；**撤销「生活委员」职位不得级联清行**
   * （职位会被频繁调整，手滑一次就要人家重新申请密钥），
   * 仅当「成员被移出班级」时才由 member 侧清理。
   */
  aiSettingClear: {
    auth: { scheduleAuth: true },
    handler: async (payload, ctx) => {
      const pool = getPool();
      await pool.query('DELETE FROM ai_setting WHERE member_id = ?', [ctx.member && ctx.member.id]);
      return { configured: false, keyMask: '' };
    }
  },

  /**
   * 调课后的一次性重排动作（2026-11-28）：5 秒提醒条与信息页动作按钮共用。
   * notice_msg_read 是 claim —— 写入成功即占住这次动作；排班失败则删掉 claim 允许重试。
   * 能力位在后端二次鉴权，前端传 kind 不能提权。
   */
  resyncAfterShift: {
    auth: { needBind: true },
    handler: async (payload, ctx) => {
      const me = guard.requireBind(ctx);
      const kind = payload.kind === 'speech' ? 'speech' : 'duty';
      if (kind === 'duty') guard.requireScheduleAuth(ctx); else guard.requireSpeechAuth(ctx);
      const noticeId = Number(payload.noticeId);
      if (!noticeId) throw new BizError(41001, '参数错误');
      const pool = getPool();
      const [rows] = await pool.query(
        `SELECT n.id, n.class_id, n.link_url, n.publisher_id,
                t.member_id AS target_id, r.member_id AS read_id
           FROM notice_msg n
           LEFT JOIN notice_msg_target t ON t.notice_id = n.id AND t.member_id = ?
           LEFT JOIN notice_msg_read r ON r.notice_id = n.id AND r.member_id = ?
          WHERE n.id = ? LIMIT 1`,
        [me.id, me.id, noticeId]
      );
      const hit = rows[0];
      if (!hit) throw new BizError(41001, '通知不存在');
      const m = /^resync:(duty|speech)\?(.+)$/.exec(String(hit.link_url || ''));
      if (!m || m[1] !== kind) throw new BizError(41001, '这条通知没有重排动作');
      // 动作通知按能力位 PICK 定向；发布者本人可用 5 秒提醒条直接消费同一次动作。
      if (!hit.target_id && Number(hit.publisher_id) !== me.id) throw new BizError(40003, '你不是这条重排通知的接收人');
      if (hit.read_id) throw new BizError(41001, '这条重排提醒已处理过');

      const q = {};
      m[2].split('&').forEach((part) => {
        const i = part.indexOf('=');
        if (i > 0) q[part.slice(0, i)] = decodeURIComponent(part.slice(i + 1));
      });
      const weeks = String(q.weeks || '').split(',').map(Number).filter(Boolean);
      const src = Number(q.src) || weeks[0] || 0;
      if (!weeks.length) throw new BizError(41001, '这条通知没有有效周次');
      const classId = guard.classIdOf(ctx);

      const [claim] = await pool.query(
        'INSERT IGNORE INTO notice_msg_read (notice_id, member_id) VALUES (?, ?)',
        [noticeId, me.id]
      );
      if (!claim.affectedRows) throw new BizError(41001, '这条重排提醒已处理过');

      const checked = {};
      for (const wk of weeks) checked[wk] = await hasScheduledRows(pool, kind, classId, wk - 1);
      const plan = resyncWeekPlan(weeks, src, wk => !!checked[wk]);
      const applied = [];
      const skipped = weeks.filter(wk => plan.indexOf(wk) < 0 && wk !== src);
      try {
        for (const wk of plan) {
          if (kind === 'duty') {
            // 只删目标周快照：generate 在 forceFromCurrent 下直接用全局游标起跑，名单后移。
            await pool.query('DELETE FROM duty_week_cursor WHERE class_id = ? AND week = ?', [classId, wk]);
            await routes.generate.handler({ week: wk, forceFromCurrent: true }, ctx);
          } else {
            await routes.speechGenerate.handler({ week: wk, forceFromCurrent: true }, ctx);
          }
          applied.push(wk);
        }
      } catch (e) {
        await pool.query('DELETE FROM notice_msg_read WHERE notice_id = ? AND member_id = ?', [noticeId, me.id]);
        throw e;
      }
      console.log(JSON.stringify({ fn: 'schedule', action: 'resyncAfterShift', member: me.id, classId, kind, noticeId, applied, skipped }));
      return { kind, applied, skipped, noticeId };
    }
  }
};

/**
 * 需求 D：会调用外部大模型的 AI 路由集合。
 * 这批路由禁止在「切换测试账号」模拟态下调用 —— ai_setting 按**生效身份**读取，
 * 模拟态下会消耗被模拟者本人的 key 额度（操作还记在他名下）。非 AI 的排班路由
 * 不受此限。用集合而非逐路由打标记，便于门禁按名字断言。
 */
const AI_ACTIONS = new Set([
  'aiCheck', 'aiPrompt', 'aiPlan', 'aiApply', 'aiShiftPlan', 'aiShiftPrompt',
  // 连通性测试 / 列出模型都会真的打一次外部接口（用被模拟者的配置），
  // 模拟态下禁用，避免消耗被模拟者本人的额度与配置
  'aiSettingTest', 'aiSettingModels'
]);

exports.main = async (event) => {
  let action;
  let ctxMember = null; // 提到 catch 外层：未过鉴权就抛错时也能判定「能不能看诊断」
  try {
    action = event && event.action;
    const route = routes[action];
    if (!route) return fail(41001, '未知操作');
    const payload = (event && event.payload) || {};
    const ctx = await guard.getContext(event);
    ctxMember = ctx.member;
    await reviewDemo.gateDemoWrite(getPool(), guard, ctx, action);   // 演示班级只读硬闸
    if (route.auth && route.auth.needBind) guard.requireBind(ctx);
    if (route.auth && route.auth.needAdmin) guard.requireAdmin(ctx);
    if (route.auth && route.auth.needSuper) guard.requireSuper(ctx);
    // 排班域（需求 D）：超管（可跨班）/ 生活委员（仅本班，班级来自 classIdOf）
    if (route.auth && route.auth.scheduleAuth) guard.requireScheduleAuth(ctx);
    // 课前演讲排班（2026-11-17）：超管 / 生活委员 / 学习委员 / 后台单独授予。
    // ⚠️ 演讲与值日**必须分开**：合并守卫等于把值日排班权一并给学习委员。
    if (route.auth && route.auth.speechAuth) guard.requireSpeechAuth(ctx);
    if (ctx.impersonated && AI_ACTIONS.has(action)) {
      throw new BizError(40003, '模拟态下不可调用智能排班，请先「恢复本人」');
    }
    const data = await route.handler(payload, ctx);
    return ok(data);
  } catch (e) {
    if (e && e.errCode) return fail(e.errCode, e.errMsg, e.data);
    console.error('[schedule] unhandled', action, e);
    /*
     * v0.7.22 需求①：未预期错误一律「服务器开小差了」会把真实根因藏起来——
     * 用户看到的只有一句无法行动的话（本次 50000 实测就是连接被静默断开）。
     * 只对**超级管理员**透出错误码 / 消息片段（generate / aiCheck 等路由本就 needSuper，
     * 普通成员看不到这些路由，不存在泄露面扩大），排障时不用再上控制台翻日志。
     */
    if (ctxMember && guard.isSuper(ctxMember)) {
      const detail = String((e && (e.code || e.errCode || e.message)) || e || 'unknown')
        .replace(/\s+/g, ' ').slice(0, 120);
      return fail(50000, '服务开小差了，请稍后重试（' + detail + '）');
    }
    return fail(50000, '服务开小差了，请稍后重试');
  }
};
