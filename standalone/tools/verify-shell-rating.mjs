// 單機版殼內驗證：裝配完成後 `battle_rating` 是否等於 55A6 重算結果。
//
// 為何需要這個腳本：原版只在特定流程（月度評重算）跑 55A6，單機版把時機擴到「新遊戲 + 讀檔
// 裝配完成」，並要求**不得排除 attr>=0x80 以外的活動武將**。算術本身已有
// `web-port/tools/verify_native_general_rating.mjs` 的 256 向量覆蓋；這裡驗的是殼內那條接線
// 真的跑了、且用的是完整條件。
//
// 做法：拿真實發布資料開新局 → 存檔 → 讀檔，兩個裝配點各跑一次：把活動武將的 battle_rating
// 改成哨兵值 → 呼叫同一個
// `performScenarioGeneralRatingRefresh` 重算 → 要求「載入時的值」與「重算值」逐位元組相等，
// 最後把原值寫回（不影響後續流程）。
//
// 用法：node tools/verify-shell-rating.mjs [--exe <path>] [--data <dir>] [--game <gameId>]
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

const exe = resolve(ROOT, arg('exe', 'build/wolong-0.1.0/wolong.exe'));
const dataDir = resolve(ROOT, arg('data', 'data'));
if (!existsSync(exe)) throw new Error(`找不到執行檔：${exe}`);
if (!existsSync(join(dataDir, 'wolong.db'))) throw new Error(`找不到資料庫：${join(dataDir, 'wolong.db')}`);

const probe = new DatabaseSync(join(dataDir, 'wolong.db'), { readOnly: true });
const gameId = arg('game', probe.prepare('SELECT game_id FROM game ORDER BY rowid LIMIT 1').get()?.game_id);
probe.close();
if (!gameId) throw new Error('資料庫裡沒有任何遊戲，先用 tools/seed-dev.mjs 灌資料');

// 複本 DB：這支腳本不寫使用者或開發庫。
const work = mkdtempSync(join(tmpdir(), 'wolong-rating-'));
cpSync(dataDir, work, { recursive: true });
rmSync(join(work, 'wolong.db-wal'), { force: true });
rmSync(join(work, 'wolong.db-shm'), { force: true });

const evalScript = `(async () => {
  const sleep = ms => new Promise(done => setTimeout(done, ms));
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline && !globalThis.__dragonApp) await sleep(100);
  const app = globalThis.__dragonApp;
  if (!app) return { error: 'global app not mounted', href: location.href };
  while (Date.now() < deadline && !app.scenario) {
    // 直接走 UI「確定沿用原軍師」那條路：_formalPrepareChapter → beginNewGame(章, 勢力 idx, null)，
    // 省掉章節窗與軍師對話框的 canvas 點擊（自動化點 canvas 不穩）。
    if (!globalThis.__autoStarted && app.data?.scenarios?.length && typeof app._formalPrepareChapter === 'function') {
      globalThis.__autoStarted = true;
      (async () => {
        await app._formalPrepareChapter(0);
        const chapter = app.data.scenarios[0];
        const faction = chapter.factions.find(row => row.retired !== true && row.monarch_idx != null) ?? chapter.factions[0];
        await app.beginNewGame(0, faction.idx, null);
      })().catch(error => { globalThis.__autoError = String(error?.message ?? error); });
    }
    await sleep(200);
  }
  if (!app.scenario) return { error: globalThis.__autoError ?? 'scenario not assembled', scenarios: app.data?.scenarios?.length ?? -1 };
  const mod = await import('/src/game/navigation/scenariogeneralrating.js');
  // 哨兵法：先把載入值記下來，再把活動武將寫成 0x5A 重算一次。
  // 只有「載入時真的跑過 55A6」才會與重算值逐一相等，照抄存檔舊值不會過。
  const check = () => {
    const generals = app.scenario.generals ?? [];
    const active = generals.filter(record => (record.attr & 0x80) !== 0 && record.idx !== 127);
    const loaded = active.map(record => record.battle_rating);
    for (const record of active) record.battle_rating = 0x5a;
    mod.performScenarioGeneralRatingRefresh(app.scenario);
    const recomputed = active.map(record => record.battle_rating);
    active.forEach((record, index) => { record.battle_rating = loaded[index]; });
    const mismatched = active
      .map((record, index) => ({ idx: record.idx, attr: record.attr, loaded: loaded[index], recomputed: recomputed[index] }))
      .filter(row => row.loaded !== row.recomputed).slice(0, 8);
    return { total: generals.length, active: active.length, matched: active.length - mismatched.length,
      mismatched, distinct: new Set(recomputed).size };
  };
  const fresh = check();
  const saved = await app.saveGame(0, 'shell-rating-probe');
  if (saved?.saved === 'blocked' || saved?.saved === 'superseded') return { error: 'save blocked: ' + JSON.stringify(saved), fresh };
  await sleep(500);
  await app.beginSavedGame(0);
  while (Date.now() < deadline && !app.scenario) await sleep(100);
  const restored = app.scenario ? check() : { error: 'restore produced no scenario', save: saved };
  return { fresh, save: saved, restored };
})()`;

const run = spawnSync(exe, [], {
  env: { ...process.env, WOLONG_DATA_DIR: work, WOLONG_SMOKE: '1', WOLONG_SMOKE_GAME: gameId,
    WOLONG_SMOKE_WAIT: '9000', WOLONG_SMOKE_EVAL: evalScript },
  stdio: 'ignore',
  timeout: 180000,
});
const smokeFile = join(work, 'smoke.json');
if (!existsSync(smokeFile)) throw new Error(`殼沒有寫出 smoke.json（exit=${run.status}）`);
const smoke = JSON.parse(readFileSync(smokeFile, 'utf8'));
const result = smoke.renderer?.evalResult;
rmSync(work, { recursive: true, force: true });

console.log(JSON.stringify({ gameId, exit: run.status, evalResult: result,
  consoleErrors: smoke.renderer?.consoleErrors ?? null, failureCard: smoke.renderer?.failureCard ?? null }, null, 2));
for (const phase of ['fresh', 'restored']) {
  const row = result?.[phase];
  if (!row || row.error) { console.error(`失敗：${phase} 沒有結果 ${row?.error ?? ''}`); process.exit(1); }
  if (row.mismatched?.length) { console.error(`失敗：${phase} 有 ${row.mismatched.length} 名武將的載入值與 55A6 重算值不符`); process.exit(1); }
  if (!row.matched) { console.error(`失敗：${phase} 沒有可比對的活動武將（attr>=0x80）`); process.exit(1); }
}
console.log('通過：新遊戲與讀檔兩次裝配的 battle_rating 都等於 55A6 重算值');
