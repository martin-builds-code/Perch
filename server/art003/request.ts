import type { IncomingMessage, ServerResponse } from 'node:http';

export const visualType=/^[A-Z][A-Z0-9]{1,3}$/;
export const brandCode=/^(?:[A-Z]{3}|NWAA|NEUTRAL|AIRBUS)$/;
export const assetId=/^[a-z0-9][a-z0-9-]{0,63}$/;
export const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
export function matches(value: unknown, pattern: RegExp): value is string {
  return typeof value==='string' && pattern.test(value);
}
export function label(value: unknown, n: number): value is string {
  return typeof value==='string' && value===value.trim() && value.length>0 &&
    value.length<=n && !/[\p{Cc}\p{Cf}]/u.test(value);
}
export function revision(value: unknown) {
  return Number.isInteger(value) && Number(value)>0 && Number(value)<=999999999;
}
export function json(res: ServerResponse, status: number, data: unknown) {
  res.statusCode=status;
  res.end(JSON.stringify(data));
}
export function privateResponse(res: ServerResponse) {
  res.setHeader('Content-Type','application/json');
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Vercel-CDN-Cache-Control','no-store');
}
export async function readJson(req: IncomingMessage, limit: number) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json' ||
      Number(req.headers['content-length'])>limit) throw Error('invalid-request');
  const parts: Buffer[]=[];
  let size=0;
  for await (const chunk of req) {
    const part=Buffer.from(chunk);
    size+=part.length;
    if (size>limit) throw Error('invalid-size');
    parts.push(part);
  }
  const value=JSON.parse(Buffer.concat(parts).toString('utf8'));
  if (!value || typeof value!=='object' || Array.isArray(value)) throw Error('invalid-request');
  return value as Record<string,unknown>;
}
