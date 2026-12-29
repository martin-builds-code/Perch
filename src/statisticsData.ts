export const artworkOutcomes = [
  'Branded match', 'Type-correct neutral', 'Generic fallback', 'Missing / error',
] as const;

export type Ranking = { label: string; count: number };
export type Daily = { day: string; count: number | null; sampledMinutes: number | null; minutes: number };
export type Hourly = { hour: number; count: number | null; sampledMinutes: number | null };

export interface Statistics {
  lowestEnabled?: boolean;
  lowest?: { observed: string; height_ft: number; basis: 'geometric' | 'barometric';
    flight: string | null; aircraft_type: string | null; operator: string | null } | null;
  collecting: boolean;
  startedAt: string | null;
  lastSnapshot: string | null;
  today: number | null;
  month: number | null;
  total: number;
  barometric: number | null;
  geometric: number | null;
  closestEnabled: boolean;
  closest: { hour: string; km: number } | null;
  daily: Daily[];
  hours: Hourly[];
  diversity: { type: number; operator: number };
  rankings: Partial<Record<'type' | 'operator' | 'manufacturer' | 'artwork', Ranking[]>>;
}

// Small exact-code reference. Artwork family aliases never supply an observed type.
const aircraftTypes: Readonly<Record<string, readonly [string, string]>> = {
  A20N: ['Airbus', 'A320neo'], A21N: ['Airbus', 'A321neo'],
  A319: ['Airbus', 'A319'], A320: ['Airbus', 'A320'], A321: ['Airbus', 'A321'],
  A332: ['Airbus', 'A330-200'], A333: ['Airbus', 'A330-300'], A337: ['Airbus', 'BelugaXL'],
  A359: ['Airbus', 'A350-900'], A35K: ['Airbus', 'A350-1000'], A388: ['Airbus', 'A380-800'],
  AT76: ['ATR', '72-600'], B38M: ['Boeing', '737 MAX 8'], B39M: ['Boeing', '737 MAX 9'],
  B744: ['Boeing', '747-400'], B752: ['Boeing', '757-200'], B763: ['Boeing', '767-300'],
  B736: ['Boeing', '737-600'], B737: ['Boeing', '737-700'],
  B738: ['Boeing', '737-800'], B739: ['Boeing', '737-900'],
  B772: ['Boeing', '777-200'], B77L: ['Boeing', '777-200LR / 777F'], B77W: ['Boeing', '777-300ER'],
  B788: ['Boeing', '787-8'], B789: ['Boeing', '787-9'], B78X: ['Boeing', '787-10'],
  E190: ['Embraer', '190'], E195: ['Embraer', '195'], E290: ['Embraer', '190-E2'], E295: ['Embraer', '195-E2'],
  R44: ['Robinson', 'R44'], B407: ['Bell', '407'], DH8D: ['De Havilland Canada', 'Dash 8-400'],
};

export function typeReference(code: string) {
  return Object.prototype.hasOwnProperty.call(aircraftTypes, code) ? aircraftTypes[code] : undefined;
}
