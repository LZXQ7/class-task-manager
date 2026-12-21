#!/usr/bin/env node
/**
 * 门禁：人名拼音首字母单一真源（2026-12-21 · v1.0.9.67 重制 + 锚点偏移整改）
 * ============================================================
 * 守六件事（断言只增不减）：
 *   ① 离线纯函数 initialsOf 真跑：SPEC 42 字真值表 + 多音字组合钉死 + 非汉字零命中；
 *   ② 常用字覆盖率：GB2312 一级 3,755 字全覆盖（用 gbk 解码器现算真值，非记忆清单）；
 *   ③ 错音污染反向锁：28 个曾被归入古音/错音的常见字严格单首字母（丁/董→d…）；
 *   ④ 标准锚点全量逐字校验：按 GB2312 拼音序 23 锚点（啊芭擦搭蛾发噶哈击喀垃妈拿哦啪期然撒塌挖昔压匝）
 *      现算每字标准首字母，必须落在 initialsOf 中（仅豁免 card#1051 钉死的「单」=cs）；
 *   ⑤ 锚点偏移定点断言 + 人名回放：芭捌扒叭吧笆=b / 撒=s / 昔熙析=x，陈熙 cx 命中 cw 不命中、撒贝宁 sbn 命中 rbn 不命中；
 *   ⑥ 60 个常见中文人名 96 唯一字 100% 命中；末尾变异自证（改坏必翻红，M2 假绿防线）。
 * 用法：node scripts/check-pinyin-initials.js
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const FILE = 'miniprogram/utils/pinyin-initials.js';
const SRC = fs.readFileSync(path.join(ROOT, FILE), 'utf8');
const MS_SRC = fs.readFileSync(path.join(ROOT, 'miniprogram/utils/member-search.js'), 'utf8');

let bad = 0;
const ok = (m) => console.log('PASS  ' + m);
const fail = (m) => { bad++; console.log('FAIL  ' + m); };

function load(src) {
  const box = { module: { exports: {} }, exports: {}, console, Object, String, Array, Number };
  vm.runInNewContext(src, box, { filename: 'pinyin-initials.js' });
  return box.module.exports;
}
/** 用「变异后」的字表真源加载 matchName，保证回放跟随变异 */
function loadMS(pinyinMod) {
  const box = {
    module: { exports: {} }, exports: {}, console, Object, String, Array, Number,
    require: (id) => (String(id).indexOf('pinyin-initials') >= 0 ? pinyinMod : {})
  };
  vm.runInNewContext(MS_SRC, box, { filename: 'member-search.js' });
  return box.module.exports;
}

/** 期望串按字母序排列，与 initialsOf 返回顺序无关 */
const SPEC = {
  '宋': 's', '艾': 'ay', '霖': 'l', '孟': 'm', '银': 'y',
  '曦': 'x', '梓': 'z', '涵': 'h', '睿': 'r', '玥': 'y', '宸': 'c',
  '萱': 'x', '妍': 'y', '昊': 'h', '翊': 'y', '淼': 'm',
  '单': 'cs', '查': 'cz', '解': 'jx', '曾': 'cz', '仇': 'cq', '区': 'oq',
  '朴': 'bp', '乐': 'ly', '重': 'cz', '沈': 'cs', '茜': 'qx', '长': 'cz',
  '朝': 'cz', '行': 'hx', '盛': 'cs', '奇': 'jq', '蔚': 'wy', '参': 'cs',
  '藏': 'cz', '传': 'cz', '秘': 'bm', '省': 'sx', '宿': 'sx', '叶': 'sy',
  '翟': 'dz', '种': 'cz'
};

/** 28 个曾被塞入古音/错音的常见字：必须是标准读音的严格单首字母 */
const CLEAN = {
  '丁': 'd', '董': 'd', '童': 't', '宁': 'n', '彭': 'p', '潘': 'p', '平': 'p', '封': 'f',
  '汪': 'w', '越': 'y', '王': 'w', '广': 'g', '仰': 'y', '夏': 'x', '齐': 'q', '祖': 'z',
  '于': 'y', '余': 'y', '洋': 'y', '浩': 'h', '红': 'h', '邢': 'x', '俊': 'j', '陶': 't',
  '司': 's', '祝': 'z', '喜': 'x', '幸': 'x'
};

/** 暗卷 60 个常见中文人名（96 个唯一字） */
const NAMES = '李亮陈飞刘颖赵天黄欢杨光周帅吴德林青徐欣孙楠郭蓉马萌高健梁洁郑君谢紫韩晴付凡肖凯曹佩彭聪曾爽胡威邓雯范菲冯帆唐彤董迪于艺程逸袁永田甜任柔姜娇潘盼苏莎魏薇叶依杜栋丁达沈书钟正汪望卢璐蔡彩贾剑薛璇';

/** GB2312 一级字库 3,755 字（按拼音排序，用 gbk 解码器现算真值，非记忆清单） */
function gb2312L1() {
  const dec = new TextDecoder('gbk');
  const out = [];
  for (let b1 = 0xb0; b1 <= 0xd7; b1++) {
    for (let b2 = 0xa1; b2 <= 0xfe; b2++) {
      const s = dec.decode(Uint8Array.from([b1, b2]));
      if (s.length === 1 && s.charCodeAt(0) >= 0x4e00 && s.charCodeAt(0) <= 0x9fa5) out.push(s);
    }
  }
  return out;
}
const L1 = gb2312L1();
if (L1.length !== 3755) { fail('env: GB2312 L1 真值字数 ' + L1.length + '≠3755，覆盖率断言失去基准'); }

/** 标准 23 锚点（GB2312 一级拼音序的物理边界字，索引严格递增） */
const ANCHORS = [
  ['啊', 'a'], ['芭', 'b'], ['擦', 'c'], ['搭', 'd'], ['蛾', 'e'], ['发', 'f'], ['噶', 'g'],
  ['哈', 'h'], ['击', 'j'], ['喀', 'k'], ['垃', 'l'], ['妈', 'm'], ['拿', 'n'], ['哦', 'o'],
  ['啪', 'p'], ['期', 'q'], ['然', 'r'], ['撒', 's'], ['塌', 't'], ['挖', 'w'], ['昔', 'x'],
  ['压', 'y'], ['匝', 'z']
];
/** 本轮整改的 10 个锚点错归字：必须严格单首字母（杜绝回退到邻组） */
const FIXED = { '芭': 'b', '捌': 'b', '扒': 'b', '叭': 'b', '吧': 'b', '笆': 'b', '撒': 's', '昔': 'x', '熙': 'x', '析': 'x' };
/** 人名回放：陈熙→cx 命中/cw 不命中；撒贝宁→sbn 命中/rbn 不命中 */
const REPLAYS = [['陈熙', 'cx', true], ['陈熙', 'cw', false], ['撒贝宁', 'sbn', true], ['撒贝宁', 'rbn', false]];

function judge(src) {
  const p = [];
  const P = load(src);
  const got = (ch) => (P.initialsOf(ch) || []).slice().sort().join('');
  Object.keys(SPEC).forEach((ch) => {
    if (got(ch) !== SPEC[ch]) p.push('spec:' + ch + ':' + got(ch) + '≠' + SPEC[ch]);
  });
  Object.keys(CLEAN).forEach((ch) => {
    const g = got(ch);
    if (g !== CLEAN[ch]) p.push('clean:' + ch + ':' + g + '≠' + CLEAN[ch]);
  });
  [...new Set(NAMES.split(''))].forEach((ch) => {
    if (got(ch) === '') p.push('name:' + ch);
  });
  if (L1.length === 3755) {
    const miss = L1.filter((ch) => P.initialsOf(ch) === null);
    if (miss.length) {
      p.push('coverCount:' + miss.length);
      miss.slice(0, 6).forEach((ch) => p.push('cover:' + ch));
    }
  }
  // ④ 标准锚点全量逐字校验：字在 GB2312 拼音序中落哪组，其标准首字母必在 initialsOf 中
  if (L1.length === 3755) {
    const ix = ANCHORS.map((a) => L1.indexOf(a[0]));
    if (ix.some((v) => v < 0)) p.push('anchorMissing');
    else if (ix.some((v, i) => i > 0 && v <= ix[i - 1])) p.push('anchorOrder');
    else {
      L1.forEach((ch, i) => {
        if (ch === '单') return; // card#1051 钉死 c/s，GB2312 按 dān 排序归 d，故唯一豁免
        let k = -1;
        for (let j = 0; j < ANCHORS.length; j++) if (ix[j] <= i) k = j;
        const want = ANCHORS[k][1];
        if ((P.initialsOf(ch) || []).indexOf(want) < 0) p.push('anchor:' + ch + ':' + want);
      });
    }
  }
  // ⑤ 锚点错归 10 字严格单首字母 + 人名回放（走真实 matchName）
  Object.keys(FIXED).forEach((ch) => {
    const g = got(ch);
    if (g !== FIXED[ch]) p.push('fixed:' + ch + ':' + g + '≠' + FIXED[ch]);
  });
  const MS = loadMS(P);
  REPLAYS.forEach(([name, kw, want]) => {
    if (MS.matchName(name, kw) !== want) p.push('replay:' + name + ':' + kw);
  });
  // 非汉字/空输入不产生首字母（拼音匹配只在汉字上展开，防止英文/数字被误当拼音）
  if (P.initialsOf('x') !== null) p.push('nonHan:latin');
  if (P.initialsOf('') !== null) p.push('nonHan:empty');
  if (P.initialsOf('7') !== null) p.push('nonHan:digit');
  // 表结构：23 个字母分组、无重复键（M2 门禁自身假绿防线）
  const groups = (src.match(/^  [a-z]: '/gm) || []).length;
  if (groups < 23) p.push('groups:' + groups);
  return p;
}

console.log('===== check-pinyin-initials：人名拼音首字母单一真源（v1.0.9.67 重制+锚点整改） =====');
const problems = judge(SRC);
problems.forEach(fail);
if (!problems.length) {
  ok('全部判据通过（SPEC 42 + CLEAN 28 + 60 名 96 字 + GB2312 L1 3755 全覆盖 + 23 锚点逐字 + 10 字定点 + 4 组人名回放 + 非汉字零命中 + 23 组）');
}

console.log('\n── 变异自证');
let pass = 0, miss = 0;
function mutate(name, from, to, expectPrefix) {
  const cnt = SRC.split(from).length - 1;
  if (cnt !== 1) { miss++; console.log('  ✗ 锚点非唯一(' + cnt + ') → ' + name); return; }
  const m = SRC.replace(from, to);
  const p = judge(m);
  if (p.some((x) => x.indexOf(expectPrefix) === 0)) { pass++; console.log('  ✓ 抓到 → ' + name); }
  else { miss++; console.log('  ✗ 漏放 → ' + name + '（期望 ' + expectPrefix + '，实得 ' + p.join(',') + '）'); }
}
/** 跨组搬字变异（两处唯一锚点同时改，净增 0B） */
function mutateMove(name, pairs, expectPrefix) {
  let m = SRC;
  for (const [from, to] of pairs) {
    const cnt = m.split(from).length - 1;
    if (cnt !== 1) { miss++; console.log('  ✗ 锚点非唯一(' + cnt + ') → ' + name); return; }
    m = m.replace(from, to);
  }
  const p = judge(m);
  if (p.some((x) => x.indexOf(expectPrefix) === 0)) { pass++; console.log('  ✓ 抓到 → ' + name); }
  else { miss++; console.log('  ✗ 漏放 → ' + name + '（期望 ' + expectPrefix + '，实得 ' + p.join(',') + '）'); }
}
function groupLine(letter) {
  const m = SRC.match(new RegExp("^  " + letter + ": '[^']*',$", 'm'));
  return m ? m[0] : null;
}
// ① 解码器整表失效 → 覆盖率/SPEC 必翻红
mutate('解码器整表失效（initialsOf 恒 null）',
  'return INITIALS[ch] || null;', 'return null;', 'cover:');
// ② 常用字 李 从表移除 → 覆盖率必翻红
(function () {
  const line = groupLine('l');
  if (!line || line.indexOf('李') < 0) { miss++; console.log('  ✗ 锚点缺失 → 常用字 李 移除'); return; }
  mutate('常用字 李 从 l 组移除', line, line.replace('李', ''), 'cover:李');
})();
// ③ a 组 艾 丢 a → SPEC 真值表必翻红
(function () {
  const line = groupLine('a');
  if (!line || line.indexOf('艾') < 0) { miss++; console.log('  ✗ 锚点缺失 → a 组 艾 丢 a'); return; }
  mutate('a 组 艾 丢 a（多音字残缺）', line, line.replace('艾', ''), 'spec:艾');
})();
// ④ 给 丁 注入错音 z → 错音反向锁必翻红
(function () {
  const line = groupLine('z');
  if (!line) { miss++; console.log('  ✗ 锚点缺失 → 丁 注入错音'); return; }
  mutate('给 丁 注入错音 z', line, line.replace("',", "丁',"), 'clean:丁');
})();
// ⑤ 把「熙」移回 w 组（复现原锚点错设西）→ 23 锚点逐字 + 定点必翻红
mutateMove('把「熙」移回 w 组（锚点回退西）',
  [['昔熙析昕', '昔析昕'], ['勿务悟误', '勿务悟误熙']], 'anchor:熙');
// ⑥ 把「撒」移回 r 组（复现原锚点错设洒）→ 23 锚点逐字 + 定点必翻红
mutateMove('把「撒」移回 r 组（锚点回退洒）',
  [['撒参单洒', '参单洒'], ['润若弱', '润若弱撒']], 'anchor:撒');

console.log('\n通过=' + pass + ' 漏放=' + miss + ' 主判据失败=' + problems.length);
process.exit(problems.length || miss ? 1 : 0);
