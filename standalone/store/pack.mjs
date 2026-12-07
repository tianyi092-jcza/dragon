// .wolongpack：單一 SQLite 檔，只裝「一款遊戲的發佈內容」（引擎樹另外走 M4 的增量升級）。
// 刻意與主庫同構（同欄位語意），匯入時不需要發佈目錄、不需要程式樹：
// 所有位元組（含原本落在引擎樹的共用 kao 圖）都已隨包帶上，逐 blob 驗 sha256 後才入庫。
import { DatabaseSync } from 'node:sqlite';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { sha256Of } from './program.mjs';
import { nowISO } from './db.mjs';

export { PACK_FORMAT } from '../../reader/wolongpackformat.js';
import { PACK_FORMAT, writePackDatabase } from '../../reader/wolongpackformat.js';

const PACK_FILE = 'wolong-pack.db';

const ordinalKey = ordinal => ordinal.split('.').map(part => Number(part));

/** 取該遊戲最新發佈（ordinal 逐段比大小，不用字串排序）。 */
function latestRelease(db, gameId) {
  const rows = db.prepare('SELECT * FROM release WHERE game_id = ?').all(gameId);
  if (rows.length === 0) throw new Error(`資料庫沒有這款遊戲的發佈：${gameId}`);
  return rows.sort((left, right) => {
    const a = ordinalKey(left.ordinal), b = ordinalKey(right.ordinal);
    for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
      const diff = (a[index] ?? 0) - (b[index] ?? 0);
      if (diff !== 0) return diff;
    }
    return 0;
  }).at(-1);
}

/**
 * 從主庫導出一款遊戲的單檔包。
 * @returns 包的 sha256 / 位元組數 / 內容統計，供清單與收據使用。
 */
export function writePack({ db, gameId, outFile, appVersion, createdAt = nowISO() }) {
  const game = db.prepare('SELECT * FROM game WHERE game_id = ?').get(gameId);
  if (game === undefined) throw new Error(`資料庫沒有這款遊戲：${gameId}`);
  const release = latestRelease(db, gameId);
  const resources = db.prepare('SELECT role, sha256, byte_length, content_type FROM release_resource WHERE game_id = ? AND release_id = ? ORDER BY role')
    .all(gameId, release.release_id);
  const chapters = db.prepare('SELECT chapter_id, position, name, start_json, factions_json FROM release_chapter WHERE game_id = ? AND release_id = ? ORDER BY position')
    .all(gameId, release.release_id);
  const digests = [release.runtime_sha256, ...resources.map(row => row.sha256)];
  const objects = digests.map(digest => {
    const row = db.prepare('SELECT sha256, byte_length, bytes FROM object WHERE sha256 = ?').get(digest);
    if (row === undefined) throw new Error(`主庫缺少位元組：${digest}`);
    return row;
  });

  if (existsSync(outFile)) rmSync(outFile);
  const pack = new DatabaseSync(outFile);
  try {
    pack.exec('PRAGMA journal_mode = DELETE');
    pack.exec('BEGIN IMMEDIATE');
    writePackDatabase(pack, {
      meta: { gameId, releaseId: release.release_id, ordinal: release.ordinal, createdAt, appVersion },
      game,
      release,
      resources: resources.map(row => ({ role: row.role, sha256: row.sha256, byteLength: row.byte_length, contentType: row.content_type })),
      chapters: chapters.map(row => ({ chapterId: row.chapter_id, position: row.position, name: row.name, start: row.start_json, factions: row.factions_json })),
      objects: objects.map(row => ({ sha256: row.sha256, byteLength: row.byte_length, bytes: row.bytes })),
    });
    pack.exec('COMMIT');
  } catch (error) {
    try { pack.exec('ROLLBACK'); } catch { /* 建包失敗時不必保留半成品 */ }
    pack.close();
    rmSync(outFile, { force: true });
    throw error;
  }
  pack.close();
  const bytes = new Uint8Array(readFileSync(outFile));
  return { file: outFile, name: PACK_FILE, sha256: sha256Of(bytes), byteLength: bytes.length, gameId,
    releaseId: release.release_id, ordinal: release.ordinal, revision: release.revision,
    runtimeSha256: release.runtime_sha256, resources: resources.length, chapters: chapters.length, createdAt };
}

/** 讀包並逐 blob 驗摘要：任何位元組與宣告不符就整包拒絕，不做「部分可用」。 */
export function readPack(file) {
  const pack = new DatabaseSync(file, { readOnly: true });
  try {
    const version = pack.prepare('PRAGMA user_version').get().user_version;
    if (version !== PACK_FORMAT) throw new Error(`包格式版本 ${version} 不支援（本程式支援 ${PACK_FORMAT}）`);
    const meta = Object.fromEntries(pack.prepare('SELECT key, value FROM pack_meta').all().map(row => [row.key, row.value]));
    if (meta.format !== String(PACK_FORMAT)) throw new Error('包格式標記不符');
    if (typeof meta.gameId !== 'string' || meta.gameId.length === 0) throw new Error('包缺少 gameId');
    const game = pack.prepare('SELECT * FROM game WHERE game_id = ?').get(meta.gameId);
    if (game === undefined) throw new Error('包內沒有對應的遊戲資料');
    const releases = pack.prepare('SELECT * FROM release WHERE game_id = ?').all(meta.gameId);
    if (releases.length !== 1) throw new Error(`包必須恰有一個發佈（找到 ${releases.length} 個）`);
    const [release] = releases;
    const verify = (sha256, byteLength, bytes) => {
      if (bytes.length !== byteLength) throw new Error(`位元組長度不符：${sha256}`);
      if (sha256Of(bytes) !== sha256) throw new Error(`位元組摘要不符：${sha256}`);
      return bytes;
    };
    const object = digest => {
      const row = pack.prepare('SELECT sha256, byte_length, bytes FROM object WHERE sha256 = ?').get(digest);
      if (row === undefined) throw new Error(`包缺少位元組：${digest}`);
      return verify(row.sha256, row.byte_length, new Uint8Array(row.bytes));
    };
    const resources = pack.prepare('SELECT role, sha256, byte_length, content_type FROM release_resource WHERE game_id = ? AND release_id = ? ORDER BY role')
      .all(meta.gameId, release.release_id)
      .map(row => ({ role: row.role, contentType: row.content_type,
        ref: { sha256: row.sha256, byteLength: row.byte_length, contentType: row.content_type },
        bytes: object(row.sha256) }));
    const chapters = pack.prepare('SELECT * FROM release_chapter WHERE game_id = ? AND release_id = ? ORDER BY position')
      .all(meta.gameId, release.release_id)
      .map(row => ({ chapterId: row.chapter_id, position: row.position, name: row.name, start: row.start_json, factions: row.factions_json }));
    return { meta, game, release, runtime: { sha256: release.runtime_sha256, version: release.runtime_version, bytes: object(release.runtime_sha256) },
      resources, chapters };
  } finally {
    pack.close();
  }
}
