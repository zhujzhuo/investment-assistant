// 供需分析快照生成器（每日刷新链调用；纯本地文件计算，无网络依赖）
//
// 输入：
//   supply-src.json  定性知识源（14 主题 / 33 标的 / 6 专题 / 3 链条 / 跟踪清单），季度人工或 AI 复核
//   data.js          行情与财务快照（每日由 refresh-data.js 刷新）
//   data/supply.js   上一次产物（读取 prev 上期基线；同日重跑不覆盖 prev）
// 输出：
//   data/supply.js   生成物（勿手改），含 asOf / generatedAt / summary / prev / quant / 复核到期日
//
// 两层刷新口径：
//   ① 量化层（每次运行重算）：PE、年内/当日涨跌、隐含净利率、综合分与排名、四象限计数、
//      精简总结文案、Top8 推荐榜、需警惕榜、较上期变化；
//      并按 metricIndex 把定性文本里写死的旧数字回填为最新快照值（数据源缺字段则沿用旧值）。
//   ② 定性层（季度复核）：行业供需论述、四维基线评分、跟踪清单存于 supply-src.json，
//      用 reviewedAt + reviewCycleDays 标注复核到期日，页面在到期时提示重新审校。
//
// 云端（GitHub Actions）同样可跑：只读本地文件，不依赖 westock / NeoData 等本地技能。
const fs = require("fs");
const path = require("path");

const DIR = __dirname;
const SRC = path.join(DIR, "supply-src.json");
const OUT = path.join(DIR, "data", "supply.js");
const DATA = path.join(DIR, "data.js");

function loadWin(f) {
  try { const g = { window: {} }; new Function("window", fs.readFileSync(f, "utf8"))(g.window); return g.window; }
  catch (e) { return {}; }
}
function localToday() {
  const d = new Date(), p = n => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
}
function addDays(s, n) {
  const d = new Date(s + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function daysBetween(a, b) {
  return Math.round((new Date(b + "T00:00:00Z") - new Date(a + "T00:00:00Z")) / 86400000);
}
function decOf(s, tail) {
  const m = String(s).match(tail === "%" ? /\.(\d+)%/ : /\.(\d+)/);
  return m ? m[1].length : (tail === "%" ? 0 : 1);
}
function fmtPct(v, oldTok) {
  const dg = decOf(oldTok, "%");
  return (v < 0 ? "−" : "+") + Math.abs(v).toFixed(dg) + "%";
}
function fmtPe(v, oldStr) { return "PE " + v.toFixed(decOf(oldStr, "")) + " 倍"; }
function fmtX(v, oldStr) { return v.toFixed(decOf(oldStr, "")) + "×"; }
function num(v, d) { return typeof v === "number" && isFinite(v) ? v.toFixed(d == null ? 1 : d) : "—"; }

// ---------- 1. 读输入 ----------
const W = loadWin(DATA);
const POOL = (W.STOCKS || []).concat(W.WATCH || []);
const BY = {};
POOL.forEach(o => { BY[o.code] = o; });
if (!fs.existsSync(SRC)) { console.error("✗ 缺少 supply-src.json，保留现有 data/supply.js 不覆盖"); process.exit(0); }
if (!POOL.length) { console.error("✗ data.js 无股票池，保留现有 data/supply.js 不覆盖"); process.exit(0); }
let src;
try { src = JSON.parse(fs.readFileSync(SRC, "utf8")); }
catch (e) { console.error("✗ supply-src.json 解析失败：" + e.message + "，保留现有快照"); process.exit(0); }
const old = loadWin(OUT).SUPPLY || null;

const asOf = localToday();
const generatedAt = new Date().toISOString();
const reviewDue = addDays(src.reviewedAt, src.reviewCycleDays);
const reviewLeft = daysBetween(asOf, reviewDue);

// ---------- 2. 量化重算 ----------
function marginOf(code) {
  const o = BY[code];
  if (!o || o.revg == null || o.npg == null) return null;
  const r = 1 + o.revg / 100;
  if (!isFinite(r) || r <= 0) return null;
  return ((1 + o.npg / 100) / r - 1) * 100;
}
function quantOf(code) {
  const o = BY[code] || {}, pick = f => (typeof o[f] === "number" && isFinite(o[f]) ? o[f] : null);
  return { code: code, name: o.name || code, pe: pick("pe"), chg: pick("chg"), ytd: pick("ytd"),
    revg: pick("revg"), npg: pick("npg"), gm: pick("gm"), roe: pick("roe"), margin: marginOf(code) };
}
function scoreOf(a) { return (a.d + a.s + (10 - a.c) + (10 - a.m)) / 4; }

const Q = {};
Object.keys(src.stocks).forEach(c => { Q[c] = quantOf(c); });
const rankRows = Object.keys(src.stocks).map(function (code) {
  const a = src.stocks[code], q = Q[code], s = {};
  for (const k in q) s[k] = q[k];
  s.sector = a.sector; s.score = scoreOf(a); s.tag = a.tag; s.pool = a.pool;
  return s;
}).sort(function (x, y) { return y.score - x.score || String(x.code).localeCompare(String(y.code)); });
rankRows.forEach(function (r, i) { r.rank = i + 1; });
const rankBy = {}; rankRows.forEach(r => { rankBy[r.code] = r.rank; });

// 四象限计数（D / S > 5 为偏强，与 app.js sdQuadrantCount 一致）
const quad = { best: 0, squeeze: 0, defense: 0, weak: 0 };
for (const code in src.stocks) {
  const a = src.stocks[code];
  if (a.d > 5 && a.s > 5) quad.best++;
  else if (a.d > 5) quad.squeeze++;
  else if (a.s > 5) quad.defense++;
  else quad.weak++;
}
// 主题排名（主题评分为季度定性基线，不随日刷抖动）
const secRank = src.sectors.map(s => ({ id: s.id, name: s.name, score: scoreOf(s) }))
  .sort((a, b) => b.score - a.score);
// 全池中位 PE / 隐含净利率极值
const pes = rankRows.map(r => r.pe).filter(v => v != null).sort((a, b) => a - b);
const medPe = pes.length ? pes[Math.floor(pes.length / 2)] : null;
const withM = rankRows.filter(r => r.margin != null).sort((a, b) => b.margin - a.margin);
const bestM = withM[0] || null, worstM = withM.length ? withM[withM.length - 1] : null;

// ---------- 3. 上期基线（同日重跑不覆盖） ----------
let prev = null;
if (old && old.asOf && old.asOf !== asOf) {
  const oq = old.quant || null;
  const pr = {};
  if (oq) oq.forEach(r => { pr[r.code] = r.rank; });
  prev = { asOf: old.asOf, partial: !oq, quant: oq, ranks: oq ? pr : null };
} else if (old && old.prev) {
  prev = old.prev;
}

// ---------- 4. 精简总结 + 推荐排序 ----------
function deltaRank(code) {
  if (!prev || !prev.ranks || prev.ranks[code] == null) return null;
  return prev.ranks[code] - rankBy[code];   // 正 = 较上期名次上升
}
function prevMetric(code, field) {
  if (!prev || !prev.quant) return null;
  const p = prev.quant.find(x => x.code === code);
  return p && typeof p[field] === "number" ? p[field] : null;
}
const top = rankRows.slice(0, 8).map(function (r) {
  return { code: r.code, name: r.name, sector: r.sector, rank: r.rank, score: r.score,
    tag: r.tag, pe: r.pe, margin: r.margin, ytd: r.ytd, deltaRank: deltaRank(r.code),
    deltaPe: (r.pe != null && prevMetric(r.code, "pe") != null) ? r.pe - prevMetric(r.code, "pe") : null,
    deltaMargin: (r.margin != null && prevMetric(r.code, "margin") != null) ? r.margin - prevMetric(r.code, "margin") : null };
});
const caution = rankRows.slice(-3).reverse().map(function (r) {
  return { code: r.code, name: r.name, sector: r.sector, rank: r.rank, score: r.score,
    tag: r.tag, pe: r.pe, margin: r.margin,
    reason: r.margin != null && r.margin < -15 ? "隐含净利率 " + num(r.margin, 1) + "%，利润被成本或价格战吃掉"
      : (r.score < 4 ? "四维综合分偏低，需求与供给同时承压" : "需求偏弱且供给缺乏定价权") };
});
const headline = "33 只标的中 <b>" + quad.best + " 只</b>落在「需求旺 + 供给紧」最优区、" +
  "<b>" + (quad.squeeze + quad.weak) + " 只</b>在供给过剩侧；最顺主题是 <b>" + secRank[0].name +
  "</b>（" + num(secRank[0].score, 2) + "），最需警惕 <b>" + secRank[secRank.length - 1].name +
  "</b>（" + num(secRank[secRank.length - 1].score, 2) + "）。全池中位 PE <b>" +
  (medPe == null ? "—" : num(medPe, 1) + "×") + "</b>；隐含净利率改善最多 <b>" +
  (bestM ? bestM.name + " " + fmtPct(bestM.margin, "+0.0%") : "—") + "</b>，恶化最多 <b>" +
  (worstM ? worstM.name + " " + fmtPct(worstM.margin, "+0.0%") : "—") + "</b>。";
const changes = [];
for (const r of top) {
  if (r.deltaRank) changes.push(r.name + " 排名 " + (r.deltaRank > 0 ? "↑" : "↓") + Math.abs(r.deltaRank) + " 位");
  if (r.deltaPe != null && Math.abs(r.deltaPe) >= 0.5) changes.push(r.name + " PE " + (r.deltaPe > 0 ? "+" : "−") + num(Math.abs(r.deltaPe), 1) + "×");
}
const summary = {
  asOf: asOf, generatedAt: generatedAt, financeAsOf: src.financeAsOf,
  reviewedAt: src.reviewedAt, reviewDue: reviewDue, reviewLeft: reviewLeft,
  headline: headline, top: top, caution: caution, changes: changes,
  quad: quad, secTop: secRank[0], secBottom: secRank[secRank.length - 1],
  medPe: medPe, bestM: bestM ? { name: bestM.name, margin: bestM.margin } : null,
  worstM: worstM ? { name: worstM.name, margin: worstM.margin } : null,
  prevAsOf: prev ? prev.asOf : null, prevPartial: prev ? !!prev.partial : false,
  refreshedTokens: 0
};

// ---------- 5. 按 metricIndex 安全回填定性文本里的旧数字 ----------
// 只回填语义唯一的 token；数据源缺字段或数值异常跳变则沿用旧值（宁可静态，不可串味）。
function buildReplaceMap() {
  const map = {};
  for (const tok in src.metricIndex) {
    const ref = src.metricIndex[tok];
    if (!ref || ref.static) continue;
    const o = BY[ref.code];
    if (!o) continue;
    let v;
    if (ref.field === "margin") v = marginOf(ref.code);
    else v = o[ref.field];
    if (typeof v !== "number" || !isFinite(v)) continue;    // 数据源缺该字段 → 沿用旧值
    const oldV = parseFloat(String(tok).replace("−", "-"));
    if (!isFinite(oldV) || Math.abs(v - oldV) > 150) continue;  // 异常跳变保护
    const nt = fmtPct(v, tok);
    if (nt !== tok) map[tok] = nt;
  }
  for (const code in (src.peIndex || {})) {
    const o = BY[code];
    if (!o) continue;
    for (const it of src.peIndex[code]) {
      const fld = it.field || "pe";           // 「前瞻 PE x 倍」用 peF，普通 PE 用 pe
      const v = o[fld];
      if (typeof v !== "number" || !isFinite(v)) continue;
      const nt = fmtPe(v, it.old);
      if (nt !== it.old) map[it.old] = nt;
    }
  }
  return map;
}
function replaceAll(text, map) {
  const keys = Object.keys(map).sort((a, b) => b.length - a.length);
  const slots = [];
  for (const k of keys) {
    if (text.indexOf(k) < 0) continue;
    slots.push(map[k]);
    text = text.split(k).join("\u0001" + (slots.length - 1) + "\u0001");
  }
  for (let i = 0; i < slots.length; i++) text = text.split("\u0001" + i + "\u0001").join(slots[i]);
  return text;
}
const body = {
  scope: src.scope, scoreRule: src.scoreRule, marginFormula: src.marginFormula, dims: src.dims,
  disclaimer: src.disclaimer, highlights: src.highlights, chains: src.chains,
  sectors: src.sectors, stocks: src.stocks, deep: src.deep, watchlist: src.watchlist
};
const repMap = buildReplaceMap();
const bodyStr = replaceAll(JSON.stringify(body), repMap);
let bodyOut;
try { bodyOut = JSON.parse(bodyStr); }
catch (e) { console.error("✗ 数字回填后 JSON 解析失败：" + e.message + "，保留现有快照"); process.exit(0); }
summary.refreshedTokens = Object.keys(repMap).length;
// 深度专题「当前 PE」结构化重算（仅主角明确且 codes[0] 即主角的专题）
for (const d of bodyOut.deep) {
  if (!d.metrics || !d.codes || !d.codes.length) continue;
  for (const m of d.metrics) {
    if (m.k === "当前 PE") {
      const o = BY[d.codes[0]];
      if (o && typeof o.pe === "number") m.v = fmtX(o.pe, m.v);
    }
  }
}

// ---------- 6. 组装并写出 ----------
const out = {
  asOf: asOf, generatedAt: generatedAt, financeAsOf: src.financeAsOf,
  reviewedAt: src.reviewedAt, reviewCycleDays: src.reviewCycleDays,
  reviewDue: reviewDue, reviewLeft: reviewLeft,
  refreshRule: "量化层（PE / 涨跌 / 隐含净利率 / 综合分与排名 / 精简总结 / 较上期变化）由 fetch-supply.js 每日随 data.js 快照重算；定性论述与四维基线评分存于 supply-src.json，按 reviewDue 季度复核。数据源缺字段的旧数字沿用、多语义数字保持静态，均在季度复核时人工确认。",
  scope: bodyOut.scope, scoreRule: bodyOut.scoreRule, marginFormula: bodyOut.marginFormula,
  dims: bodyOut.dims, disclaimer: bodyOut.disclaimer, highlights: bodyOut.highlights,
  chains: bodyOut.chains, sectors: bodyOut.sectors, stocks: bodyOut.stocks,
  deep: bodyOut.deep, watchlist: bodyOut.watchlist,
  summary: summary, prev: prev, quant: rankRows
};
const head = "// 供需分析快照（自动生成，勿手改）\n" +
  "// 生成脚本：fetch-supply.js ｜ 定性知识源：supply-src.json（季度复核）｜ 量化源：data.js（每日刷新）\n" +
  "// 量化层每日重算 PE / 涨跌 / 隐含净利率 / 排名 / 精简总结；定性论述按 reviewDue 复核。\n";
fs.writeFileSync(OUT, head + "window.SUPPLY = " + JSON.stringify(out, null, 1) + ";\n", "utf8");

console.log("→ 写出 data/supply.js（锚 " + asOf + "，回填 " + Object.keys(repMap).length + " 个数字，" +
  (fs.statSync(OUT).size / 1024).toFixed(1) + "KB）");
console.log("  推荐 Top3：" + top.slice(0, 3).map(r => r.name + " " + num(r.score, 2)).join(" / "));
console.log("  最优区 " + quad.best + " 只｜中位 PE " + num(medPe, 1) + "×｜上期 " +
  (prev ? prev.asOf + (prev.partial ? "（首次量化基线）" : "") : "无"));
console.log("  定性复核：" + src.reviewedAt + " → " + reviewDue + "（剩 " + reviewLeft + " 天" + (reviewLeft <= 0 ? "，已到期，需重新审校" : "") + "）");
