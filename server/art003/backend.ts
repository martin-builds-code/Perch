import type { DemandObservation } from './demand.js';
import { storageBridge, storageGateway } from './storage.js';
import { artworkEnabled, artworkProduction } from './identity.js';
import { productionStorageToken } from './storageWriter.js';

export const catalogueLimit = 2 * 1024 * 1024;
const maxAge = 12_000;

export { artworkEnabled, artworkPreview } from './identity.js';
function artworkEndpoint() {
  if (!artworkEnabled()) throw Error('artwork-unavailable');
  return process.env.AERO_ART003_URL!;
}
async function body(url: string, init: RequestInit, limit: number) {
  const response = await fetch(url, {...init, signal:AbortSignal.timeout(2500), redirect:'error'});
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit)
    throw new Error('artwork-unavailable');
  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const r = await reader.read();
      if (r.done) break;
      if ((bytes += r.value.byteLength)>limit) throw new Error('artwork-size');
      parts.push(r.value);
    }
  } finally {
    await reader.cancel().catch(()=>undefined);
  }
  return { bytes:Buffer.concat(parts), contentType:response.headers.get('content-type') };
}
export function invalidateCatalogue() { cache = undefined; refresh = undefined; }

export class PublisherAccessRevoked extends Error {}

export async function ownerRequests(fulfilled: boolean, page: number) {
  const {bytes}=await body(artworkEndpoint()+'/rest/v1/rpc/art003_owner_requests', {
    method:'POST', headers:{apikey:process.env.AERO_ART003_KEY!, 'Content-Type':'application/json'},
    body:JSON.stringify({capability:storageGateway(), fulfilled, page}),
  }, 64*1024);
  return JSON.parse(bytes.toString('utf8'));
}

export async function manageArtwork(operation: string, data: Record<string, unknown> = {}, publisherDigest?: string) {
  const capability = storageGateway();
  const url=artworkEndpoint();
  const procedure=publisherDigest===undefined?'art003_manage':'art003_publish_control';
  const {bytes} = await body(url+'/rest/v1/rpc/'+procedure, {
    method:'POST', headers:{apikey:process.env.AERO_ART003_KEY!, 'Content-Type':'application/json'},
    body:JSON.stringify({capability, operation, data, ...(publisherDigest===undefined?{}:{publisher_digest:publisherDigest})}),
  }, 2*1024*1024);
  const result=JSON.parse(bytes.toString('utf8'));
  if (publisherDigest!==undefined && result?.error==='publisher-required') throw new PublisherAccessRevoked();
  return result;
}
type CatalogueEntry = {version: number; [key: string]: unknown};
let cache: {expires:number; value: CatalogueEntry} | undefined;
let refresh: Promise<CatalogueEntry> | undefined;
export async function readCatalogue(known=0): Promise<CatalogueEntry> {
  if (!cache || Date.now()>=cache.expires || cache.value.version<known) {
    if (!refresh) {
      const previous=cache?.value;
      const request=(async () => {
        const {bytes}=await body(artworkEndpoint()+'/rest/v1/rpc/art003_catalogue_v2',{
          method:'POST',headers:{apikey:process.env.AERO_ART003_KEY!, 'Content-Type':'application/json'},
          body:JSON.stringify({known:previous?.version ?? 0}),
        },catalogueLimit);
        const value=JSON.parse(bytes.toString('utf8')) as CatalogueEntry;
        if (!Number.isSafeInteger(value.version) || value.version<1) throw Error('catalogue-invalid');
        if (Array.isArray(value.entries)) return value;
        if (previous && value.version===previous.version) return previous;
        throw Error('catalogue-invalid');
      })();
      refresh=request;
    }
    const request=refresh;
    try {
      const value=await request;
      if (refresh===request) cache={expires:Date.now()+maxAge,value};
      return value.version===known?{version:known}:value;
    } finally {
      if (refresh===request) refresh=undefined;
    }
  }
  return cache.value.version===known?{version:known}:cache.value;
}
export function artworkStorage() {
  return storageBridge(artworkEndpoint(),process.env.AERO_ART003_KEY!,storageGateway(),fetch,
    artworkProduction()?productionStorageToken:undefined);
}
export async function readArtworkObject(path: string) {
  return artworkStorage().read(path);
}
export async function cleanupArtwork(manage=manageArtwork) {
  const objects=await manage('cleanup') as {digest:string;png:string;webp:string}[];
  const storage=artworkStorage();
  let removed=0;
  const batch=objects.slice(0,3);
  for(const entry of batch) {
    try {
      await storage.remove([entry.png,entry.webp]);
      const result=await manage('cleanup-complete',{digest:entry.digest});
      if(result.ok) removed++;
    } catch { /* A retired staging entry remains eligible for cleanup retry. */ }
  }
  return {eligible:objects.length,attempted:batch.length,removed};
}

export async function recordDemand(batch: readonly DemandObservation[]) {
  const capability=process.env.AERO_ART003_CAPTURE_KEY;
  if (!artworkProduction() || !capability || !/^[a-f0-9]{64}$/.test(capability) || !batch.length) return;
  await body(artworkEndpoint()+'/rest/v1/rpc/art003_record',{
    method:'POST',headers:{apikey:process.env.AERO_ART003_KEY!, 'Content-Type':'application/json'},
    body:JSON.stringify({capability,batch}),
  },1024);
}
