// Title-only restore chooser. Confirmed older releases are cleared automatically;
// unknown/corrupt records are not treated as version updates. No migration.
import { loadCloudFrameImages, paintCloudWindow } from './cloudframe.js';
import { showLoading } from '../ui/loading.js';
import { drawSaveRecordRow } from '../ui/saverecordrow.js';
import { checkPlayerSelection, admitPlayerChapter } from './playerchapters.js';
import { loadPlayerPack } from './playerpack.js';
import { createPlayerEnvironment } from './playerenvironment.js';
import { createPlayerSaveStore } from './playersaves.js';
import { isGameDeletedFailure, mountDeletedGameNotice } from './playerdeletedgame.js';
import { capturePlayerSaveRepository } from './playerrepository.js';
import { saveJSON, saveReleaseOrdinal, saveReleaseOrdinalFromVersion } from '../core/gamesavecodec.js';

export function mountPlayerRestore({ root, reader, selection, store, compilerRevision, maxTotalBytes, readStatic, restoreFinished }) {
  if (!root?.ownerDocument || typeof root.append !== 'function' ||
      typeof reader?.admit !== 'function' || typeof reader?.status !== 'function' ||
      !selection || store?.gameId !== selection.gameId || ['list', 'get', 'put', 'compareDelete'].some(key => typeof store?.[key] !== 'function') ||
      typeof compilerRevision !== 'string' || !compilerRevision || !Number.isSafeInteger(maxTotalBytes) || maxTotalBytes < 1 || typeof readStatic !== 'function')
    throw new TypeError('restore root, reader, game store and explicit pack policy required');
  const selected = structuredClone(selection), document = root.ownerDocument;
  const make = (tag, text) => { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; return node; };
  const layer = make('div'), frame = make('canvas'), host = make('section'), heading = make('h2'), message = make('p'), rows = make('div'), actions = make('footer');
  layer.className = 'player-restore-layer';
  frame.width = 320; frame.height = 256; frame.setAttribute('aria-hidden', 'true');
  message.setAttribute('role', 'status'); rows.className = 'restore-rows';
  host.className = 'player-restore'; host.setAttribute('role', 'dialog'); host.setAttribute('aria-label', '正式讀檔'); host.tabIndex = -1;
  host.setAttribute('aria-modal', 'true'); host.append(frame, heading, message, rows, actions); layer.append(host); root.append(layer);
  void loadCloudFrameImages().then(images => {
    if (layer.isConnected) paintCloudWindow(frame.getContext('2d'), images, frame.width, frame.height);
  }, () => {}); // Keep the dialog usable on its dark background if art is unavailable.
  let epoch = 0, closed = false, phase = 'loading', choices = [], resolve, cleared = 0, loadingMask;
  const verifiedAssets = new Map(); // One chapter of immutable bytes, only while the chooser is open.
  const owners = new Set(), result = new Promise(done => { resolve = done; });
  function current(ticket) { if (closed || epoch !== ticket) throw new DOMException('Restore choice superseded', 'AbortError'); }
  function release(owner) {
    let error;
    try { owner.session?.close(); } catch (failure) { error = failure; }
    try { owner.pack?.close(); } catch (failure) { error ??= failure; }
    if (error) throw error;
    owners.delete(owner);
  }
  function releaseAll() { for (const owner of owners) release(owner); }
  function button(text, action) {
    const node = make('button', text); node.type = 'button';
    node.addEventListener('click', action); actions.append(node);
  }
  function agrees(row, value) {
    const token = value?.token, record = value?.record;
    return record && token && ['gameId', 'slot', 'recordId', 'writeRevision', 'releaseId', 'releaseOrdinal', 'chapterId', 'manifestDigest'].every(key => record[key] === row[key]) && token.bodyDigest === row.bodyDigest;
  }
  function matches(row) {
    return row.gameId === selected.gameId && row.releaseId === selected.releaseId &&
      row.releaseOrdinal === saveReleaseOrdinalFromVersion(selected.ordinal) && selected.chapters.includes(row.chapterId);
  }
  async function resources(chapterId, digests, ticket) {
    const owner = { session: null, pack: null }; owners.add(owner);
    try {
      owner.session = await admitPlayerChapter({ reader, selection: selected, chapterId, assertCurrent: () => current(ticket) });
      current(ticket);
      if (!digests.includes(owner.session.identity.manifestDigest)) throw new Error('save chapter manifest mismatch');
      owner.pack = await loadPlayerPack({ mapExtent: true, session: owner.session, compilerRevision, maxTotalBytes, readStatic, verifiedAssets });
      current(ticket); owner.pack.assertCurrent(); return owner;
    } catch (error) { release(owner); throw error; }
  }
  function failed(ticket) {
    if (closed || epoch !== ticket) return;
    loadingMask?.remove();
    phase = 'error'; heading.textContent = '讀檔暫不可用';
    message.textContent = `資料、版本或存檔檢查未完成，沒有載入存檔。${cleared ? `已清除${cleared}個確認過期的存檔。` : '沒有刪除存檔。'}可重試；版本已變更時請返回重新選擇遊戲。`;
    rows.replaceChildren(); actions.replaceChildren(); button('重試', () => { void refresh(); });
  }
  // 用户 m256/m262：读者确认删除后只有告知与一个「確認」；确认即清本机进度并回到
  // 游戏开始的选择页。存档面板本身不再提供保留分支，也不再提供第二个出口。
  let notice = null;
  function deleted(ticket) {
    if (closed || epoch !== ticket) return;
    loadingMask?.remove();
    phase = 'deleted'; layer.hidden = true; rows.replaceChildren(); actions.replaceChildren();
    if (notice) return;
    notice = mountDeletedGameNotice({ root, store, onExit: () => { notice = null; close(); } });
  }
  function listing() {
    loadingMask?.remove();
    phase = 'list'; heading.textContent = 'LOAD  DATA'; message.textContent = cleared ? `遊戲版本已更新，舊版存檔不能載入，已自動清除${cleared}個。` : '';
    rows.replaceChildren(); actions.replaceChildren();
    if (!choices.length) rows.append(make('p', '目前沒有本機存檔。'));
    for (const choice of choices) {
      if (choice.token) {
        const node = make('button'), label = [choice.infoText, choice.dateStr].filter(Boolean).join('　');
        node.type = 'button'; node.dataset.saveSlot = String(choice.slot); node.setAttribute('aria-label', label);
        const line = make('canvas', label); line.width = 304; line.height = 50;
        const ctx = line.getContext('2d');
        const draw = () => { ctx.clearRect(0, 0, line.width, line.height); drawSaveRecordRow(ctx, 0, 0, line.width, choice, node.matches(':hover, :focus-visible')); };
        node.append(line); rows.append(node); draw();
        for (const event of ['mouseenter', 'mouseleave', 'focus', 'blur']) node.addEventListener(event, draw);
        node.addEventListener('click', () => { void choose(choice); });
      } else { const line = make('p', '不可用的存檔'); line.dataset.unavailableSlot = String(choice.slot); rows.append(line); }
    }
    button('重新檢查', () => { void refresh(); });
    if (choices.some(choice => !choice.token)) button('不可用存檔說明', () => {
      phase = 'unavailable'; heading.textContent = '不可用存檔'; rows.replaceChildren(); actions.replaceChildren();
      message.textContent = '這些存檔的版本資料不足、損壞或未通過檢查，不能判定為已作廢的舊版，將保留且不載入。';
      for (const choice of choices.filter(item => !item.token)) rows.append(make('p', '已保留原存檔'));
    });
  }
  async function refresh() {
    if (closed) return false;
    const ticket = ++epoch; phase = 'loading'; heading.textContent = 'LOAD  DATA'; message.textContent = '正在核對目前上架版本與本機存檔…'; rows.replaceChildren(); actions.replaceChildren();
    try {
      releaseAll(); verifiedAssets.clear(); choices = [];
      await checkPlayerSelection(reader, selected, () => current(ticket)); current(ticket);
      const catalog = await store.list(); current(ticket);
      if (!Array.isArray(catalog) || catalog.some(row => row?.gameId !== selected.gameId || !Number.isSafeInteger(row.slot) || row.slot < 0) || new Set(catalog.map(row => row.slot)).size !== catalog.length)
        throw new TypeError('game-local save catalog required');
      const removed = new Set(), ordinal = BigInt(saveReleaseOrdinalFromVersion(selected.ordinal));
      for (const row of catalog) {
        let older = false;
        try { older = row.releaseId !== selected.releaseId && BigInt(saveReleaseOrdinal(row.releaseOrdinal)) < ordinal; } catch { /* Unknown identity stays unavailable. */ }
        if (!older) continue;
        let saved;
        try { saved = await store.get(row.slot); } catch { current(ticket); continue; }
        current(ticket);
        if (!agrees(row, saved)) continue;
        const latest = await reader.status(selected.gameId, () => current(ticket)); current(ticket);
        if (!latest.listed || latest.gameId !== selected.gameId || latest.releaseId !== selected.releaseId || latest.ordinal !== selected.ordinal)
          throw new Error('current release changed during cleanup');
        await store.compareDelete(saved.token); cleared++; removed.add(row.slot); current(ticket);
      }
      const next = catalog.filter(row => !removed.has(row.slot)).map(row => ({ slot: row.slot, label: '', token: null }));
      // Validate before exposing a selectable row. Nonmatching identities are
      // inert; their bodies are not read and they are not recognized old releases.
      const candidates = catalog.filter(matches), chapters = [...new Set(candidates.map(row => row.chapterId))];
      for (const [index, chapterId] of chapters.entries()) {
        let owner;
        const group = [];
        try {
          message.textContent = `正在核對有存檔的章節（${index + 1}/${chapters.length}）…`;
          const rows = candidates.filter(row => row.chapterId === chapterId);
          owner = await resources(chapterId, rows.map(row => row.manifestDigest), ticket);
          const digest = owner.session.identity.manifestDigest;
          for (const row of rows.filter(row => row.manifestDigest === digest)) {
            const saved = await store.get(row.slot); current(ticket);
            if (!agrees(row, saved)) throw new Error('save changed during listing');
            const environment = createPlayerEnvironment(owner.pack, { mapExtent: true, playerFaction: saved.record.snapshot?.state?.player_faction });
            const bound = createPlayerSaveStore({ environment, store });
            const verified = await bound.get(row.slot); current(ticket);
            if (!verified || saveJSON(verified.token) !== saveJSON(saved.token)) throw new Error('save changed during preflight');
            const date = verified.snapshot.state.save_date;
            const dateStr = date ? `${date.era === 'bc' ? '前' : ''}${date.year}年${date.month}月${date.day}日` : '';
            group.push({ slot: row.slot, played: true, infoText: verified.snapshot.label || '本機存檔', dateStr, player: environment.player, chapterId, digest, token: verified.token });
          }
          for (const choice of group) next[next.findIndex(row => row.slot === choice.slot)] = choice;
        } catch (error) { current(ticket); if (isGameDeletedFailure(error)) throw error; /* Unverified group remains inert. */ }
        finally { if (owner) release(owner); }
      }
      current(ticket); choices = next; listing(); return true;
    } catch (error) {
      if (isGameDeletedFailure(error)) { deleted(ticket); return false; }
      failed(ticket); return false;
    }
  }
  async function choose(choice) {
    if (closed || phase !== 'list' || !choice.token || !choices.includes(choice)) return;
    const ticket = ++epoch; phase = 'restoring';
    let owner;
    try {
      loadingMask = showLoading('正在讀取存檔…', host);
      owner = await resources(choice.chapterId, [choice.digest], ticket); current(ticket);
      const environment = createPlayerEnvironment(owner.pack, { mapExtent: true, playerFaction: choice.player });
      const saves = createPlayerSaveStore({ environment, store });
      let transferred = false;
      const repository = await capturePlayerSaveRepository({ saves, expectedToken: choice.token, assertCurrent: () => { if (!transferred) current(ticket); owner.pack.assertCurrent(); } });
      current(ticket); owner.pack.assertCurrent();
      // The captured repository outlives this UI. Its guard must not retain the
      // chooser epoch; bind only the pack after the transfer succeeds.
      transferred = true; closed = true; epoch++; verifiedAssets.clear(); owners.delete(owner);
      // Capture is not game entry: keep this same modal over the list during App installation.
      if (restoreFinished) restoreFinished.then(() => layer.remove());
      else layer.remove();
      resolve(Object.freeze({ session: owner.session, pack: owner.pack, environment, saveRepository: repository, savedSlot: choice.slot }));
    } catch (error) {
      if (owner) { try { release(owner); } catch { /* Retain for retry. */ } }
      if (isGameDeletedFailure(error)) deleted(ticket); else failed(ticket);
    }
  }
  function close() {
    if (closed) return true;
    const ticket = ++epoch;
    try { releaseAll(); } catch { failed(ticket); return false; }
    closed = true; verifiedAssets.clear(); layer.remove(); resolve(null); return true;
  }
  layer.addEventListener('contextmenu', event => {
    event.preventDefault(); event.stopPropagation();
    if (closed) return;
    if (phase === 'unavailable') listing();
    else if (phase === 'restoring') { const ticket = ++epoch; try { releaseAll(); listing(); } catch { failed(ticket); } }
    else close();
  });
  host.addEventListener('keydown', event => {
    event.stopPropagation(); if (event.key !== 'Tab' || loadingMask?.isConnected) return; event.preventDefault();
    const controls = [...host.querySelectorAll('button')], index = controls.indexOf(document.activeElement);
    if (!controls.length) { host.focus(); return; }
    let target;
    if (index < 0) target = event.shiftKey ? controls.length - 1 : 0;
    else target = (index + (event.shiftKey ? controls.length - 1 : 1)) % controls.length;
    controls[target].focus();
  });
  for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click', 'wheel']) host.addEventListener(type, event => event.stopPropagation());
  host.focus(); void refresh(); return Object.freeze({ result, close });
}
