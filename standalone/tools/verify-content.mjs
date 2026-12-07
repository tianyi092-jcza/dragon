// M1 驗收：把 dist 引擎樹與一份真實線上發佈匯入 SQLite，然後用**未修改的真客戶端**
// （web/src/player/playerclient.js）跑 registry → chapters → admissions → file 全鏈路。
// 純 Node，不需要 Electron：內容層與殼無關。
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createContentServer } from '../contentserver.mjs';
import { contentState, directoryRows, importRelease } from '../store/content.mjs';
import { openStore } from '../store/db.mjs';
import { currentProgram, importProgramTree, programAsset } from '../store/program.mjs';
import { createPlayerReader } from '../../web/src/player/playerclient.js';

const REPO = resolve(import.meta.dirname, '..', '..');
// 模擬 renderer 頁面來源：客戶端依 location.protocol 決定允許的傳輸協定（網頁 https／殼 app）。
globalThis.location = { protocol: 'app:', origin: 'app://wolong', href: 'app://wolong/index.html' };
const DIST = join(REPO, 'dist');
const RELEASE_DIR = join(REPO, '.dragon-analysis/basemaps-dev-store/distribution/artifacts',
  '8c05e6a0-f9ed-4be2-b25a-dd6c57ac4bce/1.7/79f5fd86-6c3f-45ba-8a64-7fec0ae3a74e');

const work = mkdtempSync(join(tmpdir(), 'wolong-content-'));
const db = openStore(join(work, 'wolong.db'));
const fail = message => { throw new Error(message); };

try {
  const started = Date.now();
  const program = importProgramTree(db, { dir: DIST });
  const programMS = Date.now() - started;
  if (!program.digest.match(/^[a-f0-9]{64}$/)) fail('引擎 digest 形狀錯誤');

  const game = importRelease(db, {
    dir: RELEASE_DIR,
    name: '測試劇本（單機版驗收）',
    publishedAt: '2026-11-01T00:00:00.000Z',
    readProgramAsset: path => programAsset(db, path),
  });
  const again = importRelease(db, {
    dir: RELEASE_DIR, name: '測試劇本（單機版驗收）', publishedAt: '2026-11-01T00:00:00.000Z',
    readProgramAsset: path => programAsset(db, path),
  });
  if (!again.reused) fail('重複匯入必須冪等（reused=true）');

  const server = createContentServer({ db, readProgramFile: path => programAsset(db, path), log: (_level, message) => process.stderr.write(`${message}\n`) });
  // 直接把 response 餵回客戶端：`app://` 在 Node 的 Request 裡不是合法協定，這裡只換傳輸層。
  const transport = (href, init) => server.handle({ url: href, method: init.method, headers: new Headers(init.headers) });
  const reader = createPlayerReader({ origin: 'app://wolong', fetch: transport, timeoutMs: 10000 });

  const registry = await reader.registry();
  if (registry.directory.length !== 1) fail(`目錄應有 1 款遊戲，實際 ${registry.directory.length}`);
  const entry = registry.directory[0];
  if (entry.chapters.length !== 19) fail(`章節數應為 19，實際 ${entry.chapters.length}`);
  if (registry.announcementsError !== null) fail('單機版公告應為合法空清單，不得是錯誤');
  if (!registry.generation || !registry.digest.match(/^[a-f0-9]{64}$/)) fail('目錄代次形狀錯誤');

  const chapterId = entry.chapters[0];
  const session = await reader.admit({ gameId: entry.gameId, ordinal: entry.ordinal, chapterId });
  const manifest = await session.read('manifest');
  if (manifest.sha256 !== session.identity.manifestDigest) fail('manifest 摘要與准入票不一致');
  const chapter = await session.read(`chapter:${chapterId}`);
  const kao = await session.read('asset:0');
  if (kao.bytes[0] !== 0x89 || kao.bytes[1] !== 0x50) fail('kao 資源不是 PNG');

  const indexed = directoryRows(db);
  const objects = db.prepare('SELECT COUNT(*) AS n FROM object').get().n;
  const refs = db.prepare('SELECT COUNT(*) AS n FROM release_resource WHERE game_id = ?').get(entry.gameId).n;
  const duplicates = refs - db.prepare('SELECT COUNT(*) AS n FROM (SELECT DISTINCT sha256 FROM release_resource WHERE game_id = ?)').get(entry.gameId).n;

  // 內容損壞必須變成明確錯誤（RUNTIME_CORRUPT），不能靜默餵給引擎。
  const tampered = db.prepare('SELECT sha256 FROM release_resource WHERE game_id = ? AND role = ?').get(entry.gameId, `chapter:${chapterId}`);
  db.prepare('UPDATE object SET bytes = ? WHERE sha256 = ?').run(new Uint8Array([1, 2, 3]), tampered.sha256);
  if (!tampered) fail('找不到要破壞的章節資源');
  let tamperCode = 'NO_ERROR';
  try { await session.read(`chapter:${chapterId}`); } catch (error) { tamperCode = error.code ?? String(error); }

  process.stdout.write(JSON.stringify({
    program: { ...program, current: currentProgram(db), importMs: programMS },
    release: { gameId: game.gameId, releaseId: game.releaseId, ordinal: game.ordinal, resources: game.resources, chapters: game.chapters, reused: game.reused },
    client: {
      registry: { generation: registry.generation, directory: registry.directory.length, chapters: entry.chapters.length },
      manifest: { bytes: manifest.bytes.length, sha256: manifest.sha256, contentType: manifest.contentType },
      chapter: { bytes: chapter.bytes.length, sha256: chapter.sha256 },
      kao: { bytes: kao.bytes.length, contentType: kao.contentType },
      tamperCode,
    },
    store: { objects, releaseResources: refs, dedupedWithinRelease: duplicates, content: contentState(db), directory: indexed.map(row => row.gameId) },
  }, null, 2) + '\n');
} finally {
  db.close();
  rmSync(work, { recursive: true, force: true });
}
