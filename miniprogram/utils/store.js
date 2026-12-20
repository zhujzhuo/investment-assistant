// 数据层：云数据库优先 + 本地缓存兜底
//
// 数据来源：daily_snapshots 表（刷新链每日写入，54+ 天历史）。
// 加载策略：
//   1. 先读本地缓存（wx.getStorageSync），立即渲染 —— 秒开
//   2. 后台拉云端最新，成功则更新缓存并通知页面刷新
//   3. 云端失败（无网络/域名未白名单/服务未开通）→ 保留缓存，页面顶部提示
const { getCloud } = require('./cloud');

const CACHE_KEY = 'ia_snap_cache_v1';
const CACHE_MAX_AGE = 7 * 24 * 3600 * 1000;   // 缓存 7 天内有效

function readCache() {
  try {
    const raw = wx.getStorageSync(CACHE_KEY);
    if (!raw) return null;
    const d = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!d || !d.snaps) return null;
    return d;
  } catch (e) {
    return null;
  }
}

function writeCache(snaps, weeks) {
  try {
    wx.setStorageSync(CACHE_KEY, JSON.stringify({ snaps: snaps, weeks: weeks, ts: Date.now() }));
  } catch (e) { /* 存储满或禁用：忽略，下次仍可云端拉 */ }
}

// 拉云端：最新 400 天日快照 + 60 周周聚合
function fetchRemote() {
  return new Promise(function (resolve, reject) {
    const cloud = getCloud();
    const pDay = cloud.database.from('daily_snapshots').select('snap_date, payload').order('snap_date', { ascending: false }).limit(400);
    const pWeek = cloud.database.from('weekly_snapshot_summary').select('*').order('week_start', { ascending: false }).limit(60);
    Promise.all([pDay, pWeek]).then(function (rs) {
      const err = rs[0].error || rs[1].error;
      if (err) { reject(err); return; }
      resolve({ snaps: rs[0].data || [], weeks: rs[1].data || [] });
    }).catch(reject);
  });
}

// 取最新一天（云端优先，失败用缓存）
function loadLatest() {
  return new Promise(function (resolve) {
    const cached = readCache();
    const done = function (snaps, weeks, fromCache, errMsg) {
      const latest = (snaps && snaps.length) ? snaps[0].payload : null;
      resolve({ latest: latest, snaps: snaps || [], weeks: weeks || [], fromCache: !!fromCache, error: errMsg || '' });
    };
    if (cached && cached.snaps && cached.snaps.length && (Date.now() - cached.ts) < CACHE_MAX_AGE) {
      // 缓存新鲜：先返回，后台静默更新
      done(cached.snaps, cached.weeks, true, '');
      fetchRemote().then(function (r) { writeCache(r.snaps, r.weeks); }).catch(function () { /* 静默 */ });
      return;
    }
    fetchRemote().then(function (r) {
      writeCache(r.snaps, r.weeks);
      done(r.snaps, r.weeks, false, '');
    }).catch(function (e) {
      if (cached && cached.snaps && cached.snaps.length) done(cached.snaps, cached.weeks, true, '云端暂不可用，显示本地缓存');
      else done([], [], false, '云端数据加载失败：' + (e && e.message ? e.message : '网络或域名配置问题'));
    });
  });
}

// 按日期取指定快照
function pickDate(snaps, date) {
  for (let i = 0; i < (snaps || []).length; i++) {
    if (snaps[i].snap_date === date) return snaps[i].payload;
  }
  return null;
}

module.exports = {
  loadLatest: loadLatest,
  pickDate: pickDate,
  readCache: readCache,
  fetchRemote: fetchRemote,
  CACHE_KEY: CACHE_KEY
};
