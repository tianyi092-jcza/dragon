# AGENTS.md — 臥龍傳 Web 專案記憶

先讀[全局約定](../AGENTS.md)：逆向證據、安全、玩家互動與操作授權以該檔為準。本檔記架構、長期決定與可重用命令；[交接日誌](docs/checkpoint-journal.md)記批次結果、失敗、驗證缺口與下一步；[CHANGELOG](CHANGELOG.md)記版本沿革。本地驗證不代表已部署。

## 1. 專案邊界與目前主線

- 不用模擬器重寫 1995 DOS《臥龍傳》。玩家、Trial 引擎及共用編輯／編譯核心用原生 ES Modules＋Canvas 2D，無框架、無建置或 npm 執行依賴。只有 `editor-ui/` 用 Vue 3＋Element Plus＋Vite，由同源服務提供預建資源；Vue 只接顯示資料與動作，不持有憑據、源物件或遊戲狀態。Trial 引擎保留，Trial HTTP 服務已退役。
- **正式內容**：《臥龍傳·重構》1.6 使用獨立章世界（19 章）。程式部署、內容發布與真實資料遷移分開；程式版本（`VERSION`）、規則基線 `web-0.1.1`、內容版 `1.n`、內容摘要與程式歸檔身份不能互代。重發內容會換 `releaseId` 並使線上存檔失效，須先取得用戶確認。
- **現行玩家與編輯器主線**：玩家只從 reader 開啟已發布且在架的遊戲；目錄空白、載入中或失敗都不回退內置劇本。編輯器保留普通新建，取消「完整複製內置遊戲」與「從內置遊戲覆蓋武將庫」。不刪已有副本、存檔或正式包；舊季圖 URL 是共享資源，不是遊戲入口。
- 每款遊戲一套可編輯 copy、一個 publish 槽、一份 formal 快照。`chapter-world-1` 分開系統模板、遊戲公共世界與章世界：新遊戲取已保存的模板，新章取已保存的公共世界，複製章取來源章。只複製初值，不持續同步。武將主檔由遊戲共享。
- **單機版（`standalone/`）**：Electron 綠色解壓包，只帶桌面殼依賴，不進網頁版或 Trial 引擎。解壓根 `wolong.exe` ＋ `program/`（引擎樹）＋ 隨包 `*.wolongpack`；首次啟動把包匯入 `data/wolong.db`，之後離線可玩，不寫 AppData。發佈走 GitHub Release `standalone-0.1.0`（zip 本體不入庫，清單 `standalone/releases/<ver>.json` 入庫）。

## 2. 架構與資料歸屬

| 邊界 | 入口與不可破壞的行為 |
| --- | --- |
| 玩家准入／存讀 | `reader/{site,chapter-runtime}.js`、`web/src/app/`、`web/src/core/{gamesavestore,saverepository}.js`。同源 IndexedDB `wolong-web/saves` 的目錄與正文同交易；正式遊戲追加存檔，不覆蓋。讀檔不熱換 scenario，核遊戲、版本及所存章 manifest 摘要，准入及預裝配成功才安裝。章由 `chapterId` 識別，不用目錄順序代替。戰鬥、未完續段、裝配與故障期間禁存。 |
| 開場／標題 | `web/intro/app.js` 負責音樂與開場；`web/src/boot.js` 接至 `ui/startmenu.js`。音樂就緒不等於選單可操作：首頁沿用中央載入提示，直到「新遊戲：是／否」繪妥並綁定輸入。目錄載入、空白與失敗由目錄本身呈現。標題尚無世界，調整視窗不應計算地圖邊界。 |
| 標題讀檔 | `web/src/player/{playerrestore,playerpack}.js` 只為有相符本機記錄的章預檢；點選後重新准入、核章摘要及所選存檔 token。視窗內可重用最近一章的資源位元組，但依新 manifest 重驗，不重用准入票。`ui/saverecordrow.js` 共畫記錄列；`ui/loading.js` 的遮罩保留列表直到地圖就緒，不露出上一層選單。 |
| 玩家輸入／戰略消息 | `web/src/ui/gamebar.js` 協調輸入優先級、地圖鎖與時鐘；草稿、命中與退層歸各工作流，不為行數拆檔。編成及行軍確認才進 `playerformation.js`／`playermarch.js`；無合法落城不扣兵、不改武將。`strategicmessagequeue.js` 等當前消息返回才續派；`messagecard.js` 管計時與回調。換卡或回標題不是確認；派使者不是外交已結算。 |
| 規則／表現 | `web/src/game/{navigation,battle}/` 與戰略調度持有路線、RNG 與規則狀態，`ui/`、`render/` 不推進它們。原域 384×256、192 據點、128 軍團槽、22 正常勢力、24×24 外交矩陣；擴圖不放寬保留槽或 byte。戰略事件 `epoch*64+slot` 不雙派；`playerOpening` 只在 fresh 安裝。見[調度合同](docs/d2-event-scheduler-plan.md)、[行軍](docs/re-notes-march-pathfinding.md)、[戰術生命週期](docs/re-notes-tactical-lifecycle.md)及相關 SKILL 原證。 |
| 地圖工作台 | `editor-ui/src/{BaseMapPanel.vue,mapcanvas.js,basemap.js}` 展示；`web/src/editor/` 預演；`server/{mapworkspace,copyprofile,systembasemapstore}.js` 依同一命令重算，不信任前端平面。模板、公共圖、章圖各自授權及保存；系統模板限管理員。 |
| 編輯／發布 | `server/editorapp.js` 管 HTTP；`templateresources.js` 讀私有地圖與空白遊戲初值；`gamecopy.js`、`chapterworldsource.js` 管可編輯資料與世界引用；`chapterworldcandidate.js`、`chapterpackrows.js` 按同一 copy 摘要逐章編譯。`vps/` 管 SQLite、私有桶及分發桶，reader 不從私有草稿兜底。 |
| 單機版殼 | `standalone/main.js` 只做視窗、`app://wolong` 協定與接線；`contentserver.mjs` 在進程內回應 `/play-api/v1/*`（**不開監聽埠**），`store/` 管 SQLite 內容與存檔，`net/packageclient.mjs` 管外部伺服器下載。安全邊界：`nodeIntegration:false`＋`contextIsolation:true`＋preload 白名單、`will-navigate` 只放行 `app://wolong/*`、橋入口在主進程邊界用 `isGameId` 複驗、下載後複查同 origin、HTML 響應帶 CSP。單機包的唯一合法來源是生產 `GET /play-api/v1/package?game=<gameId>`（服務端按在架 release 現打並逐 blob 校驗）。 |

**內容合同**

- 章按 `publicWorldDigest`／`worldDigest` 讀不可變記錄，缺失或不符即拒絕，不回退公共圖。重置章世界須作者確認。建勢力須君主和本章已綁中立城；遷都限本屬已綁城，首都不可解綁或刪除。草稿可無勢力，上架每章至少兩家有效勢力。詳見[章世界設計](docs/chapter-world-upgrade-plan.md)。
- `cell-map-1` 每格 LE16：空格 256 與明鋪 95 不同；地形、規則地理、小地圖地理與路網分開。分層格式可四向擴縮，每側 `0..40` 格；單格格式可保留既有擴展，但工作台未開放擴縮。地圖尺寸與 v2-192／v3-512 據點容量獨立。見[單格遷移](docs/single-cell-map-migration.md)、[擴縮驗收](docs/map-expansion/acceptance.md)、[據點容量](docs/city-capacity-expansion-plan.md)。
- 據點先建檔，再放置、綁定、連路。改屬性不重算路網；刪城必查落點、路端與章引用。武將以穩定 ID 關聯章槽，刪章不動主表或他章。頭像 ID `0..620`，255 是普通資源，超過 byte 用 `portraitKey`。見[據點](docs/editor-city-definitions.md)、[武將](docs/editor-general-definitions.md)、[頭像合同](docs/re-notes-portrait-reader.md)。
- 保存只攔模組約束；發布全量校驗，摘要變動即廢票。審核同意在同一交易配版、更新 pin／formal／上架。版本更新與網路失敗、下架不同；刪遊戲不刪共用程式或系統模板。見[存儲佈局](docs/game-storage-layout.md)及[舊 draft 收斂範圍](docs/copy-simplification-tasks.md)。

<a id="3-展示交互与文档职责"></a>
## 3. 展示、互動與文件職責

- 編輯器繁體中文；11 項扁平選單，遊戲組在前、管理員組在後。「遊戲管理」負責發布；刪除只在上架審核；「遊戲資源」仍用 `catalog-editor`，限管理員。採 Element Plus 預設元件、主題、尺寸與 locale；不覆寫 `--el-*`、`[hidden]` 或玩家樣式。瞬時提示走 `notify.js`；保留表單 id、input name、reset 與 FormData 提交契約。
- 整頁不滾、資料區滾；列表固定表頭、可跳頁，讀／編輯同寬。載入回饋、保存後重讀與控制項細則見[布局規範](docs/editor-ui-layout-spec.md)、[框架殼](docs/editor-framework-shell.md)。玩家 Canvas 的右鍵與 hold 不套用到編輯器。
- 編輯器／地圖任務先核[產品設計](docs/game-editor-design.md)、[工程合同](docs/game-editor-technical-design.md)、[遷移計畫](docs/game-map-migration-plan.md)、[准入原證](docs/re-notes-editor-map-admission.md)及相關 SKILL。設計不是實施授權；新機制證據回流 SKILL／re-notes，不只留在 journal。

**玩家對白（Web 展示約定，非原版機制）**：TALK 原行不是句界。`web/src/ui/speechlayout.js` 保留顏色、數字字型與句末標點；一句不拆行，先擴框，達視窗上限才只縮該句。戰術 DOM 按同一句界、用實際 DOM 字寬排版。`audienceview.js` 統一內政、外交、宣戰、停戰、協助與君主出陣：上下框分靠插畫左上／右下，空間足夠時各搭邊 8px，矮窗優先利用兩側。不改消息順序、選項或計時。

## 4. 重要工程坑點

- 開發狀態唯一目錄為 `E:/Dragon/web-port/.dragon-analysis/basemaps-dev-store`，不重建、不另設庫。`8443/play` 只重定向到 `8444` 正式玩家 reader；本地分發桶不連生產，`8321` 只供靜態引擎。測試用系統臨時目錄、記憶體 SQLite／mock IndexedDB 或全新瀏覽器 profile；禁止自動化讀寫 `E:/Dragon/Dragon/SAVE.DAT` 或使用者存檔。
- 遮住的裝飾仍可能決定規則或小地圖地理，不按「看不見」刪除。改圖先核對象與引用，逐格比對 `composeMapLayers` 輸出；純裝飾與動到路城的命令分別校驗。`buildRoad` 認證既鋪走廊，不是鋪路。預演、撤銷及拒絕不能留下半批；保存回執後重讀，413 不是成功，結果未知不盲重送。
- 建置、檢查、服務刷新不同。Vue 改後同步 `shell-ui.txt`、CSS 與授權清單；`web/src/**` 改後重建 `trialweb.txt`（`node tools/build_trial_web_bundle.mjs`），否則編輯器鏡像的已裝程式校驗會 `INSTALLED_PROGRAM_INVALID`、整站起不來。`server/public/*.txt` 由進程 import，只重啟自己持有的實例。模板初始化成功不等於開發服務冷啟成功：staging 仍核 `server/available-library.txt` 的 `programHashes`，不得手改清單或用舊庫掩蓋指紋不符。
- 架構為 `sadcloud` 單 VPS、玩家與編輯器分服務；操作前按[存儲佈局 §18](docs/game-storage-layout.md#18-迁回-sadcloud2026-11-09-utc-起现行生产)核主機、目錄、程序與 pin。用實際在架包驗候選程式及外部頭像／季圖；核最終產物完整清單與 SHA，不以 dev 版本或 `--source-only` 代替。程式回退保留之後的資料寫入，SQLite WAL 用一致備份，不裸拷主庫。
- `dist`、`bucket`、`data` 是容器 bind mount 的來源：**不要 `rm -rf` 整個目錄**再重建，容器會繼續指著已刪 inode 而回 404；改覆蓋內容（rsync/tar 解到同一 inode），或換完後重建對應容器。
- 盤點磁碟時區分玩家包、正式內容、建置目錄、鏡像層及備份；硬連結與共享層不能重複計算。清理前逐項核對現役服務、回退目的版本、nginx 別名與掛載；以清理前後根分區可用量計算實際收益。歷史收據不代表某個鏡像或目錄仍在，也不是再次清理的授權。
- 檔案 `600` 權限會讓容器（`USER node`）EACCES 而整站 502：主機 `core.fileMode=false` 不會自動修 checkout 權限，映像已在 `vps/Dockerfile.publication` 加 `chmod -R a+rX /app`；排查先看主機檔案權限，不要先懷疑 COPY 漏檔。
- `EDITOR_SINGLE_USER=1` 只免除新會話期限，不免登出、撤銷、權限與 CSRF。提交、推送、部署、真實資料遷移各別授權；Git 遠端 `github`，當次操作當次核對，不覆蓋其他會話改動。
- 本機 `node tools/prepare_deploy.mjs` 的 inventory digest **可能不同於** VPS `vps/manual-static-build.sh`（本機 `core.autocrlf=true` 會給未宣告 `eol` 的文字檔補 CRLF，`sourceTreeDigest` 卻相同）。要與線上一致的 `programDigest`（單機包用）必須先取 VPS 產的 dist 覆蓋本機 `dist/`。
- 單機引擎與桌面殼分開更新。`standalone/store/engineupgrade.mjs` 依清單長度／SHA 重用隨包檔或下載缺件，整批入庫才切換；目前進程固定讀啟動時的引擎。更新結果留在進度框，成功後由玩家確認重啟。殼／更新器自身改動需換完整 ZIP，保留原 `data/`。章世界遊戲包取生產 `/play-api/v1/package`，不用只支援舊格式的 `seed-dev.mjs`。
- 殼的頁面 CSP 收緊時 `connect-src` 必須含 `blob:`（章節資源由 `playerpack` 建成 blob URL 再由引擎 `fetch`），否則單機版「選章節→確定軍師→載入遊戲」報 `Failed to fetch`。改 CSP 後要跑「進遊戲」這條最長路徑，不能只看首頁與 registry。

## 5. 常用命令與分級驗證

從 `E:/Dragon/web-port` 執行；先審 I/O，依變更選測，不通配執行全部 `verify_*`。以下不是啟服或部署授權。

```bash
# 本地入口
node tools/dev_editor.mjs --port 8443 --store .dragon-analysis/basemaps-dev-store
python -m http.server 8321 --directory web
# 展示層與引擎產物
node editor-ui/build.mjs
node editor-ui/build.mjs --check
npm run --prefix editor-ui/lsp check
node tools/build_trial_web_bundle.mjs
# 內置入口退役、初始化來源及隔離發布
node tools/verify_template_resources.mjs
node --test --test-concurrency=1 tools/verify_retired_editor_game.mjs tools/verify_retired_game.mjs tools/verify_prepare_deploy.mjs
node tools/verify_copy_http_roundtrip.mjs --publication-only
# 玩家標題：開場等待與實際可操作邊界；讀檔含隔離 IndexedDB
node tools/verify_opening_loading_browser.mjs
node tools/verify_player_restore_browser.mjs
# 實際本地發布樣本（指定遊戲、隔離玩家存檔）
node tools/prepare_deploy.mjs
node tools/verify_dev_formal_site.mjs <本地發布遊戲UUID>
# 對白與升級器定向回歸（另以 verify_battle_panel_layout.mjs 驗真實瀏覽器）
node --test tools/verify_dialog_autowrap.mjs tools/verify_exit_confirm_dialog.mjs tools/verify_battle_dialogue_presentation.mjs standalone/tools/verify-engine.mjs
# 單機正式包：先同步 VPS dist；核 ZIP 與 releases/0.1.0.json，再依授權上傳
node standalone/tools/build_standalone_release.mjs --with-packs --zip
gh release upload standalone-0.1.0 standalone/releases/wolong-0.1.0.zip --clobber
```

生產發佈內容的鏈路（章節世界）：`POST /api/games/:id/copy/validate` → `copy/submission {ticket,description}` → `copy/approve`（需 admin）。所有 POST 要 `X-CSRF-Token`＝登入返回的 csrf、唯一 `Idempotency-Key`；請求必須帶 `Host: dragon-editor.720108.xyz`，用 `node:http` 顯式設定（`fetch`／undici 會丟 Host → `ORIGIN_REJECTED`）。`EDITOR_DEFAULT_PASSWORD` 只供首次初始化，登入要用用戶當前密碼。

玩家命令／消息回歸見 `tools/verify_player_formation_commit.mjs`、`tools/verify_strategic_message_fifo.mjs`；地圖與章節按[地圖審計](docs/system-base-map-completion-audit.md)、[章節審計](docs/chapter-workbench-audit.md)及擴縮驗收選測。規則、RNG、時序與存檔改動跑對應完整路徑；區分夾具、實際後端和生產。支持的檔案先做路徑 LSP，再跑 `lens_diagnostics mode=all`；缺工具或覆蓋不足如實記錄。依賴與 override 見[LSP 說明](editor-ui/lsp/README.md)。純文件只核事實、連結、相容錨點與 `git diff --check`。
