// M0 首件验证：Electron 主进程内 node:sqlite 是否可用，以及窗口能力（最大化/全屏）。
// 不可用时的 fallback 见 standalone/README.md「SQLite 依赖」。全部内存库，不触碰真实数据。
import { app, BrowserWindow } from 'electron';

app.whenReady().then(async () => {
  let sqlite = null;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(':memory:');
    db.exec('create table t(a integer, b blob)');
    db.prepare('insert into t values(?, ?)').run(7, new Uint8Array([1, 2, 255]));
    const row = db.prepare('select a, b from t').get();
    const bytes = row.b instanceof Uint8Array ? [...row.b] : [...new Uint8Array(row.b)];
    sqlite = { ok: bytes.length === 3 && bytes[2] === 255 && row.a === 7, bytes };
    db.close();
  } catch (error) {
    sqlite = { ok: false, error: String(error?.message ?? error) };
  }
  const win = new BrowserWindow({ show: false, width: 800, height: 600 });
  process.stdout.write(JSON.stringify({
    electron: process.versions.electron,
    node: process.versions.node,
    chrome: process.versions.chrome,
    sqlite,
    window: { maximizable: win.isMaximizable(), fullscreenable: win.isFullScreenable(), resizeable: win.isResizable() },
  }, null, 2) + '\n');
  win.destroy();
  app.quit();
});
