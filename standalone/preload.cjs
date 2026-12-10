// 沙箱 preload：只暴露存檔交易的同步橋，不暴露 ipcRenderer、檔案或資料庫。
// 渲染進程看到的是與 IndexedDB 版同一個 transaction(mode, action) 契約。
const { contextBridge, ipcRenderer } = require('electron');
const { createSaveTransactionAdapter } = require('./savesadapter.cjs');

const TX = 'wolong:save-tx';
const CATALOGS = 'wolong:save-catalogs';

function call(channel, payload) {
  const result = ipcRenderer.sendSync(channel, payload);
  if (result !== null && typeof result === 'object' && typeof result.__error === 'string') throw new Error(result.__error);
  return result;
}

// 武將覆蓋層：開機時同步取一份扁平表（generalId 自帶遊戲前綴，跨遊戲唯一）。
// 套用發生在引擎的裝配流程（web/src/main.js），preload 只供資料，不改遊戲狀態。
const overrides = (() => {
  try { return call('wolong:general-overrides', null) ?? {}; } catch { return {}; }
})();

// 遊戲包匯入：本機檔案走原生對話框（不可中斷、不套遊戲右鍵回退），服務端下載走主進程網路。
const packs = Object.freeze({
  importFromFile: () => ipcRenderer.invoke('wolong:import-pack-file'),
  download: gameId => ipcRenderer.invoke('wolong:download-pack', gameId),
  // 設定頁的下載/升級進度條：主進程逐塊回報 { gameId, phase, received, total, percent }。
  onProgress: callback => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('wolong:pack-progress', listener);
    return () => ipcRenderer.removeListener('wolong:pack-progress', listener);
  },
});

// 引擎升級與版本：檢查/升級都回主進程做，渲染端只拿結果；升級後由呼叫端決定是否 relaunch。
const engine = Object.freeze({
  check: () => ipcRenderer.invoke('wolong:engine-check'),
  onProgress: callback => {
    const listener = (_event, percent) => callback(percent);
    ipcRenderer.on('wolong:engine-progress', listener);
    return () => ipcRenderer.removeListener('wolong:engine-progress', listener);
  },
  upgrade: () => ipcRenderer.invoke('wolong:engine-upgrade'),
  rollback: () => ipcRenderer.invoke('wolong:engine-rollback'),
  relaunch: () => ipcRenderer.invoke('wolong:relaunch'),
  version: () => ipcRenderer.invoke('wolong:version'),
});

const library = Object.freeze({
  list: options => ipcRenderer.invoke('wolong:library', options),
  setServer: value => ipcRenderer.invoke('wolong:library-set-server', value),
  remove: gameId => ipcRenderer.invoke('wolong:game-delete', gameId),
});
// 開場「看過」旗標：殼內不碰瀏覽器儲存，改存 SQLite（app_state 的 intro.seen）。
// 同步取值：開場在最早期就要決定播完整動畫還是直接到片尾。forget 供「重新播放」清除。
const intro = Object.freeze({
  seen: () => call('wolong:intro-seen', null) === true,
  markSeen: () => call('wolong:intro-mark-seen', null) === true,
  forget: () => call('wolong:intro-forget', null) === true,
});
const generals = Object.freeze({
  list: gameId => ipcRenderer.invoke('wolong:generals-list', gameId),
  save: row => ipcRenderer.invoke('wolong:general-save', row),
  reset: row => ipcRenderer.invoke('wolong:general-reset', row),
  // 共用頭像庫（隨引擎樹的 kao/<id>.png，0..620）
  portraits: () => ipcRenderer.invoke('wolong:portraits'),
});

contextBridge.exposeInMainWorld('wolongShell', Object.freeze({
  assembly: Object.freeze({ overrides }),
  library,
  intro,
  generals,
  packs,
  engine,
  saves: Object.freeze({
    createTransaction: createSaveTransactionAdapter(payload => call(TX, payload)),
    readCatalogs: () => Promise.resolve(call(CATALOGS, null)), // 標題讀檔列表只取目錄摘要
  }),
}));
