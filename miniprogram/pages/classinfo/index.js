/**
 * P5 · 信息（Tab 5）
 * ------------------------------------------------------------
 * 老师建议：底部导航新增独立的「班级信息」分类，先罗列成员 / 课表 / 班费 /
 * 通知 / 文档（框架图式层级），完善导航。
 * 本页是**聚合页**而非从零做：根「班级概况」展示班级名 + 成员统计，
 * 下面 4 个子卡分别跳到已有模块（成员=roster / 班费=fee(独立页) /
 * 通知=notice；文档不在班级信息内）。
 *
 * ⚠️「课程表」子卡已于 2026-10-28 下线（用户要求）：它走的是
 *    `wx.switchTab('/pages/timetable/index')` —— 切到底部导航本来就有的第二个 tab，
 *    用户点完画面还是原来那个页面，等于一个「什么都不发生」的按钮。
 *    课表入口保留在底部 tabBar，删掉这里的重复入口不会让人找不到课表。
 */
const api = require('../../utils/api');
const util = require('../../utils/util');
const pageAnim = require('../../utils/page-anim');
const theme = require('../../utils/theme');
const mem = require('../../utils/mem');
const notice = require('../../utils/notice');
/** 2026-12-12：倒数日 7 天临近分层单一真源（classinfo 与首页共用） */
const countdownProximity = require('../../utils/countdown-proximity');

/** 班级概况这类低频变化的数据：Tab 切回 / 短间隔重进时，新鲜窗口内不打接口（与首页 STALE_MS 同源）。 */
const STALE_MS = 20000;

Page({
  data: {
    /* 首帧主题：同步注入，不等 onLoad 的异步 setData（深色模式不闪浅色） */
    tClass: theme.rootClass(),
    statusBarHeight: 20,
    /** Tab 入场动画序号：0 = 还没进过（播完整版），之后在 1 / 2 之间轮换（轻量版） */
    animSeq: 0,
    /** 入场动画就绪标记：false = 根节点挂 pa-hold（块透明），等首屏身份 + 数据就绪再统一开播 */
    paReady: false,
    /** Tab 转场方向类（v1.0.9.83）：pa-dir-l / pa-dir-r，由 page-anim 从底栏交接取得 */
    paDir: 'pa-dir-l',
    loading: true,
    profile: null,
    className: '',
    /** 成员统计（api.memberStats）：{ total, groupA, groupB } */
    stats: null,
    /** 班费余额（api.feeSummary.class.balance = total − 已消费）；拿不到 → null */
    feeBalance: null,
    /** 通知入口未读角标（与首页角标共用 utils/notice 的按班缓存） */
    noticeUnacked: 0,
    /**
     * 「班级管理」入口是否可见（2026-10-28 补）：
     * 首页精简后这个入口在首页消失，改挂到本页「班级概况」卡右上角。
     * 口径与旧首页 canViewClass 完全一致：**仅超管 / 辅导员**，普通成员和班委都看不到
     * （班级是全局资产，不该让班委随手改）。
     */
    canManageClass: false,
    /* ---------------- 教职工切班（2026-10-28 需求） ----------------
     * 一个辅导员带多个班，以前只能进「班级成员」「班费」各自切，班级信息页却永远
     * 钉在主班 —— 在 A 班看到的人数/班费其实都是 B 班的，容易误判。
     * 现在切班收口到本页：切完班名、总人数/A/B、班费金额一起变，点进子页面也带着走。
     *
     * 数据来源 class.list：对辅导员后端只返回 staff_class 绑定的班（class/index.js
     * 的 isCounselorNow 分支），所以这份列表天然就是「他有权看的全部班级」。
     */
    /** 可切换的班级 [{ id, name }]，只对超管 / 辅导员有意义；普通成员恒为空 */
    classChips: [],
    /** 当前查看的班级 id；0 = 没有可切换的班，两个接口由后端解析成本班 */
    viewClassId: 0,
    /** 是否教职工（超管 / 辅导员）。普通成员只有自己一个班，不显示切班入口 */
    isStaff: false,
    /**
     * 请假能力位（2026-11-01 请假 v3）：
     *   canApply   —— 本人可提交请假申请。普通成员（含班委，非教职工）都算，教职工走别通道。
     *   canApprove —— 有审批他人申请的权限（班长 / 副班长 / 超管），来自 auth.login 的 canApprove。
     */
    canApply: false,
    canApprove: false,
    /** 待我审批的请假条数（审批卡角标）；非审批人恒为 0 */
    pendingCount: 0,
    /** 当前看的是不是「非本人主班」—— 通知卡据此置灰（它跟不过去，见 onOpen 注释） */
    isOtherClass: false,
    /**
     * 班级大标题的字号（rpx，2026-11-14 用户要求「居中、自适应、保证一行显示完」）。
     * 由 _nameFont() 按班名字数算，wxml 用内联 style 绑到 .ci-hero-name。
     * WXSS 里不能表达「字多就缩」，所以必须算在 JS 里。
     */
    nameFont: 44,
    /* 班级选择弹层的 classSheetShow / clsSheetH 已于 2026-11-14 随 bottom-sheet 删除 ——
     * 切班统一走 class-picker 下拉（组件内部管开合，页面不再持状态）。 */
    /* 2026-12-07 方案一：倒数日卡恢复（12-03 曾被「小工具」替换，本人拍板恢复并补编辑/分层）。
     * 后端倒数日接口与 countdown_event 表原样保留，只在本页做展示层分组。 */
    countdowns: [],        // 全量（含过期），仅供编辑/删除按 id 查找
    cdActive: [],          // diff >= 0，按日期升序；near=true 表示 7 天内临近
    cdExpired: [],         // diff < 0，按日期倒序沉底
    cdExpiredOpen: false,  // 过期折叠：仅页内态，不落 storage，切号/重进不残留（M5）
    cdSheetShow: false,
    cdEditId: 0,           // 0=新增，>0=编辑
    cdName: '',
    cdDate: '',
    /** 2026-12-15 方案2：倒数日校园高频节点胶囊（静态文案，点击回填 cdName） */
    cdPills: ['期末考试', '教资考试', '四六级', '放假', '答辩', '班会'],
    cdDelShow: false,
    cdDelId: 0,
    cdDelName: ''
  },

  onLoad() {
    const app = getApp();
    theme.mount(this);   // 深色模式：挂 t-light / t-dark 到本页根节点
    this.setData({ statusBarHeight: (app && app.globalData && app.globalData.statusBarHeight) || 20 });
  },

  onUnload() {
    this._unloaded = true;
    theme.unmount(this);   // 深色模式：摘掉主题订阅
  },

  onShow() {
    const app = getApp();
    // 第 5 个 tab：把底部导航的选中态同步到「信息」
    if (app && app.setTabBar) app.setTabBar(2);
    // 就绪后统一播入场动画（v0.7.31：等身份 + 首屏数据，或 READY_MS 兜底）
    pageAnim.playReady(this, app);
    this.load();
    this.loadCountdowns();
    // 无缓存冷启动（authChecked === false）：等登录就绪后补刷身份、chips 与待审批计数，
    // 与 home/duty/timetable/mine 四个 Tab 页同源（M1/M5）
    if (!this._readyBound && app && app.globalData && app.globalData.authChecked === false && typeof app.ready === 'function') {
      this._readyBound = true;
      // app.ready() 是无参 Promise 方法（与 home/mine/duty 等 11 处同源，M1/M3）
      app.ready().then(() => { if (!this._unloaded) this.load(); })
        .catch((e) => console.error('[classinfo] app.ready failed', e && e.stack ? e.stack : e));
    }
  },

  load() {
    const app = getApp();
    const p = (app && app.globalData && app.globalData.profile) || null;
    // 「班级管理」入口可见性 + 切班能力：同一口径（与后端 guard.isSuper / isCounselor 一致）
    const isSuperNow = !!(app && app.isSuper && app.isSuper());
    const isCounselorNow = !!(p && p.groupTag === 'X');
    const isStaff = isSuperNow || isCounselorNow;
    this.setData({ profile: p, canManageClass: isStaff, isStaff });
    // 请假能力位（v3）：普通成员（含班委）本人可提交申请；审批权看 auth.login 下发的 canApprove。
    // ⚠️ 用 app.canApprove() 而不是本地比对 position：与后端 isLeaveApprover 单一真源，不会漂移。
    const canApprove = !!(app && app.canApprove && app.canApprove());
    const canApply = !isStaff;
    this.setData({ canApply, canApprove });
    if (canApprove) this._loadPending();

    /* 教职工：可切换多个班。classList 仍然必要（要知道「他到底能看哪几个班」），
     * 但**不再让统计等它** —— 顺序与取舍见分支内说明。 */
    if (isStaff) {
      /* 教职工路径（2026-10-29 重构）：统计**先**出数，不等 classList。
       *
       * 原来这条路径是串行的：classList（查我能看哪几个班）→ 才拉 memberStats / feeSummary。
       * 云函数冷启动时每次调用 2~3s，串起来就是实测的「6 秒以上」——而班级概况的三个数字
       * 根本不依赖班名，白白被堵住。现在先用「当前已知班级」出数，chips 解析完若选中班
       * 不同再补拉一次（_loadClassData 有同班去重，重复 cid 不会打第二次）。
       *
       * 同时修掉「未绑定班级」：classList 失败（超时 / 返回体异常）时旧代码走进
       * `_applyClass(0, [])`，把班名清成空串 ⇒ 页面一边显示真实人数、一边显示「未绑定班级」，
       * 自相矛盾。现在失败只记录、不清空，并重试一次。 */
      const own = Number((p && p.classId) || 0);
      this._loadClassData(Number(this.data.viewClassId) || 0);   // 先出 overview 数字

      /* 教职工可切换班级列表：低频变化，新鲜窗口内直接复用内存缓存（不重拉）。 */
      const listKey = mem.keys.classList();
      const cachedList = mem.read(listKey);
      const now = Date.now();
      if (cachedList && this._lastListLoad && now - this._lastListLoad < STALE_MS && this.data.classChips.length) {
        /* 命中缓存也要走一遍 keep / sel 选择逻辑：keep 分支一旦被删，缓存命中这条路径同样会把
         * 班级弹回主班（门禁变异自证盯着这条）。keep 正常时 sel = 当前 viewClassId，不弹回、零请求。 */
        const chips = this.data.classChips;
        const keep = chips.some(c => c.id === Number(this.data.viewClassId));
        const sel = keep ? Number(this.data.viewClassId)
          : (chips.some(c => c.id === own) ? own : chips[0].id);
        this._applyClass(sel, chips);
        return;
      }

      const buildChips = (list) => util.sortClasses(Array.isArray(list) ? list : [])
        .map(c => {
          const name = util.classNameOf(c);
          // short（2026-10-28）：通知页把班名放进导航标题，全名「示例专业B1班」
          // 一行放不下，取「示例班级C」这种短名（取不到就退回全名）。
          const m = /\d{4}\s*班/.exec(name) || /\d{3,4}/.exec(name);
          return { id: Number(c.id) || 0, name, short: m ? m[0].replace(/\s+/g, '') : name };
        })
        .filter(c => c.id);

      /** chips 到手后的收口：定选中班 → 写缓存 → 更新 chips → 拉该班数据 */
      const settle = (chips, raw) => {
        if (!chips.length) {
          /* 🔴 拿不到列表时**不要**清班名：统计已经出了数，清了就变「有人数但显示未绑定班级」。
           * 只落日志（含返回体形状，供下次定位），页面保持上一帧的班名。 */
          console.error('[classinfo] classList empty', JSON.stringify({
            isArray: Array.isArray(raw), len: Array.isArray(raw) ? raw.length : -1
          }));
          return;
        }
        /* 默认选中：已选且仍在列表内 → 本人主班 → 列表第一个。
         * 🔴 不能无条件回到主班：onShow 每次都会跑 load()，无条件重置会让
         *    「切到 1 班 → 瞥一眼微信 → 切回来」被弹回 示例班级A，等于切班白切。 */
        const keep = chips.some(c => c.id === Number(this.data.viewClassId));
        const sel = keep ? Number(this.data.viewClassId)
          : (chips.some(c => c.id === own) ? own : chips[0].id);
        mem.write(listKey, raw);
        this._lastListLoad = Date.now();
        this.setData({ classChips: chips });
        this._applyClass(sel, chips);
      };

      const fetchList = () => api.classList({ all: true }, { toast: false })
        .then((list) => { settle(buildChips(list), list); return true; });

      fetchList()
        .catch((e) => {
          console.error('[classinfo] classList failed', e && e.stack ? e.stack : e);
          // 重试一次：偶发超时不该让这一屏永远停在「未绑定班级」。仍失败就保持已出的统计。
          return fetchList();
        })
        .catch((e) => {
          console.error('[classinfo] classList retry failed', e && e.stack ? e.stack : e);
        });
      return;
    }

    /* 普通成员：只有一个班。班名与统计**解耦**——统计（总人数 / A·B 组 / 班费）立刻拉、
     * 先出数，不让「等班名」把整张「班级概况」一起卡住；班名本运行期恒定，优先内存缓存
     * （首次解析后切 Tab / 重进零请求、秒开），其次 profile.className（后端不下发，基本
     * 走不到），最后才查一次 classList 兜底。classId 始终传 0 让后端解析成本班（逐字等价改造前）。
     * 缓存按成员 id 隔离：演示态 / 切换身份后不会把上一个班的名字串进来。 */
    const memberId = (p && p.id) || 0;
    this._loadClassData(0);   // 先出 overview 数字，不等班名
    const cachedName = mem.read(mem.keys.myClass(memberId));
    if (cachedName) { this._setClassName({ className: cachedName, isOtherClass: false }); return; }
    const className = (p && p.className) || '';
    if (className) { mem.write(mem.keys.myClass(memberId), className); this._setClassName({ className, isOtherClass: false }); return; }
    api.classList({ all: true }, { toast: false })
      .then((list) => {
        // 教职工（member.classId=0，管多班）无缓存冷启动首帧以 isStaff=false 进入本分支，
        // 若本请求晚于登录就绪后教职工 fetchList() 返回，闭包 myId=0 && rows.length>1 会算出
        // name='' 并覆盖已渲染的班名为空串；守卫丢弃迟到回包（M1/M5）
        if (this.data.isStaff) return;
        const rows = (list || []);
        const myId = (p && p.classId) || 0;
        /* 普通成员 classList 只回本班（后端 WHERE id = 本班）：优先按 profile.classId 命中；
         * 命中不到（profile.classId 偶发失同步 / 切换体验版残留缓存）直接取唯一一条，
         * 避免退回「未绑定班级」。stats 已先行拉取，这里只补班名。 */
        let mine = myId ? rows.find(c => (c.id || c.classId) === myId) : null;
        if (!mine && rows.length === 1) mine = rows[0];
        const name = mine ? util.classNameOf(mine) : '';
        if (memberId && name) mem.write(mem.keys.myClass(memberId), name);
        // 空班名不覆盖已渲染的 className，也不写脏 myClass(0) 缓存
        if (!name && this.data.className) return;
        this._setClassName({ className: name, isOtherClass: false });
      })
      .catch((e) => {
        console.error('[classinfo] classList failed', e && e.stack ? e.stack : e);
      });
  },

  /**
   * 班名字号自适应（2026-11-14 用户要求「居中、自适应大小、保证一行显示完」）。
   * 卡片内容宽约 630rpx（750 − 两侧留白 − 卡片内边距），汉字宽度 ≈ 字号
   * ⇒ 44rpx 能容 14 个字，超出就按字数等比缩，下限 26rpx（再小就没有主标题的分量）。
   * ⚠️ WXSS 没有「字多自动缩」的表达，只能在 JS 侧算好再内联下发。
   */
  _nameFont(name) {
    const len = String(name || '').length;
    if (!len) return 44;
    return Math.max(26, Math.min(44, Math.floor(630 / len)));
  },

  /** 统一出口：改班名必须同时重算字号，否则长班名会溢出成两行 */
  _setClassName(patch) {
    const name = patch.className !== undefined ? patch.className : this.data.className;
    this.setData(Object.assign({ nameFont: this._nameFont(name) }, patch));
  },

  /**
   * 切换（或初始化）当前查看的班级：更新 chips 选中态 + 班名，重拉该班的人数与班费。
   * `id = 0`（教职工一个班都没绑）→ 退回后端默认本班，行为与改造前一致。
   */
  _applyClass(id, chips) {
    const p = this.data.profile || {};
    const own = Number(p.classId || 0);
    const list = chips || this.data.classChips || [];
    const hit = list.filter(c => c.id === Number(id))[0];
    /* 班名兜底（2026-10-29）：命中不到、或命中的 chip 名为空时，退回「本人主班 → 列表第一个
     * → 上一帧的值」。🔴 绝不清成空串 —— 空串会让 wxml 显示「未绑定班级」，而同一屏右边
     * 明明显示着真实人数，自相矛盾（这正是用户看到的那一屏）。 */
    const fallbackName = ((list.filter(c => c.id === own)[0] || list[0]) || {}).name || '';
    const nextName = (hit && hit.name) ? hit.name : (fallbackName || this.data.className || '');
    this.setData({
      viewClassId: Number(id) || 0,
      className: nextName,
      /* 班名改了就重算字号 —— 长班名（12 字以上）否则会折成两行，用户要的是「一行显示完」 */
      nameFont: this._nameFont(nextName),
      /* 「看的是别班」只用来标记其它三张子卡（roster / fee / notice）的参数口径：
       * 它们的 classId 语义是「查看指定班级」，本班传进去会被当成跨班态。
       * 通知不走这条（2026-10-28）：它现在支持按班查看，本班也带 classId，见 onOpen。
       * 🔴 2026-11-14 修「辅导员点班级成员进去 0 人」：原来写 `!!id && !!own && id !== own`，
       *    而教职工是**全局账号**（member.class_id 恒 0）⇒ `!!own` 永远为假 ⇒ 恒 false
       *    ⇒ 子页面 URL 不带 classId ⇒ roster 按「本班」请求 ⇒ 后端拿 class_id=0 查出 0 条。
       *    超管主班是真班级，所以一直没有暴露。判据只能是「两个数字不相等」。
       *    门禁 check-classinfo-switch ⑬ 守着这条（只在主班为 0 的账号上翻车）。 */
      isOtherClass: !!id && Number(id) !== own,
      /* 先清空再拉：不清的话切班瞬间 hero 里还挂着上一个班的人数，
       * 用户会以为「两个班人数一样」，比空白更容易误导。 */
      stats: null,
      feeBalance: null
    });
    // 同步到全局「当前查看班级」：信息页是切班中心，其余 Tab 跟随此值联动
    getApp().globalData.viewClassId = Number(id) || 0;
    this._loadClassData(Number(id) || 0);
  },

  /**
   * 拉某个班的概况数据。`classId = 0` 时两个接口都回落到本班：
   *   · member.stats  → targetClassId()：非超管/非辅导员恒返回本班，辅导员校验 staffClassIds
   *   · fee.getSummary → guard.resolveClassId()：同一套跨班校验
   * 所以普通成员这条路径与改造前逐字等价，不需要后端任何改动。
   */
  /** 通知角标只读按班缓存，不额外打接口；缓存未到达时保持 0 */
  _syncNoticeBadge(classId) {
    const app = getApp();
    const p = (app && app.globalData && app.globalData.profile) || {};
    const list = notice.read(0, Number(classId) || 0) || [];
    this.setData({ noticeUnacked: notice.unackedCount(list, p.id || 0) });
  },

  _loadClassData(classId, force) {
    const cid = Number(classId) || 0;
    this._syncNoticeBadge(cid);
    const arg = classId ? { classId } : {};
    const key = mem.keys.classinfo(cid);
    const cached = mem.read(key);
    if (cached) this.setData({ loading: false, stats: cached.stats, feeBalance: cached.feeBalance });
    const now = Date.now();
    // 新鲜缓存命中早退：推进代次作废先前在途回包并清在飞标记，防切班慢回包覆写当前班（M3/M5）
    if (!force && cached && this._lastClassId === cid && this._lastLoad && now - this._lastLoad < STALE_MS) {
      this._dataSeq = (this._dataSeq || 0) + 1;
      this._inflightCid = null;
      return;
    }
    const hasContent = !!this._hasData;
    if (!hasContent && !cached) this.setData({ loading: true });
    // 同班在飞去重：不推进 _dataSeq（否则作废首发请求回包致永久骨架屏死锁），force 可穿透
    if (!force && this._inflightCid === cid) return;
    const seq = (this._dataSeq = (this._dataSeq || 0) + 1);
    this._inflightCid = cid;
    const ok = () => !this._unloaded && seq === this._dataSeq
      && (Number(this.data.viewClassId) || 0) === cid;
    const slot = Object.assign({}, cached || {});

    // 成员统计（总人数 / A 组 / B 组）—— 班级概况的核心数字
    api.memberStats(arg, { toast: false })
      .then((r) => {
        if (!ok()) return;
        this._inflightCid = null;
        this._hasData = true;
        this._lastLoad = Date.now();
        this._lastClassId = cid;
        slot.stats = r;
        mem.write(key, slot);
        this.setData({ loading: false, stats: r });
      })
      .catch((e) => {
        // 不吞：真实原因（超时 / 业务码 / JS 异常）落 console，下次一眼可见
        if (!ok()) return;
        this._inflightCid = null;
        console.error('[classinfo] memberStats failed', e && e.stack ? e.stack : e);
        this.setData({ loading: false, stats: null });
      });

    // 班费余额（total − 已消费，后端 getSummary 直接给 balance）；拿不到保持 null，卡里显示通用文案
    api.feeSummary(arg, { toast: false })
      .then((r) => {
        if (!ok()) return;
        const c = (r && r.class) || {};
        const feeBalance = (c.balance != null ? Number(c.balance) : null);
        slot.feeBalance = feeBalance;
        mem.write(key, slot);
        this.setData({ feeBalance });
      })
      .catch((e) => {
        if (!ok()) return;
        console.error('[classinfo] feeSummary failed', e && e.stack ? e.stack : e);
      });
  },

  /* ---------------- 倒数日（2026-12-07 方案一）：展示层分层 + 单弹层编辑/删除 ---------------- */
  /**
   * 拉取自己的倒数日并按 diff 分层。分层只改展示数组，不动 countdownList 的 days
   * 语义与 req-cache 白名单（M5）；cache:false 保证编辑/删除后立刻看到最新态（M3）。
   */
  loadCountdowns() {
    return this._fetchCountdowns().then((list) => {
      const enriched = this._enrichCd(list);
      this.setData({
        countdowns: enriched,
        cdActive: enriched.filter((c) => c.diff >= 0),
        cdExpired: enriched.filter((c) => c.diff < 0).reverse()
      });
      return enriched;
    });
  },

  _fetchCountdowns() {
    return api.countdownList({}, { toast: false, cache: false })
      .then((d) => ((d && d.list) || []))
      .catch((e) => {
        // 拉不到不清空已有列表：网络抖动时保留上次内容，比空着更不容易误解成「被删了」
        console.error('[classinfo] 拉取倒数日失败', e && e.stack ? e.stack : e);
        return this.data.countdowns || [];
      });
  },

  /**
   * 纯展示层派生：未到期（diff>=0）置顶且 7 天内临近高亮；已过期（diff<0）沉底折叠。
   * 2026-12-12：分层口径抽到 utils/countdown-proximity.js 单一真源，首页提醒条同源。
   */
  _enrichCd(list) {
    return countdownProximity.enrichCountdowns(list, new Date());
  },

  onCdAdd() {
    this.setData({ cdSheetShow: true, cdEditId: 0, cdName: '', cdDate: '' });
  },

  /** 单击即编辑：从全量列表按 id 回带原名原日期，不新增二级页 */
  onCdTap(e) {
    const id = Number(e.currentTarget.dataset.id) || 0;
    if (!id) return;
    const item = (this.data.countdowns || []).filter((c) => Number(c.id) === id)[0];
    if (!item) return;
    this.setData({ cdSheetShow: true, cdEditId: id, cdName: item.name || '', cdDate: item.date || '' });
  },

  onCdExpiredToggle() {
    this.setData({ cdExpiredOpen: !this.data.cdExpiredOpen });
  },

  onCdNameInput(e) {
    this.setData({ cdName: e.detail.value });
  },

  /** 2026-12-15 方案2：校园节点胶囊一键回填事件名（只读文案，不改保存接口 / 排序 / 档位） */
  onCdPillTap(e) {
    const name = String((e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.name) || '');
    if (!name) return;
    this.setData({ cdName: name });
  },

  onCdDateChange(e) {
    this.setData({ cdDate: e.detail.value });
  },

  onCdSheetClose() {
    if (!this.data.cdSheetShow) return;
    this.setData({ cdSheetShow: false });
  },

  /** 保存：编辑走独立 countdownUpdate（绝不能拆成先删后增），新增仍走幂等 countdownAdd */
  onCdSave() {
    const name = (this.data.cdName || '').trim();
    const date = this.data.cdDate;
    if (!name) { wx.showToast({ title: '请填写事件名称', icon: 'none' }); return; }
    if (!date) { wx.showToast({ title: '请选择目标日期', icon: 'none' }); return; }
    if (this._cdSaving) return;
    this._cdSaving = true;
    const editing = Number(this.data.cdEditId) || 0;
    const payload = editing ? { id: editing, name, date } : { name, date };
    const call = editing
      ? api.countdownUpdate(payload, { toast: false })
      : api.countdownAdd(payload, { toast: false });
    call.then((r) => {
      this._cdSaving = false;
      this.setData({ cdSheetShow: false });
      this.loadCountdowns();
      wx.showToast({ title: editing ? '已修改' : (r && r.existed ? '已经有这一个了' : '已添加'), icon: 'none' });
    }).catch((e) => {
      this._cdSaving = false;
      console.error('[classinfo] 保存倒数日失败', e && e.stack ? e.stack : e);
      wx.showToast({ title: (e && e.errMsg) || '保存失败，请重试', icon: 'none' });
    });
  },

  /** 编辑态底部删除：站内 dialog 二次确认，彻底弃用原生 wx.showModal（深色模式白板） */
  onCdDelete() {
    const id = Number(this.data.cdEditId) || 0;
    const item = (this.data.countdowns || []).filter((c) => Number(c.id) === id)[0];
    if (!id || !item) return;
    this.setData({ cdDelShow: true, cdDelId: id, cdDelName: item.name || '' });
  },

  onCdDelCancel() {
    this.setData({ cdDelShow: false, cdDelId: 0, cdDelName: '' });
  },

  onCdDelConfirm() {
    const id = Number(this.data.cdDelId) || 0;
    if (!id || this._cdDeleting) return;
    this._cdDeleting = true;
    api.countdownDelete({ id }, { toast: false })
      .then(() => {
        this._cdDeleting = false;
        this.setData({ cdDelShow: false, cdDelId: 0, cdDelName: '', cdSheetShow: false, cdEditId: 0 });
        this.loadCountdowns();
        wx.showToast({ title: '已删除', icon: 'none' });
      })
      .catch((e) => {
        this._cdDeleting = false;
        console.error('[classinfo] 删除倒数日失败', e && e.stack ? e.stack : e);
        wx.showToast({ title: (e && e.errMsg) || '删除失败，请重试', icon: 'none' });
      });
  },

  /**
   * 小工具入口：三个独立工具页都带当前查看班级，保证教职工切班后名单一致。
   * 2026-12-27 card#1241：自习室已迁至「我的」页（仅本人真实超管可见），本页不再持有 review 分支。
   */
  onToolTap(e) {
    const key = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || '';
    const url = key === 'lottery' ? '/pkg-tools/tool-lottery/index'
      : (key === 'shuffle' ? '/pkg-tools/tool-shuffle/index'
        : (key === 'aa' ? '/pkg-tools/tool-aa/index' : ''));
    if (!url) return;
    wx.navigateTo({ url: url + '?classId=' + (Number(this.data.viewClassId) || 0), fail: () => {} });
  },

  /**
   * 下拉里点一个班：切换口径。
   * `id = 0`（教职工一个班都没绑）→ 退到后端默认本班，行为与改造前一致。
   * ⚠️ 2026-11-14：来源由 bottom-sheet 行的 dataset 改为 class-picker 的 detail.id，
   *    两种都认（门禁与旧调用点都是 dataset 形态）。弹层状态已迁进组件，这里不再管开合。
   */
  onClassPick(e) {
    const id = Number((e && e.detail && e.detail.id) ||
      (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.id)) || 0;
    if (!id || id === Number(this.data.viewClassId)) return;
    if (getApp().track) getApp().track.action('class_switch', id);
    this._applyClass(id);
  },

  /**
   * 点击子卡：全是二级页，一律 navigateTo。
   * 看的是别班时把 classId 顺着 URL 传下去，子页面才显示那个班：
   *   · roster → onLoad 读 options.classId，进「查看指定班级」态
   *   · fee    → onLoad 读 options.classId 作为「查看班级」的初始值
   * ⚠️ roster / fee **只在 isOtherClass 时带参数**：roster 里写的是
   *    `otherClass: classId > 0`，连自己班的 id 一起传会被当成「查看别班」，语义就错了。
   */
  onOpen(e) {
    const key = (e && e.currentTarget && e.currentTarget.dataset && e.currentTarget.dataset.key) || '';
    // 通知支持按班查看：本班也要带 classId，短班名只用于导航标题
    if (key === 'notice') {
      const hit = (this.data.classChips || []).find(c => Number(c.id) === Number(this.data.viewClassId));
      let url = '/pkg-affairs/notice/index?classId=' + this.data.viewClassId;
      if (hit && hit.short) url += '&name=' + encodeURIComponent(hit.short);
      wx.navigateTo({ url, fail: () => {} });
      return;
    }
    const map = {
      roster:   '/pkg-manage/roster/index',
      fee:      '/pkg-affairs/fee/index'
    };
    let url = map[key];
    if (!url) return;
    if (this.data.isOtherClass && this.data.viewClassId) {
      url += '?classId=' + this.data.viewClassId;
    }
    wx.navigateTo({ url, fail: () => {} });
  },

  /**
   * 「班级管理」入口（2026-10-28）：点右上角图标进 pages/classes。
   * 与首页旧 goClasses 完全一致（含埋点），仅换了挂载位置。
   */
  goClasses() {
    if (getApp().track) getApp().track.action('class_open');
    wx.navigateTo({ url: '/pkg-manage/classes/index' });
  },

  /**
   * 请假审批角标：仅审批人拉「待我审批」列表计数（非审批人不打）。
   * 超管看到全班级的待批、班长/副班长只看本班（后端 leavePendingList 已分口径）。
   * 失败静默归零，不让角标卡在旧数字上误导。
   */
  _loadPending() {
    if (!getApp().canApprove || !getApp().canApprove()) { this.setData({ pendingCount: 0 }); return; }
    api.leavePendingList({}, { toast: false })
      .then((r) => {
        const list = (r && r.list) || [];
        this.setData({ pendingCount: list.length });
      })
      .catch(() => { this.setData({ pendingCount: 0 }); });
  },

  /** 「我的请假」卡 → 进入请假页（本人申请 + 进度；默认 apply tab） */
  onGoMyLeave() {
    wx.navigateTo({ url: '/pkg-affairs/leave/index', fail: () => {} });
  },

  /** 「请假审批」卡 → 进入请假页并定位审批 tab */
  onGoApprove() {
    wx.navigateTo({ url: '/pkg-affairs/leave/index?tab=approve', fail: () => {} });
  },

  noop() {}
});
