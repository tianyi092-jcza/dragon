// 設定頁：殼自己的頁面（不屬於程式樹、不影響 programDigest）。
// 三個 TAB：伺服器（位址 + 保存／連接）、遊戲列表（下載／升級版本／匯入包）、
// 武將編輯（選遊戲 → 載入 → 逐列 編輯／保存／取消）。首頁是玩家端 index.html。
const api = window.wolongShell;

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  for (const child of children) node.append(child);
  return node;
};
const state = {
  library: null, tab: 'server',
  generals: [], overrides: new Map(), gameId: null, gameName: '',
  editing: new Set(), drafts: new Map(),
};

function status(message, kind = 'info') {
  const node = document.getElementById('status');
  node.textContent = message;
  node.dataset.kind = kind;
}

function showTab(tab) {
  state.tab = tab;
  for (const name of ['server', 'games', 'generals']) {
    document.getElementById(`panel-${name}`).hidden = name !== tab;
    const button = document.getElementById(`tab-${name}`);
    button.setAttribute('aria-selected', String(name === tab));
  }
  if (tab === 'generals') fillGeneralGames();
}

function renderVersions(info) {
  document.getElementById('app-version').textContent = info.appVersion ?? '—';
  const engine = info.engine ?? {};
  document.getElementById('engine-version').textContent = engine.short
    ? `${engine.short}${engine.publishedAt ? `（${String(engine.publishedAt).slice(0, 10)}）` : ''}`
    : '隨程式附帶';
  document.getElementById('program-source').textContent = info.programSource === 'downloaded' ? '已下載的引擎' : '隨程式附帶';
}

function renderServer(server) {
  const input = document.getElementById('server-url');
  if (document.activeElement !== input) input.value = server.base;
  document.getElementById('server-warning').hidden = !server.insecure;
  document.getElementById('server-error').textContent = '';
}

function versionLabel(row) {
  if (!row) return '—';
  // 版本號已含修訂時不再重複括號（1.4（1.4）這種）；修訂不同才標出來。
  if (!row.revision || row.revision === row.ordinal) return row.ordinal;
  return `${row.ordinal}（${row.revision}）`;
}

// 三種狀態：未安裝（伺服器有）／可升級（本機與伺服器版本不同）／已安裝（同版或不需比對）。
function gameStatus(local, remote) {
  if (local === null) return { text: '未安裝', action: 'download' };
  if (remote !== undefined && remote.releaseId !== local.releaseId) return { text: '可升級', action: 'upgrade' };
  return { text: '已安裝', action: 'none' };
}

function renderGames() {
  const body = document.getElementById('games');
  body.textContent = '';
  const { installed = [], server = {} } = state.library ?? {};
  const byId = new Map(installed.map(row => [row.gameId, row]));
  const rows = installed.map(local => ({ local, remote: (server.list ?? []).find(row => row.gameId === local.gameId) }));
  for (const remote of server.list ?? []) if (!byId.has(remote.gameId)) rows.push({ local: null, remote });

  for (const row of rows) {
    const gameId = row.local?.gameId ?? row.remote.gameId;
    const name = row.local?.name ?? row.remote.name;
    const status = gameStatus(row.local, row.remote);
    const actions = el('div', { className: 'row-actions' });
    if (status.action === 'download') {
      actions.append(el('button', { type: 'button', textContent: '下載',
        onclick: () => downloadGame(gameId, true) }));
    } else if (status.action === 'upgrade') {
      actions.append(el('button', { type: 'button', textContent: '升級版本',
        onclick: () => downloadGame(gameId, false) }));
    }
    if (row.local !== null) {
      actions.append(el('button', { type: 'button', textContent: '開始遊戲',
        onclick: () => { location.assign(`/index.html?formalGame=${encodeURIComponent(gameId)}&mode=new`); } }));
      actions.append(el('button', { type: 'button', textContent: '武將編輯',
        onclick: () => { showTab('generals'); void loadGenerals(gameId, name); } }));
    }
    body.append(el('tr', {},
      el('td', { textContent: name }), el('td', { textContent: versionLabel(row.remote) }),
      el('td', { textContent: versionLabel(row.local) }), el('td', { textContent: status.text }), el('td', {}, actions)));
  }
  if (rows.length === 0) body.append(el('tr', {}, el('td', { colSpan: 5, textContent: '尚無遊戲：按「匯入遊戲包…」，或先填伺服器位址再按「連接」。' })));
  document.getElementById('server-error').textContent = state.library?.server?.error ?? '';
}

async function refreshLibrary() {
  status('讀取中…');
  const result = await api.library.list();
  if (result?.__error) { status(`讀取失敗：${result.__error}`, 'error'); return; }
  state.library = result;
  renderServer(result.server);
  renderGames();
  fillGeneralGames();
  status(`本機 ${result.installed.length} 款遊戲${result.server?.error ? `；伺服器：${result.server.error}` : ''}`);
}

async function downloadGame(gameId, fresh) {
  const confirmLine = fresh
    ? '將從伺服器下載並安裝這款遊戲。'
    : '升級會清除這款遊戲的全部存檔（不保留備份），本機武將修改會保留。';
  if (!window.confirm(confirmLine)) return;
  status(fresh ? '下載中…' : '升級中…');
  const result = await api.packs.download(gameId);
  if (result?.__error) { status(`下載失敗：${result.__error}`, 'error'); return; }
  status(result.cleared ? `已更新並清除 ${result.cleared.records} 份存檔` : '安裝完成');
  await refreshLibrary();
}

function fillGeneralGames() {
  const select = document.getElementById('general-game');
  const installed = state.library?.installed ?? [];
  const current = select.value || state.gameId || '';
  select.replaceChildren();
  for (const row of installed) select.append(el('option', { value: row.gameId, textContent: row.name }));
  if (installed.length === 0) select.append(el('option', { value: '', textContent: '尚無已安裝遊戲', disabled: true }));
  select.value = installed.some(row => row.gameId === current) ? current : installed[0]?.gameId ?? '';
}

const FIELDS = [['force', 255], ['lead', 255], ['politics', 255], ['siege', 15], ['field', 15], ['naval', 15]];

function abilityInputs(ability, editing, general) {
  const cells = [];
  for (const [field, max] of FIELDS) {
    const input = el('input', { type: 'number', min: '0', max: String(max), value: String(ability?.[field] ?? 0), className: 'ability' });
    input.disabled = !editing;
    if (editing) input.addEventListener('input', () => {
      const draft = state.drafts.get(general.generalId) ?? { ...ability };
      draft[field] = Number(input.value);
      input.classList.toggle('invalid', !Number.isInteger(draft[field]) || draft[field] < 0 || draft[field] > max);
      state.drafts.set(general.generalId, draft);
    });
    cells.push(el('td', {}, input));
  }
  return cells;
}

function renderGenerals() {
  const body = document.getElementById('generals');
  body.textContent = '';
  const filter = document.getElementById('general-filter').value.trim();
  let shown = 0;
  for (const general of state.generals) {
    if (filter && !general.name.includes(filter) && !general.generalId.includes(filter)) continue;
    shown++;
    const override = state.overrides.get(general.generalId);
    const editing = state.editing.has(general.generalId);
    const ability = editing ? state.drafts.get(general.generalId) ?? override ?? general.ability : override ?? general.ability;
    const actions = el('td', { className: 'row-actions' });
    if (!editing) {
      actions.append(el('button', { type: 'button', textContent: '編輯', onclick: () => {
        state.editing.add(general.generalId);
        state.drafts.set(general.generalId, { ...(override ?? general.ability) });
        renderGenerals();
      } }));
    } else {
      actions.append(el('button', { type: 'button', textContent: '保存', onclick: () => void saveGeneral(general) }));
      actions.append(el('button', { type: 'button', textContent: '取消', onclick: () => {
        state.editing.delete(general.generalId);
        state.drafts.delete(general.generalId);
        renderGenerals();
      } }));
      if (override !== undefined) actions.append(el('button', { type: 'button', textContent: '恢復原始',
        onclick: () => void resetGeneral(general) }));
    }
    body.append(el('tr', { className: editing ? 'editing' : '' },
      el('td', { textContent: general.name }),
      el('td', { className: 'id', textContent: general.generalId.split('#').at(-1).slice(0, 18) }),
      ...abilityInputs(ability, editing, general),
      el('td', { className: override ? 'tag' : 'tag muted', textContent: override ? '已修改' : '原始' }),
      actions));
  }
  const total = state.generals.length;
  document.getElementById('generals-count').textContent = total === 0
    ? '先選遊戲再按「載入」；修改只影響之後的新開局，既有存檔不受影響。'
    : `共 ${total} 名武將${filter ? `（顯示 ${shown} 名）` : ''}；修改只影響之後的新開局，既有存檔不受影響。`;
}

async function loadGenerals(gameId, name) {
  status(`讀取武將檔案：${name}`);
  const result = await api.generals.list(gameId);
  if (result?.__error) { status(`讀取失敗：${result.__error}`, 'error'); return; }
  state.gameId = gameId;
  state.gameName = name;
  state.generals = result.generals;
  state.overrides = new Map(result.overrides.map(row => [row.generalId, row.ability]));
  state.editing.clear();
  state.drafts.clear();
  renderGenerals();
  status(`已載入 ${result.generals.length} 名武將`);
}

async function saveGeneral(general) {
  const ability = state.drafts.get(general.generalId);
  if (ability === undefined) { status('沒有變更'); return; }
  const result = await api.generals.save({ gameId: state.gameId, generalId: general.generalId, ability });
  if (result?.__error) { status(`保存失敗：${result.__error}`, 'error'); return; }
  state.overrides.set(general.generalId, result.ability);
  state.editing.delete(general.generalId);
  state.drafts.delete(general.generalId);
  status(`已保存 ${general.name}`);
  renderGenerals();
}

async function resetGeneral(general) {
  const result = await api.generals.reset({ gameId: state.gameId, generalId: general.generalId });
  if (result?.__error) { status(`恢復失敗：${result.__error}`, 'error'); return; }
  state.overrides.delete(general.generalId);
  state.editing.delete(general.generalId);
  state.drafts.delete(general.generalId);
  status(`已恢復 ${general.name} 的原始檔案`);
  renderGenerals();
}

function wire() {
  for (const name of ['server', 'games', 'generals']) {
    document.getElementById(`tab-${name}`).addEventListener('click', () => showTab(name));
  }
  document.getElementById('back-home').addEventListener('click', () => { location.assign('/index.html'); });
  document.getElementById('save-server').addEventListener('click', async () => {
    const value = document.getElementById('server-url').value.trim();
    const result = await api.library.setServer(value);
    if (result?.__error) { status(`伺服器位址無效：${result.__error}`, 'error'); return; }
    status(result.insecure ? '已保存（http 明文連線，請只用於自架測試）' : '已保存');
  });
  // 「連接」＝用輸入框裡的位址試連，回報連線結果（不要求先保存）；成功才順手刷新列表。
  document.getElementById('connect-server').addEventListener('click', async () => {
    const typed = document.getElementById('server-url').value.trim();
    const result = await api.library.list({ baseUrl: typed });
    const connected = !result?.__error && !result.server?.error;
    document.getElementById('connect-result').hidden = false;
    document.getElementById('connect-result').textContent = connected
      ? '伺服器連接成功'
      : '伺服器連接失敗，請輸入正確的地址';
    if (!connected) return;
    state.library = result;
    renderServer(result.server);
    renderGames();
    fillGeneralGames();
  });
  document.getElementById('import-pack').addEventListener('click', async () => {
    const result = await api.packs.importFromFile();
    if (result?.canceled) { status('已取消匯入'); return; }
    if (result?.__error) { status(`匯入失敗：${result.__error}`, 'error'); return; }
    status(result.cleared ? `已更新並清除 ${result.cleared.records} 份存檔` : `已安裝：${result.gameId}`);
    await refreshLibrary();
  });
  document.getElementById('check-engine').addEventListener('click', async () => {
    status('檢查引擎更新…');
    const check = await api.engine.check();
    if (check?.__error) { status(`檢查失敗：${check.__error}`, 'error'); return; }
    if (!check.pending) { status('引擎已是最新'); return; }
    if (!window.confirm(`有新引擎版本（${check.available.slice(0, 12)}）。下載並立即重啟？`)) return;
    const result = await api.engine.upgrade();
    if (result?.__error) { status(`升級失敗：${result.__error}`, 'error'); return; }
    status(`已下載 ${result.downloaded} 個檔案，準備重啟…`);
    await api.engine.relaunch();
  });
  document.getElementById('load-generals').addEventListener('click', () => {
    const select = document.getElementById('general-game');
    const gameId = select.value;
    if (!gameId) { status('尚無已安裝遊戲', 'error'); return; }
    void loadGenerals(gameId, select.selectedOptions[0]?.textContent ?? '');
  });
  document.getElementById('general-filter').addEventListener('input', renderGenerals);
}

async function main() {
  wire();
  showTab('server');
  renderVersions(await api.engine.version());
  await refreshLibrary();
}
void main();
