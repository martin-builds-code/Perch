import suppliedManifest from './artwork/manifest.json';
import type { Aircraft } from './simulation';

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
  frame?: { x: number; y: number; width: number; height: number };
  // One presentation-only placement per viewport, shared by every layout mode.
  placement?: { regular: ArtworkPlacement; compact: ArtworkPlacement };
}
export interface ArtworkManifest {
  version: number;
  aircraft: readonly ArtworkAsset[];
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
    /^\/aircraft\/[a-z0-9][a-z0-9/_-]*\.(png|webp)$/.test(asset.src ?? '') &&
    (!asset.webp ||
      /^\/aircraft\/[a-z0-9][a-z0-9/_-]*\.webp$/.test(asset.webp)) &&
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
export function catalogueArtworkFor(a: Aircraft, manifest = artworkManifest) {
  const approved = manifest.aircraft.filter(asset => approvedAsset(asset, true));
  const type = normalizedType(a.typeCode);
  const exact = (type ? approved.filter(asset => asset.typeCodes?.includes(type)) : []);
  // Sole explicit pilot exception: A337 uses its Airbus livery by type.
  if (type === 'A337') {
    const defaults = exact.filter(asset => asset.typeDefault && asset.brandCode === 'AIRBUS');
    if (defaults.length === 1) return defaults[0];
  }
  const brand = representativeBrand(a);
  const branded = brand ? exact.filter(asset => asset.brandCode === brand) : [];
  const neutral = exact.filter(asset => !asset.brandCode || asset.brandCode === 'NEUTRAL');
  // Ambiguous or missing brand: never select an arbitrary branded asset.
  if (branded.length === 1) return branded[0];
  if (neutral.length === 1) return neutral[0];
  // Category-specific fallback only when independently identified. If the
  // helicopter artwork is missing, omit art rather than show a passenger jet.
  if (positivelyIdentifiedHelicopter(a)) {
    const helicopter = approved.filter(asset => asset.id === 'generic-helicopter' &&
      asset.families?.includes('helicopter') && (!asset.brandCode || asset.brandCode === 'NEUTRAL'));
    return helicopter.length === 1 ? helicopter[0] : undefined;
  }
  // Preserve original A380 model-name fallback only in absence of a type code.
  if (!type && /^Airbus A380(?:[-\s]|$)/i.test(aircraftName(a))) {
    const a380 = approved.find(asset => asset.id === 'airbus-a380-800' && !asset.brandCode);
    if (a380) return a380;
  }
  return approved.find(asset => asset.id === 'generic-narrow-body' && !asset.brandCode);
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
