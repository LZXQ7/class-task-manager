/** 动效内核：11 项动效时长/曲线/开关唯一真源（v1.0.9.0）。 */

const theme = require('./theme');

/* 1. 时长令牌（ms，90~420；hold 是长按确认非动画）：instant 按下反馈 / fast 小元素 / base 面板卡片 /
 * slow 大块位移 / morph 胶囊→面板 / shared 共享转场 / hold 长按 / stagger 交错间隔 / staggerMax 交错上限。 */
const DUR = {
  instant: 90, fast: 160, base: 240, slow: 320, morph: 380,
  shared: 420, hold: 700, stagger: 36, staggerMax: 8
};

/* 2. 曲线（单段进出用；弹性不在这里）：fluid=高阻尼流体，起步极快、尾部约1.5% 轻超调。 */
const EASE = {
  out: 'cubic-bezier(.22,.61,.36,1)', inOut: 'cubic-bezier(.65,0,.35,1)',
  fluid: 'cubic-bezier(.2,1.12,.32,1)', overshoot: 'cubic-bezier(.34,1.4,.64,1)',
  shut: 'cubic-bezier(.4,0,.6,1)', linear: 'linear'
};

/* 3. 弹簧求解：ω0=2π/响应时间，ζ=阻尼比；时长取衰减到 1% 时刻（ζ≥1 用 6.6/ω0，ζ<1 用 4.6/ζω0）。 */
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** spring(response秒, zeta阻尼比) → {ms,ease,overshoot}；response 0.2~0.5 跟手，zeta=1 不过冲。 */
function spring(response, zeta) {
  const r = clamp(response || 0.34, 0.16, 0.9);
  const z = clamp(zeta || 1, 0.2, 1.4);
  const w0 = 2 * Math.PI / r;
  const settleSec = z >= 0.98 ? 6.6 / w0 : 4.6 / (z * w0);
  const ms = Math.round(clamp(settleSec * 1000, 130, 420));
  // 过冲：ζ>=1 为 0；ζ<1 按 exp(-πζ/√(1-ζ²)) 估
  const overshoot = z >= 1 ? 0 : Math.round(Math.exp(-Math.PI * z / Math.sqrt(1 - z * z)) * 1000) / 10;
  return { ms, ease: z >= 0.98 ? EASE.out : EASE.overshoot, overshoot };
}

/** 常用档位（勿 self-new）：detent 面板吸附不晃 / press 释放约7%超调 / settle 卡片落位。 */
const SPRING = {
  detent: spring(0.34, 1),
  press: spring(0.24, 0.62),
  settle: spring(0.3, 0.85)
};

/* 4. 设备分级：依据 wx.getDeviceInfo().benchmarkLevel（1~50，-1 未知；iOS 未知按中端/高端，勿判低端）。 */
let _profile = null;

function profile() {
  if (_profile) return _profile;
  let bench = -1;
  let platform = 'unknown';
  try {
    const info = (wx.getDeviceInfo && wx.getDeviceInfo()) || {};
    platform = info.platform || 'unknown';
    bench = typeof info.benchmarkLevel === 'number' ? info.benchmarkLevel : -1;
  } catch (e) { console.error('[motion] 读设备信息失败，按中端处理', e); }
  let level = 'mid';
  if (bench >= 0) level = bench >= 20 ? 'high' : (bench >= 10 ? 'mid' : 'low');
  else if (platform === 'ios') level = 'high';
  _profile = {
    level, platform, bench,
    blur: level !== 'low', glow: level !== 'low',
    conicSpin: level === 'high', multi: level === 'high'
  };
  return _profile;
}

/* 5. 功能开关（对应需求 11 条，逐条可关；改这里即可整体退回）。 */
const FLAGS = {
  morph: true,
  shared: true,
  detents: true,
  aura: true,
  stagger: true,
  press: true,
  glass: true,
  flipDetail: true,
  holdConfirm: true,
  radial: true,
  collapse: true
};

/** 远程覆盖：app_config.motion_flags，形如 {morph:false}。 */
let _remote = null;

/** 是否生效：远程覆盖 → FLAGS → 设备能力 → 减弱动效。 */
function on(key) {
  if (_remote && typeof _remote[key] === 'boolean') return _remote[key] && allowed(key);
  if (!FLAGS[key]) return false;
  return allowed(key);
}

/** 设备/无障碍过滤（不改手动开关）：模糊类低端机关、交错遇减弱动效关。 */
function allowed(key) {
  const p = profile();
  if ((key === 'glass' || key === 'aura') && !p.blur) return false;
  if (key === 'stagger' && theme.prefersReducedMotion()) return false;
  return true;
}

/** 注入远程开关（app.js 调一次）：只接受布尔值，非法键忽略。 */
function setRemote(obj) {
  if (!obj || typeof obj !== 'object') return;
  const next = {};
  Object.keys(FLAGS).forEach((k) => {
    if (typeof obj[k] === 'boolean') next[k] = obj[k];
  });
  _remote = next;
}

/** transition 声明：prop + ms + ease。 */
function trans(prop, ms, ease) {
  return prop + ' ' + (ms || DUR.base) + 'ms ' + (ease || EASE.out);
}

/** reduced-motion 下时长压到 1/3（保可感知）。 */
function dur(ms) {
  return theme.prefersReducedMotion() ? Math.max(60, Math.round(ms / 3)) : ms;
}

/** #5 交错延迟：第 n 项延迟，超过 staggerMax 不再递增。 */
function staggerDelay(n) {
  const i = Math.min(Math.max(0, n | 0), DUR.staggerMax);
  return i * DUR.stagger;
}

/** 启用中的动效 class（theme.mount 并入 tClass；关掉的 flag 不出类）。 */
function enabledClassList() {
  return Object.keys(FLAGS).filter((k) => on(k)).map((k) => 'm-' + k);
}
function enabledClasses() {
  return enabledClassList().join(' ');
}

/** 组件自挂 flag 类名：组件 wxss 作用域看不到页面根节点类，须自挂到自身根节点。 */
function flagClass(key) {
  return on(key) ? 'm-' + key : '';
}

module.exports = {
  DUR,
  EASE,
  SPRING,
  FLAGS,
  spring,
  profile,
  on,
  setRemote,
  trans,
  dur,
  staggerDelay,
  enabledClassList,
  enabledClasses,
  flagClass,
  clamp
};
