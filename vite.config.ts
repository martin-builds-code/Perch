import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import handler from './api/aircraft';
import enrichment from './api/enrichment';
import session from './api/session';
import stats from './api/stats';
import routeReview from './api/route-review';
import { artworkProduction } from './server/art003/identity';
export default defineConfig(({ mode }) => ({
  define: {
    __AERO_ART_MANAGEMENT__: JSON.stringify(
      (artworkProduction() && process.env.VITE_AERO_ART003_PRODUCTION === 'true') ||
      (process.env.VERCEL === '1' && process.env.VERCEL_ENV === 'preview' &&
      (!process.env.VERCEL_TARGET_ENV || process.env.VERCEL_TARGET_ENV === 'preview') &&
      process.env.VERCEL_PROJECT_ID === 'prj_QU4OICxi2QPrRtK0JS83ZTaLP9bW' &&
      process.env.VERCEL_GIT_COMMIT_REF === 'aero-art-003a' &&
      process.env.VITE_AERO_ART003_PREVIEW === 'true'),
    ),
    __AERO_ART_PREVIEW__: JSON.stringify(
      process.env.VERCEL_ENV === 'preview' &&
      ['aero-art-001','aero-art-003a'].includes(process.env.VERCEL_GIT_COMMIT_REF ?? ''),
    ),
  },
  plugins: [
    react(),
    {
      name: 'local-aircraft-api',
      configureServer(server) {
        const env = loadEnv(mode, process.cwd(), 'AERO_');
        for (const [key, value] of Object.entries(env))
          process.env[key] ??= value;
        server.middlewares.use((req, res, next) => {
          if (req.url?.split('?')[0] === '/api/route-review') {
            routeReview(req, res);
            return;
          }
          if (req.url?.split('?')[0] === '/api/stats') { void stats(req,res); return; }
          if (req.url?.split('?')[0] === '/api/session') {void session(req,res);return;}
          if (req.url?.split('?')[0] === '/api/enrichment') {
            void enrichment(req, res);
            return;
          }
          if (req.url?.split('?')[0] === '/api/aircraft') {
            void handler(req, res);
            return;
          }
          next();
        });
      },
    },
  ],
  server: { host: '127.0.0.1', allowedHosts: ['terminal.local'] },
  build: {
    target: 'safari15',
    cssTarget: 'safari15',
    modulePreload: { polyfill: true },
    sourcemap: false,
  },
}));
