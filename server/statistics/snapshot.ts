import { createHmac } from 'node:crypto';
import { aircraftAirline, resolveCatalogueArtwork } from '../../src/artwork.js';
import type { ArtworkManifest } from '../../src/artwork.js';
import { liveAirlineEvidence } from '../../src/airlineEvidence.js';
import { EXPIRE_AGE_MS } from '../../src/liveTypes.js';
import type { Snapshot } from '../../src/liveTypes.js';
import type { Aircraft } from '../../src/simulation.js';
import { artworkOutcomes, typeReference } from '../../src/statisticsData.js';

const altitude = (feet: number | null) =>
  feet !== null && Number.isFinite(feet) && feet >= -1500 && feet <= 60_000 ? feet : null;

export function statisticsRows(snapshot: Snapshot, manifest: ArtworkManifest, secret: string, location: string, horizontalRecord = false) {
  const at = snapshot.providerTimeMs;
  return snapshot.aircraft.flatMap(a => {
    const observed = a.positionTimeMs;
    const id = a.id.trim().toLowerCase();
    if (a.onGround === true || !a.validity.position || !a.validity.timestamp ||
        !/^~?[0-9a-f]{6}$/.test(id) || observed === null || !Number.isFinite(observed) ||
        observed > at || at - observed >= EXPIRE_AGE_MS ||
        a.distanceKm === null || !Number.isFinite(a.distanceKm) || a.distanceKm < 0 || a.distanceKm > 15) return [];
    const barometric = altitude(a.barometricAltitudeFt), geometric = altitude(a.geometricAltitudeFt);
    const aircraft: Aircraft = {
      ...liveAirlineEvidence(a), id,
      manufacturer: null, model: a.description, operator: null,
      altitudeFt: barometric, distanceKm: a.distanceKm, origin: null, destination: null, direction: null,
    };
    const type = a.typeCode?.trim().toUpperCase() ?? '';
    const aircraft_type = /^[A-Z][A-Z0-9]{1,3}$/.test(type) && !['ZZZZ', 'UNKN', 'NONE'].includes(type) ? type : 'Unknown';
    const identity = aircraftAirline(aircraft, manifest);
    const selected = resolveCatalogueArtwork(aircraft, manifest);
    const artwork = selected.branded ? artworkOutcomes[0]
      : selected.asset && !selected.asset.id.startsWith('generic-') ? artworkOutcomes[1]
      : selected.asset ? artworkOutcomes[2] : artworkOutcomes[3];
    return [{
      token: createHmac('sha256', secret).update(location + ':' + id).digest('hex'),
      observed: new Date(observed).toISOString(),
      aircraft_type,
      operator: identity.actualOperator ?? identity.label ?? 'Unknown',
      manufacturer: typeReference(aircraft_type)?.[0] ?? 'Unknown',
      artwork, barometric, geometric,
      km: horizontalRecord && (a.onGround === false || geometric !== null) ? a.distanceKm : null,
    }];
  });
}
