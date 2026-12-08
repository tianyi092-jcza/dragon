import { mountFormalBackup } from './formalbackup.js';
import { createPlayerReader } from '../player/playerclient.js';
import { createPlayerStaticReader } from '../player/playerstatic.js';
import { openPlayerSaveStore } from '../player/saveadapter.js';
import { TRIAL_COMPILER_REVISION } from '../content/authoring/trialcompile.js';

const root = document.querySelector('#formal-backups');
try {
  const view = mountFormalBackup({ root, reader: createPlayerReader({ origin: location.origin }),
    // 後端二選一交給共用選擇點：網頁 IndexedDB、桌面單機殼 preload 注入的 SQLite 交易。
    // 直接 new createGameSaveStore 會讓殼內的 `.sav` 備份頁繞過 SQLite 寫進 Chromium IndexedDB。
    createStore: gameId => openPlayerSaveStore(gameId),
    // mapExtent: 與正式入口（playerpublic 的 policy）一致；不傳就載不進單格擴展（grid）發佈。
    compilerRevision: TRIAL_COMPILER_REVISION, maxTotalBytes: 256 * 1024 * 1024, mapExtent: true,
    readStatic: createPlayerStaticReader({ origin: location.origin, basePath: new URL('../../', import.meta.url).pathname }),
  });
  window.addEventListener('pagehide', () => view.close(), { once: true });
} catch {
  root.textContent = '上架遊戲備份需要同源 HTTPS 服務。';
}
