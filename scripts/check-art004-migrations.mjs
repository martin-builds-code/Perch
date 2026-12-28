const { PGlite } = await import(process.env.ART004_PGLITE ?? '@electric-sql/pglite');
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
const db=new PGlite();
await db.exec(`create role anon; create role authenticated; create schema storage; create schema auth;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit integer,allowed_mime_types text[]);
create table storage.objects(bucket_id text,name text,primary key(bucket_id,name));
create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql as 'select null::uuid';`);
const files=(await fs.readdir('server/art003')).filter(n=>n.endsWith('.sql')).sort();
for(const filename of files){
  if(filename.startsWith('011'))await db.exec(`insert into art003.groups(visual_type,brand,encounters,first_seen,last_seen) values
      ('A320','RYR',8,now(),now()),('B788','TOM',12,now(),now()),('B789','TOM',9,now(),now()),('B78X','EZY',4,now(),now());
    insert into art003.assets values ('fixture-b789',1,'B789','NEUTRAL','Boeing','787-9',true,'Synthetic','{}');`);
  if(filename.startsWith('012'))await db.exec(`insert into art003.assets values
    ('fixture-approved',1,'A320','NEUTRAL','Airbus','A320',true,'ART-001 v1.2 approved / v1.3 placement','{"src":"/aircraft/fixture.png"}');`);
  try{await db.exec(await fs.readFile('server/art003/'+filename,'utf8'));}catch(error){console.error(filename,error.message,error.position,error.internalQuery,error.where);process.exit(1);}
}
const query=async (sql,args)=>(await db.query(sql,args)).rows;
assert.deepEqual((await query(`select public.art003_missing('B789','TOM') as missing`))[0].missing,['TOM']);
assert.deepEqual((await query(`select public.art003_missing('A320','RYR') as missing`))[0].missing,[]);
assert.equal((await query(`select encounters from art003.groups where visual_type='A320' and brand='LDA'`))[0].encounters,8);
assert.equal((await query(`select encounters from art003.groups where visual_type='B789' and brand='TOM'`))[0].encounters,12);
assert.equal((await query(`select count(*)::int as n from art003.demand_redirects`))[0].n,3);
const cap='a'.repeat(64);
await query(`insert into art003.control(digest) values (sha256(convert_to($1,'UTF8')))`,[cap]);
await query(`insert into art003.gateway(digest) values (sha256(convert_to($1,'UTF8')))`,[cap]);
const record=async (...rows)=>query(`select public.art003_record($1,$2::jsonb)`,[cap,JSON.stringify(rows)]);
const input={t:'A319',b:'SHT',h:'010101'};
await record(input,input,{...input,b:'NEUTRAL'});await record(input);
assert.equal((await query(`select encounters from art003.groups where visual_type='A319' and brand='SHT'`))[0].encounters,1);
assert.equal((await query(`select art003.queue_missing('A319','NEUTRAL') as missing`))[0].missing.length,0);
await db.exec(`update art003.encounters set counted_at=clock_timestamp()-interval '60 minutes'`);
await record(input);
assert.equal((await query(`select encounters from art003.groups where visual_type='A319' and brand='SHT'`))[0].encounters,2);
const manage=async(operation,data)=>(await query(`select public.art003_manage($1,$2,$3::jsonb) as result`,[cap,operation,JSON.stringify(data)]))[0].result;
await record({...input,b:'EZY',h:'020202'});
const claim=(brand,n)=>manage('claim',{type:'A319',brand,run:'10000000-0000-0000-0000-000000000000',claim:`20000000-0000-0000-0000-00000000000${n}`});
assert.deepEqual((await claim('SHT',1)).requested,['NEUTRAL','SHT']);
assert.equal((await claim('EZY',2)).error,'group-unavailable');
console.log('Package 1 migrations, family consolidation, demand deduplication, shared neutral claim and rolling encounter tests passed');

const sighting={at:new Date().toISOString(),callsign:'ZZZ421',type:'A319',model:'Airbus A319',
  identifier:'TEST-AA',operator:'Fixture operator',basis:'callsign'};
await record({...input,evidence:sighting});
const owner=await manage('dashboard',{});
assert.equal((await query(`select status from art003.reviews where id='fixture-approved'`))[0].status,'accepted');
assert.equal(owner.sightings['A319/SHT'].callsign,'ZZZ421');
assert.ok(!JSON.stringify(await manage('queue',{})).includes('ZZZ421'));
const claimId='20000000-0000-0000-0000-000000000001';
const publish=async (claim,brand,revision,byte)=>{
  const digest=byte.repeat(64);
  const prefix=`r${revision}/A319/${brand}/${digest.slice(0,48)}`;
  const data={claim,type:'A319',brand,revision,digest,manufacturer:'Airbus',model:'A319',provenance:'Synthetic artwork',
    asset:{src:prefix+'.png',webp:prefix+'.webp',pngSha256:'1'.repeat(64),webpSha256:'2'.repeat(64)}};
  assert.ok((await manage('stage',data)).ok);
  assert.equal((await manage('activate',data)).error,'storage-incomplete');
  await query(`insert into storage.objects values ('aero-art003-delivery',$1),('aero-art003-delivery',$2)`,[data.asset.src,data.asset.webp]);
  assert.ok((await manage('activate',data)).ok);
  assert.ok((await manage('activate',data)).duplicate);
};
await manage('start',{claim:claimId});
await publish(claimId,'NEUTRAL',1,'1');
await publish(claimId,'SHT',1,'2');
assert.equal((await manage('dashboard',{})).reviews.find(a=>a.brand==='SHT').sighting.callsign,'ZZZ421');
assert.ok((await manage('approve',{id:'a319-sht',revision:1})).ok);
assert.ok((await manage('replace',{id:'a319-sht',revision:1,reason:'Synthetic replacement'})).ok);
const second=await claim('SHT',3);
await manage('start',{claim:second.id});
await publish(second.id,'SHT',2,'3');
assert.ok((await manage('review-reject',{id:'a319-sht',revision:2,category:'spelling',reason:'Check the tail text'})).ok);
assert.equal((await query(`select revision from art003.assets where id='a319-sht' and active`))[0].revision,1);
assert.equal((await manage('approve',{id:'a319-sht',revision:2})).error,'revision-conflict');
const replacement=await claim('SHT',4);
const inspect=await manage('inspect',{claim:replacement.id});
assert.equal(inspect.feedback.SHT.category,'spelling');
assert.ok(!JSON.stringify(inspect).includes('ZZZ421'));
await manage('start',{claim:replacement.id});
await publish(replacement.id,'SHT',3,'4');
assert.equal((await manage('dashboard',{})).reviews.find(a=>a.brand==='SHT').revision,3);
assert.ok((await manage('correct-identity',{id:'a319-sht',revision:3,nextType:'B788',nextBrand:'TOM',category:'wrong-aircraft'})).ok);
assert.equal((await query(`select revision from art003.assets where active and id='a319-sht'`))[0].revision,1);
assert.equal((await query(`select encounters from art003.groups where visual_type='B789' and brand='TOM'`))[0].encounters,12);
assert.deepEqual((await query(`select art003.pending('A319','SHT') as slots`))[0].slots,[]);
await record({...input,evidence:{...sighting,at:new Date().toISOString()}});
assert.equal((await query(`select reopened from art003.request_corrections where visual_type='A319' and brand='SHT'`))[0].reopened,false);
await db.exec(`update art003.reviews set observed_at=now()-interval '31 days' where evidence is not null;
  update art003.sightings set observed_at=now()-interval '31 days';`);
assert.equal(Object.keys((await manage('dashboard',{})).sightings).length,0);
await record(input);
assert.equal((await query(`select count(*)::int as n from art003.reviews where evidence is not null`))[0].n,0);
const publisher='b'.repeat(64);
await query(`insert into art003.storage_gateway values (sha256(convert_to($1,'UTF8')))`,[cap]);
await query(`insert into art003.production_publisher_access(digest,expires_at) values(decode($1,'hex'),now()+interval '1 hour')`,[publisher]);
assert.equal((await query(`select public.art003_publish_control($1,$2,'approve','{}') as result`,[cap,publisher]))[0].result.error,'unsupported-operation');
console.log('Package 2 activation, immutable replay, review approval, fallback and replacement, identity correction, evidence expiry and publisher scope passed');
// ART-005 introduces arbitrary assigned codes through the existing worker contract.
const publisherRequest=async(operation,data={})=>(await query(
  `select public.art003_publish_control($1,$2,$3,$4::jsonb) as result`,
  [cap,publisher,operation,JSON.stringify(data)],
))[0].result;
await record({t:'B789',b:'KLM',h:'010005'});
const klm=(await publisherRequest('queue')).find(g=>g.visual_type==='B789' && g.brand==='KLM');
assert.deepEqual(klm.missing,['KLM']);
assert.equal(JSON.parse(await fs.readFile('server/data/airline-designators.json','utf8'))[klm.brand],'Klm Royal Dutch Airlines');
const newClaim='20000000-0000-4000-8000-000000000019';
assert.deepEqual((await publisherRequest('claim',{claim:newClaim,run:'10000000-0000-4000-8000-000000000019',
  type:'B789',brand:klm.brand})).requested,['KLM']);
const current=await publisherRequest('inspect',{claim:newClaim});
assert.deepEqual(current.remaining,['KLM']);
assert.equal(current.next_revisions.KLM,1);
assert.ok((await publisherRequest('start',{claim:newClaim})).started_at);
const klmDigest='9'.repeat(64);
const pair='r1/B789/KLM/'+klmDigest.slice(0,48);
const delivery={claim:newClaim,type:'B789',brand:'KLM',revision:1,digest:klmDigest,
  manufacturer:'Boeing',model:'787-9',provenance:'Synthetic KLM Royal Dutch Airlines fixture',
  asset:{src:pair+'.png',webp:pair+'.webp',pngSha256:'1'.repeat(64),webpSha256:'2'.repeat(64)}};
assert.ok((await publisherRequest('stage',delivery)).staged);
await query("insert into storage.objects values ('aero-art003-delivery',$1),('aero-art003-delivery',$2)",
  [delivery.asset.src,delivery.asset.webp]);
const active=await publisherRequest('activate',delivery);
assert.equal(active.id,'b789-klm');
assert.ok((await publisherRequest('activate',delivery)).duplicate);
assert.equal((await publisherRequest('inspect',{claim:newClaim})).published[0].brand,'KLM');
console.log('ART-005 new brand passes local demand, publisher naming, claim, inspect, staging, activation and replay');
await db.close();
