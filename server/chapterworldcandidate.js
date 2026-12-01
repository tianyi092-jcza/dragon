import { convertLiveChapterCities } from '../web/src/content/authoring/chaptercityconversion.js';

import { compileGameSource } from '../web/src/content/authoring/trialcompile.js';
import { mapExtentOptionFor } from './copyprofile.js';

// Precommit only: snapshot the selected chapter's own assets together with its
// projected rows. No registry pin, formal slot or pack installation here.
export async function prepareChapterCandidate(packs, token, game, reference, sha) {
  const compiled = compileGameSource(game, sha, mapExtentOptionFor(game.map));
  const state = projectChapterCandidateState(game, compiled);
  const [id] = game.chapterOrder;
  const projected = {...game, chapters:{[id]:{...game.chapters[id],state}}};
  const ticket = await packs.prepare(token, {game:projected,reference,compiled});
  return packs.snapshotPrepared(token,ticket);
}

// Internal rehearsal only. The persisted manifest, not caller-supplied IDs,
// owns the complete order. Never return a partial batch or authorize issuance.
export async function prepareSavedChapterCandidates(store, packs, token, reference, sha) {
  const {gameId, draftRevision, sourceDigest} = reference;
  const saved = store.read(token,gameId);
  if (saved.copyDigest !== sourceDigest) throw new Error('COPY_CHANGED');
  const {worldFormat,chapterOrder,chapters} = saved.data;
  if (worldFormat !== 'chapter-world-1' || saved.data.gameId !== gameId || !chapterOrder.length ||
      new Set(chapterOrder).size !== chapterOrder.length || Object.keys(chapters).length !== chapterOrder.length ||
      !chapterOrder.every(id => Object.hasOwn(chapters,id) && chapters[id].chapterId === id)) throw new RangeError('invalid saved chapter inventory');
  const snapshots = [];
  for (const id of chapterOrder) {
    const game = store.readChapterWorld(token,gameId,id,{expectedDigest:sourceDigest});
    snapshots.push(await prepareChapterCandidate(packs,token,game,{gameId,draftRevision,sourceDigest},sha));
  }
  if (store.read(token,gameId).copyDigest !== sourceDigest) throw new Error('COPY_CHANGED');
  return {chapters:[...chapterOrder], snapshots};
}

// Detached single-chapter player input. Never replace the authoring raw table.
export function projectChapterCandidateState(game, compiled) {
  if (game.chapterOrder.length !== 1) throw new RangeError('single chapter required');
  const [id] = game.chapterOrder;
  const definitions = Object.values(game.cities);
  const { cities } = convertLiveChapterCities(game, definitions).chapters[id];
  const nodes = compiled.roadGraph.nodes;
  if (nodes.length !== definitions.length || definitions.some(c => nodes[c.runtimeSlot]?.cityId !== c.cityId))
    throw new RangeError('candidate chapter graph bindings disagree');
  const slots = new Map(nodes.map((n, index) => [n.cityId, index]));
  const state = structuredClone(game.chapters[id].state);
  const records = state.nativeCityRecordRaw;
  if (state.cities.length !== nodes.length || !Array.isArray(records) || records.length > nodes.length)
    throw new RangeError('candidate chapter city table length mismatch');
  for (const [index, city] of state.cities.entries()) {
    if (city.idx !== index || (city.cityId != null && city.cityId !== nodes[index]?.cityId))
      throw new RangeError('candidate chapter row identity mismatch');
    if (typeof city.raw === 'string') continue;
    const init = cities[nodes[index].cityId].initializer;
    city.strategicNeighbours = init.neighbourCityIds.map(id => {
      if (id === null) return 255;
      const slot = slots.get(id);
      if (slot === 255) throw new RangeError('candidate neighbour collides with sentinel');
      return slot;
    });
    // A converted prefix row still has a physical record; fresh, cache and
    // byte readers consume that record. Preserve every other byte verbatim.
    if (index >= records.length) continue;
    const raw = records[index];
    if (typeof raw !== 'string' || !/^[0-9a-f]{64}$/i.test(raw) || city.strategicNeighbours.some(slot => slot > 255))
      throw new RangeError('unrepresentable candidate city record');
    const bytes = Buffer.from(raw, 'hex');
    bytes[0] = init.attr; bytes[0x15] = init.disaster_event; bytes[0x17] = init._aiCooldown;
    bytes[0x18] = init.cityCacheByte; bytes[0x1a] = init._strategicLastFaction; bytes[0x1b] = init.strategicBorderCount;
    bytes.set(city.strategicNeighbours, 0x1c);
    records[index] = bytes.toString('hex');
  }
  return state;
}
