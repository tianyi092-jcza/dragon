// Offline reproducibility of the two private, non-playable template projections.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { readInstalledEditorSource } from './editor_builtin_source.mjs';
import { convertInstalledSystemBaseMap } from './system_base_map_conversion.mjs';
import { BUILTIN_RESOURCES } from '../web/src/content/builtinresources.generated.js';
import { copyBuiltinGame } from '../web/src/content/authoring/gamesource.js';
const sha = b => createHash('sha256').update(b).digest('hex');
const source = readInstalledEditorSource();
const {template} = convertInstalledSystemBaseMap(source, BUILTIN_RESOURCES.sourceDigest);
const {gameId,localModel,...blank} = copyBuiltinGame({gameId:'template-seed',ownerId:'system',kind:'minimal',source},sha);
assert.deepEqual(blank.chapters,{}); assert.deepEqual(blank.generals,{});
for (const [name,projection] of [['system-base-map',template],['blank-game',blank]]) {
  const stored = gunzipSync(Buffer.from(readFileSync(new URL('../server/pinned/'+name+'.gz.b64.txt',import.meta.url),'utf8'),'base64'));
  assert.equal(sha(stored),sha(JSON.stringify(projection)),name);
  console.log('PASS',name,sha(stored));
}
