# 檢查點日誌

長期架構、約定與命令見[專案記憶](../AGENTS.md)；本頁只記批次結果、除錯過程、失敗嘗試、驗證缺口與下一步。以下數字是當次驗證結果，不是即時狀態或下一次操作的授權。

## 當前主線狀態（2026-12-10 最後一次核對）

| 項 | 值 |
| --- | --- |
| 玩家靜態 | `STATIC_RELEASE_SHA256=1b06d72f…`（前綴同 digest）、`STATIC_SOURCE_SHA256=30d71545…`，dist 1478 檔／117.32 MiB |
| 編輯器 | `dragon-editor-publication:water-cd2bade`（image `9020dcdb…`）、`EDITOR_DEPLOYMENT_ID=water-cd2bade` |
| 玩家容器 | `dragon-player:standalone-5242fa4`（`/srv/dragon/dist` 唯讀 bind mount） |
| 正式內容 | 《臥龍傳·重構》`ordinal 1.6`、`releaseId e0292c29…`、19 章、registry `generation 7`、分發帳本 `7/7/null` |
| 單機版 | `standalone/releases/0.1.0.json`：`programDigest 1b06d72f…`、1564 檔／480.4 MiB、zip `272,999,068` 位元組、sha256 `f263599b…`、隨包《臥龍傳·重構 1.6》 |
| 單機版分發 | GitHub Release `standalone-0.1.0`（asset `wolong-0.1.0.zip`，同一 sha256） |
| 內容待辦 | 武將「字」仍全空（466 條 `zi:""`、2432 槽 `zi`=0），填字後再發須重新確認（會換 releaseId、廢存檔） |

## 本輪（2026-12-08）批次

### 1. P1 發佈路徑回填武將「字」（`a3775d0`）

- **改動：** `web/src/content/authoring/gamesource.js` 新增純函數 `attachGeneralZi(states, generals)`（槽位自帶值優先、冪等、未知 id 跳過）；`server/playpacks.js` 的 `PublishedPacks.prepare()` 在章循環後、`payloads` 前調用。三條發佈入口（正式發佈、章節候選、預覽）都經 prepare，故一處生效。只改發布快照，不動生產庫原始 JSON。
- **驗證：** 新測 `tools/verify_general_zi_publish.mjs` 3/3；`verify_city_region_card`、`verify_publish_triplets`、`verify_chapter_world_packs <gameId>` 通過。
- **失敗嘗試：** `tools/verify_general_library.mjs:61`（刪除被引用武將未拋 `/referenced/`）先後紅；用「暫存改動→`git checkout`→復現→還原」確認 HEAD 原樣也失敗，屬既有問題，未在本輪修。
- **坑：** `.gitattributes` 把 `gamesource.js` 釘成 `text eol=crlf`，腳本改檔必須寫 `\r\n`，否則本地 dist 與 Linux checkout 位元組不同 → 編輯器 `INSTALLED_PROGRAM_INVALID`。
- **相關：** [p1-zi-handoff](p1-zi-handoff.md)、[武將定義](editor-general-definitions.md)。

### 2. 內容 1.4 → 1.5 重發，單機包改同源（`935bb54`）

- **重發：** 容器內用 `node:http` 顯式 `Host: dragon-editor.720108.xyz`（`fetch`／undici 會丟 Host → `ORIGIN_REJECTED`）走 `copy/validate` → `copy/submission` → `copy/approve`（admin）。`ordinal 1.5`、`releaseId c62e67ee…`、registry `generation 6`、帳本 `6/6/null`。線上存檔按用戶要求不兼容。
- **失敗嘗試：** ①用 `publication.env` 的 `EDITOR_DEFAULT_PASSWORD` 登入 → `401 INVALID_LOGIN`（用戶早已改密碼，該值只供首次初始化）；改為向用戶取當前密碼。②`standalone/tools/seed-dev.mjs` 只吃單 `runtime-*.json` 的 v1 發佈目錄，章節世界一個 release 有 20 個 → 不能走 seed-dev。
- **單機對齊：** 包改從生產 `GET /play-api/v1/package?game=<gameId>` 現打（服務端逐 blob 校驗），重命名覆蓋舊包再 `build_standalone_release --with-packs --zip`。逐表比對 1.4/1.5 包：`release_chapter` 19 行與 `game` 完全一致，只有章索引／章 manifest 的身份指針變。
- **相關：** [p1-zi-handoff](p1-zi-handoff.md)、`standalone/RELEASES.md`。

### 3. 頭像重製、刪除空佔位 149、內容 1.6（`7d3cd63`／`d7caf44`）

- **內容（用戶批准，非原版機制）：** `web/kao/150..620` 471 張從原圖重裁（中心 90%＋左右各 10%、下 20%、上 0 → 92×92 → 128，無二次重採樣）；刪 `web/kao/149.png`，共用庫 621 → **620**，重生 `web/kao/manifest.js`；`tools/verify_kao_library.mjs` 身份摘要改 `58207c3a…`，6 個工具裡的 621 斷言改 620。
- **上線：** 靜態 `49e2042d…`、`water-7d3cd63`；`/srv/dragon/bucket/kao/` 覆蓋 471 張並刪 149（1091 檔，`kao/150.png` sha `751e51be…`＝程式樹同檔）；內容重發 `1.6`（`e0292c29…`，registry `generation 7`）。
- **驗證：** `verify_kao_library`（620 檔、雙向 manifest）、`verify_general_zi_publish` 3/3、`verify_city_region_card`、`verify_publish_triplets`、`fixtures/publish-runtime-stage`；編輯器容器 `started`＋`distribution-idle`、`/` 200、`/api/session` 401。
- **遺留：** `server/available-library.txt` 仍列 `kao/149.png`（blob 仍在桶內、無消費者引用），未收斂。

### 4. 單機版交付物（`4bf285d`）

- `standalone/使用說明.txt`（繁中）由構建腳本拷到解壓根；README 增「單機版（Windows 桌面版）」章節；`gh release create standalone-0.1.0`（`--latest=false`，倉庫 Latest 仍是網頁版）。
- **真 bug：** Windows `tar.exe -a` 寫 zip 時非 ASCII 名用 ANSI 碼頁卻置 UTF-8 標誌 → 解壓亂碼。新增 `standalone/tools/make_zip.py`（Python `zipfile`，優先使用，缺 Python 才退 tar／Compress-Archive）。
- 殼 UI 同批改造（亮色主題、列頭雙向排序、頭像 48×48／彈窗 10 列 64×64、編號右下角）見 `standalone/RELEASES.md`。

### 5. 殼安全加固與 CSP 回歸修復（`c7d6726`／`2050c50`）

- **審查結論：** 無監聽埠（只有 `protocol.handle('app')` 進程內轉發）、`nodeIntegration:false`＋`contextIsolation:true`、preload 白名單、路徑無穿越、包內逐 blob 驗 sha。風險是「信任你填的伺服器」＋三個內部調用缺口。
- **P0：** `will-navigate` 只放行 `app://wolong/*`、`setWindowOpenHandler` deny、權限請求全拒（preload 對所有導航生效，外部頁面拿到 `wolongShell` 即等於拿到內部接口）；橋入口 `download-pack`／`game-delete`／`generals-*` 在主進程邊界用 `isGameId` 複驗；下載暫存檔名改 `randomUUID()`（原本可被 `..\` 帶出 data 目錄，且寫入早於驗包）。
- **P1：** `normalizeServerUrl` 只允許 https 與本機 http，拒帳密／查詢串；下載後複查 `response.url` 同 origin（擋降級與跨主機重定向）；非本機 http 需二次確認；引擎升級前確認框（來源主機＋新摘要前 12 位），新增 `wolong:engine-rollback` 與設定頁「回到隨程式附帶」。
- **P2-5 與回歸：** HTML 響應加 CSP。首版寫 `connect-src 'self'`，把章節資源的 `blob:` fetch 一起擋掉 → 單機版「選章節→確定軍師→載入遊戲」報 `遊戲無法啟動。Failed to fetch`（`web/src/boot.js` 的 catch）。改 `connect-src 'self' blob:` 後恢復；外站仍被擋。
- **驗證：** `scripts-tmp/verify-shell-security.mjs`（一次性、未入庫）25 項（位址策略 8／CSP 8／真實殼 9）；殼 UI 回歸全綠；dev Electron 走完 新遊戲→第1章→確定軍師 進入大地圖、`consoleErrors` 0；打包 exe `blob:` fetch 200。zip `272,997,887`／`6624988f…` 已覆蓋 Release asset。
- **教訓：** CSP 收緊必須跑「進遊戲」這條最長路徑，只看首頁與 registry 不夠。
- **未做：** `sandbox:true`（需把 `savesadapter.cjs` 打包進 preload bundle）；引擎升級無「已知良好摘要」白名單（只有確認框＋可回滾）。

### 6. 文件整理（本輪）

只改 `AGENTS.md`（長期事實／命令／架構／坑點）與本頁（批次與缺口）；早期批次合併為下表，未重跑產品或巡檢生產。

### 7. 單機版開場：二次載入到片尾、人物 GIF 永久循環、刷新從頭播（`cd2bade`，已上線）

- **需求（用戶 m1197 定案）：** 二次載入不播背景過場、直接到最終，但人物動畫任何時候都在動；右上「重新播放」從頭播動畫與音樂。用戶 m1206：「你可以WEB端和單機版同步，保持一致」→ 本次一併部署網頁版。
- **改動：** 恢復 `intro.seen` 旗標（殼存 SQLite `app_state.intro.seen`／網頁存 `sessionStorage`）→ 二次載入走 `finish()` 直接片尾；人物圖統一 `characterSrc()`＝GIF（僅 `prefers-reduced-motion` 用靜帧），`begin()`／`showFinished()`／mount 初始都用它；`replay` 改「先清旗標再 reload」（殼新增 `wolong:intro-forget`，網頁 `sessionStorage.removeItem`）；`standalone/main.js` 恢復 `intro-seen`／`mark-seen` IPC 並加 `autoplayPolicy:'no-user-gesture-required'`；`preload.cjs` 的 `intro` 橋＝`{seen, markSeen, forget}`。
- **失敗嘗試：** 中途版 `23b919e` 把旗標整個刪掉＝每次啟動都播，與 m1197「二次載入直接到最終」不符，已由 `cd2bade` 推翻。「人物不動」的根因不是 GIF（檔內 `NETSCAPE2.0 loop=0` 本就無限循環），而是舊 `seen` 分支把 `character.src` 換成靜態 `character-aligned-still.png`。
- **驗證：** `scripts-tmp/verify-intro-replay.mjs`（一次性）二次啟動 `phase=idle/time=31.55/character=.gif`；點「重新播放」→ `phase=intro/time≈3.48/playing=true/muted=false`；跳過與展示後仍 `.gif`。殼安全 25 項、武將編輯 UI 回歸全綠。
- **上線（網頁同步）：** 靜態 `1b06d72f…`（sourceTree `30d71545…`、1478 檔／117.32 MiB）、編輯器 `water-cd2bade`（image `9020dcdb…`）；`STATIC_PATH_PREFIX` 與 nginx 唯一 digest 塊同值、`dist` 用 `rsync -a --delete` 覆蓋。驗證：`static-release.json` sha＝`1b06d72f…`、editor `/` 200、`/api/session` 401、player `/` 200、registry 仍 `generation 7`／1.6、容器 `started`+`distribution-idle`、線上 `intro/app.js` 含 `characterSrc()`。
- **單機重打：** 從 VPS `tar` 回 `dist` 覆蓋本機（本機 autocrlf 會使 digest 對不上線上），`build_standalone_release --with-packs --zip` → `programDigest 1b06d72f…`、1564 檔、zip `272,999,068` 位元組／sha256 `f263599b…`，`gh release upload --clobber` 已覆蓋 asset；打包 exe 冒煙 `/index.html` 200、intro 取到 `wolong_sleeves_aligned.gif`、zip 內 `connect-src 'self' blob:`。
- **備份：** `publication.env.bak-20261210T035839Z`、`.env.bak-20261210T035839Z`、`dragon-editor.conf.bak-20261210T035839Z`。

## 近期已上線（保留可複用結論）

| 批次 | 結論 |
| --- | --- |
| 開場跳過與第二次啟動（`4bfa09c`） | `finish()` 直接 `releaseMenu()` 這條修正保留（原本靠下一幀 rAF，跳過後選單永不出現）。「殼內記 `intro.seen` 跳過開場」在 m1149／m1151 被推翻、m1197 又定案回來：**二次載入到片尾、人物 GIF 永循環、刷新從頭播**（第 7 條，`cd2bade` 已上線）。 |
| 單機首頁／設定頁與靜態同步（`6c58bb0`） | 單機首頁＝網頁首頁（書法開場＋地圖＋通知＋本機劇本下拉），右上齒輪進設定（伺服器／遊戲列表／武將編輯）；殼分支以 `globalThis.wolongShell` 門控，網頁行為不變。 |
| 靜態重新部署與編輯器重建（`f6c770d`） | 編輯器起不來的兩個真因：`trialweb.txt` 未重建 → `INSTALLED_PROGRAM_INVALID`；主機 checkout 檔案 `600` → 容器 EACCES（已在 `Dockerfile.publication` 加 `chmod -R a+rX /app`）。 |
| 開場至標題（`57b84af`） | 音樂就緒≠選單可操作：首頁沿用中央載入提示，直到「新遊戲：是／否」繪妥並綁定輸入。 |
| 標題讀檔（`e2dc5de`／`8c9ae08`／`c360ab7`） | 只預檢有相符本機記錄的章；存檔已捕獲不代表地圖已裝配，遮罩保留到進局；1.3 首末章准入 21→2 次、`/file` 280→157 次。 |

## 未收斂與下一步

- 武將「字」：466 條定義全空，填字後再發會換 releaseId、廢線上存檔，須重新確認。
- `sandbox:true`、引擎升級白名單（見上）；`server/available-library.txt` 仍列 `kao/149.png`。
- `tools/verify_general_library.mjs:61` 既有失敗（HEAD 原樣亦紅），與本輪無關，未修。
- 本地 `standalone/data/wolong.db` 本輪已刪（原為「測試劇本 1.7」開發庫，與線上不一致）；要本地開發庫就用 `importPack` 從 `/play-api/v1/package` 導出的包重建，或跑 `standalone/tools/seed-dev.mjs`（僅支援 v1 單 runtime 目錄）。
- 舊 `dist.before-*`／`dist.failed-*` 仍佔盤（每個約 139M），清理需另行批准。
- 舊測試債務：`tools/verify_startmenu_loading_browser.mjs` 未選正式遊戲便等軍師輸入而逾時；`tools/verify_editor_shell.mjs` 仍有帳戶頁舊表格斷言。接續時改夾具走現行入口，保留 410 拒寫檢查，不恢復內置遊戲。

## 歷史收據與相容錨點

本輪整理前的完整日誌（含 FORMAL-ONLY 與 GAMEBAR）可用 `git show 02ca1f4:docs/checkpoint-journal.md` 查閱。分層地圖、§195–231、章世界交接可用同一路徑分別查 `53aa07d`、`22b287b`、`b3a7101`；無法恢復的條目見[收據缺口](historical-receipts.md)。以下保留舊連結落點。

<a id="184-d2-c实现溢出旁表2bd9排空用户批c本地验证未push"></a><a id="186-d2-event-64p0p1隔离审计与一次性决策包未实施未push"></a>
<a id="79-sea-ground-1全幅海域基底与地面轮廓"></a><a id="80-atomic-catalog-1单格素材库与单层分类"></a><a id="81-atomic-preview-2分类更正植被核对与32px预览"></a><a id="82-atomic-spring-neutral-3固定春季与中立据点素材"></a><a id="84-map-space-4地图优先布局与对象右键菜单"></a><a id="85-map-space-5紧凑布局与原始比例"></a><a id="87-map-pan-lock-1地图拖动锁定切换"></a><a id="88-city-group-1四套配方与放置接缝待确认"></a><a id="89-city-group-preview-1据点组只读素材展示"></a>
[§73–194 地圖工作台與事件調度](checkpoint-journal-archive-73-194.md)。

<a id="37-前端架构决策编辑器采用-element-plus-默认主题与组件"></a><a id="49-共享头像文件及资产id数字重编号"></a>
[§37 預設主題決策](checkpoint-journal-archive-through-72.md#37-前端架构决策编辑器采用-element-plus-默认主题与组件)；[§49 頭像身份決策](checkpoint-journal-archive-through-72.md#49-共享头像文件及资产id数字重编号)。

<a id="10-014发布整理"></a><a id="11-015发布整理"></a><a id="6-render-layers-1测量脏层灾害播放器及断链整理"></a><a id="5-当前时钟系统逆向与重构本地完成"></a><a id="6-发布主线阻塞与下一步"></a><a id="8-用户指定五档提速"></a><a id="9-battle-text-reflow-1战术双方对白自动折行"></a><a id="10-录像反馈后的战略性能修复"></a><a id="11-编辑器vps部署前只读盘点"></a><a id="12-受限编辑器容器部署"></a><a id="13-固定库刷新与私有trial接续"></a><a id="16-当前版本资源门部署与只读巡检补强"></a><a id="19-后台框架壳editor-ui-1"></a><a id="20-账户管理组件化editor-ui-2"></a><a id="21-草稿与章节组件化editor-ui-3"></a><a id="22-阶段任务与结构展示editor-ui-4"></a><a id="23-只读素材库组件化editor-ui-5"></a><a id="30-上架限制与删除追踪组件化editor-ui-12"></a><a id="32-固定库身份合同授权修复与目标闭合editor-ui-14"></a><a id="33-后台迁移提交推送与受限上线"></a>
[§5–33 時鐘、表現、早期部署與 Vue 工作台](checkpoint-journal-archive-through-72.md)。
