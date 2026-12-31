import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Display } from '../src/App';
import { resolveCatalogueArtwork } from '../src/artwork';
import type { ArtworkAsset } from '../src/artwork';
import { catalogueManifest } from '../src/catalogueManifest';
import { displayArtwork } from '../src/displayArtwork';
import { fleet, scenes } from '../src/simulation';

const jet = { ...fleet[0], manufacturer: 'Airbus', model: 'A350-900', typeCode: 'A359' };
const empty = { ...catalogueManifest, aircraft: [], dynamic: true };
const jetWebp = '/aircraft/aeropane_generic_narrowbody.webp';
const jetPng = '/aircraft/aeropane_generic_narrowbody.png';
const specific: ArtworkAsset = {
  id: 'a359-neutral', label: 'A350', approval: 'approved', typeCodes: ['A359'],
  width: 1600, height: 800,
  src: '/api/artwork-image?file=r1/A359/NEUTRAL/a350.png',
  webp: '/api/artwork-image?file=r1/A359/NEUTRAL/a350.webp',
};

test('unmapped jets use bundled art without changing catalogue coverage', () => {
  assert.equal(resolveCatalogueArtwork(jet, empty).asset, undefined);
  const result = displayArtwork(jet, empty, true);
  assert.deepEqual(result.attempts.map(({ url }) => url), [jetWebp, jetPng]);
  assert.ok(result.attempts.every(attempt => attempt.generic));
});

test('known rotors use bundled helicopter art while propeller and unknown aircraft use the neutral stage', () => {
  const classify = (typeCode: string | null, manufacturer: string | null, model: string | null) =>
    displayArtwork({ ...jet, typeCode, manufacturer, model }, empty, true).attempts[0]?.url;
  assert.equal(classify('EC45', null, null), '/aircraft/generic-helicopter.webp');
  assert.equal(classify(null, 'Robinson', 'R44'), '/aircraft/generic-helicopter.webp');
  assert.equal(classify(null, 'Boeing', '777-300ER'), jetWebp);
  for (const code of ['AT76', 'DA42', 'V22', 'ZZZZ', null]) assert.equal(classify(code, null, null), undefined);
  assert.equal(classify(null, 'ATR', '72-600 turboprop'), undefined);
});

test('approved specific art goes first and a rejected mapping is never fetched', () => {
  const paths = (asset: ArtworkAsset) => displayArtwork(jet, { ...empty, aircraft: [asset] }, true)
    .attempts.map(attempt => attempt.url);
  assert.deepEqual(paths(specific), [specific.webp, specific.src, jetWebp, jetPng]);
  assert.deepEqual(paths({ ...specific, webp: 'https://example.test/image.webp' }), [jetWebp, jetPng]);
  assert.deepEqual(paths({ ...specific, webp: jetWebp, src: jetPng }), [jetWebp, jetPng]);
});

test('image errors advance once per format, stay settled and allow a replacement revision', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  const previous = { window: globalThis.window, document: globalThis.document };
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  const root = createRoot(document.getElementById('root')!);
  const stage = () => document.querySelector('.artwork-stage')!;
  const render = (asset: ArtworkAsset) => act(() => root.render(
    <Display live catalogue scene={{ ...scenes[0], primary: jet, secondary: [] }}
      manifest={{ ...empty, aircraft: [{ ...asset }] }} />,
  ));
  const error = async (url: string | null | undefined, kind: string) => {
    const image = stage().querySelector('img')!;
    assert.equal(stage().getAttribute('data-artwork'), kind);
    assert.equal(image.getAttribute('src'), url);
    await act(() => {
      image.dispatchEvent(new dom.window.Event('error'));
      image.dispatchEvent(new dom.window.Event('error'));
    });
  };
  try {
    await render(specific);
    const first = stage().querySelector('img')!;
    assert.equal(first.getAttribute('src'), specific.webp);
    await act(() => first.dispatchEvent(new dom.window.Event('load')));
    await render(specific);
    assert.equal(stage().querySelector('img'), first);
    await error(specific.webp, 'specific');
    await error(specific.src, 'specific');
    await error(jetWebp, 'generic');
    await error(jetPng, 'generic');
    await render(specific);
    assert.equal(stage().getAttribute('data-artwork'), 'placeholder');
    assert.equal(stage().querySelector('img'), null);
    assert.equal(stage().textContent, '');
    assert.match(document.querySelector('h1')!.textContent, /Airbus A350-900/);
    const revision = specific.webp!.replace('r1/', 'r2/');
    await render({ ...specific, webp: revision });
    assert.equal(stage().querySelector('img')?.getAttribute('src'), revision);
    assert.equal(stage().getAttribute('data-artwork'), 'specific');
  } finally {
    await act(() => root.unmount());
    dom.window.close();
    Object.assign(globalThis, { ...previous, IS_REACT_ACT_ENVIRONMENT: false });
  }
});
