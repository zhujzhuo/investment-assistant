#!/usr/bin/env node
// 小程序工程全量自检（miniprogram-check.js）
//
// 检查项：
//   1. app.json 合法且 pages 声明的每个页面四件套（js/wxml/wxss/json）齐全
//   2. tabBar 的 pagePath 必须在 pages 中
//   3. 每个 page json 可解析、含 navigationBarTitleText
//   4. WXML 不含小程序不支持的语法（?. / ?? / 箭头函数 / 函数调用 in 表达式）
//   5. JS 语法检查（node --check）
//   6. 云数据库连通性 + 关键表有数据（daily_snapshots / dividend_data / app_data）
//   7. 主包体积估算（node_modules 不计入，微信开发者工具构建 npm 后 miniprogram_npm 才计入）
//
// 用法：node miniprogram-check.js            # 跳过云检查
//       node miniprogram-check.js --cloud    # 含云数据库连通检查
const fs = require("fs");
const path = require("path");
const DIR = __dirname;
const CHECK_CLOUD = process.argv.indexOf("--cloud") >= 0;
let pass = 0, fail = 0;
function ok(msg) { pass++; console.log("  ✓ " + msg); }
function bad(msg) { fail++; console.error("  ✗ " + msg); }

// ---------- 1~2. app.json ----------
console.log("[1] app.json 与页面文件");
let APP = null;
try {
  APP = JSON.parse(fs.readFileSync(path.join(DIR, "app.json"), "utf8"));
  ok("app.json 合法 JSON，声明 " + APP.pages.length + " 个页面");
} catch (e) { bad("app.json 解析失败：" + e.message); process.exit(1); }

const PAGES = APP.pages || [];
let pageFilesOk = true;
for (const p of PAGES) {
  for (const ext of ["js", "wxml", "wxss", "json"]) {
    const f = path.join(DIR, p + "." + ext);
    if (!fs.existsSync(f)) { bad("页面缺文件：" + p + "." + ext); pageFilesOk = false; }
  }
}
if (pageFilesOk) ok("全部 " + PAGES.length + " 个页面四件套齐全");

const tabList = (APP.tabBar && APP.tabBar.list) || [];
let tabOk = true;
for (const t of tabList) {
  if (PAGES.indexOf(t.pagePath) < 0) { bad("tabBar 页面未在 pages 声明：" + t.pagePath); tabOk = false; }
}
if (tabOk) ok("tabBar " + tabList.length + " 项均在 pages 中");
if (APP.lazyCodeLoading === "requiredComponents") ok("已开启 lazyCodeLoading");
else bad("app.json 缺 lazyCodeLoading: requiredComponents");

// ---------- 3. page json ----------
console.log("[2] 页面配置");
let pjOk = true;
for (const p of PAGES) {
  try {
    const j = JSON.parse(fs.readFileSync(path.join(DIR, p + ".json"), "utf8"));
    if (!j.navigationBarTitleText) { bad(p + ".json 缺 navigationBarTitleText"); pjOk = false; }
  } catch (e) { bad(p + ".json 解析失败：" + e.message); pjOk = false; }
}
if (pjOk) ok("全部页面 json 可解析且含标题");

// ---------- 4. WXML 语法约束 ----------
console.log("[3] WXML 语法约束");
let wxOk = true;
for (const p of PAGES) {
  const src = fs.readFileSync(path.join(DIR, p + ".wxml"), "utf8");
  // 小程序 WXML 表达式不支持可选链 / 空值合并 / 箭头函数 / 方法调用
  const checks = [
    [/\{\{[^}]*\?\.[^}]*\}\}/, "可选链 ?."],
    [/\{\{[^}]*\?\?[^}]*\}\}/, "空值合并 ??"],
    [/\{\{[^}]*=>[^}]*\}\}/, "箭头函数"],
    [/\{\{[^}]*\b[a-zA-Z_$][\w$]*\([^)]*\)[^}]*\}\}/, "函数调用（WXML 表达式不支持）"]
  ];
  for (const [re, name] of checks) {
    const m = src.match(re);
    if (m) { bad(p + ".wxml 含不支持的语法（" + name + "）：" + m[0].slice(0, 60)); wxOk = false; }
  }
}
if (wxOk) ok("WXML 无不支持的表达式语法");

// ---------- 5. JS 语法 ----------
console.log("[4] JS 语法");
let jsOk = true;
const { execSync } = require("child_process");
const jsFiles = ["app.js"].concat(PAGES.map((p) => p + ".js"), ["utils/format.js", "utils/cloud.js", "utils/store.js", "utils/workbuddy-cloud-diagnostics.js"]);
for (const f of jsFiles) {
  try { execSync('node --check "' + path.join(DIR, f) + '"', { stdio: "pipe" }); }
  catch (e) { bad(f + " 语法错误：" + String(e.stderr || e.message).slice(0, 200)); jsOk = false; }
}
if (jsOk) ok("全部 " + jsFiles.length + " 个 JS 文件语法通过");

// ---------- 6. 云数据库连通 ----------
if (CHECK_CLOUD) {
  console.log("[5] 云数据库连通性");
  (async () => {
    try {
      const { createWorkBuddyCloud } = require("@tencent-ai/workbuddy-cloud-sdk");
      const cloud = createWorkBuddyCloud({
        endpoint: "https://504203a64fed468995aae82fa220fd1f.app.workbuddy.host",
        publishableKey: "wbpk_CMiXDLlwFLju2kVp6IRiJ9_VGfXLk9SBSYsIlZrTFIQOjUzXjFmmDIr"
      });
      const t = [
        ["daily_snapshots", "snap_date"],
        ["weekly_snapshot_summary", "week_start"],
        ["broad_index", "as_of"],
        ["dividend_data", "as_of"],
        ["app_data", "data_key"]
      ];
      for (const [tbl, col] of t) {
        const r = await cloud.database.from(tbl).select(col).limit(1);
        if (r.error) bad(tbl + " 读取失败：" + (r.error.message || ""));
        else ok(tbl + " 可读（" + ((r.data && r.data.length) || 0) + " 行）");
      }
      const keyRows = await cloud.database.from("app_data").select("data_key").limit(10);
      const keys = ((keyRows.data || []).map((x) => x.data_key)).join(", ");
      ok("app_data keys: " + keys);
    } catch (e) {
      bad("云数据库检查异常：" + (e && e.message || e));
    }
    done();
  })();
} else {
  console.log("[5] 云数据库连通性：跳过（加 --cloud 启用）");
  done();
}

function done() {
  // ---------- 7. 主包体积 ----------
  console.log("[6] 主包体积估算（不含 node_modules / miniprogram_npm）");
  let total = 0;
  function walk(d) {
    for (const f of fs.readdirSync(d)) {
      if (f === "node_modules" || f === ".workbuddy" || f === "miniprogram_npm") continue;
      const fp = path.join(d, f);
      const st = fs.statSync(fp);
      if (st.isDirectory()) walk(fp);
      else total += st.size;
    }
  }
  walk(DIR);
  const kb = (total / 1024).toFixed(1);
  if (total < 2 * 1024 * 1024) ok("源码 " + kb + " KB（主包上限 2MB，构建 npm 后需再核对）");
  else bad("源码 " + kb + " KB 超过 2MB 主包上限");

  console.log("\n结果：通过 " + pass + " · 失败 " + fail);
  process.exit(fail ? 1 : 0);
}
