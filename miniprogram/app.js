// 个人投资智能助理 · 小程序版
// 数据层：WorkBuddy 云数据库（daily_snapshots 表，刷新链每日自动写入）
// 与网页版共用同一套数据源，小程序只读不写。
const store = require('./utils/store');

App({
    globalData: {
        appName: '个人投资智能助理',
        // 最近一次加载的数据（各页共享，避免重复请求）
        data: null,
        dataAt: 0
    },

    // 全局加载：各页 onShow 调用，返回 Promise
    // 强制刷新时 bypass 缓存判断由 store 层处理
    ensureData(force) {
        const now = Date.now();
        // 60 秒内复用，避免页面切换反复请求
        if (!force && this.globalData.data && (now - this.globalData.dataAt) < 60000) {
            return Promise.resolve(this.globalData.data);
        }
        return store.loadLatest().then((r) => {
            this.globalData.data = r;
            this.globalData.dataAt = now;
            return r;
        });
    },

    // 跨页共享的提示
    toast(msg) {
        wx.showToast({ title: msg, icon: 'none', duration: 2200 });
    }
});
