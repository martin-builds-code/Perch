import { useState } from 'react';
import { Display } from './App';
import { artworkManifest } from './artwork';
import catalogue from './artwork/catalogue.json';
import placements from './artwork/cataloguePlacement.json';
import { cases, secondaries } from './artwork/previewCases';
import type { Scene } from './simulation';

const manifest = {
  ...artworkManifest,
  aircraft: [...artworkManifest.aircraft, ...catalogue].map(asset => {
    const { frame, regular, compact } = placements[asset.id as keyof typeof placements];
    return {
      ...asset,
      frame,
      placement: { regular: { ...regular, left: 0 }, compact: { ...compact, left: 0 } },
    };
  }),
};
const options = [
  'easyjet-a320', 'ryanair-b38m', 'easyjet-a319', 'jet2-b738',
  'easyjet-a21n', 'ba-a319', 'ba-a320', 'loganair-e145', 'emerald-at76',
  'ryanair-b738', 'jet2-a21n', 'neutral-b738', 'neutral-a21n',
  'neutral-a320', 'neutral-b38m', 'neutral-a319', 'neutral-e145',
  'neutral-at76', 'belugaxl', 'chinook', 'h145', 'a380', 'unknown-type',
  'standby', 'delayed', 'long-text',
];
export default function ArtworkPreview() {
  const params = new URLSearchParams(location.search);
  const request = params.get('case');
  const [selected, setSelected] = useState(request && options.includes(request) ? request : options[0]);
  const [single, setSingle] = useState(params.get('single') === '1');
  const fixture = cases[selected === 'delayed' || selected === 'long-text' || selected === 'standby'
    ? options[0] : selected].aircraft;
  const primary = selected === 'standby' ? null : selected === 'long-text' ? {
    ...fixture,
    origin: { code: 'WWW', name: 'Very Long International Airport Terminal Name' },
    destination: { code: 'WAW', name: 'Another Long International Airport Name' },
    operator: 'A Very Long Representative Airline Name',
    routeHistorical: true,
  } : fixture;
  const scene: Scene = {
    id: selected,
    label: 'Artwork Preview · simulated flights',
    duration: 0,
    state: selected === 'delayed' ? 'delayed' : primary ? 'available' : 'standby',
    primary,
    secondary: single ? [] : secondaries,
  };
  return (
    <Display scene={scene} manifest={manifest} catalogue demoControls={
      <div>
        <label>Artwork Preview{' '}
          <select value={selected} onChange={e => setSelected(e.target.value)}>
            {options.map(option => (
              <option key={option} value={option}>
                {option.replace(/-/g, ' ')}
              </option>
            ))}
          </select>
        </label>{' '}
        <label><input type="checkbox" checked={single} onChange={e => setSingle(e.target.checked)} /> Single aircraft</label>
      </div>
    } />
  );
}
