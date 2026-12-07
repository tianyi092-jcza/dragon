// 從主庫導出一款遊戲的 .wolongpack（給 mock 服務端與手動測試用）。
// 正式發佈時，包由發布流程導出並記錄在 releases/<版本>.json 的清單裡（M6）。
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { openStore } from '../store/db.mjs';
import { writePack } from '../store/pack.mjs';
import { directoryRows } from '../store/content.mjs';

const args = new Map(process.argv.slice(2).map(value => {
  const [key, ...rest] = value.split('=');
  return [key.replace(/^--/, ''), rest.join('=')];
}));
const dbPath = resolve(args.get('db') ?? resolve(import.meta.dirname, '..', 'data', 'wolong.db'));
const outDir = resolve(args.get('out') ?? resolve(import.meta.dirname, '..', 'data', 'packages'));
const only = args.get('game') ?? null;

const db = openStore(dbPath);
try {
  const games = directoryRows(db).map(row => row.gameId).filter(gameId => only === null || gameId === only);
  if (games.length === 0) throw new Error(only === null ? '資料庫沒有可導出的遊戲' : `資料庫沒有這款遊戲：${only}`);
  mkdirSync(outDir, { recursive: true });
  const written = games.map(gameId => {
    const outFile = resolve(outDir, `${gameId}.wolongpack`);
    mkdirSync(dirname(outFile), { recursive: true });
    const pack = writePack({ db, gameId, outFile, appVersion: args.get('app-version') ?? 'dev' });
    process.stdout.write(`${outFile}\n  sha256=${pack.sha256} bytes=${pack.byteLength} ordinal=${pack.ordinal} resources=${pack.resources} chapters=${pack.chapters}\n`);
    return pack;
  });
  process.stdout.write(JSON.stringify(written, null, 2) + '\n');
} finally {
  db.close();
}
