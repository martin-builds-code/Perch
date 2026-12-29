import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { LiveAircraft, Snapshot } from '../src/liveTypes';
import { catalogueManifest } from '../src/catalogueManifest';
import { lowestOverhead } from '../server/statistics/lowest';

const now=1800000000000;
const plane: LiveAircraft={id:'abc123',callsign:'TST001',registration:'TEST-REG',description:null,
  typeCode:'B789',distanceKm:0.75,barometricAltitudeFt:1600,geometricAltitudeFt:1200,
  onGround:false,groundSpeedKnots:null,trackDegrees:null,positionTimeMs:now-1000,
  source:'adsb.fi',validity:{position:true,timestamp:true,anomalies:[]}};
const lowest=(...aircraft:LiveAircraft[])=>lowestOverhead({
  aircraft,providerTimeMs:now,fetchedAtMs:now,pollIntervalMs:15000,rejectedRecords:0,anomalies:[],
} satisfies Snapshot,catalogueManifest);

test('overhead qualification uses an inclusive radius and lowest adjusted height',()=>{
  const result=lowest({...plane,distanceKm:0.1}, {...plane,callsign:'TST002',geometricAltitudeFt:900},
    {...plane,distanceKm:0.7501,geometricAltitudeFt:300});
  assert.equal(result?.flight,'TST002');
  assert.equal(result?.basis,'geometric');
  assert.equal(result?.height_ft,900-50/0.3048);
  assert.doesNotMatch(JSON.stringify(result),/TEST-REG|abc123/);
});

test('excludes ground, stale, future and nonpositive above-site altitudes',()=>{
  assert.equal(lowest({...plane,onGround:true}, {...plane,positionTimeMs:now-120000},
    {...plane,positionTimeMs:now+1},{...plane,geometricAltitudeFt:100,barometricAltitudeFt:164}),null);
  assert.equal(lowest({...plane,geometricAltitudeFt:null})?.basis,'barometric');
});
