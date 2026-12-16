// 加仓提醒测试：判定口径 + 去重状态机 + 配置解析（不实际推送）
// 用法: node alert-check-test.js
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

console.log("== 1. 脚本与配置 ==");
assert("alert-check.js 存在", fs.existsSync(path.join(DIR, "alert-check.js")));
assert("data/alert-config.json 存在（模板）", fs.existsSync(path.join(DIR, "data", "alert-config.json")));

console.log("== 2. 判定口径与消息分级（dry 跑一次）==");
// 自洽：云端任务每日把「已推信号」写回 data/alert-state.json（[skip ci] 提交）。
// 若沿用该状态，本节 dry 会输出「无待推送提醒」→ 消息分级/文案断言全部翻红（2026-11-26 实测）。
// 先备份并用空状态跑，测试末尾恢复备份：既不误判，也不破坏仓库里的云端去重状态。
const STATE_BAK = path.join(DIR, "data", "alert-state.json");
const stateBak = fs.existsSync(STATE_BAK) ? fs.readFileSync(STATE_BAK, "utf8") : null;
if (stateBak != null) fs.writeFileSync(STATE_BAK, JSON.stringify({ sent: {} }));
const out = execFileSync(NODE, [path.join(DIR, "alert-check.js"), "--dry"], { encoding: "utf8", timeout: 60000 });
assert("输出含行情行", /行情: 中证红利 [\d.]+ \/ 红利低波 [\d.]+/.test(out), out.split("\n")[0]);
assert("输出含利差口径", /利差 [\d.]+ \/ [\d.]+pp/.test(out));
assert("触发条数行", /触发 \d+ 条/.test(out));
assert("消息分级（观察提示 或 实际加仓）", /【观察提示】|【实际加仓】/.test(out));
assert("观察项含「距加仓」", out.indexOf("距加仓：") >= 0 || out.indexOf("实际加仓") >= 0);
assert("含免责声明", out.indexOf("非投资建议") >= 0);

// 消息分级口径：档位升档加仓 N/2、技术有效加仓全额 N——从代码逻辑核验（构造快照算一遍）
console.log("== 2b. 加仓 pp 口径（与 app.js addPlanRows/DIV_ADD 一致）==");
const SRC = fs.readFileSync(path.join(DIR, "alert-check.js"), "utf8");
assert("档位增量贡献 N/2（脚本含 dW/2）", SRC.indexOf("dW / 2") >= 0);
assert("技术全额进总仓（脚本含技术加仓 +）", SRC.indexOf("技术加仓 +") >= 0);
assert("观察级含距加仓锚点", SRC.indexOf("距加仓：") >= 0);

// 2c. 全信号覆盖：wklow（周BOLL下轨 +5pp）与 wkup（组合确认）已纳入
console.log("== 2c. 有效点位全景覆盖 ==");
assert("中证红利 wklow +5pp 纳入", /csi:\s*\{[^}]*wklow:\s*5/.test(SRC));
assert("红利低波 wklow +5pp 纳入", /lowvol:\s*\{[^}]*wklow:\s*5/.test(SRC));
assert("wklow 触发判定接入（调用清单）", /addTech\("中证红利", "wklow"/.test(SRC) && /addTech\("红利低波", "wklow"/.test(SRC));
assert("wkup 组合确认项接入", /addTech\("红利低波", "wkup"/.test(SRC) && /addTech\("中证红利", "wkup"/.test(SRC));
assert("wkup 定位为组合确认（不单独加仓）", SRC.indexOf("组合确认项") >= 0);
assert("RSI 消息含当前 RSI 值", SRC.indexOf("现 RSI") >= 0);

// 2f. 中证红利「三重共振」自定义组合加仓提醒（2026-12-16）
//   条件：跌破年线(ma250) + 周BOLL中轨以下(wk.mid) + 周K向上(wkUp)，三者 AND 才推一条【实际加仓】。
console.log("== 2f. 三重共振组合提醒 ==");
assert("TRIPLE 组合配置存在且限定中证红利", /const TRIPLE = \{[\s\S]*?name: "中证红利"/.test(SRC) &&
  /combo_中证红利_triple/.test(SRC));
assert("组合为一个固定去重键（走既有状态机）", /key: TRIPLE.key/.test(SRC));
assert("三条件为 AND 判定", /hit: c1 && c2 && c3/.test(SRC));
assert("现价对照年线与中轨两个门槛", /const c1 = px <= ma, c2 = px <= mid, c3 = up/.test(SRC));
assert("周K向上取快照 wkUp === true", /d\.wkUp === true/.test(SRC));
assert("快照缺年线/中轨时不做判断（宁可不推）", /if \(ma == null \|\| mid == null\) return null/.test(SRC));
assert("组合信号级别为实际加仓", /key: TRIPLE.key, level: "实际加仓"/.test(SRC));
assert("组合成立吸收被覆盖的单项观察", /tech_中证红利_ma250/.test(SRC) && /tech_中证红利_wkup/.test(SRC) &&
  /alerts\.splice\(i, 1\)/.test(SRC));
assert("组合提醒逐项列出三个条件明细", /①跌破年线/.test(SRC) && /②中轨以下/.test(SRC) && /③周K向上/.test(SRC));
assert("诚实标注自定义组合、不虚构回测 pp", /自定义组合触发/.test(SRC) && /不额外计 pp/.test(SRC) &&
  /不与「周BOLL下轨 \+5pp」重复叠加/.test(SRC));
assert("组合判定只对中证红利调用", /addTriple\("中证红利", c, csiPx\)/.test(SRC));

// 演练：用当前快照锚动态构造价格，不写死数值（快照每日刷新也能过）
// 注意 gA 在 2d 段才定义，这里独立加载一份，避免依赖插入顺序。
const gT = { window: {} };
new Function("window", fs.readFileSync(path.join(DIR, "data", "asset.js"), "utf8"))(gT.window);
const tD = gT.window.ASSET.dividend.csi, tMa = tD.ma250, tMid = tD.wk && tD.wk.mid;
assert("演练前提：年线与中轨快照可用且不相等", tMa != null && tMid != null && Math.abs(tMa - tMid) > 1e-6);
const pxAll = (Math.min(tMa, tMid) * 0.99).toFixed(2);       // 同时跌破年线与中轨
const pxTwo = ((tMa + tMid) / 2).toFixed(2);                  // 只满足其中一个价位条件
const outAll = execFileSync(NODE, [path.join(DIR, "alert-check.js"), "--dry", "--px=sh000922:" + pxAll], { encoding: "utf8", timeout: 60000 });
const outTwo = execFileSync(NODE, [path.join(DIR, "alert-check.js"), "--dry", "--px=sh000922:" + pxTwo], { encoding: "utf8", timeout: 60000 });
const keyAll = ((outAll.match(/触发键: (.+)/) || [])[1] || "");
const keyTwo = ((outTwo.match(/触发键: (.+)/) || [])[1] || "");
if (tD.wkUp === true) {
  assert("三条件全满足 → 推一条组合加仓提醒", keyAll.indexOf("combo_中证红利_triple") >= 0 &&
    /【实际加仓】中证红利 三重共振/.test(outAll), "触发键：" + keyAll);
  assert("组合明细显示三项全部 ✓", /①跌破年线[\s\S]{0,60}✓[\s\S]{0,60}②中轨以下[\s\S]{0,60}✓[\s\S]{0,60}③周K向上[\s\S]{0,40}✓/.test(outAll));
  assert("组合成立时吸收中证红利单项观察（不重复推送）",
    keyAll.indexOf("tech_中证红利_ma250") < 0 && keyAll.indexOf("tech_中证红利_wkup") < 0, "触发键：" + keyAll);
  assert("只满足 2/3 项 → 不推组合提醒", keyTwo.indexOf("combo_中证红利_triple") < 0, "触发键：" + keyTwo);
  assert("只满足 2/3 项时单项观察仍保留（不误伤）",
    keyTwo.indexOf("tech_中证红利_ma250") >= 0 || keyTwo.indexOf("tech_中证红利_wkmid") >= 0 ||
    keyTwo.indexOf("tech_中证红利_wkup") >= 0, "触发键：" + keyTwo);
} else {
  assert("本周周K收阴 → 即使价位满足也不推组合提醒", keyAll.indexOf("combo_中证红利_triple") < 0);
}
assert("组合提醒文案注明执行后更新已执行仓位", /执行后更新「已执行仓位」/.test(outAll) || tD.wkUp !== true);

// 页面同步：app.js 展示状态行 + 说明不改仓位叠加；SW 已 bump
console.log("== 2g. 页面同步与版本 ==");
const APP = fs.readFileSync(path.join(DIR, "app.js"), "utf8");
assert("app.js 有三重共振状态行函数", /function tripleRow\(d\)/.test(APP));
assert("状态行仅挂在中证红利卡片", /if \(key === "csi"\) s \+= tripleRow\(d\)/.test(APP));
assert("状态行展示 3 项满足数与不推提醒说明", /当前满足 " \+ n \+ "\/3 项，不推提醒；全部满足才触发/.test(APP));
assert("页面注明自定义组合不计 pp、不改仓位叠加", /不额外计 pp、不改仓位叠加/.test(APP));
assert("页面注明微信推【实际加仓】", /微信推一条【实际加仓】提醒/.test(APP));
assert("SW 已 bump 到 v52", /const CACHE = "ia-cache-v52"/.test(fs.readFileSync(path.join(DIR, "sw.js"), "utf8")));

// 2d. 下一档必须取「最近的更高一档」（防降序数组 + find 跳到最高档的回归）
console.log("== 2d. 升档取最近一档（防回归）==");
const ladM = SRC.match(/const LADDER = \[([\s\S]*?)\];/);
const ths = ladM ? (ladM[1].match(/th:\s*([\d.]+)/g) || []).map((s) => parseFloat(s.replace(/th:\s*/, ""))) : [];
assert("档位表 th 升序（find 才能取到最近一档）", ths.length >= 3 && ths.every((v, i) => i === 0 || v > ths[i - 1]), ths.join(","));
const gA = { window: {} };
new Function("window", fs.readFileSync(path.join(DIR, "data", "asset.js"), "utf8"))(gA.window);
const spC = gA.window.ASSET.dividend.csi.dy - gA.window.ASSET.bond10y.v;
const expNext = [2.5, 3.0, 3.5].find((t) => t > spC);
const expGap = (expNext - spC).toFixed(2);
assert("档位项缺口为最近一档 " + expNext + "pp（+ " + expGap + "pp）", out.indexOf("利差需再走宽 " + expGap + "pp") >= 0,
  "实际输出档位缺口片段：" + (out.match(/利差需再走宽 [\d.]+pp/g) || []).join(" | "));
assert("距离用真实跌幅口径（输出含再跌%）", out.indexOf("再跌") >= 0);
assert("消息含行情基准与锚日期", /中证红利 [\d.]+（[+-][\d.]+%）\/ 低波 [\d.]+（[+-][\d.]+%）· 利差 [\d.]+\/[\d.]+pp · 锚 \d{4}-\d{2}-\d{2}/.test(out));

// 2e. 降档减仓提醒（与加仓对称）+ 执行带宽判定
console.log("== 2e. 降档减仓提醒（对称）==");
// 2026-10-30：原来写死 --px=6350/1.45，快照一刷新（价格/股息率变）就打不到降档价 → 改为按数据动态算触发价
const A2 = gA.window.ASSET, b2 = A2.bond10y.v;
const THS = [-99, 1.0, 1.5, 2.0, 2.5, 3.0, 3.5];
const W_OF_TH = { "-99": 30, "1": 32, "1.5": 35, "2": 40, "2.5": 44, "3": 47, "3.5": 50 };
function wOf2(s) { return s >= 3.5 ? 50 : s >= 3.0 ? 47 : s >= 2.5 ? 44 : s >= 2.0 ? 40 : s >= 1.5 ? 35 : s >= 1.0 ? 32 : 30; }
function downTh2(sp) { let ct = THS[0]; for (const t of THS) if (t <= sp && t > ct) ct = t; let d = null; for (const t of THS) if (t < ct && (d === null || t > d)) d = t; return d; }
const dC = A2.dividend.csi, dL = A2.dividend.lowvol;
const dtC = downTh2(dC.dy - b2), dtL = downTh2(dL.dy - b2);
const pxTC = dC.px * dC.dy / (dtC + b2), pxTL = dL.px * dL.dy / (dtL + b2);
const pxArg = "sh000922:" + (pxTC * 1.05).toFixed(2) + ",sh512890:" + (pxTL * 1.05).toFixed(4);
const wNowC = wOf2(dC.dy - b2), wToC = W_OF_TH[String(dtC)];
const baseFinal = Math.round((wToC + W_OF_TH[String(dtL)]) / 2);
const posNow = JSON.parse(fs.readFileSync(path.join(DIR, "data", "pos.json"), "utf8"));
const execNow = Math.round(posNow.div);
const outT = execFileSync(NODE, [path.join(DIR, "alert-check.js"), "--dry", "--px=" + pxArg], { encoding: "utf8", timeout: 60000 });
assert("演练可覆盖价格（--px）", /价格覆盖（演练）/.test(outT));
assert("高价触发降档提醒", new RegExp("触及降档（利差→" + dtC.toFixed(1) + "pp）").test(outT),
  "触发价 " + pxTC.toFixed(2) + " / " + pxTL.toFixed(4) + "｜" + (outT.match(/【[^】]*】[^\n]*/g) || []).slice(0, 3).join(" | "));
assert("减仓报档位仓与总仓口径",
  new RegExp("档位仓 " + wNowC + "%→" + wToC + "%（红利总仓 −" + ((wNowC - wToC) / 2).toFixed(1) + "pp）").test(outT),
  "期望 " + wNowC + "%→" + wToC + "%");
assert("按两标的合计做带宽判定", new RegExp("合计目标 " + baseFinal + "% vs 已执行 " + execNow + "%").test(outT),
  "期望 目标" + baseFinal + "% / 已执行" + execNow + "%");
assert("达 3pp 带宽 → 实际减仓", Math.abs(baseFinal - execNow) >= 3 ? (/达 3pp 带宽→执行/.test(outT) && /【实际减仓】/.test(outT)) : (/未达 3pp 带宽→不动/.test(outT)),
  "偏离 " + (baseFinal - execNow) + "pp");
assert("当前价不误触发减仓", !/触及降档/.test(out), "常规 dry 输出不应含降档");
assert("已执行仓位记录 data/pos.json 存在", fs.existsSync(path.join(DIR, "data", "pos.json")));
assert("源码含执行带宽常量", /BAND\s*=\s*3/.test(SRC));
assert("源码含脉冲过滤（histBase）", /histBase\s*\(/.test(SRC) && /pending/.test(SRC));

// 触发价口径核验：与页面公式一致 pxT = px·dy/(th+bondY)
console.log("== 3. 触发价口径核验（与 app.js addPlanRows 同式）==");
const g = { window: {} };
new Function("window", fs.readFileSync(path.join(DIR, "data", "asset.js"), "utf8"))(g.window);
const A = g.window.ASSET, bondY = A.bond10y.v;
const spread = A.dividend.lowvol.dy - bondY;
const next = spread < 2.5 ? 2.5 : 3.0;   // 下一档
const pxT = A.dividend.lowvol.px * A.dividend.lowvol.dy / (next + bondY);
assert("红利低波下一档触发价公式自洽", isFinite(pxT) && pxT > 0 && pxT < A.dividend.lowvol.px, pxT.toFixed(3));

console.log("== 4. 去重状态机 ==");
const STATE_F = path.join(DIR, "data", "alert-state.json");
const today = new Date().toISOString().slice(0, 10);
// 先用空状态跑一次，拿到全部触发 key（信号集合随行情变化，不能写死 key）
const keys = ((out.match(/触发键: (.+)/) || [])[1] || "").split(",").filter(Boolean);
assert("触发键可解析（≥1 条）", keys.length >= 1, keys.join(","));
const st = { sent: {} };
keys.forEach((k) => { st.sent[k] = { date: today, done: false }; });
fs.writeFileSync(STATE_F, JSON.stringify(st));
const out2 = execFileSync(NODE, [path.join(DIR, "alert-check.js"), "--dry"], { encoding: "utf8", timeout: 60000 });
const m = out2.match(/触发 (\d+) 条，去重后待推 (\d+) 条/);
assert("当日已推信号被去重", m && m[1] !== "0" && m[2] === "0", m && ("触发" + m[1] + "/待推" + m[2]));
// done=true（已解除）允许重推
const st2 = { sent: {} };
keys.forEach((k) => { st2.sent[k] = { date: today, done: true }; });
fs.writeFileSync(STATE_F, JSON.stringify(st2));
const out3 = execFileSync(NODE, [path.join(DIR, "alert-check.js"), "--dry"], { encoding: "utf8", timeout: 60000 });
const m3 = out3.match(/触发 (\d+) 条，去重后待推 (\d+) 条/);
assert("已解除(done)信号允许重推", m3 && m3[2] !== "0", m3 && ("待推" + m3[2]));
if (stateBak != null) fs.writeFileSync(STATE_F, stateBak);   // 恢复仓库去重状态（测试不留脏数据）

console.log("\n结果：" + (pass + fail) + " 项 · " + pass + " 通过 / " + fail + " 失败");
process.exit(fail ? 1 : 0);
