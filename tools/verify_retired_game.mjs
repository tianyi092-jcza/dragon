// Read-only route checks, no bucket, saves, remote services or real files.
import assert from 'node:assert/strict';
import test from 'node:test';
import site from '../reader/site.js';
const base='https://test.invalid/', digest='a'.repeat(64);
test('old game payloads unavailable via loose assets and registered archive URLs',async()=>{
  for(const prefix of ['', `program-assets/${digest}/`]) for(const path of ['data.json','content/builtin/catalog.json',`content/builtin/compiled/map-2-${digest}/chapters/first.json`,'editor.html']) {
    const response=await site.fetch(new Request(base+prefix+path),{});
    assert.equal(response.status,404,prefix+path);
  }
});
test('seasonal visual URL used by existing formal manifests still reaches static assets',async()=>{
  const path=`content/builtin/compiled/map-2-${digest}/map_tiles_winter.png`;
  const response=await site.fetch(new Request(base+path),{ASSETS:{fetch(req){assert.equal(req.url,base+path);return new Response('season');}}});
  assert.equal(await response.text(),'season');
});
