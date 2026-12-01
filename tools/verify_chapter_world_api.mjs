// Isolated authenticated gateway + temp SQLite; read only the named dev copy as input.
import assert from 'node:assert/strict';
import {createDistributionPublisher} from '../vps/distribution-publisher.mjs';
import {createRuntimeStager} from '../vps/runtime-stage.mjs';
import {createDiskBucket} from '../vps/disk-bucket.mjs';
import {captureStaticVisualReferences} from '../vps/static-resources.mjs';
import { mkdtempSync, rmSync,readFileSync,readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createPublicationBrowserAuthority } from './fixtures/publication-browser-authority.mjs';
const [id] = process.argv.slice(2); assert.match(id,/^[a-f0-9-]{36}$/);
const db = new DatabaseSync('.dragon-analysis/basemaps-dev-store/editor.sqlite',{readOnly:true});
let source; try { source = JSON.parse(db.prepare('SELECT data_json FROM game_copies WHERE game_id=?').get(id).data_json); } finally { db.close(); }
const root = mkdtempSync(join(tmpdir(),'chapter-world-api-')), origin = 'https://chapter-world.test';
const approval=process.argv.includes('--approve'),disk=createDiskBucket({root:join(root,'distribution')});
if(approval)for(const name of readdirSync('web/kao').filter(n=>/^\d+\.png$/.test(n)))disk.putImmutable('kao/'+name,readFileSync('web/kao/'+name),'image/png');
const verifyStaticResources=({manifest})=>{for(const ref of captureStaticVisualReferences(manifest))assert.equal(createHash('sha256').update(readFileSync('web/'+ref.path)).digest('hex'),ref.sha256);};
const runtimeStager=approval ? createRuntimeStager({r2:disk,verifyStaticResources}) : {stage(){assert.fail('no staging');},verifyStaged(){assert.fail('no approval');}};
const ctx = await createPublicationBrowserAuthority({root,origin,runtimeStager});
try {
  const {app,gameId,ownerToken,adminToken} = ctx, hash = createHash('sha256').update(ownerToken).digest('hex');
  // The temporary author owns a fresh game namespace, not the dev sample's general IDs.
  source=JSON.parse(JSON.stringify(source).replaceAll(id,gameId));
  const endpoint = `${origin}/api/games/${gameId}/copy/chapter-world`, [chapterId,second] = source.chapterOrder;
  const call = async (url,token,body,csrf,extraHeaders={}) => {
    const headers = {Origin:origin,Cookie:`__Secure-dragon-editor=${token}`};
    if (body) Object.assign(headers,{'Content-Type':'application/json','X-CSRF-Token':csrf ?? await ctx.csrfFor(token),'Idempotency-Key':randomUUID()});
    const r = await ctx.fetch(new Request(url,{method:body?'POST':'GET',headers:{...headers,...extraHeaders},body:body?JSON.stringify(body):undefined})); return {status:r.status,value:await r.json()};
  };
  const get = (id=chapterId,token=ownerToken) => call(`${endpoint}?chapterId=${encodeURIComponent(id)}`,token);
  if(approval){
    assert.equal((await call(origin+'/api/admin/base-map/initialize',adminToken,{})).status,200);
    const key=randomUUID();assert.equal((await call(origin+'/api/games',ownerToken,{name:'新建獨立章',introduction:'隔離'},undefined,{'Idempotency-Key':key})).status,202);
    const born=await call(origin+'/api/games/create/'+key+'/run',ownerToken,{},undefined,{'If-Match':'"1"'});assert.equal(born.status,200,JSON.stringify(born.value));
    const newId=born.value.gameId,newCopy=app.gameCopies.read(hash,newId);assert.equal(newCopy.data.worldFormat,'chapter-world-1');assert.ok(!Object.hasOwn(newCopy.data,'map'));
    const pub=app.gameCopies.readPublicWorld(hash,newId);assert.ok(Object.keys(pub.data.cities).length);
  }
  const initial = app.gameCopies.ensureFromGame(hash,gameId,source);
  assert.equal((await get()).status,409);
  const base=endpoint.slice(0,-'/chapter-world'.length);
  const publisher=approval && createDistributionPublisher({storage:ctx.storage,r2:disk,verifyStaticResources});
  let previous;
  if(approval){
    const v=await call(base+'/validate',ownerToken,{});assert.equal(v.value.state,'passed',JSON.stringify(v.value).slice(0,500));
    assert.equal((await call(base+'/submission',ownerToken,{ticket:v.value.ticket,description:'隔離舊版基準'})).status,200);
    const r=await call(base+'/approve',adminToken,{});assert.equal(r.status,200,JSON.stringify(r.value));previous=r.value.releaseId;assert.equal(r.value.ordinal,'1.0');assert.equal((await publisher.drainOne()).state,'VISIBLE_CONFIRMED');
  }
  app.gameCopies.changeChapterWorld(hash,gameId,initial.copyDigest,{op:'convert'});
  const first = await get(); assert.equal(first.status,200,JSON.stringify(first.value).slice(0,250));
  let digest=first.value.copyDigest;
  const write = async(command,expected=200,csrf) => {
    const r=await call(endpoint,ownerToken,{copyDigest:digest,command:{chapterId,...command}},csrf);
    assert.equal(r.status,expected,JSON.stringify(r.value).slice(0,400)); if(expected===200) digest=r.value.copyDigest; return r.value;
  };
  assert.equal((await get(chapterId,adminToken)).status,404);
  assert.equal((await get('unknown')).status,404);
  await write({op:'convert'},422);
  const capital=source.chapters[chapterId].state.factions.find(f=>!f.retired&&f.capital!=null).capital;
  const cap=first.value.cities.find(c=>c.runtimeSlot===capital);
  assert.equal((await write({op:'delete-city',cityId:cap.cityId},422)).error,'COPY_CITY_CAPITAL');
  const place=source.map.placements.find(p=>p.cityId===cap.cityId);
  await write({op:'map-edit',edits:[{op:'city-unbind',pieceId:place.id}]},422);
  assert.equal((await get()).value.copyDigest,digest);
  const capitals=new Set(source.chapters[chapterId].state.factions.map(f=>f.capital));
  const ordinary=first.value.cities.find(c=>c.x!==null && !capitals.has(c.runtimeSlot));
  assert.equal((await write({op:'delete-city',cityId:ordinary.cityId},422)).error,'COPY_CITY_PLACED');
  assert.equal((await call(base,ownerToken,{module:'cities',patch:{remove:[cap.cityId]}})).value.error,'COPY_CHAPTER_SCOPE_REQUIRED');
  if(approval){
    const originalCity=Object.values(source.cities).find(c=>c.runtimeSlot===0);
    await write({op:'rename-city',chapterId:source.chapterOrder.at(-1),cityId:originalCity.cityId,name:'末章專城'});
    const v=await call(base+'/validate',ownerToken,{});assert.equal(v.value.state,'passed',JSON.stringify(v.value).slice(0,500));assert.equal(v.value.copyDigest,digest);
    const submit=await call(base+'/submission',ownerToken,{ticket:v.value.ticket,description:'隔離驗證分章上架'});assert.equal(submit.status,200,JSON.stringify(submit.value));
    const oldPin=ctx.sql.exec('SELECT current_release_id,listed FROM content_games WHERE game_id=?',gameId).toArray()[0];assert.equal(oldPin.current_release_id,previous);assert.equal(oldPin.listed,1);
    const result=await call(base+'/approve',adminToken,{});assert.equal(result.status,200,JSON.stringify(result.value));assert.equal(result.value.copyDigest,digest);assert.equal(result.value.ordinal,'1.1');assert.notEqual(result.value.releaseId,previous);
    assert.equal((await publisher.drainOne()).state,'VISIBLE_CONFIRMED');
    const formal=JSON.parse(ctx.sql.exec('SELECT manifest_json FROM published_packs WHERE game_id=?',gameId).toArray()[0].manifest_json);
    assert.deepEqual(formal.chapters.map(c=>c.chapterId),source.chapterOrder);
    const {buildPayload}=await import('../vps/publish_to_r2.mjs');
    const db=new DatabaseSync(ctx.dbPath,{readOnly:true});let rebuilt;
    try{rebuilt=buildPayload(db);}finally{db.close();}
    const ref=rebuilt.releases[0].runtime;assert.deepEqual(JSON.parse(disk.get(ref.key).bytes).chapters,source.chapterOrder);
    for(const file of rebuilt.files)assert.deepEqual(disk.get(file.key).bytes,file.bytes);
    if(process.argv.includes('--player')){
      const {readOnlyBinding}=await import('../vps/player-server.mjs'),{default:worker}=await import('../reader/worker.js');
      const env={PLAYER_ORIGIN:origin,PLAYER_ADMISSION_ACTIVE_KEY:'test',PLAYER_ADMISSION_KEYS:JSON.stringify({test:'ab'.repeat(32)}),PUBLISH_BUCKET:readOnlyBinding(createDiskBucket({root:join(root,'distribution'),readOnly:true}))};
      await (await import('./fixtures/chapter-world-browser.mjs')).verifyChapterWorldBrowser({origin,transport:(url,opts)=>worker.fetch(new Request(url,opts),env),gameId,ids:source.chapterOrder,cityNames:[originalCity.name,'末章專城']});
    }
    console.log('approved, rebuilt SQL formal and verified immutable uploads',{ordinal:result.value.ordinal,chapters:formal.chapters.length,files:rebuilt.files.length});
  }else assert.equal((await call(base+'/validate',ownerToken,{})).value.error,'COPY_CHAPTER_PUBLICATION_NOT_READY');
  const created=await write({op:'create-city',city:{name:'章城',numbers:{type:cap.type},battleMapId:cap.battleMapId,troops_cap:32}});
  const cityId=created.issuedCityId;
  const row=(await get()).value.cities.find(c=>c.cityId===cityId);assert.equal(row.x,null);assert.equal(row.y,null);
  await write({op:'rename-city',cityId,name:'甲城'},403,'invalid');
  await write({op:'rename-city',cityId,name:'甲城',x:1},422);
  await write({op:'rename-city',cityId,name:'甲城'});
  assert.equal((await get()).value.cities.find(c=>c.cityId===cityId).name,'甲城');
  assert.ok(!(await get(second)).value.cities.some(c=>c.cityId===cityId));
  await write({op:'edit-city',cityId,values:{name:'乙城',region:'幽州',max_prod:250,prod:100,troops_cap:20,troops:10}});
  const changed=(await get()).value.cities.find(c=>c.cityId===cityId);assert.equal(changed.prod,100);assert.equal(changed.region,'幽州');assert.equal(changed.x,null);
  await write({op:'edit-city',cityId,values:{x:123}},422);assert.equal((await get()).value.copyDigest,digest);
  const savedCity=()=>app.gameCopies.readChapterWorld(hash,gameId,chapterId).chapters[chapterId].state.cities.find(c=>c.idx===cap.runtimeSlot);
  const oldCity=savedCity();await write({op:'edit-city',cityId:cap.cityId,values:{prod:21,max_prod:500,growth:13,defence:14,troops_cap:20,troops:17}});
  const editedCity=savedCity();assert.deepEqual([editedCity.prod,editedCity.max_prod,editedCity.troops,editedCity.troops_cap],[21,500,17,20]);
  if(editedCity.raw){assert.equal(Buffer.from(editedCity.raw,'hex').readUInt16LE(14),21);assert.equal(editedCity.raw.slice(40),oldCity.raw.slice(40));}
  await write({op:'edit-city',cityId:cap.cityId,values:{faction:null,name:'錯誤'}},422);assert.equal((await get()).value.copyDigest,digest);
  await write({op:'delete-city',cityId});
  const corner={x:source.map.bounds.minX,y:source.map.bounds.minY};
  await write({op:'map-edit',edits:[{op:'cell-paint',tile:12,points:[corner]}]});
  assert.notDeepEqual((await get()).value.map,source.map);assert.deepEqual((await get(second)).value.map,source.map);
  assert.equal((await call(endpoint,ownerToken,{copyDigest:first.value.copyDigest,command:{chapterId,op:'delete-city',cityId:cap.cityId}})).status,409);
  if(process.argv.includes('--browser')) {
    await (await import('./fixtures/chapter-workspace-browser.mjs')).verifyChapterWorkspaceBrowser(ctx,origin,source.componentDefinitions);
    const saved=await get();assert.notEqual(saved.value.copyDigest,digest);digest=saved.value.copyDigest;
    assert.deepEqual((await get(second)).value.map,source.map);
  }
  const stored=()=>app.gameCopies.readChapterWorld(hash,gameId,chapterId).chapters[chapterId];
  const old=stored(),other=await get(second);
  const publicURL=base+'?workspace=public';
  const beforePublic=await call(publicURL,ownerToken);assert.equal(beforePublic.value.scope,'public');
  const update={module:'map',patch:{edits:[{op:'cell-paint',tile:13,points:[corner]}]},publicDigest:digest};
  const publicSave=await call(base,ownerToken,update);assert.equal(publicSave.status,200);digest=publicSave.value.copyDigest;
  assert.equal((await call(base,ownerToken,update)).status,409);
  const savedPublic=(await call(publicURL,ownerToken)).value.data;assert.notDeepEqual(savedPublic.map,beforePublic.value.data.map);
  assert.deepEqual((await get(second)).value.map,other.value.map);
  await write({op:'reset',confirmed:false},422);assert.equal((await get()).value.copyDigest,digest);
  await write({op:'reset',confirmed:true});
  const reset=stored();assert.deepEqual((await get()).value.map,savedPublic.map);
  assert.deepEqual(reset.state.factions,[]);assert.ok(reset.state.cities.every(c=>c.faction===null && c.governor===null));
  assert.deepEqual(reset.state.generals.map(g=>[g.generalId,g.active,g.appear_months]),old.state.generals.map(g=>[g.generalId,g.active,g.appear_months]));
  assert.ok(reset.state.generals.every(g=>g.faction===null && !g.is_monarch && g.join_faction===null));
  assert.deepEqual((await get(second)).value.cities,other.value.cities);
  const lord=reset.state.generals.find(g=>g.generalId && (g.attr&128) && !g.appear_months && g.idx!==127);
  await write({op:'create-faction',cityId:cap.cityId,monarchIdx:lord.idx});
  const f=stored().state.factions[0];assert.equal(f.capital,cap.runtimeSlot);assert.equal(stored().state.cities[f.capital].faction,f.idx);
  await write({op:'move-capital',cityId:ordinary.cityId,factionIdx:f.idx},422);
  const helpers=reset.state.generals.filter(g=>g.idx!==lord.idx && g.idx!==127 && g.generalId && (g.attr&128) && !g.appear_months).slice(0,2);
  await write({op:'chapter-patch',patch:{edits:[...helpers.map(g=>({op:'general-faction',chapterId,generalIdx:g.idx,factionId:f.idx})),{op:'city-governor',chapterId,cityIdx:f.capital,generalIdx:helpers[0].idx},{op:'set-diplomat',chapterId,factionIdx:f.idx,generalIdx:helpers[1].idx}]}});
  await write({op:'disband-faction',factionIdx:f.idx,confirmed:false},422);
  assert.equal(stored().state.cities[f.capital].governor,helpers[0].idx);
  await write({op:'disband-faction',factionIdx:f.idx,confirmed:true});
  assert.equal(stored().state.cities[f.capital].governor,null);assert.ok(helpers.every(g=>stored().state.generals[g.idx].faction===null));assert.equal(stored().state.cities[f.capital].faction,null);assert.equal(stored().state.generals[lord.idx].faction,null);
  console.log('PASS chapter-world authenticated gateway: legacy refusal, chapter scope, author/CSRF/digest checks, city CRUD, capital delete refusal and map isolation');
} finally {ctx.storage.close();rmSync(root,{recursive:true,force:true});}
