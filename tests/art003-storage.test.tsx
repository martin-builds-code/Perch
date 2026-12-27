import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publishPair } from '../server/art003/publication';
import { storageBridge,sha256 } from '../server/art003/storage';
import { parseDynamicCatalogue } from '../src/dynamicArtwork';
import { artworkGroup,catalogueArtworkFor } from '../src/artwork';
import { catalogueManifest } from '../src/catalogueManifest';
import { cases } from '../src/artwork/previewCases';

const exact = {type_code:'EC35',kind:'exact',identifier:'HLE75',brand:'NWAA',reason:'Test exact'};
const aliases = [exact,{...exact,identifier:'HELMED75'},
  {type_code:'EC35',kind:'prefix',identifier:'UKP',brand:'UKP',reason:'Test prefix'},
  {type_code:'AT76',kind:'prefix',identifier:'EAG',brand:'EAI',reason:'Test ATR'}];
void test('operator rules are aircraft-specific, exact where required, and do not change identity',()=>{
  const parsed=parseDynamicCatalogue({entries:[],aliases:{H135:'EC35'},operatorAliases:aliases})!;
  const manifest={...parsed,aircraft:catalogueManifest.aircraft};
  const atr={...cases['emerald-at76'].aircraft,callsign:' eAg431 ',operator:'Emerald Airlines'};
  assert.equal(catalogueArtworkFor(atr,manifest)?.id,'at76-eai');
  assert.equal(atr.operator,'Emerald Airlines');
  assert.equal(artworkGroup({...atr,typeCode:'A319'},manifest)?.brand,null);
  const heli={...atr,typeCode:'EC35'};
  for(const callsign of ['HLE75','HELMED75'])
    for(const typeCode of ['EC35','H135'])
      assert.equal(artworkGroup({...heli,callsign,typeCode},manifest)?.brand,'NWAA');
  for(const callsign of ['HLE750','HLE12','HELMED76'])
    assert.equal(artworkGroup({...heli,callsign},manifest)?.brand,null);
  assert.equal(artworkGroup({...heli,typeCode:'EC45',callsign:'HLE75'},manifest)?.brand,null);
  assert.equal(artworkGroup({...heli,callsign:'UKP13'},manifest)?.brand,'UKP');
  assert.equal(artworkGroup({...heli,callsign:'HLE75',artworkIdentity:{incompatibleLivery:true}},manifest)?.brand,null);
  assert.equal(artworkGroup({...heli,callsign:'HLE75',artworkIdentity:{currentOperatorCode:'UKP'}},manifest)?.brand,null);
  assert.equal(parseDynamicCatalogue({entries:[],aliases:{},operatorAliases:[
    exact,{...exact,kind:'prefix',identifier:'HLE',brand:'UKP'}]}),undefined);
});

const descriptor={claim:'claim-fixture',type:'A35K',brand:'VIR',revision:2,
  manufacturer:'Airbus',model:'A350-1000',provenance:'Synthetic test',geometry:{width:1440,height:720}};
const variant=(text: string)=>({bytes:Buffer.from(text),checksum:sha256(text)});
void test('partial upload never activates and identical retry uses the same immutable pair',async()=>{
  const events:string[]=[];
  const paths=new Set<string>();
  let blockWebP=true, committed=false;
  const manager=async(operation:string)=>{
    events.push(operation);
    if(operation==='activate') committed=true;
    return {ok:true,duplicate:operation==='stage'&&committed};
  };
  const ensure=async(path:string)=>{
    events.push(path.endsWith('.webp')?'webp':'png');
    paths.add(path);
    if(blockWebP&&path.endsWith('.webp')) throw Error('fixtures simulate a dropped upload');
  };
  await assert.rejects(publishPair(descriptor,variant('a'),variant('b'),manager,ensure));
  assert.deepEqual(events,['stage','png','webp']);
  blockWebP=false;
  await publishPair(descriptor,variant('a'),variant('b'),manager,ensure);
  assert.equal(paths.size,2);
  assert.deepEqual(events.slice(3),['stage','png','webp','activate']);
  await publishPair(descriptor,variant('a'),variant('b'),manager,ensure);
  assert.deepEqual(events.slice(7),['stage']);
});

void test('private Storage never upserts, confirms checksum and rejects untrusted paths',async()=>{
  const path='r2/A35K/VIR/'+'a'.repeat(48)+'.webp';
  const expected=variant('expected delivery');
  const calls: {url:string; init?:RequestInit}[]=[];
  let bytes=expected.bytes;
  const mock:typeof fetch=async(url,init)=>{
    calls.push({url:String(url),init});
    return init?.method==='POST'?new Response('{}',{status:409}):
      new Response(new Uint8Array(bytes),{headers:{'Content-Type':'image/webp'}});
  };
  const storage=storageBridge('https://example.invalid','publishable fixture','gateway fixture',mock);
  await storage.ensure(path,expected.bytes,expected.checksum);
  assert.equal(new Headers(calls[0].init?.headers).get('x-upsert'),'false');
  assert.match(calls[1].url,/\/object\/authenticated\/aero-art003-delivery\//);
  assert.equal(new Headers(calls[1].init?.headers).get('x-art003-mode'),'staging');
  bytes=Buffer.from('wrong bytes');
  await assert.rejects(storage.ensure(path,expected.bytes,expected.checksum),/storage-checksum/);
  await assert.rejects(storage.read('../outside.webp'),/artwork-path/);
  await assert.rejects(storage.remove(['r1/A35K/VIR/virgin-fixture.png',path]),/artwork-path/);
});
