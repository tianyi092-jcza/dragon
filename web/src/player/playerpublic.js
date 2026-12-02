// Public, same-origin entry composition. No editor API, alternate origin, or
// historical admission. The shared App is started exactly once per document.
import { createPlayerReader } from './playerclient.js';
import { mountPlayerCatalog } from './playercatalog.js';
import { admitPlayerChapter, loadPlayerChapters } from './playerchapters.js';
import { loadPlayerPack } from './playerpack.js';
import { mountPlayerRestore } from './playerrestore.js';
import { confirmGameDeleted, discardLocalSaves, mountDeletedGameNotice } from './playerdeletedgame.js';
import { createPlayerStaticReader } from './playerstatic.js';
import { createPlayerEnvironment } from './playerenvironment.js';
import { createPlayerSaveStore } from './playersaves.js';
import { capturePlayerSaveRepository, createPlayerSaveRepository } from './playerrepository.js';
import { createPlayerSessionHost } from './playersessionhost.js';
import { createGameSaveStore } from '../core/gamesavestore.js';
import { readGameSaveCatalogs } from '../core/gamesavecatalogs.js';
import { TRIAL_COMPILER_REVISION } from '../content/authoring/trialcompile.js';
import { isGameId } from './runtimecontract.js';

export function publicPlayerRequest(search) {
  const params = new URLSearchParams(search);
  if (!params.has('formalGame') && !params.has('mode')) return null;
  const gameId = params.get('formalGame'), mode = params.get('mode');
  if (params.getAll('formalGame').length !== 1 || params.getAll('mode').length !== 1 ||
      [...params.keys()].some(key => key !== 'formalGame' && key !== 'mode') ||
      !isGameId(gameId) || !['new', 'load'].includes(mode)) throw new TypeError('invalid formal entry');
  return Object.freeze({ gameId, mode });
}
export function navigatePlayerGame(gameId, mode) {
  const target = new URL('./index.html', location.href);
  target.searchParams.set('formalGame', gameId); target.searchParams.set('mode', mode);
  publicPlayerRequest(target.search); // Never turn a name or external URL into navigation.
  location.assign(target.href);
}
function initialPage() { location.assign(new URL('./', location.href).href); }
export function mountPublicCatalog(root, { selectionVisible = true } = {}) {
  let reader;
  try { reader = createPlayerReader({ origin: location.origin }); }
  catch { reader = { async registry() { throw new Error('formal reader requires HTTPS'); } }; }
  const node = root.ownerDocument.createElement('div'); node.className = 'player-public-catalog';
  Object.assign(node.style, { position: 'fixed', top: '8px', left: 'max(16px, calc((100vw - 560px) / 2))', width: 'min(560px, calc(100vw - 32px))', zIndex: '10000', fontSize: '14px', color: '#201800' });
  root.append(node);
  const view = mountPlayerCatalog({ root: node, reader, selectionVisible,
    readLocalCatalogs: selectionVisible ? () => readGameSaveCatalogs({ databaseName: 'wolong-web', getIndexedDB: () => indexedDB }) : undefined,
  });
  void view.refresh();
  return Object.freeze({ node, view, close() { view.close(); node.remove(); } });
}
function showFailure(root) {
  const document = root.ownerDocument, node = document.createElement('section');
  node.className = 'player-public-failure'; node.setAttribute('role', 'dialog'); node.setAttribute('aria-label', '遊戲暫不可用');
  Object.assign(node.style, { position: 'fixed', inset: '25% 12%', zIndex: '10002', background: '#f0d090', color: '#201800', border: '4px solid #806020', padding: '16px' });
  const text = document.createElement('p');
  text.textContent = '目前無法取得所選遊戲的上架版本或必要資料。沒有開始對局，也沒有刪除存檔。';
  const retry = document.createElement('button'), back = document.createElement('button');
  retry.type = back.type = 'button'; retry.textContent = '重新載入'; back.textContent = '返回首頁';
  retry.onclick = () => location.reload(); back.onclick = initialPage;
  node.append(text, retry, back); root.append(node);
  node.addEventListener('contextmenu', event => { event.preventDefault(); event.stopPropagation(); initialPage(); });
  for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click', 'wheel']) node.addEventListener(type, event => event.stopPropagation());
  node.addEventListener('keydown', event => {
    event.stopPropagation();
    if (event.key === 'Tab') { event.preventDefault(); (document.activeElement === retry ? back : retry).focus(); }
  });
  retry.focus();
}
// 公開章節清單：一個小 JSON（`/play-api/v1/chapters?game=<id>`），不需要准入票。
// 舊發佈沒有這份清單時回 503／非 200，交給 loadPlayerChapters 退回逐章取。
async function fetchChapterCatalog(expected) {
  const url = new URL('/play-api/v1/chapters', location.origin);
  url.searchParams.set('game', expected.gameId);
  const response = await fetch(url, { headers: { accept: 'application/json' }, cache: 'no-store' });
  if (response.status !== 200) return null;
  try { return await response.json(); } catch { return null; }
}

// In-game Canvas lists this release's local records. A displayed row is not
// admission: a click still requires its exact record and a fresh chapter ticket.
function gameRecordMenu(reader, selection, store, policy, root) {
  return {
    async list() {
      const rows = (await store.list()).filter(row => row.releaseId === selection.releaseId && selection.chapters.includes(row.chapterId));
      const result = [];
      for (const row of rows) {
        const saved = await store.get(row.slot);
        if (saved?.token.bodyDigest !== row.bodyDigest) continue;
        const { label, state } = saved.record.snapshot, date = state?.save_date;
        result.push({ slot: row.slot, chapterId: row.chapterId, bodyDigest: row.bodyDigest, played: true,
          infoText: label || '本機存檔', dateStr: date ? `${date.era === 'bc' ? '前' : ''}${date.year}年${date.month}月${date.day}日` : '' });
      }
      return result;
    },
    async select(row) {
      const saved = await store.get(row.slot);
      if (!saved || saved.token.bodyDigest !== row.bodyDigest) throw new Error('Selected save changed');
      const session = await admitPlayerChapter({ reader, selection, chapterId: row.chapterId });
      let pack, transferred = false;
      try {
        pack = await loadPlayerPack({ session, ...policy, mapExtent: true });
        const environment = createPlayerEnvironment(pack, { mapExtent:true, playerFaction:saved.record.snapshot.state.player_faction });
        const saves = createPlayerSaveStore({ environment, store });
        const saveRepository = await capturePlayerSaveRepository({ saves, assertCurrent:pack.assertCurrent, expectedToken:saved.token });
        const host = createPlayerSessionHost({ session, pack, root, discardSaves:() => discardLocalSaves({store}), navigate:initialPage });
        transferred = true;
        return { environment, saveRepository, savedSlot:row.slot, close:host.close,
          formal:{ assertCurrent:pack.assertCurrent, onExit:host.onExit, checkStatus:host.checkStatus, close:host.close, records:this } };
      } finally { if (!transferred) { pack?.close(); session.close(); } }
    },
  };
}

// 同頁綁定一款已發佈遊戲（2026-11-08 用戶決定）：內置遊戲在標題頁選到發佈遊戲後，
// 新遊戲／讀取存檔都在本頁完成，不整頁導航、不重播開場音樂。回傳的 formal 物件
// 與 launchPublicPlayer 的章節窗模式完全同形，由 main.js 的 applyFormalCatalog 安裝。
export async function bindFormalGame({ gameId, mode = 'new', restoreFinished }) {
  if (!isGameId(gameId)) throw new TypeError('game id required');
  const reader = createPlayerReader({ origin: location.origin });
  const store = createGameSaveStore({ gameId, databaseName: 'wolong-web', getIndexedDB: () => indexedDB });
  const registry = await reader.registry();
  const selection = registry.directory.find(entry => entry.gameId === gameId);
  if (!selection) throw new Error('current listed game unavailable');
  const programBase = new URL('../../', import.meta.url);
  if (programBase.origin !== location.origin) throw new Error('same-origin program required');
  const policy = { compilerRevision: TRIAL_COMPILER_REVISION, maxTotalBytes: 256 * 1024 * 1024,
    readStatic: createPlayerStaticReader({ origin: location.origin, basePath: programBase.pathname }) };
  const records = gameRecordMenu(reader, selection, store, policy, document.body);
  const navigate = ({ reason, initialAction }) => {
    if (reason === 'title' && initialAction === 'load') navigatePlayerGame(gameId, 'load');
    else initialPage();
  };
  if (mode === 'load') {
    const root = document.body;
    const selected = await mountPlayerRestore({ root, reader, selection, store, ...policy, restoreFinished }).result;
    if (!selected) return null;
    const host = createPlayerSessionHost({ session: selected.session, pack: selected.pack, root,
      discardSaves: () => discardLocalSaves({ store }), navigate });
    return { ...selected, formal: { assertCurrent: selected.pack.assertCurrent, onExit: host.onExit, checkStatus: host.checkStatus, records, close: host.close }, close: host.close };
  }
  const rows = await loadPlayerChapters({ reader, selection, catalog: fetchChapterCatalog });
  const chapters = rows.chapters.map(row => Object.freeze({ ...row,
    official: /#original-\d+$/.test(row.chapterId) }));
  let ended = false, session = null, pack = null;
  const assertCurrent = () => { if (ended) throw new DOMException('Formal session ended', 'AbortError'); };
  const close = () => {
    try { pack?.close?.(); } catch { /* 離開時釋放本章位元組 */ }
    try { session?.close?.(); } catch { /* 票在離開時作廢 */ }
    pack = null; session = null;
  };
  return Object.freeze({ gameId, store, close, formal: Object.freeze({
    catalog: chapters, assertCurrent, records, close,
    async openChapter(index) {
      const row = chapters[index];
      if (!row) throw new TypeError('chapter index required');
      close(); assertCurrent();
      session = await admitPlayerChapter({ reader, selection: rows.selection, chapterId: row.chapterId, assertCurrent });
      pack = await loadPlayerPack({ session, ...policy, mapExtent: true });
      return pack;
    },
    async openEnvironment(currentPack, playerFaction) {
      const environment = createPlayerEnvironment(currentPack, { playerFaction, mapExtent: true });
      const saveRepository = createPlayerSaveRepository({
        saves: createPlayerSaveStore({ environment, store }), assertCurrent: environment.assertCurrent });
      return { environment, saveRepository };
    },
    async onExit(event) { ended = true; close(); navigate(event); },
  }) });
}

export async function launchPublicPlayer({ opening, startApp, request, root = document.body }) {
  if (typeof startApp !== 'function' || !root?.ownerDocument || !isGameId(request?.gameId) || !['new', 'load'].includes(request.mode))
    throw new TypeError('explicit public entry and shared App required');
  const { gameId, mode } = request;
  const catalog = mountPublicCatalog(root, { selectionVisible: false });
  let choice, host, selected, finishRestore;
  try {
    const reader = createPlayerReader({ origin: location.origin });
    // Same browser origin/store as the built-in player; disjoint game keys. No
    // legacy migration, fallback database, or remote save transport.
    const store = createGameSaveStore({ gameId, databaseName: 'wolong-web', getIndexedDB: () => indexedDB });
    const registry = await reader.registry();
    const selection = registry.directory.find(entry => entry.gameId === gameId);
    if (!selection) {
      // Only the reader's explicit fact proves deletion, and only a load request
      // is about local saves; an unlisted or new-game request keeps the generic page.
      if (mode === 'load' && await confirmGameDeleted({ reader, gameId })) {
        catalog.close();
        mountDeletedGameNotice({ root, store, onExit: initialPage });
        return;
      }
      throw new Error('current listed game unavailable');
    }
    await opening?.menuReady;
    // Bind to this loaded module, never a query parameter, mutable <base>, or
    // a fresh current-program lookup that could hot-swap an admitted session.
    const programBase = new URL('../../', import.meta.url);
    if (programBase.origin !== location.origin) throw new Error('same-origin program required');
    const policy = { compilerRevision: TRIAL_COMPILER_REVISION, maxTotalBytes: 256 * 1024 * 1024,
      readStatic: createPlayerStaticReader({ origin: location.origin, basePath: programBase.pathname }) };
    if (mode === 'new') {
      // 新遊戲（2026-11-08 用戶決定）：與內置完全同一套——先只拉章節目錄（名稱／日期），
      // 章節窗、勢力窗、逐級右鍵返回全部由程式自己的 StartMenu 畫；選完章才拉該章位元組，
      // 選完勢力才建立環境。到哪一步調哪一步的資料，不再有第二套 DOM 面板。
      const rows = await loadPlayerChapters({ reader, selection, catalog: fetchChapterCatalog });
      const chapters = rows.chapters.map(row => Object.freeze({ ...row,
        // 章節 id 的來源家族只決定窗上的 [原版]／[重製] 標籤（#original-N 為原版章）。
        official: /#original-\d+$/.test(row.chapterId) }));
      let ended = false, session = null, pack = null;
      const assertCurrent = () => { if (ended) throw new DOMException('Formal session ended', 'AbortError'); };
      catalog.close();
      await startApp(opening, { formal: {
        catalog: chapters, assertCurrent, records: gameRecordMenu(reader, selection, store, policy, root),
        close() { ended = true; session?.close(); pack?.close(); },
        async openChapter(index) {
          const row = chapters[index];
          if (!row) throw new TypeError('chapter index required');
          try { pack?.close?.(); } catch { /* 換章時先釋放上一章的位元組 */ }
          session?.close?.(); session = null; pack = null;
          assertCurrent();
          session = await admitPlayerChapter({ reader, selection: rows.selection, chapterId: row.chapterId, assertCurrent });
          pack = await loadPlayerPack({ session, ...policy, mapExtent: true });
          return pack;
        },
        async openEnvironment(currentPack, playerFaction) {
          const environment = createPlayerEnvironment(currentPack, { playerFaction, mapExtent: true });
          const saveRepository = createPlayerSaveRepository({
            saves: createPlayerSaveStore({ environment, store }), assertCurrent: environment.assertCurrent });
          return { environment, saveRepository };
        },
        async onExit({ reason, initialAction }) {
          ended = true;
          try { pack?.close?.(); } catch { /* 離開時釋放本章位元組 */ }
          try { session?.close?.(); } catch { /* 票在離開時作廢 */ }
          if (reason === 'title' && initialAction === 'load') navigatePlayerGame(gameId, 'load');
          else initialPage();
        },
      } });
      return;
    }
    const restoreFinished = new Promise(done => { finishRestore = done; });
    choice = mountPlayerRestore({ root, reader, selection, store, ...policy, restoreFinished });
    selected = await choice.result;
    catalog.close();
    if (!selected) { initialPage(); return; }
    host = createPlayerSessionHost({ session: selected.session, pack: selected.pack, root,
      // 用户 m262：运行中被删同样清本机进度；只在玩家确认后执行，且仍逐槽核对比对。
      discardSaves: () => discardLocalSaves({ store }),
      navigate({ reason, initialAction }) {
        // The host calls this only after required deletion/error confirmation.
        if (reason === 'title' && initialAction === 'load') navigatePlayerGame(gameId, 'load');
        else initialPage();
      },
    });
    const environment = selected.environment ?? createPlayerEnvironment(selected.pack, { playerFaction: selected.playerFaction, mapExtent: true });
    const saveRepository = selected.saveRepository ?? createPlayerSaveRepository({
      saves: createPlayerSaveStore({ environment, store }), assertCurrent: selected.pack.assertCurrent,
    });
    await startApp(opening, { formal: { environment, saveRepository, savedSlot: selected.savedSlot ?? null,
      onExit: host.onExit, checkStatus: host.checkStatus, close: host.close,
      records: gameRecordMenu(reader, selection, store, policy, root) } });
  } catch (error) {
    // 正式入口的失敗一律留下代碼：面板文案是給玩家的，診斷要靠這行。
    console.error('[player] public entry failed', error?.code ?? error?.message ?? String(error));
    catalog.close();
    if (host) { void host.onExit({ reason: 'unavailable' }); return; }
    // Before App ownership, only this composition owns the selected resources.
    try { choice?.close(); } catch { /* A fresh page is required after startup failure. */ }
    try { selected?.session.close(); } catch { /* Do not turn cleanup into admission. */ }
    try { selected?.pack.close(); } catch { /* Document navigation releases owned URLs. */ }
    showFailure(root);
  } finally { finishRestore?.(); }
}
