const popupAnim = require('../popup-anim');

/**
 * 通用底部弹层（全站唯一实现）
 * ============================================================
 * v0.7.32：**下拉关闭（可拖拽）**——按用户口径实现：
 *   ① grabber 指示条 + **标题栏整块**作为拖动感应区（约 60px，不是只有文字热区）；
 *   ② 向上拖：跟手到顶后进入 **rubber-banding**（位移指数衰减、渐近最多 26px），松手 spring 弹回；
 *   ③ 向下拖：完全跟手；松手**位移 + 速度共同判定** ——
 *      超过面板高度一半 / 或快速下滑轻扫 → 滑出并关闭；否则 spring 回位；
 *      **回弹与关闭的时长都由松手瞬间的速度算出来**（不是固定 300ms 匀速）；
 *   ④ 遮罩透明度跟随拖动位移同步减淡；
 *   ⑤ **可打断**：回弹/关闭动画进行中按住标题栏，接住当前位移与速度继续拖；
 *   ⑥ 只有 `.sheet-drag`（指示条 + 标题栏）响应 touchmove，内容区 scroll-view 不受影响。
 *
 * ⚠️ 实现纪律（用户明确要求「不要出现」的两点）：
 *   · **只动 transform / opacity**，绝不改 width/height/top → 拖动期不重排、不闪烁；
 *   · **先播完滑出动画再卸载**：drag 关闭走 `_closeOut()` 自己的位移动画，播完才
 *     `triggerEvent('close')`；节点卸载仍由 popup-anim 的 mounted/active 两帧机制负责。
 * ⚠️ 小程序没有真 spring：用「速度算时长 + 带轻微 overshoot 的 cubic-bezier」逼近，
 *    并把打断时的位置按同一条曲线的近似解算出来（`_curOffset()`）。
 */
const DURATION = 240;

/** rubber-band：向上最多再拉这么多 px（渐近值，永远拉不到） */
const RUBBER_MAX = 26;
/** 「快速下滑轻扫」的速度阈值（px/ms，向下为正） */
const FLICK_V = 0.6;
/** 回弹/关闭动画的时长夹取范围（ms） */
const MIN_MS = 130;
const MAX_MS = 420;
/** 高度过渡时长（ms，v1.0.9.20 起 260）：260ms 给轻微 overshoot 留出回落时间
 *  ⚠️ 必须与 wxss `.sheet-panel.animating` 的 min/max-height 时长逐字一致（门禁钉住）。 */
const RESIZE_ANIM_MS = 260;
/** 高度过渡的最小区差（px）：小于它不播动画 —— 内容微调时播反而像卡顿 */
const RESIZE_MIN_DIFF = 8;
/** v1.0.9.20 兼容：调用方没传 resizeDetents 时，自由夹取的下限（px） */
const MIN_RESIZE_H = 240;
/**
 * v1.0.9.21：小横条**磁吸**参数（档位由使用方按窗口高比例传入，如 [0.3, 0.5, 0.7]）。
 * · SNAP_RADIUS：进入档位这个半径内开始被吸（px）；
 * · SNAP_PULL：最贴近档位时被拉过去的比例（留一点跟手余量，不生硬贴死）；
 * · SNAP_EDGE：最高/最低档之外的软边界余量，越界继续用 rubber() 指数衰减顶住。
 */
const SNAP_RADIUS = 56;
const SNAP_PULL = 0.85;
const SNAP_EDGE = 60;
/** 开场静默期（ms，v1.0.7）：入场 transform 是 240ms，这段时间内不做高度过渡 */
const OPEN_SETTLE_MS = 260;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** 指数衰减：raw 越大越拉不动，渐近 RUBBER_MAX */
const rubber = (raw) => RUBBER_MAX * (1 - 1 / (1 + raw / RUBBER_MAX));
/** 与 .22,1.06,.36,1 形状接近的近似解（打断时按它反推当前位置） */
const easeOutApprox = (p) => 1 - Math.pow(1 - clamp(p, 0, 1), 3);
/**
 * 面板 max-height 的档位（比例），**必须与 wxss 里 `.sheet-panel` / `.tall` 的
 * `78vh` / `92vh` 对齐**（改一处必须改两处；门禁 check-sheet-resize-anim 钉住）。
 *
 * 为什么不从 `getComputedStyle` 解析面板的 max-height：vh / calc 在部分 WebView 上
 * 返回的是原串而不是 px，解析不了就只能放弃夹取。这里直接「比例 × 窗口高」算最稳。
 */
const CAP_RATIO = 0.78;
const CAP_RATIO_TALL = 0.92;
/** 挂上过渡类之后，等一帧（ms）再改高度值 —— 保证「有过渡属性」这件事先被提交 */
const TRANSITION_ARM_MS = 16;

Component({
  options: { addGlobalClass: true, multipleSlots: true },
  behaviors: [popupAnim],
  properties: {
    // ⚠️ show 的 observer 必须写在组件里（popup-anim 只提供 mounted/active 与 animSync）：
    // 若在 behavior 里也声明 show，组件自身这份会覆盖掉它，observer 直接不生效。
    show: { type: Boolean, value: false, observer(nv) { this.animSync(nv); } },
    /* 面板形态：'sheet'（默认，贴底抽屉）| 'float'（居中悬浮卡片）。
     * ⚠️ 用户口径（2026-11-14）：成员详情这种「看一个人的完整信息」不该是
     *   从底部升起的抽屉，而该是浮在页面中间的一张卡片。 */
    variant: { type: String, value: 'sheet' },
    title: { type: String, value: '' },
    height: { type: Number, value: 0 },      // rpx，0=自适应
    maskClose: { type: Boolean, value: true },
    showClose: { type: Boolean, value: true },
    /* 2026-11-15：成员详情卡改为「点空白处关闭」，顶部不再放 grabber 小横线。
       默认 true ⇒ 全站其它弹层保持原样；只有明确传 false 的卡片才隐藏。 */
    showGrab: { type: Boolean, value: true },
    radius: { type: Number, value: 24 },
    // 是否让开底部自定义 tabBar（Tab 页弹层需 true，避免内容被 tabBar 遮挡）
    tabbar: { type: Boolean, value: true },
    // v0.7.25：更高的面板（max-height 92vh）—— 内容确实装不进 78vh 的弹层（如成员详情：
    // 固定操作区 + 备注列表 + 书写区）用它；内容少的弹层不要开，避免「小内容大面板」。
    tall: { type: Boolean, value: false },
    // v0.7.25：底部固定操作条（<view slot="footer"> … </view>）—— 结构级固定在面板底部
    // （panel 是 flex column，footer 是第三个 flex 子项），不随 sheet-body 滚动。
    // ⚠️ 不要用 position:fixed 实现「固定」：panel 带过渡 transform，会建包含块（MEMORY 铁律②）。
    footer: { type: Boolean, value: false },
    // v0.7.32：是否允许下拉关闭。带表单 / 日期选择的弹层（如请假登记）可置 false 防误关。
    draggable: { type: Boolean, value: true },
    // v1.0.5：body 是否允许下拉刷新（成员与分组等列表型弹层开启；表单类弹层保持 false）
    refreshable: { type: Boolean, value: false },
    /**
     * v1.0.7：内容高度变化时**平滑过渡**面板高度（默认关）。
     *
     * 为什么需要：面板高度是 `height: auto` + `max-height`（自适应弹层），
     * 而 **CSS 无法过渡 `height: auto`** —— 内容从「全部」筛到「近 7 天」时高度
     * 瞬间塌缩，视觉上是「弹层被一刀切掉」。
     *
     * ⚠️ 为什么**不用**「锁定旧高度 → 下一帧放开到 auto」那套两段式
     *    （2026-10-08 第一版就是这么写的，实测被否：闪烁两下 + 几乎不平滑）：
     *   · `resizeScroll()` 是使用方在 **setData 回调**里调的 —— 那一刻内容已重排完，
     *     面板**已经是新高度**。这时才把面板写回旧高度，用户看到的是
     *     「跳到新 → 又跳回旧 → 再过渡到新」= **两次可见跳变**；
     *   · 且第二段是「显式 px → `height:auto`」，**auto 不可插值** ⇒ WebView 直接跳变。
     *
     * ### 现在的做法：把面板高度**夹**在 [min-height, max-height] 之间
     * 常态下发 `min-height: H px; max-height: H px`（H = 上一次落定高度）——
     * 上下**同值**夹取 ⇒ 面板可见高度恒等于 H，**内容怎么变都动不了它**
     *（内容超高时由 body 内部滚动承接，与 max-height 的原有行为一致）。
     * 于是「把两个值一起从 H 改成 T」就是 H ⇒ T 的**两端都是确定 px** 的插值，
     * 浏览器直接补间：**一次 setData 即生效**，既不需要"先换成 px 再放开"，
     * 也不会有回跳闪烁；而且**变高和变矮是对称的**——两者都是「H ⇒ T 的插值」，
     * 不存在"变高走 auto、变矮走 px"这种两套路径。
     *
     * ⚠️ 为什么不直接写 `height: H px`（那样更简单、也是最常见的做法）：
     *    写死 height 会让面板**永远停在那个值**，内容变多时不再长高 ⇒
     *    万一某处漏调 `resizeScroll()`，内容就被截在过矮的面板里（且夹不出来）。
     *    min/max 只是夹取、auto 仍在中间生效，漏调的最坏后果只是「少一段动画」。
     *
     * 只对**自适应高度**弹层有意义；传了 `height` 的弹层高度本来就固定。
     * 由使用方在 setData 回调里调 `resizeScroll()`；开合入场动画期间不参与。
     */
    resizeAnim: { type: Boolean, value: false },
    /**
     * v1.0.9.20：小横条**拖高锁定**（默认关，只有首页「本班请假」弹层开）。
     *
     * 为什么需要：切类型筛选时内容行数忽多忽少，就算有 220ms 补间，弹层仍然
     * 「忽高忽低」（用户实拍反馈）。给出手动档：**拖小横条把面板定到一个高度，
     * 之后内容怎么变都不动它**，多出来的行由 body 内部滚动承接。
     *
     * 与既有 `draggable`（标题栏下拉关闭/半开）是两套互不干扰的手势：
     *   · `.sheet-drag` 的标题栏 → 位移 transform → 吸附/关闭；
     *   · `.sheet-grab-resize` 的小横条 → 改 min/max-height 夹紧值 → 定高锁定。
     * 小横条用 `catchtouch*`，手势不会冒泡到标题栏，避免一拖既改高度又关弹层。
     */
    resizeHandle: { type: Boolean, value: false },
    /**
     * v1.0.9.21：小横条的**固定停靠档**（窗口高比例数组，如 [0.3, 0.5, 0.7]）。
     * 拖到接近某档时被吸过去，松手必定停在某一档 —— 不允许任意 px 停下。
     * 默认 [] = 老行为（自由夹取 [240px, cap]），其它弹层零影响。
     */
    resizeDetents: { type: Array, value: [] },
    /** v1.0.9.20 兼容属性（px，0 = 自适应）；1.0.9.21 首页不再传，重开一律回内容自适应 */
    initialHeight: { type: Number, value: 0 },
    /**
     * v1.0.9.0 #3 底部抽屉三档吸附：中间停靠档（百分比数组，相对面板高度）。
     * 例如 `[0.45]` = 往下拉 45% 处有一个「半开 peek」档；配合始终存在的
     * 「全开(0)」与「下滑超过阈值即关」两档，构成 开 / 半开 / 关 三档吸附。
     * 传 `[]`（默认）= 维持原两态行为，关闭阈值仍是面板一半（不动旧弹层手感）。
     * 松手时按「当前位移 + 速度投影」吸附到最近的档（橡皮筋已在拖动期处理）。
     */
    /* 🔴 2026-11-15 真机报错修复：`value: () => []` 会让**基础库把函数本身当属性值**
     *    （小程序 properties 的 value 不支持「工厂函数」写法），拖到松手时
     *    `_restYs()` 里 `ds.forEach` 直接抛 `ds.forEach is not a function`
     *    ⇒ 栈：_restYs → _snapTo → onHeadEnd（Windows mp 2.02 / lib 3.18.0 实测）。
     *    改回字面空数组；本组件只读 detents、从不写它，共享引用无害。 */
    detents: { type: Array, value: [] },
    /**
     * 打开时直接停在某个档（而非全开）。值为 detents 里的一个比例，如 0.45。
     * 仅当 detents 非空时有效：面板先滑入到全开，再平滑落到该档（peek 半开）。
     */
    initialDetent: { type: Number, value: 0 },
    /**
     * #3 自动初始档（2026-11-14）：打开时自动停在「**能显示最后一个按钮的最低档**」。
     * 需求原话：「抽屉打开默认按能显示最后按钮的最低位置」——
     *   也就是：别一上来就全开（下面的按钮全露着、费滚动），
     *   也别关到把最后一个按钮藏进屏幕外（点不到）。
     * 做法：量出正文内容高度 → 在 detents 里挑**下移最多、但正文仍露得全**的那一档。
     * ⚠️ 量不到内容高度时**保持全开**（宁可多露，绝不能把操作按钮藏没）。
     */
    autoDetent: { type: Boolean, value: false }
  },
  data: {
    safeBottom: 0, tabbarPx: 49, capStyle: '', bodyMaxH: '',
    /* variant='float' 时的面板高度上限（内联下发，见 attached 的说明） */
    floatCap: '',
    /* ---- 拖拽（v0.7.32）---- */
    dragging: false,     // 手指按住拖动中（用于给面板加 .drag 关掉过渡）
    dragStyle: '',       // 面板内联样式：拖拽/回弹/滑出期间覆盖 class 的 transform
    maskStyle: '',       // 遮罩内联样式：透明度跟手
    /* ---- 高度过渡（v1.0.7）---- */
    // 面板高度的**夹紧值**，值形如 `min-height:480px; max-height:480px;`（**自带尾分号**）；
    // '' = 未启用。
    // ⚠️ 必须做成「整段声明」而不是裸数值：WXML 里插值之间要有 `;` 分隔
    //    （scripts/check-inline-style-join.js 会把 `}}{{` 判死 —— 相邻插值不加分隔符
    //    会把上一条声明的值粘进下一条的属性名，历史上真出过「整条声明连同 max-height
    //    一起被丢弃」的线上事故）。
    // ⚠️ 为什么 min-height 与 max-height **成对**下发（详见 _animateResize 的注释）：
    //    只写 min-height 只能补「变矮」，「变高」会因 height:auto 立刻顶上去而仍然跳变；
    //    上下一起夹 = 面板高度完全由这两个值决定 ⇒ 高低两个方向都能插值。
    // ⚠️ 用 min/max-height 而不是 height：写死 height 会让面板永远停在那个值，
    //    内容变化后不再自适应；min/max 只是夹取，auto 仍在中间生效。
    // ⚠️ 单位是 px：这里由 JS 下发，与 wxss 里 rpx 无关。
    resizeStyle: '',
    resizeCls: '',        // '' = 无过渡；'animating' = 正在过渡（wxss 里给 .sheet-panel 挂高度过渡）
  },
  observers: {
    /* v1.0.9.20：使用方从本地缓存读回的定高。只在「外部给了新值」时接管：
       拖完松手后页面会把同一个高度 setData 回来，那时不能再铺一次无动画夹紧值，
       否则刚起播的回弹会被这一拍打断（看起来又变成瞬变）。 */
    initialHeight(v) {
      const h = Number(v);
      if (!(h > 0) || h === this._userH || this._resizeDrag) return;
      const cap = this._capPx();
      const locked = cap && h > cap ? cap : h;
      this._userH = locked;
      if (!this.data.active) return;
      this._lastPanelH = locked;
      this._setResizeClamp(locked, false);
    },
    /* 关闭（active 落回 false）后清掉拖拽内联样式 —— 否则残留的 inline opacity/transform
       会盖住 class 规则（下一次打开时面板停在半途）。 */
    active(v) {
      // v1.0.9.21：关闭即回到「默认刚好显示全部人员」—— 丢掉本次拖定的档位，
      // 下次打开重新按内容自适应量高。普通弹层没有 _userH，逻辑零影响。
      if (!v && this.properties.resizeHandle) {
        this._userH = 0;
        this._lastPanelH = 0;
      }
      if (!v && (this.data.dragStyle || this.data.maskStyle || this.data.dragging
        || this.data.resizeCls || this.data.resizeStyle)) {
        this.setData({
          dragging: false, dragStyle: '', maskStyle: '',
          resizeCls: '', resizeStyle: ''
        });
        this._openedAt = 0;
        this._resizePending = false;
        this._resizeDrag = null;
        return;
      }
      /* v1.0.6：打开后补量一次 body 的可滚动范围。
       spring-scroll 在 ready() 量到的常常是「空壳」高度（内容还没填进来），
       _maxScroll 记成 0，后面的手势就滑不动了 —— 现在统一由弹层自己补一拍。 */
      if (v) {
        this._openedAt = Date.now();
        // v1.0.9.20：锁定高度优先于自动适应 —— 先铺好夹紧值，后面 300ms 的
        // 自动量高有 _userH 守卫，不会把它覆盖掉。
        if (this.properties.resizeHandle) {
          const cap = this._capPx();
          if (this._userH && cap && this._userH > cap) this._userH = cap;
          if (this._userH) {
            this._lastPanelH = this._userH;
            this._setResizeClamp(this._userH, false);
          }
        }
        this._scheduleResize();
        // #3 三档吸附（2026-11-14 重做）：打开时落到某个档（peek 半开）。
        //   面板先滑入到全开，再平滑落到该档（等入场 transform 走完，避免两段动画打架）。
        //   选档优先级：① 显式 initialDetent ② autoDetent 自动挑「能显示最后一个按钮的最低档」
        //   ③ 都没有 → 全开（维持旧行为）。
        if (Array.isArray(this.properties.detents) && this.properties.detents.length) {
          const self = this;
          this._initDetentTimer = setTimeout(function () {
            self._initDetentTimer = null;
            self._measure();
            const h = self._panelH || 480;
            const ip = Number(self.properties.initialDetent) || 0;
            if (ip > 0 && ip < 1) {
              const py = ip * h;
              if (py > 0 && py < h) self._springTo(py, self._applied || 0, 0);
              return;
            }
            if (self.properties.autoDetent) self._autoDetent(h);
          }, 280);   // 等入场 transform（240ms）走完再落档，避免两段动画打架
        }
        // v1.0.7：入场结束后量一次真实高度，作为**夹紧值**的初值。
        // 不夹的话，第一次筛选时没有可插值的起点 ⇒ 首筛不播动画；
        // 而且没有 max-height 兜着，内容一长就会先硬顶上去跳一下。
        // 300ms = 入场 240ms + 内容首帧填完（早于它量到的是空壳高度）。
        if (this.properties.resizeAnim) {
          const self = this;
          this._resizeFloorTimer = setTimeout(function () {
            self._resizeFloorTimer = null;
            self._measurePanelH(function (h) {
              // v1.0.9.20：已锁定高度 ⇒ 不能让自动量高把用户定的位置覆盖掉。
              if (self._userH) {
                self._setResizeClamp(self._userH, false);
                return;
              }
              if (!h) return;
              self._lastPanelH = h;
              self._setResizeClamp(h, false);
              // ⚠️ 铺完初值后再补一拍高度重算（v1.0.7 修「选择同学不显示成员」）。
              //   `_animateResize` 有 260ms 开场静默期（OPEN_SETTLE_MS，防入场 transform 期跳变）；
              //   而 80ms 那次 `_scheduleResize` 正落在静默期内，只补了可滚动范围、没算高度。
              //   于是「名单在 300ms 之后才回来」时，内容变高这一事实**没有任何一次调用
              //   会去处理**（后续的 setData 回调都还没到）⇒ 夹紧值停在开场的矮值上，
              //   成员名单被裁掉一截。这一拍就是那道兜底。
              self.resizeScroll();
            });
          }, 300);
        }
      }
    }
  },
  lifetimes: {
    /**
     * 度量统一走 `app.sheetMetrics()`（惰性算一次 + 全局缓存）。
     * ⚠️ 弹层即使**没打开**，组件实例也已经在页面组件树里，所以这里的花销是
     * 「每打开一个页面」都要付的：原来每次都调一次同步的 `wx.getWindowInfo()`
     * 并 `setData` 触发二次渲染 —— 这正是「进新页面先卡一下」的一部分。
     */
    attached() {
      const app = getApp && getApp();
      const m = (app && app.sheetMetrics)
        ? app.sheetMetrics()
        : { safeBottom: 0, tabbarPx: 49, sheetCapStyle: '' };
      // 滚动兜底（v1.0.5）：未显式传 height 的弹层（成员详情 / 我的页明细 /
      // 请假登记 / 首页请假名单），面板只有 max-height 没有确定高度，
      // flex:1 的 scroll-view 在微信里拿不到确定高度 → 整段内容滚不动。
      // 由 JS 给 body 下发一个确定的 max-height（内容短时面板仍按内容自适应，
      // 内容长时 body 被 caps → 内容可滚动）。传了 height 的弹层已有确定高度，无需再 cap。
      // ⚠️ v0.7.32：扣掉的头部高度 104rpx → **124rpx**（新增 28rpx grabber 指示条）——
      //    改头部结构必须同步这里，否则长内容会比面板高一条指示条的高度。
      const ph = this.properties.height || 0;
      const tall = this.properties.tall;
      /* ⚠️ variant='float'（居中悬浮卡片）：高度上限要比贴底抽屉小得多，
       *    否则内容一长就把卡片撑满屏幕、看着还是"贴底的抽屉"（用户实锤）。
       *    ⚠️ 面板的 max-height 是**内联**下发的（内联 > 样式表）⇒ 必须在 JS 里改，
       *    只在 wxss 里写 max-height 会被这行内联值盖掉（踩过一次）。
       *    悬浮卡片：面板 72vh、body 再扣掉头部 124rpx。 */
      const isFloat = this.properties.variant === 'float';
      // v1.0.9.20：可拖小横条命中区由 28rpx 扩到 44rpx（+16rpx），body 的上限同步多让一点，
      // 否则长内容会比面板高一小截、底部被切掉（与 124rpx 那条同源纪律）。
      const grabExtra = this.properties.resizeHandle ? 16 : 0;
      /* v1.0.9.79：自适应弹层内 isolated 的 <scroll-view class="ss-viewport"> 在 auto 面板
         下解析不出确定上限会被撑高裁切（请假登记滑不动，M3）；把同源上限以 CSS 变量下发
         供其内部直接约束自身，固定 height 与页面级无此变量 ⇒ 兜底 none 零回归。
         灵动岛/刘海机型上胶囊上限 max-height:calc(100vh - Xpx) 可能严于 tall 92vh / 普通 78vh，
         若按档位算 viewportMax 会比面板实际可用高多出约 38px 致底部裁切 ⇒ 同源取更严上限。 */
      const capMatch = /max-height:\s*calc\(\s*100vh\s*-\s*(\d+(?:\.\d+)?)px\s*\)/.exec(m.sheetCapStyle || '');
      const winH = m.windowHeight || (app && app.globalData && app.globalData.windowHeight) || 0;
      const capX = capMatch ? Number(capMatch[1]) : 0;
      const capTighter = !isFloat && winH > 0 && capX > 0 && (winH - capX) < winH * (tall ? 0.92 : 0.78);
      const viewportMax = 'calc(' + (capTighter
        ? ('100vh - ' + capMatch[1] + 'px')
        : (isFloat ? '72vh' : (tall ? '92vh' : '78vh'))) + ' - ' + (124 + grabExtra) + 'rpx)';
      const bodyMaxH = ph
        ? ''
        : ';max-height: ' + viewportMax + ';--ss-viewport-maxh: ' + viewportMax;
      const floatCap = isFloat ? ';max-height: 72vh' : '';
      if (m.safeBottom === this.data.safeBottom && m.tabbarPx === this.data.tabbarPx
        && (m.sheetCapStyle || '') === this.data.capStyle && bodyMaxH === this.data.bodyMaxH
        && floatCap === this.data.floatCap) return;
      this.setData({
        safeBottom: m.safeBottom,
        tabbarPx: m.tabbarPx,
        capStyle: (m.sheetCapStyle || '') + floatCap,
        floatCap,
        bodyMaxH
      });
    },
    detached() {
      if (this._dragTimer) { clearTimeout(this._dragTimer); this._dragTimer = null; }
      if (this._resizeTimer) { clearTimeout(this._resizeTimer); this._resizeTimer = null; }
      // v1.0.7：高度过渡的定时器也要清 —— 页面销毁后还在跑就会对已销毁实例 setData
      if (this._resizeAnimTimer) { clearTimeout(this._resizeAnimTimer); this._resizeAnimTimer = null; }
      if (this._resizeEndTimer) { clearTimeout(this._resizeEndTimer); this._resizeEndTimer = null; }
      if (this._resizeFloorTimer) { clearTimeout(this._resizeFloorTimer); this._resizeFloorTimer = null; }
      // #3：打开即停在 peek 档的落档定时器
      if (this._initDetentTimer) { clearTimeout(this._initDetentTimer); this._initDetentTimer = null; }
      this._resizeDrag = null;
    }
  },
  methods: {

    onMask() {
      if (this.data.maskClose) this.triggerEvent('close');
    },
    onClose() {
      this.triggerEvent('close');
    },
    noop() {},

    /* v1.0.5：body 下拉刷新 → 转发给使用方页面（roster 等监听 bindrefresh 重载） */
    _onRefresh() {
      this.triggerEvent('refresh');
    },
    /** 使用方重载完成后调用：收起 body 的下拉刷新指示器 */
    finishRefresh() {
      const sc = this.selectComponent('#sheetScroll');
      if (sc && sc.finishRefresh) sc.finishRefresh();
    },
    /**
     * 使用方内容高度变化后调用：让 body 重新测量可滚动范围 + 重算面板高度。
     *
     * ⚠️⚠️ **顺序铁律：先重测、再算高度**（v1.0.7 修「选择同学不显示成员」）。
     *    `_animateResize()` 里的目标高度 = `chrome + sc.contentHeight()`，
     *    而 `contentHeight()` 读的是 spring-scroll 的 `_contentH` ——
     *    它**只在 `_measure()` 的异步 selector query 回调里更新**。
     *    原来的写法（先 `_animateResize()` 后 `sc.resize()`）拿到的是**上一轮的旧高度**，
     *    于是夹紧值被锁在一个偏矮的数字上，面板再也长不高：
     *      弹层刚打开时成员列表还是空的（内容很矮）⇒ 锁在矮高度
     *      → 名单回来后面板不跟着长 ⇒ 第 13 行之后全被裁掉（用户看到的现象）
     *      → 在搜索框输入序号会触发新一轮 setData，此时上一轮的 `sc.resize()`
     *        已经把 `_contentH` 更新对了 ⇒ 高度这才算对 ⇒ 「输入序号才显示出来」
     *    所以必须挂在 `sc.resize()` 的回调里算高度。
     */
    resizeScroll() {
      const sc = this.selectComponent('#sheetScroll');
      if (sc && sc.resize) sc.resize(() => this._animateResize());
      else this._animateResize();
    },

    /* ================= 高度过渡（v1.0.7） ================= */

    /**
     * 面板高度平滑过渡：把夹紧值从 `_lastPanelH` 补间到新目标。
     *
     * ### 为什么是「min/max 成对夹紧」而不是「显式 height」
     * 面板常态是 `height: auto`，**CSS 过渡不了 auto**（第一版就栽在这）。
     * 改成成对下发 `min-height: H px; max-height: H px`：
     *   · 上下**同值**夹取 ⇒ 面板可见高度恒等于 H，内容怎么变都动不了它（不会提前跳变）；
     *   · 两端都是 JS 下发的确定 px ⇒ 浏览器直接插值，不需要"先锁定再放开"，
     *     也就不会有回跳闪烁；
     *   · **变高变矮完全对称**（都是 H ⇒ T 的插值）。⚠️ 只写 `min-height` 做不到：
     *     那样「变矮」能被地板撑住，但「变高」时 `height:auto` 会**立刻**把面板顶上去
     *     ⇒ 变高仍然是硬跳变。
     *
     * ### 为什么目标高度要**从内容算**，不能量面板
     * 夹紧值一旦下发，量 `.sheet-panel` 量到的恒是夹紧值（auto 怎么变都被夹住）
     * ⇒ 永远发现不了「内容变矮了」。所以目标高度 = **头尾固定高 + body 内容自然高**，
     * 再夹到面板上限（内容超长时本来就贴上限，多出来的由 body 内部滚动承接）。
     *
     * 不做的场景（都直接放行，绝不多加一层延迟）：
     *   · 没开 `resizeAnim` / 传了 `height` 的固定高度弹层 / 正在拖拽或回弹；
     *   · 入场 transform（240ms）没跑完 —— 只判 `active` 不够，popup-anim 里 active
     *     是 show 之后 20ms 就置 true 的，而使用方首帧 setData 回调恰在那前后；
     *   · 上一段过渡还没结束（重入保护）；
     *   · 高度差 < RESIZE_MIN_DIFF（内容微调播动画反而像卡顿）。
     */
    _animateResize() {
      if (!this.properties.resizeAnim) return;
      // v1.0.9.20：用户拖小横条定高后，内容再怎么变都不动面板 —— 这正是「固定位置」，
      // 也根治切筛选时忽高忽低。多出来的行由 body 内部滚动承接，绝不裁内容。
      if (this._userH) return;
      if (this.properties.height) return;             // 固定高度弹层无需过渡
      if (this._anim || this._drag) return;            // 拖拽/回弹进行中
      if (!this.data.active) return;
      if (this._openedAt && (Date.now() - this._openedAt) < OPEN_SETTLE_MS) return;
      // 上一段过渡还在跑 ⇒ 不能重入，但**不能把这次的高度变化丢掉**：
      // 置一个 pending，等过渡收尾时补算一次（否则内容又变了一次就被永久忽略，
      // 面板会停在过时的夹紧值上 —— 偏矮时内容就被裁掉）。
      if (this._resizeEndTimer) { this._resizePending = true; return; }

      const sc = this.selectComponent('#sheetScroll');
      // ⚠️ 内容高度还没量出来过（首帧 / spring-scroll 尚未 ready）时**直接放行**：
      //    用 0 当目标会把夹紧值砸成 0，面板瞬间塌成一条 —— 比不播动画糟得多。
      if (!sc || typeof sc.contentHeight !== 'function') return;
      const contentH = sc.contentHeight();
      if (!contentH) return;

      const self = this;
      const from = this._lastPanelH;
      // 目标 = 头尾固定部分（面板高 − body 高，二者都是布局高，不受 transform 影响）
      //        + body 内容自然高；再夹到面板上限（内容超长时本来也只显示到上限）。
      this._measureHeights(function (m) {
        if (!m) return;
        let to = m.chrome + contentH;
        if (m.cap && to > m.cap) to = m.cap;
        if (!to) return;
        if (!from) {
          // 首次进入（还没夹紧过）：直接落一个夹紧值，不播「从无到有」的假动画。
          self._lastPanelH = to;
          self._setResizeClamp(to, false);
          return;
        }
        if (Math.abs(to - from) < RESIZE_MIN_DIFF) {
          // 差异可忽略：把夹紧值对齐到目标，**不挂过渡类**（挂了就是"从相同高度放到相同高度"，
          // 白白多跑一帧过渡）。这条也顺带兜住「夹紧值因漏调而偏高」的自愈。
          self._lastPanelH = to;
          self._setResizeClamp(to, false);
          return;
        }
        self._playResize(to);
      });
    },

    /**
     * 量面板的**布局高**与 body 的**布局高**（差值 = 头尾固定高），以及面板的高度上限。
     *
     * ⚠️ 为什么用 `fields({size:true})` 而不是 `boundingClientRect()`：
     *    入场/拖拽期间面板带 `transform: translateY(...)`，boundingClientRect 量的是
     *    **视觉矩形**（含位移，甚至含 scale），减出来的高度会错。
     *    `fields({size:true})` 给的是布局尺寸，与 transform 无关。
     * ⚠️ body 的选择器是 `.sheet-spring`（**不是** `.sheet-body`）：v1.0.5 起 body 已经
     *    换成 spring-scroll，`.sheet-body` 这个类只留在 wxss 里当历史说明，wxml 中
     *    **根本不存在** ⇒ 选它永远拿到 null，这段会直接 return（第一版实打实踩过：
     *    高度过渡看着"没生效"，真因是这里量不到 body）。
     * ⚠️ 上限不靠 `getComputedStyle` 解析 `vh`/`calc`（部分 WebView 返回原串）：
     *    直接按「档位比例 × 窗口高」算，再与 app.sheetMetrics 的胶囊上限取小。
     */
    _measureHeights(cb) {
      const q = this.createSelectorQuery && this.createSelectorQuery();
      if (!q || !q.select || !q.exec) return;
      q.select('.sheet-panel').fields({ size: true });
      q.select('.sheet-spring').fields({ size: true });
      const self = this;
      q.exec(function (res) {
        const arr = res || [];
        const panel = arr[0];
        const body = arr[1];
        if (!panel || !body || !panel.height || !body.height) return;
        cb({
          chrome: Math.max(0, panel.height - body.height),
          cap: self._capPx()
        });
      });
    },

    /**
     * 面板当前生效的高度上限（px）。
     * ⚠️ 高度过渡拿它当「天花板」：内容比它还长时，面板只能显示到这么高
     *    （剩下的交给 body 内部滚动），夹紧值也绝不能超过它。
     */
    _capPx() {
      const app = getApp && getApp();
      const win = (app && app.globalData && app.globalData.windowHeight) || 0;
      if (!win) return 0;                              // 拿不到窗口高 ⇒ 不夹（交回 auto）
      const ratio = this.properties.tall ? CAP_RATIO_TALL : CAP_RATIO;
      let cap = win * ratio;
      // app.sheetMetrics 的胶囊上限（capStyle = `max-height:calc(100vh - Xpx)`）更严时取它。
      // ⚠️ 这个串是 app.js 自己拼的（格式受控），所以按字面量解析是安全的；
      //    解析不出就当没有这项约束。
      const m = /100vh\s*-\s*(\d+(?:\.\d+)?)px/.exec(this.data.capStyle || '');
      if (m) cap = Math.min(cap, win - Number(m[1]));
      return Math.max(0, cap);
    },

    /**
     * 量一次面板**当前的可见高度**，回调出去（拿不到就不回调）。
     * 只用于**开场铺夹紧值** —— 那一刻还没夹紧过，量到的就是 auto 的真实高度。
     *
     * ⚠️ 这里用 `boundingClientRect` 而不是 `fields({size:true})`：开场 300ms 时面板
     *    已经 `.up`（transform 归零），视觉矩形 == 布局尺寸，两者等价；
     *    而 `boundingClientRect` 在旧基础库上支持面更广，铺初值不值得为它冒兼容风险。
     *    ⚠️ 但**绝不能**拿它去算高度差（拖拽/回弹期间会量到含位移的视觉矩形）。
     */
    _measurePanelH(cb) {
      const q = this.createSelectorQuery && this.createSelectorQuery();
      if (!q || !q.select || !q.exec) return;
      q.select('.sheet-panel').boundingClientRect(function (rect) {
        cb(rect && rect.height ? rect.height : 0);
      }).exec();
    },

    /**
     * 下发夹紧值（成对的 min-height + max-height）。`animate=false` 时**不挂**过渡类。
     *
     * ⚠️ 每次都成对写全量值，而不是「只写变化的那个」：漏掉任何一个方向，
     *    面板都会被钉死在旧值上（变高时 max-height 停在旧值 ⇒ 顶不上去）。
     * ⚠️ animate 时**必须分两拍**：先只挂过渡类（高度不动），等一帧（TRANSITION_ARM_MS）
     *    再改高度值。同一批 setData 里既加 class 又改高度，渲染层会把它合并成一次样式
     *    提交 ⇒ 浏览器看不到「旧值 + 过渡属性已生效」这个起点，结果是
     *    **不报错、但一点动画都不播**（用户反馈「几乎没有平滑的降低动画」的另一半原因）。
     */
    _setResizeClamp(px, animate) {
      if (this._resizeAnimTimer) { clearTimeout(this._resizeAnimTimer); this._resizeAnimTimer = null; }
      if (this._resizeEndTimer) { clearTimeout(this._resizeEndTimer); this._resizeEndTimer = null; }
      const style = 'min-height:' + px + 'px; max-height:' + px + 'px;';
      if (!animate) {
        this.setData({ resizeStyle: style, resizeCls: '' });
        return;
      }
      const self = this;
      this.setData({ resizeCls: 'animating' });        // 第 1 拍：只挂过渡类
      this._resizeAnimTimer = setTimeout(function () { // 第 2 拍：再改高度
        self._resizeAnimTimer = null;
        self.setData({ resizeStyle: style });
      }, TRANSITION_ARM_MS);
      // 过渡跑完撤掉过渡类，免得下一次内容变化时从旧曲线起播。
      this._resizeEndTimer = setTimeout(function () {
        self._resizeEndTimer = null;
        self.setData({ resizeCls: '' });
        // ⚠️ 补算被重入保护挡掉的那一次（v1.0.7）：过渡期间内容又变了一次时，
        //    `_animateResize` 只置 pending 就返回了 —— 不在这里补算，那次高度变化就永久丢失。
        if (self._resizePending) {
          self._resizePending = false;
          self._animateResize();
        }
      }, TRANSITION_ARM_MS + RESIZE_ANIM_MS + 40);
    },

    /**
     * 播一段高度过渡：夹紧值 from → to（两端都是显式 px，浏览器直接插值）。
     * ⚠️ 真正的逐帧插值由浏览器完成，JS 只负责给出两端；`_lastPanelH` 记的是
     *    **目标值**（不是当前可见值）—— 下一次比较用的是它。
     */
    _playResize(to) {
      this._lastPanelH = to;
      this._setResizeClamp(to, true);
    },
    /**
     * 使用方**切换了内容板块**后调用：把 body 滚回顶部（1.0.6 请假弹层「今日 ⇄ 历史」）。
     * ⚠️ 与 `resizeScroll()` 是两件事：resize 只夹紧越界偏移、不会把偏移拉回 0。
     *    板块高度差大时不置顶，新板块会被旧偏移顶出视野 = 一片空白。
     */
    scrollTop() {
      const sc = this.selectComponent('#sheetScroll');
      if (sc && sc.scrollTop) sc.scrollTop();
    },
    /**
     * 打开后**补量一次** body 的可滚动范围（v1.0.6）。
     *
     * 为什么要放在组件里而不是让每个使用方自己调：
     *   所有弹层都是「先挂载空壳 → 数据回来再填」，spring-scroll 的 `ready()` 量到的
     *   是空壳高度（`_maxScroll = 0`）；手势起点 `onStart` 虽然也会重测，但那是
     *   **异步**的 —— 第一下的位移用旧值算，落在一个矮范围里被夹住，手感就是「滑不动」。
     * ⚠️ 80ms 是等「挂载 → 首帧渲染 → 使用方的 setData」这一拍，不是等动画
     *    （面板是 transform 位移，不改变布局尺寸，所以不用等 240ms 的入场过渡）。
     */
    _scheduleResize() {
      if (this._resizeTimer) clearTimeout(this._resizeTimer);
      this._resizeTimer = setTimeout(() => {
        this._resizeTimer = null;
        this.resizeScroll();
      }, 80);
    },

    /* ================= 拖拽（v0.7.32） ================= */

    /** 量一次面板高度（关闭阈值 = 一半，遮罩衰减也用它）。异步，命中前用兜底值。 */
    _measure() {
      const q = this.createSelectorQuery && this.createSelectorQuery();
      if (!q || !q.select) return;
      const sel = q.select('.sheet-panel');
      if (!sel || typeof sel.boundingClientRect !== 'function') return;
      sel.boundingClientRect((rect) => {
        if (rect && rect.height) this._panelH = rect.height;
      }).exec();
    },

    /** 当前位移（px，0=打开态）：有动画在跑就按同一条曲线近似解出来（打断用） */
    _curOffset() {
      const a = this._anim;
      if (!a) return this._applied || 0;
      const p = a.dur ? clamp((Date.now() - a.t0) / a.dur, 0, 1) : 1;
      return a.from + (a.to - a.from) * easeOutApprox(p);
    },

    /** 打断：把正在跑的动画收干，停到当前位置 */
    _freeze() {
      if (!this._anim) return;
      this._applied = this._curOffset();
      this._anim = null;
      if (this._dragTimer) { clearTimeout(this._dragTimer); this._dragTimer = null; }
    },

    _panelStyle(y) {
      return 'transform: translateY(' + y.toFixed(2) + 'px); transition: none;';
    },
    /** 遮罩跟着位移线性减淡（拖到底 = 全透明） */
    _maskStyle(y) {
      const h = this._panelH || 1;
      const o = clamp(1 - y / h, 0, 1);
      return 'opacity: ' + o.toFixed(3) + '; transition: none;';
    },

    onHeadStart(e) {
      if (!this.data.draggable || !this.data.active) return;
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      if (!t) return;
      // 关闭按钮等「点按型」子元素不参与拖动（避免一碰标题栏就进入 dragging 态）
      const ds = (e.target && e.target.dataset) || {};
      if (ds.nodrag) return;
      this._measure();
      this._freeze();                                  // ⑤ 接住正在跑的回弹/关闭动画
      const base = this._applied || 0;
      this._drag = {
        y0: t.clientY, base, lastY: t.clientY, lastT: Date.now(), v: 0, moved: false
      };
      this.setData({ dragging: true, dragStyle: this._panelStyle(base), maskStyle: this._maskStyle(base) });
    },

    onHeadMove(e) {
      const d = this._drag;
      if (!d || !this.data.dragging) return;
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      if (!t) return;
      const now = Date.now();
      const raw = t.clientY - d.y0 + d.base;            // 向下为正
      // ② 向上超过原位 → rubber-banding（指数衰减，最多再拉 RUBBER_MAX）
      const y = raw < 0 ? -rubber(-raw) : raw;
      const dt = now - d.lastT;
      if (dt > 0) d.v = (t.clientY - d.lastY) / dt;     // px/ms（向下为正）
      d.lastY = t.clientY;
      d.lastT = now;
      if (Math.abs(raw) > 3) d.moved = true;
      this._applied = y;
      this.setData({ dragStyle: this._panelStyle(y), maskStyle: this._maskStyle(y) });
    },

    onHeadEnd() {
      const d = this._drag;
      this._drag = null;
      if (!d || !this.data.dragging) return;
      const y = this._applied || 0;
      const h = this._panelH || 480;
      const v = d.v || 0;
      // ③ 位移 + 速度共同判定：滑过「关闭阈值」或快速下滑轻扫 → 关闭；否则吸附到最近档。
      // ⚠️ 没有中间档时关闭阈值仍是面板一半（维持旧弹层手感）；有中间档（#3）时放宽到 0.92h，
      //    否则拖到半开 peek（0.45h）会被误判为「过半关闭」，三档吸附就建不起来。
      const hasDetents = !!(Array.isArray(this.properties.detents) && this.properties.detents.length);
      const closeRatio = hasDetents ? 0.92 : 0.5;
      // ③ 位移 + 速度双判据：无中间档时滑过面板一半（y > h / 2）即关；有中间档（#3）时
      //    阈值放宽到 0.92h，否则拖到半开 peek（0.45h）会被误判关闭。快速下滑轻扫（v > FLICK_V）无论哪种都关。
      if ((!hasDetents && y > h / 2) || y > h * closeRatio || v > FLICK_V) { this._closeOut(y, h, v); return; }
      this._snapTo(y, h, v, hasDetents);
    },

    /* ================= 小横条：三档磁吸定高（v1.0.9.21） =================
     * 与标题栏的下拉关闭是**两套手势**：这里只改 min/max-height 夹紧值，
     * 不碰 transform，所以不会和半开档 / 关闭动画互相打断。
     * 默认 = 内容自适应（「全部」筛选刚好把请假人员露全）；首次切筛选或拖小横条
     * 即锁定高度，之后内容怎么变都不动面板；关闭丢掉锁定 ⇒ 重开又回默认。 */

    /**
     * 档位像素高 = 窗口高 × 比例，再夹到面板上限。
     * 拿不到窗口高 / 没传档位 ⇒ 返回 []，松手退回 v1.0.9.20 的自由夹取（不硬停）。
     */
    _detentPx() {
      const raw = Array.isArray(this.properties.resizeDetents) ? this.properties.resizeDetents : [];
      const app = getApp && getApp();
      const win = (app && app.globalData && app.globalData.windowHeight) || 0;
      if (!win || !raw.length) return [];
      const cap = this._capPx() || win * CAP_RATIO;
      const arr = [];
      raw.forEach(function (r) {
        const n = Number(r);
        if (n > 0 && n < 1) arr.push(Math.round(clamp(n * win, 1, cap)));
      });
      return arr.sort(function (a, b) { return a - b; });
    },

    /**
     * 首次切筛选时固化当前高度：把「全部」下刚好露全人员的高度记为 _userH，
     * 之后 _animateResize 早退 ⇒ 切其它类型不再忽高忽低。
     * 已经拖过档位的不再改（尊重用户手动选的档）。
     */
    lockHeight() {
      if (!this.properties.resizeHandle || this._userH) return;
      const h = this._lastPanelH || this._panelH || 0;
      if (!h) return;
      this._userH = h;
      this._lastPanelH = h;
      this._setResizeClamp(h, false);
    },

    /** 按下小横条：记下起始高度与档位，停掉正在播的高度补间（跟手期不要过渡） */
    onGrabStart(e) {
      if (!this.properties.resizeHandle || !this.data.active) return;
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      if (!t) return;
      if (this._resizeAnimTimer) { clearTimeout(this._resizeAnimTimer); this._resizeAnimTimer = null; }
      if (this._resizeEndTimer) { clearTimeout(this._resizeEndTimer); this._resizeEndTimer = null; }
      this._resizePending = false;
      this.setData({ resizeCls: '' });
      const base = this._userH || this._lastPanelH || this._panelH || 0;
      this._resizeDrag = {
        y0: t.clientY, h0: base, lastY: t.clientY, lastT: Date.now(), v: 0,
        moved: false, h: base, detents: this._detentPx()
      };
      if (!base) {
        const self = this;
        this._measurePanelH(function (h) { if (self._resizeDrag && h) self._resizeDrag.h0 = h; });
      }
    },

    /** 跟手改高度：向下拖变矮、向上拖变高；越界用既有 rubber() 指数衰减顶住 */
    onGrabMove(e) {
      const d = this._resizeDrag;
      if (!d) return;
      const t = (e.touches && e.touches[0]) || (e.changedTouches && e.changedTouches[0]);
      if (!t) return;
      const now = Date.now();
      const dt = now - d.lastT;
      if (dt > 0) d.v = (t.clientY - d.lastY) / dt;   // px/ms（向下为正）
      d.lastY = t.clientY;
      d.lastT = now;
      const delta = t.clientY - d.y0;
      if (Math.abs(delta) > 3) d.moved = true;
      const h0 = d.h0 || MIN_RESIZE_H;
      let h = h0 - delta;
      const detents = d.detents || [];
      const cap = this._capPx() || Math.round(h0 * 1.4);
      // 软边界：最高/最低档之外再留 SNAP_EDGE 余量，越过才用 rubber 阻尼（不是硬停）
      const lo = detents.length ? detents[0] - SNAP_EDGE : MIN_RESIZE_H;
      const hi = detents.length ? detents[detents.length - 1] + SNAP_EDGE : cap;
      if (h < lo) h = lo - rubber(lo - h);
      if (h > hi) h = hi + rubber(h - hi);
      // 磁吸：进入半径后按接近程度把 h 往档位拉（越近吸得越紧，仍留一点跟手感）
      let target = null; let best = Infinity;
      detents.forEach(function (dh) {
        const gap = Math.abs(h - dh);
        if (gap < best) { best = gap; target = dh; }
      });
      if (target != null && best < SNAP_RADIUS) {
        h = h + (target - h) * SNAP_PULL * (1 - best / SNAP_RADIUS);
      }
      d.h = h;
      const px = Math.max(1, Math.round(h));
      // 成对下发：只写一头会出现「变高被 auto 顶上去 / 变矮被地板压回去」的硬跳。
      this.setData({ resizeStyle: 'min-height:' + px + 'px; max-height:' + px + 'px;' });
    },

    /** 松手：吸附到最近档（速度投影微调）→ 带 Bounce 的回弹落位 → 通知页面 */
    onGrabEnd() {
      const d = this._resizeDrag;
      this._resizeDrag = null;
      if (!d || !d.moved) return;                     // 只是点了一下小横条：不改高度
      const detents = d.detents || [];
      const raw = (d.h == null ? d.h0 : d.h) - (d.v || 0) * 40;
      let h;
      if (detents.length) {
        let best = Infinity;
        h = detents[0];
        detents.forEach(function (dh) {
          const gap = Math.abs(dh - raw);
          if (gap < best) { best = gap; h = dh; }
        });
      } else {
        const cap = this._capPx() || Math.round((d.h0 || 480) * 1.4);
        h = clamp(Math.round(raw), MIN_RESIZE_H, cap);   // 兼容老调用方：自由夹取
      }
      h = Math.round(h);
      this._userH = h;
      this._lastPanelH = h;
      this._setResizeClamp(h, true);                  // 两拍 + 回弹曲线
      this.triggerEvent('resize', { height: h });
    },

    /**
     * #3 自动初始档：挑「**下移最多、但正文最后一个按钮仍露得出**」的那一档。
     * ------------------------------------------------------------
     * 档位语义（别搞反）：detents 里存的是**面板下移比例** d ——
     *   d = 0   → 全开（露出 100%）
     *   d = 0.45 → 面板下移 45% → 只露出 55%
     *   d 越大 = 关得越低 = 露得越少。
     * 所以「最低位置」= **d 最大**的那一档，只要正文还露得全。
     *
     * ⚠️ 量不到正文高度（老基础库不支持 fields.scrollHeight / 节点还没渲染完）时
     *    **直接返回、保持全开** —— 宁可多露，也绝不能把「保存/删除」这类
     *    操作按钮藏到屏幕外点不到（那比"开得太高"严重得多）。
     *
     * @param {number} h 面板总高（px）
     */
    _autoDetent(h) {
      const self = this;
      const ds = (Array.isArray(this.properties.detents) ? this.properties.detents : []).filter(function (d) {
        return typeof d === 'number' && d > 0 && d < 1;
      });
      if (!ds.length) return;
      const q = wx.createSelectorQuery().in(this);
      q.select('.sheet-body-inner').fields({ scrollHeight: true, rect: true }, function () {});
      q.select('.sheet-drag').boundingClientRect(function () {});
      q.select('.sheet-footer').boundingClientRect(function () {});
      q.exec(function (res) {
        const body = res && res[0];
        const head = res && res[1];
        const foot = res && res[2];
        if (!body || !body.scrollHeight || !body.height) return;   // 量不到 → 保持全开
        const contentH = body.scrollHeight;
        const headH = head && head.height ? head.height : 0;
        const footH = foot && foot.height ? foot.height : 0;
        // 从最关到最开地试：第一个「正文露得全」的档就是答案
        const sorted = ds.slice().sort(function (a, b) { return b - a; });
        for (let i = 0; i < sorted.length; i++) {
          const d = sorted[i];
          const visible = (1 - d) * h - headH - footH;
          if (visible >= contentH) {
            self._springTo(d * h, self._applied || 0, 0);
            return;
          }
        }
        // 最低的档也露不全 → 用 detents 里最小的那一档（比全开省，但仍尽量多露）
        let minD = ds[0];
        for (let i = 1; i < ds.length; i++) { if (ds[i] < minD) minD = ds[i]; }
        self._springTo(minD * h, self._applied || 0, 0);
      });
    },

    /** 计算吸附档的像素位置：全开(0) + 各中间档(detents × 面板高)。detents 空则只有 [0]。 */
    _restYs(h) {
      const ds = Array.isArray(this.properties.detents) ? this.properties.detents : [];
      const arr = [0];
      ds.forEach((r) => {
        const rr = Number(r);
        if (rr > 0 && rr < 1) arr.push(rr * h);
      });
      return arr;
    },

    /** 松手吸附：按「位移 + 速度投影」选最近档，再弹簧落位（#3 三档吸附） */
    _snapTo(y, h, v) {
      const rests = this._restYs(h);
      // 速度投影：把当前位置沿松手速度方向推一小段，模拟「还会继续滑一点」，
      // 让快速轻扫也能正确落到目标档（而非停在起手位置）。
      const proj = y + (v || 0) * 100;
      let target = 0; let best = Infinity;
      rests.forEach((ry) => {
        const dd = Math.abs(ry - proj);
        if (dd < best) { best = dd; target = ry; }
      });
      this._springTo(target, y, v);
    },

    /** 弹簧落位到某个档（0 = 全开，peek = 半开）。非 0 档落定后**保留**内联 transform，
     *  否则清掉会弹回 .up 的 translateY(0)（#3 关键：半开档要能停住）。 */
    _springTo(targetY, fromY, v) {
      const speed = Math.max(Math.abs(v), 0.45);
      const dist = Math.abs(targetY - fromY);
      const dur = Math.round(clamp((dist / speed) * 0.9 + 90, MIN_MS, MAX_MS));
      this._anim = { t0: Date.now(), from: fromY, to: targetY, dur };
      // 全开用临界阻尼（不过冲）；其余档用轻微过冲的回弹曲线（更跟手）
      const ease = targetY === 0 ? 'cubic-bezier(.22,1.06,.36,1)' : 'cubic-bezier(.34,1.4,.64,1)';
      this.setData({
        dragging: false,
        dragStyle: 'transform: translateY(' + targetY + 'px); transition: transform ' + dur + 'ms ' + ease + ';',
        maskStyle: ''
      });
      this._finish(dur, () => {
        this._anim = null;
        this._applied = targetY;
        // 全开：交还 class 规则（.up = translateY(0)）；非 0 档：保留内联 transform 停住
        if (targetY === 0) this.setData({ dragStyle: '', maskStyle: '' });
      });
    },

    /** 回弹：时长由「剩余距离 / 松手速度」算出（速度越大越快，带一点回弹手感） */
    _springBack(y, v) { this._springTo(0, y, v); },

    /** 滑出关闭：先播完位移动画，再通知页面关（页面把 show 置 false）——「先动画后卸载」 */
    _closeOut(y, h, v) {
      const speed = Math.max(Math.abs(v), 0.5);
      const dur = Math.round(clamp(((h - y) / speed) * 0.9 + 80, MIN_MS, MAX_MS));
      this._anim = { t0: Date.now(), from: y, to: h, dur };
      this.setData({
        dragging: false,
        dragStyle: 'transform: translateY(' + h + 'px); transition: transform ' + dur
          + 'ms cubic-bezier(.4,0,.6,1);',
        maskStyle: 'opacity: 0; transition: opacity ' + dur + 'ms linear;'
      });
      this._finish(dur, () => {
        this._anim = null;
        this._applied = 0;
        // ⚠️ 这里**不清** dragStyle / maskStyle：交给 active 变 false 的 observer 清，
        //    否则清掉的那一帧遮罩会被 class 的 `.in` 拽回全不透明 → 闪一下。
        this.triggerEvent('close');
      });
    },

    _finish(dur, cb) {
      if (this._dragTimer) clearTimeout(this._dragTimer);
      this._dragTimer = setTimeout(() => {
        this._dragTimer = null;
        cb();
      }, dur + 16);
    }
  }
});
