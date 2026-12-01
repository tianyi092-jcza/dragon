// Read-only inventory of saved authoring references before implementing city slot removal.
// No snapshot loading, resets, compilation or writes. Counts are not deletion permission.
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { convertLiveChapterCities } from '../web/src/content/authoring/chaptercityconversion.js';

const [id] = process.argv.slice(2);
assert.match(id, /^[a-f0-9-]{36}$/);
const db = new DatabaseSync('.dragon-analysis/basemaps-dev-store/editor.sqlite', { readOnly: true });
let game;
try {
  game = JSON.parse(db.prepare('SELECT data_json FROM game_copies WHERE game_id=?').get(id).data_json);
} finally { db.close(); }
assert.ok(!game.worldFormat, 'supply the pre-conversion source');
const definitions = Object.values(game.cities);
const { chapters } = convertLiveChapterCities(game, definitions);
const slots = new Map(definitions.map(city => [city.cityId, city.runtimeSlot]));
const placed = new Set(game.map.placements.map(p => p.cityId));
const roads = new Set(game.map.roads.flatMap(r => [r.fromCityId, r.toCityId]));
const report = game.chapterOrder.map(chapterId => {
  const { cities, factions } = chapters[chapterId];
  const state = game.chapters[chapterId].state;
  const refs = factions.flatMap(f => [f.capitalCityId, f.strategicCityPrimaryId, f.strategicCitySecondaryId]).filter(id => id !== null);
  const neighbours = Object.values(cities).flatMap(c => c.initializer.neighbourCityIds).filter(id => id !== null);
  const events = state.nativeStrategicEventRaw;
  if (events !== undefined) assert.match(events, /^[a-f0-9]{2048}$/i);
  // Counterfactual: if a middle row were unbound then spliced, distinguish
  // references to the removed identity from surviving targets that would shift.
  const ordered = Object.keys(cities).sort((a, b) => slots.get(a) - slots.get(b));
  const probe = ordered[Math.floor(ordered.length / 2)];
  const survivingNeighbours = Object.entries(cities).filter(([id]) => id !== probe).flatMap(([, c]) => c.initializer.neighbourCityIds).filter(id => id !== null);
  const survivingRefs = [...refs, ...survivingNeighbours];
  const middleRemoval = { cityId: probe, slot: slots.get(probe), incoming: survivingRefs.filter(id => id === probe).length,
    shiftedTargets: survivingRefs.filter(id => slots.get(id) > slots.get(probe)).length };
  return { chapterId, middleRemoval, slots: Object.keys(cities).length, unboundWithoutRoad: Object.keys(cities).filter(id => !placed.has(id) && !roads.has(id)).length,
    factionRefSlots: refs.length, neighbourRefSlots: neighbours.length, legionRecords: state.legions?.length ?? null,
    occupiedEvents: events === undefined ? null : events.match(/.{8}/g).filter(record => record.slice(0, 2) !== '00').length };
});
console.log(JSON.stringify(report, null, 2));
