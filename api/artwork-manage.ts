import type { IncomingMessage, ServerResponse } from 'node:http';
import { authorised, sameOrigin } from '../server/auth.js';
import { artworkEnabled, invalidateCatalogue, manageArtwork, ownerRequests } from '../server/art003/backend.js';
import { assetId, brandCode, json, label, matches, privateResponse, readJson, revision, visualType } from '../server/art003/request.js';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  privateResponse(res);
  const query=new URL(req.url??'/', 'https://local.invalid').searchParams;
  if (!artworkEnabled() || !['GET','POST'].includes(req.method??''))
    return json(res,404,{error:'not-found'});
  if (!authorised(req,res,false)) return;
  if (req.method==='GET') {
    if (query.has('requests')) {
      const filter=query.get('requests'), offset=query.get('page')??'0';
      if ((filter!=='outstanding' && filter!=='fulfilled') || !/^\d{1,4}$/.test(offset) ||
          [...query].some(([key])=>key!=='requests' && key!=='page') || [...query].length>2)
        return json(res,400,{error:'invalid-page'});
      try { return json(res,200,await ownerRequests(filter==='fulfilled', Number(offset))); }
      catch { return json(res,503,{error:'artwork-unavailable'}); }
    }
    const page=query.get('page')??'0';
    if (!/^\d{1,4}$/.test(page) || [...query].some(([key])=>key!=='page') || [...query].length>1)
      return json(res,400,{error:'invalid-page'});
    try { return json(res,200,await manageArtwork('dashboard',{page:Number(page)})); }
    catch { return json(res,503,{error:'artwork-unavailable'}); }
  }
  if ([...query].length || !sameOrigin(req)) return json(res,403,{error:'invalid-origin'});
  let data: Record<string,unknown>;
  try { data=await readJson(req,4096); }
  catch { return json(res,400,{error:'invalid-request'}); }
  const {action,reason,id,type,brand,family,enabled}=data;
  const review = action==='approve' || action==='review-reject' || action==='correct-identity';
  if (action!=='cancel-request' && !review && !label(reason,240)) return json(res,400,{error:'reason-required'});
  if (review) {
    const {category,nextType,nextBrand}=data;
    if (reason!==undefined && reason!=='' && !label(reason,160) ||
        category!==undefined && !matches(category,/^(spelling|wrong-livery|wrong-aircraft|quality|other)$/))
      return json(res,400,{error:'invalid-feedback'});
    if (id!==undefined || action!=='correct-identity') {
      if (!matches(id,assetId) || !revision(data.revision)) return json(res,400,{error:'invalid-revision'});
    } else if (!matches(type,visualType) || !matches(brand,brandCode)) return json(res,400,{error:'invalid-group'});
    if (action==='correct-identity' && (!matches(nextType,visualType) || !matches(nextBrand,brandCode)))
      return json(res,400,{error:'invalid-correction'});
  } else if (action==='disable' || action==='reject' || action==='replace') {
    if (!matches(id,assetId)||!revision(data.revision)) return json(res,400,{error:'invalid-revision'});
  } else if (action==='cancel-request') {
    if (!matches(type,visualType) || !matches(brand,brandCode) || !Number.isInteger(data.generation) ||
        Number(data.generation)<0 || Number(data.generation)>999999999)
      return json(res,400,{error:'invalid-group'});
  } else if (action==='priority') {
    if (!matches(type,visualType)||!matches(brand,brandCode)||typeof enabled!=='boolean')
      return json(res,400,{error:'invalid-group'});
  } else if (action==='operator-alias') {
    const {kind,identifier}=data;
    const pattern=kind==='prefix'?/^[A-Z]{3}$/:/^[A-Z][A-Z0-9]{2,7}$/;
    if (!matches(type,visualType) || (kind!=='prefix'&&kind!=='exact') || !matches(identifier,pattern)
      || (brand!==null && !matches(brand,/^(?:[A-Z]{3}|NWAA)$/)))
      return json(res,400,{error:'invalid-operator-alias'});
  } else if (action==='alias') {
    if (!matches(type,visualType) || (family!==null &&
      (!matches(family,visualType) || type===family || data.compatible!==true)))
      return json(res,400,{error:'invalid-alias'});
  } else {
    return json(res,400,{error:'unsupported-operation'});
  }
  try {
    const result=await manageArtwork(action,action==='cancel-request' ? {type,brand,generation:data.generation} : data);
    if (result.error) return json(res,409,result);
    if (action!=='cancel-request') invalidateCatalogue();
    json(res,200,result);
  } catch { json(res,503,{error:'artwork-unavailable'}); }
}
