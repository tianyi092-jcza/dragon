# 檢查點日誌

[專案記憶](../AGENTS.md)維護架構、約定、命令及驗證分級。本頁交接本輪工作與證據；歷史收據不代表目前生產狀態或操作授權。

## GAMEBAR｜本地收口

玩家 GameBar 的 15 批拆分到據點查看為止；遺留問題已另行收口。`web/src/ui/gamebar.js` 從 8,944 行減至 2,901 行，留下全局輸入優先級、地圖鎖和時鐘協調。**不再為減少行數拆分。** 本批交付玩家程式、測試與對應 Trial bundle；不含正式資料變更或生產部署。

### 交付與驗證

下列是實作批次的結果，不是本次整理文件時重新執行的測試。介面模組在 `web/src/ui/`；編成與行軍的正式寫入在 `web/src/game/`。

| 工作流 | 關鍵文件與已驗邊界 |
| --- | --- |
| 展示與系統選單 | `listdialog.js`、`gamebarminimap.js`、`systemmenu.js`、`saveloadmenu.js`、`exitprompt.js`。實測排序維持行身分、行間隙不選、鎖圖與右鍵退層；隔離 IndexedDB 驗空槽禁選、保存、返回標題及重開還原。正式玩家追加不覆寫、舊讀取結果失效另用記憶體夾具驗證。 |
| 編成、行軍與點城 | `formationmenu.js`、`marchorders.js`、`legionroster.js`、`cityinspection.js` → `playerformation.js`、`playermarch.js`。瀏覽器比較預覽／取消零寫入及確認後三兵池、六隊、主將與固定槽；驗據點／軍師兩種行軍入口的返回層級、委任至占城，以及首都駐軍選單「據點 → 返回 → 軍團」。 |
| 財政、進言與外交 | `financemenu.js`、`numberkeypad.js`、四個提案模組（`royalproposal.js`、`hostileproposal.js`、`truceproposal.js`、`assistanceproposal.js`）及 `incomingaudience.js`、`envoyreport.js`、`budgetaudience.js`。拆前／後分別核對選擇、顯示結果與提交：宣戰卡關閉才改關係；停戰／協助獲准只派使者；返國結果關閉才結算；來使與預算金額回調不重複。部分瀏覽器場景注入報告或設定判定輸入，不等於自然月結或完整 AI 戰役。 |
| 卡片與隊列 | `messagecard.js`、`strategicmessagequeue.js`。`tools/verify_strategic_message_fifo.mjs` 驗證舊計時器不關新卡、回標題不觸發結果；A 返回時排入 C，原本等待的 B 仍先顯示，中途不釋放 hold。另用全新 Chromium 驗右鍵和自然逾時各執行一次回調。 |

### 排障與收口結果

- **編成失敗仍扣兵（程式修正）**：`tools/verify_player_formation_commit.mjs` 先重現首都及後備落城都不存在時，三池和武將身分已被改寫。`playerformation.js` 改為先找合法落城，再寫兵池、身分與槽。拒絕路徑、正常編成及點城實測通過。這是 Web 命令失敗不消耗資源的約定，不是 DOS 規則結論。
- **中立外交狀態比對失敗（測試修正）**：在 `b3a7101` 也能重現。唯一差異是首次 tick 依 D2 合同將缺失的調度表物化為 epoch 0 空表。`tools/verify_native_negotiation_consumer.mjs` 現明確斷言整張空表，保留完整劇本、零 RNG、零消息和無 hold 檢查；未改外交消費者。這支與編成提交測試共 22/22 通過。
- **地圖鎖與相機夾具**：鎖圖後點擊已居中的位置，即使錯誤導航也可能誤判通過。`tools/verify_advisor_lock_browser.mjs` 改為解鎖時核對點擊後的預期座標，鎖定時點另一目的地；連續五個全新 profile 通過。較早一次「未觀測到導航」未能重現，原因未證實。點城基線則是重設相機後仍吸附舊城；移動實體指標後重驗通過，未改遊戲輸入。
- **舊夾具與不可用服務**：進言測試原先因 mock fetch 缺 `ok`、章地圖資源不全而失敗；修正 `tools/verify_advice_commit_boundary.mjs` 後，從公開入口重驗末句提交。常駐 8444 無應答時，改以隔離 TLS loopback reader 唯讀掛載 dev 分發桶；`tools/verify_grid_war_ai_release.mjs` 通過真實本地發布章《呂布歸天》的准入、遷都、接戰與 TALK。未改常駐服務；本地樣本不是生產驗收。

### 當前阻塞與下一步

- 已列的功能遺留均已處理。收口時四個變更 JS/MJS 的路徑 LSP 與語法檢查通過，Trial bundle 二次生成一致；未提供 `lens_diagnostics mode=all`，不計全量診斷通過。歷史 Trial TALK gate 只跑靜態段，未啟用退役後端。
- 記憶整理僅核對文件、引用與差異。交付前另審 68 個檔案（31 個產品原始碼、34 個測試／夾具、2 份文件、1 個 Trial bundle）；65 個 JS/MJS 語法檢查、29 項相關 Node 回歸及隔離編成瀏覽器測試通過，重建 bundle 位元未變。無新增遷移；開發狀態庫、代理索引、測試收據與依賴目錄不入版。本次授權提交、推送至 `github/main`，不含部署；下一項功能另開批次。

## CHAPTER-WORLD｜已發布的歷史基準

2026-12-01 UTC，《臥龍傳·重構》從內容版 1.2 升至 1.3，保留 19 章開局。當次正式站驗了首末章開局與隔離存讀，未驗全戰役。後續 `b3a7101` 推送未再次部署，亦不包含上述本地 GameBar 工作。逐章編譯、舊包相容、道路存讀、備份位置及批准摘要見 `git show b3a7101:docs/checkpoint-journal.md`；操作前仍須重查即時狀態。

## 歷史收據與相容錨點

分層地圖早期流水見 `git show 53aa07d:docs/checkpoint-journal.md`；§195–231 見 `git show 22b287b:docs/checkpoint-journal.md`。其餘見[收據缺口](historical-receipts.md)。以下僅承接舊連結。

<a id="184-d2-c实现溢出旁表2bd9排空用户批c本地验证未push"></a><a id="186-d2-event-64p0p1隔离审计与一次性决策包未实施未push"></a>
<a id="79-sea-ground-1全幅海域基底与地面轮廓"></a><a id="80-atomic-catalog-1单格素材库与单层分类"></a><a id="81-atomic-preview-2分类更正植被核对与32px预览"></a><a id="82-atomic-spring-neutral-3固定春季与中立据点素材"></a><a id="84-map-space-4地图优先布局与对象右键菜单"></a><a id="85-map-space-5紧凑布局与原始比例"></a><a id="87-map-pan-lock-1地图拖动锁定切换"></a><a id="88-city-group-1四套配方与放置接缝待确认"></a><a id="89-city-group-preview-1据点组只读素材展示"></a>
[§73–194 地圖工作台與事件調度](checkpoint-journal-archive-73-194.md)。

<a id="37-前端架构决策编辑器采用-element-plus-默认主题与组件"></a><a id="49-共享头像文件及资产id数字重编号"></a>
[§37 預設主題決策](checkpoint-journal-archive-through-72.md#37-前端架构决策编辑器采用-element-plus-默认主题与组件)；[§49 頭像身份決策](checkpoint-journal-archive-through-72.md#49-共享头像文件及资产id数字重编号)。

<a id="10-014发布整理"></a><a id="11-015发布整理"></a><a id="6-render-layers-1测量脏层灾害播放器及断链整理"></a><a id="5-当前时钟系统逆向与重构本地完成"></a><a id="6-发布主线阻塞与下一步"></a><a id="8-用户指定五档提速"></a><a id="9-battle-text-reflow-1战术双方对白自动折行"></a><a id="10-录像反馈后的战略性能修复"></a><a id="11-编辑器vps部署前只读盘点"></a><a id="12-受限编辑器容器部署"></a><a id="13-固定库刷新与私有trial接续"></a><a id="16-当前版本资源门部署与只读巡检补强"></a><a id="19-后台框架壳editor-ui-1"></a><a id="20-账户管理组件化editor-ui-2"></a><a id="21-草稿与章节组件化editor-ui-3"></a><a id="22-阶段任务与结构展示editor-ui-4"></a><a id="23-只读素材库组件化editor-ui-5"></a><a id="30-上架限制与删除追踪组件化editor-ui-12"></a><a id="32-固定库身份合同授权修复与目标闭合editor-ui-14"></a><a id="33-后台迁移提交推送与受限上线"></a>
[§5–33 時鐘、表現、早期部署與 Vue 工作台](checkpoint-journal-archive-through-72.md)。
