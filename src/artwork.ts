import suppliedManifest from './artwork/manifest.json' with { type:'json' };
import type { Aircraft } from './simulation.js';
import { artworkObjectPath } from './artworkPath.js';

export interface ArtworkPlacement {
  width: number;
  left: number;
  top: number;
}

export interface ArtworkAsset {
  id: string;
  label: string;
  approval: string;
  src: string | null;
  webp?: string;
  width: number;
  height: number;
  typeCodes?: string[];
  families?: string[];
  brandCode?: string;
  typeDefault?: boolean;
  alphaBands?: readonly (readonly [number, number] | null)[];
  frame?: { x: number; y: number; width: number; height: number };
  // One presentation-only placement per viewport, shared by every layout mode.
  placement?: { regular: ArtworkPlacement; compact: ArtworkPlacement };
}
export interface ArtworkOperatorAlias {
  type_code: string;
  kind: 'exact' | 'prefix';
  identifier: string;
  brand: string;
  reason: string;
}
export interface ArtworkManifest {
  version: number;
  aircraft: readonly ArtworkAsset[];
  aliases?: Readonly<Record<string, string>>;
  dynamic?: boolean;
  operatorAliases?: readonly ArtworkOperatorAlias[];
  clouds: ArtworkAsset;
}
export const artworkManifest: ArtworkManifest = suppliedManifest;

export function aircraftName(a: Aircraft) {
  return (
    [a.manufacturer, a.model].filter(Boolean).join(' ') ||
    'Unidentified aircraft'
  );
}

// Remove only known redundant technical/category wording. The actual model is
// retained in the primary header and the secondary title; no type is guessed.
export function secondaryName(a: Aircraft) {
  const full = aircraftName(a);
  if (/^Bombardier BD-100 Challenger 350$/i.test(full))
    return 'Bombardier Challenger 350';
  if (
    /^Bombardier BD-700-2A12 Global 7500(?: Ultra Long Range Business Jet)?$/i.test(
      full,
    )
  )
    return 'Bombardier Global 7500';
  return full;
}

function validArtworkPath(path: string) {
  return /^\/aircraft\/[a-z0-9][a-z0-9/_-]*\.(png|webp)$/.test(path) ||
    (path.startsWith('/api/artwork-image?file=') &&
      artworkObjectPath.test(path.slice('/api/artwork-image?file='.length)));
}

export function approvedAsset(
  asset: ArtworkAsset | undefined,
  preview = false,
): asset is ArtworkAsset {
  const frame = asset?.frame;
  return (
    !!asset &&
    (asset.approval === 'approved' || (preview && asset.approval === 'preview')) &&
    Number.isInteger(asset.width) &&
    Number.isInteger(asset.height) &&
    asset.width > 0 &&
    asset.height > 0 &&
    validArtworkPath(asset.src ?? '') &&
    (!asset.webp || (asset.webp.endsWith('.webp') && validArtworkPath(asset.webp))) &&
    (!frame ||
      ([frame.x, frame.y, frame.width, frame.height].every(Number.isInteger) &&
        frame.x >= 0 &&
        frame.y >= 0 &&
        frame.width > 0 &&
        frame.height > 0 &&
        frame.x + frame.width <= asset.width &&
        frame.y + frame.height <= asset.height))
  );
}

export function artworkFor(a: Aircraft, manifest = artworkManifest, catalogue = false) {
  if (catalogue) return catalogueArtworkFor(a, manifest);
  const approved = manifest.aircraft.filter(asset => approvedAsset(asset));
  const a380 =
    a.typeCode === 'A388' || /^Airbus A380(?:[-\s]|$)/i.test(aircraftName(a));
  // The generic jet is an intentionally universal visual placeholder. It never
  // changes the real manufacturer/model or infers an aircraft type/operator.
  return (
    (a380
      ? approved.find((asset) => asset.typeCodes?.includes('A388'))
      : undefined) ??
    approved.find((asset) => asset.id === 'generic-narrow-body')
  );
}

// Representative image brands approved for this catalogue. These aliases
// do not identify the airframe's actual paint or change its displayed operator.
const brandAliases: Readonly<Record<string, string>> = {
  EZY: 'EZY', EJU: 'EZY', EZS: 'EZY',
  RYR: 'RYR', RUK: 'RYR',
  BAW: 'SHT', SHT: 'SHT',
  EXS: 'EXS', LOG: 'LOG',
  EIN: 'EAI', EUK: 'EAI', EAI: 'EAI',
};

export function representativeBrand(a: Aircraft): string | null {
  const callsign = a.callsign?.trim().toUpperCase() ?? '';
  const prefix = /^([A-Z]{3})[0-9][A-Z0-9]{0,4}$/.exec(callsign)?.[1];
  const brand = prefix && Object.prototype.hasOwnProperty.call(brandAliases, prefix) ? brandAliases[prefix] : null;
  if (!brand || (brand === 'EAI' && normalizedType(a.typeCode) !== 'AT76'))
    return null;

  // Only explicit, current operating/livery evidence can veto a match.
  // The display operator or registered owner may describe a group or lease.
  const identity = a.artworkIdentity;
  const current = identity?.currentOperatorCode?.trim().toUpperCase();
  if (identity?.incompatibleLivery ||
      (current && /^[A-Z]{3}$/.test(current) && brandAliases[current] !== brand))
    return null;
  return brand;
}

// FAA JO 7360.1K (2025): deliberately small verified pilot code set.
const helicopterCodes = new Set(['H47','H46','EC35','EC45','R44','B407']);
const knownNonHelicopterCodes = new Set(['A320','A337','A3ST','A332','A333','A388','A21N','A321','A20N','A319','E145','AT76','B738','B38M','B744','E190','V22']);
function normalizedType(code?: string | null): string | null {
  return code?.trim().toUpperCase() || null;
}
export function positivelyIdentifiedHelicopter(a: Aircraft): boolean {
  const type = normalizedType(a.typeCode);
  if (type && helicopterCodes.has(type)) return true;
  if (type && knownNonHelicopterCodes.has(type)) return false;
  const e = a.categoryEvidence;
  return !!e && e.category === 'helicopter' && e.confidence === 'confirmed' &&
    e.source === 'verified-type-classification' && normalizedType(e.typeCode) === type;
}
export function artworkGroup(a: Aircraft, manifest: ArtworkManifest) {
  const type = normalizedType(a.typeCode);
  if (!type || !/^[A-Z][A-Z0-9]{1,3}$/.test(type) || ['ZZZZ', 'UNKN', 'NONE'].includes(type))
    return null;
  const family = manifest.aliases?.[type] ?? type;
  const callsign = a.callsign?.trim().toUpperCase() ?? '';
  // EC35 is the EC135/H135 designator. A UKP callsign alone cannot establish
  // this visual; known contrary operating/livery evidence vetoes the hint.
  const current = a.artworkIdentity?.currentOperatorCode?.trim().toUpperCase();
  const compatible = (prefix: string) =>
    new RegExp(`^${prefix}[0-9][A-Z0-9]{0,4}$`).test(callsign) &&
    !a.artworkIdentity?.incompatibleLivery && (!current || current === prefix);
  const operatorType = type==='H135' && family==='EC35' ? family : type;
  const applicable = manifest.operatorAliases?.filter(rule => rule.type_code===operatorType &&
    (rule.kind==='exact' ? callsign===rule.identifier :
      new RegExp(`^${rule.identifier}[0-9][A-Z0-9]{0,4}$`).test(callsign)));
  const alias = applicable?.find(rule=>rule.kind==='exact') ?? applicable?.[0];
  const acceptedAlias = alias && applicable?.every(rule=>rule.brand===alias.brand) &&
    !a.artworkIdentity?.incompatibleLivery && (!current || current===alias.brand ||
      current===alias.identifier.replace(/\d.*$/,'') || brandAliases[current]===alias.brand);
  const npas = manifest.dynamic && !manifest.operatorAliases && type === 'EC35' && compatible('UKP');
  const virginTrial = manifest.dynamic && type === 'A35K' && compatible('VIR');
  const brand = type === 'A337' ? 'AIRBUS' : acceptedAlias ? alias.brand : npas ? 'UKP' : virginTrial ? 'VIR' : representativeBrand(a);
  return { type, family, brand };
}

export function resolveCatalogueArtwork(a: Aircraft, manifest = artworkManifest) {
  const approved = manifest.aircraft.filter(asset => approvedAsset(asset, true));
  const group = artworkGroup(a, manifest);
  const levels = group ? [...new Set([group.type, group.family])] : [];
  const unique = (items: ArtworkAsset[]) => items.length === 1 ? items[0] : undefined;
  const at = (type: string, brand: string | null) => unique(approved.filter(asset =>
    asset.typeCodes?.includes(type) && (brand === null
      ? !asset.brandCode || asset.brandCode === 'NEUTRAL'
      : asset.brandCode === brand && (brand !== 'AIRBUS' || asset.typeDefault))));
  const branded = group?.brand ? levels.map(code => at(code, group.brand)).find(Boolean) : undefined;
  const neutral = levels.map(code => at(code, null)).find(Boolean);
  const exactOrFamily = branded ?? neutral;
  if (exactOrFamily) return { asset: exactOrFamily, group, branded, neutral };

  if (positivelyIdentifiedHelicopter(a)) {
    const generic = unique(approved.filter(asset => asset.id === 'generic-helicopter' &&
      asset.families?.includes('helicopter') && (!asset.brandCode || asset.brandCode === 'NEUTRAL')));
    return { asset: generic, group, branded, neutral };
  }
  if (!normalizedType(a.typeCode) && /^Airbus A380(?:[-\s]|$)/i.test(aircraftName(a))) {
    const asset = approved.find(x => x.id === 'airbus-a380-800' && !x.brandCode);
    if (asset) return { asset, group, branded, neutral };
  }
  // The bundled generic is a narrowbody jet. In the dynamic catalogue,
  // unknown, propeller and distinct widebody types need an appropriate asset.
  const generic = !manifest.dynamic || (group &&
    /^(?:A31[89]|A32[01]|A2[01]N|B73[6-9]|B3[789]M)$/.test(group.type))
    ? approved.find(asset => asset.id === 'generic-narrow-body' && !asset.brandCode)
    : undefined;
  return { asset: generic, group, branded, neutral };
}

export function catalogueArtworkFor(a: Aircraft, manifest = artworkManifest) {
  return resolveCatalogueArtwork(a, manifest).asset;
}

export function prominentRoute(a: Aircraft) {
  const code = (airport: Aircraft['origin']) => {
    if (!airport) return null;
    // Explicit IATA metadata wins; a four-letter ICAO code is never shortened.
    const value = airport.iata === undefined ? airport.code : airport.iata;
    return typeof value === 'string' && /^[A-Z]{3}$/.test(value) ? value : null;
  };
  const from = code(a.origin),
    to = code(a.destination);
  return from && to
    ? { from, to, fromName: a.origin?.name, toName: a.destination?.name }
    : null;
}
