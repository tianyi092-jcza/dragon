# 檢查點日誌

## CW6b：正式 1.3 上架與完成核對（2026-12-01 UTC）

- CW1–2：逐章兩勢力發布門、隔離建章／拷章／刪章、原 19 章編譯與生產轉換逐章物化對照見 CW3n、CW5d、CW6a。舊版 1.2 沒有先下架。CW3–4：公共與章內編輯／權限、原子重置、勢力首都／解散、歷史刪槽守衛、穩定 ID、章圖／據點工作台、保存重讀及視窗寬度見 CW3r/s、CW4a/b；未驗證的活動引用仍拒絕刪除，不猜測重排。
- CW5–6：使用已登入的管理員走正式 validate → 一次性票送審 → approve。核准時間 `2026-12-01T14:48:15.939Z`，發行 `fac9c0aa-27a5-4f0e-b401-49973bd2928d`、1.3。資料庫 listed=1、passed／approved、release 與 copy 均為 `b814e22c4dedaff9d5aa68418884960e89d9150bfc3ccc5ba322f1924bf1f586`；分發事件均 confirmed，與備份對照模板無變化，其餘既有遊戲副本摘要無變化。
- 實際 HTTPS 玩家入口：19 個不同的章 manifest 准入；首／五／末章各 195 城並可開局。第五章關城→葭萌關（road-131）採隔離交戰條件，於 (48,134) 關包冷讀後接敵 103。全新 Chromium 對真實玩家站從標題分別啟動首末章、各自追加 IDB 槽 4、5，關頁重開各自恢復，無預存玩家資料；初次短時限及重跑逾時未算通過，放寬公網站等待後全程通過。未聲稱已跑完全戰役。備份／回復點見 CW6a；若需回復，先保全新寫入，再依備份一致還原資料庫、桶、靜態目錄與配套舊程式，不手改 pin。

## CW6a：生產已備份、部署及轉換；尚未送審／切 pin

- 使用者同意生產操作。再次核實 sadcloud 唯一目標在架 1.2 及舊 copy SHA。`/srv/dragon/backup-cw6-20261201T142857Z`：持 SQLite 寫鎖、另一讀連線 SQLite online backup、integrity_check；桶、私有物件、dist 及設定 tar 比對與 SHA256SUMS 通過。原兩映像及歷史 dist 保留。
- 編輯器與玩家候選映像 `cw6-e83b0f4b` 已啟動；編輯器健康檢查 initialized、玩家 healthy、線上靜態清單 `e83b0f4b…`、shell JS 位元組與本地一致。編輯器起服期間有短暫 502，恢復後核對舊版仍列 1.2。無 commit/push。
- `vps/migrate-chapter-worlds.mjs` 先在備份副本演練，再對正式單一 game 執行；舊 SHA、ordinal、approved 槽與新 SHA 都符合才進交易。逐章完整物化和原資料相等。正式 copy 已是 `b814e22c4dedaff9d5aa68418884960e89d9150bfc3ccc5ba322f1924bf1f586`／19 章，票作廢，slot empty；與備份雙向比對模板、其他 copy、既有 pin 與發行紀錄均未變。首次演練因僅掛單個 SQLite 檔而拒寫，未觸碰正式庫；改掛隔離目錄後演練通過。
- 等待真正的編輯器管理員登入會話以完成全量檢驗、送審和批准。WebBridge daemon 正常但 extension_connected=false；不能以直接寫 SQL 或簽發假會話替代審核。恢復後重查 copy SHA，換版後核實正式 reader 版本與各章准入，再完成總驗收。

## CW5d / CW6：實際第五章「關城 → 葭萌關」驗收，未切線上版本

- 使用者指定第五章《呂布歸天》。生產 copy 確認 `city-093 → city-103` = `road-131`，17 個幾何點；不是負 X 模板道路。`4556ebed66b9f3b27ab4b530fcb5b5466290b363d0efc565e3b99fdc8fabb661` 唯讀匯出，未改名的逐章轉換摘要 `b814e22c4dedaff9d5aa68418884960e89d9150bfc3ccc5ba322f1924bf1f586`。
- `tools/verify_saved_chapter_candidates.mjs <UUID> --browser --guan-route <獨立來源檔> <原SHA256>`：全19章原樣上候選，20索引、211物件、147依賴；獨立 Chromium 首末章真實 IndexedDB 槽4/5、關頁重開通過。另在隔離遊局建立測試軍團，僅將 4/3 勢力的開局外交 176 改為交戰，不改作者源，從關城出發，於 (48,134)／roadIndex 131／pointIndex 4 存入記憶體 IDB；關閉 pack、重准入同章後核對位置與方向，繼續行軍至 siege 接敵目標 103。不宣稱和平開局會自動攻城或已打完戰鬥。
- 候選玩家程式經正式 HTTPS reader 只讀載入實際在架 **1.2**，第 1、5、19 章均 fresh 裝配 195 城；v1 manifest `7d8c0ace2219ff92fd02e514c650fe0131f72de3cef8c7d3167911612a497b0c`。候選驗收不改線上服務。目前未備份、部署、改生產 copy 或切 pin。下一步需當次確認生產操作範圍：一致備份及回復點、候選程式部署、僅目標遊戲 copy 轉換與重新檢驗／送審／核准。當次再查摘要與 pin，不沿用測試發行身份。

## CW5b–c / CW6 唯讀核對：逐章核准、分發與待確認的西側資料

- 支援章包的正式服務：新遊戲從系統模板在建立交易內種獨立世界。逐章檢驗、送審、批准與分發以同一 copyDigest 為準，formal 以章別清單及按 SHA 去重的資產安裝；不支援的服務仍拒絕。`verify_chapter_world_api <UUID> --approve --player` 隔離 v1 1.0 → v2 1.1，舊版不先下架，兩次 VISIBLE_CONFIRMED；19 章、64 檔從正式 SQL 重建與上傳一致。獨立 Chromium 首末章各自從標題進入、寫槽4／5、關頁重讀正確。另驗新建遊戲公共城與 manifest；runtime_stage 28、publication_producer 25、vps_publish_pack 47 組。沒有向生產發版。
- `verify_map_extent_save` 雙章同版、不同摘要與路網：西側夾具在 (-1,30) 存檔，冷讀後到 (-3,30)；對照章 minX=0 且無西關。北側冷讀及9個負例通過。南東行軍及接觸另驗；此處不代表生產西側接敵通過。
- sadcloud 唯讀核實：《臥龍傳·重構》實際在架 1.2；遊戲 copy 與通過的摘要 `4556ebed66b9f3b27ab4b530fcb5b5466290b363d0efc565e3b99fdc8fabb661`，19章195城258路，minX=0、minY=-8（384×264）。只讀流經 `verify_chapter_world_conversion --stdin-sha` 驗原摘要，逐章轉換及編譯對照通過。系統基礎模板則為 minX=-40、minY=-40（464×336）、275路、6個負X落點；不是該副本。未備份或寫入生產、未部署／送審。請作者指定實際西側道路（兩端城名）或確認所指為模板並決定資料範圍，不把模板寫入舊章。

## CW5a：正式分發驗證器可讀兩種索引（未開啟 v2 寫入）

- `vps/distribution-resources.mjs` 的正式 verifier 現可遍歷逐章根索引；不再以僅測試的參數決定是否逐章查證。仍須命中正確版本和遊戲、取得每個章索引、資產、共享依賴及靜態閉包。這不是發布准入，也不會換 pin。
- 雙章包 3 索引／136 物件／121 共享依賴；缺章索引、城景、地形、共享庫各自被拒。既有分發資源 45 組及 publisher 37 組隔離回歸通過；未連生產。

## CW3s / CW4b：公共世界、章節據點及地圖工作台

- 公共據點與地圖透過 publicDigest 改公共世界，不傳播到既有章；新建／重置取已保存的公共摘要。章節地圖使用同一畫布和命令預演，保存指定 chapterId 及 copyDigest；章內勢力據點復用據點表單並保留中立／勢力與首都欄，按穩定 ID 原子寫入名稱、州郡、數值、戰場及城屬。普通內政官／外交官可隨勢力解除；對未驗明的軍團、俘虜與事件引用仍安全拒絕。
- 已物化城在密排、無活動軍團與事件、未綁定、無路端且非首都時，按穩定身份核實具名／raw 鄰接及22個物理勢力槽後重排。超出已驗證的城槽格式或帶內政官仍拒絕；不是任意歷史檔通用刪槽。`verify_chapter_city_compaction` 驗194城逐項對照及冷讀、編譯、新局與還原。
- `verify_chapter_world_api.mjs <UUID> --browser` 用臨時 SQLite、專用會話、全新 Chromium 對接真正 gateway；章圖拖放、髒態鎖頁、保存及重讀、另一章未變；完整章據點表改名並重讀、1440/1024 無頁面橫滾、重置取消無 POST。另驗公共圖新摘要／過期拒絕、重置取新版、章據點多欄更新與回滾、解散清普通任職。`verify_chapter_world_store`、地圖 controller 13 例、Vue build/check、38 SFC LSP、diff check 通過；無 lens。未啟用或操作正式上架。
- 後續：完整正式上架端（逐章票、準備與分發、同交易安裝及舊包），西側行軍中真實存讀及接敵，以及 CW6；非空事件軍團刪槽不臆測。

## CW3r / CW4a：主動重置、勢力命令與章工作台（進行中）

- 獨立格式的重置是一次帶 copyDigest、確認值與章身份的交易。從公共世界建立新章態，保留原章 ID、標籤、開始日、武將、個人登場倒計時與下個勢力編號；不走升級轉換。新增有落點／城屬檢查的建勢力及遷都命令、解散與資源／開局同存。編輯器按章世界讀城市，加入「資料重置」和合併編輯，未接完章節地圖及全部據點操作。
- `verify_chapter_world_api.mjs` 隔離庫實測拒絕未確認、甲章重置回公共圖、乙章不變、武將登場保留、立都取得首城、拒遷中立城、普通勢力解散。`verify_chapter_world_store.mjs` 驗19章及195城。Vue build/check 與 SFC LSP 曾通過；後續面板改動須重跑。舊格式工作台隔離 Chromium 回歸已通過，含合併開局與資源保存、原有超限兵池未動則保留、拒絕後再次保存重讀提示、兩個預期422及零非預期 console/page/request 錯誤。修正夾具退役選單、缺少城位置與品牌 PNG。此結果不是新格式 UI 的全套驗收。無 lens、未生產操作。

## CW3q：首末章 Chromium 新局、IndexedDB 存檔及重新進場

- `node tools/verify_saved_chapter_candidates.mjs 8c05e6a0-f9ed-4be2-b25a-dd6c57ac4bce --browser` 通過。全新 Chromium context、每次新開頁面，從玩家標題選遊戲、章、勢力、軍師；透過系統選單追加存檔，關頁後從標題選檔恢復。核對實際引擎的章 ID、第一城與所載槽：首章「薊縣」槽 4、末章「末章專城」槽 5。無 console error／pageerror／非取消型請求失敗；19 章 reader／211 件冷讀仍通過。
- `tools/fixtures/chapter-world-browser.mjs` 只在隔離 context 內路由請求，使用本地玩家程式、實際 reader 與唯讀臨時候選桶；真實瀏覽器 IndexedDB，不讀使用者 profile。不是正式 HTTP 部署、程式歸檔驗收或完整戰役。首跑修正測試橋錯用 Response.status() 後重跑通過。變更 MJS 語法、diff 已查；無 MJS LSP／lens。未改玩家程式、正式包或真實存檔。

## CW3p：隔離 reader 從冷讀候選驗 19 章目錄、准入及資源

- `verify_saved_chapter_candidates.mjs` 延用上批 SQLite／磁碟桶，只在記憶體提供測試公開指針與投影。實際 reader worker 處理 Request/Response；所有發行索引、章檔、私有素材和共享頭像都從重開的唯讀桶取，無候選記憶體檔案回退。靜態季節圖仍來自本地程式資產。
- 同 CW3h UUID：公開目錄與根目錄一致，玩家預覽保持 19 章原序；每章各自准入、校驗來源與章 manifest 摘要、裝載玩家包，核對完整章資料與各生成資產的 Blob 位元組摘要。reader 實讀鍵集等於盤點的全部 211 件（含 20 個索引及 147 個共享依賴）；末章票取首章正文回 403。獨立 `verify_reader` 77 項及本次 MJS 語法、diff 檢查通過。無 MJS LSP／lens。
- 此為行程內隔離 reader，不是 HTTP 站點／瀏覽器、19 章遊玩或生產驗收。未變更玩家／服務程式或真實資料。下一批可在隔離瀏覽器走首末章選章、新局及 IndexedDB 存讀，復核實際恢復的章與城市，不開正式送審。

## CW3o：預檢→全章組包→隔離暫存與磁碟冷讀

- `vps/chapter-publication-rehearsal.mjs` 只接受獨立測試暫存器：同一 gameId／copyDigest 先預檢，失敗返回具名報告，不組包或寫桶；成功才逐章組包、暫存。桶操作前後檢查所有權與當前保存摘要，不反覆解析整份副本。只返回報告及根引用，不交出暫存票或寫正式發布槽。
- `verify_saved_chapter_candidates.mjs`（同 CW3h UUID）：臨時 SQLite 的 19 章整版流程成功，根摘要與獨立組包結果相同；重開唯讀磁碟桶，鍵集精確相等，全量核對 20 個索引、211 個物件（含 147 個共享依賴）及 manifest 綁定。失敗樣本保留跨章報告、返回空 runtime，新的隔離桶仍空。正式票表無列、發布槽仍空。這不是站點／瀏覽器或生產驗收。
- `verify_runtime_stage` 28 組及 `verify_copy_validate_gate` 狀態機通過，變更 JS/MJS 語法及 diff 檢查通過；無可用 JS LSP／lens。下一步可用冷讀候選在隔離 reader 走完整 19 章目錄、逐章換票及實際包讀取，正式發布維持關閉。

## CW3n：同一保存摘要逐章發布預檢（隔離，不出票）

- `GameCopyStore.inspectChapterPublication` 檢查所有者、保存摘要和完整章序；只按各章自身世界檢查主表引用、原生初始化、首都、地圖連通及編譯。分章至少兩家有效勢力：未退役、有本屬君主及已落圖本屬首都；不依 `active` 當作登場條件。問題帶章 ID、名稱，某章失敗仍檢查其餘章。與舊門共用校驗，不借用其補城寫回或出票。尚非正式資產／上架檢驗。
- `verify_saved_chapter_candidates`（同 CW3h UUID）：重開的 19 章有效樣本通過；隔離改壞首章及次章後分別報 1／0 家，末章專屬世界缺失亦列入同份報告。驗舊摘要、非所有者和 v2 正式票入口均拒絕，副本摘要不變、驗證表無列、發布槽仍空。`verify_copy_validate_gate` 首輪舊測直接使用未初始化原始複製資料而報原有首都衝突；改走正規人物與章初始化後，舊格式出票提交狀態機回歸通過。變更 JS/MJS 語法及 diff 已查；無適用 JS LSP／lens，未測 UI。
- 下一批：把唯讀預檢與已保存全章候選組裝串成同摘要隔離流程；校驗報錯不得進暫存，通過後在臨時桶驗整版冷重讀。仍不接正式送審／上架。

## CW3m：從已保存章世界組裝整版候選（隔離）

- `prepareSavedChapterCandidates` 使用所有者可讀副本的實際 `copyDigest`、完整章序與逐章世界，不接受外部章節子集。每次讀章都核對預期摘要，最後一章準備後再回查；失敗不返回部分結果，不寫 formal 或簽發票。
- `node tools/verify_saved_chapter_candidates.mjs 8c05e6a0-f9ed-4be2-b25a-dd6c57ac4bce`：唯讀匯入 dev、只在臨時 SQLite 轉換及更名末章首城，關庫重開，核對 19 份單章 manifest 的來源摘要、章身份及城名，再組合 v2 根（64 個候選檔案、147 個共享依賴）。過期摘要、首章準備後改存副本、末章專屬世界缺失但公共世界仍在均拒絕。另跑 19 章 store 回歸及變更 JS/MJS 語法檢查。無 JS LSP／lens；非全章站點、畫面或戰役驗收。
- 下一批：對整版隔離候選接入逐章發布檢驗（包括有效勢力數），在同一保存摘要下彙整具名章節問題；正式審批及發行維持關閉。

## CW3l：分章候選包落盤與唯讀重開（隔離）

- `vps/runtime-stage.mjs` 新增只接受 `test/<name>/` 前綴的分章候選暫存入口。與 v1 共用不可變寫入、逐件讀回、全包檢驗及權限回查；章序取候選指定順序，獨立票冊不被正式 stager 接受。未接審核／上架入口。
- `verify_chapter_world_packs`（同 CW3h UUID）使用系統臨時目錄與實際 disk bucket。缺共享頭像時無寫入；章序顛倒在寫入前拒絕；成功後另開唯讀桶，實際鍵集合與預期 136 件完全相同，內容／引用盤點與記憶體結果相同，沒有控制指針或公開投影。暫存票不可跨章序或交給正式 stager。雙章玩家／存讀仍是上批記憶體桶測試，並非磁碟站點瀏覽器驗收。
- `verify_runtime_stage` 28 組、`verify_distribution_resources` 45 組通過；變更 MJS 語法及 diff 檢查通過。無 MJS LSP／lens；未部署、未改真實庫。下一批：在隔離庫以已保存版本與章世界清單組裝全章候選，核對同一來源摘要及章序；不先發正式票。

## CW3k：自訂城景隨章凍結、傳輸及盤點（隔離）

- 沿用 `PublishedPacks` 已有的開局城景凍結；索引、分發校驗、reader 合同及玩家讀取接納 `city-picture-15..255`，核對 view、角色、PNG MIME、URL、長度與摘要。自訂圖歸版本的內容摘要鍵，不走 `kao/`。舊 manifest 可不帶 `cityPictures`。
- `verify_chapter_world_packs`（同上 UUID）：僅甲章有效開局及據點定義使用圖 15。凍結後改寫夾具圖片，甲章經 reader、client、pack 仍取回原摘要；乙章票請求該圖 403。3 索引、136 唯一物件，缺城景時分發及刪除前盤點都拒絕。雙章存讀仍過。未做瀏覽器畫面驗收。
- 首輪只改據點定義未進 manifest：當前候選讀有效開局的 `state.cities[].view`。上述回歸覆蓋兩者一致的輸入；後續據點編輯命令仍須按章使作者修改的城景進入有效開局，不可把轉換舊章等同主動改寫。
- runtime contract 114、reader 77、client 50、pack 65、城景 8、發行命名空間 15、分發 45、刪除盤點 80 通過。重建 Trial bundle，變更 JS 語法、diff 與 37 SFC LSP 通過（不覆蓋本批 JS，無 lens）。下一批為分章候選包的隔離暫存與重讀，不打開正式 publisher 的 v2 門、不寫真實資料。

## CW3j：分章發布候選與刪除前引用盤點（唯讀）

- `vps/runtime-inventory.mjs` 依根索引逐章遍歷，核對發行身份、章序、子索引、章目錄及檔案角色；`distribution-resources` 僅顯式候選模式接受 v2，正式 publisher 預設仍拒絕。`deletion-runtime-refs` 保留根→子索引、子索引→資源的引用並按 key 去重；索引納入數量／讀取預算。盤點不是刪除授權。
- `verify_chapter_world_packs.mjs`（同 CW3h UUID，隔離記憶體桶）：3 個索引、135 個唯一分發物件（含 121 個共享庫依賴），另核對 8 個四季靜態圖；兩章均引用同組靜態圖。逐次移除第二章地形、共用頭像、第二章索引，候選檢驗及引用盤點均拒絕；索引預算限 2 時拒絕。雙章存讀回歸仍通過。
- `verify_deletion_runtime_refs` 80、`verify_distribution_resources` 45、`verify_deletion_catalog_scan` 22、`verify_reader` 77 通過；變更 JS/MJS `node --check`、`git diff --check` 通過。無可用 JS LSP／lens 診斷。沒有實際清理、上架或變更生產。
- 下一項缺口：自訂城景已有玩家 manifest 定義，但候選傳輸索引未支援非空 `cityPictures`，現明確拒絕，不宣稱整包驗收。先補該類資源的凍結、索引／讀取與引用驗證，再接正式候選暫存流程。

## CW3i：按章固定預覽、讀檔及備份摘要（隔離）

- 無公開目錄的逐章預覽：v1 仍要求所有票共用同一 manifest；v2 按正式章次保存不可變摘要列表。重准入比對所選章及摘要範圍，不能拿另一章的摘要通過。讀檔／備份列表使用同一查詢，不改存檔格式、覆寫或刪除政策。修正舊檔清理重查 `status` 傳參與正式 reader 不符。
- `verify_chapter_world_packs.mjs`（上批 UUID）：同版雙章各自開局、各自在同一 mock IDB 寫檔／匯出，關閉兩包後重新換票裝配與恢復，首城分別章甲專城／薊縣；各章備份可導入不同空槽，跨章讀檔／導入均拒絕，失敗目的槽仍空。無正式存檔或源資料寫入。
- `verify_player_chapters` 50、`verify_player_saves` 36、`verify_player_restore_browser` 36（全新 Chromium、自有原生 IDB，舊格式 UI 回歸，非雙章瀏覽器證明）。trialweb 已重建，變更 JS 語法檢查、37 SFC LSP；LSP 不覆蓋這些 JS，無 lens。未改發行或生產。
- 下一批：核對 v2 根／章索引在發布資產盤點、共享依賴及刪除引用中的覆蓋，用隔離樣本驗證，不啟用實際發行或清理。

## CW3h：正式 reader 讀取章索引（隔離回歸，未開放發行）

- `reader/worker.js` 經共同的根／子索引讀取路徑服務章目錄、准入、票內檔案與版本辨識。目錄元資料由候選產生器從各章匯總；目錄仍一次讀根，票則綁定根與章。v2 歷史識別須帶章，v1 保留無章查詢。玩家准入保留整版章次，單章 manifest 按選章核對。
- `node tools/verify_chapter_world_packs.mjs 8c05e6a0-f9ed-4be2-b25a-dd6c57ac4bce`：唯讀 dev 樣本＋記憶體桶，以真正的 worker Request/Response、玩家 client 和 pack loader 裝配雙章；首城／首格為章甲專城／12、薊縣／20，查本版章摘要一致，跨章文件 403。不是對外啟服、歷史 v2 歸檔或瀏覽器驗收。
- reader 77、runtime contract 106、namespace 15、player client 50、pack 65；first-online `--release-history` 155（修正舊夾具將無分頁順序當合同、快指針遮住人工投影及無墓碑斷言）。JS 語法、trialweb 重建、Vue LSP 37 SFC；後者不覆蓋本批 JS，無 lens 工具。
- 下一批：玩家存檔／備份／歷史識別消費方按章比較摘要、無公開目錄時的逐章預覽與重准入，再驗不同章的保存／恢復；發行、資產盤點、清理與生產開關未動。

## CW3g：同版本按章選取候選資源（隔離，未切正式 reader）

- `vps/chapter-runtime-candidate.mjs` 在同一 releaseId／sourceDigest 下組裝版本 2 目錄，按章序引用單章索引；章 manifest 分鍵，地圖素材按 SHA 共用不可變檔案。`reader/chapter-runtime.js` 核根與子索引身份、章 ID；舊 v1 仍走原合同。正式出版、庫存刪除及 HTTP 尚未接受新根。
- `tools/verify_chapter_world_packs.mjs 8c05e6a0-f9ed-4be2-b25a-dd6c57ac4bce`：唯讀樣本前兩章，隔離準備並簽發兩張測試票，驗票後按章載入；首城章甲專城／薊縣、首格 12／20，互換目錄引用拒絕。未寫正式庫。
- runtime contract 106、release namespace 15、reader 77 項通過。namespace 舊測試仍期待更新後舊票讀檔 200，依現行版本隔離合同及 reader 專項修為 409 RELEASE_CHANGED，沒有放寬實作。已重建 trialweb，Vue LSP 37 SFC 無錯（非本輪 JS 路徑診斷），無 lens 工具。
- 下一批：正式 reader 的章目錄、准入、file 及歷史存檔身份要同步區分整版章清單與本章 manifest；先做隔離 HTTP 往返，不提前啟用新版發布。

長期架構、約定與命令見[專案記憶](../AGENTS.md)，格式與轉換細節見[單格地圖合同](single-cell-map-migration.md)。本頁記交付時的證據與缺口，不授權部署或遷移。

## CHAPTER-WORLD-CW3f｜隔離單章包產生與玩家包載入

`prepareChapterCandidate` 編譯選定章的物化地圖，投影城檔後經 `PublishedPacks.prepare/snapshotPrepared` 凍結，不安裝、不上架。`tools/verify_chapter_world_packs.mjs` 唯讀取 dev 樣本前兩章，在記憶體改甲章首城與左上地塊，分別產包；經真實 `loadPlayerPack` 載入後，甲／乙分別讀到「章甲專城」／「薊縣」、地塊 12／20，路圖節點按章槽逐一吻合。交換章身份拒絕，未安裝正式包。

範圍：兩個獨立單章包、記憶體 session，未測同一 release 的簽票 HTTP。現有 `reader/worker.js` 依章限制 `chapter:`，但 `manifest` 及 `asset:terrain` 等仍從全 release 的 `index.resources` 取值；不能僅把兩份章資料放回舊索引就宣稱已按章分圖。下批應驗新版按章索引、同一 release 下按票選資源及舊索引相容。

## CHAPTER-WORLD-CW3e｜單章候選玩家輸入（離線）

`server/chapterworldcandidate.js` 對物化單章核對編譯路圖槽，以具名資料投影四個鄰槽；有舊副記錄的具名城僅在輸出副本同步六欄與鄰槽，不生成原始記錄，不改章源。不可用 byte 表示的副記錄鄰槽拒絕，不截斷。這是 Web 輸出合同，非新增 DOS 規則。

`node tools/verify_chapter_city_compaction.mjs 8c05e6a0-f9ed-4be2-b25a-dd6c57ac4bce`：唯讀取樣，臨時庫及記憶體夾具，194 城 fresh 鄰居逐城吻合；首城刻意分離六欄與副 raw，驗證 fresh、快取合成 `53`、變更冷卻後 JSON 往返及格圖 restore 不重放初值。未測 IndexedDB 或正式 reader；未接上架／歷史刪除 API。下一步把候選輸入接入隔離章包產生及 reader 准入回歸。

## CHAPTER-WORLD-CW3d｜相容槽按章投影、冷重讀與玩家 fresh 裝配探針

`server/chapterworldsource.js` 物化單章時從該章城檔的 `runtimeSlot` 產生 `compatibility.slotBindings.cities`，不修改共用武將槽、公共相容表或其他章；本來無此表不新增。轉換前已有城槽表卻與城檔不符時明確拒轉，不靜默修舊源。`tools/verify_chapter_world_store.mjs` 在臨時 SQLite 實際建城、複製章、關庫重開、甲章刪未物化新城再重開，原章／複製章／公共來源各自正確。注入 copy 更新失敗後舊摘要與世界記錄數不變。19 章無編輯轉換逐章比對編譯亦通過。

`tools/verify_chapter_city_compaction.mjs` 增加對已壓緊 194 城樣本的 `createNewGameScenario` → `prepareScenario`（讀記憶體中的編譯圖，不經正式包）。直接用章 state 時 `city-000` 的具名鄰居被舊 raw 前綴遮蔽：預期 002、003、192、193，得到 003、002、空、空。在隔離夾具先按編譯路圖穩定 ID 顯式投影具名鄰槽再 fresh 裝配，逐城比對全過。此為 Web 資料來源衝突，不是 DOS 機制；未更改玩家程式。下一步要在候選章包輸出處落實並驗證具名初始化各欄來源（不只鄰城），含快取與讀檔；歷史刪槽仍不開 HTTP。不是發布／瀏覽器驗收。

## CHAPTER-WORLD-CW3c｜中間歷史城槽刪除隔離實驗（未開服務寫入）

`node tools/verify_chapter_city_compaction.mjs 8c05e6a0-f9ed-4be2-b25a-dd6c57ac4bce`：唯讀匯入樣本，在物化的第一章移除 `city-097` 的落點、中心格及相連道路；第一次編譯指出 `(271,113)` 有殘留路磚，夾具改為只清理移除走廊／原城門附近的無主路格，不放寬編譯器。預期值先由原章投影為穩定 ID，只移除目標身份與對它的鄰居引用；候選壓緊實際行／槽、raw 與副表、勢力首都和兩個戰略城欄位，同步物化視圖的 `compatibility.slotBindings.cities`。單純 splice 反例拒絕。寫入臨時 SQLite、關庫重開，整份 JSON 往返一致、194 城和 22 物理勢力槽投影相等、單章 `compileGameSource` 通過，第二章仍與輸入相同。

僅為單章離線驗證，非正式刪城／發布／運行驗收。尚需在內容尋址章記錄中保存或按章投影相容槽，不能將本章的 `compatibility.slotBindings.cities` 寫回共用清單；另需核對刪除後邊界快取與受影響據點、章 raw 副表長度在玩家裝配時的限制，驗證真正的保存交易／回滾，再接服務。非空事件與軍團是實驗拒絕條件，不宣稱已支援重排。

## CHAPTER-WORLD-CW3b｜歷史城槽引用盤點（只讀，刪除門未改）

`node tools/audit_chapter_city_slots.mjs <dev UUID>` 讀取轉換前副本，沿 `convertLiveChapterCities` 核對城 raw／具名鄰城、含未宣告槽的 22 筆勢力首都與兩個戰略城欄位，按章列出綁定、路端、軍團數與非零事件類型數。此次本地樣本 19 章各 195 個已物化城槽，沒有未綁且無路的歷史城；各章非空鄰城引用 516 筆、勢力引用 20–22 筆，無軍團或非零類型事件。若假設解除 `city-097` 再壓緊槽號，排除被刪城自己的出邊後，每章仍有 3 筆直接指向它、252–262 筆引用的目標槽號會改變。此為樣本與反事實盤點，並非原版規則，也不代表全部引用已排除。

下一步需隔離構造已解綁且無路的歷史城，驗證刪除前後仍引用同一城市身份，涵蓋具名／raw 複本、不宣告勢力槽、章隔離、編譯冷重讀與非空事件／軍團拒寫。尚未開放歷史刪除或接 UI。

## CHAPTER-WORLD-CW3a｜章地圖／據點工作台接口（本地，尚無 UI）

`GET /api/games/:gameId/copy/chapter-world?chapterId=…`：已轉換副本按章回地圖及城檔，坐標取綁定落點；未落圖兩欄為 null。POST 同路徑以 `copyDigest` 和具名命令寫入，允許新增、改名、刪除未佔用開局槽的據點及章內地圖命令，拒絕整源輸入、過期摘要及 HTTP 轉換。地圖命令沿既有工作台檢查，候選結果不得使首都失去落點；已有開局槽的未綁城刪除仍待編號／引用遷移，暫拒而非錯位。舊共享源不在 GET 隱式轉換，新格式禁止走舊地圖／章／城寫入口與舊發布檢驗。

`tools/verify_chapter_world_api.mjs <dev UUID>`：唯讀樣本匯入臨時庫，真實 gateway/session/CSRF 路由驗證章讀寫、跨所有者、過期摘要、舊格式拒讀、首都拒刪／解綁拒寫、已綁普通城拒刪、新城無坐標、改名與刪檔、甲章改格乙章不變。另跑 CW2 SQLite 冷重讀。JS 語法及 diff 檢查通過。未跑瀏覽器或 LSP／Lens；未部署、未改正式資料。下一批：屬性與引用清理、勢力重置及實際頁面接線；正式按章成包／重上架仍待 CW5/6。

## CHAPTER-WORLD-CW2b｜章世界 SQLite 保存與冷重讀（本地服務核心，未開 HTTP 轉換）

`GameCopyStore.changeChapterWorld/readChapterWorld`：顯式轉換在同一事務把清單寫回唯一 `game_copies`、不可變世界寫入 `chapter_world_records(game_id,digest)`；以 copy 摘要拒絕過期寫入，沿用所有權、刪除柵欄與檢驗票失效。章內改城名、單格純裝飾著色、新建／複製／刪章可保存。新章取公共世界、複製取來源章；不動系統模板。尚未對外開放這些命令，非完整章地圖／據點工作台。

`tools/verify_chapter_world_store.mjs <dev遊戲UUID>` 唯讀匯入19章195城到臨時 SQLite，改城名及著色後複製、建立195個中立據點新章，關庫重開驗資料、來源隔離；過期摘要、他人寫入拒絕、注入失敗整筆回滾、刪最後引用才清理通過。原19章對照編譯重新通過。精確schema同步納入既有共享 `city_pictures`（不准隨遊戲刪）；修正舊purge夾具仍假設拆除裝飾後為未知底的斷言，以固定海底不可改驗證整批回滾。`verify_editor_schema_sources`、`verify_distribution_schema --rows`、`verify_game_purge`（刪本遊戲世界不動同摘要他遊戲）、`verify_vps_editor_server` 通過。已重建 Trial bundle；未做瀏覽器／LSP／Lens。下一批接章範圍命令與工作台、首都及路城約束；未遷移實際 copy、部署或重發遊戲。

## CHAPTER-WORLD-CW2a｜版本化章世界轉換與逐章對照（離線，不寫 copy）

`server/chapterworldsource.js` 將已准入舊源轉為 `chapter-world-1` 候選清單及獨立 SHA256 地圖／據點記錄；公共與各章各有自己的摘要引用，內容相同只保存一份。章態、舊章覆寫、武將和身份保留，不執行重置。單章投影只讀該章記錄；摘要錯誤／缺件拒絕，不讀公共圖兜底。

- `node tools/verify_chapter_world_conversion.mjs` 記憶體夾具通過。`--dev <本地gameId>` 以唯讀 SQLite 核現存 dev 19章、195城：舊源 6,109,705 bytes；候選清單 5,098,986 bytes，共用一份 1,012,378 bytes 世界記錄。19 份章態逐項等於原章，現有編譯器每章的地圖、道路、成本、城索引及章摘要與原遊戲編譯輸出對照通過。隔離改首章城名、解除落點不影響第二章或公共記錄，缺件、錯摘要拒絕。非生產 copy／formal 包驗收。
- 僅離線格式與舊源對照；未接 SQLite／桶的正式持久化交易、草稿 CRUD、章別成包或 UI；不以此宣稱玩家已可使用獨立章圖。下一步接明確轉換、內容摘要覆蓋世界引用、章別寫回與刪除清單，保留舊格式讀路。未跑瀏覽器，無 LSP／Lens 診斷工具，未提交或部署。見[總計畫](chapter-world-upgrade-plan.md)。

## CHAPTER-WORLD-CW1｜開始章節獨立地圖／據點開發（本地，未發布）

[开发及现行在架游戏换包计划](chapter-world-upgrade-plan.md) 分 CW1–CW6。第一批 `GameCopyStore.validateWhole` 增加逐章兩家已設本屬首都勢力的發布門，不阻止草稿保存。隔離 HTTPS 的 0/1 家拒票、兩章各 2 家發票、解散後只報不足章的斷言均已執行；整條 `verify_chapter_workbench_http.mjs` 首次 180s 超時，另埠重跑稍後在系統模板不變斷言失敗（v1→v2，城檔新增 battleMapId/troops_cap），未將全鏈記為通過。定位為管理員完整複製提交成功後 `AdminFullCopy.onCommitted` 反寫系統模板。依新三級隔離合同移除自動反寫，保留副本初值與原不變斷言。第三次另埠隔離 HTTPS 全條通過（約 240s，含完整 20 章複製），不等於 20 章獨立地圖或正式玩家已驗。JS/MJS 語法與 diff 檢查通過，未做瀏覽器／LSP／Lens 驗證。下一批：版本化章世界與舊章逐章無損轉換；未改真實資料或在架包。

## GRID-ROAD-DEPLOY｜程式已上線；《臥龍傳·重構》仍為 1.1，待驗新候選包

- **本輪目標**：解決西側擴展區道路看似接通、未標紅卻保存失敗的問題，讓後續增加的大量道路從編輯、發布到玩家行軍與存讀檔都能使用。422 原文為 `map road points exceed native encoding space (6144)`，不是城門斷開、登入失敗或西側負座標越界。使用者不要求恢復當時未保存的 125 條編輯。
- **關鍵決策**：單格地圖不再回編 DOS 道路表；以據點圖選下一跳、沿已認證道路逐格行軍，保留城門、路段與接敵檢查。新包採 `city-dijkstra-1`。程式部署和遊戲上架是兩件事：允許現有遊戲之後重新編譯上架，不為舊包犧牲新設計，也不在部署時自動遷移資料。
- **已完成**：擴容、尋徑、存檔修正及隔離回歸見下節。提交 `cf0ac8f` 已推至 `github/main` 並部署到 `sadcloud`。切換前唯讀匯出實際在架 1.1 包，用候選程式在隔離 reader／Chromium 驗過前兩章（195 城）新局、保存及讀回；這是舊包相容驗證，**不是待上架副本的驗收**。
- **失敗嘗試與處理**：原錯誤被前端泛譯成「道路未能接通兩個據點」，最後靠 Network 回應定位容量門。大圖回歸另揭露原域佔格版本、寬鄰城存檔與戰後 FF 空槽問題，修正後重跑。部署首次探測新 nginx 歸檔路徑遇 404，回滾恢復後分段重試；其後編輯器讀 `shell-ui.css` 遇 `EACCES`，改從提交歸檔建立可讀的乾淨鏡像；靜態登記再因公開檔 `intro/intro.config.js` 權限回 403，核對全部 1666 個清單條目後修正候選靜態目錄讀權。最終切換玩家服務短暫 502，重試核驗通過。
- **相關文件**：設計維護源為[單格地圖合同](single-cell-map-migration.md#grid-road-routing)。容量與編譯：`web/src/content/authoring/{mapcompile,trialcompile,structuredroadgraph}.js`、`server/copyprofile.js`；尋徑與行軍：`web/src/game/navigation/{gridshortestpath,structuredroadselection,worldgridroads}.js`；存讀：`web/src/game/{scenarioassembly,savegame}.js`；驗證入口：`tools/verify_grid_road_capacity.mjs`、`tools/verify_copy_http_roundtrip.mjs`、`tools/verify_dev_formal_site.mjs`。
- **交接時狀態**：編輯器鏡像 `dragon-editor-publication:cf0ac8f`，`/api/health` 為 `initialized:true`；玩家容器沿用 `dragon-player:f28fe55`，掛載新 dist，狀態 healthy。線上清單 SHA256 `460ff28e6c9575e04c259469e50b9b951bcd0fdc971bb7916c2a345ee0964b29`，新尋徑模組與 shell JS 已比對。分發 `control/current.json` 與 `control/directory.json` 摘要切換前後一致；遊戲 `8c05e6a0-f9ed-4be2-b25a-dd6c57ac4bce` 仍上架 1.1。未改真實模板、副本或玩家存檔。回滾材料：`/srv/dragon/rollback-program-cf0ac8f/`、`/srv/dragon/dist.live-before-cf0ac8f/`。
- **阻塞點與下一步**：部署無已知阻塞；新遊戲版本尚未提交或批准，本輪未取得並驗證最終待審副本摘要。先在「地圖管理」確認目標**遊戲副本**的新增道路已保存並重讀（基礎模板不會同步到既有副本）。記錄該副本摘要、重新全量校驗，以新票提交；批准前用**同一摘要**的實際源隔離編譯候選包，驗新增道路、跨西側行軍／接敵及途中存檔讀回。摘要有變就重驗。通過後依當次授權批准上架，核新版本、pin 與玩家入口；不用先下架 1.1 或再部署程式。新版不跨版本載入舊存檔。

## GRID-ROAD-CAPACITY｜單格路網擴容與據點尋徑（部署前的本地驗證）

- 使用者批准 Web 新設計：新單格地圖不分原域／擴展域，編譯到世界座標路網，不以 DOS 的 384 邊、6144 點或 byte 邊長為限；舊發布包不需作新設計准入前提。路磚覆蓋、城門、交叉及整網連通仍檢查。權重、動態主權與平手規則見[單格合同](single-cell-map-migration.md#grid-road-routing)。
- 隔離 `verify_grid_road_capacity.mjs`：464×336、480 城、917 路、15435 點，含單路超 255 點。移除一條記錄後從格面認證補回、SQLite 保存重讀、玩家圖載入、西域負座標行軍和佔格接觸通過。一次本地樣本保存及道路重認證 1835 ms，479 次查詢及一步行軍／接觸約 35 ms，非性能承諾。
- `verify_copy_http_roundtrip.mjs --large-grid-player`：大圖夾具寫入臨時遊戲 copy，走 HTTP 編輯、驗證、審批上架及獨立 reader／Chromium；480 城前兩章新局、保存、跨章讀回通過。首次真機讀檔鏈揭露存檔仍以 byte 檢查鄰城，已修具名格圖鄰城並重跑。192 城原域單格另過 `--cell-player`。195 城 dev 副本唯讀匯入隔離庫，重發、補路、行軍接戰、佔城與月結回歸通過；首次戰後邊界回歸發現 FF 被錯當寬索引，已修正後重跑。另測北／西擴展區行軍中存檔、冷還原逐步到達；不宣稱全戰役驗收。
- 此開發批次未動真實模板、存檔、發布版本或 pin；其後的程式部署與待上架候選包狀態見上節。Vue LSP 37 個 SFC 通過；Lens 工具未提供。

## BASE-CITY-BIND｜允許跳過未落圖的城檔進行模板保存（本地）

先過濾未落圖城檔、再用原槽號編譯會產生缺號。現僅在基礎模板的無章節校驗副本內依原槽序編連續號，持久城檔、綁定 ID、遊戲編譯及章節准入不變。唯讀 dev v230 同點 `(180,-5)`、素材 205，樂浪／柳城／善無各自綁定的記憶體全量校驗通過（原槽 195／202／206）。隔離 SQLite 驗過跳號綁定、保存重讀仍保留原槽；模板實例化既有回歸通過。未部署或修改真實地圖。

## SHIFT-BOX-TOGGLE｜雙工作台白色選框與逐物件反選（本地）

單選、多選均用白色邊線。Shift 左拖從非複製起點框選，或 Shift 右拖從任意起點框選，命中的物件各切換一次，框外不變；同組多格不重複切換。普通右拖仍追加，Shift 從已選裝飾左拖仍複製。畫布測試 34/34、雙工作台隔離 Chromium 框選及基礎地圖靠邊複製回歸通過；build/check、Vue LSP 通過，Lens 不可用。未部署。

## COPY-EDGE-PAN｜雙工作台 Shift 複製拖曳靠邊平移（已上線）

**本輪目標**：在「基礎地圖」與「地圖管理」中，放大地圖後仍可按住 Shift 和滑鼠左鍵，把選取的一組物件複製到原本看不見的格子，不必中途放手平移地圖。

**已完成工作**：
- 兩個工作台共用同一畫布行為：複製拖曳靠近可視區四邊時持續捲動。例如指標停在上緣，圖面向下移動，露出更北的格子。離開邊緣或抵達地圖邊界即停止該方向的捲動；預覽依新視野重算落格，放手才建立副本，保留原件，一次即可撤銷。一般拖動不變。
- 畫布測試 34/34 通過，含四邊、邊界與保留原件。隔離 Chromium 腳本 `tools/verify_map_canvas_select_disband_browser.mjs` 的 `--base-copy-edge`、`--game-copy-edge` 分別驗過指標停住仍捲動、預覽不寫入及放手後一次撤銷。編輯器 build/check、Vue LSP 通過；未執行 Lens（工具不可用）。
- `6a2c994` 已推送至 `github/main` 並部署到 `sadcloud`，僅替換編輯器容器（`dragon-editor-publication:6a2c994`）。線上 `/api/health` 回報 `initialized:true`，`/shell-ui.js`、`/shell-ui.css` 與提交產物逐位元組一致。玩家容器未重啟，發布指向與目錄摘要未變；未轉圖或重發遊戲。部署前設定與核驗收據位於 `/srv/dragon/rollback-program-6a2c994/`。

## CELL-MAP-DEPLOY｜生產已切換程式，未轉圖或重發遊戲

- `sadcloud` 部署 `d433c55`。切換前唯讀匯出當時唯一在架遊戲的 1.0 pin／包（19 章、6 資產），以候選程式及臨時 SQLite、分發桶與新 Chromium 實驗：前兩章 195 城開局、追加保存、跨章及標題讀回通過；不是既有玩家存檔或全戰役驗收。
- 生產 editor `dragon-editor-publication:d433c55`；player `dragon-player:f28fe55` 掛新 dist。靜態清單 `893a9b94ed8aea173a88732b059623653427dee6f39248a56e606900c8adf4d0`，逐檔核驗 1665 項。切換期間歸檔短暫 404、編輯器短暫 502，重試後歸檔及 shell 位元組符合、editor initialized、player healthy。首次線上冒煙過早點選畫布；等待正式標題就緒後，全新瀏覽器實際進第二章 `upper-2`、195 城，無 pageerror。
- 切換前後模板 v257／摘要、遊戲 copy 摘要、上架 1.0 pin 與目錄根均不變；未動玩家存檔。程式回滾資料在 `/srv/dragon/rollback-program-d433c55/` 與 `/srv/dragon/dist.live-before-d433c55`。下一步由使用者按需在基礎地圖預演轉換並保存，並非本次部署步驟。

## 開發批次交接（下列為部署前的驗證紀錄）

基礎地圖與遊戲地圖管理已共用單格編輯、撤銷、路城校驗與保存重讀；單格編輯源可編譯發布，新程式也可讀取已驗證的舊發布包。**此批僅交付程式、轉換工具及驗證，沒有部署，也沒有批次轉換生產模板或既有遊戲。** 提交前覆核：60 項地圖／素材庫／保存回歸通過，Vue LSP 覆蓋 37 個 SFC，編輯器產物與 Trial bundle 和來源一致。

### 決策與排障

| 問題 | 原因、修正與驗證 |
| --- | --- |
| 分層模板接近 64 MiB，保存可能回 413 | 不提高上限。轉換器讀取已保存的源，保留每格最終素材、規則地理、小地圖地理和道路；空格與明鋪 95 分開。首個無 policy 的舊 copy 被拒；僅在確認其底層逐格明確為 95 後才支持轉換，不猜未知底圖。 |
| 轉換後選區失效、放手仍選在原處 | 舊手勢找實例 ID，單格改按座標操作。移動原件與 Shift 複製裝飾分開；中心保留綁定，搬移同步主表及章節座標，不連帶搬城門。隔離 Chromium 驗過單／多選、拖放、撤銷、落點及保存重讀。 |
| 北平—右北平路紋已補，仍報孤立；有旁路時，斷路反而存得下 | 刪格會移除舊邊，補磚原本不重建；只查城市互達又會漏掉殘磚。現在以最終格面認證唯一門到門路段，更新章節鄰城；碰路城即檢查路段覆蓋與整網，失敗標紅、回 422 且不部分寫入。已綁定但完全無路的據點可保存，不等於允許殘段。純裝飾不觸發連通校驗。 |
| 工作台回饋與素材辨識 | Ctrl+Z 等同撤銷，輸入框例外；保存結果使用只可「確認」關閉的對話框。移除裸底標籤與格子懸停長提示，保留蒙板與無障礙說明。原版 `MMAP.MAP` 解碼與 `web/mmap_map.bin` 一致：177 出現 1008 格，72／190 為 0。依使用者決定僅隱藏 72／190 卡，保留 177；238 張單格卡＋4 組，256 個素材身份及舊圖不變。 |

### 驗證收據與邊界

- **轉換**：唯讀 dev 模板 v223（464×336）地圖＋定義／組合 JSON 64,530,600 → 單格地圖 884,224 bytes；遊戲 copy（384×264）58,480,487 → 666,109 bytes。兩份樣本各 195 城／258 路，逐格比對地形、規則地理、小地圖地理及路徑 mask；另比對 19 章編譯結果。這是**地圖資料大小**，不是整個遊戲包大小或玩家載入耗時。
- **編輯與持久化**：單格校驗、斷路／修復、裝飾保存分流批次 55 項通過；後續路城拖移及無路據點批次 42 項通過，含隔離 SQLite 保存重讀。基礎地圖 `--single-cell`、遊戲地圖 `--edge-growth` 分別驗過快捷鍵／保存彈窗；後者不是單格擴縮測試。素材庫批次 37 項及 build/check 通過。Vue LSP 有批次結果，沒有覆蓋全部變更 JS 的 LSP／Lens 結論；上述不是本次文檔整理重跑的成績。
- **新包發布與實玩**：192 城樣本與唯讀匯入的 dev 195 城／19 章副本，在隔離 HTTPS 編輯器轉換、改格、送審及批准。首次補路全鏈測試遇 `ECONNRESET`，測試端改用獨立連線後通過，未重送正式寫入。正式 reader 驗過前兩章新局、追加保存及跨章讀回；195 城包另核北平—右北平 19 格路線與鄰接、《呂布歸天》行軍接戰及《隱伏新野》月結。不是全戰役驗收。
- **舊包相容**：候選程式另讀 dev 已上架 1.7 原包，未轉源、未重發；隔離瀏覽器驗前兩章開局及存讀。生產 1.0 實際包、升級前已有玩家存檔未測，不能以 dev 結果代替。

**相關入口**：`web/src/content/authoring/{cellmap,cellplane,mapcompile}.js`（格式／編譯）；`web/src/editor/{roadchain,mappositionvalidation}.js`（成路／診斷）；`editor-ui/src/{BaseMapPanel.vue,mapcanvas.js,basemap.js,mapatomiccatalog.js}`（工作台）；`server/{mapworkspace,copyprofile,gamecopy,systembasemapstore}.js`（命令、權限與寫入）。隔離驗證入口及命令見[專案記憶 §5](../AGENTS.md#5-常用命令與分級驗證)。

### 生產基線與下一步

1. **上次核實，不是本輪部署**：`sadcloud` 程式 `53aa07d`；生產上架 1.0 與 dev 1.7 各自獨立。上次只清理分層模板 338 格中的 371 個被遮裝飾，v243 → v244，155,904 格的圖塊、兩種地理及診斷不變。程式回滾資料 `/srv/dragon/rollback-program-53aa07d/`、舊 dist `/srv/dragon/dist.live-before-53aa07d`；該次資料備份／清單 `/srv/dragon/cleanup-base-v243-371/`。v244 不是下次操作可假設的現行版本。
2. **上線前缺口**：用候選程式與當時生產上架的實際包做隔離相容檢查。通過則保留目錄、版本與舊包；不相容先暫緩或回滾程式，不就地改 formal、不批量下架。提交、推送、部署分別依當次授權。
3. **轉圖另行處理**：保護未保存的分頁；保留當時最新生產模板，由管理員明確預演、確認保存。先一致備份並核版本／摘要，保存後重讀，不用 dev 模板覆蓋；模板、各 copy 與發布包不是同一份資料。單格工作台尚無擴縮操作，小地圖圖片按鈕只是構想，均不列作已交付。

## 歷史收據與相容錨點

分層地圖早期流水見 `git show 53aa07d:docs/checkpoint-journal.md`；§195–231 見 `git show 22b287b:docs/checkpoint-journal.md`。其餘見[收據缺口](historical-receipts.md)。以下僅承接舊連結。

<a id="184-d2-c实现溢出旁表2bd9排空用户批c本地验证未push"></a><a id="186-d2-event-64p0p1隔离审计与一次性决策包未实施未push"></a>
<a id="79-sea-ground-1全幅海域基底与地面轮廓"></a><a id="80-atomic-catalog-1单格素材库与单层分类"></a><a id="81-atomic-preview-2分类更正植被核对与32px预览"></a><a id="82-atomic-spring-neutral-3固定春季与中立据点素材"></a><a id="84-map-space-4地图优先布局与对象右键菜单"></a><a id="85-map-space-5紧凑布局与原始比例"></a><a id="87-map-pan-lock-1地图拖动锁定切换"></a><a id="88-city-group-1四套配方与放置接缝待确认"></a><a id="89-city-group-preview-1据点组只读素材展示"></a>
[§73–194 地圖工作台與事件調度](checkpoint-journal-archive-73-194.md)。

<a id="37-前端架构决策编辑器采用-element-plus-默认主题与组件"></a><a id="49-共享头像文件及资产id数字重编号"></a>
[§37 預設主題決策](checkpoint-journal-archive-through-72.md#37-前端架构决策编辑器采用-element-plus-默认主题与组件)；[§49 頭像身份決策](checkpoint-journal-archive-through-72.md#49-共享头像文件及资产id数字重编号)。

<a id="10-014发布整理"></a><a id="11-015发布整理"></a><a id="6-render-layers-1测量脏层灾害播放器及断链整理"></a><a id="5-当前时钟系统逆向与重构本地完成"></a><a id="6-发布主线阻塞与下一步"></a><a id="8-用户指定五档提速"></a><a id="9-battle-text-reflow-1战术双方对白自动折行"></a><a id="10-录像反馈后的战略性能修复"></a><a id="11-编辑器vps部署前只读盘点"></a><a id="12-受限编辑器容器部署"></a><a id="13-固定库刷新与私有trial接续"></a><a id="16-当前版本资源门部署与只读巡检补强"></a><a id="19-后台框架壳editor-ui-1"></a><a id="20-账户管理组件化editor-ui-2"></a><a id="21-草稿与章节组件化editor-ui-3"></a><a id="22-阶段任务与结构展示editor-ui-4"></a><a id="23-只读素材库组件化editor-ui-5"></a><a id="30-上架限制与删除追踪组件化editor-ui-12"></a><a id="32-固定库身份合同授权修复与目标闭合editor-ui-14"></a><a id="33-后台迁移提交推送与受限上线"></a>
[§5–33 時鐘、表現、早期部署與 Vue 工作台](checkpoint-journal-archive-through-72.md)。
