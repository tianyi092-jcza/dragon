// 服務端包客戶端（全部在主進程跑）。端點契約（已拍板）：
//   GET <base>/play-api/v1/engine            引擎清單（M4 用）
//   GET <base>/play-api/v1/package?game=<id> 整包 .wolongpack
//   GET <base>/play-api/v1/object?sha256=<hex> 單一物件，僅清單白名單內
// 不簽章、不做准入票；信任邊界是「逐 blob 驗 sha256」，由 importPack 負責。
import { createHash } from 'node:crypto';

const MAX_PACKAGE_BYTES = 512 * 1024 * 1024;
const MAX_OBJECT_BYTES = 64 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 32 * 1024 * 1024;

const digestPattern = /^[a-f0-9]{64}$/;
const sha256Of = bytes => createHash('sha256').update(bytes).digest('hex');

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
const isLoopback = hostname => LOOPBACK.has(hostname) || /^127\./.test(hostname);

/** 伺服器位址正規化：只保留協定＋主機＋前綴路徑，拒絕查詢字串與片段。
 *  明文 http 只給本機自架用；遠端一律 https，避免中間人替換引擎／內容。 */
export function normalizeServerUrl(value) {
  let parsed;
  try { parsed = new URL(value); } catch { throw new Error('伺服器位址格式不正確'); }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('伺服器位址必須是 http 或 https');
  if (parsed.search || parsed.hash) throw new Error('伺服器位址不可包含查詢字串或片段');
  if (parsed.username || parsed.password) throw new Error('伺服器位址不可包含帳號密碼');
  if (parsed.protocol === 'http:' && !isLoopback(parsed.hostname)) throw new Error('http 只允許本機位址（localhost／127.0.0.1），遠端請用 https');
  const base = parsed.href.replace(/\/+$/, '');
  return { base, insecure: parsed.protocol === 'http:' };
}

export function createPackageClient({ baseUrl, fetch: transport = globalThis.fetch, timeoutMs = 120000 }) {
  const { base, insecure } = normalizeServerUrl(baseUrl);
  if (typeof transport !== 'function') throw new TypeError('fetch required');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 600000) throw new TypeError('bounded timeout required');

  // 重定向後複查：最終回應必須仍落在同一個 origin（協定＋主機＋埠），
  // 否則 https→http 或跨主機的重定向就能把信任邊界搬走。
  function assertSameOrigin(url) {
    let final;
    try { final = new URL(url); } catch { throw new Error('伺服器回應位址無法解析'); }
    if (final.origin !== new URL(base).origin) throw new Error(`伺服器重定向到其他來源（${final.origin}），已拒絕`);
  }

  async function read(url, maxBytes, label) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await transport(url, { signal: controller.signal, redirect: 'follow', cache: 'no-store' });
      assertSameOrigin(response.url);
      if (!response.ok) throw new Error(`${label} 失敗（HTTP ${response.status}）`);
      const declared = Number(response.headers.get('content-length'));
      if (Number.isFinite(declared) && declared > maxBytes) throw new Error(`${label} 超過大小上限`);
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.length === 0) throw new Error(`${label} 內容為空`);
      if (bytes.length > maxBytes) throw new Error(`${label} 超過大小上限`);
      return { bytes, headers: response.headers };
    } finally {
      clearTimeout(timer);
    }
  }

  // 逐塊讀取（只給整包用）：設定頁要顯示真實進度，不能等下載完才動。
  async function readStream(url, maxBytes, label, onProgress) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await transport(url, { signal: controller.signal, redirect: 'follow', cache: 'no-store' });
      assertSameOrigin(response.url);
      if (!response.ok) throw new Error(`${label} 失敗（HTTP ${response.status}）`);
      const declared = Number(response.headers.get('content-length'));
      if (Number.isFinite(declared) && declared > maxBytes) throw new Error(`${label} 超過大小上限`);
      if (!response.body) {
        const bytes = new Uint8Array(await response.arrayBuffer());
        if (bytes.length === 0) throw new Error(`${label} 內容為空`);
        onProgress?.(bytes.length, Number.isFinite(declared) ? declared : null);
        return bytes;
      }
      const chunks = [];
      let received = 0;
      for await (const chunk of response.body) {
        received += chunk.length;
        if (received > maxBytes) throw new Error(`${label} 超過大小上限`);
        chunks.push(chunk);
        onProgress?.(received, Number.isFinite(declared) ? declared : null);
      }
      if (received === 0) throw new Error(`${label} 內容為空`);
      const bytes = new Uint8Array(received);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      return bytes;
    } finally {
      clearTimeout(timer);
    }
  }

  return Object.freeze({
    base,
    insecure,
    /** 引擎清單 = dist/static-release.json 的原始位元組；digest 由客戶端自己算，不信伺服器宣告。 */
    async engineManifest() {
      const { bytes, headers } = await read(`${base}/play-api/v1/engine`, MAX_MANIFEST_BYTES, '引擎清單');
      return { bytes, digest: sha256Of(bytes), publishedAt: headers.get('x-wolong-published-at') ?? null };
    },
    /** 整包下載：先寫到呼叫端給的暫存檔，再交給 importPack 驗摘要入庫。 */
    async packageBytes(gameId, { onProgress = null } = {}) {
      if (typeof gameId !== 'string' || gameId.length === 0) throw new TypeError('gameId required');
      const url = `${base}/play-api/v1/package?game=${encodeURIComponent(gameId)}`;
      if (onProgress === null) return (await read(url, MAX_PACKAGE_BYTES, '遊戲包下載')).bytes;
      return readStream(url, MAX_PACKAGE_BYTES, '遊戲包下載', onProgress);
    },
    /** 單一引擎物件：只接受 64 位 hex；白名單由呼叫端（清單）先過濾。 */
    async object(sha256) {
      if (typeof sha256 !== 'string' || !digestPattern.test(sha256)) throw new TypeError('sha256 required');
      return (await read(`${base}/play-api/v1/object?sha256=${sha256}`, MAX_OBJECT_BYTES, '引擎物件下載')).bytes;
    },
  });
}
