// Assemble detached candidates only. Chapter order is the approved pin order.
import {createHash} from 'node:crypto';
import {MAX_METADATA_BYTES, requireValue, runtimeBase} from '../reader/runtimecontract.js';
import {buildRuntimeIndex} from './runtime-index.mjs';

export function buildChapterRuntimeCandidate(pin, release, snapshots) {
  const identity = {gameId:pin.gameId, releaseId:release.release_id, ordinal:pin.ordinal, revision:pin.revision, sourceDigest:pin.sourceDigest};
  const base = runtimeBase(identity), files = new Map(), dependencies = new Map();
  requireValue(pin.chapters.length > 0 && new Set(pin.chapters).size === pin.chapters.length && snapshots.length === pin.chapters.length);
  const chapterIndex = [];
  const indexes = pin.chapters.map((id, i) => {
    const {pack, chapters, assets} = snapshots[i];
    const built = buildRuntimeIndex({...pin, chapters:[id]}, release, pack, chapters, assets, id);
    for (const file of built.files) files.set(file.key, file);
    for (const ref of built.dependencies) {
      const previous = dependencies.get(ref.key);
      requireValue(!previous || (previous.sha256 === ref.sha256 && previous.byteLength === ref.byteLength));
      dependencies.set(ref.key, ref);
    }
    if (built.chapterIndex) chapterIndex.push(...built.chapterIndex);
    return built.reference;
  });
  const bytes = Buffer.from(JSON.stringify({version:2,...identity,chapters:pin.chapters,indexes,...(chapterIndex.length === indexes.length ? {chapterIndex} : {})}));
  requireValue(bytes.length <= MAX_METADATA_BYTES);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const reference = {key:`${base}runtime-${sha256}.json`, sha256, byteLength:bytes.length};
  files.set(reference.key,{key:reference.key,bytes,contentType:'application/json'});
  return {reference,files:[...files.values()],dependencies:[...dependencies.values()]};
}
