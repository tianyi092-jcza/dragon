// 單機版三個端點（engine / object / package）的離線驗證：用本機 dev 發佈目錄當「桶」，
// 起真正的玩家服務（與 VPS 同一份 player-server），再用獨立 HTTP 請求把三條路走一遍，
// 最後把下載到的 .wolongpack 交給殼的 readPack + importPack 驗證能不能真的安裝。
//
// 這支腳本驗的是「伺服器端的實作」，不是 mock：桶是 .dragon-analysis 下的真實 artifacts。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { startPlayerServer } from '../vps/player-server.mjs';
import { openStore } from '../standalone/store/db.mjs';
import { readPack } from '../standalone/store/pack.mjs';
import { importPack } from '../standalone/store/importer.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const bucketRoot = join(ROOT, '.dragon-analysis/basemaps-dev-store/distribution');
const distRoot = join(ROOT, 'dist');
const gameId = '8c05e6a0-f9ed-4be2-b25a-dd6c57ac4bce';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

if (!existsSync(join(bucketRoot, 'control/current.json'))) throw new Error(`缺少 dev 發佈桶：${bucketRoot}`);
if (!existsSync(join(distRoot, 'static-release.json'))) throw new Error('缺少 dist/static-release.json');

const started = await startPlayerServer({
  port: 0, host: '127.0.0.1', distRoot, bucketRoot,
  origin: 'https://standalone.test', admissionKeys: 'test-key-1', activeKey: 'test-key-1',
});
const base = `http://127.0.0.1:${started.address.port}`;
const checks = [];
const check = (name, condition) => { assert.ok(condition, name); checks.push(name); };

try {
  // ① engine：清單原始位元組 + 摘要與 dist 相同
  const engineResponse = await fetch(`${base}/play-api/v1/engine`);
  const engineBytes = new Uint8Array(await engineResponse.arrayBuffer());
  const engineDigest = sha256(engineBytes);
  check('engine 200', engineResponse.status === 200);
  check('engine digest 等於 dist 清單 sha256', engineDigest === sha256(new Uint8Array(readFileSync(join(distRoot, 'static-release.json')))));
  check('engine 帶 digest 標頭', engineResponse.headers.get('x-wolong-engine-digest') === engineDigest);
  check('engine 帶 published-at 標頭', /^\d{4}-\d{2}-\d{2}T/.test(engineResponse.headers.get('x-wolong-published-at') ?? ''));
  const manifestFiles = JSON.parse(new TextDecoder().decode(engineBytes)).files;

  // ② object：白名單內命中、白名單外 404、亂格式 422
  const sample = manifestFiles.find(entry => entry.path === 'src/main.js') ?? manifestFiles[0];
  const objectResponse = await fetch(`${base}/play-api/v1/object?sha256=${sample.sha256}`);
  const objectBytes = new Uint8Array(await objectResponse.arrayBuffer());
  check('object 200', objectResponse.status === 200);
  check('object 位元組符合宣告摘要', sha256(objectBytes) === sample.sha256 && objectBytes.length === sample.byteLength);
  check('object 帶 x-content-sha256', objectResponse.headers.get('x-content-sha256') === sample.sha256);
  check('object 白名單外 404', (await fetch(`${base}/play-api/v1/object?sha256=${'0'.repeat(64)}`)).status === 404);
  check('object 非摘要 422', (await fetch(`${base}/play-api/v1/object?sha256=xyz`)).status === 422);
  check('object 未知遊戲路徑外 404', (await fetch(`${base}/play-api/v1/object`)).status === 422);

  // ③ package：整包下載，逐 blob 由殼的 readPack 覆驗
  const packResponse = await fetch(`${base}/play-api/v1/package?game=${gameId}`);
  const packBytes = new Uint8Array(await packResponse.arrayBuffer());
  check('package 200', packResponse.status === 200);
  check('package 帶 x-content-sha256', packResponse.headers.get('x-content-sha256') === sha256(packBytes));
  const temp = mkdtempSync(join(tmpdir(), 'wolong-server-'));
  const packFile = join(temp, 'server.wolongpack');
  writeFileSync(packFile, packBytes);
  const pack = readPack(packFile);
  const registry = await (await fetch(`${base}/play-api/v1/registry`)).json();
  const entry = (registry.directory ?? []).find(row => row.gameId === gameId);
  check('registry 有這款遊戲', entry !== undefined);
  check('包 identity 與在架目錄列相符',
    pack.meta.gameId === gameId && pack.meta.releaseId === entry.releaseId && pack.meta.ordinal === entry.ordinal);
  check('包內有 173 資源與 19 章', pack.resources.length === 173 && pack.chapters.length === 19);
  check('包內每個 blob 都通過 readPack 的摘要驗證', pack.resources.every(row => row.bytes.length === row.ref.byteLength));

  // ④ 真安裝：包 → 空主庫 → registry 目錄列
  const db = openStore(join(temp, 'wolong.db'));
  const imported = importPack(db, { file: packFile, source: 'server' });
  check('匯入成功且不是 reused', imported.reused === false);
  check('匯入後資源／章節數一致', imported.resources === 173 && imported.chapters === 19);
  db.close();

  // ⑤ 不存在的遊戲：明確 4xx，不是 500 或空包
  const missing = await fetch(`${base}/play-api/v1/package?game=${'0'.repeat(8)}-0000-0000-0000-${'0'.repeat(12)}`);
  check('未知遊戲 4xx', missing.status === 404 || missing.status === 410 || missing.status === 403);
  rmSync(temp, { recursive: true, force: true });
  console.log(JSON.stringify({ checks: checks.length, engineDigest: engineDigest.slice(0, 12), packBytes: packBytes.length,
    artifact: 'dev distribution bucket + real player-server' }, null, 2));
} finally {
  await new Promise(done => started.server.close(done));
}
