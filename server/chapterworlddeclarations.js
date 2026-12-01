// Independent, frozen deletion inventory for the game's immutable chapter world payloads.
const table = 'chapter_world_records', index = 'sqlite_autoindex_chapter_world_records_1';
export const CHAPTER_WORLD_LAYOUTS = { [table]: [[0,'game_id','TEXT',1,null,1,0],[1,'digest','TEXT',1,null,2,0],[2,'world_json','TEXT',1,null,0,0]] };
export const CHAPTER_WORLD_KEY = { table, index, columns: ['game_id','digest'] };
export function withChapterWorldDefinitions(base) {
  const compare = (a,b) => a < b ? -1 : a > b ? 1 : 0;
  return { ...base, objects: [...base.objects, ['index',index,table,null], ['table',table,table,'CREATE TABLE chapter_world_records (game_id TEXT NOT NULL, digest TEXT NOT NULL, world_json TEXT NOT NULL, PRIMARY KEY(game_id,digest))']].sort((a,b) => compare(a[0],b[0]) || compare(a[1],b[1])),
    fk: { ...base.fk, [table]: [] }, indexList: { ...base.indexList, [table]: [[0,index,1,'pk',0]] },
    indexInfo: { ...base.indexInfo, [index]: [[0,0,'game_id',0,'BINARY',1],[1,1,'digest',0,'BINARY',1],[2,-1,null,0,'BINARY',0]] } };
}
