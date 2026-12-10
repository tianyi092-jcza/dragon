// 《臥龍傳》單機版桌面殼。
// 邊界：這個檔案只負責「視窗 + app:// 協定 + 資料目錄 + 內容伺服器接線」；
// 內容／存檔／下載／設定分別在 store、saverepository、importer、settings，不把業務塞進 main。
// 已拍板：Electron 綠色包、Win10 1903+/x64、標準系統邊框、最大化、F11 全屏、不寫 AppData。
import { app, BrowserWindow, dialog, ipcMain, Menu, protocol } from 'electron';
import { randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync, readdirSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';
import { createContentServer } from './contentserver.mjs';
import { ensureWritableDataDir, resolveDataDir } from './datadir.mjs';
import { createDiskProgramTree, resolveProgramDir } from './programtree.mjs';
import { createPackageClient, normalizeServerUrl } from './net/packageclient.mjs';
import { openStore, setStateValue, stateValue } from './store/db.mjs';
import { currentProgram, programFile, sha256Of } from './store/program.mjs';
import { engineVersionInfo, installEngine } from './store/engineupgrade.mjs';
import { deleteGame } from './store/deletegame.mjs';
import { importPack } from './store/importer.mjs';
import { listOverrides, readGeneralArchive, resetOverride, saveOverride } from './store/generals.mjs';
import { createSaveTransactionBridge } from './store/saves.mjs';
import { readServerUrl, writeServerUrl } from './store/settings.mjs';
import { isGameId } from '../web/src/player/runtimecontract.js';

// 啟動軌跡（只在 WOLONG_TRACE 指定時寫；打包後 GUI 沒有 stdout，靠這個定位早期失敗）。
const trace = message => {
  const file = process.env.WOLONG_TRACE;
  if (!file) return;
  try { appendFileSync(file, `${new Date().toISOString()} ${message}\n`); } catch { /* 軌跡不是啟動前提 */ }
};
trace('module loaded');

const SCHEME = 'app';
const HOST = 'wolong';
const SMOKE = process.env.WOLONG_SMOKE === '1';
// 開場「看過」旗標（SQLite app_state）：第二次啟動直接到片尾，但人物 GIF 仍循環（見 web/intro/app.js）。
const INTRO_SEEN = 'intro.seen';

// 自訂 scheme 必須在 ready 前註冊：standard 讓相對路徑與 URL 語意正常，
// secure 讓 IndexedDB/crypto.subtle 可用，supportFetchAPI 讓引擎的 fetch 走得通。
protocol.registerSchemesAsPrivileged([{
  scheme: SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true, codeCache: true },
}]);

// 綠色包核心：userData / sessionData 一併搬進 data/，否則 Chromium 仍會寫 %APPDATA%。
const dataDir = resolveDataDir({ isPackaged: app.isPackaged, execPath: process.execPath, appPath: app.getAppPath() });
trace(`dataDir=${dataDir} isPackaged=${app.isPackaged} appPath=${app.getAppPath()}`);
try {
  ensureWritableDataDir(dataDir);
  trace('data dir writable');
} catch (error) {
  trace(`data dir failed: ${error?.message ?? error}`);
  dialog.showErrorBox('無法啟動', `資料目錄不可寫：\n${dataDir}\n\n請把整個遊戲目錄移到有寫入權限的位置再啟動。\n\n${error?.message ?? error}`);
  app.exit(1);
}
app.setPath('userData', join(dataDir, 'shell'));
app.setPath('sessionData', join(dataDir, 'shell'));
app.setAppUserModelId('com.wolong.standalone');

const log = (level, message) => {
  try { appendFileSync(join(dataDir, 'shell.log'), `${new Date().toISOString()} ${level} ${message}\n`); } catch { /* 日誌不是啟動前提 */ }
};

/** 應用版本取本殼自己的 package.json；打包後同一份檔案仍在 asar 內。 */
function readAppVersion() {
  try {
    const manifest = JSON.parse(String(readFileSync(join(import.meta.dirname, 'package.json'), 'utf8')));
    return typeof manifest.version === 'string' ? manifest.version : '0.0.0';
  } catch { return '0.0.0'; }
}

const programDir = resolveProgramDir({ isPackaged: app.isPackaged, execPath: process.execPath, appPath: app.getAppPath() });
// 隨程式附帶的引擎沒有 program 資料列，但版本資訊仍要顯示身分：
// 與引擎升級同一口徑 = sha256(static-release.json)，首次顯示時算一次並記住。
let bundledEngineDigest = null;
const bundledEngine = engine => {
  if (engine.digest) return engine;
  if (bundledEngineDigest === null) {
    try { bundledEngineDigest = sha256Of(readFileSync(join(programDir, 'static-release.json'))); }
    catch (error) { log('warn', `讀不到隨附引擎清單：${error?.message ?? error}`); bundledEngineDigest = ''; }
  }
  return bundledEngineDigest
    ? { ...engine, digest: bundledEngineDigest, short: bundledEngineDigest.slice(0, 12), source: 'bundled' }
    : engine;
};
let diskTree = null;
let store = null;
let saves = null;
let server = null; // ready 前為 null：未就緒一律 503，不讓例外穿透 protocol handler

// app_state 键：是否已看过开场（单机版不用浏览器存储）。

const unavailable = reason => new Response(JSON.stringify({ error: reason }), {
  status: 503,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

function registerAppProtocol() {
  protocol.handle(SCHEME, async request => {
    if (server === null) return unavailable('STORE_UNAVAILABLE');
    if (new URL(request.url).host !== HOST) return new Response('Not Found', { status: 404 });
    try {
      const started = process.hrtime.bigint();
      const response = await server.handle(request);
      if (process.env.WOLONG_TRACE) trace(`GET ${new URL(request.url).pathname} -> ${response.status} ${(Number(process.hrtime.bigint() - started) / 1e6).toFixed(1)}ms ${response.headers.get('content-type') ?? ''}`);
      return response;
    } catch (error) {
      log('error', `protocol handler failed: ${error?.stack ?? error}`);
      return unavailable('READER_UNAVAILABLE');
    }
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 960,
    useContentSize: true,
    show: false,
    backgroundColor: '#141414',
    title: '臥龍傳',
    // 視窗／工作列圖示＝原版標題書法提煉的 assets/wolong.ico（與 wolong.exe 檔案圖示同源）。
    icon: join(import.meta.dirname, 'assets', 'wolong.ico'),
    autoHideMenuBar: true,
    // sandbox: false 只為了讓 preload 能 require 本地 savesadapter.cjs（沙箱 preload 不能載入相對檔案）。
    // 渲染進程仍然沒有 Node：nodeIntegration 關、contextIsolation 開，只暴露存檔橋。
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: false, spellcheck: false, backgroundThrottling: false,
      // 開場音樂要「打開即播」：不依賴使用者手勢，否則每次啟動都停在「開始播放」按鈕上。
      autoplayPolicy: 'no-user-gesture-required',
      preload: join(import.meta.dirname, 'preload.cjs') },
  });
  // 導航與權限只認自己：preload 對所有導航都會生效，因此「視窗被帶到外部頁面」等於把
  // wolongShell 橋交給那個頁面。只放行 app://wolong/*，其餘一律擋掉；彈窗一律拒絕；
  // 權限（相機／麥克風／定位／通知）一律不給——單機版沒有任何一項需要。
  const allowedPrefix = `${SCHEME}://${HOST}`;
  win.webContents.on('will-navigate', (event, url) => {
    if (url === allowedPrefix || url.startsWith(allowedPrefix + '/')) return;
    event.preventDefault();
    log('warn', `navigation blocked: ${url}`);
  });
  win.webContents.setWindowOpenHandler(({ url }) => { log('warn', `window open blocked: ${url}`); return { action: 'deny' }; });
  win.webContents.session.setPermissionRequestHandler((_contents, permission, callback) => { log('warn', `permission denied: ${permission}`); callback(false); });
  win.webContents.session.setPermissionCheckHandler(() => false);
  // 玩家需求：F11 全屏。遊戲本身不佔用任何 F 鍵（全倉核對過），因此不會搶鍵。
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.key !== 'F11') return;
    event.preventDefault();
    win.setFullScreen(!win.isFullScreen());
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.on('preload-error', (_event, path, error) => log('error', `preload failed: ${path} ${error?.stack ?? error}`));
  win.webContents.on('render-process-gone', (_event, details) => { saves?.abort(); log('error', `render process gone: ${JSON.stringify(details)}`); });
  win.on('closed', () => { saves?.abort(); });
  win.webContents.on('did-fail-load', (_event, code, description, url) => log('error', `did-fail-load ${code} ${description} ${url}`));
  win.on('page-title-updated', event => event.preventDefault()); // 視窗標題固定，不隨頁面 <title> 變動
  // 起始頁就是遊戲首頁（玩家端 index.html：開場、通知、本機劇本下拉框）。
  // 設定改由首頁右上角的齒輪進入 /shell/library.html。
  void win.loadURL(`${SCHEME}://${HOST}/index.html`);
  return win;
}

/** 煙霧驗證：無需 Playwright 就能確認程式樹載入、本地 /play-api、視窗能力與 F11 路徑。 */
async function smoke(win) {
  const consoleErrors = [];
  win.webContents.on('console-message', event => {
    if (event.level === 'error') consoleErrors.push(String(event.message).slice(0, 300));
  });
  const smokeUrl = process.env.WOLONG_SMOKE_URL;
  if (smokeUrl) {
    // 冒煙驗證可載入任意程式樹頁面（例如 /saves.html 的 .sav 備份頁）。
    await win.loadURL(`${SCHEME}://${HOST}${smokeUrl}`);
    await new Promise(done => setTimeout(done, Number(process.env.WOLONG_SMOKE_WAIT ?? 4000)));
  }
  const gameId = process.env.WOLONG_SMOKE_GAME;
  if (gameId) {
    // 正式入口：?formalGame=<id>&mode=new 直接走「新遊戲」裝配，不經標題選單點擊。
    await win.loadURL(`${SCHEME}://${HOST}/index.html?formalGame=${gameId}&mode=new`);
    await new Promise(done => setTimeout(done, Number(process.env.WOLONG_SMOKE_WAIT ?? 12000)));
  }
  const probe = await win.webContents.executeJavaScript(`(async () => {
    const response = await fetch('/play-api/v1/registry', { cache: 'no-store' });
    const raw = await response.text();
    let value = {}, registryError = null;
    try { value = JSON.parse(raw); } catch { registryError = raw.slice(0, 80); }
    const canvas = document.querySelector('canvas');
    return { origin: location.origin, href: location.href, title: document.title, canvas: canvas ? { width: canvas.width, height: canvas.height } : null,
      status: response.status, contentType: response.headers.get('content-type'),
      directory: (value.directory || []).map(row => ({ gameId: row.gameId, name: row.name, ordinal: row.ordinal, chapters: row.chapters.length })),
      announcements: Array.isArray(value.announcements) ? value.announcements.length : -1,
      announcementsError: value.announcementsError ?? null, generation: value.generation ?? null, registryError,
      failureCard: !!document.querySelector('.player-public-failure'),
      catalogs: document.querySelectorAll('.player-public-catalog').length,
      buttons: [...document.querySelectorAll('button')].map(node => (node.id ? '#' + node.id + ':' : '') + (node.textContent || '').trim()).slice(0, 24),
      selectOptions: [...document.querySelectorAll('.player-public-catalog option')].map(node => node.textContent.trim()).slice(0, 12),
      catalogHtml: (document.querySelector('.player-public-catalog')?.outerHTML ?? '').replace(/\\s+/g, ' ').slice(0, 600),
      text: (document.body.innerText || '').replace(/\\s+/g, ' ').slice(0, 240) };
  })()`);
  probe.consoleErrors = consoleErrors;
  if (process.env.WOLONG_SMOKE_EVAL) {
    probe.evalResult = await win.webContents.executeJavaScript(process.env.WOLONG_SMOKE_EVAL).catch(error => String(error?.message ?? error));
    await new Promise(done => setTimeout(done, 4000));
  }
  if (process.env.WOLONG_SMOKE_CLICK) {
    const [x, y] = process.env.WOLONG_SMOKE_CLICK.split(',').map(Number);
    win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
    win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
    probe.clicked = { x, y };
    await new Promise(done => setTimeout(done, Number(process.env.WOLONG_SMOKE_CLICK_WAIT ?? 6000)));
  }
  if (process.env.WOLONG_SMOKE_SHOT) {
    const image = await win.webContents.capturePage();
    (await import('node:fs')).writeFileSync(process.env.WOLONG_SMOKE_SHOT, image.toPNG());
    probe.shot = process.env.WOLONG_SMOKE_SHOT;
  }
  win.maximize();
  await new Promise(done => setTimeout(done, 400));
  const maximized = win.isMaximized();
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F11' });
  await new Promise(done => setTimeout(done, 500));
  const fullByF11 = win.isFullScreen();
  win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F11' });
  await new Promise(done => setTimeout(done, 500));
  const fullToggledBack = win.isFullScreen();
  const report = {
    electron: process.versions.electron,
    node: process.versions.node,
    chrome: process.versions.chrome,
    dataDir,
    programDir,
    programTreeLoaded: diskTree !== null,
    renderer: probe,
    window: { maximized, fullByF11, fullToggledBack },
  };
  // 打包後的 GUI 程式沒有 stdout，煙霧結果同時落到 data/smoke.json。
  try { appendFileSync(join(dataDir, 'smoke.json'), JSON.stringify(report) + '\n'); } catch { /* 日誌非必要 */ }
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  // 煙霧驗證常常停在對局中：正常關窗會走遊戲自己的退出確認（需要點擊），
  // 所以煙霧路徑直接銷毀視窗再結束，不讓驗證腳本被那個對話框鎖住。
  win.destroy();
  app.exit(0);
}

if (!SMOKE && !app.requestSingleInstanceLock()) {
  app.exit(0); // 已有一個實例持有同一個 data/，第二個直接退出（綠色包常被雙擊兩次）
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  trace('waiting ready');
  app.whenReady().then(() => {
    trace('ready');
    Menu.setApplicationMenu(null); // 移除預設選單，避免 F11 被系統加速键吃掉
    try {
      diskTree = createDiskProgramTree(programDir);
    } catch (error) {
      log('warn', `磁碟引擎樹不可用：${error?.message ?? error}`);
    }
    try {
      store = openStore(join(dataDir, 'wolong.db'));
    } catch (error) {
      dialog.showErrorBox('無法啟動', `資料庫無法開啟：\n${join(dataDir, 'wolong.db')}\n\n${error?.message ?? error}`);
      app.exit(1);
      return;
    }
    // 首次啟動自帶已發佈劇本：包根目錄（packaged：exe 同級）的 *.wolongpack。
    // 只在庫裡一款遊戲都沒有時匯入，使用者之後自己裝的版本不會被覆蓋。
    try {
      const installedGames = store.prepare('SELECT COUNT(*) AS total FROM game').get().total;
      if (installedGames === 0) {
        const packDir = app.isPackaged ? dirname(process.execPath) : import.meta.dirname;
        const bundled = readdirSync(packDir).filter(name => name.endsWith('.wolongpack')).sort();
        for (const name of bundled) {
          const result = importPack(store, { file: join(packDir, name), source: 'bundled' });
          log('info', `隨包劇本已安裝：${name} → ${result.gameId}`);
        }
      }
    } catch (error) {
      log('warn', `隨包劇本匯入失敗：${error?.message ?? error}`);
    }
    // 存檔：渲染進程的同步 IPC → 主進程同一個 SQLite 交易。並發交易或寫錯模式都由橋拒絕。
    saves = createSaveTransactionBridge({ db: store });
    const reply = work => {
      try { return work(); } catch (error) { return { __error: String(error?.message ?? error) }; }
    };
    ipcMain.on('wolong:save-tx', (event, payload) => { event.returnValue = reply(() => saves.handle(payload)); });
    ipcMain.on('wolong:save-catalogs', event => { event.returnValue = reply(() => saves.readCatalogs()); });
    // 武將覆蓋（扁平表）：preload 在開機時同步取一次，裝配時由引擎套用。
    // 開場「看過」旗標：用戶 m1197 定案——第二次啟動直接到片尾（不播過場），人物 GIF 仍循環；
    // 右上「重新播放」要清掉這筆旗標再重載，才會從頭播。殼內不碰瀏覽器儲存。
    ipcMain.on('wolong:intro-seen', event => { event.returnValue = reply(() => stateValue(store, INTRO_SEEN) === '1'); });
    ipcMain.on('wolong:intro-mark-seen', event => {
      event.returnValue = reply(() => { if (stateValue(store, INTRO_SEEN) !== '1') setStateValue(store, INTRO_SEEN, '1'); return true; });
    });
    ipcMain.on('wolong:intro-forget', event => { event.returnValue = reply(() => { setStateValue(store, INTRO_SEEN, '0'); return true; }); });
    ipcMain.on('wolong:general-overrides', event => {
      event.returnValue = reply(() => {
        // 扁平表：generalId（本身含遊戲前綴）→ 覆蓋欄位；只帶有覆蓋的鍵，其餘繼承章節原值。
        const map = {};
        for (const row of store.prepare(`SELECT general_id, force, lead, politics, siege, field, naval, zi, hao, portrait_key, suicide
          FROM general_override`).all()) {
          map[row.general_id] = { ability: { force: row.force, lead: row.lead, politics: row.politics,
            siege: row.siege, field: row.field, naval: row.naval } };
          if (row.zi !== null) map[row.general_id].zi = row.zi;
          if (row.hao !== null) map[row.general_id].hao = row.hao;
          if (row.portrait_key !== null) map[row.general_id].portrait = row.portrait_key;
          if (row.suicide !== null) map[row.general_id].suicide = row.suicide === 1;
        }
        return map;
      });
    });
    // baseUrl 可選：設定頁的「連接」要先用輸入框裡的位址試連，不必先保存。
    ipcMain.handle('wolong:library', async (_event, options = {}) => {
      const installed = store.prepare(`SELECT g.game_id AS gameId, g.name AS name, r.release_id AS releaseId, r.ordinal AS ordinal,
          r.revision AS revision, r.published_at AS publishedAt,
          (SELECT COUNT(*) FROM save_record s WHERE s.game_id = g.game_id) AS saves
        FROM game g JOIN release r ON r.game_id = g.game_id WHERE g.deleted = 0 ORDER BY g.name`).all()
        .map(row => ({ ...row, saves: row.saves }));
      const stored = readServerUrl(store);
      const typed = typeof options?.baseUrl === 'string' && options.baseUrl.trim() ? options.baseUrl.trim() : null;
      let base = stored.base, insecure = stored.insecure;
      if (typed !== null) {
        try {
          const normalized = normalizeServerUrl(typed);
          base = normalized.base;
          insecure = normalized.insecure;
        } catch (cause) {
          return { installed, server: { base: typed, insecure: false, list: [], error: `位址無效：${cause?.message ?? cause}` } };
        }
      }
      let list = [], error = null;
      try {
        const client = createPackageClient({ baseUrl: base, timeoutMs: 20000 });
        const registryUrl = `${client.base}/play-api/v1/registry`;
        const response = await fetch(registryUrl, { cache: 'no-store' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const value = await response.json();
        list = (Array.isArray(value.directory) ? value.directory : []).map(row => ({ gameId: row.gameId, name: row.name,
          ordinal: row.ordinal, revision: row.revision, releaseId: row.releaseId }));
      } catch (cause) {
        error = `伺服器遊戲清單不可用：${cause?.message ?? cause}`;
      }
      return { installed, server: { base, insecure, list, error } };
    });
    ipcMain.handle('wolong:library-set-server', (_event, value) => reply(() => {
      const normalized = normalizeServerUrl(value);
      if (normalized.insecure) {
        const choice = dialog.showMessageBoxSync({ type: 'warning', buttons: ['取消', '仍然使用'], defaultId: 0, cancelId: 0,
          message: '使用 http 明文連線？',
          detail: `${normalized.base}\n\nhttp 連線可被中間人替換引擎與遊戲內容，只建議連本機自架伺服器。` });
        if (choice !== 1) return { canceled: true, server: readServerUrl(store) };
      }
      return writeServerUrl(store, normalized.base);
    }));
    // 橋上每個入口都在主進程邊界再驗一次：渲染端（含任何被導航進來的頁面）給的 id 不可信。
    const requireGameId = value => {
      if (!isGameId(value)) throw new Error('gameId 格式不正確');
      return value;
    };
    ipcMain.handle('wolong:generals-list', (_event, gameId) => reply(() => ({
      generals: readGeneralArchive(store, requireGameId(gameId)), overrides: listOverrides(store, gameId),
    })));
    ipcMain.handle('wolong:general-save', (_event, row) => reply(() => { requireGameId(row?.gameId); return saveOverride(store, row); }));
    // 頭像庫：隨引擎樹的 kao/<id>.png（0..620）。引擎下載過就從庫裡列，否則掃隨包目錄。
    ipcMain.handle('wolong:portraits', () => reply(() => {
      const digits = name => { const match = /^(\d+)\.png$/.exec(name); return match === null ? null : Number(match[1]); };
      if (upgraded) {
        const digest = runningEngine.digest;
        return store.prepare("SELECT path FROM program_file WHERE digest = ? AND path LIKE 'kao/%.png'").all(digest)
          .map(row => digits(row.path.slice('kao/'.length))).filter(id => id !== null && id <= 620).sort((a, b) => a - b);
      }
      try { return readdirSync(join(programDir, 'kao')).map(digits).filter(id => id !== null && id <= 620).sort((a, b) => a - b); }
      catch { return []; }
    }));
    ipcMain.handle('wolong:general-reset', (_event, row) => reply(() => { requireGameId(row?.gameId); return resetOverride(store, row); }));
    // 匯入兩條入口：本機 .wolongpack（原生對話框）與服務端下載。兩者都走 importPack，
    // 整包先驗摘要再入庫，升級時清該遊戲存檔；沒有「部分可用」或半批狀態。
    ipcMain.handle('wolong:import-pack-file', async () => {
      const picked = await dialog.showOpenDialog({ title: '匯入遊戲包', properties: ['openFile'],
        filters: [{ name: '臥龍傳遊戲包', extensions: ['wolongpack'] }] });
      if (picked.canceled || picked.filePaths.length === 0) return { canceled: true };
      return reply(() => ({ ...importPack(store, { file: picked.filePaths[0], source: 'file' }), file: picked.filePaths[0] }));
    });
    const engineClient = () => {
      const { base, insecure } = readServerUrl(store);
      return { client: createPackageClient({ baseUrl: base }), base, insecure };
    };
    ipcMain.handle('wolong:engine-check', async () => {
      try {
        const { client, base, insecure } = engineClient();
        const manifest = await client.engineManifest();
        const installed = runningEngine;
        return { base, insecure, available: manifest.digest, publishedAt: manifest.publishedAt,
          installed, pending: manifest.digest !== installed.digest };
      } catch (error) {
        log('error', `engine check failed: ${error?.message ?? error}`);
        return { __error: String(error?.message ?? error) };
      }
    });
    ipcMain.handle('wolong:engine-upgrade', async ({ sender }) => {
      try {
        const { client, base } = engineClient();
        const manifest = await client.engineManifest();
        const installed = runningEngine;
        // 引擎＝可執行的 JS：升級前必須讓人看見「來源主機 + 新摘要」，不能靜默換掉。
        const choice = dialog.showMessageBoxSync({ type: 'question', buttons: ['取消', '下載並升級'], defaultId: 0, cancelId: 0,
          message: '下載並安裝新引擎？',
          detail: `來源：${new URL(base).host}\n新版本：${manifest.digest.slice(0, 12)}\n目前版本：${installed.short ?? '隨程式附帶'}\n\n`
            + '升級後需重新啟動；舊引擎仍留在本機，可在設定頁「回到隨程式附帶」。' });
        if (choice !== 1) return { canceled: true, base };
        const onProgress = percent => { if (!sender.isDestroyed()) sender.send('wolong:engine-progress', percent); };
        onProgress(0);
        const result = await installEngine(store, { manifestBytes: manifest.bytes, publishedAt: manifest.publishedAt, client,
          readBundled: diskTree?.read, onProgress });
        return { ...result, engine: engineVersionInfo(store), relaunchRequired: installed.digest !== result.digest };
      } catch (error) {
        log('error', `engine upgrade failed: ${error?.message ?? error}`);
        return { __error: String(error?.message ?? error) };
      }
    });
    // 刪除本機遊戲包：連同其存檔與武將修改一起移除，並回收不再被引用的 blob。
    ipcMain.handle('wolong:game-delete', (_event, gameId) => reply(() => deleteGame(store, requireGameId(gameId))));
    // 引擎改動只有重啟才生效（不熱換正在跑的程式樹）。
    ipcMain.handle('wolong:relaunch', () => { app.relaunch(); app.exit(0); return { relaunching: true }; });
    // 一鍵回滾：清掉 is_current 就回到隨程式附帶的引擎（綠色包裡的 program/）。
    ipcMain.handle('wolong:engine-rollback', () => reply(() => {
      const changed = store.prepare('UPDATE program SET is_current = 0 WHERE is_current = 1').run().changes;
      return { rolledBack: changed > 0, programSource: 'bundled', relaunchRequired: changed > 0 };
    }));
    ipcMain.handle('wolong:version', () => ({ appVersion: readAppVersion(), electron: process.versions.electron,
      engine: runningEngine, programSource: upgraded ? 'downloaded' : 'bundled',
      canRollback: upgraded }));
    ipcMain.handle('wolong:download-pack', async (_event, gameId) => {
      const { base, insecure } = readServerUrl(store);
      if (!isGameId(gameId)) return { __error: 'gameId 格式不正確' };
      // 進度回報：0–85% 下載，85–100% 入庫。設定頁據此畫進度條（不是假動畫）。
      const sender = _event.sender;
      const report = (phase, percent, received = null, total = null) => {
        if (sender.isDestroyed()) return;
        sender.send('wolong:pack-progress', { gameId, phase, percent: Math.max(0, Math.min(100, Math.round(percent))), received, total });
      };
      try {
        report('download', 0, 0, null);
        const client = createPackageClient({ baseUrl: base });
        const bytes = await client.packageBytes(gameId, {
          onProgress: (received, total) => report('download', total ? (received / total) * 85 : 0, received, total),
        });
        const temp = join(dataDir, 'tmp');
        await mkdir(temp, { recursive: true });
        // 檔名自己生：不能把渲染端給的字串拼進路徑（`..\` 會讓寫入跑到 data 目錄外）。
        const file = join(temp, `${randomUUID()}.wolongpack`);
        await writeFile(file, bytes);
        report('import', 90);
        try {
          const imported = importPack(store, { file, source: 'server' });
          report('done', 100);
          return { ...imported, insecure };
        } finally {
          await rm(file, { force: true });
        }
      } catch (error) {
        log('error', `package download failed: ${error?.message ?? error}`);
        return { __error: String(error?.message ?? error) };
      }
    });
    // 引擎來源二選一，不逐檔混用：庫裡有目前版本就只讀庫（下載到的升級），
    // 否則退回綠色包隨附的 dist。升級後必須 relaunch 才會生效，因此這裡每次啟動只判定一次。
    const runningEngine = bundledEngine(engineVersionInfo(store));
    const upgraded = currentProgram(store) !== null;
    const shellRoot = join(import.meta.dirname, 'shell');
    server = createContentServer({
      db: store,
      readProgramFile: upgraded ? path => programFile(store, runningEngine.digest, path) : path => diskTree?.read(path) ?? null,
      // 殼自己的頁面（我的遊戲庫）：不進程式樹、不影響 programDigest。
      readShellFile: path => {
        const absolute = join(shellRoot, path);
        if (!absolute.startsWith(shellRoot + sep) || !/\.(html|js|css|png|svg)$/.test(path)) return null;
        try { return new Uint8Array(readFileSync(absolute)); } catch { return null; }
      },
      log,
    });
    registerAppProtocol();
    const win = createWindow();
    if (SMOKE) win.webContents.once('did-finish-load', () => { smoke(win).catch(error => { log('error', `smoke failed: ${error?.stack ?? error}`); app.exit(1); }); });
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => app.quit());
}
