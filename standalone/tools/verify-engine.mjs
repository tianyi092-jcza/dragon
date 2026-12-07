// M4 驗收：引擎按檔案 sha256 增量升級（重用本機已存在的位元組）、冪等、只下載變更檔、
// 摘要不符即整批拒絕、舊版仍留在庫裡（保留上一版引擎）。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openStore } from '../store/db.mjs';
import { installEngine, engineVersionInfo } from '../store/engineupgrade.mjs';
import { programAsset } from '../store/program.mjs';
import { createPackageClient } from '../net/packageclient.mjs';
import { createMockServer } from './mock-server.mjs';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

/** 造一棵小引擎樹（含 static-release.json），避免測試搬 117MB。 */
function makeTree(dir, revision) {
  mkdirSync(join(dir, 'src'), { recursive: true });
  mkdirSync(join(dir, 'kao'), { recursive: true });
  const files = [];
  const put = (path, content) => {
    const bytes = new TextEncoder().encode(content);
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), bytes);
    files.push({ path, byteLength: bytes.length, sha256: sha256(bytes) });
  };
  // 只有 src/changing.js 隨版本變動，其餘檔案在兩個版本間完全相同（才能驗增量）
  for (let index = 0; index < 12; index += 1) put(`src/module-${index}.js`, `// engine file ${index}\nexport const v = ${index};\n`);
  put('src/changing.js', `// engine ${revision}\n`);
  put('index.html', '<canvas id="game"></canvas>');
  put('kao/0.png', 'PNG-shared');
  const sorted = files.sort((a, b) => (a.path < b.path ? -1 : 1));
  const sourceTreeDigest = sha256(new TextEncoder().encode(JSON.stringify(sorted.filter(file => file.path.startsWith('src/') && file.path.endsWith('.js')))));
  const manifest = { version: 1, sourceTreeDigest, files: sorted.map(file => ({ ...file, kind: 'asset' })) };
  const bytes = new TextEncoder().encode(JSON.stringify(manifest));
  writeFileSync(join(dir, 'static-release.json'), bytes);
  return { dir, bytes, digest: sha256(bytes), files: sorted, count: sorted.length };
}

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'wolong-engine-'));
  const handles = [];
  t.after(() => {
    for (const db of handles) { try { db.close(); } catch { /* 已關閉 */ } }
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  });
  return { dir, open: file => { const db = openStore(file); handles.push(db); return db; } };
}

test('引擎升級：首裝全下載，重裝零下載，改一檔只下載一檔，舊版保留', async t => {
  const { dir, open } = fixture(t);
  const v1 = makeTree(join(dir, 'tree-v1'), 'v1');
  const mock = createMockServer({ programDir: v1.dir, packagesDir: join(dir, 'packages'), enginePublishedAt: '2026-11-01T00:00:00.000Z' });
  const base = await mock.listen();
  t.after(() => mock.close());
  const client = createPackageClient({ baseUrl: base });
  const db = open(join(dir, 'wolong.db'));

  const first = await client.engineManifest();
  assert.equal(first.digest, v1.digest, 'digest equals sha256(static-release.json)');
  const installed = await installEngine(db, { manifestBytes: first.bytes, publishedAt: first.publishedAt, client });
  assert.equal(installed.reused, false);
  assert.equal(installed.downloaded, v1.count, 'first install downloads every file');
  assert.equal(installed.digest, v1.digest);
  assert.equal(new TextDecoder().decode(programAsset(db, 'index.html')), '<canvas id="game"></canvas>');
  const info = engineVersionInfo(db);
  assert.equal(info.short, v1.digest.slice(0, 12));
  assert.equal(info.publishedAt, '2026-11-01T00:00:00.000Z');

  const again = await installEngine(db, { manifestBytes: first.bytes, publishedAt: first.publishedAt, client });
  assert.equal(again.reused, true);
  assert.equal(again.downloaded, 0);

  // v2：只有 src/changing.js 內容改變
  const v2 = makeTree(join(dir, 'tree-v2'), 'v2');
  const mock2 = createMockServer({ programDir: v2.dir, packagesDir: join(dir, 'packages'), enginePublishedAt: '2026-12-01T00:00:00.000Z' });
  const base2 = await mock2.listen();
  t.after(() => mock2.close());
  const client2 = createPackageClient({ baseUrl: base2 });
  const second = await client2.engineManifest();
  const upgraded = await installEngine(db, { manifestBytes: second.bytes, publishedAt: second.publishedAt, client: client2 });
  assert.equal(upgraded.downloaded, 1, 'only the changed file is downloaded');
  assert.equal(new TextDecoder().decode(programAsset(db, 'src/changing.js')), '// engine v2\n');
  // 上一版仍在庫裡（可回退），但 is_current 只有一筆
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM program').get().n, 2);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM program WHERE is_current = 1').get().n, 1);
  assert.equal(engineVersionInfo(db).digest, v2.digest);
  await mock.close(); await mock2.close();
});

test('位元組與清單不符就整批拒絕，不留下半個引擎版本', async t => {
  const { dir, open } = fixture(t);
  const tree = makeTree(join(dir, 'tree'), 'v1');
  const mock = createMockServer({ programDir: tree.dir, packagesDir: join(dir, 'packages') });
  const base = await mock.listen();
  t.after(() => mock.close());
  const honest = createPackageClient({ baseUrl: base });
  const manifest = await honest.engineManifest();
  const liar = { object: async sha256 => new Uint8Array([1, 2, 3]) };
  const db = open(join(dir, 'wolong.db'));
  await assert.rejects(() => installEngine(db, { manifestBytes: manifest.bytes, client: liar }), /長度不符|摘要不符/);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM program').get().n, 0, 'no half-installed engine version');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM program_file').get().n, 0);
  await mock.close();
});
