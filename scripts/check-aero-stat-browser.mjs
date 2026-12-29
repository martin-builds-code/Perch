// Run after the live-enabled local build. Every remote response is synthetic.
import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import { readFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { extname, resolve } from 'node:path';
import { derivePin, signSession } from '../server/auth.ts';
import { ISOLATED_STAGE3_PROJECT } from '../server/previewIdentity.ts';
import aircraft from '../api/aircraft.ts';
import publisher from '../api/artwork-publish.ts';
import session from '../api/session.ts';
import stats from '../api/stats.ts';

const { chromium } = await import(process.env.PERCH_PLAYWRIGHT_MODULE ?? 'playwright-core');
const { default: EmbeddedPostgres } = await import(process.env.AERO_TEST_POSTGRES_MODULE ?? 'embedded-postgres');
const directory = await mkdtemp(resolve(process.env.AERO_TEST_WORKSPACE ?? '..', 'stats-browser-'));
const pg = new EmbeddedPostgres({ databaseDir: directory, port: 55443, password: 'synthetic-local',
  persistent: false, onLog: () => {}, onError: console.error, autoRehydrateSymlinks: true });
await pg.initialise();
await pg.start();
const db = pg.getPgClient();
await db.connect();

const pin = String(randomInt(10000000, 99999999));
const location = '10000000-0000-4000-8000-000000000001';
const reader = 'a'.repeat(64), writer = 'b'.repeat(64);
for (const k of Object.keys(process.env)) if (/^(AERO_|VITE_AERO_|VERCEL)/.test(k)) delete process.env[k];
Object.assign(process.env, {
  VERCEL:'1', VERCEL_ENV:'production', VERCEL_GIT_COMMIT_REF:'main',
  VERCEL_PROJECT_ID:ISOLATED_STAGE3_PROJECT,
  AERO_SESSION_SECRET:'s'.repeat(64), AERO_PIN_PEPPER:'p'.repeat(64), AERO_PIN_VERIFIER:derivePin(pin,'p'.repeat(64)),
  AERO_LIVE_ENABLED:'true', AERO_PRODUCTION_LIVE_ENABLED:'true',
  AERO_ART003_PRODUCTION_ENABLED:'true', AERO_ART003_PRODUCTION_PUBLISHING_ENABLED:'true',
  AERO_ART003_URL:'https://jjtkwqscfukioutgnxgc.supabase.co', AERO_ART003_KEY:'sb_publishable_fixture',
  AERO_OBSERVATION_LATITUDE:'60', AERO_OBSERVATION_LONGITUDE:'25',
  AERO_R05_COORDINATOR_URL:'https://jjtkwqscfukioutgnxgc.supabase.co', AERO_R05_COORDINATOR_API_KEY:'fixture',
  AERO_STATS_LOCATION:location, AERO_STATS_READ_KEY:reader, AERO_STATS_WRITE_KEY:writer,
  AERO_STATS_DEDUP_KEY:'d'.repeat(64), AERO_STATS_ENABLED:'true', AERO_STATS_COLLECT:'false',
});
await db.query('create role anon; create role authenticated');
await db.query(await readFile('server/statistics/001_statistics.sql','utf8'));
await db.query(`insert into aero_stats.locations(id,reader,writer,collecting,horizontal_record,started_at,last_snapshot)
  values ($1,sha256(convert_to($2,'UTF8')),sha256(convert_to($3,'UTF8')),true,true,now()-interval '29 days',now())`,
  [location,reader,writer]);
await db.query(`with generated as (
  select date_trunc('day',now() at time zone 'Europe/London')::date-i as day, i,
    case when i%8=2 then 0 else 15+(i*17)%62 end as n from generate_series(0,29) i where i not in (4,11,12,22)
), hourly as (
  insert into aero_stats.hours
  select $1,(day::timestamp + make_interval(hours=>8+i%11)) at time zone 'Europe/London',
    repeat('1',60)::bit(60),n,8300-i*100,9000-i*180 from generated where i>0
)
insert into aero_stats.dimensions
select $1,day,dimension,label,portion from generated cross join lateral (
  values ('type','B789',n/2),('type','A21N',n-n/2),
         ('operator','Fixture Airways',n/2),('operator','Unknown',n-n/2),
         ('manufacturer','Boeing',n/2),('manufacturer','Airbus',n-n/2),
         ('artwork','Branded match',n/3),('artwork','Type-correct neutral',n/4),
         ('artwork','Generic fallback',n/5),('artwork','Missing / error', n-n/3-n/4-n/5)
) v(dimension,label,portion) where i>0 and portion>0`,[location]);
await db.query(`insert into aero_stats.horizontal_records values($1,date_trunc('hour',now()-interval '2 days'),1.48)`,[location]);
let reads = 0, writes = 0, pendingWrite, provider = 0, hexdb = 0, failReads = false;
const fetchLocal = globalThis.fetch;
const realTime = Date.now;
let offset = 0;
Date.now = () => realTime() + offset;
globalThis.fetch = async (input, init) => {
  const url = new URL(input);
  if (url.hostname === '127.0.0.1') return fetchLocal(input,init);
  if (url.hostname === 'opendata.adsb.fi') {
    provider++;
    return Response.json({ msg:'No error', now:Date.now(), ac:[
      {hex:'abc123',flight:'KLM123',r:'TEST-ONE',t:'B789',desc:'BOEING 787-9',lat:60.01,lon:25,seen_pos:1,alt_baro:6400,alt_geom:6480},
      {hex:'abc124',flight:'BAW123',r:'TEST-TWO',t:'A21N',desc:'AIRBUS A321neo',lat:60.03,lon:25,seen_pos:1,alt_baro:8600},
    ] });
  }
  if (url.pathname.endsWith('/aero_stats_read')) {
    reads++;
    if (failReads) return new Response(null,{status:503});
    const a = JSON.parse(init.body);
    const result = await db.query('select public.aero_stats_read($1,$2,$3) as value',[a.p_location,a.p_capability,a.p_days]);
    return Response.json(result.rows[0].value);
  }
  if (url.pathname.endsWith('/aero_stats_ingest')) {
    writes++;
    const a = JSON.parse(init.body);
    assert.ok(a.p_batch.every(row=>row.km===null));
    assert.doesNotMatch(JSON.stringify(a.p_batch),/TEST-ONE|KLM123|abc123|latitude/);
    pendingWrite = db.query('select public.aero_stats_ingest($1,$2,$3,$4) as value',
      [a.p_location,a.p_capability,a.p_snapshot,JSON.stringify(a.p_batch)]);
    return Response.json((await pendingWrite).rows[0].value);
  }
  if (url.hostname.includes('hexdb')) hexdb++;
  throw Error('Unexpected outbound request');
};

const types = { '.js':'text/javascript', '.css':'text/css', '.html':'text/html', '.webp':'image/webp',
  '.png':'image/png', '.woff':'font/woff', '.woff2':'font/woff2' };
const routes = { '/api/session':session, '/api/aircraft':aircraft, '/api/stats':stats, '/api/artwork-publish':publisher };
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  if (routes[path]) return routes[path](req,res);
  const file = resolve('dist', ['/', '/stats', '/dashboard'].includes(path) ? 'index.html' : '.'+path);
  if (!file.startsWith(resolve('dist')+'/')) { res.writeHead(404).end(); return; }
  try {
    const bytes = await readFile(file);
    res.writeHead(200,{'Content-Type':types[extname(file)] ?? 'application/octet-stream'}).end(bytes);
  }
  catch { res.writeHead(404).end(); }
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const base = 'http://127.0.0.1:'+server.address().port;
const browser = await chromium.launch({ executablePath:process.env.CHROMIUM ?? '/usr/bin/chromium', args:['--no-sandbox'] });
const output = process.env.AERO_TEST_SCREENSHOTS ?? 'docs/aero-stat/screenshots';
await mkdir(output,{recursive:true});
async function textShown(page, text) { await page.getByText(text,{exact:false}).first().waitFor(); }
try {
  assert.equal((await fetchLocal(base+'/api/stats')).status,401);
  assert.equal((await fetchLocal(base+'/api/stats',{headers:{Authorization:'Bearer publisher-fixture'}})).status,401);
  assert.equal((await fetchLocal(base+'/api/artwork-publish')).status,401);
  const sessionHeaders = { Cookie:'__Host-aero='+signSession() };
  assert.equal((await fetchLocal(base+'/api/stats?location=other',{headers:sessionHeaders})).status,400);
  assert.equal((await fetchLocal(base+'/api/stats',{headers:{Cookie:'__Host-aero='+signSession(undefined,Date.now()-91*86400000)}})).status,401);
  const load = () => fetchLocal(base+'/api/aircraft',{headers:sessionHeaders});
  assert.equal((await load()).status,200);
  assert.deepEqual([provider,writes],[1,0]);
  process.env.AERO_STATS_COLLECT='true';
  offset = 15000;
  // The stats DB compares against its own clock. Advance the service gate only,
  // then pin the synthetic provider timestamp to the actual local clock.
  const original = globalThis.fetch;
  globalThis.fetch = (input,init) => {
    if (new URL(input).hostname !== 'opendata.adsb.fi') return original(input,init);
    return original(input,init).then(async response => {
      const body = await response.json();
      return Response.json({...body,now:realTime()});
    });
  };
  const responses = await Promise.all(Array.from({length:5},load));
  assert.ok(responses.every(r=>r.status===200));
  await pendingWrite;
  assert.deepEqual([provider,writes,hexdb],[2,1,0]);
  // Keep the original service clock monotonic for the remainder of the checks.
  process.env.AERO_STATS_COLLECT='false';
  const totalResponse = await fetchLocal(base+'/api/stats',{headers:sessionHeaders});
  const expectedTotal = (await totalResponse.json()).total.toLocaleString('en-GB');
  const cases = [];
  for (const [width,height,touch] of [[1024,768,false],[1024,624,true],[390,844,true]]) {
    const context = await browser.newContext({viewport:{width,height},hasTouch:touch,reducedMotion:'reduce'});
    await context.addInitScript(() => localStorage.setItem('aero.quiet',JSON.stringify({enabled:false,start:'00:00',end:'06:00'})));
    const page = await context.newPage();
    if (width===1024) await page.clock.install();
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    let browserAircraft = 0;
    page.on('request',req=>{if(req.url().endsWith('/api/aircraft')) browserAircraft++;});
    const startProvider = provider;
    if (!touch) {
      await page.goto(base+'/dashboard');
      await textShown(page,'Enter your PIN');
    }
    let startReads = reads;
    await page.goto(base+'/stats');
    await textShown(page,'Enter your PIN');
    if (!touch) {
      await page.locator('#pin').fill(String(Number(pin)-1));
      await page.getByRole('button',{name:'Open display'}).click();
      await textShown(page,'Incorrect PIN');
    }
    await page.locator('#pin').fill(pin);
    await page.getByRole('button',{name:'Open display'}).click();
    await page.getByRole('heading',{name:'Daily encounters'}).waitFor();
    assert.equal(await page.locator('.statistics-totals dd').last().innerText(),expectedTotal);
    assert.ok(await page.getByText('No samples',{exact:true}).count());
    assert.equal(await page.locator('.statistics-page').evaluate(el=>el.scrollWidth>el.clientWidth),false);
    if (width===1024) await page.screenshot({path:output+'/stats-'+height+'.png'});
    await page.getByLabel('History').selectOption('7');
    await page.waitForFunction(()=>document.querySelector('.statistics-grid:last-of-type tbody')?.children.length===7);
    assert.ok(reads>=startReads+2);
    await page.goto(base+'/dashboard');
    await page.getByRole('heading',{name:'Daily trend'}).waitFor();
    assert.equal(await page.locator('.statistics-totals dd').last().innerText(),expectedTotal);
    assert.equal(await page.locator('.statistics-page').evaluate(el=>el.scrollWidth>el.clientWidth),false);
    assert.equal(browserAircraft,0);
    if (width===1024) {
      await page.screenshot({path:output+'/dashboard-'+height+'.png'});
      startReads=reads;
      await page.clock.fastForward(121000);
      await page.waitForFunction(()=>document.querySelector('.statistics-totals')!==null);
      for (let i=0;i<30 && reads===startReads;i++) await new Promise(r=>setTimeout(r,25));
      assert.equal(reads,startReads+1);
      await page.evaluate(()=> {
        Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
        document.dispatchEvent(new Event('visibilitychange'));
      });
      startReads=reads;
      await page.clock.fastForward(121000);
      assert.equal(reads,startReads);
      await page.evaluate(()=> {
        delete document.visibilityState;
        document.dispatchEvent(new Event('visibilitychange'));
      });
      assert.equal(browserAircraft,0);
      assert.equal(provider,startProvider);
      const nav = page.getByRole('button',{name:'Aero Pane navigation'});
      if (touch) await nav.tap();
      else { await nav.focus(); await page.keyboard.press('Enter'); }
      const menu = page.getByRole('navigation',{name:'Aero Pane views'});
      await page.clock.setSystemTime(Date.now());
      await menu.getByRole('link',{name:'Aircraft display'}).click();
      await page.getByRole('region',{name:'Other nearby aircraft'}).waitFor();
      assert.equal(browserAircraft,1);
      const logo = page.getByRole('button',{name:'Aero Pane navigation'});
      assert.ok(await logo.evaluate(el => document.elementFromPoint(
        el.getBoundingClientRect().left+20,el.getBoundingClientRect().top+10)?.closest('button')===el));
      const layout = () => page.locator('.aircraft-header, .primary, .nearby').evaluateAll(els=>els.map(e=>e.getBoundingClientRect().toJSON()));
      const before = await layout();
      if (height===768) await page.screenshot({path:output+'/display-menu-closed.png'});
      if (touch) await logo.tap();
      else { await logo.focus(); await page.keyboard.press('Space'); }
      await menu.waitFor();
      const box = await menu.boundingBox();
      assert.ok(box.x>=0 && box.x+box.width<=width && box.y+box.height<=height);
      assert.deepEqual(await layout(),before);
      if (height===768) await page.screenshot({path:output+'/display-menu-open.png'});
      if (touch) {
        await page.touchscreen.tap(350,100);
      } else {
        await page.keyboard.press('Escape');
        assert.equal(await logo.evaluate(el=>document.activeElement===el),true);
      }
      assert.equal(await logo.getAttribute('aria-expanded'),'false');
      if (touch) {
        await logo.tap();
        await page.clock.fastForward(8100);
        assert.equal(await logo.getAttribute('aria-expanded'),'false');
      }
    }
    assert.deepEqual(errors,[]);
    cases.push({width,height,touch,aircraftRequests:browserAircraft});
    await context.close();
  }
  const errorPage = await browser.newPage();
  failReads=true;
  await errorPage.goto(base+'/stats');
  await errorPage.locator('#pin').fill(pin);
  await errorPage.getByRole('button',{name:'Open display'}).click();
  await textShown(errorPage,'Statistics are unavailable');
  failReads=false;
  process.env.AERO_STATS_ENABLED='false';
  await errorPage.reload();
  await textShown(errorPage,'Statistics collection is disabled');
  process.env.AERO_STATS_ENABLED='true';
  await db.query('update aero_stats.locations set started_at=null where id=$1',[location]);
  await errorPage.reload();
  await textShown(errorPage,'Waiting for the first aircraft display sample');
  console.log(JSON.stringify({cases, matchingAllTime:expectedTotal, statsReads:reads, collectorWrites:writes,
    providerRequests:provider, extraHexDB:hexdb, states:['disabled','empty','error','PIN','expired session']},null,2));
} finally {
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
  await db.end();
  await pg.stop();
  await rm(directory,{recursive:true,force:true});
}
