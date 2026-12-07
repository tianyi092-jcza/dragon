// 存檔後端選擇點：網頁版用 IndexedDB，桌面單機殼用 preload 注入的同步 SQLite 交易。
// 兩邊共用同一個 gamesavestore 語意（format 3、catalog+record 同交易、摘要比對），
// 這裡只挑後端，不含任何存檔規則，也不做降級或回退。
import { readGameSaveCatalogs } from '../core/gamesavecatalogs.js';
import { createGameSaveStore } from '../core/gamesavestore.js';

const shellSaves = () => globalThis.wolongShell?.saves ?? null;

export function openPlayerSaveStore(gameId) {
  const shell = shellSaves();
  return shell !== null
    ? createGameSaveStore({ gameId, createTransaction: shell.createTransaction })
    : createGameSaveStore({ gameId, databaseName: 'wolong-web', getIndexedDB: () => indexedDB });
}

// 標題讀檔列表只讀目錄摘要；殼端同樣只回摘要，不讀正文。
export function inspectLocalSaveCatalogs() {
  const shell = shellSaves();
  return shell !== null ? shell.readCatalogs() : readGameSaveCatalogs({ databaseName: 'wolong-web', getIndexedDB: () => indexedDB });
}
