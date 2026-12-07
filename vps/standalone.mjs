// 桌面單機版（standalone/）用的三個端點，掛在玩家服務同一個 origin 下：
//
//   GET /play-api/v1/engine            當前靜態發佈清單（原始位元組，digest 由客戶端自算）
//   GET /play-api/v1/object?sha256=…   清單白名單內的引擎檔案（增量升級用）
//   GET /play-api/v1/package?game=…    該遊戲當前發佈的 .wolongpack（單一 SQLite 檔）
//
// 為什麼要這三個而不是複用 /admissions + /file：網頁端靠簽票換位元組，單機版沒有票可簽
// （沒有帳號、沒有後端身分），但**保留全部摘要校驗**——這裡給的每個位元組都按宣告的
// sha256/byteLength 驗過才送出，包本身再由客戶端逐 blob 覆驗一次。
//
// 一致性的來源只有一份：控制根／目錄指標的解析沿用 reader/worker.js 的 snapshot（用
// readPublicationSnapshot 匯出），不在這裡重寫在架視圖。
import { createHash } from 'node:crypto';
import { readFile, stat, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseStaticReleaseShape } from '../reader/staticreleaseformat.js';
import { readPublicationSnapshot } from '../reader/worker.js';
import { writePackDatabase } from '../reader/wolongpackformat.js';

const HEADERS = Object.freeze({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer' });
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const json = (value, status = 200) => new Response(JSON.stringify(value), { status,
  headers: { ...HEADERS, 'content-type': 'application/json; charset=utf-8' } });

const ROUTES = Object.freeze(['/play-api/v1/engine', '/play-api/v1/object', '/play-api/v1/package']);
const isGameId = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const isDigest = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

/**
 * @param distRoot 靜態發佈根（與 ASSETS 同一個目錄，含 static-release.json）
 * @param env      createPlayerService 的 env（要 PUBLISH_BUCKET）
 */
export function createStandaloneService({ distRoot, env }) {
  let manifest = null; // { digest, publishedAt, bytes, byHash: Map<sha, {path, byteLength}> }
  const packs = new Map(); // `${gameId}:${releaseId}` → Uint8Array

  // 清單本身就是要發給客戶端的原始位元組：identity 必須等於線上 programDigest 的算法。
  async function engineManifest() {
    const file = join(distRoot, 'static-release.json');
    const stats = await stat(file);
    const stamp = `${stats.mtimeMs}:${stats.size}`;
    if (manifest?.stamp === stamp) return manifest;
    const bytes = new Uint8Array(await readFile(file));
    const parsed = parseStaticReleaseShape(bytes);
    const byHash = new Map();
    for (const entry of parsed.files) {
      if (!isDigest(entry.sha256) || !Number.isSafeInteger(entry.byteLength)) throw new Error('STATIC_MANIFEST_INVALID');
      byHash.set(entry.sha256, { path: entry.path, byteLength: entry.byteLength });
    }
    manifest = { stamp, digest: sha256(bytes), publishedAt: new Date(stats.mtimeMs).toISOString(), bytes, byHash };
    return manifest;
  }

  async function objectBytes(digest) {
    const current = await engineManifest();
    const entry = current.byHash.get(digest);
    if (entry === undefined) return null; // 白名單外一律 404，不洩漏存在性
    const bytes = new Uint8Array(await readFile(join(distRoot, entry.path)));
    if (bytes.length !== entry.byteLength || sha256(bytes) !== digest) throw new Error('STATIC_OBJECT_CORRUPT');
    return bytes;
  }

  async function bucketBytes(ref, code) {
    if (!ref || typeof ref.key !== 'string' || !isDigest(ref.sha256) || !Number.isSafeInteger(ref.byteLength)) throw new Error(code);
    const object = await env.PUBLISH_BUCKET.get(ref.key);
    if (!object || object.size !== ref.byteLength) throw new Error(code);
    const bytes = new Uint8Array(await object.arrayBuffer());
    if (bytes.length !== ref.byteLength || sha256(bytes) !== ref.sha256) throw new Error(code);
    return bytes;
  }

  async function buildPack(gameId) {
    const state = await readPublicationSnapshot(env);
    const known = state.states.get(gameId);
    if (!known || known.deleted) return { error: 'GAME_DELETED', status: 410 };
    const entry = state.directory.find(row => row.gameId === gameId);
    if (!entry) return { error: 'GAME_NOT_LISTED', status: 403 };
    const cacheKey = `${gameId}:${entry.releaseId}`;
    if (packs.has(cacheKey)) return { bytes: packs.get(cacheKey), entry };

    const release = state.releases.get(gameId);
    const runtime = await bucketBytes(release.runtime, 'PACKAGE_UNAVAILABLE');
    const root = JSON.parse(new TextDecoder().decode(runtime));
    if (root.version !== 1 && root.version !== 2) return { error: 'PACKAGE_UNAVAILABLE', status: 503 };
    if (root.gameId !== gameId || root.releaseId !== entry.releaseId || root.ordinal !== entry.ordinal) return { error: 'PACKAGE_UNAVAILABLE', status: 503 };

    // runtime v1：資源全在 root.resources；v2：每章一個索引（root.indexes[i]），資源在章索引裡。
    // 包裡的 role 對 v2 加章前綴，避免 19 章的 manifest／asset:* 撞同一主鍵；讀取端只按 sha 取 blob。
    const objects = new Map();
    const resources = [];
    const collect = async (role, ref) => {
      const bytes = objects.get(ref.sha256)?.bytes ?? await bucketBytes(ref, 'PACKAGE_UNAVAILABLE');
      objects.set(ref.sha256, { sha256: ref.sha256, byteLength: ref.byteLength, bytes });
      resources.push({ role, sha256: ref.sha256, byteLength: ref.byteLength, contentType: ref.contentType ?? 'application/octet-stream' });
    };
    objects.set(release.runtime.sha256, { sha256: release.runtime.sha256, byteLength: release.runtime.byteLength, bytes: runtime });
    if (root.version === 1) {
      const roles = Object.entries(root.resources ?? {});
      if (roles.length === 0) return { error: 'PACKAGE_UNAVAILABLE', status: 503 };
      for (const [role, ref] of roles.sort(([left], [right]) => left.localeCompare(right))) await collect(role, ref);
    } else {
      if (!Array.isArray(root.indexes) || root.indexes.length !== root.chapters.length) return { error: 'PACKAGE_UNAVAILABLE', status: 503 };
      for (const [position, chapterId] of root.chapters.entries()) {
        const indexRef = root.indexes[position];
        const indexBytes = await bucketBytes(indexRef, 'PACKAGE_UNAVAILABLE');
        objects.set(indexRef.sha256, { sha256: indexRef.sha256, byteLength: indexRef.byteLength, bytes: indexBytes });
        resources.push({ role: `index:${chapterId}`, sha256: indexRef.sha256, byteLength: indexRef.byteLength, contentType: indexRef.contentType ?? 'application/json' });
        const child = JSON.parse(new TextDecoder().decode(indexBytes));
        const roles = Object.entries(child.resources ?? {});
        if (child.gameId !== gameId || child.releaseId !== entry.releaseId || child.ordinal !== entry.ordinal || roles.length === 0) {
          return { error: 'PACKAGE_UNAVAILABLE', status: 503 };
        }
        for (const [role, ref] of roles.sort(([left], [right]) => left.localeCompare(right))) await collect(`chapter:${chapterId}:${role}`, ref);
      }
    }
    const chapters = (root.chapterIndex ?? []).map((row, position) => ({ chapterId: row.chapterId, position, name: row.name,
      start: JSON.stringify(row.start), factions: JSON.stringify(row.factions) }));

    const file = join(tmpdir(), `wolong-pack-${gameId}-${process.pid}-${Date.now()}.db`);
    const pack = new DatabaseSync(file);
    try {
      pack.exec('PRAGMA journal_mode = DELETE');
      pack.exec('BEGIN IMMEDIATE');
      writePackDatabase(pack, {
        meta: { gameId, releaseId: entry.releaseId, ordinal: entry.ordinal, createdAt: new Date().toISOString(), appVersion: 'server' },
        game: { game_id: gameId, name: entry.name, listed: 1, deleted: 0, source: 'server', imported_at: new Date().toISOString() },
        release: { game_id: gameId, release_id: entry.releaseId, ordinal: entry.ordinal, revision: entry.revision,
          source_digest: entry.sourceDigest, name: entry.name, published_at: entry.publishedAt,
          chapters: JSON.stringify(root.chapters ?? entry.chapters), runtime_sha256: release.runtime.sha256,
          runtime_version: root.version, imported_at: new Date().toISOString() },
        resources, chapters,
        objects: [...objects.values()],
      });
      pack.exec('COMMIT');
    } finally {
      pack.close();
    }
    const bytes = new Uint8Array(await readFile(file));
    await unlink(file).catch(() => {});
    if (packs.size > 8) packs.clear();
    packs.set(cacheKey, bytes);
    return { bytes, entry };
  }

  /** @returns Promise<Response|null> 不是本模組的路徑就回 null，讓呼叫端繼續走正常路由。 */
  async function fetch(request) {
    let url;
    try { url = new URL(request.url); } catch { return null; }
    if (!ROUTES.includes(url.pathname)) return null;
    if (request.method !== 'GET') return json({ error: 'NOT_FOUND' }, 404);
    try {
      if (url.pathname === '/play-api/v1/engine') {
        const current = await engineManifest();
        return new Response(current.bytes, { status: 200, headers: { ...HEADERS, 'content-type': 'application/json; charset=utf-8',
          'x-wolong-engine-digest': current.digest, 'x-wolong-published-at': current.publishedAt } });
      }
      if (url.pathname === '/play-api/v1/object') {
        if ([...url.searchParams.keys()].some(key => key !== 'sha256') || url.searchParams.getAll('sha256').length !== 1) return json({ error: 'OBJECT_INPUT' }, 422);
        const digest = url.searchParams.get('sha256');
        if (!isDigest(digest)) return json({ error: 'OBJECT_INPUT' }, 422);
        const bytes = await objectBytes(digest);
        if (bytes === null) return json({ error: 'NOT_FOUND' }, 404);
        return new Response(bytes, { status: 200, headers: { ...HEADERS, 'content-type': 'application/octet-stream', 'x-content-sha256': digest } });
      }
      if ([...url.searchParams.keys()].some(key => key !== 'game') || url.searchParams.getAll('game').length !== 1) return json({ error: 'GAME_REQUIRED' }, 422);
      const gameId = url.searchParams.get('game');
      if (!isGameId(gameId)) return json({ error: 'GAME_REQUIRED' }, 422);
      const result = await buildPack(gameId);
      if (result.error) return json({ error: result.error }, result.status);
      return new Response(result.bytes, { status: 200, headers: { ...HEADERS, 'content-type': 'application/vnd.wolong.pack',
        'x-content-sha256': sha256(result.bytes), 'content-disposition': `attachment; filename="${result.entry.ordinal}.wolongpack"` } });
    } catch (error) {
      const code = String(error?.message ?? error);
      const known = ['PACKAGE_UNAVAILABLE', 'STATIC_MANIFEST_INVALID', 'STATIC_OBJECT_CORRUPT'].includes(code) ? code : 'STANDALONE_UNAVAILABLE';
      if (process.env.PLAYER_DEBUG === '1') process.stderr.write(JSON.stringify({ event: 'standalone-failed', code, message: code }) + String.fromCharCode(10));
      return json({ error: known }, 503);
    }
  }

  return Object.freeze({ fetch, engineManifest, buildPack });
}
