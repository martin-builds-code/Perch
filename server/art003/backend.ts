import { storageBridge, storageGateway } from './storage.js';
import { isolatedStage3Preview } from '../previewIdentity.js';

const url = 'https://rdakkpujsycvvhyxrhvc.supabase.co';
export const catalogueLimit = 2 * 1024 * 1024;
const maxAge = 12_000;

export function artworkPreview(env = process.env) {
  return isolatedStage3Preview(env) && env.VERCEL_GIT_COMMIT_REF === 'aero-art-003a' &&
    env.AERO_ART003_URL === url && /^sb_publishable_[A-Za-z0-9_-]+$/.test(env.AERO_ART003_KEY ?? '');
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
export function invalidateCatalogue() { cache = undefined; }

export async function manageArtwork(operation: string, data: Record<string, unknown> = {}) {
  const capability = storageGateway();
  if (!artworkPreview() || !/^[a-f0-9]{64}$/.test(capability)) throw Error('artwork-unavailable');
  const {bytes} = await body(url+'/rest/v1/rpc/art003_manage', {
    method:'POST', headers:{apikey:process.env.AERO_ART003_KEY!, 'Content-Type':'application/json'},
    body:JSON.stringify({capability, operation, data}),
  }, 2*1024*1024);
  return JSON.parse(bytes.toString('utf8'));
}
type CatalogueEntry = {version: number; [key: string]: unknown};
let cache: {expires:number; value: CatalogueEntry} | undefined;
export async function readCatalogue(known=0): Promise<CatalogueEntry> {
  if (cache && Date.now()<cache.expires && cache.value.version>=known) {
    return cache.value.version===known?{version:known}:cache.value;
  }
  const {bytes}=await body(url+'/rest/v1/rpc/art003_catalogue_v2',{
    method:'POST',headers:{apikey:process.env.AERO_ART003_KEY!, 'Content-Type':'application/json'},
    body:JSON.stringify({known}),
  },catalogueLimit);
  const value=JSON.parse(bytes.toString('utf8')) as CatalogueEntry;
  if (!Number.isSafeInteger(value.version) || value.version<1 ||
      (value.version!==known && !Array.isArray(value.entries))) throw Error('catalogue-invalid');
  if (Array.isArray(value.entries)) cache={expires:Date.now()+maxAge,value};
  return value;
}
export function artworkStorage() {
  if (!artworkPreview()) throw Error('storage-unavailable');
  return storageBridge(url,process.env.AERO_ART003_KEY!,storageGateway());
}
export async function readArtworkObject(path: string) {
  return artworkStorage().read(path);
}
export async function cleanupArtwork() {
  const objects=await manageArtwork('cleanup') as {digest:string;png:string;webp:string}[];
  const storage=artworkStorage();
  let removed=0;
  const batch=objects.slice(0,3);
  for(const entry of batch) {
    try {
      await storage.remove([entry.png,entry.webp]);
      const result=await manageArtwork('cleanup-complete',{digest:entry.digest});
      if(result.ok) removed++;
    } catch { /* A retired staging entry remains eligible for cleanup retry. */ }
  }
  return {eligible:objects.length,attempted:batch.length,removed};
}
