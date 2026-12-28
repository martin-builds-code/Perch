import type { Aircraft } from './simulation.js';
import { callsignDesignator, evidenceName } from './airlineEvidence.js';
import brandRules from './artwork/airline-brand-rules.json' with { type:'json' };

type Identity = {label:string; brand:string; entity:string};
const legacy: Readonly<Record<string, readonly string[]>> = brandRules.legacy;
const preferred: Readonly<Record<string,string>> = brandRules.preferredLabels;
const own = <T,>(record: Readonly<Record<string,T>>, code: string): T | undefined =>
  Object.prototype.hasOwnProperty.call(record,code) ? record[code] : undefined;

function known(code?: string, source?: string): Identity | undefined {
  if (!code) return;
  const rule = own(legacy,code);
  if (rule) return {label:rule[0],brand:rule[1],entity:rule[2] ?? source ?? rule[0]};
  if (source) return {label:own(preferred,code) ?? source,brand:code,entity:source};
}

function compatibleBrand(brand: string | undefined,type: string,approvedLivery?: string) {
  switch (brand) {
    case 'RYR': return /^B(?:73[6-9]|3[789]M)$/.test(type);
    case 'EIN': return false;
    case 'EAI': return type==='AT76';
    case 'HLE': return false; // Shared HEMS designator does not establish a livery.
    case 'UKP': return type==='EC35' || type==='H135';
    case 'NWAA': return (type==='EC35' || type==='H135') && approvedLivery==='NWAA';
    default: return Boolean(brand && /^[A-Z]{3}$/.test(brand));
  }
}

export function resolveAirlineIdentity(a: Aircraft, approvedLivery?: string) {
  const type = a.typeCode?.trim().toUpperCase() ?? '';
  const prefix = callsignDesignator(a);
  const current = a.artworkIdentity?.currentOperatorCode?.trim().toUpperCase();
  const observed = known(current,evidenceName(a.airlineEvidence?.operator,current));
  const inferred = known(prefix,evidenceName(a.airlineEvidence?.callsign,prefix));
  const regional = type==='AT76' && ['EIN','EUK'].includes(current ?? prefix ?? '');
  const lauda = type==='A320' && (prefix==='RYR' || prefix==='RUK') && (!current || current==='LDA');
  const scoped = lauda ? known('LDA') : regional ? known('EAI') : known(approvedLivery);
  const chosen = current && !observed ? undefined : scoped ?? observed ?? inferred;
  const brand = approvedLivery ?? chosen?.brand;
  const compatible = compatibleBrand(brand,type,approvedLivery);
  const scopedLabels = ['EAI','UKP','NWAA'];
  const inferredLabel = !current && brand && scopedLabels.includes(brand) && !compatible
    ? undefined : chosen?.label;
  const supplied = a.operator?.trim() || undefined;
  const conflict = Boolean(observed && inferred && observed.brand!==inferred.brand && !lauda && !approvedLivery);
  // Preserve supported presentation labels from direct callers. HexDB labels
  // are aircraft-owner associations and can only fill a missing display label.
  const trustedLabel = a.operatorSource==='hexdb-association' ? undefined : supplied;
  const label = current ? inferredLabel ?? supplied : scoped ? inferredLabel ?? supplied
    : trustedLabel ?? (prefix==='MAY' ? inferred?.entity : inferredLabel) ?? supplied;
  const basis = current ? 'current-operator' : lauda ? 'type-scoped-callsign' : approvedLivery
    ? 'owner-approved-identifier' : trustedLabel ? 'supplied-label' : inferredLabel
      ? 'callsign' : supplied ? 'enriched-association' : null;
  const livery = !a.artworkIdentity?.incompatibleLivery && !conflict && (!current || Boolean(observed)) &&
    (prefix!=='MAY' || Boolean(current)) && compatible ? brand ?? null : null;
  return { actualOperator: observed?.entity ?? null, label:label ?? null, livery, basis };
}
