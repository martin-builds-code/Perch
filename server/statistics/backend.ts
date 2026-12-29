import { artworkProductionRelease } from '../art003/identity.js';

const secretPattern = /^[0-9a-f]{64}$/;
const locationPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export function settings(mode: 'read' | 'write', env = process.env) {
  const endpoint = env.AERO_R05_COORDINATOR_URL ?? '';
  const apiKey = env.AERO_R05_COORDINATOR_API_KEY ?? '';
  const location = env.AERO_STATS_LOCATION ?? '';
  const capability = env[mode === 'read' ? 'AERO_STATS_READ_KEY' : 'AERO_STATS_WRITE_KEY'] ?? '';
  if (env.AERO_STATS_ENABLED !== 'true' || !artworkProductionRelease(env) ||
      env.VERCEL_GIT_COMMIT_REF !== 'main' || endpoint !== 'https://jjtkwqscfukioutgnxgc.supabase.co' ||
      !apiKey || !locationPattern.test(location) || !secretPattern.test(capability)) return;
  const dedup = env.AERO_STATS_DEDUP_KEY ?? '';
  if (mode === 'write' && (env.AERO_STATS_COLLECT !== 'true' || !secretPattern.test(dedup))) return;
  return {
    endpoint, apiKey, location, capability, dedup,
    lowestRecord: env.AERO_STATS_LOWEST_RECORD === 'true',
    horizontalRecord: mode === 'write' && env.AERO_STATS_HORIZONTAL_RECORD === 'true',
  };
}

export async function rpc(config: NonNullable<ReturnType<typeof settings>>, action: 'ingest' | 'read' | 'ingest_lowest' | 'read_lowest' | 'clear_lowest', args: object) {
  const response = await fetch(config.endpoint + '/rest/v1/rpc/aero_stats_' + action, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(4000),
    headers: { apikey: config.apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_location: config.location, p_capability: config.capability, ...args }),
  });
  if (!response.ok) throw Error('statistics-unavailable');
  return response.json();
}
