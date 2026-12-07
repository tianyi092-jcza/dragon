// 官方端點的本地 mock（M3/M4 用）。只讀、無狀態、不做簽章或准入：
// 引擎清單由一棵程式樹現算，遊戲包由目錄下的 <gameId>.wolongpack 供應，
// object 端點只放行清單白名單內的 sha256（其餘一律 404，不洩漏存在性）。
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createReadStream } from 'node:fs';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { parseStaticReleaseShape } from '../../reader/staticreleaseformat.js';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

/**
 * @param programDir 程式樹（要提供 /engine 與 /object 時必須存在）
 * @param packagesDir 內含 <gameId>.wolongpack 的目錄
 */
export function createMockServer({ programDir, packagesDir, enginePublishedAt = '2026-11-01T00:00:00.000Z', log = () => {} }) {
  let manifest = null;
  // 引擎清單就是 dist/static-release.json 的原始位元組：identity 與線上 programDigest 同一算法。
  const manifestOf = () => {
    if (manifest !== null) return manifest;
    const file = join(programDir ?? '', 'static-release.json');
    if (!programDir || !existsSync(file)) throw new Error('mock 沒有程式樹，無法提供引擎清單');
    const bytes = new Uint8Array(readFileSync(file));
    const parsed = parseStaticReleaseShape(bytes);
    manifest = { bytes, digest: sha256(bytes), files: parsed.files, whitelist: new Set(parsed.files.map(entry => entry.sha256)) };
    return manifest;
  };

  const json = (res, status, value) => {
    const body = JSON.stringify(value);
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(body);
  };

  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://mock.invalid');
    log('request', `${req.method} ${url.pathname}${url.search}`);
    if (req.method !== 'GET') return json(res, 405, { error: 'METHOD_NOT_ALLOWED' });
    try {
      if (url.pathname === '/play-api/v1/registry') {
        // 服務端遊戲清單：直接讀每個包的 pack_meta / release / game（與玩家 reader 同一端點）。
        const directory = [];
        for (const name of existsSync(packagesDir) ? readdirSync(packagesDir).sort() : []) {
          if (!name.endsWith('.wolongpack')) continue;
          const pack = new DatabaseSync(join(packagesDir, name), { readOnly: true });
          try {
            const game = pack.prepare('SELECT game_id, name FROM game').get();
            const release = pack.prepare('SELECT release_id, ordinal, revision, published_at, chapters FROM release').get();
            directory.push({ gameId: game.game_id, name: game.name, releaseId: release.release_id, ordinal: release.ordinal,
              revision: release.revision, publishedAt: release.published_at, chapters: JSON.parse(release.chapters) });
          } finally { pack.close(); }
        }
        return json(res, 200, { generation: 1, digest: sha256(new TextEncoder().encode(JSON.stringify(directory.map(row => [row.gameId, row.releaseId])))), directory, announcements: [] });
      }
      if (url.pathname === '/play-api/v1/engine') {
        const { bytes, digest } = manifestOf();
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'content-length': bytes.length,
          'cache-control': 'no-store', 'x-wolong-published-at': enginePublishedAt, 'x-wolong-engine-digest': digest });
        res.end(Buffer.from(bytes));
        return undefined;
      }
      if (url.pathname === '/play-api/v1/package') {
        const gameId = url.searchParams.get('game');
        if (typeof gameId !== 'string' || gameId.length === 0) return json(res, 400, { error: 'GAME_REQUIRED' });
        const file = join(packagesDir, `${gameId}.wolongpack`);
        if (!existsSync(file)) return json(res, 404, { error: 'PACKAGE_NOT_FOUND' });
        res.writeHead(200, { 'content-type': 'application/vnd.wolong.pack', 'content-length': statSync(file).size, 'cache-control': 'no-store' });
        createReadStream(file).pipe(res);
        return undefined;
      }
      if (url.pathname === '/play-api/v1/object') {
        const digest = url.searchParams.get('sha256');
        const { files } = manifestOf();
        const entry = files.find(file => file.sha256 === digest);
        if (entry === undefined) return json(res, 404, { error: 'OBJECT_NOT_FOUND' });
        const bytes = readFileSync(join(programDir, entry.path));
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': bytes.length, 'cache-control': 'no-store' });
        res.end(bytes);
        return undefined;
      }
      return json(res, 404, { error: 'NOT_FOUND' });
    } catch (error) {
      log('error', `${url.pathname}: ${error?.message ?? error}`);
      return json(res, 500, { error: 'MOCK_FAILURE' });
    }
  });

  return {
    server,
    listen(port = 0) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`));
      });
    },
    close() { return new Promise(resolve => server.close(() => resolve())); },
  };
}

// 直接執行時當 CLI 用：node tools/mock-server.mjs --port=8931 --packages=data/packages [--program=../dist]
if (import.meta.main) {
  const args = new Map(process.argv.slice(2).map(value => {
    const [key, ...rest] = value.split('=');
    return [key.replace(/^--/, ''), rest.join('=')];
  }));
  const dirname = import.meta.dirname;
  const mock = createMockServer({
    programDir: args.get('program') ?? join(dirname, '..', '..', 'dist'),
    packagesDir: args.get('packages') ?? join(dirname, '..', 'data', 'packages'),
    log: (level, message) => process.stderr.write(`${level} ${message}\n`),
  });
  const base = await mock.listen(Number(args.get('port') ?? 0));
  process.stdout.write(`mock listening on ${base}\n`);
}
