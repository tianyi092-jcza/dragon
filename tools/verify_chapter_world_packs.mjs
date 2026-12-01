// Two precommit chapter packs under one release; signed fixture tickets, in-memory distribution.
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createDiskBucket} from '../vps/disk-bucket.mjs';
import {encodeChapterPackRows,decodeChapterPackRows} from '../server/chapterpackrows.js';
import {createRuntimeStager,createChapterCandidateStager} from '../vps/runtime-stage.mjs';
import {register} from 'node:module';
import {DatabaseSync} from 'node:sqlite';
import {createHash, randomUUID} from 'node:crypto';
import {openStorage} from '../vps/sqlite-port.mjs';
import {convertSharedChapterWorlds,materializeChapterWorld} from '../server/chapterworldsource.js';
import {prepareChapterCandidate} from '../server/chapterworldcandidate.js';
import {loadPlayerPack} from '../web/src/player/playerpack.js';
import worker from '../reader/worker.js';
import {loadPlayerChapters,admitPlayerChapter,chapterManifestDigest} from '../web/src/player/playerchapters.js';
import {createPlayerEnvironment} from '../web/src/player/playerenvironment.js';
import {createPlayerSaveStore} from '../web/src/player/playersaves.js';
import {gameSaveMemoryIDB} from './gamesave_mock.mjs';
import {createGameSaveStore} from '../web/src/core/gamesavestore.js';
import {snapshotState,admitSavedScenario} from '../web/src/game/savegame.js';
import {prepareScenario} from '../web/src/game/scenarioassembly.js';
import {Clock} from '../web/src/game/clock.js';
import {createOriginalBattleRng} from '../web/src/game/battle/originalrng.js';
import {createPlayerReader} from '../web/src/player/playerclient.js';
import {selectChapterRuntime} from '../reader/chapter-runtime.js';
import {inspectCatalogObjectReferences} from '../vps/deletion-runtime-refs.mjs';
import {createDistributionResourceVerifier} from '../vps/distribution-resources.mjs';
import {captureStaticVisualReferences} from '../vps/static-resources.mjs';
import {buildChapterRuntimeCandidate} from '../vps/chapter-runtime-candidate.mjs';
import {publication} from './fixtures/publication.mjs';
import {TRIAL_COMPILER_REVISION} from '../web/src/content/authoring/trialcompile.js';
register('../vps/text-loader.mjs',import.meta.url);
const {PublishedPacks,RESERVED_ASSET_IDS} = await import('../server/playpacks.js');
const {GamePortraits} = await import('../server/portraits.js');
const [gameId] = process.argv.slice(2); assert.match(gameId,/^[a-f0-9-]{36}$/);
const dev = new DatabaseSync('.dragon-analysis/basemaps-dev-store/editor.sqlite',{readOnly:true});
let source;
try {source=JSON.parse(dev.prepare('SELECT data_json FROM game_copies WHERE game_id=?').get(gameId).data_json);} finally {dev.close();}
const {manifest,records}=convertSharedChapterWorlds(source), storage=openStorage(':memory:');
const sha = bytes=>createHash('sha256').update(bytes).digest('hex');
const packet=(bytes,contentType)=>({bytes,contentType,sha256:sha(bytes)});
try {
  const art=Buffer.from(readFileSync('web/kao/0.png')); // owned mutable PNG input to the frozen pack
  const artHash=sha(art);
  const cityPictures={list:()=>[{view:15}],get:view=>view===15?{bytes:art,byteLength:art.length,sha256:artHash}:null};
  const packs=new PublishedPacks({storage,cityPictures,principal:token=>({id:'fixture',epoch:1,role:token==='admin'?'admin':'author'}),portraits:new GamePortraits({reservedIds:RESERVED_ASSET_IDS}),runtimeAssets:{definition:()=>({definitionDigest:'fixture'}),readShared:()=>({readWeb:path=>readFileSync('web/'+path)})}});
  storage.sql.exec('CREATE TABLE copy_origins(game_id TEXT,registry_id TEXT,profile_revision TEXT,definition_digest TEXT)');
  storage.sql.exec('INSERT INTO copy_origins VALUES(?,?,?,?)',gameId,packs.policy.registryId,packs.policy.profileRevision,'fixture');
  const results=[], candidates=[];
  const ids=manifest.chapterOrder.slice(0,2);
  const games=ids.map(id=>materializeChapterWorld(manifest,id,records));
  const first=games[0]; Object.assign(Object.values(first.cities).find(c=>c.runtimeSlot===0),{name:'章甲專城',view:15});
  first.chapters[ids[0]].state.cities[0].view=15; // effective chapter opening, paired with its city definition
  const edited=Buffer.from(first.map.cellsLE,'base64'); edited.writeUInt16LE(12,0); first.map.cellsLE=edited.toString('base64');
  const pin={gameId,ordinal:'1.0',revision:'1.0',sourceDigest:sha(JSON.stringify(games)),chapters:ids};
  const release={game_id:gameId,ordinal:pin.ordinal,draft_revision:pin.revision,source_digest:pin.sourceDigest,release_id:randomUUID()};
  for(const game of games) candidates.push(await prepareChapterCandidate(packs,'fixture',game,{gameId,draftRevision:'1.0',sourceDigest:pin.sourceDigest},sha));
  art.fill(0); // Candidate must retain prepared bytes, not consult the live art store.
  const bundle=buildChapterRuntimeCandidate(pin,release,candidates);
  const formal=encodeChapterPackRows(ids,candidates),pack={...candidates[0].pack,manifest_json:formal.manifest_json};
  const rebuilt=decodeChapterPackRows(pack,[...formal.chapters].reverse(),[...formal.assets].reverse());
  assert.deepEqual(buildChapterRuntimeCandidate(pin,release,rebuilt),bundle);
  const install=token=>packs.installChapterRowsInTxn(token,candidates[0].identity,formal);
  assert.throws(()=>storage.transactionSync(()=>install('fixture')),/ADMIN_REQUIRED/);
  assert.equal(storage.sql.exec('SELECT COUNT(*) AS n FROM published_packs').toArray()[0].n,0);
  storage.transactionSync(()=>install('admin'));
  const rows=table=>storage.sql.exec('SELECT * FROM '+table+' WHERE game_id=?',gameId).toArray();
  const coldRows=decodeChapterPackRows(rows('published_packs')[0],rows('published_pack_chapters'),rows('published_pack_assets'));
  assert.deepEqual(buildChapterRuntimeCandidate(pin,release,coldRows),bundle);
  assert.throws(()=>decodeChapterPackRows(pack,formal.chapters,formal.assets.slice(1)));assert.ok(formal.assets.length<candidates.reduce((n,c)=>n+c.assets.length,0));
  const read=files=>async ref=>{const bytes=files.find(f=>f.key===ref.key)?.bytes??readFileSync('web/'+ref.key);assert.equal(bytes.length,ref.byteLength);assert.equal(sha(bytes),ref.sha256);return bytes;};
  const base={...pin,releaseId:release.release_id};
  const old=publication();const legacy=await selectChapterRuntime(old.directory[0],old.releases[0].runtime,'c2',read(old.files)); assert.equal(legacy.version,1);
  const root=JSON.parse(await read(bundle.files)(bundle.reference));root.indexes.reverse();
  const bad=Buffer.from(JSON.stringify(root)), digest=sha(bad), ref={key:bundle.reference.key.replace(bundle.reference.sha256,digest),sha256:digest,byteLength:bad.length};
  await assert.rejects(selectChapterRuntime(base,ref,ids[0],read([...bundle.files,{key:ref.key,bytes:bad}])),/RUNTIME_CORRUPT/);
  const origin='https://owned.invalid', objects=new Map(bundle.files.map(f=>[f.key,f.bytes]));
  for(const dep of bundle.dependencies) objects.set(dep.key,readFileSync('web/'+dep.key));
  const projection=Buffer.from(JSON.stringify({runtimeVersion:1,gameStates:[{gameId,listed:true}],releases:[{...release,runtime:bundle.reference}],directory:[{...base,name:'候選',publishedAt:'2026-01-01T00:00:00Z'}]}));
  objects.set(`projections/1/${sha(projection)}/projection.json`,projection);
  objects.set('control/current.json',Buffer.from(JSON.stringify({generation:1,digest:sha(projection)})));
  const env={PLAYER_ORIGIN:origin,PLAYER_ADMISSION_ACTIVE_KEY:'test',PLAYER_ADMISSION_KEYS:JSON.stringify({test:'ab'.repeat(32)}),PUBLISH_BUCKET:{get:async key=>{const bytes=objects.get(key);return bytes && {size:bytes.length,arrayBuffer:()=>Uint8Array.from(bytes).buffer};}}};
  const types=new Map([...bundle.files,...bundle.dependencies].map(f=>[f.key,f.contentType]));
  const r2={get:async key=>objects.has(key)?{bytes:objects.get(key),headers:{'content-type':types.get(key)}}:null};
  const audit=()=>inspectCatalogObjectReferences({r2,catalogRuntimeReferences:[{gameId,...bundle.reference}],verifyBodies:true});
  const report=await audit(); assert.equal(report.scannedRuntimes,3); assert.equal(report.deleteAllowed,false);
  assert.deepEqual(new Set(report.objects.map(o=>o.key)),new Set(types.keys()));
  assert.ok(report.staticVisualReferences.every(v=>v.references.length===2)); assert.equal(report.staticVisualReferences.length,8);
  for(const dep of bundle.dependencies) assert.equal(report.objects.find(o=>o.key===dep.key).sharedLibrary,true);
  const frozen=JSON.parse(projection); frozen.releases[0].created_at=frozen.directory[0].publishedAt='2026-01-01T00:00:00.000Z'; frozen.announcements=[];
  const payload=Buffer.from(JSON.stringify({version:1,projection:frozen})), record={kind:'listing',gameId,payload,payloadDigest:sha(payload)};
  const verifyStaticResources=({manifest})=>{for(const ref of captureStaticVisualReferences(manifest)) assert.equal(sha(readFileSync('web/'+ref.path)),ref.sha256);};
  const dir=mkdtempSync(join(tmpdir(),'cw-stage-')), prefix='test/cw/';
  try {
    const disk=createDiskBucket({root:dir}), candidate={...base,draftRevision:pin.revision};
    const options={r2:disk,prefix,verifyStaticResources}, stager=createChapterCandidateStager(options);
    assert.throws(()=>createChapterCandidateStager({...options,prefix:''}));
    await assert.rejects(()=>stager.stage(candidate,candidates,()=>{})); // missing shared library, no private writes
    assert.deepEqual(disk.list(),[]);
    for(const dep of bundle.dependencies) disk.putImmutable(prefix+dep.key,objects.get(dep.key),dep.contentType);
    await assert.rejects(()=>stager.stage({...candidate,chapters:[...ids].reverse()},candidates,()=>{}));
    assert.equal(disk.list().length,bundle.dependencies.length);
    const staged=await stager.stage(candidate,candidates,()=>{});
    assert.deepEqual(staged.runtime.runtime,bundle.reference);
    assert.equal(stager.verifyStaged(staged.ticket,candidate),staged.runtime);
    assert.throws(()=>stager.verifyStaged(staged.ticket,{...candidate,chapters:[...ids].reverse()}));
    const production=createRuntimeStager(options);
    assert.throws(()=>production.verifyStagedChapters(staged.ticket,candidate));
    const prepared=await production.stageChapters(candidate,candidates,()=>{});
    assert.deepEqual(prepared.runtime,staged.runtime);
    assert.equal(production.verifyStagedChapters(prepared.ticket,candidate),prepared.runtime);
    assert.throws(()=>production.verifyStagedChapters(prepared.ticket,{...candidate,chapters:[...ids].reverse()}));
    assert.throws(()=>production.verifyStaged(prepared.ticket,candidate));
    const cold=createDiskBucket({root:dir,readOnly:true});
    assert.deepEqual(new Set(cold.list()),new Set([...types.keys()].map(key=>prefix+key)));
    const coldReport=await inspectCatalogObjectReferences({r2:cold,prefix,catalogRuntimeReferences:[{gameId,...staged.runtime.runtime}],verifyBodies:true});
    assert.deepEqual(coldReport,report);
  } finally {rmSync(dir,{recursive:true,force:true});}
  // Use the exact verifier factory used by distribution-publisher for both index versions.
  const verify=createDistributionResourceVerifier({r2,verifyStaticResources});
  assert.equal((await verify(record)).objects,types.size);
  const secondLeaf=JSON.parse(objects.get(JSON.parse(objects.get(bundle.reference.key)).indexes[1].key));
  const picture=report.objects.find(o=>o.references.some(r=>r.role==='asset:city-picture-15'));
  assert.ok(picture); assert.equal(picture.sha256,artHash); assert.equal(picture.sharedLibrary,false); assert.equal(picture.references.length,1);
  const shared=report.objects.find(o=>o.sharedLibrary && o.references.length===2); assert.ok(shared);
  for (const missing of [picture.key,secondLeaf.resources['asset:terrain'].key,shared.key,JSON.parse(objects.get(bundle.reference.key)).indexes[1].key]) {
    const backup=objects.get(missing); objects.delete(missing);
    await assert.rejects(audit); await assert.rejects(()=>verify(record)); objects.set(missing,backup);
  }
  await assert.rejects(()=>inspectCatalogObjectReferences({r2,catalogRuntimeReferences:[{gameId,...bundle.reference}],maxRuntimes:2}),/BUDGET/);
  console.log('candidate inventory',{indexes:report.scannedRuntimes,objects:types.size,sharedLibrary:bundle.dependencies.length,staticVisuals:report.staticVisualReferences.length});
  const transport=(url,options)=>worker.fetch(new Request(url,options),env);
  const reader=createPlayerReader({origin,fetch:transport});
  const catalog=await (await transport(`${origin}/play-api/v1/chapters?game=${gameId}`)).json();
  assert.deepEqual(catalog.chapters.map(row=>row.chapterId),ids);
  const {selection}=await loadPlayerChapters({reader,selection:(await reader.registry()).directory[0]});
  assert.equal(new Set(selection.chapterDigests).size,2);
  const db=gameSaveMemoryIDB(), store=createGameSaveStore({gameId,databaseName:'owned-chapter-world',getIndexedDB:()=>db.indexedDB}), backups=[];
  const loadOptions={compilerRevision:TRIAL_COMPILER_REVISION,maxTotalBytes:128*1024*1024,mapExtent:true,readStatic:async path=>packet(readFileSync('web/'+path),'image/png')};
  for(const [index,chapterId] of manifest.chapterOrder.slice(0,2).entries()) {
    const game=games[index];
    const definition=Object.values(game.cities).find(c=>c.runtimeSlot===0);
    const cells=Buffer.from(game.map.cellsLE,'base64');
    const session=await admitPlayerChapter({reader,selection,chapterId}), {identity}=session;
    assert.equal(chapterManifestDigest(selection,chapterId),identity.manifestDigest);
    assert.deepEqual(identity.chapters,ids);
    assert.equal((await reader.release({...base,chapterId})).saved.manifestDigest,identity.manifestDigest);
    const admission=await (await transport(`${origin}/play-api/v1/admissions?${new URLSearchParams({game:gameId,ordinal:base.ordinal,chapter:chapterId})}`)).json();
    assert.equal((await transport(`${origin}/play-api/v1/file?${new URLSearchParams({role:'chapter:'+ids[1-index]})}`,{headers:{Authorization:'Bearer '+admission.ticket}})).status,403);
    if(index===1) assert.equal((await transport(`${origin}/play-api/v1/file?role=asset%3Acity-picture-15`,{headers:{Authorization:'Bearer '+admission.ticket}})).status,403);
    const pack=await loadPlayerPack({...loadOptions,session});
    try {
      assert.equal(pack.chapter.cities[0].name,definition.name);
      if(index===0) {
        assert.equal(pack.chapter.cities[0].view,15);
        assert.equal(sha(Buffer.from(await (await fetch(pack.resourceURLs['asset:city-picture-15'])).arrayBuffer())),artHash);
      } else assert.equal(pack.resourceURLs['asset:city-picture-15'],undefined);
      const terrain=Buffer.from(await (await fetch(pack.resourceURLs['asset:terrain'])).arrayBuffer());
      const graph=await (await fetch(pack.resourceURLs['asset:roadGraph'])).json();
      assert.deepEqual(graph.nodes.map(n=>n.cityId),Object.values(game.cities).sort((a,b)=>a.runtimeSlot-b.runtimeSlot).map(c=>c.cityId));
      assert.equal(terrain[0],cells.readUInt16LE(0));
      results.push({name:pack.chapter.cities[0].name,terrain:sha(terrain),tile:terrain[0]});
      const env=createPlayerEnvironment(pack,{playerFaction:pack.chapter.factions.find(f=>!f.retired).idx,mapExtent:true});
      const {scenario}=await prepareScenario({...env,idx:0,mode:'fresh',mapExtent:true});
      const app={...env,data:env.content.data,scenario,scenarioIdx:0,clock:new Clock({startYear:scenario.start.year,startMonth:scenario.start.month,startDay:scenario.start.day}),originalRng:createOriginalBattleRng({ch:1,cl:2,dh:3})};
      const saves=createPlayerSaveStore({environment:env,store});
      await saves.put(snapshotState(app,index,definition.name));
      backups.push(await saves.exportBackup(index));
      const other=manifest.chapterOrder[1-index];
      await assert.rejects(()=>loadPlayerPack({...loadOptions,session:{...session,identity:{...identity,chapterId:other,chapters:[other]}}}),e=>e.code==='PLAYER_PACK_INVALID');
    } finally {pack.close();session.close();}
  }
  for (const [i,chapterId] of ids.entries()) {
    const session=await admitPlayerChapter({reader,selection,chapterId}), pack=await loadPlayerPack({...loadOptions,session});
    try {
      const env=createPlayerEnvironment(pack,{playerFaction:pack.chapter.factions.find(f=>!f.retired).idx,mapExtent:true}), saves=createPlayerSaveStore({environment:env,store});
      const {snapshot}=await saves.get(i), restored=await prepareScenario({...env,...admitSavedScenario(snapshot,{...env,data:env.content.data}),mode:'restore',mapExtent:true});
      assert.equal(restored.scenario.cities[0].name,results[i].name);
      assert.equal((await saves.importBackup(backups[i],2+i)).snapshot.label,results[i].name);
      await assert.rejects(()=>saves.get(1-i),/identity mismatch/);
      await assert.rejects(()=>saves.importBackup(backups[1-i],4));
      assert.equal(await store.get(4),null);
    } finally {pack.close();session.close();}
  }
  assert.notEqual(results[0].name,results[1].name);assert.notEqual(results[0].tile,results[1].tile);assert.notEqual(results[0].terrain,results[1].terrain);
  assert.equal(storage.sql.exec('SELECT COUNT(*) AS n FROM published_packs').toArray()[0].n,1);
  console.log('PASS two isolated chapter candidates, distinct city names and decoded terrain, swapped chapter rejected',results);
} finally {storage.close();}
