// Read-only local published middle-1; dispatch and capture in memory, no saves.
import assert from 'node:assert/strict';
import { localFormalChapter } from './local_formal_chapter.mjs';
import { createPlayerEnvironment } from '../web/src/player/playerenvironment.js';
import { prepareScenario, scenarioGridRoadContext } from '../web/src/game/scenarioassembly.js';
import { initializeFreshPlayerAdvisor, bindNativePlayerFactionPointer } from '../web/src/game/nativefactions.js';
import { createOriginalBattleRng } from '../web/src/game/battle/originalrng.js';
import { aiTick, buildArmies, initializeStrategicDiplomacy, monthlyDiplomacyAI, tickStrategicCity, tickStrategicWarEvents } from '../web/src/game/ai.js';

const gameId = process.argv[2];
assert.ok(gameId, 'Specify the local published game UUID');
const pack = await localFormalChapter(gameId, 'middle-1');
const env = createPlayerEnvironment(pack, { playerFaction: 15, mapExtent: true });
await env.world.roads.loadRoadGraph();
const { scenario: sc } = await prepareScenario({ ...env, mode: 'fresh', idx: 0, mapExtent: true });
assert.ok(scenarioGridRoadContext(sc));
buildArmies(sc);
initializeFreshPlayerAdvisor(sc);
bindNativePlayerFactionPointer(sc, 'middle-1 neutral expansion');
const app = { scenario: sc, originalRng: createOriginalBattleRng({ ch: 0, cl: 0, dh: 1 }),
  gamebar: { enqueueTalkMessage(m) { m.onClose?.(); m.onComplete?.(); } } };
const faction = sc.factions[7], city = sc.cities[faction.capital];
assert.equal(city.name.trim(), '汝南');
const neutral = city.strategicNeighbours.filter(i => sc.cities[i]?.faction === null);
assert.ok(neutral.length > 0);
const relation = sc.diplomacy[7][0]; // neighbouring 舞陽 is peaceful Cao territory
assert.ok(relation >= 0x80);
assert.equal(faction.target_faction, null);
assert.equal(tickStrategicCity(app, city.idx), false);
assert.equal(city.attr & 0xc0, 0);
assert.equal(sc.legions.length, 0);

initializeStrategicDiplomacy(app);
assert.ok(sc.strategicEventSlots.some(e => e?.type === 1 && e.arg0 === 7 && e.arg1 === 24));
for (let i = 0; i < 327; i++) tickStrategicWarEvents(app);
assert.equal(faction.target_faction, 24);
assert.equal(sc.factions[5].target_faction, null, '劉表 starts below the empty-target money gate');
assert.equal(tickStrategicCity(app, city.idx), true);
assert.equal(city.attr & 0xc0, 0xc0);
assert.equal(faction.strategic_city_primary, city.idx);
assert.deepEqual(sc.legions.filter(l => l.faction === 7).map(l => l.targetCity), [city.idx]);

// Same city/legion pump as the player, no pre-set troops, victory or target city.
const sieges = new Set();
let taken;
for (let tick = 0; tick < 12000 && taken === undefined; tick++) {
  aiTick(app, { cityIndex: sc._cityTickCursor ?? 0, legionBatchStart: sc._legionBatchCursor ?? 0, hour: (tick >> 3) % 24 });
  assert.ok(!app._strategicBattleFailure, JSON.stringify(app._strategicBattleFailure));
  for (const l of sc.legions.filter(l => l.faction === 7 && l._engagement?.kind === 'siege')) {
    assert.ok(neutral.includes(l.targetCity), 'neutral command must not attack a peaceful faction');
    sieges.add(l.targetCity);
  }
  taken = neutral.find(i => sc.cities[i].faction === 7);
}
assert.ok(sieges.has(taken), 'a besieged neutral neighbour must actually change owner');
assert.equal(faction.n_cities, 2);
assert.ok(sc.diplomacy[7][0] >= 0x80 && sc.diplomacy[0][7] >= 0x80);
// Controlled next diplomacy pass, not a claim about when Liu Biao becomes rich.
// Change only his treasury; let 2F71 and the event wheel write his actual target.
const biao = sc.factions[5], xinye = sc.cities[101];
assert.equal(xinye.faction, biao.idx);
assert.equal(biao.target_faction, null);
biao.money = ((16 * biao.n_cities + 96) + 1) * 256;
monthlyDiplomacyAI(app);
assert.ok(sc.strategicEventSlots.some(e => e?.type === 1 && e.arg0 === 5 && e.arg1 === 24));
for (let i = 0; i < 327 && biao.target_faction === null; i++) tickStrategicWarEvents(app);
assert.equal(biao.target_faction, 24);
assert.equal(tickStrategicCity(app, xinye.idx), true);
assert.equal(xinye.attr & 0xc0, 0xc0);
assert.ok(sc.legions.some(l => l.faction === 5 && l.targetCity === xinye.idx));
console.log(`middle-1: 劉闢由${city.name}出兵，攻取${sc.cities[taken].name}；劉表過資金門後為新野編軍`);
