import assert from 'node:assert/strict';
import test from 'node:test';
import { artworkRequestText, canShareArtwork } from '../src/ArtworkRequestShare';

test('instructions use canonical queue fields and contain no URL or observation details', () => {
  const branded=artworkRequestText('B763','UAL',['NEUTRAL','UAL']);
  assert.match(branded,/B763 \/ UAL \(United Airlines\)/);
  assert.match(branded,/Missing artwork: NEUTRAL \+ UAL/);
  assert.match(branded,/approved artwork workflow to generate, inspect, validate and publish/);
  assert.match(branded,/active claims and avoid duplicates/);
  assert.doesNotMatch(branded,/https?:|chatgpt\.com|token|cookie|callsign|registration/i);
  assert.match(artworkRequestText('AT76','NEUTRAL',['NEUTRAL']),/AT76 \/ NEUTRAL\nMissing artwork: NEUTRAL\n/);
  assert.match(artworkRequestText('A20N','EZY',['EZY']),/A20N \/ EZY\nMissing artwork: EZY\n/);
  assert.equal(artworkRequestText('https://example.test','UAL',['UAL']),'');
  assert.equal(artworkRequestText('A320','UAL',['EZY']),'');
  assert.equal(artworkRequestText('A320','UAL',[]),'');
});

test('share detection handles Safari without canShare and probes only text', () => {
  const share=async()=>{};
  assert.equal(canShareArtwork({share,canShare:undefined!},'draft'),true);
  assert.equal(canShareArtwork({share:undefined!,canShare:undefined!},'draft'),false);
  assert.equal(canShareArtwork({share,canShare:data=>{
    assert.deepEqual(data,{text:'draft'});
    return false;
  }},'draft'),false);
});
