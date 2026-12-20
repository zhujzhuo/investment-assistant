// 回测页：36 个月组合/个股回测（净值曲线 + 指标对比）+ 红利提醒策略回测（6 年周线）
// 数据源：
//   · dividend_data 表（ASSET.kline：中证红利 / 红利低波 / 纳指 / 股票组合月K）
//   · app_data 表 data_key='divbt'（backtest-dividend.js 每周生成）
const fmt = require('../../utils/format');

// ---- 与网页版 app.js 完全一致的指标口径 ----
function seriesMetrics(px) {
  const n = px.length, rets = [];
  for (let i = 1; i < n; i++) rets.push(px[i] / px[i - 1] - 1);
  const total = px[n - 1] / px[0] - 1;
  const yrs = (n - 1) / 12;
  const cagr = Math.pow(px[n - 1] / px[0], 1 / yrs) - 1;
  let peak = px[0], mdd = 0;
  for (let j = 0; j < n; j++) { if (px[j] > peak) peak = px[j]; const dd = px[j] / peak - 1; if (dd < mdd) mdd = dd; }
  let sum = 0; rets.forEach((r) => { sum += r; });
  const mean = sum / rets.length;
  let varSum = 0; rets.forEach((r) => { varSum += (r - mean) * (r - mean); });
  const vol = Math.sqrt(varSum / (rets.length - 1)) * Math.sqrt(12);
  let cost = 0, shares = 0;
  for (let m = 0; m < n; m++) { cost += 10000; shares += 10000 / px[m]; }
  const dcaVal = shares * px[n - 1];
  return { total: total * 100, cagr: cagr * 100, mdd: mdd * 100, vol: vol * 100, dcaRet: (dcaVal / cost - 1) * 100, dcaCost: cost, dcaVal: dcaVal };
}

function navOf(arr) { return arr.map((v) => v / arr[0]); }

function winRate(a, b) {
  let win = 0, tot = 0;
  for (let i = 1; i < a.length; i++) {
    if (b[i] > 0) { tot++; if (a[i] / a[i - 1] > b[i] / b[i - 1]) win++; }
  }
  return tot ? win / tot * 100 : null;
}

const DIV_LADDER = [[3.5, 50], [3.0, 47], [2.5, 44], [2.0, 40], [1.5, 35], [1.0, 32], [-99, 30]];
function divLevelW(spread) {
  for (let i = 0; i < DIV_LADDER.length; i++) if (spread >= DIV_LADDER[i][0]) return DIV_LADDER[i][1];
  return 40;
}

Page({
  data: {
    viewState: 'loading',
    errMsg: '',
    mode: 'main',              // main | div
    monthRange: '',
    stratNames: [],            // 策略下拉
    baseNames: [],
    stratIdx: 0,
    baseIdx: 7,                // 默认基准：沪深300ETF
    metrics: [],               // 指标对比行
    edge: [],                  // 组合优势判断
    verdict: '',
    stockRows: [],             // 个股回测表
    // 红利策略回测
    divbt: null,
    divLegs: [],
    divGood: [],
    divBad: [],
    divVerdict: '',
    divMeta: ''
  },

  onLoad() { this.loadData(); },
  onShow() { if (this.data.viewState === 'ready') return; this.loadData(); },
  onPullDownRefresh() { this.loadData().then(() => wx.stopPullDownRefresh()); },

  loadData() {
    const cloud = require('../../utils/cloud').getCloud();
    const pA = cloud.database.from('dividend_data').select('*').limit(1);
    const pB = cloud.database.from('app_data').select('*').eq('data_key', 'divbt').limit(1);
    Promise.all([pA, pB]).then((rs) => {
      const err = rs[0].error || rs[1].error;
      if (err) {
        this.setData({ viewState: 'error', errMsg: '回测数据读取失败：' + (err.message || '权限或网络问题') });
        return;
      }
      const divRow = rs[0].data && rs[0].data[0];
      const btRow = rs[1].data && rs[1].data[0];
      if (!divRow || !divRow.payload || !divRow.payload.asset || !divRow.payload.asset.kline) {
        this.setData({ viewState: 'error', errMsg: '云数据库暂无回测所需月K数据' });
        return;
      }
      this.buildStrategies(divRow.payload.asset);
      if (btRow && btRow.payload) this.renderDivBT(btRow.payload);
      else this.setData({ divbt: null });
    }).catch((e) => {
      this.setData({ viewState: 'error', errMsg: '加载异常：' + (e && e.message ? e.message : '未知错误') });
    });
    return Promise.resolve();
  },

  buildStrategies(A) {
    const AK = A.kline;
    if (!AK || !AK.months || AK.months.length < 2) {
      this.setData({ viewState: 'error', errMsg: '月K数据不足' });
      return;
    }
    const cashM = Math.pow(1 + A.cash.rate / 100, 1 / 12) - 1;
    const bondY = (A.bond10y && A.bond10y.v != null) ? A.bond10y.v : 1.75;
    const n = AK.months.length;

    const btBuild = (wFn) => {
      const nav = [1];
      for (let i = 1; i < n; i++) {
        const w = wFn(i);
        const rDiv = 0.5 * (AK.csi[i] / AK.csi[i - 1] - 1) + 0.5 * (AK.lowvol[i] / AK.lowvol[i - 1] - 1);
        const rNas = AK.nasdaq[i] / AK.nasdaq[i - 1] - 1;
        const rStk = AK.stock[i] / AK.stock[i - 1] - 1;
        const r = w.div / 100 * rDiv + w.nas / 100 * rNas + w.stock / 100 * rStk + w.cash / 100 * cashM;
        nav.push(nav[i - 1] * (1 + r));
      }
      return nav;
    };
    const btDivW = (i) => {
      const w1 = divLevelW(A.dividend.csi.dyHist[i] - bondY);
      const w2 = divLevelW(A.dividend.lowvol.dyHist[i] - bondY);
      return Math.max(30, Math.min(50, Math.round((w1 + w2) / 2)));
    };

    const defs = [];
    defs.push({ id: 'plan', name: '整体投顾组合（红利 30~50% 动态）', color: '#d92c2c', nav: btBuild((i) => { const d = btDivW(i); return { div: d, nas: 15, stock: 10, cash: 100 - d - 25 }; }) });
    defs.push({ id: 'planfix', name: '整体组合（固定 40/20/20/10）', color: '#f59e0b', nav: btBuild(() => ({ div: 40, nas: 20, stock: 10, cash: 30 })) });
    defs.push({ id: 'div', name: '红利组合（红利+低波 50/50）', color: '#b91c1c', nav: btBuild(() => ({ div: 100, nas: 0, stock: 0, cash: 0 })) });
    defs.push({ id: 'csi', name: '中证红利ETF（515080）', color: '#ef7b7b', nav: navOf(AK.csi) });
    defs.push({ id: 'lowvol', name: '红利低波ETF（512890）', color: '#f0a5a5', nav: navOf(AK.lowvol) });
    defs.push({ id: 'nas', name: '纳斯达克100（纳指ETF 513100）', color: '#1d4ed8', nav: navOf(AK.nasdaq) });
    defs.push({ id: 'stock', name: '巴菲特股票组合（等权5只）', color: '#d97706', nav: navOf(AK.stock) });
    defs.push({ id: 'hs300', name: '沪深300ETF（510300 · 基准）', color: '#64748b', nav: navOf(AK.hs300) });
    const f = Math.pow(1.015, 1 / 12);
    const cashNav = [];
    for (let i = 0; i < n; i++) cashNav.push(Math.pow(f, i));
    defs.push({ id: 'cash', name: '货币基金（1.5%/年）', color: '#0a8f4e', nav: cashNav });
    Object.keys(AK.stocks || {}).forEach((k) => {
      defs.push({ id: 'st_' + k, name: (AK.stocks[k].n || k) + '（个股）', color: '#8b5cf6', nav: navOf(AK.stocks[k].px) });
    });

    this._defs = defs;
    this._months = AK.months;
    this._hs300Idx = defs.findIndex((d) => d.id === 'hs300');

    this.setData({
      viewState: 'ready',
      monthRange: AK.months[0] + ' ~ ' + AK.months[n - 1] + '（' + n + ' 个月）',
      stratNames: defs.map((d) => d.name),
      baseNames: defs.map((d) => d.name),
      baseIdx: this._hs300Idx >= 0 ? this._hs300Idx : 0,
      stratIdx: 0
    }, () => this.draw());
  },

  switchMode(e) {
    this.setData({ mode: e.currentTarget.dataset.mode });
  },

  onStratChange(e) {
    this.setData({ stratIdx: Number(e.detail.value) }, () => this.draw());
  },

  onBaseChange(e) {
    this.setData({ baseIdx: Number(e.detail.value) }, () => this.draw());
  },

  draw() {
    const defs = this._defs, months = this._months;
    if (!defs) return;
    const cur = defs[this.data.stratIdx], base = defs[this.data.baseIdx];
    const m = seriesMetrics(cur.nav), mb = seriesMetrics(base.nav);

    // 指标对比表
    const rows = [];
    const row = (name, a, b, better, suffix) => {
      const good = better === 'high' ? a >= b : a <= b;
      const diff = a - b;
      rows.push({
        name: name, a: fmt.num(a, 1) + suffix, b: fmt.num(b, 1) + suffix,
        aCls: good ? 'c-up' : 'c-down',
        diff: (diff >= 0 ? '+' : '') + fmt.num(diff, 1) + suffix
      });
    };
    row('累计收益', m.total, mb.total, 'high', '%');
    row('年化收益(CAGR)', m.cagr, mb.cagr, 'high', '%');
    row('最大回撤', m.mdd, mb.mdd, 'low', '%');
    row('年化波动率', m.vol, mb.vol, 'low', '%');
    row('每月定投1万 · 收益率', m.dcaRet, mb.dcaRet, 'high', '%');
    const wr = winRate(cur.nav, base.nav);
    rows.push({ name: '月度胜率（跑赢基准）', a: wr == null ? '—' : fmt.num(wr, 0) + '%', b: (cur.nav.length - 1) + ' 个月', aCls: 'c-up', diff: '' });
    rows.push({ name: '定投期末市值（累计投入 ' + (m.dcaCost / 10000).toFixed(0) + ' 万）', a: (m.dcaVal / 10000).toFixed(1) + ' 万', b: (mb.dcaVal / 10000).toFixed(1) + ' 万', aCls: m.dcaRet >= 0 ? 'c-up' : 'c-down', diff: (m.dcaVal - mb.dcaVal >= 0 ? '+' : '') + ((m.dcaVal - mb.dcaVal) / 10000).toFixed(1) + ' 万' });

    // 组合优势判断
    const cal = m.vol > 0.0001 ? m.cagr / m.vol : null;
    const calb = mb.vol > 0.0001 ? mb.cagr / mb.vol : null;
    const edge = [
      { k: '年化超额', v: fmt.signedPct(m.cagr - mb.cagr, 1) },
      { k: '回撤改善', v: fmt.signedPct(Math.abs(mb.mdd) - Math.abs(m.mdd), 1) + '（正=更小）' },
      { k: '波动改善', v: fmt.signedPct(mb.vol - m.vol, 1) + '（正=更低）' },
      { k: '月度胜率', v: wr == null ? '—' : fmt.num(wr, 0) + '%' },
      { k: '收益风险比', v: (cal == null ? '—' : fmt.num(cal, 2)) + ' vs 基准 ' + (calb == null ? '—' : fmt.num(calb, 2)) }
    ];
    let verdict = '';
    if (m.cagr >= mb.cagr && Math.abs(m.mdd) <= Math.abs(mb.mdd)) {
      verdict = '收益更高、回撤更小 —— 本策略在收益与风险两个维度同时优于基准。';
    } else if (m.cagr >= mb.cagr) {
      verdict = '收益更高但回撤/波动也更大 —— 超额收益来自承担了更多风险，需确认自己能扛住该回撤。';
    } else if (Math.abs(m.mdd) < Math.abs(mb.mdd)) {
      verdict = '收益低于基准，但回撤与波动明显更小 —— 价值在于更好的持有体验，代价是牛市中跑输。';
    } else {
      verdict = '收益与回撤都不占优 —— 该对比下策略未体现优势。';
    }

    // 个股回测表（整体组合 + 沪深300 + 单资产 + 个股）
    const picksIdx = [0, this._hs300Idx].concat(defs.map((d, i) => (d.id.indexOf('st_') === 0 || d.id === 'stock' || d.id === 'csi' || d.id === 'nas') ? i : -1).filter((i) => i >= 0));
    const seen = {};
    const stockRows = [];
    picksIdx.forEach((i) => {
      if (i < 0 || seen[i]) return;
      seen[i] = true;
      const dd = defs[i], mm = seriesMetrics(dd.nav);
      const rr = mm.vol > 0.0001 ? mm.cagr / mm.vol : null;
      stockRows.push({
        name: dd.name, color: dd.color,
        total: fmt.signedPct(mm.total, 1), totalCls: fmt.cls(mm.total),
        cagr: fmt.signedPct(mm.cagr, 1), cagrCls: fmt.cls(mm.cagr),
        mdd: fmt.pct(mm.mdd, 1), vol: fmt.pct(mm.vol, 1),
        dcaRet: fmt.signedPct(mm.dcaRet, 1), dcaCls: fmt.cls(mm.dcaRet),
        rr: rr == null ? '—' : fmt.num(rr, 2)
      });
    });

    this.setData({ metrics: rows, edge: edge, verdict: verdict, stockRows: stockRows });

    // 绘制净值曲线
    this.drawChart(cur, base, months);
  },

  drawChart(cur, base, labels) {
    const query = wx.createSelectorQuery();
    query.select('#navchart').fields({ node: true, size: true }).exec((res) => {
      if (!res || !res[0] || !res[0].node) return;
      const canvas = res[0].node;
      const ctx = canvas.getContext('2d');
      const dpr = wx.getSystemInfoSync().pixelRatio || 2;
      const W = res[0].width, H = res[0].height;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      ctx.scale(dpr, dpr);

      const series = [
        { name: cur.name, color: cur.color, data: cur.nav, width: 2.5 },
        { name: base.name, color: '#94a3b8', data: base.nav, width: 1.5, dash: true }
      ];
      const all = [];
      series.forEach((s) => s.data.forEach((v) => all.push(v)));
      let min = Math.min.apply(null, all);
      let max = -Infinity;
      for (let i = 0; i < all.length; i++) if (all[i] > max) max = all[i];
      const pad = (max - min) * 0.06;
      min -= pad; max += pad;
      const padL = 40, padR = 12, padT = 14, padB = 28;
      const X = (i) => padL + (W - padL - padR) * i / (labels.length - 1);
      const Y = (v) => padT + (H - padT - padB) * (1 - (v - min) / (max - min));

      ctx.clearRect(0, 0, W, H);
      ctx.strokeStyle = '#e5eaf2';
      ctx.lineWidth = 1;
      ctx.font = '10px sans-serif';
      for (let g = 0; g <= 4; g++) {
        const gy = padT + (H - padT - padB) * g / 4;
        const gv = max - (max - min) * g / 4;
        ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(W - padR, gy); ctx.stroke();
        ctx.textAlign = 'right';
        ctx.fillText(gv.toFixed(2), padL - 6, gy + 4);
      }
      ctx.fillStyle = '#8a93a3';
      ctx.textAlign = 'center';
      const step = Math.max(1, Math.floor(labels.length / 6));
      for (let t = 0; t < labels.length; t += step) ctx.fillText(labels[t], X(t), H - 8);

      series.forEach((s) => {
        ctx.beginPath();
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.width;
        ctx.setLineDash(s.dash ? [5, 4] : []);
        for (let i = 0; i < s.data.length; i++) {
          if (i === 0) ctx.moveTo(X(i), Y(s.data[i]));
          else ctx.lineTo(X(i), Y(s.data[i]));
        }
        ctx.stroke();
        ctx.setLineDash([]);
        // 末端点与数值
        const li = s.data.length - 1;
        ctx.beginPath();
        ctx.arc(X(li), Y(s.data[li]), 3.5, 0, Math.PI * 2);
        ctx.fillStyle = s.color;
        ctx.fill();
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(s.data[li].toFixed(2), X(li) - 8, Y(s.data[li]) - 8);
      });

      // 图例
      const lgW = 180, lgH = series.length * 18 + 8;
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.fillRect(W - lgW - 6, padT + 2, lgW, lgH);
      ctx.strokeStyle = '#e5eaf2';
      ctx.strokeRect(W - lgW - 6, padT + 2, lgW, lgH);
      series.forEach((s, i) => {
        const ly = padT + 14 + i * 18;
        ctx.beginPath();
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 2.5;
        ctx.moveTo(W - lgW, ly);
        ctx.lineTo(W - lgW + 16, ly);
        ctx.stroke();
        ctx.font = '11px sans-serif';
        ctx.fillStyle = '#3a4252';
        ctx.textAlign = 'left';
        ctx.fillText(s.name.slice(0, 14), W - lgW + 20, ly + 4);
      });
    });
  },

  renderDivBT(B) {
    if (!B || !B.legs) return;
    const legs = B.legs.map((L) => {
      const sims = (B.sim && B.sim[L.key]) || {};
      const m = sims.m || {};
      const keys = ['dyn', 'dydyn', 'fixed40', 'fixed30', 'allin'];
      const rows = keys.map((k) => {
        const v = m[k];
        if (!v) return null;
        return {
          k: { dyn: '动态档位仓', dydyn: '动态+股息锚', fixed40: '固定40%', fixed30: '固定30%', allin: '全仓红利' }[k],
          cagr: fmt.signedPct(v.cagr, 1), cagrCls: fmt.cls(v.cagr),
          mdd: fmt.pct(v.mdd, 1), vol: fmt.pct(v.vol, 1),
          sharpe: v.sharpe == null ? '—' : lab(v.sharpe, 2), excess: v.excessVs40 == null ? '—' : lab(v.excessVs40, 2) + 'pp'
        };
      }).filter(Boolean);
      return { key: L.key, name: L.name, etf: L.etf, rows: rows };
    });
    function lab(v, d) { return (v >= 0 ? '+' : '') + fmt.num(v, d); }
    this.setData({
      divbt: true,
      divLegs: legs,
      divGood: B.good || [],
      divBad: B.bad || [],
      divVerdict: B.verdict || '',
      divMeta: (B.meta ? (B.meta.start + ' ~ ' + B.meta.end + ' · ' + B.meta.weeks + ' 周 · ' + B.meta.years + ' 年') : '')
    });
  }
});
