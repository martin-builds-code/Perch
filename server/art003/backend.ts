import { artworkObjectPath } from '../../src/artworkPath.js';
import { isolatedStage3Preview } from '../previewIdentity.js';

const url = 'https://rdakkpujsycvvhyxrhvc.supabase.co';
export const catalogueLimit = 512 * 1024;
const imageLimit = 1572864;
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
let cache: {expires:number; value: unknown} | undefined;
let pending: Promise<unknown> | undefined;
export function readCatalogue() {
  if (cache && Date.now()<cache.expires) return Promise.resolve(cache.value);
  if (pending) return pending;
  pending = body(url+'/rest/v1/rpc/art003_catalogue',{
    method:'POST',headers:{apikey:process.env.AERO_ART003_KEY!, 'Content-Type':'application/json'},body:'{}',
  },catalogueLimit).then(({bytes})=>{
    const value = JSON.parse(bytes.toString('utf8'));
    cache = {expires:Date.now()+maxAge,value};
    return value;
  }).finally(()=>{pending=undefined;});
  return pending;
}
export async function readArtworkObject(path: string) {
  if (!artworkObjectPath.test(path)) throw new Error('artwork-path');
  const r = await body(url+'/storage/v1/object/public/aero-art003/'+path,{},imageLimit);
  const mime = path.endsWith('.webp') ? 'image/webp' : 'image/png';
  if (r.contentType !== mime) throw new Error('artwork-format');
  return {...r,mime};
}
