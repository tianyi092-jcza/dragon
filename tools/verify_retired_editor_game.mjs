import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { createEditorService } from '../vps/editor-server.mjs';
import { openStorage } from '../vps/sqlite-port.mjs';
import { FileBucket } from '../vps/file-bucket.mjs';

test('empty store: independent system template and blank game; retired routes do not mutate state', async () => {
  const dir = mkdtempSync(join(tmpdir(),'retired-editor-')), storage = openStorage(join(dir,'authority.sqlite'));
  try {
    const origin = 'https://editor.test', initial = randomUUID()+'Aa1!', password = randomUUID()+'Aa1!';
    const service = createEditorService({storage, bucket:new FileBucket({root:join(dir,'private')}), env:{EDITOR_ORIGIN:origin, EDITOR_DEFAULT_PASSWORD:initial, EDITOR_REQUEST_KEY:randomBytes(32).toString('hex')}});
    let cookie = '', csrf = '';
    async function call(path, body, status, headers = {}) {
      const r = await service.fetch(new Request(origin+path,{method:body===undefined?'GET':'POST',headers:{Origin:origin,Cookie:cookie,'X-CSRF-Token':csrf,'Content-Type':'application/json','Idempotency-Key':randomUUID(),...headers},body:JSON.stringify(body)}));
      const result = await r.json(); assert.equal(r.status,status,`${path}: ${result.error ?? r.status}`);
      if (r.headers.has('Set-Cookie')) {cookie=r.headers.get('Set-Cookie').split(';')[0]; csrf=result.csrf;}
      return result;
    }
    await call('/api/auth/login',{account:'tianyi',password:initial},200);
    await call('/api/auth/password',{oldPassword:initial,newPassword:password},200);
    const key=randomUUID();
    for (const [suffix,body] of [['',{}],['/'+key,undefined],['/'+key+'/run',{}],['/'+key+'/cancel',{}]]) await call('/api/admin/copies'+suffix,body,410);
    assert.equal(storage.sql.exec('SELECT COUNT(*) n FROM copy_requests').toArray()[0].n,0);
    const {snapshot}=await call('/api/admin/base-map/initialize',{},200);
    await call('/api/games',{name:'空白遊戲',introduction:''},202,{'Idempotency-Key':key});
    const run=await call('/api/games/create/'+key+'/run',{},200,{'If-Match':'"1"'});
    const path='/api/games/'+run.gameId+'/copy';
    const before=await call(path,undefined,200);
    assert.equal(before.data.mapOrigin.digest,snapshot.digest);
    assert.deepEqual(before.data.generals,{}); assert.equal(Object.keys(before.data.cities).length,192);
    assert.ok(Object.values(before.data.chapters).every(ch=>!ch.state.generals.length && !ch.state.factions.length));
    await call(path+'/import-generals',{},410);
    assert.equal((await call(path,undefined,200)).copyDigest,before.copyDigest);
    assert.deepEqual(await call('/api/games/create/'+key+'/run',{},200,{'If-Match':'"1"'}),run);
    assert.equal(storage.sql.exec('SELECT COUNT(*) n FROM installed_sources').toArray()[0].n,0);
  } finally {storage.close(); rmSync(dir,{recursive:true,force:true});}
});
