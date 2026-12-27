// Emits reviewable SQL only; callers must select an isolated database explicitly.
import { catalogueManifest } from '../src/catalogueManifest';
const models:Record<string,[string,string]> = {
  A319:['Airbus','A319'], A320:['Airbus','A320'], A21N:['Airbus','A321neo'],
  A337:['Airbus','BelugaXL'], A388:['Airbus','A380-800'],
  B738:['Boeing','737-800'], B38M:['Boeing','737 MAX 8'], E145:['Embraer','ERJ-145'],
  AT76:['ATR','72-600'], H47:['Boeing','CH-47 Chinook'],
  HELI:['Generic','Helicopter'], GENERIC:['Generic','Narrowbody jet'],
};
const quote = (s:string) => "'"+s.replace(/'/g,"''")+"'";
const rows = catalogueManifest.aircraft.map(a=>{
  const t=a.typeCodes?.[0] ?? (a.id==='generic-helicopter' ? 'HELI':'GENERIC');
  const brand=a.brandCode??'NEUTRAL';
  const metadata=JSON.stringify({src:a.src,webp:a.webp,width:a.width,height:a.height,frame:a.frame,placement:a.placement});
  return '('+[a.id,t,brand,...models[t],'ART-001 v1.2 approved / v1.3 placement',metadata].map(quote).join(',')+',1,true)';
});
console.log(`insert into art003.assets(id,type_code,brand,manufacturer,model,provenance,asset,revision,active)
values ${rows.join(',\n')};`);
