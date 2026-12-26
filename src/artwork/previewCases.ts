import type {Aircraft} from '../simulation';
const base:Aircraft={id:'synthetic-b738',manufacturer:'Boeing',model:'737-800 Next Generation',typeCode:'B738',operator:null,altitudeFt:6025,distanceKm:8.4,origin:{code:'AMS',iata:'AMS',name:'Amsterdam Schiphol'},destination:{code:'LPL',iata:'LPL',name:'Liverpool John Lennon'},callsign:'DEMO 318',registration:null,direction:'West'};
const exs={code:'EXS',confidence:'confirmed',source:'verified-operator'} as const;
const ryr={code:'RYR',confidence:'confirmed',source:'verified-operator'} as const;
const airbus:Aircraft={...base,id:'synthetic-a21n',manufacturer:'Airbus',model:'A321neo',typeCode:'A21N'};
const a380:Aircraft={...base,manufacturer:'Airbus',model:'A380-800',typeCode:'A388'};
const beluga:Aircraft={...base,id:'synthetic-a337',manufacturer:'Airbus',model:'BelugaXL',typeCode:'A337',operator:null};
const heliBase:Aircraft={...base,id:'synthetic-heli',manufacturer:null,model:'Helicopter',typeCode:null,operator:null,altitudeFt:2500,distanceKm:2.8,origin:null,destination:null,callsign:'DEMO H1',direction:'North-west'};
const chinook:Aircraft={...heliBase,id:'synthetic-h47',manufacturer:'Boeing',model:'CH-47 Chinook',typeCode:'H47'};
const h145:Aircraft={...heliBase,id:'synthetic-ec45',manufacturer:'Airbus',model:'H145',typeCode:'EC45'};
const category={category:'helicopter',confidence:'confirmed',source:'verified-type-classification',typeCode:null} as const;
const candidate=(code:string,manufacturer:string,model:string,operator?:string,brand?:string):Aircraft=>({
 ...base,id:'synthetic-'+code.toLowerCase()+'-'+(brand??'neutral'),typeCode:code,manufacturer,model,operator:operator??null,
 presentationBrand:brand?{code:brand,confidence:'confirmed',source:'verified-operator'}:undefined
});
const a320=candidate('A320','Airbus','A320-200');
const b38m=candidate('B38M','Boeing','737 MAX 8');
const a319=candidate('A319','Airbus','A319-100');
const e145=candidate('E145','Embraer','ERJ-145');
const at76=candidate('AT76','ATR','72-600');
export const cases:Record<string,{aircraft:Aircraft,expected:string}> = {
 'jet2-b738':{aircraft:{...base,operator:'Jet2',presentationBrand:exs},expected:'b738-exs'},
 'ryanair-b738':{aircraft:{...base,operator:'Ryanair',presentationBrand:ryr},expected:'b738-ryr'},
 'neutral-b738':{aircraft:base,expected:'b738-neutral'},
 'jet2-a21n':{aircraft:{...airbus,operator:'Jet2',presentationBrand:exs},expected:'a21n-exs'},
 'neutral-a21n':{aircraft:airbus,expected:'a21n-neutral'},
 'unknown-type':{aircraft:{...base,manufacturer:null,model:null,typeCode:null,operator:'Jet2',presentationBrand:exs},expected:'generic-narrow-body'},
 'unconfirmed-operator':{aircraft:{...airbus,operator:'Jet2'},expected:'a21n-neutral'},
 'unconfirmed-evidence':{aircraft:{...airbus,operator:'Jet2',presentationBrand:{...exs,confidence:'unconfirmed'}},expected:'a21n-neutral'},
 'callsign-only':{aircraft:{...airbus,callsign:'EXS123',operator:'Jet2',presentationBrand:{...exs,source:'callsign-only'}},expected:'a21n-neutral'},
 'prefix-alone':{aircraft:{...airbus,callsign:'EXS123'},expected:'a21n-neutral'},
 'conflicting-evidence':{aircraft:{...airbus,operator:'Jet2',presentationBrand:{...exs,confidence:'conflicted'}},expected:'a21n-neutral'},
 'mismatched-name':{aircraft:{...airbus,operator:'Ryanair',presentationBrand:exs},expected:'a21n-neutral'},
 'unknown-operator':{aircraft:{...airbus,operator:null,presentationBrand:exs},expected:'a21n-neutral'},
 'unsupported-brand':{aircraft:{...airbus,operator:'Ryanair',presentationBrand:ryr},expected:'a21n-neutral'},
 'max-not-ng':{aircraft:{...base,typeCode:'B38M',model:'737 MAX 8',operator:'Ryanair',presentationBrand:ryr},expected:'b38m-ryr'},
 'ceo-not-neo':{aircraft:{...airbus,typeCode:'A321',model:'A321-200',operator:'Jet2',presentationBrand:exs},expected:'generic-narrow-body'},
 'normalized':{aircraft:{...airbus,typeCode:' a21n ',operator:' Jet2.com ',presentationBrand:exs},expected:'a21n-exs'},
 'unknown-brand':{aircraft:{...airbus,operator:'Other',presentationBrand:{...exs,code:'ABC'}},expected:'a21n-neutral'},
 'a380':{aircraft:a380,expected:'airbus-a380-800'},
 'a380-name':{aircraft:{...a380,typeCode:null},expected:'airbus-a380-800'},
 'unknown-code':{aircraft:{...base,typeCode:'ZZZZ',operator:'Jet2',presentationBrand:exs},expected:'generic-narrow-body'},
 'easyjet-a320':{aircraft:candidate('A320','Airbus','A320-200','easyJet','EZY'),expected:'a320-ezy'},
 'ryanair-b38m':{aircraft:candidate('B38M','Boeing','737 MAX 8','Ryanair','RYR'),expected:'b38m-ryr'},
 'easyjet-a319':{aircraft:candidate('A319','Airbus','A319-100','easyJet','EZY'),expected:'a319-ezy'},
 'easyjet-a21n':{aircraft:candidate('A21N','Airbus','A321neo','easyJet','EZY'),expected:'a21n-ezy'},
 'ba-a320':{aircraft:candidate('A320','Airbus','A320-200','British Airways','SHT'),expected:'a320-sht'},
 'loganair-e145':{aircraft:candidate('E145','Embraer','ERJ-145','Loganair','LOG'),expected:'e145-log'},
 'emerald-at76':{aircraft:candidate('AT76','ATR','72-600','Emerald Airlines','EAI'),expected:'at76-eai'},
 'neutral-a320':{aircraft:a320,expected:'a320-neutral'},
 'neutral-b38m':{aircraft:b38m,expected:'b38m-neutral'},
 'neutral-a319':{aircraft:a319,expected:'a319-neutral'},
 'neutral-e145':{aircraft:e145,expected:'e145-neutral'},
 'neutral-at76':{aircraft:at76,expected:'at76-neutral'},
 'a320-prefix-only':{aircraft:{...a320,operator:'easyJet',callsign:'EZY123'},expected:'a320-neutral'},
 'a320-wrong-operator':{aircraft:{...a320,operator:'British Airways',presentationBrand:{code:'EZY',confidence:'confirmed',source:'verified-operator'}},expected:'a320-neutral'},
 'a320-conflicting-brand':{aircraft:{...a320,operator:'easyJet',presentationBrand:{code:'EZY',confidence:'conflicted',source:'verified-operator'}},expected:'a320-neutral'},
 'a319-unconfirmed':{aircraft:{...a319,operator:'easyJet',presentationBrand:{code:'EZY',confidence:'unconfirmed',source:'verified-operator'}},expected:'a319-neutral'},
 'atr-owner-approved-aer-lingus':{aircraft:{...at76,operator:'Emerald Airlines',presentationBrand:{code:'EAI',confidence:'confirmed',source:'verified-operator'}},expected:'at76-eai'},
 'atr-emerald-unconfirmed':{aircraft:{...at76,operator:'Emerald Airlines',callsign:'EAI123'},expected:'at76-neutral'},
 'atr-emerald-conflict':{aircraft:{...at76,operator:'Other',presentationBrand:{code:'EAI',confidence:'confirmed',source:'verified-operator'}},expected:'at76-neutral'},
 'atr-emerald-prefix-only':{aircraft:{...at76,callsign:'EAI123'},expected:'at76-neutral'},
 'atr42-not-atr72':{aircraft:{...at76,typeCode:'AT45'},expected:'generic-narrow-body'},
 'erj135-not-145':{aircraft:{...e145,typeCode:'E135'},expected:'generic-narrow-body'},
 'a320neo-not-ceo':{aircraft:{...a320,typeCode:'A20N',operator:'easyJet',presentationBrand:{code:'EZY',confidence:'confirmed',source:'verified-operator'}},expected:'generic-narrow-body'},
 'belugaxl':{aircraft:beluga,expected:'a337-airbus'},
 'beluga-operator-airbus':{aircraft:{...beluga,operator:'Airbus Transport International'},expected:'a337-airbus'},
 'beluga-conflicting-operator':{aircraft:{...beluga,operator:'Jet2',presentationBrand:exs},expected:'a337-airbus'},
 'beluga-normalized':{aircraft:{...beluga,typeCode:' a337 '},expected:'a337-airbus'},
 'beluga-name-only':{aircraft:{...beluga,typeCode:null},expected:'generic-narrow-body'},
 'belugast-not-xl':{aircraft:{...beluga,model:'BelugaST',typeCode:'A3ST'},expected:'generic-narrow-body'},
 'a330-not-beluga':{aircraft:{...beluga,model:'A330-200',typeCode:'A332'},expected:'generic-narrow-body'},
 'chinook':{aircraft:chinook,expected:'h47-neutral'},
 'chinook-normalized':{aircraft:{...chinook,typeCode:' h47 '},expected:'h47-neutral'},
 'chinook-with-route':{aircraft:{...chinook,origin:base.origin,destination:base.destination},expected:'h47-neutral'},
 'h145':{aircraft:h145,expected:'generic-helicopter'},
 'h145-with-route':{aircraft:{...h145,origin:base.origin,destination:base.destination},expected:'generic-helicopter'},
 'h135':{aircraft:{...h145,model:'H135',typeCode:'EC35'},expected:'generic-helicopter'},
 'r44':{aircraft:{...heliBase,manufacturer:'Robinson',model:'R44',typeCode:'R44'},expected:'generic-helicopter'},
 'bell407':{aircraft:{...heliBase,manufacturer:'Bell',model:'407',typeCode:'B407'},expected:'generic-helicopter'},
 'sea-knight-not-chinook':{aircraft:{...heliBase,manufacturer:'Boeing',model:'CH-46 Sea Knight',typeCode:'H46'},expected:'generic-helicopter'},
 'confirmed-helicopter-category':{aircraft:{...heliBase,categoryEvidence:category},expected:'generic-helicopter'},
 'confirmed-other-helicopter-code':{aircraft:{...heliBase,typeCode:'ZZZZ',categoryEvidence:{...category,typeCode:'ZZZZ'}},expected:'generic-helicopter'},
 'category-mismatches-code':{aircraft:{...heliBase,typeCode:'ZZZZ',categoryEvidence:{...category,typeCode:'EC45'}},expected:'generic-narrow-body'},
 'unconfirmed-category':{aircraft:{...heliBase,categoryEvidence:{...category,confidence:'unconfirmed'}},expected:'generic-narrow-body'},
 'conflicted-category':{aircraft:{...heliBase,categoryEvidence:{...category,confidence:'conflicted'}},expected:'generic-narrow-body'},
 'unverified-category-source':{aircraft:{...heliBase,categoryEvidence:{...category,source:'unverified'}},expected:'generic-narrow-body'},
 'tiltrotor-not-helicopter':{aircraft:{...heliBase,manufacturer:'Bell Boeing',model:'V-22 Osprey',typeCode:'V22',categoryEvidence:{...category,typeCode:'V22'}},expected:'generic-narrow-body'},
 'fixed-wing-category-conflict':{aircraft:{...base,typeCode:'B38M',categoryEvidence:{...category,typeCode:'B38M'}},expected:'b38m-neutral'},
 'beluga-category-conflict':{aircraft:{...beluga,categoryEvidence:{...category,typeCode:'A337'}},expected:'a337-airbus'},
 'free-text-not-evidence':{aircraft:{...heliBase,model:'Chinook helicopter',callsign:'CHINOOK1'},expected:'generic-narrow-body'},
 'known-chinook-no-operator':{aircraft:{...chinook,operator:null},expected:'h47-neutral'},
};
export const secondaries:Aircraft[]=[
 {...base,id:'synthetic-2',manufacturer:'Airbus',model:'A320neo',typeCode:'A20N',altitudeFt:7725,distanceKm:14.5,origin:{code:'DUB',name:'Dublin'},destination:{code:'MAN',name:'Manchester'}},
 {...base,id:'synthetic-3',manufacturer:'Airbus',model:'A319',typeCode:'A319',altitudeFt:38000,distanceKm:10.2,origin:{code:'AGP',name:'Málaga'},destination:{code:'GLA',name:'Glasgow'}},
 {...base,id:'synthetic-4',manufacturer:'Embraer',model:'190',typeCode:'E190',altitudeFt:12300,distanceKm:11.1,origin:{code:'LCY',name:'London City'},destination:{code:'AMS',name:'Amsterdam Schiphol'}},
];
