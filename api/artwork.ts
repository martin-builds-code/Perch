import type { IncomingMessage, ServerResponse } from 'node:http';
import { artworkEnabled, readCatalogue } from '../server/art003/backend.js';
import { authorised } from '../server/auth.js';
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Content-Type','application/json');
  if (req.method!=='GET' || req.url?.includes('?') || !artworkEnabled()) {
    res.statusCode=404; res.end('{}'); return;
  }
  if (!authorised(req,res,false)) return;
  try {
    const validator=/^"art003-(\d{1,15})"$/.exec(req.headers['if-none-match']??'');
    const data=await readCatalogue(validator?Number(validator[1]):0);
    res.setHeader('ETag','"art003-'+data.version+'"');
    if(!data.entries) {res.statusCode=304;res.end();return;}
    res.end(JSON.stringify(data));
  }
  catch { res.statusCode=503; res.end('{"error":"artwork-unavailable"}'); }
}
