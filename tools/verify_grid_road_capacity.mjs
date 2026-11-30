// Isolated maximum-extent template: 480 towns, 916 physical roads plus a long coastal detour.
import assert from 'node:assert/strict';
import { openStorage } from '../vps/sqlite-port.mjs';
import { SystemBaseMapStore } from '../server/systembasemapstore.js';
import { readInstalledEditorSource } from './editor_builtin_source.mjs';
import { convertInstalledSystemBaseMap } from './system_base_map_conversion.mjs';
import { BUILTIN_RESOURCES } from '../web/src/content/builtinresources.generated.js';
import { buildRoad } from '../web/src/content/authoring/roadedit.js';
import { reconcileCellRoads } from '../server/copyprofile.js';
import { projectStructuredRoadGraph } from '../web/src/content/authoring/structuredroadgraph.js';
import { searchStructuredRoadGraph } from '../web/src/game/navigation/structuredroadsearch.js';
import { createWorldGridRoads,advanceGridMarch } from '../web/src/game/navigation/worldgridroads.js';
import { pathToFileURL } from 'node:url';
export function installLargeGrid(content) {
 const original=Object.values(content.cities).sort((a,b)=>a.runtimeSlot-b.runtimeSlot);
 const bounds={minX:-40,minY:-40,width:464,height:336,tileSize:16}, n=464*336;
 const plane=Buffer.alloc(n*2), at=({x,y})=>2*((y+40)*464+x+40);
 const place=(p,t)=>plane.writeUInt16LE(t,at(p));
 const example=Object.values(content.cities)[0]; content.cities={};content.selectionGroups=[];
 const placements=[],roads=[],cities=new Map();
 for(let i=0;i<480;i++) {
   const cityId=original[i]?.cityId ?? `${content.gameId ?? 'system-base-map'}#grid-city-${i}`,p={cityId,id:`p-${i}`,x:-32+(i%24)*19,y:-35+Math.floor(i/24)*16};
   placements.push(p);cities.set(cityId,p);place(p,205);
   content.cities[cityId]={...(original[i]??example),cityId,runtimeSlot:i,x:p.x,y:p.y};
 }
 const tiles=(x,y)=>plane.readUInt16LE(at({x,y}));
 function link(a,b,via=[]) {
   const path=[],verts=[placements[a],...via,placements[b]];
   for(let i=1;i<verts.length;i++) {
     let {x,y}=verts[i-1]; const end=verts[i];
     while(x!==end.x || y!==end.y){x+=Math.sign(end.x-x);y+=Math.sign(end.y-y);path.push({x,y});}
   }
   path.pop();path.forEach((p,i)=>place(p,i===0||i===path.length-1?212:184));
   roads.push({...buildRoad({fromCityId:placements[a].cityId,toCityId:placements[b].cityId,geometry:path,cities,roads:[],tiles,travelKind:'land'},bounds),id:`road-${a}-${b}`});
 }
 for(let i=0;i<480;i++){if(i%24!==23)link(i,i+1);if(i<456)link(i,i+24);}
 link(0,456,[{x:-38,y:-35},{x:-38,y:269}]);
 content.map={format:'cell-map-1',bounds,placements,roads,cellsLE:plane.toString('base64'),geographyBits:Buffer.alloc(n).toString('base64')};
 return {placements,bounds,roads};
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
 const {template}=convertInstalledSystemBaseMap(readInstalledEditorSource(),BUILTIN_RESOURCES.sourceDigest);
 const storage=openStorage(':memory:');
 try {
 const store=new SystemBaseMapStore({storage,principal:()=>({id:'admin',role:'admin'}),loadInitialTemplate:()=>template});
 const copy=(await store.initialize('admin')).template, content=copy.content;
 const {placements,bounds,roads}=installLargeGrid(content);
 const removed=roads.splice(411,1)[0];const began=performance.now();
 reconcileCellRoads(content);
 assert.ok(content.map.roads.some(r=>r.fromCityId===removed.fromCityId && r.toCityId===removed.toCityId || r.toCityId===removed.fromCityId && r.fromCityId===removed.toCityId));
 const saved=store.save('admin',copy);assert.equal(store.capture().digest,saved.digest);
 const ms=Math.round(performance.now()-began),list=content.map.roads;
 const cityIds=placements.map(p=>p.cityId),graph=projectStructuredRoadGraph(list,{placements,identity:{cityIds,indexByCityId:Object.fromEntries(cityIds.map((id,i)=>[id,i]))}},bounds);
 const runtime=createWorldGridRoads({...bounds,assets:{roadGraph:'memory'}},{assertCurrent(){},fetcher:async()=>Response.json(graph)});
 const g=await runtime.loadRoadGraph();assert.equal(g.edges.length,917);assert.ok(g.edges.some(e=>e.cost>255));
 const start=performance.now();for(let i=1;i<480;i++)assert.equal(searchStructuredRoadGraph(g,{startCityIndex:0,stopCityIndices:[i],owner:0,readCityOwner:()=>0}).status,'found');
 const army={x:placements[0].x,y:placements[0].y,roadPosition:{kind:'city',cityIndex:0},targetNode:24,faction:0,status:128,commandState:0};
 const sc={cities:placements.map(()=>({faction:0})),legions:[army]};const occupied=new Map([[`${army.x},${army.y}`,1]]);const movement={readTile:(x,y)=>occupied.get(`${x},${y}`)??0,writeTile:(x,y,n)=>occupied.set(`${x},${y}`,n)};
 assert.equal(advanceGridMarch(sc,army,{graph:g,movement}),'moved');assert.ok(army.x<0);assert.equal(army.roadPosition.kind,'road');
 const hostile=g.edges[army.roadPosition.roadIndex].points[army.roadPosition.pointIndex+army.roadPosition.direction];
 occupied.set(`${hostile.x},${hostile.y}`,1);
 assert.throws(()=>advanceGridMarch(sc,army,{graph:g,movement}),e=>e.point?.x===hostile.x && e.point?.y===hostile.y && e.point.x<0);
 console.log({roads:g.edges.length,points:g.edges.reduce((s,e)=>s+e.points.length,0),saveMs:ms,queries:479,searchMs:Math.round(performance.now()-start)});
 } finally {storage.close();}
}
