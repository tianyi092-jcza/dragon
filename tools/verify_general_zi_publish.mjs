// P1：發布編譯回填武將「字」（Web 展示欄位，不進規則門）。
// 字只存於遊戲級定義（game.generals[id].zi）；章節槽位歷史資料沒有，故在
// PublishedPacks.prepare 序列化前按 generalId 回填，槽位自帶 zi 時保留章內覆蓋。
// 用法：node --test tools/verify_general_zi_publish.mjs（cwd=web-port）
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { register } from 'node:module';

register('../vps/text-loader.mjs', import.meta.url);
const { openStorage } = await import('../vps/sqlite-port.mjs');
const { PublishedPacks } = await import('../server/playpacks.js');
const { installedSourcePolicy } = await import('../server/sourcecatalogpolicy.js');
const { attachGeneralZi } = await import('../web/src/content/authoring/gamesource.js');

test('attachGeneralZi 定義層回填、槽位優先、未知跳過、冪等', () => {
  const states = {
    ch1: {
      generals: [
        { idx: 0, generalId: 'g1', zi: '' },
        { idx: 1, generalId: 'g2', zi: '章內字' },
        { idx: 2, generalId: null },
        { idx: 3, generalId: 'missing' },
        { idx: 4, generalId: 'g3' },
      ],
    },
    ch2: { generals: [{ idx: 0, generalId: 'g1' }] },
  };
  const generals = { g1: { zi: '孟德' }, g2: { zi: '定義字' }, g3: { zi: '' } };
  // ch1 槽0 + ch2 槽0 各補一次；ch1 其餘不動。
  assert.equal(attachGeneralZi(states, generals), 2);
  assert.equal(states.ch1.generals[0].zi, '孟德');
  assert.equal(states.ch1.generals[1].zi, '章內字');
  // 空槽／未知 id／定義 zi 為空：不寫入欄位（保持原樣，不造空字串）。
  assert.equal(states.ch1.generals[2].zi, undefined);
  assert.equal(states.ch1.generals[3].zi, undefined);
  assert.equal(states.ch1.generals[4].zi, undefined);
  assert.equal(states.ch2.generals[0].zi, '孟德');
  assert.equal(attachGeneralZi(states, generals), 0);
  assert.equal(attachGeneralZi(states, undefined), 0);
  assert.throws(() => attachGeneralZi(null, generals), /chapter states required/);
});

const GAME = 'dddddddd-dddd-4ddd-dddd-dddddddddddd';
const DEF = 'a'.repeat(64);
const storage = openStorage(':memory:');
const principal = () => ({ id: 'u1', role: 'author', epoch: 1, must_change: 0 });
const policy = installedSourcePolicy(readFileSync('server/pinned/world-manifest.txt'), readFileSync('server/pinned/entity-manifest.txt'));
// 只讀本包實際要的 8 張季圖（視覺角色 SHA 在 policy 內，逐檔核對）。
const runtimeAssets = {
  definition: () => ({ definitionDigest: DEF }),
  readShared: async (_token, paths) => ({ readWeb: path => new Uint8Array(readFileSync(join('web', path))) }),
};
const packs = new PublishedPacks({ storage, principal, runtimeAssets });
const reference = { gameId: GAME, draftRevision: '1', sourceDigest: 'b'.repeat(64) };
const geography = new Uint8Array(384 * 256);
const compiled = {
  terrainBytes: new Uint8Array([1]), roadGraph: { version: 2, nodes: [], edges: [] },
  roadCost: new Uint8Array([2]), roadOffsetBytes: new Uint8Array([3]),
  minimapGeography: geography, roadMask: new Uint8Array(384 * 256),
  width: 384, height: 256, compatibilityAssetMode: 'source-explicit',
};
function sampleGame(slots) {
  return {
    gameId: GAME, chapterOrder: ['ch1'],
    chapters: { ch1: { chapterId: 'ch1', name: '第一章', state: { cities: [{ idx: 0, cityId: 'c0', name: '城', view: 1 }], generals: slots } } },
    cities: { c0: { cityId: 'c0', runtimeSlot: 0, name: '城' } },
    generals: {
      'g-ke': { name: '曹操', zi: '孟德', hao: '' },
      'g-liu': { name: '劉備', zi: '玄德', hao: '' },
    },
    map: { bounds: { minX: 0, minY: 0, width: 384, height: 256 } },
    ruleProfile: { id: 'r' },
  };
}

test('發布快照按定義層回填「字」，槽位自帶值優先，作者原始 JSON 不被改動', async () => {
  storage.transactionSync(() => {
    storage.sql.exec('CREATE TABLE copy_origins (game_id TEXT PRIMARY KEY, registry_id TEXT NOT NULL, definition_digest TEXT NOT NULL, catalog_root TEXT NOT NULL, profile_revision TEXT NOT NULL, baseline_root TEXT NOT NULL, baseline_length INTEGER NOT NULL, baseline_digest TEXT NOT NULL, source_digest TEXT NOT NULL, dependency_digest TEXT NOT NULL)');
    storage.sql.exec('INSERT INTO copy_origins VALUES(?,?,?,?,?,?,?,?,?,?)', GAME, policy.registryId, DEF, 'c'.repeat(64), policy.profileRevision, 'd'.repeat(64), 1, 'e'.repeat(64), reference.sourceDigest, 'f'.repeat(64));
  });
  const slots = [
    { idx: 0, generalId: 'g-ke', name: '曹操', zi: '', hao: '' },
    { idx: 1, generalId: 'g-liu', name: '劉備', zi: '章內玄德', hao: '' },
  ];
  const game = sampleGame(slots);
  const ticket = await packs.prepare('h1', { game, reference, compiled });
  const snapshot = packs.snapshotPrepared('h1', ticket);
  const state = JSON.parse(snapshot.chapters[0].state_json);
  assert.equal(state.generals[0].zi, '孟德');
  assert.equal(state.generals[1].zi, '章內玄德');
  // 產生出去的只有快照：作者側槽位仍是原樣（空字＋章內覆蓋值）。
  assert.equal(slots[0].zi, '');
  assert.equal(slots[1].zi, '章內玄德');
  assert.equal(game.chapters.ch1.state.generals[0].zi, '');
});

test('無遊戲級定義（舊副本）時發布不受影響', async () => {
  const slots = [{ idx: 0, generalId: 'g-ke', name: '曹操', zi: '', hao: '' }];
  const game = sampleGame(slots);
  delete game.generals;
  const ticket = await packs.prepare('h1', { game, reference, compiled });
  const state = JSON.parse(packs.snapshotPrepared('h1', ticket).chapters[0].state_json);
  assert.equal(state.generals[0].zi, '');
  assert.equal(slots[0].zi, '');
});
