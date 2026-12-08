# P1 交接：发布路径回填武将「字」（zi）

状态：**代码已支持写入路径，尚未在发布路径回填；内容未重发。**
本文件是给下一个会话的执行单，避免重复排查。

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

## 待做（P1 本体）

在**发布编译**前，把定义层的 `zi` 回填进章节槽位（不改生产库原始 JSON）：

1. 定位发布时把章节 state 序列化成 `published_pack_chapters.state_json` 的位置
   （`server/playpacks.js` 写入该表；编译入口在 `server/` 的章节编译链路，
   可能经 `server/chapterworldcandidate.js` / `server/datacompiler.js` / `web/src/content/authoring/*`）。
2. 在序列化之前做一次归一化：对每章 `state.generals` 的每个槽位，若 `slot.generalId`
   能在 `game.generals[generalId]` 找到且其 `zi` 非空，则 `slot.zi = definition.zi`；
   槽位已有 `zi` 时不覆盖（保留章内覆盖语义）。
3. 加单测：构造「槽位无 zi + 定义层有 zi」的样例，断言编译产物 `zi` 存在；再断言槽位自带
   `zi` 时以槽位为准。
4. 重建链：`node tools/build_trial_web_bundle.mjs` → `node tools/prepare_deploy.mjs` →
   `standalone/tools/seed-dev.mjs` → `node standalone/tools/build_standalone_release.mjs --with-packs --zip`。
5. 部署：静态 digest + `publication.env`（三个 `STATIC_*`）+ nginx 唯一 digest 块 + `rsync -a --delete`
   覆盖 `/srv/dragon/dist`（**不要 `rm -rf` 目录**，会破坏 bind mount）+ 编辑器镜像
   `dragon-editor-publication:water-<sha>`；`server/public/trialweb.txt` 变动会让编辑器
   `INSTALLED_PROGRAM_INVALID`，必须一起重建。
6. **发布《臥龍傳·重構》前必须再向用户确认一次**：会产生新 releaseId，线上玩家现有存档全部失效，
   版本号前进（1.4 → 1.5）。

## 环境坑（务必遵守）

- `.gitattributes` 把 `web/src/content/authoring/gamesource.js`、`originalroadarrival.js`、
  `web/index.html` 钉成 `text eol=crlf`。用脚本改这几个文件必须保留 CRLF，否则本地 dist 与
  Linux checkout 字节不同 → 编辑器 `INSTALLED_PROGRAM_INVALID`（现象：bundle 与 dist 逐档 sha 全一致却报错）。
- `/srv/dragon/dist` 是容器 bind mount 源：用 `rsync -a --delete` 覆盖内容，**不要**删除目录后重建。
