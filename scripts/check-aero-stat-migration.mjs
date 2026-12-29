import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';

const { default: EmbeddedPostgres } = await import(process.env.AERO_TEST_POSTGRES_MODULE ?? 'embedded-postgres');
const directory = await mkdtemp(resolve(process.env.AERO_TEST_WORKSPACE ?? '..', 'stats-pg-'));
const pg = new EmbeddedPostgres({
  databaseDir: directory, port: 55442, password: 'synthetic-local', persistent: true,
  onLog: () => {}, onError: console.error, autoRehydrateSymlinks: true,
});
const primary = '10000000-0000-4000-8000-000000000001';
const other = '10000000-0000-4000-8000-000000000002';
const reader = 'a'.repeat(64), writer = 'b'.repeat(64);
const migration = await readFile('server/statistics/001_statistics.sql', 'utf8');

await pg.initialise();
await pg.start();
try {
  const db = pg.getPgClient(), concurrent = pg.getPgClient(), scoped = pg.getPgClient();
  await Promise.all([db.connect(), concurrent.connect(), scoped.connect()]);
  const sql = (s, args) => db.query(s,args);
  await sql('create role anon; create role authenticated; create table existing (v int); insert into existing values (42)');
  await sql(migration);
  await sql(`insert into aero_stats.locations(id,reader,writer,collecting,horizontal_record)
    select unnest($1::uuid[]),sha256(convert_to($2,'UTF8')),sha256(convert_to($3,'UTF8')),true,true`, [[primary, other], reader, writer]);
  await sql(`update aero_stats.locations set reader=sha256(convert_to($2,'UTF8')),
    writer=sha256(convert_to($3,'UTF8')) where id=$1`,[other,'1'.repeat(64),'2'.repeat(64)]);
  await scoped.query('set role anon');
  await assert.rejects(scoped.query('select * from aero_stats.encounter_keys'), {code:'42501'});
  const latest = Date.now() - 250;
  const row = { token: 'c'.repeat(64), observed: new Date(latest - 100).toISOString(),
    aircraft_type: 'B789', operator: 'Fixture Operator', manufacturer: 'Boeing', artwork: 'Type-correct neutral',
    barometric: 5000, geometric: 5100, km: 7 };
  const ingest = async (location, at, batch, key = writer, client = db) => (await client.query(
    'select public.aero_stats_ingest($1,$2,$3,$4) as count', [location,key,new Date(at),JSON.stringify(batch)],
  )).rows[0].count;
  const read = async (location = primary, key = reader) => (await scoped.query(
    'select public.aero_stats_read($1,$2,90) as data',[location,key],
  )).rows[0].data;
  await assert.rejects(read(primary, writer), {code:'42501'});
  await assert.rejects(ingest(primary,latest,[row],reader,scoped), {code:'42501'});
  assert.equal((await read()).startedAt,null);
  assert.equal(await ingest(primary,latest-125000,[row]),0);
  assert.deepEqual((await Promise.all([
    ingest(primary,latest,[row,row]), ingest(primary,latest,[row],writer,concurrent),
  ])).sort(),[0,1]);
  assert.equal(await ingest(primary,latest-1,[{...row,token:'e'.repeat(64),km:0}]),0);
  await assert.rejects(read(other),{code:'42501'});
  await assert.rejects(ingest(other,latest,[row]),{code:'42501'});
  assert.equal(await ingest(other,latest,[row],'2'.repeat(64)),1);
  assert.equal(await ingest(primary,latest+1,[{...row,barometric:3000,geometric:90000,km:4}]),0);
  await sql(`update aero_stats.horizontal_records set observed_hour=date_trunc('hour',now())-interval '1 hour' where location=$1`,[primary]);
  assert.equal(await ingest(primary,latest+2,[{...row,barometric:-9999,km:4}]),0);
  let result = await read();
  assert.equal(result.total,1);
  assert.equal(result.closest.km,4);
  const preservedHour = (await sql(`select date_trunc('hour',now())-interval '1 hour' as hour`)).rows[0].hour;
  assert.equal(new Date(result.closest.hour).getTime(),preservedHour.getTime());
  assert.equal(result.barometric,3000);
  assert.equal(result.geometric,5100);
  assert.equal(result.rankings.artwork[0].count,1);
  assert.equal((await read(other,'1'.repeat(64))).closest.km,7);

  // Roll the existing transient entry back to the exact event-time boundary.
  await sql(`update aero_stats.encounter_keys set expires_at=$2 where location=$1`,[primary,row.observed]);
  assert.equal(await ingest(primary,latest+3,[{...row,observed:new Date(latest-101).toISOString()}]),0);
  assert.equal(await ingest(primary,latest+4,[row]),1);
  await sql(`insert into aero_stats.encounter_keys values($1,$2,now()-interval '5 minutes')`,[primary,'e'.repeat(64)]);
  const stale = {...row,token:'f'.repeat(64),observed:new Date(latest-121000).toISOString()};
  assert.equal(await ingest(primary,latest+5,[stale]),0);
  assert.equal((await sql(`select count(*)::int as n from aero_stats.encounter_keys where location=$1`,[primary])).rows[0].n,1);

  const boundary = await sql(`with dates(day) as (values(date '2026-03-29'),(date '2026-10-25'))
    select extract(epoch from ((day+1)::timestamp at time zone 'Europe/London')-
    (day::timestamp at time zone 'Europe/London'))/3600 as hours from dates`);
  assert.deepEqual(boundary.rows.map(r=>Number(r.hours)),[23,25]);
  await sql(`insert into aero_stats.hours values
    ($1,date_trunc('month',now() at time zone 'Europe/London') at time zone 'Europe/London'-interval '1 hour',1::bit(60),2,2000,null)`,
    [primary]);
  await sql(`insert into aero_stats.dimensions values
    ($1,date_trunc('month',now() at time zone 'Europe/London')::date-1,'type','B789',2),
    ($1,date_trunc('month',now() at time zone 'Europe/London')::date-1,'operator','Unknown',2)`,[primary]);
  result = await read();
  assert.equal(result.total,4);
  assert.equal(result.month,2);
  assert.equal(result.barometric,2000);
  assert.equal(result.diversity.type,1);
  assert.equal(result.rankings.type[0].count,4);
  assert.equal(result.diversity.operator,1);
  assert.ok(result.daily.some(d=>d.count===null));
  assert.ok(result.daily.some(d=>d.count===2 && d.sampledMinutes===1));
  assert.doesNotMatch(JSON.stringify(result), /"token"|"latitude"|"location"|"callsign"|"registration"/);

  await Promise.all([db.end(), concurrent.end(), scoped.end()]);
  await pg.stop();
  await pg.start();
  const restarted = pg.getPgClient();
  await restarted.connect();
  assert.equal((await restarted.query('select km from aero_stats.horizontal_records where location=$1',[primary])).rows[0].km,4);
  await restarted.query('update aero_stats.locations set collecting=false,horizontal_record=false where id=$1',[primary]);
  assert.equal(await ingest(primary,latest+6,[{...row,token:'f'.repeat(64),km:1}],writer,restarted),0);
  assert.equal((await restarted.query('select public.aero_stats_read($1,$2,7) as r',[primary,reader])).rows[0].r.closest,null);
  await restarted.query(`begin; drop function public.aero_stats_ingest(uuid,text,timestamptz,jsonb);
    drop function public.aero_stats_read(uuid,text,integer); drop schema aero_stats cascade; commit`);
  assert.equal((await restarted.query('select v from existing')).rows[0].v,42);
  await restarted.end();
  console.log('PostgreSQL isolation, two-connection admission/retry, stale and boundary cases, rankings, coverage, minima, record persistence and rollback passed');
} finally {
  await pg.stop();
  await rm(directory,{recursive:true,force:true});
}
