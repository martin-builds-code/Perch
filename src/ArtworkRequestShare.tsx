import { useState } from 'react';
import brandRules from './artwork/airline-brand-rules.json' with { type:'json' };

export function artworkRequestText(type: string, brand: string, missing: string[]) {
  const isBrand = (value: string) => /^(?:[A-Z]{3}|NWAA|NEUTRAL|AIRBUS)$/.test(value);
  if (!/^[A-Z][A-Z0-9]{1,3}$/.test(type) || !isBrand(brand) || !missing.length ||
    missing.some(slot => !isBrand(slot) || (slot !== 'NEUTRAL' && slot !== brand))) return '';
  const operator = (brandRules.preferredLabels as Record<string,string>)[brand];
  return [
    'Aero Pane on-demand artwork request',
    `Canonical request: ${type} / ${brand}${operator ? ' (' + operator + ')' : ''}`,
    `Missing artwork: ${[...new Set(missing)].join(' + ')}`,
    'Inspect the existing Aero Pane queue and current catalogue for this canonical request. Use the approved artwork workflow to generate, inspect, validate and publish only the items that are still missing. Respect active claims and avoid duplicates. Report what was published or why the request could not be completed.',
  ].join('\n');
}

export function canShareArtwork(device: Pick<Navigator,'share'|'canShare'>, text: string) {
  try { return !!text && typeof device.share === 'function' &&
    (typeof device.canShare !== 'function' || device.canShare({text})); }
  catch { return false; }
}

export function ArtworkRequestShare({text}: {text: string}) {
  const [status,setStatus]=useState('');
  const [manual,setManual]=useState(false);
  const [sharing,setSharing]=useState(false);
  if (!text) return null;
  async function share() {
    setStatus('');
    setSharing(true);
    try {
      await navigator.share({text});
      setStatus('Share sheet closed. Sending is handled in the destination.');
    } catch (error) {
      if ((error as {name?:string})?.name!=='AbortError') setStatus('Sharing is unavailable. Use Copy request.');
    } finally { setSharing(false); }
  }
  async function copy() {
    setStatus('');
    try {
      await navigator.clipboard.writeText(text);
      setManual(false);
      setStatus('Request copied. Paste it into Faffbot and send it when ready.');
    } catch {
      setManual(true);
      setStatus('Clipboard access is unavailable. Select and copy the request text below.');
    }
  }
  return <>
    {typeof navigator!=='undefined' && canShareArtwork(navigator,text) &&
      <button disabled={sharing} onClick={()=>void share()}>Generate now</button>}{' '}
    <button disabled={sharing} onClick={()=>void copy()}>Copy request</button>
    {status&&<p role="status">{status}</p>}
    {manual&&<label className="request-text">Request text<textarea readOnly rows={5} value={text} onFocus={e=>e.currentTarget.select()}/></label>}
  </>;
}
