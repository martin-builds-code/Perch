import { useState } from 'react';
import { Display } from './App';
import { artworkManifest } from './artwork';
import catalogue from './artwork/catalogue.json';
import { cases, secondaries } from './artwork/previewCases';
import type { Scene } from './simulation';

const manifest = {
  ...artworkManifest,
  aircraft: [...artworkManifest.aircraft, ...catalogue],
};
const options = [
  'easyjet-a320', 'ryanair-b38m', 'easyjet-a319', 'jet2-b738',
  'easyjet-a21n', 'ba-a320', 'loganair-e145', 'emerald-at76',
  'ryanair-b738', 'jet2-a21n', 'neutral-b738', 'neutral-a21n',
  'neutral-a320', 'neutral-b38m', 'neutral-a319', 'neutral-e145',
  'neutral-at76', 'belugaxl', 'chinook', 'h145', 'a380', 'unknown-type',
  'standby', 'delayed',
];
export default function ArtworkPreview() {
  const params = new URLSearchParams(location.search);
  const request = params.get('case');
  const [selected, setSelected] = useState(request && options.includes(request) ? request : options[0]);
  const [single, setSingle] = useState(params.get('single') === '1');
  const primary = selected === 'standby' ? null : cases[selected === 'delayed' ? options[0] : selected].aircraft;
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
