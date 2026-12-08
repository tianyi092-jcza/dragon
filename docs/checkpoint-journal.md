# 檢查點日誌

長期架構、操作約定與常用命令見[專案記憶](../AGENTS.md)。以下為 2026-12-02 會話交接；生產數字是當次驗證結果，不是即時狀態或下一次操作的授權。

## 單機版殼安全加固（2026-12-08 12:0x UTC，未改引擎、未重發內容）

**觸發：** 用戶問「單機版設定裡連後台的部分有沒有網路安全風險？內部調用被惡意利用？」，審查後按 P0+P1+P2 實作。

- **審查結論：** 無監聽埠（只有 `protocol.handle('app')` 進程內轉發）、`nodeIntegration:false`＋`contextIsolation:true`、preload 只暴露白名單、路徑無穿越、包內逐 blob 驗 sha。真正的風險是「信任你填的伺服器」＋三個內部調用缺口。
- **P0：** `will-navigate` 只放行 `app://wolong/*`；`setWindowOpenHandler` deny；`setPermissionRequestHandler`／`setPermissionCheckHandler` 全拒（preload 對所有導航生效 → 外部頁面拿到 `wolongShell` 即等於拿到內部接口）；橋入口 `download-pack`／`game-delete`／`generals-list|save|reset` 用 `isGameId` 在主進程邊界複驗；下載暫存檔名改 `randomUUID()`（原本 `join(tmp, \`${gameId}-${ts}.wolongpack\`)` 可被 `..\` 帶到 data 目錄外，且寫入發生在驗包之前）。
- **P1：** `normalizeServerUrl` 只允許 https 與本機 http（localhost／127.0.0.1／::1），拒帳密與查詢串；`createPackageClient` 下載後複查 `response.url` 必須同 origin（擋 https→http 降級與跨主機重定向）；非本機 http 設定位址需原生二次確認；引擎升級前彈確認框（來源主機＋新摘要前 12 位＋目前版本），新增 `wolong:engine-rollback`（清 `is_current` 回到隨程式附帶）與設定頁按鈕。
- **P2-5：** `contentserver` 對 HTML 響應加 CSP：`default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'`（開場音樂與玩家資源用 blob URL，故顯式放行 blob:）。這條掐死「惡意引擎外傳資料」的路徑。
- **驗證：** `scripts-tmp/verify-shell-security.mjs` 25 項全綠（位址策略 8、CSP 頭 8、真實殼 9：外部導航被擋／`window.open` 為 null／非法 gameId 三處被拒／外站 fetch 被 CSP 擋／`canRollback` 存在）；殼 UI 回歸（頭像 48×48、彈窗 620、排序）全綠；`formalGame` 直進遊戲 20 秒 consoleErrors 0、registry 200、19 章。
- **產物：** `programDigest` 不變（`49e2042d…`，未動引擎樹），單機包重打 zip `272,997,104` 位元組並 `gh release upload --clobber` 覆蓋 `standalone-0.1.0` 的 asset。
- **迴歸與修復：** CSP 首版 `connect-src 'self'` 擋掉了章節資源的 `blob:` fetch（`playerpack` 把章節資源建成 blob URL，引擎再 fetch）→ 單機版「選章節→確定軍師→載入遊戲」直接 `遊戲無法啟動。Failed to fetch`。改為 `connect-src 'self' blob:` 後，dev Electron 走完 新遊戲→第1章→確定軍師 進入大地圖、`consoleErrors` 0；打包 exe `blob:` fetch 200；zip `272,997,887` 位元組、sha256 `6624988f…` 已覆蓋 Release asset。**教訓：CSP 收緊必須跑「進遊戲」這條最長路徑，光看首頁與 registry 不夠。**
- **未做（明列）：** `sandbox:true`（需把 `savesadapter.cjs` 打包進 preload bundle，工程量大，暫緩）；引擎升級無「已知良好摘要」白名單（只做確認框＋可回滾）。

## 最後一次上線：重製後生成頭像並刪除空佔位 149（2026-12-08 11:21 UTC）

**交付：** 程式 `7d3cd63`。玩家靜態換到 `49e2042d…`（`STATIC_RELEASE_SHA256`＝前綴同 digest），`STATIC_SOURCE_SHA256` 仍 `30d71545…`（本次只動 `web/kao`），dist 1478 檔（比上次少 `kao/149.png`）；編輯器重建為 `dragon-editor-publication:water-7d3cd63`；內容重發到 `1.6`（`releaseId e0292c29-2621-4816-a351-f69c8222832f`）；單機清單重建（`programDigest 49e2042d…`、1563 檔／480.4 MiB、zip 273,787,851 位元組、隨包《臥龍傳·重構 1.6》）。

- **內容（用戶批准，非原版機制）：** `web/kao/150..620` 這批後生成頭像按「中心 90% 再左右各 10%、下 20%、上 0 → 92×92 → 放大回 128」一次從原圖重裁（不二次重採樣），471 張；空佔位 `web/kao/149.png` 刪除，共用庫 621 → **620**，`web/kao/manifest.js` 重新生成；`tools/verify_kao_library.mjs` 固定身份摘要更新為 `58207c3a…`，6 個工具裡的 621 斷言改 620。
- **服務端同步：** `/srv/dragon/bucket/kao/` 覆蓋 471 張並刪 `149.png`（1091 檔，`kao/150.png` sha `751e51be…`＝程式樹同檔）；公網 `kao/150.png` 200 且摘要相符、`kao/149.png` 404。發布只凍結被引用 ID（本遊戲引用 147 個 ID，>=150 只有 255），桶與 release 一致。
- **驗證：** registry `generation 7`（`ebaa8741…`）、目錄 `ordinal 1.6`、分發帳本 `7/7/null`、`published_packs.revision=1.6`、章行 19；`verify_kao_library`（620 檔／雙向 manifest）、`verify_general_zi_publish` 3/3、`verify_city_region_card`、`verify_publish_triplets` 6 組、`fixtures/publish-runtime-stage` 通過；編輯器容器 `started`＋`distribution-idle`、`/` 200、`/api/session` 401；單機 UI 回歸全綠（頭像 48×48、行內居中 0px、行高 61px、排序、彈窗 10 列 620 張、consoleErrors 0）。
- **回滾：** `publication.env.bak-20261208T111817Z`、`dragon-editor.conf.bak-20261208T111817Z`、`.env.bak-20261208T111817Z`；舊鏡像 `water-a3775d0`、舊 digest `23db0e06…`。內容不可回滾（舊 release 記錄仍在 `artifacts/<game>/1.5`）。
- **注意：** 1.6 換 releaseId，線上存檔再次失效（用戶已同意「不用管存檔」）。`server/available-library.txt` 仍列 `kao/149.png`（blob 仍在桶內、無消費者引用），本次未改，屬已知未收斂項。

## 最後一次內容重發：《臥龍傳·重構》1.4 → 1.5（2026-12-08 09:47 UTC）

**背景：** P1 字回填上線後用戶要求重發內容（「空跑版本号可以，现要网页版和单机版剧本数据一致就行」）。

- **重發：** 容器內 `node:http`（必須顯式 `Host: dragon-editor.720108.xyz`，fetch/undici 會丟 Host → `ORIGIN_REJECTED`）走真實鏈：`copy/validate` → `copy/submission` → `copy/approve`（admin `tianyi`）。`ordinal 1.4 → 1.5`、`releaseId c62e67ee-47d8-42ac-96dd-6423fd9b0b9e`、`copyDigest b814e22c…`；`published_packs.revision=1.5`、`published_pack_chapters` 19 行、registry `generation 6`（`ee8036e4…`）、分發帳本 `6/6/null`。線上存檔按用戶要求不兼容。
- **內容不變：** 466 條定義 `zi` 全空、2432 槽 `zi`=0，回填 0 條；玩家可見數據與 1.4 一致。
- **單機版對齊：** 單機包改從生產 `GET /play-api/v1/package?game=<gameId>` 取（服務端按在架 release 現打並逐 blob 校驗，5,672,960 位元組、sha256 `c4e2f5f3…`），重命名 `臥龍傳-重構-1.5.wolongpack` 覆蓋舊 1.4 包，再 `build_standalone_release --with-packs --zip`：`programDigest 23db0e06…`、1564 檔 / 503,626,135 位元組、zip 273,710,104 位元組。逐表比對兩包：`release_chapter` 19 行與 `game` 完全一致，`release_resource` 只換了 19 個章索引與 19 個章 manifest 摘要（僅 identity／releaseId／ordinal／revision／resources 等身份指針變），章狀態位元組相同。
- **坑：** `standalone/tools/seed-dev.mjs`／`importRelease` 只吃單 `runtime-*.json` 的 v1 發佈目錄；章節世界一個 release 目錄有 20 個 `runtime-*.json`，不能走 seed-dev，必須走 `/play-api/v1/package`。`publication.env` 的 `EDITOR_DEFAULT_PASSWORD` 已失效（用戶改過密碼），登入需向用戶要當前密碼。

## 最後一次上線：P1 發佈路徑回填武將「字」（2026-12-08 晚 UTC）

**交付：** 程式 `a3775d0`。玩家靜態換到 `23db0e06…`（`STATIC_RELEASE_SHA256`＝前綴同 digest），`STATIC_SOURCE_SHA256=30d71545…`（因 `gamesource.js` 改動），nginx 唯一 digest 塊改指向 `/srv/dragon/dist/`，`rsync -a --delete` 覆蓋 1479 檔；編輯器重建為 `dragon-editor-publication:water-a3775d0`（`server/public/trialweb.txt` 同步重建，`f131b89c…`），`EDITOR_DEPLOYMENT_ID` 換 tag 後 `compose up -d --force-recreate editor`。玩家容器不需重建（`/srv/dragon/dist` 唯讀 bind mount）。

- **機制：** `PublishedPacks.prepare` 序列化前調 `attachGeneralZi`，定義層 `game.generals[id].zi` 落發布快照槽位（槽位自帶值優先）；只改快照，不動生產庫原始 JSON。詳見[p1-zi-handoff](p1-zi-handoff.md)。
- **驗證：** 鏡像內 `verifyInstalledProgram` 對 `30d71545…` OK；`https://dragon.720108.xyz/static-release.json` 與 digest 路徑 sha 均 `23db0e06…`；registry `generation 5` ＝ `control/current.json` ＝ 帳本 `5/5/null`；`control/programs/23db0e06….json` 與 `artifacts/programs/23db0e06…` 已登記；`published_games` ordinal 仍 `1.4`；容器日誌只有 `started`／`distribution-idle`（另有兩條 `ORIGIN_REJECTED`＝Host 不符的外部探測）。
- **坑：** 本機 `prepare_deploy` 的 inventory digest 與 VPS `manual-static-build.sh` **不同**（`autocrlf=true` 給 7 個未宣告 eol 的文字檔補 CRLF：`battle_talk.json`、`road_graph.json`、`intro/scene.html`、`grf/music/playback.json`、`grf/march_markers/manifest.json`、`font/OFL-Oswald.txt` 等）；`sourceTreeDigest` 相同。單機包因此必須用 VPS 產的 dist（本次 tar 拉回本機覆蓋 `dist/` 後再打包），否則 `programDigest` 對不上線上。
- **單機版：** `standalone/releases/0.1.0.json` 重建（`programDigest 23db0e06…`、1564 檔／480.3 MiB、zip 261 MiB、隨包《臥龍傳·重構 1.4》）。
- **回滾：** `publication.env.bak-20261208T091641Z`、`dragon-editor.conf.bak-20261208T091641Z`、`.env.bak-20261208T091641Z`；舊鏡像 `dragon-editor-publication:water-2518daa`，舊 digest `c00342cd…`（`/srv/dragon/build/static-a3775d0` 是本次建置目錄）。
- **未做：** ~~內容未重發~~ 已由下一節（1.4 → 1.5）補上；填字後若要再發仍須重新確認（會換 releaseId、廢存檔）。

## 最後一次上線：開場跳過與第二次啟動加速（2026-12-08 晚）

**交付：** 玩家靜態換到 `4bfa09c`（`STATIC_RELEASE_SHA256=915b6fde…`、前綴同 digest、`STATIC_SOURCE_SHA256` 仍 `4d4f4274…`），nginx 唯一 digest 塊改指向 `/srv/dragon/dist/`（不再另存建置目錄），`/srv/dragon/build` 清空。

- **兩個真 bug：** ①「看過開場」原本記在 `sessionStorage`，每次重開都是首次 → 22 秒；改走殼的 SQLite `app_state.intro.seen`（`preload.cjs` 的 `wolongShell.intro`，網頁仍用 sessionStorage）。②`intro/app.js` 的 `finish()` 只把時間推到片尾、靠下一幀 `subtitleOpacity` 才 `releaseMenu()`，而跳過後 rAF 已停 → **按跳過選單永遠不出來**；改成 `finish()` 直接 `releaseMenu()`。
- **量測（打包後的 exe，同一臨時資料目錄）：** 首次啟動 `menuMs=22311`（開場動畫本身 31.55s，選單在片尾才解鎖）；第二次 `menuMs=689`；跳過後 `menuAfterSkip=103ms`。頁面 I/O 不是瓶頸：`DOMContentLoaded=172ms`、`load=173ms`。
- **坑：** 清理時順手 `rm -rf` 了 nginx alias 指向的建置目錄 → 預覽路徑 404；把 alias 指回 `/srv/dragon/dist/` 並確認 `fake digest=404`。`build/` 現在為空是預期狀態。

## 最後一次上線：單機版首頁/設定頁與靜態同步（2026-12-08）

**交付：** 玩家靜態換到 `6c58bb0` 的建置（`STATIC_RELEASE_SHA256=48a6e6cd…`、`STATIC_SOURCE_SHA256=4d4f4274…`、前綴 `deployment-assets/static-v1/48a6e6cd…/`），`/srv/dragon/dist` 同步自 `build/static-6c58bb0/dist`（1479 檔），nginx 只留當前 digest 一個別名；編輯器重建為 `dragon-editor-publication:water-6c58bb0`（`server/public/trialweb.txt` 同步重建，`--check` 通過）；玩家容器以同鏡像 `standalone-5242fa4` 重建。

- **內容：** 單機版首頁改回網頁版首頁（書法開場 + 地圖 + 通知 + 本地已裝劇本下拉），右側「!」在殼內換成齒輪進「設定」；設定頁三頁籤（伺服器／遊戲列表／武將編輯）。網頁版行為不變（`playercatalog.js` 的殼分支、`intro/app.js` 的 seen 標記皆以 `globalThis.wolongShell` 門控）。
- **坑：換掉被 bind mount 的目錄等於拔掉容器的根。** `rm -rf /srv/dragon/dist` 再 `cp -a` 之後，容器仍指著已刪 inode，站點 404（`static-release.json` 取到空檔雜湊）；重建 player 容器後恢復。之後改 dist 要覆蓋內容（rsync/tar 解到同一 inode）或同步重建容器。
- **驗證：** 公網 `player 200`、`static-release.json` sha `48a6e6cd…`、`registry 200`、`editor 200`（容器日誌 `started` + `distribution-idle`）；線上 `src/player/playercatalog.js` 已含殼分支。單機綠色包 `build/wolong-0.1.0`（1563 檔 / 480 MiB / zip 261MB）`programDigest` 同為 `48a6e6cd…`，隨包附《臥龍傳·重構 1.4》。
- **回退：** 編輯器 `EDITOR_DEPLOYMENT_ID=water-f6c770d`（鏡像本次已清，需重建）；靜態用 `publication.env.bak-*` 與 `dragon-editor.conf.bak-*`（各一份最新）。

## 最後一次上線：靜態重新部署與編輯器重建（2026-12-07）

**交付：** 玩家靜態 dist 換成 `99ddfc0` 的建置（`STATIC_RELEASE_SHA256=bc8fec2e…`、`STATIC_SOURCE_SHA256=7048317d…`、前綴 `deployment-assets/static-v1/bc8fec2e…/`），nginx 追一個 digest location，`/srv/dragon/dist` 同步該建置（舊 dist 備份 `dist.live-before-99ddfc0`）。編輯器重建為 `dragon-editor-publication:water-f6c770d`（`f6c770d`），玩家容器 `standalone-5242fa4` 未重啟。

- **編輯器起不來的兩個真因：** ①`vps/installed-program.mjs` 用映像內 `server/public/trialweb.txt` 對 dist 的 `src/**/*.js` 逐檔核摘要，改了 `web/src/tools/{savemanager,formalbackup}.js` 卻沒重建 bundle → `INSTALLED_PROGRAM_INVALID`；重建後提交 `c9ad681`。②主機 checkout 有 4 個原始檔是 `600`（git 樹記 644，主機 `core.fileMode=false` 不會自動修），COPY 進映像後以 `node(1000)` 執行 → `/app/server/systembasemap.js` EACCES，publication 起不來、整站 502；本機 `chmod 644` 解當次，並在 `vps/Dockerfile.publication` 加 `RUN chmod -R a+rX /app`（`f6c770d`）。
- **驗證：** `tools/build_trial_web_bundle.mjs --check` 通過（300 檔 `c07f6894…`）；編輯器容器 Up、日誌 `{"event":"started"}`+`distribution-idle`、`https://dragon-editor.720108.xyz/` 200（`/api/*` 未登入回 401、`/api/announcements` 回 `PLAY_READER_REQUIRED` 503 屬既有分工）；玩家站 200、`/play-api/v1/registry` 200，線上 `savemanager.js`／`formalbackup.js` 已是新版。
- **回退：** 編輯器 `EDITOR_DEPLOYMENT_ID=water-82a9075` 重建容器；靜態用 `publication.env.bak-*` 與 `dist.live-before-99ddfc0`。舊 `dist.before-*`／`dist.failed-*` 仍佔盤（每個約 139M），清理需另行批准。

## 最後一次上線：開場至標題（OPENING-TITLE-LOADING）

**交付：** `sadcloud` 的 editor／player 切至 `intro-57b84af`；只換程式，正式內容仍為《臥龍傳·重構》1.3、19 章、generation 4。上一版為 `mask-c360ab7`，本次回復點 `/srv/dragon/rollback-program-57b84af/`。部署收據提交 `02ca1f4`，不是另一個執行版本。

- **問題與定位：** 音樂已就緒或玩家已跳過開場，但主模組、選單窗框或輸入綁定仍未就緒，畫面只剩背景。不能用「音樂下載 100%」或固定秒數判定選單已可操作。
- **實作：** `web/intro/app.js` 沿用中央載入區，切為「正在載入遊戲選單…」與不定進度條；`web/src/boot.js` 區分首頁與正式直入；`web/src/ui/startmenu.js` 在是／否框畫妥且綁定輸入後通知開場收起提示。不延長動畫，不攔跳過，也不替目錄掩蓋錯誤。
- **驗證：** `tools/verify_opening_loading_browser.mjs` 在隔離 Chromium 分別延遲 `main.js` 和窗框圖片；首訪、跳過、再次進入及音樂失敗各走原有分支。正式 HTTPS 另以已看過開場的狀態延遲主模組：提示可見、跳過可用、選單可操作後消退，無瀏覽器錯誤。
- **部署判定：** 本地 Git 歸檔與 VPS 重建清單 SHA-256 相同（`f37472d90ba72ac4c44982071eda605a4331fd7dc09ecc45c45c152f2c9e1080`），核對 1,506 項及桶內資源。切換中的新歸檔曾回 404、registry 曾回 502；重試取得正確清單及目錄後才判通過。editor 已初始化、player 健康；兩份內容控制檔和七張內容表與切換前一致。

## 同輪已結案：標題讀檔與磁碟

| 批次 | 定位、改動與驗證 |
| --- | --- |
| TITLE-LOAD／TITLE-RESTORE-PERF (`e2dc5de`、`8c9ae08`) | `playerrestore.js` 與遊戲內共用雲紋窗和 `saverecordrow.js`。在無地圖的標題頁 resize，舊 `main.js`／`render/mapview.js` 會讀取 null 的 `definition`；隔離樣本重現，修後無錯。列表原先遍歷所有章，改為只預檢有相符存檔的章。1.3 首末章各一檔：開窗准入 21→2 次、`/file` 280→157 次；點選仍重新驗票、章與存檔。冷開仍需網路，不以本地耗時承諾線上速度。 |
| TITLE-RESTORE-MASK (`c360ab7`) | 存檔已捕獲不代表地圖已裝配。`playerrestore.js`、`playerpublic.js`、`main.js` 與 `ui/loading.js` 把**同一列表與遮罩**保留到進局。先前 TITLE-LOAD 上線探測曾在軍師步驟逾時；改等勢力窗可操作、載入遮罩退場才點。隔離測同頁與直入，正式站實點首末章，皆還原正確章槽；非全戰役驗收。 |
| PROD-DISK-KEEP2 | 根分區一度使用 97%。區分硬連結與鏡像共享層後，定點移除 44 個舊鏡像（45 個標籤）、可回收建置快取和 12 個無引用的舊靜態目錄；實際淨釋放 17.04 GiB，當時降至 60%。未刪兩份大備份、正式庫、私有物件、分發桶或 nginx 別名，未重啟服務。當時驗的是 `mask-c360ab7`／`restore-8c9ae08` 兩版；**不是**上節部署後的版本組合。 |

## 阻塞、驗證缺口與下一步

- 本輪玩家功能已交付，沒有待部署步驟。若再查冷讀慢，分別量「開列表」與「點選至地圖就緒」的請求數與耗時，不放寬壞檔禁選或跨頁存檔衝突檢查。
- 未結的**測試／開發環境**事項不阻塞上述部署：舊 `tools/verify_startmenu_loading_browser.mjs` 未選正式遊戲便等軍師輸入而逾時；`tools/verify_editor_shell.mjs` 仍有帳戶頁舊表格斷言，部分夾具仍呼叫退役路由。接續時改夾具走現行入口，保留 410 拒寫檢查，不恢復內置遊戲。
- 完整 dev 冷啟與模板空庫初始化是不同驗證。先前 staging 發現 `server/available-library.txt` 有七個消費程式指紋不符；若接續，先核差異和來源，再用系統臨時庫驗。未取得 Lens 全量診斷，不以單檔 LSP 或建置替代。
- **MEMORY 整理：** 本次只改 `AGENTS.md` 與本頁；長期行為和命令回歸專案記憶，合併重複部署收據，保留下列追溯入口。僅做文件、連結、錨點與差異檢查；未重跑產品或巡檢生產。

## 歷史收據與相容錨點

本輪整理前的完整日誌（含 FORMAL-ONLY 與 GAMEBAR）可用 `git show 02ca1f4:docs/checkpoint-journal.md` 查閱。分層地圖、§195–231、章世界交接可用同一路徑分別查 `53aa07d`、`22b287b`、`b3a7101`；無法恢復的條目見[收據缺口](historical-receipts.md)。以下保留舊連結落點。

<a id="184-d2-c实现溢出旁表2bd9排空用户批c本地验证未push"></a><a id="186-d2-event-64p0p1隔离审计与一次性决策包未实施未push"></a>
<a id="79-sea-ground-1全幅海域基底与地面轮廓"></a><a id="80-atomic-catalog-1单格素材库与单层分类"></a><a id="81-atomic-preview-2分类更正植被核对与32px预览"></a><a id="82-atomic-spring-neutral-3固定春季与中立据点素材"></a><a id="84-map-space-4地图优先布局与对象右键菜单"></a><a id="85-map-space-5紧凑布局与原始比例"></a><a id="87-map-pan-lock-1地图拖动锁定切换"></a><a id="88-city-group-1四套配方与放置接缝待确认"></a><a id="89-city-group-preview-1据点组只读素材展示"></a>
[§73–194 地圖工作台與事件調度](checkpoint-journal-archive-73-194.md)。

<a id="37-前端架构决策编辑器采用-element-plus-默认主题与组件"></a><a id="49-共享头像文件及资产id数字重编号"></a>
[§37 預設主題決策](checkpoint-journal-archive-through-72.md#37-前端架构决策编辑器采用-element-plus-默认主题与组件)；[§49 頭像身份決策](checkpoint-journal-archive-through-72.md#49-共享头像文件及资产id数字重编号)。

<a id="10-014发布整理"></a><a id="11-015发布整理"></a><a id="6-render-layers-1测量脏层灾害播放器及断链整理"></a><a id="5-当前时钟系统逆向与重构本地完成"></a><a id="6-发布主线阻塞与下一步"></a><a id="8-用户指定五档提速"></a><a id="9-battle-text-reflow-1战术双方对白自动折行"></a><a id="10-录像反馈后的战略性能修复"></a><a id="11-编辑器vps部署前只读盘点"></a><a id="12-受限编辑器容器部署"></a><a id="13-固定库刷新与私有trial接续"></a><a id="16-当前版本资源门部署与只读巡检补强"></a><a id="19-后台框架壳editor-ui-1"></a><a id="20-账户管理组件化editor-ui-2"></a><a id="21-草稿与章节组件化editor-ui-3"></a><a id="22-阶段任务与结构展示editor-ui-4"></a><a id="23-只读素材库组件化editor-ui-5"></a><a id="30-上架限制与删除追踪组件化editor-ui-12"></a><a id="32-固定库身份合同授权修复与目标闭合editor-ui-14"></a><a id="33-后台迁移提交推送与受限上线"></a>
[§5–33 時鐘、表現、早期部署與 Vue 工作台](checkpoint-journal-archive-through-72.md)。
