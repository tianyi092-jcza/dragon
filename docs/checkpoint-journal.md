# 檢查點日誌

[專案記憶](../AGENTS.md)維護長期合同與可重用命令；本頁只交接本批改了什麼、如何驗證、哪裡失敗及下一步。以下生產狀態是上次切換時的收據，不是即時巡檢結果。

## OPENING-TITLE-LOADING｜開場至標題的載入提示（已部署 `57b84af`）

- `sadcloud` editor／player 已切至 `intro-57b84af`。本地提交與 VPS 獨立打包清單 SHA-256 同為 `f37472d90ba72ac4c44982071eda605a4331fd7dc09ecc45c45c152f2c9e1080`，核對 1,506 項及桶內 asset；回復點 `/srv/dragon/rollback-program-57b84af/`。切換時新歸檔短暫 404、registry 短暫 502，重試成功。兩個內容控制檔與七張內容表未變，正式 1.3／19 章，未重發。
- 全新隔離 Chromium 訪問正式 HTTPS，以已看過開場的狀態延遲主模組：中央提示可見，跳過仍可操作，選單綁定後提示消退，正式遊戲可選，再按跳過不重現；無 console/page error。editor initialized、player healthy。

- 播放開場、跳過動畫或已看過而直接顯示背景時，沿用中央音樂載入區，改顯示「正在載入遊戲選單…」與無百分比進度條。標題是／否框繪妥且已綁定操作才隱藏，首頁目錄的待取／失敗狀態仍由目錄顯示。未延長開場或改音樂播放與快取規則。
- `verify_opening_loading_browser.mjs` 以獨立 Chromium 實測首次下載／播放、跳過及再次進入；真實標題入口分段扣住 `main.js` 和窗框圖片，兩段皆有提示，選單可操作後提示消失，再按跳過不重現。

## PROD-DISK-KEEP2｜生產磁碟保守清理（2026-12-02 10:15 UTC）

- `sadcloud` 根分區可用空間 1,988,939,776 → 20,286,509,056 B（97% → 60%，淨釋放 17.04 GiB）。定點移除 45 個舊專案鏡像標籤（44 個鏡像）、default builder 可回收快取，以及 12 個未被服務設定、保留的回滾配置、掛載、符號連結或開檔引用的 `dist.live-before-*` 目錄。未重啟服務，未動兩份大備份、正式庫、私有物件、分發桶或 nginx 歷史別名。
- 可直接回退的上一版是 `restore-8c9ae08`，目前是 `mask-c360ab7`；保留兩版 editor／player 鏡像及 Node 基底共 5 個。當前 `dist` 與回滾目的 `dist.live-before-c360ab7` 各 1,506 檔逐檔驗 SHA，兩版公開歸檔清單及 `rollback-program-c360ab7` 備份雜湊通過；更早的歷史收據不代表舊鏡像仍在。22 個 nginx 別名仍有目標。editor initialized、player healthy；正式目錄仍 1.3／19 章、generation 4。

## TITLE-RESTORE-MASK｜點選存檔至進局的連續載入提示（已部署 `c360ab7`）

- `sadcloud` editor／player 已切至 `mask-c360ab7`，回復點 `/srv/dragon/rollback-program-c360ab7/`。本地提交與 VPS 獨立打包清單 SHA-256 `9a57a6506d69c630eaf62bbee2da995c2ec9c5aa15b1aa75a4ec3e2888649ed3`，1,506 項及桶內 asset 核驗通過。候選增量最初解包遇非空目錄，未切服務，改逐檔替換後重驗；切換時靜態入口短暫 404、registry 短暫 502，重試成功。editor initialized、player healthy；兩個內容控制檔與七張內容表未變。
- 真實 HTTPS、全新隔離 Chromium：1.3 首末章各開局、存檔，重開後從標題選回槽 4／5；實測同一份列表和原生進度遮罩在地圖裝配前後均在，進局後消退，未出現瀏覽器錯誤。切換後根分區餘 1.9 GiB（使用率 97%），未刪除資料、鏡像或回復點；下次部署前應先處理容量。

- 點選後保留 `LOAD DATA` 記錄列表，直接在其上顯示與遊戲內讀檔、確認軍師同款的原生載入遮罩及不定進度條。不再在捕獲存檔與地圖就緒之間露出標題選擇。准入／捕獲階段右鍵仍可回列表；移交 App 後不能重複選擇。不改存檔、准入或下載策略。
- 正式 1.3 隔離副本、全新 Chromium：標題同頁入口及 `?formalGame=…&mode=load` 直入各還原首末章，驗 `beginSavedGame` 前後仍是同一列表和 modal，進局後移除。讀檔瀏覽器 38 項及 `verify_start_flow` 通過，Trial 重建一致，7 個 JS/MJS 的 LSP 路徑診斷通過（未提供 Lens）。獨立舊 `verify_startmenu_loading_browser` 在未選正式遊戲時等待軍師輸入逾時，未計為通過。

## TITLE-RESTORE-PERF｜標題 resize 與讀檔延遲（已部署 `8c9ae08`）

- `sadcloud` editor／player 已切至 `restore-8c9ae08`，回復點 `/srv/dragon/rollback-program-8c9ae08/`。本地 git 歸檔與 VPS 打包清單 SHA-256 均為 `ba4f865b3513eec28592620122a0a2a5f0c91de17bc86108eb9b2c9a1cb2b705`；核對全部 1,506 項及桶內 asset。切換時新靜態入口短暫 404、reader 短暫 502，自動重試通過；editor initialized、player healthy。兩個內容控制檔及七張遊戲／發布／上架／copy／模板／分發表與切換前一致。
- 真實 HTTPS、全新隔離 Chromium：1.3 首末章各追加一檔，重開並於讀檔窗改變視窗尺寸，無瀏覽器錯誤，分別恢復正確章、槽 4／5。兩次開窗各 2 次准入、157 次 `/file`，實測約 64／24 秒；點選後至進局約 17／7 秒（21／2 次 `/file`）。冷開列表仍受網路影響，以下本地數字不是線上承諾。

- 在 1.3 正式包隔離副本重現：開讀檔窗後改變視窗尺寸，舊程式兩次出現 `Cannot read properties of null (reading 'definition')`。無世界時不鉗制地圖相機；同操作在候選程式無瀏覽器錯誤。
- 先查當前上架身分和本機目錄，只為有相符存檔的章取得准入。點選仍重新取票、核 manifest／章正文、比對所選存檔 token；只在同一窗口重用最近一章的資源位元組，按新 manifest 重驗類型、長度和 SHA，不快取票、世界或 Blob URL。未改存檔格式、清理政策或壞檔的禁選規則。
- 對照：全新 Chromium、19 章、首末章各存一槽，對 reader API 每請求加 80 ms 延遲（非生產測速）。列表准入 21→2，`/file` 280→157，約 10.2–10.6→4.6 秒；點選首／末章的 `/file` 分別 125→21、136→2，進局約 3.4–3.6→0.9–1.3 秒。空目錄零章准入；冷開仍須檢查本機存檔所用章的資源。兩槽均還原正確，未接觸使用者存檔。
- 本地章節／資源檢查 50／66 項；隔離讀檔瀏覽器 37 項，大版本號＋替代玩家勢力 38 項（含跨頁 CAS）。此輪本地回歸未操作生產；後續程式部署如上，未重發內容。

## TITLE-LOAD｜標題「新遊戲 → 否」讀檔窗（已部署 `e2dc5de`）

- `sadcloud` 的 editor／player 已切至 `title-e2dc5de`。候選與 VPS 獨立打包的清單 SHA-256 均為 `8e300867470b7dab651cb39d2de0dd3d6db0a154a2fab9675f895a498cbc4d8c`；核對全部 1,506 筆與桶內 asset，正式入口回傳同一程式摘要。內容仍為 1.3、19 章、generation 4；兩份公開控制檔與六張內容表比對無差異。未重發或遷移。回復點 `/srv/dragon/rollback-program-e2dc5de/`。
- 線上首次首末章瀏覽器探測超出整體時限；第二次等待末章軍師畫面逾時。以全新 Chromium 在勢力窗可操作且載入遮罩已退場後點選，最後一輪通過：首末章各存一槽，重開點「否」，兩次均驗雲紋窗置中、日期按鈕普通／懸停色，並讀回各自章與槽 4／5。使用隔離瀏覽器，未觸碰使用者存檔。

- 存檔能列出；問題是標題的 `mountPlayerRestore` 自繪米黃色 HTML 面板，沒有使用遊戲內的雲紋讀檔窗。改用現有雲紋金框、置中 320×256 的 `LOAD DATA` 窗；`ui/saverecordrow.js` 供標題及遊戲內共畫記錄標籤、浮雕日期與懸停色。沒有更動 IndexedDB、准入、版本或讀檔寫入規則。
- `verify_player_restore_browser.mjs` 於獨立 Chromium／IDB 通過 36 項；另以 1.3 正式包的隔離副本實點首末章開局、追加兩槽、重開按「否」，驗窗框、日期按鈕及讀回章槽。像素斷言初次碰到指標已停在記錄上，改為移開／移入分別驗兩色。Trial 與兩個殼重建一致。這批本地測試未操作生產或使用者存檔。

## FORMAL-ONLY-DEPLOY｜只部署程式（2026-12-02 07:30 UTC 核對）

- `sadcloud` 的 editor／player 已切至 `formal-6f0a77b`，兩容器重啟數皆 0；編輯器 `initialized:true`、玩家 healthy，線上 `GET /api/admin/copies` 回 410。沒有重發內容、遷移或刪除資料。
- 本地 LF 產物與 VPS 獨立打包清單 SHA-256 同為 `02a7e24baef6b5d91680966bca36ae5f382a3fe106342fd009ec031e88ceb529`，1,505 筆逐一驗位元組及桶內 asset。最終 Docker 編輯器映像斷網、唯讀根目錄及臨時空庫驗初始化、普通新建、重試與退役拒寫通過；未在正式庫建立測試遊戲。
- nginx reload 後第一次探測新歸檔回 404，重試取得正確清單後才切 editor；啟動 player 時 registry 短暫 502，重試及後續真實 HTTPS 通過。公開入口摘要、鬆散／歸檔目錄程式一致，舊遊戲資料兩條路徑皆 404。正式目錄仍是 generation 4、1.3（release `fac9c0aa-27a5-4f0e-b401-49973bd2928d`）；公開控制檔雜湊、發行／在架／copy／模板／分發狀態與事件六表與切換前一致。
- 線上 19 章取得不同 manifest，全新 Chromium 實點首末章開局、追加兩個隔離槽、重開讀回。第五章 road-131 冷讀接敵、編成及消息回調在切換前以正式 1.3 樣本隔離驗過；不代表全戰役通關。
- 回復點：`/srv/dragon/rollback-program-6f0a77b/`（含配置及通過 integrity_check 的 SQLite 一致備份），舊映像及 `dist.live-before-6f0a77b` 保留。只回退程式，不以舊庫覆寫之後的玩家或作者資料。磁碟餘 4.1 GiB（已用 92%）；未清理任何歷史歸檔。

## FORMAL-ONLY｜玩家與編輯器移除內置遊戲（實作與本地驗證）

**結果**：玩家入口只認已上架遊戲；管理員不能再完整複製內置遊戲或以它覆蓋武將庫。普通新建與首次系統模板初始化保留。不遷移或清除既有遊戲、存檔、歷史歸檔與逆向樣本。實作驗證時未上線；後續提交範圍與檢查見下。

| 路徑 | 改動與本地驗證 |
| --- | --- |
| 玩家標題、備份、靜態包 | `web/src/{main.js,player/playercatalog.js,ui/startmenu.js}` 不再預載舊世界或合成目錄首項；空目錄、刷新及失敗均不可開局或讀檔。`reader/staticreleaseformat.js` 統一打包與服務排除規則；舊命名空間只保留正式包仍引用的 40 張季圖。玩家包減少 190 檔，目錄 Chromium 24 項與打包／路由 8 項通過。 |
| 正式內容相容 | 玩家變更後，以實際正式 1.3 發行在隔離 reader 驗得 19 個不同章 manifest；全新 Chromium 實點首末章開局、分槽保存、重開讀回。第五章關城 road-131 冷讀後接敵；另驗編成預覽／取消零寫入、戰略消息按序返回。不是全戰役，也不是退役候選已上線。 |
| 編輯器殼與 HTTP | 移除 `CopyGamePanel.vue`、武將覆蓋操作及對應控制器；`server/{admincopy,editorapp}.js` 的退役入口（含查詢、執行、取消）回 410。實際管理員殼顯示 11 項選單，兩入口均不存在。Vue build、生成物 check 與最終 37 個 SFC 的 LSP 通過。 |
| 模板與發布 | 初次拆除玩家入口後，後台仍經原有 41 檔來源初始化，不能直接刪檔。確認取消兩項管理功能後，改由 `server/templateresources.js` 讀 `server/pinned/{system-base-map,blank-game}.gz.b64.txt`，不含可玩章節或武將庫；離線重算兩份投影 SHA 相符。`verify_retired_editor_game.mjs` 用空 SQLite／臨時桶驗真實服務首次初始化、普通新建（192 城、空武將庫）、重試與退役請求零寫入；`verify_copy_http_roundtrip.mjs --publication-only` 用既有遊戲夾具通過校驗、申請、審核及發布。 |

**尚未通過的路徑與下一步**

1. 空庫服務測試**不等於**完整 dev 冷啟。歷史 staging 仍讀原始來源，`server/available-library.txt` 有 7 個消費程式指紋不符。若接續冷啟驗收，先逐項核對差異與來源，再用系統臨時庫驗；不要手改 SHA 或重建唯一開發庫。
2. `tools/verify_editor_shell.mjs` 全殼靜態檢查停在帳戶頁舊原生表格斷言；部分歷史整合夾具仍調用退役路由。應依各測試目的改用現行元件或既有遊戲夾具，保留 410 拒寫檢查，不恢復舊功能來讓測試通過。
3. 當時未實建 Docker；後續部署已驗最終映像、空庫初始化及正式包（見上）。仍無 `lens_diagnostics` 全量結果。

## GAMEBAR-DEPLOY｜前一版程式切換（2026-12-02 06:27 UTC）

- `sadcloud:/srv/dragon` 的 editor／player 已切至 `gamebar-4d5b013`。**只部署程式**：內容仍是 1.3、19 章，registry generation 4，release `fac9c0aa-27a5-4f0e-b401-49973bd2928d`。切換前後公開目錄雜湊相同，pin、copy、模板及分發相關八表與一致備份雙向比對無差異。
- 預驗時只取發行目錄造成載章 503；補齊章索引引用的外部頭像後通過。正式 LF 產物清單 SHA-256 `19111f754ed0401b9c803f9c1bc1ed6bb92bd8c8622e401cf2343792bb9b97e0`，VPS 重建一致。首次探測新歸檔回 404 時未切服務；待 HTTPS 200 且 SHA 相符才繼續。切換後實際 HTTPS 驗過 19 章准入、首末章隔離存讀；第五章行軍接敵另在隔離狀態驗證。
- 程式回復點 `/srv/dragon/rollback-program-4d5b013/`。回退前重查主機、pin 與服務；不以舊庫覆蓋切換後的寫入。此部署**不含**上節退役改動。GameBar 分工、編成拒寫及夾具排障的歷史詳情見 `git show 4d5b013:docs/checkpoint-journal.md`。

## MEMORY｜本輪文件整理

只整理 `AGENTS.md` 與本頁。移除已完成的預驗待部署、後台待決策及逐輪重複測試敘述；把本地候選、已部署程式及未通過路徑分開。文件檢查範圍為相對連結、舊錨點、命令入口與 diff；本輪未重跑上列產品測試、未連生產。

## FORMAL-ONLY-COMMIT｜提交範圍與驗證

使用者授權合為一個提交並推送 `github/main`，不含部署。納入產品碼、必要生成物、兩份可重算的模板投影、測試與文件；沒有新增遷移。不納入代理索引、開發庫、憑據、依賴或執行收據。提交前重新核對兩份投影 SHA；退役路由、空庫建立及打包共 9 項通過，隔離發布鏈另通過。編輯器生成物與授權清單一致，37 個 SFC 診斷通過，Trial bundle 重建無差異。這些結果不解除上列冷啟與映像驗證缺口。

## 歷史收據與相容錨點

分層地圖早期流水見 `git show 53aa07d:docs/checkpoint-journal.md`；§195–231 見 `git show 22b287b:docs/checkpoint-journal.md`；章世界發布交接見 `git show b3a7101:docs/checkpoint-journal.md`。其餘見[收據缺口](historical-receipts.md)。以下保留舊文件連入的錨點。

<a id="184-d2-c实现溢出旁表2bd9排空用户批c本地验证未push"></a><a id="186-d2-event-64p0p1隔离审计与一次性决策包未实施未push"></a>
<a id="79-sea-ground-1全幅海域基底与地面轮廓"></a><a id="80-atomic-catalog-1单格素材库与单层分类"></a><a id="81-atomic-preview-2分类更正植被核对与32px预览"></a><a id="82-atomic-spring-neutral-3固定春季与中立据点素材"></a><a id="84-map-space-4地图优先布局与对象右键菜单"></a><a id="85-map-space-5紧凑布局与原始比例"></a><a id="87-map-pan-lock-1地图拖动锁定切换"></a><a id="88-city-group-1四套配方与放置接缝待确认"></a><a id="89-city-group-preview-1据点组只读素材展示"></a>
[§73–194 地圖工作台與事件調度](checkpoint-journal-archive-73-194.md)。

<a id="37-前端架构决策编辑器采用-element-plus-默认主题与组件"></a><a id="49-共享头像文件及资产id数字重编号"></a>
[§37 預設主題決策](checkpoint-journal-archive-through-72.md#37-前端架构决策编辑器采用-element-plus-默认主题与组件)；[§49 頭像身份決策](checkpoint-journal-archive-through-72.md#49-共享头像文件及资产id数字重编号)。

<a id="10-014发布整理"></a><a id="11-015发布整理"></a><a id="6-render-layers-1测量脏层灾害播放器及断链整理"></a><a id="5-当前时钟系统逆向与重构本地完成"></a><a id="6-发布主线阻塞与下一步"></a><a id="8-用户指定五档提速"></a><a id="9-battle-text-reflow-1战术双方对白自动折行"></a><a id="10-录像反馈后的战略性能修复"></a><a id="11-编辑器vps部署前只读盘点"></a><a id="12-受限编辑器容器部署"></a><a id="13-固定库刷新与私有trial接续"></a><a id="16-当前版本资源门部署与只读巡检补强"></a><a id="19-后台框架壳editor-ui-1"></a><a id="20-账户管理组件化editor-ui-2"></a><a id="21-草稿与章节组件化editor-ui-3"></a><a id="22-阶段任务与结构展示editor-ui-4"></a><a id="23-只读素材库组件化editor-ui-5"></a><a id="30-上架限制与删除追踪组件化editor-ui-12"></a><a id="32-固定库身份合同授权修复与目标闭合editor-ui-14"></a><a id="33-后台迁移提交推送与受限上线"></a>
[§5–33 時鐘、表現、早期部署與 Vue 工作台](checkpoint-journal-archive-through-72.md)。
