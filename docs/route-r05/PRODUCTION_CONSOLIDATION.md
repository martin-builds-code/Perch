# AERO-PROD-001 v1.0 preparation evidence

The candidate starts at release HEAD `4d981da35583a15b31e9fbca5b13e7537182ef3f`. Compared with deployed runtime `b53f32517c68690f9bf533ef60fc95512ba2453f`, that HEAD only adds the Production release record. Main and the heads of draft PRs #5 and #6 are ancestors. No conflict resolution or feature cherry-pick was needed.

The Production adaptive guard now requires the original project, main, and explicit Production and R05 flags. The Vercel Git ref takes precedence over the server-configured fallback for manual uploads. The isolated Stage 3A Preview rules and expiring test principal are retained. On original-project Production, a missing R05 flag cannot silently switch enrichment to the process-local path. The candidate and main are explicitly disabled for Git-triggered Vercel deployment in this config. The current deployment is independent of this branch.

## Verification

- Focused adaptive budget, client, coordinator, live mode and trial-access tests passed.
- The compiled R05 HTTP harness passed 14 scenarios, including Production PIN rejection, a cache hit on the correct project and main, and fail-closed behavior with the R05 flag absent. It made one mocked HexDB call and zero external calls.
- The compiled server HTTP harness passed 20 scenarios including positional filtering, 15-second refresh, provider failure handling and historical route enrichment. The compiled route review harness passed nine scenarios.
- The live-default and R05-enabled Safari 15-targeted build, client and server TypeScript checks, ESLint and git diff whitespace check passed. This is build evidence. Hosted browser and physical iPad validation are pending.
- Public HTTPS returned 308 from apex to www, 200 at www, and 401 from session, aircraft and enrichment APIs without a session.
- Supabase reported ACTIVE_HEALTHY. A read-only query verified the live coordinator budget row and the 2,000 daily guard. The query did not reserve capacity or invoke a provider.

## Staging and release sequence

1. Securely reconcile Production settings on `perch-aero-pane` (`prj_Esh3e64v7aYtnf0vP7i5gzcipDnO`). The missing keys are `AERO_R05_ENABLED`, `AERO_R05_SOURCE_BRANCH`, `VITE_AERO_DEFAULT_LIVE`, `AERO_R05_DAILY_LIMIT`, `VITE_AERO_R05_ENABLED`, `AERO_R05_COORDINATOR_URL`, `AERO_R05_COORDINATOR_API_KEY`, `AERO_R05_COORDINATOR_SECRET` and `AERO_OBSERVATION_ELEVATION_M`. Verify the existing location, PIN and signing settings through protected access. The names alone cannot establish parity. Enable the approved live and adaptive flags, use `main` as the trusted manual-upload fallback, retain the 31 m elevation and the 2,000 daily limit.
2. Create a protected Production-configured deployment of the exact candidate with automatic domain assignment suppressed. Vercel documents `vercel deploy --prod --skip-domain`. For a source upload before the merge, preserve the candidate SHA in evidence and verify that the runtime ref is absent when relying on the trusted fallback. A conflicting platform Git ref must fail closed.
3. Confirm READY, original project, expected immutable URL and unchanged public aliases. Exercise the staged PIN boundary, default live display, coordinator admission, positions and routes through authorized access. Complete physical iPad acceptance if required by the reviewer.
4. After separate owner GO for the reviewed candidate, integrate the exact reviewed tree on main and promote the staged deployment on the original project. Both project domains already belong there. Confirm both live aliases resolve to the approved deployment, HTTPS, 308, PIN and live data. Recheck domain warnings. If DNS changes are required, pause for the applicable authorization.
5. If the cutover fails, restore both public aliases to the formerly working R05 deployment `dpl_2TzKATmfMHcuxWfAg8aRm8vggs9F` and verify the 308 and public application. Keep that Stage 3A deployment and the older original-project deployment `dpl_2WX2Y9nNudmiJCtYMcAaMofp7Yzw` available.

Staging was blocked in this execution. The Vercel connection lacks a verified no-domain deployment operation and protected cross-project transfer for secret values. A Production-targeted deployment without domain suppression could claim the current public domains. No Vercel or Supabase changes were applied.
