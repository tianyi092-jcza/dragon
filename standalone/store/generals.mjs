// 武將覆蓋層：改的是「遊戲武將檔案」而不是存檔，鍵 = (gameId, generalId)，只影響之後的新開局。
// 原值仍在不可變的章節 blob 裡，因此「恢復原始檔案」就是刪掉覆蓋行，不需要備份。
import { nowISO } from './db.mjs';

const FIELDS = ['force', 'lead', 'politics', 'siege', 'field', 'naval'];
const LIMITS = { force: 255, lead: 255, politics: 255, siege: 15, field: 15, naval: 15 };

function chapterBytes(db, gameId) {
  const release = db.prepare('SELECT release_id FROM release WHERE game_id = ?').get(gameId);
  if (release === undefined) throw new Error(`沒有已安裝的發佈：${gameId}`);
  // 章節文件有兩種 role 形狀：舊式 `chapter:<id>` 與 v2 逐章索引的 `chapter:<id>:chapter:<id>`；
  // `chapter:<id>:asset:...`／`chapter:<id>:manifest` 是同章的資源與清單，不能當 JSON 解析。
  return db.prepare(`SELECT o.bytes FROM release_resource r JOIN object o ON o.sha256 = r.sha256
    WHERE r.game_id = ? AND r.release_id = ?
      AND ((r.role LIKE 'chapter:%' AND r.role NOT LIKE 'chapter:%:%') OR r.role LIKE 'chapter:%:chapter:%')
    ORDER BY r.role`).all(gameId, release.release_id)
    .map(row => new Uint8Array(row.bytes));
}

/** 遊戲層級的武將清單：跨章節取 generalId 聯集（能力以首次出現的章節為顯示值）。 */
export function readGeneralArchive(db, gameId) {
  const seen = new Map();
  for (const bytes of chapterBytes(db, gameId)) {
    const chapter = JSON.parse(new TextDecoder().decode(bytes));
    const generals = Array.isArray(chapter.generals) ? chapter.generals : [];
    for (const record of generals) {
      if (!record || typeof record.generalId !== 'string') continue;
      const entry = seen.get(record.generalId);
      if (entry === undefined) {
        seen.set(record.generalId, { generalId: record.generalId, name: record.name ?? '', portrait: record.portraitKey ?? null,
          ability: { ...record.ability }, attr: record.attr ?? null, chapters: 1 });
      } else entry.chapters += 1;
    }
  }
  return [...seen.values()].sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0));
}

export function listOverrides(db, gameId) {
  return db.prepare('SELECT general_id, force, lead, politics, siege, field, naval, updated_at FROM general_override WHERE game_id = ? ORDER BY general_id')
    .all(gameId).map(row => ({ generalId: row.general_id, ability: { force: row.force, lead: row.lead, politics: row.politics,
      siege: row.siege, field: row.field, naval: row.naval }, updatedAt: row.updated_at }));
}

/** 給引擎用的精簡形式：generalId → 六項能力。 */
export function overrideMap(db, gameId) {
  const map = {};
  for (const row of listOverrides(db, gameId)) map[row.generalId] = row.ability;
  return map;
}

function validated(ability) {
  if (ability === null || typeof ability !== 'object') throw new Error('缺少能力值');
  const out = {};
  for (const field of FIELDS) {
    const value = ability[field];
    if (!Number.isSafeInteger(value) || value < 0 || value > LIMITS[field]) throw new Error(`${field} 必須是 0..${LIMITS[field]} 的整數`);
    out[field] = value;
  }
  return out;
}

export function saveOverride(db, { gameId, generalId, ability }) {
  if (typeof generalId !== 'string' || generalId.length === 0) throw new Error('缺少 generalId');
  const value = validated(ability);
  db.prepare(`INSERT INTO general_override(game_id, general_id, force, lead, politics, siege, field, naval, updated_at)
    VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(game_id, general_id) DO UPDATE SET force = excluded.force, lead = excluded.lead, politics = excluded.politics,
      siege = excluded.siege, field = excluded.field, naval = excluded.naval, updated_at = excluded.updated_at`)
    .run(gameId, generalId, value.force, value.lead, value.politics, value.siege, value.field, value.naval, nowISO());
  return { gameId, generalId, ability: value };
}

export function resetOverride(db, { gameId, generalId }) {
  const removed = db.prepare('DELETE FROM general_override WHERE game_id = ? AND general_id = ?').run(gameId, generalId).changes;
  return { gameId, generalId, removed };
}
