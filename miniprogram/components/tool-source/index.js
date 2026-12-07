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
const api = require('../../utils/api');
const rt = require('../../utils/random-tools');
const util = require('../../utils/util');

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
    excluded: {},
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
    'classId': function () { this._loadMembers(); }
  },
  lifetimes: {
    attached() {
      this.setData({ customText: rt.readCustom(), mode: this.properties.mode || 'class' });
      this._loadMembers();
      this._emit();
    }
  },
  methods: {
    /** 供父页在开抽/排序前同步取最新候选，避免事件与点击同帧时拿到旧数组 */
    getItems() {
      return this.data.items || [];
    },

    _loadMembers() {
      const app = getApp();
      const p = (app && app.globalData && app.globalData.profile) || {};
      const canManage = !!(app && app.isSuper && app.isSuper()) || !!(p && p.groupTag === 'X');
      const payload = { public: canManage ? 'manage' : 'read' };
      if (Number(this.properties.classId) || 0) payload.classId = Number(this.properties.classId);
      api.memberList(payload, { toast: false })
        .then((list) => {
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
        // excluded 键名真源 = WXML 的 data-id（裸成员 id）；memberItems 现在同时认裸 id 与 'm:' 前缀，
        // 此处不再另做键名转换，避免两端各写一份导致排除静默失效（M1/M3）。
        items = rt.memberItems(d.members, d.group, d.excluded);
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
      this.setData({ items, label, rangeError, selectedCount: items.length, displayMembers });
      this.triggerEvent('change', { items, label, mode: d.mode, count: items.length });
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
      const excluded = Object.assign({}, this.data.excluded);
      if (excluded[id]) delete excluded[id];
      else excluded[id] = true;
      this.setData({ excluded }, () => this._emit());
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

    onTemplateTap(e) {
      const i = Number((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.i) || 0);
      const tpl = TEMPLATES[i];
      if (!tpl) return;
      this.setData({ customText: tpl.text }, () => { rt.saveCustom(tpl.text); this._emit(); });
    }
  }
});
