# 《臥龍傳》單機版（Electron 綠色解壓包）

把 `web-port` 的 B/S 玩家端改造成**完全脫離後端**的桌面單機遊戲：引擎樹、遊戲內容、存檔全部落在
程式同目錄的單一 SQLite 庫，網路只由主進程對外。

本目錄只放桌面殼與它的資料層；遊戲規則、渲染、`web/src/game/**` 一行都沒有複製過來。

## 五分鐘上手（綠色包）

1. 解壓 `wolong-0.1.0.zip` 到任意可寫目錄（`data/` 會建在 exe 同層，需可寫）。
2. 雙擊 `wolong.exe` → 開在「我的遊戲庫」。
3. 匯入遊戲：點「匯入遊戲包」，選解壓目錄裡的 `臥龍傳-測試劇本-1.7.wolongpack`
   （沒有伺服器也能玩；這是隨包的測試劇本，19 章 173 資源）。
4. 列表出現「臥龍傳·測試劇本 1.7」→ 點「開始遊戲」。
5. 想試網路安裝：在「伺服器位址」填實作 `/play-api/v1/{engine,registry,package,object}` 的位址
   （`http://` 會顯示明碼警告），重新整理後用「從伺服器安裝」；本機可用
   `node tools/mock-server.mjs --port=8940 --packages=build/mock-packages` 當後端。

升級遊戲＝同一款遊戲直接升到伺服器最新版，會清除該遊戲的全部存檔（只提示不清單），
本機武將修改保留；升級引擎按檔案 sha256 增量下載，重啟生效，並保留上一版。

## 現狀（按里程碑）

| 階段 | 狀態 | 驗證 |
| --- | --- | --- |
| M0 殼：`app://` 協定、標準邊框視窗、最大化、F11 全屏、資料目錄可寫性 | 完成 | `tools/verify-sqlite.mjs`；`WOLONG_SMOKE=1` 煙霧 |
| M1 內容：引擎樹／發佈入 SQLite、`/play-api/v1/*` 本地等價物（無票、留摘要） | 完成 | `tools/verify-content.mjs`（真客戶端全鏈路）；Electron 章節窗截圖 |
| M2 存檔：IndexedDB → SQLite（同步 IPC），保留 `.sav` 匯入匯出 | 完成 | `node --test tools/verify-saves.mjs`（4/4）；Electron 內真 `gamesavestore` 寫讀刪全通 |
| M3 匯入／下載：`.wolongpack`、整包下載、升級清存檔 | 完成 | `node --test tools/verify-pack.mjs`（3/3）；Electron 內整包下載入庫 |
| M4 引擎增量升級、relaunch、版本資訊 | 完成 | `node --test tools/verify-engine.mjs`（2/2）；Electron 內 1478 檔 4.46s、digest 與 dist 一致 |
| M5 設定模組（我的遊戲庫、武將編輯器、伺服器位址、檢查更新） | 完成（UI 待人工過一次） | `shell/library.*` + IPC 全通：清單／下載／武將存改恢復 |
| M6 裝配後 `55A6` 評重算、`RELEASES.md`／雙摘要打包清單 | 完成 | 讀檔時機已接線；`tools/build_standalone_release.mjs --no-runtime` 產出 1507 檔清單 |

## 已定案（不再逐次詢問）

- Electron 45.x、Win10 1903+ / x64、**綠色解壓包**、無安裝器、不簽名、殼不自升級（重下綠色包）。
- 單一 SQLite 庫 `data/wolong.db`，**不可寫就拒絕啟動**，不降級到 AppData。
  `userData`／`sessionData` 也一併指向 `data/shell`，否則 Chromium 仍會寫 `%APPDATA%`。
- 引擎樹以 `app://` 自訂協定提供，開啟 `standard + secure + supportFetchAPI`，**不監聽任何埠**。
- 引擎以 `static-release.json` 的 sha256（`programDigest`）識別，與線上部署同一個算法；
  多版本並存，`is_current` 只有一筆（保留上一版供回退）。
- 發佈內容不可變：`(gameId, releaseId)` 一旦入庫，內容不同即拒絕覆寫；同 ordinal 換 releaseId 才是升級。
- 逐 blob 驗 sha256：庫裡的 blob 被改壞會回 `RUNTIME_CORRUPT`，不會靜默餵給引擎。
- 共用資源（`kao/*.png` 等）隨引擎樹附帶、不重複放進發佈包；匯入時仍逐檔驗摘要。
- 視窗用系統標準邊框（最大化／還原／拖動由系統提供），F11 切換全屏由主進程攔截
  （遊戲本身不使用任何 F 鍵，全倉核對過）。

## 依賴與環境坑

```
cd standalone
npm install                       # electron 45.6.1 + playwright
```

- **Electron 二進位必須走鏡像**，直連 GitHub 會掛死：
  `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/ node node_modules/electron/install.js`
- `npm install` 成功不代表二進位下載成功；確認 `node_modules/electron/dist/electron.exe` 存在。
- `node:sqlite` 在 Electron 主進程可用（Electron 45.6.1 / Node 24.23.0 實測 BLOB 往返一致），
  因此沒有 `sql.js`／`better-sqlite3` 這一層 fallback。
- **改了 `web/src/**` 必須重建 `dist/`**（`node tools/prepare_deploy.mjs`），殼讀的是 `dist/` 這份
  產物；否則殼裡跑的是舊引擎（本輪就因此踩過一次）。

## 網頁版與單機版的分岔（唯一一處共用程式改動）

`web/src/player/playerclient.js` 與 `playerstatic.js` 原本寫死 `https:` origin。桌面殼在同一個
origin 提供同一套端點，因此改成：

```js
allowedSchemes()  // 頁面本身是 app: 時只接受 app:，其餘一律只接受 https:
canonicalOrigin() // 非 special scheme 的 URL.origin 是 'null'，改用「協定＋主機」比相等
```

這不是可配置白名單，也沒有放寬「origin 必須等於自身標準形式」這個條件；網頁部署仍只有 https。

## 匯入與引擎升級

- `.wolongpack` = 單檔 SQLite（`store/pack.mjs`），裝一款遊戲的發佈內容；**所有位元組都隨包帶上**，
  包括原本落在引擎樹的共用 kao 圖，因此匯入端不需要程式樹。`readPack` 逐 blob 驗 sha256，
  任何一片不符就整包拒絕（不做「部分可用」）。
- 兩條入口都走 `store/importer.mjs`：本機檔案（main 的原生對話框）與服務端下載（`net/packageclient.mjs`）。
  入庫 + 升級清存檔在同一個交易裡；同 `(game, releaseId)` 重複匯入只驗不改；比已安裝版本舊的包直接拒絕（不回退）。
- 升級＝同遊戲直接換最新版，清該遊戲全部存檔（`save_catalog` + `save_record`），不備份、不列清單；
  武將覆蓋層保留（原值在不可變 blob 裡）。
- 引擎升級（`store/engineupgrade.mjs`）：清單就是 `static-release.json` 的**原始位元組**，
  digest 由客戶端自己算（與線上 programDigest、`importProgramTree` 同一算法），逐檔比 sha256，
  已存在的物件直接重用。舊版本留在 `program` 表（可回退），`is_current` 只有一筆。
  引擎改動要重啟才生效（`wolong:relaunch`）；庫裡有 `is_current` 時殼只讀庫、否則讀隨包的 `program/`。

## 武將覆蓋層

改的是遊戲武將檔案而不是存檔，鍵 `(gameId, generalId)`（generalId 自帶 `<gameId>#` 前綴，跨遊戲唯一），
只影響之後的新開局；「恢復原始檔案」＝刪除覆蓋行。範圍 0..255（武力／統率／政治）與 0..15（攻城／野戰／水戰）。
preload 在頁面載入時同步取一份扁平表，引擎在裝配完成後套用（`web/src/main.js` 的單機版分支），
因此**改完武將要重新載入頁面或重啟**才會生效。同一分支把 55A6 評重算的時機擴到讀檔後
（葉本身 `slot 0..126` 與 `attr>=0x80` 條件不變），屬單機版產品決定。

## 伺服器端點（正式站已上線）

單機版需要的三條路，掛在玩家服務同一個 origin（`vps/standalone.mjs`，nginx 不需另加規則）：

| 端點 | 內容 |
| --- | --- |
| `GET /play-api/v1/engine` | `dist/static-release.json` 原始位元組；`x-wolong-engine-digest`＝其 sha256，`x-wolong-published-at`＝發佈檔時間 |
| `GET /play-api/v1/object?sha256=` | 只放行清單白名單內的引擎檔案，逐位元組驗摘要；白名單外一律 404 |
| `GET /play-api/v1/package?game=` | 把在架當前發佈現打成 `.wolongpack`（runtime v1 用根 `resources`；v2 逐章讀 `indexes[i]`，role 加章前綴避免撞主鍵），按 (game, release) 快取 |

沒有准入票，但每個位元組都按宣告的 sha256/byteLength 驗過才送出，客戶端再逐 blob 覆驗一次。
包格式 DDL 在 `reader/wolongpackformat.js`，殼（`store/pack.mjs`）與服務端共用同一份。

驗證：`node tools/verify_standalone_endpoints.mjs`（本機 dev 發佈桶 + 真 player-server，19 項）、
`node tools/verify-live-server.mjs`（對 https://dragon.720108.xyz 走完下載→入庫→開局裝配）。

## 不帶編輯器

單機版只用玩家端程式：打包時把淘汰的瀏覽器內編輯器從程式樹剝離
（`program/src/editor/`、`program/src/tools/contenteditor.js`、`program/src/tools/editorpage.js`），
並在打包腳本裡掃描剩餘檔案是否還引用它們，有殘留就讓打包失敗。
`static-release.json` 保持原樣，`programDigest` 仍等於線上引擎身分（`stripped` 記在發佈清單）。
webserver／`editor-ui/`／`server/` 本來就不進包。

## 首頁與設定

殼啟動載入玩家端 `index.html`（＝網頁版首頁：書法開場、音樂、說明、通知、本地已裝劇本下拉），
右側圓形按鈕在殼內改成齒輪（`aria-label=設定`）跳到 `/shell/library.html`。

設定頁三個 TAB：

- **伺服器**：位址輸入 + 保存（只存位址）+ 連接（用輸入框的值試連，成功顯示「伺服器連接成功」，
  失敗顯示「伺服器連接失敗，請輸入正確的地址」）。
- **遊戲列表**：狀態 = 已安裝／未安裝／可升級；操作列未安裝→下載、已安裝且有新版→升級版本，
  另有開始遊戲、武將編輯；工具列可匯入本機 `.wolongpack`。
- **武將編輯**：選已下載遊戲 → 載入 → 表格（武力/統率/政治 0..255、攻城/野戰/水戰 0..15），
  列內 編輯／保存／取消，另有「恢復原始」。修改只影響之後的新開局。

包根另放當前上架 `.wolongpack`，首次啟動（`game` 表為空）自動匯入，所以單機版開箱就有劇本可玩。
殼內**完全不使用瀏覽器儲存**：開場的 sessionStorage 標記只在網頁版生效。

## 武將編輯（與編輯器武將管理對齊）

- 列：頭像／姓名／字／號／被俘自盡／攻城／野戰／水戰／武力／統率／政治／操作；**姓名不可改**（原版名將姓名屬不可變內容）。
- 頭像庫：隨引擎樹的 `kao/*.png`（621 張，0..620），列表頁直接取 `/kao/<id>.png`；引擎下載過就從 `program_file` 列。
- 覆蓋層 `general_override` 自 v5 起含 `zi/hao/portrait_id/portrait_key/suicide`；可空＝繼承章節原值，恢復原始＝刪行。
- 裝配時由 `web/src/main.js` 的殼分支套用：能力、字、號、頭像（`portraitKey`，≤255 同時寫回原生 byte）、`attr` bit4（自盡旗標）。
- 字目前不在發佈資料（章節 JSON 只有 `name`/`hao`），欄位已預留，遊戲內暫時不會顯示。

## 我的遊戲庫（殼自己的頁面）

`shell/library.html|js|css` 由 `contentserver` 的 `/shell/` 前綴提供，不進程式樹、不影響 programDigest。
內容：應用／引擎版本 + 檢查更新（自動 relaunch）、伺服器位址（http 會顯示明碼警告）、
遊戲列表（伺服器版本／本機版本／狀態／開始遊戲／更新）、匯入遊戲包、武將編輯器。

## `.sav` 備份頁在殼內

`web/saves.html`（`src/tools/savemanager.js`）原本直接 `createGameSaveStore({getIndexedDB})`，
在殼裡會繞過 SQLite 寫進 Chromium IndexedDB。現在它走共用選擇點 `openPlayerSaveStore(gameId)`
（`src/player/saveadapter.js`），並與正式入口同一組 `mapExtent: true`／非退場勢力參數——
少了這兩個參數，單格擴展（grid）發佈在備份頁會載不進來。

驗證：`node tools/verify-sav-exchange.mjs`（開新局存檔 → 備份頁匯出 → 匯入新槽）。

## 應用圖示（原版羽扇）

`assets/wolong.ico`（16/24/32/48/64/128/256 多尺寸）與 `assets/wolong-256.png` 由
`python tools/build-icon.py` 產生，素材與**網頁版 favicon 完全同一份原版圖**：
`web/grf/ui/tool_ico1.png`（原版頂欄工具列圖集）裡羽扇的 6 個色階索引 {2,4,5,6,7,8}，
取樣方式沿用 `web-port/tools/extract_favicon.py`。

- 原生扇面 28×22；整數倍放大用 NEAREST 保住像素邊，非整數倍（16/24/48）用 LANCZOS 縮小。
- 深色外描邊在**目標解析度**才畫（≤48 用 1px、更大用 2px），避免 8 倍放大時描邊跟著變粗。
- 三處一起換：`main.js` 的 `BrowserWindow({ icon })`（視窗／工作列）、打包時用 `rcedit`
  寫入 `wolong.exe` 的 RT_GROUP_ICON 與版本字串（檔案總管所見）、`shell/library.html` 的 favicon。
- `KI.EXE` 本身是純 DOS MZ（`e_lfanew` 越界，無 PE/NE 資源段），原版沒有 Windows 圖示資源可抽；
  `ICONGRF.DAT` 是 1493 個 16×16 單色 UI 字符，也不是應用圖示。原版可用作圖示的素材就是這隻羽扇。
- 打包多一個 devDependency `rcedit`：只用來寫執行檔圖示與版本字串，清單摘要仍全部是 `node:crypto`。
- 重建：改 `tools/build-icon.py` → `python tools/build-icon.py` → 再跑一次打包。

## 存檔

存檔仍然是 `web/src/core/gamesavestore.js` 那一份 format 3 實作（目錄與正文同交易、
逐次 `writeRevision`、摘要比對、CAS 刪除），單機版只換掉「交易引擎」：

- `gamesavestore` 新增可選 `createTransaction`；不傳時走原本的 IndexedDB 路徑（網頁版未變）。
- `web/src/player/saveadapter.js` 是唯一的後端選擇點：有 `globalThis.wolongShell.saves`
  就用殼的同步 SQLite 交易，否則用 IndexedDB。三個 `createGameSaveStore` 呼叫點與標題讀檔列表
  （`readLocalSaveCatalogs`）都收斂到這裡。
- `standalone/savesadapter.cjs` 把 `transaction(mode, action)` 轉成同步 IPC；
  `store/saves.mjs` 在主進程用同一個 `BEGIN IMMEDIATE … COMMIT` 包住整批請、把鍵映射到
  `save_catalog` / `save_record` / `save_meta`。action 拋錯就 `ROLLBACK`，不留半批。
- 鍵的語意仍由 codec 決定（`game:<gameId>:catalog-v3` / `game:<gameId>:record:<slot>`），
  主進程只解析鍵，不重算摘要、不補欄位、不自行判斷可否覆寫。
- 視窗關閉或渲染進程消失會回滾未結束的交易；本機把正文改壞會在建檔摘要比對時被拒。

preload 需要 `require('./savesadapter.cjs')`，因此 `sandbox: false`（`nodeIntegration` 仍關、
`contextIsolation` 仍開，只暴露存檔橋）。

## 殼內列表驗證

`node tools/verify-library-ui.mjs`：複製 dev 庫到臨時目錄並偽造成「本機 1.3、伺服器 1.4」，
在殼裡真實走完兩條流程——升級（確認文案 → 進度條 → 成功提示 → 自動關窗 → 列表版本刷新）
與刪除（確認 → 列回到「未安裝／下載」→ 資料庫 game=0）。跑完刪掉臨時庫，不碰使用者資料。

## 殼內規則接線驗證

`node tools/verify-shell-rating.mjs`：用 dev 庫複本在殼裡開新局 → 存檔（走 SQLite 存檔橋）→ 讀檔，
兩次裝配各驗一次「`battle_rating` 等於 55A6 重算值」。用哨兵法（先把活動武將寫成 `0x5A` 再重算）
確保驗到的是「裝配後真的跑過重算」，而不是照抄存檔舊值；範圍含 `attr>=0x80` 的全部活動武將
（排除 G127），對應單機版「裝配後重算」這條產品決定。

### 端到端（下載到開局）

`node tools/verify-download-run.mjs`：開一個本機 mock 後端（另一進程）→ 全新資料目錄 →
設定伺服器位址 → 讀伺服器目錄 → 下載整包 → 匯入（逐 blob 驗 sha256）→ 開新局；
要求裝配出 128 名武將、195 據點、16 勢力且無 console 錯誤。這條路就是使用者按
「從伺服器安裝 → 開始遊戲」走的那條。

## 資料庫

`store/schema.mjs` 是唯一綱要來源，`PRAGMA user_version` 記錄版本，只往前加：

- `object(sha256)`：所有位元組（引擎檔與發佈資源共用，跨版本去重）。
- `program` / `program_file`：引擎版本與其檔案清單（路徑 → sha256）。
- `game` / `release` / `release_resource` / `release_chapter`：發佈內容與其章節目錄。
- `import_log` / `app_state`：匯入收據與目錄代次（`content.generation` / `content.digest`）。

## 開發／驗證

```bash
# 引擎樹 + 一份真實發佈 入庫（開發用；正式流程是 .wolongpack 匯入）
node tools/seed-dev.mjs                       # → standalone/data/wolong.db

# 內容層驗收（純 Node，不需要 Electron）：真客戶端跑 registry→admit→manifest→chapter→asset
node tools/verify-content.mjs

# 存檔層驗收（純 Node）：真 gamesavestore 跑 SQLite 後端，含回滾與篡改偵測
node --test tools/verify-saves.mjs

# 殼煙霧：視窗能力、F11、renderer origin、本地 /play-api
WOLONG_SMOKE=1 ./node_modules/electron/dist/electron.exe main.js

# 正式入口（跳過標題選單）＋驅動與截圖
WOLONG_SMOKE=1 WOLONG_SMOKE_GAME=<gameId> WOLONG_SMOKE_WAIT=6000 \
  WOLONG_SMOKE_EVAL="(async()=>{document.querySelector('#start-opening')?.click();await new Promise(r=>setTimeout(r,2500));document.querySelector('#skip-button')?.click();await new Promise(r=>setTimeout(r,3500));return 'ok'})()" \
  WOLONG_SMOKE_CLICK=470,334 WOLONG_SMOKE_CLICK_WAIT=9000 \
  WOLONG_SMOKE_SHOT=<path>.png \
  ./node_modules/electron/dist/electron.exe main.js
```

測試資料：`.dragon-analysis/basemaps-dev-store/distribution/artifacts/8c05e6a0-f9ed-4be2-b25a-dd6c57ac4bce/1.7/79f5fd86-6c3f-45ba-8a64-7fec0ae3a74e/`
（173 資源、19 章、3.3M）。**不得**讀寫 `E:/Dragon/Dragon/SAVE.DAT` 或使用者存檔。
