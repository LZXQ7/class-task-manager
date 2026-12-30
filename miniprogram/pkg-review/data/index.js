/**
 * 自习室知识库统一出口（单一真源：data/*.js 由《习概期末复习助手.html》完整提取）。
 * 常量口径与源 HTML 完全一致：12 导航板块、18 章地图、专题标签；
 * 2026-12-30 起答题与练习仅保留单选/多选（ACTIVE_TYPES 单一真源），原始题库保留供溯源。
 */
const meta = require('./meta');
const chapters = require('./chapters');
const concepts = require('./concepts');
const visual = require('./visual');
const archives = require('./archives');
const questions = require('./questions');
const refQuestions = require('./ref-questions');
const genQuestions = require('./gen-questions');

const META = meta.META;
const TYPE_LABEL = meta.TYPE_LABEL;
const CHAPTERS = chapters.CHAPTERS;
const CONCEPTS = concepts.CONCEPTS;
const CLAIMS = concepts.CLAIMS;
const CONFUSES = concepts.CONFUSES;
const TIMELINE = visual.TIMELINE;
const COMPARE = visual.COMPARE;
const FLOW = visual.FLOW;
const TEMPLATES = visual.TEMPLATES;
const ARCHIVES = archives.ARCHIVES;
const UNVERIFIED = archives.UNVERIFIED;
/* 答题与练习唯一活跃题型真源（2026-12-30：仅单选/多选，主观题退出练习链路） */
const ACTIVE_TYPES = ['single', 'multi'];
function isActiveType(t) { return ACTIVE_TYPES.indexOf(t) >= 0; }
const RAW_QUESTIONS = questions.QUESTIONS;
const QUESTIONS = RAW_QUESTIONS.filter(function (q) { return isActiveType(q.type); });
const REF_QUESTIONS = refQuestions.REF_QUESTIONS;
const GEN_QUESTIONS = genQuestions.GEN_QUESTIONS;

const NAV = [
  { id: 'home', ico: '◎', name: '考前导航' },
  { id: 'map', ico: '▦', name: '章节地图' },
  { id: 'cards', ico: '▤', name: '概念卡片' },
  { id: 'visual', ico: '◷', name: '时间线与对比' },
  { id: 'tpl', ico: '✎', name: '答题模板' },
  { id: 'quiz', ico: '✦', name: '练习场' },
  { id: 'blitz', ico: '⚡', name: '定位闪电战' },
  { id: 'mock', ico: '🎯', name: '全真模拟考' },
  { id: 'gen', ico: '✧', name: '类似题生成' },
  { id: 'wrong', ico: '⚑', name: '错题回顾' },
  { id: 'progress', ico: '◔', name: '掌握度看板' },
  { id: 'source', ico: '▧', name: '依据与待核对' }
];

const CH_MAP = {};
CHAPTERS.forEach(function (c) { CH_MAP[c.id] = c; });
CH_MAP['C21'] = { id: 'C21', num: '考试总纲', title: '考试安排与口径更新', short: '题型与纠正', block: '通用' };

const ACTIVE_GEN_TYPES = ACTIVE_TYPES.slice();
const GEN_ORDER = ACTIVE_TYPES.slice();
const GEN_TYPE = { single: '单选题', multi: '多选题' };
const GEN_REQ = {
  single: '作答要求：选出唯一正确选项。',
  multi: '作答要求：选出全部正确选项，多选、少选、错选均不得分。'
};
const GEN_POOL = GEN_QUESTIONS.filter(function (q) { return isActiveType(q.type); });
const TOPIC_LABEL = {
  1: '专题一｜导论（总纲）', 2: '专题二｜新时代（第一章）', 3: '专题三｜中国式现代化（第二章）',
  4: '专题四｜党的全面领导（第三章）', 5: '专题五｜以人民为中心（第四章）', 6: '专题六｜改革开放（第五章）',
  7: '专题七｜高质量发展（第六章）', 8: '专题八｜教育科技人才（第七章）', 9: '专题九｜全过程人民民主（第八章）',
  10: '专题十｜全面依法治国（第九章）', 11: '专题十一｜文化强国（第十章）', 12: '专题十二｜民生社会建设（第十一章）',
  13: '专题十三｜生态文明（第十二章）', 14: '专题十四｜国家安全（第十三章）', 15: '专题十五｜国防军队（第十四章）',
  16: '专题十六｜一国两制（第十五章）', 17: '专题十七｜大国外交（第十六章）', 18: '专题十八｜全面从严治党（第十七章）'
};
const GEN_TAGS = Array.from(new Set(GEN_POOL.map(function (q) { return q.tag; }))).sort();

module.exports = {
  META, TYPE_LABEL, CHAPTERS, CONCEPTS, CLAIMS, CONFUSES, TIMELINE, COMPARE, FLOW,
  TEMPLATES, ARCHIVES, UNVERIFIED, ACTIVE_TYPES, isActiveType, QUESTIONS, RAW_QUESTIONS, REF_QUESTIONS, GEN_QUESTIONS,
  NAV, CH_MAP, ACTIVE_GEN_TYPES, GEN_ORDER, GEN_TYPE, GEN_REQ, GEN_POOL, TOPIC_LABEL, GEN_TAGS
};
