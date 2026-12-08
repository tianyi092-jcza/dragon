// 殼內 UI 驗證：遊戲列表的「升級 / 刪除」兩條流程。
//
// 為什麼要這個腳本：這兩顆按鈕的價值在「確認文案 → 進度 → 成功後自動關窗 → 列表刷新」，
// 單元測試只能驗 DB 結果，驗不到這串 UI 時序。這裡用一次真實啟動把兩條路走完。
//
// 做法：
//   1. 複製 dev 庫到臨時目錄（絕不動使用者/開發庫），把該遊戲偽造成「舊版 1.3＋不同 releaseId」，
//      好讓列表出現「升級」按鈕。
//   2. 以 /shell/library.html 啟動殼，EVAL 逐顆點按鈕、讀彈窗文字與進度，最後再刪除。
//   3. 印出每步狀態；任何一步不符就非 0 退出。
//
// 用法：node tools/verify-library-ui.mjs [--exe <path>] [--data <dir>]
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const ROOT = resolve(import.meta.dirname, '..');
const arg = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index > 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
};
const exe = resolve(ROOT, arg('exe', 'build/wolong-0.1.0/wolong.exe'));
const dataDir = resolve(ROOT, arg('data', 'data'));
if (!existsSync(exe)) throw new Error(`找不到執行檔：${exe}`);
if (!existsSync(join(dataDir, 'wolong.db'))) throw new Error(`找不到資料庫：${join(dataDir, 'wolong.db')}`);

// 1) 臨時庫：整庫複製後偽造舊版（這樣伺服器版本才會比本機新）。
const work = mkdtempSync(join(tmpdir(), 'wolong-lib-'));
cpSync(dataDir, work, { recursive: true });
for (const suffix of ['-wal', '-shm']) rmSync(join(work, `wolong.db${suffix}`), { force: true });
const forged = new DatabaseSync(join(work, 'wolong.db'));
const row = forged.prepare('SELECT game_id, release_id, ordinal FROM release ORDER BY rowid LIMIT 1').get();
if (!row) throw new Error('開發庫沒有任何已安裝遊戲，先 seed-dev / 從伺服器下載');
const fakeId = '00000000-0000-4000-8000-00000000dead';
forged.exec('PRAGMA foreign_keys = OFF');
for (const table of ['release', 'release_resource', 'release_chapter']) {
  forged.prepare(`UPDATE ${table} SET release_id = ? WHERE game_id = ? AND release_id = ?`).run(fakeId, row.game_id, row.release_id);
}
forged.prepare('UPDATE release SET ordinal = ? WHERE game_id = ?').run('1.3', row.game_id);
forged.close();

// 2) 殼內腳本：升級 → 關窗 → 列表刷新 → 刪除。
const evalScript = `(async () => {
  const sleep = ms => new Promise(done => setTimeout(done, ms));
  const text = node => (node?.innerText ?? '').replace(/\\s+/g, ' ').trim();
  const rows = () => [...document.querySelectorAll('#games-table tbody tr, table tbody tr')];
  const rowText = () => rows().map(text);
  const buttons = () => [...document.querySelectorAll('table button')].map(b => b.textContent.trim());
  const clickButton = label => {
    const node = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === label);
    if (!node) return false;
    node.click();
    return true;
  };
  const statusOf = () => text(document.querySelector('#status'));
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline && rows().length === 0) await sleep(100);
  const out = { before: { rows: rowText(), buttons: buttons() } };
  if (!clickButton('升級')) return { ...out, error: '升級按鈕不存在' };
  await sleep(300);
  const openModal = () => { const node = document.getElementById('modal'); return node && !node.hidden ? node : null; };
  out.upgradeModal = text(document.getElementById('modal-title')) + ' / ' + text(document.getElementById('modal-text'));
  const ok = document.getElementById('modal-ok');
  if (!ok || ok.hidden || ok.textContent.trim() !== '升級') return { ...out, error: '彈窗沒有升級確認按鈕' };
  ok.click();
  // settleModal 會先隱藏彈窗、startProgress 再顯示，輪詢可能剛好抓在中間那一幀；
  // 所以先等進度區塊出現，再等它消失。
  const progressDeadline = Date.now() + 20000;
  while (Date.now() < progressDeadline && document.getElementById('modal-progress').hidden) await sleep(50);
  const seen = [];
  while (Date.now() < progressDeadline + 180000) {
    const bar = document.getElementById('modal-bar');
    seen.push(Math.round(parseFloat(String(bar?.style?.width ?? '0').replace('%', '')) || 0));
    if (document.getElementById('modal').hidden) break;
    await sleep(100);
  }
  out.progressSamples = seen.filter((value, index) => index === 0 || value !== seen[index - 1]).slice(0, 14);
  out.successText = text(document.getElementById('modal-text'));
  out.afterUpgrade = { status: statusOf() };
  for (let i = 0; i < 150; i++) {
    if (rowText().some(line => line.includes('已安裝'))) break;
    await sleep(100);
  }
  out.afterUpgrade.rows = rowText();
  out.afterUpgrade.buttons = buttons();
  if (!clickButton('刪除')) return { ...out, error: '刪除按鈕不存在' };
  await sleep(300);
  out.deleteModal = text(document.getElementById('modal-title')) + ' / ' + text(document.getElementById('modal-text'));
  const okDelete = document.getElementById('modal-ok');
  if (!okDelete || okDelete.hidden || okDelete.textContent.trim() !== '刪除') return { ...out, error: '彈窗沒有刪除確認按鈕' };
  okDelete.click();
  await sleep(1500);
  out.afterDelete = { status: statusOf(), rows: rowText(), buttons: buttons() };
  return out;
})()`;

const run = spawnSync(exe, [], {
  env: { ...process.env, WOLONG_DATA_DIR: work, WOLONG_SMOKE: '1', WOLONG_SMOKE_URL: '/shell/library.html',
    WOLONG_SMOKE_WAIT: '3000', WOLONG_SMOKE_EVAL: evalScript },
  stdio: 'ignore',
  timeout: 240000,
});
const smokeFile = join(work, 'smoke.json');
if (!existsSync(smokeFile)) throw new Error(`殼沒有寫出 smoke.json（exit=${run.status}）`);
const smoke = JSON.parse(readFileSync(smokeFile, 'utf8').trim().split('\n').at(-1));
const result = smoke.renderer?.evalResult;
const dbLeft = (() => {
  const db = new DatabaseSync(join(work, 'wolong.db'), { readOnly: true });
  const counts = {
    game: db.prepare('SELECT COUNT(*) AS n FROM game').get().n,
    release: db.prepare('SELECT COUNT(*) AS n FROM release').get().n,
    saves: db.prepare('SELECT COUNT(*) AS n FROM save_record').get().n,
  };
  db.close();
  return counts;
})();
rmSync(work, { recursive: true, force: true });

console.log(JSON.stringify({ exit: run.status, result, dbLeft, consoleErrors: smoke.renderer?.consoleErrors }, null, 2));

const failures = [];
if (result?.error) failures.push(`eval 失敗：${result.error}`);
if (!result?.before?.buttons?.includes('升級')) failures.push('本機偽造舊版時列表沒有「升級」按鈕');
if (!String(result?.upgradeModal ?? '').includes('丟失目前的遊戲進度與武將屬性')) failures.push('升級確認文案未提示進度/屬性會丟失');
if (!(result?.progressSamples?.length > 1)) failures.push('升級過程沒有可見的進度變化');
if (!String(result?.afterUpgrade?.rows?.[0] ?? '').includes('1.4')) failures.push('升級後列表未顯示新版本 1.4');
if (!(result?.afterUpgrade?.rows?.[0] ?? '').includes('已安裝')) failures.push('升級後列表狀態不是已安裝');
if (!String(result?.deleteModal ?? '').includes('刪除')) failures.push('刪除確認彈窗缺失');
// 刪掉本機包之後，伺服器那一列應該還在，但變回「未安裝／下載」。
if (!String(result?.afterDelete?.rows?.[0] ?? '').includes('未安裝')) failures.push('刪除後列表沒有回到未安裝狀態');
if (String(result?.afterDelete?.rows?.join(' ') ?? '').includes('已安裝')) failures.push('刪除後列表仍顯示已安裝');
if (!(result?.afterDelete?.buttons ?? []).includes('下載')) failures.push('刪除後沒有回到「下載」按鈕');
if (!String(result?.afterDelete?.status ?? '').includes('0 款遊戲')) failures.push('刪除後頁腳仍非 0 款遊戲');
if (dbLeft.game !== 0) failures.push(`刪除後資料庫仍有 game=${dbLeft.game}`);
if (smoke.renderer?.consoleErrors?.length) failures.push(`renderer 有錯誤：${JSON.stringify(smoke.renderer.consoleErrors)}`);
if (failures.length) { console.error(`\n驗證失敗：\n- ${failures.join('\n- ')}`); process.exit(1); }
console.log('\n通過：升級（確認文案→進度→1.4 已安裝）與刪除（確認→列表清空→DB game=0）兩條流程');
