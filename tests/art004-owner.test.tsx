import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import artworkManagement from '../api/artwork-manage';
import { authConfig, derivePin, signSession } from '../server/auth';
import { productionArtworkUrl } from '../server/art003/identity';
import { ISOLATED_STAGE3_PROJECT } from '../server/previewIdentity';

test('ART-004 owner operations require a PIN session and same-origin request',async()=>{
  const env={VERCEL:'1',VERCEL_ENV:'production',VERCEL_TARGET_ENV:'production',VERCEL_GIT_COMMIT_REF:'main',
    VERCEL_PROJECT_ID:ISOLATED_STAGE3_PROJECT,AERO_PRODUCTION_LIVE_ENABLED:'true',AERO_ART003_PRODUCTION_ENABLED:'true',
    AERO_ART003_URL:productionArtworkUrl,AERO_ART003_KEY:'sb_publishable_test',AERO_ART003C_GATEWAY:'a'.repeat(64),
    AERO_SESSION_SECRET:'s'.repeat(64),AERO_PIN_PEPPER:'p'.repeat(64),AERO_PIN_VERIFIER:derivePin('00123456','p'.repeat(64))};
  const previous=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));
  const http=globalThis.fetch;
  const operations: string[]=[];
  Object.assign(process.env,env);
  globalThis.fetch=async (url,init)=>{
    assert.equal(String(url),productionArtworkUrl+'/rest/v1/rpc/art003_manage');
    operations.push(JSON.parse(String(init?.body)).operation);
    return Response.json({ok:true});
  };
  const server=createServer((req,res)=>{void artworkManagement(req,res);});
  try {
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const address=server.address();
    assert.ok(address && typeof address==='object');
    const base=`http://127.0.0.1:${address.port}`;
    const path=base+'/api/artwork-manage';
    const cookie='__Host-aero='+signSession(authConfig(),Date.now());
    const send=(body: unknown,headers: Record<string,string>={})=>http(path,{method:'POST',
      headers:{'Content-Type':'application/json',Origin:base,...headers},body:JSON.stringify(body)});
    const cancel={action:'cancel-request',type:'B763',brand:'UAL',generation:0};
    const approve={action:'approve',id:'a319-sht',revision:2};
    assert.equal((await http(path)).status,401);
    assert.equal((await send(approve,{Authorization:'Bearer '+'a'.repeat(64)})).status,401);
    assert.equal((await send(approve,{Cookie:cookie,Origin:'https://invalid.example'})).status,403);
    assert.equal((await send({...approve,revision:0},{Cookie:cookie})).status,400);
    assert.equal((await send({...approve,action:'review-reject',category:'unrecognized'},{Cookie:cookie})).status,400);
    assert.equal((await send({action:'correct-identity',type:'A319',brand:'SHT',nextType:'B788'},{Cookie:cookie})).status,400);
    assert.equal((await send(cancel)).status,401);
    assert.equal((await send(cancel,{Cookie:cookie,Origin:'https://invalid.example'})).status,403);
    assert.equal((await send({...cancel,generation:-1},{Cookie:cookie})).status,400);
    assert.equal((await send({...cancel,type:'B763/UAL'},{Cookie:cookie})).status,400);
    assert.deepEqual(operations,[]);
    assert.equal((await send(approve,{Cookie:cookie})).status,200);
    assert.equal((await send({action:'correct-identity',type:'A319',brand:'SHT',nextType:'B788',nextBrand:'TOM'},{Cookie:cookie})).status,200);
    assert.equal((await send(cancel,{Cookie:cookie})).status,200);
    assert.deepEqual(operations,['approve','correct-identity','cancel-request']);
  } finally {
    globalThis.fetch=http;
    server.close();
    for (const [key,value] of Object.entries(previous)) {
      if (value===undefined) delete process.env[key];
      else process.env[key]=value;
    }
  }
});
