// 宽基指数页：7 只宽基估值总览 + 距低估 + 定投档位 + 本期执行清单
const app = getApp();
const fmt = require('../../utils/format');
const store = require('../../utils/store');

const LADDER = [
  { max: 20, label: '显著低估', mult: '2×', cls: 'tag-up' },
  { max: 40, label: '偏低', mult: '1.5×', cls: 'tag-up' },
  { max: 60, label: '合理', mult: '1×', cls: 'tag-flat' },
  { max: 80, label: '偏高', mult: '0.5×', cls: 'tag-amber' },
  { max: 999, label: '显著高估', mult: '暂停', cls: 'tag-down' }
];

function tierOf(pct) {
  if (pct == null || isNaN(pct)) return { label: '样本不足', mult: '—', cls: 'tag-flat' };
  for (let i = 0; i < LADDER.length; i++) {
    if (pct <= LADDER[i].max) return LADDER[i];
  }
  return LADDER[LADDER.length - 1];
}

Page({
    data: {
        viewState: 'loading',
        errMsg: '',
        banner: '',
        asOf: '',
        bond10y: '',
        list: [],
        execList: [],
        funds: [],
        peNote: ''
    },

    onLoad() {
        this.loadData(true);
    },

    onShow() {
        if (this.data.viewState === 'ready') return;
        this.loadData(false);
    },

    onPullDownRefresh() {
        this.loadData(true).then(() => wx.stopPullDownRefresh());
    },

    loadData(force) {
        const cloud = require('../../utils/cloud').getCloud();
        cloud.database.from('broad_index').select('*').order('as_of', { ascending: false }).limit(1).then((res) => {
            if (res.error) {
                this.setData({ viewState: 'error', errMsg: '宽基数据读取失败：' + (res.error.message || '权限或网络问题') });
                return;
            }
            const row = res.data && res.data[0];
            if (!row || !row.payload) {
                this.setData({ viewState: 'error', errMsg: '云数据库暂无宽基估值数据' });
                return;
            }
            this.render(row.payload);
        }).catch((e) => {
            this.setData({ viewState: 'error', errMsg: '加载异常：' + (e && e.message ? e.message : '未知错误') });
        });
        return Promise.resolve();
    },

    render(B) {
        const F = fmt;
        const list = (B.list || []).map((o) => {
            const t = tierOf(o.pePct10y);
            const gate = (o.gates && o.gates['20']) || null;
            // 距低估还要跌多少
            let gap = null;
            if (gate && gate.close && o.close) {
                gap = (gate.close / o.close - 1) * 100;
            }
            return {
                code: o.code,
                name: o.name,
                cat: o.cat || '',
                close: F.num(o.close, 2),
                chg: F.signedPct(o.chg),
                cls: F.cls(o.chg),
                pe: F.num(o.pe, 2),
                pePct10y: F.num(o.pePct10y, 1),
                pePctCls: F.pctColor(o.pePct10y),
                erp: F.num(o.erp, 2),
                tier: t.label,
                tierMult: t.mult,
                tierCls: t.cls,
                gap: gap == null ? '—' : F.num(gap, 1) + '%',
                gapCls: gap != null && gap > 0 ? 'c-up' : 'c-flat',
                etfName: o.etfName || '',
                isAlt: !!(o.peSource && String(o.peSource).indexOf('中证') < 0)
            };
        });

        // 本期执行清单：按低估程度排序（pePct10y 升序）
        const execList = list.slice().sort((a, b) => parseFloat(a.pePct10y) - parseFloat(b.pePct10y));

        // 定投标的推荐
        const funds = [];
        const G = (B.funds && B.funds.groups) || {};
        Object.keys(G).forEach((code) => {
            const g = G[code];
            const idx = list.filter((x) => x.code === code)[0];
            if (!g || !idx) return;
            funds.push({
                code: code,
                name: g.name,
                tier: idx.tier,
                tierCls: idx.tierCls,
                etf: (g.etf || []).map((e) => ({
                    code: e.code, name: e.name, fee: F.num(e.fee, 2), size: F.num(e.size, 1)
                })),
                otc: (g.otc || []).map((e) => ({
                    code: e.code, name: e.name, fee: F.num(e.fee, 2), size: F.num(e.size, 1)
                })),
                note: g.note || ''
            });
        });

        this.setData({
            viewState: 'ready',
            asOf: B.asOf || '',
            bond10y: F.num(B.bond10y, 2),
            list: list,
            execList: execList,
            funds: funds,
            peNote: B.peSourceNote || ''
        });
    },

    goDividend() { wx.navigateTo({ url: '/pages/dividend/dividend' }); },
    goPlan() { wx.navigateTo({ url: '/pages/plan/plan' }); }
});
