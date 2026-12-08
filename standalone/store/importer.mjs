// 匯入入口：本地 .wolongpack 檔（原生對話框選檔）與服務端下載都走這裡。
// 契約：整包先驗摘要 → 一個交易內完成入庫與（升級時的）存檔清理 → 失敗整批回滾。
import { logImport, transaction } from './db.mjs';
import { importRelease, insertReleaseRows } from './content.mjs';
import { readPack } from './pack.mjs';

const ordinalParts = ordinal => String(ordinal).split('.').map(part => Number(part));
function compareOrdinal(left, right) {
  const a = ordinalParts(left), b = ordinalParts(right);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const diff = (a[index] ?? 0) - (b[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * 升級＝同遊戲直接換最新版；存檔屬於舊版內容，整批清除且不留備份（已批准）。
 * 武將修改也一起清：升級後的本機版本要回到發佈檔的原始檔案（用戶明確要求「升級會丟失武將屬性」）。
 */
function clearSaves(db, gameId) {
  const catalog = db.prepare('DELETE FROM save_catalog WHERE game_id = ?').run(gameId).changes;
  const records = db.prepare('DELETE FROM save_record WHERE game_id = ?').run(gameId).changes;
  const overrides = db.prepare('DELETE FROM general_override WHERE game_id = ?').run(gameId).changes;
  return { catalogs: catalog, records, overrides };
}

/**
 * 匯入單檔包。
 * @param file .wolongpack 路徑
 * @param source 'file' | 'server'，只影響收據，不影響語意
 */
export function importPack(db, { file, source = 'file' }) {
  const pack = readPack(file); // 逐 blob 驗 sha256；任何不符直接拋出，不入庫
  const identity = {
    gameId: pack.game.game_id,
    releaseId: pack.release.release_id,
    ordinal: pack.release.ordinal,
    revision: pack.release.revision,
    sourceDigest: pack.release.source_digest,
  };
  const existing = db.prepare('SELECT release_id, ordinal FROM release WHERE game_id = ?').all(identity.gameId);
  if (existing.some(row => row.release_id === identity.releaseId)) {
    return { ...identity, reused: true, cleared: null, chapters: pack.chapters.length, resources: pack.resources.length };
  }
  const newest = existing.map(row => row.ordinal).sort(compareOrdinal).at(-1);
  if (newest !== undefined && compareOrdinal(identity.ordinal, newest) < 0) {
    throw new Error(`已安裝較新的版本（${newest}），不支援降版到 ${identity.ordinal}`);
  }
  const chapterRows = pack.chapters.map(row => ({ chapterId: row.chapterId, position: row.position, name: row.name, start: row.start, factions: row.factions }));
  let cleared = null;
  transaction(db, () => {
    insertReleaseRows(db, { identity, name: pack.release.name, publishedAt: pack.release.published_at, source,
      runtime: pack.runtime, resources: pack.resources, chapterRows, chaptersJson: pack.release.chapters });
    // 單機版一款遊戲只留一個已安裝發佈（舊版連同其資源／章節一起消失）。
    db.prepare('DELETE FROM release WHERE game_id = ? AND release_id <> ?').run(identity.gameId, identity.releaseId);
    if (existing.length > 0) {
      cleared = clearSaves(db, identity.gameId);
      logImport(db, { kind: 'saves-cleared', subject: identity.gameId, digest: null,
        detail: { reason: 'release-upgrade', from: existing.map(row => row.release_id), to: identity.releaseId, ...cleared } });
    }
  });
  return { ...identity, reused: false, cleared, chapters: pack.chapters.length, resources: pack.resources.length };
}

/** 開發／驗證用：直接由發佈目錄入庫（等同 M1 的 seed-dev，但走同一段入庫語意）。 */
export { importRelease };
