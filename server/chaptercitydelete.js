// Authoring-only compaction for the verified dense, inactive chapter representation.
// Source: tools/audit_chapter_city_slots.mjs and verify_chapter_city_compaction.mjs.
import { convertLiveChapterCities } from '../web/src/content/authoring/chaptercityconversion.js';
import { fail } from './security.js';

export function compactChapterCity(chapter, world, cityId) {
  const {state,chapterId}=chapter, slot=world.cities[cityId].runtimeSlot;
  const blocked=reason=>fail(422,'COPY_CITY_RUNTIME_SLOT',reason);
  if (!Array.isArray(state.legions) || state.legions.length || !/^(00[0-9a-f]{6}){256}$/i.test(state.nativeStrategicEventRaw)) blocked('本章軍團或事件引用尚未能安全重排。');
  if(state.cities.length>255 || !state.cities.every((c,i)=>c.idx===i) || !Array.isArray(state.nativeCityRecordRaw) || state.nativeCityRecordRaw.some(raw=>!/^([0-9a-f]{64})$/i.test(raw))) blocked('本章非已驗證的密排槽格式。');
  const game={schemaVersion:1,chapterOrder:[chapterId],chapters:{[chapterId]:chapter}};
  const projection=()=>convertLiveChapterCities(game,Object.values(world.cities)).chapters[chapterId];
  const before=projection(), owner=state.cities[slot].faction;
  if(before.factions.some(f=>f.capitalCityId===cityId)) blocked('仍有首都引用。');
  if(state.cities[slot].governor!=null) blocked('請先解除內政官。');
  const remap=v=>v===255 || v===slot ? 255 : v>slot ? v-1 : v;
  const rewrite=(raw,offsets)=>{const bytes=Buffer.from(raw,'hex');for(const at of offsets)bytes[at]=remap(bytes[at]);return bytes.toString('hex');};
  const neighbours=[28,29,30,31], factionFields=[3,22,23];
  state.cities.splice(slot,1);
  state.nativeCityRecordRaw.splice(slot,1);
  state.nativeCityRecordRaw=state.nativeCityRecordRaw.map(raw=>rewrite(raw,neighbours));
  for(const [idx,c] of state.cities.entries()) {
    c.idx=idx;
    if(c.raw)c.raw=rewrite(c.raw,neighbours);
    if(c.strategicNeighbours)c.strategicNeighbours=c.strategicNeighbours.map(remap);
    if(c.neighbourCityIds)c.neighbourCityIds=c.neighbourCityIds.map(id=>id===cityId?null:id);
  }
  state.nativeFactionSlotRaw=state.nativeFactionSlotRaw.map((raw,i)=>{
    const encoded=rewrite(raw,factionFields);
    if(i!==owner)return encoded;
    const n=before.factions[i].nCities-1;
    return encoded.slice(0,70)+n.toString(16).padStart(2,'0')+encoded.slice(72);
  });
  for(const f of state.factions){
    f.raw=rewrite(f.raw,factionFields);
    if(f.idx===owner){f.n_cities=before.factions[owner].nCities-1;f.raw=f.raw.slice(0,70)+f.n_cities.toString(16).padStart(2,'0')+f.raw.slice(72);}
    for(const k of ['capital','strategic_city_primary','strategic_city_secondary']) if(f[k]!=null) f[k]=f[k]===slot?null:remap(f[k]);
  }
  delete world.cities[cityId];
  if(chapter.cities)delete chapter.cities[cityId];
  for(const c of Object.values(world.cities)) if(c.runtimeSlot>slot)c.runtimeSlot--;
  delete before.cities[cityId];
  for(const c of Object.values(before.cities)) c.initializer.neighbourCityIds=c.initializer.neighbourCityIds.map(id=>id===cityId?null:id);
  for(const f of before.factions){if(f.factionIndex===owner)f.nCities--;for(const k of ['strategicCityPrimaryId','strategicCitySecondaryId'])if(f[k]===cityId)f[k]=null;}
  if(JSON.stringify(projection())!==JSON.stringify(before)) blocked('穩定據點身份重排比對失敗。');
}
