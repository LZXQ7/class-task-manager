/**
 * 班级通知（非 Tab 二级页）
 * 班委（管理员）在「首页 → 发布通知」发出；成员在「首页 → 查看通知」查看并确认收到。
 * 页面本身是纯前端渲染，改这里不需要部署云函数。
 *
 * 首屏策略（2026-09-25 修「打开很慢」）：
 *   先用 utils/notice 的内存缓存**同步渲染**（「我的」页拉角标时已经存过一份），
 *   再后台静默刷新。云函数 media 带 music-metadata 重依赖、冷启动要好几秒，
 *   不等它页面就已经有内容了。缓存命中时不显示骨架，只静默替换。
 */
const api = require('../../utils/api');
const util = require('../../utils/util');
const subscribe = require('../../utils/subscribe');
const ms = require('../../utils/member-search');
const notice = require('../../utils/notice');
const theme = require('../../utils/theme');
// 2026-12-15 方案2：通知正文复制单一真源（折叠态可读全字段，catchtap 不消费未读）
const noticeCopy = require('../../utils/notice-copy');
// 2026-12-19 方案1：按天时间轴 + 相对时间（纯派生，不改 _all 真源与未读消费）
const noticeTimeline = require('../utils/notice-timeline');
const unreadCopy = require('../utils/notice-unread-copy');
// 2026-12-22 方案3：重要通知本机星标收藏（按 classId 分域、仅存数字 ID、对账清理）
const noticeStar = require('../utils/notice-star');
// 2026-12-24 方案2：回执已读率进度条 + 跨未读/已读双池拼音秒查（只读展示派生）
const ackView = require('../utils/notice-ack-view');
// 2027-01-02 方案2：配图查看器手势切图/页码/原图预览纯函数单一真源
const viewerUtil = require('../utils/notice-viewer');
/** 左滑删除区总露出宽度（px，包含删除区本身 + 与卡片的间距；
 *  WXSS 里 .nt-del-zone 实际宽度更小，靠 right 留出间距） */
const BTN_WIDTH = 88;

/**
 * 折叠展开 / 收起的动画时长（ms）—— 必须与 `pages/notice/index.wxss` 里
 * `.nt-body` / `.nt-fold-arrow` 的 transition duration **逐字一致**。
 * 改一处忘另一处不会报错，只是「收起动画还没播完 clamp 就回来了 → 文字突然跳一下」，
 * 所以由 check-notice 拿这个常量去比对 CSS。
 */
const FOLD_MS = 280;

/**
 * 「飞入回收站」动画时长（ms）—— 必须与 `pages/notice/index.wxss` 里
 * `.nt-fly-x` / `.nt-fly-y` 的 transition 时长**逐字一致**。
 * 不一致的后果是静默的：动画还没走完卡片就被从数据源里摘掉（或反过来，
 * 卡片已经消失还在等动画），由 check-notice 比对 CSS 与这个常量。
 */
const FLY_MS = 520;

/* ------------------------------------------------------------------
 * 卡片堆叠（v0.7.13 需求③，渐进增强）
 *   「通知过多时」才启用：列表超过 STACK_MIN 条才堆，短列表保持原样。
 *   做法：**不改列表结构**，只给「已经划过顶部的卡片」加 sticky ——
 *     最新划过去的那张钉在最上层（全尺寸、不透明），
 *     更早的逐层往上错开、缩小、变暗 → 层级和大小就是浏览进度。
 *   ⚠️ 三个数值必须与 pages/notice/index.wxss / 页面常量保持一致的地方都由
 *      check-notice-motion 钉死（改一处忘另一处不报错，只会「堆得歪」）。
 * ------------------------------------------------------------------ */
const STACK_MIN = 6;        // 少于这条数就不堆（短列表堆起来反而挡视线）
const MAX_STACK = 3;        // 最多留 3 层，更早的直接划走
const STACK_TOP_RPX = 24;   // 最新那张钉在距顶 24rpx（留出导航条，不压在系统栏上）
/* 2026-11-30：旧实现是「越深越往上」（TOP - d*STEP），旧卡跑到新卡上方却被低 z 盖住，
   三层只差 32rpx → 只看到一张「固定住的卡」。改为「越深越往下」错开 48rpx，
   最新卡贴顶在最上层、旧卡依次往下露出顶边，才看得出是一摞（用户口径）。 */
const STACK_STEP_RPX = 48;  // 每深一层往下错开 48rpx（足够露出顶边，看得出是「一摞」）
/* 堆卡层级从 10 起（> .nt-wrap 基类的 5）：钉住的卡盖在滚上来的卡之上，始终看得见（顶层）。
   同时 10+3=13 < 飞行卡 60 < 回收站 70，左滑删除与落点层级不受影响。 */
const STACK_Z_BASE = 10;
const STACK_SCALE = 0.04;   // 每深一层缩小 4%
const STACK_DIM = 0.18;     // 每深一层暗 18%

/**
 * 2026-12-06 空态文案：在 JS 算好，WXML 只绑定（避免深层嵌套三元触发 wcc 编译错，
 * 也符合「WXML 不做逻辑」的项目铁律）。优先级：无搜索结果 → 暂无未读 → 分类为空 → 没内容。
 */
function emptyTextOf(keyword, onlyUnread, activeFilter, viewClassName, onlyStarred) {
  // 2026-12-07：与 _visible 的关键词口径完全同源（先 String(null→'') 再 trim），
  // 纯空格不再误报「没有找到相关通知」，空态与列表保持一致。
  const kw = String(keyword == null ? '' : keyword).trim();
  if (kw) return { title: '没有找到相关通知', desc: '换个关键词试试，或点「清空」' };
  // 2026-12-22 方案3：无星标专属空态（开关常驻，可随时关闭）
  if (onlyStarred) return { title: '还没有星标通知', desc: '点通知卡片底部的「星标」收藏重要通知' };
  if (onlyUnread) return { title: '没有未读通知', desc: '关掉「仅未读」就能看到全部通知' };
  if (activeFilter !== 'all') return { title: '这个分类还没有通知', desc: '切换上面的分类看看其它通知' };
  return {
    title: viewClassName ? '这个班还没有通知' : '还没有通知',
    desc: viewClassName ? viewClassName + ' 的通知会显示在这里' : '班委发布的通知会出现在这里'
  };
}

/**
 * 2026-12-07 M1 单一真源：一条通知是否算「我的未读」。
 * 与 utils/notice.unackedCount 的角标口径逐字一致；_visible / _syncCounts / onReadAll 三处同源调用，
 * 不再各写一份导致「仅看未读」列表与筛选计数对不上（自己发的 / forMe=false 不该出现）。
 */
function isUnreadForMe(x) {
  return !x.acked && !x.isPublisher && x.forMe !== false;
}

/** 给每条通知补上滑动 / 折叠 / 飞入回收站需要的字段（2026-12-19 起同时派生按天时间轴）。
 *  时间轴在**唯一装饰出口** withSwipe 里做，筛选 / 搜索 / 一键已读 / 左滑删除都走这里，
 *  不会出现「某条路径没派生」的口径漂移（M1）；_all 全量真源始终不被改写。 */
function withSwipe(list) {
  return noticeTimeline.withTimeline(list).map(x => Object.assign({}, x, {
    offset: 0, swiping: false, expanded: false,
    flying: false, wrapStyle: '', flyStyle: ''
  }));
}

Page({
  data: {
    /* 首帧主题：同步注入，不等 onLoad 的异步 setData（深色模式不闪浅色） */
    tClass: theme.rootClass(),
    loading: true,
    failed: false,
    list: [],
    /**
     * 分类筛选（2026-11-29 方案2）：全部 / 调课 / 班费 / 请假 / 公告。
     * _all 存全量视图项（未读口径的唯一来源），data.list 只放当前筛选的可见项——
     * 这样左滑删除 / 折叠 / 卡片堆叠的 data-index 都落在可见列表上，不会错位。
     */
    filters: [
      { key: 'all', text: '全部' },
      { key: 'shift', text: '调课' },
      { key: 'fee', text: '班费' },
      { key: 'leave', text: '请假' },
      { key: 'notice', text: '公告' }
    ],
    activeFilter: 'all',
    filterCounts: { all: 0, shift: 0, fee: 0, leave: 0, notice: 0 },
    unreadCount: 0,
    /* 2026-12-06 方案三：关键词搜索 + 仅看未读（纯前端，_all 仍是唯一真源） */
    keyword: '',
    onlyUnread: false,
    /** 2026-12-22 方案3：仅看星标（与分类/搜索/仅未读自由叠加，全数据态常驻） */
    onlyStarred: false,
    /* 2026-12-29 方案2：任一筛选激活时的紧凑摘要条（纯只读派生，绝不消费未读） */
    hasActiveFilter: false,
    filterDesc: '',
    filterSummaryText: '',
    emptyTitle: '还没有通知',
    emptyDesc: '班委发布的通知会出现在这里',
    /* 1.0.8.85：左滑删除二次确认。删除是软删（进回收站可恢复），但仍是 destructive
       入口，统一弹确认；确认后才播飞入回收站动画。 */
    delShow: false,
    delId: 0,
    delIndex: -1,
    remindOn: false,
    /**
     * 顶部标题（2026-10-28）：从班级信息页按班进来时显示「示例班级C 通知」，
     * 让人一眼知道这份列表只属于这个班；不带 classId 进来仍是「通知」。
     */
    navTitle: '通知',
    /** 当前按班查看的 id / 短名（0 = 不按班，老口径「我可见的全部通知」） */
    viewClassId: 0,
    viewClassName: '',
    /** 顶部「开启服务通知」提示条：只在模板就绪 + 未开启 + 总开关没关时显示 */
    showSubTip: false,
    /** 「清空全部通知」入口（2026-09-25）：仅测试超管（99 段）可见，真实超管不可清线上数据 */
    canClear: false,
    /**
     * 「发布通知」入口（2026-10-27 归位）：仅**有发布权**的人可见 —— 超管 / 班委（isAdmin）
     * ∨ 辅导员。原先这个入口在首页管理员卡片里，首页精简后归到通知页（发与看同一处）。
     */
    canPublish: false,
    /**
     * 请假审批权（2026-11-29）：与 leave 页 / classinfo 页同源，读 auth.login 下发的 canApprove。
     * 决定「已收到 → 某某已审批」标签是否渲染；普通成员恒 false，连标签都不显示。
     */
    canApprove: false,

    /* 回收站（v0.7.13 需求②）：右下角常驻入口 + 弹层里的已删列表 */
    recycleShow: false,
    recycleList: [],
    recycleCount: 0,
    /** 卡片正飞进回收站时，垃圾桶「接一下」（缩放脉冲），让落点看得见 */
    trashPulse: false,

    /* 回执明细（2026-12-14 三项体验优化之一）：点「已收到 x/y」开站内 bottom-sheet，
       双段「未读 / 已读」切换；只读，接口未部署或失败时静默降级用已有 ackList。 */
    ackDetailShow: false,
    ackDetailTitle: '回执明细',
    ackDetailId: 0,
    ackDetailTab: 'unacked',
    ackDetailUnacked: [],
    ackDetailAcked: [],
    ackDetailLoading: false,
    ackDetailCanCopy: false,
    /* 2026-12-24 方案2 rework：仅 msgAckDetail 成功回包置 true，加载中/降级绝不刷 100% 绿条 */
    ackDetailFull: false,
    ackOverviewText: '已读 0 / 0 人',
    /* 2026-12-24 方案2：只读派生展示态（绝不回写 ackDetailUnacked / ackDetailAcked 真源） */
    ackProgressPct: 0,
    ackProgressText: '暂无回执数据',
    ackProgressAllRead: false,
    ackSearchKw: '',
    ackSearchHits: [],
    ackSearchCount: 0,
    ackHasSearch: false,

    /* 图片查看器（v0.7.14，截图② Shared-element Image Expansion）：
       点击缩略图 → 图片从缩略图位置连续放大到全屏，关闭时缩回原位置。
       viewerStyle 由 JS 计算内联写入（px，视口坐标），分两拍 setData 起过渡。 */
    viewerShow: false,
    viewerImages: [],
    viewerIndex: 0,
    viewerStyle: '',
    viewerBg: 0,
    viewerAnim: false,
    // 2027-01-02 方案2：多图页码（仅多图显示）
    viewerPageText: ''
  },

  /** 角色与权限单一真源（onLoad 与冷启动 auth.ready 同源，杜绝权限位漂移，M1/M5） */
  _syncRole() {
    const app = getApp();
    const p = (app && app.globalData && app.globalData.profile) || {};
    const s = !!(app && app.isSuper && app.isSuper());
    // 发布通知入口（2026-10-27 归位）：入口随发布能力走 —— 超管 / 班委（isAdmin）
    // ∨ 辅导员（groupTag='X'）。与发布页 onNoticeOpen 里的范围口径同一套身份判定。
    // 演示态（「一键体验」进入演示班）下放开入口：让体验者也能走完整发布流程；
    // 生产环境普通成员仍不可见，逻辑不变。
    const isDemo = !!(app && app.globalData && app.globalData.demo);
    const canPublish = isDemo || !!(app && app.isAdmin && app.isAdmin()) || !!(p && p.groupTag === 'X');
    const canApprove = !!(app && app.canApprove && app.canApprove());
    this.setData({ isSuper: s, canClear: !!(s && p.test), canPublish, canApprove, demo: isDemo });
  },

  onLoad(options) {
    theme.mount(this);   // 深色模式（C-4）：挂 t-light / t-dark 到本页根节点
    this._refreshSubTip();
    const app = getApp();
    if (app.track) app.track.pageView('notice');
    this._syncRole();

    /* 按班查看（2026-10-28 需求）：从班级信息页切到某个班后点「通知」会带
     * `?classId=xx&name=示例班级C`。带班进来 = 只看这个班的通知（后端 msgList 有班级视角）；
     * 不带 = 老口径「我可见的全部通知」，普通成员/首页入口完全不变。 */
    const q = options || {};
    const vc = Number(q.classId) || 0;
    let vn = '';
    if (q.name) {
      try { vn = decodeURIComponent(String(q.name)); }
      catch (e) { vn = String(q.name); }
    }
    this._viewClassId = vc;

    // 缓存优先：**只要缓存里有就先同步渲染**，不再因 FRESH_MS 过期退回骨架。
    // 过期与否只影响「要不要后台再拉一次」，不影响首屏（解决「打开很慢」）。
    // 缓存按班级分槽（classId=0 是全局槽）：按班看时不能拿全局列表先顶，否则会闪一下别班的通知。
    // ⚠️ 星标视图态初始化刻意放在 read 之后：check-notice-v2 的 onLoad→read(0) 窗口 900 字，
    //    前置代码会把它撑破（历史红项，新增红必须避免）。
    const cached = notice.read(0, vc);
    // 2026-12-22 方案3：本机星标视图态（按 classId 分域，切班随 load 重读，零跨班串号）
    this._onlyStarred = false;
    this._starSet = {};
    if (cached) {
      this._all = notice.toItems(cached);
      const scope = this._starScope();
      this._syncStars((this._all || []).map((x) => x.id).concat(noticeStar.readStars(wx, scope.cid, scope.demo)));
      const cet = emptyTextOf(this.data.keyword, this.data.onlyUnread, this.data.activeFilter, vn, this._onlyStarred);
      this.setData({ loading: false, emptyTitle: cet.title, emptyDesc: cet.desc, list: withSwipe(this._visible(this.data.activeFilter, this.data.onlyUnread, this.data.keyword)) });
      this._syncCounts();
    }
    /* 2026-11-29 方案2：进页面**不再**推进 seen 游标 —— 红点要保留到点开那条通知才消。
       已读状态改由 notice_msg_read（后端 msgList 逐行 acked）承载，点开走 onOpen。 */
    this.setData({ viewClassId: vc, viewClassName: vn, navTitle: vn ? vn + ' · 通知' : '通知' });
    this.load();
    // 无缓存冷启动（订阅消息直接落地本页）：auth 异步就绪后先刷角色再重拉，
    // 递增 _loadGen 作废旧 cid=0 在途请求，解除 loading 并按真实 classId 对账星标（M1/M3/M5）
    if (!this._readyBound && app && app.globalData && app.globalData.authChecked === false && typeof app.ready === 'function') {
      this._readyBound = true;
      // app.ready() 是无参 Promise 方法（与 home/mine/duty 等 11 处同源，M1/M3）
      app.ready().then(() => {
        if (this._destroyed) return;
        this._syncRole();
        this.load();
      }).catch((e) => console.error('[notice] app.ready failed', e && e.stack ? e.stack : e));
    }
  },

  onShow() {
    const app = getApp();
    const gView = Number(app.globalData.viewClassId) || 0;
    // 班级信息页切班联动：全局「当前查看班级」非空时优先跟随；否则保持 onLoad 的 URL 班。
    // 仅在发生切换时重拉，避免每次切 Tab 都打接口。
    if (gView && gView !== Number(this._viewClassId)) {
      this._viewClassId = gView;
      // 2026-12-22 方案3 rework：切班递增请求代次 + 复位星标视图态，
      // 在途 load / _loadRecycleCount 回包按代次丢弃，绝不拿旧班 _all 清空新班星标（M5）
      this._loadGen = (this._loadGen || 0) + 1;
      this._onlyStarred = false;
      this._starSet = {};
      this.setData({ ackDetailShow: false, ackDetailCanCopy: false, ackDetailId: 0, ackDetailFull: false, ackSearchKw: '', ackHasSearch: false, ackSearchHits: [], ackSearchCount: 0 });
      // 2026-12-29 rework-1：切班即刻清空旧列表与摘要条，杜绝异步重拉前跨班复制泄露 A 班内容（M3/M5）
      this.setData({ viewClassId: gView, viewClassName: '', navTitle: '通知', onlyStarred: false, list: [], hasActiveFilter: false, filterDesc: '', filterSummaryText: '' });
      // 2026-12-30 每日巡检缺陷2：同步收敛 _all/_readKeep/_retriedOnce/_passed 与顶栏未读计数，
      // 否则 load() 以旧班 _all 误判 hasContent=true（闪假空态、失败不自动重试、筛选/已读串旧班）(M1/M3/M5)
      this._all = [];
      this._readKeep = {};
      this._retriedOnce = false;
      this._passed = 0;
      this._syncCounts();
      this.load();
    }
  },

  /**
   * 是否允许推进「未读游标」（2026-10-28）。
   * 游标是**单值**（storage 里一条），只有列表口径 = 角标口径时才能推：
   *   · 不带 classId  → 列表就是角标口径 ✔
   *   · 带本班 classId → 该班通知正是 forMe 的集合（别班不会进 forMe）✔
   *   · 带别班 classId → 列表与「我的红点」无关，推了会把别班未读一起吞掉 ✘
   */
  _shouldAdvanceSeen() {
    const vc = Number(this._viewClassId) || 0;
    if (!vc) return true;
    const p = (getApp().globalData && getApp().globalData.profile) || {};
    return vc === (Number(p.classId) || 0);
  },

  /* ---------------- 分类筛选 + 未读消费（2026-11-29 方案2） ---------------- */

  /** 当前筛选下可见的项（_all 是未读/分类的唯一真源，data.list 只是它的视图）
   *  ⚠️ 2026-12-06：filterKey / onlyUnread / keyword 三个筛选值**全显式传入**——
   *     onFilter / onToggleOnlyUnread / 搜索防抖回调里控件值还没被 setData 生效，
   *     若在这里读 this.data 会拿到旧态 ⇒ 列表与筛选控件错档（「一会有一会无」同族根因）。
   *     缺省回落只为旧调用点（onLoad 缓存 / load / onReadAll）兼容，生产写路径一律显式传参。 */
  _visible(filterKey, onlyUnread, keyword) {
    const f = (filterKey !== undefined && filterKey !== null) ? filterKey : (this.data.activeFilter || 'all');
    const ou = onlyUnread !== undefined ? !!onlyUnread : !!this.data.onlyUnread;
    const kwRaw = keyword !== undefined ? keyword : (this.data.keyword || '');
    const kw = String(kwRaw == null ? '' : kwRaw).trim().toLowerCase();
    const keep = this._readKeep || {};
    let out = (this._all || []).filter(x => (f === 'all' || x.kind === f)
      && (!ou || isUnreadForMe(x) || keep[x.id]));
    // 2026-12-22 方案3：仅看星标只缩展示数组，_all 真源与 isUnreadForMe 未读口径零改动
    if (this._onlyStarred) {
      out = out.filter((x) => !!this._starSet[String(x.id)]);
    }
    if (kw) {
      out = out.filter(x => [x.titleText, x.content, x.publisherName]
        .some(v => String(v == null ? '' : v).toLowerCase().indexOf(kw) >= 0)
        || ms.matchName(x.publisherName, kw));
    }
    return out;
  },

  /**
   * 2026-12-29 rework-1：筛选摘要条单一真源（所有改 list 出口与切班共用，防过期/跨班汇总泄露 M1/M3/M5）。
   * 基于当前 rows 与显式筛选条件实时派生，0 条时 buildNoticeBatchSummary 返回空串。
   */
  _deriveSummary(rows, f, ou, kw) {
    const ff = (f !== undefined && f !== null) ? f : (this.data.activeFilter || 'all');
    const oo = ou !== undefined ? !!ou : !!this.data.onlyUnread;
    const kwTrim = String(kw == null ? '' : kw).trim();
    const active = ff !== 'all' || !!kwTrim || !!oo || !!this._onlyStarred;
    const fTab = (this.data.filters || []).find(t => t.key === ff);
    const parts = [];
    if (ff !== 'all') parts.push((fTab && fTab.text) || ff);
    if (kwTrim) parts.push('搜索');
    if (oo) parts.push('仅未读');
    if (this._onlyStarred) parts.push('仅星标');
    const filterDesc = parts.join(' · ');
    return {
      hasActiveFilter: active,
      filterDesc,
      filterSummaryText: active ? unreadCopy.buildNoticeBatchSummary(rows, filterDesc) : ''
    };
  },

  /**
   * 2026-12-06：切分类 / 切仅未读 / 改关键词的统一落点。
   * ① 三个筛选值全显式传给 _visible（不清空就错档）；② 清「刚读暂留」名单使已读卡片收敛；
   * ③ 重置 _passed 并 _restackSoon 重测堆叠；④ withSwipe 收起已左滑项、不重建卡片节点。
   */
  _applyFilter(f, ou, kw) {
    clearTimeout(this._kwTimer);   // 2026-12-07：显式筛选先生效，取消在途防抖，消除 180ms 竞态
    this._passed = 0;
    this._readKeep = {};
    const et = emptyTextOf(kw, ou, f, this.data.viewClassName, this._onlyStarred);
    // 2026-12-29 方案2：筛选摘要条纯表达式派生（不破坏 check-notice-filter-sync 裸跑桩）
    const visible = this._visible(f, ou, kw);
    const rows = withSwipe(visible);
    const summary = this._deriveSummary(rows, f, ou, kw);
    const active = summary.hasActiveFilter;
    this.setData({
      activeFilter: f,
      onlyUnread: ou,
      keyword: kw,
      onlyStarred: this._onlyStarred,
      emptyTitle: et.title,
      emptyDesc: et.desc,
      list: rows,
      hasActiveFilter: active,
      filterDesc: summary.filterDesc,
      filterSummaryText: summary.filterSummaryText
    }, () => this._restackSoon());
  },

  /** 2026-12-29 方案2：重置四重筛选（分类 / 搜索 / 仅未读 / 仅星标）→ 统一落点并触发 _restackSoon */
  onResetFilter() {
    this._onlyStarred = false;
    this._applyFilter('all', false, '');
  },

  /** 2026-12-29 方案2 / rework-1：基于当前 list 与激活条件实时派生汇总，0 条必拒绝复制旧内容（catchtap，只读不消费未读） */
  onCopyBatchSummary() {
    const summary = this._deriveSummary(this.data.list || [], this.data.activeFilter, this.data.onlyUnread, this.data.keyword);
    const text = summary.filterSummaryText;
    if (!text) { util.toast('当前筛选没有通知'); return; }
    wx.setClipboardData({
      data: text,
      success() { util.toast('本批汇总已复制'); },
      fail() { util.toast('复制失败，请重试'); }
    });
  },

  /**
   * 角标与每个筛选 tab 的未读数必须从同一份数据算（来源二/三阶注意项②）：
   * 排除自己发的 / forMe=false / 已 acked（notice_msg_read），与 utils/notice.unackedCount 同口径。
   */
  _syncCounts() {
    const counts = { all: 0, shift: 0, fee: 0, leave: 0, notice: 0 };
    (this._all || []).forEach((x) => {
      if (!isUnreadForMe(x)) return;
      counts.all += 1;
      if (counts[x.kind] === undefined) counts.notice += 1;
      else counts[x.kind] += 1;
    });
    // 把计数并进 filters，WXML 只认 item.count —— 避免动态下标表达式在真机基础库上静默失效
    const filters = (this.data.filters || []).map(f => Object.assign({}, f, { count: counts[f.key] || 0 }));
    this.setData({ filterCounts: counts, filters, unreadCount: counts.all });
  },

  onFilter(e) {
    const key = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || 'all');
    if (key === this.data.activeFilter) return;
    // 新分类显式下传；另两个筛选值此刻未被改动，直接读 data 即为当前态（setData 异步生效前的正确值）。
    this._applyFilter(key, this.data.onlyUnread, this.data.keyword);
  },

  /** 2026-12-06「仅看未读」开关：新值显式下传，不依赖 setData 生效后再读 */
  onToggleOnlyUnread() {
    this._applyFilter(this.data.activeFilter, !this.data.onlyUnread, this.data.keyword);
  },

  /** 2026-12-22 方案3：「仅看星标」开关（全数据态常驻，先同步视图态再统一重算） */
  onToggleOnlyStarred() {
    this._onlyStarred = !this._onlyStarred;
    this._applyFilter(this.data.activeFilter, this.data.onlyUnread, this.data.keyword);
  },

  /** 2026-12-22 方案3 rework：星标存储域单一真源（班号 + 演示域隔离）。
   *  首页入口不带 classId（_viewClassId=0），回落 profile.classId 才能与班级信息页同域；
   *  体验演示班（globalData.demo）走独立前缀，绝不与正式班串槽清空正式班星标（M1/M5）。 */
  _starScope() {
    const app = getApp();
    const gd = (app && app.globalData) || {};
    const p = gd.profile || {};
    return { cid: Number(this._viewClassId) || Number(p.classId) || 0, demo: !!gd.demo };
  },

  /** 2026-12-22 方案3：读本机星标 + 与有效 ID 集合对账 + 给 _all 打 starred 标记（M3 本地状态对账） */
  _syncStars(validIds) {
    const scope = this._starScope();
    const stars = noticeStar.reconcileStars(wx, scope.cid, validIds, scope.demo);
    this._starSet = noticeStar.starSetOf(stars);
    this._all = (this._all || []).map((x) => Object.assign({}, x, {
      starred: noticeStar.isStarred(this._starSet, x.id)
    }));
  },

  /**
   * 2026-12-22 方案3：单条通知星标切换。
   * catchtap 已阻断冒泡，这里绝不碰 onOpen / msgRead / _markRead / onResync / 左滑手势；
   * 就地路径 setData 打标，不重建 list 数组（防子节点 tap 丢失）。
   */
  onStarTap(e) {
    const id = Number((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || 0);
    if (!id) return;
    const scope = this._starScope();
    const stars = noticeStar.toggleStar(wx, scope.cid, id, scope.demo);
    this._starSet = noticeStar.starSetOf(stars);
    const on = noticeStar.isStarred(this._starSet, id);
    this._all = (this._all || []).map((x) => (Number(x.id) === id ? Object.assign({}, x, { starred: on }) : x));
    const patch = {};
    (this.data.list || []).forEach((x, i) => {
      if (Number(x.id) === id) patch['list[' + i + '].starred'] = on;
    });
    if (Object.keys(patch).length) this.setData(patch);
    // 仅看星标态下取消星标：该条立即从列表收敛，并同步刷新摘要条（M1/M5）
    if (this._onlyStarred && !on) {
      const rows = withSwipe(this._visible(this.data.activeFilter, this.data.onlyUnread, this.data.keyword));
      this.setData(Object.assign({ list: rows }, this._deriveSummary(rows, this.data.activeFilter, this.data.onlyUnread, this.data.keyword)), () => this._restackSoon());
    }
  },

  /**
   * 2026-12-06 关键词搜索：输入框即时回显，列表过滤做轻量防抖（180ms），
   * 避免低端机每敲一个字都重测卡片高度导致抖动。防抖回调用闭包里的新词显式下传，
   * 不读 this.data.keyword（后者此刻可能仍是旧值）。
   */
  onKeyword(e) {
    const v = String((e && e.detail && e.detail.value) || '');
    this.setData({ keyword: v });
    clearTimeout(this._kwTimer);
    this._kwTimer = setTimeout(() => {
      this._applyFilter(this.data.activeFilter, this.data.onlyUnread, v);
    }, 180);
  },

  /** 一键清空：立即生效，取消在途防抖，防止旧词回写 */
  onClearKeyword() {
    clearTimeout(this._kwTimer);
    this._applyFilter(this.data.activeFilter, this.data.onlyUnread, '');
  },

  /**
   * 点开通知卡片头部 = 消费未读（方案2「未读保留到点开才消」）。
   * 🔴 动作通知（resync:）绝不在这里写 notice_msg_read：那张表同时是
   *    schedule.resyncAfterShift 的一次性 claim，点开就写会让重排按钮永久失效。
   *    动作通知的已读只在用户点重排按钮时由 onResync 消费。
   */
  onOpen(e) {
    const id = Number((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || 0);
    const item = (this._all || []).find(x => x.id === id);
    // 🔴 needAck 通知的 notice_msg_read 是「确认收到」的业务回执，不是单纯的已读标记：
    //    点开头部就写会让「确认收到」按钮当场消失（2026-11-29 用户真机反馈）。
    //    这类通知的红点保留到用户显式点「确认收到」才消；普通通知仍点开即已读。
    if (!item || item.acked || item.isPublisher || item.resyncKind || item.needAck) return;
    api.msgRead(this._noticeArg(id), { toast: false })
      .then(() => this._markRead(id))
      .catch(() => {});
  },

  /**
   * 2026-12-15 方案2：通知卡一键复制正文。
   * ⚠️ 只读：从 _all 取全字段（折叠态也能复制完整正文），绝不走 onOpen / msgRead /
   *    _markRead / resync —— WXML 侧 catchtap 已阻断冒泡，这里再不碰任何写链路（M3）。
   */
  onNoticeCopy(e) {
    const id = Number((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || 0);
    const item = (this._all || []).find((x) => x.id === id);
    const text = noticeCopy.buildNoticeCopy(item);
    if (!text) { util.toast('内容还没准备好'); return; }
    wx.setClipboardData({
      data: text,
      success() { util.toast('已复制通知正文'); },
      fail() { util.toast('复制失败，请重试'); }
    });
  },

  /** 本地同步一条已读：内存缓存 / 全量视图 / 当前列表三处一起改，角标不回跳 */
  _markRead(id) {
    /* 2026-12-06 仅未读防跳闪：这里只给当前列表就地打补丁（不重新过滤 _visible），
       卡片留在原位、已读样式即时生效；同时记入暂留名单，避免后续任何一次偶然重筛把它抹掉。
       名单只在 _applyFilter / load 里清 —— 即用户显式切分类、关开仅未读、改关键词或下拉刷新。 */
    if (this.data.onlyUnread) {
      if (!this._readKeep) this._readKeep = {};
      this._readKeep[id] = 1;
    }
    notice.patchAcked(id);
    const patchOne = (x) => (x.id === id ? Object.assign({}, x, {
      acked: true, canAck: false,
      ackCount: (Number(x.ackCount) || 0) + 1,
      ackText: x.recipientCount ? ((Number(x.ackCount) || 0) + 1) + '/' + x.recipientCount : '—'
    }) : x);
    this._all = (this._all || []).map(patchOne);
    this.setData({ list: (this.data.list || []).map(patchOne) });
    this._syncCounts();
  },

  /**
   * 一键已读：只处理当前筛选下的普通未读通知，动作通知与 needAck 一律跳过
   * （动作通知的 claim 不能被批量消费；needAck 的 notice_msg_read 是「确认收到」业务回执，
   *  批量写会让确认按钮当场消失 —— 2026-11-29 真机反馈，onOpen 已同源补齐守卫）。
   * 逐条走既有 api.msgRead —— 后端已鉴权、INSERT IGNORE 幂等、带 classId 切班隔离，
   * 不为「批量」另开后端 action（不新增表/不改云函数，纯前端即可落地）。
   */
  onReadAll() {
    clearTimeout(this._kwTimer);   // 2026-12-07：一键已读是显式收敛，取消在途防抖
    if (this._readingAll) return;
    const ids = this._visible(this.data.activeFilter, this.data.onlyUnread, this.data.keyword)
      .filter(x => isUnreadForMe(x) && !x.resyncKind && !x.needAck)
      .map(x => x.id);
    if (!ids.length) { util.toast('当前没有可一键已读的通知'); return; }
    this._readingAll = true;
    const run = (from) => {
      const part = ids.slice(from, from + 6);
      if (!part.length) return Promise.resolve();
      return Promise.all(part.map(id => api.msgRead(this._noticeArg(id), { toast: false })))
        .then(() => run(from + 6));
    };
    run(0)
      .then(() => {
        ids.forEach(id => notice.patchAcked(id));
        const done = {};
        ids.forEach(id => { done[id] = 1; });
        const patchOne = (x) => (done[x.id] ? Object.assign({}, x, { acked: true, canAck: false }) : x);
        this._all = (this._all || []).map(patchOne);
        this._passed = 0;
        this._readKeep = {};   // 一键已读是显式收敛动作：暂留名单一起清（仅未读下列表可能清空，开关仍常驻）
        const rows = withSwipe(this._visible(this.data.activeFilter, this.data.onlyUnread, this.data.keyword));
        this.setData(Object.assign({ list: rows }, this._deriveSummary(rows, this.data.activeFilter, this.data.onlyUnread, this.data.keyword)), () => this._restackSoon());
        this._syncCounts();
        this._readingAll = false;
        util.toast('已读 ' + ids.length + ' 条');
      })
      .catch(() => {
        this._readingAll = false;
        util.toast('部分标记失败，请重试');
        this.load();
      });
  },

  /**
   * 单条通知的请求参数（2026-10-28）。
   * 按班查看时必须把 classId 一起带上：msgRead / msgDelete 的「这条你能不能动」
   * 判定与 msgList 共用 noticeTouchable，只认 noticeId 的话，别班通知会
   * 「列表里看得见、点确认报无权查看」。
   */
  _noticeArg(id) {
    const arg = { noticeId: id };
    if (this._viewClassId) arg.classId = this._viewClassId;
    return arg;
  },

  /** 当前成员 id（未读游标按成员隔离；profile 尚未就绪时回落 0） */
  _memberId() {
    const app = getApp();
    const p = (app && app.globalData && app.globalData.profile) || {};
    return Number(p.id) || 0;
  },

  /**
   * 顶部「开启服务通知」提示条显隐（2026-09-25）：
   * 微信通知正常（已授权过）就不显示这一行。判定顺序：
   * ① 模板未上线（NOTICE_TEMPLATE_ID 为空）→ 不显示，点了也只是 toast；
   * ② 本地已记录授权成功（noticeRemindOn）→ 不显示；
   * ③ 都没有 → 再查微信订阅消息总开关，被用户关掉（mainSwitch=false）照样显示，
   *    此时授权额度已被封死，属于「通知不正常」，需要重新引导开启。
   */
  _refreshSubTip() {
    const remindOn = !!wx.getStorageSync('noticeRemindOn');
    this.setData({ remindOn });
    if (!subscribe.noticeReady() || remindOn) {
      this.setData({ showSubTip: false });
      return;
    }
    wx.getSetting({
      withSubscriptions: true,
      success: (r) => {
        const ss = r && r.subscriptionsSetting;
        // 拿不到 mainSwitch（低版本基础库）视为正常，不额外打扰
        const off = !!(ss && ss.mainSwitch === false);
        this.setData({ showSubTip: !off });
      },
      fail: () => this.setData({ showSubTip: true })
    });
  },

  /** 2026-12-22 方案3 rework：请求代次 + 发起时星标域双重守卫，切班/切演示域在途回包一律丢弃（M5） */
  _staleGen(gen, scope) {
    const now = this._starScope();
    return gen !== this._loadGen || scope.cid !== now.cid || scope.demo !== now.demo;
  },

  load(done) {
    clearTimeout(this._kwTimer);   // 2026-12-07：整批重拉取消在途防抖，避免旧词回写覆盖新列表
    const gen = (this._loadGen || 0) + 1;
    this._loadGen = gen;
    const scope = this._starScope();
    // 「有没有内容」必须取**全量真源 _all**，不能取 data.list —— 后者在通知中心升级后
    // 只是「当前分类的可见切片」：切到空分类它就是 0，任何一次 load()（切班 onShow /
    // 一键已读失败重试 / 恢复 / 900ms 重试）都会据此把 loading 打成 true、筛选条消失；
    // 网络再失败连 failed 也为 true，正好复现「筛选条时不时显示 / 切换一下又不显示」。
    // _all 在 onLoad 命中缓存时就已同步注入，用它判定既正确又不闪骨架（M1/M5 状态语义）。
    const hasContent = !!((this._all || []).length);
    this.setData({ loading: !hasContent, failed: false });
    // 班级视角（2026-10-28）：带 classId 时后端只回该班归属的通知（超管任意活动班 /
    // 辅导员限绑定班，越权时后端静默回落成老口径，不会白屏）
    const vc = Number(this._viewClassId) || 0;
    api.msgList(vc ? { classId: vc } : {}, { toast: false })
      .then((list) => {
        if (this._staleGen(gen, scope)) return;
        this._retriedOnce = false;
        notice.write(list, vc);
        // 2026-11-29 方案2：不再推进 seen 游标（红点点开才消），角标只认 notice_msg_read
        this._all = notice.toItems(list);
        this._syncCounts();
        // 2026-12-22 方案3：先按主列表 ∪ 本机既有星标对账（不清软删恢复项），随后回收站回包再精确对账
        this._syncStars((this._all || []).map((x) => x.id).concat(noticeStar.readStars(wx, scope.cid, scope.demo)));
        // 列表整批换掉 → 堆叠从头算（不重置的话，旧的第几层会挂到新列表上）
        this._passed = 0;
        this._readKeep = {};   // 下拉刷新 / 切班重进 = 显式收敛，暂留的已读卡片在此移除
        const etLoad = emptyTextOf(this.data.keyword, this.data.onlyUnread, this.data.activeFilter, this.data.viewClassName, this._onlyStarred);
        const rowsLoad = withSwipe(this._visible(this.data.activeFilter, this.data.onlyUnread, this.data.keyword));
        this.setData(Object.assign({ loading: false, emptyTitle: etLoad.title, emptyDesc: etLoad.desc, list: rowsLoad },
          this._deriveSummary(rowsLoad, this.data.activeFilter, this.data.onlyUnread, this.data.keyword)), () => {
          // 渲染完再量：此时可能已经滚了一段，但首卡还没被钉住（_passed=0）→ 量得到自然位置
          this._measureStack(() => this._applyPile(this._lastScroll || 0));
        });
        this._loadRecycleCount();
        if (done) done();
      })
      .catch(() => {
        if (this._staleGen(gen, scope)) return;
        // media 带重依赖冷启动偶发超时（2026-09-25 用户见「通知没加载出来」）：
        // 无缓存内容时先静默重试一次，仍失败才亮错误态
        if (!hasContent && !this._retriedOnce) {
          this._retriedOnce = true;
          setTimeout(() => this.load(done), 900);
          return;
        }
        // 缓存已经有内容时，刷新失败不要把整页打回错误态
        this.setData({ loading: false, failed: !hasContent });
        if (done) done();
      });
  },

  onReload() { this.load(); },

  /** 确认收到（幂等，重复点不会出错） */
  onAck(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (this._acking) return;
    this._acking = true;
    api.msgRead(this._noticeArg(id), { loading: '处理中' })
      .then(() => {
        this._acking = false;
        util.toast('已确认收到');
        this._markRead(id);               // 同步内存缓存 + 全量视图 + 角标计数（三处同源）
      })
      .catch(() => { this._acking = false; });
  },

  /** 回执明细（2026-12-14）：点「已收到 x/y」开双段 bottom-sheet（未读 / 已读）。
   *  只读：后端 media.msgAckDetail 未部署或请求失败时静默降级 —— 用 msgList 已有的
   *  ackList（已确认人）填「已读」段，未读段留空，不弹错、不阻断列表。 */
  onAckDetail(e) {
    const id = Number(e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id) || 0;
    if (!id) return;
    const item = (this._all || []).find(x => Number(x.id) === id) || null;
    const title = (item && item.titleText) || '通知回执';
    // 先开面板并展示已读缓存（同源 ackList），再拉云端明细覆盖
    const keyed = (list) => (list || []).map((a, i) => ({ name: a.name, seq: a.seq || 0, key: 'a' + i }));
    const cachedAcked = keyed(item && item.ackList);
    this.setData({
      ackDetailShow: true, ackDetailId: id, ackDetailTitle: title,
      ackDetailTab: 'unacked', ackDetailLoading: true, ackDetailFull: false,
      ackDetailUnacked: [], ackDetailAcked: cachedAcked,
      ackDetailCanCopy: !!(item && item.canSeeAck),
      ackSearchKw: '', ackHasSearch: false, ackSearchHits: [], ackSearchCount: 0
    }, () => this._syncAckView());
    api.msgAckDetail(this._noticeArg(id), { toast: false })
      .then((r) => {
        if (!this.data.ackDetailShow || Number(this.data.ackDetailId) !== id) return;
        this.setData({
          ackDetailUnacked: keyed(r && r.unackedList),
          ackDetailAcked: (r && r.ackedList) ? keyed(r.ackedList) : cachedAcked,
          ackDetailLoading: false, ackDetailFull: true
        }, () => this._syncAckView());
      })
      .catch(() => {
        // 静默降级：保留已有 ackList，仅清加载态（接口未部署 / 网络失败都不打扰用户）
        // 缺未读名单时 ackDetailFull 保持 false，不标 allRead、不刷 100% 绿条
        if (this.data.ackDetailShow && Number(this.data.ackDetailId) === id) {
          this.setData({ ackDetailLoading: false, ackDetailFull: false }, () => this._syncAckView());
        }
      });
  },
  /** 只读派生：已读率进度 + 跨池搜索命中，绝不改 ackDetailUnacked/ackDetailAcked 与未读复制真源 */
  _syncAckView() {
    const u = this.data.ackDetailUnacked || [];
    const a = this.data.ackDetailAcked || [];
    const found = ackView.searchAckPools(u, a, this.data.ackSearchKw);
    // 仅完整回包才按双池算进度；加载中 / 降级缺未读名单时绝不把「已读 N / N」误刷成 100% 绿条
    const full = !!this.data.ackDetailFull;
    const prog = full ? ackView.ackProgress(a.length, u.length) : {
      pct: 0, allRead: false, acked: a.length, total: a.length,
      text: this.data.ackDetailLoading ? '回执加载中…' : ('已读 ' + a.length + ' 人（未读名单暂未加载）')
    };
    this.setData({
      ackProgressPct: prog.pct,
      ackProgressText: prog.text,
      ackProgressAllRead: prog.allRead,
      ackOverviewText: full ? ('已读 ' + prog.acked + ' / ' + prog.total + ' 人') : prog.text,
      ackSearchHits: found.hits,
      ackSearchCount: found.count,
      ackHasSearch: found.hasKw
    });
  },
  /** 跨池搜索输入：命中项合并未读/已读并标徽章（非空时覆盖双段展示） */
  onAckSearchInput(e) {
    this.setData({ ackSearchKw: String((e && e.detail && e.detail.value) || '') }, () => this._syncAckView());
  },
  /** 一键清空搜索（catchtap 防误触关闭弹层） */
  onAckSearchClear() {
    this.setData({ ackSearchKw: '', ackHasSearch: false, ackSearchHits: [], ackSearchCount: 0 }, () => this._syncAckView());
  },
  onAckDetailTab(e) {
    const tab = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.tab) === 'acked' ? 'acked' : 'unacked';
    if (tab !== this.data.ackDetailTab) this.setData({ ackDetailTab: tab });
  },
  onAckDetailClose() { this.setData({ ackDetailShow: false, ackDetailCanCopy: false, ackDetailFull: false, ackSearchKw: '', ackHasSearch: false, ackSearchHits: [], ackSearchCount: 0 }); },

  onUnreadCopy() {
    const id = Number(this.data.ackDetailId) || 0;
    const item = (this._all || []).find((x) => Number(x.id) === id) || null;
    if (!this.data.ackDetailCanCopy || !item || !item.canSeeAck) return;
    const text = unreadCopy.buildUnreadCopy(this.data.ackDetailUnacked, this.data.ackDetailTitle);
    if (!text) { util.toast('没有未读成员'); return; }
    wx.setClipboardData({
      data: text,
      success() { util.toast('未读名单已复制'); },
      fail() { util.toast('复制失败，请重试'); }
    });
  },

  /** 2026-12-29 方案2：复制回执未读 @提醒催办话术（与 onUnreadCopy 同源双权限复核） */
  onUnreadRemindCopy() {
    const id = Number(this.data.ackDetailId) || 0;
    const item = (this._all || []).find((x) => Number(x.id) === id) || null;
    if (!this.data.ackDetailCanCopy || !item || !item.canSeeAck) return;
    const text = unreadCopy.buildUnreadRemindCopy(this.data.ackDetailUnacked, this.data.ackDetailTitle);
    if (!text) { util.toast('没有未读成员'); return; }
    wx.setClipboardData({
      data: text,
      success() { util.toast('催办提醒已复制'); },
      fail() { util.toast('复制失败，请重试'); }
    });
  },

  /** 系统事件动作通知：调课后按当前游标重排值日 / 演讲（后端一次性消费） */
  onResync(e) {
    if (this._resyncing) return;
    const id = Number(e.currentTarget.dataset.id);
    const kind = String(e.currentTarget.dataset.kind || '');
    if (!id || !kind) return;
    this._resyncing = true;
    api.scheduleResync({ noticeId: id, kind }, { loading: '更新中' })
      .then(() => {
        this._resyncing = false;
        util.toast('排班已更新');
        this._markRead(id);               // 消费 claim 后同步已读（动作通知绝不由 onOpen 批量写）
      })
      .catch((err) => {
        this._resyncing = false;
        util.toast((err && err.errMsg) || '更新失败');
      });
  },

  /**
   * 删除自己收到的这条通知（软删除，仅对自己生效，不影响他人）
   * ----------------------------------------------------------------
   * v0.7.13 需求②：删除后卡片要「从卡片位置开始移动，沿曲线路径连到回收站图标，
   * 缩小、旋转后进入回收站」。所以这里是**动画与网络并行**：
   *   · 动画先起（点下去立刻有反馈，不等网络）；
   *   · Promise.all 等「动画播完」+「删除请求回来」两件事**都**完成，才把卡片从数据源摘掉；
   *   · 请求失败 → 把卡片飞回来（保留过渡，不是硬弹），提示重试。
   */
  /** 左滑点「删除」→ 先弹站内确认（1.0.8.85），确认后才飞入回收站 */
  onDelete(e) {
    const id = Number(e.currentTarget.dataset.id);
    const index = Number(e.currentTarget.dataset.index);
    if (!id || this._deleting) return;
    this.setData({ delShow: true, delId: id, delIndex: index });
  },
  onDeleteCancel() { this.setData({ delShow: false, delId: 0, delIndex: -1 }); },
  onDeleteConfirm() {
    const id = Number(this.data.delId);
    const index = Number(this.data.delIndex);
    this.setData({ delShow: false, delId: 0, delIndex: -1 });
    if (!id || index < 0 || this._deleting) return;
    this._doDelete(id, index);
  },
  _doDelete(id, index) {
    this._deleting = true;
    this._flyId = id;   // 飞行期间记下目标 id：切分类/换班会换掉整个 list，旧下标会失效
    const req = api.msgDelete(this._noticeArg(id), { toast: false });
    Promise.all([
      req,
      new Promise((resolve) => { this._flyToTrash(index, resolve); })
    ]).then(() => {
      this._deleting = false;
      this._flyId = null;
      if (this._openId === id) this._openId = null;
      if (Number(this.data.ackDetailId) === id) this.setData({ ackDetailShow: false, ackDetailCanCopy: false, ackDetailId: 0, ackDetailFull: false, ackSearchKw: '', ackHasSearch: false, ackSearchHits: [], ackSearchCount: 0 });
      notice.removeFromCache(id);       // 同步缓存，返回列表页它不会又冒出来
      // 2026-12-01：筛选栏未读数与角标同源，删掉未读后必须立刻重算（M1 同源多点漏改）。
      this._all = (this._all || []).filter((x) => x.id !== id);  // 全量视图也要摘掉，筛选切回来才不会复活
      this._syncCounts();
      // 只摘 data.list 这一条；其余卡保留 wrapStyle（含已堆好的层级），不再整体重建/清空 ——
      // 否则已堆叠的卡会先掉层再回弹，看得见地「闪一下」。
      // _passed 置 -1 强制重排：既按新下标重写层级，又让 _measureStack 不拿
      // 已钉住的 rect.top 去覆盖自然基准（sticky 的 rect.top 是假位置）。
      const next = this.data.list
        .filter((x) => x.id !== id);
      this._passed = -1;
      this.setData(Object.assign({
        list: next,
        recycleCount: (Number(this.data.recycleCount) || 0) + 1
      }, this._deriveSummary(next, this.data.activeFilter, this.data.onlyUnread, this.data.keyword)), () => {
        this._measureStack(() => this._applyPile(this._lastScroll || 0));
      });
      util.toast('已删除 · 可在回收站恢复');
    }).catch(() => {
      this._deleting = false;
      this._flyBack(index);
    });
  },

  /* ---------------- 飞入回收站（v0.7.13 需求②） ---------------- */

  /**
   * 让第 index 张卡片沿弧线飞向回收站图标，飞完回调 done。
   * 量不到位置（极端情况：节点还没渲染）就立刻回调 —— 宁可没有动画，也不能删不掉。
   */
  _flyToTrash(index, done) {
    this._measureFly(index, (dx, dy, h) => {
      if (dx === null) { done(); return; }
      const at = 'list[' + index + '].';
      // 列表可能在飞行途中被换掉（切分类/换班）—— 旧下标必须按 id 复核，
      // 否则下面的 patch 会打到别的卡上（静默，不报错）。
      const still = this.data.list[index] && this.data.list[index].id === this._flyId;
      if (!still) { done(); return; }
      // 外壳自然高度 = 卡高 + .nt-item 的 16rpx 间距。先钉住确定值，第二拍收到 0，
      // height 的过渡才会真的跑起来；下方卡片因此跟着飞行平滑上移，而不是飞完才跳。
      this._flyH = h + this._rpx(16);
      // 第 1 拍：只挂上过渡 class 与确定高度，**还没有任何位移** ——
      // 若把「过渡」和「目标位移」放在同一次 setData 里，元素的 before-change 样式里
      // 根本不存在 transition，浏览器不会起过渡，卡片会瞬移（踩过的坑，别合并成一次）。
      this.setData({
        [at + 'flying']: true,
        [at + 'wrapStyle']: 'z-index:60;height:' + this._flyH + 'px',
        [at + 'flyStyle']: 'transform:translateY(0px) scale(1) rotate(0deg);opacity:1'
      }, () => {
        const same = this.data.list[index] && this.data.list[index].id === this._flyId;
        if (!same) { done(); return; }
        // 第 2 拍：给目标位移 + 收拢高度 → 过渡真的跑起来（X 线性 + Y ease-in = 弧线）。
        // 外壳不设置裁切：飞行中的卡片必须能越出外壳，否则会被裁掉。
        this.setData({
          [at + 'wrapStyle']: 'z-index:60;height:0px;transform:translateX(' + dx + 'px)',
          [at + 'flyStyle']: 'transform:translateY(' + dy + 'px) scale(.14) rotate(26deg);opacity:0'
        });
        this.setData({ trashPulse: true });
        this._flyTimer = setTimeout(() => {
          this.setData({ trashPulse: false });
          done();
        }, FLY_MS);
      });
    });
  },

  /** 量「卡片中心 → 回收站图标中心」的位移（px）。量不到回调 (null, null) */
  _measureFly(index, cb) {
    const q = wx.createSelectorQuery();
    if (q.in) q.in(this);
    q.selectAll('.nt-card').boundingClientRect();
    q.select('.nt-trash').boundingClientRect();
    q.exec((res) => {
      const cards = (res && res[0]) || [];
      const trash = (res && res[1]) || null;
      const c = cards[index];
      if (!c || !trash || !trash.width) { cb(null, null, 0); return; }
      cb(
        (trash.left + trash.width / 2) - (c.left + c.width / 2),
        (trash.top + trash.height / 2) - (c.top + c.height / 2),
        c.height || 0       // 外壳收拢的起点高度（按真实卡高，换机型也对）
      );
    });
  },

  /** 删除失败：把卡片飞回原位（保留过渡，所以是「飞回来」而不是硬弹） */
  _flyBack(index) {
    const at = 'list[' + index + '].';
    const still = this.data.list[index] && this.data.list[index].id === this._flyId;
    if (!still) return;
    // 飞回时先把外壳高度还原，再让卡片飞回原位 ——
    // 若只清 transform 而高度还是 0，列表会永久留一个 0 高度的洞。
    this.setData({
      [at + 'wrapStyle']: 'z-index:60;height:' + this._flyH + 'px;transform:translateX(0px)',
      [at + 'flyStyle']: 'transform:translateY(0px) scale(1) rotate(0deg);opacity:1'
    });
    util.toast('删除失败，请重试');
    this._flyTimer = setTimeout(() => {
      if (this.data.list[index] && this.data.list[index].id === this._flyId) {
        this.setData({ [at + 'flying']: false, [at + 'wrapStyle']: '', [at + 'flyStyle']: '' });
      }
      this._flyId = null;
    }, FLY_MS);
  },

  /* ---------------- 回收站：查看 + 恢复（v0.7.13 需求②） ---------------- */

  onTrashOpen() {
    this.setData({ recycleShow: true });
    api.msgRecycleList({}, { toast: false })
      .then((list) => {
        this.setData({ recycleList: notice.toItems(list), recycleCount: (list || []).length });
      })
      .catch(() => {});
  },

  onTrashClose() { this.setData({ recycleShow: false }); },

  /** 恢复一条：删掉 notice_msg_delete 那一行，主列表随之重新拉一次 */
  onRestore(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (this._restoring) return;
    this._restoring = true;
    api.msgRestore({ noticeId: id }, { loading: '恢复中' })
      .then(() => {
        this._restoring = false;
        util.toast('已恢复');
        const left = (this.data.recycleList || []).filter((x) => x.id !== id);
        this.setData({ recycleList: left, recycleCount: left.length });
        this.load();   // 它已经不在「已删除」过滤里了 → 主列表要重新拉，否则恢复完看不见
      })
      .catch(() => { this._restoring = false; });
  },

  /** 进页面时把回收站条数取回来（让右下角垃圾桶能显示角标，否则用户不知道有东西可回收）；
   *  2026-12-22 方案3：顺带用「全量通知 ∪ 回收站」ID 并集对本机星标精确对账——
   *  软删进回收站再恢复仍保留星标，彻底清空 / 已不存在的过期 ID 自动清理（M3）。 */
  _loadRecycleCount() {
    const gen = this._loadGen || 0;
    const scope = this._starScope();
    api.msgRecycleList({}, { toast: false })
      .then((list) => {
        if (this._staleGen(gen, scope)) return;
        this.setData({ recycleCount: (list || []).length });
        const ids = (this._all || []).map((x) => x.id).concat((list || []).map((x) => x.id));
        this._syncStars(ids);
        if (this._onlyStarred) {
          const rows = withSwipe(this._visible(this.data.activeFilter, this.data.onlyUnread, this.data.keyword));
          this.setData(Object.assign({ list: rows }, this._deriveSummary(rows, this.data.activeFilter, this.data.onlyUnread, this.data.keyword)), () => this._restackSoon());
        }
      })
      .catch((e) => { console.warn('[notice] 回收站条数加载失败', e && e.message ? e.message : e); });
  },

  /**
   * 清空回收站（v0.7.16 需求⑤）：删掉我自己全部软删行 —— 彻底移除、不可再恢复。
   * 与逐条「恢复」不同，这里没有后悔药，所以二次确认里把后果写明白。
   */
  onRecycleClear() {
    const n = Number(this.data.recycleCount) || 0;
    if (!n) return;
    util.confirm(
      '将彻底移除回收站里的 ' + n + ' 条通知，之后不能再恢复。确定清空？',
      '清空回收站'
    ).then((ok) => {
      if (!ok) return;
      api.msgRecycleClear({}, { loading: '清空中' })
        .then((r) => {
          this.setData({ recycleList: [], recycleCount: 0 });
          // 清空回收站后已彻底删除的星标 ID 再无恢复可能，按当前域对账清理（M3）
          this._syncStars((this._all || []).map((x) => x.id));
          if (this._onlyStarred) {
            const rows = withSwipe(this._visible(this.data.activeFilter, this.data.onlyUnread, this.data.keyword));
            this.setData(Object.assign({ list: rows }, this._deriveSummary(rows, this.data.activeFilter, this.data.onlyUnread, this.data.keyword)), () => this._restackSoon());
          }
          util.toast('已清空 ' + ((r && r.cleared) || n) + ' 条');
        })
        .catch(() => {});
    });
  },

  /* ---------------- 卡片堆叠（v0.7.13 需求③） ---------------- */

  /** rpx → px（sticky 的判定线要用 px 跟 scrollTop 比） */
  _rpx(v) { return v * this._winW() / 750; },

  /**
   * 量出每张卡在**文档里**的顶端位置。
   * ⚠️ 不能直接拿 rect.top + scrollTop：已经钉住（sticky）的卡片，rect.top 是它
   *    被钉住的位置，不是自然位置 —— 滚一段再量就会把整条基准线算歪。
   *    所以只在「一张都还没钉住」时记录首卡的自然位置（_baseTop），
   *    之后一律用「上一张的位置 + 上一张的高度 + 间距」往下推 ——
   *    高度不受 sticky 影响，这样即使正在堆叠 / 刚展开某张卡（高度变了）也量得准。
   */
  _measureStack(after) {
    const q = wx.createSelectorQuery();
    if (q.in) q.in(this);
    q.selectAll('.nt-wrap').boundingClientRect();
    q.selectViewport().scrollOffset();
    q.exec((res) => {
      const rects = (res && res[0]) || [];
      const st = Number((res && res[1] && res[1].scrollTop) || 0);
      // 2026-12-01：量到真实滚动位置就回写，after 里的 _applyPile 才不会拿旧值误判越线钉住。
      this._lastScroll = st;
      if (!rects.length) { this._tops = null; if (after) after(); return; }
      if (!this._passed) this._baseTop = rects[0].top + st;   // 首卡自然位置（此时它没被钉住）
      const gap = this._rpx(16);   // .nt-item 的 margin-top
      const tops = [];
      let acc = this._baseTop || 0;
      for (let i = 0; i < rects.length; i += 1) {
        tops[i] = acc;
        acc += (rects[i].height || 0) + gap;
      }
      this._tops = tops;
      if (after) after();
    });
  },

  /**
   * 按当前滚动位置重算「谁在堆里、第几层」。
   * 只有**堆的张数变了**才 setData（滚动过程中绝大多数帧都是空操作，
   * 否则每帧一次 setData 会把滚动拖垮）。
   */
  _applyPile(scrollTop) {
    const list = this.data.list || [];
    const tops = this._tops;
    if (!tops || tops.length !== list.length) return;
    /* 2026-11-30 用户口径（二次修正）：最新卡贴顶、依次向下错开、**视觉上最多 3 张**；
       三张后剩下的也继续入堆（滑动窗口 from = passed - MAX_STACK 随滚动自然前进），
       不靠刷新触发、不整批重建（沿用下面的增量 patch）。
       1.0.9.10 的「堆满锁定 + 刷新解锁」是过度纠正，本版撤销。 */
    const st = Number(scrollTop) || 0;
    let passed = 0;
    if (list.length > STACK_MIN) {
      const line = st + this._rpx(STACK_TOP_RPX);
      while (passed < tops.length && tops[passed] <= line) passed += 1;
    }
    if (passed === this._passed) return;
    this._passed = passed;

    const patch = {};
    const from = Math.max(0, passed - MAX_STACK);
    for (let i = 0; i < list.length; i += 1) {
      if (list[i].flying) continue;                     // 正在飞向回收站的卡片不参与
      const was = String(list[i].wrapStyle || '').indexOf('sticky') >= 0;
      if (i >= from && i < passed) {
        const d = passed - 1 - i;                       // 0 = 最上面那层
        patch['list[' + i + '].wrapStyle'] =
          'position:sticky;top:' + (STACK_TOP_RPX + d * STACK_STEP_RPX) + 'rpx'
          + ';z-index:' + (STACK_Z_BASE + MAX_STACK - d)
          + ';transform:scale(' + (1 - d * STACK_SCALE).toFixed(3) + ')'
          + ';transform-origin:50% 0;opacity:' + (1 - d * STACK_DIM).toFixed(2);
      } else if (was) {
        patch['list[' + i + '].wrapStyle'] = '';
      }
    }
    if (Object.keys(patch).length) this.setData(patch);
  },

  /** 卡片高度变了（展开 / 收起正文）→ 等动画播完再量一次，否则堆叠会错位 */
  _restackSoon() {
    clearTimeout(this._stackTimer);
    this._stackTimer = setTimeout(() => { this._restack(); }, FOLD_MS + 30);
  },

  /** 重新量卡片位置并按当前滚动位置重算堆叠（_passed 不变时 _applyPile 会自己空转） */
  _restack() {
    // 空分类没有 .nt-wrap，_measureStack 会把 _tops 置 null；此刻直接清状态返回，
    // 不能靠下一行短路 —— 否则切回非空分类时 _tops 仍是 null，堆叠永久失效（2026-12-01）。
    if (!(this.data.list && this.data.list.length)) {
      this._tops = null;
      this._passed = 0;
      return;
    }
    this._measureStack(() => this._applyPile(this._lastScroll || 0));
  },

  onPageScroll(e) {
    const st = Number(e.scrollTop) || 0;
    this._lastScroll = st;
    this._applyPile(st);
  },

  /**
   * 展开 / 收起正文（需求⑥：只有估算超过 3 行的通知才渲染这个按钮）
   * ----------------------------------------------------------------
   * v0.7.13 要求「高度和文字**同步**展开、下方内容自然下移」，所以不能再像第一版那样
   * 只切一个 class（line-clamp 一摘，高度瞬间跳到位，下面整块跟着弹一下）。
   * 现在的做法是**测出真实高度再过渡过去**：
   *   ① 先摘掉 line-clamp（内容恢复自然高度）—— 此刻 max-height 仍是折叠值，视觉零变化；
   *   ② 量出内容真实高度（px → rpx）；
   *   ③ 把 max-height 从折叠值过渡到实测值 —— 高度连续变化，文字被连续「揭开」，
   *      卡片下面的「确认收到 / 回执 / 下一条通知」自然跟着下移。
   * 收起反向同理，等动画播完再把 line-clamp 挂回去（省略号回来）——
   * **提前挂回去会让内容高度被钉死在 3 行，收起动画直接消失**（这是踩过的坑，别回退）。
   *
   * ⚠️ 全程只改这一项的标量字段（路径 setData），**绝不重建 list 数组** ——
   *    数组重建会替换卡片内的节点，子元素 tap 随之丢失（同左滑卡片「按钮全失效」的坑）
   */
  onToggleFold(e) {
    const index = Number(e.currentTarget.dataset.index);
    const item = this.data.list[index];
    if (!item || !item.fold) return;
    if (item.expanded) this._collapseFold(index);
    else this._expandFold(index);
  },

  /** 展开：摘 clamp → 量高度 → 过渡过去 */
  _expandFold(index) {
    // ① 摘掉 line-clamp（max-height 还是折叠值，所以这一步看不到任何变化）
    this.setData({ ['list[' + index + '].clamped']: false }, () => {
      this._measureBody(index, (rpx) => {
        const patch = { ['list[' + index + '].expanded']: true };
        // 量不到（极端情况：节点还没渲染 / 基础库异常）就退化成「直接展开」，
        // 宁可没动画，也不能把正文卡在 3 行里出不来
        if (rpx) patch['list[' + index + '].bodyH'] = rpx;
        this.setData(patch);
        this._restackSoon();
      });
    });
  },

  /** 收起：高度过渡回折叠值，动画结束后再把 line-clamp 挂回去 */
  _collapseFold(index) {
    this.setData({
      ['list[' + index + '].bodyH']: notice.FOLD_H_RPX,
      ['list[' + index + '].expanded']: false
    });
    this._clampTimers = this._clampTimers || {};
    clearTimeout(this._clampTimers[index]);
    this._clampTimers[index] = setTimeout(() => {
      this.setData({ ['list[' + index + '].clamped']: true });
      this._restack();     // 收起后卡片变矮，堆叠位置要重新量
    }, FOLD_MS);
  },

  /**
   * 量第 index 条正文的**自然高度**（px → rpx，带 4rpx 余量防末行被切半个像素）。
   * 用 selectAll + 下标取值，避免为了「能选中某一条」去拼动态 class
   * （`class="nt-c-{{item.id}}"` 会被 check-wxss 判成「用了但没定义的 class」）。
   */
  _measureBody(index, cb) {
    const q = wx.createSelectorQuery();
    if (q.in) q.in(this);
    q.selectAll('.nt-content').boundingClientRect();
    q.exec((res) => {
      const rects = (res && res[0]) || [];
      const r = rects[index];
      const h = r && r.height;
      if (!h) { cb(0); return; }
      cb(Math.ceil(h * 750 / this._winW()) + 4);
    });
  },

  /** 屏幕宽度（rpx ↔ px 换算用；拿不到时按 375 兜底，只影响动画终值的 1~2rpx） */
  _winW() {
    if (this.__winW) return this.__winW;
    let w = 0;
    try {
      const info = (wx.getWindowInfo && wx.getWindowInfo()) || wx.getSystemInfoSync();
      w = Number(info && info.windowWidth) || 0;
    } catch (e) { w = 0; }
    this.__winW = w || 375;
    return this.__winW;
  },

  onUnload() {
    this._destroyed = true;
    theme.unmount(this);   // 深色模式（C-4）：摘掉主题订阅
    clearTimeout(this._kwTimer);   // 2026-12-07：页面销毁后不再回调 setData
    const t = this._clampTimers || {};
    Object.keys(t).forEach((k) => clearTimeout(t[k]));
    this._clampTimers = {};
    clearTimeout(this._flyTimer);   // 飞入动画的收尾定时器（页面已销毁还 setData 会报错）
    clearTimeout(this._stackTimer); // 展开正文后重新量高度的定时器
    clearTimeout(this._viewerTimer); // 图片查看器关闭动画的收尾定时器
    this._vSwipe = null; // 2027-01-02 方案2：查看器手势态与列表左滑 _swipe 严格隔离
  },

  /* ---------------- 左滑手势（露出删除区） ---------------- */
  onSwipeStart(e) {
    const t = e.touches[0];
    const id = Number(e.currentTarget.dataset.id);
    const index = Number(e.currentTarget.dataset.index);
    // 先收起其它已展开的卡片
    if (this._openId && this._openId !== id) {
      const i = (this.data.list || []).findIndex(x => x.id === this._openId);
      if (i >= 0) this.setData({ ['list[' + i + '].offset']: 0, ['list[' + i + '].swiping']: false });
      this._openId = null;
    }
    const item = this.data.list[index];
    this._swipe = {
      id, index,
      startX: t.clientX,
      startY: t.clientY,
      startOffset: (item && item.offset) || 0
    };
    if (item) this.setData({ ['list[' + index + '].swiping']: true });
  },

  onSwipeMove(e) {
    if (!this._swipe) return;
    const t = e.touches[0];
    const dx = t.clientX - this._swipe.startX;
    const dy = t.clientY - this._swipe.startY;
    // 纵向为主时交给页面滚动，不处理；只有横向滑动才移动卡片
    if (Math.abs(dx) < Math.abs(dy)) return;
    let offset = this._swipe.startOffset + dx;
    if (offset > 0) offset = 0;
    if (offset < -BTN_WIDTH) offset = -BTN_WIDTH;
    this.setData({ ['list[' + this._swipe.index + '].offset']: offset });
  },

  onSwipeEnd() {
    if (!this._swipe) return;
    const s = this._swipe;
    this._swipe = null;
    const item = this.data.list[s.index];
    const offset = (item && item.offset) || 0;
    let target = 0;
    // 滑过一半就吸附展开，否则回弹收起
    if (offset <= -BTN_WIDTH / 2) {
      target = -BTN_WIDTH;
      this._openId = s.id;
    } else {
      target = 0;
      if (this._openId === s.id) this._openId = null;
    }
    this.setData({
      ['list[' + s.index + '].swiping']: false,
      ['list[' + s.index + '].offset']: target
    });
  },

  /**
   * 在线文档链接（业务域名配不了第三方域名 —— 校验文件要放到对方域名根目录）：
   * - docs.qq.com（腾讯文档）→ 跳「腾讯文档」小程序，可直达该文档；
   * - kdocs.cn（金山文档/WPS）→ **不跳小程序**。金山文档小程序没有「直达指定文档」的
   *   公开路径（官方只开放 OAuth 授权页），且其「最近」列表只显示用户自己打开过的文档 ——
   *   接收同学没打开过这篇文档，跳过去也找不到。改为复制链接 + 弹窗引导：
   *   粘贴发给文件传输助手/好友后点开（微信内可直接看），或用浏览器打开；
   * - 其它 https 域名 → 内置 web-view（需已配置业务域名，失败页有复制兜底）。
   */
  onLink(e) {
    const url = String(e.currentTarget.dataset.url || '');
    if (!url) return;
    if (/^https:\/\/docs\.qq\.com\//i.test(url)) {
      wx.navigateToMiniProgram({
        appId: '<TENCENT_DOCS_APPID>', // 腾讯文档小程序
        path: 'pages/detail/detail?url=' + encodeURIComponent(url),
        fail: (r) => {
          if (/cancel/i.test(String((r && r.errMsg) || ''))) return; // 用户点了取消
          this._copyLink(url);
        }
      });
      return;
    }
    if (/^https:\/\/(www\.)?kdocs\.cn\//i.test(url)) {
      wx.setClipboardData({
        data: url,
        success: () => {
          wx.showModal({
            title: '金山文档链接',
            content: '金山文档暂不支持在小程序内直接打开，链接已复制。可粘贴发给文件传输助手或好友后点开，也可以在浏览器中打开。',
            showCancel: false,
            confirmText: '知道了'
          });
        }
      });
      return;
    }
    wx.navigateTo({ url: '/pkg-affairs/webview/index?url=' + encodeURIComponent(url) });
  },

  /** 跳转失败（非用户取消）时的兜底：复制链接到浏览器打开 */
  _copyLink(url) {
    wx.setClipboardData({ data: url, success: () => util.toast('已复制链接，可在浏览器打开') });
  },

  /** 开启微信服务通知（一次性订阅，点一次得 1 条额度） */
  onRemind() {
    if (this.data.remindOn) { util.toast('已开启'); return; }
    if (!subscribe.noticeReady()) {
      util.toast('通知提醒待模板上线');
      return;
    }
    subscribe.requestNotice().then((r) => {
      if (!r.ok) { util.toast('未授权订阅消息，可稍后重试'); return; }
      wx.setStorageSync('noticeRemindOn', 1);
      util.toast('已开启通知提醒');
      this._refreshSubTip();  // 已开启 → 顶部提示条整行隐藏
    });
  },

  /**
   * 清空全部历史通知（仅超管）：删除所有通知与回执记录、不可恢复。
   * 用于清理开发期发的测试通知；配合「绑定后才显示」口径双保险。
   */
  onClearAll() {
    wx.showModal({
      title: '清空全部通知？',
      content: '将删除所有通知及回执记录，对全班生效且不可恢复。用于清理测试数据，请确认。',
      confirmText: '清空',
      confirmColor: '#F53F3F',
      success: (res) => {
        if (!res.confirm) return;
        api.clearNotices({ confirm: true }, { loading: '清空中' })
          .then((r) => {
            util.toast('已清空 ' + ((r && r.cleared) || 0) + ' 条通知');
            this.load();
          })
          .catch(() => {});
      }
    });
  },

  /* ---------------- 图片查看器（v0.7.14，截图②） ---------------- */

  /** 点缩略图：量出它在视口里的真实位置，作为 shared-element 动画的起点 */
  onViewImages(e) {
    const nid = Number(e.currentTarget.dataset.nid);
    const i = Number(e.currentTarget.dataset.i);
    const card = (this.data.list || []).find(x => x.id === nid);
    if (!card || !(card.images || []).length) return;
    const q = wx.createSelectorQuery();
    q.select('#nimg-' + nid + '-' + i).boundingClientRect();
    q.exec((res) => {
      const r = (res && res[0]) || null;
      if (!r || !r.width) { this._openViewer(card.images, i, null); return; }
      this._openViewer(card.images, i, { left: r.left, top: r.top, w: r.width, h: r.height });
    });
  },

  /** 屏幕可用尺寸（px），用于把图片放大到「居中、留边、不超过 85% 屏高」 */
  _screen() {
    let w = 375, h = 667;
    try {
      const info = (wx.getWindowInfo && wx.getWindowInfo()) || wx.getSystemInfoSync();
      w = Number(info && info.windowWidth) || w;
      h = Number(info && info.windowHeight) || h;
    } catch (e) {}
    return { w, h };
  },

  /** 计算全屏目标矩形（px，视口坐标） */
  _viewerTarget(from) {
    const s = this._screen();
    const margin = 24 * s.w / 750;
    const tw = s.w - 2 * margin;
    const aspect = (from && from.h && from.w) ? (from.h / from.w) : 1;
    let th = tw * aspect;
    const maxH = s.h * 0.85;
    if (th > maxH) th = maxH;
    return { left: (s.w - tw) / 2, top: (s.h - th) / 2, w: tw, h: th };
  },

  /**
   * 打开查看器。from = 缩略图视口矩形（null 表示量不到，降级为「直接全屏、无过渡」）。
   * 分两拍 setData：第 1 拍把移动层瞬移贴到缩略图位置（viewerAnim=false，无过渡），
   * 第 2 拍（下一帧）挂 anim 并给目标值 → 过渡真的跑起来。两拍合并成一次会瞬移（踩过的坑）。
   */
  _openViewer(images, index, from) {
    this._vSwipe = null;
    if (!from || !from.w) {
      const t = this._viewerTarget(null);
      this.setData({
        viewerShow: true, viewerImages: images, viewerIndex: index, viewerFrom: null,
        viewerAnim: false, viewerBg: 1, viewerPageText: viewerUtil.pageText(index, (images || []).length),
        viewerStyle: 'position:fixed;left:' + t.left + 'px;top:' + t.top + 'px;width:' + t.w + 'px;height:' + t.h + 'px;'
      });
      return;
    }
    this._viewerFrom = from;   // 关闭时缩回到这个位置（查看期间已用 page-meta 锁滚动，位置不会漂）
    this.setData({
      viewerShow: true, viewerImages: images, viewerIndex: index, viewerFrom: from,
      viewerAnim: false, viewerBg: 0, viewerPageText: viewerUtil.pageText(index, (images || []).length),
      viewerStyle: 'position:fixed;left:' + from.left + 'px;top:' + from.top + 'px;width:' + from.w + 'px;height:' + from.h + 'px;'
    }, () => {
      const t = this._viewerTarget(from);
      this.setData({
        viewerAnim: true, viewerBg: 1,
        viewerStyle: 'position:fixed;left:' + t.left + 'px;top:' + t.top + 'px;width:' + t.w + 'px;height:' + t.h + 'px;'
      });
    });
  },

  /** 关闭：反向缩回缩略图位置，背景淡出，动画播完再摘掉整个查看器 */
  onViewerClose() {
    this._vSwipe = null;
    if (!this.data.viewerShow) return;
    const from = this._viewerFrom || this.data.viewerFrom;
    if (!from || !from.w) { this.setData({ viewerShow: false }); return; }
    this.setData({
      viewerAnim: true, viewerBg: 0,
      viewerStyle: 'position:fixed;left:' + from.left + 'px;top:' + from.top + 'px;width:' + from.w + 'px;height:' + from.h + 'px;'
    });
    clearTimeout(this._viewerTimer);
    this._viewerTimer = setTimeout(() => this.setData({ viewerShow: false }), 300);
  },

  /** 多图时切换上一张（钳制在范围内） */
  onViewerPrev() {
    const n = this.data.viewerImages.length;
    if (n < 2) return;
    let i = this.data.viewerIndex - 1;
    if (i < 0) i = n - 1;
    this.setData({ viewerIndex: i, viewerPageText: viewerUtil.pageText(i, n) });
  },

  /** 多图时切换下一张 */
  onViewerNext() {
    const n = this.data.viewerImages.length;
    if (n < 2) return;
    let i = this.data.viewerIndex + 1;
    if (i >= n) i = 0;
    this.setData({ viewerIndex: i, viewerPageText: viewerUtil.pageText(i, n) });
  },

  /* 2027-01-02 方案2：独立手势态 _vSwipe（与列表卡片左滑 _swipe 严格隔离） */
  onViewerSwipeStart(e) {
    const t = e && e.touches && e.touches[0];
    if (!t) { this._vSwipe = null; return; }
    this._vSwipe = { x: Number(t.clientX) || 0, y: Number(t.clientY) || 0 };
  },

  onViewerSwipeEnd(e) {
    const s = this._vSwipe;
    this._vSwipe = null;
    if (!s || !this.data.viewerShow) return;
    const t = e && e.changedTouches && e.changedTouches[0];
    if (!t) return;
    const dir = viewerUtil.swipeDirection(s, { x: Number(t.clientX) || 0, y: Number(t.clientY) || 0 }, this.data.viewerImages.length);
    if (dir === 'prev') this.onViewerPrev();
    else if (dir === 'next') this.onViewerNext();
  },

  /** 底部「原图缩放 / 保存」：唤起微信原生原图预览（失败 console.error + 友好 toast，禁空 catch） */
  onViewerNative() {
    const urls = viewerUtil.nativeUrls(this.data.viewerImages);
    const cur = viewerUtil.nativeCurrentUrl(this.data.viewerImages, this.data.viewerIndex);
    if (!cur || urls.indexOf(cur) < 0) { util.toast('暂无可查看的原图'); return; }
    try {
      Promise.resolve(wx.previewImage({ current: cur, urls })).catch((err) => {
        console.error('[notice] previewImage 失败', err);
        util.toast('原图打开失败，请长按图片保存');
      });
    } catch (err) {
      console.error('[notice] previewImage 同步异常', err);
      util.toast('原图打开失败，请长按图片保存');
    }
  }
});
