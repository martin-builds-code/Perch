# AERO-ART-003B management and publication

Open `/artwork` directly on the protected ART-003 Preview and sign in with the existing Aero Pane PIN. Catalogue decisions require a reason. **Reject** and **Disable** retire the displayed revision immediately in the catalogue. **Request replacement** keeps an approved revision active until a valid replacement commits. The catalogue keeps retired metadata and files for review. The gallery rechecks every 30 seconds while visible, with a 12-second process cache, and uses the existing safe resolver when a revision is absent.

Search by aircraft type, manufacturer, model or brand. The revision selector includes retired assets, and History shows the corresponding decisions. Choose **Raise priority** to put a group above frequency-ranked groups. **Restore frequency order** clears the override. Within either tier the order is encounter count descending, oldest request first, then type and brand. An owner decision can create a request with zero observed encounters. Preview stores the request date in its first/last fields until actual capture is authorized. Generic fallback asset IDs are presentation defaults and have no aircraft-type replacement request.

Only record aliases after confirming the type and target visual family are compatible. The server requires an active target and rejects cycles, chains, existing source artwork and source types with queue history. Aliases select an image without changing aircraft identification. Review title and tail livery text at normal and enlarged sizes before submitting future files. Aircraft identity and actual registration remain separate from artwork.

## Restricted publisher contract

The isolated Preview exposes `GET /api/artwork-publish` for ranked eligible groups and `POST` for all actions. Supply `Authorization: Bearer <publisher-token>` and JSON for POST. The token cannot sign in to the owner page, modify priorities, reject art, edit aliases, record sightings or call the database gateway. The owner cookie cannot authorize publication. Changes to owner state require a PIN session and same-origin POST.

For 003C, generate a new random 32-byte token encoded as 64 lowercase hex characters and store it in the approved Faffbot secret store. Set only its SHA-256 digest as sensitive `AERO_ART003_PUBLISHER_SHA256` in the exact authorized Preview deployment configuration. The independently generated `AERO_ART003_GATEWAY` secret stays in Vercel; only its digest is kept in `art003.gateway`. Grant no service-role or database access to Faffbot. Revoke by removing the publisher digest and retiring its authorized deployment. Scope credentials and verify immutable deployment URLs before activation. No hosted publisher credential is provisioned by 003B.

Examples assume the secret store supplies `ART003_TOKEN` and `PREVIEW` is the immutable protected Preview URL:

```sh
curl --fail-with-body -H "Authorization: Bearer ${ART003_TOKEN}" \
  "${PREVIEW}/api/artwork-publish"
curl --fail-with-body -H "Authorization: Bearer ${ART003_TOKEN}" \
  -H 'Content-Type: application/json' --data-binary @claim.json \
  "${PREVIEW}/api/artwork-publish"
```

Use random UUIDv4 values for `run` and `claim`. Keep the same claim ID when recovering an interrupted HTTP request. Create a fresh one after an expired, released or failed claim. The claim response includes `requested`, `status` and `expires_at`. The ranked list includes current `missing` and `next_revisions` by slot. Recheck dependencies after each result and use the latest revision information from the queue before claiming. A held claim keeps other clients from claiming that group. Its dependencies are rechecked again at publication.

```json
{"action":"claim","run":"<run UUIDv4>","claim":"<claim UUIDv4>","type":"A35K","brand":"VIR"}
```

Send `{"action":"start","claim":"<claim UUIDv4>"}` when generation begins. Release unused leases with `release` and a reason. Report a failed attempt with `fail` and a reason. A genuine failure backs off that group for one hour. The lease is 15 minutes and expires automatically on the server. Generation history contains only started claims. A successful last slot completes the claim. Repeating the same successful publication is idempotent even if its HTTP reply was lost. Reusing its identity with different bytes or metadata returns a conflict.

Send each illustration as a pair in one JSON object. This keeps the activation transaction independent of HTTP retries or a worker stopping mid-upload. Use unwrapped, canonical base64 and SHA-256 of the actual raw bytes. Generate the two files from the same transparent 2:1 master with identical alpha. Prefer 1440×720 WebP and matched PNG, keep each file at or below 1 MiB, and use the PNG fallback. The gateway decodes both formats, enforces size/pixel ceilings and matching dimensions and alpha, calculates silhouette metadata, and verifies checksums. Metadata must name the correct canonical aircraft variant, brand and provenance. Placement coordinates are CSS pixels. Test representative silhouettes in the protected gallery before enabling unattended runs.

```json
{
  "action":"publish", "claim":"<claim UUIDv4>", "type":"A35K", "brand":"VIR",
  "revision":2, "manufacturer":"Airbus", "model":"A350-1000",
  "provenance":"<source and generation reference>",
  "regular":{"width":650,"left":0,"top":48},
  "compact":{"width":515,"left":0,"top":44},
  "png":"<base64 PNG>", "webp":"<base64 WebP>",
  "pngSha256":"<64 lowercase hex>", "webpSha256":"<64 lowercase hex>"
}
```

When a group needs neutral and branded files, publish the neutral slot first using the same claim. If another valid claim fills it, use the shared revision after the dependency check. A stale revision, wrong slot, conflicting lease or already-satisfied dependency returns HTTP 409. Recheck rather than overwriting. Upload errors return 400. Coordination or database errors return 503 and leave active artwork intact. The publisher must bound retries. A future 03:00 Europe/London run may claim at most five groups under one run ID and publish at most the ten originally requested pairs. This stage schedules no task.

## Isolated migrations and rollback

For a fresh isolated database, apply `001_catalogue.sql`, `002_storage.sql`, seed the same 23 approved assets and any designated test fixture according to the 003A README, then apply `003_management.sql` and `004_virgin_rejection.sql`. The 003B test instance received the management schema and its final atomic replacement refinement in two transactions. The checked-in `003_management.sql` contains the consolidated install. The 004 migration records the owner's one-time decision on the existing fixture and preserves the original storage paths.

A bounded private table stores new paired bytes and image metadata in the same transaction. There is a 40 MiB aggregate delivery budget and a 128-entry active catalogue ceiling. Retired payloads count toward that budget. Keep original masters separately and review archiving before growing the library. Owner and publisher requests go through the gated Preview API. Stock 003A images retain their original bundle and storage locations. No source or environment change was made to the ADS-B/R05 pipeline. Encounter capture stays disabled, with the original whole-snapshot filter and rolling deduplication intact.

To roll back the UI, use the verified 003A immutable Preview. It can still read the active catalogue with the owner rejection in place. Retain the 003B database and audit trail. Revoke the publisher first if it is ever enabled, stop active test claims and remove only the branch-specific management gateway when closing the Preview. Retiring an individual artwork revision is an audited management action. Review any restoration of an older approved revision separately. Production migration, master archival at scale, live encounter capture and a durable Preview slot are separate decisions.
