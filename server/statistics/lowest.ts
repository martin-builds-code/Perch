import { liveAirlineEvidence, flightCallsign } from '../../src/airlineEvidence.js';
import { aircraftAirline, artworkGroup } from '../../src/artwork.js';
import type { ArtworkManifest } from '../../src/artwork.js';
import type { Snapshot } from '../../src/liveTypes.js';

const groundFt = 50 / 0.3048;

export function lowestOverhead(snapshot: Snapshot, manifest: ArtworkManifest) {
  let best: { observed:string; height_ft:number; basis:'geometric'|'barometric';
    flight:string|null; aircraft_type:string|null; operator:string|null; distance_km:number } | null = null;
  for (const a of snapshot.aircraft) {
    if (a.onGround === true || !a.validity.position || !a.validity.timestamp ||
        a.positionTimeMs === null || !Number.isFinite(a.positionTimeMs) ||
        a.positionTimeMs > snapshot.providerTimeMs || a.positionTimeMs <= snapshot.providerTimeMs - 120_000 ||
        a.distanceKm === null || !Number.isFinite(a.distanceKm) || a.distanceKm < 0 || a.distanceKm > 0.75) continue;
    const valid = (value: number | null): value is number =>
      value !== null && Number.isFinite(value) && value > groundFt && value <= 60_000;
    const geometric = valid(a.geometricAltitudeFt);
    const altitude = geometric ? a.geometricAltitudeFt! : a.barometricAltitudeFt;
    if (!valid(altitude)) continue;
    const height = altitude - groundFt;
    if (best && height >= best.height_ft) continue;
    const aircraft = { ...liveAirlineEvidence(a), id:a.id, manufacturer:null, model:null, operator:null,
      altitudeFt:null, distanceKm:a.distanceKm, origin:null, destination:null, direction:null };
    const operator = aircraftAirline(aircraft, manifest);
    best = {
      observed:new Date(a.positionTimeMs).toISOString(), height_ft:height,
      basis:geometric ? 'geometric' : 'barometric', flight:flightCallsign(a) || null,
      aircraft_type:artworkGroup(aircraft, manifest)?.type ?? null,
      operator:operator.actualOperator ?? operator.label, distance_km:a.distanceKm,
    };
  }
  return best;
}
