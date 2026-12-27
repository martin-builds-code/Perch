import assert from 'node:assert/strict';
import test from 'node:test';
import { productionArtworkUrl, productionPublicationEnabled } from '../server/art003/identity';
import { createStorageWriter } from '../server/art003/storageWriter';
import { sha256,storageBridge } from '../server/art003/storage';

const env={
  VERCEL:'1',VERCEL_ENV:'production',VERCEL_TARGET_ENV:'production',
  VERCEL_PROJECT_ID:'prj_QU4OICxi2QPrRtK0JS83ZTaLP9bW',VERCEL_GIT_COMMIT_REF:'main',
  AERO_PRODUCTION_LIVE_ENABLED:'true',AERO_ART003_PRODUCTION_ENABLED:'true',
  AERO_ART003_PRODUCTION_PUBLISHING_ENABLED:'true',
  AERO_ART003_URL:productionArtworkUrl,AERO_ART003_KEY:'sb_publishable_fixture',
  AERO_ART003_STORAGE_WRITER_EMAIL:'writer@example.invalid',
  AERO_ART003_STORAGE_WRITER_PASSWORD:'fixture-password',AERO_ART003_STORAGE_WRITER_UID:'fixture-account',
};
test('publication and machine authentication stay closed outside explicitly enabled production main', async()=>{
  assert.ok(productionPublicationEnabled(env));
  for(const change of [
    {AERO_ART003_PRODUCTION_PUBLISHING_ENABLED:'false'},
    {VERCEL_GIT_COMMIT_REF:'aero-art-003a'},
    {VERCEL_ENV:'preview',VERCEL_TARGET_ENV:'preview'},
    {VERCEL_PROJECT_ID:'other-project'},
  ]) {
    let hits=0;
    const token=createStorageWriter(async()=>{hits++;throw Error('unexpected authentication');},{...env,...change});
    await assert.rejects(token,/storage-writer-disabled/);
    assert.equal(hits,0);
  }
});
test('a concurrent upload-only session is shared and a conflicting user is rejected',async()=>{
  let hits=0;
  let who='fixture-account';
  const http:typeof fetch=async url=>{
    hits++;
    assert.equal(url,productionArtworkUrl+'/auth/v1/token?grant_type=password');
    return Response.json({access_token:'fake.storage.token',expires_in:3600,user:{id:who}});
  };
  const token=createStorageWriter(http,env);
  assert.deepEqual(await Promise.all([token(),token()]),['fake.storage.token','fake.storage.token']);
  assert.equal(hits,1);
  who='other-account';
  await assert.rejects(createStorageWriter(http,env),/storage-writer-unavailable/);
});
test('only Storage mutations carry the dedicated JWT and uploads remain immutable', async()=>{
  const requests: {url:string;headers:Headers;method:string|undefined}[]=[];
  const object='r1/B788/NEUTRAL/'+'0'.repeat(48);
  const payload=Buffer.from('fixture');
  const store=storageBridge(productionArtworkUrl,'key','fixture-gateway',async (url,init)=>{
    requests.push({url:String(url),headers:new Headers(init?.headers),method:init?.method});
    return init?.method?new Response('{}'):new Response(new Uint8Array(payload),{headers:{'Content-Type':'image/png'}});
  },async()=> 'fake.storage.token');
  await store.ensure(object+'.png',payload,sha256(payload));
  await store.remove([object+'.png',object+'.webp']);
  assert.equal(requests[0].headers.get('authorization'),'Bearer fake.storage.token');
  assert.equal(requests[0].headers.get('x-upsert'),'false');
  assert.equal(requests[1].headers.get('authorization'),null);
  assert.equal(requests[2].headers.get('authorization'),'Bearer fake.storage.token');
});
