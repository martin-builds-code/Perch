import { liveAirlineEvidence } from '../../src/airlineEvidence.js';
import type { ArtworkManifest } from '../../src/artwork.js';
import { aircraftAirline, resolveCatalogueArtwork } from '../../src/artwork.js';
import type { Snapshot } from '../../src/liveTypes.js';
import type { Aircraft } from '../../src/simulation.js';

export interface DemandObservation {
  t: string; b: string; h: string;
  evidence: {at: string; callsign: string | null; type: string; model: string | null;
    identifier: string; operator: string | null; basis: string | null};
}

// Consume the complete trusted snapshot after the existing geographic filter.
// No client path invokes this function and the Preview collector stays off.
export function missingArtwork(snapshot: Snapshot, manifest: ArtworkManifest, now: number) {
  const rows = new Map<string, DemandObservation>();
  for (const a of snapshot.aircraft) {
    const h = a.id.trim().toLowerCase();
    if (!/^[0-9a-f]{6}$/.test(h) || a.onGround === true || !a.validity.position ||
        !a.validity.timestamp || a.positionTimeMs === null ||
        a.positionTimeMs > now || now-a.positionTimeMs >= 120_000) continue;
    const aircraft = {
      id: h, ...liveAirlineEvidence(a),
      manufacturer: null, model: null, operator: null, altitudeFt: null,
      distanceKm: null, origin: null, destination: null, direction: null,
    } satisfies Aircraft;
    const { group, branded, neutral } = resolveCatalogueArtwork(aircraft, manifest);
    if (!group || branded || (!group.brand && neutral)) continue;
    const t = group.family, b = group.brand ?? 'NEUTRAL';
    const airline=aircraftAirline(aircraft,manifest);
    const clean=(field: string | null, n: number) => field?.replace(/[\p{Cc}\p{Cf}]/gu,'').trim().slice(0,n) || null;
    rows.set(t+':'+b+':'+h, {t,b,h,evidence:{at:new Date(a.positionTimeMs).toISOString(),
      callsign:clean(a.callsign,8),type:group.type,model:clean(a.description,80),
      identifier:clean(a.registration,24) ?? h,operator:clean(airline.actualOperator ?? airline.label,80),basis:airline.basis}});
  }
  return [...rows.values()];
}
