// A股港股页：28 只标的行情 + 估值分位，点击进个股详情
const app = getApp();
const fmt = require('../../utils/format');

Page({
    data: {
        viewState: 'loading',
        errMsg: '',
        banner: '',
        asOfA: '',
        asOfHK: '',
        q: '',
        list: [],
        shown: [],
        sort: 'default'          // default | chg | pe | div
    },

    onLoad() {
        this.loadData(true);
    },

    onShow() {
        const g = app.globalData;
        if (g.data && g.data.latest && (Date.now() - g.dataAt) < 60000 && this.data.viewState === 'ready') return;
        this.loadData(false);
    },

    onPullDownRefresh() {
        this.loadData(true).then(() => wx.stopPullDownRefresh());
    },

    loadData(force) {
        return app.ensureData(force).then((r) => {
            if (!r.latest) {
                this.setData({ viewState: 'error', errMsg: r.error || '云端数据加载失败' });
                return;
            }
            this.raw = r.latest.ah || [];
            this.valPct = r.latest.valPct || {};
            this.setData({
                viewState: 'ready',
                banner: r.error || '',
                asOfA: r.latest.asOfA || '',
                asOfHK: r.latest.asOfHK || ''
            });
            this.applyFilter();
        }).catch((e) => {
            this.setData({ viewState: 'error', errMsg: '加载异常：' + (e && e.message ? e.message : '未知错误') });
        });
    },

    applyFilter() {
        const F = fmt;
        const q = (this.data.q || '').trim();
        let arr = this.raw.map((s) => {
            const vp = this.valPct[s.c] || {};
            return {
                code: s.c,
                name: s.n,
                dispCode: F.fmtCode(s.c),
                px: F.num(s.px, 2),
                chg: F.signedPct(s.chg),
                cls: F.cls(s.chg),
                pe: F.num(s.pe, 1),
                peF: F.num(s.peF, 1),
                pb: F.num(s.pb, 2),
                div: F.pct(s.div, 2),
                ytd: F.signedPct(s.ytd),
                ytdCls: F.cls(s.ytd),
                pePct: vp.pe == null ? '—' : vp.pe + '%',
                pePctCls: F.pctColor(vp.pe),
                pbPct: vp.pb == null ? '—' : vp.pb + '%',
                _chg: s.chg,
                _pe: s.pe,
                _div: s.div
            };
        });
        if (q) arr = arr.filter((x) => x.name.indexOf(q) >= 0 || x.dispCode.toUpperCase().indexOf(q.toUpperCase()) >= 0);
        const sort = this.data.sort;
        if (sort === 'chg') arr.sort((a, b) => (b._chg || 0) - (a._chg || 0));
        else if (sort === 'pe') arr.sort((a, b) => (a._pe || 9999) - (b._pe || 9999));
        else if (sort === 'div') arr.sort((a, b) => (b._div || 0) - (a._div || 0));
        this.setData({ shown: arr });
    },

    onSearch(e) {
        this.setData({ q: e.detail.value });
        this.applyFilter();
    },

    onSort(e) {
        const s = e.currentTarget.dataset.sort;
        this.setData({ sort: s });
        this.applyFilter();
    },

    goDetail(e) {
        const code = e.currentTarget.dataset.code;
        wx.navigateTo({ url: '/pages/detail/detail?code=' + code });
    },

    goUS() { wx.navigateTo({ url: '/pages/us/us' }); }
});
