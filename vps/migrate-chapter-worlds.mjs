// Operator-only, after a verified backup. CAS a single author copy; never issue a review ticket or change its listing.
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {convertSharedChapterWorlds,materializeChapterWorld} from '../server/chapterworldsource.js';
const [path,gameId,ordinal,before,after,mode]=process.argv.slice(2);
assert.ok(path && /^[0-9a-f-]{36}$/.test(gameId) && /^1\.\d+$/.test(ordinal) && [before,after].every(h=>/^[a-f0-9]{64}$/.test(h)) && ['--check','--apply'].includes(mode));
const sha=t=>createHash('sha256').update(t).digest('hex'),db=new DatabaseSync(path,{readOnly:mode==='--check'});
try{
  db.exec(mode==='--check'?'BEGIN':'BEGIN IMMEDIATE');
  const r=db.prepare('SELECT c.data_json,c.copy_digest,g.listed,r.ordinal,p.state,p.validation_digest FROM game_copies c JOIN content_games g USING(game_id) JOIN content_releases r ON r.game_id=g.game_id AND r.release_id=g.current_release_id JOIN publish_slots p ON p.game_id=c.game_id WHERE c.game_id=?').get(gameId);
  assert.deepEqual([r.listed,r.ordinal,r.state,r.copy_digest,r.validation_digest,sha(r.data_json)],[1,ordinal,'approved',before,before,before]);
  const source=JSON.parse(r.data_json);assert.equal(source.gameId,gameId);const {manifest,records}=convertSharedChapterWorlds(source),text=JSON.stringify(manifest);assert.equal(sha(text),after);
  for(const id of source.chapterOrder)assert.deepEqual(materializeChapterWorld(manifest,id,records),{...source,chapterOrder:[id],chapters:{[id]:source.chapters[id]}});
  if(mode==='--apply'){
    assert.equal(db.prepare('SELECT count(*) AS n FROM chapter_world_records WHERE game_id=?').get(gameId).n,0);
    for(const [digest,json] of records)db.prepare('INSERT INTO chapter_world_records(game_id,digest,world_json) VALUES(?,?,?)').run(gameId,digest,json);
    assert.equal(db.prepare('UPDATE game_copies SET data_json=?,copy_digest=?,updated_at=? WHERE game_id=? AND copy_digest=?').run(text,after,new Date().toISOString(),gameId,before).changes,1);
    db.prepare('DELETE FROM copy_validations WHERE game_id=?').run(gameId);
    assert.equal(db.prepare("UPDATE publish_slots SET ticket=NULL,validation_digest=NULL,state='empty' WHERE game_id=? AND state='approved'").run(gameId).changes,1);
    assert.equal(sha(db.prepare('SELECT data_json FROM game_copies WHERE game_id=?').get(gameId).data_json),after);
  }
  db.exec('COMMIT');console.log(JSON.stringify({mode,gameId,ordinal,before,after,chapters:source.chapterOrder.length,worlds:records.size}));
}finally{db.close();}
