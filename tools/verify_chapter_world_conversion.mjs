// CW2：預設純記憶體；--dev <gameId> 只讀指定本地 copy，比對每一章的真實編譯結果。
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { convertSharedChapterWorlds, materializeChapterWorld, encodeChapterWorld } from '../server/chapterworldsource.js';
import { compileGameSource } from '../web/src/content/authoring/trialcompile.js';
import { mapExtentOptionFor } from '../server/copyprofile.js';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const args = process.argv.slice(2);
let source;
if(args[0]==='--stdin-sha') {
  assert.equal(args.length,2);assert.match(args[1],/^[a-f0-9]{64}$/);
  const bytes=readFileSync(0);assert.equal(sha(bytes),args[1]);source=JSON.parse(bytes);
} else if (args.length) {
  assert.ok(args.length === 2 && args[0] === '--dev' && /^[a-f0-9-]{36}$/.test(args[1]));
  const db = new DatabaseSync('.dragon-analysis/basemaps-dev-store/editor.sqlite', { readOnly: true });
  try {
    const row = db.prepare('SELECT data_json FROM game_copies WHERE game_id=?').get(args[1]);
    assert.ok(row, 'requested local copy required'); source = JSON.parse(row.data_json);
  } finally { db.close(); }
} else source = { schemaVersion: 1, gameId: 'fixture', map: { placements: [], roads: [] }, cities: { city: { cityId: 'city', name: '公共城' } },
  chapters: { a: { chapterId: 'a', state: { troops: 10 } }, b: { chapterId: 'b', state: { troops: 20 } } }, chapterOrder: ['a', 'b'], generals: {} };
assert.throws(() => convertSharedChapterWorlds({ ...source, compatibility: {slotBindings: {cities: {}}} }), /shared city slot bindings disagree/);
const before = JSON.stringify(source);
const { manifest, records } = convertSharedChapterWorlds(source);
const persisted = JSON.parse(JSON.stringify(manifest));
assert.equal(records.size, 1);
assert.ok(!Object.hasOwn(persisted, 'map') && !Object.hasOwn(persisted, 'cities'));
assert.throws(() => convertSharedChapterWorlds(persisted), /expected shared/);
const compiled = args.length ? compileGameSource(source, sha, mapExtentOptionFor(source.map)) : null;
for (const chapterId of source.chapterOrder) {
  const one = materializeChapterWorld(persisted, chapterId, records);
  assert.deepEqual(one, { ...source, chapterOrder: [chapterId], chapters: { [chapterId]: source.chapters[chapterId] } });
  if (compiled) {
    const { sourceDigest, chapterDigests, ...geography } = compileGameSource(one, sha, mapExtentOptionFor(one.map));
    const { sourceDigest: allDigest, chapterDigests: allChapters, ...original } = compiled;
    assert.deepEqual(geography, original); assert.deepEqual(chapterDigests, { [chapterId]: allChapters[chapterId] });
  }
}
const [first, second] = source.chapterOrder;
const originalText = records.get(persisted.publicWorldDigest), changed = JSON.parse(originalText);
Object.values(changed.cities)[0].name += '（本章）';
// 在同一位置解除一個落點，模擬尚待重畫道路的作者草稿。這個負例不宣稱可發布。
changed.map.placements = changed.map.placements.slice(1);
const record = encodeChapterWorld(changed);
records.set(record.digest, record.text); persisted.chapters[first].worldDigest = record.digest;
assert.deepEqual(materializeChapterWorld(persisted, first, records).cities, changed.cities);
assert.deepEqual(materializeChapterWorld(persisted, first, records).map, changed.map);
assert.deepEqual(materializeChapterWorld(persisted, second, records).cities, source.cities);
assert.deepEqual(materializeChapterWorld(persisted, second, records).map, source.map);
assert.equal(records.get(persisted.publicWorldDigest), originalText);
records.delete(record.digest); assert.throws(() => materializeChapterWorld(persisted, first, records), /missing or corrupt/);
records.set(record.digest, originalText); assert.throws(() => materializeChapterWorld(persisted, first, records), /missing or corrupt/);
assert.equal(JSON.stringify(source), before);
console.log(JSON.stringify({ chapters: source.chapterOrder.length, cities: Object.keys(source.cities).length, sourceBytes: Buffer.byteLength(before), manifestBytes: Buffer.byteLength(JSON.stringify(manifest)), uniqueWorldBytes: Buffer.byteLength(originalText), compiledAll: !!compiled }));
