// 綠色包約定（已拍板）：資料目錄固定跟隨程式，不寫註冊表、不寫 AppData。
// 不可寫就拒絕啟動：靜默退化到 AppData 會讓「綠色」變成假話，也會讓玩家搬移目錄後丟檔。
import { mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

export function resolveDataDir({ isPackaged, execPath, appPath, env = process.env }) {
  if (env.WOLONG_DATA_DIR) return resolve(env.WOLONG_DATA_DIR);
  return isPackaged ? join(dirname(execPath), 'data') : join(appPath, 'data');
}

/** 建立並實測可寫；失敗直接拋出，由 main 顯示錯誤並結束，不做任何降級。 */
export function ensureWritableDataDir(dir) {
  mkdirSync(dir, { recursive: true });
  const probe = join(dir, `.write-probe-${process.pid}`);
  writeFileSync(probe, 'ok');
  unlinkSync(probe);
  return dir;
}
