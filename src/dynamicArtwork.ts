import { approvedAsset } from './artwork.js';
import { artworkObjectPath } from './artworkPath.js';
import type { ArtworkAsset, ArtworkManifest, ArtworkOperatorAlias } from './artwork.js';
import { catalogueManifest } from './catalogueManifest.js';

const record = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const typeCode = /^[A-Z][A-Z0-9]{1,3}$/;
export const catalogueRefreshMs = 30_000;

// Supabase rows are metadata only. Untrusted URLs never reach the UI.
export function parseDynamicCatalogue(raw: unknown): ArtworkManifest | undefined {
  if (!record(raw) || !Array.isArray(raw.entries) || raw.entries.length > 512 ||
      !record(raw.aliases) || Object.keys(raw.aliases).length > 128) return;
  const aliases: Record<string,string> = {};
  for (const [key,value] of Object.entries(raw.aliases)) {
    if (!typeCode.test(key) || typeof value !== 'string' || !typeCode.test(value) ||
      key === value || value in raw.aliases) return;
    aliases[key] = value;
  }
  let operatorAliases: ArtworkOperatorAlias[] | undefined;
  if (raw.operatorAliases !== undefined) {
    if (!Array.isArray(raw.operatorAliases) || raw.operatorAliases.length>128) return;
    const rows: ArtworkOperatorAlias[] = [];
    const keys=new Set<string>();
    for (const rule of raw.operatorAliases) {
      if (!record(rule) || typeof rule.type_code!=='string' || !typeCode.test(rule.type_code) ||
          typeof rule.identifier!=='string' || (rule.kind==='prefix' ? !/^[A-Z]{3}$/.test(rule.identifier) :
            rule.kind!=='exact' || !/^[A-Z][A-Z0-9]{2,7}$/.test(rule.identifier)) ||
          typeof rule.brand!=='string' || !/^(?:[A-Z]{3}|NWAA)$/.test(rule.brand) ||
          typeof rule.reason!=='string' || !rule.reason.trim() || rule.reason.length>240) return;
      const key=rule.type_code+':'+rule.kind+':'+rule.identifier;
      if (keys.has(key)) return;
      keys.add(key);
      rows.push({type_code:rule.type_code,kind:rule.kind==='prefix'?'prefix':'exact',identifier:rule.identifier,brand:rule.brand,reason:rule.reason});
    }
    for(const exact of rows.filter(r=>r.kind==='exact')) {
      if(rows.some(r=>r.kind==='prefix' && r.type_code===exact.type_code && r.brand!==exact.brand &&
        new RegExp(`^${r.identifier}[0-9][A-Z0-9]{0,4}$`).test(exact.identifier))) return;
    }
    operatorAliases=rows;
  }
  const types = new Set();
  const ids = new Set();
  const aircraft: ArtworkAsset[] = [];
  for (const row of raw.entries) {
    if (!record(row) || !record(row.asset) || typeof row.id !== 'string' ||
        !/^[a-z0-9][a-z0-9-]{0,63}$/.test(row.id) ||
        typeof row.type_code !== 'string' || !/^(?:[A-Z][A-Z0-9]{1,3}|GENERIC|HELI)$/.test(row.type_code) ||
        typeof row.brand !== 'string' || !/^(?:[A-Z]{3}|NWAA|NEUTRAL|AIRBUS)$/.test(row.brand) ||
        !Number.isSafeInteger(row.revision) || Number(row.revision) < 1 ||
        typeof row.model !== 'string' || row.model.length > 80 ||
        typeof row.manufacturer !== 'string' || row.manufacturer.length > 80 ||
        typeof row.provenance !== 'string' || row.provenance.length > 240) return;
    const mapping = row.type_code+':'+row.brand;
    if (types.has(mapping) || ids.has(row.id)) return;
    types.add(mapping);
    ids.add(row.id);
    const path = (value: unknown, ext: string) => {
      if (typeof value !== 'string' || !value.endsWith(ext)) return null;
      if (/^\/aircraft\/[a-z0-9_-]+\.(png|webp)$/.test(value)) return value;
      const prefix = `r${row.revision}/${row.type_code}/${row.brand}/`;
      return value.startsWith(prefix) && artworkObjectPath.test(value) ? '/api/artwork-image?file='+value : null;
    };
    const { width, height, frame, placement, alphaBands } = row.asset;
    if (typeof width !== 'number' || width > 4096 || typeof height !== 'number' || height > 4096 ||
      !record(frame) || !record(placement) || !record(placement.regular) || !record(placement.compact) ||
      ![placement.regular,placement.compact].every(p => record(p) &&
        [p.width,p.left,p.top].every(n=>typeof n==='number' && Number.isFinite(n) && n>=0 && n<=2048) && Number(p.width)>0))
      return;
    if (alphaBands !== undefined && (!Array.isArray(alphaBands) || alphaBands.length!==24 ||
        !alphaBands.some(Boolean) || !alphaBands.every(b => b===null || (Array.isArray(b) && b.length===2 &&
          b.every(n=>Number.isInteger(n) && n>=0 && n<=1000) && b[0]<b[1]))))
      return;
    const src = path(row.asset.src,'.png');
    const webp = path(row.asset.webp,'.webp');
    if (!src || (row.asset.webp !== undefined && !webp)) return;
    const asset: ArtworkAsset = {
      id: row.id, label: row.model, approval:'approved',
      src, ...(webp ? {webp} : {}),
      width, height, frame: frame as unknown as NonNullable<ArtworkAsset['frame']>,
      placement: placement as unknown as NonNullable<ArtworkAsset['placement']>,
      typeCodes: [row.type_code],
      ...(row.brand === 'NEUTRAL' ? {} : {brandCode:row.brand}),
      ...(row.id === 'generic-helicopter' && row.type_code==='HELI' ? {families:['helicopter']} : {}),
      ...(row.brand==='AIRBUS' && row.type_code==='A337' ? {typeDefault:true} : {}),
      ...(alphaBands ? {alphaBands: alphaBands as ArtworkAsset['alphaBands']} : {}),
    };
    if (!approvedAsset(asset)) return;
    aircraft.push(asset);
  }
  return { ...catalogueManifest, aircraft, aliases, operatorAliases, dynamic:true };
}
