// 财报页：33 只标的最新财报概览（单季增速 / 机构预期偏离 / 趋势判断）
// 数据源：app_data 表 data_key='earnings'（fetch-earnings.js 每日生成）
const fmt = require('../../utils/format');

Page({
  data: {
    viewState: 'loading',
    errMsg: '',
    asOf: '',
    sortKey: 'vs',            // vs | yoy | qoq | name
    rows: []
  },

  onLoad() { this.loadData(); },
  onShow() { if (this.data.viewState === 'ready') return; this.loadData(); },
  onPullDownRefresh() { this.loadData().then(() => wx.stopPullDownRefresh()); },

  loadData() {
    const cloud = require('../../utils/cloud').getCloud();
    cloud.database.from('app_data').select('*').eq('data_key', 'earnings').limit(1).then((res) => {
      if (res.error) {
        this.setData({ viewState: 'error', errMsg: '财报数据读取失败：' + (res.error.message || '权限或网络问题') });
        return;
      }
      const row = res.data && res.data[0];
      if (!row || !row.payload || !row.payload.items) {
        this.setData({ viewState: 'error', errMsg: '云数据库暂无财报数据' });
        return;
      }
      this.render(row.payload);
    }).catch((e) => {
      this.setData({ viewState: 'error', errMsg: '加载异常：' + (e && e.message ? e.message : '未知错误') });
    });
    return Promise.resolve();
  },

  render(E) {
    const all = (E.items || []).map((it) => {
      const verdict = this.verdict(it);
      return {
        code: it.code, name: it.name, mkt: it.mkt, q: it.q,
        revYi: fmt.num(it.revYi, 1), npYi: fmt.num(it.npYi, 1),
        npYoY: fmt.signedPct(it.npYoY, 1), npYoYCls: fmt.cls(it.npYoY),
        npQoQ: fmt.signedPct(it.npQoQ, 1), npQoQCls: fmt.cls(it.npQoQ),
        revQoQ: fmt.signedPct(it.revQoQ, 1), revQoQCls: fmt.cls(it.revQoQ),
        npQYi: it.npQYi != null ? fmt.num(it.npQYi, 1) : '—',
        consCagr: it.consCagr != null ? fmt.num(it.consCagr, 1) + '%' : '—',
        vsCons: it.vsCons != null ? fmt.signedPct(it.vsCons, 1) + 'pp' : '—',
        vsConsCls: it.vsCons == null ? 'c-flat' : (it.vsCons >= 0 ? 'c-up' : 'c-down'),
        label: verdict.label, chip: verdict.chip, act: verdict.act
      };
    });
    this.setData({
      viewState: 'ready',
      asOf: E.asOf || '',
      rows: this.sortRows(all, this.data.sortKey)
    });
  },

  // 财报重估结论（与操作手册页同口径）
  verdict(it) {
    if (!it || !it.q) return { label: '—', chip: 'tag-flat', act: '' };
    if (it.qUnreliable) return { label: '不可靠', chip: 'tag-flat', act: '财年错位，本期不参与重估' };
    const beat = (it.vsCons != null) ? (it.vsCons > 5 ? 1 : (it.vsCons < -5 ? -1 : 0)) : null;
    const badTrend = (it.npYoY != null && it.npYoY < -10) && (it.npQoQ == null || it.npQoQ < 0);
    const goodTrend = (it.npYoY != null && it.npYoY > 10) || (it.npQoQ != null && it.npQoQ > 5);
    if (beat === 1 && goodTrend) return { label: '超预期·改善', chip: 'tag-up', act: '业绩上修，买点/卖出参考或需上移' };
    if (beat === 1) return { label: '超预期', chip: 'tag-up', act: '超预期但环比未走强，等下一期确认' };
    if (beat === -1 && badTrend) return { label: '低于预期·恶化', chip: 'tag-down', act: '逻辑预警，复核评分，必要时减仓' };
    if (beat === -1) return { label: '低于预期', chip: 'tag-amber', act: '趋势尚可，观察' };
    if (badTrend) return { label: '趋势恶化', chip: 'tag-amber', act: '复核盈利质量，连续两期恶化按逻辑证伪处理' };
    if (goodTrend) return { label: '改善', chip: 'tag-up', act: '盈利趋势向好，按原计划执行' };
    return { label: '符合预期', chip: 'tag-flat', act: '按原计划执行' };
  },

  sortRows(all, key) {
    const arr = all.slice();
    arr.sort((a, b) => {
      if (key === 'yoy') return (parseFloat(b.npYoY) || -1e9) - (parseFloat(a.npYoY) || -1e9);
      if (key === 'qoq') return (parseFloat(b.npQoQ) || -1e9) - (parseFloat(a.npQoQ) || -1e9);
      if (key === 'vs') {
        const av = a.vsCons === '—' ? -1e9 : parseFloat(a.vsCons);
        const bv = b.vsCons === '—' ? -1e9 : parseFloat(b.vsCons);
        return bv - av;
      }
      return a.name.localeCompare(b.name, 'zh');
    });
    return arr;
  },

  setSort(e) {
    const key = e.currentTarget.dataset.key;
    this.setData({ sortKey: key, rows: this.sortRows(this.data.rows, key) });
  },

  openDetail(e) {
    const code = e.currentTarget.dataset.code;
    if (!code) return;
    wx.navigateTo({ url: '/pages/detail/detail?code=' + code });
  }
});
