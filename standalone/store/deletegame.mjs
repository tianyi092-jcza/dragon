// 刪除本機遊戲包（設定頁「遊戲列表」的列操作）。
// 語意：一款遊戲在本機的所有痕跡一起消失——發佈、章節、資源、存檔、武將修改；
// 引擎樹（program/program_file）與其他遊戲共用的 blob 不受影響，只回收沒人再引用的 blob。
import { bumpContentState } from './content.mjs';
import { logImport, transaction } from './db.mjs';

/** 回傳刪掉的列數，供設定頁顯示。 */
export function deleteGame(db, gameId) {
  if (typeof gameId !== 'string' || gameId.length === 0) throw new TypeError('gameId required');
  const game = db.prepare('SELECT name FROM game WHERE game_id = ?').get(gameId);
  if (!game) throw new Error(`本機沒有這款遊戲：${gameId}`);
  let counts;
  transaction(db, () => {
    counts = {
      saves: db.prepare('DELETE FROM save_record WHERE game_id = ?').run(gameId).changes,
      catalogs: db.prepare('DELETE FROM save_catalog WHERE game_id = ?').run(gameId).changes,
      overrides: db.prepare('DELETE FROM general_override WHERE game_id = ?').run(gameId).changes,
      chapters: db.prepare('DELETE FROM release_chapter WHERE game_id = ?').run(gameId).changes,
      resources: db.prepare('DELETE FROM release_resource WHERE game_id = ?').run(gameId).changes,
      releases: db.prepare('DELETE FROM release WHERE game_id = ?').run(gameId).changes,
      games: db.prepare('DELETE FROM game WHERE game_id = ?').run(gameId).changes,
    };
    // blob 是跨遊戲／引擎共用的：只有「發布與引擎都不再引用」的才回收。
    counts.blobs = db.prepare(`DELETE FROM object
      WHERE sha256 NOT IN (SELECT sha256 FROM release_resource)
        AND sha256 NOT IN (SELECT sha256 FROM program_file)`).run().changes;
    logImport(db, { kind: 'game-deleted', subject: gameId, digest: null, detail: { name: game.name, ...counts } });
    bumpContentState(db);
  });
  return { gameId, name: game.name, ...counts };
}
