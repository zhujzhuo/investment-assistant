// 历史回看页：云端按日 / 按周查看历史数据（用户核心需求：选某一天或某个周的数据查看）
// 数据源：云数据库 daily_snapshots（日快照）+ weekly_snapshot_summary（周聚合视图）
// 加载策略：复用 store 缓存（秒开），下拉刷新强制拉云端
const fmt = require('../../utils/format');
const store = require('../../utils/store');

Page({
  data: {
    viewState: 'loading',
    errMsg: '',
    banner: '',
    mode: 'day',            // day | week
    dates: [],
    dateIndex: 0,
    selDate: '',
    snap: null,
    ahRows: [],
    usRows: [],
    lists: [],
    indices: [],
    weeks: [],
    weekRows: [],
    weeksLoading: false
  },

  onLoad() { this.loadData(false); },
  onShow() { if (this.data.viewState === 'ready') return; this.loadData(false); },
  onPullDownRefresh() { this.loadData(true).then(() => wx.stopPullDownRefresh()); },

  loadData(force) {
    if (!force && this.data.snaps) {
      // 已有内存数据，直接复用
      this.applySnaps(this.data.snaps, this.data.weeks);
      return Promise.resolve();
    }
    store.loadLatest().then((r) => {
      if (!r.snaps || !r.snaps.length) {
        this.setData({ viewState: 'error', errMsg: r.error || '云端暂无历史数据' });
        return;
      }
      this.setData({
        viewState: 'ready',
        banner: r.fromCache ? (r.error || '云端暂不可用，显示本地缓存') : '',
        snaps: r.snaps,
        weeks: r.weeks || [],
        dates: r.snaps.map((x) => x.snap_date)
      });
      this.applySnaps(r.snaps, r.weeks);
    });
    return Promise.resolve();
  },

  applySnaps(snaps, weeks) {
    if (!snaps || !snaps.length) return;
    const dates = snaps.map((x) => x.snap_date);
    const selDate = this.data.selDate && dates.indexOf(this.data.selDate) >= 0 ? this.data.selDate : dates[0];
    const snap = store.pickDate(snaps, selDate);
    this.setData({ dates: dates, selDate: selDate, dateIndex: dates.indexOf(selDate) });
    this.renderSnap(snap);
    this.renderWeeks(weeks);
  },

  renderSnap(s) {
    if (!s) {
      this.setData({ snap: null, ahRows: [], usRows: [], lists: [], indices: [] });
      return;
    }
    const ah = (s.ah || []).map((x) => ({
      c: x.c, n: x.n, px: fmt.num(x.px, 2), chg: fmt.signedPct(x.chg), cls: fmt.cls(x.chg),
      pe: fmt.num(x.pe, 1), peF: fmt.num(x.peF, 1), pb: fmt.num(x.pb, 2), div: fmt.pct(x.div, 2),
      ytd: fmt.signedPct(x.ytd), ytdCls: fmt.cls(x.ytd),
      vp: (s.valPct && s.valPct[x.c]) ? s.valPct[x.c].pe + '%' : '—'
    }));
    const us = (s.us || []).map((x) => ({
      c: x.c, n: x.n, px: fmt.num(x.px, 2), chg: fmt.signedPct(x.chg), cls: fmt.cls(x.chg),
      pe: fmt.num(x.pe, 1), ytd: x.ytd == null ? '—' : fmt.signedPct(x.ytd, 1), ytdCls: fmt.cls(x.ytd),
      pos52: x.pos52 == null ? '—' : fmt.num(x.pos52, 0) + '%', mc: fmt.num(x.mc, 0)
    }));
    this.setData({
      snap: {
        asOfA: s.asOfA || '—', asOfHK: s.asOfHK || '—',
        rfUS: s.rfUS ? fmt.num(s.rfUS.v, 2) + '%' : '',
        rfUSAsOf: (s.rfUS && s.rfUS.asOf) || '',
        turnoverYi: s.turnoverYi != null ? fmt.num(s.turnoverYi, 0) : ''
      },
      indices: (s.indices || []).map((ix) => ({
        name: ix.name, close: fmt.num(ix.close, 2), chg: fmt.signedPct(ix.chg), cls: fmt.cls(ix.chg)
      })),
      ahRows: ah,
      usRows: us,
      lists: (s.lists || []).map((L) => ({
        title: L.title || '', name: L.name || '', note: L.note || '',
        items: (L.items || []).map((it) => ({
          name: it.n || it.name || '', code: it.c || it.code || '',
          px: fmt.num(it.px, 2), chg: fmt.signedPct(it.chg), cls: fmt.cls(it.chg),
          note: it.note || ''
        }))
      }))
    });
  },

  renderWeeks(weeks) {
    const rows = (weeks || []).map((w) => {
      const sh = w.sh_index || {};
      let avgTurn = 0, n = 0;
      (w.daily || []).forEach((d) => { if (d.turnover != null) { avgTurn += Number(d.turnover); n++; } });
      return {
        week_start: w.week_start, week_end: w.week_end || '',
        range: this.weekLabel(w.week_start),
        trading_days: w.trading_days || 0,
        close: fmt.num(sh.close, 2), chg: fmt.signedPct(sh.chg), cls: fmt.cls(sh.chg),
        avgTurn: n ? fmt.num(avgTurn / n, 0) : '—',
        as_of_a: w.as_of_a || ''
      };
    });
    this.setData({ weeks: weeks || [], weekRows: rows });
  },

  weekLabel(ws) {
    if (!ws) return '—';
    const parts = String(ws).slice(0, 10).split('-');
    const y = parts[0], m = parts[1], d = parts[2];
    if (!y || !m || !d) return ws;
    const dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
    const e = new Date(dt.getTime() + 6 * 86400000);
    const p2 = (n) => ('0' + n).slice(-2);
    return y + '/' + m + '/' + d + ' ~ ' + e.getUTCFullYear() + '/' + p2(e.getUTCMonth() + 1) + '/' + p2(e.getUTCDate());
  },

  switchMode(e) {
    const mode = e.currentTarget.dataset.mode;
    this.setData({ mode: mode });
  },

  onDateChange(e) {
    const idx = Number(e.detail.value);
    const date = this.data.dates[idx];
    if (!date) return;
    const snap = store.pickDate(this.data.snaps, date);
    this.setData({ dateIndex: idx, selDate: date });
    this.renderSnap(snap);
  },

  // 周视图：点某周 → 跳回日视图并定位到该周最后一个交易日
  pickWeek(e) {
    const ws = e.currentTarget.dataset.ws;
    const days = this.data.dates.filter((d) => d >= ws && d <= this.addDays(ws, 6));
    if (!days.length) {
      wx.showToast({ title: '该周无归档', icon: 'none' });
      return;
    }
    const last = days[days.length - 1];
    const snap = store.pickDate(this.data.snaps, last);
    this.setData({ mode: 'day', selDate: last, dateIndex: this.data.dates.indexOf(last) });
    this.renderSnap(snap);
  },

  addDays(iso, n) {
    const parts = String(iso).slice(0, 10).split('-');
    const dt = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
    dt.setUTCDate(dt.getUTCDate() + n);
    const p2 = (x) => ('0' + x).slice(-2);
    return dt.getUTCFullYear() + '-' + p2(dt.getUTCMonth() + 1) + '-' + p2(dt.getUTCDate());
  }
});
