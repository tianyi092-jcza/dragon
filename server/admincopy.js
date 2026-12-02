// Internal full-copy transaction. No client-selected target, author upload or runtime/release grant.
import { createHash } from 'node:crypto';
import { canonicalSourceTokens, encodeSourceChunks } from '../web/src/content/authoring/sourcejson.js';
import { normalizeGameMetadata } from '../web/src/editor/gamemetadata.js';
import { createPinnedCopyLoader } from '../tools/editor_trusted_copy.mjs';
import { FixedCopyProfile, FIXED_COPY_PROFILE, FIXED_TEMPLATE_PROFILE } from './copyprofile.js';
import { GameSnapshotVerifier } from './snapshots.js';
import { fail } from './security.js';
import { GameCopyStore } from './gamecopy.js';
import { initializeCopyGenerals } from './copygenerals.js';
import { initializeCopyChapters } from './copychapters.js';
import { instantiateSystemBaseMap, assertSystemBaseCities } from './systembasemap.js';
import { overlayBaseCityIdentity } from '../web/src/content/authoring/gamesource.js';
const hash = value => createHash('sha256').update(value).digest('hex');
// 從未 claim 的 pending 列超過這個寬限期就當成中斷（分頁關了、請求從未到 /run）。
// 保留 reserve→run 的正常间隙（請求本體很小），又不讓死列永久佔住名稱。
const STALE_PENDING_MS = 30000;
function text(value) { let s = ''; try { for (const token of canonicalSourceTokens(value)) { s += token; if (s.length > 8192) fail(413, 'COPY_REQUEST_TOO_LARGE'); } } catch (error) { if (error.status) throw error; fail(422, 'COPY_REQUEST'); } return s; }
function parsed(s) { try { return JSON.parse(s); } catch { fail(503, 'COPY_RECORD_CORRUPT'); } }
function request(input) {
  const data = parsed(text(input));
  if (!data || Array.isArray(data) || Object.keys(data).sort().join(',') !== 'introduction,name,registryId' || typeof data.registryId !== 'string') fail(422, 'COPY_REQUEST');
  for (const v of [data.name, data.introduction]) if (typeof v !== 'string' || [...v].some(c => { const n = c.codePointAt(0); return n < 32 || n >= 127 && n <= 159; })) fail(422, 'COPY_METADATA');
  let metadata; try { metadata = normalizeGameMetadata({ name: data.name, introduction: data.introduction }); } catch { fail(422, 'COPY_METADATA'); }
  return { registryId: data.registryId, metadata };
}
function key(value) { if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(value)) fail(422, 'COPY_OPERATION_KEY'); }
export class AdminFullCopy {
  #storage; #sql; #principal; #catalog; #games; #blobs; #verifier; #copies; #leaseMs; #roles; #profileRevision; #gameLimit; #captureBaseMap; #loadBlankBaseline; #createCopyLoader; #chapterWorlds; #caps = new WeakMap(); #executing = new WeakSet();
  constructor({ storage, principal, catalog, games, blobs, leaseMs = 60000, roles = ['admin'], chapterWorlds = false, profileRevision = FIXED_COPY_PROFILE, gameLimit = 0, captureBaseMap = () => fail(503, 'BASE_MAP_NOT_CONFIGURED'), loadBlankBaseline, createCopyLoader = createPinnedCopyLoader }) {
    if (!storage?.sql || typeof principal !== 'function' || typeof catalog?.loadFull !== 'function' || typeof games?.recoverGameId !== 'function' || typeof games?.assertNameAvailableInTxn !== 'function' || typeof blobs?.putImmutable !== 'function') throw new TypeError('actual same-domain stores and principal required');
    if (!Array.isArray(roles) || roles.length === 0 || !roles.every(role => role === 'admin' || role === 'author')) fail(503, 'COPY_ROLE_POLICY');
    if (![FIXED_COPY_PROFILE, FIXED_TEMPLATE_PROFILE].includes(profileRevision)) fail(503, 'COPY_PROFILE_POLICY');
    if (typeof captureBaseMap !== 'function') throw new TypeError('trusted system base-map snapshot port required');
    if (typeof createCopyLoader !== 'function') throw new TypeError('trusted copy loader factory required');
    this.#chapterWorlds=chapterWorlds;
    this.#createCopyLoader = createCopyLoader;
    this.#loadBlankBaseline = loadBlankBaseline;
    this.#captureBaseMap = captureBaseMap;
    this.#profileRevision = profileRevision;
    if (!Number.isSafeInteger(gameLimit) || gameLimit < 0) fail(503, 'COPY_QUOTA_POLICY');
    this.#gameLimit = gameLimit;
    if (!Number.isSafeInteger(leaseMs) || leaseMs < 1 || leaseMs > 300000) fail(503, 'COPY_LEASE_POLICY');
    this.#copies = new GameCopyStore({ storage, principal, games });
    this.#storage = storage; this.#sql = storage.sql; this.#principal = principal; this.#catalog = catalog; this.#games = games; this.#blobs = blobs; this.#leaseMs = leaseMs; this.#roles = Object.freeze([...roles]); this.#verifier = new GameSnapshotVerifier({ blobs });
    storage.transactionSync(() => {
      this.#sql.exec('CREATE TABLE IF NOT EXISTS copy_requests (actor TEXT NOT NULL, op_key TEXT NOT NULL, request_digest TEXT NOT NULL, auth_epoch INTEGER NOT NULL, game_id TEXT NOT NULL UNIQUE, registry_id TEXT NOT NULL, definition_digest TEXT NOT NULL, catalog_root TEXT NOT NULL, profile_revision TEXT NOT NULL, metadata_json TEXT NOT NULL, state TEXT NOT NULL, generation INTEGER NOT NULL, lease_hash TEXT, lease_until INTEGER NOT NULL, row_revision TEXT NOT NULL, created_at TEXT NOT NULL, result_json TEXT, PRIMARY KEY(actor,op_key))');
      this.#sql.exec('CREATE TABLE IF NOT EXISTS copy_objects (game_id TEXT NOT NULL, sha256 TEXT NOT NULL, byte_length INTEGER NOT NULL, state TEXT NOT NULL, PRIMARY KEY(game_id,sha256))');
      this.#sql.exec('CREATE TABLE IF NOT EXISTS copy_origins (game_id TEXT PRIMARY KEY, registry_id TEXT NOT NULL, definition_digest TEXT NOT NULL, catalog_root TEXT NOT NULL, profile_revision TEXT NOT NULL, baseline_root TEXT NOT NULL, baseline_length INTEGER NOT NULL, baseline_digest TEXT NOT NULL, source_digest TEXT NOT NULL, dependency_digest TEXT NOT NULL)');
    });
  }
  #one(q, ...values) { return this.#sql.exec(q, ...values).toArray()[0]; }
  #actor(tokenHash, prior) { const actor = this.#principal(tokenHash); if (actor.must_change) fail(403, 'PASSWORD_CHANGE_REQUIRED'); if (!this.#roles.includes(actor.role)) fail(403, 'FULL_COPY_ADMIN_REQUIRED'); if (prior && (actor.id !== prior.id || actor.epoch !== prior.epoch)) fail(401, 'SESSION_INVALID'); return actor; }
  // 基础复制游戏（派生口径，无新表）：唯一仍存在的成功完整复制。删除游戏后自动让位。
  blessed(tokenHash) {
    this.#actor(tokenHash);
    const rows = this.#sql.exec("SELECT game_id, metadata_json, created_at FROM copy_requests WHERE profile_revision=? AND state='committed'", FIXED_COPY_PROFILE).toArray();
    for (const row of rows) {
      if (!this.#one('SELECT game_id FROM content_games WHERE game_id=?', row.game_id)) continue;
      let name = row.game_id;
      try { const meta = JSON.parse(row.metadata_json); if (typeof meta?.name === 'string' && meta.name) name = meta.name; } catch { /* receipt name is display-only */ }
      return { gameId: row.game_id, name, createdAt: row.created_at };
    }
    return null;
  }
  readGameCities(tokenHash, gameId) {
    this.#actor(tokenHash);
    return this.#copies.readPublicWorld(tokenHash, gameId).data.cities ?? {};
  }
  // 单复制门（仅完整复制）：已有在世基准时拒绝新预留，重拷前须先删除旧游戏。
  // 只看已提交＋游戏仍在的行：失败/取消/过期行不占位；进行中的预留是并发常态，
  // 不在此门拦截（双拷并发本就允许，以提交先后为准，后提交者刷新系统基）。
  #assertSingleton(tokenHash) {
    if (this.#profileRevision !== FIXED_COPY_PROFILE) return;
    if (this.blessed(tokenHash) !== null) fail(409, 'COPY_SINGLETON_EXISTS');
  }
  #row(actor, operationKey) { key(operationKey); const row = this.#one('SELECT * FROM copy_requests WHERE actor=? AND op_key=?', actor.id, operationKey); if (!row || row.profile_revision !== this.#profileRevision) fail(404, 'COPY_NOT_FOUND'); if (row.auth_epoch !== actor.epoch) fail(409, 'COPY_OPERATION_REVOKED'); return row; }
  #creationSource(tokenHash, registryId) {
    // Registered origins retain the exact historical status (including retry digest).
    // An empty database can still author games; the pinned visual registry is needed at publication.
    try { return this.#catalog.status(tokenHash, registryId); }
    catch (error) {
      const definition = this.#catalog.definition();
      if (error.code !== 'SOURCE_NOT_REGISTERED' || !this.#loadBlankBaseline || registryId !== this.#loadBlankBaseline.registryId || registryId !== definition.registryId) throw error;
      return { registryId, definitionDigest: definition.definitionDigest, rootDigest: this.#loadBlankBaseline.registryRoot };
    }
  }
  #source(tokenHash, row) { const source = this.#creationSource(tokenHash, row.registry_id), definition = this.#catalog.definition(); if (source.definitionDigest !== row.definition_digest || source.rootDigest !== row.catalog_root || definition.profileRevision !== FIXED_COPY_PROFILE || ![FIXED_COPY_PROFILE, FIXED_TEMPLATE_PROFILE].includes(row.profile_revision)) fail(409, 'COPY_SOURCE_CHANGED'); }
  // 進度只報客觀事實：copy_objects 裡這筆操作已暫存的物件數（去重後的實際檔案數）。
  // 不報百分比：總數要等兩份文件都編碼完才知道，臆造比例會誤導。
  #objects(gameId) { return Number(this.#one('SELECT COUNT(*) AS n FROM copy_objects WHERE game_id=?', gameId)?.n ?? 0); }
  // 失敗原因只放在既有 result_json 裡（不新增欄位，不動 schema 與計數門）。
  // 已 commit 的 result_json 走 #result() 嚴格校驗；failed 的行永遠不會進那條路徑。
  #failedCode(row) {
    if (row.state !== 'failed' || typeof row.result_json !== 'string') return null;
    try { const value = JSON.parse(row.result_json); return typeof value?.code === 'string' && /^[A-Z][A-Z0-9_]{2,63}$/.test(value.code) ? value.code : 'COPY_FAILED'; }
    catch { return 'COPY_FAILED'; }
  }
  #summary(row) {
    const failedCode = this.#failedCode(row);
    let failedDetail;
    if (failedCode === 'COPY_CHAPTER_CAPITAL') {
      const value = parsed(row.result_json);
      if (typeof value?.detail === 'string') failedDetail = value.detail;
    }
    return { gameId: row.game_id, state: row.state, rowRevision: row.row_revision, generation: row.generation, leaseUntil: row.lease_until, registryId: row.registry_id, objects: this.#objects(row.game_id), ...(failedCode ? { failedCode } : {}), ...(failedDetail ? { failedDetail } : {}) };
  }
  // 未完成的複製不得留下任何東西（用戶回報：沒複製成功卻佔住名稱）。
  // 收回＝終止狀態＋歸還名稱＋把半成品物件標成 abandoned；已 commit 的一律不動。
  // code 只為“讓使用者看得到失敗原因”而記（用戶要求：沒成功不得靜默消失）。
  #abandonInTxn(row, state, code = null, detail = null) {
    const reason = state === 'failed' ? JSON.stringify({ version: 1, code: typeof code === 'string' && /^[A-Z][A-Z0-9_]{2,63}$/.test(code) ? code : 'COPY_FAILED', ...(code === 'COPY_CHAPTER_CAPITAL' && typeof detail === 'string' ? { detail } : {}) }) : null;
    this.#sql.exec('UPDATE copy_requests SET state=?,lease_hash=NULL,lease_until=0,row_revision=?,result_json=? WHERE actor=? AND op_key=?', state, String(BigInt(row.row_revision) + 1n), reason, row.actor, row.op_key);
    this.#sql.exec('DELETE FROM content_names WHERE game_id=?', row.game_id);
    this.#sql.exec("UPDATE copy_objects SET state='abandoned' WHERE game_id=?", row.game_id);
  }
  // 已無執行中請求的舊操作：pending 超過寬限期（從未 claim，例如分頁關了）或 running 而租約已過。
  // 仍持租約的執行中請求不動它：它會在各自的 #lease 檢查裡失敗或成功。
  #abandonStaleInTxn(actor) {
    const now = Date.now();
    for (const row of this.#sql.exec("SELECT * FROM copy_requests WHERE actor=? AND state IN ('pending','running')", actor.id).toArray()) {
      const dead = row.state === 'running' ? Number(row.lease_until) <= now : Date.parse(row.created_at) <= now - STALE_PENDING_MS;
      if (dead) this.#abandonInTxn(row, 'failed', 'COPY_INTERRUPTED');
    }
  }
  // 執行失敗（來源變更、租約失效、物件衝突…）：立刻收回，使用者可用同一個名稱重試。
  #abandonFailed(cap, error) {
    try {
      const known = this.#caps.get(cap);
      if (!known) return;
      const code = typeof error?.code === 'string' && /^[A-Z][A-Z0-9_]{2,63}$/.test(error.code) ? error.code : 'COPY_FAILED';
      this.#storage.transactionSync(() => {
        const row = this.#one('SELECT * FROM copy_requests WHERE actor=? AND op_key=?', known.actor.id, known.operationKey);
        // 只收回自己這次 lease 那份：別人已重新 claim 或已 commit 的不動。
        if (!row || row.state !== 'running' || row.generation !== known.generation || row.lease_hash !== known.leaseHash) return;
        this.#abandonInTxn(row, 'failed', code, error?.detail);
      });
    } catch { /* 收回失敗不得掩蓋原始錯誤；仍有 reserve 前的 stale 清掃兵底 */ }
  }
  reserve(tokenHash, operationKey, input) {
    const actor = this.#actor(tokenHash), values = request(input); key(operationKey);
    const source = this.#creationSource(tokenHash, values.registryId), definition = this.#catalog.definition();
    if (definition.profileRevision !== FIXED_COPY_PROFILE) fail(409, 'COPY_SOURCE_CHANGED');
    const requestDigest = profile => hash(Buffer.from(text({ values, source, profile })));
    const digest = requestDigest(this.#profileRevision);
    return this.#storage.transactionSync(() => {
      this.#actor(tokenHash, actor); const old = this.#one('SELECT * FROM copy_requests WHERE actor=? AND op_key=?', actor.id, operationKey);
      if (old) { const originOnly = {registryId: values.registryId, definitionDigest: old.definition_digest, rootDigest: old.catalog_root};
        if (old.request_digest !== requestDigest(old.profile_revision) && old.request_digest !== hash(Buffer.from(text({ values, source: originOnly, profile: old.profile_revision })))) fail(409, 'IDEMPOTENCY_CONFLICT'); this.#row(actor, operationKey); this.#source(tokenHash, old); return this.#summary(old); }
      // 上一次沒跑完的複製不得佔住名稱：先收回已無執行中請求的舊操作，再檢查名稱。
      this.#abandonStaleInTxn(actor);
      // 單複製門（僅完整複製）：已有在世基準時拒絕新預留，重拷前須先刪除舊遊戲。
      this.#assertSingleton(tokenHash, actor);
      if (this.#one('SELECT op_key FROM content_operations WHERE actor=? AND op_key=?', actor.id, operationKey) || this.#one('SELECT op_key FROM content_reservations WHERE actor=? AND op_key=?', actor.id, operationKey)) fail(409, 'IDEMPOTENCY_CONFLICT');
      this.#games.assertNameAvailableInTxn(tokenHash, values.metadata.name);
      const id = crypto.randomUUID(); if (this.#one('SELECT game_id FROM content_used_ids WHERE game_id=?', id)) fail(409, 'GAME_ID_USED');
      this.#sql.exec('INSERT INTO content_reservations VALUES(?,?,?,?,?,?)', actor.id, operationKey, 'create', 'new', digest, actor.epoch);
      this.#sql.exec('INSERT INTO content_names VALUES(?,?,?)', actor.id, values.metadata.name, id);
      // Web product decision 2026-10-31: per-owner game quota, checked inside the
      // same transaction as the reservation so concurrent creates cannot exceed it.
      if (this.#gameLimit > 0) {
        const owned = this.#sql.exec('SELECT COUNT(*) AS n FROM content_games WHERE owner_id=?', actor.id).toArray()[0];
        if (owned && owned.n >= this.#gameLimit) fail(429, 'GAME_QUOTA_EXCEEDED');
      }
      this.#sql.exec("INSERT INTO copy_requests VALUES(?,?,?,?,?,?,?,?,?,?,'pending',0,NULL,0,'1',?,NULL)", actor.id, operationKey, digest, actor.epoch, id, values.registryId, source.definitionDigest, source.rootDigest, this.#profileRevision, text(values.metadata), new Date().toISOString());
      return this.#summary(this.#row(actor, operationKey));
    });
  }
  query(tokenHash, operationKey) { const actor = this.#actor(tokenHash), row = this.#row(actor, operationKey); this.#source(tokenHash, row); if (row.state === 'committed') return this.#result(tokenHash, row); return this.#summary(row); }
  #result(tokenHash, row) {
    const result = parsed(row.result_json), origin = this.#one('SELECT * FROM copy_origins WHERE game_id=?', row.game_id), snapshot = this.#games.snapshotReference(tokenHash, row.game_id, '1');
    if (!origin || typeof origin.baseline_digest !== 'string') fail(503, 'COPY_RECEIPT_CORRUPT');
    // The original four identity fields remain exact; conversion is an optional
    // presentation receipt, not another source identity or publication authority.
    const { chapterConversion, ...identity } = result ?? {};
    if (text(identity) !== text({ gameId: row.game_id, draftRevision: '1', sourceDigest: snapshot.sourceDigest, baselineDigest: origin.baseline_digest }) || origin?.source_digest !== snapshot.sourceDigest || origin.registry_id !== row.registry_id || origin.catalog_root !== row.catalog_root || origin.profile_revision !== row.profile_revision || origin.definition_digest !== row.definition_digest) fail(503, 'COPY_RECEIPT_CORRUPT');
    if (chapterConversion !== undefined && (chapterConversion?.version !== 1 || !Array.isArray(chapterConversion.labels) || !Array.isArray(chapterConversion.capitals) ||
        !chapterConversion.labels.every(value => typeof value?.chapterId === 'string' && typeof value.sourceName === 'string' &&
          (value.sourceNumber === null || typeof value.sourceNumber === 'string') && typeof value.number === 'string' && typeof value.name === 'string') ||
        !chapterConversion.capitals.every(value => typeof value?.chapterId === 'string' && typeof value.cityName === 'string' &&
          Number.isInteger(value.cityIdx) && (value.before === null || Number.isInteger(value.before)) && Number.isInteger(value.after)))) fail(503, 'COPY_RECEIPT_CORRUPT');
    return result;
  }
  claim(tokenHash, operationKey, expectedRevision) {
    const actor = this.#actor(tokenHash); return this.#storage.transactionSync(() => {
      const row = this.#row(actor, operationKey); this.#source(tokenHash, row);
      if (row.profile_revision !== this.#profileRevision) fail(409, 'COPY_PROFILE_CHANGED');
      if (typeof expectedRevision !== 'string' || expectedRevision !== row.row_revision) fail(409, 'COPY_CHANGED');
      if (!(row.state === 'pending' || row.state === 'running' && row.lease_until <= Date.now())) fail(409, 'COPY_NOT_CLAIMABLE');
      const nonce = new Uint8Array(32); crypto.getRandomValues(nonce); const leaseHash = hash(nonce), generation = row.generation + 1;
      this.#sql.exec("UPDATE copy_requests SET state='running',generation=?,lease_hash=?,lease_until=?,row_revision=? WHERE actor=? AND op_key=?", generation, leaseHash, Date.now() + this.#leaseMs, String(BigInt(row.row_revision) + 1n), actor.id, operationKey);
      const cap = Object.freeze({}); this.#caps.set(cap, { actor, operationKey, generation, leaseHash }); return cap;
    });
  }
  #lease(tokenHash, cap) { const known = this.#caps.get(cap); if (!known) fail(403, 'COPY_LEASE_REQUIRED'); const actor = this.#actor(tokenHash, known.actor), row = this.#row(actor, known.operationKey); if (row.state !== 'running' || row.generation !== known.generation || row.lease_hash !== known.leaseHash || row.lease_until <= Date.now()) fail(409, 'COPY_LEASE_LOST'); this.#source(tokenHash, row); if (row.profile_revision !== this.#profileRevision) fail(409, 'COPY_PROFILE_CHANGED'); return { actor, row }; }
  resolveAllocation(tokenHash, cap) { const { actor, row } = this.#lease(tokenHash, cap); return Object.freeze({ gameId: row.game_id, ownerId: actor.id, epoch: actor.epoch }); }
  heartbeat(tokenHash, cap) { return this.#storage.transactionSync(() => { const { actor, row } = this.#lease(tokenHash, cap); this.#sql.exec('UPDATE copy_requests SET lease_until=?,row_revision=? WHERE actor=? AND op_key=?', Date.now() + this.#leaseMs, String(BigInt(row.row_revision) + 1n), actor.id, row.op_key); return this.#summary(this.#row(actor, row.op_key)); }); }
  cancel(tokenHash, operationKey, expectedRevision) { const actor = this.#actor(tokenHash); return this.#storage.transactionSync(() => { key(operationKey); const row = this.#one('SELECT * FROM copy_requests WHERE actor=? AND op_key=?', actor.id, operationKey); if (!row || row.profile_revision !== this.#profileRevision || row.row_revision !== expectedRevision || !['pending', 'running'].includes(row.state)) fail(409, 'COPY_CHANGED'); this.#sql.exec("UPDATE copy_requests SET state='canceled',lease_hash=NULL,lease_until=0,row_revision=? WHERE actor=? AND op_key=?", String(BigInt(row.row_revision) + 1n), actor.id, operationKey); this.#sql.exec('DELETE FROM content_names WHERE game_id=?', row.game_id); this.#sql.exec("UPDATE copy_objects SET state='abandoned' WHERE game_id=?", row.game_id); return this.#summary(this.#one('SELECT * FROM copy_requests WHERE actor=? AND op_key=?', actor.id, operationKey)); }); }
  async #put(tokenHash, cap, allocation, bytes) {
    const digest = hash(bytes); this.#storage.transactionSync(() => { const { row } = this.#lease(tokenHash, cap), old = this.#one('SELECT * FROM copy_objects WHERE game_id=? AND sha256=?', row.game_id, digest); if (old && old.byte_length !== bytes.length) fail(503, 'COPY_OBJECT_CONFLICT'); this.#sql.exec("INSERT OR IGNORE INTO copy_objects VALUES(?,?,?,'intent')", row.game_id, digest, bytes.length); });
    const stored = await this.#blobs.putImmutable(tokenHash, { gameId: allocation.gameId, allocation, bytes });
    this.#storage.transactionSync(() => { this.#lease(tokenHash, cap); this.#sql.exec("UPDATE copy_objects SET state='verified' WHERE game_id=? AND sha256=?", allocation.gameId, digest); });
    return { sha256: stored.sha256, byteLength: stored.byteLength };
  }
  async #write(tokenHash, cap, allocation, game) {
    const chunks = [], parts = encodeSourceChunks(game), h = createHash('sha256'); let length = 0;
    for (const part of parts) { h.update(part); length += part.length; chunks.push(await this.#put(tokenHash, cap, allocation, part)); }
    const index = { schema: 'dragon-game-source-index-1', gameId: game.gameId, sourceDigest: h.digest('hex'), sourceByteLength: length, chunks, dependencies: [] };
    return this.#put(tokenHash, cap, allocation, Buffer.concat(encodeSourceChunks(index)));
  }
  async execute(tokenHash, cap) {
    this.#lease(tokenHash, cap); if (this.#executing.has(cap)) fail(409, 'COPY_ALREADY_RUNNING'); this.#executing.add(cap);
    try { return await this.#execute(tokenHash, cap); }
    catch (error) { this.#abandonFailed(cap, error); throw error; }
    finally { this.#executing.delete(cap); }
  }
  async #execute(tokenHash, cap) {
    const { actor, row } = this.#lease(tokenHash, cap), allocation = this.#games.recoverGameId(tokenHash, cap);
    // One detached snapshot per execution, before any await. A committed retry
    // returns its existing receipt; a failed execution never installs a copy.
    const mapSnapshot = this.#captureBaseMap();
    const blank = row.profile_revision === FIXED_TEMPLATE_PROFILE && this.#loadBlankBaseline?.load;
    const source = blank ? null : await this.#catalog.loadFull(tokenHash, row.registry_id);
    const checkSource = () => { if (source) this.#catalog.assertCapture(tokenHash, source); };
    this.#lease(tokenHash, cap); checkSource();
    let record = 0; const profile = new FixedCopyProfile({ profileRevision: row.profile_revision, loadCopy: blank || this.#createCopyLoader({ kind: row.profile_revision === FIXED_TEMPLATE_PROFILE ? 'minimal' : 'full', readWeb: source.readWeb, allocateEntityId: () => row.game_id + ':source-record:' + ++record }) });
    const captured = await profile.capture({ gameId: row.game_id, ownerId: actor.id }); this.#lease(tokenHash, cap); checkSource();
    const candidate = { ...captured.game, metadata: parsed(row.metadata_json) }; profile.verify(captured.capability, candidate);
    const chapterData = initializeCopyChapters(initializeCopyGenerals(candidate));
    const baseline = await this.#write(tokenHash, cap, allocation, captured.game), saved = await this.#write(tokenHash, cap, allocation, candidate);
    const baselineProof = await this.#verifier.verify(tokenHash, { gameId: row.game_id, allocation, metadata: captured.game.metadata, source: baseline });
    if (profile.verify(captured.capability, baselineProof.game).sourceDigest !== captured.baselineDigest) fail(422, 'COPY_BASELINE_PROOF');
    const checked = await this.#verifier.verify(tokenHash, { gameId: row.game_id, allocation, metadata: candidate.metadata, source: saved }), proof = profile.verify(captured.capability, checked.game);
    this.#lease(tokenHash, cap); checkSource();
    // 冻结 baseline/profile 不变；当前工作台 copy 在同一创建事务中安装规范化主表。
    const copyData = instantiateSystemBaseMap(chapterData, mapSnapshot, hash);
    // 只在新遊戲副本補入來源身份；不反向刷新系統模板。
    overlayBaseCityIdentity(copyData, chapterData, { copyPictures: row.profile_revision === FIXED_COPY_PROFILE });
    // 并发双拷以先提交者为准：后执行者在重资产写入前再确认一次基准归属。
    if (row.profile_revision === FIXED_COPY_PROFILE) {
      const other = this.blessed(tokenHash);
      if (other && other.gameId !== row.game_id) fail(409, 'COPY_SINGLETON_EXISTS');
      try { assertSystemBaseCities(copyData.cities); }
      catch { fail(422, 'COPY_BASE_CITIES'); }
    }
    const prepared = await this.#games.prepareSnapshot(tokenHash, { gameId: row.game_id, draftRevision: '1', metadata: candidate.metadata, source: saved, allocation }); this.#lease(tokenHash, cap);
    this.#games.transaction(tokenHash, { key: row.op_key, method: 'create', target: 'new', digest: row.request_digest }, tx => {
      const now = this.#lease(tokenHash, cap); checkSource();
      const pending = this.#one("SELECT sha256 FROM copy_objects WHERE game_id=? AND state<>'verified'", row.game_id); if (pending) fail(503, 'COPY_OBJECT_NOT_VERIFIED');
      const result = tx.create(allocation, prepared);
      const seed=this.#copies.seedFromGame(tokenHash, row.game_id, copyData);
      if(this.#chapterWorlds)this.#copies.changeChapterWorld(tokenHash,row.game_id,seed.copyDigest,{op:'convert'});
      this.#sql.exec('INSERT INTO copy_origins VALUES(?,?,?,?,?,?,?,?,?,?)', row.game_id, row.registry_id, row.definition_digest, row.catalog_root, row.profile_revision, baseline.sha256, baseline.byteLength, captured.baselineDigest, proof.sourceDigest, checked.dependencyDigest);
      const receipt = { gameId: row.game_id, draftRevision: '1', sourceDigest: proof.sourceDigest, baselineDigest: captured.baselineDigest,
        chapterConversion: copyData.chapterConversion };
      this.#sql.exec("UPDATE copy_objects SET state='committed' WHERE game_id=?", row.game_id);
      this.#sql.exec("UPDATE copy_requests SET state='committed',lease_hash=NULL,lease_until=0,row_revision=?,result_json=? WHERE actor=? AND op_key=?", String(BigInt(now.row.row_revision) + 1n), text(receipt), actor.id, row.op_key);
      return result;
    });
    return this.query(tokenHash, row.op_key);
  }
}
