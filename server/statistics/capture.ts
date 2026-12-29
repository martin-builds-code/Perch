import { waitUntil } from '@vercel/functions';
import { readCatalogue } from '../art003/backend.js';
import { catalogueManifest } from '../../src/catalogueManifest.js';
import { parseDynamicCatalogue } from '../../src/dynamicArtwork.js';
import type { Snapshot } from '../../src/liveTypes.js';
import type { ArtworkManifest } from '../../src/artwork.js';
import { lowestOverhead } from './lowest.js';
import { statisticsRows } from './snapshot.js';

import { rpc } from './backend.js';
import type { settings } from './backend.js';

let retryAt = 0;
export function queueStatistics(snapshot: Snapshot, config: NonNullable<ReturnType<typeof settings>>) {
  if (Date.now() < retryAt || !Number.isFinite(snapshot.providerTimeMs) ||
      snapshot.providerTimeMs <= snapshot.fetchedAtMs - 120_000 || snapshot.providerTimeMs > snapshot.fetchedAtMs) return;
  waitUntil((async () => {
    let manifest: ArtworkManifest = catalogueManifest;
    if (process.env.VITE_AERO_ART003_PRODUCTION === 'true') {
      try {
        manifest = parseDynamicCatalogue(await readCatalogue()) ?? catalogueManifest;
      } catch { /* Same bundled fallback used by the aircraft view. */ }
    }
    return rpc(config, config.lowestRecord ? 'ingest_lowest' : 'ingest', {
      ...(config.lowestRecord ? { p_lowest: lowestOverhead(snapshot, manifest) } : {}),
      p_snapshot: new Date(snapshot.providerTimeMs).toISOString(),
      p_batch: statisticsRows(snapshot, manifest, config.dedup, config.location, config.horizontalRecord),
    }).catch(() => { retryAt = Date.now() + 60_000; });
  })().catch(() => { retryAt = Date.now() + 60_000; }));
}
