// Frozen system-owned singleton declaration, not discovered DDL or game purge authority.
function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}
export const SYSTEM_BASE_MAP_LAYOUTS = freeze({
  city_pictures: [[0,'view','INTEGER',0,null,1,0],[1,'png','BLOB',1,null,0,0],[2,'sha256','TEXT',1,null,0,0],[3,'byte_length','INTEGER',1,null,0,0],[4,'width','INTEGER',1,null,0,0],[5,'height','INTEGER',1,null,0,0],[6,'created_at','TEXT',1,null,0,0]],
  system_base_map: [[0, 'singleton', 'INTEGER', 0, null, 1, 0], [1, 'version', 'INTEGER', 1, null, 0, 0],
    [2, 'digest', 'TEXT', 1, null, 0, 0], [3, 'template_json', 'TEXT', 1, null, 0, 0], [4, 'updated_at', 'TEXT', 1, null, 0, 0]],
});
const DDL = 'CREATE TABLE system_base_map (singleton INTEGER PRIMARY KEY CHECK(singleton=1), version INTEGER NOT NULL CHECK(version>0), digest TEXT NOT NULL, template_json TEXT NOT NULL, updated_at TEXT NOT NULL)';
export function withSystemBaseMapDefinitions(baseline) {
  const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  return freeze({
    ...baseline,
    objects: [...baseline.objects, ['table','city_pictures','city_pictures','CREATE TABLE city_pictures (view INTEGER PRIMARY KEY CHECK(view >= 0 AND view <= 255), png BLOB NOT NULL, sha256 TEXT NOT NULL, byte_length INTEGER NOT NULL CHECK(byte_length > 0), width INTEGER NOT NULL CHECK(width > 0), height INTEGER NOT NULL CHECK(height > 0), created_at TEXT NOT NULL)'], ['table', 'system_base_map', 'system_base_map', DDL]]
      .sort((a, b) => compare(a[0], b[0]) || compare(a[1], b[1])),
    fk: { ...baseline.fk, city_pictures: [], system_base_map: [] },
    indexList: { ...baseline.indexList, city_pictures: [], system_base_map: [] },
  });
}
