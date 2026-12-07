// 程式樹（引擎）讀取。M0 直接讀磁碟的 dist/；M1 改由 SQLite program_file 提供，
// 對外介面保持 read(relativePath) -> Uint8Array | null，呼叫端不需知道儲存介質。
import { readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';

const TYPES = Object.freeze({
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.bin': 'application/octet-stream',
});

export const contentType = path => TYPES[path.slice(path.lastIndexOf('.')).toLowerCase()] ?? 'application/octet-stream';

export function resolveProgramDir({ isPackaged, execPath, appPath, env = process.env }) {
  if (env.WOLONG_PROGRAM_DIR) return resolve(env.WOLONG_PROGRAM_DIR);
  return isPackaged ? join(dirname(execPath), 'program') : resolve(appPath, '..', 'dist');
}

/** 只讀唯讀樹：路徑必須落在根內，缺失回 null（由呼叫端決定 404 形狀）。 */
export function createDiskProgramTree(root) {
  const base = resolve(root);
  if (!statSync(base).isDirectory()) throw new Error(`program tree missing: ${base}`);
  return Object.freeze({
    root: base,
    read(relativePath) {
      const target = resolve(base, '.' + sep + relativePath);
      if (target !== base && !target.startsWith(base + sep)) return null;
      try {
        return new Uint8Array(readFileSync(target));
      } catch (error) {
        if (['ENOENT', 'EISDIR', 'ENOTDIR'].includes(error?.code)) return null;
        throw error;
      }
    },
  });
}
