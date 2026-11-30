// Content-only internal capability. NEVER a principal, persistent author grant or runtime certificate.
import { createHash } from 'node:crypto';
import { MAP_EDIT_MAX_COMMANDS } from '../web/src/editor/mapeditlimits.js';
import { removeMapObject, translateMapObject } from '../web/src/editor/mapobjectmove.js';
import { canonicalSourceTokens } from '../web/src/content/authoring/sourcejson.js';
import { normalizeGameMetadata } from '../web/src/editor/gamemetadata.js';
import { editChapterResources, readFactionResources } from '../web/src/editor/chapterresources.js';
import { setGeneralPortrait } from '../web/src/editor/generalportrait.js';
import { enableSeaGroundBase, fillBase, placeComponent, splitDecoration, removeDecorations, translateDecorations, reorderDecorations, combineDecorations, groupDecorations, ungroupDecorations, captureComponent, renameMaterial, removeMaterial, validateLibraryAdditions, createWaterGroup, splitWaterGroup, mergeWaterGroups, renameWaterGroup, setWaterGroupMinimapVisibility } from '../web/src/editor/componenttools.js';
import { applyGeneralDefinitionEdit, applyChapterPersonEdit } from '../web/src/content/authoring/generaldefinitions.js';
import { setCityDefinitionName, setCityDefinitionNumbers, applyChapterCityEdit } from '../web/src/content/authoring/citydefinitions.js';
import { addBlankChapter, assignChapterGeneral, clearChapterGeneral, copyChapterInGame, deleteChapter, moveChapter, editChapterCity, editChapterCityNative, renameChapter, renameGeneral, setStrategist, setMonarch, removeMonarch, disbandFaction, createFaction, setChapterStart, setChapterCityFaction, setFactionCapital, setChapterGeneralFaction, setGeneralActive, setGeneralStatus, setFactionDiplomat, setCityGovernor } from '../web/src/content/authoring/gamesource.js';
import { composeMapLayers } from '../web/src/content/authoring/maplayers.js';
import { buildRoad } from '../web/src/content/authoring/roadedit.js';
import { uncoveredCellRoads } from '../web/src/content/authoring/cellplane.js';
import { MAX_ROAD_EDGES, assertMapConnected } from '../web/src/content/authoring/mapcompile.js';
import { analyzeRoadChains, isAutoRoadId } from '../web/src/editor/roadchain.js';
import { expandMapOneStep, extendTerrainEdge, shrinkMapOneStep, hasStructuredMapExtent } from '../web/src/content/authoring/mapextent.js';
import { fail } from './security.js';

// MAP-EXT E10: publish/verify/compile entry points admit genuinely extended
// maps through the same formal mapExtent switch the editor and player use.
// Origin maps get no option (byte-identical behavior); unsupported bounds
// get no option either, so the existing refusal gates keep failing closed.
export function mapExtentOptionFor(map) {
  return hasStructuredMapExtent(map?.bounds) ? { mapExtent: true } : {};
}
const resourceNames = Object.freeze(['money', 'reserve_cav', 'reserve_arc', 'reserve_inf']);
export const FIXED_COPY_PROFILE = 'fixed-copy-resources-1';
export const FIXED_TEMPLATE_PROFILE = 'fixed-template-authoring-1';
// Chapter-attribute writes a newly created chapter accepts (2026-11 user scope:
// 年代／势力（君主＋首都）／据点所属／武将所属／职务). Everything else stays fail-closed.
// 章節編輯 op 表＝單一真相：blank＝空白章可寫、apply＝回放寫入器、structural＝只動
// chapterOrder。回退分派另在下方（先驗後還原需要操作前快照），但成員資格只看這張表。
// op 名來自持久歷史與 HTTP：用 Object.create(null) 防原型污染，白名單一律 hasOwn，
// 不得用 optional chaining 靜默跳過（那等於放寬 fail-closed）。
export const CHAPTER_EDIT_OPS = Object.freeze(Object.assign(Object.create(null), {
  rename: { blank: false, apply: (shell, edit) => { renameChapter(shell, edit.chapterId, edit.name); return shell; } },
  'rename-general': { blank: false, apply: (shell, edit) => { renameGeneral(shell, edit.chapterId, edit.generalIdx, edit.values); return shell; } },
  portrait: { blank: false, apply: (shell, edit) => setGeneralPortrait(shell, edit.chapterId, edit.generalIdx, edit.portraitKey) },
  'set-strategist': { blank: true, apply: (shell, edit) => { setStrategist(shell, edit.chapterId, edit.factionIdx, edit.generalIdx); return shell; } },
  'set-monarch': { blank: false, apply: (shell, edit) => { setMonarch(shell, edit.chapterId, edit.factionIdx, edit.generalIdx); return shell; } },
  'remove-monarch': { blank: false, apply: (shell, edit) => { removeMonarch(shell, edit.chapterId, edit.factionIdx, edit.resolution); return shell; } },
  'disband-faction': { blank: false, apply: (shell, edit) => { disbandFaction(shell, edit.chapterId, edit.factionIdx); return shell; } },
  'create-faction': { blank: true, apply: (shell, edit) => { createFaction(shell, edit.chapterId, { monarchIdx: edit.monarchIdx }); return shell; } },
  'start-date': { blank: true, apply: (shell, edit) => { setChapterStart(shell, edit.chapterId, edit.values); return shell; } },
  'city-faction': { blank: true, apply: (shell, edit) => { setChapterCityFaction(shell, edit.chapterId, edit.cityIdx, edit.factionId); return shell; } },
  'set-capital': { blank: true, apply: (shell, edit) => { setFactionCapital(shell, edit.chapterId, edit.factionIdx, edit.cityIdx); return shell; } },
  'general-faction': { blank: true, apply: (shell, edit) => { setChapterGeneralFaction(shell, edit.chapterId, edit.generalIdx, edit.factionId); return shell; } },
  'general-active': { blank: true, apply: (shell, edit) => { setGeneralActive(shell, edit.chapterId, edit.generalIdx, edit.active); return shell; } },
  'general-status': { blank: true, apply: (shell, edit) => { setGeneralStatus(shell, edit.chapterId, edit.generalIdx, edit.status); return shell; } },
  'general-assign': { blank: true, apply: (shell, edit) => { assignChapterGeneral(shell, edit.chapterId, edit.values); return shell; } },
  'general-clear': { blank: true, apply: (shell, edit) => { clearChapterGeneral(shell, edit.chapterId, edit.generalId); return shell; } },
  'set-diplomat': { blank: false, apply: (shell, edit) => { setFactionDiplomat(shell, edit.chapterId, edit.factionIdx, edit.generalIdx); return shell; } },
  'city-governor': { blank: false, apply: (shell, edit) => { setCityGovernor(shell, edit.chapterId, edit.cityIdx, edit.generalIdx); return shell; } },
  city: { blank: false, apply: (shell, edit) => editChapterCity(shell, edit.chapterId, edit.cityIdx, edit.values) },
  'city-native': { blank: false, apply: (shell, edit, context) => {
    const next = editChapterCityNative(shell, edit.chapterId, edit.cityIdx, edit.values);
    if (!context.nativeCities.has(edit.chapterId)) context.nativeCities.set(edit.chapterId, new Set());
    context.nativeCities.get(edit.chapterId).add(edit.cityIdx);
    return next;
  } },
  'chapter-reorder': { blank: true, structural: true },
}));
// 空白章可寫集合由 CHAPTER_EDIT_OPS 的 blank 旗標表達，不另立第二份清單。
const chapterEditOp = op => (typeof op === 'string' && Object.hasOwn(CHAPTER_EDIT_OPS, op) ? CHAPTER_EDIT_OPS[op] : null);
function view(value) {
  if (!value || typeof value !== 'object') fail(422, 'COPY_STRUCTURE');
  const array = Array.isArray(value), proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null && !(array && proto === Array.prototype)) fail(422, 'COPY_STRUCTURE');
  const descriptors = Object.getOwnPropertyDescriptors(value), keys = Reflect.ownKeys(descriptors);
  for (const key of keys) {
    const d = descriptors[key];
    if (typeof key !== 'string' || ['__proto__', 'constructor', 'prototype'].includes(key) || !Object.hasOwn(d, 'value') || (!d.enumerable && !(array && key === 'length'))) fail(422, 'COPY_STRUCTURE');
  }
  if (array && (keys.length !== value.length + 1 || keys.some(key => key !== 'length' && (!/^(0|[1-9][0-9]*)$/.test(key) || Number(key) >= value.length)))) fail(422, 'COPY_STRUCTURE');
  return descriptors;
}
function value(object, key) { const d = view(object)[key]; if (!d) fail(422, 'COPY_STRUCTURE'); return d.value; }
// History reversal clones the entire candidate. Validate its descriptors first
// so structuredClone cannot execute an accessor hidden below the root checks.
function checkCloneDescriptors(root) {
  const ancestors = new Set();
  function visit(item, depth) {
    if (depth > 64) fail(422, 'COPY_STRUCTURE'); // Same depth bound as sourcejson.
    if (item === null || typeof item !== 'object') return;
    if (ancestors.has(item)) fail(422, 'COPY_STRUCTURE');
    const descriptors = view(item);
    ancestors.add(item);
    for (const [key, field] of Object.entries(descriptors)) {
      if (Array.isArray(item) && key === 'length') continue;
      visit(field.value, depth + 1);
    }
    ancestors.delete(item);
  }
  visit(root, 0);
}
function capturedInstanceIds(source) {
  return new Set([...source.map.decorations, ...source.map.roads.flatMap(road => road.components ?? []), ...source.map.placements].map(instance => instance.id));
}
// copy 地图单命令入口：writeModule map 模块调用。命令形与校验全部复用
// applyCapturedMapEdit（与 capture 回放同一口径）；新身份由调用方（控制器）
// 用随机 64hex 生成（`gameId#<kind>-<64hex>`），服务端只验格式＋未占用。
// 整包替换已废止：map 模块只接受 {edits}，无调用方依赖旧形。
export const COPY_MAP_OPS = Object.freeze(['sea-ground-enable', 'map-object-remove', 'map-object-translate', 'map-extent', 'base-fill', 'decoration-split', 'decoration-place', 'decoration-remove', 'decoration-reorder', 'decoration-translate', 'decoration-combine', 'decoration-group', 'decoration-ungroup', 'material-capture', 'material-rename', 'material-remove', 'water-create', 'water-split', 'water-merge', 'water-rename', 'water-visibility', 'city-stamp', 'city-bind', 'city-unbind', 'road-add']);
export function applyCopyMapEdits(game, edits, definitionLimit = 1024) {
  if (!Array.isArray(edits) || !edits.length || edits.length > MAP_EDIT_MAX_COMMANDS) fail(422, 'COPY_MAP');
  const usedGroupIds = new Set(game.map?.waterGroups?.map(group => group.id) ?? []);
  const usedMaterialIds = new Set(Object.keys(game.componentDefinitions ?? {}));
  const usedInstanceIds = capturedInstanceIds(game);
  let next = game;
  for (const edit of edits) {
    if (!edit || typeof edit !== 'object' || Array.isArray(edit) || !COPY_MAP_OPS.includes(edit.op)) fail(422, 'COPY_MAP');
    if (edit.op === 'map-object-remove') {
      if (Object.keys(view(edit)).sort().join(',') !== 'id,layer,op') fail(422, 'COPY_MAP_DELTA');
      const layer = value(edit, 'layer'), id = value(edit, 'id');
      const before = next;
      next = removeMapObject(next, layer, id);
      if (layer === 'roads' && next.chapterOrder?.length) {
        const road = before.map.roads.find(row => row.id === id);
        next = { ...next, chapters: structuredClone(next.chapters) };
        syncRoadEndpoints(next, road.fromCityId, road.toCityId);
      }
    } else if (edit.op === 'map-object-translate') {
      if (Object.keys(view(edit)).sort().join(',') !== 'dx,dy,id,layer,op') fail(422, 'COPY_MAP_DELTA');
      next = translateMapObject(next, value(edit, 'layer'), value(edit, 'id'), value(edit, 'dx'), value(edit, 'dy'));
    } else if (edit.op === 'map-extent') {
      // MAP-EXT E3: four sides share one op. The server recomputes quota and
      // strip impact from stored state and never trusts client-sent planes.
      const keys = Object.keys(view(edit)).sort().join(',');
      const extendEdge = keys === 'delta,fill,op,side' && value(edit, 'fill') === 'edge' && value(edit, 'delta') === 1;
      if (!extendEdge && keys !== 'delta,op,side') fail(422, 'COPY_MAP_DELTA');
      const side = value(edit, 'side'), delta = value(edit, 'delta');
      if (!['north', 'south', 'west', 'east'].includes(side)) fail(422, 'MAP_EXTENT_NOT_ENABLED', { problems: [{ message: '地圖擴縮方向須為北／南／西／東' }] });
      if (delta !== 1 && delta !== -1) fail(422, 'COPY_MAP_DELTA');
      try {
        next = delta === 1
          ? { ...next, map: extendEdge ? extendTerrainEdge(next, side) : expandMapOneStep(next.map, side) }
          : { ...next, map: shrinkMapOneStep(next.map, next.componentDefinitions, side) };
      } catch (e) {
        if (e instanceof RangeError) fail(422, e.blockers ? 'MAP_EXTENT_NOT_EMPTY' : 'MAP_EXTENT_BUDGET', { problems: [{ message: e.message }] });
        throw e;
      }
    } else if (edit.op === 'sea-ground-enable') {
      // Workspace-only product transition, deliberately absent from frozen
      // legacy capture/profile replay in applyCapturedMapEdit.
      if (Object.keys(view(edit)).length !== 1) fail(422, 'COPY_MAP_DELTA');
      next = enableSeaGroundBase(next);
      for (const id of capturedInstanceIds(next)) usedInstanceIds.add(id);
    } else next = applyCapturedMapEdit(next, edit, usedGroupIds, usedMaterialIds, usedInstanceIds, definitionLimit);
  }
  return next;
}
// D2 city/road topology ops (user-approved 2026-11: archive -> stamp -> bind ->
// admit -> road-add -> publish). Unbound pieces fail map validation until
// city-bind (fail-closed); full certification stays at chapter compile.
function copyMapTakenIds(game) {
  const taken = new Set();
  for (const d of game.map?.decorations ?? []) if (typeof d?.id === 'string') taken.add(d.id);
  for (const road of game.map?.roads ?? []) {
    if (typeof road?.id === 'string') taken.add(road.id);
    for (const c of road?.components ?? []) if (typeof c?.id === 'string') taken.add(c.id);
  }
  for (const p of game.map?.placements ?? []) if (typeof p?.id === 'string') taken.add(p.id);
  return taken;
}
function inCopyBounds(bounds, x, y) {
  const b = bounds ?? {};
  const minX = b.minX ?? 0, minY = b.minY ?? 0, width = b.width ?? 384, height = b.height ?? 256;
  return x >= minX && x < minX + width && y >= minY && y < minY + height;
}
function copyBounds(source) {
  const b = source?.map?.bounds ?? {};
  return { minX: b.minX ?? 0, minY: b.minY ?? 0, width: b.width ?? 384, height: b.height ?? 256 };
}
function stampCityPiece(source, edit, descriptors) {
  const keys = ['op', 'pieceId', 'x', 'y', 'tile'];
  if (Array.isArray(edit) || Object.keys(descriptors).length !== keys.length || keys.some(key => !Object.hasOwn(descriptors, key))) fail(422, 'COPY_MAP_DELTA');
  const pieceId = value(edit, 'pieceId'), x = value(edit, 'x'), y = value(edit, 'y'), tile = value(edit, 'tile');
  const prefix = `${source.gameId}#city-piece-`;
  if (typeof pieceId !== 'string' || !pieceId.startsWith(prefix) || !/^[a-f0-9]{64}$/.test(pieceId.slice(prefix.length))) fail(422, 'COPY_MAP_DELTA');
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || Object.is(x, -0) || Object.is(y, -0) ||
      !inCopyBounds(source.map?.bounds, x, y)) fail(422, 'COPY_MAP_DELTA');
  if (!Number.isInteger(tile) || tile < 0xcb || tile > 0xd3) fail(422, 'COPY_MAP_DELTA');
  if (!Object.hasOwn(source.componentDefinitions ?? {}, `tile-${tile}`)) fail(422, 'COPY_MAP_DELTA');
  if (copyMapTakenIds(source).has(pieceId)) fail(422, 'COPY_MAP_DELTA');
  const { minX: stMinX, minY: stMinY, width: stW } = copyBounds(source);
  const key = (y - stMinY) * stW + x - stMinX;
  let maxKey = -1;
  for (const p of source.map?.placements ?? []) {
    if (!Number.isInteger(p?.x) || !Number.isInteger(p?.y)) fail(422, 'COPY_MAP_DELTA');
    if (p.x === x && p.y === y) fail(422, 'COPY_MAP_CITY_CELL_TAKEN');
    maxKey = Math.max(maxKey, (p.y - stMinY) * stW + p.x - stMinX);
  }
  // Fixed-domain compiler scan is row-major: a new city must scan after every
  // existing center, otherwise slots disagree. Renumbering live slots is
  // refused; pick a southern/eastern site.
  if (!hasStructuredMapExtent(source.map.bounds) && key <= maxKey) fail(422, 'COPY_MAP_CITY_SCAN_ORDER');
  for (const road of source.map?.roads ?? [])
    for (const pt of road?.geometry ?? [])
      if (pt?.x === x && pt?.y === y) fail(422, 'COPY_MAP_CITY_CELL_TAKEN');
  const next = structuredClone(source);
  next.map.placements.push({ id: pieceId, cityId: null, x, y,
    componentRef: `tile-${tile}`, variantRef: 'original' });
  return next;
}
function bindCityPiece(source, edit, descriptors) {
  const keys = ['op', 'pieceId', 'cityId'];
  if (Array.isArray(edit) || Object.keys(descriptors).length !== keys.length || keys.some(key => !Object.hasOwn(descriptors, key))) fail(422, 'COPY_MAP_DELTA');
  const pieceId = value(edit, 'pieceId'), cityId = value(edit, 'cityId');
  if (typeof pieceId !== 'string' || !pieceId || typeof cityId !== 'string' || !cityId) fail(422, 'COPY_MAP_DELTA');
  if (!Object.hasOwn(source.cities ?? {}, cityId)) fail(422, 'COPY_MAP_DELTA');
  const next = structuredClone(source);
  const piece = next.map?.placements?.find(p => p?.id === pieceId);
  if (!piece) fail(422, 'COPY_MAP_DELTA');
  if (piece.cityId !== null && piece.cityId !== undefined) fail(422, 'COPY_MAP_DELTA');
  if (next.map.placements.some(p => p?.cityId === cityId)) fail(422, 'COPY_MAP_CITY_BOUND');
  piece.cityId = cityId;
  // Archive coordinates follow the binding (admit re-asserts the same
  // values); the compiler cross-checks archive against placement.
  next.cities[cityId].x = piece.x;
  next.cities[cityId].y = piece.y;
  return next;
}
function unbindCityPiece(source, edit, descriptors) {
  const keys = ['op', 'pieceId'];
  if (Array.isArray(edit) || Object.keys(descriptors).length !== keys.length || keys.some(key => !Object.hasOwn(descriptors, key))) fail(422, 'COPY_MAP_DELTA');
  const pieceId = value(edit, 'pieceId');
  if (typeof pieceId !== 'string' || !pieceId) fail(422, 'COPY_MAP_DELTA');
  const next = structuredClone(source);
  const piece = next.map?.placements?.find(p => p?.id === pieceId);
  if (!piece) fail(422, 'COPY_MAP_DELTA');
  if (typeof piece.cityId !== 'string' || !piece.cityId) fail(422, 'COPY_MAP_DELTA');
  if (!Object.hasOwn(next.cities ?? {}, piece.cityId)) fail(422, 'COPY_MAP_DELTA');
  const oldCityId = piece.cityId;
  // Roads touching the bound city block unbind until unlinked via road tools.
  const refs = (next.map?.roads ?? []).filter(road => road?.fromCityId === oldCityId || road?.toCityId === oldCityId).map(road => road.id);
  if (refs.length) fail(422, 'COPY_MAP_CITY_ROAD_REF');
  piece.cityId = null;
  // Auto-clear the archive coordinates written by city-bind (Web product decision).
  // System templates carry no required x/y, so delete; game copies require
  // live coords, so reset to the cleared sentinel 0,0 and re-obtain via bind.
  if (next.gameId === 'system-base-map') {
    if (next.cities[oldCityId] && typeof next.cities[oldCityId] === 'object') {
      delete next.cities[oldCityId].x; delete next.cities[oldCityId].y;
    }
  } else {
    next.cities[oldCityId].x = 0; next.cities[oldCityId].y = 0;
  }
  return next;
}
export function refreshChapterNeighbours(next) {
  const cities = Object.values(next.cities ?? {});
  const slotById = new Map(cities.map(c => [c?.cityId, c?.runtimeSlot]));
  const idBySlot = new Map(cities.map(c => [c?.runtimeSlot, c?.cityId]));
  const adjacency = new Map(cities.map(c => [c?.cityId, []]));
  for (const road of next.map?.roads ?? []) {
    if (!slotById.has(road?.fromCityId) || !slotById.has(road?.toCityId)) fail(422, 'COPY_MAP_DELTA');
    adjacency.get(road.fromCityId).push(road.toCityId);
    adjacency.get(road.toCityId).push(road.fromCityId);
  }
  const expected = new Map();
  for (const [cityId, ids] of adjacency) {
    const sorted = ids.map(id => slotById.get(id)).sort((a, b) => a - b).map(slot => idBySlot.get(slot));
    if (sorted.length > 4) fail(422, 'COPY_MAP_CITY_DEGREE');
    while (sorted.length < 4) sorted.push(null);
    expected.set(cityId, sorted);
  }
  for (const chapterId of next.chapterOrder ?? []) {
    const rows = next.chapters?.[chapterId]?.state?.cities;
    if (!Array.isArray(rows)) fail(422, 'COPY_MAP_DELTA');
    for (const row of rows) {
      const cityId = typeof row?.cityId === 'string' ? row.cityId : idBySlot.get(row?.idx);
      const want = expected.get(cityId);
      if (cityId === undefined || !want) fail(422, 'COPY_MAP_DELTA');
      if (typeof row?.raw === 'string') continue; // untouched legacy rows keep raw; endpoints convert below
      row.neighbourCityIds = [...want];
    }
  }
  return expected;
}
function convertEndpointRow(row, cityId, neighbourIds) {
  if (typeof row?.raw !== 'string') { row.neighbourCityIds = [...neighbourIds]; return; }
  if (!/^[0-9a-f]{64}$/i.test(row.raw)) fail(422, 'COPY_MAP_DELTA');
  // Same byte derivation as the legacy chapter conversion: initializer
  // fields come from raw, topology comes from the edited road graph.
  const bytes = Uint8Array.from({ length: 32 }, (_, i) => Number.parseInt(row.raw.slice(i * 2, i * 2 + 2), 16));
  delete row.raw;
  row.cityId = cityId;
  row.attr = bytes[0]; row._aiCooldown = bytes[0x17]; row._strategicLastFaction = bytes[0x1a];
  row.strategicBorderCount = bytes[0x1b]; row.disaster_event = bytes[0x15]; row.cityCacheByte = bytes[0x18];
  row.neighbourCityIds = [...neighbourIds];
}
function addCopyRoad(source, edit, descriptors) {
  const keys = ['op', 'roadId', 'fromCityId', 'toCityId', 'travelKind', 'geometry'];
  if (Array.isArray(edit) || Object.keys(descriptors).length !== keys.length || keys.some(key => !Object.hasOwn(descriptors, key))) fail(422, 'COPY_MAP_DELTA');
  const roadId = value(edit, 'roadId'), fromCityId = value(edit, 'fromCityId'), toCityId = value(edit, 'toCityId'),
    travelKind = value(edit, 'travelKind'), geometry = value(edit, 'geometry');
  const prefix = `${source.gameId}#road-`;
  if (typeof roadId !== 'string' || !roadId.startsWith(prefix) || !/^[a-f0-9]{64}$/.test(roadId.slice(prefix.length))) fail(422, 'COPY_MAP_DELTA');
  if (typeof fromCityId !== 'string' || typeof toCityId !== 'string' || fromCityId === toCityId) fail(422, 'COPY_MAP_DELTA');
  if (travelKind !== 'land' && travelKind !== 'water') fail(422, 'COPY_MAP_DELTA');
  if (!Array.isArray(geometry) || geometry.length < 2 || geometry.length > (source.map.format === 'cell-map-1' || hasStructuredMapExtent(source.map.bounds) ? source.map.bounds.width * source.map.bounds.height : 1024)) fail(422, 'COPY_MAP_DELTA');
  for (const pt of geometry)
    if (!pt || typeof pt !== 'object' || Array.isArray(pt) || Object.keys(pt).sort().join(',') !== 'x,y' ||
        !Number.isSafeInteger(pt.x) || !Number.isSafeInteger(pt.y) || !inCopyBounds(source.map?.bounds, pt.x, pt.y)) fail(422, 'COPY_MAP_DELTA');
  for (let i = 1; i < geometry.length; i++)
    if (Math.max(Math.abs(geometry[i].x - geometry[i - 1].x), Math.abs(geometry[i].y - geometry[i - 1].y)) !== 1) fail(422, 'COPY_MAP_DELTA');
  if (copyMapTakenIds(source).has(roadId)) fail(422, 'COPY_MAP_DELTA');
  const citiesById = new Map((source.map?.placements ?? []).filter(p => typeof p?.cityId === 'string').map(p => [p.cityId, p]));
  for (const id of [fromCityId, toCityId])
    if (!Object.hasOwn(source.cities ?? {}, id) || !citiesById.has(id)) fail(422, 'COPY_MAP_ROAD_ENDPOINT');
  const centers = new Set((source.map?.placements ?? []).map(p => `${p?.x},${p?.y}`));
  for (const pt of geometry) if (centers.has(`${pt.x},${pt.y}`)) fail(422, 'COPY_MAP_ROAD_THROUGH_CITY');
  if (source.map.format !== 'cell-map-1' && !hasStructuredMapExtent(source.map.bounds) && source.map.roads.length + 1 > MAX_ROAD_EDGES) fail(422, 'COPY_MAP_ROAD_SPACE');
  // Chapter coverage first: every chapter must already hold both endpoint
  // rows (admit pushes dense rows), otherwise compile indexing breaks.
  const slotOf = id => source.cities[id].runtimeSlot;
  for (const chapterId of source.chapterOrder ?? []) {
    const rows = source.chapters?.[chapterId]?.state?.cities;
    if (!Array.isArray(rows) || !rows.some(r => r?.idx === slotOf(fromCityId)) || !rows.some(r => r?.idx === slotOf(toCityId)))
      fail(422, 'COPY_MAP_ROAD_ENDPOINT');
  }
  // Certified construction over the composed plane: corridor tiles must be
  // painted (base-fill/decoration-place) before the record is accepted.
  // Unbound pieces paint no city tile yet, so exclude nothing: compose reads
  // componentRef stamps regardless of binding.
  const { minX: rdMinX, minY: rdMinY, width: rdW } = copyBounds(source);
  const layered = composeMapLayers({ schemaVersion: 1, map: { ...source.map, bounds: { ...copyBounds(source), tileSize: 16 } }, componentDefinitions: source.componentDefinitions ?? {} }, { draft: true });
  const tiles = (x, y) => layered.terrain[(y - rdMinY) * rdW + x - rdMinX];
  let built;
  try {
    built = buildRoad({ fromCityId, toCityId, travelKind,
      geometry: geometry.map(p => ({ x: p.x, y: p.y })), cities: citiesById, roads: source.map?.roads ?? [], tiles }, { ...copyBounds(source), tileSize: 16 });
  } catch (e) { fail(422, 'COPY_MAP_ROAD_SHAPE', String(e?.code ?? e?.message ?? e).slice(0, 300)); }
  const next = structuredClone(source);
  next.map.roads.push({ id: roadId, fromCityId, toCityId,
    travelKind, geometry: geometry.map(p => ({ x: p.x, y: p.y })), nativeBinding: built.nativeBinding });
  // Endpoint cities change topology: legacy raw rows convert to named
  // (initializer from raw bytes, topology from the edited graph); every
  // named row refreshes from the same adjacency, untouched legacy rows
  // keep raw (their adjacency is unchanged).
  syncRoadEndpoints(next, fromCityId, toCityId);
  return next;
}
export function syncRoadEndpoints(next, fromCityId, toCityId) {  const want = refreshChapterNeighbours(next);
  const idBySlot = new Map(Object.values(next.cities).map(c => [c?.runtimeSlot, c?.cityId]));
  for (const chapterId of next.chapterOrder ?? []) {
    for (const row of next.chapters[chapterId].state.cities) {
      const cityId = typeof row?.cityId === 'string' ? row.cityId : idBySlot.get(row?.idx);
      if (cityId === fromCityId || cityId === toCityId) convertEndpointRow(row, cityId, want.get(cityId));
    }
  }
  return next;
}
/**
 * 拖放路砖自动成路（Web 产品决定）：已放置的道路／城门砖连成链、两端落在
 * 两座已绑定据点的城门口时，保存时自动物化为道路；砖块删散后自动清理。
 * 只动 road-auto-* 前缀行；手建道路原样保留。失败的链只留红字诊断。
 */
export function reconcileAutoRoads(game) {
  const layered = composeMapLayers({ schemaVersion: 1, map: { ...game.map, bounds: { ...copyBounds(game), tileSize: 16 } }, componentDefinitions: game.componentDefinitions ?? {} }, { draft: true });
  const { derived } = analyzeRoadChains(game, layered.terrain, { maxEdges: hasStructuredMapExtent(game.map.bounds) ? Infinity : MAX_ROAD_EDGES });
  const want = new Map(derived.map(road => [road.id, road]));
  const kept = [];
  let changed = false;
  for (const road of game.map?.roads ?? []) {
    if (isAutoRoadId(game.gameId, road?.id)) {
      if (want.has(road.id)) kept.push(road);
      else changed = true;
    } else kept.push(road);
  }
  const have = new Set(kept.map(road => road.id));
  const added = [];
  for (const road of derived) {
    if (have.has(road.id)) continue;
    kept.push(road);
    added.push(road);
    changed = true;
  }
  if (!changed) return { added: [], removed: [] };
  const before = new Set((game.map?.roads ?? []).filter(road => isAutoRoadId(game.gameId, road?.id)).map(road => road.id));
  game.map.roads = kept;
  for (const road of added) syncRoadEndpoints(game, road.fromCityId, road.toCityId);
  return { added: added.map(road => road.id), removed: [...before].filter(id => !want.has(id)) };
}
// Cell brushes stage material only. Certify the final plane, not an intermediate gesture.
export function reconcileCellRoads(game) {
  const { terrain } = composeMapLayers(game, { draft: true });
  const { derived, problems } = analyzeRoadChains(game, terrain);
  const map = { ...game.map, roads: [...game.map.roads, ...derived] };
  try { assertMapConnected({ map }); }
  catch (error) {
    const ids = /^(?:isolated city without road|map road network disconnected: isolated segment): (.+)$/.exec(error.message)?.[1];
    if (!ids) throw error;
    const p = map.placements.find(p => p.cityId === ids.split('、')[0]);
    if (!p) throw error;
    const city = `${game.cities[p.cityId]?.name ?? p.cityId}（${p.x}, ${p.y}）`;
    const gates = [];
    const { width, height, minX, minY } = map.bounds;
    for (const [direction, dx, dy] of [['東',1,0],['西',-1,0],['南',0,1],['北',0,-1]]) for (const d of [1,2]) {
      const x=p.x+d*dx, y=p.y+d*dy;
      if (x<minX || y<minY || x>=minX+width || y>=minY+height) continue;
      const tile=terrain[(y-minY)*width+x-minX];
      if (tile<0xd4 || tile>0xdd) continue;
      const problem=problems.find(v=>v.cells.some(([cx,cy])=>cx===x && cy===y));
      const point=problem?.endpoint ?? problem?.chain.junction ?? {x,y};
      const reason=problem?.code==='ROAD_JUNCTION'?'路磚分岔或成環':problem?.code==='ROAD_AMBIGUOUS'?'門磚對應多個據點':problem?.code==='ROAD_SELF_LOOP'?'路線回到同一據點':problem?.code==='ROAD_UNLINKED'?'路鏈中斷或末端未接另一座城門':problem?`道路未通過校驗：${problem.code}`:'已有路段，未接通主路網';
      gates.push(`${direction}門（${x}, ${y}）：${reason}（${point.x}, ${point.y}）`);
    }
    throw new RangeError(`${city} 未接通路網。${gates.length?gates.join('；'):'找不到城門；請在中心正東、西、南或北 1–2 格放置門磚（212–221）。'}`);
  }
  const dangling = uncoveredCellRoads(map, terrain);
  if (dangling.length) {
    const [x,y]=dangling[0];
    const problem=problems.find(p=>p.cells.some(([cx,cy])=>cx===x && cy===y));
    const end=problem?.endpoint ?? problem?.chain.junction ?? {x,y};
    const gate = problem?.chain.cells.find(c=>c.tile>=0xd4 && c.tile<=0xdd);
    const town = gate && map.placements.find(p=>{const dx=gate.x-p.x,dy=gate.y-p.y;return (dx===0)!==(dy===0) && Math.max(Math.abs(dx),Math.abs(dy))<=2;});
    const side=town && (gate.x>town.x?'東':gate.x<town.x?'西':gate.y>town.y?'南':'北');
    const label=town?`${game.cities[town.cityId]?.name ?? town.cityId}（${town.x}, ${town.y}）${side}門路鏈中斷；`:'';
    throw new RangeError(`${label}道路未接通（${end.x}, ${end.y}）：有 ${dangling.length} 格路磚不屬於有效道路。請接通兩端城門，或清除不用的路段。`);
  }
  game.map = map;
  return derived;
}
function applyCapturedMapEdit(source, edit, usedGroupIds, usedMaterialIds, usedInstanceIds, definitionLimit = 1024) {
  const descriptors = view(edit); // Reject getters/functions before reading op.
  if (edit.op === 'base-fill') {
    const keys = ['op', 'cells', 'tile', 'geography'];
    if (Array.isArray(edit) || Object.keys(descriptors).length !== keys.length || keys.some(key => !Object.hasOwn(descriptors, key))) fail(422, 'COPY_MAP_DELTA');
    view(edit.cells);
    if (!Array.isArray(edit.cells) || edit.cells.some(cell => !Number.isSafeInteger(cell) || Object.is(cell, -0)) || !Number.isSafeInteger(edit.tile) || Object.is(edit.tile, -0) || !Number.isSafeInteger(edit.geography) || Object.is(edit.geography, -0)) fail(422, 'COPY_MAP_DELTA');
    return fillBase(source, edit.cells, edit.tile, edit.geography);
  }
  if (edit.op === 'decoration-split') {
    const keys = ['op', 'instanceId', 'childIds'];
    if (!usedInstanceIds || Array.isArray(edit) || Object.keys(descriptors).length !== keys.length || keys.some(key => !Object.hasOwn(descriptors, key))) fail(422, 'COPY_MAP_DELTA');
    view(edit.childIds);
    const prefix = `${source.gameId}#decoration-`;
    if (typeof edit.instanceId !== 'string' || !Array.isArray(edit.childIds) || edit.childIds.length < 2 || edit.childIds.length > copyBounds(source).width * copyBounds(source).height || new Set(edit.childIds).size !== edit.childIds.length || edit.childIds.some(id => typeof id !== 'string' || !id.startsWith(prefix) || !/^[a-f0-9]{64}$/.test(id.slice(prefix.length)) || usedInstanceIds.has(id))) fail(422, 'COPY_MAP_DELTA');
    // The shared writer owns atom recipes, masks, water membership and exact
    // unknown-underlay covering references. Removed parent IDs stay reserved.
    const next = splitDecoration(source, edit.instanceId, edit.childIds);
    for (const id of edit.childIds) usedInstanceIds.add(id);
    return next;
  }
  if (edit.op === 'decoration-combine') {
    const keys = ['op', 'memberIds', 'materialId', 'instanceId'];
    if (!usedMaterialIds || !usedInstanceIds || Array.isArray(edit) || Object.keys(descriptors).length !== keys.length || keys.some(key => !Object.hasOwn(descriptors, key))) fail(422, 'COPY_MAP_DELTA');
    view(edit.memberIds);
    const materialPrefix = `${source.gameId}#material-`, instancePrefix = `${source.gameId}#decoration-`;
    if (!Array.isArray(edit.memberIds) || edit.memberIds.some(id => typeof id !== 'string') ||
        typeof edit.materialId !== 'string' || !edit.materialId.startsWith(materialPrefix) || !/^[a-f0-9]{64}$/.test(edit.materialId.slice(materialPrefix.length)) || usedMaterialIds.has(edit.materialId) ||
        typeof edit.instanceId !== 'string' || !edit.instanceId.startsWith(instancePrefix) || !/^[a-f0-9]{64}$/.test(edit.instanceId.slice(instancePrefix.length)) || usedInstanceIds.has(edit.instanceId)) fail(422, 'COPY_MAP_DELTA');
    if (Object.keys(source.componentDefinitions).length >= definitionLimit) fail(422, 'COPY_MAP_DELTA');
    const next = combineDecorations(source, edit.memberIds, edit.materialId, edit.instanceId);
    usedMaterialIds.add(edit.materialId); usedInstanceIds.add(edit.instanceId);
    return next;
  }
  if (edit.op === 'decoration-place') {
    const keys = ['op', 'instanceId', 'materialId', 'variantRef', 'x', 'y', 'waterClass'];
    if (Object.hasOwn(descriptors, 'copyFrom')) {
      if (typeof edit.copyFrom !== 'string' || !edit.copyFrom) fail(422, 'COPY_MAP_DELTA');
      keys.push('copyFrom');
    }
    if (!usedInstanceIds || Array.isArray(edit) || Object.keys(descriptors).length !== keys.length || keys.some(key => !Object.hasOwn(descriptors, key))) fail(422, 'COPY_MAP_DELTA');
    const prefix = `${source.gameId}#decoration-`;
    if (typeof edit.instanceId !== 'string' || !edit.instanceId.startsWith(prefix) || !/^[a-f0-9]{64}$/.test(edit.instanceId.slice(prefix.length)) || usedInstanceIds.has(edit.instanceId)) fail(422, 'COPY_MAP_DELTA');
    if (typeof edit.materialId !== 'string' || typeof edit.variantRef !== 'string' || !edit.variantRef || !Number.isSafeInteger(edit.x) || !Number.isSafeInteger(edit.y) || Object.is(edit.x, -0) || Object.is(edit.y, -0) || edit.waterClass !== null && (typeof edit.waterClass !== 'string' || !edit.waterClass)) fail(422, 'COPY_MAP_DELTA');
    // The common writer owns footprint, classification and group creation.
    // Track its generated group identity as well as all instance identities.
    const groupId = `group-${edit.instanceId}`;
    if (edit.waterClass !== null && usedGroupIds.has(groupId)) fail(422, 'COPY_MAP_DELTA');
    const next = placeComponent(source, edit.materialId, edit.x, edit.y, edit.instanceId, edit.waterClass, edit.variantRef, edit.copyFrom);
    usedInstanceIds.add(edit.instanceId);
    if (edit.waterClass !== null) usedGroupIds.add(groupId);
    return next;
  }
  if (edit.op === 'decoration-remove') {
    const keys = ['op', 'memberIds'];
    if (Array.isArray(edit) || Object.keys(descriptors).length !== keys.length || keys.some(key => !Object.hasOwn(descriptors, key))) fail(422, 'COPY_MAP_DELTA');
    view(edit.memberIds);
    if (!Array.isArray(edit.memberIds) || edit.memberIds.some(id => typeof id !== 'string')) fail(422, 'COPY_MAP_DELTA');
    // Identity ledgers deliberately retain removed instance/group IDs.
    return removeDecorations(source, edit.memberIds);
  }
  if (edit.op === 'decoration-reorder') {
    const keys = ['op', 'memberIds', 'direction'];
    if (Array.isArray(edit) || Object.keys(descriptors).length !== keys.length || keys.some(key => !Object.hasOwn(descriptors, key))) fail(422, 'COPY_MAP_DELTA');
    view(edit.memberIds);
    if (!Array.isArray(edit.memberIds) || edit.memberIds.some(id => typeof id !== 'string') || ![1, -1, 'top', 'bottom'].includes(edit.direction)) fail(422, 'COPY_MAP_DELTA');
    return reorderDecorations(source, edit.memberIds, edit.direction);
  }
  if (edit.op === 'decoration-translate') {
    const keys = ['op', 'memberIds', 'dx', 'dy'];
    if (Array.isArray(edit) || Object.keys(descriptors).length !== keys.length || keys.some(key => !Object.hasOwn(descriptors, key))) fail(422, 'COPY_MAP_DELTA');
    view(edit.memberIds);
    if (!Array.isArray(edit.memberIds) || edit.memberIds.some(id => typeof id !== 'string') || !Number.isSafeInteger(edit.dx) || !Number.isSafeInteger(edit.dy) || Object.is(edit.dx, -0) || Object.is(edit.dy, -0)) fail(422, 'COPY_MAP_DELTA');
    return translateDecorations(source, edit.memberIds, edit.dx, edit.dy);
  }
  // Generic author grouping (Web product decision): decorations only. The
  // generic identity gate keeps city/water groups on their own disband paths.
  if (edit.op === 'decoration-group') {
    const keys = ['op', 'memberIds', 'groupId'];
    if (Array.isArray(edit) || Object.keys(descriptors).length !== keys.length || keys.some(key => !Object.hasOwn(descriptors, key))) fail(422, 'COPY_MAP_DELTA');
    view(edit.memberIds);
    const prefix = `${source.gameId}#group-`;
    if (!Array.isArray(edit.memberIds) || edit.memberIds.length < 2 || edit.memberIds.some(id => typeof id !== 'string') || typeof edit.groupId !== 'string' || !edit.groupId.startsWith(prefix) || !/^[a-f0-9]{64}$/.test(edit.groupId.slice(prefix.length))) fail(422, 'COPY_MAP_DELTA');
    return groupDecorations(source, edit.memberIds, edit.groupId);
  }
  if (edit.op === 'decoration-ungroup') {
    const keys = ['op', 'groupId'];
    if (Array.isArray(edit) || Object.keys(descriptors).length !== keys.length || keys.some(key => !Object.hasOwn(descriptors, key))) fail(422, 'COPY_MAP_DELTA');
    const prefix = `${source.gameId}#group-`;
    const generic = typeof edit.groupId === 'string' && edit.groupId.startsWith(prefix) && /^[a-f0-9]{64}$/.test(edit.groupId.slice(prefix.length));
    // Legacy conversion groups (web-piece-group-N, decor-only) disband through the
    // same path; city/water groups keep their own disband paths and stay rejected.
    const legacy = /^web-piece-group-\d+$/.test(edit.groupId ?? '');
    if (!generic && !legacy) fail(422, 'COPY_MAP_DELTA');
    return ungroupDecorations(source, edit.groupId);
  }
  if (edit.op === 'city-stamp') return stampCityPiece(source, edit, descriptors);
  if (edit.op === 'city-bind') return bindCityPiece(source, edit, descriptors);
  if (edit.op === 'city-unbind') return unbindCityPiece(source, edit, descriptors);
  if (edit.op === 'road-add') return addCopyRoad(source, edit, descriptors);
  if (['material-capture', 'material-rename', 'material-remove'].includes(edit.op)) {
    // Only trusted history replay supplies this identity ledger.
    // This does not enable an HTTP command.
    if (!usedMaterialIds) fail(422, 'COPY_MAP_PROFILE');
    let keys = ['op', 'materialId'];
    if (edit.op === 'material-capture') keys = [...keys, 'memberIds', 'name'];
    else if (edit.op === 'material-rename') keys.push('name');
    if (Array.isArray(edit) || Object.keys(descriptors).length !== keys.length || keys.some(key => !Object.hasOwn(descriptors, key))) fail(422, 'COPY_MAP_DELTA');
    const prefix = `${source.gameId}#material-`;
    if (typeof edit.materialId !== 'string' || !edit.materialId.startsWith(prefix) || !/^[a-f0-9]{64}$/.test(edit.materialId.slice(prefix.length))) fail(422, 'COPY_MAP_DELTA');
    let next;
    if (edit.op === 'material-capture') {
      if (usedMaterialIds.has(edit.materialId)) fail(422, 'COPY_MAP_DELTA');
      view(edit.memberIds);
      if (!Array.isArray(edit.memberIds) || edit.memberIds.some(id => typeof id !== 'string')) fail(422, 'COPY_MAP_DELTA');
      next = captureComponent(source, edit.memberIds, edit.materialId, edit.name);
    } else if (edit.op === 'material-rename') next = renameMaterial(source, edit.materialId, edit.name);
    else next = removeMaterial(source, edit.materialId);
    validateLibraryAdditions(source, next.componentDefinitions, next.map, definitionLimit);
    if (edit.op === 'material-capture') usedMaterialIds.add(edit.materialId);
    return next;
  }
  if (edit.op === 'water-create') {
    const keys = ['op', 'groupId', 'memberIds', 'baseCells', 'name', 'showOnMinimap'];
    if (Array.isArray(edit) || Object.keys(descriptors).length !== keys.length || keys.some(key => !Object.hasOwn(descriptors, key))) fail(422, 'COPY_MAP_DELTA');
    const prefix = `${source.gameId}#water-`;
    if (typeof edit.groupId !== 'string' || !edit.groupId.startsWith(prefix) || !/^[a-f0-9]{64}$/.test(edit.groupId.slice(prefix.length)) || usedGroupIds.has(edit.groupId)) fail(422, 'COPY_MAP_DELTA');
    view(edit.memberIds); view(edit.baseCells);
    if (!Array.isArray(edit.memberIds) || !Array.isArray(edit.baseCells) || edit.memberIds.some(id => typeof id !== 'string') || edit.baseCells.some(cell => !Number.isSafeInteger(cell) || Object.is(cell, -0)) || typeof edit.showOnMinimap !== 'boolean') fail(422, 'COPY_MAP_DELTA');
    const changed = createWaterGroup(source, edit.memberIds, edit.baseCells, edit.groupId, edit.name, edit.showOnMinimap);
    const next = renameWaterGroup(changed, edit.groupId, edit.name);
    usedGroupIds.add(edit.groupId);
    return next;
  }
  if (edit.op === 'water-merge' || edit.op === 'water-split') {
    const splitting = edit.op === 'water-split';
    const keys = splitting ? ['op', 'sourceGroupId', 'groupId', 'memberIds', 'baseCells', 'name'] : ['op', 'groupIds', 'groupId', 'name', 'showOnMinimap'];
    if (Array.isArray(edit) || Object.keys(descriptors).length !== keys.length || keys.some(key => !Object.hasOwn(descriptors, key))) fail(422, 'COPY_MAP_DELTA');
    const waterPrefix = `${source.gameId}#water-`;
    if (typeof edit.groupId !== 'string' || !edit.groupId.startsWith(waterPrefix) || !/^[a-f0-9]{64}$/.test(edit.groupId.slice(waterPrefix.length)) || usedGroupIds.has(edit.groupId)) fail(422, 'COPY_MAP_DELTA');
    let changed;
    if (splitting) {
      view(edit.memberIds); view(edit.baseCells);
      if (typeof edit.sourceGroupId !== 'string' || !Array.isArray(edit.memberIds) || !Array.isArray(edit.baseCells) || edit.memberIds.some(id => typeof id !== 'string') || edit.baseCells.some(cell => !Number.isSafeInteger(cell))) fail(422, 'COPY_MAP_DELTA');
      changed = splitWaterGroup(source, edit.sourceGroupId, edit.memberIds, edit.baseCells, edit.groupId, edit.name);
    } else {
      view(edit.groupIds);
      if (!Array.isArray(edit.groupIds) || edit.groupIds.some(id => typeof id !== 'string')) fail(422, 'COPY_MAP_DELTA');
      changed = mergeWaterGroups(source, edit.groupIds, edit.groupId, edit.name, edit.showOnMinimap);
    }
    // Use the existing label writer's Unicode/control checks as well.
    const next = renameWaterGroup(changed, edit.groupId, edit.name);
    usedGroupIds.add(edit.groupId);
    return next;
  }
  let field;
  if (edit.op === 'water-visibility') field = 'showOnMinimap';
  else if (edit.op === 'water-rename') field = 'name';
  else fail(422, 'COPY_MAP_DELTA');
  if (Array.isArray(edit) || Object.keys(descriptors).length !== 3 || ['op', 'groupId', field].some(key => !Object.hasOwn(descriptors, key))) fail(422, 'COPY_MAP_DELTA');
  if (field === 'name') return renameWaterGroup(source, edit.groupId, edit.name);
  return setWaterGroupMinimapVisibility(source, edit.groupId, edit.showOnMinimap);
}
function digest(game) { const h = createHash('sha256'); for (const token of canonicalSourceTokens(game)) h.update(token, 'utf8'); return h.digest('hex'); }
// Chapter-edit allowlist (§4.5/B4a–B4c): the save pipeline applies validated
// ops before verification. Revert each applied op (reverse order) against
// baseline values on a clone; the final compare then proves nothing else
// changed. Resource fields (money/reserves) are never touched here, so the
// resource path below keeps working. Any structural surprise fails closed.
// B5 general library: compare the replayed library and every chapter person
// reference exactly, then normalize this comparison clone back to the pinned
// shape so the protected native comparison stays untouched. A chapter with no
// reference must not gain an empty `people` key.
function normalizeLibraryRoots(baseline, reverted, libraryRoots) {
  try { compare(libraryRoots.generals, value(reverted, 'generals'), new WeakMap()); }
  catch { fail(422, 'COPY_DEFINITION_DELTA'); }
  const chapters = value(reverted, 'chapters');
  for (const chapterId of Object.keys(chapters)) {
    const expected = libraryRoots.people.get(chapterId), chapter = value(chapters, chapterId);
    if (expected === undefined ? Object.hasOwn(chapter, 'people') : !Object.hasOwn(chapter, 'people')) fail(422, 'COPY_PEOPLE_DELTA');
    if (expected !== undefined) { try { compare(expected, value(chapter, 'people'), new WeakMap()); } catch { fail(422, 'COPY_PEOPLE_DELTA'); } }
    const pinned = baseline.chapters?.[chapterId];
    if (pinned && Object.hasOwn(pinned, 'people')) chapter.people = structuredClone(pinned.people);
    else delete chapter.people;
  }
  reverted.generals = structuredClone(baseline.generals);
}
// 新增章節的未編輯內容（Web 作者層）：帶 start 的 add-blank 會一併產生章節態，
// 「未經編輯的空白章」不再是空殼。期望值一律由同一個 writer 產生（含據點中立引用），
// 否則形狀稍有差異就會誤判為越權內容。舊歷史（僅 op）只差沒有章節態。
function blankChapterExpectation(baseline, chapterId, edit) {
  const shell = { gameId: baseline.gameId, sourceRef: baseline.sourceRef, cities: baseline.cities, chapters: {}, chapterOrder: [] };
  const generated = addBlankChapter(shell, edit?.start === undefined ? {} : { name: edit.name, start: edit.start });
  const expected = shell.chapters[generated];
  expected.chapterId = chapterId;
  return expected;
}
function revertAppliedChapterEdits(baseline, candidate, applied, libraryRoots = null) {
  let edits = Array.isArray(applied) ? applied : [];
  if (!edits.length) {
    // No chapter edit: only the B5 library roots need normalizing, so the
    // verified structure is cloned once before it is touched.
    if (!libraryRoots) return candidate;
    const only = structuredClone(candidate);
    normalizeLibraryRoots(baseline, only, libraryRoots);
    return only;
  }
  // Replay only the structural identity/order on a content-free projection.
  // Reversal below must not erase unauthorized ordering or generated-ID edits.
  // Reuse the authoring writers rather than invent another ID allocation rule.
  const createdNames = new Map(), copyOrigins = new Map(), lifetimes = new Map(), cancelled = new Set();
  // add-blank 產生的章節 id → 其原始命令（判斷是舊空殼還是帶章節態的新章）。
  const blankEdits = new Map();
  // Capture existing authoring writers at the instant of a copy.
  // Never derive this authority from the candidate or its provenance fields.
  const lineage = new Map(Object.entries(baseline.chapters)), copyBases = new Map(), nativeCities = new Map();
  // 原生城市表在逐條回退前會被換回基線（見下方 nativeCities 對帳），所以回退函式
  // 必須保留並使用「對帳前的候選表」，否則 +01／+19 位元組比對永遠落在基線上。
  const nativeTables = new Map();
  // 每條命令的操作前快照（引用，不複製）：還原與「先驗後還原」都必須以它為基準，
  // 不能拿固定基線冒充——同一批裡先前的命令（如解散勢力）已經改變過狀態。
  const preOp = new Map();
  const structure = { gameId: baseline.gameId, chapterOrder: [...baseline.chapterOrder],
    chapters: Object.fromEntries(baseline.chapterOrder.map(chapterId => [chapterId, { chapterId }])) };
  try {
    for (const [index, edit] of edits.entries()) {
      const lifetime = lifetimes.get(edit?.chapterId);
      if (edit?.op === 'add-blank' || edit?.op === 'copy') {
        // Descendants capture an independent trusted snapshot below. A later
        // deletion or ID reuse must not turn that historical source into a
        // permanent dependency on the replacement chapter.
        if (edit.op === 'copy') {
          const source = lineage.get(edit.chapterId);
          if (!source) fail(422, 'COPY_PROTECTED_DELTA');
          const display = { chapterId: edit.chapterId };
          for (const key of ['name', 'sourceChapterId']) if (Object.hasOwn(source, key)) display[key] = source[key];
          structure.chapters[edit.chapterId] = display;
        }
        const id = edit.op === 'add-blank' ? addBlankChapter(structure) : copyChapterInGame(structure, edit.chapterId);
        createdNames.set(id, { name: structure.chapters[id].name });
        if (edit.op === 'add-blank') blankEdits.set(id, edit);
        nativeCities.delete(id);
        if (edit.op === 'copy') {
          copyOrigins.set(id, copyOrigins.get(edit.chapterId) ?? edit.chapterId);
          const source = lineage.get(edit.chapterId);
          if (!source) fail(422, 'COPY_PROTECTED_DELTA');
          const copied = { ...source, ...structure.chapters[id] };
          copyBases.set(id, copied); lineage.set(id, copied);
        } else {
          copyOrigins.delete(id); copyBases.delete(id);
          lineage.set(id, edit.start === undefined
            ? { chapterId: id, name: '新章节', state: { factions: [], generals: [], cities: [] } }
            : blankChapterExpectation(baseline, id, edit));
        }
        lifetimes.set(id, { indices: [index], blocked: false, kind: edit.op });
      } else if (edit?.op === 'delete') {
        deleteChapter(structure, edit.chapterId);
        lineage.delete(edit.chapterId);
        nativeCities.delete(edit.chapterId);
        if (lifetime && !lifetime.blocked) {
          for (const prior of lifetime.indices) cancelled.add(prior);
          cancelled.add(index);
        }
        lifetimes.delete(edit.chapterId);
      } else if (lifetime) {
        const spec = chapterEditOp(edit?.op);
        if (edit?.op === 'rename' || spec !== null && (lifetime.kind === 'copy' || spec.blank === true)) lifetime.indices.push(index);
        else lifetime.blocked = true; // Unknown operations stay fail-closed.
      }
      const spec = chapterEditOp(edit?.op);
      if (spec?.structural) {
        // 序号＝chapterOrder 位置（2026-11 用户裁决：允许重排）。只改顺序，不动章节内容；
        // 章节存在性与位置范围由同一个写出器校验。
        if (!Number.isInteger(edit.toIndex)) fail(422, 'COPY_PROTECTED_DELTA');
        moveChapter(structure, edit.chapterId, edit.toIndex);
      } else if (spec) {
        const chapter = lineage.get(edit.chapterId);
        if (!chapter) fail(422, 'COPY_PROTECTED_DELTA');
        preOp.set(index, chapter);
        const shell = spec.apply({ gameId: baseline.gameId, sourceRef: baseline.sourceRef, chapterOrder: [edit.chapterId], chapters: { [edit.chapterId]: structuredClone(chapter) } }, edit, { nativeCities });
        lineage.set(edit.chapterId, shell.chapters[edit.chapterId]);
      }
    }
    compare(structure.chapterOrder, value(candidate, 'chapterOrder'), new WeakMap());
  } catch { fail(422, 'COPY_PROTECTED_DELTA'); }
  // A deleted creation lifetime's permitted edits disappear from reversal.
  // All writers were already replayed and descendant copy bases captured;
  // cancellation cannot hide invalid operations or alter those snapshots.
  // Exact final structure was checked using ALL operations.
  edits = edits.filter((_, index) => !cancelled.has(index));
  checkCloneDescriptors(candidate);
  const reverted = structuredClone(candidate);
  const clone = (v) => structuredClone(v);
  const revChapters = reverted.chapters, restoredCopies = new Set();
  if (!revChapters || typeof revChapters !== 'object' || Array.isArray(revChapters)) fail(422, 'COPY_PROTECTED_DELTA');
  if (libraryRoots) normalizeLibraryRoots(baseline, reverted, libraryRoots);
  const baseChapter = (id) => {
    // Chapters created inside this history have no pinned baseline entry. Their
    // trusted creation-time snapshot is the revert base (never a copy of the
    // candidate), so recorded authoring writes can be reversed exactly. `lineage`
    // is NOT that snapshot: every replayed write overwrites it with the
    // post-edit state, so a blank chapter must be rebuilt from its creation
    // command by the same writer that created it.
    const c = baseline.chapters?.[id] ?? copyBases.get(id) ??
      (blankEdits.has(id) ? blankChapterExpectation(baseline, id, blankEdits.get(id)) : lineage.get(id));
    if (!c || typeof c !== 'object' || c.chapterId !== id) fail(422, 'COPY_PROTECTED_DELTA');
    return c;
  };
  const revChapter = (id) => {
    const c = revChapters[id];
    if (!c || typeof c !== 'object' || c.chapterId !== id) fail(422, 'COPY_PROTECTED_DELTA');
    return c;
  };
  const revGeneral = (chapter, idx) => {
    const list = chapter.state?.generals;
    if (!Array.isArray(list)) fail(422, 'COPY_PROTECTED_DELTA');
    const rec = list.find(g => g?.idx === idx);
    if (!rec || typeof rec !== 'object') fail(422, 'COPY_PROTECTED_DELTA');
    return rec;
  };
  const revFaction = (chapter, idx) => {
    const list = chapter.state?.factions;
    if (!Array.isArray(list)) fail(422, 'COPY_PROTECTED_DELTA');
    const rec = list.find(f => f?.idx === idx);
    if (!rec || typeof rec !== 'object') fail(422, 'COPY_PROTECTED_DELTA');
    return rec;
  };
  // Entity field baselines follow only structurally replayed copy operations.
  // Candidate sourceChapterId is display provenance, never authorization.
  const baseGeneral = (chapterId, idx) => {
    const list = (copyBases.get(chapterId) ?? baseChapter(chapterId)).state?.generals;
    const rec = Array.isArray(list) ? list.find(g => g?.idx === idx) : null;
    if (!rec || typeof rec !== 'object') fail(422, 'COPY_PROTECTED_DELTA');
    return rec;
  };
  const revCity = (chapter, idx) => {
    const list = chapter.state?.cities;
    if (!Array.isArray(list)) fail(422, 'COPY_PROTECTED_DELTA');
    const rec = list.find(c => c?.idx === idx);
    if (!rec || typeof rec !== 'object') fail(422, 'COPY_PROTECTED_DELTA');
    return rec;
  };
  const baseCity = (chapterId, idx) => {
    const list = (copyBases.get(chapterId) ?? baseChapter(chapterId)).state?.cities;
    const rec = Array.isArray(list) ? list.find(c => c?.idx === idx) : null;
    if (!rec || typeof rec !== 'object') fail(422, 'COPY_PROTECTED_DELTA');
    return rec;
  };
  // Reconstruct with the existing writer before restoring anything: copying
  // the whole baseline raw would hide corruption in unrelated city bytes.
  const revertCityFields = (chapterId, idx, keys) => {
    const rec = revCity(revChapter(chapterId), idx), base = baseCity(chapterId, idx);
    const shell = { gameId: baseline.gameId, sourceRef: baseline.sourceRef, chapterOrder: [chapterId], chapters: { [chapterId]: { chapterId, state: { cities: [base] } } } };
    const encodedRaw = () => {
      try { return editChapterCity(shell, chapterId, idx, { troops: rec.troops, prod: rec.prod, growth: rec.growth, defence: rec.defence }).chapters[chapterId].state.cities[0].raw; }
      catch { fail(422, 'COPY_PROTECTED_DELTA'); }
    };
    if (rec.raw !== encodedRaw()) fail(422, 'COPY_PROTECTED_DELTA');
    for (const key of keys) rec[key] = clone(base[key]);
    // Keep the other allowed field in sync for earlier operations in history.
    rec.raw = encodedRaw();
  };
  // New native writes have a distinct history identity. Verify their complete
  // final table and named/raw fields against trusted ordered replay (including
  // later legacy writes), then normalize only the comparison clone to its
  // pinned or copy-time table. Deleted/reused lifetimes are tracked separately.
  for (const [chapterId, indices] of nativeCities) {
    const chapter = revChapter(chapterId), expected = lineage.get(chapterId);
    compare(expected.state.nativeCityRecordRaw, chapter.state.nativeCityRecordRaw, new WeakMap());
    for (const idx of indices) {
      const rec = revCity(chapter, idx), target = revCity(expected, idx);
      for (const key of ['troops', 'prod', 'growth', 'defence', 'raw']) compare(target[key], rec[key], new WeakMap());
    }
    const origin = copyBases.get(chapterId) ?? baseChapter(chapterId);
    if (Array.isArray(chapter.state.nativeCityRecordRaw)) nativeTables.set(chapterId, chapter.state.nativeCityRecordRaw);
    chapter.state.nativeCityRecordRaw = clone(origin.state.nativeCityRecordRaw);
  }
  // Narrow field restore for one general / one faction post. `origin` is the
  // state as of just before the operation (per-op snapshot), so an earlier op in
  // the same batch cannot be mistaken for baseline content.
  const originState = (chapterId, origin) => origin ?? copyBases.get(chapterId) ?? baseChapter(chapterId);
  const revertGeneralFields = (chapterId, idx, keys, origin = null) => {
    const rec = revGeneral(revChapter(chapterId), idx);
    const source = originState(chapterId, origin);
    const base = (source.state?.generals ?? []).find(g => g?.idx === idx) ?? baseGeneral(chapterId, idx);
    for (const key of keys) {
      if (base[key] === undefined) { delete rec[key]; }
      else rec[key] = clone(base[key]);
    }
  };
  // 盲還原會把未申報的改動一併吸收（與 create-faction 的驗證口徑對齊）。
  // 一組欄位必須整體等於「操作前快照＋同一 writer」或整體等於操作前快照，
  // 否則就是第三種值：拒。已被後續回退還原的欄位屬於第二種，因此重複操作仍可回放。
  const revertGeneralWrite = (chapterId, generalIdx, keys, write, origin = null) => {
    const source = originState(chapterId, origin);
    const base = (source.state?.generals ?? []).find(g => g?.idx === generalIdx) ?? baseGeneral(chapterId, generalIdx);
    const rec = revGeneral(revChapter(chapterId), generalIdx);
    const shell = { gameId: baseline.gameId, sourceRef: baseline.sourceRef, chapterOrder: [chapterId],
      chapters: { [chapterId]: { chapterId, state: { generals: [clone(base)], factions: clone(source.state?.factions ?? []) } } } };
    try { write(shell); } catch { fail(422, 'COPY_PROTECTED_DELTA'); }
    const expected = shell.chapters[chapterId].state.generals[0];
    const matches = ref => keys.every(key => rec[key] === ref[key]);
    if (!matches(expected) && !matches(base)) fail(422, 'COPY_PROTECTED_DELTA');
    revertGeneralFields(chapterId, generalIdx, keys, origin);
  };
  // Chapter attribute edits (§7) move one named field together with its fixed
  // native slot byte, so the reversal has to restore both. Byte offsets follow
  // nativefactions.decodeSlot (faction) and the city record +01 owner byte.
  const slotByte = (raw, offset) => typeof raw === 'string' ? Number.parseInt(raw.slice(offset * 2, offset * 2 + 2), 16) : null;
  const restoreByte = (raw, offset, value) => raw.slice(0, offset * 2) + value.toString(16).padStart(2, '0') + raw.slice(offset * 2 + 2);
  const revertFactionByte = (chapterId, factionIdx, offset, origin = null) => {
    const chapter = revChapter(chapterId), faction = revFaction(chapter, factionIdx);
    const base = originState(chapterId, origin);
    const record = base.state?.factions?.find(f => f?.idx === factionIdx);
    if (!record || typeof record !== 'object') fail(422, 'COPY_PROTECTED_DELTA');
    if (typeof faction.raw === 'string' && typeof record.raw === 'string') {
      const byte = slotByte(record.raw, offset);
      if (byte === null) fail(422, 'COPY_PROTECTED_DELTA');
      faction.raw = restoreByte(faction.raw, offset, byte);
    }
    const table = chapter.state?.nativeFactionSlotRaw, baseTable = base.state?.nativeFactionSlotRaw;
    if (!Array.isArray(table) || !Array.isArray(baseTable) || table[factionIdx] === undefined) return;
    const byte = slotByte(baseTable[factionIdx], offset);
    if (byte === null || typeof table[factionIdx] !== 'string') fail(422, 'COPY_PROTECTED_DELTA');
    table[factionIdx] = restoreByte(table[factionIdx], offset, byte);
  };
  const FACTION_POST_BYTES = { monarch_idx: 1, advisor_idx: 2, capital: 3, diplomat_idx: 0x2a };
  // 同一段历史里新建的势力在原始快照中不存在：它的职务引用由 create-faction 自己写入，
  // 回放按逆序会把整条记录删掉，所以这些 op 不需要（也不能）从快照里找原值。
  // 建立時快照裡不存在的勢力＝本歷史新建的：它的記錄由 create-faction 自己的回退
  // 整條比對（含後續已申報的 set-capital），所以這裡刻意不看操作前快照。
  const baseHasFaction = (chapterId, factionIdx) => {
    const base = originState(chapterId);
    return (base.state?.factions ?? []).some(f => f?.idx === factionIdx);
  };
  // 先驗後還原（與 create-faction／武將寫入同口徑）：命令擁有的宣告欄位、該勢力
  // 記錄自身的原生位元組、以及 22 槽表的同位元組，都必須整體落在「操作前快照
  // ＋同一 writer」或整體落在操作前快照上。第三種值一律拒，否則盲還原會把未申報
  // 的改動一併吸收（宣告了但沒生效也無法區分）。
  const revertFactionWrite = (chapterId, factionIdx, keys, write, generalIdxs = [], membership = null, origin = null) => {
    const source = originState(chapterId, origin);
    const base = source.state?.factions?.find(f => f?.idx === factionIdx);
    if (!base || typeof base !== 'object') fail(422, 'COPY_PROTECTED_DELTA');
    const chapter = revChapter(chapterId), faction = revFaction(chapter, factionIdx), baseTable = source.state?.nativeFactionSlotRaw;
    const shell = { gameId: baseline.gameId, sourceRef: baseline.sourceRef, chapterOrder: [chapterId],
      chapters: { [chapterId]: { chapterId, state: { factions: [clone(base)], nativeFactionSlotRaw: clone(baseTable),
        cities: clone(source.state?.cities ?? []),
        generals: generalIdxs.map(idx => clone((source.state?.generals ?? []).find(g => g?.idx === idx) ?? baseGeneral(chapterId, idx))) } } } };
    try { write(shell); } catch { fail(422, 'COPY_PROTECTED_DELTA'); }
    const expected = shell.chapters[chapterId].state.factions[0], expectedTable = shell.chapters[chapterId].state.nativeFactionSlotRaw;
    const offsets = keys.map(key => FACTION_POST_BYTES[key]);
    const sameBytes = (left, right) => typeof left !== 'string' || typeof right !== 'string'
      ? left === right : offsets.every(offset => left.slice(offset * 2, offset * 2 + 2) === right.slice(offset * 2, offset * 2 + 2));
    const table = chapter.state?.nativeFactionSlotRaw;
    const matches = (record, tableSource) => keys.every(key => (faction[key] ?? null) === (record[key] ?? null))
      && sameBytes(faction.raw, record.raw)
      && (!Array.isArray(table) || sameBytes(table[factionIdx], tableSource?.[factionIdx]));
    if (!matches(expected, expectedTable) && !matches(base, baseTable)) fail(422, 'COPY_PROTECTED_DELTA');
    // 君主同時把該武將納入勢力，那一欄也要落在期望值或原值上。
    if (membership !== null) {
      const general = revGeneral(chapter, membership);
      const baseFaction = (source.state?.generals ?? []).find(g => g?.idx === membership)?.faction ?? null;
      const expectedFaction = shell.chapters[chapterId].state.generals[0]?.faction ?? null;
      if ((general.faction ?? null) !== expectedFaction && (general.faction ?? null) !== baseFaction) fail(422, 'COPY_PROTECTED_DELTA');
    }
    for (const key of keys) { if (base[key] === undefined) { delete faction[key]; } else { faction[key] = clone(base[key]); } }
    for (const offset of offsets) revertFactionByte(chapterId, factionIdx, offset, origin);
    if (membership !== null) revertGeneralFields(chapterId, membership, ['faction'], origin);
  };
  // 所屬勢力變更：只擁有 general.faction 一欄，但要先驗後還原——同一 writer 在
  // 操作前快照上重建期望值，並用快照的勢力宣告讓 factionValue 照常把關。
  const revertGeneralFaction = (chapterId, generalIdx, factionId, origin = null) => {
    const source = originState(chapterId, origin);
    const base = (source.state?.generals ?? []).find(g => g?.idx === generalIdx) ?? baseGeneral(chapterId, generalIdx);
    const rec = revGeneral(revChapter(chapterId), generalIdx);
    const shell = { gameId: baseline.gameId, sourceRef: baseline.sourceRef, chapterOrder: [chapterId],
      chapters: { [chapterId]: { chapterId, state: { generals: [clone(base)], factions: clone(source.state?.factions ?? []) } } } };
    try { setChapterGeneralFaction(shell, chapterId, generalIdx, factionId); } catch { fail(422, 'COPY_PROTECTED_DELTA'); }
    const expected = shell.chapters[chapterId].state.generals[0].faction ?? null, baseFaction = base.faction ?? null;
    if ((rec.faction ?? null) !== expected && (rec.faction ?? null) !== baseFaction) fail(422, 'COPY_PROTECTED_DELTA');
    revertGeneralFields(chapterId, generalIdx, ['faction'], origin);
  };
  // 武將指派／取消出場：整條槽記錄都是命令的產物，所以整條比對再整條還原。
  const revertGeneralSlot = (chapterId, slot, write, origin = null) => {
    const source = originState(chapterId, origin), baseSlot = (source.state?.generals ?? []).find(g => g?.idx === slot);
    if (!baseSlot || typeof baseSlot !== 'object') fail(422, 'COPY_PROTECTED_DELTA');
    const shell = { gameId: baseline.gameId, sourceRef: baseline.sourceRef, chapterOrder: [chapterId],
      chapters: { [chapterId]: { chapterId, state: { generals: clone(source.state.generals),
        factions: clone(source.state?.factions ?? []), cities: clone(source.state?.cities ?? []) } } } };
    try { write(shell); } catch { fail(422, 'COPY_PROTECTED_DELTA'); }
    const expected = shell.chapters[chapterId].state.generals.find(g => g?.idx === slot);
    const chapter = revChapter(chapterId), rec = revGeneral(chapter, slot);
    const equal = (left, right) => { try { compare(left, right, new WeakMap()); return true; } catch { return false; } };
    if (!equal(expected, rec) && !equal(baseSlot, rec)) fail(422, 'COPY_PROTECTED_DELTA');
    chapter.state.generals[chapter.state.generals.findIndex(g => g?.idx === slot)] = clone(baseSlot);
  };
  // Restore one city's chapter affiliation and its owner byte. +1A (old owner)
  // is original content and is never touched.
  const revertCityFaction = (chapterId, idx, factionId, origin = null) => {
    const source = originState(chapterId, origin);
    const base = (source.state?.cities ?? []).find(c => c?.idx === idx) ?? baseCity(chapterId, idx);
    const chapter = revChapter(chapterId), rec = revCity(chapter, idx);
    // 先驗後還原：城記錄 +01 與兩份原生位元組必須整體落在「操作前快照＋同一
    // writer」或整體落在操作前快照上，否則拒——盲還原會吸收未申報的改屬。
    // shell 必須帶完整的固定槽表：候選章有 nativeCityRecordRaw 時，缺少這張表會
    // 讓「+01 落在期望值」的比對永遠失敗（table[idx] 對 undefined），
    // 於是合法的 city-faction 回退被誤判成 COPY_PROTECTED_DELTA。
    const shell = { gameId: baseline.gameId, sourceRef: baseline.sourceRef, chapterOrder: [chapterId],
      chapters: { [chapterId]: { chapterId, state: { cities: [clone(base)], factions: clone(source.state?.factions ?? []),
        nativeCityRecordRaw: Array.isArray(source.state?.nativeCityRecordRaw) ? clone(source.state.nativeCityRecordRaw) : undefined } } } };
    try { setChapterCityFaction(shell, chapterId, idx, factionId); } catch { fail(422, 'COPY_PROTECTED_DELTA'); }
    const expected = shell.chapters[chapterId].state.cities[0];
    const table = nativeTables.get(chapterId) ?? chapter.state?.nativeCityRecordRaw, baseTable = source.state?.nativeCityRecordRaw;
    const matches = (ref, refTable) => (rec.faction ?? null) === (ref.faction ?? null)
      && (typeof rec.raw !== 'string' || typeof ref.raw !== 'string' ? rec.raw === ref.raw : rec.raw.slice(2, 4) === ref.raw.slice(2, 4))
      && (!Array.isArray(table) || typeof table[idx] !== 'string' || typeof refTable?.[idx] !== 'string' ? table?.[idx] === refTable?.[idx] : table[idx].slice(2, 4) === refTable[idx].slice(2, 4));
    if (!matches(expected, shell.chapters[chapterId].state.nativeCityRecordRaw) && !matches(base, baseTable)) fail(422, 'COPY_PROTECTED_DELTA');
    rec.faction = clone(base.faction ?? null);
    const byte = base.faction === null || base.faction === undefined ? 0x18 : base.faction;
    if (typeof base.raw === 'string' && slotByte(base.raw, 1) !== byte) fail(422, 'COPY_PROTECTED_DELTA');
    if (typeof rec.raw === 'string') rec.raw = restoreByte(rec.raw, 1, byte);
    if (Array.isArray(table) && typeof table[idx] === 'string') table[idx] = restoreByte(table[idx], 1, byte);
  };
  // 太守（內政官）：命令同時寫 city.governor／城記錄 +0x19 與該武將的 status／
  // 舊預算，三者必須整體落在「操作前快照＋同一 writer」或操作前快照上，
  // 否則就是未申報的第三種值，拒。
  const CITY_GOVERNOR_BYTE = 0x19, CITY_NO_GOVERNOR = 0xff;
  const revertCityGovernor = (chapterId, cityIdx, generalIdx, origin = null) => {
    const source = originState(chapterId, origin);
    const base = (source.state?.cities ?? []).find(c => c?.idx === cityIdx) ?? baseCity(chapterId, cityIdx);
    if (!base || typeof base !== 'object') fail(422, 'COPY_PROTECTED_DELTA');
    // 撤任時受影響的武將是操作前的太守；任命時就是被任命者。
    const affected = generalIdx === null ? (base.governor ?? null) : generalIdx;
    const baseRecord = affected === null ? null : ((source.state?.generals ?? []).find(g => g?.idx === affected) ?? baseGeneral(chapterId, affected));
    const chapter = revChapter(chapterId), rec = revCity(chapter, cityIdx);
    const shell = { gameId: baseline.gameId, sourceRef: baseline.sourceRef, chapterOrder: [chapterId],
      chapters: { [chapterId]: { chapterId, state: { cities: [clone(base)],
        nativeCityRecordRaw: Array.isArray(source.state?.nativeCityRecordRaw) ? clone(source.state.nativeCityRecordRaw) : undefined,
        generals: affected === null ? [] : [clone(baseRecord)],
        factions: clone(source.state?.factions ?? []) } } } };
    try { setCityGovernor(shell, chapterId, cityIdx, generalIdx); } catch { fail(422, 'COPY_PROTECTED_DELTA'); }
    const expected = shell.chapters[chapterId].state.cities[0], expectedTable = shell.chapters[chapterId].state.nativeCityRecordRaw;
    const table = nativeTables.get(chapterId) ?? chapter.state?.nativeCityRecordRaw, baseTable = source.state?.nativeCityRecordRaw;
    const governorByte = raw => typeof raw === 'string' ? raw.slice(CITY_GOVERNOR_BYTE * 2, CITY_GOVERNOR_BYTE * 2 + 2) : raw;
    const matches = (ref, refTable) => (rec.governor ?? null) === (ref.governor ?? null)
      && governorByte(rec.raw) === governorByte(ref.raw)
      && (!Array.isArray(table) || governorByte(table[cityIdx]) === governorByte(refTable?.[cityIdx]));
    if (!matches(expected, expectedTable) && !matches(base, baseTable)) fail(422, 'COPY_PROTECTED_DELTA');
    if (affected !== null) {
      const general = revGeneral(chapter, affected), expectedRecord = shell.chapters[chapterId].state.generals[0];
      const sameRecord = ref => (general.status ?? null) === (ref.status ?? null)
        && (general.assignment_budget ?? null) === (ref.assignment_budget ?? null);
      if (!sameRecord(expectedRecord) && !sameRecord(baseRecord)) fail(422, 'COPY_PROTECTED_DELTA');
    }
    rec.governor = clone(base.governor ?? null);
    const byte = base.governor === null || base.governor === undefined ? CITY_NO_GOVERNOR : base.governor;
    if (typeof rec.raw === 'string') rec.raw = restoreByte(rec.raw, CITY_GOVERNOR_BYTE, byte);
    if (Array.isArray(table) && typeof table[cityIdx] === 'string') table[cityIdx] = restoreByte(table[cityIdx], CITY_GOVERNOR_BYTE, byte);
    if (affected !== null) revertGeneralFields(chapterId, affected, ['status', 'assignment_budget'], origin);
  };
  // Disband revert: re-add the faction record (resource fields overlaid from
  // the candidate so same-batch resource edits keep flowing) and restore
  // only this faction's cleared membership from baseline. Never overwrite
  // unrelated affiliations: that would conceal an unauthorized transfer.
  const revertDisband = (chapterId, factionIdx, origin = null) => {
    const chapter = revChapter(chapterId);
    const base = originState(chapterId, origin);
    const record = base.state?.factions?.find(f => f?.idx === factionIdx);
    if (!record || typeof record !== 'object') fail(422, 'COPY_PROTECTED_DELTA');
    if (!chapter.state.factions.some(f => f?.idx === factionIdx)) {
      // Insert before the first present follower in baseline order (baseline
      // index is wrong when history already removed earlier factions).
      const order = (base.state?.factions ?? []).map(f => f?.idx);
      const after = order.slice(order.indexOf(factionIdx) + 1);
      const at = chapter.state.factions.findIndex(f => after.includes(f?.idx));
      // Resource edits made while this faction was public survive in the
      // native slot. Reconstruct only the four permitted fields, never copy
      // arbitrary native bytes into the protected baseline record.
      let restored;
      try {
        const values = readFactionResources(chapter.state.nativeFactionSlotRaw?.[factionIdx]);
        const shell = { gameId: baseline.gameId, sourceRef: baseline.sourceRef, chapterOrder: [chapterId], chapters: { [chapterId]: { chapterId, state: { factions: [record], nativeFactionSlotRaw: base.state.nativeFactionSlotRaw } } } };
        restored = editChapterResources(shell, chapterId, factionIdx, values).chapters[chapterId].state.factions[0];
      } catch { fail(422, 'COPY_PROTECTED_DELTA'); }
      if (at < 0) chapter.state.factions.push(clone(restored));
      else chapter.state.factions.splice(at, 0, clone(restored));
      // 先驗後還原：固定槽位元組必須整組等於「操作前快照＋期間保留的四項資源值」。
      // 相等才復原（讓後續命令看到一致的記錄與位元組），否則就是未申報的改動。
      const table = chapter.state.nativeFactionSlotRaw;
      if (Array.isArray(table) && typeof table[factionIdx] === 'string' && typeof restored.raw === 'string') {
        if (table[factionIdx] !== restored.raw) fail(422, 'COPY_PROTECTED_DELTA');
        table[factionIdx] = clone(restored.raw);
      }
    }
    const baseGenerals = new Map((base.state?.generals ?? []).map(g => [g?.idx, g]));
    for (const g of chapter.state?.generals ?? []) {
      const b = baseGenerals.get(g?.idx);
      if (b?.faction === factionIdx && g.faction === null) g.faction = clone(b.faction);
    }
    const baseCities = new Map((base.state?.cities ?? []).map(c => [c?.idx, c]));
    for (const c of chapter.state?.cities ?? []) {
      const b = baseCities.get(c?.idx);
      if (b?.faction === factionIdx && c.faction === null) {
        c.faction = clone(b.faction);
        // Disband wrote the neutral owner byte; restore this faction's byte.
        if (typeof b.raw === 'string' && typeof c.raw === 'string') c.raw = restoreByte(c.raw, 1, slotByte(b.raw, 1));
        const table = chapter.state?.nativeCityRecordRaw;
        if (Array.isArray(table) && typeof table[c.idx] === 'string') table[c.idx] = restoreByte(table[c.idx], 1, slotByte(b.raw, 1));
      }
    }
  };
  // 建势力回退：移除该命令新增的势力槽，把被纳入的君主放回自由身分，并在原始快照
  // 没有固定槽表时一并删掉（否则与 pristine 空白章不再相等）。势力槽只能接在末尾，
  // 所以反序回放时每次移除「快照里没有的最大 idx」就是该命令建的那一个。
  const revertCreateFaction = (chapterId, monarchIdx, origin = null) => {
    const chapter = revChapter(chapterId);
    // 操作前快照（含同批先前的 general-assign）才是重建期望值的基准：
    // 建立时快照里槽位还没有身份，createFaction 的「君主必须是已指派武将」不成立。
    const base = originState(chapterId, origin);
    const factions = chapter.state?.factions;
    if (!Array.isArray(factions)) fail(422, 'COPY_PROTECTED_DELTA');
    const known = new Set((base.state?.factions ?? []).map(f => f?.idx));
    const created = factions.filter(f => !known.has(f?.idx));
    if (created.length !== 1) fail(422, 'COPY_PROTECTED_DELTA');
    const factionIdx = created[0].idx;
    if (created[0].monarch_idx !== monarchIdx) fail(422, 'COPY_PROTECTED_DELTA');
    // 期望值由同一个 writer 在建立时快照上重建，只叠加已申报的 set-capital；
    // 逐栏比较（含原生槽位元组）后才移除，避免未申报的改动被「整条删掉」吸收。
    const shell = { gameId: baseline.gameId, sourceRef: baseline.sourceRef, chapterOrder: [chapterId], chapters: { [chapterId]: structuredClone(base) } };
    createFaction(shell, chapterId, { monarchIdx });
    // 同批已申报的后续命令也属期望值：首都、内政官、外交官与本势力成员（据点／武将）。
    for (const edit of edits) {
      if (edit?.chapterId !== chapterId) continue;
      if (edit.op === 'set-capital' && edit.factionIdx === factionIdx) setFactionCapital(shell, chapterId, factionIdx, edit.cityIdx);
      else if (edit.op === 'set-strategist' && edit.factionIdx === factionIdx) setStrategist(shell, chapterId, factionIdx, edit.generalIdx);
      else if (edit.op === 'set-diplomat' && edit.factionIdx === factionIdx) setFactionDiplomat(shell, chapterId, factionIdx, edit.generalIdx);
      else if (edit.op === 'general-faction' && edit.factionId === factionIdx) setChapterGeneralFaction(shell, chapterId, edit.generalIdx, edit.factionId);
      else if (edit.op === 'city-faction' && edit.factionId === factionIdx) setChapterCityFaction(shell, chapterId, edit.cityIdx, edit.factionId);
    }
    compare(shell.chapters[chapterId].state.factions[0], created[0], new WeakMap());
    compare(shell.chapters[chapterId].state.nativeFactionSlotRaw[factionIdx], chapter.state?.nativeFactionSlotRaw?.[factionIdx], new WeakMap());
    const generals = chapter.state?.generals ?? [];
    if (generals.some(g => g?.faction === factionIdx && g.idx !== monarchIdx)) fail(422, 'COPY_PROTECTED_DELTA');
    if ((chapter.state?.cities ?? []).some(c => c?.faction === factionIdx)) fail(422, 'COPY_PROTECTED_DELTA');
    factions.splice(factions.findIndex(f => f?.idx === factionIdx), 1);
    const baseGenerals = new Map((base.state?.generals ?? []).map(g => [g?.idx, g]));
    const monarch = generals.find(g => g?.idx === monarchIdx);
    if (monarch) monarch.faction = clone(baseGenerals.get(monarchIdx)?.faction ?? null);
    if (!Object.hasOwn(base.state ?? {}, 'nativeFactionSlotRaw')) delete chapter.state.nativeFactionSlotRaw;
    if (Object.hasOwn(base.state ?? {}, 'n_factions')) chapter.state.n_factions = base.state.n_factions;
    else if (Object.hasOwn(chapter.state ?? {}, 'n_factions')) delete chapter.state.n_factions;
  };
  for (let i = edits.length - 1; i >= 0; i--) {
    const edit = edits[i];
    if (!edit || typeof edit !== 'object') fail(422, 'COPY_PROTECTED_DELTA');
    const { op, chapterId } = edit;
    if (op !== 'add-blank' && (typeof chapterId !== 'string' || !chapterId)) fail(422, 'COPY_PROTECTED_DELTA');
    if (op === 'rename') {
      // Newly created chapters have no pinned baseline entry. Their name
      // restore is bounded by the exact structural writer history above;
      // the full blank/copy content checks below are still mandatory.
      const base = createdNames.get(chapterId) ?? baseChapter(chapterId), chapter = revChapter(chapterId);
      if (Object.hasOwn(base, 'name')) chapter.name = base.name;
      else delete chapter.name;
    } else if (op === 'rename-general') {
      const keys = Object.keys(edit.values ?? {});
      if (!keys.length || keys.some(k => k !== 'name' && k !== 'hao')) fail(422, 'COPY_PROTECTED_DELTA');
      revertGeneralFields(chapterId, edit.generalIdx, keys);
    } else if (op === 'city' || op === 'city-native') {
      const keys = Object.keys(edit.values ?? {});
      if (!keys.length || keys.some(k => !['troops', 'prod', 'growth', 'defence'].includes(k))) fail(422, 'COPY_PROTECTED_DELTA');
      if (!Number.isSafeInteger(edit.cityIdx) || edit.cityIdx < 0) fail(422, 'COPY_PROTECTED_DELTA');
      revertCityFields(chapterId, edit.cityIdx, keys);
    } else if (op === 'portrait') {
      const rec = revGeneral(revChapter(chapterId), edit.generalIdx);
      const base = baseGeneral(chapterId, edit.generalIdx);
      if (base.portraitKey === undefined) { delete rec.portraitKey; }
      else rec.portraitKey = clone(base.portraitKey);
    } else if (op === 'set-monarch') {
      if (baseHasFaction(chapterId, edit.factionIdx)) revertFactionWrite(chapterId, edit.factionIdx, ['monarch_idx'],
        shell => setMonarch(shell, chapterId, edit.factionIdx, edit.generalIdx), [edit.generalIdx], edit.generalIdx, preOp.get(i));
    } else if (op === 'set-strategist') {
      if (baseHasFaction(chapterId, edit.factionIdx)) revertFactionWrite(chapterId, edit.factionIdx, ['advisor_idx'],
        shell => setStrategist(shell, chapterId, edit.factionIdx, edit.generalIdx), edit.generalIdx === null ? [] : [edit.generalIdx], null, preOp.get(i));
    } else if (op === 'set-diplomat') {
      if (baseHasFaction(chapterId, edit.factionIdx)) revertFactionWrite(chapterId, edit.factionIdx, ['diplomat_idx'],
        shell => setFactionDiplomat(shell, chapterId, edit.factionIdx, edit.generalIdx), edit.generalIdx === null ? [] : [edit.generalIdx], null, preOp.get(i));
    } else if (op === 'set-capital') {
      if (baseHasFaction(chapterId, edit.factionIdx)) revertFactionWrite(chapterId, edit.factionIdx, ['capital'],
        shell => setFactionCapital(shell, chapterId, edit.factionIdx, edit.cityIdx), [], null, preOp.get(i));
    } else if (op === 'city-faction') {
      if (!Number.isSafeInteger(edit.cityIdx) || edit.cityIdx < 0 || edit.cityIdx > 511 || !('factionId' in edit)) fail(422, 'COPY_PROTECTED_DELTA');
      revertCityFaction(chapterId, edit.cityIdx, edit.factionId, preOp.get(i));
    } else if (op === 'general-faction') {
      if (!Number.isInteger(edit.generalIdx) || edit.generalIdx < 0 || edit.generalIdx > 127 || !('factionId' in edit)) fail(422, 'COPY_PROTECTED_DELTA');
      revertGeneralFaction(chapterId, edit.generalIdx, edit.factionId, preOp.get(i));
    } else if (op === 'general-active') {
      // 登場旗標是 attr 的 bit7，作者層視圖 active 同步回退；兩者永遠成對。
      if (typeof edit.active !== 'boolean') fail(422, 'COPY_PROTECTED_DELTA');
      revertGeneralWrite(chapterId, edit.generalIdx, ['attr', 'active'], shell => setGeneralActive(shell, chapterId, edit.generalIdx, edit.active), preOp.get(i));
    } else if (op === 'general-assign') {
      const source = originState(chapterId, preOp.get(i));
      const slot = (source.state?.generals ?? []).find(g => g?.generalId === null || g?.generalId === undefined)?.idx;
      if (!Number.isInteger(slot)) fail(422, 'COPY_PROTECTED_DELTA');
      revertGeneralSlot(chapterId, slot, shell => assignChapterGeneral(shell, chapterId, edit.values), preOp.get(i));
    } else if (op === 'general-clear') {
      const source = originState(chapterId, preOp.get(i));
      const slot = (source.state?.generals ?? []).find(g => g?.generalId === edit.generalId)?.idx;
      if (!Number.isInteger(slot)) fail(422, 'COPY_PROTECTED_DELTA');
      revertGeneralSlot(chapterId, slot, shell => clearChapterGeneral(shell, chapterId, edit.generalId), preOp.get(i));
    } else if (op === 'general-status') {
      if (!Number.isInteger(edit.status)) fail(422, 'COPY_PROTECTED_DELTA');
      revertGeneralWrite(chapterId, edit.generalIdx, ['status'], shell => setGeneralStatus(shell, chapterId, edit.generalIdx, edit.status), preOp.get(i));
    } else if (op === 'city-governor') {
      if (!Number.isSafeInteger(edit.cityIdx) || edit.cityIdx < 0 || edit.cityIdx > 511) fail(422, 'COPY_PROTECTED_DELTA');
      if (edit.generalIdx !== null && (!Number.isInteger(edit.generalIdx) || edit.generalIdx < 0 || edit.generalIdx > 127)) fail(422, 'COPY_PROTECTED_DELTA');
      revertCityGovernor(chapterId, edit.cityIdx, edit.generalIdx, preOp.get(i));
    } else if (op === 'start-date') {
      const keys = Object.keys(edit.values ?? {});
      if (!keys.length || keys.some(k => k !== 'era' && k !== 'year' && k !== 'month' && k !== 'day')) fail(422, 'COPY_PROTECTED_DELTA');
      const rec = revChapter(chapterId).state?.start, base = (copyBases.get(chapterId) ?? baseChapter(chapterId)).state?.start;
      if (!rec || typeof rec !== 'object' || !base || typeof base !== 'object') fail(422, 'COPY_PROTECTED_DELTA');
      for (const key of keys) {
        if (base[key] === undefined) delete rec[key];
        else rec[key] = clone(base[key]);
      }
    } else if (op === 'remove-monarch') {
      const resolution = edit.resolution;
      if (!resolution || typeof resolution !== 'object') fail(422, 'COPY_PROTECTED_DELTA');
      if (resolution.disband === true) { revertDisband(chapterId, edit.factionIdx, preOp.get(i)); }
      else {
        if (!Number.isInteger(resolution.successor)) fail(422, 'COPY_PROTECTED_DELTA');
        revertFactionWrite(chapterId, edit.factionIdx, ['monarch_idx'],
          shell => setMonarch(shell, chapterId, edit.factionIdx, resolution.successor), [resolution.successor], resolution.successor, preOp.get(i));
      }
    } else if (op === 'disband-faction') {
      revertDisband(chapterId, edit.factionIdx, preOp.get(i));
    } else if (op === 'create-faction') {
      if (!Number.isInteger(edit.monarchIdx) || edit.monarchIdx < 0 || edit.monarchIdx > 127) fail(422, 'COPY_PROTECTED_DELTA');
      revertCreateFaction(chapterId, edit.monarchIdx, preOp.get(i));
    } else if (op === 'delete') {
      // Restore only the comparison clone. A descendant owns its captured
      // copy-time content; deleting its source must not remove that snapshot.
      if (revChapters[chapterId] !== undefined) fail(422, 'COPY_PROTECTED_DELTA');
      const copied = copyBases.get(chapterId);
      revChapters[chapterId] = clone(copied ?? baseChapter(chapterId));
      if (copied) restoredCopies.add(chapterId);
    } else if (op === 'chapter-reorder') {
      // 顺序在内容回退完成后统一重放（见下方 reorder 回放），这里只做形状校验：
      // 未知栏位一律拒绝，与其它命令同一口径。
      if (Object.keys(edit).sort().join(',') !== 'chapterId,op,toIndex' || typeof edit.chapterId !== 'string'
        || !edit.chapterId || !Number.isInteger(edit.toIndex) || Object.is(edit.toIndex, -0) || edit.toIndex < 0) fail(422, 'COPY_PROTECTED_DELTA');
    } else if (op !== 'add-blank' && op !== 'copy') {
      fail(422, 'COPY_PROTECTED_DELTA');
    }
  }
  reverted.chapterOrder = [...(baseline.chapterOrder ?? [])].concat((reverted.chapterOrder ?? []).filter(id => !(baseline.chapterOrder ?? []).includes(id)), [...restoredCopies]);
  // Added chapters (generated ids): each must be a pristine blank or a
  // pristine copy of its source; then remove them for the final compare.
  const baseOrder = new Set(baseline.chapterOrder ?? []);
  const added = (reverted.chapterOrder ?? []).filter(id => !baseOrder.has(id));
  const structural = edits.filter(e => e && (e.op === 'add-blank' || e.op === 'copy'));
  if (added.length !== structural.length) fail(422, 'COPY_PROTECTED_DELTA');
  let blanksRemaining = structural.filter(e => e.op === 'add-blank').length;
  for (const id of added) {
    const chapter = revChapters[id];
    let isBlank = false;
    if (blanksRemaining > 0) {
      try {
        compare(blankChapterExpectation(baseline, id, blankEdits.get(id)), chapter, new WeakMap());
        isBlank = true;
        blanksRemaining--;
      } catch { /* Not the exact authorized empty authoring structure. */ }
    }
    if (!isBlank) {
      const capturedCopy = copyBases.get(id);
      if (!capturedCopy || chapter.name !== createdNames.get(id)?.name || chapter.sourceChapterId !== capturedCopy.sourceChapterId) fail(422, 'COPY_PROTECTED_DELTA');
      // Each generated ID belongs to its own replayed copy source. Matching
      // any source in history would admit swapped sibling chapter contents.
      const origin = copyOrigins.get(id);
      const copies = typeof origin === 'string' ? [{ chapterId: origin }] : [];
      const matched = copies.some(e => {
        let base;
        try { base = copyBases.get(id) ?? baseChapter(e.chapterId); } catch { return false; }
        // Order-insensitive: snapshot roundtrip sorts keys, baseline keeps
        // loader insertion order; reuse the structural compare instead of
        // stringify so key order can never false-fail.
        const { chapterId: _a, name: _b, sourceChapterId: _c, ...rest } = chapter;
        const { chapterId: _d, name: _e, sourceChapterId: _f, ...baseRest } = base;
        // Exact copies need no resource rewrite. In particular, a captured
        // disband may leave non-dense faction IDs; preserve that authorized
        // source verbatim rather than treating it as a new resource edit.
        try { compare(baseRest, rest, new WeakMap()); return true; } catch { /* Check only the existing resource exception below. */ }
        try {
          // A copied chapter may already contain authorized resource edits.
          // Reconstruct only those bytes with the same writer as normal saves;
          // never ignore raw arrays or accept arbitrary state differences.
          const replacements = new WeakMap(), oldState = baseRest.state, state = rest.state;
          const factions = value(state, 'factions'); view(factions);
          if (!Array.isArray(factions) || factions.length !== oldState.factions.length) return false;
          let shell = { gameId: baseline.gameId, sourceRef: baseline.sourceRef, chapterOrder: [e.chapterId], chapters: { [e.chapterId]: { chapterId: e.chapterId, state: { factions: oldState.factions, nativeFactionSlotRaw: oldState.nativeFactionSlotRaw } } } };
          for (let slot = 0; slot < oldState.factions.length; slot++) {
            const row = value(factions, String(slot));
            const requested = Object.fromEntries(resourceNames.map(name => [name, value(row, name)]));
            shell = editChapterResources(shell, e.chapterId, oldState.factions[slot].idx, requested);
          }
          // A resource edit may precede removal of its public faction. The
          // copy still carries that original native slot. Reconstruct only
          // the same four resource fields, using a trusted original record
          // solely for comparison; never add it back to the actual draft.
          let native = shell.chapters[e.chapterId].state.nativeFactionSlotRaw;
          const retained = new Set(oldState.factions.map(row => row.idx));
          for (const original of baseChapter(e.chapterId).state.factions) {
            if (retained.has(original.idx)) continue;
            const requested = readFactionResources(state.nativeFactionSlotRaw?.[original.idx]);
            const removedShell = { gameId: baseline.gameId, sourceRef: baseline.sourceRef, chapterOrder: [e.chapterId], chapters: { [e.chapterId]: { chapterId: e.chapterId, state: { factions: [original], nativeFactionSlotRaw: native } } } };
            native = editChapterResources(removedShell, e.chapterId, original.idx, requested).chapters[e.chapterId].state.nativeFactionSlotRaw;
          }
          replacements.set(oldState.factions, shell.chapters[e.chapterId].state.factions);
          replacements.set(oldState.nativeFactionSlotRaw, native);
          compare(baseRest, rest, replacements); return true;
        } catch { return false; }
      });
      if (!matched) fail(422, 'COPY_PROTECTED_DELTA');
    }
    delete revChapters[id];
    reverted.chapterOrder = reverted.chapterOrder.filter(entry => entry !== id);
  }
  if (blanksRemaining !== 0) fail(422, 'COPY_PROTECTED_DELTA');
  // 重排只影响顺序：内容回退到基线后，按已申报命令重放，序列与候选一致。
  for (const edit of edits) {
    if (edit?.op !== 'chapter-reorder') continue;
    const order = reverted.chapterOrder, from = order.indexOf(edit.chapterId);
    if (from < 0) continue;
    const target = Math.min(edit.toIndex, order.length - 1);
    if (from === target) continue;
    order.splice(from, 1);
    order.splice(target, 0, edit.chapterId);
  }
  return reverted;
}
function freezeGraph(root) {
  const pending = [root], seen = new WeakSet();
  while (pending.length) { const node = pending.pop(); if (!node || typeof node !== 'object' || seen.has(node)) continue; seen.add(node); for (const d of Object.values(view(node))) if (d.value && typeof d.value === 'object') pending.push(d.value); Object.freeze(node); }
  return root;
}
function compare(expected, candidate, replacements) {
  const stack = [[expected, candidate, 0]];
  while (stack.length) {
    let [a, b, depth] = stack.pop(); if (a && typeof a === 'object' && replacements.has(a)) a = replacements.get(a);
    if (Object.is(a, b)) continue;
    if (depth > 64 || !a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) fail(422, 'COPY_PROTECTED_DELTA');
    const ad = view(a), bd = view(b), ak = Object.keys(ad).sort(), bk = Object.keys(bd).sort();
    if (ak.length !== bk.length || ak.some((key, i) => key !== bk[i])) fail(422, 'COPY_PROTECTED_DELTA');
    for (const key of ak) stack.push([ad[key].value, bd[key].value, depth + 1]);
  }
}
// A neutral chapter copy captures its people at that instant. Flattening
// chapter/definition/people histories separately loses this ordering and can
// erase an intermediate reference. Only trusted stored request steps enter here.
function replayTemplateHistory(baseline, steps) {
  checkCloneDescriptors(steps);
  if (!Array.isArray(steps)) fail(422, 'COPY_TEMPLATE_HISTORY');
  const exact = (record, keys) => {
    const descriptors = view(record);
    if (Array.isArray(record) || Object.keys(descriptors).length !== keys.length || keys.some(key => !Object.hasOwn(descriptors, key))) fail(422, 'COPY_TEMPLATE_HISTORY');
  };
  let expected = structuredClone(baseline);
  const usedIds = new Set(Object.keys(baseline.generals));
  const usedGroupIds = new Set(baseline.map.waterGroups.map(group => group.id));
  const usedMaterialIds = new Set(Object.keys(baseline.componentDefinitions));
  const usedInstanceIds = capturedInstanceIds(baseline);
  try {
    for (const step of steps) {
      const descriptors = view(step), keys = ['chapterEdits', 'generalEdits', 'peopleEdits'];
      for (const key of ['mapEdits', 'cityEdits', 'chapterCityEdits']) if (Object.hasOwn(descriptors, key)) keys.push(key);
      exact(step, keys);
      const mapEdits = Object.hasOwn(descriptors, 'mapEdits') ? step.mapEdits : [];
      const cityEdits = Object.hasOwn(descriptors, 'cityEdits') ? step.cityEdits : [];
      const chapterCityEdits = Object.hasOwn(descriptors, 'chapterCityEdits') ? step.chapterCityEdits : [];
      for (const edits of [step.chapterEdits, step.generalEdits, step.peopleEdits, mapEdits, cityEdits, chapterCityEdits]) {
        if (!Array.isArray(edits) || edits.length > 16) fail(422, 'COPY_TEMPLATE_HISTORY');
      }
      // Ordered steps: chapters, definitions, people, map, city names/numbers, then chapter cities.
      // A trusted history field does not by itself enable an HTTP command.
      for (const edit of step.chapterEdits) {
        view(edit); // Reject non-records before reading op (including functions).
        if (edit.op === 'add-blank') {
          const editKeys = Object.keys(view(edit)).sort().join(',');
          if (editKeys !== 'op' && editKeys !== 'name,op,start') fail(422, 'COPY_TEMPLATE_HISTORY');
          addBlankChapter(expected, { name: edit.name, start: edit.start });
        }
        else if (edit.op === 'copy' || edit.op === 'delete') {
          exact(edit, ['op', 'chapterId']);
          if (edit.op === 'copy') copyChapterInGame(expected, edit.chapterId);
          else deleteChapter(expected, edit.chapterId);
        } else if (edit.op === 'rename') {
          exact(edit, ['op', 'chapterId', 'name']); renameChapter(expected, edit.chapterId, edit.name);
        } else if (edit.op === 'chapter-reorder') {
          exact(edit, ['op', 'chapterId', 'toIndex']);
          if (!Number.isInteger(edit.toIndex) || Object.is(edit.toIndex, -0) || edit.toIndex < 0) fail(422, 'COPY_TEMPLATE_HISTORY');
          moveChapter(expected, edit.chapterId, edit.toIndex);
        } else if (edit.op === 'general-assign') {
          exact(edit, ['op', 'chapterId', 'values']);
          const values = Object.keys(view(edit.values)).sort().join(',');
          if (!['ability,generalId,hao,name,portrait', 'generalId,hao,name,portrait'].includes(values)) fail(422, 'COPY_TEMPLATE_HISTORY');
          assignChapterGeneral(expected, edit.chapterId, edit.values);
        } else if (edit.op === 'general-clear') {
          exact(edit, ['op', 'chapterId', 'generalId']); clearChapterGeneral(expected, edit.chapterId, edit.generalId);
        } else if (edit.op === 'create-faction') {
          // 势力（君主＋首都）是 2026-11 用户批准的章節屬性范围；其余原生位元组仍 closed。
          exact(edit, ['op', 'chapterId', 'monarchIdx']); createFaction(expected, edit.chapterId, { monarchIdx: edit.monarchIdx });
        } else if (edit.op === 'set-monarch') {
          exact(edit, ['op', 'chapterId', 'factionIdx', 'generalIdx']); setMonarch(expected, edit.chapterId, edit.factionIdx, edit.generalIdx);
        } else if (edit.op === 'set-capital') {
          exact(edit, ['op', 'chapterId', 'factionIdx', 'cityIdx']); setFactionCapital(expected, edit.chapterId, edit.factionIdx, edit.cityIdx);
        } else if (edit.op === 'general-active') {
          // 登场旗標＝attr bit7，与身份同为已批准的章節属性；其余原生位元组仍 closed。
          exact(edit, ['op', 'chapterId', 'generalIdx', 'active']); setGeneralActive(expected, edit.chapterId, edit.generalIdx, edit.active);
        } else if (edit.op === 'general-status') {
          exact(edit, ['op', 'chapterId', 'generalIdx', 'status']); setGeneralStatus(expected, edit.chapterId, edit.generalIdx, edit.status);
        } else if (edit.op === 'city-governor') {
          // 太守同時寫 city[+0x19] 與該武將的身份舊預算，屬已批准的章節屬性。
          exact(edit, ['op', 'chapterId', 'cityIdx', 'generalIdx']); setCityGovernor(expected, edit.chapterId, edit.cityIdx, edit.generalIdx);
        } else fail(422, 'COPY_TEMPLATE_HISTORY'); // Native fields remain closed.
      }
      for (const edit of step.generalEdits) {
        view(edit);
        if (edit.op === 'create' && usedIds.has(edit.generalId)) fail(422, 'COPY_TEMPLATE_HISTORY');
        expected = applyGeneralDefinitionEdit(expected, edit);
        if (edit.op === 'create') usedIds.add(edit.generalId);
      }
      for (const edit of step.peopleEdits) expected = applyChapterPersonEdit(expected, edit);
      for (const edit of mapEdits) expected = applyCapturedMapEdit(expected, edit, usedGroupIds, usedMaterialIds, usedInstanceIds);
      for (const edit of cityEdits) {
        view(edit);
        if (edit.op === 'rename') { exact(edit, ['op', 'cityId', 'name']); expected = setCityDefinitionName(expected, edit.cityId, edit.name); }
        else if (edit.op === 'numbers') { exact(edit, ['op', 'cityId', 'values']); expected = setCityDefinitionNumbers(expected, edit.cityId, edit.values); }
        else fail(422, 'COPY_TEMPLATE_HISTORY');
      }
      for (const edit of chapterCityEdits) expected = applyChapterCityEdit(expected, edit);
    }
  } catch { fail(422, 'COPY_TEMPLATE_HISTORY'); }
  return expected;
}
export class FixedCopyProfile {
  #load; #profileRevision; #captures = new WeakMap();
  constructor({ loadCopy, profileRevision = FIXED_COPY_PROFILE }) {
    if (typeof loadCopy !== 'function' || ![FIXED_COPY_PROFILE, FIXED_TEMPLATE_PROFILE].includes(profileRevision)) throw new TypeError('service-owned pinned copy loader and profile required');
    this.#load = loadCopy; this.#profileRevision = profileRevision;
  }
  async capture(context) {
    // Constructor port is trusted code, not an HTTP descriptor/APPROVED marker.
    const loaded = await this.#load(context), baseline = loaded.game;
    if (this.#profileRevision === FIXED_TEMPLATE_PROFILE && baseline.sourceRef?.kind !== 'builtin-template') fail(422, 'COPY_TEMPLATE_BASELINE');
    if (this.#profileRevision === FIXED_COPY_PROFILE && baseline.sourceRef?.kind !== 'builtin-copy') fail(422, 'COPY_PROFILE_BASELINE');
    const baselineDigest = digest(baseline); freezeGraph(baseline);
    const capability = Object.freeze({});
    const provenance = freezeGraph(structuredClone(loaded.provenance));
    this.#captures.set(capability, { baseline, baselineDigest, provenance });
    return Object.freeze({ capability, game: baseline, baselineDigest, provenance });
  }
  // Separate from the legacy full-copy reversal path. This is a content-only
  // port, not permission to accept additional commands at an HTTP boundary.
  verifyOrderedTemplate(capability, candidate, steps) {
    const captured = this.#captures.get(capability); if (!captured) fail(403, 'COPY_CAPTURE_REQUIRED');
    if (this.#profileRevision !== FIXED_TEMPLATE_PROFILE) fail(422, 'COPY_TEMPLATE_HISTORY_PROFILE');
    const { baseline, baselineDigest, provenance } = captured;
    const expected = replayTemplateHistory(baseline, steps);
    checkCloneDescriptors(candidate);
    const metadata = value(candidate, 'metadata'); view(metadata);
    let normalized; try { normalized = normalizeGameMetadata(metadata); } catch { fail(422, 'COPY_METADATA'); }
    if (metadata.name !== normalized.name || metadata.introduction !== normalized.introduction) fail(422, 'COPY_METADATA');
    const replacements = new WeakMap([[expected.metadata, normalized]]);
    compare(expected, candidate, replacements);
    const sourceDigest = digest(candidate);
    return Object.freeze({ profileRevision: this.#profileRevision, baselineDigest, sourceDigest, provenance, changes: Object.freeze([]), limits: 'Captured neutral authoring history only; no native initialization, runtime, principal or persistent grant.' });
  }
  verify(capability, candidate, appliedEdits = [], definitionEdits = [], mapEdits = [], peopleEdits = [], cityEdits = []) {
    const captured = this.#captures.get(capability); if (!captured) fail(403, 'COPY_CAPTURE_REQUIRED');
    const { baseline, baselineDigest, provenance } = captured, replacements = new WeakMap(), changes = [];
    // These operations commute with legacy chapter/resource writers: none
    // changes water groups, decorations, component definitions or base fields.
    // Replay against the pinned baseline; replace only these verified
    // roots, then compare the entire source including all untouched fields.
    if (!Array.isArray(mapEdits)) fail(422, 'COPY_MAP_DELTA');
    checkCloneDescriptors(mapEdits);
    if (mapEdits.length) {
      if (this.#profileRevision !== FIXED_COPY_PROFILE) fail(422, 'COPY_MAP_PROFILE');
      let expected = baseline;
      const usedGroupIds = new Set(baseline.map.waterGroups.map(group => group.id));
      const usedMaterialIds = new Set(Object.keys(baseline.componentDefinitions));
      const usedInstanceIds = capturedInstanceIds(baseline);
      try {
        for (const edit of mapEdits) expected = applyCapturedMapEdit(expected, edit, usedGroupIds, usedMaterialIds, usedInstanceIds);
      } catch { fail(422, 'COPY_MAP_DELTA'); }
      replacements.set(baseline.map.waterGroups, expected.map.waterGroups);
      replacements.set(baseline.map.decorations, expected.map.decorations);
      replacements.set(baseline.map.base.unknownUnderlays, expected.map.base.unknownUnderlays);
      replacements.set(baseline.map.base.terrainRef, expected.map.base.terrainRef);
      replacements.set(baseline.map.base.geography, expected.map.base.geography);
      replacements.set(baseline.componentDefinitions, expected.componentDefinitions);
    }
    if (!Array.isArray(definitionEdits)) fail(422, 'COPY_DEFINITION_DELTA');
    checkCloneDescriptors(definitionEdits);
    // 據點是遊戲自己的共享資料（用户 2026-11）：父表改名／改數值屬作者可寫範圍，
    // 重放後只替換 cities 根，其餘（章節、人員、地圖）仍有完整比對。
    if (!Array.isArray(cityEdits)) fail(422, 'COPY_CITY_DELTA');
    checkCloneDescriptors(cityEdits);
    if (cityEdits.length) {
      if (this.#profileRevision !== FIXED_COPY_PROFILE) fail(422, 'COPY_CITY_PROFILE');
      let expected = baseline;
      try {
        for (const edit of cityEdits) {
          view(edit);
          if (edit.op === 'rename') expected = setCityDefinitionName(expected, edit.cityId, edit.name);
          else if (edit.op === 'numbers') expected = setCityDefinitionNumbers(expected, edit.cityId, edit.values);
          else fail(422, 'COPY_CITY_DELTA');
        }
      } catch { fail(422, 'COPY_CITY_DELTA'); }
      replacements.set(baseline.cities, expected.cities);
    }
    if (!Array.isArray(peopleEdits)) fail(422, 'COPY_PEOPLE_DELTA');
    checkCloneDescriptors(peopleEdits);
    // B5 general library: the game-level definition library and its chapter
    // person references are the authoring layer's own roots. They are replayed
    // from the pinned baseline and compared exactly; the native 128-slot records
    // below stay protected. A baseline without a game-owned library (legacy
    // slot dictionary) is rejected by the shared writer, never reinterpreted.
    let library = null;
    if (definitionEdits.length || peopleEdits.length) {
      let expected = structuredClone(baseline);
      const usedIds = new Set(Object.keys(baseline.generals ?? {}));
      try {
        for (const edit of definitionEdits) {
          // A deleted person's identity cannot be assigned to a new person.
          if (edit.op === 'create' && usedIds.has(edit.generalId)) throw new RangeError('general identity already used');
          expected = applyGeneralDefinitionEdit(expected, edit);
          if (edit.op === 'create') usedIds.add(edit.generalId);
        }
        for (const edit of peopleEdits) expected = applyChapterPersonEdit(expected, edit);
      } catch { fail(422, definitionEdits.length ? 'COPY_DEFINITION_DELTA' : 'COPY_PEOPLE_DELTA'); }
      library = { generals: expected.generals, people: new Map(Object.entries(expected.chapters).map(([chapterId, chapter]) => [chapterId, chapter.people])) };
    }
    // No getters execute: validate descriptors before reading any candidate field.
    const metadata = value(candidate, 'metadata'); view(metadata);
    let normalized; try { normalized = normalizeGameMetadata(metadata); } catch { fail(422, 'COPY_METADATA'); }
    if (metadata.name !== normalized.name || metadata.introduction !== normalized.introduction) fail(422, 'COPY_METADATA');
    replacements.set(baseline.metadata, normalized);
    const chapters = value(candidate, 'chapters'); view(chapters);
    const reverted = revertAppliedChapterEdits(baseline, candidate, appliedEdits, library);
    const revertedChapters = value(reverted, 'chapters'); view(revertedChapters);
    for (const chapterId of baseline.chapterOrder) {
      const oldState = baseline.chapters[chapterId].state, state = value(value(revertedChapters, chapterId), 'state');
      const factions = value(state, 'factions'); view(factions);
      if (!Array.isArray(factions) || factions.length !== oldState.factions.length) fail(422, 'COPY_PROTECTED_DELTA');
      let shell = { gameId: baseline.gameId, sourceRef: baseline.sourceRef, chapterOrder: [chapterId], chapters: { [chapterId]: { chapterId, state: { factions: oldState.factions, nativeFactionSlotRaw: oldState.nativeFactionSlotRaw } } } };
      for (let slot = 0; slot < oldState.factions.length; slot++) {
        const row = value(factions, String(slot)), requested = Object.fromEntries(resourceNames.map(name => [name, value(row, name)]));
        try { shell = editChapterResources(shell, chapterId, oldState.factions[slot].idx, requested); } catch { fail(422, 'COPY_RESOURCE_DELTA'); }
        const names = resourceNames.filter(name => requested[name] !== oldState.factions[slot][name]);
        if (names.length) changes.push(Object.freeze({ chapterId, slot: oldState.factions[slot].idx, fields: Object.freeze(names) }));
      }
      replacements.set(oldState.factions, shell.chapters[chapterId].state.factions);
      // An authoring-only blank has no native records. Do not invent them or
      // put undefined into a WeakMap; the final shape comparison stays exact.
      if (oldState.nativeFactionSlotRaw !== undefined) replacements.set(oldState.nativeFactionSlotRaw, shell.chapters[chapterId].state.nativeFactionSlotRaw);
    }
    compare(baseline, reverted, replacements);
    const sourceDigest = digest(candidate); // Strict canonical JSON after protected delta checks.
    return Object.freeze({ profileRevision: this.#profileRevision, baselineDigest, sourceDigest, provenance, changes: Object.freeze(changes), limits: this.#profileRevision === FIXED_TEMPLATE_PROFILE ? 'Captured neutral template and recorded unassigned general definitions only; no native initialization, runtime, principal or persistent grant.' : 'Content-only captured full-copy profile; signed24/u16 representation not playable-input admission. Only recorded water-group names, visibility and explicit-member merges; no other map/newchapter/role/image/runtime permission, principal or persistent grant.' });
  }
}
