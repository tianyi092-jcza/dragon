import assert from 'node:assert/strict';
import test from 'node:test';
import {searchStructuredRoadGraph} from '../web/src/game/navigation/structuredroadsearch.js';
import {selectStructuredRoad} from '../web/src/game/navigation/structuredroadselection.js';
const edges=[[0,1],[0,2],[1,3],[2,3]].map(([fromCityIndex,toCityIndex])=>({fromCityIndex,toCityIndex,cost:40000,points:[{},{}]}));
const nodes=Array.from({length:4},()=>({ports:[]}));
edges.forEach((e,roadIndex)=>{nodes[e.fromCityIndex].ports.push({roadIndex,end:'from'});nodes[e.toCityIndex].ports.push({roadIndex,end:'to'});});
const graph={routing:'city-dijkstra-1',edges,nodes};
test('wide costs, deterministic equal cost, live ownership and fate independent of distance',()=>{
 const owners=[0,0,0,0];const q={startCityIndex:0,stopCityIndices:[3],owner:0,readCityOwner:i=>owners[i]};
 let r=searchStructuredRoadGraph(graph,q);assert.deepEqual([r.roadIndex,r.direction,r.cost,r.foreign],[2,-1,80008,false]);
 const select=()=>selectStructuredRoad(graph,{position:{kind:'city',cityIndex:3},targetCityIndex:0,command:10,...q});
 assert.equal(select().status,'selected');owners[1]=1;
 assert.equal(searchStructuredRoadGraph(graph,q).roadIndex,3);
 owners[2]=1;r=searchStructuredRoadGraph(graph,q);assert.deepEqual([r.roadIndex,r.cost,r.foreign],[2,80174,true]);assert.equal(select().status,'fate-required');
});
