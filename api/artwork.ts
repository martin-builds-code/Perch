import type { IncomingMessage, ServerResponse } from 'node:http';
import { artworkPreview, readCatalogue } from '../server/art003/backend.js';
import { authorised } from '../server/auth.js';
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Content-Type','application/json');
  if (req.method!=='GET' || req.url?.includes('?') || !artworkPreview()) {
    res.statusCode=404; res.end('{}'); return;
  }
  if (!authorised(req,res,false)) return;
  try { res.end(JSON.stringify(await readCatalogue())); }
  catch { res.statusCode=503; res.end('{"error":"artwork-unavailable"}'); }
}
