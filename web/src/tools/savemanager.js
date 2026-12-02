import { mountFormalBackup } from './formalbackup.js';
import { createPlayerReader } from '../player/playerclient.js';
import { createPlayerStaticReader } from '../player/playerstatic.js';
import { createGameSaveStore } from '../core/gamesavestore.js';
import { TRIAL_COMPILER_REVISION } from '../content/authoring/trialcompile.js';

const root = document.querySelector('#formal-backups');
try {
  const view = mountFormalBackup({ root, reader: createPlayerReader({ origin: location.origin }),
    createStore: gameId => createGameSaveStore({ gameId, databaseName: 'wolong-web', getIndexedDB: () => indexedDB }),
    compilerRevision: TRIAL_COMPILER_REVISION, maxTotalBytes: 256 * 1024 * 1024,
    readStatic: createPlayerStaticReader({ origin: location.origin, basePath: new URL('../../', import.meta.url).pathname }),
  });
  window.addEventListener('pagehide', () => view.close(), { once: true });
} catch {
  root.textContent = '上架遊戲備份需要同源 HTTPS 服務。';
}
