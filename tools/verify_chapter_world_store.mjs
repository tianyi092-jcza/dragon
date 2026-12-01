// 唯讀匯入 dev 樣本；所有寫入只在獨占的系統臨時 SQLite，關庫重開再驗。
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { openStorage } from '../vps/sqlite-port.mjs';
import { GameCopyStore } from '../server/gamecopy.js';
const [id] = process.argv.slice(2); assert.match(id, /^[\da-f-]{36}$/);
const dev = new DatabaseSync('.dragon-analysis/basemaps-dev-store/editor.sqlite', { readOnly: true });
let source;
try { source = JSON.parse(dev.prepare('SELECT data_json FROM game_copies WHERE game_id=?').get(id).data_json); } finally { dev.close(); }
const dir = mkdtempSync(join(tmpdir(),'dragon-world-store-')), path = join(dir,'test.sqlite'), gameId = randomUUID();
let db, store;
function open() {
  db = openStorage(path); db.sql.exec('CREATE TABLE IF NOT EXISTS content_games (game_id TEXT PRIMARY KEY, owner_id TEXT NOT NULL)');
  store = new GameCopyStore({ storage: db, principal: tok => ({id:tok}), games:{assertNotDeleting(){},listOwn:()=>[{gameId}]} });
}
try {
  open(); db.sql.exec('INSERT INTO content_games VALUES(?,?)', gameId, 'owner');
  store.ensureFromGame('owner', gameId, source);
  const read = () => store.read('owner',gameId), world = id => store.readChapterWorld('owner',gameId,id);
  const run = command => store.changeChapterWorld('owner',gameId,read().copyDigest,command);
  const [first,second] = source.chapterOrder, city = Object.values(source.cities)[0];
  const old = read().copyDigest;
  run({op:'convert'});
  assert.throws(() => store.changeChapterWorld('owner',gameId,old,{op:'delete',chapterId:first}), /COPY_CHANGED/);
  assert.throws(() => store.changeChapterWorld('other',gameId,read().copyDigest,{op:'delete',chapterId:first}), /GAME_NOT_FOUND/);
  const rename = {op:'rename-city', chapterId:first, cityId:city.cityId, name:'本章城'};
  const before = read().copyDigest;
  db.sql.exec("CREATE TRIGGER rollback_probe BEFORE UPDATE ON game_copies BEGIN SELECT RAISE(ABORT,'probe'); END");
  const create = {op:'create-city', chapterId:first, city:{name:'章槽測試',numbers:{type:city.type},battleMapId:city.battleMapId,troops_cap:32}};
  assert.throws(() => run(create), /probe/); db.sql.exec('DROP TRIGGER rollback_probe');
  const count = () => db.sql.exec('SELECT count(*) AS n FROM chapter_world_records').toArray()[0].n;
  assert.equal(read().copyDigest,before); assert.equal(count(),1);
  run(rename);
  const paint = {op:'paint',chapterId:first,edits:[{op:'cell-paint',tile:12,points:[{x:source.map.bounds.minX,y:source.map.bounds.minY}]}]};
  run(paint); const changedMap = world(first).map; assert.notDeepEqual(changedMap,source.map);
  const {issuedCityId} = run(create);
  const copied = run({op:'copy',chapterId:first}).chapterId;
  const blank = run({op:'create',number:'測新',name:'測新',start:{era:'ad',year:222,month:1,day:1}}).chapterId;
  db.close(); open();
  assert.deepEqual(world(second).chapters[second],source.chapters[second]);
  for (const chapterId of [first,copied]) {
    const view = world(chapterId);
    assert.equal(view.compatibility.slotBindings.cities[issuedCityId], view.cities[issuedCityId].runtimeSlot);
    assert.deepEqual(view.map,changedMap);
    assert.equal(world(chapterId).cities[city.cityId].name,'本章城');
    assert.equal(world(chapterId).chapters[chapterId].state.cities.find(c=>c.idx===city.runtimeSlot).name,'本章城');
  }
  const one = world(blank); assert.deepEqual(one.map,source.map); assert.deepEqual(one.cities,source.cities);
  const state = one.chapters[blank].state;
  assert.equal(state.factions.length,0); assert.equal(state.cities.length,source.map.placements.filter(p=>p.cityId).length);
  assert.ok(state.cities.every(c=>c.faction===null)); assert.equal(one.cities[city.cityId].name,city.name);
  for (const bindings of [one.compatibility.slotBindings, world(second).compatibility.slotBindings, read().data.compatibility.slotBindings])
    assert.deepEqual(bindings, source.compatibility.slotBindings);
  run({op:'delete-city',chapterId:first,cityId:issuedCityId}); db.close(); open();
  assert.ok(!Object.hasOwn(world(first).compatibility.slotBindings.cities,issuedCityId));
  assert.ok(Object.hasOwn(world(copied).compatibility.slotBindings.cities,issuedCityId));
  run({op:'delete',chapterId:first}); assert.equal(count(),2); assert.ok(world(copied));
  run({op:'delete',chapterId:copied}); assert.equal(count(),1); assert.ok(world(blank));
  assert.deepEqual(world(second).cities,source.cities); assert.deepEqual(read().data.generals,source.generals);
  console.log(`PASS: reopened ${source.chapterOrder.length}-chapter fixture; new chapter ${state.cities.length} bound cities; create/copy/delete/rename, ownership, digest, rollback and record collection`);
} finally { db?.close(); rmSync(dir,{recursive:true,force:true}); }
