import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { artworkPreview, invalidateCatalogue, manageArtwork } from '../server/art003/backend.js';
import { brandCode, json, label, matches, privateResponse, readJson, revision, uuid, visualType } from '../server/art003/request.js';
import { readPlacement, verifyVariants } from '../server/art003/upload.js';

function publisher(req: IncomingMessage) {
  const digest=process.env.AERO_ART003_PUBLISHER_SHA256;
  const bearer=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization??'')?.[1];
  return matches(digest,/^[a-f0-9]{64}$/) && bearer &&
    timingSafeEqual(createHash('sha256').update(bearer).digest(),Buffer.from(digest,'hex'));
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  privateResponse(res);
  if (!artworkPreview() || req.url?.includes('?') || !['GET','POST'].includes(req.method??''))
    return json(res,404,{error:'not-found'});
  if (!publisher(req)) return json(res,401,{error:'publisher-required'});
  if (req.method==='GET') {
    try { return json(res,200,await manageArtwork('queue')); }
    catch { return json(res,503,{error:'artwork-unavailable'}); }
  }
  let data: Record<string,unknown>;
  try { data=await readJson(req,2_820_000); }
  catch { return json(res,400,{error:'invalid-request'}); }
  const {action,claim,run,type,brand,manufacturer,model,provenance}=data;
  if (!matches(claim,uuid)) return json(res,400,{error:'invalid-claim'});
  if (action==='claim') {
    if (!matches(run,uuid)||!matches(type,visualType)||!matches(brand,brandCode))
      return json(res,400,{error:'invalid-group'});
  } else if (action==='release'||action==='fail') {
    if (!label(data.reason,240)) return json(res,400,{error:'reason-required'});
  } else if (action==='publish') {
    if (!matches(type,visualType)||!matches(brand,brandCode)||!revision(data.revision)||
        !label(manufacturer,80)||!label(model,80)||!label(provenance,240))
      return json(res,400,{error:'invalid-metadata'});
    const regular=readPlacement(data.regular);
    const compact=readPlacement(data.compact);
    if (!regular||!compact) return json(res,400,{error:'invalid-placement'});
    try {
      const geometry=await verifyVariants(data);
      const path='r'+data.revision+'/'+type+'/'+brand+'/'+(type+'-'+brand).toLowerCase();
      data.asset={...geometry,placement:{regular,compact},src:path+'.png',webp:path+'.webp',
        pngSha256:data.pngSha256,webpSha256:data.webpSha256};
    } catch { return json(res,400,{error:'invalid-image-pair'}); }
  } else if (action!=='start') {
    return json(res,400,{error:'unsupported-operation'});
  }
  try {
    const result=await manageArtwork(action,data);
    if (result.error) return json(res,409,result);
    if (action==='publish'&&!result.duplicate) invalidateCatalogue();
    json(res,200,result);
  } catch { json(res,503,{error:'artwork-unavailable'}); }
}
