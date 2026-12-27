import { createHash } from 'node:crypto';
import { artworkObjectPath } from '../../src/artworkPath.js';

export const deliveryBucket = 'aero-art003-delivery';
const fixtureBucket = 'aero-art003';
const fixture = /^r1\/A35K\/VIR\/virgin-fixture\.(png|webp)$/;
const managed = /^r[1-9][0-9]{0,8}\/[A-Z][A-Z0-9]{1,3}\/(?:[A-Z]{3}|NWAA|NEUTRAL|AIRBUS)\/[a-f0-9]{48}\.(png|webp)$/;
const sizeLimit = 1_572_864;

export function storageGateway() {
  const capability=process.env.AERO_ART003C_GATEWAY;
  if (!capability || !/^[a-f0-9]{64}$/.test(capability)) throw Error('storage-unavailable');
  return capability;
}
export function sha256(bytes: Buffer | string) {
  return createHash('sha256').update(bytes).digest('hex');
}
function mimeFor(path: string) { return path.endsWith('.webp') ? 'image/webp' : 'image/png'; }

export function storageBridge(origin: string, key: string, capability: string, fetcher = fetch, writeToken?: () => Promise<string>) {
  const base=origin+'/storage/v1/object';
  function call(path: string, options: RequestInit, staging: boolean) {
    return fetcher(base+path, {
      ...options, redirect:'error', signal:AbortSignal.timeout(5000),
      headers:{apikey:key,'x-art003-gateway':capability,
        ...(staging?{'x-art003-mode':'staging'}:{}),...options.headers},
    });
  }
  async function read(path: string, staging=false) {
    if (!artworkObjectPath.test(path) || (!managed.test(path) && !fixture.test(path))) throw Error('artwork-path');
    const bucket=fixture.test(path)?fixtureBucket:deliveryBucket;
    const result=await call('/authenticated/'+bucket+'/'+path,{},staging);
    const mime=mimeFor(path);
    if (!result.ok || result.headers.get('content-type')!==mime ||
        Number(result.headers.get('content-length'))>sizeLimit || !result.body) throw Error('storage-read');
    const parts: Uint8Array[]=[];
    let count=0;
    const reader=result.body.getReader();
    try {
      for (;;) {
        const part=await reader.read();
        if(part.done) break;
        count+=part.value.byteLength;
        if(count>sizeLimit) throw Error('storage-size');
        parts.push(part.value);
      }
    } finally { await reader.cancel().catch(()=>undefined); }
    return {bytes:Buffer.concat(parts),mime};
  }
  async function mutationHeaders(): Promise<Record<string,string>> {
    return writeToken ? {Authorization:'Bearer '+await writeToken()} : {};
  }
  async function ensure(path: string, bytes: Buffer, checksum: string) {
    if (!managed.test(path)) throw Error('artwork-path');
    // An immutable upload can race with the same retry. Verify bytes rather
    // than trusting a duplicate response or allowing an upsert.
    const authorization=await mutationHeaders();
    try {
      const upload=await call('/'+deliveryBucket+'/'+path,{
        method:'POST',headers:{'Content-Type':mimeFor(path),'x-upsert':'false','cache-control':'86400',...authorization},
        body:new Blob([new Uint8Array(bytes)]),
      },true);
      await upload.body?.cancel();
    } catch {
      // The operation may have reached Storage before the HTTP reply was lost.
    }
    const uploaded=await read(path,true);
    if (sha256(uploaded.bytes)!==checksum) throw Error('storage-checksum');
  }
  async function remove(paths: readonly string[]) {
    if (paths.length!==2 || !paths.every(path=>managed.test(path))) throw Error('artwork-path');
    const response=await call('/'+deliveryBucket,{
      method:'DELETE',headers:{'Content-Type':'application/json',...(await mutationHeaders())},body:JSON.stringify({prefixes:paths}),
    },true);
    await response.body?.cancel();
    if (!response.ok) throw Error('storage-cleanup');
  }
  return {read,ensure,remove};
}
