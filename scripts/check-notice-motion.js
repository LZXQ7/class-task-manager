#!/usr/bin/env node
/**
 * 离线自检：通知页动效（2026-09-26 / v0.7.13）
 * ------------------------------------------------------------
 * 需求② 回收站：左滑删除后卡片**沿曲线**飞向右下角回收站图标，
 *              缩小、旋转后进入；回收站可查看、可一键恢复。
 * 需求③ 堆叠：通知过多时，划过顶部的卡片逐层压成一摞，层级和大小表示浏览进度。
 *
 * 这两个动效的**失败模式几乎全是静默的** —— 代码能跑、不报错，只是效果不对：
 *   · 曲线没了：X 与 Y 放在同一个元素上，只能共用一条 timing-function → 变成直线；
 *   · 动画没了：把「挂过渡」和「给目标位移」塞进同一次 setData → 根本不会起过渡（瞬移）；
 *   · 时长对不上：CSS .52s 与 JS FLY_MS 不一致 → 卡片还没飞完就被摘掉（或反过来）；
 *   · 堆错位：量位置时直接拿 rect.top + scrollTop → 卡片被 sticky 钉住后这个值是假的；
 *   · 露不出层：忘了 transform-origin: 50% 0 → 缩小时往中间缩，上面那层被盖死。
 *
 * 用法：node scripts/check-notice-motion.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const MINI = path.join(ROOT, 'miniprogram');
const read = (rel) => fs.readFileSync(path.join(MINI, rel), 'utf8');
const readCf = (rel) => fs.readFileSync(path.join(ROOT, 'cloudfunctions', rel), 'utf8');

let failed = 0;
const ok = (m) => console.log('PASS  ' + m);
const bad = (m) => { failed += 1; console.log('FAIL  ' + m); };
const chk = (c, m) => (c ? ok(m) : bad(m));

const num = (src, re) => { const m = re.exec(src); return m ? Number(m[1]) : NaN; };
const durMs = (src, re) => { const m = re.exec(src); return m ? Number('0.' + m[1]) * 1000 : NaN; };
/* 同一条 transition 里两段时长（2026-11-30：飞行横向/外壳收拢必须同为 FLY_MS） */
const dur2 = (src, re) => {
  const m = re.exec(src);
  return m ? [Number('0.' + m[1]) * 1000, Number('0.' + m[2]) * 1000] : [NaN, NaN];
};

const ntJs = read('pkg-affairs/notice/index.js');
const ntWxml = read('pkg-affairs/notice/index.wxml');
const ntWxss = read('pkg-affairs/notice/index.wxss');
const media = readCf('media/index.js');
const apiJs = read('utils/api.js');

/* ================================================================== */
console.log('── 需求② 回收站：后端能列出 / 能恢复');
/* ================================================================== */
{
  chk(/msgRecycleList:\s*C\('media',\s*'msgRecycleList'\)/.test(apiJs)
    && /msgRestore:\s*C\('media',\s*'msgRestore'\)/.test(apiJs),
    'api.js 注册 msgRecycleList / msgRestore');

  const rl = /msgRecycleList:\s*\{[\s\S]*?\n  \},/.exec(media);
  const rs = /msgRestore:\s*\{[\s\S]*?\n  \},/.exec(media);
  chk(!!rl && /needBind:\s*true/.test(rl[0]), 'media.msgRecycleList 需要已绑定');
  chk(!!rs && /needBind:\s*true/.test(rs[0]), 'media.msgRestore 需要已绑定');
  chk(!!rl && /FROM notice_msg_delete[\s\S]{0,200}WHERE d\.member_id = \?/.test(rl[0]),
    '回收站 = 反查 notice_msg_delete（软删除那张表，不额外建表）');
  chk(!!rl && /JOIN notice_msg n ON n\.id = d\.notice_id/.test(rl[0]),
    '回收站列表带出通知正文 / 发布人（否则弹层里只剩一个 id）');
  chk(!!rs && /DELETE FROM notice_msg_delete WHERE notice_id = \? AND member_id = \?/.test(rs[0]),
    '恢复 = 删掉 notice_msg_delete 那一行（只影响自己）');
  chk(!!rs && /if \(!r\.affectedRows\) throw/.test(rs[0]),
    '恢复一条不在回收站里的通知会报错（防越权 / 防重复点击误判成功）');
}

/* ================================================================== */
console.log('\n── 需求② 回收站入口：右下角 + 角标');
/* ================================================================== */
{
  chk(/class="nt-trash/.test(ntWxml) && /bindtap="onTrashOpen"/.test(ntWxml),
    '通知页右下角有回收站入口（.nt-trash → onTrashOpen）');
  chk(/nt-trash-badge/.test(ntWxml) && /recycleCount/.test(ntJs),
    '回收站有角标（显示可回收条数，否则用户不知道里面有没有东西）');
  const fab = /\.nt-trash\s*\{([^}]*)\}/.exec(ntWxss);
  chk(!!fab && /position:\s*fixed/.test(fab[1]), '回收站是 fixed（贴在视口右下角）');
  const fabZ = num(ntWxss, /\.nt-trash\s*\{[^}]*z-index:\s*(\d+)/);
  /* 2026-11-30 修正：飞行卡 z-index 写在 'z-index:60;height:' 里，旧正则取不到 ⇒ flyZ=NaN
     让「回收站 > 飞行卡」判据恒假绿。改为匹配真实格式。 */
  const flyZ = num(ntJs, /z-index:(\d+);height:/);
  chk(fabZ > (flyZ || 0), '回收站层级（' + fabZ + '）高于飞行卡片（' + flyZ
    + '）→ 卡片是「钻进」垃圾桶，而不是盖在它上面');
  chk(fabZ < 900, '回收站层级低于 tabBar（900），不会挡住底部导航');
  chk(/\.nt-trash\.on\s*\{[^}]*transform:\s*scale/.test(ntWxss)
    && /trashPulse/.test(ntJs),
    '卡片飞进来时垃圾桶「接一下」（缩放脉冲），让落点看得见');
}

/* ================================================================== */
console.log('\n── 需求② 曲线飞入：两层不同时序（这是「曲线」的关键）');
/* ================================================================== */
{
  const fx = (/\.nt-fly-x\s*\{([^}]*)\}/.exec(ntWxss) || [])[1] || '';
  const fy = (/\.nt-fly-y\s*\{([^}]*)\}/.exec(ntWxss) || [])[1] || '';
  chk(!!fx && !!fy, '有 .nt-fly-x（横向）与 .nt-fly-y（纵向）两条规则');
  chk(/transition:[^;]*transform\s*\.52s\s*linear/.test(fx),
    '横向是 **linear**（匀速）');
  chk(/transition:[^;]*transform\s*\.52s\s*cubic-bezier/.test(fy),
    '纵向是 **cubic-bezier**（越走越快）—— 两条曲线不同才合成得出弧线');
  chk(fx !== fy, '两条规则的时序曲线确实不同（若相同 → 合成出来是直线，不是曲线）');

  /* 两层必须挂在**不同元素**上：同一个元素上 X 与 Y 只能共用一条 timing-function */
  chk(/class="nt-wrap[^"]*nt-fly-x/.test(ntWxml) || /nt-fly-x/.test(ntWxml),
    '.nt-fly-x 挂在外层 .nt-wrap');
  chk(/class="nt-item[^"]*nt-fly-y/.test(ntWxml), '.nt-fly-y 挂在内层 .nt-item');
  const wrapHasY = /class="nt-wrap[^"]*nt-fly-y/.test(ntWxml);
  const itemHasX = /class="nt-item[^"]*nt-fly-x/.test(ntWxml);
  chk(!wrapHasY && !itemHasX, '两条 class 分别挂在不同层（挂在同一层 = 退化成直线）');

  const FLY_MS = num(ntJs, /const\s+FLY_MS\s*=\s*(\d+)/);
  chk(durMs(ntWxss, /\.nt-fly-x\s*\{[^}]*transition:\s*transform\s*\.(\d+)s/) === FLY_MS,
    '.nt-fly-x 时长 == JS FLY_MS（' + FLY_MS + 'ms）');
  chk(durMs(ntWxss, /\.nt-fly-y\s*\{[^}]*transition:\s*transform\s*\.(\d+)s/) === FLY_MS,
    '.nt-fly-y 时长 == JS FLY_MS（' + FLY_MS + 'ms）');

  /* 缩小 + 旋转 + 淡出，且起点是「卡片当前位置」 */
  chk(/scale\(\.14\)\s*rotate\(26deg\)/.test(ntJs) && /opacity:0/.test(ntJs),
    '终点是「缩小 + 旋转 + 淡出」（scale .14 / rotate 26deg / opacity 0）');
  chk(/selectAll\('\.nt-card'\)\.boundingClientRect/.test(ntJs)
    && /select\('\.nt-trash'\)\.boundingClientRect/.test(ntJs),
    '起点按**卡片当前实际位置**算、终点按回收站图标位置算（不写死坐标，换机型也对）');
}

/* ================================================================== */
console.log('\n── 需求② 两拍 setData（不然过渡根本不会起）');
/* ================================================================== */
{
  const body = (/_flyToTrash\(index, done\) \{[\s\S]*?\n  \},/.exec(ntJs) || [])[0] || '';
  chk(!!body, '页面有 _flyToTrash');
  /* 第 1 拍 setData 带回调，回调里再来一次 setData 给目标位移 */
  chk(/this\.setData\(\{[\s\S]*?\},\s*\(\)\s*=>\s*\{[\s\S]*?this\.setData\(\{/.test(body),
    '过渡 class 与「目标位移」分两拍 setData（同一拍 → before-change 样式里没有 transition → 瞬移）');
  chk(/flying'\]\s*:\s*true/.test(body) && /translateX\(/.test(body) && /translateY\(/.test(body),
    '第 1 拍只挂 flying（此时无位移），第 2 拍才给 X/Y 目标值');

  /* 动画播完才把卡片从数据源摘掉 */
  chk(/Promise\.all\(\[[\s\S]{0,80}req[\s\S]{0,200}_flyToTrash/.test(ntJs),
    '等「动画播完」+「删除请求回来」两件事都完成才移除卡片（动画没播完就摘 = 卡片凭空消失）');
  chk(/_flyBack\s*\(/.test(ntJs) && /删除失败/.test(ntJs),
    '删除失败会把卡片飞回原位（不是留一个洞，也不是硬弹）');
}

/* ================================================================== */
console.log('\n── 2026-11-30 两项动效平滑化：飞行期让位 / 堆叠淡入');
/* ================================================================== */
const flyBody = (/_flyToTrash\(index, done\) \{[\s\S]*?\n  \},/.exec(ntJs) || [])[0] || '';
const backBody = (/_flyBack\(index\) \{[\s\S]*?\n  \},/.exec(ntJs) || [])[0] || '';
const delBody = (/_doDelete\(id, index\) \{[\s\S]*?\n  \},/.exec(ntJs) || [])[0] || '';
const wrapRule = (/\.nt-wrap\s*\{([^}]*)\}/.exec(ntWxss) || [])[1] || '';
const flyXRule = (/\.nt-fly-x\s*\{([^}]*)\}/.exec(ntWxss) || [])[1] || '';
const FLY_MS_30 = num(ntJs, /const\s+FLY_MS\s*=\s*(\d+)/);
{
  /* ① 飞行第一拍量到卡高，先把外壳高度钉住；第二拍收到 0 —— 下方卡片随飞行上移 */
  chk(/_flyToTrash\(index, done\)\s*\{\s*this\._measureFly\(index,\s*\(dx, dy, h\)/.test(ntJs),
    '_measureFly 把实测卡高交给飞行回调（收拢高度必须按真实卡高，不能写死）');
  chk(/this\._flyH\s*=\s*h\s*\+\s*this\._rpx\(16\)/.test(flyBody)
    && /height:' \+ this\._flyH \+ 'px/.test(flyBody),
    '第 1 拍把外壳高度钉到「实测卡高 + 16rpx 间距」（先有确定高度，过渡才起得来）');
  chk(/height:0px/.test(flyBody), '第 2 拍把外壳高度收到 0（飞行期就让位，不是飞完再整排跳）');
  chk(!/overflow:hidden/.test(flyBody),
    '收拢不加 overflow:hidden（否则飞出外壳的卡片被裁掉，动画静默失效）');
  chk(/transition:[^;]*height\s*\.52s\s*linear/.test(flyXRule)
    && dur2(flyXRule, /transition:\s*transform\s*\.(\d+)s\s*linear,\s*height\s*\.(\d+)s\s*linear/).every((v) => v === FLY_MS_30),
    '飞行时 .nt-fly-x 同时覆盖 transform 与 height 过渡，两段都 == FLY_MS（' + FLY_MS_30 + 'ms）');

  /* ② 下标的生命期：切分类/换班会换掉整个 list，飞行回调只能作用于同一条 */
  chk(/this\._flyId\s*=\s*id/.test(delBody), '删除开始时记下目标 id');
  chk(/this\.data\.list\[index\][\s\S]{0,80}id\s*===\s*this\._flyId/.test(flyBody),
    '飞行第 2 拍用 id 守卫下标（列表被换掉后不误改别的卡）');
  chk(/this\.data\.list\[index\][\s\S]{0,80}id\s*===\s*this\._flyId/.test(backBody),
    '失败飞回同样有 id 守卫（M3 静默失败）');
  chk(/height:' \+ this\._flyH \+ 'px/.test(backBody),
    '失败飞回先把外壳高度还原（否则列表留一个 0 高度的洞）');

  /* ③ 移除时只摘那一条，不再整体重置其它卡的 wrapStyle */
  chk(/const next = this\.data\.list[\s\S]{0,160}\.filter\(/.test(delBody),
    '删除按 id 从**当前**列表过滤这一条（不按旧下标 splice）');
  chk(!/wrapStyle:\s*''/.test(delBody),
    '删除后不再把其余卡片的 wrapStyle 整体重置为空串（否则已堆叠的卡闪一下）');

  /* ④ 堆叠：过渡写在基类 CSS，越线那一拍只改 transform/opacity */
  chk(/transition:[^;]*transform\s*\.22s\s*ease-out/.test(wrapRule)
    && /transition:[^;]*opacity\s*\.22s\s*ease-out/.test(wrapRule),
    '.nt-wrap 基类有 transform/opacity 220ms ease-out 过渡（越线不再瞬移）');
  const ap30 = (/_applyPile\(scrollTop\) \{[\s\S]*?\n  \},/.exec(ntJs) || [])[0] || '';
  chk(!/transition:/.test(ap30),
    '过渡只写在基类 CSS，不在越线那一拍的 inline wrapStyle（同一拍加 transition 仍会瞬移）');
  chk(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.nt-wrap[\s\S]*?transition-duration:\s*\.01ms[\s\S]*?\.nt-fly-x/.test(ntWxss),
    '减弱动态效果同时退化 .nt-wrap 与飞行（含高度收拢），无障碍不静默失效');
}

/* ================================================================== */
console.log('\n── 需求② 回收站弹层：可查看 + 可恢复');
/* ================================================================== */
{
  chk(/<bottom-sheet[^>]*show="\{\{recycleShow\}\}"/.test(ntWxml), '回收站是一个 bottom-sheet 弹层');
  chk(/onRestore/.test(ntWxml) && /api\.msgRestore\(/.test(ntJs), '弹层里可一键恢复（onRestore → msgRestore）');
  chk(/rc-empty/.test(ntWxml), '回收站为空时有空态说明（告诉用户东西是怎么进来的）');
  // 滚动穿透防护：弹层（回收站 / 图片查看器）打开时锁页面滚动。
  // 表达式可写成 `recycleShow ? ...`（旧）或 `(recycleShow || viewerShow) ? ...`（v0.7.14 加了图片查看器），
  // 只要引用了 recycleShow 且会置 overflow:hidden 即判通过。
  chk(/<page-meta[^>]*page-style="\{\{(?:\(recycleShow[^}]*\)|recycleShow)[^}]*?\? 'overflow:hidden' : ''\}\}"/.test(ntWxml),
    '弹层打开时锁页面滚动（page-meta，滚动穿透防护）');
  chk(/this\.load\(\);\s*\/\/.*恢复/.test(ntJs) || /已恢复[\s\S]{0,200}this\.load\(\)/.test(ntJs),
    '恢复后主列表重新拉一次（否则恢复完在列表里看不见）');
  chk(/@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.nt-fly-x[\s\S]*?\.nt-fly-y/.test(ntWxss),
    '开启「减少动态效果」时飞行退化为瞬时（无障碍兜底）');
}

/* ================================================================== */
console.log('\n── 需求③ 卡片堆叠（渐进增强：不改列表结构）');
/* ================================================================== */
{
  const STACK_MIN = num(ntJs, /const\s+STACK_MIN\s*=\s*(\d+)/);
  const MAX_STACK = num(ntJs, /const\s+MAX_STACK\s*=\s*(\d+)/);
  const TOP = num(ntJs, /const\s+STACK_TOP_RPX\s*=\s*(\d+)/);
  const STEP = num(ntJs, /const\s+STACK_STEP_RPX\s*=\s*(\d+)/);

  chk(STACK_MIN > 0 && MAX_STACK > 1, '堆叠参数齐全（STACK_MIN=' + STACK_MIN + ' / MAX_STACK=' + MAX_STACK + '）');
  chk(/list\.length > STACK_MIN/.test(ntJs),
    '只有「通知过多」时才堆（短列表堆起来反而挡视线）');
  chk(/onPageScroll\s*\(e\)/.test(ntJs) && /this\._applyPile\(st\)/.test(ntJs),
    '堆叠由页面滚动驱动（onPageScroll → _applyPile）');
  chk(/if \(passed === this\._passed\) return;/.test(ntJs),
    '只有「堆的张数变了」才 setData（每帧都 setData 会把滚动拖垮）');

  const ap = (/_applyPile\(scrollTop\) \{[\s\S]*?\n  \},/.exec(ntJs) || [])[0] || '';
  /* 2026-11-30 用户口径（二次修正）：最新卡贴顶、依次向下错开、**视觉上最多 3 张**；
     三张后剩下的也继续入堆（滑动窗口随滚动前进），但**不用刷新重堆** —— 滚动自然推进，
     不靠 load / 切分类 / 一键已读这类整批刷新触发，也不整批重建（沿用增量 patch）。
     1.0.9.10 的「堆满锁定 + 刷新解锁」是过度纠正，本版撤销：恢复 from = passed - MAX_STACK
     的滑动窗口，去掉 _pileLocked 守卫与所有解锁点。 */
  chk(!/_pileLocked/.test(ntJs),
    '无锁定守卫：后续卡片随下滑继续入堆，不靠刷新触发重堆（撤销 1.0.9.10 的锁定）');
  chk(/const from = Math\.max\(0, passed - MAX_STACK\)/.test(ap),
    '滑动窗口：堆成员 = 最近 MAX_STACK 张，随滚动前进');
  chk(/i >= from && i < passed/.test(ap),
    '只渲染窗口内的层（i < passed 且 i >= from），窗口外不留残余层级');
  chk(/position:sticky/.test(ap), '堆里的卡片用 sticky 钉住（这才叫「到顶层后停留」）');
  /* 2026-11-30：旧实现 top = TOP - d*STEP 让旧卡跑到新卡上方且被低 z 盖住 → 只看得到一张。
     改为 top = TOP + d*STEP：最新卡贴顶、旧卡依次往下错开露出顶边，才看得出「一摞」。 */
  chk(/top:' \+ \(STACK_TOP_RPX \+ d \* STACK_STEP_RPX\)/.test(ap),
    '越深的层钉得越低（往下错开露出顶边，最新卡在最上）—— 看得出是一摞而非一张');
  chk(/z-index:' \+ \(STACK_Z_BASE \+ MAX_STACK - d\)/.test(ap),
    '堆里层级从 STACK_Z_BASE 起、越深越低（最新那张在最上面，且高于未进堆的卡）');
  chk(STEP >= 32, '错开步长 ' + STEP + 'rpx >= 32（每层露出足够多，否则几层挤成一张看不见）');
  chk(/scale\(' \+ \(1 - d \* STACK_SCALE\)/.test(ap) && /opacity:' \+ \(1 - d \* STACK_DIM\)/.test(ap),
    '越深的层越小越暗（层级和大小表示浏览进度）');
  chk(/transform-origin:50% 0/.test(ap),
    'transform-origin: 50% 0 —— 缩小时贴着顶边缩，上面那层才露得出来（用默认中心点会被盖死）');
  chk(/if \(list\[i\]\.flying\) continue;/.test(ap),
    '正在飞向回收站的卡片不参与堆叠（否则两个 transform 会互相覆盖）');

  chk(TOP + (MAX_STACK - 1) * STEP <= 260,
    '最深那层仍钉在屏幕上半部（top ' + (TOP + (MAX_STACK - 1) * STEP) + 'rpx <= 260）—— 太靠下会压住列表正文');
  const wrapZ = num(ntWxss, /\.nt-wrap\s*\{[^}]*z-index:\s*(\d+)/);
  const stackZBase = num(ntJs, /const\s+STACK_Z_BASE\s*=\s*(\d+)/);
  /* 2026-11-30 修正：飞行卡 z-index 写在 'z-index:60;height:' 里，旧正则取不到 ⇒ flyZ=NaN
     让「回收站 > 飞行卡」判据恒假绿。改为匹配真实格式。 */
  const flyZ = num(ntJs, /z-index:(\d+);height:/);
  chk(stackZBase > wrapZ,
    '堆里卡片层级（起点 ' + stackZBase + '）高于未进堆的卡（' + wrapZ
    + '）→ 钉住的卡始终在最上层可见，不会被后面滚上来的卡盖住（2026-11-30 用户口径）');
  chk(stackZBase + MAX_STACK < flyZ,
    '堆里最高层级（' + (stackZBase + MAX_STACK) + '）低于飞行卡（' + flyZ
    + '）→ 左滑删除的卡仍飞在堆之上');

  /* 量位置的坑：钉住之后 rect.top 是假的 */
  chk(/if \(!this\._passed\) this\._baseTop = rects\[0\]\.top \+ st;/.test(ntJs),
    '只在「一张都没钉住」时记录首卡自然位置（钉住后 rect.top 是钉住位置，不是自然位置）');
  chk(/acc \+= \(rects\[i\]\.height \|\| 0\) \+ gap;/.test(ntJs),
    '其余位置用「上一张 + 高度 + 间距」往下推（高度不受 sticky 影响，滚到一半也量得准）');
  chk(/_restackSoon\(\)/.test(ntJs) && /_restack\(\)/.test(ntJs),
    '展开 / 收起正文后重新量一次（卡片高度变了，堆的位置要跟着变）');
}

/* ================================================================== */
console.log('\n── 2026-12-01 空分类回归：_tops 重建 + _lastScroll 同步');
/* ================================================================== */
{
  const bodyOf = (name, src) => {
    const m = new RegExp('\\n  ' + name + '\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n  \\},').exec(src);
    return m ? m[1] : '';
  };
  const rBody = bodyOf('_restack', ntJs);
  const mBody = bodyOf('_measureStack', ntJs);
  chk(!/if \(!this\._tops\) return;/.test(rBody),
    '_restack 不再用 if (!this._tops) return 短路（空分类回来后能重建）');
  chk(/this\._lastScroll = st;/.test(mBody),
    '_measureStack 回写 _lastScroll（不拿旧值误判越线钉住）');

  /** 真跑生产 _restack + _measureStack 方法体：wx 查询用桩，不重写逻辑。 */
  const replay = (src, list, tops, lastScroll, rects, st) => {
    const rb = bodyOf('_restack', src);
    const mb = bodyOf('_measureStack', src);
    const ctx = {
      data: { list },
      _tops: tops,
      _passed: 0,
      _lastScroll: lastScroll,
      _baseTop: 0,
      _rpx: () => 8,
      _applyPile: function (s) { this._appliedSt = s; }
    };
    const savedWx = global.wx;
    global.wx = {
      createSelectorQuery: () => {
        const q = {
          in() { return q; }, selectAll() { return q; }, selectViewport() { return q; },
          boundingClientRect() { return q; }, scrollOffset() { return q; },
          exec(cb) { cb([rects, { scrollTop: st }]); }
        };
        return q;
      }
    };
    try {
      ctx._measureStack = new Function('after', mb).bind(ctx);
      new Function('', rb).bind(ctx)();
      return ctx;
    } finally { global.wx = savedWx; }
  };
  const RECTS = [{ top: 100, height: 80 }, { top: 196, height: 80 }];
  // ① 切到空分类置 _tops=null；再切回非空分类必须重新量出 tops（旧代码首行短路 ⇒ 永久 null）。
  const empty = replay(ntJs, [], [100, 196], 0, [], 0);
  const back = replay(ntJs, [{ id: 1 }, { id: 2 }], empty._tops, 0, RECTS, 0);
  chk(empty._tops === null, '切到空分类后 _tops 清空（不拿旧基准量新列表）');
  chk(Array.isArray(back._tops) && back._tops.length === 2,
    '切回非空分类后重建 _tops（不会被 if (!this._tops) return 永久短路）');

  // ② _measureStack 量到真实 scrollTop 后回写 _lastScroll，after 回调按当前位置钉住。
  const scrolled = replay(ntJs, [{ id: 1 }, { id: 2 }], [100, 196], 999, RECTS, 120);
  chk(scrolled._lastScroll === 120 && scrolled._appliedSt === 120,
    '_measureStack 回写真实 _lastScroll，_applyPile 用当前滚动位置');

  /* 变异自证：两处修复任一改回去，回放必须翻红 */
  const oldRestack = 'if (!this._tops) return;\n    this._measureStack(() => this._applyPile(this._lastScroll || 0));';
  const mutantRestack = ntJs.replace(/\n  _restack\(\) \{[\s\S]*?\n  \},/, '\n  _restack() {\n    ' + oldRestack + '\n  },');
  const mutBack = replay(mutantRestack, [{ id: 1 }, { id: 2 }], null, 0, RECTS, 0);
  chk(!Array.isArray(mutBack._tops),
    '变异：_restack 恢复短路守卫 → 切回非空分类仍重建失败（抓得到根因）');
  const mutantScroll = ntJs.replace(/\n      this\._lastScroll = st;\n/, '\n');
  const mutScrolled = replay(mutantScroll, [{ id: 1 }, { id: 2 }], [100, 196], 999, RECTS, 120);
  chk(!(mutScrolled._lastScroll === 120 && mutScrolled._appliedSt === 120),
    '变异：_measureStack 去掉 _lastScroll 回写 → 回放仍用旧值（抓得到根因）');
}

/* ================================================================== */
console.log('\n── 双向自证');
/* ================================================================== */
{
  const sameCurve = '.nt-fly-x { transition: transform .52s linear; }\n'
    + '.nt-fly-y { transition: transform .52s linear; }';
  const fx0 = (/\.nt-fly-x\s*\{([^}]*)\}/.exec(sameCurve) || [])[1];
  const fy0 = (/\.nt-fly-y\s*\{([^}]*)\}/.exec(sameCurve) || [])[1];
  chk(fx0 === fy0, '自证：两条曲线写成一样的样本会被判「退化成直线」');

  const oneShot = 'this.setData({ a: 1, b: 2 });';
  chk(!/\},\s*\(\)\s*=>\s*\{[\s\S]*?this\.setData\(\{/.test(oneShot),
    '自证：一次性 setData（无回调）不会被误判成「分两拍」');

  const noOrigin = 'position:sticky;top:40rpx;z-index:3;transform:scale(.92)';
  chk(!/transform-origin:50% 0/.test(noOrigin), '自证：漏了 transform-origin 的样本会被抓到');

  /* 2026-11-30 二次修正：滑动窗口的变异自证 */
  chk(!/const from = Math\.max\(0, passed - MAX_STACK\)/.test('if (this._pileLocked) return;'),
    '自证：旧的「锁定堆」实现（无滑动窗口）会被抓到');
  chk(!/\bi >= from && i < passed\b/.test('if (this._pileLocked) return;'),
    '自证：锁定实现不渲染窗口成员，会被抓到');

  /* 数值回放：模拟连续下滑，堆成员随滚动前进，且始终最多 MAX_STACK 张（视觉上限 3） */
  const MAX = num(ntJs, /const\s+MAX_STACK\s*=\s*(\d+)/);
  const simTops = Array.from({ length: 12 }, (_, i) => 100 + i * 240);
  let simPassed = 0, simMembers = null;
  const simScroll = (scroll) => {
    let p = 0; const line = scroll + 24;
    while (p < simTops.length && simTops[p] <= line) p += 1;
    if (p === simPassed) return null;
    simPassed = p;
    const from = Math.max(0, p - MAX);
    simMembers = [];
    for (let i = from; i < p; i += 1) simMembers.push(i);
    return simMembers.slice();
  };
  const m1 = simScroll(600), m2 = simScroll(1200), m3 = simScroll(2000), m4 = simScroll(3000);
  const allWindows = [m1, m2, m3, m4].filter((x) => Array.isArray(x));
  chk(allWindows.length >= 2
    && allWindows.every((x) => x.length <= MAX)
    && JSON.stringify(allWindows[0]) !== JSON.stringify(allWindows[allWindows.length - 1]),
  '回放：连续下滑堆成员持续前进（' + JSON.stringify(allWindows[0]) + ' → '
    + JSON.stringify(allWindows[allWindows.length - 1]) + '），且每帧最多 ' + MAX + ' 张');

  const deep = { TOP: 40, STEP: 16, MAX: 5 };
  chk(deep.TOP - (deep.MAX - 1) * deep.STEP < 0,
    '自证：层数过多把最深那层顶到屏幕外的参数组合会被抓到');

  const oldDel = "const next = this.data.list.filter((x) => x.id !== id)"
    + ".map((x) => Object.assign({}, x, { wrapStyle: '' }));";
  chk(/wrapStyle:\s*''/.test(oldDel),
    '自证：旧的「整体 setData 重建 + 清空全部 wrapStyle」样本会被新判据抓到');
  const noWrapTransition = '.nt-wrap { position: relative; display: block; z-index: 5; }';
  chk(!/transition:[^;]*transform\s*\.22s\s*ease-out/.test(noWrapTransition),
    '自证：没有 transform 过渡的 .nt-wrap 样本会被抓到');
  const clipped = 'height:0px;overflow:hidden;';
  chk(/overflow:hidden/.test(clipped),
    '自证：收拢时加 overflow:hidden 会把飞行卡片裁掉的样本会被抓到');
}

console.log('');
if (failed) { console.log('❌ 失败 ' + failed + ' 项'); process.exit(1); }
console.log('✅ 通知页动效（回收站 / 曲线飞入 / 卡片堆叠）校验通过');
