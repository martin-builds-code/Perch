# ART-003C private Storage and operational handoff

This document supersedes the bytea storage, provisioning and rollback sections of the 003B management handoff. It applies to the isolated, PIN-protected Preview on branch `aero-art-003a`.

## Migrations and safeguards

Apply the 003A and 003B migrations and then 005 through 008 in order, on the verified isolated database. Migration 006 refuses to proceed if retained bytea revisions exist. Export, copy and verify any such revisions before planning a migration on a different instance. This Preview had no retained bytea revisions. The 23 approved images still use bundled paths. Migration 007 makes the archive bucket private while retaining the original Virgin fixture paths and checksums.

New WebP and PNG objects share `r<revision>/<type>/<brand>/<digest>.<ext>` paths in the private `aero-art003-delivery` bucket. The digest suffix binds the stage to the claim, metadata, geometry and both full file checksums. Objects upload with overwrite disabled. The server re-reads both files by their reserved path and verifies their actual hashes. A short SQL transaction rechecks the claim, expected slot revision, dependency and presence of both stored files, then records the immutable revision and switches the active pointer. The old active artwork and its files remain available if upload or activation fails. A replay of successful identical input returns `duplicate:true` without another file transfer.

RLS accepts a server-only gateway capability and checks the particular bucket, object and stage state. Supabase receives the publishable key and a separate private capability header, never a project service-role key. The capability digest lives in a private table and the original is a sensitive branch-scoped Vercel variable. The application requires a valid PIN session for image delivery and management. It does not give clients a Storage token or anonymous download link. Owner writes require same-origin POST. The Faffbot bearer authorizes only the publisher operations. It cannot call the database gateway or use Storage directly.

Explicit publisher cleanup reserves only expired, unreferenced stages after an additional five-minute grace period. It attempts three pairs per call and leaves failed deletions eligible for a later retry. Storage RLS rechecks the discarded state and absence of any catalogue reference. This protects current, previous and rejected revisions. Use the Storage API for deletions rather than editing `storage.objects`. There is no scheduled cleanup in 003C.

## Publisher endpoint

Use `GET /api/artwork-publish` to list eligible groups. Use JSON POST to the same URL for the commands below, with `Authorization: Bearer <Faffbot secret>`. The unchanged 003B publishing payload is documented in [MANAGEMENT.md](MANAGEMENT.md).

| Action | Additional JSON fields | Result |
| --- | --- | --- |
| `claim` | `claim`, `run` UUIDv4, `type`, `brand` | Current lease and requested slots. Duplicate identity is safe. Limit five groups per run ID. |
| `inspect` | `claim` | Lease, `remaining`, `next_revisions` and `published` receipts, including checksums. Call before any generation. |
| `start` | `claim` | Records generation start once. |
| `publish` | `claim`, slot, next revision, metadata, placement, two base64 variants and their SHA-256 hashes | Validates, stages and activates, or returns a conflict without changing active art. |
| `release` / `fail` | `claim`, `reason` | Releases the lease. A genuine failure puts that request group on a one-hour cooldown. |
| `cleanup` | none | Counts for eligible, attempted and removed expired unreferenced pairs. |

A lease lasts 15 minutes. Recheck `expires_at` while working. If a lease ends but files already exist in the run workspace, keep the PNG master and derivatives. Acquire an eligible new claim and recheck the slot and expected revision before reusing the files. Use 409 to rediscover state. On 503 check receipts, then retry the same body once when the lease allows. Do not generate a second image to recover an HTTP error. A 400 response requires correcting the input.

The operator alias table controls aircraft-type-specific exact matches and approved prefixes. EAG/AT76 uses existing Aer Lingus Regional artwork, UKP/EC35 maps to NPAS and HLE75/HELMED75 map exactly to NWAA for EC35/H135. Current contrary operating or livery evidence vetoes the alias. The rule never edits displayed aircraft or operator identity. NWAA has no approved dedicated artwork yet and falls through the existing safe artwork hierarchy.

## Capacity, caching and rollback

Supabase currently lists Free limits of 1 GB Storage, 500 MB database size per project, and separate 5 GB uncached and 5 GB cached organization egress quotas per month. Account-wide use matters because Aero Pane shares its free organization with M24. At 0.5–2 MiB for the two delivery variants, 300 revisions occupy about 150–600 MiB and 500 occupy about 250–1,000 MiB. The individual file limit is 1 MiB. Master PNGs live in the approved artwork workspace, outside the delivery bucket. The active manifest is bounded at 512 entries. Management pages through retained revisions. No application cap allocates 40 MiB to file storage.

The PIN-protected proxy gives browsers a private, immutable 24-hour image cache and sets no external write capability. Budget conservatively for uncached transfers through the Vercel proxy. A 100 KiB WebP fetched 300 times per day would use about 0.9 GB per 30 days before other traffic. The catalogue version request returns a small response when the content stays the same and the browser receives HTTP 304. Visible gallery checks continue at 30 seconds, with the existing 12-second process cache. Initial manifest and private PNG fallback traffic still count. These are workload estimates, and the published allowances are plan limits. Verify actual organization usage before any production release.

On an individual artwork problem, reject the active revision with a reason. Restore a previous approved revision only after explicit review, by changing the active pointer transactionally and retaining both files. Never reactivate the rejected Virgin source. For code rollback before any genuine 003C publication, the 003B immutable Preview still serves its bundled gallery and active metadata, but cannot read new delivery objects or the now-private archived fixture. Keep the migrations, audit and private buckets. After genuine publication, use a storage-aware rollback or review each affected slot before falling back to older code. Leave live capture and recurring work disabled until separately approved.

[Supabase billing limits](https://supabase.com/docs/guides/platform/billing-on-supabase) · [Supabase egress quotas](https://supabase.com/docs/guides/platform/manage-your-usage/egress)
