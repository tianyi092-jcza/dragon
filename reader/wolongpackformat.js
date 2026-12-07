// `.wolongpack` 的格式定義：單一 SQLite 檔，只裝一款遊戲的發佈內容。
//
// 這份檔案刻意不含任何 node: 內建模組 import —— 桌面殼（standalone/store/pack.mjs）與
// 服務端（vps/standalone.mjs）共用同一段 DDL 與寫入順序，兩邊各自把 DatabaseSync 傳進來。
// 共用是為了不讓「包的欄位語意」出現兩份會漂移的副本：包是跨機器交付的檔案格式。
//
// 欄位語意與主庫一致（release/release_resource/release_chapter），匯入端逐 blob 驗 sha256。
export const PACK_FORMAT = 1;

export const PACK_SCHEMA = `
  CREATE TABLE pack_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE object (
    sha256 TEXT PRIMARY KEY CHECK (length(sha256) = 64),
    byte_length INTEGER NOT NULL CHECK (byte_length > 0),
    bytes BLOB NOT NULL
  );
  CREATE TABLE game (
    game_id TEXT PRIMARY KEY, name TEXT NOT NULL, listed INTEGER NOT NULL, deleted INTEGER NOT NULL,
    source TEXT NOT NULL, imported_at TEXT NOT NULL
  );
  CREATE TABLE release (
    game_id TEXT NOT NULL, release_id TEXT NOT NULL, ordinal TEXT NOT NULL, revision TEXT NOT NULL,
    source_digest TEXT NOT NULL, name TEXT NOT NULL, published_at TEXT NOT NULL, chapters TEXT NOT NULL,
    runtime_sha256 TEXT NOT NULL, runtime_version INTEGER NOT NULL, imported_at TEXT NOT NULL,
    PRIMARY KEY (game_id, release_id)
  );
  CREATE TABLE release_resource (
    game_id TEXT NOT NULL, release_id TEXT NOT NULL, role TEXT NOT NULL, sha256 TEXT NOT NULL,
    byte_length INTEGER NOT NULL, content_type TEXT NOT NULL,
    PRIMARY KEY (game_id, release_id, role)
  );
  CREATE TABLE release_chapter (
    game_id TEXT NOT NULL, release_id TEXT NOT NULL, chapter_id TEXT NOT NULL, position INTEGER NOT NULL,
    name TEXT NOT NULL, start_json TEXT NOT NULL, factions_json TEXT NOT NULL,
    PRIMARY KEY (game_id, release_id, chapter_id)
  );
`;

/**
 * 把一款遊戲的發佈內容寫進剛建立的包資料庫（呼叫端負責開檔／交易／關檔）。
 *
 * @param db        DatabaseSync 形狀（prepare/run）
 * @param meta      { gameId, releaseId, ordinal, createdAt, appVersion }
 * @param game      { game_id, name, listed, deleted, source, imported_at }
 * @param release   與主庫 release 同欄位的一列
 * @param resources [{ role, sha256, byteLength, contentType }]
 * @param chapters  [{ chapterId, position, name, start, factions }]（start/factions 已是 JSON 文字）
 * @param objects   [{ sha256, byteLength, bytes }]，必須覆蓋 runtime 與每個 resource
 */
export function writePackDatabase(db, { meta, game, release, resources, chapters, objects }) {
  db.exec(PACK_SCHEMA);
  db.exec(`PRAGMA user_version = ${PACK_FORMAT}`);
  const putMeta = db.prepare('INSERT INTO pack_meta(key, value) VALUES(?, ?)');
  putMeta.run('format', String(PACK_FORMAT));
  putMeta.run('gameId', meta.gameId);
  putMeta.run('createdAt', meta.createdAt);
  putMeta.run('appVersion', meta.appVersion ?? 'unknown');
  putMeta.run('releaseId', meta.releaseId);
  putMeta.run('ordinal', meta.ordinal);
  db.prepare('INSERT INTO game(game_id, name, listed, deleted, source, imported_at) VALUES(?, ?, ?, ?, ?, ?)')
    .run(game.game_id, game.name, game.listed, game.deleted, game.source, game.imported_at);
  db.prepare(`INSERT INTO release(game_id, release_id, ordinal, revision, source_digest, name, published_at, chapters,
    runtime_sha256, runtime_version, imported_at) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(release.game_id, release.release_id, release.ordinal, release.revision, release.source_digest, release.name,
      release.published_at, release.chapters, release.runtime_sha256, release.runtime_version, release.imported_at);
  const putObject = db.prepare('INSERT INTO object(sha256, byte_length, bytes) VALUES(?, ?, ?)');
  for (const row of objects) putObject.run(row.sha256, row.byteLength, row.bytes);
  const putResource = db.prepare('INSERT INTO release_resource(game_id, release_id, role, sha256, byte_length, content_type) VALUES(?, ?, ?, ?, ?, ?)');
  for (const row of resources) putResource.run(meta.gameId, meta.releaseId, row.role, row.sha256, row.byteLength, row.contentType);
  const putChapter = db.prepare('INSERT INTO release_chapter(game_id, release_id, chapter_id, position, name, start_json, factions_json) VALUES(?, ?, ?, ?, ?, ?, ?)');
  for (const row of chapters) putChapter.run(meta.gameId, meta.releaseId, row.chapterId, row.position, row.name, row.start, row.factions);
}
