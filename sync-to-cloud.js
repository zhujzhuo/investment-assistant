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
  if (fail) process.exit(1);
}

main().catch(e => { console.error("✗ 同步失败：" + (e && e.message || e)); process.exit(1); });
