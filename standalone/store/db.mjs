// 單一 SQLite 庫（data/wolong.db）。開庫即遷移；遷移失敗直接拋出，讓 main 拒啟動，
// 不做「建新庫」或「跳過版本」的自動修復——存檔與發佈內容都在同一個檔裡。
import { DatabaseSync } from 'node:sqlite';
import { migrations } from './schema.mjs';

const PRAGMAS = ['journal_mode = WAL', 'synchronous = FULL', 'foreign_keys = ON', 'busy_timeout = 5000'];

function migrate(db) {
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (!Number.isSafeInteger(version) || version > migrations.length) {
    throw new Error(`資料庫版本 ${version} 比本程式更新（支援 ${migrations.length}），請改用較新的程式`);
  }
  for (let index = version; index < migrations.length; index += 1) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(migrations[index]);
      db.exec(`PRAGMA user_version = ${index + 1}`);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw new Error(`資料庫遷移 v${index + 1} 失敗：${error?.message ?? error}`, { cause: error });
    }
  }
}

/** 單元測試與同步回調都在同一條連線上跑，因此交易只能是同步範圍（不得夾 await）。 */
export function openStore(file) {
  const db = new DatabaseSync(file);
  for (const pragma of PRAGMAS) db.exec(`PRAGMA ${pragma}`);
  migrate(db);
  return db;
}

export function transaction(db, work) {
  // 可重入：內層呼叫併入外層交易（單一條連線，SQLite 不支援嵌套 BEGIN）。
  // 只有最外層負責 COMMIT／ROLLBACK，因此「入庫 + 清存檔」仍是一個原子批次。
  if (db.transactionDepth > 0) {
    db.transactionDepth += 1;
    try { return work(); } finally { db.transactionDepth -= 1; }
  }
  db.exec('BEGIN IMMEDIATE');
  db.transactionDepth = 1;
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  } finally {
    db.transactionDepth = 0;
  }
}

export const nowISO = () => new Date().toISOString();

export function logImport(db, { kind, subject, digest = null, detail }) {
  db.prepare('INSERT INTO import_log(kind, subject, digest, detail, at) VALUES(?, ?, ?, ?, ?)').run(kind, subject, digest, JSON.stringify(detail), nowISO());
}

export function stateValue(db, key) {
  return db.prepare('SELECT value FROM app_state WHERE key = ?').get(key)?.value ?? null;
}

export function setStateValue(db, key, value) {
  db.prepare('INSERT INTO app_state(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}
