### 開發規則
1. 依照 TDD 驅動開發，測試為第一優先
2. 不同 AI 模組之間開發應該以Dependency Injection為主, 但層數不應該超過三層
3. 版本號紀錄方式 v大型版更版本.小型功能新增版本.細節微調版本.Bug修復版本 Ex. v0.1.1.3
4. CLAUDE_CODE_AUTO_COMPACT_WINDOW=200000`
5. 每次切換Session的時候要進行總結並且更新到 CurrentProgress.md

### 開發紀錄
1. Bug 修正需要紀錄在 Bug-Fixed-log 資料夾，並依照日期分類, 開頭應該要有表格紀錄修改, 之後再加上細節
2. 每個功能新增或更新開發前需要先新增在 New-features, 並且依照版本號分類。內容開頭要是條列式的, 後續再加上細節, 不用太Detial但要能方便後續維護監控