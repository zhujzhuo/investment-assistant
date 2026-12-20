#!/usr/bin/env node
// 每日快照同步到 WorkBuddy 云数据库（sync-to-cloud.js）
//
// 把 data/snap-all.js（archive-snap.js 每日归档）中的快照写入云数据库表
// daily_snapshots(snap_date DATE PK, payload JSONB)。
//
// 写入通道：云数据库 HTTP 数据面 + RPC upsert_snapshot(p_date, p_payload, p_key)。
// 安全设计：RLS 对客户端只读；写入需携带 SNAP_WRITE_KEY（服务端 SHA256 校验），
// 普通客户端只有 publishableKey，无法篡改数据。
//
// 用法：
//   SNAP_WRITE_KEY=xxx node sync-to-cloud.js            # 全量同步（幂等 upsert）
//   SNAP_WRITE_KEY=xxx node sync-to-cloud.js --date 2026-12-19   # 只同步指定日期
//   node sync-to-cloud.js --dry-run                      # 只打印，不写入
//
// 环境变量：
//   SNAP_WRITE_KEY   写入密钥（必填，缺失则报错退出）
//   WB_ENDPOINT      数据面 endpoint（默认取 public-config.js）
//   WB_PUBLISHABLE_KEY  publishableKey（默认取 public-config.js）
const fs = require("fs");
const path = require("path");
const DIR = __dirname;
const SNAP_F = path.join(DIR, "data", "snap-all.js");

function loadSnaps() {
  const w = { window: {} };
  new Function("window", fs.readFileSync(SNAP_F, "utf8"))(w.window);
  return w.window.SNAPS || {};
}

// 宽基指数估值数据（data/index.js → window.BROAD）
function loadBroad() {
  const f = path.join(DIR, "data", "index.js");
  if (!fs.existsSync(f)) return null;
  const w = { window: {} };
  new Function("window", fs.readFileSync(f, "utf8"))(w.window);
  return w.window.BROAD || null;
}

// 红利资产数据（data/asset.js → window.ASSET）+ 红利 ETF（data/etf.js → window.DIV_ETF）
// 两份数据合并成一个 payload 写入 dividend_data 表（单行，每天覆盖）
function loadDividend() {
  const fa = path.join(DIR, "data", "asset.js");
  const fe = path.join(DIR, "data", "etf.js");
  if (!fs.existsSync(fa)) return null;
  const w = { window: {} };
  new Function("window", fs.readFileSync(fa, "utf8"))(w.window);
  const asset = w.window.ASSET || null;
  let etf = null;
  if (fs.existsSync(fe)) {
    const w2 = { window: {} };
    new Function("window", fs.readFileSync(fe, "utf8"))(w2.window);
    etf = w2.window.DIV_ETF || null;
  }
  if (!asset) return null;
  return {
    asOf: asset.asOfA || asset.asOfUS || "",
    asset: asset,
    etf: etf
  };
}

// 供需分析数据（data/supply.js → window.SUPPLY）
function loadSupply() {
  const f = path.join(DIR, "data", "supply.js");
  if (!fs.existsSync(f)) return null;
  const w = { window: {} };
  new Function("window", fs.readFileSync(f, "utf8"))(w.window);
  return w.window.SUPPLY || null;
}

// 红利策略回测（data/divbt.js → window.DIVBT）
function loadDivBT() {
  const f = path.join(DIR, "data", "divbt.js");
  if (!fs.existsSync(f)) return null;
  const w = { window: {} };
  new Function("window", fs.readFileSync(f, "utf8"))(w.window);
  return w.window.DIVBT || null;
}

// 财报数据（data/earnings.js → window.EARNINGS）
function loadEarnings() {
  const f = path.join(DIR, "data", "earnings.js");
  if (!fs.existsSync(f)) return null;
  const w = { window: {} };
  new Function("window", fs.readFileSync(f, "utf8"))(w.window);
  return w.window.EARNINGS || null;
}

// 通用键值写入（app_data 表）
async function upsertAppData(cloud, KEY, keyName, asOf, obj) {
  const payload = JSON.stringify(obj);
  const { data, error } = await cloud.database.rpc("upsert_app_data", {
    p_key_name: keyName, p_as_of: asOf, p_payload: payload, p_key: KEY
  });
  if (error) { console.error("✗ " + keyName + " 同步失败：" + (error.message || JSON.stringify(error))); return false; }
  const r = typeof data === "string" ? JSON.parse(data) : data;
  if (r && r.ok === false) { console.error("✗ " + keyName + " 同步被拒绝：" + (r.error || "")); return false; }
  console.log("✓ " + keyName + " 已写入（" + asOf + "，" + payload.length + " 字节）");
  return true;
}

function publicConfig() {
  const f = path.join(DIR, "public-config.js");
  if (fs.existsSync(f)) {
    const w = { window: {} };
    new Function("window", fs.readFileSync(f, "utf8"))(w.window);
    if (w.window.PUBLIC_CONFIG) return w.window.PUBLIC_CONFIG;
  }
  return null;
}

async function main() {
  const args = process.argv.slice(2);
  const dryRun = args.indexOf("--dry-run") >= 0;
  const di = args.indexOf("--date");
  const only = di >= 0 && args[di + 1] ? args[di + 1] : null;

  const KEY = process.env.SNAP_WRITE_KEY || "";
  if (!KEY && !dryRun) { console.error("✗ 缺少 SNAP_WRITE_KEY 环境变量"); process.exit(2); }

  const cfg = publicConfig();
  const ENDPOINT = process.env.WB_ENDPOINT || (cfg && cfg.endpoint) || "";
  const PUBKEY = process.env.WB_PUBLISHABLE_KEY || (cfg && cfg.publishableKey) || "";
  if (!ENDPOINT || !PUBKEY) { console.error("✗ 缺少 endpoint / publishableKey（public-config.js 或环境变量）"); process.exit(2); }

  const SNAPS = loadSnaps();
  const dates = Object.keys(SNAPS).sort();
  if (!dates.length) { console.error("✗ snap-all.js 无快照"); process.exit(1); }
  const targets = only ? dates.filter(d => d === only) : dates;
  if (!targets.length) { console.error("✗ 无匹配日期：" + only); process.exit(1); }

  console.log("云数据库同步：" + targets.length + " 天（" + targets[0] + " ~ " + targets[targets.length - 1] + "）→ " + ENDPOINT);

  const { createWorkBuddyCloud } = require("@tencent-ai/workbuddy-cloud-sdk");
  const cloud = createWorkBuddyCloud({ endpoint: ENDPOINT, publishableKey: PUBKEY });

  let ok = 0, fail = 0, skip = 0;
  for (const d of targets) {
    const payload = JSON.stringify(SNAPS[d]);
    if (dryRun) { console.log("  [dry-run] " + d + " · " + payload.length + " 字节"); continue; }
    const { data, error } = await cloud.database.rpc("upsert_snapshot", {
      p_date: d, p_payload: payload, p_key: KEY
    });
    if (error) { fail++; console.error("  ✗ " + d + "：" + (error.message || JSON.stringify(error))); continue; }
    const r = typeof data === "string" ? JSON.parse(data) : data;
    if (r && r.ok === false) { fail++; console.error("  ✗ " + d + "：" + (r.error || "写入被拒绝")); continue; }
    ok++; console.log("  ✓ " + d + " 已写入");
  }
  console.log("完成：成功 " + ok + " · 失败 " + fail + " · 跳过 " + skip);

  // 同步宽基指数估值（data/index.js → broad_index 表，每天覆盖同一 as_of）
  const broad = loadBroad();
  if (broad && broad.asOf) {
    const payload = JSON.stringify(broad);
    const { data, error } = await cloud.database.rpc("upsert_broad", {
      p_as_of: broad.asOf, p_payload: payload, p_key: KEY
    });
    if (error) { console.error("✗ 宽基估值同步失败：" + (error.message || JSON.stringify(error))); fail++; }
    else {
      const r = typeof data === "string" ? JSON.parse(data) : data;
      if (r && r.ok === false) { console.error("✗ 宽基估值同步被拒绝：" + (r.error || "")); fail++; }
      else console.log("✓ 宽基估值已写入（" + broad.asOf + "，" + broad.list.length + " 只指数，" + payload.length + " 字节）");
    }
  } else {
    console.log("· 跳过宽基估值（data/index.js 不存在或无 asOf）");
  }

  // 同步红利资产（data/asset.js + data/etf.js → dividend_data 表，单行覆盖）
  const div = loadDividend();
  if (div && div.asset) {
    const payload = JSON.stringify(div);
    const { data, error } = await cloud.database.rpc("upsert_dividend", {
      p_as_of: div.asOf || new Date().toISOString().slice(0, 10),
      p_payload: payload, p_key: KEY
    });
    if (error) { console.error("✗ 红利资产同步失败：" + (error.message || JSON.stringify(error))); fail++; }
    else {
      const r = typeof data === "string" ? JSON.parse(data) : data;
      if (r && r.ok === false) { console.error("✗ 红利资产同步被拒绝：" + (r.error || "")); fail++; }
      else console.log("✓ 红利资产已写入（" + (div.asOf || "今日") + "，" + payload.length + " 字节）");
    }
  } else {
    console.log("· 跳过红利资产（data/asset.js 不存在）");
  }

  // 同步供需分析（data/supply.js → app_data 表 data_key='supply'，单行覆盖）
  const sup = loadSupply();
  if (sup && sup.asOf) {
    if (!(await upsertAppData(cloud, KEY, "supply", sup.asOf, sup))) fail++;
  } else {
    console.log("· 跳过供需分析（data/supply.js 不存在）");
  }

  // 同步红利策略回测（data/divbt.js → app_data 表 data_key='divbt'）
  const dbt = loadDivBT();
  if (dbt && dbt.meta && dbt.meta.end) {
    if (!(await upsertAppData(cloud, KEY, "divbt", dbt.meta.end, dbt))) fail++;
  } else {
    console.log("· 跳过红利策略回测（data/divbt.js 不存在）");
  }

  // 同步财报数据（data/earnings.js → app_data 表 data_key='earnings'）
  const ern = loadEarnings();
  if (ern && ern.asOf) {
    if (!(await upsertAppData(cloud, KEY, "earnings", ern.asOf, ern))) fail++;
  } else {
    console.log("· 跳过财报数据（data/earnings.js 不存在）");
  }

  if (fail) process.exit(1);
}

main().catch(e => { console.error("✗ 同步失败：" + (e && e.message || e)); process.exit(1); });
