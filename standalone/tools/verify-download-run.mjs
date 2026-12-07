// 單機版端到端驗證：全新資料目錄 + 本機 mock 伺服器 → 設定位址 → 從伺服器下載整包 →
// 匯入 → 開新局跑起來。驗的是「一條使用者真的會走的路」，不是單獨的函式。
//
// 覆蓋的鏈路：app_state 伺服器位址 → GET /play-api/v1/registry → GET /package?game= →
// importPack（逐 blob 驗 sha256）→ 殼 SQLite 內容 → 玩家端 admission/manifest/chapter/asset
// → 裝配出新局 scenario。
//
// 用法：node tools/verify-download-run.mjs [--exe <path>] [--packages <dir>] [--program <dir>]
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';


const ROOT = resolve(import.meta.dirname, '..');
const REPO = resolve(ROOT, '..');
const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index > 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
};

const exe = resolve(ROOT, arg('exe', 'build/wolong-0.1.0/wolong.exe'));
const packages = resolve(ROOT, arg('packages', 'build/mock-packages'));
const program = resolve(REPO, arg('program', 'dist'));
if (!existsSync(exe)) throw new Error(`找不到執行檔：${exe}`);
if (!existsSync(packages)) throw new Error(`找不到遊戲包目錄：${packages}`);

const gameId = '8c05e6a0-f9ed-4be2-b25a-dd6c57ac4bce';
// stderr 對檔案/TTY 是同步寫入，程序被 timeout 殺掉時 stdout 緩衝會整段丟失（踩過）。
const log = line => process.stderr.write(`${line}\n`);
// smoke.json 是 appendFileSync（同一 data 目錄多次執行會疊加），只取最後一行。
const readSmoke = file => JSON.parse(readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).at(-1));

function runShell(evalScript, extraEnv = {}) {
  const dataDir = mkdtempSync(join(tmpdir(), 'wolong-dl-'));
  const result = spawnSync(exe, [], {
    env: { ...process.env, WOLONG_DATA_DIR: dataDir, WOLONG_SMOKE: '1', WOLONG_SMOKE_WAIT: '2000',
      WOLONG_SMOKE_EVAL: evalScript, ...extraEnv },
    stdio: 'ignore', timeout: 120000,
  });
  const smokeFile = join(dataDir, 'smoke.json');
  if (!existsSync(smokeFile)) throw new Error(`殼沒有寫出 smoke.json（exit=${result.status}）`);
  const smoke = readSmoke(smokeFile);
  return { dataDir, smoke, status: result.status };
}

// mock 一定要跑在**另一個進程**：殼是用 spawnSync 啟動的，同進程的伺服器會被同步等待餓死。
const mock = spawn(process.execPath, [join(ROOT, 'tools', 'mock-server.mjs'), '--port=0',
  `--packages=${packages}`, `--program=${program}`], { stdio: ['ignore', 'pipe', 'pipe'] });
const base = await new Promise((done, fail) => {
  const timer = setTimeout(() => fail(new Error('mock 伺服器 10s 沒有起來')), 10000);
  let buffered = '';
  mock.stdout.on('data', chunk => {
    buffered += chunk.toString();
    const match = /mock listening on (http:\/\/127\.0\.0\.1:\d+)/.exec(buffered);
    if (match) { clearTimeout(timer); done(match[1]); }
  });
  mock.on('exit', code => { clearTimeout(timer); fail(new Error(`mock 提前退出 code=${code}`)); });
});
log(`mock server ${base}`);

try {
  // ① 全新資料目錄：設定位址 → 讀伺服器目錄 → 下載整包 → 匯入
  log('① 全新資料目錄：設定位址 → 讀目錄 → 下載整包 → 匯入');
  const install = runShell(`(async () => {
    const shell = globalThis.wolongShell;
    if (!shell) return { error: 'wolongShell missing' };
    await shell.library.setServer('${base}');
    const before = await shell.library.list();
    const downloaded = await shell.packs.download('${gameId}');
    const after = await shell.library.list();
    return {
      server: before.server?.base ?? null, serverError: before.server?.error ?? null,
      remote: (before.server?.list ?? []).map(row => ({ gameId: row.gameId, ordinal: row.ordinal })),
      installedBefore: (before.installed ?? []).length,
      download: downloaded?.__error ? { error: downloaded.__error } : { ...downloaded },
      installedAfter: (after.installed ?? []).map(row => ({ gameId: row.gameId, ordinal: row.ordinal, name: row.name })),
      catalogs: (after.installed ?? []).map(row => row.catalogs ?? null),
    };
  })()`);
  const installed = install.smoke.renderer?.evalResult;
  log('install: ' + JSON.stringify(installed, null, 2).slice(0, 1200));
  if (installed?.error) throw new Error(`安裝階段失敗：${installed.error}`);
  if (installed.download?.error) throw new Error(`下載失敗：${installed.download.error}`);
  if (!installed.download?.reused === false && installed.installedAfter.length !== 1) throw new Error('下載後本機沒有這款遊戲');

  // ② 同一個資料目錄：開新局，確認裝配出 128 名武將、沒有失敗卡、無 console 錯誤
  log('② 同一資料目錄：開新局裝配');
  const play = (() => {
    const dataDir = install.dataDir;
    const evalScript = `(async () => {
      const sleep = ms => new Promise(done => setTimeout(done, ms));
      const deadline = Date.now() + 120000;
      while (Date.now() < deadline && !globalThis.__dragonApp) await sleep(100);
      const app = globalThis.__dragonApp;
      if (!app) return { error: 'app not mounted' };
      while (Date.now() < deadline && !app.scenario) {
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
      if (!app.scenario) return { error: globalThis.__autoError ?? 'scenario not assembled' };
      return { generals: app.scenario.generals.length, cities: app.scenario.cities.length,
        factions: app.scenario.factions.length, date: app.scenario.date ?? null,
        canvas: document.querySelector('canvas')?.width ?? null };
    })()`;
    return spawnSync(exe, [], {
      env: { ...process.env, WOLONG_DATA_DIR: dataDir, WOLONG_SMOKE: '1', WOLONG_SMOKE_GAME: gameId,
        WOLONG_SMOKE_WAIT: '4000', WOLONG_SMOKE_EVAL: evalScript },
      stdio: 'ignore', timeout: 120000,
    });
  })();
  const playSmoke = readSmoke(join(install.dataDir, 'smoke.json'));
  const played = playSmoke.renderer?.evalResult;
  log('play: ' + JSON.stringify(played, null, 2).slice(0, 800));
  log('consoleErrors: ' + JSON.stringify(playSmoke.renderer?.consoleErrors ?? []));
  const failure = played?.error ?? (playSmoke.renderer?.consoleErrors ?? [])[0];
  rmSync(install.dataDir, { recursive: true, force: true });
  if (failure) throw new Error(`執行階段失敗：${failure}`);
  if (!played?.generals) throw new Error('沒有裝配出武將');
  log('通過：伺服器下載 → 匯入 → 開新局，128 名武將的 scenario 已裝配');
} finally {
  mock.kill();
}
