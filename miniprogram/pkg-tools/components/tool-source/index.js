/**
 * 小工具共享数据源组件（随机抽奖 / 随机排序）
 * ------------------------------------------------------------
 * 三合一数据源（班级名单 / 数字范围 / 自定义）的唯一实现。两个工具页只监听
 * change 拿 [{id,name}]，不再各写一份名单解析（M1 同源多点）。
 *
 * ⚠️ 名单口径必须与成员页/考勤页同源：班委只有 public:'read' 权限，
 *    写死 manage 会被后端 requireAdmin 拒掉导致名单恒空（静默失败）；
 *    超管/辅导员走 manage 才能带 classId 跨班（教职工切班场景）。
 */
const api = require('../../../utils/api');
const rt = require('../../utils/random-tools');
const util = require('../../../utils/util');

const MODES = [
  { key: 'class', text: '班级名单' },
  { key: 'number', text: '数字范围' },
  { key: 'custom', text: '自定义' }
];
const GROUPS = [
  { key: 'ALL', text: '全体' },
  { key: 'A', text: 'A 组' },
  { key: 'B', text: 'B 组' }
];
const TEMPLATES = [
  { key: 'eat', label: '今天吃什么', text: '今天吃什么\n米饭\n面条\n炒菜\n外卖' },
  { key: 'duty', label: '谁来值日', text: '谁来值日\n擦黑板\n扫地\n倒垃圾\n关灯' },
  { key: 'speak', label: '课前演讲', text: '课前演讲\n第1位\n第2位\n第3位\n第4位' }
];

/** 学号尾号展示：末两位优先取 studentNo，无则 seq 补零；隐私闸拿不到时返回空串（只显示姓名）。
 *  ⚠️ 尾号是独立字段，严禁拼进 name —— 否则会污染抽奖结果/复制文本（M5 状态语义漂移）。 */
function tailOf(x) {
  const digits = String((x && x.studentNo) || '').replace(/\D/g, '');
  if (digits) return digits.slice(-2);
  const seq = Number((x && x.seq) != null ? x.seq : NaN);
  if (!Number.isFinite(seq) || seq <= 0) return '';
  return rt.pad2(seq).slice(-2);
}

Component({
  options: { addGlobalClass: true },
  properties: {
    classId: { type: Number, value: 0 },
    mode: { type: String, value: 'class' }
  },
  data: {
    modes: MODES,
    groupItems: GROUPS,
    templates: TEMPLATES,
    mode: 'class',
    group: 'ALL',
    members: [],
    displayMembers: [],
    /** 排除态拆成两套真源：手动临时排除（点 chip）与「今日请假」自动排除。
     *  关开关只撤回自动那套，绝不误清手动排除（M5 状态语义不漂移）。excluded 是二者合并后的展示真源。 */
    manualExcluded: {},
    autoExcluded: {},
    excluded: {},
    excludedCount: 0,
    /** 请假自动排除：与首页/请假看板同源门控（班委 canLeave 或辅导员/超管），普通成员不渲染、不发请求 */
    canLeaveView: false,
    leaveExcludeOn: false,
    leaveTodayCount: 0,
    rangeStart: '1',
    rangeEnd: '45',
    rangeError: '',
    customText: '',
    items: [],
    label: '',
    selectedCount: 0,
    loading: true,
    loadFailed: false
  },
  observers: {
    'classId': function () {
      // 切班：作废在途请假/名单请求 + 同步复位手动/自动排除、开关与计数，杜绝跨班串号（M5）
      this._memberGen = (this._memberGen || 0) + 1;
      this._leaveGen = (this._leaveGen || 0) + 1;
      this._leaveMemberIds = {};
      this.setData({
        manualExcluded: {}, autoExcluded: {}, excluded: {}, excludedCount: 0,
        leaveExcludeOn: false, leaveTodayCount: 0
      }, () => { this._loadMembers(); this._maybeLoadLeave(); });
    }
  },
  lifetimes: {
    attached() {
      this.setData({
        customText: rt.readCustom(), mode: this.properties.mode || 'class',
        canLeaveView: this._canLeaveView()
      });
      this._loadMembers();
      this._maybeLoadLeave();
      this._emit();
    }
  },
  methods: {
    /** 供父页在开抽/排序前同步取最新候选，避免事件与点击同帧时拿到旧数组 */
    getItems() {
      return this.data.items || [];
    },

    /** 请假看板查看权：与首页请假卡同源（班委 canLeave 已含超管，另显式兼容辅导员 X 组） */
    _canLeaveView() {
      const app = getApp();
      const p = (app && app.globalData && app.globalData.profile) || {};
      return !!(p && p.groupTag === 'X')
        || !!(app && app.canLeave && app.canLeave())
        || !!(app && app.isSuper && app.isSuper());
    },

    /** 静默拉今日已通过请假名单，只用于「排除今日请假」开关的计数与自动排除；
     *  普通成员不发请求、失败或 0 人一律静默隐藏入口，严守隐私红线（M3 静默失败）。 */
    _maybeLoadLeave() {
      if (!this._canLeaveView()) {
        this.setData({ canLeaveView: false, leaveTodayCount: 0, leaveExcludeOn: false, autoExcluded: {} });
        return;
      }
      if (this.data.canLeaveView === false) this.setData({ canLeaveView: true });
      const gen = (this._leaveGen || 0) + 1;
      this._leaveGen = gen;
      const cid = Number(this.properties.classId) || 0;
      const payload = cid ? { classId: cid } : {};
      api.leaveBoard(payload, { toast: false })
        .then((r) => {
          if (gen !== this._leaveGen) return;
          const ids = {};
          (((r && r.list) || [])).forEach((x) => {
            const id = x && x.memberId;
            if (id !== undefined && id !== null && id !== '') ids[String(id)] = true;
          });
          this._leaveMemberIds = ids;
          const count = Object.keys(ids).length;
          if (!count) {
            this.setData({ leaveTodayCount: 0, leaveExcludeOn: false, autoExcluded: {} }, () => this._emit());
            return;
          }
          this.setData({ leaveTodayCount: count }, () => {
            // 开关已开时（如重进页面）按最新请假名单重算自动排除
            if (this.data.leaveExcludeOn) {
              this.setData({ autoExcluded: this._autoMap() }, () => this._emit());
            }
          });
        })
        .catch((e) => {
          if (gen !== this._leaveGen) return;
          console.error('[tool-source] 请假看板加载失败（静默隐藏开关）', e && e.message ? e.message : e);
          this.setData({ leaveTodayCount: 0, leaveExcludeOn: false, autoExcluded: {} }, () => this._emit());
        });
    },

    /** 由今日请假名单派生自动排除键（裸成员 id，与 WXML data-id / 手动排除同一键空间） */
    _autoMap() {
      const out = {};
      const ids = this._leaveMemberIds || {};
      Object.keys(ids).forEach((id) => { out[id] = true; });
      return out;
    },

    /** 「排除今日请假」开关：开=并入自动排除，关=只撤回自动、不动手动排除 */
    onLeaveExcludeChange(e) {
      const on = !!(e && e.detail && e.detail.value);
      if (!this.data.canLeaveView || !this.data.leaveTodayCount) {
        this.setData({ leaveExcludeOn: false });
        return;
      }
      this.setData({ leaveExcludeOn: on, autoExcluded: on ? this._autoMap() : {} }, () => this._emit());
    },

    /** 全部恢复：撤回所有手动与自动排除并关闭开关，计数归零 */
    onRestoreAll() {
      this.setData({
        manualExcluded: {}, autoExcluded: {}, excluded: {}, excludedCount: 0, leaveExcludeOn: false
      }, () => this._emit());
      wx.showToast({ title: '已恢复全部', icon: 'none' });
    },

    _loadMembers() {
      // 代次守卫：与 _leaveGen 同源，快速切班时在途旧班回包不得覆盖新班名单（M5）
      const gen = (this._memberGen || 0) + 1;
      this._memberGen = gen;
      const app = getApp();
      const p = (app && app.globalData && app.globalData.profile) || {};
      const canManage = !!(app && app.isSuper && app.isSuper()) || !!(p && p.groupTag === 'X');
      const payload = { public: canManage ? 'manage' : 'read' };
      if (Number(this.properties.classId) || 0) payload.classId = Number(this.properties.classId);
      api.memberList(payload, { toast: false })
        .then((list) => {
          if (gen !== this._memberGen) return;
          const rows = (list || [])
            .filter(x => x && x.status !== 'DISABLED' && x.groupTag !== 'X')
            .map(x => ({
              id: x.id,
              name: String(x.name || ''),
              groupTag: String(x.groupTag || ''),
              tail: tailOf(x),
              seq: (x.seq !== undefined && x.seq !== null) ? Number(x.seq) : util.seqOf(x.studentNo)
            }))
            .filter(x => x.id && x.name);
          // 后端 memberList 按 group_tag, student_no 返回（先全 A 组再全 B 组）；
          // 与成员页/考勤页同源，按序号升序重排，「全体」才跨组连续（01、02、03…）。
          const ordered = rt.orderedMembers(rows);
          this.setData({ members: ordered, loading: false, loadFailed: false }, () => this._emit());
        })
        .catch((e) => {
          if (gen !== this._memberGen) return;
          console.error('[tool-source] 名单加载失败', e && e.stack ? e.stack : e);
          this.setData({ members: [], loading: false, loadFailed: true }, () => this._emit());
        });
    },

    _emit() {
      const d = this.data;
      let items = [];
      let label = '';
      let rangeError = '';
      if (d.mode === 'class') {
        // 两套排除合并后才喂候选：手动临时排除 + 今日请假自动排除，互不覆盖（M1/M5）。
        const excluded = Object.assign({}, d.manualExcluded || {}, d.autoExcluded || {});
        // excluded 键名真源 = WXML 的 data-id（裸成员 id）；memberItems 现在同时认裸 id 与 'm:' 前缀，
        // 此处不再另做键名转换，避免两端各写一份导致排除静默失效（M1/M3）。
        items = rt.memberItems(d.members, d.group, excluded);
        const g = GROUPS.filter(x => x.key === d.group)[0];
        label = (g ? g.text : '全体') + '名单';
      } else if (d.mode === 'number') {
        const r = rt.numberItems(d.rangeStart, d.rangeEnd);
        items = r.items;
        rangeError = r.error;
        label = rangeError ? '' : ('号码 ' + Number(d.rangeStart) + '~' + Number(d.rangeEnd));
      } else {
        items = rt.parseCustom(d.customText);
        label = '自定义条目';
      }
      // 展示数组只按当前组过滤；excluded 的人保留可见但置灰（靠 chip 的 off 类），
      // 不能连同排除一起滤掉，否则用户以为名单里的人消失了。
      const group = d.group || 'ALL';
      const displayMembers = (d.members || []).filter(m => group === 'ALL' || String(m.groupTag || '') === group);
      // 「当前组已排除 N 人」按展示层同源派生：同一键空间（裸 id），不另写一套口径（M1）。
      const ex = Object.assign({}, d.manualExcluded || {}, d.autoExcluded || {});
      const excludedCount = displayMembers.filter((m) => {
        const k = String(m.id);
        return !!(ex[k] || ex['m:' + k]);
      }).length;
      this.setData({
        items, label, rangeError, selectedCount: items.length,
        displayMembers, excluded: ex, excludedCount
      });
      // 2026-12-16：补 empty 标志——自定义清空后 mode|label 仍相同，父页据此判源失效（M5）
      this.triggerEvent('change', { items, label, mode: d.mode, count: items.length, empty: !items.length });
    },

    onModeChange(e) {
      const key = (e && e.detail && e.detail.key) || 'class';
      this.setData({ mode: key }, () => this._emit());
    },

    onGroupChange(e) {
      const key = (e && e.detail && e.detail.key) || 'ALL';
      this.setData({ group: key }, () => this._emit());
    },

    onMemberTap(e) {
      const id = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || '';
      if (!id) return;
      // 放回一次到位：同时命中自动与手动排除时，两套集合一并移除再 _emit，
      // 杜绝「只删 auto 就 return、合并 excluded 仍含此人」的首次点击静默无变化（M1/M3）。
      // 只命中其中一套时行为不变；都不命中则加入手动排除。
      const auto = Object.assign({}, this.data.autoExcluded || {});
      const manual = Object.assign({}, this.data.manualExcluded || {});
      if (auto[id] || manual[id]) {
        delete auto[id];
        delete manual[id];
        this.setData({ autoExcluded: auto, manualExcluded: manual }, () => this._emit());
        return;
      }
      manual[id] = true;
      this.setData({ manualExcluded: manual }, () => this._emit());
    },

    onStartInput(e) {
      this.setData({ rangeStart: (e && e.detail && e.detail.value) || '' }, () => this._emit());
    },

    onEndInput(e) {
      this.setData({ rangeEnd: (e && e.detail && e.detail.value) || '' }, () => this._emit());
    },

    onCustomInput(e) {
      const text = (e && e.detail && e.detail.value) || '';
      this.setData({ customText: text }, () => { rt.saveCustom(text); this._emit(); });
    },

    /** 2026-12-16 方案3：自定义区一键清空——同步清内存、本地缓存与候选，父页靠 empty 清旧结果 */
    onCustomClear() {
      this.setData({ customText: '' }, () => { rt.saveCustom(''); this._emit(); });
    },

    onTemplateTap(e) {
      const i = Number((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.i) || 0);
      const tpl = TEMPLATES[i];
      if (!tpl) return;
      this.setData({ customText: tpl.text }, () => { rt.saveCustom(tpl.text); this._emit(); });
    }
  }
});
