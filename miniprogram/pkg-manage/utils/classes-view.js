/**
 * 班级管理只读派生真源（2026-12-29 · idea-20261229 方案1）
 * ============================================================
 * 全部为纯函数：零 wx / require / api / storage 依赖，不改入参、不改 _allClasses 真源。
 * 只在筛选 / 加载时派生展示副本，左滑手势中途零 setData（M1/M5）。
 */
'use strict';

/** 'YYYY-MM-DD' → UTC 零点毫秒；非法返回 NaN（用 UTC 避免本地时区夏令时偏移） */
function dayUtc(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s == null ? '' : s).trim());
  if (!m) return NaN;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return NaN;
  const t = Date.UTC(y, mo - 1, d);
  const chk = new Date(t);
  if (chk.getUTCFullYear() !== y || chk.getUTCMonth() + 1 !== mo || chk.getUTCDate() !== d) return NaN;
  return t;
}

/** 基于已下发 termStart / totalWeeks 派生只读学期进度徽章（未开学 / 第 X/Y 周 / 已结课） */
function deriveClassMeta(cls, todayStr) {
  const start = dayUtc(cls && cls.termStart);
  const today = dayUtc(todayStr);
  const weeks = Math.floor(Number(cls && cls.totalWeeks) || 0);
  if (!Number.isFinite(start) || !Number.isFinite(today) || weeks <= 0) {
    return { termLabel: '', termState: 'none' };
  }
  const diff = Math.floor((today - start) / 86400000);
  if (diff < 0) return { termLabel: '未开学', termState: 'before' };
  const week = Math.floor(diff / 7) + 1;
  if (week > weeks) return { termLabel: '已结课', termState: 'after' };
  return { termLabel: '第 ' + week + '/' + weeks + ' 周', termState: 'in' };
}

/** 叠加「教职工筛选」与「班名 / 口令快搜」，返回全新数组不改入参 */
function filterClasses(all, staffFilterId, staffList, kw) {
  let list = Array.isArray(all) ? all.slice() : [];
  const fid = Number(staffFilterId) || 0;
  if (fid) {
    const staff = (Array.isArray(staffList) ? staffList : [])
      .find(s => Number(s && s.id) === fid);
    const ids = ((staff && staff.classIds) || []).map(Number);
    list = list.filter(c => ids.indexOf(Number(c && c.id)) >= 0);
  }
  const k = String(kw == null ? '' : kw).trim().toLowerCase();
  if (k) {
    list = list.filter(c => [c && c.name, c && c.joinToken, c && c.inviteCode]
      .some(v => String(v == null ? '' : v).toLowerCase().indexOf(k) >= 0));
  }
  return list;
}

/** 空态文案：区分「无搜索结果」「未绑班」「暂无班级」 */
function emptyTextOf(staffFilterId, kw) {
  if (String(kw == null ? '' : kw).trim()) return '没有匹配的班级，试试换个班名或口令';
  if (Number(staffFilterId) || 0) return '该教职工还未绑定班级，点「教职工管理」给 TA 绑班';
  return '暂无班级';
}

/** 一键复制入班操作指引（仅公开入班凭证，不含任何学生隐私） */
function buildJoinGuide(cls) {
  if (!cls) return '';
  const lines = ['【' + (cls.name || '班级') + ' 入班指引】'];
  if (cls.termStart) lines.push('开学日期：' + cls.termStart + (cls.totalWeeks ? (' · 共 ' + cls.totalWeeks + ' 周') : ''));
  if (cls.joinToken) lines.push('班级口令：' + cls.joinToken);
  if (cls.inviteCode) lines.push('数字邀请码：' + cls.inviteCode);
  lines.push('加入方式：打开小程序进入「绑定班级」，扫码入班码或输入上面的口令 / 邀请码即可加入');
  return lines.join('\n');
}

/** 一键复制教职工邀请话术（仅姓名 + 一次性绑定码 + 时长） */
function buildStaffCodeGuide(name, code, hours) {
  const c = String(code == null ? '' : code).trim();
  if (!c) return '';
  const h = Number(hours) || 48;
  return ['【' + (String(name == null ? '' : name).trim() || '老师') + ' 教职工绑定指引】',
    '一次性绑定码：' + c,
    h + ' 小时内有效，且只能用一次',
    '绑定步骤：打开小程序 → 绑定页 → 选「我是老师 / 辅导员」输入此码，即可进入所绑班级'
  ].join('\n');
}

module.exports = {
  deriveClassMeta,
  filterClasses,
  emptyTextOf,
  buildJoinGuide,
  buildStaffCodeGuide
};
