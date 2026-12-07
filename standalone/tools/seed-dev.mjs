// 開發用種子：把 dist 引擎樹 + 一份真實線上發佈匯入 standalone/data/wolong.db。
// 正式流程走 .wolongpack 匯入（M3）；這支只服務本機驗證，不參與打包。
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { importRelease } from '../store/content.mjs';
import { openStore } from '../store/db.mjs';
import { importProgramTree, programAsset } from '../store/program.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const REPO = resolve(ROOT, '..');
const args = new Map(process.argv.slice(2).map(value => {
  const [key, ...rest] = value.split('=');
  return [key.replace(/^--/, ''), rest.join('=')];
}));
const dbPath = resolve(args.get('db') ?? join(ROOT, 'data', 'wolong.db'));
const programDir = resolve(args.get('program') ?? join(REPO, 'dist'));
const releaseDir = args.get('release') ?? join(REPO, '.dragon-analysis/basemaps-dev-store/distribution/artifacts',
  '8c05e6a0-f9ed-4be2-b25a-dd6c57ac4bce/1.7/79f5fd86-6c3f-45ba-8a64-7fec0ae3a74e');
const name = args.get('name') ?? '臥龍傳·測試劇本';

mkdirSync(resolve(dbPath, '..'), { recursive: true });
const db = openStore(dbPath);
try {
  const program = importProgramTree(db, { dir: programDir });
  const release = importRelease(db, { dir: resolve(releaseDir), name, publishedAt: '2026-11-01T00:00:00.000Z',
    readProgramAsset: path => programAsset(db, path) });
  process.stdout.write(JSON.stringify({ db: dbPath, program, release }, null, 2) + '\n');
} finally {
  db.close();
}
