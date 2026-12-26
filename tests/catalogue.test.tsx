import assert from 'node:assert/strict';
import test from 'node:test';
import {artworkFor as baselineArtworkFor, artworkManifest, type ArtworkManifest} from '../src/artwork';
import catalogue from '../src/artwork/catalogue.json';
import {cases} from '../src/artwork/previewCases';
import type {Aircraft} from '../src/simulation';
const pilotManifest = {...artworkManifest, aircraft: [...artworkManifest.aircraft, ...catalogue]};
const artworkFor = (aircraft: Aircraft, manifest: ArtworkManifest) => baselineArtworkFor(aircraft, manifest, true);
test('supplied catalogue selector scenarios and failure cases', () => {
const results=[];
for (const [name,{aircraft,expected}] of Object.entries(cases)){
 const actual=artworkFor(aircraft,pilotManifest)?.id;
 assert.equal(actual,expected,name);
 results.push({name,expected,actual,pass:true});
}
// Non-approved or duplicate branded candidates fall back without a false brand.
const branded=pilotManifest.aircraft.find(a=>a.id==='a21n-exs')!;
const aircraft=cases['jet2-a21n'].aircraft;
const withoutApproval={...pilotManifest,aircraft:pilotManifest.aircraft.map(a=>a.id==='a21n-exs'?{...a,approval:'pending'}:a)};
const duplicate={...pilotManifest,aircraft:[...pilotManifest.aircraft,{...branded,id:'duplicate-a21n-exs'}]};
for (const [name,manifest] of [['not-approved',withoutApproval],['ambiguous-brand',duplicate]] as const){
 const actual=artworkFor(aircraft,manifest)?.id;
 assert.equal(actual,'a21n-neutral',name);
 results.push({name,expected:'a21n-neutral',actual,pass:true});
}
const current=artworkFor(cases['unknown-type'].aircraft,pilotManifest);
const baseline=baselineArtworkFor(cases['unknown-type'].aircraft);
assert.deepEqual(current,baseline,'Original R05 generic asset and placement are unchanged');
results.push({name:'baseline-generic-asset-unchanged',expected:'generic-narrow-body',actual:current?.id,pass:true});
const noSpecific={...pilotManifest,aircraft:pilotManifest.aircraft.filter(a=>a.id!=='h47-neutral')};
const noHeli={...pilotManifest,aircraft:pilotManifest.aircraft.filter(a=>a.id!=='generic-helicopter')};
const duplicateHeli={...pilotManifest,aircraft:[...pilotManifest.aircraft,{...pilotManifest.aircraft.find(a=>a.id==='generic-helicopter')!}]};
for(const [name,manifest,fixture,expected] of [
 ['missing-chinook-falls-back-helicopter',noSpecific,'chinook','generic-helicopter'],
 ['missing-generic-heli-never-jet',noHeli,'h145',null],
 ['duplicate-generic-heli-never-jet',duplicateHeli,'h145',null]
] as const){
 const actual=artworkFor(cases[fixture].aircraft,manifest)?.id??null;
 assert.equal(actual,expected,name);
 results.push({name,expected:expected ?? "",actual:actual ?? "",pass:true});
}
const belugaAsset=pilotManifest.aircraft.find(a=>a.id==='a337-airbus')!;
for(const [name,manifest] of [
 ['beluga-duplicate-default',{...pilotManifest,aircraft:[...pilotManifest.aircraft,{...belugaAsset,id:'duplicate-beluga'}]}],
 ['beluga-unapproved-default',{...pilotManifest,aircraft:pilotManifest.aircraft.map(a=>a.id==='a337-airbus'?{...a,approval:'pending'}:a)}],
] as const){
 const actual=artworkFor(cases.belugaxl.aircraft,manifest)?.id;
 assert.equal(actual,'generic-narrow-body',name);
 results.push({name,expected:'generic-narrow-body',actual,pass:true});
}
assert.equal(results.length, 80);
});

test('approved flight designators choose representative art by exact aircraft type', () => {
  const a = { ...cases['neutral-a319'].aircraft, operator: null };
  for (const [typeCode, callsigns, expected] of [
    ['A319', ['BAW869', 'SHT6U'], 'a319-sht'],
    ['B738', ['RUK8JB', 'RUK1UX', 'RYR123'], 'b738-ryr'],
    ['B38M', ['RYR487W', ' ryr22zn '], 'b38m-ryr'],
    ['A319', ['EZY123', 'EJU308', 'EZS22'], 'a319-ezy'],
    ['A21N', ['EXS318'], 'a21n-exs'],
    ['E145', ['LOG42A'], 'e145-log'],
    ['AT76', ['EIN12', 'EUK12', 'EAI12'], 'at76-eai'],
  ] as const) {
    for (const callsign of callsigns) {
      assert.equal(artworkFor({ ...a, typeCode, callsign }, pilotManifest)?.id, expected, callsign);
    }
  }
  for (const callsign of [null, 'EZY', 'G-EZYA', 'EZY 123', 'XEZY123', 'EZY12-3', 'EZY123456']) {
    assert.equal(artworkFor({ ...a, callsign }, pilotManifest)?.id, 'a319-neutral');
  }
  for (const callsign of ['MAY12', 'RYS12', 'EAG12']) {
    assert.equal(artworkFor({ ...a, typeCode: 'B738', callsign }, pilotManifest)?.id, 'b738-neutral');
  }
  assert.equal(artworkFor({ ...a, callsign: 'EIN12' }, pilotManifest)?.id, 'a319-neutral');
  assert.equal(artworkFor({ ...a, callsign: 'EZY12', artworkIdentity: { currentOperatorCode: 'BAW' } }, pilotManifest)?.id, 'a319-neutral');
  assert.equal(artworkFor({ ...a, callsign: 'EZY12', artworkIdentity: { currentOperatorCode: 'EJU' } }, pilotManifest)?.id, 'a319-ezy');
  assert.equal(artworkFor({ ...a, callsign: 'EZY12', artworkIdentity: { incompatibleLivery: true } }, pilotManifest)?.id, 'a319-neutral');
  assert.equal(artworkFor({ ...a, callsign: 'EZY12', operator: 'Airline Group' }, pilotManifest)?.id, 'a319-ezy');
});
