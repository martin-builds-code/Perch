import { waitUntil } from '@vercel/functions';
import { readCatalogue, recordDemand } from './backend.js';
import { missingArtwork } from './demand.js';
import { parseDynamicCatalogue } from '../../src/dynamicArtwork.js';
import type { ArtworkManifest } from '../../src/artwork.js';
import type { Snapshot } from '../../src/liveTypes.js';

let lastCatalogue: { version: number; manifest: ArtworkManifest } | undefined;
let nextAttempt = 0;

async function capture(snapshot: Snapshot) {
  if (!snapshot.aircraft.length || Date.now()<nextAttempt) return;
  try {
    const data=await readCatalogue(lastCatalogue?.version);
    if (data.entries) {
      const manifest=parseDynamicCatalogue(data);
      if (!manifest) throw Error('catalogue-invalid');
      lastCatalogue={version:data.version,manifest};
    }
    if (!lastCatalogue || lastCatalogue.version!==data.version) return;
    const batch=missingArtwork(snapshot,lastCatalogue.manifest,Date.now());
    for(let i=0;i<batch.length;i+=256) await recordDemand(batch.slice(i,i+256));
  } catch {
    // An artwork outage never touches positional responses or provider budgets.
    nextAttempt=Date.now()+60_000;
  }
}

export function queueArtworkCapture(snapshot: Snapshot) {
  waitUntil(capture(snapshot));
}
