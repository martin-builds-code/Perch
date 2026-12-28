import type { Aircraft } from './simulation.js';

// Maintained local subset of ICAO designator assignments. See docs/art003/IDENTITY.md.
const airlines: Readonly<Record<string, readonly [string, string]>> = {
  BOX: ['AeroLogic', 'BOX'], TOM: ['TUI', 'TOM'],
  SHT: ['British Airways', 'SHT'], BAW: ['British Airways', 'SHT'],
  EZY: ['easyJet', 'EZY'], EJU: ['easyJet', 'EZY'], EZS: ['easyJet', 'EZY'],
  RYR: ['Ryanair', 'RYR'], RUK: ['Ryanair', 'RYR'], MAY: ['Ryanair', 'RYR'],
  LDA: ['Lauda Europe', 'LDA'], EXS: ['Jet2', 'EXS'], LOG: ['Loganair', 'LOG'],
  EIN: ['Aer Lingus', 'EIN'], EUK: ['Aer Lingus', 'EIN'],
  EAI: ['Aer Lingus Regional', 'EAI'], EAG: ['Aer Lingus Regional', 'EAI'],
  UKP: ['NPAS', 'UKP'], NWAA: ['North West Air Ambulance', 'NWAA'],
  VIR: ['Virgin Atlantic', 'VIR'],
};

const names: Readonly<Record<string, string>> = {
  MAY: 'Malta Air', EAI: 'Emerald Airlines', EAG: 'Emerald Airlines UK',
  TOM: 'TUI Airways', RUK: 'Ryanair UK', EJU: 'easyJet Europe',
  EZS: 'easyJet Switzerland', EUK: 'Aer Lingus UK',
};

export function resolveAirlineIdentity(a: Aircraft, approvedLivery?: string) {
  const callsign = a.callsign?.trim().toUpperCase() ?? '';
  const type = a.typeCode?.trim().toUpperCase() ?? '';
  const prefix = callsign === a.registration?.trim().toUpperCase() ? undefined :
    /^([A-Z]{3})[0-9][A-Z0-9]{0,4}$/.exec(callsign)?.[1];
  const current = a.artworkIdentity?.currentOperatorCode?.trim().toUpperCase();
  const lookup = (code?: string) => code && Object.prototype.hasOwnProperty.call(airlines, code) ? airlines[code] : undefined;
  const observed = lookup(current);
  const inferred = prefix==='MAY' ? undefined : lookup(prefix);
  const regional = type==='AT76' && ['EIN','EUK'].includes(current ?? prefix ?? '');
  const lauda = type === 'A320' && (prefix === 'RYR' || prefix === 'RUK') && (!current || current === 'LDA');
  const eligible = (brand?: string) => {
    switch (brand) {
      case 'RYR': return /^B(?:73[6-9]|3[789]M)$/.test(type);
      case 'EIN': return false;
      case 'EAI': return type === 'AT76';
      case 'UKP': return type === 'EC35' || type === 'H135';
      case 'NWAA': return (type === 'EC35' || type === 'H135') && approvedLivery === 'NWAA';
      default: return Boolean(brand);
    }
  };
  const picked = lauda ? airlines.LDA : regional ? airlines.EAI : approvedLivery ? lookup(approvedLivery) ?? observed ?? inferred : observed ?? inferred;
  const scopedInference = !current && ['EAI','UKP','NWAA'].includes(picked?.[1] ?? '') && !eligible(picked?.[1]);
  const supplied = a.operator?.trim();
  const label = current ? observed?.[0] ?? supplied : lauda ? picked?.[0] : supplied || (scopedInference ? null : picked?.[0]);
  const conflict = observed && inferred && observed[1] !== inferred[1] && !lauda;
  const brand = approvedLivery ?? picked?.[1];
  return {
    actualOperator: current ? names[current] ?? observed?.[0] ?? current : null,
    label: label?.trim() || null,
    livery: !a.artworkIdentity?.incompatibleLivery && !conflict && (!current || observed) && eligible(brand) ? brand! : null,
    basis: current ? 'current-operator' : lauda ? 'type-scoped-callsign' : approvedLivery ? 'owner-approved-identifier' : inferred && !scopedInference ? 'callsign' : a.operator ? 'enriched-association' : null,
  };
}
