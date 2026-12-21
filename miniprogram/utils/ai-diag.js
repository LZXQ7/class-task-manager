/* 自检诊断：确定性脱敏 + 纯 JS Base64URL（无 btoa/Buffer）；载荷只进诊断码不进 UI。 */
'use strict';
var B = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
function enc(a) {
  var o = '', i, n = a.length, x, y, z;
  for (i = 0; i < n; i += 3) {
    x = a[i]; y = i + 1 < n ? a[i + 1] : 0; z = i + 2 < n ? a[i + 2] : 0;
    o += B[x >> 2] + B[((x & 3) << 4) | (y >> 4)] + (i + 1 < n ? B[((y & 15) << 2) | (z >> 6)] : '') + (i + 2 < n ? B[z & 63] : '');
  }
  return o;
}
function encode(p) {
  var e = unescape(encodeURIComponent(JSON.stringify(p))), a = [], i;
  for (i = 0; i < e.length; i++) a.push(e.charCodeAt(i) & 255);
  return 'DIAG1:' + enc(a);
}
function failed(d, e) {
  if (e) return true;
  if (!d || typeof d !== 'object') return true;
  if (d.error || d.rawError) return true;
  if (d.egress && d.egress !== 'ok') return true;
  if (d.hasKey === false) return true;
  if (d.hasSeqOf === false) return true;
  return false;
}
function reason(d, e) {
  var badInput = !d || typeof d !== 'object';
  var s = String((d && (d.error || d.rawError)) || e || '').toLowerCase();
  if (d && d.hasKey === false) return '服务尚未配置';
  if (d && d.hasSeqOf === false) return '服务部署不完整，请联系管理员';
  if (!s) return (badInput || (d && d.egress && d.egress !== 'ok')) ? '网络或服务异常，请稍后重试' : '自检成功';
  if (/未配置|没配置|no.?key|missing/.test(s)) return '服务尚未配置';
  if (/超时|timeout|timed?\s*out|15\s*秒|20\s*秒/.test(s)) return '连接超时，请稍后重试';
  if (/鉴权|401|403|forbidden|invalid.?key|密钥/.test(s)) return '服务鉴权失败';
  if (/繁忙|429|503|502|504|limit|busy|过载/.test(s)) return '服务繁忙，请稍后重试';
  return '网络或服务异常，请稍后重试';
}
function brief(d, e) {
  if (!failed(d, e)) return '自检成功';
  var r = reason(d, e);
  return r === '自检成功' ? '网络或服务异常，请稍后重试' : '自检失败：' + r;
}
function maskSecret(s) {
  return String(s || '')
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, 'sk-***')
    .replace(/Bearer\s+\S+/gi, 'Bearer ***');
}
function payload(d, e, page, route) {
  var g = function (k) { return d && d[k] ? d[k] : ''; };
  return { v: 1, ts: Date.now(), page: page || '', route: route || '', model: g('model'), modelSource: g('modelSource'), egress: g('egress'), httpStatus: g('httpStatus') || 0, hasKey: d && d.hasKey ? 1 : 0, hasSeqOf: d && d.hasSeqOf ? 1 : 0, probeMs: g('probeMs') || 0, errCode: g('errCode') || 0, rawError: maskSecret(g('error') || e).slice(0, 240), envFlags: d && d.env ? Object.keys(d.env).filter(function (k) { return d.env[k]; }).join(',') : '' };
}
module.exports = { encode: encode, reason: reason, failed: failed, brief: brief, payload: payload };
