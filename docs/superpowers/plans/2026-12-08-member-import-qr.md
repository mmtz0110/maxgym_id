# Member Import and QR Recovery Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a unified member identity that supports existing login accounts and imported operational-only members, with reliable QR creation.

**Architecture:** Backfill existing member profiles into a `members` registry while retaining their IDs and link. Repoint member-owned records to the registry, then add a row-based CSV import path that either creates a login account or an operational-only record without fabricated credentials.

**Tech Stack:** PostgreSQL migrations, Supabase JS, Vercel Node.js API routes, browser JavaScript, Node.js built-in test runner, PGlite.

**Spec:** `docs/superpowers/specs/2026-12-08-admin-scanner-services-members-design.md`

## Global Constraints

- Rows with email and password both empty create operational-only records; do not generate credentials.
- Email and password must be supplied together; a partial pair is rejected.
- Existing member IDs, QR payloads, and linked operational history remain unchanged.
- Successful new members receive a QR; failures remain visible and retryable from the member row.
- CSV passwords are never persisted in browser storage or logs.

## Review Focus

- Backfilling an existing member preserves every membership, attendance, QR, and sale reference; test migration fixture with all related rows.
- CSV quotes, commas, BOM, and line breaks do not shift member fields; test parser with quoted Indonesian names/addresses.
- Missing-both and partial credentials produce distinct row outcomes; test all three pair cases.
- One failed row does not hide successful imports or create a success-shaped batch result; test mixed success/failure response.
- QR insert races and a missing QR after import remain recoverable without duplicate records; test retry and unique conflict.

---

### Task 1: Create the Unified Member Registry

**Files:**
- Create: `supabase/migrations/20261208000000_unified_member_registry.sql`
- Modify: `tests/supabase/schema.test.js`
- Modify: `tests/supabase/rpcs.test.js`
- Modify: `tests/supabase/member-flow.test.js`

**Interfaces:**
- Produces `public.members` with stable `id`, nullable unique `profile_id`, member details, status, and optional source/legacy ID.
- Existing account-backed member records use their current `user_profiles.id` as `members.id` and `profile_id`.
- Member-owned foreign keys use `members.id`; account/admin actor foreign keys continue to use `user_profiles.id`.

- [ ] **Step 1: Add failing migration tests for existing and operational-only members**

Assert an existing account-backed member retains the same ID across `members`, Gym membership, PT membership, service transactions, attendance, sales, and QR rows. Assert a member with `profile_id = NULL` can be inserted without email or Auth credentials.

- [ ] **Step 2: Run focused SQL tests and verify they fail**

Run: `node --test tests/supabase/schema.test.js tests/supabase/rpcs.test.js tests/supabase/member-flow.test.js`
Expected: FAIL because the registry and migrated relationships do not exist.

- [ ] **Step 3: Add the forward-only member registry migration**

Create and backfill the registry before changing member foreign keys. Repoint the member-owned constraints and update dependent policies, views, and member RPCs to resolve names and access by registry ID while preserving account-backed `auth.uid()` behavior.

- [ ] **Step 4: Run focused SQL tests and verify they pass**

Run: `node --test tests/supabase/schema.test.js tests/supabase/rpcs.test.js tests/supabase/member-flow.test.js`
Expected: PASS with all legacy member-flow tests unchanged.

### Task 2: Add Safe Row-Based Member Import APIs

**Files:**
- Modify: `api/_shared/account-operations.js`
- Create: `api/import-members.js`
- Modify: `api/create-member.js`
- Modify: `api/manage-member.js`
- Modify: `tests/api/account-operations.test.js`
- Modify: `tests/api/routes.test.js`

**Interfaces:**
- `importMembers(request, dependencies)` returns `{ results: [{ rowNumber, status, memberId, accountType, error? }] }`.
- Each row requires `nama_lengkap`, `no_telepon`, and `tanggal_lahir`; credentials must be both present or both absent.
- Account rows create Auth, profile, and linked member records with existing rollback behavior.
- Operational rows create only a `members` record and no synthetic email/password.

- [ ] **Step 1: Add failing API tests for credentials, authorization, and partial row outcomes**

Assert only authorized cashier/super-admin requests can import. Test both-empty credentials, both-present credentials, partial pairs, invalid member fields, duplicate email, and one failed row alongside successful rows. Assert passwords are absent from returned results.

- [ ] **Step 2: Run API tests and verify they fail**

Run: `node --test tests/api/account-operations.test.js tests/api/routes.test.js`
Expected: FAIL because the batch endpoint and operational-member creation do not exist.

- [ ] **Step 3: Implement the batch route using existing account creation safeguards**

Validate the request and each row server-side. Reuse the current account creation/rollback path for login rows. Create operational rows through the privileged server client. Return explicit per-row outcomes without logging credential values or implying that failed rows were saved.

- [ ] **Step 4: Run API tests and verify they pass**

Run: `node --test tests/api/account-operations.test.js tests/api/routes.test.js`
Expected: PASS, including existing account creation tests.

### Task 3: Add CSV Preview, Import UI, and QR Retry

**Files:**
- Create: `assets/js/member-import.js`
- Modify: `admin/dashboard.html`
- Modify: `assets/js/data-access.js`
- Modify: `assets/js/admin.js`
- Modify: `tests/admin.test.js`
- Modify: `tests/supabase/admin-flow.test.js`
- Modify: `tests/supabase/data-access.test.js`

**Interfaces:**
- `parseMemberCsv(text)` returns parsed member rows and row-specific validation errors; it does not persist data.
- `MaxGymData.importMembers(rows)` calls `/api/import-members` and returns per-row results/errors.
- The admin member list uses the unified registry and exposes “Buat/Tampilkan QR” for login and operational members.

- [ ] **Step 1: Add failing parser, data-access, and admin UI tests**

Test BOM and quoted fields, credential pairing, import request mapping, preview totals, per-row errors, and QR creation/retry after import.

- [ ] **Step 2: Run focused tests and verify they fail**

Run: `node --test tests/admin.test.js tests/supabase/data-access.test.js`
Expected: FAIL because the parser, import API client, and import UI do not exist.

- [ ] **Step 3: Implement CSV preview and row result rendering**

Add a downloadable CSV header example, preview before submission, and a clear per-row result summary. Send credentials only in the import request; clear the selected file and parsed password values when the import completes or is cancelled.

- [ ] **Step 4: Implement unified member rendering and QR recovery**

Render both member kinds in existing admin lookups, search, reports, and QR source selection. On successful imports, create each QR idempotently; if QR creation fails, show that row's retryable “Buat/Tampilkan QR” action.

- [ ] **Step 5: Run focused UI/data tests**

Run: `node --test tests/admin.test.js tests/supabase/data-access.test.js tests/supabase/admin-flow.test.js`
Expected: PASS; existing account-backed member screens and QR payloads remain unchanged.

- [ ] **Step 6: Commit the member registry, import, and QR recovery changes**

### Task 4: Verify Migration Compatibility and Import Failures

**Files:**
- Modify: `tests/supabase/schema.test.js`
- Modify: `tests/supabase/member-flow.test.js`
- Modify: `tests/api/account-operations.test.js`

- [ ] **Step 1: Add regression cases for partial account creation and QR failure**

Assert failed profile/member writes roll back Auth accounts where possible, failed QR generation is reported separately from successful member creation, and retry does not duplicate the member or QR.

- [ ] **Step 2: Run the complete member-focused test set**

Run: `node --test tests/supabase/schema.test.js tests/supabase/member-flow.test.js tests/supabase/admin-flow.test.js tests/api/account-operations.test.js tests/api/routes.test.js tests/admin.test.js`
Expected: PASS with no fabricated credentials and no regression to existing member accounts.

- [ ] **Step 3: Commit the compatibility and import recovery tests**
