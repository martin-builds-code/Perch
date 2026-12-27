import assert from 'node:assert/strict';
import test from 'node:test';
import { artworkEnabled, artworkPreview, artworkProduction, productionArtworkUrl, previewArtworkUrl } from '../server/art003/identity';
import { adaptiveEnabled } from '../server/adaptiveCoordinator';

const production={
  VERCEL:'1',VERCEL_ENV:'production',VERCEL_TARGET_ENV:'production',
  VERCEL_PROJECT_ID:'prj_QU4OICxi2QPrRtK0JS83ZTaLP9bW',VERCEL_GIT_COMMIT_REF:'aero-art-003a',
  AERO_PRODUCTION_LIVE_ENABLED:'true',AERO_R05_ENABLED:'true',AERO_ART003_PRODUCTION_ENABLED:'true',
  AERO_ART003_URL:productionArtworkUrl,AERO_ART003_KEY:'sb_publishable_fixture',
};
test('released artwork stays bound to production and keeps R05 independent of artwork configuration',()=>{
  assert.ok(artworkEnabled(production));
  assert.ok(artworkProduction(production));
  assert.equal(artworkPreview(production),false);
  assert.ok(adaptiveEnabled(production));
  assert.equal(artworkProduction({...production,AERO_ART003_URL:previewArtworkUrl}),false);
  assert.ok(adaptiveEnabled({...production,AERO_ART003_KEY:'missing',AERO_ART003_PRODUCTION_ENABLED:'false'}));
  assert.equal(artworkEnabled({...production,VERCEL_PROJECT_ID:'other-project'}),false);
  assert.equal(artworkEnabled({...production,VERCEL_GIT_COMMIT_REF:'another-branch'}),false);
  assert.equal(artworkEnabled({...production,VERCEL_TARGET_ENV:'preview'}),false);
  assert.equal(artworkEnabled({...production,AERO_PRODUCTION_LIVE_ENABLED:'false'}),false);
  const preview={...production,VERCEL_ENV:'preview',VERCEL_TARGET_ENV:'preview',AERO_ART003_URL:previewArtworkUrl};
  assert.ok(artworkPreview(preview));
  assert.equal(artworkProduction(preview),false);
  assert.equal(artworkEnabled({...preview,AERO_ART003_URL:productionArtworkUrl}),false);
});

test('main preserves the accepted production deployment gates after the merge',()=>{
  const main={...production,VERCEL_GIT_COMMIT_REF:'main'};
  assert.ok(artworkProduction(main));
  assert.ok(adaptiveEnabled(main));
  assert.equal(artworkPreview(main),false);
  assert.equal(artworkProduction({...main,AERO_ART003_PRODUCTION_ENABLED:'false'}),false);
  assert.equal(artworkProduction({...main,AERO_ART003_URL:previewArtworkUrl}),false);
  assert.equal(artworkEnabled({...main,VERCEL_ENV:'preview',VERCEL_TARGET_ENV:'preview'}),false);
  assert.equal(artworkEnabled({...main,VERCEL_PROJECT_ID:'other-project'}),false);
});
