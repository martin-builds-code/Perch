import test from 'node:test';
import assert from 'node:assert/strict';
import { artworkFor, artworkManifest } from '../src/artwork';
import catalogue from '../src/artwork/catalogue.json';
import { fleet } from '../src/simulation';

test('first three artwork types require exact type and confirmed brand', () => {
  const manifest = { ...artworkManifest, aircraft: [...artworkManifest.aircraft, ...catalogue] };
  for (const [typeCode, code, operator] of [
    ['A320', 'EZY', 'easyJet'], ['A319', 'EZY', 'easyJet'], ['B38M', 'RYR', 'Ryanair'],
  ]) {
    const a = { ...fleet[0], typeCode, operator };
    assert.equal(artworkFor(a, manifest, true)?.id, typeCode.toLowerCase() + '-neutral');
    assert.equal(artworkFor({
      ...a, presentationBrand: { code, confidence: 'confirmed', source: 'verified-operator' },
    }, manifest, true)?.id, typeCode.toLowerCase() + '-' + code.toLowerCase());
    assert.equal(artworkFor(a, manifest)?.id, 'generic-narrow-body');
  }
});
