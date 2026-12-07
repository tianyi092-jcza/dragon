// 對真實伺服器的端到端驗證（不是 mock）：
//   ① 全新資料目錄 → 設伺服器位址為正式站 → 列目錄 → 下載整包 → 入庫
//   ② 同一個資料目錄再開一次 → 直接載入該遊戲 → 檢查章節/武將是否裝配成功
// 用法：node tools/verify-live-server.mjs [--base https://dragon.720108.xyz] [--game <gameId>] [--exe <path>]
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index > 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
};
const base = arg('base', 'https://dragon.720108.xyz');
const exe = resolve(ROOT, arg('exe', 'build/wolong-0.1.0/wolong.exe'));
if (!existsSync(exe)) throw new Error(`找不到執行檔：${exe}`);
const dataDir = mkdtempSync(join(tmpdir(), 'wolong-live-'));

const run = (extra = {}) => {
  const result = spawnSync(exe, [], {
    env: { ...process.env, WOLONG_DATA_DIR: dataDir, WOLONG_SMOKE: '1', WOLONG_SMOKE_WAIT: '4000', ...extra },
    stdio: 'ignore', timeout: 300000,
  });
  const file = join(dataDir, 'smoke.json');
  if (!existsSync(file)) throw new Error(`殼沒有寫出 smoke.json（exit=${result.status}）`);
  const lines = readFileSync(file, 'utf8').trim().split('\n');
  return JSON.parse(lines[lines.length - 1]);
};

const wanted = arg('game', '');
const downloadProbe = `(async () => {
  const shell = globalThis.wolongShell;
  const version = await shell.engine.version();
  const server = await shell.library.setServer(${JSON.stringify(base)});
  const before = await shell.library.list();
  const rows = before.server?.list ?? [];
  const remote = rows.find(row => row.gameId === ${JSON.stringify(wanted)}) ?? rows[0];
  const download = remote ? await shell.packs.download(remote.gameId) : { __error: 'no remote game' };
  const after = await shell.library.list();
  return { version, server, remoteRows: rows.length, remoteError: before.server?.error ?? null,
    picked: remote ? { gameId: remote.gameId, name: remote.name, ordinal: remote.ordinal } : null,
    download, installed: after.installed };
})()`;

// 環境變數傳多行字串在 Windows 上不穩，先把腳本壓成單行（裡面沒有需要保留換行的字串量）。
const first = run({ WOLONG_SMOKE_EVAL: downloadProbe.replace(/\s+/g, ' ') });
const probe = first.renderer?.evalResult;
console.log(JSON.stringify({ phase: 'download', probe, consoleErrors: first.renderer?.consoleErrors }, null, 2).slice(0, 2200));
if (!probe || probe.__error || probe.download?.__error) throw new Error(`下載階段失敗：${JSON.stringify(probe).slice(0, 400)}`);
if (!probe.installed?.length) throw new Error('下載後本機沒有已安裝遊戲');

const gameId = probe.picked.gameId;
// ③ 真的把第一章裝配起來（走 UI「確定沿用原軍師」的同一條路），確認下載到的內容可執行，
//    並順便問一次引擎更新（伺服器 dist 與隨包引擎不同代，應該回報可更新）。
const assembleProbe = `(async () => {
  const shell = globalThis.wolongShell;
  const engine = await shell.engine.check();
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
  if (!app.scenario) return { error: globalThis.__startError ?? 'not assembled', engine };
  return { engine, engineDigest: shell.engine.version ? (await shell.engine.version()).digest?.slice(0, 12) : null,
    generals: app.scenario.generals?.length ?? 0, cities: app.scenario.cities?.length ?? 0,
    factions: app.scenario.factions?.length ?? 0, chapters: app.data.scenarios?.length ?? 0 };
})()`;

const second = run({ WOLONG_SMOKE_GAME: gameId, WOLONG_SMOKE_WAIT: '14000', WOLONG_SMOKE_EVAL: assembleProbe.replace(/\s+/g, ' ') });
const renderer = second.renderer ?? {};
const assembled = renderer.evalResult;
console.log(JSON.stringify({ phase: 'play', title: renderer.title, failureCard: renderer.failureCard,
  consoleErrors: renderer.consoleErrors, assembled }, null, 2).slice(0, 1800));
if (!assembled || assembled.error) throw new Error(`裝配階段失敗：${JSON.stringify(assembled).slice(0, 300)}`);
if (!assembled.generals || !assembled.cities) throw new Error('裝配後沒有武將或據點');
rmSync(dataDir, { recursive: true, force: true });
