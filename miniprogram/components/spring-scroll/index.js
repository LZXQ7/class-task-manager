/**
 * spring-scroll —— 微信原生 <scroll-view> 弹性滚动薄壳（Stage 4A，v1.0.9.49）
 *
 * 原地替代旧版 JS 弹簧循环，彻底消除滚动期 60Hz 跨线程 setData（降至 0 次/秒），
 * 同时 100% 保留全仓 9 处引用点与 bottom-sheet 高度过渡契约（_measure/contentHeight/resize/scrollTop/finishRefresh）。
 */
Component({
  options: { addGlobalClass: false, multipleSlots: false },
  properties: {
    /** 是否允许下拉刷新（默认关；列表型页开启） */
    refreshable: { type: Boolean, value: false }
  },
  data: {
    _refreshing: false,
    _scrollTop: 0
  },
  lifetimes: {
    created() {
      this._viewportH = 0;
      this._contentH = 0;
      this._maxScroll = 0;
      this._topFlip = false;
    },
    ready() {
      this._measure();
    }
  },
  methods: {
    /** 测量视口与内容自然高度，供 bottom-sheet 高度夹紧与上限计算使用 */
    _measure(cb) {
      const q = this.createSelectorQuery();
      q.select('.ss-viewport').fields({ size: true });
      q.select('.ss-content').fields({ size: true });
      q.exec((res) => {
        if (res && res[0] && res[1]) {
          this._viewportH = res[0].height;
          this._contentH = res[1].height;
          this._maxScroll = Math.max(0, this._contentH - this._viewportH);
        }
        if (typeof cb === 'function') cb();
      });
    },

    /** 返回当前内容自然高度（px，未量出时返回 0） */
    contentHeight() {
      return this._contentH || 0;
    },

    /** 外部内容高度变化后重测，并在 _contentH/_maxScroll 更新后再触发回调 */
    resize(cb) {
      this._measure(() => {
        this._maxScroll = Math.max(0, (this._contentH || 0) - (this._viewportH || 0));
        if (typeof cb === 'function') cb();
      });
    },

    /** 外部切换内容板块后置顶（0 / 0.001 微差交替，防微信同值忽略） */
    scrollTop() {
      this._topFlip = !this._topFlip;
      this.setData({ _scrollTop: this._topFlip ? 0 : 0.001 });
      this._measure();
    },

    /** 原生下拉刷新触发（无系统圆环，仅透传 refresh 事件） */
    onNativeRefresh() {
      if (!this.data.refreshable) return;
      this.setData({ _refreshing: true });
      this.triggerEvent('refresh');
    },

    /** 父组件刷新完成后调用：收起原生下拉刷新状态 */
    finishRefresh() {
      this.setData({ _refreshing: false });
    }
  }
});
