/**
 * 「复制值日详情」文案唯一真源（2026-12-04 入口迁移）
 *
 * 原实现写在 components/duty-sheet 里；入口移到值日页课次成员弹层后，
 * 两处若各拼一份四行文本即为 M1 同源多点漏改（权限/文案日后必然漂移）。
 * 本模块只做纯拼装 + 剪贴板调用，两个调用点共用同一份实现。
 *
 * 四行格式保持不变：
 *   上课时间：M.D X-X节（保洁显示 18点前）
 *   任课教师：xxx
 *   上课班级：xxx
 *   打扫卫生：姓名1 姓名2 ...
 *
 * 2026-12-05：上课节次由「第X节」改为教务大节口径「X-X节」
 *   （第一大节 1-2、第二大节 3-4、第三大节 5-6、第四大节 7-8、第五大节 9-10）。
 */
const util = require('./util');

/** '2026-12-02' → '12.2'（与原实现一致：去掉前导零） */
function mdOf(classDate) {
  const p = String(classDate || '').split('-');
  return p.length >= 3 ? (Number(p[1]) + '.' + Number(p[2])) : String(classDate || '');
}

/**
 * 上课节次 → 教务「大节」双节口径（2026-12-05 飞书需求）。
 * 常规课第 p 大节 = (2p-1)-(2p)节；保洁课固定「18点前」。
 * ⚠️ 优先按 kind/period 转换：后端/本机缓存可能自带 duty.whenText='第1节'，
 *    直接取它会绕过转换（M1 同源漂移）；只有 kind/period 都缺时才从
 *    形如「第N节」的 whenText 兜底转成双节。
 */
function periodText(kind, period, fallback) {
  if (kind === 'CLEAN') return util.CLEAN_WHEN || '18点前';
  const p = Number(period);
  if (p > 0 && Number.isInteger(p)) return (2 * p - 1) + '-' + (2 * p) + '节';
  const m = /^第(\d+)节$/.exec(String(fallback || ''));
  if (m) {
    const q = Number(m[1]);
    if (q > 0) return (2 * q - 1) + '-' + (2 * q) + '节';
  }
  return String(fallback || '');
}

/**
 * info = { duty, peers, className }
 *   duty      : 值日详情对象（classDate / whenText / teacher / name）
 *   peers     : 同课次成员数组（含 name），值日页传弹层可见的 groupMembers
 *   className : 班级全称，由 duty.detail 下发
 */
function buildDutyCopyText(info) {
  if (!info) return '';
  const duty = info.duty || {};
  const names = [];
  const seen = {};
  const push = (n) => { if (n && !seen[n]) { seen[n] = true; names.push(n); } };
  push(duty.name);
  (info.peers || []).forEach(x => push(x && x.name));
  // 统一走 periodText：优先按 kind/period 转「X-X节」，CLEAN 得「18点前」；
  // 即便 duty.whenText 自带「第N节」也不让它绕过转换；两者都缺时留空，不拼「第undefined节」。
  const whenText = periodText(duty.kind, duty.period, duty.whenText);
  return [
    '上课时间：' + mdOf(duty.classDate) + ' ' + whenText,
    '任课教师：' + (duty.teacher || '未填'),
    '上课班级：' + (info.className || '本班'),
    '打扫卫生：' + names.join(' ')
  ].join('\n');
}

/** 写入剪贴板并给出统一成功提示；失败不静默（toast 由 util.toast 统一） */
function copyDetail(info) {
  wx.setClipboardData({
    data: buildDutyCopyText(info),
    success: () => util.toast('已复制值日详情'),
    fail: (e) => {
      // M3：剪贴板被拒/失败必须让用户看见，不能静默（与页面 onGroupCopy 的 catch 同口径）
      console.error('[duty-copy] 复制值日详情失败', e && (e.errMsg || e.stack) ? (e.errMsg || e.stack) : e);
      util.toast('复制失败，请重试');
    }
  });
}

module.exports = { mdOf, periodText, buildDutyCopyText, copyDetail };
