import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {admitPlayerChapter} from '../../web/src/player/playerchapters.js';
import {loadPlayerPack} from '../../web/src/player/playerpack.js';
import {TRIAL_COMPILER_REVISION} from '../../web/src/content/authoring/trialcompile.js';
import {createPlayerEnvironment} from '../../web/src/player/playerenvironment.js';
import {prepareScenario,scenarioGridRoadContext} from '../../web/src/game/scenarioassembly.js';
import {GameBar} from '../../web/src/ui/gamebar.js';
import {createOriginalBattleRng} from '../../web/src/game/battle/originalrng.js';
import {Clock} from '../../web/src/game/clock.js';
import {publishLegacyLegionRecord} from '../../web/src/game/nativelegions.js';
import {countLegionActivation} from '../../web/src/game/legioncounts.js';
import {performLegionSlotAction} from '../../web/src/game/ai.js';
import {snapshotState,admitSavedScenario} from '../../web/src/game/savegame.js';
import {createGameSaveStore} from '../../web/src/core/gamesavestore.js';
import {createPlayerSaveStore} from '../../web/src/player/playersaves.js';
import {gameSaveMemoryIDB} from '../gamesave_mock.mjs';

export async function verifyGuanRoute({reader,selection,chapterId,gameId}) {
  const db=gameSaveMemoryIDB(),store=createGameSaveStore({gameId,databaseName:'isolated-guan',getIndexedDB:()=>db.indexedDB});
  const prepare=async cold=>{
    const session=await admitPlayerChapter({reader,selection,chapterId});
    const pack=await loadPlayerPack({session,compilerRevision:TRIAL_COMPILER_REVISION,mapExtent:true,maxTotalBytes:128*1024*1024,readStatic:async path=>{const bytes=readFileSync('web/'+path);return {bytes,contentType:'image/png',sha256:createHash('sha256').update(bytes).digest('hex')};}});
    assert.equal(pack.chapter.name,'呂布歸天');const env=createPlayerEnvironment(pack,{playerFaction:4,mapExtent:true});await env.world.roads.loadRoadGraph();
    const saves=createPlayerSaveStore({environment:env,store}), snapshot=cold?(await saves.get(0)).snapshot:null;
    const {scenario}=await prepareScenario({...env,...(cold?admitSavedScenario(snapshot,{...env,data:env.content.data}):{idx:0}),mode:cold?'restore':'fresh',mapExtent:true});
    const app={...env,scenario,scenarioIdx:0,clock:new Clock({startYear:scenario.start.year,startMonth:scenario.start.month,startDay:scenario.start.day}),originalRng:createOriginalBattleRng({ch:1,cl:2,dh:3})};
    return {app,saves,close(){pack.close();session.close();}};
  };
  const hot=await prepare(false);let mid,slot;
  try{
    const sc=hot.app.scenario,[home,enemy]=[sc.cities[93],sc.cities[103]];assert.deepEqual([home.name,enemy.name,home.faction,enemy.faction],['關城','葭萌關',4,3]);
    assert.equal(sc.diplomacy[4][3],176); // Original opening is peaceful. Controlled war in this temporary playthrough only.
    sc.diplomacy[4][3]=sc.diplomacy[3][4]=0;
    slot=sc.generals.find(g=>g.faction===4 && g.active && !g.is_monarch && g.status===0).idx;
    const a={slot,generalIdx:slot,x:home.x,y:home.y,faction:4,status:0x80,troops:80,commandState:0,moveDelay:1,movePeriod:3};countLegionActivation(sc,a);const army=publishLegacyLegionRecord(sc,a,'guan route fixture');
    const bar=Object.assign(Object.create(GameBar.prototype),{app:hot.app});assert.ok(bar.assignMarchOrder(army,enemy,false));
    for(let i=0;i<5;i++)performLegionSlotAction(hot.app,army);
    assert.equal(army.roadPosition.kind,'road');const edge=scenarioGridRoadContext(sc).graph.edges[army.roadPosition.roadIndex];assert.deepEqual([edge.fromCityIndex,edge.toCityIndex],[93,103]);
    mid=[army.x,army.y,{...army.roadPosition}];await hot.saves.put(snapshotState(hot.app,0,'關城至葭萌關途中'));
  }finally{hot.close();}
  const cold=await prepare(true);
  try{const army=cold.app.scenario.legions.find(l=>l.slot===slot);assert.deepEqual([army.x,army.y,army.roadPosition],mid);
    for(let i=0;i<40&&!army._engagement;i++)performLegionSlotAction(cold.app,army);
    assert.equal(army._engagement?.target?.cityIdx,103);assert.ok(!cold.app._strategicBattleFailure);console.log('CW5 verified road-131',{mid,contact:army._engagement});
  }finally{cold.close();}
}
