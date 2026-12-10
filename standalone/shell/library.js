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
  generals: [], overrides: new Map(), portraits: [], gameId: null, gameName: '',
  editing: new Set(), drafts: new Map(),
  // 可排序表頭（勢力被滅被俘及其後續數據列）：首次點擊降序，再點切換。
  sort: null,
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
  // 只有真的下載過引擎才給回滾；隨程式附帶時這顆按鈕沒有意義。
  document.getElementById('rollback-engine').hidden = info.canRollback !== true;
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

// 版本號逐段比較（1.10 > 1.9），不用字串比大小。
function compareOrdinal(left, right) {
  const a = String(left).split('.').map(Number), b = String(right).split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const diff = (Number.isFinite(a[i]) ? a[i] : 0) - (Number.isFinite(b[i]) ? b[i] : 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

// 三種狀態：未安裝（伺服器有）／可升級（伺服器版本比本機新）／已安裝（同版或本機更新）。
function gameStatus(local, remote) {
  if (local === null) return { text: '未安裝', action: 'download' };
  if (remote === undefined) return { text: '已安裝', action: 'none' };
  // 版本號決定方向；同版號但發布身分不同（重新發布）也算可升級。
  const order = compareOrdinal(remote.ordinal ?? '0', local.ordinal ?? '0');
  if (order > 0) return { text: '可升級', action: 'upgrade' };
  if (order < 0) return { text: '已安裝（版本較新）', action: 'none' };
  return remote.releaseId === local.releaseId
    ? { text: '已安裝', action: 'none' }
    : { text: '可升級', action: 'upgrade' };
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
        onclick: () => downloadGame(gameId, name, true) }));
    }
    if (row.local !== null) {
      // 列上只留「刪除」；伺服器有更新版時再追加「升級」。
      actions.append(el('button', { type: 'button', textContent: '刪除',
        onclick: () => deleteGame(row.local, name) }));
      if (status.action === 'upgrade') {
        actions.append(el('button', { type: 'button', textContent: '升級',
          onclick: () => downloadGame(gameId, name, false) }));
      }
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

// 下載／升級共用一條流程：確認（寫清楚代價）→ 進度條（主進程回報真實位元組）→ 成功後自動關場並刷新列表。
async function downloadGame(gameId, name, fresh) {
  const upgrade = !fresh;
  const confirmed = await confirmModal({
    title: upgrade ? `升級《${name}》` : `下載《${name}》`,
    text: upgrade
      ? '升級會丟失目前的遊戲進度與武將屬性，且不保留備份。確定要升級到伺服器上的最新版本嗎？'
      : '將從伺服器下載並安裝這款遊戲。',
    confirmText: upgrade ? '升級' : '下載',
  });
  if (!confirmed) return;
  const stopped = startProgress(upgrade ? '正在下載新版本…' : '正在下載…');
  let result;
  try {
    result = await api.packs.download(gameId);
  } finally {
    stopped();
  }
  if (result?.__error) {
    progressFailed(`下載失敗：${result.__error}`);
    return;
  }
  const cleared = result.cleared;
  progressSucceeded(upgrade
    ? `升級成功，本機版本已更新${cleared ? `（已清除 ${cleared.records} 份存檔、${cleared.overrides} 項武將修改）` : ''}`
    : '安裝完成');
  await refreshLibrary();
}

async function deleteGame(local, name) {
  const confirmed = await confirmModal({
    title: `刪除《${name}》`,
    text: '將刪除本機的這款遊戲包，連同它的全部存檔與武將修改，不保留備份。之後要玩需要重新下載或匯入。',
    confirmText: '刪除',
  });
  if (!confirmed) return;
  status('刪除中…');
  const result = await api.library.remove(local.gameId);
  if (result?.__error) { status(`刪除失敗：${result.__error}`, 'error'); return; }
  status(`已刪除《${result.name}》（存檔 ${result.saves} 份、武將修改 ${result.overrides} 項）`);
  await refreshLibrary();
}

let modalResolve = null;
let modalProgressTimer = null;

function closeModal() {
  const modal = document.getElementById('modal');
  modal.hidden = true;
  document.getElementById('modal-progress').hidden = true;
  document.getElementById('modal-bar').style.width = '0%';
  const cancel = document.getElementById('modal-cancel');
  const ok = document.getElementById('modal-ok');
  cancel.hidden = false;
  ok.hidden = false;
  ok.disabled = false;
}

/** 確認框：回傳 true/false。進度模式時按鈕會隱藏，由 startProgress/progressSucceeded 接管。 */
function confirmModal({ title, text, confirmText }) {
  return new Promise(resolve => {
    modalResolve = resolve;
    document.getElementById('modal-title').textContent = title;
    document.getElementById('modal-text').textContent = text;
    document.getElementById('modal-note').hidden = true;
    document.getElementById('modal-progress').hidden = true;
    const ok = document.getElementById('modal-ok');
    ok.textContent = confirmText;
    document.getElementById('modal').hidden = false;
    ok.focus();
  });
}

function settleModal(value) {
  const resolve = modalResolve;
  modalResolve = null;
  closeModal();
  if (resolve !== null) resolve(value);
}

function startProgress(text) {
  const modal = document.getElementById('modal');
  modal.hidden = false;
  document.getElementById('modal-text').textContent = text;
  document.getElementById('modal-progress').hidden = false;
  document.getElementById('modal-bar').style.width = '0%';
  document.getElementById('modal-cancel').hidden = true;
  document.getElementById('modal-ok').hidden = true;
  // 主進程逐塊回報；拿不到總長時停在 5%，避免畫出假的百分比。
  // 單調遞增：伺服器分段回報與「無回報時的爬行」共用同一個 shown，
  // 否則爬行的 3% 會被後到的 2% 回報拉回去，看起來像卡住。
  let shown = 2;
  const paint = value => {
    shown = Math.max(shown, Math.min(88, value));
    document.getElementById('modal-bar').style.width = `${shown}%`;
  };
  paint(2);
  const off = api.packs.onProgress(payload => {
    if (typeof payload?.percent !== 'number') return;
    paint(Math.min(85, Math.max(2, payload.percent)));
  });
  modalProgressTimer = setInterval(() => {
    if (shown > 0 && shown < 88) paint(shown + 1);
  }, 400);
  return () => {
    off?.();
    if (modalProgressTimer !== null) { clearInterval(modalProgressTimer); modalProgressTimer = null; }
  };
}

function progressFailed(text) {
  document.getElementById('modal-text').textContent = text;
  document.getElementById('modal-progress').hidden = true;
  document.getElementById('modal-ok').hidden = false;
  document.getElementById('modal-ok').textContent = '關閉';
  document.getElementById('modal-cancel').hidden = true;
  modalResolve = () => {};
}

function progressSucceeded(text) {
  document.getElementById('modal-bar').style.width = '100%';
  document.getElementById('modal-text').textContent = text;
  document.getElementById('modal-progress').hidden = true;
  document.getElementById('modal-ok').hidden = true;
  // 成功後自動關閉（約 1.2 秒，足夠看清版本已更新）。
  setTimeout(() => settleModal(true), 1200);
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

const FIELDS = [['siege', 15], ['field', 15], ['naval', 15], ['force', 255], ['lead', 255], ['politics', 255]];

// 排序取值：被俘自盡按布爾，其餘按當下顯示值（含未保存的草稿）。
const SORT_VALUE = {
  suicide: general => (draftOf(general).suicide === true ? 1 : 0),
  ...Object.fromEntries(FIELDS.map(([field]) => [field, general => Number(draftOf(general).ability[field] ?? 0)])),
};

// 顯示/編輯用的有效值：覆蓋層 → 章節原值。字目前尚未進入發佈資料，原值多為空字串。
function effective(general) {
  const override = state.overrides.get(general.generalId);
  return {
    ability: { ...(override?.ability ?? general.ability) },
    zi: override?.zi ?? general.zi ?? '',
    hao: override?.hao ?? general.hao ?? '',
    portrait: override?.portraitKey ?? general.portrait ?? null,
    suicide: override?.suicide ?? general.suicide ?? false,
  };
}

const draftOf = general => state.drafts.get(general.generalId) ?? effective(general);

function portraitImage(id, size = 48) {
  if (id === null || id === undefined || id === '') return el('span', { className: 'portrait-empty', textContent: '—' });
  return el('img', { className: 'portrait', src: `/kao/${id}.png`, width: String(size), height: String(size), alt: '', loading: 'lazy' });
}

function textCell(general, field, editing, max) {
  const value = draftOf(general)[field];
  if (!editing) return el('td', { textContent: value });
  const input = el('input', { type: 'text', value, maxLength: String(max), className: 'text-field' });
  input.addEventListener('input', () => {
    const draft = { ...draftOf(general) };
    draft[field] = input.value;
    input.classList.toggle('invalid', input.value.trim().length > max);
    state.drafts.set(general.generalId, draft);
  });
  return el('td', {}, input);
}

function abilityInputs(general, editing) {
  const cells = [];
  for (const [field, max] of FIELDS) {
    const input = el('input', { type: 'number', min: '0', max: String(max), value: String(draftOf(general).ability[field] ?? 0), className: 'ability' });
    input.disabled = !editing;
    if (editing) input.addEventListener('input', () => {
      const draft = { ...draftOf(general) };
      draft.ability = { ...draft.ability, [field]: Number(input.value) };
      input.classList.toggle('invalid', !Number.isInteger(draft.ability[field]) || draft.ability[field] < 0 || draft.ability[field] > max);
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
  const rows = filter ? state.generals.filter(general => general.name.includes(filter)) : [...state.generals];
  if (state.sort !== null) {
    const value = SORT_VALUE[state.sort.field];
    const direction = state.sort.dir === 'desc' ? -1 : 1;
    rows.sort((a, b) => (value(a) - value(b)) * direction);
  }
  for (const button of document.querySelectorAll('.sort-head')) {
    const active = state.sort?.field === button.dataset.sort;
    button.dataset.dir = active ? state.sort.dir : '';
    button.closest('th').setAttribute('aria-sort',
      active ? (state.sort.dir === 'desc' ? 'descending' : 'ascending') : 'none');
  }
  const shown = rows.length;
  for (const general of rows) {
    const override = state.overrides.get(general.generalId);
    const editing = state.editing.has(general.generalId);
    const draft = draftOf(general);
    const actions = el('td', { className: 'actions-cell' }, el('span', { className: 'row-actions' }));
    const actionGroup = actions.firstElementChild;
    if (!editing) {
      actionGroup.append(el('button', { type: 'button', textContent: '編輯', onclick: () => {
        state.editing.add(general.generalId);
        state.drafts.set(general.generalId, effective(general));
        renderGenerals();
      } }));
    } else {
      actionGroup.append(el('button', { type: 'button', textContent: '保存', onclick: () => void saveGeneral(general) }));
      actionGroup.append(el('button', { type: 'button', textContent: '取消', onclick: () => {
        state.editing.delete(general.generalId);
        state.drafts.delete(general.generalId);
        renderGenerals();
      } }));
      if (override !== undefined) actionGroup.append(el('button', { type: 'button', textContent: '恢復原始',
        onclick: () => void resetGeneral(general) }));
    }
    // 頭像按原圖尺寸顯示；編輯態的「更換」蓋在頭像上（水平居中、底部對齊）。
    const frame = el('span', { className: 'portrait-frame' }, portraitImage(draft.portrait));
    if (editing) {
      frame.append(el('button', { type: 'button', className: 'link portrait-pick', textContent: '更換',
        onclick: () => openPortraitPicker(general) }));
    }
    const portrait = el('td', { className: 'portrait-cell' }, frame);
    const suicide = el('input', { type: 'checkbox' });
    suicide.checked = draft.suicide === true;
    suicide.disabled = !editing;
    if (editing) suicide.addEventListener('change', () => {
      const next = { ...draftOf(general), suicide: suicide.checked };
      state.drafts.set(general.generalId, next);
    });
    body.append(el('tr', { className: editing ? 'editing' : '' },
      portrait,
      el('td', { className: override ? 'name edited' : 'name', title: override ? '本機已修改' : '', textContent: general.name }),
      textCell(general, 'zi', editing, 8),
      textCell(general, 'hao', editing, 8),
      el('td', {}, suicide),
      ...abilityInputs(general, editing),
      actions));
  }
  const total = state.generals.length;
  document.getElementById('generals-count').textContent = total === 0
    ? '先選遊戲再按「載入」；修改只影響之後的新開局，既有存檔不受影響。'
    : `共 ${total} 名武將${filter ? `（顯示 ${shown} 名）` : ''}；修改只影響之後的新開局，既有存檔不受影響。`;
}

async function openPortraitPicker(general) {
  if (state.portraits.length === 0) {
    const ids = await api.generals.portraits();
    state.portraits = Array.isArray(ids) ? ids : [];
  }
  const grid = document.getElementById('portrait-grid');
  grid.textContent = '';
  const current = draftOf(general).portrait;
  for (const id of state.portraits) {
    const button = el('button', { type: 'button', className: String(id) === String(current) ? 'portrait-option current' : 'portrait-option' },
      portraitImage(id, 64), el('span', { className: 'portrait-id', textContent: String(id) }));
    button.addEventListener('click', () => {
      const draft = { ...draftOf(general), portrait: String(id) };
      state.drafts.set(general.generalId, draft);
      closePortraitPicker();
      renderGenerals();
    });
    grid.append(button);
  }
  document.getElementById('portrait-title').textContent = `選擇頭像：${general.name}（共 ${state.portraits.length} 張）`;
  document.getElementById('portrait-modal').hidden = false;
}

function closePortraitPicker() {
  document.getElementById('portrait-modal').hidden = true;
}

async function loadGenerals(gameId, name) {
  status(`讀取武將檔案：${name}`);
  const result = await api.generals.list(gameId);
  if (result?.__error) { status(`讀取失敗：${result.__error}`, 'error'); return; }
  state.gameId = gameId;
  state.gameName = name;
  state.generals = result.generals;
  state.overrides = new Map(result.overrides.map(row => [row.generalId, row]));
  state.editing.clear();
  state.drafts.clear();
  renderGenerals();
  status(`已載入 ${result.generals.length} 名武將`);
}

async function saveGeneral(general) {
  const draft = state.drafts.get(general.generalId);
  if (draft === undefined) { status('沒有變更'); return; }
  const result = await api.generals.save({ gameId: state.gameId, generalId: general.generalId,
    ability: draft.ability, zi: draft.zi, hao: draft.hao, portrait: draft.portrait, suicide: draft.suicide === true });
  if (result?.__error) { status(`保存失敗：${result.__error}`, 'error'); return; }
  state.overrides.set(general.generalId, {
    generalId: general.generalId, ability: result.ability, zi: result.zi, hao: result.hao,
    portraitId: result.portraitId, portraitKey: result.portraitKey,
    suicide: result.suicide === null ? null : result.suicide === 1,
  });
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
    if (result?.canceled) { status('已取消變更伺服器位址'); return; }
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
  document.getElementById('portrait-close').addEventListener('click', closePortraitPicker);
  document.getElementById('import-pack').addEventListener('click', async () => {
    const result = await api.packs.importFromFile();
    if (result?.canceled) { status('已取消匯入'); return; }
    if (result?.__error) { status(`匯入失敗：${result.__error}`, 'error'); return; }
    status(result.cleared ? `已更新並清除 ${result.cleared.records} 份存檔` : `已安裝：${result.gameId}`);
    await refreshLibrary();
  });
  document.getElementById('rollback-engine').addEventListener('click', async () => {
    if (!window.confirm('回到隨程式附帶的引擎？需要重新啟動。')) return;
    const result = await api.engine.rollback();
    if (result?.__error) { status(`回滾失敗：${result.__error}`, 'error'); return; }
    status('已回到隨程式附帶的引擎，準備重啟…');
    await api.engine.relaunch();
  });
  const engineDialog = document.getElementById('engine-dialog');
  const bar = document.getElementById('engine-progress');
  const note = document.getElementById('engine-result');
  const restart = document.getElementById('engine-restart');
  const dismiss = document.getElementById('engine-dismiss');
  engineDialog.addEventListener('cancel', event => { if (dismiss.hidden) event.preventDefault(); });
  dismiss.addEventListener('click', () => engineDialog.close());
  restart.addEventListener('click', async () => {
    restart.disabled = true;
    try { await api.engine.relaunch(); }
    catch (error) { note.textContent = `重啟失敗：${error.message}。請手動重新啟動。`; restart.disabled = false; }
  });
  document.getElementById('check-engine').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    let off;
    bar.value = 0;
    dismiss.hidden = restart.hidden = true;
    restart.disabled = false;
    try {
      status('檢查引擎更新…');
      const check = await api.engine.check();
      if (check.__error) throw new Error(check.__error);
      if (!check.pending) { status('引擎已是最新'); return; }
      off = api.engine.onProgress(percent => {
        if (!engineDialog.open) engineDialog.showModal();
        bar.value = percent;
        note.textContent = percent === 99 ? '正在安裝…' : `正在核對與下載引擎檔案… ${percent}%`;
      });
      const result = await api.engine.upgrade();
      if (result.canceled) { status('已取消更新'); return; }
      if (result.__error) throw new Error(result.__error);
      if (!engineDialog.open) engineDialog.showModal();
      bar.value = 100;
      note.textContent = `引擎 ${result.engine.short} 更新成功。重新啟動後生效。`;
      status(note.textContent);
      dismiss.textContent = '稍後重啟';
      restart.hidden = dismiss.hidden = false;
      restart.focus();
    } catch (error) {
      if (!engineDialog.open) engineDialog.showModal();
      note.textContent = `更新失敗：${error.message}`;
      status(note.textContent, 'error');
      dismiss.textContent = '關閉';
      dismiss.hidden = false;
      dismiss.focus();
    } finally { off?.(); button.disabled = false; }
  });
  document.getElementById('load-generals').addEventListener('click', () => {
    const select = document.getElementById('general-game');
    const gameId = select.value;
    if (!gameId) { status('尚無已安裝遊戲', 'error'); return; }
    void loadGenerals(gameId, select.selectedOptions[0]?.textContent ?? '');
  });
  document.getElementById('general-filter').addEventListener('input', renderGenerals);
  for (const button of document.querySelectorAll('.sort-head')) {
    button.addEventListener('click', () => {
      const field = button.dataset.sort;
      // 首次點擊該列＝降序；再次點擊同一列在降／升之間切換。
      state.sort = state.sort?.field === field && state.sort.dir === 'desc'
        ? { field, dir: 'asc' }
        : { field, dir: 'desc' };
      renderGenerals();
    });
  }
  document.getElementById('modal-ok').addEventListener('click', () => settleModal(true));
  document.getElementById('modal-cancel').addEventListener('click', () => settleModal(false));
}

async function main() {
  wire();
  showTab('server');
  renderVersions(await api.engine.version());
  await refreshLibrary();
}
void main();
