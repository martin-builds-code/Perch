export interface AirlineEvidence {
  callsign?: { code: string; name: string };
  operator?: { code: string; name: string };
}

export interface ArtworkIdentityEvidence {
  currentOperatorCode?: string;
  incompatibleLivery?: boolean;
}

type FlightIdentifiers = { callsign: string | null; registration: string | null };

export function flightCallsign({callsign,registration}: FlightIdentifiers): string {
  const flight = callsign?.trim().toUpperCase() ?? '';
  const registrationKey = registration?.trim().toUpperCase().replace(/[ -]/g,'');
  return /^[A-Z][A-Z0-9]{2,7}$/.test(flight) && flight!==registrationKey ? flight : '';
}

export function callsignDesignator(a: FlightIdentifiers): string | undefined {
  // Flight IDs have up to eight characters in ADS-B. Use a numeric start to
  // the flight suffix and allow subsequent letters and digits, including zeros.
  return /^([A-Z]{3})[0-9][A-Z0-9]{0,4}$/.exec(flightCallsign(a))?.[1];
}

export function evidenceName(value: AirlineEvidence['callsign'], code?: string) {
  if (!code || !/^[A-Z]{3}$/.test(code) || value?.code!==code) return undefined;
  const name=value.name;
  return typeof name==='string' && name.trim()===name && name.length>0 && name.length<=120 &&
    !/[\p{Cc}\p{Cf}]/u.test(name) ? name : undefined;
}

// The provider projection is shared by scene presentation and demand capture.
// HexDB's supplementary aircraft owner association is applied after this step.
export function liveAirlineEvidence(a: FlightIdentifiers & {
  typeCode: string | null;
  airlineEvidence?: AirlineEvidence;
  artworkIdentity?: ArtworkIdentityEvidence;
}) {
  return {
    callsign:a.callsign,
    registration:a.registration,
    typeCode:a.typeCode,
    airlineEvidence:a.airlineEvidence,
    artworkIdentity:a.artworkIdentity,
  };
}
