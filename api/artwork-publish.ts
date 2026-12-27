import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { artworkPreview, artworkStorage, cleanupArtwork, invalidateCatalogue, manageArtwork, PublisherAccessRevoked } from '../server/art003/backend.js';
import { brandCode, json, label, matches, privateResponse, readJson, revision, uuid, visualType } from '../server/art003/request.js';
import { productionPublicationEnabled } from '../server/art003/identity.js';
import { publishPair } from '../server/art003/publication.js';
import { readPlacement, verifyVariants } from '../server/art003/upload.js';

function publisher(req: IncomingMessage) {
  const digest=process.env.AERO_ART003_PUBLISHER_SHA256;
  const expiry=process.env.AERO_ART003_PUBLISHER_UNTIL;
  if ((productionPublicationEnabled() || expiry!==undefined) && !(Date.parse(expiry??'')>Date.now())) return false;
  const bearer=/^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization??'')?.[1];
  if (matches(digest,/^[a-f0-9]{64}$/) && bearer &&
    timingSafeEqual(createHash('sha256').update(bearer).digest(),Buffer.from(digest,'hex'))) return digest;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  privateResponse(res);
  if ((!artworkPreview() && !productionPublicationEnabled()) || req.url?.includes('?') || !['GET','POST'].includes(req.method??''))
    return json(res,404,{error:'not-found'});
  const digest=publisher(req);
  if (!digest) return json(res,401,{error:'publisher-required'});
  const manage=productionPublicationEnabled()?
    (operation: string, data?: Record<string,unknown>)=>manageArtwork(operation,data,digest):manageArtwork;
  function failure(error: unknown) {
    if (error instanceof PublisherAccessRevoked) return json(res,401,{error:'publisher-required'});
    return json(res,503,{error:'artwork-unavailable'});
  }
  if (req.method==='GET') {
    try { return json(res,200,await manage('queue')); }
    catch (error) { return failure(error); }
  }
  if (productionPublicationEnabled()) {
    try { await manage('health'); }
    catch (error) { return failure(error); }
  }
  let data: Record<string,unknown>;
  try { data=await readJson(req,2_820_000); }
  catch { return json(res,400,{error:'invalid-request'}); }
  if (data.action==='cleanup') {
    try {return json(res,200,await cleanupArtwork(manage));}
    catch (error) {return failure(error);}
  }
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
    let geometry: Awaited<ReturnType<typeof verifyVariants>>;
    try { geometry=await verifyVariants(data); }
    catch { return json(res,400,{error:'invalid-image-pair'}); }
    try {
      const result=await publishPair({claim,type,brand,revision:Number(data.revision),manufacturer,model,provenance,
        geometry:{...geometry,placement:{regular,compact}}},
        {bytes:Buffer.from(String(data.png),'base64'),checksum:String(data.pngSha256)},
        {bytes:Buffer.from(String(data.webp),'base64'),checksum:String(data.webpSha256)},
        manage,artworkStorage().ensure);
      if (result.error) return json(res,409,result);
      if (!result.duplicate) invalidateCatalogue();
      return json(res,200,result);
    } catch (error) { return failure(error); }
  } else if (action!=='start' && action!=='inspect') {
    return json(res,400,{error:'unsupported-operation'});
  }
  try {
    const result=await manage(action,data);
    if (result.error) return json(res,409,result);
    json(res,200,result);
  } catch (error) { failure(error); }
}
