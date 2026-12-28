import reference from './data/airline-designators.json' with { type:'json' };
import { callsignDesignator } from '../src/airlineEvidence.js';
import type { LiveAircraft } from '../src/liveTypes.js';

const assignments: Readonly<Record<string, string>> = reference;

export function airlineEvidenceFor(a: Pick<LiveAircraft,'callsign'|'registration'|'artworkIdentity'>) {
  const assignment = (code?: string) =>
    code && Object.prototype.hasOwnProperty.call(assignments,code) ? {code,name:assignments[code]} : undefined;
  const callsign = assignment(callsignDesignator(a));
  const operator = assignment(a.artworkIdentity?.currentOperatorCode?.trim().toUpperCase());
  return callsign || operator ? {callsign,operator} : undefined;
}
