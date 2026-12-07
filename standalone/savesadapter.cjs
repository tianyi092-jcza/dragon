// 存檔交易的渲染進程側轉接器（CJS：沙箱 preload 只能 require 單檔）。
// 只做「把 gamesavestore 的 transaction(mode, action) 契約轉成同步 IPC 呼叫」，
// 不含任何存檔規則；call 由 preload 提供（ipcRenderer.sendSync），測試時換成記憶體內路由。
function createSaveTransactionAdapter(call) {
  if (typeof call !== 'function') throw new TypeError('synchronous save transport required');
  return function createTransaction(mode, action) {
    call({ op: 'begin', mode });
    try {
      let result;
      const store = {
        get: key => call({ op: 'get', key }),
        put: (value, key) => call({ op: 'put', key, value }),
        delete: key => call({ op: 'delete', key }),
      };
      // IDB 的 request 是同步登記回調；這裡值已經拿到了，直接呼叫回調。
      const request = (value, success) => { if (typeof success === 'function') success(value); };
      action(store, request, value => { result = value; });
      call({ op: 'commit' });
      return Promise.resolve(result);
    } catch (error) {
      try { call({ op: 'abort' }); } catch { /* 主進程已回滾或交易不存在 */ }
      return Promise.reject(error);
    }
  };
}

module.exports = { createSaveTransactionAdapter };
