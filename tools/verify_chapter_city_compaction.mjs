// Offline CW3 experiment: no service writes. One materialized chapter only.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compactChapterCity } from '../server/chaptercitydelete.js';
import { convertSharedChapterWorlds, materializeChapterWorld } from '../server/chapterworldsource.js';
import { convertLiveChapterCities } from '../web/src/content/authoring/chaptercityconversion.js';
import { compileGameSource } from '../web/src/content/authoring/trialcompile.js';
import { uncoveredCellRoads, composeCellPlane } from '../web/src/content/authoring/cellplane.js';
import { createNewGameScenario } from '../web/src/game/world.js';
import { projectChapterCandidateState } from '../server/chapterworldcandidate.js';
import { synthesizeScenarioCityCache } from '../web/src/game/navigation/scenariocitycache.js';
import { prepareScenario, snapshotScenarioAssembly } from '../web/src/game/scenarioassembly.js';
import { createContentCatalog } from '../web/src/content/catalog.js';
import { mapExtentOptionFor } from '../server/copyprofile.js';

const [id] = process.argv.slice(2); assert.match(id, /^[a-f0-9-]{36}$/);
const dev = new DatabaseSync('.dragon-analysis/basemaps-dev-store/editor.sqlite', { readOnly: true });
let source;
try { source = JSON.parse(dev.prepare('SELECT data_json FROM game_copies WHERE game_id=?').get(id).data_json); } finally { dev.close(); }
const {manifest,records} = convertSharedChapterWorlds(source);
const [first, second] = manifest.chapterOrder;
const game = materializeChapterWorld(manifest, first, records), state = game.chapters[first].state;
const project = g => convertLiveChapterCities(g, Object.values(g.cities)).chapters[first];
const before = project(game), target = 'city-097', city = game.cities[target], slot = city.runtimeSlot;
assert.equal(game.map.format, 'cell-map-1');
assert.equal(before.cities[target].faction, null); assert.equal(before.cities[target].governor,null);
assert.ok(before.factions.every(f => ![f.capitalCityId,f.strategicCityPrimaryId,f.strategicCitySecondaryId].includes(target)));
function requireInactiveQueues(st) {
  if (st.legions.length) throw new RangeError('legion reference not remapped');
  if (!/^(00[0-9a-f]{6}){256}$/i.test(st.nativeStrategicEventRaw)) throw new RangeError('event reference not remapped');
}
assert.throws(()=>requireInactiveQueues({...state,legions:[{}]}),/legion reference/);
assert.throws(()=>requireInactiveQueues({...state,nativeStrategicEventRaw:'01'+state.nativeStrategicEventRaw.slice(2)}),/event reference/);
requireInactiveQueues(state);
// Fixture surgery: no claim that these edits constitute a legal map gesture.
const place = game.map.placements.find(p => p.cityId === target), bounds = game.map.bounds;
const cells = Buffer.from(game.map.cellsLE,'base64'), offset = 2*((place.y-bounds.minY)*bounds.width+place.x-bounds.minX);
assert.ok(cells.readUInt16LE(offset)>=0xcb && cells.readUInt16LE(offset)<0xd4);
cells.writeUInt16LE(95,offset); game.map.cellsLE=cells.toString('base64');
game.map.placements = game.map.placements.filter(p=>p.cityId!==target);
const removedRoads=game.map.roads.filter(r=>r.fromCityId===target || r.toCityId===target);
const removedPath=new Set(removedRoads.flatMap(r=>r.geometry.map(({x,y})=>`${x},${y}`)));
game.map.roads = game.map.roads.filter(r=>!removedRoads.includes(r));
for(const [x,y] of uncoveredCellRoads(game.map,composeCellPlane(game.map).terrain)) {
  assert.ok(removedPath.has(`${x},${y}`) || Math.abs(x-place.x)+Math.abs(y-place.y)<=2, 'unrelated uncovered road');
  cells.writeUInt16LE(95,2*((y-bounds.minY)*bounds.width+x-bounds.minX));
}
game.map.cellsLE=cells.toString('base64');
// Reference result uses stable identities, not the numeric remapper below.
const expected = structuredClone(before); delete expected.cities[target];
for (const c of Object.values(expected.cities)) c.initializer.neighbourCityIds=c.initializer.neighbourCityIds.map(id=>id===target?null:id);
const serviceGame=structuredClone(game);
compactChapterCity(serviceGame.chapters[first],serviceGame,target);
assert.deepEqual(project(serviceGame),expected);
for (const patch of [{legions:[{}]},{nativeStrategicEventRaw:'01'+state.nativeStrategicEventRaw.slice(2)}]) {
  const bad=structuredClone(game);Object.assign(bad.chapters[first].state,patch);const json=JSON.stringify(bad);
  assert.throws(()=>compactChapterCity(bad.chapters[first],bad,target));assert.equal(JSON.stringify(bad),json);
}
const remap = v => v===255 ? 255 : v===slot ? 255 : v>slot ? v-1 : v;
function rewrite(raw, offsets) {
  const bytes=Buffer.from(raw,'hex'); for(const at of offsets) bytes[at]=remap(bytes[at]); return bytes.toString('hex');
}
assert.deepEqual(state.cities.map(c=>c.idx),Array.from({length:state.cities.length},(_,i)=>i));
delete game.cities[target]; delete game.chapters[first].cities[target]; delete game.compatibility.slotBindings.cities[target];
for(const c of Object.values(game.cities)) {
  if(c.runtimeSlot>slot)c.runtimeSlot--;
  game.compatibility.slotBindings.cities[c.cityId]=c.runtimeSlot;
}
state.cities.splice(slot,1); state.nativeCityRecordRaw.splice(slot,1);
// Negative control: deleting only the array entries must not satisfy the ID projection.
assert.throws(()=>project(game),/invalid chapter city slot|unresolved initializer neighbour|city raw sources disagree/);
const neighbours=[0x1c,0x1d,0x1e,0x1f];
state.nativeCityRecordRaw=state.nativeCityRecordRaw.map(raw=>rewrite(raw,neighbours));
for(const [idx,c] of state.cities.entries()) {
  c.idx=idx;
  if(c.raw)c.raw=rewrite(c.raw,neighbours);
  if(c.strategicNeighbours)c.strategicNeighbours=c.strategicNeighbours.map(remap);
  if(c.neighbourCityIds)c.neighbourCityIds=c.neighbourCityIds.map(id=>id===target?null:id);
}
const factionBytes=[3,0x16,0x17];
state.nativeFactionSlotRaw=state.nativeFactionSlotRaw.map(raw=>rewrite(raw,factionBytes));
for(const f of state.factions){ f.raw=rewrite(f.raw,factionBytes);
  for(const k of ['capital','strategic_city_primary','strategic_city_secondary']) if(f[k]!=null)f[k]=remap(f[k]); }
assert.deepEqual(project(game),expected);
assert.deepEqual(serviceGame.chapters[first],game.chapters[first]);assert.deepEqual(serviceGame.cities,game.cities);
const dir=mkdtempSync(join(tmpdir(),'dragon-city-compact-')), path=join(dir,'fixture.sqlite');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
try {
  const db=new DatabaseSync(path); try { db.exec('CREATE TABLE fixture(body TEXT NOT NULL)'); db.prepare('INSERT INTO fixture VALUES(?)').run(JSON.stringify(game)); } finally {db.close();}
  const reopened=new DatabaseSync(path,{readOnly:true}); let saved;
  try {saved=JSON.parse(reopened.prepare('SELECT body FROM fixture').get().body);}finally{reopened.close();}
  assert.deepEqual(saved,game);
  assert.deepEqual(project(saved),expected);
  assert.deepEqual(saved.compatibility.slotBindings.cities,Object.fromEntries(Object.values(saved.cities).map(c=>[c.cityId,c.runtimeSlot])));
  const compiled=compileGameSource(saved,sha,mapExtentOptionFor(saved.map));
  assert.equal(compiled.roadGraph.nodes.length, state.cities.length);
  const chapter = saved.chapters[first].state;
  const content = createContentCatalog({schemaVersion:1,rules:'ki-1995',id:saved.gameId,revision:compiled.sourceDigest,
    chapters:[{id:first,legacyScenarioIndex:0,official:false}]},{scenarios:[chapter]});
  const assemble = (raw, options = {}) => prepareScenario({mode:'fresh',idx:0,mapExtent:true,raw,content,...options,
    world:{definition:{...saved.map.bounds,id:saved.gameId,revision:compiled.sourceDigest},
      roads:{loadedRoadVersion:()=> 'world-grid-experiment',loadRoadGraph:async()=>compiled.roadGraph},
      terrain:{loadTerrain:async()=>compiled.terrainBytes,terrainIdentity:()=>sha(compiled.terrainBytes)}}});
  const ids = compiled.roadGraph.nodes.map(n=>n.cityId);
  const raw = createNewGameScenario(chapter);
  // Negative control: the unchanged fresh loader reads the duplicate raw prefix
  // for a converted named row. Compilation alone missed this divergence.
  const direct = await assemble(raw);
  const mismatches = direct.scenario.cities.filter(c => JSON.stringify(c.strategicNeighbours.map(n=>n===255?null:ids[n])) !== JSON.stringify(expected.cities[ids[c.idx]].initializer.neighbourCityIds));
  // Report the unprojected control, but do not require future loaders to be wrong.
  // Distinct fixture values make accidental fallback to the physical record observable.
  const fields = {attr:17, disaster_event:3, _aiCooldown:7, cityCacheByte:83, _strategicLastFaction:2, strategicBorderCount:4};
  assert.ok(!chapter.cities[0].raw && chapter.nativeCityRecordRaw[0]);
  Object.assign(chapter.cities[0], fields);
  const sourceJSON = JSON.stringify(chapter);
  const candidate = projectChapterCandidateState(saved, compiled);
  assert.equal(JSON.stringify(chapter), sourceJSON);
  assert.throws(() => projectChapterCandidateState(saved, {roadGraph:{nodes:[...compiled.roadGraph.nodes].reverse()}}), /graph bindings/);
  for (const [index, old] of chapter.nativeCityRecordRaw.entries()) {
    const out = candidate.nativeCityRecordRaw[index];
    if (chapter.cities[index].raw) assert.equal(out,old);
    else for (const offset of [1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,22,25])
      assert.equal(out.slice(2*offset,2*offset+2),old.slice(2*offset,2*offset+2));
  }
  const {scenario} = await assemble(createNewGameScenario(candidate));
  for (const [key,value] of Object.entries(fields)) assert.equal(scenario.cities[0][key],value,key);
  assert.equal(synthesizeScenarioCityCache(scenario).spans[0].hex.slice(0,2),'53');
  scenario.cities[0]._aiCooldown = 2; // saved live state must not replay the fresh initializer
  const snap = JSON.parse(JSON.stringify({raw:scenario,...snapshotScenarioAssembly({scenario,scenarioIdx:0})}));
  const restored = await assemble(snap.raw,{mode:'restore',metadata:snap.scenarioAssembly,movementMemory:snap.movementMemory});
  assert.deepEqual(restored.scenario.cities,scenario.cities);
  for(const c of scenario.cities) assert.deepEqual(c.strategicNeighbours.map(n=>n===255?null:ids[n]),expected.cities[ids[c.idx]].initializer.neighbourCityIds,`fresh neighbours: ${ids[c.idx]}`);
  console.log(`fresh preparation: ${mismatches.length} mismatched row(s) without named projection; zero after projection`);
  assert.deepEqual(materializeChapterWorld(manifest,second,records),{...source,chapterOrder:[second],chapters:{[second]:source.chapters[second]}});
  console.log(`PASS ${target} removed, ${state.cities.length} remaining cities and ${expected.factions.length} physical faction rows identity-checked after cold reopen and chapter compile`);
} finally {rmSync(dir,{recursive:true,force:true});}
