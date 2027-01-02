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
// 2026-12-22 方案2：名单快搜复用主包单一真源（中文/拼音首字母/多音字/学号尾号）
const ms = require('../../../utils/member-search');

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

/** 2026-12-22 方案2 rework：名单展示视图的单一派生真源（M1）。
 *  _emit（真源变更 + 上报父页）与 _syncDisplay（纯视图刷新，不打断抽奖滚动）同源调用；
 *  hasSearchKw 用 trim 后判定，空组输纯空格不误入「没有符合条件的成员」空态（M5）。 */
function viewOf(d) {
  const group = d.group || 'ALL';
  const groupMembers = (d.members || []).filter(m => group === 'ALL' || String(m.groupTag || '') === group);
  // 「当前组已排除 N 人」按展示层同源派生：同一键空间（裸 id），不另写一套口径（M1）。
  const ex = Object.assign({}, d.manualExcluded || {}, d.autoExcluded || {});
  const excludedCount = groupMembers.filter((m) => {
    const k = String(m.id);
    return !!(ex[k] || ex['m:' + k]);
  }).length;
  const kw = String(d.searchKw || '').trim().toLowerCase();
  // 仅纯数字关键词快搜尾号/序号，杜绝「不存在1」「z1」抠数字误命中全部无关同学（M3）
  const digits = /^\d+$/.test(kw) ? kw : '';
  let displayMembers = groupMembers;
  if (d.onlyExcluded && excludedCount > 0) {
    displayMembers = displayMembers.filter((m) => {
      const k = String(m.id);
      return !!(ex[k] || ex['m:' + k]);
    });
  }
  if (kw) {
    displayMembers = displayMembers.filter((m) => ms.matchName(m.name, kw)
      || (!!digits && (String(m.tail || '').indexOf(digits) >= 0
        || String(m.seq == null ? '' : m.seq).indexOf(digits) >= 0)));
  }
  // N=0 时自动复位「只看已排除」，避免空态困死（M5）
  return {
    displayMembers, excluded: ex, excludedCount,
    onlyExcluded: !!(d.onlyExcluded && excludedCount > 0),
    hasSearchKw: !!kw
  };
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
    /** 2026-12-22 方案2：名单拼音快搜 + 只看已排除，仅过滤展示数组，绝不改 items/selectedCount/excludedCount 真源（M5） */
    searchKw: '',
    onlyExcluded: false,
    /** 纯视图筛选态（trim 后判空），供 WXML 专属空态判定，纯空格不误入空态（M5） */
    hasSearchKw: false,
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
    /** 2027-01-02 方案3：数字范围常用规模与排除号码（切班/切模式复位防串池，M5） */
    rangeSizes: [
      { label: '1~30', start: 1, end: 30 },
      { label: '1~45', start: 1, end: 45 },
      { label: '1~50', start: 1, end: 50 },
      { label: '1~60', start: 1, end: 60 }
    ],
    rangeExcluded: '',
    rangeExcludedCount: 0,
    customText: '',
    /** 2026-12-29 方案3：本机常用名单（独立键 tool_custom_presets_v1，最多 5 套） */
    presets: [],
    presetName: '',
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
        leaveExcludeOn: false, leaveTodayCount: 0, searchKw: '', onlyExcluded: false,
        rangeExcluded: '', rangeExcludedCount: 0
      }, () => { this._loadMembers(); this._maybeLoadLeave(); });
    }
  },
  lifetimes: {
    attached() {
      const app = getApp();
      this.setData({
        customText: rt.readCustom(), presets: rt.readPresets(),
        mode: this.properties.mode || 'class',
        canLeaveView: this._canLeaveView()
      });
      this._prevCanManage = this._canManage();
      this._loadMembers();
      this._maybeLoadLeave();
      this._emit();
      // 无缓存冷启动（authChecked === false）：等登录就绪后重算请假开关与名单管理权，
      // 任一翻转则补拉请假看板/成员名单（复用 _leaveGen/_memberGen 作废旧在途请求，M1/M3）
      if (!this._readyBound && app && app.globalData && app.globalData.authChecked === false && typeof app.ready === 'function') {
        this._readyBound = true;
        // app.ready() 是无参 Promise 方法（与 home/mine/duty 等 11 处同源，M1/M3）
        app.ready().then(() => {
          if (this._detached) return;
          const prevLeave = !!this.data.canLeaveView;
          const prevManage = !!this._prevCanManage;
          const nowLeave = this._canLeaveView();
          const nowManage = this._canManage();
          this._prevCanManage = nowManage;
          this.setData({ canLeaveView: nowLeave });
          if (nowLeave !== prevLeave) this._maybeLoadLeave();
          if (nowManage !== prevManage) this._loadMembers();
        }).catch((e) => console.error('[tool-source] app.ready failed', e && e.stack ? e.stack : e));
      }
    },
    detached() {
      this._detached = true;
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

    /** 名单管理权（_loadMembers 与冷启动 auth.ready 补刷单一真源，M1/M5） */
    _canManage() {
      const app = getApp();
      const p = (app && app.globalData && app.globalData.profile) || {};
      return !!(app && app.isSuper && app.isSuper()) || !!(p && p.groupTag === 'X');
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

    /** 全部恢复：撤回所有手动与自动排除并关闭开关，计数归零，同时复位展示筛选 */
    onRestoreAll() {
      this.setData({
        manualExcluded: {}, autoExcluded: {}, excluded: {}, excludedCount: 0,
        leaveExcludeOn: false, searchKw: '', onlyExcluded: false
      }, () => this._emit());
      wx.showToast({ title: '已恢复全部', icon: 'none' });
    },

    _loadMembers() {
      // 代次守卫：与 _leaveGen 同源，快速切班时在途旧班回包不得覆盖新班名单（M5）
      const gen = (this._memberGen || 0) + 1;
      this._memberGen = gen;
      const canManage = this._canManage();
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

    _emit(opts) {
      const d = this.data;
      let items = [];
      let label = '';
      let rangeError = '';
      let rangeExcludedCount = 0;
      if (d.mode === 'class') {
        // 两套排除合并后才喂候选：手动临时排除 + 今日请假自动排除，互不覆盖（M1/M5）。
        const excluded = Object.assign({}, d.manualExcluded || {}, d.autoExcluded || {});
        // excluded 键名真源 = WXML 的 data-id（裸成员 id）；memberItems 现在同时认裸 id 与 'm:' 前缀，
        // 此处不再另做键名转换，避免两端各写一份导致排除静默失效（M1/M3）。
        items = rt.memberItems(d.members, d.group, excluded);
        const g = GROUPS.filter(x => x.key === d.group)[0];
        label = (g ? g.text : '全体') + '名单';
      } else if (d.mode === 'number') {
        const r = rt.numberItems(d.rangeStart, d.rangeEnd, d.rangeExcluded);
        items = r.items;
        rangeError = r.error;
        rangeExcludedCount = Number(r.excludedCount) || 0;
        label = rangeError ? '' : ('号码 ' + Number(d.rangeStart) + '~' + Number(d.rangeEnd) + (rangeExcludedCount ? ' · 排除 ' + rangeExcludedCount + ' 个' : ''));
      } else {
        items = rt.parseCustom(d.customText);
        label = '自定义条目';
      }
      // 2026-12-22 方案2 rework：视图派生统一走 viewOf 单一真源（M1），
      // 与 _syncDisplay 完全同源；items/selectedCount 奖池真源不变、不因搜索中断抽奖（M5）
      const v = viewOf(d);
      this.setData({
        items, label, rangeError, rangeExcludedCount,
        selectedCount: items.length,
        displayMembers: v.displayMembers, excluded: v.excluded,
        excludedCount: v.excludedCount, onlyExcluded: v.onlyExcluded,
        hasSearchKw: v.hasSearchKw
      });
      // 2026-12-16：补 empty 标志——自定义清空后 mode|label 仍相同，父页据此判源失效（M5）
      // 2026-12-29 rework-1：补显式 reset 标志——反选/套用常用名单/模板内容变更时透传双页清空旧结果（M5）
      this.triggerEvent('change', {
        items, label, mode: d.mode, count: items.length, empty: !items.length,
        reset: !!(opts && opts.reset)
      });
    },

    /** 2026-12-22 方案2 rework：纯视图刷新（搜索/清空/只看已排除/一键清空筛选）——
     *  只重算展示数组，绝不 triggerEvent('change')，杜绝中断父页正在滚动的抽奖（M1/M3）。 */
    _syncDisplay() {
      const v = viewOf(this.data);
      this.setData({
        displayMembers: v.displayMembers, excluded: v.excluded,
        excludedCount: v.excludedCount, onlyExcluded: v.onlyExcluded,
        hasSearchKw: v.hasSearchKw
      });
    },

    onModeChange(e) {
      const key = (e && e.detail && e.detail.key) || 'class';
      this.setData({ mode: key, searchKw: '', onlyExcluded: false, rangeExcluded: '', rangeExcludedCount: 0 }, () => this._emit());
    },

    onGroupChange(e) {
      const key = (e && e.detail && e.detail.key) || 'ALL';
      this.setData({ group: key, searchKw: '', onlyExcluded: false }, () => this._emit());
    },

    /** 2026-12-22 方案2：名单快搜（中文 / 拼音首字母 / 多音字 / 纯数字尾号，复用 member-search 单一真源）
     *  纯视图刷新，不 triggerEvent('change')，抽奖滚动中搜索不中断（M3） */
    onSearchInput(e) {
      this.setData({ searchKw: String((e && e.detail && e.detail.value) || '') }, () => this._syncDisplay());
    },

    /** catchtap 清空搜索，不误触模式切换 */
    onSearchClear() {
      this.setData({ searchKw: '' }, () => this._syncDisplay());
    },

    /** 「只看已排除」胶囊切换（N=0 时 viewOf 自动复位为全量） */
    onToggleOnlyExcluded() {
      this.setData({ onlyExcluded: !this.data.onlyExcluded }, () => this._syncDisplay());
    },

    /** 无命中专属空态的一键清空：搜索词与仅看已排除一起复位 */
    onViewClear() {
      this.setData({ searchKw: '', onlyExcluded: false }, () => this._syncDisplay());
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

    /** 2027-01-02 方案3：数字范围常用规模快捷胶囊（catchtap 回填并 _emit({reset:true}) 清旧结果） */
    onRangeSizeTap(e) {
      const ds = (e && e.currentTarget && e.currentTarget.dataset) || {};
      const a = Number(ds.start);
      const b = Number(ds.end);
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < 1 || a > b) return;
      this.setData({ rangeStart: String(a), rangeEnd: String(b) }, () => this._emit({ reset: true }));
    },

    /** 2027-01-02 方案3：排除号码输入（实时刷新候选与已排除 N 个，_emit({reset:true}) 防旧结果残留） */
    onRangeExcludedInput(e) {
      const text = String((e && e.detail && e.detail.value) || '');
      this.setData({ rangeExcluded: text }, () => this._emit({ reset: true }));
    },

    /** 2027-01-02 方案3：群接龙一键清洗（无有效项/无变化给清晰 toast，仅候选池实质变化才 reset 清旧结果） */
    onSolitaireClean() {
      const before = String(this.data.customText || '');
      const r = rt.cleanSolitaireText(before);
      if (!r.count) { wx.showToast({ title: '没有可清洗的有效名单', icon: 'none' }); return; }
      // 与 cleanSolitaireText 首行同源做 \r\n 归一化（M1）：CRLF 干净名单不得绕过判据误清抽奖/分组结果
      const normBefore = before.replace(/\r\n?/g, '\n').trim();
      if (r.text === normBefore) {
        wx.showToast({ title: '名单已是干净格式', icon: 'none' });
        return;
      }
      // 仅当清洗前后候选项序列实质变化（长度或任一 name）才 reset；
      // 空格/逗号等合法分隔名单只规整为每行一项、候选池不变，不得清空已有结果（M5）
      const prevItems = rt.parseCustom(before);
      const changed = prevItems.length !== r.items.length
        || r.items.some((it, i) => it.name !== prevItems[i].name);
      rt.saveCustom(r.text);
      if (changed) {
        this.setData({ customText: r.text }, () => this._emit({ reset: true }));
      } else {
        this.setData({ customText: r.text }, () => this._emit());
      }
      // removed>0 为真正清洗；removed===0 仅换行/分隔符规整，杜绝「去除 0 处」自相矛盾文案
      wx.showToast({ title: r.removed > 0
        ? ('已清洗 ' + r.count + ' 项（去除 ' + r.removed + ' 处）')
        : ('已整理为 ' + r.count + ' 项（每行一项）'), icon: 'none' });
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
      this.setData({ customText: tpl.text }, () => { rt.saveCustom(tpl.text); this._emit({ reset: true }); });
    },

    /**
     * 2026-12-29 方案3：当前分组名单一键反选（catchtap）。
     * 翻转 manualExcluded，严格锁定 autoExcluded（今日请假绝不拉回），
     * 复位 onlyExcluded / searchKw 并走 _emit() 通知抽奖与排序双页清空旧结果、重算剩余。
     */
    onInvertExcluded() {
      const d = this.data;
      const r = rt.invertManualExcluded(d.members, d.manualExcluded, d.autoExcluded, d.group);
      // 空组或全员今日请假锁定：无可反选成员，不得误弹「已反选当前名单」也不清空双页结果（M3/M5）
      if (r.invertedCount === 0) {
        wx.showToast({ title: '当前无可反选成员', icon: 'none' });
        return;
      }
      this.setData({
        manualExcluded: r.manualExcluded, onlyExcluded: false, searchKw: ''
      }, () => this._emit({ reset: true }));
      wx.showToast({ title: '已反选当前名单', icon: 'none' });
    },

    /** 常用名单：输入名称（≤12 字由纯函数收口） */
    onPresetNameInput(e) {
      this.setData({ presetName: String((e && e.detail && e.detail.value) || '') });
    },

    /** 常用名单：收藏当前自定义名单（独立键、最多 5 套、损坏 fail-closed） */
    onPresetSave() {
      const r = rt.addPreset(this.data.presets, this.data.presetName, this.data.customText);
      if (r.error) { wx.showToast({ title: r.error, icon: 'none' }); return; }
      rt.savePresets(r.presets);
      this.setData({ presets: r.presets, presetName: '' });
      wx.showToast({ title: '已收藏常用名单', icon: 'none' });
    },

    /** 常用名单：套用预设（先校验原始 dataset.i 合法，再走 _emit({reset:true}) 防跨源串池/残留旧结果） */
    onPresetApply(e) {
      const raw = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.i);
      const i = Number(raw);
      if (raw === undefined || raw === null || raw === '' || !Number.isInteger(i) || i < 0) return;
      const text = rt.presetText(this.data.presets, i);
      if (!text) return;
      this.setData({ customText: text }, () => { rt.saveCustom(text); this._emit({ reset: true }); });
    },

    /** 常用名单：删除一套 preset（catchtap 防误触套用；非法下标一律不动，防误删 0 号） */
    onPresetDelete(e) {
      const raw = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.i);
      const i = Number(raw);
      if (raw === undefined || raw === null || raw === '' || !Number.isInteger(i) || i < 0) return;
      const next = rt.deletePreset(this.data.presets, i);
      if (next.length === (this.data.presets || []).length) return;
      rt.savePresets(next);
      this.setData({ presets: next });
    }
  }
});
