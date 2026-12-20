// 红利资产页：中证红利 / 红利低波 双标的对比 + 利差档位 + 技术信号 + ETF 推荐
// 口径与网页版 app.js 的 divLevel / divTech / DIV_ADD 一致
const fmt = require('../../utils/format');

// 利差档位表：[阈值, 等级, 标签, 档位仓%, 样式]
const DIV_LADDER = [
  [3.5, 5, '利差极宽 · 重仓买入', 50, 'tag-up'],
  [3.0, 4, '利差显著 · 加仓', 47, 'tag-up'],
  [2.5, 3, '利差偏宽 · 小幅加仓', 44, 'tag-up'],
  [2.0, 2, '利差中性 · 标准仓', 40, 'tag-flat'],
  [1.5, 1, '利差收窄 · 降至底仓上方', 35, 'tag-amber'],
  [1.0, 0, '利差偏窄 · 分批减仓', 32, 'tag-amber'],
  [-99, -1, '利差极窄 · 只留底仓', 30, 'tag-down']
];

// 技术信号 → 加仓增量（只列回测有效的：中证红利仅周线 BOLL 下轨 +5pp；红利低波 年线 +3 / RSI +2 / 下轨 +5）
const DIV_ADD = {
  csi: { ma250: 0, rsi: 0, wklow: 5 },
  lowvol: { ma250: 3, rsi: 2, wklow: 5 }
};

function divLevel(spread) {
  if (spread == null || !isFinite(spread)) return { lv: 2, label: '数据缺失', w: 40, cls: 'tag-flat' };
  for (let i = 0; i < DIV_LADDER.length; i++) {
    if (spread >= DIV_LADDER[i][0]) return { lv: DIV_LADDER[i][1], label: DIV_LADDER[i][2], w: DIV_LADDER[i][3], cls: DIV_LADDER[i][4] };
  }
  return { lv: 2, label: '利差中性 · 标准仓', w: 40, cls: 'tag-flat' };
}

// 单个红利指数的技术面信号
function divTech(d) {
  const out = [];
  out.push({
    key: 'ma250', name: '收盘价跌破 52 周线（年线）',
    ok: d.distMA250 != null && d.distMA250 <= 0,
    now: fmt.num(d.px, d.px < 10 ? 3 : 2) + ' vs 年线 ' + fmt.num(d.ma250, d.ma250 < 10 ? 3 : 2),
    dist: d.distMA250 == null ? null : Math.abs(d.distMA250),
    distText: d.distMA250 == null ? '—' : (d.distMA250 <= 0 ? '已在线下 ' + fmt.pct(-d.distMA250, 1) : '需再跌 ' + fmt.pct(d.distMA250, 1))
  });
  if (d.rsi14 != null) {
    out.push({
      key: 'rsi', name: 'RSI(14) 跌破 30（超卖）',
      ok: d.rsi14 <= 30, now: 'RSI ' + fmt.num(d.rsi14, 1),
      dist: (d.rsi30 && d.rsi30.distPct != null) ? Math.abs(d.rsi30.distPct) : null,
      distText: d.rsi14 <= 30 ? '已触发' :
        ((d.rsi30 && d.rsi30.price != null) ? '经验触发价约 ' + fmt.num(d.rsi30.price, d.rsi30.price < 10 ? 3 : 0) + '（再跌 ' + fmt.pct(-d.rsi30.distPct, 1) + '）' : '距 30 尚远')
    });
  }
  if (d.wk) {
    out.push({
      key: 'wkmid', name: '周线 BOLL 中轨以下（开始提醒）',
      ok: d.distWkMid != null && d.distWkMid <= 0, now: '中轨 ' + fmt.num(d.wk.mid, d.wk.mid < 10 ? 3 : 0),
      dist: d.distWkMid == null ? null : Math.abs(d.distWkMid),
      distText: d.distWkMid == null ? '—' : (d.distWkMid <= 0 ? '已在中轨下方 ' + fmt.pct(-d.distWkMid, 1) : '需再跌 ' + fmt.pct(d.distWkMid, 1))
    });
    out.push({
      key: 'wklow', name: '周线 BOLL 下轨以下（重度提醒）',
      ok: d.distWkLow != null && d.distWkLow <= 0, now: '下轨 ' + fmt.num(d.wk.lower, d.wk.lower < 10 ? 3 : 0),
      dist: d.distWkLow == null ? null : Math.abs(d.distWkLow),
      distText: d.distWkLow == null ? '—' : (d.distWkLow <= 0 ? '已在下轨下方 ' + fmt.pct(-d.distWkLow, 1) : '需再跌 ' + fmt.pct(d.distWkLow, 1))
    });
  }
  return out;
}

// 纳斯达克100 的技术面信号（定投时机）
function divTechNas(n) {
  const out = [];
  out.push({
    key: 'ma250', name: '价格回落至年线附近（更好的定投位置）',
    ok: n.distMA250 != null && n.distMA250 <= 0,
    now: (n.px != null ? fmt.num(n.px, 2) : '—') + ' vs 年线 ' + (n.ma250 != null ? fmt.num(n.ma250, 2) : '—'),
    dist: n.distMA250 == null ? null : Math.abs(n.distMA250),
    distText: n.distMA250 == null ? '—' : (n.distMA250 <= 0 ? '已在年线下方 ' + fmt.pct(-n.distMA250, 1) : '高于年线 ' + fmt.pct(n.distMA250, 1))
  });
  if (n.rsi14 != null) {
    out.push({
      key: 'rsi', name: 'RSI(14) 跌破 30（超卖，加倍定投机会）',
      ok: n.rsi14 <= 30, now: 'RSI ' + fmt.num(n.rsi14, 1),
      dist: (n.rsi30 && n.rsi30.distPct != null) ? Math.abs(n.rsi30.distPct) : null,
      distText: n.rsi14 <= 30 ? '已触发' :
        ((n.rsi30 && n.rsi30.price != null) ? '经验触发价约 ' + fmt.num(n.rsi30.price, 0) + '（再跌 ' + fmt.pct(-n.rsi30.distPct, 1) + '）' : '距 30 尚远')
    });
  }
  return out;
}

// 月K（前复权含分红再投）表现指标
function perf(arr) {
  if (!arr || arr.length < 14) return null;
  const n = arr.length;
  let peak = arr[0], mdd = 0;
  for (let i = 0; i < n; i++) {
    if (arr[i] > peak) peak = arr[i];
    const dd = arr[i] / peak - 1;
    if (dd < mdd) mdd = dd;
  }
  const yrs = n / 12;
  return {
    ret1y: (arr[n - 1] / arr[n - 13] - 1) * 100,
    cagr: (Math.pow(arr[n - 1] / arr[0], 1 / yrs) - 1) * 100,
    mdd: mdd * 100
  };
}

Page({
  data: {
    viewState: 'loading',
    errMsg: '',
    asOf: '',
    bond10y: '',
    cmp: [],
    alerts: [],
    addPlan: [],
    etfGroups: [],
    ladder: []
  },

  onLoad() { this.loadData(); },
  onShow() { if (this.data.viewState === 'ready') return; this.loadData(); },
  onPullDownRefresh() { this.loadData().then(() => wx.stopPullDownRefresh()); },

  loadData() {
    const cloud = require('../../utils/cloud').getCloud();
    cloud.database.from('dividend_data').select('*').limit(1).then((res) => {
      if (res.error) {
        this.setData({ viewState: 'error', errMsg: '红利数据读取失败：' + (res.error.message || '权限或网络问题') });
        return;
      }
      const row = res.data && res.data[0];
      if (!row || !row.payload) {
        this.setData({ viewState: 'error', errMsg: '云数据库暂无红利数据' });
        return;
      }
      this.render(row.payload);
    }).catch((e) => {
      this.setData({ viewState: 'error', errMsg: '加载异常：' + (e && e.message ? e.message : '未知错误') });
    });
    return Promise.resolve();
  },

  render(P) {
    const A = P && P.asset;
    if (!A || !A.dividend || !A.dividend.csi || !A.dividend.lowvol) {
      this.setData({ viewState: 'error', errMsg: '红利数据结构不完整' });
      return;
    }
    const bondY = (A.bond10y && A.bond10y.v != null) ? A.bond10y.v : 1.75;
    const csi = A.dividend.csi, lv = A.dividend.lowvol;
    const lc = divLevel(csi.dy - bondY), ll = divLevel(lv.dy - bondY);
    const tc = divTech(csi), tl = divTech(lv);

    // 档位表（展示当前所处档）
    const ladder = DIV_LADDER.map((row) => ({
      th: row[0] === -99 ? '其余' : '≥' + fmt.num(row[0], 1) + 'pp',
      label: row[2], w: row[3],
      cur: (row[3] === lc.w || row[3] === ll.w)
    }));

    // 对比表：表现 / 估值与利差
    const cmp = [];
    function R(group, label, a, b) { cmp.push({ group: group, label: label, a: a, b: b }); }
    R('表现（近 3 年月 K，前复权含分红再投）', '现价', fmt.num(csi.px, csi.px < 10 ? 3 : 2), fmt.num(lv.px, lv.px < 10 ? 3 : 2));
    R('', '今日涨跌', fmt.signedPct(csi.chg, 2), fmt.signedPct(lv.chg, 2));
    const pc = perf(A.kline && A.kline.csi), pl = perf(A.kline && A.kline.lowvol);
    R('', '近 1 年涨幅', pc ? fmt.signedPct(pc.ret1y, 1) : '—', pl ? fmt.signedPct(pl.ret1y, 1) : '—');
    R('', '近 3 年年化', pc ? fmt.signedPct(pc.cagr, 1) : '—', pl ? fmt.signedPct(pl.cagr, 1) : '—');
    R('', '近 3 年最大回撤', pc ? fmt.signedPct(pc.mdd, 1) : '—', pl ? fmt.signedPct(pl.mdd, 1) : '—');
    R('估值与利差（决定仓位）', 'PE-TTM', fmt.num(csi.pe, 2) + ' 倍', fmt.num(lv.pe, 2) + ' 倍');
    R('', '股息率（TTM）', fmt.pct(csi.dy, 2), fmt.pct(lv.dy, 2));
    R('', '股息率近 3 年分位', fmt.pct(csi.dyPct, 0), fmt.pct(lv.dyPct, 0));
    R('', '利差（股息率 − 国债 ' + fmt.pct(bondY, 2) + '）', fmt.num(csi.dy - bondY, 2) + 'pp', fmt.num(lv.dy - bondY, 2) + 'pp');
    R('', '利差档位 → 档位仓', lc.label + ' → ' + lc.w + '%', ll.label + ' → ' + ll.w + '%');

    // 加仓触发表：利差升档 + 技术信号，按「需再跌 %」升序
    const addPlan = [];
    const etfRef = (key, dropPct) => {
      const list = (P.etf && P.etf[key]) || [];
      if (!list.length || dropPct == null) return '';
      const s = [];
      for (let j = 0; j < list.length; j++) s.push(list[j].code + ' 约 ' + fmt.num(list[j].px * (1 + dropPct / 100), 3));
      return '对应 ETF：' + s.join(' / ');
    };
    const pushPlan = (key, d, lvObj, tech) => {
      const spread = d.dy - bondY;
      const ups = [];
      for (let i = 0; i < DIV_LADDER.length; i++) {
        const th = DIV_LADDER[i][0], w = DIV_LADDER[i][3];
        if (w > lvObj.w && th > spread) ups.push({ th: th, w: w });
      }
      ups.sort((a, b) => a.th - b.th);
      for (let i = 0; i < Math.min(ups.length, 3); i++) {
        const t = ups[i];
        const dyT = t.th + bondY;
        const pxT = d.px * d.dy / dyT;
        const drop = (pxT / d.px - 1) * 100;
        addPlan.push({
          kind: 'ladder', tag: d.name,
          trig: '利差升到 ≥' + fmt.num(t.th, 1) + 'pp（股息率 ≥' + fmt.pct(dyT, 2) + '）',
          how: '触发价约 ' + fmt.num(pxT, d.px < 10 ? 3 : 0) + '（需再跌 ' + fmt.pct(-drop, 1) + '）',
          how2: etfRef(key, drop),
          add: '该标的档位仓 ' + lvObj.w + '% → ' + t.w + '%（+' + (t.w - lvObj.w) + 'pp，对总仓只贡献一半）',
          now: '当前利差 ' + fmt.num(spread, 2) + 'pp，还差 ' + fmt.num(t.th - spread, 2) + 'pp',
          _dist: Math.abs(drop)
        });
      }
      for (let i = 0; i < tech.length; i++) {
        const c = tech[i], delta = (DIV_ADD[key] && DIV_ADD[key][c.key]) || 0;
        if (!delta) continue;
        let px2 = null;
        if (c.key === 'ma250' && d.ma250 != null) px2 = d.ma250;
        else if (c.key === 'rsi' && d.rsi30 && d.rsi30.price != null) px2 = d.rsi30.price;
        else if (c.key === 'wklow' && d.wk) px2 = d.wk.lower;
        const drop2 = px2 != null ? (px2 / d.px - 1) * 100 : null;
        addPlan.push({
          kind: 'tech', tag: d.name,
          trig: c.name.replace(/（.*/, '') + ' → +' + delta + 'pp',
          how: px2 != null ? '触发价约 ' + fmt.num(px2, d.px < 10 ? 3 : 0) + '（' + c.distText + '）' : '触发条件：' + c.distText,
          how2: etfRef(key, drop2),
          add: '该标的 +' + delta + 'pp（时机性加仓，全额加到总仓）',
          now: c.ok ? '已触发' : c.distText,
          _dist: c.ok ? 0 : (c.dist == null ? 999 : c.dist)
        });
      }
    };
    pushPlan('csi', csi, lc, tc);
    pushPlan('lowvol', lv, ll, tl);
    addPlan.sort((a, b) => a._dist - b._dist);

    // 提醒清单
    const alerts = [];
    const pushAlerts = (tag, t, keys, toneMap) => {
      for (let i = 0; i < t.length; i++) {
        const c = t[i];
        if (keys && keys.indexOf(c.key) < 0) continue;
        const tm = (toneMap && toneMap[c.key]) || '';
        const tone = c.ok ? (tm === 'heavy' ? 'fire' : (tm === 'watch' ? 'watch' : 'warn')) : (c.dist != null && c.dist <= 3 ? 'near' : 'idle');
        const toneText = { fire: '重度提醒 · 已触发', watch: '观察 · 不作为加仓依据', warn: '提醒 · 已触发', near: '临近触发', idle: '未触发' }[tone];
        const toneCls = { fire: 'tag-up', watch: 'tag-flat', warn: 'tag-amber', near: 'tag-flat', idle: 'tag-flat' }[tone];
        alerts.push({ tag: tag, name: c.name, ok: !!c.ok, now: c.ok ? '已触发' : c.distText, tone: tone, toneText: toneText, toneCls: toneCls });
      }
    };
    pushAlerts('中证红利', tc, ['ma250', 'wkmid', 'wklow'], { wklow: 'heavy', wkmid: 'watch' });
    pushAlerts('红利低波', tl, ['ma250', 'rsi', 'wkup'], {});
    pushAlerts('纳斯达克100', divTechNas(A.nasdaq || {}), ['ma250', 'rsi'], {});

    // ETF 推荐（场内）
    const etfGroups = [];
    ['csi', 'lowvol', 'nas'].forEach((key) => {
      const list = (P.etf && P.etf[key]) || [];
      if (!list.length) return;
      const names = { csi: '中证红利 ETF', lowvol: '红利低波 ETF', nas: '纳指 ETF' };
      etfGroups.push({
        key: key, name: names[key],
        list: list.map((e) => ({
          code: e.code, name: e.name, px: fmt.num(e.px, 3), chg: fmt.signedPct(e.chgPct, 2), cls: fmt.cls(e.chgPct),
          nav: e.nav != null ? fmt.num(e.nav, 3) : '', prem: e.prem != null ? fmt.signedPct(e.prem, 2) : '',
          fee: e.fee != null ? fmt.num(e.fee, 2) : '', scale: e.scale != null ? fmt.num(e.scale, 0) : '',
          note: e.note || ''
        }))
      });
    });

    this.setData({
      viewState: 'ready',
      asOf: P.asOf || '',
      bond10y: fmt.num(bondY, 2),
      ladder: ladder,
      cmp: cmp,
      alerts: alerts,
      addPlan: addPlan,
      etfGroups: etfGroups
    });
  },

  goPlan() { wx.navigateTo({ url: '/pages/plan/plan' }); },
  goBroad() { wx.navigateTo({ url: '/pages/broad/broad' }); }
});
