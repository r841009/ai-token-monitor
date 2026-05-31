# CurrentProgress.md

> 最後更新：2026-05-31｜當前版本：**v0.3.0.1**

---

## CLAUDE.md 開發規則（最新）

1. TDD 驅動開發，測試為第一優先
2. AI 模組間以 Dependency Injection 為主，層數不超過三層
3. 版本號格式：`v大型.小型功能新增.細節微調.Bug修復`（例：v0.1.1.3）
4. `CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000`
5. 每次切換 Session 時要總結並更新本檔案

---

## 專案概述

**AI Token Monitor** — 本機 Node.js 工具，監控 Claude Code / Codex CLI / Gemini CLI 的 token 使用量，並將歷史資料存入 PostgreSQL，提供即時監控頁面與歷史報表 Dashboard。

- 純 Node.js（ESM），無 Express 等 HTTP 框架
- 唯一 runtime 依賴：`pg`（PostgreSQL driver）
- 採用 Strategy + DI Container 架構

---

## 架構圖

```
Browser
  │
  ├─ GET /              → index.html（即時監控）
  ├─ GET /dashboard.html → dashboard.html（歷史報表）
  ├─ GET /api/usage     → ProviderRegistry → ClaudeProvider → UsageApiClient
  │                                       → SyncService → SessionRepository → Database
  └─ GET /api/reports/* → SessionRepository → Database
```

**DI 層數（最深 3 層，符合規範）：**
- `ProviderRegistry` → `ClaudeProvider` → `UsageApiClient`
- `SyncService` → `SessionRepository` → `Database`

---

## 檔案結構

```
src/
  config.js                   ← DB 連線設定（支援 env var 覆蓋）
  server.js                   ← HTTP server、DI 組裝、所有路由
  core/
    IUsageProvider.js         ← 介面定義 + SessionRecord / UsageData typedef
    ProviderRegistry.js       ← DI container，parallel scanAll()
    Database.js               ← pg Pool + schema 自動初始化（CREATE TABLE IF NOT EXISTS）
    UsageApiClient.js         ← Anthropic OAuth API，5 分鐘 in-memory cache
  providers/
    ClaudeProvider.js         ← 讀取 ~/.claude/projects/*/*.jsonl + UsageApiClient
    CodexProvider.js          ← stub（偵測安裝，不讀資料）
    GeminiProvider.js         ← stub（偵測安裝，不讀資料）
  repositories/
    SessionRepository.js      ← 所有 DB CRUD + 4 個報表查詢
  services/
    SyncService.js            ← scan 結果 → DB 同步（fire-and-forget）

public/
  index.html                  ← 即時監控（30 秒 auto-refresh）
  dashboard.html              ← 歷史報表（Chart.js，60 秒 auto-refresh）

tests/
  core/ProviderRegistry.test.js       ← 7 個測試
  core/UsageApiClient.test.js         ← 7 個測試
  providers/ClaudeProvider.test.js    ← 19 個測試
  repositories/SessionRepository.test.js ← 5 個測試
  services/SyncService.test.js        ← 8 個測試

New-features/               ← 功能開發記錄（每版本一個 .md）
Bug-Fixed-log/              ← Bug 修復記錄（每日期一個 .md）
CurrentProgress.md          ← 本檔案，Session 切換時更新
```

---

## 版本歷程

| 版本 | 日期 | 主要內容 |
|------|------|---------|
| v0.1.0.0 | 2026-05-29 | 初始版本：ClaudeProvider、ProviderRegistry、基本前端 |
| v0.1.1.0 | 2026-05-29 | 字體改為 Roboto + Noto Sans TC；版本號顯示 |
| v0.1.2.0 | 2026-05-29 | 標題大寫（AI Token Monitor）；字體加大加粗 |
| v0.2.0.0 | 2026-05-29 | UsageApiClient：Anthropic OAuth API；5h / 7d 使用率卡片 |
| v0.2.1.0 | 2026-05-30 | 排除 cache_read_input_tokens；5h 卡片加估算上限 |
| v0.2.1.1 | 2026-05-30 | 修正重置後估算上限消失（_lastKnownEstimatedLimit 快取）|
| v0.3.0.0 | 2026-05-30 | PostgreSQL 持久化；SyncService；報表 API；Dashboard |
| **v0.3.0.1** | **2026-05-31** | **排除 cache_creation_input_tokens，修正今日總計雙重計算膨脹** |

---

## Bug 修復歷程

| 日期 | # | 問題 | 修正位置 |
|------|---|------|---------|
| 2026-05-29 | 1 | getResetTime() 固定邊界與滾動視窗不一致 | ClaudeProvider.js |
| 2026-05-29 | 2 | _readAllSessions() sequential → 改 Promise.all | ClaudeProvider.js |
| 2026-05-29 | 3 | limitTokens 硬編在前端 80000 | 多檔案 |
| 2026-05-29 | 4 | session 路徑找不到（找 sessions/ 子目錄，實際不存在）| ClaudeProvider.js |
| 2026-05-29 | 5 | 漏計 cache tokens（input_tokens 幾乎只有 1）| ClaudeProvider.js |
| 2026-05-29 | 6 | cache_read_input_tokens 計入總數 → 膨脹至 17M+ | ClaudeProvider.js |
| 2026-05-30 | 7 | 重置後 utilization=0% 估算上限為 null（分母為零）| ClaudeProvider.js |
| 2026-05-31 | 8 | cache_creation_input_tokens 雙重計算，今日總計膨脹 5-10x | ClaudeProvider.js |

---

## 資料庫（PostgreSQL 14.4）

**連線**：`localhost:5432 / user: postgres / database: AIMonitor`（密碼在 `src/config.js`）

```sql
sessions          -- 每個 session 的基本資料（PK: session_id）
  session_id, provider, project_path, title, last_prompt,
  first_seen_at, last_seen_at

session_turns     -- 每個 turn 的 token 用量（UNIQUE: session_id + timestamp）
  session_id (FK), timestamp, date,
  input_tokens, output_tokens, total_tokens

daily_usage       -- 每日彙總快照（PK: date + provider）
  date, provider,
  total_tokens, input_tokens, output_tokens, session_count
```

---

## API 端點

| Path | 說明 |
|------|------|
| `GET /api/usage` | 即時掃描 + 觸發 DB sync（fire-and-forget）|
| `GET /api/reports/top-sessions?period=day\|week\|month&limit=10` | Top N sessions |
| `GET /api/reports/daily?days=30` | 每日用量 |
| `GET /api/reports/weekly?weeks=12` | 每週用量 |
| `GET /api/reports/monthly?months=12` | 每月用量 |

---

## 測試現況（46 / 46 pass）

| 套件 | 數量 |
|------|------|
| ProviderRegistry | 7 |
| UsageApiClient | 7 |
| ClaudeProvider | 19 |
| SessionRepository | 5 |
| SyncService | 8 |

---

## 已知限制 / 待處理

| 項目 | 說明 |
|------|------|
| Codex / Gemini stub | 尚未實作實際資料讀取 |
| estimatedWindowLimit | 估算值，非 Anthropic 官方絕對配額 |
| DB 密碼 | 目前寫在 config.js，建議改用 `DB_PASSWORD` env var |
| session_turns 批次寫入 | 目前逐筆 INSERT，超長 session 有輕微效能影響 |
| Dashboard 首次資料 | 需等 /api/usage 呼叫後才有 DB 資料（每 30 秒自動觸發）|

---

## 啟動方式

```bash
node src/server.js
# 即時監控  → http://localhost:3000
# 報表      → http://localhost:3000/dashboard.html
```
