# 檢查點日誌

[專案記憶](../AGENTS.md)維護架構、長期約定與操作命令。本頁記批次經過及驗證邊界；部署狀態是當次收據，不是後續操作授權。

## 2026-12-10｜接見排版、單機升級器與正式發佈

| 交付面 | 最後核對結果 |
| --- | --- |
| 程式 | GitHub `main`：`5bff494`（功能）、`f2332c3`（正式包清單）。玩家、編輯器已部署至 `sadcloud`，編輯器映像 `dragon-editor-publication:ui-5bff494`。 |
| 正式內容 | 《臥龍傳·重構》1.6、19 章，`releaseId=e0292c29-2621-4816-a351-f69c8222832f`。這次換程式，未重發內容或遷移存檔。 |
| 引擎與單機 | 玩家引擎接口、編輯器靜態清單及單機 `programDigest` 一致：`dc1d48da328882386a2fe26db149826e759e1b9e33bb7fdbb53566cdf5e34451`。GitHub Release `standalone-0.1.0` 的 `wolong-0.1.0.zip` 已替換；大小與 SHA 見[正式包清單](../standalone/releases/0.1.0.json)，已對照遠端附件摘要。 |

### 改了什麼、如何定位

- **前置批次**（`f2cfac2`／`debaefb`）：修正中立城擴張，放寬姓名與戰略面板佈局。規則依據見 [NPC 戰略筆記](re-notes-npc-strategy.md)，回歸在 `tools/verify_grid_neutral_expansion.mjs`。該版引擎 `04f439a9…` 已被本次取代。
- **單機升級器**：玩家回報確認後無結果、重啟仍是舊版。檢查發現渲染端與主進程各問一次，第二次取消也會走重啟；檢查更新與版本欄對隨包引擎的判斷也不一致。保留主進程的來源／摘要確認，取消不安裝；下載與校驗回報實際進度，失敗保留原因，入庫成功才提示立即或稍後重啟。涉及 `standalone/main.js`、`preload.cjs`、`shell/library.{html,js}`、`store/engineupgrade.mjs`。這些是確認的程式缺陷，不是對玩家舊機失敗原因的唯一判定。
- **對白**：截圖中的「軍師，戰況有所不利嗎」與「？」是兩個 TALK 片段。先取消接見框按原行強制折行；玩家進一步確認「句內不斷、兩句可分」。共用 `web/src/ui/speechlayout.js`，接入接見、武將／NPC、編成、財政與底部提示；退出提示取消逗號處硬分行。保留彩色姓名、數字字型與擴框後的命中區。戰術 DOM 見 `web/index.html`、`web/src/render/battleview.js`。
- **兩輪本機試包**：第一輪驗整句顯示，但新截圖顯示上框遮住接見插畫。第二輪在 `audienceview.js` 統一預算與進言兩條路徑：上框以下緣定位，下框以上緣定位，保留中央人物。兩輪試包都不是正式引擎身份。

### 失敗、修正與驗證邊界

- 戰術瀏覽器夾具最初找不到 Playwright；改用已安裝的 `standalone/node_modules/playwright`。初次量到頭像 0×0，改等 `decode()`；長句又在兩種視口各溢出 3px，改量實際 DOM 字寬、縮字向下取整。`tools/verify_battle_panel_layout.mjs` 最終在 640×400、1024×768、1920×1080 全部通過。這是戰術面板實測；接見搭邊另由座標測試覆蓋。
- 發佈前 9 項定向回歸通過：`tools/verify_dialog_autowrap.mjs`、`verify_exit_confirm_dialog.mjs`、`verify_battle_dialogue_presentation.mjs`、`standalone/tools/verify-engine.mjs`。升級測試包含隨包檔重用、摘要錯誤拒裝、重開 SQLite 後身份與檔案一致。未在玩家原安裝上重現完整升級。
- VPS 從功能提交重建靜態樹與編輯器映像，保留回退副本，同步 dist、環境 pin 與 nginx 路徑。重啟後曾短暫 502；之後編輯器首頁 200、日誌 `started`／`distribution-idle`，玩家容器 healthy。取回 VPS 的 dist 重打正式 ZIP；清單檢查首次因 Windows 預設 GBK 讀 UTF-8 失敗，改 UTF-8 後通過。隔離目錄解壓執行 EXE，成功讀到 19 章目錄；不等於從選章走完一局。

### 未隨本批處理

- 上輪記錄的內容欠項（武將「字」未填、固定庫清單仍列已移除頭像 149）與既有測試債務未在本批重新核驗；詳見 `git show f2332c3:docs/checkpoint-journal.md`。不因此重發內容或清理生產資料。

## 歷史收據與相容錨點

本輪整理前的完整日誌（含 FORMAL-ONLY 與 GAMEBAR）可用 `git show 02ca1f4:docs/checkpoint-journal.md` 查閱。分層地圖、§195–231、章世界交接可用同一路徑分別查 `53aa07d`、`22b287b`、`b3a7101`；無法恢復的條目見[收據缺口](historical-receipts.md)。以下保留舊連結落點。

<a id="184-d2-c实现溢出旁表2bd9排空用户批c本地验证未push"></a><a id="186-d2-event-64p0p1隔离审计与一次性决策包未实施未push"></a>
<a id="79-sea-ground-1全幅海域基底与地面轮廓"></a><a id="80-atomic-catalog-1单格素材库与单层分类"></a><a id="81-atomic-preview-2分类更正植被核对与32px预览"></a><a id="82-atomic-spring-neutral-3固定春季与中立据点素材"></a><a id="84-map-space-4地图优先布局与对象右键菜单"></a><a id="85-map-space-5紧凑布局与原始比例"></a><a id="87-map-pan-lock-1地图拖动锁定切换"></a><a id="88-city-group-1四套配方与放置接缝待确认"></a><a id="89-city-group-preview-1据点组只读素材展示"></a>
[§73–194 地圖工作台與事件調度](checkpoint-journal-archive-73-194.md)。

<a id="37-前端架构决策编辑器采用-element-plus-默认主题与组件"></a><a id="49-共享头像文件及资产id数字重编号"></a>
[§37 預設主題決策](checkpoint-journal-archive-through-72.md#37-前端架构决策编辑器采用-element-plus-默认主题与组件)；[§49 頭像身份決策](checkpoint-journal-archive-through-72.md#49-共享头像文件及资产id数字重编号)。

<a id="10-014发布整理"></a><a id="11-015发布整理"></a><a id="6-render-layers-1测量脏层灾害播放器及断链整理"></a><a id="5-当前时钟系统逆向与重构本地完成"></a><a id="6-发布主线阻塞与下一步"></a><a id="8-用户指定五档提速"></a><a id="9-battle-text-reflow-1战术双方对白自动折行"></a><a id="10-录像反馈后的战略性能修复"></a><a id="11-编辑器vps部署前只读盘点"></a><a id="12-受限编辑器容器部署"></a><a id="13-固定库刷新与私有trial接续"></a><a id="16-当前版本资源门部署与只读巡检补强"></a><a id="19-后台框架壳editor-ui-1"></a><a id="20-账户管理组件化editor-ui-2"></a><a id="21-草稿与章节组件化editor-ui-3"></a><a id="22-阶段任务与结构展示editor-ui-4"></a><a id="23-只读素材库组件化editor-ui-5"></a><a id="30-上架限制与删除追踪组件化editor-ui-12"></a><a id="32-固定库身份合同授权修复与目标闭合editor-ui-14"></a><a id="33-后台迁移提交推送与受限上线"></a>
[§5–33 時鐘、表現、早期部署與 Vue 工作台](checkpoint-journal-archive-through-72.md)。
