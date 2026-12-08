// `.sav` 在殼內的端到端：不是只測 encode/decode，而是走完「有存檔 → 匯出 → 匯入另存新槽」。
//
//   ① 開新局（真發布資料）→ 存到槽 1（走 SQLite 存檔橋）
//   ② 開 /saves.html（.sav 備份頁）→ 用頁面同一組模組（admit → pack → environment →
//      openPlayerSaveStore → createPlayerSaveStore）匯出槽 1，再匯入成新槽，最後重讀目錄
//
// 刻意不點 UI：匯出會叫原生存檔對話框、匯入要檔案選擇器，兩者在自動化裡都會掛住。
// 這裡驗的是按鈕背後那條路徑本身（含 saveadapter 的後端選擇點）。
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const ROOT = resolve(import.meta.dirname, '..');
const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index > 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
};
const exe = resolve(ROOT, arg('exe', 'node_modules/electron/dist/electron.exe'));
const appDir = resolve(ROOT, arg('app', '.'));
if (!existsSync(exe)) throw new Error(`找不到執行檔：${exe}`);
const devData = join(ROOT, 'data');
const source = new DatabaseSync(join(devData, 'wolong.db'), { readOnly: true });
const gameId = source.prepare('SELECT game_id FROM game ORDER BY rowid LIMIT 1').get()?.game_id;
source.close();
if (!gameId) throw new Error('dev 庫沒有遊戲，先跑 tools/seed-dev.mjs');
const work = mkdtempSync(join(tmpdir(), 'wolong-sav-'));
// 用 dev 庫的複本（有已安裝遊戲與存檔），不寫開發庫本身。
cpSync(devData, work, { recursive: true });
rmSync(join(work, 'wolong.db-wal'), { force: true });
rmSync(join(work, 'wolong.db-shm'), { force: true });

const run = extra => {
  // 開發模式：直接跑倉庫裡的 app 目錄（打包後改傳 --exe build/…/wolong.exe 並省略 app 參數）。
  const result = spawnSync(exe, exe.endsWith('.exe') && !exe.includes('electron') ? [] : [appDir], {
    env: { ...process.env, WOLONG_DATA_DIR: work, WOLONG_SMOKE: '1', WOLONG_SMOKE_WAIT: '6000', ...extra },
    stdio: 'ignore', timeout: 300000,
  });
  const file = join(work, 'smoke.json');
  if (!existsSync(file)) throw new Error(`殼沒有寫出 smoke.json（exit=${result.status}）`);
  const lines = readFileSync(file, 'utf8').trim().split('\n');
  return JSON.parse(lines[lines.length - 1]);
};

// ① 開新局並存檔（走 UI「確定沿用原軍師」的同一條路）
const saveProbe = `(async () => {
  const sleep = ms => new Promise(done => setTimeout(done, ms));
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline && !globalThis.__dragonApp) await sleep(100);
  const app = globalThis.__dragonApp;
  if (!app) return { error: 'app not mounted' };
  while (Date.now() < deadline && !app.scenario) {
    if (!globalThis.__started && app.data?.scenarios?.length && typeof app._formalPrepareChapter === 'function') {
      globalThis.__started = true;
      (async () => {
        await app._formalPrepareChapter(0);
        const chapter = app.data.scenarios[0];
        const faction = chapter.factions.find(row => row.retired !== true && row.monarch_idx != null) ?? chapter.factions[0];
        await app.beginNewGame(0, faction.idx, null);
      })().catch(error => { globalThis.__startError = String(error?.message ?? error); });
    }
    await sleep(200);
  }
  if (!app.scenario) return { error: globalThis.__startError ?? 'not assembled' };
  await sleep(800);
  const saved = await app.saveGame(0, 'sav-probe');
  return { saved, generals: app.scenario.generals.length, cities: app.scenario.cities.length };
})()`;

const first = run({ WOLONG_SMOKE_GAME: gameId, WOLONG_SMOKE_WAIT: '9000', WOLONG_SMOKE_EVAL: saveProbe.replace(/\s+/g, ' ') });
const saved = first.renderer?.evalResult;
console.log(JSON.stringify({ phase: 'save', saved, consoleErrors: first.renderer?.consoleErrors }, null, 2).slice(0, 900));
if (!saved || saved.error || saved.saved?.saved !== 'local') throw new Error(`存檔失敗：${JSON.stringify(saved).slice(0, 300)}`);

// ② 備份頁：匯出 → 匯入新槽
const exchangeProbe = `(async () => {
  const pc = await import('/src/player/playerchapters.js');
  const pp = await import('/src/player/playerpack.js');
  const pe = await import('/src/player/playerenvironment.js');
  const ps = await import('/src/player/playersaves.js');
  const { openPlayerSaveStore } = await import('/src/player/saveadapter.js');
  const { createPlayerReader } = await import('/src/player/playerclient.js');
  const { createPlayerStaticReader } = await import('/src/player/playerstatic.js');
  const { TRIAL_COMPILER_REVISION } = await import('/src/content/authoring/trialcompile.js');
  const { nextSaveId } = await import('/src/core/savecatalog.js');
  const shellSaves = globalThis.wolongShell?.saves ?? null;
  const reader = createPlayerReader({ origin: location.origin });
  const registry = await reader.registry();
  const entry = registry.directory.find(row => row.gameId === ${JSON.stringify(gameId)});
  if (!entry) return { error: 'game not listed' };
  const preview = await pc.loadPlayerChapters({ reader, selection: entry, assertCurrent: () => {} });
  const before = await openPlayerSaveStore(entry.gameId).list();
  if (before.length === 0) return { error: 'no local save in shell backend', backend: shellSaves ? 'sqlite' : 'indexeddb' };
  const chapterId = before[0].chapterId;
  if (!preview.chapters.some(row => row.chapterId === chapterId)) return { error: 'save chapter not in release' };
  const session = await pc.admitPlayerChapter({ reader, selection: preview.selection, chapterId, assertCurrent: () => {} });
  const pack = await pp.loadPlayerPack({ session, compilerRevision: TRIAL_COMPILER_REVISION,
    maxTotalBytes: 256 * 1024 * 1024, mapExtent: true,
    readStatic: createPlayerStaticReader({ origin: location.origin, basePath: '/' }) });
  const faction = pack.chapter.factions.find(row => row.retired !== true) ?? pack.chapter.factions[0];
  const environment = pe.createPlayerEnvironment(pack, { mapExtent: true, playerFaction: faction.idx });
  const store = openPlayerSaveStore(entry.gameId);
  const saves = ps.createPlayerSaveStore({ environment, store });
  const text = await saves.exportBackup(0);
  const slot = nextSaveId(before).slot ?? nextSaveId(before);
  const receipt = await saves.importBackup(text, slot);
  const after = await store.list();
  const imported = after.find(row => row.slot === receipt.snapshot.slot);
  pack.close?.(); session.close?.();
  return { backend: shellSaves ? 'sqlite' : 'indexeddb', beforeCount: before.length, afterCount: after.length,
    exportBytes: text.length, exportedTail: text.slice(-40), importedSlot: receipt.snapshot.slot,
    imported: imported ? { slot: imported.slot, chapterId: imported.chapterId, writeRevision: imported.writeRevision } : null,
    sameSnapshot: imported?.chapterId === before[0].chapterId };
})()`;

const second = run({ WOLONG_SMOKE_URL: '/saves.html', WOLONG_SMOKE_WAIT: '6000', WOLONG_SMOKE_EVAL: exchangeProbe.replace(/\s+/g, ' ') });
const result = second.renderer?.evalResult;
console.log(JSON.stringify({ phase: 'exchange', result, consoleErrors: second.renderer?.consoleErrors }, null, 2).slice(0, 1600));
rmSync(work, { recursive: true, force: true });
if (!result || result.error) throw new Error(`備份往返失敗：${JSON.stringify(result).slice(0, 300)}`);
if (result.backend !== 'sqlite') throw new Error('殼內備份頁沒有走 SQLite 後端');
if (result.afterCount !== result.beforeCount + 1) throw new Error('匯入沒有新增槽');
