import { ISOLATED_STAGE3_PROJECT, isolatedStage3Preview } from '../previewIdentity.js';

export const artworkBranch = 'aero-art-003a';
export const previewArtworkUrl = 'https://rdakkpujsycvvhyxrhvc.supabase.co';
export const productionArtworkUrl = 'https://jjtkwqscfukioutgnxgc.supabase.co';

export function artworkProductionRelease(env = process.env) {
  return env.VERCEL==='1' && env.VERCEL_ENV==='production' &&
    (!env.VERCEL_TARGET_ENV || env.VERCEL_TARGET_ENV==='production') &&
    env.VERCEL_PROJECT_ID===ISOLATED_STAGE3_PROJECT && (env.VERCEL_GIT_COMMIT_REF==='main' || env.VERCEL_GIT_COMMIT_REF===artworkBranch) &&
    env.AERO_PRODUCTION_LIVE_ENABLED==='true';
}
export function artworkProduction(env = process.env) {
  return artworkProductionRelease(env) && env.AERO_ART003_PRODUCTION_ENABLED==='true' &&
    env.AERO_ART003_URL===productionArtworkUrl && /^sb_publishable_[A-Za-z0-9_-]+$/.test(env.AERO_ART003_KEY??'');
}
export function artworkPreview(env = process.env) {
  return isolatedStage3Preview(env) && env.VERCEL_GIT_COMMIT_REF===artworkBranch &&
    env.AERO_ART003_URL===previewArtworkUrl && /^sb_publishable_[A-Za-z0-9_-]+$/.test(env.AERO_ART003_KEY??'');
}
export function artworkEnabled(env = process.env) {
  return artworkProduction(env) || artworkPreview(env);
}

export function productionPublicationEnabled(env = process.env) {
  return artworkProduction(env) && env.VERCEL_GIT_COMMIT_REF==='main' &&
    env.AERO_ART003_PRODUCTION_PUBLISHING_ENABLED==='true';
}
