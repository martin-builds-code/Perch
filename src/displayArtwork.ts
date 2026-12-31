import { aircraftName, artworkFor, artworkManifest, positivelyIdentifiedHelicopter } from './artwork';
import type { ArtworkAsset, ArtworkManifest } from './artwork';
import { catalogueManifest } from './catalogueManifest';
import type { Aircraft } from './simulation';

const genericJet = catalogueManifest.aircraft.find(asset => asset.id === 'generic-narrow-body')!;
const genericHelicopter = catalogueManifest.aircraft.find(asset => asset.id === 'generic-helicopter')!;
const demoJet = artworkManifest.aircraft.find(asset => asset.id === genericJet.id)!;

// Broad identification for display fallback only. Unclassified aircraft use
// the neutral placeholder. Catalogue identity and demand use the exact resolver.
const helicopterType = /^(?:H1[23546][05]|EC[12345][0-9]|R(?:22|44|66)|B(?:06|105|212|214|222|230|407|412|429|430|505)|AS(?:32|50|55|65)|A(?:109|119|139|169|189)|S(?:61|64|70|76|92)|UH60|CH47|H47)$/;
const propellerType = /^(?:AT[47][356]|DH(?:8[A-D]|C[26-8])|SF34|JS(?:31|32|41)|E120|F(?:27|50)|BE(?:[1293]\d{2}|[1-9]0)|B190|PC(?:6|7|9|12|21)|P(?:28[A-RTU]|32[RT]|46T|46E)|C(?:1\d{2}|2\d{2}|4\d{2})|DA(?:20|40|42|50|62)|SR2[02]|TBM[789]|V22)$/;
const airlinerType = /^(?:A(?:2[0-2][013N]|3[01][0-9]|32[0-1]|3[345678][0-9KN]|3ST)|B(?:70[37]|71[27]|72[027]|73[0-9]|7[45678][0-9AXLW]|3[789]M)|E(?:1[3479][05]|29[05]|75[LS])|CRJ[1279X]|BCS[13]|F(?:28|70|100)|RJ(?:70|85|1H)|BAE[1234]|SU95|AN7[24])$/;
const businessJetType = /^(?:F(?:2TH|[578]X|900)|C5(?:10|25|26|50|60|6X)|C6(?:50|80|8A)|C7(?:00|50)|GLF[2-6]|GL[57]T|G[56]50|CL(?:30|35|60)|LJ(?:3[15]|4[05]|60|70|75)|SF50|E(?:50P|55P))$/;
const rotorModel = /\b(?:helicopter|rotorcraft|eurocopter|robinson r(?:22|44|66)|bell [24]\d{2}|(?:h|ec)[- ]?(?:135|145|155))\b/i;
const propellerModel = /\b(?:turboprop|piston|propeller|tiltrotor|king air|dash[ -]?8|atr[ -]?(?:42|72)|caravan|dornier 228|saab 340|seneca|pilatus pc[- ]?12|v[- ]?22|hercules)\b/i;
const jetModel = /\b(?:jet|turbofan|turbojet|learjet|gulfstream|citation|airbus a(?:2[0-2]|3\d)\d|boeing 7[0-8]\d|embraer (?:erj|e[- ]?)?1[4579]\d|challenger (?:3|6)\d\d|falcon (?:2000|900|[578]x))\b/i;

function bundledDisplayFallback(aircraft: Aircraft, jet: ArtworkAsset) {
  const code = aircraft.typeCode?.trim().toUpperCase() ?? '';
  if (helicopterType.test(code)) return genericHelicopter;
  if (propellerType.test(code)) return undefined;
  if (airlinerType.test(code) || businessJetType.test(code)) return jet;
  if (positivelyIdentifiedHelicopter(aircraft)) return genericHelicopter;
  const name = aircraftName(aircraft);
  if (rotorModel.test(name)) return genericHelicopter;
  if (!propellerModel.test(name) && jetModel.test(name)) return jet;
  return undefined;
}

export type ArtworkAttempt = { asset: ArtworkAsset; url: string; generic: boolean };

export function displayArtwork(aircraft: Aircraft, manifest: ArtworkManifest, catalogue: boolean) {
  const selected = artworkFor(aircraft, manifest, catalogue);
  const specific = selected?.id === genericJet.id || selected?.id === genericHelicopter.id
    ? undefined : selected;
  const jet = catalogue ? genericJet : demoJet;
  const generic = bundledDisplayFallback(aircraft, jet);
  const attempts: ArtworkAttempt[] = [];
  for (const asset of [specific, generic]) {
    if (!asset) continue;
    for (const url of [asset.webp, asset.src]) {
      if (url && !attempts.some(attempt => attempt.url === url)) {
        attempts.push({ asset, url, generic: asset === generic });
      }
    }
  }
  return { attempts, placeholderLayout: generic ?? specific ?? jet };
}
