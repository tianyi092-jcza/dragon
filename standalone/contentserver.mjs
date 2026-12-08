// 本地 /play-api/v1 等價物：與 reader/worker.js 同一套傳輸契約、同一套摘要校驗，
// 差別只有「來源是 SQLite 而不是 R2」與「沒有簽名票（單機版的 Bearer 只是本次啟動的工作流憑據）」。
// 這一層不含任何遊戲規則：勝負、RNG、戰果全在 web/src/game/**。
import { chapterIndexFromRoot, readRuntimeRoot, selectChapterRuntime } from '../reader/chapter-runtime.js';
import { isChapterId, isGameId, isOrdinal, requireValue, runtimeBase, sha256 } from '../web/src/player/runtimecontract.js';
import { contentState, directoryRows } from './store/content.mjs';
import { sha256Of } from './store/program.mjs';

const HEADERS = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' };
// 頁面層 CSP：只允許同源腳本與同源資料，blob:/data: 只給圖片與音訊（開場與玩家資源用 blob URL）。
// 這條是「惡意內容就算跑起來也帶不走資料」的那道門：connect-src 不含外站。
// connect-src 必須含 blob:：章節資源由 playerpack 建成 blob URL 後由引擎 fetch 讀取，
// 只給 'self' 會在「選章節→確定軍師→載入遊戲」時報 Failed to fetch（2026-12-08 實測）。
const PAGE_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
  + "media-src 'self' blob:; font-src 'self' data:; connect-src 'self' blob:; worker-src 'self' blob:; "
  + "object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'";
const pageHeaders = type => (type.startsWith('text/html') ? { ...HEADERS, 'content-security-policy': PAGE_CSP } : HEADERS);

const TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav',
  '.flac': 'audio/flac', '.woff2': 'font/woff2', '.woff': 'font/woff',
});
const contentTypeFor = path => TYPES[path.slice(path.lastIndexOf('.')).toLowerCase()] ?? 'application/octet-stream';

class ReadError extends Error {
  constructor(code, status) { super(code); this.status = status; }
}
const stop = (code, status = 503) => { throw new ReadError(code, status); };

export function createContentServer({ db, readProgramFile, readShellFile = null, log = () => {} }) {
  const tickets = new Map();
  let ticketSeq = 0;

  const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { ...HEADERS, 'content-type': 'application/json; charset=utf-8' } });

  // 逐位元組校驗：庫裡的 blob 損壞必須變成明確錯誤，不能悄悄餵給引擎。
  function readChecked(ref) {
    const row = db.prepare('SELECT bytes, byte_length FROM object WHERE sha256 = ?').get(ref.sha256);
    requireValue(row && row.byte_length === ref.byteLength, 'RUNTIME_UNAVAILABLE');
    const bytes = new Uint8Array(row.bytes);
    requireValue(bytes.length === ref.byteLength && sha256Of(bytes) === ref.sha256, 'RUNTIME_CORRUPT');
    return bytes;
  }

  function state() {
    const rows = directoryRows(db);
    const games = new Map(rows.map(row => [row.gameId, {
      entry: row,
      identity: { gameId: row.gameId, releaseId: row.releaseId, ordinal: row.ordinal, revision: row.revision, sourceDigest: row.sourceDigest },
    }]));
    for (const game of games.values()) {
      const row = db.prepare('SELECT runtime_sha256 FROM release WHERE game_id = ? AND release_id = ?').get(game.entry.gameId, game.entry.releaseId);
      game.reference = { key: `${runtimeBase(game.identity)}runtime-${row.runtime_sha256}.json`, sha256: row.runtime_sha256, byteLength: null, contentType: 'application/json' };
    }
    return { ...contentState(db), games };
  }

  const runtimeReference = (game) => {
    const row = db.prepare('SELECT byte_length FROM object WHERE sha256 = ?').get(game.reference.sha256);
    requireValue(row, 'RUNTIME_UNAVAILABLE');
    return { ...game.reference, byteLength: row.byte_length };
  };
  const runtimeRoot = game => readRuntimeRoot(game.identity, runtimeReference(game), readChecked, game.entry.chapters);
  const requireGame = (current, gameId) => {
    if (!isGameId(gameId)) stop('GAME_REQUIRED', 422);
    const game = current.games.get(gameId);
    if (!game) stop('GAME_DELETED', 410);
    return game;
  };

  function registry(url) {
    const current = state();
    const directory = directoryRows(db);
    // 單機版沒有公告源：空清單是合法事實（不是錯誤），但分頁參數必須照契約回應，
    // 否則玩家端會把「缺 announcementPage」誤判成公告不可用。
    if (!url.searchParams.has('announcementPage')) return json({ generation: current.generation, digest: current.digest, directory, announcements: [] });
    const cursor = url.searchParams.get('cursor');
    if (url.searchParams.getAll('announcementPage').length !== 1 || url.searchParams.get('announcementPage') !== '1' ||
        url.searchParams.getAll('cursor').length > 1 || [...url.searchParams.keys()].some(key => !['announcementPage', 'cursor'].includes(key))) {
      return json({ generation: current.generation, digest: current.digest, directory, announcements: [], announcementPage: { reset: false, nextCursor: null } });
    }
    return json({ generation: current.generation, digest: current.digest, directory, announcements: [],
      announcementPage: { reset: cursor !== null, nextCursor: null } });
  }

  function status(url) {
    const current = state();
    const gameId = url.searchParams.get('game');
    if (!isGameId(gameId)) return json({ error: 'GAME_REQUIRED' }, 422);
    const game = current.games.get(gameId);
    if (game) return json({ ...game.entry, listed: true });
    const known = db.prepare('SELECT release_id, ordinal FROM release WHERE game_id = ?').get(gameId);
    return json(known ? { gameId, listed: false, currentRelease: { releaseId: known.release_id, ordinal: known.ordinal } } : { gameId, listed: false });
  }

  async function chapters(url) {
    const gameId = url.searchParams.get('game');
    if (!isGameId(gameId) || [...url.searchParams.keys()].some(key => key !== 'game') || url.searchParams.getAll('game').length !== 1) stop('CHAPTERS_INPUT', 422);
    const game = requireGame(state(), gameId);
    const root = await runtimeRoot(game);
    if (root.chapterIndex === undefined) stop('CHAPTERS_UNAVAILABLE', 503);
    const { gameId: id, releaseId, ordinal, revision, sourceDigest } = game.entry;
    return json({ gameId: id, releaseId, ordinal, revision, sourceDigest, chapters: root.chapterIndex });
  }

  async function admissions(url) {
    const gameId = url.searchParams.get('game'), ordinal = url.searchParams.get('ordinal'), chapterId = url.searchParams.get('chapter');
    if (!isGameId(gameId) || !isOrdinal(ordinal) || !isChapterId(chapterId, gameId)) stop('ADMISSION_INPUT', 422);
    const game = requireGame(state(), gameId);
    if (game.entry.ordinal !== ordinal) stop('RELEASE_CHANGED', 409);
    if (!game.entry.chapters.includes(chapterId)) stop('CHAPTER_REQUIRED', 422);
    const root = await runtimeRoot(game);
    const index = await chapterIndexFromRoot(root, chapterId, readChecked);
    const ticket = `local-${++ticketSeq}-${Date.now().toString(36)}`;
    tickets.set(ticket, { ...game.identity, chapterId });
    return json({ ...game.entry, chapterId, ...(root.version === 2 ? { manifestScope: 'chapter' } : {}),
      manifestDigest: index.resources.manifest.sha256, ticket, fileEndpoint: '/play-api/v1/file' });
  }

  async function file(request, url) {
    if ([...url.searchParams.keys()].some(key => key !== 'role') || url.searchParams.getAll('role').length !== 1) stop('FILE_FORBIDDEN', 403);
    const authorization = request.headers.get('authorization');
    if (!authorization?.startsWith('Bearer ')) stop('ADMISSION_INVALID', 403);
    const claims = tickets.get(authorization.slice(7));
    if (!claims) stop('ADMISSION_INVALID', 403);
    const game = requireGame(state(), claims.gameId);
    requireValue(game.identity.releaseId === claims.releaseId && game.identity.ordinal === claims.ordinal, 'RELEASE_CHANGED');
    const index = await selectChapterRuntime(claims, runtimeReference(game), claims.chapterId, readChecked);
    const role = url.searchParams.get('role');
    if (!role || !Object.hasOwn(index.resources, role) || (role.startsWith('chapter:') && role !== `chapter:${claims.chapterId}`)) stop('FILE_FORBIDDEN', 403);
    const ref = index.resources[role];
    const bytes = readChecked(ref);
    return new Response(bytes, { headers: { ...HEADERS, 'content-type': ref.contentType, 'x-content-sha256': ref.sha256 } });
  }

  async function api(request, url) {
    switch (url.pathname) {
      case '/play-api/v1/registry': return registry(url);
      case '/play-api/v1/status': return status(url);
      case '/play-api/v1/chapters': return chapters(url);
      case '/play-api/v1/admissions': return admissions(url);
      case '/play-api/v1/file': return file(request, url);
      default: return json({ error: 'NOT_FOUND' }, 404);
    }
  }

  async function serve(request, url) {
    try {
      return await api(request, url);
    } catch (error) {
      if (error instanceof ReadError) return json({ error: error.message }, error.status);
      const code = ['RUNTIME_CORRUPT', 'RUNTIME_UNAVAILABLE', 'RELEASE_CHANGED', 'ADMISSION_INVALID', 'CHAPTERS_UNAVAILABLE'].includes(error?.message) ? error.message : 'READER_UNAVAILABLE';
      log('error', `play-api ${url.pathname}: ${code} ${error?.stack ?? error}`);
      return json({ error: code }, code === 'RELEASE_CHANGED' ? 409 : code === 'ADMISSION_INVALID' ? 403 : 503);
    }
  }

  async function handle(request) {
    let url;
    try { url = new URL(request.url); } catch { return new Response('Not Found', { status: 404 }); }
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Not Found', { status: 404 });
    if (url.pathname === '/play-api' || url.pathname.startsWith('/play-api/')) return serve(request, url);
    let pathname;
    try { pathname = decodeURIComponent(url.pathname); } catch { return new Response('Not Found', { status: 404 }); }
    if (pathname.endsWith('/')) pathname += 'index.html';
    const relative = pathname.slice(1);
    if (relative === '') return new Response('Not Found', { status: 404 });
    // 殼自己的頁面（我的遊戲庫）走 /shell/，不進程式樹、不影響 programDigest。
    if (relative.startsWith('shell/')) {
      const shellBytes = readShellFile?.(relative.slice('shell/'.length)) ?? null;
      if (!shellBytes) return new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
      const shellType = contentTypeFor(relative);
      return new Response(shellBytes, { status: 200, headers: { ...pageHeaders(shellType), 'content-type': shellType } });
    }
    const bytes = readProgramFile(relative);
    if (!bytes) return new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    const type = contentTypeFor(relative);
    return new Response(bytes, { status: 200, headers: { ...pageHeaders(type), 'content-type': type } });
  }

  return Object.freeze({ handle, state, sha256 });
}
