// SQL formal slot: chapter-local asset IDs may collide. Store each payload once by SHA,
// and retain the original manifest JSON and ID mapping for lossless cold reconstruction.
export function encodeChapterPackRows(ids,snapshots) {
  if(!ids.length || new Set(ids).size!==ids.length || ids.length!==snapshots.length)throw new RangeError('chapter pack inventory');
  const payloads=new Map();
  const chapters=snapshots.map(({pack,chapters,assets},i)=>{
    const chapterId=ids[i];
    if(chapters.length!==1 || chapters[0].chapter_id!==chapterId)throw new RangeError('chapter pack order');
    const refs=assets.map(a=>{
      const prior=payloads.get(a.sha256);
      if(prior && (prior.byte_length!==a.byte_length || !Buffer.from(prior.bytes).equals(a.bytes)))throw new RangeError('chapter asset disagreement');
      if(!prior)payloads.set(a.sha256,{...a,asset_id:a.sha256});
      return [a.asset_id,a.sha256];
    });
    return {chapterId,manifest:pack.manifest_json,refs};
  });
  return {manifest_json:JSON.stringify({format:'chapter-packs-1',chapters}),chapters:snapshots.map(s=>s.chapters[0]),assets:[...payloads.values()]};
}

export function decodeChapterPackRows(pack,states,assets) {
  const directory=JSON.parse(pack.manifest_json);
  if(directory.format!=='chapter-packs-1')return null;
  const rows=new Map(states.map(row=>[row.chapter_id,row])),payloads=new Map(assets.map(a=>[a.asset_id,a])),used=new Set();
  if(rows.size!==directory.chapters.length || rows.size!==states.length || payloads.size!==assets.length)throw new RangeError('chapter pack row count');
  const result=directory.chapters.map(({chapterId,manifest,refs})=>{
    const row=rows.get(chapterId);if(!row)throw new RangeError('missing chapter pack state');rows.delete(chapterId);
    return {pack:{...pack,manifest_json:manifest},chapters:[row],assets:refs.map(([id,sha])=>{
      const a=payloads.get(sha);if(!a || a.sha256!==sha)throw new RangeError('missing chapter pack asset');used.add(sha);return {...a,asset_id:id};
    })};
  });
  if(used.size!==payloads.size)throw new RangeError('unexpected chapter pack asset');
  return result;
}
