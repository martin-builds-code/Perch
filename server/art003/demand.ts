import type { ArtworkManifest } from '../../src/artwork.js';
import { resolveCatalogueArtwork } from '../../src/artwork.js';
import type { Snapshot } from '../../src/liveTypes.js';
import type { Aircraft } from '../../src/simulation.js';

export interface DemandObservation { t: string; b: string; h: string }

// Consume the complete trusted snapshot after the existing geographic filter.
// No client path invokes this function and the Preview collector stays off.
export function missingArtwork(snapshot: Snapshot, manifest: ArtworkManifest, now: number) {
  const rows = new Map<string, DemandObservation>();
  for (const a of snapshot.aircraft) {
    const h = a.id.trim().toLowerCase();
    if (!/^[0-9a-f]{6}$/.test(h) || a.onGround === true || !a.validity.position ||
        !a.validity.timestamp || a.positionTimeMs === null ||
        a.positionTimeMs > now || now-a.positionTimeMs >= 120_000) continue;
    const { group, branded, neutral } = resolveCatalogueArtwork({
      id: h, typeCode: a.typeCode, callsign: a.callsign,
      manufacturer: null, model: null, operator: null, altitudeFt: null,
      distanceKm: null, origin: null, destination: null, registration: a.registration, direction: null,
    } satisfies Aircraft, manifest);
    if (!group || branded || (!group.brand && neutral)) continue;
    const t = group.family, b = group.brand ?? 'NEUTRAL';
    rows.set(t+':'+b+':'+h, { t, b, h });
  }
  return [...rows.values()];
}
