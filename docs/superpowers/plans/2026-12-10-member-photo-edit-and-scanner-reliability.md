# Member Photo Editing and Scanner Reliability Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Allow staff to replace member photos through the existing edit action, persist them reliably in private Supabase Storage, and make the shipped camera scanner behavior clear and current.

**Architecture:** Keep the existing `<member UUID>/profile.webp` path and add a forward Storage migration granting staff-only update access to that exact object. Reuse browser WebP conversion and the existing signed-URL attendance display. Update the member edit flow to save fields and an optional converted photo with explicit partial-failure feedback; update scanner asset cache-busting and decoder instructions without changing the existing jsQR-camera, Html5Qrcode-image, or USB flows.

**Tech Stack:** Vanilla JavaScript, Supabase Storage/PostgreSQL migrations, HTML, Node.js `node:test`.

**Spec:** [2026-12-10-member-photo-edit-and-scanner-reliability-design.md](../specs/2026-12-10-member-photo-edit-and-scanner-reliability-design.md)

## Global Constraints

- The bucket remains private; only authorized staff may add, replace, read, and delete constrained member WebP paths.
- Signed URLs stay short-lived and are generated only for the scanned member.
- The existing browser camera requires secure-context access (HTTPS or localhost), camera permission, an available camera, and jsQR CDN availability.
- Keep changes surgical; do not make Bootstrap styling or unrelated application changes.

## Review Focus

- Replacing an existing photo must use authorized Storage upsert for the same member path; test the upload options and update policy.
- Invalid/unreadable file conversion must not save member edits; test the member API is not called after conversion failure.
- If member fields save but photo upload/path persistence fails, the UI must identify the partial result rather than claim full success; test each failure.
- A member with no new photo must retain existing photo metadata; test the update payload excludes the file and photo path.
- Cache/deployment must load current scanner code and accurately distinguish camera jsQR from image Html5Qrcode; test the script version and UI help/error copy.

---

### Task 1: Enable safe fixed-path photo replacement

**Files:**
- Create: `supabase/migrations/20261210005000_member_profile_image_upsert.sql`
- Modify: `assets/js/data-access.js`
- Test: `tests/supabase/schema.test.js`
- Test: `tests/supabase/admin-flow.test.js`
- Modify: `README.md`

**Interfaces:**
- `uploadMemberProfileImage(memberId, webpBlob)` retains its current signature and uploads to `<member UUID>/profile.webp` with `contentType: 'image/webp'` and `upsert: true`.
- Storage update access is granted only for the constrained `profile_images` member path and authenticated `kasir`/`super_admin` roles.

- [ ] **Step 1: Write failing migration and upload contract tests**

Add tests that the forward migration creates a staff-role- and path-constrained `UPDATE` policy for `storage.objects`, and that image upload uses the exact member path, WebP content type, and `upsert: true`.

- [ ] **Step 2: Run focused tests and verify failure**

Run: `node --test tests/supabase/schema.test.js tests/supabase/admin-flow.test.js`

Expected: FAIL because the forward update policy and upsert upload option are missing.

- [ ] **Step 3: Add the forward migration and update the upload contract**

Keep the existing migration immutable for projects that may already have applied it. Add a new migration granting `UPDATE` to `authenticated` and an `UPDATE` policy whose `USING` and `WITH CHECK` restrict both bucket and exact UUID `profile.webp` path to `kasir` and `super_admin`. Change upload to `upsert: true`; preserve upload errors.

- [ ] **Step 4: Document the required Supabase operation**

Update the README setup instructions to state that migration files must be applied to the intended Supabase project and that `profile_images` must be private with the member-photo migrations applied. Do not claim remote migrations or deployment have already run.

- [ ] **Step 5: Run focused tests**

Run: `node --test tests/supabase/schema.test.js tests/supabase/admin-flow.test.js`

Expected: PASS for schema restrictions and the upsert contract.

### Task 2: Add optional photo replacement to member editing

**Files:**
- Modify: `assets/js/admin.js`
- Test: `tests/admin.test.js`
- Test: `tests/supabase/admin-flow.test.js`

**Interfaces:**
- The edit-only field is `profile_image`, an optional `image/*` file input; it is not included in the `/api/manage-member` data payload.
- Reuse `convertMemberProfileImage(file)`, `uploadMemberProfileImage(memberId, webpBlob)`, and `updateAdminMemberProfileImage(memberId, path)`.

- [ ] **Step 1: Write failing edit-flow tests**

Test that the member edit modal exposes an optional image picker, conversion completes before member changes are saved, only the WebP is uploaded, a member without a stored photo has its path persisted after upload, and an existing fixed path is replaced without calling path persistence/cleanup. Test that selecting no image preserves member photo state, conversion failure prevents member updates, and upload/path errors report the saved member fields as a partial result.

- [ ] **Step 2: Run focused tests and verify failure**

Run: `node --test tests/admin.test.js tests/supabase/admin-flow.test.js`

Expected: FAIL because the edit modal and edit submission do not currently process profile photos.

- [ ] **Step 3: Add the edit-only picker and photo save handling**

Render the accessible file input only for member edits. Read its selected `File` separately from `valuesFromForm()`, convert it before saving member data, then upload after member data has saved. If the record already has the fixed photo path, do not call `updateAdminMemberProfileImage()` because it would perform unnecessary path persistence and cleanup. Otherwise save the uploaded path and surface a distinct partial-error notice if photo persistence fails. Refresh the table after saves.

- [ ] **Step 4: Run focused tests**

Run: `node --test tests/admin.test.js tests/supabase/admin-flow.test.js`

Expected: PASS for edit, preserve, replacement, invalid-file, and partial-failure flows.

### Task 3: Refresh scanner assets and diagnostics

**Files:**
- Modify: `admin/dashboard.html`
- Modify: `assets/js/admin.js`
- Test: `tests/admin.test.js`

**Interfaces:**
- Live camera continues to use jsQR 1.4.0; static QR image upload continues to use Html5Qrcode; USB payload input remains unchanged.

- [ ] **Step 1: Write failing scanner freshness and help tests**

Assert the admin and data-access script URLs use a new cache version, scanner help accurately says camera uses jsQR and uploaded QR images use Html5Qrcode, and image-decoder errors do not imply that camera decoding uses Html5Qrcode.

- [ ] **Step 2: Run focused test and verify failure**

Run: `node --test tests/admin.test.js`

Expected: FAIL because script cache keys and scanner help/error wording are stale.

- [ ] **Step 3: Update cache keys and scanner instructions**

Bump the admin and data-access query versions in `admin/dashboard.html`. Correct the scanner note and Html5Qrcode error copy while retaining jsQR's explicit camera missing-library and permission feedback. Do not alter Bootstrap styling or scanner business logic.

- [ ] **Step 4: Run focused tests**

Run: `node --test tests/admin.test.js`

Expected: PASS for scanner asset freshness, accurate help copy, camera error messaging, QR image upload, and USB behavior.

### Task 4: Integrated verification

**Files:**
- Verify: `tests/admin.test.js`
- Verify: `tests/supabase/admin-flow.test.js`
- Verify: `tests/supabase/schema.test.js`
- Verify: `README.md`

- [ ] **Step 1: Run the complete test suite**

Run: `node --test`

Expected: all tests pass.

- [ ] **Step 2: Run final whitespace validation**

Run: `git diff --check`

Expected: no whitespace errors.

- [ ] **Step 3: Record manual deployment requirements**

Confirm the final response states that the target Supabase project must have all required migrations applied, the static app must be deployed, and stale browser/CDN cache may require a hard refresh or purge. No remote verification can be claimed without project access.
