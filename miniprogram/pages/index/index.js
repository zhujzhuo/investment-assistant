// 首页：市场概览 + 每日推荐名单 + 建仓正式名单
const app = getApp();
const fmt = require('../../utils/format');

Page({
    data: {
        viewState: 'loading',       // loading | ready | error
        errMsg: '',
        banner: '',                 // 顶部提示（缓存/云端降级）
        asOfA: '',
        asOfHK: '',
        rfUS: null,
        turnoverYi: null,
        indices: [],
        picks: [],                  // 每日推荐四类（稳增长/高增长/热点轮动/十倍空间）
        usPicks: [],
        formal: [],                 // 建仓正式名单
        poolAH: 0,
        poolUS: 0
    },

    onLoad() {
        this.loadData(true);
    },

    onShow() {
        // 从其他页返回时轻刷新（不重复请求）
        const g = app.globalData;
        if (g.data && (Date.now() - g.dataAt) < 60000 && this.data.viewState === 'ready') return;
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
            this.render(r);
        }).catch((e) => {
            this.setData({ viewState: 'error', errMsg: '加载异常：' + (e && e.message ? e.message : '未知错误') });
        });
    },

    render(r) {
        const s = r.latest;
        const F = fmt;
        const picks = s.lists && s.lists.picks ? [
            { key: 'steady', label: '稳增长', items: this.packChips(s.lists.picks.steady) },
            { key: 'growth', label: '高增长', items: this.packChips(s.lists.picks.growth) },
            { key: 'rotate', label: '热点轮动', items: this.packChips(s.lists.picks.rotate) },
            { key: 'tenx', label: '十倍空间', items: this.packChips(s.lists.picks.tenx) }
        ] : [];
        const usPicks = s.lists && s.lists.usPicks ? [
            { key: 'steady', label: '稳增长', items: this.packChips(s.lists.usPicks.steady) },
            { key: 'growth', label: '高增长', items: this.packChips(s.lists.usPicks.growth) },
            { key: 'rotate', label: '热点轮动', items: this.packChips(s.lists.usPicks.rotate) },
            { key: 'tenx', label: '十倍空间', items: this.packChips(s.lists.usPicks.tenx) }
        ] : [];
        this.setData({
            viewState: 'ready',
            banner: r.error || '',
            asOfA: s.asOfA || '',
            asOfHK: s.asOfHK || '',
            rfUS: s.rfUS || null,
            turnoverYi: s.turnoverYi == null ? null : F.num(s.turnoverYi, 0),
            indices: (s.indices || []).map((ix) => ({
                name: ix.name,
                close: F.num(ix.close, 2),
                chg: F.signedPct(ix.chg),
                cls: F.cls(ix.chg)
            })),
            picks: picks,
            usPicks: usPicks,
            formal: (s.lists && s.lists.formal || []).map((x) => ({
                name: x.n,
                dist: x.d == null ? '' : (x.d <= 0 ? '已达买点' : '距买点 +' + F.num(x.d, 0) + '%'),
                distCls: x.d == null ? 'c-flat' : (x.d <= 0 ? 'c-up' : 'c-flat'),
                score: x.sc == null ? '' : '综合 ' + F.num(x.sc, 1)
            })),
            poolAH: s.lists && s.lists.pool ? (s.lists.pool.AH || []).length : 0,
            poolUS: s.lists && s.lists.pool ? (s.lists.pool.US || []).length : 0
        });
    },

    // 名单项 → 展示结构（名称 + 理由，去掉 HTML 标签）
    packChips(arr) {
        return (arr || []).map((x) => ({ name: x.n, reason: fmt.stripTag(x.r || '') }));
    },

    goAH() { wx.switchTab({ url: '/pages/ah/ah' }); },
    goUS() { wx.navigateTo({ url: '/pages/us/us' }); },
    goBroad() { wx.switchTab({ url: '/pages/broad/broad' }); },
    goPlan() { wx.navigateTo({ url: '/pages/plan/plan' }); },
    goDividend() { wx.navigateTo({ url: '/pages/dividend/dividend' }); },
    goSupply() { wx.navigateTo({ url: '/pages/supply/supply' }); },
    goBacktest() { wx.navigateTo({ url: '/pages/backtest/backtest' }); },
    goPlaybook() { wx.navigateTo({ url: '/pages/playbook/playbook' }); },
    goEarnings() { wx.navigateTo({ url: '/pages/earnings/earnings' }); },
    goHistory() { wx.switchTab({ url: '/pages/history/history' }); },

    onShareAppMessage() {
        return { title: '个人投资智能助理 · 每日推荐', path: '/pages/index/index' };
    }
});
