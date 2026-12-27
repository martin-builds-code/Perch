import type { IncomingMessage, ServerResponse } from 'node:http';
import { artworkEnabled, readArtworkObject } from '../server/art003/backend.js';
import { authorised } from '../server/auth.js';
import { artworkObjectPath } from '../src/artworkPath.js';
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Cache-Control','private, no-store');
  const params = new URL(req.url ?? '/', 'https://local.invalid').searchParams;
  const file = params.get('file');
  if (req.method!=='GET' || [...params].length!==1 || !file || !artworkObjectPath.test(file) || !artworkEnabled()) {
    res.statusCode=404; res.end(); return;
  }
  if (!authorised(req,res,false)) return;
  try {
    const {bytes,mime} = await readArtworkObject(file);
    res.setHeader('Content-Type',mime);
    res.setHeader('Cache-Control','private, max-age=86400, immutable');
    res.end(bytes);
  } catch { res.statusCode=404; res.end(); }
}
