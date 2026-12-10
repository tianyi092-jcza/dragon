# 單機版發佈紀錄

`releases/<版本>.json` 由 `node tools/build_standalone_release.mjs` 產生，是唯一的機械清單；
本檔案只寫「哪個版本改了什麼、怎麼驗的」，不重複清單內容。

清單欄位：`version`、`createdAt`、`programDigest`（引擎樹 identity，等於 `dist/static-release.json`
的 sha256）、`files[]`（`path`／`byteLength`／`md5`／`sha256` 雙摘要）、`includesRuntime`、
`runtimeFiles`；加 `--zip` 時多一個 `zip`（整包大小與雙摘要）。

## 未發佈

目前沒有對外版本。`build/wolong-<版本>/` 與 `releases/<版本>.json` 是本機驗證產物，
`releases/*.zip` 在 `.gitignore` 內，不進版控。

## 0.1.0

- **殼安全加固（P0+P1+P2）：** ①`will-navigate` 只放行 `app://wolong/*`、`setWindowOpenHandler` 一律 deny、權限請求全拒（preload 對所有導航生效，外部頁面拿到 `wolongShell` 等於拿到內部接口）；②橋上 `download-pack`／`game-delete`／`generals-*` 在主進程邊界用 `isGameId` 再驗，下載暫存檔名改 `randomUUID()`（原本把 `gameId` 拼進路徑＝可寫到 data 目錄外）；③`normalizeServerUrl` 只允許 https 與本機 http（localhost／127.0.0.1／::1），拒帳密與查詢串，下載後複查 `response.url` 必須同 origin（擋 https→http 與跨主機重定向），非本機 http 需二次確認；④引擎升級前彈確認框（來源主機＋新摘要前 12 位＋目前版本），新增「回到隨程式附帶」一鍵回滾；⑤`app://` 的 HTML 響應加 CSP（`connect-src 'self'`，`blob:` 只給圖／音），惡意內容就算跑起來也帶不走資料。回歸：`scripts-tmp/verify-shell-security.mjs` 25 項（位址策略 8、CSP 8、真實殼 9）＋殼 UI 全綠＋`formalGame` 進遊戲 consoleErrors 0。
- **迴歸修復（同日）：** 上一版 CSP 寫成 `connect-src 'self'`，把章節資源的 `blob:` 取用一起擋掉 → 玩家「選章節→確定軍師→載入遊戲」時報 `遊戲無法啟動。Failed to fetch`（`web/src/boot.js` 的 catch）。已改為 `connect-src 'self' blob:`（外站仍被擋，`blob:` 由本頁建立、同源，不存在外傳面）。實測：dev Electron 走完 `新遊戲→第1章→確定軍師` 進入大地圖、`consoleErrors` 0；打包 exe 內 `blob:` fetch 200。zip 重打 `272,997,887` 位元組、sha256 `6624988f…`，Release asset 已覆蓋。
- **開場（用戶 m1149／m1151）：** 每次啟動都完整播開場（動畫＋音樂），右上「重新播放」從頭播；人物圖一律用循環 GIF（`prefers-reduced-motion` 除外），跳過與回標題都不再換成靜態圖。殼內已移除 `intro.seen` 旗標與相關 IPC，並設 `autoplayPolicy: 'no-user-gesture-required'`。驗證：`scripts-tmp/verify-intro-replay.mjs`（首啟／跳過／刷新／二次啟動皆 `phase=intro`＋`playing=true`＋`.gif`）。
- **開場動畫（與網頁版同一份引擎）：** 二次載入不再播背景過場、直接到片尾（殼把「看過」記在 `data/wolong.db` 的 `app_state.intro.seen`，網頁版仍用 `sessionStorage`），但人物動畫任何時候都在動——人物圖一律用循環 GIF（`NETSCAPE2.0 loop=0`），只有系統偏好減弱動態時才退回靜態圖；右上「重新播放」改為先清旗標再重載，必定從頭播動畫與音樂（殼新增 `wolong:intro-forget`）。`webPreferences` 加 `autoplayPolicy: 'no-user-gesture-required'`，避免自動播放被擋停在「開始播放」。回歸：二次啟動 `idle/31.55s/.gif`、點重播 `intro/3.48s/playing`、跳過後仍 `.gif`。
- **包內容：** 解壓目錄根多一份 `使用说明.txt`（解壓／啟動／存檔位置／設定頁／右鍵回退）。zip 改用 `tools/make_zip.py`（Python `zipfile`）寫入，修正 Windows `tar.exe` 把非 ASCII 檔名按 ANSI 碼頁寫入卻置 UTF-8 標誌、導致解壓亂碼的問題。
- **頭像：** 後生成頭像 `150..620` 按「中心 90%＋左右各 10%、下 20%、上 0 → 92×92 → 128」重製，空佔位 `149` 刪除（共用庫 620 張）；隨包換成 `臥龍傳-重構-1.6.wolongpack`（`releaseId e0292c29…`），`programDigest` 隨靜態釋出換為 `49e2042d…`。（開發中）

範圍：M0–M4 完成，M5 設定頁與武將覆蓋層接線完成，M6 評重算時機與打包工具完成。

- 殼：Electron 45、`app://wolong` 自訂協定、無監聽埠、單一 `data/wolong.db`、F11 全屏、最大化。
- 內容：引擎樹與遊戲發佈全進 SQLite；`/play-api/v1/*` 本地等價物（無票、保留全部摘要校驗）。
- 存檔：`gamesavestore` 換交易後端（同步 IPC → SQLite），網頁 IndexedDB 路徑未動。
- 匯入：`.wolongpack` 單檔包，本機檔案（原生對話框）與服務端整包下載兩條入口，升級清該遊戲存檔。
- 引擎：按檔案 sha256 增量升級、保留上一版、重啟生效、版本號顯示 digest 前 12 位與發佈時間。
- 武將：`(gameId, generalId)` 覆蓋層，只影響新開局；恢復 = 刪覆蓋行。
- 首頁＝玩家端 `index.html`（書法開場＋本地劇本下拉），右側圓形按鈕改成齒輪進「設定」；設定頁＝伺服器／遊戲列表／武將編輯三 TAB，「連接」只回連線結果（成功／請輸入正確的地址）。
- 隨包劇本：包根放當前上架 `.wolongpack`，首次啟動（`game` 表為空）自動匯入。
- 殼內零瀏覽器儲存：開場的 sessionStorage 標記在殼內不讀不寫；實測 sessionStorage／localStorage 空、`indexedDB.databases()=[]`。
- 不帶編輯器：打包時剝離 `program/src/editor/`、`src/tools/contenteditor.js`、`src/tools/editorpage.js`（淘汰的瀏覽器內編輯器，玩家端零引用）；`static-release.json` 不動，programDigest 仍等於線上引擎身分，清單記在 `stripped`。
- 遊戲列表操作列（12-08 晚）：已安装行只留「刪除」（連同該遊戲存檔與武將修改一起刪除，共用引擎 blob 不动）；
  伺服器版本比本機新時追加「升級」，先彈窗提醒會丟失進度與武將屬性，確認後走進度條（下載→入庫→完成），
  成功文案停留約 1.2 秒自動關窗並刷新本機版本號。版本方向按 ordinal 逐段比較（本地更新時顯示「已安裝（版本較新）」）。
- 圖示：原版羽扇（`web/grf/ui/tool_ico1.png`，與網頁 favicon 同源）做成多尺寸 ICO，`wolong.exe` 檔案圖示（rcedit）、視窗圖示與殼頁面 favicon 三處一致。
- 武將編輯列表（12-08 深夜）：頭像統一 48×48、3px 圓角、行內垂直居中；編輯態「更換」改成蓋在頭像上（水平居中、底部對齊）；「被俘自盡」列名改為「勢力被滅被俘」，並與其後的攻城／野戰／水戰／武力／統率／政治一併可雙向排序（首次點擊降序，`▼/▲/⇅` 與 `aria-sort` 同步）；頭像彈窗由 460px 加寬到 648px（+40%）、固定 8 列、每格 52×52 正方形、列間 16px，編號改為壓在圖片右下角的 18×18 正方形（黑底 70% 透明、白字、可容 3 位數）；同日再改：設定頁整頁改亮色主題（白底黑字），頭像彈窗改 **10 列 / 每格 68×68（頭像 64×64）**、卡片 880px，格線左右邊界與標題文字對齊，只出垂直滾動條；列表行高由頭像列決定（48px＋上下 6px 內距＝60px，跨行一致 61px 含邊線），頭像／姓名／數值／操作按鈕在行內全部垂直居中（修掉 td 改 display:flex 導致匿名表格儲存格按基線對齊、以及行盒字體下伸部造成的 3px 上偏）。

驗證（本機，不代表已部署）：

| 項目 | 命令 | 結果 |
| --- | --- | --- |
| 內容層 | `node tools/verify-content.mjs` | 引擎 1477 檔入庫、發佈 173 資源 19 章、真客戶端全鏈路通 |
| 存檔層 | `node --test tools/verify-saves.mjs` | 4/4（回滾、篡改偵測、落盤續存、目錄摘要） |
| 匯入層 | `node --test tools/verify-pack.mjs` | 3/3（建包／冪等／升級清檔／降版拒絕／篡改拒絕／mock 三端點） |
| 引擎升級 | `node --test tools/verify-engine.mjs` | 2/2（首裝全下、重裝零下、改一檔只下一次、不符整批拒絕） |
| 網頁回歸 | `node tools/verify_player_restore_browser.mjs` | 38 checks 通過 |
| `.sav` 匯入匯出 | `node --test tools/verify_game_save_exchange.mjs` | 1/1（20 份真實快照編碼→解碼→導入新庫、20 組負控制） |
| 殼端到端 | `WOLONG_SMOKE=1 … electron main.js` | 章節窗渲染、存檔寫讀刪、整包下載入庫、引擎升級 1478 檔 4.46s |
| 武將編輯 | 殼內實測（dev 庫複本） | 列 = 頭像/姓名/字/號/被俘自盡/攻城/野戰/水戰/武力/統率/政治/操作；621 張頭像可選；保存後 `zi=子義 hao=阿瞞 portraitId=7 suicide=false` 落庫；搜尋框 164px（20ch）；列表高 694/960 自適應 |
| 列表 UI | `node tools/verify-library-ui.mjs` | 偽造本機 1.3 → 列表出現「升級」→ 確認文案含「丟失…進度與武將屬性」→ 進度 2→85→86→100 → 「升級成功…（已清除 0 份存檔、1 項武將修改）」→ 列變 1.4 已安裝只剩「刪除」→ 刪除確認 → 列回到「未安裝／下載」、頁腳 0 款、DB game=0 |
| 武將編輯列表 UI | `WOLONG_SMOKE_URL=/shell/library.html` 驅動真實殼（dev Electron 與打包 exe 各跑一次） | 亮色主題 `body` 底色 `rgb(244,245,247)`／字色 `rgb(29,32,38)`；列表頭像 48×48／圓角 3px／垂直居中偏差 1px；「更換」dx=0 dy=0；首點 `force` 降序（15,15,14,14…）再點升序；首點 `suicide` 首行已勾選；彈窗 **10 列**、卡片 880px、格子 68×68、頭像 64×64、無橫向滾動、格線與標題左右對齊（0px）；編號塊 18×18、白字、`rgba(0,0,0,0.7)`、右下角 dx=0 dy=0、容得下「620」；consoleErrors 0 |
| 綠色包 zip | `node tools/build_standalone_release.mjs --zip`（tar.exe） | 1596 檔 / 475.0 MiB → zip 260 MiB，清單寫入雙摘要 |
| zip 解壓實啟 | `tar.exe -x -f releases/wolong-0.1.0.zip` 到全新目錄 | `isPackaged=true`、`programTreeLoaded=true`、`origin=app://wolong`、載入「我的遊戲庫」、consoleErrors 空、exit 0 |
| zip 內跑遊戲 | 同上，`WOLONG_DATA_DIR` 指向 dev 庫複本 + `WOLONG_SMOKE_GAME` | 標題「臥龍傳」、無 failureCard、consoleErrors 空、exit 0 |
| 下載到開局 | `node tools/verify-download-run.mjs` | mock 三端點 → 設定伺服器 → 下載 3.8MB 整包 → 匯入（173 資源／19 章）→ 開新局 128 武將／195 據點／16 勢力、consoleErrors 空 |
| 真實服務端三端點 | `node tools/verify_standalone_endpoints.mjs` | 19 項：engine 摘要＝dist 清單、object 白名單內命中／外 404、package 產包逐 blob 覆驗後可入庫（v1 與 v2 皆走同一支） |
| 真實伺服器全鏈路 | `node tools/verify-live-server.mjs` | https://dragon.720108.xyz：列目錄→下載 5.67MB 包（1.4／19 章／2335 資源）→入庫→開局裝配（128 武將／195 據點／16 勢力）、consoleErrors 空 |
| 真實引擎升級 | 同一支（`shell.engine.upgrade`） | 1506 檔 141MB 下載後 installed=`34b9cf27…`、source=server、pending=false |
| `.sav` 殼內往返 | `node tools/verify-sav-exchange.mjs` | 開新局→存槽 1（SQLite）→備份頁匯出 524,105B→匯入另存新槽→目錄 1→2、同章節同寫入修訂 |
| 殼首頁 | `WOLONG_SMOKE` 全新資料目錄 | `options=['臥龍傳·重構']`、`app:true`、齒輪 `aria-label=設定`、sessionStorage／localStorage 空、IndexedDB 0、consoleErrors 空 |
| 設定頁 | `WOLONG_SMOKE_URL=/shell/library.html` | 三 TAB、版本「1.4」不重複、連接成功／失敗文案、武將 456 名列（值 7/8/1/2/0/2）、編輯→保存／取消 |
| 55A6 時機 | `node tools/verify-shell-rating.mjs` | 真發布資料開新局→存檔（殼 SQLite 後端 `saved: local`）→讀檔；兩次裝配各 123 名活動武將（attr≥0x80、排除 127）載入值＝哨兵重算值，無不符 |

尚未驗證（缺口，不在本輪宣稱之內）：

- 綠色包只在 Windows 10/11 x64 上驗過；Win10 1903 最低版與其他機器的乾淨環境未實測。
- 「匯入遊戲包」的原生檔案對話框仍需人手點一次（無法自動化），匯入之後的鏈路已自動驗過。
- `tools/verify-shell-rating.mjs` 走的是「本輪新建的存檔」；使用者既有的舊存檔未逐一回歸（同一條 `beginSavedGame` 路徑）。
- 原生檔案對話框的人工流程（無法自動化點擊）。
- `.sav` 在殼內（SQLite 後端）的端到端未單獨跑：編解碼有 `tools/verify_game_save_exchange.mjs`，存檔交易有 `tools/verify-saves.mjs`，兩段之間的接線未串起來測。
- 真實服務端已上線（`/play-api/v1/{engine,object,package}`，2026-12-07，鏡像 `dragon-player:standalone-5242fa4`）；本段只驗到「下載→入庫→開局裝配」，未在真機上長時間遊玩。
