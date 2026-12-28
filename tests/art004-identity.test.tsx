import test from 'node:test';
import assert from 'node:assert/strict';
import { renderToStaticMarkup } from 'react-dom/server';
import { aircraftAirline, resolveCatalogueArtwork } from '../src/artwork';
import { catalogueManifest } from '../src/catalogueManifest';
import { missingArtwork } from '../server/art003/demand';
import { fleet, scenes } from '../src/simulation';
import { Display } from '../src/App';
import type { LiveAircraft, Snapshot } from '../src/liveTypes';

const dreamliner = {...catalogueManifest.aircraft.find(a=>a.id==='a319-neutral')!,id:'b789-neutral',typeCodes:['B789']};
const manifest = {...catalogueManifest,aircraft:[...catalogueManifest.aircraft,dreamliner],dynamic:true,aliases:{B788:'B789',B78X:'B789',H135:'EC35'},operatorAliases:[
  {type_code:'EC35',kind:'exact' as const,identifier:'HLE75',brand:'NWAA',reason:'Approved exact identifier'},
]};
const base = {...fleet[0],id:'aa0001',registration:null,operator:null};

test('approved designators identify the airline without installed branded artwork',()=>{
  for (const [callsign,typeCode,label] of [
    ['BOX391','B77L','AeroLogic'],['TOM289','B789','TUI'],['SHT7T','A319','British Airways'],
    ['RYR9CX','B738','Ryanair'],['RYR5YP','B38M','Ryanair'],['EZY307L','A320','easyJet'],
    ['RYR958','A320','Lauda Europe'],['RUK123','A320','Lauda Europe'],
    ['BAW19','A319','British Airways'],['EJU20','A320','easyJet'],['EZS21','A319','easyJet'],
    ['EAG21','AT76','Aer Lingus Regional'],['UKP125','H135','NPAS'],['HLE75','EC35','North West Air Ambulance'],
  ]) {
    const aircraft={...base,callsign,typeCode};
    const empty={...manifest,aircraft:[]};
    assert.equal(aircraftAirline(aircraft,empty).label,label,callsign);
    assert.equal(resolveCatalogueArtwork(aircraft,empty).asset,undefined,callsign);
  }
});

test('conflicts veto livery inference and a registration is not a flight callsign',()=>{
  const aircraft={...base,callsign:'RYR958',typeCode:'A320',artworkIdentity:{currentOperatorCode:'EZY'}};
  assert.equal(aircraftAirline(aircraft).actualOperator,'easyJet UK');
  assert.equal(aircraftAirline(aircraft).label,'easyJet');
  assert.equal(aircraftAirline(aircraft).livery,null);
  assert.equal(aircraftAirline({...base,callsign:'BOX391',registration:'BOX391'}).label,null);
  assert.equal(aircraftAirline({...base,callsign:'BX391'}).livery,null);
  assert.equal(aircraftAirline({...base,callsign:'RYR958',typeCode:'A21N'}).livery,null);
  assert.equal(aircraftAirline({...base,callsign:'EAG1',typeCode:'B738'}).livery,null);
  assert.equal(aircraftAirline({...base,callsign:'UKP1',typeCode:'B738'}).livery,null);
});

test('a family image and named operator remain independent on the rendered display',()=>{
  const variant={...base,callsign:'TOM289',typeCode:'B788',manufacturer:'Boeing',model:'787-8'};
  const art=resolveCatalogueArtwork(variant,manifest);
  assert.equal(art.group?.family,'B789');
  assert.equal(art.neutral?.id,'b789-neutral');
  assert.equal(resolveCatalogueArtwork({...variant,typeCode:'B77L'},manifest).group?.family,'B77L');
  const html=renderToStaticMarkup(<Display scene={{...scenes[0],primary:variant,secondary:[]}} catalogue manifest={manifest}/>);
  assert.match(html,/Boeing 787-8/);
  assert.match(html,/>TUI</);
});

test('all fresh compatible sightings produce one group per identity, including neutral fallback',()=>{
  const now=Date.now();
  const observation: LiveAircraft={id:'aa0001',callsign:'TOM289',registration:null,description:null,typeCode:'B788',
    distanceKm:4,barometricAltitudeFt:4500,geometricAltitudeFt:null,groundSpeedKnots:180,trackDegrees:90,
    onGround:false,positionTimeMs:now,source:'adsb.fi',validity:{position:true,timestamp:true,anomalies:[]}};
  const snapshot: Snapshot={aircraft:[observation,{...observation,typeCode:'B78X'},
    {...observation,id:'aa0002',callsign:'RYR958',typeCode:'A320'},
    {...observation,id:'aa0003',callsign:'XXX11',typeCode:'B77L'}],
    fetchedAtMs:now,providerTimeMs:now,pollIntervalMs:15000,rejectedRecords:0,anomalies:[]};
  const rows = missingArtwork(snapshot,manifest,now);
  assert.deepEqual(rows.map(({t,b,h})=>({t,b,h})),[
    {t:'B789',b:'TOM',h:'aa0001'},{t:'A320',b:'LDA',h:'aa0002'},{t:'B77L',b:'NEUTRAL',h:'aa0003'},
  ]);
  assert.deepEqual(rows[1].evidence,{at:new Date(now).toISOString(),callsign:'RYR958',type:'A320',
    model:null,identifier:'aa0002',operator:'Lauda Europe',basis:'type-scoped-callsign'});
});
