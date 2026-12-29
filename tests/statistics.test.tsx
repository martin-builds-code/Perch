import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LiveAircraft, Snapshot } from '../src/liveTypes';
import type { ArtworkAsset, ArtworkManifest } from '../src/artwork';
import { catalogueManifest } from '../src/catalogueManifest';
import { statisticsRows } from '../server/statistics/snapshot';
import { settings } from '../server/statistics/backend';

const stamp = 1800000000000;
const secret = 'a'.repeat(64);
const id = 'abcdef';
const aircraft: LiveAircraft = {
  id, callsign: 'KLM123', registration: 'FIXTURE', description: 'Boeing 787-8',
  typeCode: 'B788', airlineEvidence:{ callsign:{code:'KLM', name:'KLM'} },
  distanceKm: 4, barometricAltitudeFt: 2000, geometricAltitudeFt: 1950,
  onGround: false, groundSpeedKnots: 160, trackDegrees: 30, positionTimeMs: stamp - 1000,
  source: 'adsb.fi', validity: { position: true, timestamp: true, anomalies: [] },
};
const neutral: ArtworkAsset = {
  id:'fixture-neutral', typeCodes:['B789'], label:'787-9', approval:'approved',
  src:'/aircraft/fixture.png', width:500, height:300,
};
const manifest: ArtworkManifest = {
  ...catalogueManifest, dynamic:true, aliases: { B788:'B789' },
  aircraft:[neutral,{...neutral,id:'fixture-branded',brandCode:'KLM'},...catalogueManifest.aircraft.filter(a=>a.id==='generic-narrow-body')],
};
const rows = (planes: LiveAircraft[], location = 'a') => {
  const snapshot: Snapshot = { aircraft:planes, fetchedAtMs: stamp, providerTimeMs: stamp,
    pollIntervalMs: 15000, rejectedRecords: 0, anomalies: [] };
  return statisticsRows(snapshot,manifest,secret,location);
};

test('statistics uses actual catalogue selection and keeps exact type distinct from the visual family', () => {
  const [branded, neutral, generic, missing, conflict] = rows([
    aircraft,
    {...aircraft,callsign:'ZZ999',airlineEvidence:undefined},
    {...aircraft,typeCode:'A320'},
    {...aircraft,typeCode:'XXXX'},
    {...aircraft,airlineEvidence:{...aircraft.airlineEvidence,operator:{code:'BAW',name:'British Airways'}},
      artworkIdentity:{currentOperatorCode:'BAW'}},
  ]);
  assert.equal(branded.artwork,'Branded match');
  assert.equal(branded.aircraft_type,'B788');
  assert.equal(branded.manufacturer,'Boeing');
  assert.equal(neutral.artwork,'Type-correct neutral');
  assert.equal(neutral.operator,'Unknown');
  assert.equal(generic.artwork,'Generic fallback');
  assert.equal(missing.artwork,'Missing / error');
  assert.equal(missing.manufacturer,'Unknown');
  assert.equal(conflict.operator,'British Airways');
  assert.equal(conflict.artwork,'Type-correct neutral');
});

test('statistics drops stale, future, invalid and ground observations and keeps identifiers transient', () => {
  assert.deepEqual(rows([
    {...aircraft,positionTimeMs:stamp-120000}, {...aircraft,positionTimeMs:stamp+1},
    {...aircraft,onGround:true}, {...aircraft,distanceKm:15.01}, {...aircraft,id:''},
  ]),[]);
  const [valid, ambiguous] = rows([
    {...aircraft,geometricAltitudeFt:70000,barometricAltitudeFt:-1501},
    {...aircraft,id:'~abcdef',typeCode:'UNKN',callsign:null,onGround:null,geometricAltitudeFt:null},
  ]);
  assert.equal(valid.geometric,null);
  assert.equal(valid.barometric,null);
  assert.equal(ambiguous.aircraft_type,'Unknown');
  assert.equal(ambiguous.km,null);
  assert.notEqual(valid.token,ambiguous.token);
  assert.notEqual(valid.token,rows([aircraft],'b')[0].token);
  assert.doesNotMatch(JSON.stringify(valid), /FIXTURE|KLM123|abcdef|latitude/);
});

test('statistics settings require explicit gates, canonical production identity and distinct scoped capabilities', () => {
  assert.equal(settings('write',{}),undefined);
  assert.equal(settings('read',{AERO_STATS_ENABLED:'true',VERCEL_ENV:'preview'}),undefined);
  assert.equal(settings('read',{AERO_STATS_ENABLED:'true',VERCEL_ENV:'production'}),undefined);
});
