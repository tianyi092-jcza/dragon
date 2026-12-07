// 單機版設定：目前只有伺服器位址（M5 的設定頁面會讀寫同一組鍵）。
// 預設官方 HTTPS；允許 http 但由呼叫端顯示警告，不靜默降級。
import { nowISO, stateValue, setStateValue } from './db.mjs';
import { normalizeServerUrl } from '../net/packageclient.mjs';

export const DEFAULT_SERVER = 'https://dragon.720108.xyz';
const KEY = 'server.baseUrl';

export function readServerUrl(db) {
  const stored = stateValue(db, KEY);
  if (stored === null) return { base: DEFAULT_SERVER, insecure: false, source: 'default' };
  const { base, insecure } = normalizeServerUrl(stored);
  return { base, insecure, source: 'settings' };
}

export function writeServerUrl(db, value) {
  const { base, insecure } = normalizeServerUrl(value);
  setStateValue(db, KEY, base);
  setStateValue(db, `${KEY}.updatedAt`, nowISO());
  return { base, insecure, source: 'settings' };
}
