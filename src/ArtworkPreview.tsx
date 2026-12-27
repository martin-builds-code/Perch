import { useState } from 'react';
import { useArtworkCatalogue } from './useArtworkCatalogue';
import { Display } from './App';
import { catalogueManifest } from './catalogueManifest';
import { cases, secondaries } from './artwork/previewCases';
import type { Scene } from './simulation';

const options = [
  'easyjet-a320', 'ryanair-b38m', 'easyjet-a319', 'jet2-b738',
  'easyjet-a21n', 'ba-a319', 'ba-a320', 'loganair-e145', 'emerald-at76',
  'ryanair-b738', 'jet2-a21n', 'neutral-b738', 'neutral-a21n',
  'neutral-a320', 'neutral-b38m', 'neutral-a319', 'neutral-e145',
  'neutral-at76', 'belugaxl', 'chinook', 'h145', 'a380', 'unknown-type',
  'standby', 'delayed', 'long-text', 'virgin-a350', 'npas-h135', 'nwaa-h135', 'aer-lingus-eag', 'freighter-747', 'piper-pa28',
];
const trial = import.meta.env.VITE_AERO_ART003_PREVIEW === 'true';
const extra = {
  'virgin-a350': ['Airbus','A350-1000','A35K','VIR103','Virgin Atlantic'],
  'npas-h135': ['Airbus','H135','EC35','UKP13',null],
  'nwaa-h135': ['Airbus','H135','EC35','HELMED75','North West Air Ambulance'],
  'aer-lingus-eag': ['ATR','72-600','AT76','EAG431','Emerald Airlines'],
  'freighter-747': ['Boeing','747-8F','B748','CJT04',null],
  'piper-pa28': ['Piper','PA-28','PA28',null,null],
} as const;

export default function ArtworkPreview() {
  const params = new URLSearchParams(location.search);
  const request = params.get('case');
  const [selected, setSelected] = useState(request && options.includes(request) ? request : options[0]);
  const [single, setSingle] = useState(params.get('single') === '1');
  const {remote,phase}=useArtworkCatalogue(trial);
  const details=extra[selected as keyof typeof extra];
  const base=cases[options[0]].aircraft;
  const fixture=details ? {...base, id:selected, manufacturer:details[0], model:details[1],
    typeCode:details[2],callsign:details[3],operator:details[4],origin:null,destination:null}
    : (cases[selected]?.aircraft ?? base);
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
    <Display scene={scene} manifest={remote ?? catalogueManifest} catalogue demoControls={
      <div>
        {trial && <span role="status">Catalogue: {phase==='connected' ? 'isolated database' : phase} · fixture aircraft · capture off{' '}</span>}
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
