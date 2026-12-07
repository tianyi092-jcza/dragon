// 我的遊戲庫：殼自己的頁面（不屬於程式樹、不影響 programDigest）。
// 只做三件事：列出本機／伺服器遊戲並匯入、設定伺服器位址、編輯武將覆蓋層。
// 遊戲本身仍由 index.html 的玩家端啟動；這裡的「開始遊戲」只是帶 formalGame 參數導航。
const api = window.wolongShell;

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  for (const child of children) node.append(child);
  return node;
};
const text = value => document.createTextNode(String(value ?? ''));
const state = { library: null, generals: [], overrides: new Map(), gameId: null, dirty: false };

function status(message, kind = 'info') {
  const node = document.getElementById('status');
  node.textContent = message;
  node.dataset.kind = kind;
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
  const warning = document.getElementById('server-warning');
  warning.hidden = !server.insecure;
}

function versionLabel(row) {
  if (!row) return '—';
  return row.revision ? `${row.ordinal}（${row.revision}）` : row.ordinal;
}

function renderGames() {
  const body = document.getElementById('games');
  body.textContent = '';
  const { installed = [], server = {} } = state.library ?? {};
  const byId = new Map(installed.map(row => [row.gameId, row]));
  const rows = [];
  for (const local of installed) {
    rows.push({ local, remote: (server.list ?? []).find(row => row.gameId === local.gameId) });
  }
  for (const remote of server.list ?? []) if (!byId.has(remote.gameId)) rows.push({ local: null, remote });

  for (const row of rows) {
    const gameId = row.local?.gameId ?? row.remote.gameId;
    const name = row.local?.name ?? row.remote.name;
    const localVersion = versionLabel(row.local);
    const remoteVersion = versionLabel(row.remote);
    const statusText = row.local === null ? '未安裝' : row.remote === undefined ? '已安裝'
      : row.local.releaseId === row.remote.releaseId ? '已是最新' : '可更新';
    const actions = el('div', { className: 'row-actions' });
    if (row.local !== null) {
      actions.append(el('button', { type: 'button', textContent: '開始遊戲',
        onclick: () => { location.assign(`/index.html?formalGame=${encodeURIComponent(gameId)}&mode=new`); } }));
      actions.append(el('button', { type: 'button', textContent: '武將編輯',
        onclick: () => openGenerals(gameId, name) }));
    }
    if (row.remote !== undefined && (row.local === null || row.local.releaseId !== row.remote.releaseId)) {
      actions.append(el('button', { type: 'button', textContent: row.local === null ? '從伺服器安裝' : '更新',
        onclick: () => downloadGame(gameId, row.local === null) }));
    }
    body.append(el('tr', {},
      el('td', { textContent: name }), el('td', { textContent: remoteVersion }),
      el('td', { textContent: localVersion }), el('td', { textContent: statusText }), el('td', {}, actions)));
  }
  if (rows.length === 0) body.append(el('tr', {}, el('td', { colSpan: 5, textContent: '尚無遊戲：可用「匯入遊戲包」或先在設定填入伺服器位址後重新整理。' })));
  document.getElementById('server-error').textContent = state.library?.server?.error ?? '';
}

async function refreshLibrary() {
  status('讀取中…');
  const result = await api.library.list();
  if (result?.__error) { status(`讀取失敗：${result.__error}`, 'error'); return; }
  state.library = result;
  renderServer(result.server);
  renderGames();
  status(`本機 ${result.installed.length} 款遊戲`);
}

async function downloadGame(gameId, fresh) {
  const confirmLine = fresh
    ? '將從伺服器下載並安裝這款遊戲。'
    : '更新會清除這款遊戲的全部存檔（不保留備份），本機武將修改會保留。';
  if (!window.confirm(confirmLine)) return;
  status('下載中…');
  const result = await api.packs.download(gameId);
  if (result?.__error) { status(`下載失敗：${result.__error}`, 'error'); return; }
  if (result.cleared) status(`已更新並清除 ${result.cleared.records} 份存檔`);
  else status('安裝完成');
  await refreshLibrary();
}

function abilityInputs(ability, onChange) {
  const fields = [['force', 255], ['lead', 255], ['politics', 255], ['siege', 15], ['field', 15], ['naval', 15]];
  const cells = [];
  for (const [field, max] of fields) {
    const input = el('input', { type: 'number', min: '0', max: String(max), value: String(ability?.[field] ?? 0), className: 'ability' });
    input.addEventListener('input', () => onChange(field, Number(input.value), input));
    cells.push(el('td', {}, input));
  }
  return cells;
}

function renderGenerals() {
  const body = document.getElementById('generals');
  body.textContent = '';
  const filter = document.getElementById('general-filter').value.trim();
  for (const general of state.generals) {
    if (filter && !general.name.includes(filter) && !general.generalId.includes(filter)) continue;
    const override = state.overrides.get(general.generalId);
    const ability = override ?? general.ability;
    const row = el('tr', {}, el('td', { textContent: general.name }), el('td', { className: 'id', textContent: general.generalId.split('#').at(-1).slice(0, 18) }));
    row.append(...abilityInputs(ability, (field, value, input) => {
      const current = state.overrides.get(general.generalId) ?? { ...general.ability };
      current[field] = value;
      const max = field === 'force' || field === 'lead' || field === 'politics' ? 255 : 15;
      input.classList.toggle('invalid', !Number.isInteger(value) || value < 0 || value > max);
      state.overrides.set(general.generalId, current);
    }));
    const actions = el('td', { className: 'row-actions' },
      el('button', { type: 'button', textContent: '保存', onclick: () => saveGeneral(general) }),
      el('button', { type: 'button', textContent: '恢復原始', disabled: override === undefined,
        onclick: () => resetGeneral(general) }),
      el('span', { className: override ? 'tag' : 'tag muted', textContent: override ? '已修改' : '原始' }));
    row.append(actions);
    body.append(row);
  }
  document.getElementById('generals-count').textContent = `共 ${state.generals.length} 名武將（跨章節聯集；能力以首次出現的章節為顯示值）`;
}

async function openGenerals(gameId, name) {
  status(`讀取武將檔案：${name}`);
  const result = await api.generals.list(gameId);
  if (result?.__error) { status(`讀取失敗：${result.__error}`, 'error'); return; }
  state.gameId = gameId;
  state.generals = result.generals;
  state.overrides = new Map(result.overrides.map(row => [row.generalId, row.ability]));
  document.getElementById('general-title').textContent = `${name}｜武將檔案`;
  document.getElementById('general-panel').hidden = false;
  renderGenerals();
  status('修改只影響之後的新開局；既有存檔不受影響。');
}

async function saveGeneral(general) {
  const ability = state.overrides.get(general.generalId);
  if (ability === undefined) { status('沒有變更'); return; }
  const result = await api.generals.save({ gameId: state.gameId, generalId: general.generalId, ability });
  if (result?.__error) { status(`保存失敗：${result.__error}`, 'error'); return; }
  state.overrides.set(general.generalId, result.ability);
  status(`已保存 ${general.name}`);
  renderGenerals();
}

async function resetGeneral(general) {
  const result = await api.generals.reset({ gameId: state.gameId, generalId: general.generalId });
  if (result?.__error) { status(`恢復失敗：${result.__error}`, 'error'); return; }
  state.overrides.delete(general.generalId);
  status(`已恢復 ${general.name} 的原始檔案`);
  renderGenerals();
}

function wire() {
  document.getElementById('reload').addEventListener('click', () => void refreshLibrary());
  document.getElementById('save-server').addEventListener('click', async () => {
    const value = document.getElementById('server-url').value.trim();
    const result = await api.library.setServer(value);
    if (result?.__error) { status(`伺服器位址無效：${result.__error}`, 'error'); return; }
    status(result.insecure ? '已保存（http 明文連線，請只用於自架測試）' : '已保存');
    await refreshLibrary();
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
  document.getElementById('play').addEventListener('click', () => { location.assign('/index.html'); });
  document.getElementById('general-filter').addEventListener('input', renderGenerals);
}

async function main() {
  wire();
  renderVersions(await api.engine.version());
  await refreshLibrary();
}
void main();
