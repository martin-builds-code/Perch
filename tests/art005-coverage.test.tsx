import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { normalise, publicAircraft } from '../server/aircraft';
import { fetchAircraft } from '../server/provider';
import { missingArtwork } from '../server/art003/demand';
import { brandCode } from '../server/art003/request';
import { Display } from '../src/App';
import { aircraftAirline, resolveCatalogueArtwork } from '../src/artwork';
import { catalogueManifest } from '../src/catalogueManifest';
import { supplementAircraft } from '../src/enrichment';
import { liveScene } from '../src/live';
import type { LiveAircraft, Snapshot } from '../src/liveTypes';

const now=1_800_000_000_000;
const point={latitude:50,longitude:1,elevationM:31};
const target={...catalogueManifest,dynamic:true,aliases:{B788:'B789',B78X:'B789',H135:'EC35'},operatorAliases:[
  {type_code:'EC35',kind:'exact' as const,identifier:'HLE75',brand:'NWAA',reason:'Approved exact identifier'},
  {type_code:'EC35',kind:'prefix' as const,identifier:'UKP',brand:'UKP',reason:'Approved model'},
  {type_code:'AT76',kind:'prefix' as const,identifier:'EAG',brand:'EAI',reason:'Approved ATR'},
]};
const noArtwork={...target,aircraft:[]};
const raw=(flight: string | null,t: string,r: string | null=null)=>({
  hex:'abc123',flight,t,r,lat:50.03,lon:1,alt_baro:6500,gs:230,track:180,seen_pos:0,desc:'AIRBUS A320',
});
const aircraft=(flight: string | null,t: string,r: string | null=null,currentOperatorCode?: string, incompatibleLivery?: boolean)=>{
  const value=normalise(raw(flight,t,r),now,now,point)!;
  return publicAircraft({...value,artworkIdentity:currentOperatorCode===undefined&&!incompatibleLivery
    ? undefined : {currentOperatorCode,incompatibleLivery}});
};
const snapshot=(...aircraft: LiveAircraft[]): Snapshot=>({
  aircraft,fetchedAtMs:now,providerTimeMs:now,pollIntervalMs:15000,rejectedRecords:0,anomalies:[],
});
const resolved=(a: LiveAircraft)=>liveScene(snapshot(a),now,false).primary!;

test('international commercial, cargo, regional and charter fixtures use one display and demand identity',()=>{
  const fixtures=[
    // European network, leisure and regional
    ['KLM','B789','KLM','KLM Royal Dutch Airlines'],['DLH','A320','DLH','Lufthansa'],
    ['AFR','A320','AFR','Air France'],['THY','B738','THY','Turkish Airlines'],
    ['WZZ','A321','WZZ','Wizz Air Hungary Ltd'],['WMT','A321','WMT','Wizz Air Malta Limited'],
    ['CFG','B753','CFG','Condor Flugdienst GmbH, Frankfurt (Main)'],['AEA','B738','AEA','Air Europa'],
    ['EAG','AT76','EAI','Aer Lingus Regional'],['LOG','E145','LOG','Loganair'],
    // Americas and Caribbean connections
    ['UAL','B789','UAL','United Airlines'],['AAL','B738','AAL','American Airlines'],
    ['DAL','A333','DAL','Delta Air Lines'],['ACA','B789','ACA','Air Canada'],
    ['AMX','B738','AMX','Aerovias De Mexico, S.A. De C.V.'],['AZU','E195','AZU','Azul Linhas Aereas Brasileiras S/A'],
    // Asia-Pacific, Gulf and Africa
    ['CPA','A359','CPA','Cathay Pacific Airways Ltd.'],['ANA','B789','ANA','All Nippon Airways Co., Ltd.'],
    ['JAL','B789','JAL','Japan Airlines Co., Ltd'],['SIA','A359','SIA','Singapore Airlines Limited'],
    ['QFA','B789','QFA','Qantas Airways Limited'],['ANZ','B789','ANZ','Air New Zealand Ltd'],
    ['UAE','A388','UAE','Emirates'],['QTR','B77W','QTR','Qatar Airways'],
    ['ETD','B789','ETD','Etihad Airways'],['ETH','B789','ETH','Ethiopian Airlines Corporation'],
    ['KQA','B788','KQA','Kenya Airways Ltd.'],
    // Cargo and charter
    ['BOX','B77L','BOX','AeroLogic'],['GTI','B744','GTI','Atlas Air, Inc. (Jamaica, Ny)'],
    ['FDX','B77L','FDX','FedEx Express'],['UPS','B763','UPS','UPS Airlines'],
    ['CLX','B748','CLX','Cargolux Airlines International S.A.'],
    ['ABR','B738','ABR','Asl Airlines (Ireland) Limited'],['TAY','B734','TAY','Asl Airlines Belgium'],
    ['TFL','B789','TFL','Tui Airlines Nederland'],['TOM','B789','TOM','TUI'],
    // Existing brand and representative-art exceptions
    ['BAW','A319','SHT','British Airways'],['SHT','A319','SHT','British Airways'],
    ['EZY','A320','EZY','easyJet'],['EJU','A320','EZY','easyJet'],['EZS','A320','EZY','easyJet'],
    ['RYR','B738','RYR','Ryanair'],['RUK','B38M','RYR','Ryanair'],['RYR','A320','LDA','Lauda Europe'],
    ['UKP','H135','UKP','NPAS'],
  ];
  let before=0;
  for (const [prefix,type,brand,label] of fixtures) {
    const a=aircraft(prefix+'507X',type);
    const scene=liveScene(snapshot(a),now,false);
    const identity=aircraftAirline(scene.primary!,noArtwork);
    const demand=missingArtwork(snapshot(a),noArtwork,now);
    if (aircraftAirline(resolved({...a,airlineEvidence:undefined}),noArtwork).label) before++;
    assert.equal(identity.label,label,prefix);
    assert.equal(identity.livery,brand,prefix);
    assert.equal(identity.actualOperator,null,prefix);
    assert.equal(demand[0]?.b,brand,prefix);
    assert.equal(demand[0]?.evidence.operator,label,prefix);
    assert.ok(brandCode.test(brand));
    const view=renderToStaticMarkup(<Display scene={scene} live catalogue manifest={noArtwork}/>);
    assert.ok(view.includes('>'+label+'</dd>'),prefix);
  }
  assert.equal(before,13);
  assert.equal(fixtures.length,45);
});

test('fresh full-scene demand separates brands with a neutral image and skips an existing branded image',()=>{
  const a=aircraft('  klm42r  ','B788');
  const b={...aircraft('QTR013','B788'),id:'abc124'};
  const c={...aircraft('BAW57U','A319'),id:'abc125'};
  const neutral={...target,aircraft:[...target.aircraft,{
    ...target.aircraft.find(a=>a.id==='a319-neutral')!,id:'b789-test-neutral',typeCodes:['B789'],
  }]};
  assert.deepEqual(missingArtwork(snapshot(a,b,c),neutral,now).map(r=>[r.t,r.b]),[
    ['B789','KLM'],['B789','QTR'],
  ]);
  assert.equal(resolveCatalogueArtwork(resolved(a),neutral).asset?.id,'b789-test-neutral');
  assert.equal(resolveCatalogueArtwork(resolved(c),neutral).asset?.id,'a319-sht');
});

test('strong, conflicting, scoped, registration and fallback evidence stay consistent',()=>{
  const conflict=aircraft('KLM13V','A320',null,'DLH');
  const identity=aircraftAirline(resolved(conflict),noArtwork);
  assert.equal(identity.label,'Lufthansa');
  assert.equal(identity.actualOperator,'Deutsche Lufthansa, Ag, Koeln');
  assert.equal(identity.basis,'current-operator');
  assert.equal(missingArtwork(snapshot(conflict),noArtwork,now)[0]?.b,'NEUTRAL');
  const known=aircraft(null,'B789',null,'QTR');
  assert.equal(missingArtwork(snapshot(known),noArtwork,now)[0]?.b,'QTR');
  assert.equal(aircraftAirline(resolved(known)).label,'Qatar Airways');
  const unknownOperator=aircraft('KLM12','A320',null,'XXX');
  assert.equal(aircraftAirline(resolved(unknownOperator)).actualOperator,null);
  assert.equal(missingArtwork(snapshot(unknownOperator),noArtwork,now)[0]?.b,'NEUTRAL');
  const approved=aircraft('HLE75','H135');
  assert.equal(aircraftAirline(resolved(approved),target).label,'North West Air Ambulance');
  assert.equal(missingArtwork(snapshot(approved),noArtwork,now)[0]?.b,'NWAA');
  for(const a of [aircraft('HLE750','EC35'),aircraft('HLE75','EC35','HLE-75'),aircraft('UKP99','B738'),
    aircraft('EAG15','A319'),aircraft('RYR958','A320',null,'RYR'),aircraft('KLM12','A320',null,undefined,true)]) {
    assert.equal(aircraftAirline(resolved(a),target).livery,null);
    assert.equal(missingArtwork(snapshot(a),noArtwork,now)[0]?.b,'NEUTRAL');
  }
  for(const a of [aircraft('XXX13','A320'),aircraft('ZZZ17','A320'),aircraft('RN0','A320'),aircraft('KLM 13','A320'),
    aircraft('KLM123456','A320'),aircraft('KLMNY','A320'),aircraft('KLM12','A320','KLM-12'),aircraft(null,'A320')]) {
    assert.equal(aircraftAirline(resolved(a)).label,null);
    assert.equal(missingArtwork(snapshot(a),noArtwork,now)[0]?.b,'NEUTRAL');
  }
  const wrongBinding={...aircraft('KLM12','A320'),airlineEvidence:{callsign:{code:'DLH',name:'Lufthansa'}}};
  assert.equal(aircraftAirline(resolved(wrongBinding)).label,null);
  const owner={operator:'easyJet'};
  const inferred=supplementAircraft(resolved(aircraft('KLM13','A320')),owner,undefined).aircraft;
  assert.equal(aircraftAirline(inferred).label,'KLM Royal Dutch Airlines');
  assert.equal(aircraftAirline(inferred).livery,'KLM');
  const associated=supplementAircraft(resolved(aircraft(null,'A320')),owner,undefined).aircraft;
  assert.equal(aircraftAirline(associated).basis,'enriched-association');
  assert.equal(aircraftAirline(associated).label,'easyJet');
  assert.equal(aircraftAirline(associated).livery,null);
});

test('provider egress adds only a bounded matched reference without accepting undocumented operator fields',async()=>{
  let requests=0;
  const found=await fetchAircraft(point,15000,async()=>{
    requests++;
    return Response.json({msg:'No error',now,ac:[{...raw('KLM12R','A320'),operator:'Foreign Airline',
      operator_code:'DLH',artworkIdentity:{currentOperatorCode:'DLH'}}]});
  },()=>now);
  const a=found.aircraft[0];
  assert.equal(requests,1);
  assert.equal(a.artworkIdentity,undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(a.airlineEvidence)),{
    callsign:{code:'KLM',name:'Klm Royal Dutch Airlines'},
  });
  assert.equal(aircraftAirline(resolved(a)).label,'KLM Royal Dutch Airlines');
  assert.equal(missingArtwork(found,noArtwork,now)[0]?.b,'KLM');
  assert.ok(Buffer.byteLength(JSON.stringify(a.airlineEvidence))<=160);
});
