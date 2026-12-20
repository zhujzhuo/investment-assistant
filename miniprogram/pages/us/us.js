// 美股页：21 只美股行情 + 组合配比
const app = getApp();
const fmt = require('../../utils/format');

Page({
    data: {
        viewState: 'loading',
        errMsg: '',
        banner: '',
        q: '',
        list: [],
        shown: [],
        asOfUS: '',
        total: 0
    },

    onLoad() {
        this.loadData(true);
    },

    onShow() {
        const g = app.globalData;
        if (g.data && g.data.latest && (Date.now() - g.dataAt) < 60000 && this.data.viewState === 'ready') return;
        this.loadData(false);
    },

    loadData(force) {
        return app.ensureData(force).then((r) => {
            if (!r.latest) {
                this.setData({ viewState: 'error', errMsg: r.error || '云端数据加载失败' });
                return;
            }
            this.raw = r.latest.us || [];
            const list = this.raw.map((s) => ({
                code: s.c,
                name: s.n,
                px: fmt.num(s.px, 2),
                chg: fmt.signedPct(s.chg),
                cls: fmt.cls(s.chg),
                pe: fmt.num(s.pe, 1),
                ytd: fmt.signedPct(s.ytd, 1),
                ytdCls: fmt.cls(s.ytd),
                pos52: s.pos52 == null ? '—' : fmt.num(s.pos52, 0) + '%',
                mc: fmt.num(s.mc, 0)
            }));
            this.setData({
                viewState: 'ready',
                banner: r.error || '',
                asOfUS: r.latest.asOfA || '',
                list: list,
                total: list.length
            });
            this.applyFilter();
        }).catch((e) => {
            this.setData({ viewState: 'error', errMsg: '加载异常：' + (e && e.message ? e.message : '未知错误') });
        });
    },

    applyFilter() {
        const q = (this.data.q || '').trim();
        let arr = this.data.list;
        if (q) arr = arr.filter((x) => x.name.indexOf(q) >= 0 || x.code.toUpperCase().indexOf(q.toUpperCase()) >= 0);
        this.setData({ shown: arr });
    },

    onSearch(e) {
        this.setData({ q: e.detail.value });
        this.applyFilter();
    }
});
