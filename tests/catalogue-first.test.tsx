import test from 'node:test';
import assert from 'node:assert/strict';
import { artworkFor, artworkManifest } from '../src/artwork';
import catalogue from '../src/artwork/catalogue.json';
import { fleet } from '../src/simulation';

test('first three artwork types require exact type and an approved callsign', () => {
  const manifest = { ...artworkManifest, aircraft: [...artworkManifest.aircraft, ...catalogue] };
  for (const [typeCode, code, operator] of [
    ['A320', 'EZY', 'easyJet'], ['A319', 'EZY', 'easyJet'], ['B38M', 'RYR', 'Ryanair'],
  ]) {
    const a = { ...fleet[0], typeCode, operator };
    assert.equal(artworkFor(a, manifest, true)?.id, typeCode.toLowerCase() + '-neutral');
    assert.equal(artworkFor({
      ...a, callsign: code + '123',
    }, manifest, true)?.id, typeCode.toLowerCase() + '-' + code.toLowerCase());
    assert.equal(artworkFor(a, manifest)?.id, 'generic-narrow-body');
  }
});
