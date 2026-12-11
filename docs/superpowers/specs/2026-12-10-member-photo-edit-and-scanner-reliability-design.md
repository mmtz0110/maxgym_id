# Member Photo Editing and Scanner Reliability

## Intent

Make member photos dependable across registration, member editing, and attendance scanning. Staff should be able to replace a photo from the existing member edit action, and a scan should show the matching photo or a clear fallback.

## Goals

- Add an optional photo picker to the existing **Ubah member** form.
- Convert selected images to WebP in the browser, then upload or replace `<member UUID>/profile.webp` in the private `profile_images` bucket.
- Keep the stored member path and private signed-URL display behavior consistent with registration.
- Preserve the current member data if conversion fails; report photo failures distinctly if member details have already been saved.
- Make the scanner's shipped JavaScript cache-bust when code changes, display accurate camera/image decoder help, and keep camera, QR-image upload, and USB paths usable.
- Add explicit diagnostics for scanner script/camera startup and lifecycle failures where necessary.

## Non-goals

- Public image URLs, member-facing photo management, or photos for non-members.
- Changing attendance payload formats or attendance business rules.
- Applying migrations to a remote Supabase project or deploying the site from this workspace.

## Approaches

1. **Fixed path with Storage upsert (selected):** keep one `profile.webp` object per member and allow a staff-only Storage update for that exact path. This fits the existing API/path contract and minimizes changes. If a member already has a stored path, replacing the object does not need another database path update.
2. **Versioned paths with reference swap:** upload each replacement to a new path, update `members.profile_image_path`, and delete the old object after success. This keeps the old file until the new one is stored, but requires changing path validation, API rules, Storage policies, and cleanup logic.

## Current behavior and diagnosis

- Registration converts a selected image to WebP and uploads it, but the edit-record form uses generic field serialization and `saveAdminRecord('members')` never reads or uploads a photo.
- `uploadMemberProfileImage()` uses `upsert: false`, so it cannot replace an existing object at the member's fixed path.
- The private bucket/schema migration exists in `supabase/migrations`, but migrations are not applied by static deployment. The remote project status cannot be checked in this workspace.
- The scanner source uses jsQR for camera frames, while the scanner help text still describes both camera and image upload as using the same QR library. The `admin.js` script query version is stale, which can allow a deployed browser cache to keep an older scanner implementation.
- Real camera behavior is not yet confirmed in the browser. The shared browser currently shows the admin sign-in screen; no authenticated session is available for reproducing a scan.

## Design and behavior

- Add an optional, accessible image file input to the existing member edit modal, not to unrelated record forms.
- Ignore the file input when serializing member fields. Convert it before saving; invalid/unreadable files fail without updating member details.
- Save member details through the existing authenticated member API. If a photo was selected, upload WebP to the member's fixed bucket path with upsert enabled.
- Extend Storage permissions with a forward, idempotent migration that allows only authorized staff to update the same constrained object path. Keep select/insert/delete restrictions in place.
- For a member with an existing `profile_image_path`, do not call the path persistence endpoint after replacing the object: the path is already correct, and its failure-cleanup behavior would otherwise remove the just-updated object.
- For a member without a stored photo path, persist the path after upload; if persistence fails, remove the newly uploaded object and report the partial failure explicitly.
- Refresh the member table after saves, preserve existing photo path when no file is selected, and show separate status for details saved versus a photo not saved.
- Update cache-busting for admin/data-access scripts and correct scanner help text so the page uses the current camera decoder. Preserve jsQR for camera frames, Html5Qrcode for uploaded QR images, and USB scanner input.
- Explain operational manual steps after implementation: apply pending Supabase migrations to the intended project, deploy the updated static site, and hard-refresh/purge stale browser/CDN cache. Do not claim remote storage is configured until verified.

## Constraints

- The bucket remains private; only authorized staff may add, replace, read, and delete constrained member WebP paths.
- Signed URLs stay short-lived and are generated only for the scanned member.
- The existing browser camera requires secure-context access (HTTPS or localhost), camera permission, an available camera, and jsQR CDN availability.
- Keep changes surgical; do not make Bootstrap styling or unrelated application changes.

## Verification

- Regression tests prove edit registration payloads exclude raw File objects, WebP conversion precedes saving, photo replacement requests upsert, missing-photo member edits preserve existing paths, and partial failures are visible.
- Migration tests verify update access is role- and path-constrained.
- Scanner tests verify jsQR script order/cache busting, camera startup/errors/cleanup, and preserved image-upload/USB paths.
- Run the focused tests, the full `node --test` suite, and `git diff --check`.
- Authenticated camera and Supabase project verification remain manual unless the project session/credentials and camera are made available.
