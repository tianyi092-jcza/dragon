import assert from 'node:assert/strict';
import test from 'node:test';
import { commitPlayerFormation } from '../web/src/game/playerformation.js';

test('no capital and no fallback city rejects the player order without spending reserves or appointing a commander', () => {
  const faction = { idx: 0, capital: null, reserve_cav: 230, reserve_inf: 240, reserve_arc: 205, n_legions: 0 };
  const gen = { idx: 1, status: 0 };
  const sc = { factions: [faction], generals: [gen], cities: [], legions: [], nativeLegionSlots: { version: 1, records: [] } };
  const before = structuredClone(sc);
  const result = commitPlayerFormation({ ...sc, citiesOf: () => [] }, faction, {
    gen, remRes: [1300, 0, 50], totalTroops: 5400, units: [0, 1, 1, 1, 2, 2].map((type, i) => ({ type, troops: [1000,800,800,800,1000,1000][i] })),
  });
  assert.equal(result, null);
  assert.deepEqual(sc, before);
});
