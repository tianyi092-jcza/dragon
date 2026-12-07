// 引擎樹入庫。digest = static-release.json 的 sha256（與線上 programDigest 同一算法），
// 因此單機包能與線上部屬逐位元組對齊同一個引擎版本。逐檔驗 sha256 後才寫入。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseStaticReleaseShape } from '../../reader/staticreleaseformat.js';
import { logImport, nowISO, transaction } from './db.mjs';

export const sha256Of = bytes => createHash('sha256').update(bytes).digest('hex');

export function readProgramManifest(dir) {
  const bytes = new Uint8Array(readFileSync(join(dir, 'static-release.json')));
  return { bytes, digest: sha256Of(bytes), parsed: parseStaticReleaseShape(bytes) };
}

/** 讀 dist 目錄的每個檔案；缺檔或摘要不符即中止整批（不留半批引擎）。 */
export function importProgramTree(db, { dir, source = 'dist', makeCurrent = true, publishedAt = null }) {
  const manifest = readProgramManifest(dir);
  const existing = db.prepare('SELECT digest, file_count, byte_length FROM program WHERE digest = ?').get(manifest.digest);
  if (existing) {
    if (makeCurrent) transaction(db, () => setCurrent(db, manifest.digest));
    return { digest: manifest.digest, fileCount: existing.file_count, byteLength: existing.byte_length, reused: true };
  }
  const rows = manifest.parsed.files.map(file => {
    const bytes = new Uint8Array(readFileSync(join(dir, file.path)));
    if (bytes.length !== file.byteLength) throw new Error(`引擎檔案長度不符：${file.path}（宣告 ${file.byteLength}，實際 ${bytes.length}）`);
    if (sha256Of(bytes) !== file.sha256) throw new Error(`引擎檔案摘要不符：${file.path}`);
    return { ...file, bytes };
  });
  const byteLength = rows.reduce((sum, row) => sum + row.byteLength, 0);
  transaction(db, () => {
    const putObject = db.prepare('INSERT OR IGNORE INTO object(sha256, byte_length, bytes) VALUES(?, ?, ?)');
    for (const row of rows) putObject.run(row.sha256, row.byteLength, row.bytes);
    db.prepare(`INSERT INTO program(digest, source_tree_digest, file_count, byte_length, source, imported_at, is_current, published_at)
      VALUES(?, ?, ?, ?, ?, ?, 0, ?)`).run(manifest.digest, manifest.parsed.sourceTreeDigest, rows.length, byteLength, source, nowISO(), publishedAt);
    const putFile = db.prepare('INSERT INTO program_file(digest, path, sha256, byte_length, kind) VALUES(?, ?, ?, ?, ?)');
    for (const row of rows) putFile.run(manifest.digest, row.path, row.sha256, row.byteLength, row.kind);
    if (makeCurrent) setCurrent(db, manifest.digest);
    logImport(db, { kind: 'program', subject: source, digest: manifest.digest, detail: { fileCount: rows.length, byteLength } });
  });
  return { digest: manifest.digest, fileCount: rows.length, byteLength, reused: false };
}

function setCurrent(db, digest) {
  db.prepare('UPDATE program SET is_current = 0 WHERE is_current = 1 AND digest <> ?').run(digest);
  db.prepare('UPDATE program SET is_current = 1 WHERE digest = ?').run(digest);
}

export function currentProgram(db) {
  return db.prepare('SELECT digest, file_count, byte_length, imported_at, published_at, source FROM program WHERE is_current = 1').get() ?? null;
}

export function programFile(db, digest, path) {
  const row = db.prepare('SELECT o.bytes, o.byte_length, o.sha256 FROM program_file f JOIN object o ON o.sha256 = f.sha256 WHERE f.digest = ? AND f.path = ?').get(digest, path);
  return row ? new Uint8Array(row.bytes) : null;
}

/** 引擎樹裡某個相對路徑的位元組（含 kao/ 這類隨程式附帶的共用資源）。 */
export function programAsset(db, path) {
  const current = currentProgram(db);
  return current === null ? null : programFile(db, current.digest, path);
}
