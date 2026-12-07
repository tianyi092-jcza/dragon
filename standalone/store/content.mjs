// 遊戲發佈入庫。發佈內容不可變：同 (gameId, releaseId) 重複匯入只驗不改；
// 同 ordinal 換 releaseId 等於升級，舊發佈整列刪除（存檔清理屬 M3 的升級流程）。
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { validateRuntimeRoot } from '../../reader/chapter-runtime.js';
import { parseJSON, runtimeBase, validateRuntimeReference } from '../../web/src/player/runtimecontract.js';
import { logImport, nowISO, setStateValue, transaction } from './db.mjs';
import { sha256Of } from './program.mjs';

const RUNTIME_NAME = /^runtime-([a-f0-9]{64})\.json$/;

/** 讀一個線上發佈目錄（artifacts/<game>/<ordinal>/<release>/）並驗證整份索引。 */
export function readReleaseDirectory(dir) {
  const absolute = resolve(dir);
  const names = readdirSync(absolute).filter(name => RUNTIME_NAME.test(name));
  if (names.length !== 1) throw new Error(`發佈目錄必須恰有一個 runtime-*.json：${absolute}（找到 ${names.length} 個）`);
  const runtimeBytes = new Uint8Array(readFileSync(join(absolute, names[0])));
  const runtimeSha = sha256Of(runtimeBytes);
  if (names[0] !== `runtime-${runtimeSha}.json`) throw new Error(`runtime 檔名與內容摘要不符：${names[0]}`);
  const root = parseJSON(runtimeBytes);
  const identity = { gameId: root.gameId, releaseId: root.releaseId, ordinal: root.ordinal, revision: root.revision, sourceDigest: root.sourceDigest };
  const reference = { key: `${runtimeBase(identity)}runtime-${runtimeSha}.json`, sha256: runtimeSha, byteLength: runtimeBytes.length, contentType: 'application/json' };
  validateRuntimeReference(identity, reference);
  validateRuntimeRoot(root, identity, root.chapters);
  const base = runtimeBase(identity);
  return { dir: absolute, identity, root, base, runtimeBytes, runtimeSha, reference };
}

/** 資源位元組來源：發佈目錄優先，其次引擎樹（kao/ 等共用資源隨程式附帶，不進發佈包）。 */
function resolveResourceBytes(release, key, readProgramAsset) {
  const relative = key.startsWith(release.base) ? key.slice(release.base.length) : key;
  const local = resolve(release.dir, relative);
  if (local !== release.dir && !local.startsWith(release.dir + sep)) throw new Error(`資源路徑越界：${key}`);
  if (existsSync(local)) return { bytes: new Uint8Array(readFileSync(local)), source: 'release' };
  const shared = readProgramAsset(relative);
  if (shared && shared.length > 0) return { bytes: shared, source: 'program' };
  throw new Error(`缺少資源位元組：${key}`);
}

/**
 * @param meta 名稱與發佈時間不屬於索引檔案本身，由呼叫端（發佈清單／包清單）提供。
 */
export function importRelease(db, { dir, name, publishedAt, source = 'distribution', readProgramAsset }) {
  const release = readReleaseDirectory(dir);
  const { identity } = release;
  const existing = db.prepare('SELECT runtime_sha256, name, published_at FROM release WHERE game_id = ? AND release_id = ?').get(identity.gameId, identity.releaseId);
  if (existing) {
    if (existing.runtime_sha256 !== release.runtimeSha) throw new Error(`發佈 ${identity.releaseId} 已存在且內容不同，不可變內容不得覆寫`);
    return { ...identity, reused: true, chapters: release.root.chapters.length };
  }
  // 資源位元組：v1 全在 root.resources；v2 每章一個索引（root.indexes[i]），資源在章索引裡。
  // v2 的 role 加章前綴，否則 19 章的 manifest／asset:* 會撞 release_resource 主鍵；
  // 讀取端（contentserver）只按 sha 從 object 取 blob，所以前綴不影響執行期解析。
  const provision = (role, ref) => {
    const { bytes, source: origin } = resolveResourceBytes(release, ref.key, readProgramAsset);
    if (bytes.length !== ref.byteLength) throw new Error(`資源長度不符：${role}（宣告 ${ref.byteLength}，實際 ${bytes.length}）`);
    if (sha256Of(bytes) !== ref.sha256) throw new Error(`資源摘要不符：${role}`);
    return { role, ref, bytes, origin };
  };
  const resources = [];
  if (release.root.version === 1) {
    for (const [role, ref] of Object.entries(release.root.resources)) resources.push(provision(role, ref));
  } else {
    if (!Array.isArray(release.root.indexes) || release.root.indexes.length !== release.root.chapters.length)
      throw new Error(`runtime v2 章索引數量不符：${release.dir}`);
    for (const [position, chapterId] of release.root.chapters.entries()) {
      const indexRef = release.root.indexes[position];
      const indexBytes = provision(`index:${chapterId}`, indexRef);
      resources.push(indexBytes);
      const childIndex = parseJSON(indexBytes.bytes);
      if (!childIndex?.resources) throw new Error(`章索引缺少資源表：${chapterId}`);
      for (const [role, ref] of Object.entries(childIndex.resources)) resources.push(provision(`chapter:${chapterId}:${role}`, ref));
    }
  }
  const chapterRows = (release.root.chapterIndex ?? []).map((row, position) => ({
    chapterId: row.chapterId,
    position,
    name: row.name,
    start: JSON.stringify(row.start),
    factions: JSON.stringify(row.factions),
  }));
  insertReleaseRows(db, { identity, name, publishedAt, source, runtime: { sha256: release.runtimeSha, bytes: release.runtimeBytes, version: release.root.version },
    resources, chapterRows, chaptersJson: JSON.stringify(release.root.chapters),
    fromProgram: resources.filter(row => row.origin === 'program').length });
  return { ...identity, reused: false, chapters: release.root.chapters.length, resources: resources.length };
}

/**
 * 發佈入庫核心：目錄匯入與 .wolongpack 匯入共用同一段語意（不可變、同 ordinal 換版、摘要已驗）。
 * 位元組由呼叫端準備好，這裡不讀磁碟、不猜來源。
 */
export function insertReleaseRows(db, { identity, name, publishedAt, source, runtime, resources, chapterRows, chaptersJson, fromProgram = 0 }) {
  transaction(db, () => {
    db.prepare(`INSERT INTO game(game_id, name, listed, deleted, source, imported_at) VALUES(?, ?, 1, 0, ?, ?)
      ON CONFLICT(game_id) DO UPDATE SET name = excluded.name, deleted = 0`).run(identity.gameId, name, source, nowISO());
    db.prepare('DELETE FROM release WHERE game_id = ? AND ordinal = ?').run(identity.gameId, identity.ordinal);
    const putObject = db.prepare('INSERT OR IGNORE INTO object(sha256, byte_length, bytes) VALUES(?, ?, ?)');
    putObject.run(runtime.sha256, runtime.bytes.length, runtime.bytes);
    for (const { ref, bytes } of resources) putObject.run(ref.sha256, ref.byteLength, bytes);
    db.prepare(`INSERT INTO release(game_id, release_id, ordinal, revision, source_digest, name, published_at, chapters, runtime_sha256, runtime_version, imported_at)
      VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(identity.gameId, identity.releaseId, identity.ordinal, identity.revision, identity.sourceDigest,
      name, publishedAt, chaptersJson, runtime.sha256, runtime.version, nowISO());
    const putResource = db.prepare('INSERT INTO release_resource(game_id, release_id, role, sha256, byte_length, content_type) VALUES(?, ?, ?, ?, ?, ?)');
    for (const { role, ref } of resources) putResource.run(identity.gameId, identity.releaseId, role, ref.sha256, ref.byteLength, ref.contentType);
    const putChapter = db.prepare('INSERT INTO release_chapter(game_id, release_id, chapter_id, position, name, start_json, factions_json) VALUES(?, ?, ?, ?, ?, ?, ?)');
    for (const row of chapterRows) putChapter.run(identity.gameId, identity.releaseId, row.chapterId, row.position, row.name, row.start, row.factions);
    logImport(db, { kind: 'release', subject: `${identity.gameId}/${identity.releaseId}`, digest: runtime.sha256,
      detail: { ordinal: identity.ordinal, resources: resources.length, chapters: chapterRows.length, fromProgram } });
    bumpContentState(db);
  });
}

/** 目錄代次：任何發佈變動都要換代，客戶端據此判斷「清單已換」。 */
export function bumpContentState(db) {
  const rows = db.prepare('SELECT game_id, release_id, ordinal, revision, source_digest FROM release ORDER BY game_id').all();
  const digest = sha256Of(new TextEncoder().encode(JSON.stringify(rows.map(row => [row.game_id, row.release_id, row.ordinal, row.revision, row.source_digest]))));
  const current = db.prepare("SELECT value FROM app_state WHERE key = 'content.generation'").get();
  const generation = (current === undefined ? 0 : Number(current.value)) + 1;
  setStateValue(db, 'content.generation', String(generation));
  setStateValue(db, 'content.digest', digest);
  return { generation, digest };
}

export function contentState(db) {
  const read = key => db.prepare('SELECT value FROM app_state WHERE key = ?').get(key)?.value;
  return { generation: Number(read('content.generation') ?? 1), digest: read('content.digest') ?? '0'.repeat(64) };
}

/** registry 目錄列（只看在架未刪除的遊戲，取其 ordinal 最大的發佈）。 */
export function directoryRows(db) {
  return db.prepare(`SELECT r.game_id AS gameId, g.name AS name, r.release_id AS releaseId, r.ordinal AS ordinal,
      r.revision AS revision, r.source_digest AS sourceDigest, r.published_at AS publishedAt, r.chapters AS chaptersJson
    FROM release r JOIN game g ON g.game_id = r.game_id
    WHERE g.listed = 1 AND g.deleted = 0
    ORDER BY r.game_id`).all().map(row => ({ ...row, chapters: JSON.parse(row.chaptersJson), chaptersJson: undefined }));
}
