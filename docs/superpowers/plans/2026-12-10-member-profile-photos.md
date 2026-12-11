# Member Profile Photos Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add optional member registration photos, convert selected browser-readable images to WebP before private Storage upload, and show a member's photo during attendance scans.

**Architecture:** Keep the existing registration and scanner flows. Add a private Storage bucket policy and a nullable path on the unified `members` record, persist that path through the existing staff-only member API, and generate a short-lived signed URL only for the scanned member.

**Tech Stack:** Vanilla JavaScript, Supabase Storage/Postgres, existing Node.js test suite.

**Spec:** [2026-12-10-member-profile-photos-design.md](../specs/2026-12-10-member-profile-photos-design.md)

## Global Constraints

- Accept an optional image during the shared member-registration flow.
- Convert browser-decodable image files to WebP before uploading.
- Store only the Storage object path with the member record.
- Keep profile photos private and create a short-lived URL only for the scanned member.
- Show a clear no-photo state and explicit upload failures.
- Browser conversion can accept only formats the active browser can decode.
- The photo is optional so staff can complete registration if a member has no image available.
- Existing member accounts and records without a stored photo continue to scan normally.
- Migration and Storage policies must be safe to apply when the bucket already exists.

## Review Focus

- Unsupported, corrupt, or empty image files must fail before member creation; test that the create API is not called.
- Storage upload or path-save failures after member creation must not appear as full success; test explicit partial-failure feedback and cleanup behavior.
- A forged photo path or unauthorized role must not let clients attach a path; test API validation and Storage RLS.
- Missing photos and signed-URL errors must leave scan identity and attendance actions usable; test both states.
- A slower signed-URL response for an earlier scan must never replace the photo for a later member; test out-of-order responses.

---

### Task 1: Persist private member photo paths

**Files:**
- Create: `supabase/migrations/20261210004000_member_profile_images.sql`
- Modify: `api/_shared/account-operations.js`
- Modify: `assets/js/data-access.js`
- Modify: `assets/js/admin.js`
- Test: `tests/supabase/schema.test.js`
- Test: `tests/api/account-operations.test.js`
- Test: `tests/supabase/admin-flow.test.js`
- Test: `tests/admin.test.js`

**Interfaces:**
- `members.profile_image_path`: nullable Storage object path.
- `updateAdminMemberProfileImage(memberId, path)`: calls `/api/manage-member` with action `set_profile_image`; the staff-authenticated API accepts only the path `<member UUID>/profile.webp` and updates the matching member.
- `createMemberProfileImageUrl(path)`: returns `{ data: { url }, error }` using a 300-second signed URL.
- `uploadMemberProfileImage(memberId, webpBlob)`: uploads `image/webp` to `<member UUID>/profile.webp` without replacing an existing object.
- `removeMemberProfileImage(path)`: removes a just-uploaded object when path persistence fails.
- `mapAdminWorkspace()` exposes `members.profile_image_path` as `profileImagePath` for account-backed and operational entries.

- [ ] **Step 1: Write failing schema and API tests**

Add tests asserting the migration adds a nullable path, configures the existing-or-new `profile_images` bucket as private for `image/webp` objects, and grants authenticated `kasir` and `super_admin` roles insert/select/delete access while denying other roles. Add operation tests that `set_profile_image` accepts only the exact member-scoped `.webp` path and invalid paths fail without updating the row. Extend the admin workspace contract and `mapAdminWorkspace()` tests to require the field and map it for both registry entry types. Test that Storage methods upload `image/webp`, return a 300-second signed URL, and remove an uploaded object if path persistence fails.

- [ ] **Step 2: Run the focused tests and verify failure**

Run: `node --test tests/supabase/schema.test.js tests/api/account-operations.test.js tests/supabase/admin-flow.test.js tests/admin.test.js`

Expected: FAIL because the migration, path field, API operation, and workspace mapping are not implemented.

- [ ] **Step 3: Implement the migration and staff-only path persistence**

Create the migration idempotently: add `members.profile_image_path`, configure `profile_images` as private with WebP-only objects, and create staff-only Storage policies. Extend `manageMember` with a narrowly validated profile-image update action; do not make `members` directly writable from the browser. Add `uploadMemberProfileImage`, `createMemberProfileImageUrl`, and `removeMemberProfileImage` to `assets/js/data-access.js`; use the 300-second signed URL lifetime and surface Storage errors.

- [ ] **Step 4: Run focused tests and verify success**

Run: `node --test tests/supabase/schema.test.js tests/api/account-operations.test.js tests/supabase/admin-flow.test.js tests/admin.test.js`

Expected: PASS with no role or migration regressions.

### Task 2: Convert and upload during member registration

**Files:**
- Modify: `admin/dashboard.html`
- Modify: `assets/js/admin.js`
- Modify: `assets/js/data-access.js`
- Test: `tests/admin.test.js`
- Test: `tests/supabase/admin-flow.test.js`

**Interfaces:**
- `convertMemberProfileImage(file)`: returns a WebP `Blob`, or throws a visible error if the file is invalid, cannot be decoded, or WebP encoding is unavailable.
- Registration calls conversion before `createAdminMember`, uploads only the WebP after receiving the new member ID, then calls `updateAdminMemberProfileImage`.

- [ ] **Step 1: Write failing conversion and registration-flow tests**

Test a PNG/JPEG fixture converts to an `image/webp` Blob and unsupported or invalid files reject. Test the registration form converts before creating the member, uploads to the new member ID, saves the returned path, and leaves registration uncalled when conversion fails. Test upload/path-save failures show an explicit partial result rather than a success notice.

- [ ] **Step 2: Run the focused tests and verify failure**

Run: `node --test tests/admin.test.js tests/supabase/admin-flow.test.js`

Expected: FAIL because the file input, converter, and upload flow are not implemented.

- [ ] **Step 3: Implement the optional photo picker and WebP registration flow**

Add an accessible optional image input (`accept="image/*"`) to the shared member-registration form. Convert the selected browser-decodable file to WebP before account creation; verify the encoder actually returns `image/webp`. After creation, upload the WebP under the new member ID and persist its path. Keep the form usable without a photo, and show a clear partial-failure message if persistence fails after creation.

- [ ] **Step 4: Run focused tests and verify success**

Run: `node --test tests/admin.test.js tests/supabase/admin-flow.test.js`

Expected: PASS for empty-photo registration, successful WebP upload, conversion failures, and explicit upload failures.

### Task 3: Show the member photo at attendance scan

**Files:**
- Modify: `assets/js/admin.js`
- Modify: `assets/css/admin.css`
- Test: `tests/admin.test.js`

**Interfaces:**
- `mapAdminWorkspace()` maps `members.profile_image_path` to `profileImagePath` for both account-backed and operational registry entries.
- Scanner identity records for members include `profileImagePath`.
- Only the currently scanned member's path is passed to `createMemberProfileImageUrl`.

- [ ] **Step 1: Write failing scanner display tests**

Test that a member scan shows the matching photo using a signed URL, a member without a photo shows the no-photo state while retaining identity and attendance controls, signed-URL errors do not hide the identity, and out-of-order URL responses cannot replace a newer scan's photo.

- [ ] **Step 2: Run the focused tests and verify failure**

Run: `node --test tests/admin.test.js`

Expected: FAIL because the scanner has no profile-photo rendering or signed-URL loading.

- [ ] **Step 3: Implement the scanner photo panel**

Add an accessible image and neutral no-photo state to the existing scanner identity panel. Load a short-lived URL only for the scanned member, clear the previous image immediately, and ignore stale asynchronous responses. Keep attendance feedback and scan actions available if URL generation fails.

- [ ] **Step 4: Run focused tests and verify success**

Run: `node --test tests/admin.test.js`

Expected: PASS for photo, empty, URL-error, and overlapping-scan states.

### Task 4: Verify the integrated member-photo flow

**Files:**
- Test: `tests/admin.test.js`
- Test: `tests/api/account-operations.test.js`
- Test: `tests/supabase/admin-flow.test.js`
- Test: `tests/supabase/schema.test.js`

- [x] **Step 1: Run the full test suite**

Run: `node --test`

Expected: all tests pass.

- [ ] **Step 2: Run the admin UI and exercise the flow**

Browser verification is blocked in this environment: the admin dashboard redirects to sign-in and no authenticated session or test account is available. The registration and scanner behaviors are covered by the focused Node test harnesses.

Verify a browser-readable image is converted and stored as WebP, the new member's scan shows that photo, a member with no photo still scans and can check in, and an invalid or failed upload shows an explicit message without claiming full success. Check mobile layout and browser console.

- [x] **Step 3: Check the final diff**

Run: `git diff --check`

Expected: no whitespace errors or unrelated edits.
