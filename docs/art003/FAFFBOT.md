# Faffbot one-off isolated Dot run

Use the exact immutable ART-003C Preview URL from the completion report. Read the [publisher contract](STORAGE.md) and the [003B publish body](MANAGEMENT.md) before the run. A planning operator must provision a fresh 32-byte hex bearer through an approved secret channel for this Dot. Put only its SHA-256 digest into the isolated Preview variable `AERO_ART003_PUBLISHER_SHA256`. Set `AERO_ART003_PUBLISHER_UNTIL` to a UTC instant after the one-off run and before the approved database pause. Configure both on the authorized Preview only. Vercel applies environment changes to a new deployment, so verify the resulting immutable endpoint and commit before authorizing the run. Use the shortest practical window and let the access expire or revoke it after the test. Do not include the bearer, PIN, gateway secret, API header dumps or provider credentials in a prompt, Drive file or report.

1. Read the ranked queue and select only the owner's `A35K/VIR` replacement request. If it is absent, stop with zero generation. Keep one run UUID and one claim UUID in the Dot's private working files. Use `claim` and `inspect` before generation. Read the `remaining` slots. Generate neutral first if it is missing, then Virgin Atlantic. A satisfied dependency takes no work. Check again immediately before each native image generation. Do not record encounters.
2. Generate in Faffbot using its native image tool. Reference the approved bundled A380, Beluga and narrow-body profiles as appropriate for angle, scale, lighting, silhouette and transparency. Use authentic A350-1000 proportions and a separate alpha background with clean margins. For the branded slot, render the Virgin Atlantic livery accurately and examine fuselage and tail text at normal and enlarged size. If text is misspelled, geometry fails or native image generation is unavailable, record the failure and release capacity. Do not use the rejected source as a new publication or switch to a paid service.
3. Store each untouched native PNG master in the approved artwork workspace with its slot, run ID and source reference. Recheck the lease, then run the following in Faffbot's workspace using Python with Pillow, NumPy and SciPy. It applies the ART-002 alpha taper, keeps the antialiased subject, pads without cropping and creates 1440 × 720 WebP q90 with alpha quality 100 and matched PNG. It verifies identical decoded alpha, dimensions, file caps and hashes.

   ```sh
   python3 scripts/art003-delivery.py master.png delivery
   ```

4. Use the private Faffbot secret in `ART003_TOKEN` and the verified full Preview origin in `PREVIEW`. Prepare each body locally from the contract. Supply actual slot metadata, current `next_revisions`, provenance, and both unwrapped base64 delivery files with the checksums from `delivery/checksums.json`. Include approved regular and compact placement in the payload. Call `start` before native generation. Call `publish` only after the Dot's spelling, transparency and geometry checks.

   ```sh
   curl --fail-with-body -sS -H "Authorization: Bearer ${ART003_TOKEN}" \
     "${PREVIEW}/api/artwork-publish"
   curl --fail-with-body -sS -H "Authorization: Bearer ${ART003_TOKEN}" \
     -H 'Content-Type: application/json' --data-binary @operation.json \
     "${PREVIEW}/api/artwork-publish"
   ```

5. Verify both publication receipts and the resolved queue. Confirm the new revision becomes selectable in the protected gallery's Virgin A350 case on the next visible refresh and appears in management history. Use an existing approved authenticated browser session for visual evidence. If the Dot cannot access one, report the machine receipt and have the planning agent verify the owner-view separately. Check text clearance and transparency at 1024 × 624 and 1024 × 768 where accessible. On replay, call `inspect` or rediscover the queue using the stored run and claim IDs. A complete request must cause zero new generation and zero replacement uploads. For a retry demonstration resend the exact successful body once and verify `duplicate:true`. Rely on the already-tested partial-upload path rather than deliberately corrupting a genuine asset.
6. Report elapsed time, slot count, file sizes and checksums, claim result, revision receipts, before/after display evidence, replay generation count, and any failure or pending owner evidence. Keep the untouched master and the audit. Close the one-off run. A future 03:00 Europe/London task may handle up to five ranked groups and ten illustrations per night. This handoff neither creates nor enables that recurring task, and live queue capture remains off.
