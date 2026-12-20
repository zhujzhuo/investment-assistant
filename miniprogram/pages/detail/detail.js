// 个股详情页：单只标的完整数据 + 在该标的近期表现中的位置
const app = getApp();
const fmt = require('../../utils/format');

Page({
    data: {
        code: '',
        name: '',
        dispCode: '',
        viewState: 'loading',
        s: null,
        valPct: null,
        trend: [],               // 近 30 天价格走势（简单折线数据）
        trendMax: 0,
        trendMin: 0,
        trendLabels: []
    },

    onLoad(opts) {
        this.code = opts.code || '';
        this.loadData();
    },

    loadData() {
        app.ensureData(false).then((r) => {
            if (!r.latest) {
                this.setData({ viewState: 'error' });
                return;
            }
            const list = r.latest.ah || [];
            let s = null;
            for (let i = 0; i < list.length; i++) {
                if (list[i].c === this.code) { s = list[i]; break; }
            }
            if (!s) { this.setData({ viewState: 'error' }); return; }

            // 近 30 天价格序列
            const trend = [];
            const labels = [];
            (r.snaps || []).slice(0, 30).reverse().forEach((sn) => {
                const arr = sn.payload.ah || [];
                for (let i = 0; i < arr.length; i++) {
                    if (arr[i].c === this.code) {
                        trend.push(arr[i].px);
                        labels.push(String(sn.snap_date).slice(5));
                        break;
                    }
                }
            });
            const nums = trend.filter((v) => v != null);
            this.setData({
                viewState: 'ready',
                s: {
                    px: fmt.num(s.px, 2),
                    chg: fmt.signedPct(s.chg),
                    cls: fmt.cls(s.chg),
                    pe: fmt.num(s.pe, 1),
                    peF: fmt.num(s.peF, 1),
                    pb: fmt.num(s.pb, 2),
                    div: fmt.pct(s.div, 2),
                    ytd: fmt.signedPct(s.ytd),
                    ytdCls: fmt.cls(s.ytd),
                    hi52: fmt.num(s.hi52, 2),
                    lo52: fmt.num(s.lo52, 2),
                    pos52: s.hi52 > s.lo52 ? Math.round((s.px - s.lo52) / (s.hi52 - s.lo52) * 100) : null
                },
                valPct: (r.latest.valPct || {})[this.code] || null,
                trend: nums,
                trendMax: Math.max.apply(null, nums),
                trendMin: Math.min.apply(null, nums),
                trendLabels: labels,
                name: s.n,
                dispCode: fmt.fmtCode(s.c)
            });
            wx.setNavigationBarTitle({ title: s.n });
        }).catch(() => this.setData({ viewState: 'error' }));
    },

    onShareAppMessage() {
        return { title: this.data.name + ' · 投资数据', path: '/pages/index/index' };
    }
});
