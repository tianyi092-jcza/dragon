// CW2：離線作者源轉換。world 記錄與 copy 正文分開，不把 N 張大圖塞入一個 JSON。
// 正式讀取舊 copy 不呼叫轉換器。呼叫者必須以已准入的完整遊戲作為輸入。
import { createHash } from 'node:crypto';

export const worldFields = Object.freeze( ['map', 'cities', 'componentDefinitions', 'selectionGroups', 'mapEditorAssets', 'mapOrigin', 'compatibilityAssets']);
const digest = text => createHash('sha256').update(text).digest('hex');

export function encodeChapterWorld(world) {
  if (!world.map || !world.cities || Object.keys(world).some(key => !worldFields.includes(key)))
    throw new RangeError('invalid chapter world fields');
  const text = JSON.stringify(world);
  if (Buffer.byteLength(text) > 64 * 1024 * 1024) throw new RangeError('chapter world exceeds 64 MiB');
  return { digest: digest(text), text };
}

export function convertSharedChapterWorlds(source) {
  if (source.schemaVersion !== 1 || Object.hasOwn(source, 'worldFormat') || Object.hasOwn(source, 'publicWorldDigest'))
    throw new RangeError('expected shared game source');
  const { chapters, ...game } = source;
  const world = {};
  for (const key of worldFields) if (Object.hasOwn(game, key)) {
    world[key] = game[key];
    delete game[key];
  }
  // 物化時城槽只按該章城檔投影；舊雙表不一致不能藉轉換靜默改寫。
  const bindings = game.compatibility?.slotBindings?.cities;
  if (bindings !== undefined && (!bindings || typeof bindings !== 'object' || Array.isArray(bindings) ||
      Object.keys(bindings).length !== Object.keys(world.cities).length ||
      Object.entries(world.cities).some(([id, city]) => !Object.hasOwn(bindings, id) || bindings[id] !== city.runtimeSlot)))
    throw new RangeError('shared city slot bindings disagree with definitions');
  const record = encodeChapterWorld(world);
  const ids = source.chapterOrder;
  if (new Set(ids).size !== ids.length || Object.keys(chapters).length !== ids.length ||
      ids.some(id => !Object.hasOwn(chapters, id) || chapters[id].chapterId !== id || Object.hasOwn(chapters[id], 'worldDigest')))
    throw new RangeError('invalid shared chapter inventory');
  // 舊章的勢力、首都、駐兵、人物、章別覆寫及原始槽保持原樣，不能套新章初值。
  const manifest = structuredClone({ ...game, worldFormat: 'chapter-world-1', publicWorldDigest: record.digest,
    chapters: Object.fromEntries(ids.map(id => [id, { ...chapters[id], worldDigest: record.digest }])) });
  return { manifest, records: new Map([[record.digest, record.text]]) };
}

// 編譯／編輯時取得單一章與它自己的 world；不查 publicWorldDigest 或首章作為後備。
export function materializeChapterWorld(manifest, chapterId, records) {
  if (manifest.worldFormat !== 'chapter-world-1' || !manifest.chapterOrder.includes(chapterId)) throw new RangeError('unknown chapter world');
  const { worldDigest, ...chapter } = manifest.chapters[chapterId];
  const text = records.get(worldDigest);
  if (typeof text !== 'string' || digest(text) !== worldDigest) throw new RangeError(`missing or corrupt world: ${chapterId}`);
  const { worldFormat, publicWorldDigest, chapters, ...game } = manifest;
  const one = { ...structuredClone(game), ...JSON.parse(text), chapterOrder: [chapterId], chapters: { [chapterId]: structuredClone(chapter) } };
  // 相容表不是另一份現行城檔。保留原本無此表的格式及共用武將槽。
  if (one.compatibility?.slotBindings?.cities !== undefined)
    one.compatibility.slotBindings.cities = Object.fromEntries(Object.entries(one.cities).map(([id, city]) => [id, city.runtimeSlot]));
  return one;
}
