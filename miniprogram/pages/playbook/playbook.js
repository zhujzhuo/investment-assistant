// 个股操作手册页：建仓档位 / 止盈阶梯 / 财报重估 / 本周动作
// 数据源：daily_snapshots 最新快照 lists.formal（含买点价/卖出参考价/象限/评级）
//        + app_data 表 data_key='earnings'（财报重估结论）
const fmt = require('../../utils/format');
const store = require('../../utils/store');

const CAT_LABEL = { steady: '稳增长', growth: '高增长', rotate: '热点轮动', tenx: '十倍空间' };

// 财报重估结论（与网页版 earningsVerdict 口径一致）
function earningsVerdict(e) {
  if (!e || !e.q) return null;
  const o = { q: e.q, yoy: e.npYoY, qoq: e.npQoQ, vs: e.vsCons, npQ: e.npQYi };
  if (e.qUnreliable) {
    o.tag = 'na'; o.label = '不可靠'; o.chip = 'tag-flat';
    o.act = '财报差分不可靠（财年错位），本期不参与重估。';
    return o;
  }
  const beat = (o.vs != null) ? (o.vs > 5 ? 1 : (o.vs < -5 ? -1 : 0)) : null;
  const badTrend = (o.yoy != null && o.yoy < -10) && (o.qoq == null || o.qoq < 0);
  const goodTrend = (o.yoy != null && o.yoy > 10) || (o.qoq != null && o.qoq > 5);
  if (beat === 1 && goodTrend) {
    o.tag = 'up'; o.label = '超预期·改善'; o.chip = 'tag-up';
    o.act = '业绩上修：单季净利超机构预期 +' + fmt.num(o.vs, 1) + 'pp、同比 ' + fmt.num(o.yoy, 1) + '% → 前瞻 EPS 可能偏低，买点/卖出参考或需上移。本页不动买点数字——需手动复核估值参数后调整。';
  } else if (beat === 1) {
    o.tag = 'up2'; o.label = '超预期'; o.chip = 'tag-up';
    o.act = '超出机构预期 +' + fmt.num(o.vs, 1) + 'pp，但单季环比未同步走强 → 暂按原计划，等下一期确认再上修。';
  } else if (beat === -1 && badTrend) {
    o.tag = 'down'; o.label = '低于预期·恶化'; o.chip = 'tag-down';
    o.act = '逻辑预警：低于机构预期 ' + fmt.num(o.vs, 1) + 'pp 且单季同比 ' + fmt.num(o.yoy, 1) + '% 恶化 → 立即复核护城河/盈利质量评分；评分下调 ≥2 分或下一期继续低于预期 → 减仓至半仓乃至清仓。';
  } else if (beat === -1) {
    o.tag = 'down2'; o.label = '低于预期'; o.chip = 'tag-amber';
    o.act = '低于机构预期 ' + fmt.num(o.vs, 1) + 'pp（趋势尚可）→ 观察，暂不动，下一期定去留。';
  } else if (badTrend) {
    o.tag = 'weak'; o.label = '趋势恶化'; o.chip = 'tag-amber';
    o.act = '单季同比 ' + fmt.num(o.yoy, 1) + '%、环比 ' + fmt.num(o.qoq, 1) + '% → 复核盈利质量，确认是否一次性因素；连续两期恶化即按逻辑证伪处理。';
  } else if (goodTrend) {
    o.tag = 'good'; o.label = '改善'; o.chip = 'tag-up';
    o.act = '单季同比 ' + fmt.num(o.yoy, 1) + '% → 盈利趋势向好，按原计划执行。' + (o.vs == null ? '（港股无年度一致预期，仅看趋势）' : '');
  } else {
    o.tag = 'hold'; o.label = '符合预期'; o.chip = 'tag-flat';
    o.act = (o.vs != null ? '偏离机构预期 ' + (o.vs >= 0 ? '+' : '') + fmt.num(o.vs, 1) + 'pp，在 ±5pp 内 → ' : '机构预期未覆盖，单季平稳 → ') + '按原计划执行。';
  }
  return o;
}

Page({
  data: {
    viewState: 'loading',
    errMsg: '',
    asOf: '',
    picks: [],
    alts: [],
    eAsOf: ''
  },

  onLoad() { this.loadData(); },
  onShow() { if (this.data.viewState === 'ready') return; this.loadData(); },
  onPullDownRefresh() { this.loadData().then(() => wx.stopPullDownRefresh()); },

  loadData() {
    const cloud = require('../../utils/cloud').getCloud();
    store.loadLatest().then((r) => {
      if (!r.latest) {
        this.setData({ viewState: 'error', errMsg: r.error || '云端暂无快照数据' });
        return;
      }
      const pE = cloud.database.from('app_data').select('*').eq('data_key', 'earnings').limit(1);
      pE.then((res) => {
        const ernRow = res.data && res.data[0];
        const emap = {};
        ((ernRow && ernRow.payload && ernRow.payload.items) || []).forEach((e) => { emap[e.code] = e; });
        this.render(r.latest, emap, ernRow ? (ernRow.payload.asOf || '') : '');
      }).catch(() => this.render(r.latest, {}, ''));
    });
    return Promise.resolve();
  },

  render(snap, emap, eAsOf) {
    const L = snap && snap.lists;
    const formal = (L && L.formal) || [];
    const alts = (L && L.formalAlts) || [];
    if (!formal.length) {
      this.setData({ viewState: 'error', errMsg: '快照中暂无正式名单数据（需刷新链重新归档）' });
      return;
    }

    const picks = formal.map((p) => {
      const px = p.px, buy = p.buy, hi = p.hi;
      const state = p.d <= 0 ? 'buy' : (p.d <= 15 ? 'wait' : 'watch');
      // 建仓档位：首批 40% / 二批 30%（买点×0.92）/ 三批 30%（买点×0.85）
      const deep = p.d != null && p.d < -25;
      const rows = [
        { k: '首批 40%', p: buy, hit: px <= buy, note: deep ? '深跌模式：本周只买这一批' : (px <= buy ? '已触发' : '挂条件单') },
        { k: '二批 30%', p: buy * 0.92, hit: px <= buy * 0.92, note: deep ? '深跌模式：第 2 周执行' : '较买点再跌 8%' },
        { k: '三批 30%', p: buy * 0.85, hit: px <= buy * 0.85, note: deep ? '深跌模式：第 3 周执行' : '较买点再跌 15%' }
      ].map((r) => ({
        k: r.k, p: fmt.num(r.p, 2), hit: r.hit,
        dist: r.hit ? '' : '需再跌 ' + fmt.num((1 - r.p / px) * 100, 1) + '%',
        note: r.note
      }));
      // 止盈阶梯
      const trim = hi ? [
        { k: 'T1 触及卖出参考', p: hi, act: '卖出 1/3', hit: px >= hi },
        { k: 'T2 再涨 10%', p: hi * 1.10, act: '再卖 1/3', hit: px >= hi * 1.10 },
        { k: 'T3 再涨 20%', p: hi * 1.20, act: p.core ? '★核心：留 1/3 长持' : '清仓剩余 1/3', hit: px >= hi * 1.20 }
      ].map((r) => ({
        k: r.k, p: fmt.num(r.p, 2), act: r.act, hit: r.hit,
        dist: r.hit ? '已到' : '还需涨 ' + fmt.num((r.p / px - 1) * 100, 1) + '%'
      })) : [];
      // 本周动作
      const acts = [];
      if (state === 'buy') {
        const hits = rows.filter((r) => r.hit).length;
        if (deep) acts.push('深跌验证：价已低于买点 ' + fmt.num(-p.d, 1) + '%，防接飞刀 → 三批拉开 3 周，本周只买首批 @' + fmt.num(buy, 2));
        else if (hits >= 2) acts.push('现价已触发 ' + hits + '/3 批：本周分 2~3 天买完，不单日打满');
        else acts.push('本周买首批 @' + fmt.num(buy, 2) + '（现价已 ≤ 买点）');
      } else {
        acts.push('未到买点：挂条件单 @' + fmt.num(buy, 2) + '（现价距 +' + fmt.num(p.d, 1) + '%），不到不买');
      }
      const ev = earningsVerdict(emap[p.c]);
      if (ev) acts.push('财报结论【' + ev.label + '】：' + ev.act);
      return {
        code: p.c, name: p.n, cat: CAT_LABEL[p.cat] || p.cat || '—', grade: p.g || '—', score: fmt.num(p.sc, 1),
        core: !!p.core, px: fmt.num(px, 2), buy: fmt.num(buy, 2), hi: hi ? fmt.num(hi, 2) : '—',
        distTxt: p.d <= 0 ? '已低于买点 ' + fmt.num(-p.d, 1) + '%' : '距 +' + fmt.num(p.d, 1) + '%',
        distCls: p.d <= 0 ? 'c-up' : 'c-flat',
        stateTxt: state === 'buy' ? '已达买点' : (state === 'wait' ? '观察中' : '待观察'),
        stateCls: state === 'buy' ? 'tag-up' : 'tag-flat',
        buildRows: rows, trimRows: trim, actions: acts,
        ev: ev ? { label: ev.label, chip: ev.chip, act: ev.act, q: ev.q } : null
      };
    });

    const altRows = alts.map((a) => {
      const ev = earningsVerdict(emap[a.c]);
      return {
        code: a.c, name: a.n, px: fmt.num(a.px, 2), buy: fmt.num(a.buy, 2), hi: a.hi ? fmt.num(a.hi, 2) : '—',
        dist: a.d <= 0 ? '低于买点 ' + fmt.num(-a.d, 1) + '%' : '+' + fmt.num(a.d, 1) + '%',
        distCls: a.d <= 0 ? 'c-up' : 'c-flat',
        evLabel: ev ? ev.label : '—', evChip: ev ? ev.chip : 'tag-flat'
      };
    });

    this.setData({
      viewState: 'ready',
      asOf: snap.asOfA || snap.date || '',
      eAsOf: eAsOf,
      picks: picks,
      alts: altRows
    });
  },

  goDetail(e) {
    const code = e.currentTarget.dataset.code;
    wx.navigateTo({ url: '/pages/detail/detail?code=' + code });
  }
});
