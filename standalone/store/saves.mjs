// 存檔交易的 SQLite 端。對應 web 端 gamesavestore 的 transaction(mode, action) 契約：
// 一次 action 內的 get/put/delete 全部落在同一個 BEGIN IMMEDIATE…COMMIT 之間，
// 任一錯誤就整批回滾（既有存檔與新存檔一起失敗，不留半批）。
//
// 這裡刻意只做「鍵 → 值」而不認識 format 3：目錄與正文的語意、摘要比對、
// 寫入序號都由 web/src/core/gamesavestore.js 決定，兩邊不得各有一套規則。
import { nowISO } from './db.mjs';

const CATALOG_SUFFIX = ':catalog-v3';
const RECORD_MARK = ':record:';

/** 由 gamesavecodec 的鍵反推 (gameId, slot)；非存檔鍵一律視為未知鍵，不猜測。 */
export function parseSaveKey(key) {
  if (typeof key !== 'string' || !key.startsWith('game:')) return null;
  if (key.endsWith(CATALOG_SUFFIX)) {
    const encoded = key.slice('game:'.length, -CATALOG_SUFFIX.length);
    const gameId = safeDecode(encoded);
    return gameId === null ? null : { kind: 'catalog', gameId };
  }
  const mark = key.lastIndexOf(RECORD_MARK);
  if (mark < 0) return null;
  const gameId = safeDecode(key.slice('game:'.length, mark));
  const slot = Number(key.slice(mark + RECORD_MARK.length));
  if (gameId === null || !Number.isSafeInteger(slot) || slot < 0) return null;
  return { kind: 'record', gameId, slot };
}

function safeDecode(value) {
  try { return decodeURIComponent(value); } catch { return null; }
}

/**
 * 建立交易橋。handle(payload) 由主進程的同步 IPC 呼叫，回傳值直接回給渲染進程。
 * 交易綁在單一連線上，因此同一時間只允許一個未結束的交易（單實例、單視窗下成立）。
 */
export function createSaveTransactionBridge({ db }) {
  let open = null; // 進行中的交易：{ mode }

  const read = key => {
    const parsed = parseSaveKey(key);
    if (parsed === null) {
      const row = db.prepare('SELECT value FROM save_meta WHERE key = ?').get(key);
      return row === undefined ? undefined : JSON.parse(row.value);
    }
    if (parsed.kind === 'catalog') {
      const row = db.prepare('SELECT json FROM save_catalog WHERE game_id = ?').get(parsed.gameId);
      return row === undefined ? undefined : JSON.parse(row.json);
    }
    const row = db.prepare('SELECT body_text, body_digest FROM save_record WHERE game_id = ? AND slot = ?').get(parsed.gameId, parsed.slot);
    return row === undefined ? undefined : { bodyText: row.body_text, bodyDigest: row.body_digest };
  };

  const write = (key, value) => {
    const parsed = parseSaveKey(key);
    if (parsed === null) {
      db.prepare('INSERT INTO save_meta(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
      return;
    }
    if (parsed.kind === 'catalog') {
      db.prepare(`INSERT INTO save_catalog(game_id, json, updated_at) VALUES(?, ?, ?)
        ON CONFLICT(game_id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at`)
        .run(parsed.gameId, JSON.stringify(value), nowISO());
      return;
    }
    db.prepare(`INSERT INTO save_record(game_id, slot, body_text, body_digest, updated_at) VALUES(?, ?, ?, ?, ?)
      ON CONFLICT(game_id, slot) DO UPDATE SET body_text = excluded.body_text, body_digest = excluded.body_digest, updated_at = excluded.updated_at`)
      .run(parsed.gameId, parsed.slot, value.bodyText, value.bodyDigest, nowISO());
  };

  const remove = key => {
    const parsed = parseSaveKey(key);
    if (parsed === null) { db.prepare('DELETE FROM save_meta WHERE key = ?').run(key); return; }
    if (parsed.kind === 'catalog') { db.prepare('DELETE FROM save_catalog WHERE game_id = ?').run(parsed.gameId); return; }
    db.prepare('DELETE FROM save_record WHERE game_id = ? AND slot = ?').run(parsed.gameId, parsed.slot);
  };

  const rollback = () => {
    if (open === null) return null;
    open = null;
    try { db.exec('ROLLBACK'); } catch { /* 已回滾或連線關閉；不吞掉呼叫端的原始錯誤 */ }
    return null;
  };

  function handle(payload) {
    if (payload === null || typeof payload !== 'object' || typeof payload.op !== 'string') throw new TypeError('save transaction payload required');
    switch (payload.op) {
      case 'begin':
        if (open !== null) throw new Error('save transaction already open');
        if (payload.mode !== 'readonly' && payload.mode !== 'readwrite') throw new TypeError('save transaction mode required');
        db.exec('BEGIN IMMEDIATE');
        open = { mode: payload.mode };
        return null;
      case 'get': return read(payload.key);
      case 'put':
        if (open?.mode !== 'readwrite') throw new Error('save transaction is read-only');
        write(payload.key, payload.value);
        return null;
      case 'delete':
        if (open?.mode !== 'readwrite') throw new Error('save transaction is read-only');
        remove(payload.key);
        return null;
      case 'commit':
        if (open === null) throw new Error('no save transaction open');
        open = null;
        db.exec('COMMIT');
        return null;
      case 'abort': return rollback();
      default: throw new TypeError(`unknown save transaction op: ${payload.op}`);
    }
  }

  /** 目錄摘要列表：只回標題頁需要的摘要，不讀正文（與 readGameSaveCatalogs 同形）。 */
  function readCatalogs() {
    const rows = db.prepare('SELECT game_id, json FROM save_catalog ORDER BY game_id').all();
    if (rows.length > 1000) throw new Error('save catalog count budget exceeded');
    let total = 0;
    const catalogs = rows.map(row => {
      let summary = null;
      try { summary = JSON.parse(row.json); } catch { /* 壞目錄照實回報，不當作不存在 */ }
      const ok = summary !== null && typeof summary === 'object' && Array.isArray(summary.rows);
      total += ok ? summary.rows.length : 0;
      if (total > 50000) throw new Error('save catalog row budget exceeded');
      return { gameId: row.game_id, state: ok ? 'summary-only' : 'corrupt-summary', rows: ok ? structuredClone(summary.rows) : [] };
    });
    return { catalogs, otherKeyCount: 0, bodiesRead: false };
  }

  /** 視窗關閉／渲染進程消失時必須回滾，不留下半個交易。 */
  const abort = rollback;
  return { handle, readCatalogs, abort, get active() { return open !== null; } };
}
