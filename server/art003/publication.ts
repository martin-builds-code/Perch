import { sha256 } from './storage.js';

type Result = {ok?: boolean; duplicate?: boolean; error?: string};
type Variant = {bytes: Buffer; checksum: string};
type StageRequest = {
  claim: string; type: string; brand: string; revision: number;
  manufacturer: string; model: string; provenance: string;
  geometry: Record<string, unknown>;
};
export async function publishPair(
  input: StageRequest, png: Variant, webp: Variant,
  manage: (operation: string, data: Record<string,unknown>) => Promise<Result>,
  ensure: (path: string, bytes: Buffer, checksum: string) => Promise<void>,
) {
  // Hash the complete canonical descriptor. An identical retry uses the same
  // object keys. Competing bytes or placement receive distinct object names.
  const pngSha256=png.checksum,webpSha256=webp.checksum;
  const digest=sha256(JSON.stringify({ ...input,pngSha256,webpSha256 }));
  const path='r'+input.revision+'/'+input.type+'/'+input.brand+'/'+digest.slice(0,48);
  const {geometry,...metadata}=input;
  const asset={...geometry,src:path+'.png',webp:path+'.webp',pngSha256,webpSha256};
  const data={...metadata,digest,asset};
  const staged=await manage('stage',data);
  if (staged.error || staged.duplicate) return staged;
  if (!staged.ok) throw Error('stage-unavailable');
  const uploads=await Promise.allSettled([
    ensure(asset.src,png.bytes,pngSha256),
    ensure(asset.webp,webp.bytes,webpSha256),
  ]);
  if (uploads.some(upload=>upload.status==='rejected')) throw Error('storage-pair');
  return manage('activate',data);
}
