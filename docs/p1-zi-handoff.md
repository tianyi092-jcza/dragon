# P1 交接：发布路径回填武将「字」（zi）

状态：**已闭环并上线（2026-12-08 UTC）。** 写入路径＋发布回填＋单测均绿；程序已部署（`a3775d0`、static `23db0e06…`、编辑器镜像 `water-a3775d0`）；**内容未重发**（无「字」数据，见下）。

## 背景事实（2026-12-08 只读核查，VPS `data/editor.sqlite`）

- 草稿 `game_copies.data_json`：19 章 / **2413 个武将槽，带 `zi` 的数量 = 0**；槽位 keys 为
  `idx, attr, portrait, name, hao, ability, battle_rating, assignment_budget, ...`。
- 已发布 `published_pack_chapters.state_json`：同样没有 `zi`。
- `data_json` 顶层有 `generals`（游戏级武将定义），其中**有 `zi`**（文本里能搜到 `"zi"`）。
- 结论：字只在定义层，从未合并进章节槽位；直接发布会**白付代价**（新 releaseId → 线上存档全部失效，但 `zi` 仍为空）。

## 已完成（commit `d1c1c92` 起）

写入路径已带 `zi`：

- `web/src/content/authoring/chaptermaterialize.js`：`emptyGeneralSlot()` 含 `zi: ""`。
- `web/src/content/authoring/gamesource.js`：`GENERAL_TEXT_FIELDS`、章节武将允许键、`assignGeneralToChapterState` 记录构造均含 `zi`。
- `web/src/content/authoring/generaldefinitions.js`：保存定义时写回 `slot.zi`，新槽位带 `zi`。

已验证：`emptyGeneralSlot(0).zi === ''`；`assignGeneralToChapterState({name, zi, hao, portrait})` 落库正确；未知键仍被拒。

## P1 本体（已完成，2026-12-09）

1. 定位：章节 state 的发布序列化点在 `server/playpacks.js` 的 `PublishedPacks.prepare()`
   （`chapters: Object.entries(states).map(([id, state]) => [id, JSON.stringify(state)])`），
   写入 `published_pack_chapters.state_json`。三条入口都经它：正式发布
   `editorapp.js` 的 `playPacks.prepare(captured.game)`、章节候选
   `chapterworldcandidate.js` 的 `prepareChapterCandidate`、预览 `editorapp.js:1193`。
2. 归一化：`web/src/content/authoring/gamesource.js` 新增纯函数 `attachGeneralZi(states, generals)`，
   按 `slot.generalId` 取 `generals[generalId].zi`，**槽位已有非空 `zi` 时不覆盖**；无定义、无 zi
   或非字符串一律不动，返回补写条数。`playpacks.prepare` 在章循环之后、`JSON.stringify` 之前调用它，
   与既有 `attachCityRegions` 同一位置同一性质（只改发布快照，不动生产库原始 JSON）。
3. 单测 `tools/verify_general_zi_publish.mjs`（`node --test`，3 项）：
   - 纯函数：定义层回填、槽位自帶值优先、未知/空 id 跳过、幂等、`states` 非对象抛错。
   - 发布快照：`PublishedPacks.prepare` → `snapshotPrepared().chapters[0].state_json` 断言
     `zi` 已回填、章内覆盖值保留、作者侧原始 JSON 未被改。
   - 旧副本（无 `game.generals`）发布不受影响。
4. 重建链已跑：`node tools/build_trial_web_bundle.mjs`（trialweb 300 档 / `f131b89c…`；
   `trialapp.txt`、`playapp.txt` 未变）→ `node tools/prepare_deploy.mjs`
   （`static-release` `2577cd7a…`、source tree `30d71545…`、1479 档）→
   `node standalone/tools/seed-dev.mjs`（program digest 同 `2577cd7a…`，release `1.7` 复用）。
5. 回归：`tools/verify_city_region_card.mjs`、`tools/verify_publish_triplets.mjs` 通过；
   `node tools/verify_chapter_world_packs.mjs 8c05e6a0-…`（真实章节候选发布路径）通过。

### 关键发现：现在还没有「字」数据可发

本地开发库（`.dragon-analysis/basemaps-dev-store/editor.sqlite`，游戏
`8c05e6a0-f9ed-4be2-b25a-dd6c57ac4bce`）实测：19 章 / 2432 槽，槽位 `zi` = 0；
**466 条定义全部有 `zi` 键但值为空字符串**（`zi: ""`），`attachGeneralZi` 回填 0 条。
即「文本里能搜到 `zi`」只是字段存在，不是有字。

生产库同口径（容器内 `node:sqlite` 只读复核，2026-12-08）：19 章 / 2432 槽 `zi`=0、466 条定义
`zi` 全空、已发布 19 章 2432 槽 `zi`=0。故这次重发只是版本号前进，玩家可见数据不变。

## 重发结果（2026-12-08 09:47 UTC，用户明确要求「空跑版本号可以」）

- 走真实 HTTP 链（容器内 `node:http` 显式 `Host: dragon-editor.720108.xyz`，undici/fetch 会丢 Host
  导致 `ORIGIN_REJECTED`）：`copy/validate` → `copy/submission` → `copy/approve`（admin `tianyi`）。
- 结果：`ordinal 1.4 → 1.5`、`releaseId c62e67ee-47d8-42ac-96dd-6423fd9b0b9e`、`copyDigest b814e22c…`；
  `published_packs.revision=1.5`、`published_pack_chapters` 19 行、registry `generation 6`
  （digest `ee8036e4…`）、分发账本 `6/6/null`。玩家存档按用户要求不做兼容。
- **单机版对齐**：单机包不再用 `seed-dev`（它只吃单 runtime 根的 v1 发布目录，章节世界是 20 个
  `runtime-*.json`），改从生产 `GET /play-api/v1/package?game=<gameId>` 取——服务端按在架 release
  现打并逐 blob 校验：5,672,960 字节、sha256 `c4e2f5f3c86fa5a8e405ea0827ce998305aee257691203e8501d0140207b516f`，
  重命名 `臥龍傳-重構-1.5.wolongpack` 覆盖旧 1.4 包后 `build_standalone_release --with-packs --zip`：
  `programDigest 23db0e06…`、1564 档 / 503,626,135 字节、zip 273,710,104 字节。
- **一致性证据**（1.4 包 vs 1.5 包逐表比对）：`release_chapter` 19 行、`game` 行完全一致；
  `release_resource` 只有 19 个 `index:<chapter>` 与 19 个 `chapter:<id>:manifest` 换摘要，且这些 JSON
  仅 `identity`/`releaseId`/`ordinal`/`revision`/`resources`/`assets`/`minimapAssets` 等身份与指针字段不同，
  章状态字节相同。即网页版与单机版剧本数据同源同内容。

## 待做（需用户批准）

6. ~~`standalone/tools/build_standalone_release.mjs --with-packs --zip`~~ 已做：先用 VPS 产出的 dist 覆盖本机 `dist/`（见环境坑第 3 条），再打包；`standalone/releases/0.1.0.json` 的 `programDigest` 为 `23db0e06…`（＝线上），1564 档／480.3 MiB、zip 261 MiB、随包《臥龍傳·重構 1.4》。
7. ~~部署~~ 已做：`publication.env` 三处 pin（`23db0e06…`／`30d71545…`／同 digest 前缀）、nginx 唯一 digest 块指向 `/srv/dragon/dist/`、`rsync -a --delete` 覆盖 1479 档、编辑器镜像 `dragon-editor-publication:water-a3775d0` 重建并 `--force-recreate editor`。镜像内 `verifyInstalledProgram` 对 `30d71545…` 通过；registry `generation 5` 与账本一致；`control/programs/23db0e06….json` 已登记。回滚点见 journal。
8. ~~发布《臥龍傳·重構》前必须再向用户确认一次~~ 已重发（见上「重发结果」）：用户批准空跑版本号，
   1.4 → 1.5、`releaseId c62e67ee…`、线上存档按用户要求不兼容；单机包已换成同一 release 的
   `/play-api/v1/package` 产物。**填字后若要再发，仍须重新确认一次**（同样会换 releaseId、废存档）。

## 环境坑（务必遵守）

- `.gitattributes` 把 `web/src/content/authoring/gamesource.js`、`originalroadarrival.js`、
  `web/index.html` 钉成 `text eol=crlf`。用脚本改这几个文件必须保留 CRLF，否则本地 dist 与
  Linux checkout 字节不同 → 编辑器 `INSTALLED_PROGRAM_INVALID`（现象：bundle 与 dist 逐档 sha 全一致却报错）。
  本次改 `gamesource.js`／`server/playpacks.js` 用脚本写 `\r\n`，改后核 `lone lf = 0`。
- `/srv/dragon/dist` 是容器 bind mount 源：用 `rsync -a --delete` 覆盖内容，**不要**删除目录后重建。
- 本机 `node tools/prepare_deploy.mjs` 的 inventory digest **不等于**线上：本机 `core.autocrlf=true` 会给 7 个未声明 `eol` 的文字档补 CRLF（`battle_talk.json`、`road_graph.json`、`intro/scene.html`、`grf/music/playback.json`、`grf/march_markers/manifest.json`、`font/OFL-Oswald.txt`、`static-release.json`），`sourceTreeDigest` 却相同。要出与线上一致的 `programDigest`（单机包用），先在 VPS `sh vps/manual-static-build.sh` 构建，再 `tar` 拉回覆盖本机 `dist/`。
