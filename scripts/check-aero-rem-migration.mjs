import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const { PGlite } = await import(process.env.ART004_PGLITE ?? '@electric-sql/pglite');
const db = new PGlite();
const sql = async (query, args) => (await db.query(query, args)).rows;
const a = '10000000-0000-4000-8000-000000000001';
const b = '10000000-0000-4000-8000-000000000002';
const reader = 'a'.repeat(64), writer = 'b'.repeat(64), reset = 'c'.repeat(64);
try {
  await db.exec(`create role anon; create role authenticated; create schema storage; create schema auth;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit integer,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text,primary key(bucket_id,name));
    create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as 'select null::uuid';`);
  for (const name of ['001_catalogue','002_storage','003_management','004_virgin_rejection','005_private_storage',
    '006_publication','007_private_archive','008_catalogue_singleton','009_production_storage_writer',
    '010_production_publisher_access','011_identity_demand','012_owner_review']) {
    await db.exec(await readFile('server/art003/'+name+'.sql','utf8'));
  }
  for (const name of ['001_statistics','002_lowest_and_requests']) {
    await db.exec(await readFile('server/statistics/'+name+'.sql','utf8'));
  }
  await sql(`insert into aero_stats.locations(id,reader,writer,collecting,lowest_enabled,lowest_reset_digest)
    select id,sha256(convert_to($2,'UTF8')),sha256(convert_to($3,'UTF8')),true,true,
    sha256(convert_to(cap,'UTF8')) from unnest($1::uuid[],$4::text[]) as v(id,cap)`,[[a,b],reader,writer,[reset,'d'.repeat(64)]]);
  const t=Date.now()-1000;
  const ingest=(location,step,height)=>sql(`select public.aero_stats_ingest_lowest($1,$2,$3,'[]',$4)`,
    [location,writer,new Date(t+step),{observed:new Date(t+step-10).toISOString(),height_ft:height,
      basis:'geometric',flight:'TST001',aircraft_type:'B789',operator:'Fixture',distance_km:0.75}]);
  const read=async location=>(await sql('select public.aero_stats_read_lowest($1,$2,7) as data',[location,reader]))[0].data;
  const clear=(location,cap)=>sql('select public.aero_stats_clear_lowest($1,$2)',[location,cap]);
  await ingest(a,1,120);
  await ingest(a,2,140);
  await ingest(a,3,90);
  await ingest(b,3,80);
  await ingest(a,2,5);
  assert.equal((await read(a)).lowest.height_ft,90);
  assert.equal((await read(b)).lowest.height_ft,80);
  await assert.rejects(clear(a,reader),{code:'42501'});
  await assert.rejects(clear(b,reset),{code:'42501'});
  const before=await read(a);
  await clear(a,reset);
  assert.deepEqual(await read(a),{...before,lowest:null});
  assert.equal((await read(b)).lowest.height_ft,80);
  await ingest(a,3,1);
  assert.equal((await read(a)).lowest,null);
  await ingest(a,4,130);
  assert.equal((await read(a)).lowest.height_ft,130);
  assert.equal((await sql('select count(*)::int as n from aero_stats.lowest_records'))[0].n,2);

  await sql("insert into art003.gateway(digest) values (sha256(convert_to($1,'UTF8')))",[reader]);
  await db.exec(`insert into art003.groups(visual_type,brand,encounters,first_seen,last_seen)
    select 'B789','X'||chr(65+n/26)||chr(65+n%26),n+1,now(),now() from generate_series(0,54)n`);
  const page=async (fulfilled,index)=>(await sql('select public.art003_owner_requests($1,$2,$3) as d',[reader,fulfilled,index]))[0].d;
  const first=await page(false,0), second=await page(false,1);
  assert.equal(first.total,55);
  assert.equal(first.outstanding,55);
  assert.equal(first.items.length,25);
  assert.equal(second.items.length,25);
  assert.equal(new Set([...first.items,...second.items].map(item=>item.brand)).size,50);
  assert.equal((await page(false,2)).items.length,5);
  await sql("select art003.redirect_demand('B789','XAA','B789','XAB','Fixture duplicate')");
  const merged=await page(false,0);
  assert.equal(merged.total,54);
  assert.equal(merged.fulfilled,0);
  await db.exec(`insert into art003.assets values
    ('fixture-neutral',1,'B789','NEUTRAL','Boeing','787-9',true,'Synthetic','{}'),
    ('fixture-xab',1,'B789','XAB','Boeing','787-9',true,'Synthetic','{}')`);
  const complete=await page(true,0);
  assert.equal(complete.fulfilled,1);
  assert.equal(complete.outstanding,53);
  assert.equal(complete.total,54);
  assert.equal(complete.items[0].brand,'XAB');
  assert.ok(!(await page(false,2)).items.some(item=>item.brand==='XAB'));
  assert.ok(!(await sql('select art003.queue(100,false) as q'))[0].q.some(item=>item.brand==='XAB'));
  const baseline=await page(false,0);
  await db.exec(await readFile('server/art003/013_request_cancellation.sql','utf8'));
  const initial=await page(false,0);
  assert.deepEqual(initial,{...baseline,items:baseline.items.map(item=>({...item,generation:0}))});
  const manage=async (operation,data,cap=reader)=>(await sql(
    'select public.art003_manage($1,$2,$3::jsonb) as d',[cap,operation,JSON.stringify(data)]))[0].d;
  const cancel=(brand,generation=0)=>manage('cancel-request',{type:'B789',brand,generation});
  await assert.rejects(manage('cancel-request',{type:'B789',brand:'XAC',generation:0},writer),{code:'42501'});
  assert.equal((await cancel('ZZZ')).error,'request-changed');
  assert.equal((await cancel('XAB')).error,'request-changed');
  const claim='10000000-0000-4000-8000-000000000003';
  const run='10000000-0000-4000-8000-000000000004';
  assert.equal((await manage('claim',{type:'B789',brand:'XAC',claim,run})).status,'claimed');
  assert.equal((await cancel('XAC')).error,'request-claimed');
  assert.equal((await manage('release',{claim,reason:'Synthetic fixture'})).status,'released');
  assert.deepEqual(await cancel('XAC'),{ok:true});
  assert.equal((await cancel('XAC',1)).error,'request-changed');
  const removed=await page(false,0);
  assert.equal(removed.outstanding,initial.outstanding-1);
  assert.equal(removed.total,initial.total-1);
  assert.deepEqual((await page(true,0)).items,complete.items.map(item=>({...item,generation:0})));
  assert.equal(removed.fulfilled,initial.fulfilled);
  assert.ok(!(await sql('select art003.queue(50,false) as q'))[0].q.some(item=>item.brand==='XAC'));
  const secondClaim='10000000-0000-4000-8000-000000000005';
  assert.equal((await manage('claim',{type:'B789',brand:'XAC',claim:secondClaim,run})).error,'group-unavailable');
  await sql("insert into art003.control(digest) values (sha256(convert_to($1,'UTF8')))",[writer]);
  await sql("select public.art003_record($1,$2::jsonb)",[writer,JSON.stringify([{t:'B789',b:'XAC',h:'abcdef'}])]);
  const requeued=await page(false,0);
  assert.equal(requeued.outstanding,initial.outstanding);
  assert.equal(requeued.total,initial.total);
  assert.equal((await page(false,2)).items.find(item=>item.brand==='XAC').generation,1);
  assert.equal((await cancel('XAC')).error,'request-changed');
  assert.deepEqual(await cancel('XAC',1),{ok:true});
  assert.equal((await sql("select count(*)::int n from art003.groups where brand='XAC'"))[0].n,1);
  assert.equal((await sql("select count(*)::int n from art003.assets"))[0].n,2);
  console.log('Cancellation capability, claim exclusion, count integrity, stale retry and collector requeue passed');
  console.log('Overhead write, reset scope, replay, aggregation, request pagination and fulfilment checks passed');
} finally {
  await db.close();
}
