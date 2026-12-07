// 存檔層驗收：用真正的 web/src/core/gamesavestore.js（網頁版同一份程式）跑 SQLite 後端，
// 覆蓋寫入/讀取/衝突/刪除/交易回滾/落盤續存與本機篡改偵測。
// 不讀寫任何使用者存檔：整個測試在系統臨時目錄的獨立庫檔上跑。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { GameSaveConflictError, createGameSaveStore } from '../../web/src/core/gamesavestore.js';
import { openStore } from '../store/db.mjs';
import { createSaveTransactionBridge } from '../store/saves.mjs';

const require = createRequire(import.meta.url);
const { createSaveTransactionAdapter } = require('../savesadapter.cjs');

const GAME = 'game-aaaa-bbbb';
const INPUT = { gameId: GAME, slot: 0, releaseId: 'rel-1', releaseOrdinal: 1, chapterId: 'chapter-1',
  manifestDigest: 'a'.repeat(64), snapshot: { scenario: {}, ui: {}, phase: 'strategic' } };
const input = overrides => ({ ...INPUT, snapshot: { ...INPUT.snapshot }, ...overrides });

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'wolong-saves-'));
  const file = join(dir, 'wolong.db');
  const handles = [];
  t.after(() => {
    for (const db of handles) { try { db.close(); } catch { /* 已關閉 */ } }
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  return () => { const db = openStore(file); handles.push(db); return db; };
}

async function storeOn(db, gameId = GAME) {
  const bridge = createSaveTransactionBridge({ db });
  const createTransaction = createSaveTransactionAdapter(payload => bridge.handle(payload));
  return { bridge, store: createGameSaveStore({ gameId, createTransaction }) };
}

test('寫入／讀取／目錄／刪除走同一個 SQLite 交易', async t => {
  const db = fixture(t)();
  const { store } = await storeOn(db);
  assert.deepEqual(await store.list(), [], 'new database has no save rows');

  const written = await store.put(input({}));
  assert.equal(written.record.writeRevision, 1);
  assert.deepEqual((await store.list()).map(row => row.slot), [0]);

  const read = await store.get(0);
  assert.equal(read.record.slot, 0);
  assert.deepEqual(read.record.snapshot, INPUT.snapshot, 'snapshot round trips through SQLite');
  assert.equal(read.token.bodyDigest, written.token.bodyDigest);
  assert.equal(read.token.savedReleaseId, 'rel-1');

  // 期望值與現況不符必須拒絕，且不得覆寫
  await assert.rejects(() => store.put(input({ snapshot: { phase: 'battle' } }),
    { ...written.token, bodyDigest: 'b'.repeat(64) }), error => error instanceof TypeError || error instanceof GameSaveConflictError);
  assert.deepEqual((await store.get(0)).record.snapshot, INPUT.snapshot);

  assert.equal(await store.compareDelete(written.token), true);
  assert.equal(await store.get(0), null);
  assert.deepEqual(await store.list(), []);
});

test('action 拋錯整批回滾，已寫入的正文不落地；唯讀交易拒絕寫', async t => {
  const db = fixture(t)();
  const bridge = createSaveTransactionBridge({ db });
  const createTransaction = createSaveTransactionAdapter(payload => bridge.handle(payload));
  const key = `game:${encodeURIComponent(GAME)}:record:3`;
  await assert.rejects(() => createTransaction('readwrite', (store, request, done) => {
    request(store.put({ bodyText: 'x', bodyDigest: 'c'.repeat(64) }, key));
    done(true);
    throw new Error('boom');
  }), /boom/);
  assert.equal(bridge.active, false, 'transaction closed after failure');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM save_record').get().n, 0, 'rollback removed the staged write');
  await assert.rejects(() => createTransaction('readonly', (store, request) => {
    request(store.put({ bodyText: 'y', bodyDigest: 'd'.repeat(64) }, key));
  }), /read-only/);
});

test('落盤後重開仍在，且本機篡改正文會被摘要檢查抓到', async t => {
  const open = fixture(t);
  const first = open();
  const { store } = await storeOn(first);
  const written = await store.put(input({ slot: 1 }));
  first.close();

  const second = open();
  const { store: reopened } = await storeOn(second);
  const read = await reopened.get(1);
  assert.equal(read.token.bodyDigest, written.token.bodyDigest);
  assert.deepEqual((await reopened.list()).map(row => row.slot), [1]);

  second.prepare('UPDATE save_record SET body_text = ? WHERE slot = 1').run(JSON.stringify({ forged: true }));
  await assert.rejects(() => reopened.get(1), /digest mismatch|identity|invalid/i);
});

test('目錄摘要列表只讀 save_catalog', async t => {
  const db = fixture(t)();
  const { store, bridge } = await storeOn(db);
  await store.put(input({ slot: 2 }));
  const listed = bridge.readCatalogs();
  assert.equal(listed.bodiesRead, false);
  assert.equal(listed.catalogs.length, 1);
  assert.equal(listed.catalogs[0].gameId, GAME);
  assert.equal(listed.catalogs[0].state, 'summary-only');
  assert.deepEqual(listed.catalogs[0].rows.map(row => row.slot), [2]);
});
