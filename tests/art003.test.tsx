import test from 'node:test';
import assert from 'node:assert/strict';
import { artworkGroup, catalogueArtworkFor } from '../src/artwork';
import { catalogueManifest } from '../src/catalogueManifest';
import { parseDynamicCatalogue } from '../src/dynamicArtwork';
import { missingArtwork } from '../server/art003/demand';
import type { LiveAircraft, Snapshot } from '../src/liveTypes';
import { cases } from '../src/artwork/previewCases';

const manifest = {...catalogueManifest,dynamic:true,aliases:{A318:'A319'}};
const base=cases['neutral-a319'].aircraft;
test('exact, compatible, neutral, generic and absent use the same catalogue hierarchy',()=>{
  const exact={...base,typeCode:'A319',callsign:'BAW869'};
  assert.equal(catalogueArtworkFor(exact,manifest)?.id,'a319-sht');
  const aliased={...exact,typeCode:'A318'};
  assert.equal(catalogueArtworkFor(aliased,manifest)?.id,'a319-sht');
  const withExact={...manifest,aircraft:[...manifest.aircraft,{...catalogueArtworkFor(exact,manifest)!,id:'test-exact',typeCodes:['A318']}]};
  assert.equal(catalogueArtworkFor(aliased,withExact)?.id,'test-exact');
  assert.equal(catalogueArtworkFor({...exact,callsign:'EJU123'},manifest)?.id,'a319-ezy');
  assert.equal(catalogueArtworkFor({...exact,callsign:'MAY12'},manifest)?.id,'a319-neutral');
  assert.equal(catalogueArtworkFor({...base,typeCode:'A20N'},manifest)?.id,'generic-narrow-body');
  for(const typeCode of ['A35K','PA28','B748']) assert.equal(catalogueArtworkFor({...base,typeCode},manifest),undefined);
  assert.equal(catalogueArtworkFor({...base,typeCode:'ZZZZ'},manifest),undefined);
  assert.equal(catalogueArtworkFor(cases.belugaxl.aircraft,manifest)?.id,'a337-airbus');
  assert.equal(catalogueArtworkFor(cases.chinook.aircraft,manifest)?.id,'h47-neutral');
  assert.equal(catalogueArtworkFor({...base,typeCode:'EC35',callsign:'UKP13'},manifest)?.id,'generic-helicopter');
});
test('NPAS is confined to EC35 with a compatible callsign and no contradiction',()=>{
  const helicopter={...base,typeCode:'EC35',callsign:'ukp13'};
  assert.equal(artworkGroup(helicopter,manifest)?.brand,'UKP');
  for(const a of [
    {...helicopter,typeCode:'R44'}, {...helicopter,callsign:'UKPX'}, {...helicopter,callsign:null},
    {...helicopter,artworkIdentity:{currentOperatorCode:'EXS'}},
  ]) assert.equal(artworkGroup(a,manifest)?.brand,null);
});
test('all fresh detected records produce bounded independent demand identity',()=>{
  const now=Date.now();
  const a={...base,distanceKm:4,positionTimeMs:now-1000,validity:{position:true,timestamp:true,anomalies:[]},onGround:false} as unknown as LiveAircraft;
  const snapshot={aircraft:[
    {...a,id:'aaaaaa',typeCode:'A35K',callsign:'VIR103'},
    {...a,id:'bbbbbb',typeCode:'A35K',callsign:'VIR103'},
    {...a,id:'cccccc',typeCode:'PA28',callsign:null},
    {...a,id:'cccccc',typeCode:'PA28',callsign:null},
    {...a,id:'invalid',typeCode:'PA28',callsign:null},
    {...a,id:'dddddd',typeCode:'ZZZZ',callsign:null},
    {...a,id:'eeeeee',typeCode:'A319',callsign:'BAW869'},
    {...a,id:'ffffff',typeCode:'PA28',positionTimeMs:now-120000},
  ]} as Snapshot;
  assert.deepEqual(missingArtwork(snapshot,manifest,now).map(({t,b,h})=>({t,b,h})),[
    {t:'A35K',b:'VIR',h:'aaaaaa'}, {t:'A35K',b:'VIR',h:'bbbbbb'}, {t:'PA28',b:'NEUTRAL',h:'cccccc'},
  ]);
});
test('catalogue metadata can replace a revision and fails closed on ambiguity or outside URLs',()=>{
  const a=catalogueArtworkFor(cases['easyjet-a319'].aircraft,manifest)!;
  const row={id:a.id,revision:2,type_code:'A319',brand:'EZY',manufacturer:'Airbus',model:'A319',provenance:'fixture',asset:{...a,src:'r2/A319/EZY/fixture.png',webp:'r2/A319/EZY/fixture.webp'}};
  const value={entries:[row],aliases:{}};
  const parsed=parseDynamicCatalogue(value)!;
  assert.equal(catalogueArtworkFor(cases['easyjet-a319'].aircraft,parsed)?.src,'/api/artwork-image?file=r2/A319/EZY/fixture.png');
  assert.equal(parseDynamicCatalogue({...value,entries:[row,row]}),undefined);
  assert.equal(parseDynamicCatalogue({...value,aliases:{A318:'A319',A319:'A318'}}),undefined);
  assert.equal(parseDynamicCatalogue({...value,entries:[{...row,asset:{...row.asset,src:'https://example.org/img.png'}}]}),undefined);
});
