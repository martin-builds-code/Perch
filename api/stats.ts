import type { IncomingMessage, ServerResponse } from 'node:http';
import { authorised, sameOrigin } from '../server/auth.js';
import { readJson } from '../server/art003/request.js';
import { rpc, settings } from '../server/statistics/backend.js';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (!authorised(req, res, false)) return;
  res.setHeader('Content-Type', 'application/json');
  const query = req.url?.split('?')[1] ?? '';
  if (req.method === 'POST' && !query && sameOrigin(req)) {
    const config = settings('read');
    if (!config?.lowestRecord) {
      res.statusCode = 404;
      res.end('{"error":"record-disabled"}');
      return;
    }
    try {
      const { capability } = await readJson(req, 512);
      if (typeof capability !== 'string' || !/^[0-9a-f]{64}$/.test(capability)) throw Error();
      await rpc({ ...config, capability }, 'clear_lowest', {});
      res.end('{"cleared":true}');
    } catch {
      res.statusCode = 403;
      res.end('{"error":"reset-rejected"}');
    }
    return;
  }
  const match = /^days=(1|7|30|90)$/.exec(query);
  if (req.method !== 'GET' || (query && !match)) {
    res.statusCode = 400;
    res.end('{"error":"invalid-request"}');
    return;
  }
  const config = settings('read');
  if (!config) {
    if (process.env.AERO_STATS_ENABLED === 'true') {
      res.statusCode = 503;
      res.end('{"error":"statistics-unavailable"}');
    } else res.end('{"disabled":true}');
    return;
  }
  try {
    res.end(JSON.stringify(await rpc(config, config.lowestRecord ? 'read_lowest' : 'read', { p_days: Number(match?.[1] ?? 30) })));
  } catch {
    res.statusCode = 503;
    res.end('{"error":"statistics-unavailable"}');
  }
}
