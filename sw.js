// 投资助理 Service Worker
// 策略（v54，2026-12-20）：**全部同源资源「网络优先 + 离线回退缓存」**。
// v54：历史页接入 WorkBuddy 云数据库（daily_snapshots 表 + weekly_snapshot_summary 周聚合视图），
//      新增「☁️ 云端历史数据 · 按日/按周查看」板块，数据由刷新链每日自动写入、跨设备同步；
//      index.html 引入 public-config.js 与云服务 SDK，app.js 历史页重构，外壳变更须 bump。
// v53：宽基指数页加入「创业板50」（399673，第 7 只）：国证官网日行情 + 腾讯自选股加权 PE-TTM 第二数据源，
//      结论卡/估值总览/距低估/定投标的推荐/执行清单均覆盖，并标注与其余 6 只中证官网 peg 的口径差异；app.js / data/index.js 变更，外壳须 bump。
// v52：中证红利新增「三重共振加仓提醒」（跌破年线 + 周 BOLL 中轨以下 + 周 K 向上，三者同时满足 → 微信一条【实际加仓】）；app.js 加状态行，alert-check.js 加组合判定，外壳变更须 bump。
// v51：供需页置顶「一分钟结论 · 推荐排序」；data/supply.js 改由 fetch-supply.js 每日重算（supply-src.json 定性知识源季度复核），app.js 与数据文件均变更。
// v50：新增「📊 供需分析」页（需求景气 / 供给定价权 / 竞争强度 / 利润挤压四维 + 供需象限 + 6 个深度专题），app.js / index.html / data/supply.js 均变更。
// v49：宽基「本期执行清单」按当日现价实时重算档位与金额（隐含 PE 对照 10 年分位门槛），新增 prev 上期基线、较上期变化、今日优先顺序；快照同步到 11-27；app.js / data/index.js 均变更。
// v48：宽基指数页新增「📉 距低估还要跌多少」（10 年 PE 分位门槛 → 门槛 PE / 目标点位 / 需跌幅），app.js 与 data/index.js 均变更。
// v47：宽基指数页新增「🎯 定投标的推荐」（24 只场内/场外基金费率·规模·实测跟踪误差），app.js 与 data/index.js 均变更。
// v46：导航顺序调整（「📐 宽基指数」移到「🧺 A股港股」之后），外壳变更须 bump 版本让手机端取新壳。
// 旧版把「应用外壳（html/css/app.js）」设为缓存优先，导致手机端 PWA / 添加到主屏长期停在
// 旧 index.html + 旧 app.js：新功能（如「📋 操作手册」tab）上线后手机端看不见；更糟的是
// 带 ?t= 时间戳打开能拿到新 HTML，但 app.js 仍命中旧缓存，出现「新导航 + 旧代码」不匹配，
// 点新 tab 直接空白。统一网络优先后，在线时每次打开都取最新，离线时用缓存兜底（PWA 仍可用）。
const CACHE = "ia-cache-v54";
const SHELL = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./manifest.json",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png",
  "./icons/icon.svg"
];
// 数据文件仍预缓存一份，仅作离线回退（在线时永远走网络取最新）
const DATA_ASSETS = [
  "./data.js",
  "./data/lt.js",
  "./data/valuation.js",
  "./data/us.js",
  "./data/asset.js",
  "./data/divbt.js",
  "./data/divbt-sell.js",
  "./data/etf.js",
  "./data/baseline.js",
  "./data/reports.js",
  "./data/earnings.js",
  "./data/comps.js",
  "./data/snap-all.js",
  "./data/index.js",
  "./data/supply.js"
];

self.addEventListener("install", function (e) {
  e.waitUntil(
    Promise.all([
      caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }),
      caches.open(CACHE).then(function (c) { return c.addAll(DATA_ASSETS); })
    ]).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

// 导航请求（含带 ?t= 时间戳的首页 URL）统一把缓存 key 规范化为 ./index.html，避免缓存膨胀
function isNavigation(req) {
  if (req.mode === "navigate" || req.destination === "document") return true;
  try {
    var p = new URL(req.url).pathname;
    return p === "/" || /\.html$/.test(p);
  } catch (e) { return false; }
}

self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET") return;
  var url = e.request.url;
  // 行情接口（JSONP）与跨域资源不缓存、直连
  if (url.indexOf("gtimg.cn") >= 0 || url.indexOf(self.location.origin) !== 0) return;

  e.respondWith(
    // no-store 同时绕过浏览器 HTTP 缓存与 CDN 旧副本；在线时永远拿服务器当前版本
    fetch(e.request, { cache: "no-store" }).then(function (resp) {
      if (resp && resp.ok) {
        var copy = resp.clone();
        var key = isNavigation(e.request) ? "./index.html" : e.request;
        caches.open(CACHE).then(function (c) { c.put(key, copy); });
      }
      return resp;
    }).catch(function () {
      // 离线：忽略查询串找缓存，再依次回退首页
      return caches.match(e.request, { ignoreSearch: true }).then(function (r) {
        return r || caches.match("./index.html") || caches.match("./");
      });
    })
  );
});
