import { createRoot } from 'react-dom/client';
import { lazy, Suspense } from 'react';
import App from './App';
import LiveApp from './LiveApp';
import Appliance from './Appliance';
import { displayMode } from './mode';
import './style.css';
import './displayNavigation.css';
const live =
  displayMode(
    window.location.search,
    import.meta.env.VITE_AERO_LIVE_ENABLED === 'true',
    import.meta.env.VITE_AERO_DEFAULT_LIVE === 'true',
  ) === 'live';
const view = window.location.pathname.replace(/\/$/, '');
const statisticsView = view === '/stats' || view === '/dashboard' ? view : null;
const StatisticsPage = lazy(() => import('./StatisticsPage'));
const reviewing =
  window.location.pathname.replace(/\/$/, '') === '/route-review';
declare const __AERO_ART_PREVIEW__: boolean;
const ArtworkPreview = __AERO_ART_PREVIEW__
  ? lazy(() => import('./ArtworkPreview'))
  : null;
declare const __AERO_ART_MANAGEMENT__: boolean;
const ArtworkManagement = __AERO_ART_MANAGEMENT__ && /^\/artwork\/?$/.test(window.location.pathname)
  ? lazy(() => import('./ArtworkManagement'))
  : null;
const RouteReview = lazy(() => import('./RouteReview'));
createRoot(document.getElementById('root')!).render(
  statisticsView ? (
    <Appliance requirePin>
      <Suspense fallback={<p>Loading statistics…</p>}>
        <StatisticsPage view={statisticsView} />
      </Suspense>
    </Appliance>
  ) : ArtworkManagement ? (
    <Appliance>
      <Suspense fallback={<p>Loading artwork management…</p>}>
        <ArtworkManagement />
      </Suspense>
    </Appliance>
  ) : ArtworkPreview ? (
    <Appliance>
      <Suspense fallback={<p>Loading aircraft catalogue…</p>}>
        <ArtworkPreview />
      </Suspense>
    </Appliance>
  ) : reviewing ? (
    <Suspense fallback={<p>Loading route review…</p>}>
      <RouteReview />
    </Suspense>
  ) : live ? (
    import.meta.env.VITE_AERO_APPLIANCE_ENABLED === 'true' ? (
      <Appliance />
    ) : (
      <LiveApp />
    )
  ) : (
    <App />
  ),
);
