/** 列表过渡公共模块：FLIP 换布局 + 增删过渡（v0.7.21 需求⑤）。 */

/* 时长与位移（唯一来源，页面不要各写一份）：FLIP 主飞行 / SETTLE 落位沉降(0=关过冲) /
 * OUT 离场渐隐塌缩 / IN 新增淡入；IN_Y 入场位移，SETTLE_Y 过冲幅度，SETTLE_MIN 短行程不补。 */
const MS = { FLIP: 220, SETTLE: 70, OUT: 240, IN: 200 };
const IN_Y = 16;
const SETTLE_Y = 4;
const SETTLE_MIN = 24;
const FLIP_EASE = 'cubic-bezier(.22,.61,.36,1)';  // 纯减速无过冲
const PLAIN_EASE = 'ease-out';
const FRAME_MS = 20;  // 两阶段对齐间隔：下一帧再挂过渡，否则同一次计算里起点/过渡同生效=不动

/* 系统「减弱动态效果」：开了就换数据不播过渡；wx.getSystemSetting 低版本可能不存在，须 try 包住。 */
function reduced() {
  let r = false;
  try {
    const s = wx.getSystemSetting && wx.getSystemSetting();
    r = !!(s && s.reducedMotion === 'enable');
  } catch (e) { r = false; }
  return r;
}

/* 量位置：measure(page, sel, key, cb) → cb({[key]:{top,h}})，sel 须能读到 dataset[key]（如 '.mb-row[data-id]'）。 */
function measure(page, sel, key, cb) {
  const q = page.createSelectorQuery();
  q.selectAll(sel).fields({ rect: true, size: true, dataset: true });
  q.exec((res) => {
    const map = {};
    ((res && res[0]) || []).forEach((el) => {
      if (!el || !el.dataset) return;
      const k = el.dataset[key];
      if (k === undefined || k === null) return;
      map[String(k)] = { top: Number(el.top) || 0, h: Number(el.height) || 0 };
    });
    cb(map);
  });
}

/* ① FLIP：o={sel,key,field,rows(),patch(rows),onInvert?(newMap),guard?(),after?}；
 * onInvert 在反向位移同拍插入页面自己的淡入（须自带 transition）；guard 返回 false 丢弃整链（可打断）。 */
function flip(page, o) {
  if (!page || !o || typeof page.setData !== 'function') return;
  const rows = o.rows() || [];
  const ok = () => !(typeof o.guard === 'function') || o.guard();
  if (reduced()) { page.setData(o.patch(rows)); if (o.after) o.after(); return; }

  measure(page, o.sel, o.key, (oldMap) => {
    // 第一拍：换数据（DOM 位置变了但无位移样式）
    page.setData(o.patch(rows), () => {
      measure(page, o.sel, o.key, (newMap) => {
        const moved = [];     // 需飞回的保留项
        const fresh = [];     // 新出现的项
        rows.forEach((r) => {
          if (!r) return;
          const k = String(r[o.key]);
          const a = oldMap[k];
          const b = newMap[k];
          if (a && b && Math.abs(a.top - b.top) > 1) {
            // 反向位移按回旧位置（关过渡，否则这一下自己就动了）
            r[o.field] = 'transform:translateY(' + (a.top - b.top) + 'px);transition:none';
            moved.push({ r, dy: a.top - b.top });
          } else if (b && !a) {
            // 新增项：从下方 16px 淡入
            r[o.field] = 'opacity:0;transform:translateY(' + IN_Y + 'px);transition:none';
            fresh.push(r);
          } else {
            r[o.field] = '';
          }
        });
        // 页面自己的搭车动画（可选）：在这一拍把「新出现的分组标题」等的入场样式写进去，
        // 与反向位移同拍生效：少一次渲染、不错位
        if (typeof o.onInvert === 'function') o.onInvert(newMap);

        page.setData(o.patch(rows), () => {
          // 第二拍：放开过渡回真实位置
          setTimeout(() => {
            if (!ok()) return;
            moved.forEach((m) => {
              m.r[o.field] = 'transform:translateY(0);transition:transform ' + MS.FLIP + 'ms ' + FLIP_EASE;
            });
            fresh.forEach((r) => {
              r[o.field] = 'opacity:1;transform:translateY(0);transition:opacity ' + MS.IN + 'ms ' + PLAIN_EASE
                + ',transform ' + MS.IN + 'ms ' + PLAIN_EASE;
            });
            page.setData(o.patch(rows), () => {
              // 尾段（可关）：越过目标 4px 再落回（真实第二段位移）
              const need = MS.SETTLE > 0 ? moved.filter((m) => Math.abs(m.dy) >= SETTLE_MIN) : [];
              setTimeout(() => {
                if (!ok()) return;
                need.forEach((m) => {
                  m.r[o.field] = 'transform:translateY(' + (m.dy > 0 ? -SETTLE_Y : SETTLE_Y) + 'px);transition:transform '
                    + MS.SETTLE + 'ms ' + PLAIN_EASE;
                });
                if (need.length) page.setData(o.patch(rows));

                setTimeout(() => {
                  if (!ok()) return;
                  // 收尾：清内联样式（不写 transition = 不播动画归位）
                  moved.forEach((m) => { m.r[o.field] = ''; });
                  fresh.forEach((r) => { r[o.field] = ''; });
                  page.setData(o.patch(rows), () => { if (o.after) o.after(); });
                }, need.length ? MS.SETTLE : 0);
              }, MS.FLIP);
            });
          }, FRAME_MS);
        });
      });
    });
  });
}

/* ② 增删过渡（筛选 / 视图切换） */

/** 保留+离场+新增并集（阶段 A/B 共用，保 DOM 顺序稳定）：只减→cur，只增→target，增减并存→以 cur 为骨架插入。 */
function mergeUnion(cur, target, key) {
  const cset = {};
  cur.forEach((r) => { cset[String(r[key])] = true; });
  const hasExit = target.length < cur.length;
  const hasNew = (() => {
    const tset = {};
    target.forEach((r) => { tset[String(r[key])] = true; });
    return cur.some((r) => !tset[String(r[key])]);
  })();

  if (!hasExit) return target.slice();          // 只增不减
  if (!hasNew) return cur.slice();              // 只减不增
  const tset = {};
  target.forEach((r) => { tset[String(r[key])] = true; });
  const out = [];
  let inserted = false;
  cur.forEach((r) => {
    if (!inserted && !tset[String(r[key])]) {
      target.forEach((t) => { if (!cset[String(t[key])]) out.push(t); });
      inserted = true;
    }
    out.push(r);
  });
  if (!inserted) target.forEach((t) => { if (!cset[String(t[key])]) out.push(t); });
  return out;
}

/** 筛选/视图切换：o={sel,key,field,cur(),next(cur),patch(rows),rowHeight?}；离场渐隐塌缩、新增展开淡入。 */
function filterSwap(page, o) {
  if (!page || !o || typeof page.setData !== 'function') return;
  const cur = o.cur() || [];
  const target = o.next(cur) || [];
  const ok = () => !(typeof o.guard === 'function') || o.guard();

  if (reduced()) { page.setData(o.patch(target)); return; }

  const tset = {};
  target.forEach((r) => { tset[String(r[o.key])] = true; });
  const cset = {};
  cur.forEach((r) => { cset[String(r[o.key])] = true; });
  const exiting = cur.filter((r) => !tset[String(r[o.key])]);
  const entering = target.filter((r) => !cset[String(r[o.key])]);
        // 只重排无增删：直接换数据
        if (!exiting.length && !entering.length) { page.setData(o.patch(target)); return; }

  const union = mergeUnion(cur, target, o.key);

  measure(page, o.sel, o.key, (now) => {
    if (!ok()) return;
    const hs = Object.keys(now).map((k) => now[k].h).filter((h) => h > 0).sort((a, b) => a - b);
    const unit = o.rowHeight || (hs.length ? Math.round(hs[Math.floor(hs.length / 2)]) : 64);

    // ── 阶段 A：把起点钉住（**不带 transition**，所以这一拍不会动）
    exiting.forEach((r) => {
      const m = now[String(r[o.key])];
      r[o.field] = 'max-height:' + Math.round((m && m.h) || unit) + 'px';
    });
    entering.forEach((r) => { r[o.field] = 'max-height:0px;opacity:0;transform:translateY(' + IN_Y + 'px)'; });

    page.setData(o.patch(union), () => {
      setTimeout(() => {
        if (!ok()) return;
        // ── 阶段 B：挂上过渡 + 目标值（离场塌缩、新增展开并淡入）
        exiting.forEach((r) => {
          r[o.field] = 'max-height:0px;opacity:0;padding-top:0;padding-bottom:0;margin-bottom:0;overflow:hidden;'
            + 'transition:max-height ' + MS.OUT + 'ms ' + PLAIN_EASE + ',opacity 180ms ' + PLAIN_EASE
            + ',padding ' + MS.OUT + 'ms ' + PLAIN_EASE + ',margin ' + MS.OUT + 'ms ' + PLAIN_EASE;
        });
        entering.forEach((r) => {
          r[o.field] = 'max-height:' + unit + 'px;opacity:1;transform:translateY(0);overflow:hidden;'
            + 'transition:max-height ' + MS.OUT + 'ms ' + PLAIN_EASE
            + ',opacity ' + MS.IN + 'ms ' + PLAIN_EASE + ',transform ' + MS.IN + 'ms ' + PLAIN_EASE;
        });
        page.setData(o.patch(union), () => {
          setTimeout(() => {
            if (!ok()) return;
            // ── 阶段 C：动画播完才真正删掉离场项 / 松开新增项的高度钳制
            entering.forEach((r) => { r[o.field] = 'max-height:none'; });
            exiting.forEach((r) => { r[o.field] = ''; });
            page.setData(o.patch(target), () => {
              entering.forEach((r) => { r[o.field] = ''; });
              page.setData(o.patch(target), () => { if (o.after) o.after(); });
            });
          }, MS.OUT + FRAME_MS);
        });
      }, FRAME_MS);
    });
  });
}

module.exports = { flip, filterSwap, measure, reduced, MS, IN_Y, SETTLE_Y, SETTLE_MIN, FRAME_MS };
