// 供需分析页：四象限散点 + 综合分榜 + 行业主题四维 + 全池对比表
// 数据源：云数据库 app_data 表 data_key='supply'（fetch-supply.js 每日生成）
const fmt = require('../../utils/format');

function sdScore(v) { return (v.d + v.s + (10 - v.c) + (10 - v.m)) / 4; }

function sdColor(sc) {
  if (sc >= 7) return '#1d4ed8';
  if (sc >= 5.5) return '#4f8ef7';
  if (sc >= 4) return '#e8a33d';
  return '#d92c2c';
}

// 隐含净利率变化 = (1+npg/100)/(1+revg/100)−1
function sdMargin(st) {
  if (!st || st.revg == null || st.npg == null) return null;
  const r = 1 + st.revg / 100;
  if (!isFinite(r) || r <= 0) return null;
  return ((1 + st.npg / 100) / r - 1) * 100;
}

Page({
  data: {
    viewState: 'loading',
    errMsg: '',
    asOf: '',
    financeAsOf: '',
    generatedAt: '',
    headline: '',
    top: [],
    caution: [],
    changes: [],
    sectorRank: [],
    bestName: '',
    bestScore: '',
    worstName: '',
    worstScore: '',
    quad: { best: 0, squeeze: 0, defense: 0, weak: 0 },
    rows: [],
    rowsAll: [],
    sortKey: 'score',
    poolKey: 'all',
    deep: [],
    watchlist: [],
    chains: [],
    dimensions: [],
    scoreRule: '',
    disclaimer: ''
  },

  onLoad() { this.loadData(); },
  onShow() { if (this.data.viewState === 'ready') return; this.loadData(); },
  onPullDownRefresh() { this.loadData().then(() => wx.stopPullDownRefresh()); },

  loadData() {
    const cloud = require('../../utils/cloud').getCloud();
    cloud.database.from('app_data').select('*').eq('data_key', 'supply').limit(1).then((res) => {
      if (res.error) {
        this.setData({ viewState: 'error', errMsg: '供需数据读取失败：' + (res.error.message || '权限或网络问题') });
        return;
      }
      const row = res.data && res.data[0];
      if (!row || !row.payload) {
        this.setData({ viewState: 'error', errMsg: '云数据库暂无供需分析数据' });
        return;
      }
      this.render(row.payload);
    }).catch((e) => {
      this.setData({ viewState: 'error', errMsg: '加载异常：' + (e && e.message ? e.message : '未知错误') });
    });
    return Promise.resolve();
  },

  render(SD) {
    if (!SD || !SD.sectors || !SD.stocks) {
      this.setData({ viewState: 'error', errMsg: '供需数据结构不完整' });
      return;
    }
    const rows = [];
    const stockMap = SD.stocks || {};
    Object.keys(stockMap).forEach((code) => {
      const a = stockMap[code];
      let secName = '—';
      for (let j = 0; j < SD.sectors.length; j++) {
        if (SD.sectors[j].id === a.sector) { secName = SD.sectors[j].name; break; }
      }
      const score = sdScore(a);
      rows.push({
        code: code, name: a.name || code, industry: a.industry || '', pool: a.pool,
        sector: a.sector, sectorName: secName, d: a.d, s: a.s, c: a.c, m: a.m,
        score: Number(score.toFixed(2)), tag: a.tag || '', thesis: a.thesis || '',
        pe: a.pe != null ? a.pe : null,
        revg: a.revg, npg: a.npg,
        margin: sdMargin(a)
      });
    });

    const secRank = SD.sectors.map((s) => ({ name: s.name, sc: Number(sdScore(s).toFixed(2)) })).sort((a, b) => b.sc - a.sc);
    const q = { best: 0, squeeze: 0, defense: 0, weak: 0 };
    rows.forEach((r) => {
      if (r.d > 5 && r.s > 5) q.best++;
      else if (r.d > 5) q.squeeze++;
      else if (r.s > 5) q.defense++;
      else q.weak++;
    });

    // 推荐排序：优先用每日生成的 summary，缺失时从 rows 现算
    const sm = SD.summary || null;
    const ranked = rows.slice().sort((a, b) => b.score - a.score || String(a.code).localeCompare(String(b.code)));
    const byCode = {};
    rows.forEach((r) => { byCode[r.code] = r; });
    const top = (sm && sm.top ? sm.top : ranked.slice(0, 8).map((r) => ({
      code: r.code, name: r.name, sector: r.sector, rank: ranked.indexOf(r) + 1, score: r.score, tag: r.tag,
      pe: r.pe, margin: r.margin
    }))).map((t) => {
      const live = byCode[t.code];
      const pe = live && live.pe != null ? live.pe : t.pe;
      const margin = live && live.margin != null ? live.margin : t.margin;
      return {
        code: t.code, name: t.name,
        sectorName: (SD.sectors.filter((s) => s.id === t.sector)[0] || {}).name || '—',
        rank: t.rank, score: fmt.num(t.score, 2),
        tag: t.tag || '',
        pe: pe != null ? fmt.num(pe, 1) + '×' : '—',
        margin: margin != null ? ((margin > 0 ? '+' : '') + fmt.num(margin, 1) + '%') : '—',
        marginCls: margin != null && margin < 0 ? 'c-down' : 'c-flat',
        deltaRank: t.deltaRank || 0,
        deltaRankTxt: t.deltaRank ? (t.deltaRank > 0 ? '↑' : '↓') + Math.abs(t.deltaRank) : '',
        deltaRankCls: t.deltaRank > 0 ? 'c-up' : 'c-amber',
        deltaPeTxt: (t.deltaPe != null && Math.abs(t.deltaPe) >= 0.5) ? 'PE 较上期 ' + (t.deltaPe > 0 ? '+' : '−') + fmt.num(Math.abs(t.deltaPe), 1) + '×' : ''
      };
    });
    const caution = (sm && sm.caution ? sm.caution : ranked.slice(-3).reverse().map((r) => ({
      code: r.code, name: r.name, rank: ranked.indexOf(r) + 1, score: r.score,
      reason: r.margin != null && r.margin < -15 ? '隐含净利率 ' + fmt.num(r.margin, 1) + '%，利润被挤压' : '四维综合分偏低，需求与供给同时承压'
    }))).map((w) => ({
      code: w.code, name: w.name, rank: w.rank, score: fmt.num(w.score, 2), reason: w.reason || ''
    }));

    this.setData({
      viewState: 'ready',
      asOf: SD.asOf || '',
      financeAsOf: SD.financeAsOf || '',
      generatedAt: SD.generatedAt || '',
      headline: (sm && sm.headline) || '',
      top: top,
      caution: caution,
      changes: (sm && sm.changes) || [],
      sectorRank: secRank.slice(0, 6).map((s) => ({ name: s.name, sc: fmt.num(s.sc, 2) })),
      bestName: secRank.length ? secRank[0].name : '',
      bestScore: secRank.length ? fmt.num(secRank[0].sc, 2) : '',
      worstName: secRank.length ? secRank[secRank.length - 1].name : '',
      worstScore: secRank.length ? fmt.num(secRank[secRank.length - 1].sc, 2) : '',
      quad: q,
      rows: ranked,
      rowsAll: rows,
      deep: SD.deep || [],
      watchlist: SD.watchlist || [],
      chains: SD.chains || [],
      dimensions: SD.dims || [],
      scoreRule: SD.scoreRule || '',
      disclaimer: SD.disclaimer || ''
    });

    // 异步画四象限散点图
    this.drawQuadrant(ranked);
  },

  // Canvas 2D 绘制供需四象限（X=需求 D，Y=供给 S）
  drawQuadrant(rows) {
    const query = wx.createSelectorQuery();
    query.select('#quad').fields({ node: true, size: true }).exec((res) => {
      if (!res || !res[0] || !res[0].node) return;
      const canvas = res[0].node;
      const ctx = canvas.getContext('2d');
      const dpr = wx.getSystemInfoSync().pixelRatio || 2;
      const W = res[0].width, H = res[0].height;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      ctx.scale(dpr, dpr);

      const X0 = 34, X1 = W - 10, Y0 = 12, Y1 = H - 26;
      const MIDX = X0 + (X1 - X0) / 2, MIDY = Y0 + (Y1 - Y0) / 2;
      const qx = (d) => X0 + d / 10 * (X1 - X0);
      const qy = (s) => Y1 - s / 10 * (Y1 - Y0);

      ctx.clearRect(0, 0, W, H);
      // 四象限底色
      ctx.fillStyle = '#eef4ff';
      ctx.fillRect(MIDX, Y0, X1 - MIDX, MIDY - Y0);
      ctx.fillStyle = '#fff6e8';
      ctx.fillRect(MIDX, MIDY, X1 - MIDX, Y1 - MIDY);
      ctx.fillStyle = '#f2f7f4';
      ctx.fillRect(X0, Y0, MIDX - X0, MIDY - Y0);
      ctx.fillStyle = '#fdf0f0';
      ctx.fillRect(X0, MIDY, MIDX - X0, Y1 - MIDY);

      // 象限文字
      ctx.font = '10px sans-serif';
      ctx.fillStyle = '#1d4ed8';
      ctx.textAlign = 'right';
      ctx.fillText('需求旺·供给紧（最优）', X1 - 6, Y0 + 16);
      ctx.fillStyle = '#b45309';
      ctx.fillText('需求旺·供给过剩（挤压）', X1 - 6, Y1 - 8);
      ctx.textAlign = 'left';
      ctx.fillStyle = '#3f7a5e';
      ctx.fillText('需求弱·供给紧（防御）', X0 + 6, Y0 + 16);
      ctx.fillStyle = '#b04444';
      ctx.fillText('需求弱·供给过剩（最差）', X0 + 6, Y1 - 8);

      // 坐标轴与刻度
      ctx.strokeStyle = '#9aa4b5';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(X0, Y1); ctx.lineTo(X1, Y1);
      ctx.moveTo(X0, Y0); ctx.lineTo(X0, Y1);
      ctx.stroke();
      ctx.strokeStyle = '#c7d2e2';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(MIDX, Y0); ctx.lineTo(MIDX, Y1);
      ctx.moveTo(X0, MIDY); ctx.lineTo(X1, MIDY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#8a93a3';
      ctx.textAlign = 'center';
      for (let t = 0; t <= 10; t += 2) {
        ctx.fillText(String(t), qx(t), Y1 + 14);
        ctx.fillText(String(t), X0 - 12, qy(t) + 3);
      }
      ctx.fillStyle = '#5b6472';
      ctx.font = '11px sans-serif';
      ctx.fillText('需求景气 D →（右＝旺）', (X0 + X1) / 2, Y1 + 24);
      ctx.save();
      ctx.translate(10, (Y0 + Y1) / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText('供给定价权 S →（上＝紧）', 0, 0);
      ctx.restore();

      // 散点
      const LABEL = { hk00700: 1, sz300750: 1, hk01810: 1, sh601899: 1, hk00388: 1, sz300274: 1 };
      rows.forEach((r) => {
        const cx = qx(r.d), cy = qy(r.s);
        ctx.beginPath();
        ctx.arc(cx, cy, 3 + r.score / 4, 0, Math.PI * 2);
        ctx.fillStyle = sdColor(r.score);
        ctx.globalAlpha = 0.82;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1;
        ctx.stroke();
        if (LABEL[r.code]) {
          ctx.font = '600 10px sans-serif';
          ctx.fillStyle = '#1c2333';
          ctx.textAlign = 'left';
          ctx.fillText(r.name, cx + 6, cy - 6);
        }
      });

      // 图例
      const lg = [['#1d4ed8', '≥7 供需顺'], ['#4f8ef7', '5.5~7'], ['#e8a33d', '4~5.5'], ['#d92c2c', '<4 挤压重']];
      const lgY = H - 4;
      lg.forEach((g, i) => {
        const lx = X0 + i * 80;
        ctx.beginPath();
        ctx.arc(lx + 4, lgY - 3, 4, 0, Math.PI * 2);
        ctx.fillStyle = g[0];
        ctx.fill();
        ctx.font = '10px sans-serif';
        ctx.fillStyle = '#5b6472';
        ctx.textAlign = 'left';
        ctx.fillText(g[1], lx + 11, lgY);
      });
    });
  },

  // 排序切换
  setSort(e) {
    const key = e.currentTarget.dataset.key;
    const rows = this.sortRows(this.data.rowsAll, key, this.data.poolKey);
    this.setData({ sortKey: key, rows: rows });
  },

  setPool(e) {
    const key = e.currentTarget.dataset.key;
    const rows = this.sortRows(this.data.rowsAll, this.data.sortKey, key);
    this.setData({ poolKey: key, rows: rows });
  },

  sortRows(all, sortKey, poolKey) {
    const arr = all.filter((r) => poolKey === 'all' || r.pool === poolKey);
    arr.sort((a, b) => {
      if (sortKey === 'score') return b.score - a.score;
      if (sortKey === 'd') return b.d - a.d;
      if (sortKey === 's') return b.s - a.s;
      if (sortKey === 'm') return a.m - b.m;
      if (sortKey === 'margin') return (b.margin == null ? -1e9 : b.margin) - (a.margin == null ? -1e9 : a.margin);
      return 0;
    });
    return arr;
  },

  // 行业主题展开/收起
  toggleSector(e) {
    const idx = e.currentTarget.dataset.idx;
    const key = 'sectorRank[' + idx + '].open';
    this.setData({ [key]: !this.data.sectorRank[idx].open });
  },

  openDetail(e) {
    const code = e.currentTarget.dataset.code;
    const pool = e.currentTarget.dataset.pool;
    if (pool !== 'main') return;
    wx.navigateTo({ url: '/pages/detail/detail?code=' + code });
  }
});
