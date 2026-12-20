# 个人投资智能助理 · 微信小程序版

网页版（`../investment-assistant/`）的全功能重写版本。数据全部来自 WorkBuddy 云数据库，由 GitHub Actions 刷新链每日自动写入。

## 快速开始

1. 打开**微信开发者工具** → 导入本目录（`investment-assistant-miniprogram/`）
2. AppID 填个体户主体注册的小程序 AppID（开发期可用测试号）
3. 工具栏「工具 → 构建 npm」（已预构建 `miniprogram_npm/`，若修改依赖需重新构建）
4. 在微信后台「开发管理 → 服务器域名」中把 `https://504203a64fed468995aae82fa220fd1f.app.workbuddy.host` 加入 **request 合法域名**

## 页面结构（12 个）

| 页面 | 路径 | 数据源 |
|---|---|---|
| 首页 · 市场概览 + 每日推荐 | `pages/index` | `daily_snapshots` |
| A股港股列表 | `pages/ah` | `daily_snapshots` |
| 个股详情 | `pages/detail` | `daily_snapshots` |
| 美股列表 | `pages/us` | `daily_snapshots` |
| 宽基指数估值 + 定投档位 | `pages/broad` | `broad_index` |
| 红利资产（双标的对比/加仓触发） | `pages/dividend` | `dividend_data` |
| 投资计划（资产配置层） | `pages/plan` | `dividend_data` |
| 供需分析（四象限/榜单） | `pages/supply` | `app_data(supply)` |
| 历史回看（按日/按周） | `pages/history` | `daily_snapshots` + `weekly_snapshot_summary` |
| 策略回测 | `pages/backtest` | `dividend_data` + `app_data(divbt)` |
| 个股操作手册 | `pages/playbook` | `daily_snapshots` + `app_data(earnings)` |
| 财报 | `pages/earnings` | `app_data(earnings)` |

## 数据链路

```
GitHub Actions（每日 18:00）
  → refresh-data.js / gen-baseline.js / archive-snap.js
  → sync-to-cloud.js（SNAP_WRITE_KEY 签名）
  → WorkBuddy 云数据库（RLS 只读 + SECURITY DEFINER RPC）
  → 小程序 / 网页版读取
```

写入密钥只存在服务端哈希 + GitHub Secrets，小程序代码只携带 publishableKey（只读）。

## 自检

```bash
node miniprogram-check.js          # 结构 / 语法 / 体积
node miniprogram-check.js --cloud  # + 云数据库连通性
```

## 发布前待办

- [ ] 个体户主体资质审批通过，获得正式 AppID
- [ ] 微信后台配置 request 合法域名（云数据库 endpoint）
- [ ] GitHub Secrets 配置 `SNAP_WRITE_KEY`
- [ ] 首次提交审核（行情类目需提供资质证明）
