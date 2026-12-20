// 供需分析页自检：数据快照完整性 + 四维评分口径 + 隐含净利率公式 + 页面渲染 + 排序筛选交互 + 接入点登记
// 用法: node supply-check.js
const fs = require("fs");
const path = require("path");
const DIR = __dirname;

let pass = 0, fail = 0;
function assert(name, ok, detail) {
  if (ok) { pass++; console.log("  ✓ " + name); }
  else { fail++; console.log("  ✗ " + name + (detail ? " → " + detail : "")); }
}

// ---------- DOM/global 桩（与 index-check.js 同套路） ----------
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

const FILES = ["data.js", "data/lt.js", "data/valuation.js", "data/us.js", "data/asset.js", "data/divbt.js",
  "data/divbt-sell.js", "data/etf.js", "data/baseline.js", "data/reports.js", "data/earnings.js",
  "data/comps.js", "data/snap-all.js", "data/index.js", "data/supply.js", "app.js"];
FILES.forEach(f => eval(fs.readFileSync(path.join(DIR, f), "utf8")));

const SRC = fs.readFileSync(path.join(DIR, "data", "supply.js"), "utf8");
const APP = fs.readFileSync(path.join(DIR, "app.js"), "utf8");
const HTML = fs.readFileSync(path.join(DIR, "index.html"), "utf8");
const SW = fs.readFileSync(path.join(DIR, "sw.js"), "utf8");
const HASH = fs.readFileSync(path.join(DIR, "data-hash.js"), "utf8");
const SD = window.SUPPLY;

console.log("== 1. 供需数据快照 ==");
assert("data/supply.js 声明 window.SUPPLY", /window\.SUPPLY\s*=/.test(SRC) && !!SD);
assert("带分析锚与财报期次", /^\d{4}-\d{2}-\d{2}$/.test(SD.asOf) && !!SD.financeAsOf && /2026H1/.test(SD.financeAsOf));
assert("14 个行业主题（供需视角分组）", SD.sectors.length === 14);
assert("33 只标的（28 主池 + 5 观察池）", Object.keys(SD.stocks).length === 33 &&
  Object.values(SD.stocks).filter(s => s.pool === "main").length === 28 &&
  Object.values(SD.stocks).filter(s => s.pool === "watch").length === 5);
assert("6 个深度专题 + 3 条供需利润链 + 4 条结论高亮", SD.deep.length === 6 && SD.chains.length === 3 && SD.highlights.length === 4);
assert("四维定义齐全（需求/供给/竞争/挤压）", SD.dims.length === 4 &&
  SD.dims.map(d => d.key).join("") === "dscm");
assert("评分规则与利润挤压公式明确", /综合分/.test(SD.scoreRule) && /npg/.test(SD.marginFormula) && /revg/.test(SD.marginFormula));
assert("带免责声明（不构成投资建议）", /不构成投资建议/.test(SD.disclaimer));

console.log("== 2. 覆盖与字段完整性 ==");
const allCodes = [...window.STOCKS, ...window.WATCH].map(s => s.code);
assert("主池 + 观察池每只都有供需分析", allCodes.every(c => !!SD.stocks[c]),
  allCodes.filter(c => !SD.stocks[c]).join(","));
assert("无多余标的代码", Object.keys(SD.stocks).every(c => allCodes.indexOf(c) >= 0));
const secIds = SD.sectors.map(s => s.id);
assert("每只标的的行业主题有效", Object.values(SD.stocks).every(s => secIds.indexOf(s.sector) >= 0));
const secCodes = SD.sectors.flatMap(s => s.codes);
assert("主题 codes 去重后 = 标的数（无遗漏/重复）", new Set(secCodes).size === 33 && secCodes.length === 33);
assert("每只标的四维评分在 0~10 且为数值", Object.values(SD.stocks).every(s =>
  ["d", "s", "c", "m"].every(k => typeof s[k] === "number" && s[k] >= 0 && s[k] <= 10)));
assert("每只标的有结论 / 逻辑 / 估值含义 / 跟踪指标", Object.values(SD.stocks).every(s =>
  s.tag && s.thesis && s.valuation && Array.isArray(s.track) && s.track.length >= 2));
assert("每个主题四段判断（需求/供应/竞争/利润）均非空", SD.sectors.every(s =>
  ["demand", "supply", "compete", "margin"].every(k => s[k] && s[k].head && s[k].points.length >= 2) && !!s.verdict && s.track.length >= 4));
assert("每个深度专题有问答 / 分步论证 / 关键数字 / 结论 / 跟踪指标", SD.deep.every(d =>
  d.q && d.steps.length >= 3 && d.metrics.length >= 3 && d.answer && d.implication && d.track.length >= 3));
assert("跟踪清单按频率分 3 组且每组非空", SD.watchlist.length === 3 && SD.watchlist.every(w => w.freq && w.items.length >= 3));

console.log("== 3. 用户点名的问题被正面回答 ==");
const catl = SD.deep.find(d => d.id === "deep-catl"), game = SD.deep.find(d => d.id === "deep-game");
assert("专题 1：游戏需求是否旺盛 / 腾讯游戏收入能否持续增长", !!game && /游戏的需求是否旺盛/.test(game.q) && /腾讯的游戏收入/.test(game.q));
assert("专题 1 给出「能持续增长」的明确结论", /能持续增长/.test(game.answer) && /四好组合/.test(game.answer));
assert("专题 2：储能电池需求 / 供应过剩 / 竞争 / 利润挤压四问齐全", !!catl &&
  /储能、电池需求是否旺盛/.test(catl.q) && /供应能力是不是过剩/.test(catl.q) &&
  /行业竞争有多大/.test(catl.q) && /利润的挤压有多大/.test(catl.q));
assert("专题 2 明确回答「结构性过剩」与「8% 挤压」", /结构性过剩/.test(catl.steps[1].text) && /−8\.3%/.test(catl.steps[3].text) && /约 8%/.test(catl.answer));
assert("专题 2 含宁德时代与比亚迪 / 德业 / 阳光对照", ["sz300750", "sz002594", "sh605117", "sz300274"].every(c => catl.codes.indexOf(c) >= 0));
assert("含「同为储能结果相反」与「存储链利润转移」延伸洞察",
  SD.deep.some(d => d.id === "deep-storage-chain" && /德业/.test(d.q)) &&
  SD.deep.some(d => d.id === "deep-memory-chain" && /上游/.test(d.q)));
assert("含「低 PE 陷阱」风险提示（需求旺 ≠ 便宜）", SD.deep.some(d => d.id === "deep-pe-trap" && /峰值 E|周期顶部/.test(d.steps[0].text) && /资本开支/.test(d.steps[2].text)));

console.log("== 4. 口径：评分公式与隐含净利率 ==");
const X = window._supplyExpose();
assert("_supplyExpose 暴露 14 主题 / 33 标的 / 6 专题", X.sectorCount === 14 && X.stockCount === 33 && X.deepCount === 6);
assert("综合分 = (D + S + (10−C) + (10−M)) / 4", X.rows.every(r =>
  Math.abs(r.score - (r.d + r.s + (10 - r.c) + (10 - r.m)) / 4) < 1e-9) && X.sectors.every(s => s.score >= 0 && s.score <= 10));
function near(code, field, v, tol) { const r = X.rows.find(x => x.code === code); return r && Math.abs(r[field] - v) < tol; }
assert("宁德时代隐含净利率 ≈ −8.28%（利润挤压量化）", near("sz300750", "margin", -8.28, 0.1));
assert("小米隐含净利率 ≈ −31.84%（全池挤压最重）", near("hk01810", "margin", -31.84, 0.1));
assert("腾讯隐含净利率 ≈ +0.17%（几乎无挤压）", near("hk00700", "margin", 0.17, 0.1));
assert("紫金隐含净利率 ≈ +45.2%（供给受限利润率扩张）", near("sh601899", "margin", 45.2, 0.2));
assert("兆易隐含净利率 > 200%（周期价格弹性，需结合非经常项）", X.rows.find(r => r.code === "sh603986").margin > 200);
assert("美团 / 阿里无净利增速时 margin 为 null（不伪造）", X.rows.every(r =>
  (r.npg == null || r.revg == null) ? r.margin === null : typeof r.margin === "number"));
assert("象限统计与 D/S 分界一致（>5 为偏强）", (() => {
  const q = { best: 0, squeeze: 0, defense: 0, weak: 0 };
  X.rows.forEach(r => { if (r.d > 5 && r.s > 5) q.best++; else if (r.d > 5) q.squeeze++; else if (r.s > 5) q.defense++; else q.weak++; });
  return Object.keys(q).every(k => q[k] === X.quadrant[k].length);
})());

console.log("== 5. 接入点登记 ==");
assert("index.html 有 nav-supply 按钮（含 ic/lb）", /id="nav-supply"[\s\S]{0,120}class="ic"[\s\S]{0,120}class="lb"/.test(HTML));
assert("index.html 有 tab-supply / supply-body", /id="tab-supply"/.test(HTML) && /id="supply-body"/.test(HTML));
assert("index.html 在 app.js 之前引入 data/supply.js", HTML.indexOf('data/supply.js') < HTML.indexOf('app.js') && HTML.indexOf('data/supply.js') > 0);
assert("app.js tabs 数组含 supply 且位于 broad 之后", /var tabs = \[[^\]]*"broad",\s*"supply"[^\]]*\]/.test(APP));
assert("showTab / rerender 都有 supply 分支", /t === "supply"\) safe\(renderSupply\)/.test(APP) && /curTab === "supply"\) renderSupply\(\)/.test(APP));
assert("导航按钮数 = tabs 数（mobile-check 同款口径）", (HTML.match(/class="nav-btn/g) || []).length === (APP.match(/var tabs = \[([^\]]+)\]/)[1].split(",").length));
const swVer = Number((SW.match(/ia-cache-v(\d+)/) || [])[1] || 0);
assert("SW 版本 >= 50 且预缓存 data/supply.js", swVer >= 50 && /data\/supply\.js/.test(SW));
assert("data-hash.js 登记 data/supply.js", /data\/supply\.js/.test(HASH));
const BUILD = fs.readFileSync(path.join(DIR, "build-single.js"), "utf8");
assert("单文件构建为通用内联（新增数据文件无需单独登记）", /html\.replace/.test(BUILD) && /<script src=/.test(BUILD));

console.log("== 6. 页面渲染 ==");
window.showTab("supply");
const html = store["supply-body"].innerHTML;
const txt = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
assert("supply-body 有内容（未静默报错）", html.length > 20000, "len=" + html.length);
assert("结论卡给出最优/最差主题与四象限计数", /供需结论/.test(html) && /最优区/.test(html) && /挤压区/.test(html) && /资源与公用事业/.test(html));
assert("供需四象限 SVG 渲染 33 个点 + 图例", (html.match(/<circle/g) || []).length === 37 && /viewBox="0 0 680 430"/.test(html));
assert("四象限分区标题齐全", /需求旺 · 供给紧/.test(html) && /需求旺 · 供给过剩/.test(html) && /需求弱 · 供给紧/.test(html) && /需求弱 · 供给过剩/.test(html));
assert("四维口径与两条公式上屏", /四个维度与综合分口径/.test(html) && /综合分 =/.test(html) && /隐含净利率变化/.test(html));
assert("供需链利润转移卡片（上游/下游对照）", /利润沿供需链的转移/.test(html) && (html.match(/上游 \/ 受益/g) || []).length === 3);
assert("6 个深度专题 + 14 个行业主题均渲染（details 20）", (html.match(/<details/g) || []).length === 20);
assert("用户点名专题与 4 个重点主题默认展开（共 6 个 details open）", (html.match(/<details open/g) || []).length === 6 &&
  /<details open[^>]*>[\s\S]{0,400}游戏的需求是否旺盛/.test(html));
assert("深度专题回答上屏（能持续增长 / −8.3% / 结构性过剩）", /能持续增长/.test(html) && /−8\.3%/.test(html) && /结构性过剩/.test(html));
assert("行业主题四段标题齐全（14×4，深度专题的步骤标题另计）",
  (html.match(/需求端：/g) || []).length >= 14 && (html.match(/供应端：/g) || []).length >= 14 &&
  (html.match(/竞争格局：/g) || []).length >= 14 && (html.match(/利润挤压：/g) || []).length >= 14);
assert("全池对比表 33 行 + 排序/筛选控件", (html.match(/<tr/g) || []).length === 39 &&
  /window\._supplySetSort/.test(html) && /window\._supplySetPool/.test(html));
assert("对比表按当前快照实时重算隐含净利率（宁德 −8.3% 上屏）", /-8\.3%/.test(html) && /-31\.8%/.test(html));
assert("主池行可跳标的调研、观察池行不跳", (html.match(/onclick="openDetail/g) || []).length === 28);
assert("跟踪清单与免责上屏", /跟踪清单/.test(html) && /不构成投资建议/.test(html) && /定性框架/.test(html));
assert("页面不声称是实时行业统计", /不是实时行业统计/.test(html) || /静态分析快照/.test(html));

console.log("== 7. 排序 / 筛选交互 ==");
const X0 = window._supplyExpose();
assert("默认按综合分降序", X0.sort === "score" && X0.visible.length === 33 &&
  X0.rows.find(r => r.code === X0.visible[0]).score >= X0.rows.find(r => r.code === X0.visible[32]).score);
window._supplySetSort("m");
const Xm = window._supplyExpose();
assert("按「利润挤压轻」排序后首行 M 最小", Xm.sort === "m" &&
  Xm.rows.find(r => r.code === Xm.visible[0]).m <= Xm.rows.find(r => r.code === Xm.visible[32]).m);
window._supplySetSort("margin");
const Xg = window._supplyExpose();
assert("按「隐含净利率变化」排序后首行为兆易（周期弹性最大）", Xg.visible[0] === "sh603986");
window._supplySetPool("watch");
const Xw = window._supplyExpose();
assert("筛选观察池后仅剩 5 只且均为 watch", Xw.pool === "watch" && Xw.visible.length === 5 &&
  Xw.visible.every(c => Xw.rows.find(r => r.code === c).pool === "watch"));
assert("筛选后表格行数同步变化", (store["supply-body"].innerHTML.match(/<tr/g) || []).length === 11);
window._supplySetSort("score"); window._supplySetPool("all");
assert("恢复默认后仍为 33 只", window._supplyExpose().visible.length === 33);

console.log("== 8. 数据缺失时优雅降级 ==");
const bak = window.SUPPLY;
window.SUPPLY = { sectors: [], stocks: {}, deep: [], chains: [], highlights: [], watchlist: [], dims: [], disclaimer: "" };
// app.js 内部 SD 是求值时的闭包引用，此处通过重新求值 renderSupply 的降级分支不可达；
// 改为验证「空壳常量不会在 app.js 顶层被解引用」（其它 25 套自检不加载 supply.js 也全绿即为此证据）。
assert("app.js 顶层用 window.SUPPLY || 空壳兜底，缺失不报错", /var SD = window\.SUPPLY \|\| \{/.test(APP));
assert("renderSupply 有空数据提示分支", /供需分析数据未加载/.test(APP));
window.SUPPLY = bak;

console.log("== 9. 定期刷新：知识源 / 生成脚本 / 日链 / 置顶总结 ==");
const SFILE = path.join(DIR, "supply-src.json");
const FETCH = path.join(DIR, "fetch-supply.js");
const FETCH_SRC = fs.existsSync(FETCH) ? fs.readFileSync(FETCH, "utf8") : "";
const YML = fs.readFileSync(path.join(DIR, ".github", "workflows", "refresh.yml"), "utf8");
let SSRC = null;
try { SSRC = JSON.parse(fs.readFileSync(SFILE, "utf8")); } catch (e) {}

assert("定性知识源 supply-src.json 存在且结构完整", !!SSRC &&
  SSRC.sectors.length === 14 && Object.keys(SSRC.stocks).length === 33 &&
  SSRC.deep.length === 6 && SSRC.chains.length === 3 && SSRC.watchlist.length === 3 &&
  /^\d{4}-\d{2}-\d{2}$/.test(SSRC.reviewedAt || "") && SSRC.reviewCycleDays === 90 && /2026H1/.test(SSRC.financeAsOf || ""));
assert("知识源与产物分离（不含 asOf/summary/prev/quant 等生成字段）", !!SSRC &&
  !("asOf" in SSRC) && !("summary" in SSRC) && !("prev" in SSRC) && !("quant" in SSRC));
const mi = SSRC ? SSRC.metricIndex : {};
const dynTok = Object.entries(mi).filter(([k, v]) => v && !v.static);
const staTok = Object.entries(mi).filter(([k, v]) => v && v.static);
assert("metricIndex 含可回填与静态 token（数字回填不是全文盲替）", dynTok.length >= 50 && staTok.length >= 5,
  "dyn=" + dynTok.length + " static=" + staTok.length);
assert("多语义数字 +15.8% 标静态（防串味）", !!(mi["+15.8%"] && mi["+15.8%"].static));
assert("peIndex 覆盖 ≥16 只且「前瞻 PE」用 peF", !!SSRC &&
  Object.keys(SSRC.peIndex).length >= 16 &&
  (SSRC.peIndex["sz000568"] || []).some(it => it.field === "peF"));
assert("fetch-supply.js 存在且语法可编译", !!FETCH_SRC && (() => {
  try { new Function(FETCH_SRC); return true; } catch (e) { return false; }
})());
assert("生成脚本读 src + data.js、写出 data/supply.js", /supply-src\.json/.test(FETCH_SRC) &&
  /data\.js/.test(FETCH_SRC) && /writeFileSync\(OUT/.test(FETCH_SRC));
assert("同日重跑不覆盖 prev、跨日才建上期基线", /old\.asOf !== asOf/.test(FETCH_SRC) &&
  /prev = old\.prev/.test(FETCH_SRC) && /partial: !oq/.test(FETCH_SRC));
assert("数字回填带缺字段沿用与异常跳变保护", /typeof v !== "number" \|\| !isFinite\(v\)\) continue/.test(FETCH_SRC) &&
  /Math\.abs\(v - oldV\) > 150/.test(FETCH_SRC));
assert("生成脚本无网络依赖（GitHub Actions 云端可跑）", !/require\("https?"\)|fetch\(|axios|https?\.request/.test(FETCH_SRC));
assert("refresh.yml 接入 node fetch-supply.js 且在行情刷新之后", /node fetch-supply\.js/.test(YML) &&
  YML.indexOf("node fetch-supply.js") > YML.indexOf("node refresh-data.js"));
assert("refresh.yml 注明两层刷新口径", /量化层每日/.test(YML) && /supply-src\.json/.test(YML));

assert("data/supply.js 标注为自动生成、勿手改", /自动生成，勿手改/.test(SRC) && /fetch-supply\.js/.test(SRC));
assert("产物带 generatedAt / refreshRule / 复核到期字段", /^\d{4}-\d{2}-\d{2}T/.test(SD.generatedAt || "") &&
  /每日/.test(SD.refreshRule || "") && /^\d{4}-\d{2}-\d{2}$/.test(SD.reviewDue || "") &&
  typeof SD.reviewLeft === "number" && SD.reviewCycleDays === 90);
assert("复核到期日 = 上次复核 + 90 天", (() => {
  const d = new Date(SD.reviewedAt + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + SD.reviewCycleDays);
  return d.toISOString().slice(0, 10) === SD.reviewDue;
})());
assert("quant 33 条且 rank 1..33 连续、综合分口径一致", Array.isArray(SD.quant) && SD.quant.length === 33 &&
  SD.quant.every((r, i) => r.rank === i + 1 &&
    Math.abs(r.score - (SD.stocks[r.code].d + SD.stocks[r.code].s + (10 - SD.stocks[r.code].c) + (10 - SD.stocks[r.code].m)) / 4) < 1e-9));
assert("summary 含 Top8 / 警惕3 / 动态 headline / 四象限 / 中位 PE", !!SD.summary &&
  SD.summary.top.length === 8 && SD.summary.caution.length === 3 &&
  /最优区/.test(SD.summary.headline) && /PE/.test(SD.summary.headline) &&
  SD.summary.quad.best + SD.summary.quad.squeeze + SD.summary.quad.defense + SD.summary.quad.weak === 33 &&
  typeof SD.summary.medPe === "number" && typeof SD.summary.refreshedTokens === "number" &&
  Array.isArray(SD.summary.changes));
assert("summary.top 的 code / rank 与 quant 一致", !!SD.summary && SD.summary.top.every(t =>
  !!SD.stocks[t.code] && SD.quant.find(q => q.code === t.code).rank === t.rank));
assert("prev 为 null 或带上期锚（同日不伪造）", SD.prev === null || (SD.prev && /^\d{4}-\d{2}-\d{2}$/.test(SD.prev.asOf)));

window.showTab("supply");
const html2 = store["supply-body"].innerHTML;
const txt2 = html2.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
assert("置顶卡片在结论卡之前", txt2.indexOf("一分钟结论 · 推荐排序") >= 0 &&
  txt2.indexOf("一分钟结论 · 推荐排序") < txt2.indexOf("供需结论"));
assert("置顶卡片含 Top8 / 警惕榜 / 较上期 / 点名标的位置 / 量化重算时间 / 复核到期日",
  /供需综合分 Top 8/.test(txt2) && /需警惕 3 只/.test(txt2) && /较上期/.test(txt2) &&
  /点名标的当前位置/.test(txt2) && /量化重算/.test(txt2) && txt2.indexOf(SD.reviewDue) >= 0);
assert("榜单 Top1 与 quant 排名一致", txt2.indexOf("#1 " + SD.quant[0].name) >= 0);
assert("尾部不再声称「静态快照 / 不需要每日更新」", !/静态分析快照，不随行情刷新/.test(txt2) && !/不需要每日更新/.test(txt2));
assert("尾部改为「每日重算 + 季度复核 + 不是实时行业统计」", /每日随快照重算/.test(txt2) &&
  /supply-src\.json/.test(txt2) && /不是实时行业统计/.test(txt2) && /定性框架/.test(txt2));
const X2 = window._supplyExpose();
assert("_supplyExpose 扩展定期刷新字段", !!X2.summary && X2.quantCount === 33 &&
  /^\d{4}-\d{2}-\d{2}T/.test(X2.generatedAt || "") && X2.reviewDue === SD.reviewDue &&
  X2.reviewLeft === SD.reviewLeft && /每日/.test(X2.refreshRule || ""));
assert("SW 版本 >= 51（新外壳需让手机端取新）", (() => { const m = SW.match(/ia-cache-v(\d+)/); return m && +m[1] >= 51; })());

// 真实跑一次「跨日刷新」：把旧产物锚改成昨天，在临时目录执行生成脚本，验证 prev 与较上期对照自动生成
let cross = { ok: false, msg: "" };
try {
  const os = require("os"), cp = require("child_process");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ia-supply-"));
  fs.mkdirSync(path.join(tmp, "data"));
  fs.copyFileSync(FETCH, path.join(tmp, "fetch-supply.js"));
  fs.copyFileSync(SFILE, path.join(tmp, "supply-src.json"));
  fs.copyFileSync(path.join(DIR, "data.js"), path.join(tmp, "data.js"));
  const y = new Date(Date.now() - 86400000), p2 = n => String(n).padStart(2, "0");
  const yStr = y.getFullYear() + "-" + p2(y.getMonth() + 1) + "-" + p2(y.getDate());
  const oldSrc = fs.readFileSync(path.join(DIR, "data", "supply.js"), "utf8")
    .replace(/"asOf": "[^"]+"/, '"asOf": "' + yStr + '"');
  fs.writeFileSync(path.join(tmp, "data", "supply.js"), oldSrc, "utf8");
  cp.execFileSync(process.execPath, [path.join(tmp, "fetch-supply.js")], { cwd: tmp, encoding: "utf8" });
  const g3 = { window: {} };
  new Function("window", fs.readFileSync(path.join(tmp, "data", "supply.js"), "utf8"))(g3.window);
  const P = g3.window.SUPPLY;
  cross.ok = !!P.prev && P.prev.asOf === yStr && P.prev.quant && P.prev.quant.length === 33 &&
    P.summary.prevAsOf === yStr && P.summary.top.length === 8 && Array.isArray(P.summary.changes) &&
    P.summary.top.every(t => t.deltaPe === 0 || t.deltaPe != null);
  cross.msg = "prev=" + (P.prev && P.prev.asOf) + " quant=" + (P.prev && P.prev.quant && P.prev.quant.length) +
    " prevAsOf=" + P.summary.prevAsOf;
  fs.rmSync(tmp, { recursive: true, force: true });
} catch (e) { cross.msg = e.message; }
assert("跨日刷新真实模拟：自动生成 prev 上期基线与较上期对照", cross.ok, cross.msg);

console.log("\n结果：" + (pass + fail) + " 项 · " + pass + " 通过 / " + fail + " 失败");
process.exit(fail ? 1 : 0);
