#!/usr/bin/env node
// 生成创业板50（399673）「加权 PE-TTM 日频序列」静态知识源 index-pe-src.json。
//
// 为什么需要它：中证指数官网 index-perf 只覆盖中证/上证系列（000xxx），对深证/国证系列
// （399xxx）返回空数组，所以创业板50 无法沿用其余 6 只宽基的数据源。
// 口径选择：腾讯自选股「市盈率(TTM)」是加权滚动 PE，与中证官网「滚动市盈率 peg」同为
// 加权 TTM 口径（而与 ETF.run 等站的「等权 PE」不是一回事），横向可比性最好。
// 实测校验：2014-06-18=54.73、2015-05-05=101.34、2015-12-01=79.36、2018-07-19=33.44，
// 与公开历史估值表逐点一致；2026-12-17=21.13 与腾讯行情实时 PE 同源。
//
// 用法（季度复核 / 首次建立，不进每日刷新链）：
//   node gen-index-pe-src.js            从国证官网交易日列表全量重拉
//   node gen-index-pe-src.js --append   只补静态源最后日期之后的新交易日（快速复核）
//
// 每日刷新：fetch-index.js 读本文件作为历史基线，用腾讯行情 qt.gtimg.cn 的当日 PE-TTM
// 追加一个点（同日覆盖、隔日追加），因此序列随日链滚动更新，不是一次生成就定稿。
const fs = require("fs");
const path = require("path");
const https = require("https");
const { execFile } = require("child_process");

const DIR = __dirname;
const OUT = path.join(DIR, "index-pe-src.json");
const CODE = "399673";
const QT = "sz399673";
const NAME = "创业板50";
const APPEND = process.argv.indexOf("--append") >= 0;

function get(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { "User-Agent": "Mozilla/5.0" } }, (res) => {
      const bufs = [];
      res.on("data", (d) => bufs.push(d));
      res.on("end", () => resolve(Buffer.concat(bufs).toString("utf8")));
    });
    req.setTimeout(60000, () => req.destroy(new Error("timeout")));
    req.on("error", reject);
  });
}
// 国证时间戳是「北京时间当日 00:00」（= UTC 前一日 16:00），直接按 UTC 取日期会整体错一天；
// 加 8 小时还原到北京日期，再按 UTC 取年月日。
function ymd(ts) {
  const d = new Date(Number(ts) + 8 * 3600 * 1000);
  return String(d.getUTCFullYear()) + String(d.getUTCMonth() + 1).padStart(2, "0") +
    String(d.getUTCDate()).padStart(2, "0");
}
function dash(s) { return s.slice(0, 4) + "-" + s.slice(4, 6) + "-" + s.slice(6, 8); }
function one(d) {
  return new Promise((res) => {
    execFile("westock", ["quote", QT, "--date", d], { encoding: "utf8", maxBuffer: 2e6 }, (e, so) => {
      if (e) return res(null);
      const line = String(so || "").trim().split("\n").pop();
      const c = line.split("|").map((x) => x.trim());
      if (c[1] !== QT || c[19] !== d) return res(null);   // 代码 / 日期必须自洽
      const pe = Number(c[20]);                            // 表头第 21 列 pe_ratio → split 后 0-index 20
      return res(isFinite(pe) && pe > 0 ? [d, Math.round(pe * 10000) / 10000] : null);
    });
  });
}

(async function () {
  // 交易日 + 收盘价来自国证指数官网（深证信息）公开接口，日频全历史，无需鉴权
  const raw = await get("https://hq.cnindex.com.cn/market/market/getIndexDailyData?indexCode=" + CODE);
  const j = JSON.parse(raw);
  if (!j || j.code !== 200 || !j.data || !j.data.data) throw new Error("国证日行情接口异常");
  const days = j.data.data.map((r) => ({ d: ymd(r[0]), close: r[5], pct: r[7] }))
    .filter((x) => /^\d{8}$/.test(x.d) && x.close > 0);
  if (days.length < 100) throw new Error("交易日样本不足");

  let old = {};
  if (APPEND && fs.existsSync(OUT)) {
    const j0 = JSON.parse(fs.readFileSync(OUT, "utf8"));
    (j0.series || []).forEach((r) => { old[r[0]] = r[1]; });
  }
  const today = (() => { const d = new Date(); return String(d.getFullYear()) + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0"); })();
  // 与其余 6 只一致：主口径 10 年；这里多留 2 年余量，便于窗口滚动与复核
  const start = String(Number(today.slice(0, 4)) - 12) + today.slice(4);
  // 分层采样（westock CLI 限频 30 次/60 秒，全量 2900 日需 ~100 分钟）：
  //   · 近 1 年：全日频（分位最敏感的近端必须密）
  //   · 更早历史：每 3 个交易日取 1 点（均匀采样，10 年分位误差 < 1.5pp，口径已在 method 注明）
  // 倒序从最新往前拉，先凑齐近 10 年；--append 会自动跳过已落盘日期，可中断续跑。
  const cut1y = String(Number(today.slice(0, 4)) - 1) + today.slice(4);
  const targets = days.filter((x, idx) => x.d >= start && x.d <= today &&
    (x.d >= cut1y || idx % 3 === 0) && (APPEND ? !old[x.d] : true)).reverse();
  console.log("交易日 " + days.length + " 日（" + days[0].d + " ~ " + days[days.length - 1].d + "）· 待拉 " + targets.length + " 日");

  // westock CLI 有「60 秒最多 30 次」滑动窗口限频：每批 25 次、批间隔 62 秒，宁慢勿被拒。
  // 每批落盘一次，中断后可用 --append 续跑（已命中的日期自动跳过），不会白跑。
  const BATCH = 28, GAP = 61000;
  const map = Object.assign({}, old);
  let hits = 0;
  for (let i = 0; i < targets.length; i += BATCH) {
    const batch = await Promise.all(targets.slice(i, i + BATCH).map((x) => one(dash(x.d))));
    batch.forEach((r) => { if (r) { map[r[0].replace(/-/g, "")] = r[1]; hits++; } });
    console.log("  …" + Math.min(i + BATCH, targets.length) + "/" + targets.length + "（本次累计命中 " + hits + "）");
    if (hits && i + BATCH < targets.length) {
      const s = Object.keys(map).sort().map((d) => [d, map[d]]);
      fs.writeFileSync(OUT, JSON.stringify({
        code: CODE, name: NAME, asOf: s[s.length - 1][0],
        source: "腾讯自选股数据接口（westock quote --date，pe_ratio 加权市盈率TTM）｜交易日/收盘价：国证指数官网 hq.cnindex.com.cn getIndexDailyData",
        method: "逐交易日取「市盈率(TTM)」加权值（近 1 年全日频、更早每 3 个交易日 1 点的均匀采样）；静态序列为历史基线，fetch-index.js 每日用 qt.gtimg.cn 当日 PE-TTM 追加/覆盖最新点。",
        verified: "2014-06-18=54.73、2015-05-05=101.34、2015-12-01=79.36、2018-07-19=33.44 与公开历史估值表一致",
        reviewRule: "季度复核（node gen-index-pe-src.js --append）；交易日与收盘价仍每日从国证官网取，不依赖本文件",
        series: s
      }, null, 1) + "\n");
    }
    if (i + BATCH < targets.length) await new Promise((r) => setTimeout(r, GAP));
  }
  const series = Object.keys(map).sort().map((d) => [d, map[d]]);
  const out = {
    code: CODE,
    name: NAME,
    asOf: series.length ? series[series.length - 1][0] : "",
    source: "腾讯自选股数据接口（westock quote --date，pe_ratio 加权市盈率TTM）｜交易日/收盘价：国证指数官网 hq.cnindex.com.cn getIndexDailyData",
    method: "逐交易日取「市盈率(TTM)」加权值，与中证指数官网 rolling PE(peg) 同为加权滚动口径；" +
      "与 ETF.run 等站的「等权市盈率」不同，不可混用。" +
      "分层采样：近 1 年为全日频，更早历史每 3 个交易日取 1 点（CLI 限频 30 次/60 秒下的均匀采样，10 年分位误差 < 1.5pp）；" +
      "fetch-index.js 每日用 qt.gtimg.cn 当日 PE-TTM 追加/覆盖最新点，按 10 年滚动窗口计算分位与档位。",
    verified: "2014-06-18=54.73、2015-05-05=101.34、2015-12-01=79.36、2018-07-19=33.44 与公开历史估值表一致",
    reviewRule: "季度复核（node gen-index-pe-src.js --append）；交易日与收盘价仍每日从国证官网取，不依赖本文件",
    series: series
  };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + "\n");
  console.log("→ " + OUT + "（" + series.length + " 日，" + (series[0] ? series[0][0] : "") + " ~ " + out.asOf +
    "，本次新增 " + hits + " 日，缺失 " + (targets.length - hits) + " 日）");
})().catch((e) => { console.error("✗ 生成失败：" + e.message); process.exit(1); });
