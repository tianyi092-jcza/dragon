// Read only the requested dev copy. All conversion and negative probes use a private temp SQLite.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {register} from 'node:module';
import worker from '../reader/worker.js';
import {createPlayerReader} from '../web/src/player/playerclient.js';
import {loadPlayerChapters,admitPlayerChapter} from '../web/src/player/playerchapters.js';
import {loadPlayerPack} from '../web/src/player/playerpack.js';
import {TRIAL_COMPILER_REVISION} from '../web/src/content/authoring/trialcompile.js';
import {openStorage} from '../vps/sqlite-port.mjs';
import {GameCopyStore} from '../server/gamecopy.js';
import {prepareSavedChapterCandidates} from '../server/chapterworldcandidate.js';
import {rehearseChapterPublication} from '../vps/chapter-publication-rehearsal.mjs';
import {inspectCatalogObjectReferences} from '../vps/deletion-runtime-refs.mjs';
import {createDiskBucket} from '../vps/disk-bucket.mjs';
import {captureStaticVisualReferences} from '../vps/static-resources.mjs';
import {buildChapterRuntimeCandidate} from '../vps/chapter-runtime-candidate.mjs';
register('../vps/text-loader.mjs',import.meta.url);
const {PublishedPacks,RESERVED_ASSET_IDS}=await import('../server/playpacks.js');
const {GamePortraits}=await import('../server/portraits.js');
const [gameId]=process.argv.slice(2); assert.match(gameId,/^[a-f0-9-]{36}$/);
const route=process.argv.includes('--guan-route');
let source;
if(route){const i=process.argv.indexOf('--guan-route'),bytes=readFileSync(process.argv[i+1]);assert.equal(createHash('sha256').update(bytes).digest('hex'),process.argv[i+2]);source=JSON.parse(bytes);assert.equal(source.gameId,gameId);}
else {const dev=new DatabaseSync('.dragon-analysis/basemaps-dev-store/editor.sqlite',{readOnly:true});try {source=JSON.parse(dev.prepare('SELECT data_json FROM game_copies WHERE game_id=?').get(gameId).data_json);} finally {dev.close();}}
const dir=mkdtempSync(join(tmpdir(),'saved-chapters-')), file=join(dir,'copy.sqlite');
const principal=id=>({id,epoch:1}), sha=bytes=>createHash('sha256').update(bytes).digest('hex');
let db=openStorage(file);
const connect=()=>new GameCopyStore({storage:db,principal,games:{assertNotDeleting(){},listOwn:()=>[{gameId}]}});
try {
  db.sql.exec('CREATE TABLE content_games(game_id TEXT PRIMARY KEY,owner_id TEXT NOT NULL)');
  db.sql.exec('INSERT INTO content_games VALUES(?,?)',gameId,'fixture');
  let store=connect();
  const before=store.ensureFromGame('fixture',gameId,source), converted=store.changeChapterWorld('fixture',gameId,before.copyDigest,{op:'convert'});
  const ids=source.chapterOrder, city=Object.values(source.cities).find(c=>c.runtimeSlot===0), last=ids.at(-1);
  const saved=route?converted:store.changeChapterWorld('fixture',gameId,converted.copyDigest,{op:'rename-city',chapterId:last,cityId:city.cityId,name:'末章專城'});
  db.close(); db=openStorage(file); store=connect();
  const packs=new PublishedPacks({storage:db,principal,portraits:new GamePortraits({reservedIds:RESERVED_ASSET_IDS}),runtimeAssets:{definition:()=>({definitionDigest:'fixture'}),readShared:()=>({readWeb:path=>readFileSync('web/'+path)})}});
  db.sql.exec('CREATE TABLE copy_origins(game_id TEXT,registry_id TEXT,profile_revision TEXT,definition_digest TEXT)');
  db.sql.exec('INSERT INTO copy_origins VALUES(?,?,?,?)',gameId,packs.policy.registryId,packs.policy.profileRevision,'fixture');
  const reference={gameId,draftRevision:'1.0',sourceDigest:saved.copyDigest};
  await assert.rejects(()=>prepareSavedChapterCandidates(store,packs,'fixture',{...reference,sourceDigest:before.copyDigest},sha),/COPY_CHANGED/);
  assert.throws(()=>store.inspectChapterPublication('fixture',gameId,before.copyDigest),/COPY_CHANGED/);
  const report=store.inspectChapterPublication('fixture',gameId,saved.copyDigest);
  assert.throws(()=>store.inspectChapterPublication('other',gameId,saved.copyDigest),/GAME_NOT_FOUND/);
  assert.throws(()=>store.validateWhole('fixture',gameId),/COPY_CHAPTER_PUBLICATION_NOT_READY/);
  assert.equal(report.copyDigest,saved.copyDigest);assert.equal(report.chaptersChecked,ids.length);
  assert.deepEqual(report.problems,[]);assert.equal(report.state,'passed');
  const result=await prepareSavedChapterCandidates(store,packs,'fixture',reference,sha);
  assert.deepEqual(result.chapters,ids); assert.equal(result.snapshots.length,ids.length);
  for(const [i,snapshot] of result.snapshots.entries()) {
    const m=JSON.parse(snapshot.pack.manifest_json);assert.equal(m.identity.sourceDigest,saved.copyDigest);assert.deepEqual(m.chapters,[ids[i]]);
    assert.equal(snapshot.chapters[0].chapter_id,ids[i]);assert.equal(JSON.parse(snapshot.chapters[0].state_json).cities[0].name,!route && i===ids.length-1?'末章專城':city.name);
  }
  const release={game_id:gameId,release_id:randomUUID(),ordinal:'1.0',draft_revision:'1.0',source_digest:saved.copyDigest};
  const bundle=buildChapterRuntimeCandidate({gameId,ordinal:'1.0',revision:'1.0',sourceDigest:saved.copyDigest,chapters:result.chapters},release,result.snapshots);
  const root=JSON.parse(bundle.files.find(f=>f.key===bundle.reference.key).bytes);assert.deepEqual(root.chapters,ids);assert.equal(new Set(root.indexes.map(r=>r.key)).size,ids.length);
  const diskRoot=join(dir,'bucket'),prefix='test/full/',disk=createDiskBucket({root:diskRoot});
  for(const dep of bundle.dependencies) disk.putImmutable(prefix+dep.key,readFileSync('web/'+dep.key),dep.contentType);
  const options={store,packs,token:'fixture',candidate:{...reference,ordinal:release.ordinal,releaseId:release.release_id},bucket:{r2:disk,prefix,verifyStaticResources:({manifest})=>{
    for(const ref of captureStaticVisualReferences(manifest)) assert.equal(sha(readFileSync('web/'+ref.path)),ref.sha256);
  }}};
  const rehearsed=await rehearseChapterPublication(options);
  assert.deepEqual(rehearsed.report,report);assert.deepEqual(rehearsed.runtime.runtime,bundle.reference);
  const cold=createDiskBucket({root:diskRoot,readOnly:true});
  assert.deepEqual(new Set(cold.list()),new Set([...bundle.files,...bundle.dependencies].map(f=>prefix+f.key)));
  const inventory=await inspectCatalogObjectReferences({r2:cold,prefix,catalogRuntimeReferences:[{gameId,...rehearsed.runtime.runtime}],verifyBodies:true});
  assert.equal(inventory.scannedRuntimes,ids.length+1);assert.equal(inventory.objects.length,cold.list().length);
  assert.equal(inventory.manifestBindingsVerified,true);assert.equal(inventory.deleteAllowed,false);
  // Only the mock listing and pointer live in memory. Every index/manifest/file lookup
  // goes through the reopened read-only disk port, never through bundle.files.
  const {runtime:rootRef,...listed}=rehearsed.runtime, origin='https://rehearsal.invalid';
  const projection=Buffer.from(JSON.stringify({runtimeVersion:1,gameStates:[{gameId,listed:true}],releases:[{...release,runtime:rootRef}],directory:[{...listed,name:'冷讀候選',publishedAt:'2026-01-01T00:00:00Z'}]}));
  const digest=sha(projection), controls=new Map([['control/current.json',Buffer.from(JSON.stringify({generation:1,digest}))],[`projections/1/${digest}/projection.json`,projection]]);
  const seen=new Set(), env={PLAYER_ORIGIN:origin,PLAYER_ADMISSION_ACTIVE_KEY:'test',PLAYER_ADMISSION_KEYS:JSON.stringify({test:'ab'.repeat(32)}),PUBLISH_BUCKET:{get:async key=>{
    const bytes=controls.get(key)??cold.get(prefix+key)?.bytes;
    if(!bytes) return null;
    if(!controls.has(key)) seen.add(key);
    return {size:bytes.length,arrayBuffer:()=>Uint8Array.from(bytes).buffer};
  }}};
  const transport=(url,options)=>worker.fetch(new Request(url,options),env);
  const reader=createPlayerReader({origin,fetch:transport}), registry=await reader.registry();
  const response=await transport(`${origin}/play-api/v1/chapters?game=${gameId}`);assert.equal(response.status,200);
  const catalog=await response.json();assert.deepEqual(catalog.chapters,root.chapterIndex);
  const preview=await loadPlayerChapters({reader,selection:registry.directory[0],catalog:()=>catalog});
  assert.deepEqual(preview.chapters.map(c=>c.chapterId),ids);assert.ok(preview.chapters.every(c=>Array.isArray(c.factions)));
  for (const [i,chapterId] of ids.entries()) {
    const session=await admitPlayerChapter({reader,selection:preview.selection,chapterId});
    const expected=result.snapshots[i];
    assert.equal(session.identity.manifestScope,'chapter');assert.equal(session.identity.sourceDigest,saved.copyDigest);
    assert.equal(session.identity.manifestDigest,sha(expected.pack.manifest_json));
    const pack=await loadPlayerPack({session,compilerRevision:TRIAL_COMPILER_REVISION,mapExtent:true,maxTotalBytes:128*1024*1024,readStatic:async path=>{
      const bytes=readFileSync('web/'+path);return {bytes,contentType:'image/png',sha256:sha(bytes)};
    }});
    try {
      assert.deepEqual(pack.chapter,JSON.parse(expected.chapters[0].state_json));
      for(const row of expected.assets) {
        const asset=await fetch(pack.resourceURLs['asset:'+row.asset_id]);assert.equal(asset.status,200);
        assert.equal(sha(Buffer.from(await asset.arrayBuffer())),row.sha256);
      }
    } finally {pack.close();session.close();}
  }
  assert.deepEqual(seen,new Set(inventory.objects.map(row=>row.key)));
  const lastAdmission=await transport(`${origin}/play-api/v1/admissions?${new URLSearchParams({game:gameId,ordinal:release.ordinal,chapter:last})}`);
  assert.equal(lastAdmission.status,200);
  const {ticket}=await lastAdmission.json();
  const foreign=await transport(`${origin}/play-api/v1/file?${new URLSearchParams({role:'chapter:'+ids[0]})}`,{headers:{Authorization:'Bearer '+ticket}});
  assert.equal(foreign.status,403);
  if(process.argv.includes('--browser')) {
    const {verifyChapterWorldBrowser}=await import('./fixtures/chapter-world-browser.mjs');
    await verifyChapterWorldBrowser({origin,transport,gameId,ids,cityNames:[city.name,route?city.name:'末章專城']});
  }
  if(route) await (await import('./fixtures/guan-route.mjs')).verifyGuanRoute({reader,selection:preview.selection,chapterId:ids[4],gameId});
  const persisted=store.read('fixture',gameId);assert.equal(persisted.copyDigest,saved.copyDigest);
  // An intervening real copy save invalidates the batch before chapter two.
  const changingPacks={prepare:(...args)=>packs.prepare(...args),snapshotPrepared(...args){
    const shot=packs.snapshotPrepared(...args);
    store.changeChapterWorld('fixture',gameId,saved.copyDigest,{op:'rename-city',chapterId:last,cityId:city.cityId,name:'再改末城'});
    return shot;
  }};
  await assert.rejects(()=>prepareSavedChapterCandidates(store,changingPacks,'fixture',reference,sha),/COPY_CHANGED/);
  const changed=store.read('fixture',gameId); assert.notEqual(changed.copyDigest,saved.copyDigest);
  // Remove only the last private world; the public and earlier worlds still exist.
  assert.notEqual(changed.data.publicWorldDigest,changed.data.chapters[last].worldDigest);
  db.sql.exec('DELETE FROM chapter_world_records WHERE game_id=? AND digest=?',gameId,changed.data.chapters[last].worldDigest);
  await assert.rejects(()=>prepareSavedChapterCandidates(store,packs,'fixture',{...reference,sourceDigest:changed.copyDigest},sha),/missing or corrupt world/);
  const scratch=changed.data;
  // Preserve one valid faction in the first chapter; keep other cities and monarch slots, but clear their capitals.
  const factions=scratch.chapters[ids[0]].state.factions;
  const keep=factions.find(f=>f.capital!=null && f.retired!==true);
  for(const faction of factions) if(faction!==keep) faction.capital=null;
  for(const faction of scratch.chapters[ids[1]].state.factions) faction.monarch_idx=255;
  const broken=store.ensureFromGame('fixture',gameId,scratch);
  const empty=createDiskBucket({root:join(dir,'rejected')});
  const {report:audit,runtime}=await rehearseChapterPublication({...options,candidate:{...options.candidate,sourceDigest:broken.copyDigest},bucket:{...options.bucket,r2:empty}});
  assert.equal(runtime,null);assert.deepEqual(empty.list(),[]);
  assert.equal(audit.state,'failed'); assert.equal(audit.chaptersChecked,ids.length);
  for(const [i,count] of [[0,1],[1,0]]) {
    const issue=audit.problems.find(p=>p.chapterId===ids[i] && p.code==='CHAPTER_MIN_FACTIONS');
    assert.equal(issue?.name,scratch.chapters[ids[i]].name);assert.ok(issue.detail.includes(` ${count} 家`));
  }
  assert.ok(audit.problems.some(p=>p.chapterId===last && p.code==='CHAPTER_WORLD'));
  assert.equal(store.read('fixture',gameId).copyDigest,broken.copyDigest);
  assert.equal(db.sql.exec('SELECT count(*) AS n FROM copy_validations').toArray()[0].n,0);
  assert.equal(db.sql.exec('SELECT state FROM publish_slots WHERE game_id=?',gameId).toArray()[0].state,'empty');
  console.log('PASS saved full candidate',{chapters:ids.length,readerChapters:preview.chapters.length,coldIndexes:inventory.scannedRuntimes,readerObjects:seen.size,dependencies:bundle.dependencies.length});
} finally {db.close();rmSync(dir,{recursive:true,force:true});}
