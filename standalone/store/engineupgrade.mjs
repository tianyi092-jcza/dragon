// M4：引擎按檔案 sha256 增量升級。
// 身份 = static-release.json 的 sha256（與線上 programDigest、進包時的 importProgramTree 同一算法），
// 因此同一個引擎樹不論來自綠色包或服務端，digest 都一致。逐檔驗摘要，缺一片就不裝。
import { parseStaticReleaseShape } from '../../reader/staticreleaseformat.js';
import { logImport, nowISO, transaction } from './db.mjs';
import { currentProgram, sha256Of } from './program.mjs';

/** 已存在的位元組（任何版本共用）就直接用，避免重下；長度不符視為不可用。 */
function reusableObject(db, sha256, byteLength) {
  const row = db.prepare('SELECT byte_length FROM object WHERE sha256 = ?').get(sha256);
  return row !== undefined && row.byte_length === byteLength;
}

/**
 * 安裝服務端清單指定的引擎版本。
 * @param manifestBytes static-release.json 的原始位元組（不是重新序列化的 JSON）
 * @param publishedAt 清單附帶的發佈時間（HTTP 標頭），只作顯示
 * @param client 具 object(sha256) 的封包客戶端
 */
export async function installEngine(db, { manifestBytes, publishedAt = null, client, readBundled, onProgress, source = 'server' }) {
  const bytes = new Uint8Array(manifestBytes);
  const parsed = parseStaticReleaseShape(bytes);
  const digest = sha256Of(bytes);
  const existing = db.prepare('SELECT digest, file_count, byte_length FROM program WHERE digest = ?').get(digest);
  if (existing !== undefined) {
    transaction(db, () => setCurrent(db, digest));
    return { digest, fileCount: existing.file_count, byteLength: existing.byte_length, downloaded: 0, reused: true };
  }
  const downloads = [];
  for (const file of parsed.files) {
    if (reusableObject(db, file.sha256, file.byteLength)) continue;
    downloads.push(file);
  }
  const fetched = [];
  let downloaded = 0;
  let percent = 0;
  for (const file of downloads) {
    const local = readBundled?.(file.path);
    const reuse = local?.length === file.byteLength && sha256Of(local) === file.sha256;
    const objectBytes = reuse ? local : new Uint8Array(await client.object(file.sha256));
    if (!reuse) downloaded++;
    if (objectBytes.length !== file.byteLength) throw new Error(`引擎檔案長度不符：${file.path}`);
    if (!reuse && sha256Of(objectBytes) !== file.sha256) throw new Error(`引擎檔案摘要不符：${file.path}`);
    fetched.push({ ...file, bytes: objectBytes });
    const next = Math.floor(99 * fetched.length / downloads.length);
    if (next !== percent) onProgress?.(next);
    percent = next;
  }
  const byteLength = parsed.files.reduce((sum, file) => sum + file.byteLength, 0);
  transaction(db, () => {
    const putObject = db.prepare('INSERT OR IGNORE INTO object(sha256, byte_length, bytes) VALUES(?, ?, ?)');
    for (const row of fetched) putObject.run(row.sha256, row.byteLength, row.bytes);
    db.prepare(`INSERT INTO program(digest, source_tree_digest, file_count, byte_length, source, imported_at, is_current, published_at)
      VALUES(?, ?, ?, ?, ?, ?, 0, ?)`).run(digest, parsed.sourceTreeDigest, parsed.files.length, byteLength, source, nowISO(), publishedAt);
    const putFile = db.prepare('INSERT INTO program_file(digest, path, sha256, byte_length, kind) VALUES(?, ?, ?, ?, ?)');
    for (const file of parsed.files) putFile.run(digest, file.path, file.sha256, file.byteLength, file.kind);
    setCurrent(db, digest);
    logImport(db, { kind: 'program', subject: source, digest, detail: { fileCount: parsed.files.length, byteLength, downloaded } });
  });
  return { digest, fileCount: parsed.files.length, byteLength, downloaded, reused: false };
}

function setCurrent(db, digest) {
  db.prepare('UPDATE program SET is_current = 0 WHERE is_current = 1 AND digest <> ?').run(digest);
  db.prepare('UPDATE program SET is_current = 1 WHERE digest = ?').run(digest);
}

/** 版本資訊：應用版本另外由 main 提供；引擎版本取目前 is_current。 */
export function engineVersionInfo(db) {
  const current = currentProgram(db);
  if (current === null) return { digest: null, short: null, publishedAt: null, installedAt: null, fileCount: 0, byteLength: 0, source: 'none' };
  return { digest: current.digest, short: current.digest.slice(0, 12), publishedAt: current.published_at, installedAt: current.imported_at,
    fileCount: current.file_count, byteLength: current.byte_length, source: current.source };
}
