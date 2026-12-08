// M3 驗收：.wolongpack 建包／驗摘要／原子入庫／冪等／升級清存檔／降版拒絕，
// 以及 mock 服務端三個端點（engine 清單、整包、白名單 object）。
// 全部在系統臨時目錄，不碰使用者存檔或開發庫。
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { createGameSaveStore } from '../../web/src/core/gamesavestore.js';
import { importRelease, insertReleaseRows } from '../store/content.mjs';
import { openStore } from '../store/db.mjs';
import { importPack } from '../store/importer.mjs';
import { deleteGame } from '../store/deletegame.mjs';
import { readPack, writePack } from '../store/pack.mjs';
import { createPackageClient } from '../net/packageclient.mjs';
import { createMockServer } from './mock-server.mjs';
import { createSaveTransactionBridge } from '../store/saves.mjs';

const require = createRequire(import.meta.url);
const { createSaveTransactionAdapter } = require('../savesadapter.cjs');

const REPO = resolve(import.meta.dirname, '../..');
const DIST = join(REPO, 'dist');
const RELEASE_DIR = join(REPO, '.dragon-analysis/basemaps-dev-store/distribution/artifacts',
  '8c05e6a0-f9ed-4be2-b25a-dd6c57ac4bce/1.7/79f5fd86-6c3f-45ba-8a64-7fec0ae3a74e');
const GAME = '8c05e6a0-f9ed-4be2-b25a-dd6c57ac4bce';

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'wolong-pack-'));
  const handles = [];
  t.after(() => {
    for (const db of handles) { try { db.close(); } catch { /* 已關閉 */ } }
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  return { dir, open: file => { const db = openStore(file); handles.push(db); return db; } };
}

/** 來源庫：用真實發佈目錄入庫（共用 kao 從 dist 取），再導出成單檔包。 */
function buildSource(t, dir, open) {
  const db = open(join(dir, 'source.db'));
  const imported = importRelease(db, { dir: RELEASE_DIR, name: '臥龍傳·測試劇本', publishedAt: '2026-11-01T00:00:00.000Z',
    readProgramAsset: path => { try { return new Uint8Array(readFileSync(join(DIST, path))); } catch { return null; } } });
  const packFile = join(dir, 'game.wolongpack');
  const pack = writePack({ db, gameId: imported.gameId, outFile: packFile, appVersion: '0.0.0-test' });
  return { db, imported, packFile, pack };
}

test('建包 → 入庫：內容與來源一致，重複匯入只驗不改', async t => {
  const { dir, open } = tempDir(t);
  const source = buildSource(t, dir, open);
  assert.equal(source.pack.chapters, 19);
  assert.equal(source.pack.resources, 173);
  assert.match(source.pack.sha256, /^[a-f0-9]{64}$/);

  const target = open(join(dir, 'target.db'));
  const result = importPack(target, { file: source.packFile });
  assert.equal(result.reused, false);
  assert.equal(result.cleared, null, 'first install must not clear saves');
  assert.equal(result.releaseId, source.imported.releaseId);

  const release = target.prepare('SELECT * FROM release WHERE game_id = ?').get(GAME);
  assert.equal(release.ordinal, '1.7');
  assert.equal(target.prepare('SELECT COUNT(*) AS n FROM release_resource WHERE game_id = ?').get(GAME).n, 173);
  assert.equal(target.prepare('SELECT COUNT(*) AS n FROM release_chapter WHERE game_id = ?').get(GAME).n, 19);
  // 位元組真的搬過來了（含原本落在引擎樹的 kao）：包的 object 數 = runtime + 全部資源
  assert.equal(target.prepare('SELECT COUNT(*) AS n FROM object').get().n, 174, 'runtime + 173 resources are stored as blobs');
  const runtime = target.prepare('SELECT bytes FROM object WHERE sha256 = ?').get(release.runtime_sha256);
  assert.equal(runtime.bytes.length, target.prepare('SELECT byte_length FROM object WHERE sha256 = ?').get(release.runtime_sha256).byte_length);
  const byKind = Object.fromEntries(target.prepare("SELECT substr(role, 1, 6) AS kind, COUNT(*) AS n FROM release_resource WHERE game_id = ? GROUP BY kind").all(GAME).map(row => [row.kind.trim(), row.n]));
  assert.deepEqual(byKind, { 'asset:': 153, chapte: 19, manife: 1 }, 'every role kind (incl. chapters) keeps its bytes in the pack');

  const again = importPack(target, { file: source.packFile });
  assert.equal(again.reused, true, 'second import is idempotent');
});

test('升級（新 release_id）清掉該遊戲存檔，降版被拒，篡改包被摘要拒絕', async t => {
  const { dir, open } = tempDir(t);
  const source = buildSource(t, dir, open);
  const target = open(join(dir, 'target.db'));
  importPack(target, { file: source.packFile });

  // 先造一份存檔
  const bridge = createSaveTransactionBridge({ db: target });
  const store = createGameSaveStore({ gameId: GAME, createTransaction: createSaveTransactionAdapter(payload => bridge.handle(payload)) });
  await store.put({ gameId: GAME, slot: 0, releaseId: source.imported.releaseId, releaseOrdinal: 1, chapterId: 'chapter-1',
    manifestDigest: 'a'.repeat(64), snapshot: { phase: 'strategic' } });
  assert.equal(target.prepare('SELECT COUNT(*) AS n FROM save_record').get().n, 1);
  // 武將修改也算本機狀態：升級後必須回到發佈檔的原始檔案。
  target.prepare(`INSERT INTO general_override (game_id, general_id, force, lead, politics, siege, field, naval, updated_at)
    VALUES (?, ?, 255, 250, 240, 15, 14, 13, '2026-12-01T00:00:00.000Z')`).run(GAME, `${GAME}#general-${'b'.repeat(64)}`);

  // 來源庫多一個較新版本，再導包
  const upgraded = insertReleaseRows(source.db, {
    identity: { gameId: GAME, releaseId: 'release-upgraded', ordinal: '1.8', revision: '1.8', sourceDigest: 'e'.repeat(64) },
    name: '臥龍傳·測試劇本', publishedAt: '2026-12-01T00:00:00.000Z', source: 'pack',
    runtime: { sha256: source.pack.runtimeSha256, version: 2,
      bytes: new Uint8Array(source.db.prepare('SELECT bytes FROM object WHERE sha256 = ?').get(source.pack.runtimeSha256).bytes) },
    resources: source.db.prepare('SELECT role, sha256, byte_length, content_type FROM release_resource WHERE game_id = ? AND release_id = ?')
      .all(GAME, source.imported.releaseId)
      .map(row => ({ role: row.role, origin: 'pack',
        ref: { sha256: row.sha256, byteLength: row.byte_length, contentType: row.content_type },
        bytes: new Uint8Array(source.db.prepare('SELECT bytes FROM object WHERE sha256 = ?').get(row.sha256).bytes) })),
    chapterRows: source.db.prepare('SELECT chapter_id, position, name, start_json, factions_json FROM release_chapter WHERE game_id = ? AND release_id = ?')
      .all(GAME, source.imported.releaseId)
      .map(row => ({ chapterId: row.chapter_id, position: row.position, name: row.name, start: row.start_json, factions: row.factions_json })),
    chaptersJson: source.db.prepare('SELECT chapters FROM release WHERE game_id = ? AND release_id = ?').get(GAME, source.imported.releaseId).chapters,
  });
  assert.equal(upgraded, undefined);
  const upgradedPack = join(dir, 'upgraded.wolongpack');
  writePack({ db: source.db, gameId: GAME, outFile: upgradedPack, appVersion: '0.0.0-test' });

  const result = importPack(target, { file: upgradedPack });
  assert.equal(result.reused, false);
  assert.equal(result.ordinal, '1.8');
  assert.deepEqual(result.cleared, { catalogs: 1, records: 1, overrides: 1 }, 'upgrade clears that game saves and general overrides');
  assert.equal(target.prepare('SELECT COUNT(*) AS n FROM general_override WHERE game_id = ?').get(GAME).n, 0);
  assert.equal(target.prepare('SELECT COUNT(*) AS n FROM save_record').get().n, 0);
  assert.equal(target.prepare('SELECT COUNT(*) AS n FROM release WHERE game_id = ?').get(GAME).n, 1, 'one release per game stays');

  // 降版：安裝較新的包之後，舊包必須被拒
  assert.throws(() => importPack(target, { file: source.packFile }), /較新的版本/, 'downgrade is refused (sync core)');

  // 篡改：改掉一個 blob 的位元組，匯入前就必須擋下
  const tampered = join(dir, 'tampered.wolongpack');
  copyFileSync(upgradedPack, tampered);
  const raw = new DatabaseSync(tampered);
  const row = raw.prepare('SELECT sha256, bytes FROM object LIMIT 1').get();
  const bytes = new Uint8Array(row.bytes); bytes[0] ^= 0xff;
  raw.prepare('UPDATE object SET bytes = ? WHERE sha256 = ?').run(bytes, row.sha256);
  raw.close();
  assert.throws(() => readPack(tampered), /摘要不符|位元組長度不符/);
  const before = target.prepare('SELECT COUNT(*) AS n FROM release WHERE game_id = ?').get(GAME).n;
  assert.throws(() => importPack(target, { file: tampered }), /摘要不符|位元組長度不符/);
  assert.equal(target.prepare('SELECT COUNT(*) AS n FROM release WHERE game_id = ?').get(GAME).n, before, 'rejected pack changes nothing');
});

test('mock 服務端：整包下載可入庫，object 只放行清單白名單', async t => {
  const { dir, open } = tempDir(t);
  const source = buildSource(t, dir, open);
  const packagesDir = join(dir, 'packages');
  rmSync(packagesDir, { recursive: true, force: true });
  (await import('node:fs')).mkdirSync(packagesDir, { recursive: true });
  copyFileSync(source.packFile, join(packagesDir, `${GAME}.wolongpack`));

  const mock = createMockServer({ programDir: DIST, packagesDir });
  const base = await mock.listen();
  t.after(() => mock.close());
  const client = createPackageClient({ baseUrl: base, timeoutMs: 120000 });

  const manifest = await client.engineManifest();
  assert.match(manifest.digest, /^[a-f0-9]{64}$/, 'engine digest is computed by the client from the manifest bytes');
  assert.equal(manifest.publishedAt, '2026-11-01T00:00:00.000Z');
  const listed = JSON.parse(new TextDecoder().decode(manifest.bytes));
  assert.ok(listed.files.length > 1000, 'engine manifest is the real static-release.json');

  const bytes = await client.packageBytes(GAME);
  const localFile = join(dir, 'downloaded.wolongpack');
  writeFileSync(localFile, bytes);
  const target = open(join(dir, 'target.db'));
  const result = importPack(target, { file: localFile, source: 'server' });
  assert.equal(result.gameId, GAME);
  assert.equal(result.chapters, 19);

  const object = await client.object(listed.files[0].sha256);
  assert.equal(object.length, listed.files[0].byteLength);
  await assert.rejects(() => client.object('f'.repeat(64)), /HTTP 404/);
  await assert.rejects(() => client.object('not-a-digest'), /sha256 required/);
  await mock.close(); // 必須在暫存目錄清理前關閉，否則 Windows 上檔案仍被佔用
});

test('刪除本機遊戲包：遊戲／發佈／存檔／武將修改一起消失，只回收沒人引用的 blob', async t => {
  const { dir, open } = tempDir(t);
  const source = buildSource(t, dir, open);
  const target = open(join(dir, 'target.db'));
  importPack(target, { file: source.packFile });
  const bridge = createSaveTransactionBridge({ db: target });
  const store = createGameSaveStore({ gameId: GAME, createTransaction: createSaveTransactionAdapter(payload => bridge.handle(payload)) });
  await store.put({ gameId: GAME, slot: 0, releaseId: source.imported.releaseId, releaseOrdinal: 1, chapterId: 'chapter-1',
    manifestDigest: 'a'.repeat(64), snapshot: { phase: 'strategic' } });
  target.prepare(`INSERT INTO general_override (game_id, general_id, force, lead, politics, siege, field, naval, updated_at)
    VALUES (?, ?, 200, 200, 200, 10, 10, 10, '2026-12-01T00:00:00.000Z')`).run(GAME, `${GAME}#general-${'c'.repeat(64)}`);

  // 一個「引擎也在用」的 blob：刪遊戲不能把它帶走。
  const shared = target.prepare('SELECT sha256, bytes FROM object LIMIT 1').get();
  target.prepare(`INSERT INTO program (digest, source_tree_digest, file_count, byte_length, source, imported_at, is_current)
    VALUES (?, ?, 1, 1, 'bundled', '2026-12-01T00:00:00.000Z', 1)`).run('d'.repeat(64), 'e'.repeat(64));
  target.prepare('INSERT INTO program_file (digest, path, sha256, byte_length, kind) VALUES (?, ?, ?, 1, ?)')
    .run('d'.repeat(64), 'index.html', shared.sha256, 'text');

  const before = target.prepare('SELECT COUNT(*) AS n FROM object').get().n;
  const deleted = deleteGame(target, GAME);
  assert.equal(deleted.games, 1);
  assert.equal(deleted.saves, 1);
  assert.equal(deleted.overrides, 1);
  assert.equal(deleted.releases, 1);
  assert.equal(target.prepare('SELECT COUNT(*) AS n FROM game').get().n, 0);
  assert.equal(target.prepare('SELECT COUNT(*) AS n FROM release_resource').get().n, 0);
  assert.equal(target.prepare('SELECT COUNT(*) AS n FROM object WHERE sha256 = ?').get(shared.sha256).n, 1, '引擎仍引用的 blob 保留');
  const after = target.prepare('SELECT COUNT(*) AS n FROM object').get().n;
  assert.ok(after < before && after >= 1, `blob 有回收（${before} → ${after}）`);
  assert.throws(() => deleteGame(target, GAME), /沒有這款遊戲/);
});
