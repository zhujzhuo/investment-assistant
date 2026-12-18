// 宽基指数页自检：数据快照口径 + 页面渲染 + 定投金额 + 微信提醒跨档去重
// 用法: node index-check.js
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const DIR = __dirname;
const NODE = process.execPath;

let pass = 0, fail = 0;
function assert(name, ok, detail) {
  if (ok) { pass++; console.log("  ✓ " + name); }
  else { fail++; console.log("  ✗ " + name + (detail ? " → " + detail : "")); }
}

console.log("== 1. 数据快照 data/index.js ==");
const SRC_IDX = fs.readFileSync(path.join(DIR, "data", "index.js"), "utf8");
assert("data/index.js 存在且声明 window.BROAD", /window\.BROAD\s*=/.test(SRC_IDX));
assert("生成脚本 fetch-index.js 存在", fs.existsSync(path.join(DIR, "fetch-index.js")));
assert("数据源为中证指数官网 index-perf", /csindex\.com\.cn\/csindex-home\/perf\/index-perf/.test(fs.readFileSync(path.join(DIR, "fetch-index.js"), "utf8")));

// DOM/global 桩（与 base-check.js 同套路；loadLive 会被 head.appendChild 桩立刻 onerror 回退到快照）
const store = {}; let LS = {};
global.localStorage = { getItem: (k) => LS[k] ?? null, setItem: (k, v) => { LS[k] = String(v); } };
function mkEl(id) {
  return { id, style: {}, innerHTML: "", textContent: "", className: "", value: "", files: [],
    appendChild() {}, setAttribute() {}, addEventListener() {}, click() {} };
}
global.document = {
  getElementById(id) { if (!store[id]) store[id] = mkEl(id); return store[id]; },
  querySelectorAll() { return []; },
  getElementsByTagName() { const h = mkEl("head"); h.appendChild = function (el) { setTimeout(() => el.onerror && el.onerror(), 0); }; return [h]; },
  createElement() { return mkEl("x"); }, addEventListener() {}
};
global.window = global; global.window.localStorage = global.localStorage; global.navigator = {};
global.Blob = class {}; const RU = require("url").URL; RU.createObjectURL = () => "blob:"; global.URL = RU;
global.FileReader = class {}; global.location = { protocol: "https:" };
["data.js", "data/lt.js", "data/valuation.js", "data/us.js", "data/asset.js", "data/divbt.js",
 "data/divbt-sell.js", "data/etf.js", "data/baseline.js", "data/reports.js", "data/earnings.js",
 "data/comps.js", "data/snap-all.js", "data/index.js", "app.js"]
  .forEach(f => eval(fs.readFileSync(path.join(DIR, f), "utf8")));

const B = window.BROAD;
assert("BROAD 含 7 个宽基指数", B && B.list && B.list.length === 7, B && B.list && B.list.length);
const cyb = (B.list || []).filter(o => o.code === "399673")[0];
assert("创业板50 已加入宽基页（代码/名称/ETF/分位齐全）", !!cyb && cyb.name === "创业板50" &&
  cyb.qt === "sz399673" && /^sz\d{6}$/.test(cyb.etf) && cyb.pe > 0 && cyb.pePct10y != null && cyb.tierIdx != null);
assert("创业板50 标注第二数据源口径", !!cyb && /腾讯自选股/.test(cyb.peSource || "") && !!B.peSourceNote);
assert("生成脚本含国证/腾讯第二数据源分支", /src: "cni"/.test(fs.readFileSync(path.join(DIR, "fetch-index.js"), "utf8")) &&
  /hq\.cnindex\.com\.cn\/market\/market\/getIndexDailyData/.test(fs.readFileSync(path.join(DIR, "fetch-index.js"), "utf8")) &&
  /index-pe-src\.json/.test(fs.readFileSync(path.join(DIR, "fetch-index.js"), "utf8")));
const PE_SRC = JSON.parse(fs.readFileSync(path.join(DIR, "index-pe-src.json"), "utf8"));
assert("PE 历史静态知识源存在且有足够样本（分层采样）", PE_SRC.series.length > 700 &&
  /每 3 个交易日/.test(PE_SRC.method || "") && PE_SRC.code === "399673");
assert("档位表 5 档且升序", B.ladder.length === 5 && B.ladder.every((t, i) => i === 0 || t.max > B.ladder[i - 1].max));
assert("档位倍数随分位单调下降", B.ladder.every((t, i) => i === 0 || t.mult <= B.ladder[i - 1].mult));
assert("锚日期与国债收益率有效", /^\d{4}-\d{2}-\d{2}$/.test(B.asOf) && B.bond10y > 0);
const core = ["000300", "000905", "000906", "000852"];
assert("覆盖用户点名的四个宽基", core.every(c => B.list.some(o => o.code === c)));
assert("每个指数有 PE / 10y分位 / ERP / 月末序列", B.list.every(o =>
  o.pe > 0 && o.pePct10y >= 0 && o.pePct10y <= 100 && o.erp != null && o.peHist.length > 12));
assert("分位 ≤ 当前 PE 在历史区间内", B.list.every(o => o.pe >= o.peStats.min && o.pe <= o.peStats.max));
assert("每个指数都有可投场内 ETF", B.list.every(o => /^(sh|sz)\d{6}$/.test(o.etf) && o.etfName));
assert("分位口径与生成端一致（≤ 占比）", /function pctOf\(series, v\)/.test(fs.readFileSync(path.join(DIR, "fetch-index.js"), "utf8")));
assert("每个指数带 4 档门槛与收盘锚点位", B.list.every(o =>
  o.closeRef > 0 && Array.isArray(o.gates) && o.gates.length === 4 &&
  o.gates.every((g, i) => g.max === B.ladder[i].max && g.pe > 0 && g.close > 0)));
assert("门槛 PE 随分位边界单调递增", B.list.every(o => o.gates.every((g, i) => i === 0 || g.pe >= o.gates[i - 1].pe)));
assert("门槛点位 = 收盘锚 × 门槛PE/PE（盈利不变）", B.list.every(o =>
  o.gates.every(g => Math.abs(g.close - o.closeRef * g.pe / o.pe) < 1.5)));
assert("生成脚本按分位反查门槛（quantile，非拍脑袋阈值）", /const gates = LADDER\.filter/.test(fs.readFileSync(path.join(DIR, "fetch-index.js"), "utf8")) &&
  /quantile\(sorted, t\.max \/ 100\)/.test(fs.readFileSync(path.join(DIR, "fetch-index.js"), "utf8")));
assert("带上期基线（供清单显示较上期变化）", !!B.prev && /^\d{4}-\d{2}-\d{2}$/.test(B.prev.asOf) &&
  B.prev.asOf < B.asOf && B.prev.list.length >= 6 &&
  B.prev.list.every(p => p.pe > 0 && p.pePct10y != null && p.tierIdx != null));
assert("生成脚本写盘前读取旧快照生成 prev", /function readPrev\(asOf\)/.test(fs.readFileSync(path.join(DIR, "fetch-index.js"), "utf8")) &&
  /prev: readPrev\(asOf\)/.test(fs.readFileSync(path.join(DIR, "fetch-index.js"), "utf8")));

// 定投标的推荐（BROAD.funds，由 fetch-index-funds.js 季度复核生成）
const F = B.funds;
const fAll = [];
for (const gk of Object.keys((F && F.groups) || {})) { const g = F.groups[gk]; fAll.push.apply(fAll, g.etf); fAll.push.apply(fAll, g.otc); }
assert("BROAD.funds 存在且覆盖 7 个宽基", !!F && Object.keys(F.groups || {}).length === 7 && !!F.groups["399673"]);
assert("每指数 2 只场内 ETF + 2 只场外联接", Object.values(F.groups).every(g => g.etf.length === 2 && g.otc.length === 2));
assert("28 只基金字段齐全（代码/名称/费率/规模/跟踪误差/渠道）", fAll.length === 28 &&
  fAll.every(f => f.code && f.name && f.fee > 0 && f.scale > 0 && f.te != null && f.dev != null && f.channel && f.tag));
assert("费率与跟踪误差量级合理", fAll.every(f => f.fee > 0 && f.fee <= 1 && f.te >= 0 && f.te < 5 && f.scale > 0));
assert("快照带数据日期与实测口径说明", !!F.asOf && !!F.feeAsOf && /标准差/.test(F.method || ""));
assert("场外均为 A 类（避免 C 类销售服务费）", Object.values(F.groups).every(g => g.otc.every(f => /A$|LOF/.test(f.name))));
assert("场内平均跟踪误差低于场外（结构性对比）",
  Object.values(F.groups).filter(g => (g.etf[0].te + g.etf[1].te) < (g.otc[0].te + g.otc[1].te)).length >= 5);

console.log("== 2. 接入点登记 ==");
const IDX_HTML = fs.readFileSync(path.join(DIR, "index.html"), "utf8");
const APP = fs.readFileSync(path.join(DIR, "app.js"), "utf8");
assert("index.html 有 nav-broad 按钮（含 ic/lb）", /id="nav-broad"[\s\S]{0,120}class="ic"[\s\S]{0,120}class="lb"/.test(IDX_HTML));
assert("index.html 有 tab-broad / broad-body", /id="tab-broad"/.test(IDX_HTML) && /id="broad-body"/.test(IDX_HTML));
assert("index.html 引入 data/index.js", /<script src="data\/index\.js"><\/script>/.test(IDX_HTML));
assert("app.js tabs 数组含 broad", /var tabs = \[[^\]]*"broad"[^\]]*\]/.test(APP));
assert("showTab / rerender 都有 broad 分支", /t === "broad"\) safe\(renderBroad\)/.test(APP) && /curTab === "broad"\) renderBroad\(\)/.test(APP));
const SW_SRC = fs.readFileSync(path.join(DIR, "sw.js"), "utf8");
const SW_VER = Number((SW_SRC.match(/ia-cache-v(\d+)/) || [])[1] || 0);
assert("SW 版本 >=45（外壳改动须 bump）且预缓存 data/index.js", SW_VER >= 45 && /data\/index\.js/.test(SW_SRC));
assert("导航顺序：宽基指数紧跟 A股港股（在红利对比之前）",
  /id="nav-ah"[\s\S]{0,300}id="nav-broad"[\s\S]{0,300}id="nav-divcmp"/.test(IDX_HTML));
assert("app.js tabs 顺序与导航一致：plan / ah / broad 连续", /var tabs = \["plan", "ah", "broad"/.test(APP));
assert("data-hash.js 登记 index.js", /data\/index\.js/.test(fs.readFileSync(path.join(DIR, "data-hash.js"), "utf8")));
assert("refresh.yml 纳入 fetch-index.js", /node fetch-index\.js/.test(fs.readFileSync(path.join(DIR, ".github", "workflows", "refresh.yml"), "utf8")));
assert("cloud-alert.js 拉取 data/index.js", /fetchTo\("data\/index\.js"/.test(fs.readFileSync(path.join(DIR, "cloud-alert.js"), "utf8")));
assert("loadLive 纳入宽基实时行情", /BR\.list\[bq\]\.qt\) codes\.push/.test(APP));

assert("index-funds-src.json 快照存在", fs.existsSync(path.join(DIR, "index-funds-src.json")));
assert("fetch-index-funds.js 可复现脚本存在", fs.existsSync(path.join(DIR, "fetch-index-funds.js")));
assert("fetch-index.js 内联 funds 到 BROAD", /funds: FUNDS/.test(fs.readFileSync(path.join(DIR, "fetch-index.js"), "utf8")) &&
  /index-funds-src\.json/.test(fs.readFileSync(path.join(DIR, "fetch-index.js"), "utf8")));

console.log("== 3. 页面渲染 ==");
window.showTab("broad");
const html = store["broad-body"].innerHTML;
assert("broad-body 有内容（未静默报错）", html.length > 1000, "len=" + html.length);
assert("结论卡直接回答四大宽基是否低估", html.indexOf("当前结论") >= 0 && html.indexOf("沪深300") >= 0 && html.indexOf("中证1000") >= 0);
assert("结论卡提示 5y/10y 与 ERP 背离", html.indexOf("背离") >= 0 && html.indexOf("ERP") >= 0);
assert("估值总览含 10年分位 / ERP / 52周位置", html.indexOf("10年分位") >= 0 && html.indexOf("52周位置") >= 0);
assert("10 年 PE 走势含 SVG", html.indexOf("<svg") >= 0 && html.indexOf("10 年 PE 走势") >= 0);
assert("定投档位表含 5 档", html.indexOf("低估定投档位") >= 0 && B.ladder.every(t => html.indexOf(t.label) >= 0));
assert("本期执行清单含基准金额与今日建议合计", html.indexOf("每期基准金额") >= 0 && html.indexOf("今日建议合计") >= 0);
assert("清单按当日现价实时重算（标题/今日档位/优先顺序）", html.indexOf("按当日现价实时重算") >= 0 &&
  html.indexOf("今日档位（按现价）") >= 0 && html.indexOf("今日优先顺序") >= 0);
assert("清单含较上期变化与本期变动说明", html.indexOf("较上期") >= 0 &&
  html.indexOf("本期变动说明") >= 0 && html.indexOf(B.prev.asOf) >= 0 && /上期（[\d-]+）合计 ¥/.test(html));
assert("推荐板块注明基金数据为季度快照（不与估值锚混用）", html.indexOf("季度披露值，不随每日行情变动") >= 0);
assert("清单同时给出收盘锚合计作对照", html.indexOf("收盘锚合计") >= 0 && html.indexOf("与微信提醒同口径") >= 0);
assert("清单说明隐含 PE 与盈利不变口径", html.indexOf("隐含 PE") >= 0 && html.indexOf("现价 / 收盘锚点位") >= 0);
assert("组合接入说明不动存量仓位", html.indexOf("不动") >= 0 && html.indexOf("新增资金") >= 0);
assert("成分重叠提示（中证800=300+500）", html.indexOf("中证800 = 沪深300 + 中证500") >= 0);
assert("提醒策略含云端 10:15 与同档不重推", html.indexOf("10:15") >= 0 && html.indexOf("同档不重推") >= 0);
assert("页脚免责声明", html.indexOf("非投资建议") >= 0 || html.indexOf("免责") >= 0 || html.indexOf(window.DISCLAIMER.slice(0, 8)) >= 0);

assert("页面含「定投标的推荐」板块", html.indexOf("定投标的推荐") >= 0);
assert("28 只基金代码全部渲染到页面", fAll.every(f => html.indexOf(">" + f.code + "<") >= 0),
  "缺: " + fAll.filter(f => html.indexOf(">" + f.code + "<") < 0).map(f => f.code).join(","));
assert("推荐表含年费率/规模/跟踪误差列", html.indexOf("年费率") >= 0 && html.indexOf("规模(亿)") >= 0 && html.indexOf("跟踪误差") >= 0);
assert("含「怎么选」结论与跟踪误差口径", html.indexOf("怎么选") >= 0 && html.indexOf("年化标准差") >= 0);
assert("标注数据日期与季度复核脚本", html.indexOf(F.asOf) >= 0 && html.indexOf("fetch-index-funds.js") >= 0);
assert("每组有该指数的特别提示（note）", Object.values(F.groups).every(g => html.indexOf(g.note.slice(0, 12)) >= 0));

assert("结论卡给出「距低估」概要（最近的门槛）", html.indexOf("距低估") >= 0 && html.indexOf("离「显著低估」最近的是") >= 0);
assert("估值总览新增「距显著低估」列", html.indexOf("距显著低估") >= 0 && /还差 [\d.]+%/.test(html));
assert("页面渲染创业板50 并标注 PE 口径差异", html.indexOf("创业板50") >= 0 &&
  html.indexOf("口径差异") >= 0 && html.indexOf("PE 绝对值与 ERP 不要跨口径横向排序") >= 0 &&
  html.indexOf("国证指数官网日行情") >= 0);
assert("结论卡列出另 3 只成长/超大盘宽基", html.indexOf("另 3 只（成长/超大盘）") >= 0);
assert("默认组合说明提示成长宽基波动与敞口叠加", html.indexOf("涨跌停 ±20%") >= 0 && html.indexOf("科技成长敞口叠加") >= 0);
assert("新增「距低估还要跌多少」卡片（两档门槛）", html.indexOf("距低估还要跌多少") >= 0 &&
  html.indexOf("进入「偏低估」") >= 0 && html.indexOf("进入「显著低估」") >= 0);
assert("门槛卡渲染出门槛 PE / 目标点位 / 跌幅", /PE 降到 [\d.]+/.test(html) && /约 [\d,]+ 点/.test(html) && /还需跌 [\d.]+%/.test(html));
assert("明确「盈利不变 / 收盘后才跨档」口径", html.indexOf("盈利不变") >= 0 && html.indexOf("收盘后才跨档") >= 0);
if (B.list.some(o => o.pePct10y <= 20)) {
  assert("已在显著低估的指数在偏低估列标注「已进更低档」", html.indexOf("已进更低档") >= 0);
}

console.log("== 4. 定投金额口径（数据驱动，不写死行情）==");
let E = window._broadExpose();
assert("默认组合 core（800 + 1000）", E.uni === "core" && E.rows.length === 2);
const expTotal = E.rows.reduce((s, r) => {
  const o = B.list.filter(x => x.code === r.code)[0];
  const t = B.ladder[o.tierIdx];
  return s + Math.round(E.base / E.rows.length * t.mult);
}, 0);
assert("本期合计 = 基准/只数 × 各档倍数", E.total === expTotal, E.total + " vs " + expTotal);
assert("每行金额与档位倍数一致", E.rows.every(r => {
  const o = B.list.filter(x => x.code === r.code)[0];
  return r.amount === Math.round(E.base / E.rows.length * B.ladder[o.tierIdx].mult);
}));
window._dcaSetBase(10000);
E = window._broadExpose();
assert("改基准金额后合计等比放大", E.base === 10000 && E.total === Math.round(expTotal * 2));
window._dcaSetUni("all");
E = window._broadExpose();
assert("切到全部 7 只等权", E.uni === "all" && E.rows.length === 7);
window._dcaSetBase(5000); window._dcaSetUni("core");

console.log("== 4b. 距低估门槛（数据驱动）==");
const G = window._broadGapExpose();
assert("暴露 7 个指数的两档门槛距离", G.length === 7 && G.every(r => r.gate20 != null && r.gate40 != null && r.target20 > 0));
assert("显著低估(20%)门槛 PE ≤ 偏低估(40%)门槛 PE", G.every(r => r.gate20 <= r.gate40));
assert("更严格的档位需要跌更多", G.every(r => r.drop20 >= r.drop40 - 0.2));
assert("跌幅 = 1 − 门槛点位/现价（口径一致）", G.every(r => {
  const o = B.list.filter(x => x.code === r.code)[0];
  return Math.abs((1 - r.target20 / o.close) * 100 - r.drop20) < 0.15;
}));
assert("p10 ≤20% 的指数已在显著低估档", G.filter(r => r.pct10y <= 20).every(r => r.drop20 <= 0.6));
assert("p10 ≥45% 的指数尚未进偏低估档", G.filter(r => r.pct10y >= 45).every(r => r.drop40 > 0));
const b0 = B.list[0], closeBak = b0.close, gapBak = G[0].drop20;
b0.close = Math.round(closeBak * 0.95 * 100) / 100;   // 模拟盘中下跌 5%
const G2 = window._broadGapExpose();
assert("现价下跌后距低估跌幅同步缩小、档位不变", G2[0].drop20 < gapBak && G2[0].tier === G[0].tier);
b0.close = closeBak;

console.log("== 4c. 执行清单按当日现价重算 ==");
const X = window._broadExpose();
assert("暴露上期日期与今日建议合计", !!X.prevAsOf && X.prevAsOf < X.asOf && X.liveTotal >= 0);
assert("未刷新行情时今日档位＝收盘锚档位、金额一致",
  X.rows.every(r => r.liveTier === r.tier && r.liveAmount === r.amount));
assert("每行带较上期分位 / 档位 / 金额", X.rows.every(r => r.prev && r.prev.pct10y != null && r.prev.amount >= 0));
assert("本轮数据较上期确有变化（分位或跨档）", X.rows.some(r => r.prev.dPct !== 0 || r.prev.crossTier));
assert("优先顺序按今日金额降序且覆盖所有行", X.priority.length === X.rows.length);
const bx = B.list.filter(o => o.code === X.rows[0].code)[0], closeBak2 = bx.close;
bx.close = Math.round(closeBak2 * 0.8 * 100) / 100;   // 模拟盘中大跌 20%
const X2 = window._broadExpose();
assert("盘中大跌后今日金额不减、收盘锚金额不变", X2.liveTotal >= X.liveTotal && X2.total === X.total &&
  X2.rows.some(r => r.liveAmount > r.amount));
bx.close = closeBak2;

console.log("== 5. 微信提醒：跨档才推、同档不推、首次建基线 ==");
const STATE_F = path.join(DIR, "data", "alert-state.json");
const backup = fs.readFileSync(STATE_F, "utf8");
function runAlert() {
  return execFileSync(NODE, [path.join(DIR, "alert-check.js"), "--dry"], { encoding: "utf8", timeout: 60000, cwd: DIR });
}
try {
  // 5a 首次（无 state.broad）→ 只建基线
  fs.writeFileSync(STATE_F, JSON.stringify({ sent: {} }));
  const o1 = runAlert();
  assert("首次运行建立档位基线且不推送", /宽基档位基线已建立/.test(o1) && !/【定投提醒】/.test(o1));
  // 5b 构造「上次更贵」→ 跨档变便宜，应触发
  const prev = {};
  B.list.forEach(o => { prev[o.code] = (o.tierIdx == null) ? null : Math.min(B.ladder.length - 1, o.tierIdx + 1); });
  fs.writeFileSync(STATE_F, JSON.stringify({ sent: {}, broad: prev }));
  const o2 = runAlert();
  assert("分位跨档触发【定投提醒】", /【定投提醒】/.test(o2) && /宽基档位变化/.test(o2));
  assert("消息给出 PE 分位与档位倍数", /PE分位 [\d.]+% → .+ [\d.]+×/.test(o2));
  assert("跨档消息标题定级为执行", /到价提醒【执行】|宽基定投【执行】/.test(o2));
  // 5c 同档 → 不推
  const cur = {}; B.list.forEach(o => { cur[o.code] = o.tierIdx; });
  fs.writeFileSync(STATE_F, JSON.stringify({ sent: {}, broad: cur }));
  const o3 = runAlert();
  assert("同档不重推（不骚扰）", !/【定投提醒】/.test(o3));
} finally {
  fs.writeFileSync(STATE_F, backup);   // 还原去重状态，避免污染其它测试与真实推送
}

console.log("\n结果：" + (pass + fail) + " 项 · " + pass + " 通过 / " + fail + " 失败");
process.exit(fail ? 1 : 0);
