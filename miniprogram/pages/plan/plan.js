// 投资计划页（整体投顾 · 资产配置层）
// 数据源：dividend_data 表（ASSET：红利两标的股息率/技术面、纳指、货币、股票组合月K）
// 口径与网页版 planState() 一致：
//   红利总仓 = 档位基准（两标的利差档位仓均值）+ 技术加仓（分标的），上限 50 / 底仓 30
//   纳指固定 20% 定投；股票 10%；货币 = 100 − 其余
const fmt = require('../../utils/format');

const DIV_LADDER = [
  [3.5, 50, '利差极宽 · 重仓买入'],
  [3.0, 47, '利差显著 · 加仓'],
  [2.5, 44, '利差偏宽 · 小幅加仓'],
  [2.0, 40, '利差中性 · 标准仓'],
  [1.5, 35, '利差收窄 · 降至底仓上方'],
  [1.0, 32, '利差偏窄 · 分批减仓'],
  [-99, 30, '利差极窄 · 只留底仓']
];
const DIV_ADD = {
  csi: { ma250: 0, rsi: 0, wklow: 5 },
  lowvol: { ma250: 3, rsi: 2, wklow: 5 }
};
const NAS_LADDER = [
  [24, '显著低估 · 加倍定投', 2.0],
  [27, '偏低估 · 1.5 倍定投', 1.5],
  [32, '合理 · 标准定投', 1.0],
  [36, '偏高 · 减半定投 + 分批止盈', 0.5],
  [1e9, '高估 · 停止定投 + 分批止盈', 0.0]
];

function divLevel(spread) {
  if (spread == null || !isFinite(spread)) return { w: 40, label: '数据缺失' };
  for (let i = 0; i < DIV_LADDER.length; i++) {
    if (spread >= DIV_LADDER[i][0]) return { w: DIV_LADDER[i][1], label: DIV_LADDER[i][2] };
  }
  return { w: 40, label: '利差中性 · 标准仓' };
}

function nasLevel(pe) {
  if (pe == null || !isFinite(pe)) return { label: '数据缺失', mult: 1 };
  for (let i = 0; i < NAS_LADDER.length; i++) {
    if (pe < NAS_LADDER[i][0]) return { label: NAS_LADDER[i][1], mult: NAS_LADDER[i][2] };
  }
  return { label: '合理 · 标准定投', mult: 1 };
}

// 技术面信号（只取回测有效的增量）
function techOk(d, key) {
  if (key === 'ma250') return d.distMA250 != null && d.distMA250 <= 0;
  if (key === 'rsi') return d.rsi14 != null && d.rsi14 <= 30;
  if (key === 'wklow') return d.distWkLow != null && d.distWkLow <= 0;
  return false;
}

Page({
  data: {
    viewState: 'loading',
    errMsg: '',
    asOf: '',
    w: { div: 40, nas: 20, stock: 10, cash: 30 },
    base: 40, add: 0, why: [],
    tilt: { csi: 50, lowvol: 50 },
    csi: null, lowvol: null,
    nas: null,
    ladderTxt: '',
    bond10y: '',
    divParts: [],
    cashRate: ''
  },

  onLoad() { this.loadData(); },
  onShow() { if (this.data.viewState === 'ready') return; this.loadData(); },
  onPullDownRefresh() { this.loadData().then(() => wx.stopPullDownRefresh()); },

  loadData() {
    const cloud = require('../../utils/cloud').getCloud();
    cloud.database.from('dividend_data').select('*').limit(1).then((res) => {
      if (res.error) {
        this.setData({ viewState: 'error', errMsg: '配置数据读取失败：' + (res.error.message || '权限或网络问题') });
        return;
      }
      const row = res.data && res.data[0];
      if (!row || !row.payload || !row.payload.asset) {
        this.setData({ viewState: 'error', errMsg: '云数据库暂无资产配置数据' });
        return;
      }
      this.render(row.payload.asset);
    }).catch((e) => {
      this.setData({ viewState: 'error', errMsg: '加载异常：' + (e && e.message ? e.message : '未知错误') });
    });
    return Promise.resolve();
  },

  render(A) {
    const bondY = (A.bond10y && A.bond10y.v != null) ? A.bond10y.v : 1.75;
    const csi = A.dividend.csi, lv = A.dividend.lowvol;
    const lc = divLevel(csi.dy - bondY), ll = divLevel(lv.dy - bondY);

    // 技术加仓（分标的，只算回测有效项）
    let add = 0;
    const why = [];
    [['csi', csi, '中证红利 '], ['lowvol', lv, '红利低波 ']].forEach((row) => {
      const key = row[0], d = row[1], tag = row[2];
      const opts = DIV_ADD[key] || {};
      Object.keys(opts).forEach((k) => {
        const delta = opts[k];
        if (!delta || !techOk(d, k)) return;
        add += delta;
        const nm = { ma250: '跌破年线', rsi: 'RSI 超卖', wklow: '周线 BOLL 下轨以下' }[k];
        why.push(tag + nm + ' +' + delta + 'pp');
      });
    });

    // 红利内部倾斜：档位高的多配
    let tiltCsi = 50, tiltLv = 50;
    if (lc.w > ll.w) { tiltCsi = 60; tiltLv = 40; }
    else if (ll.w > lc.w) { tiltCsi = 40; tiltLv = 60; }

    const base = Math.round((lc.w + ll.w) / 2);
    const raw = Math.max(30, Math.min(50, base + add));
    const wDiv = raw;
    const wNas = 20, wStock = 10, wCash = 100 - wDiv - wNas - wStock;

    const nasPE = (A.nasdaq.peLive != null) ? A.nasdaq.peLive : A.nasdaq.pe;
    const nl = nasLevel(nasPE);
    let nasNote = '';
    let nasMult = nl.mult;
    if (A.nasdaq.distMA250 != null && A.nasdaq.distMA250 > 15 && A.nasdaq.rsi14 != null && A.nasdaq.rsi14 > 70) {
      nasMult = nl.mult * 0.5;
      nasNote = '技术过热，本期定投减半';
    } else if (A.nasdaq.distMA250 != null && A.nasdaq.distMA250 < -5 && A.nasdaq.rsi14 != null && A.nasdaq.rsi14 < 35) {
      nasMult = nl.mult * 2;
      nasNote = '技术超跌，本期定投加倍';
    }

    // 红利四层拆分（底仓/估值仓/信号仓/弹药仓）
    const divParts = [
      { k: '底仓', pct: 30, note: '无条件 —— 永远在场，不择时' },
      { k: '估值仓', pct: base - 30, note: '利差档位 ' + base + '% 有效（当前利差 中证 ' + fmt.num(csi.dy - bondY, 2) + 'pp / 低波 ' + fmt.num(lv.dy - bondY, 2) + 'pp）' },
      { k: '信号仓', pct: add, note: add > 0 ? '已触发：' + why.join('、') : '当前无触发信号' },
      { k: '弹药仓', pct: 50 - base - add, note: '周线 BOLL 下轨以下才动（中证还需再跌 ' + fmt.num(csi.distWkLow, 1) + '%）' }
    ].filter((p) => p.pct > 0 || p.k === '信号仓');

    this.setData({
      viewState: 'ready',
      asOf: A.asOfA || '',
      w: { div: wDiv, nas: wNas, stock: wStock, cash: wCash },
      base: base, add: add, why: why,
      tilt: { csi: tiltCsi, lowvol: tiltLv },
      bond10y: fmt.num(bondY, 2),
      ladderTxt: '中证红利 ' + lc.label + ' → ' + lc.w + '% / 红利低波 ' + ll.label + ' → ' + ll.w + '%',
      divParts: divParts.map((p) => ({ k: p.k, pct: fmt.num(p.pct, 0) + '%', amt: fmt.num(wDiv * p.pct / 100, 1) + ' 万', note: p.note })),
      cashRate: fmt.pct(A.cash.rate, 1),
      csi: {
        dy: fmt.pct(csi.dy, 2), spread: fmt.num(csi.dy - bondY, 2) + 'pp', w: lc.w + '%',
        px: fmt.num(csi.px, csi.px < 10 ? 3 : 2), distMA: fmt.signedPct(csi.distMA250, 1),
        pos52: fmt.num(csi.pos52, 0) + '%'
      },
      lowvol: {
        dy: fmt.pct(lv.dy, 2), spread: fmt.num(lv.dy - bondY, 2) + 'pp', w: ll.w + '%',
        px: fmt.num(lv.px, lv.px < 10 ? 3 : 2), distMA: fmt.signedPct(lv.distMA250, 1),
        pos52: fmt.num(lv.pos52, 0) + '%'
      },
      nas: {
        pe: fmt.num(nasPE, 2), label: nl.label, mult: fmt.num(nasMult, 1),
        pos52: fmt.num(A.nasdaq.pos52, 0) + '%', rsi: fmt.num(A.nasdaq.rsi14, 0),
        distMA: fmt.signedPct(A.nasdaq.distMA250, 1), note: nasNote
      }
    });
  },

  goDividend() { wx.navigateTo({ url: '/pages/dividend/dividend' }); },
  goBroad() { wx.navigateTo({ url: '/pages/broad/broad' }); }
});
