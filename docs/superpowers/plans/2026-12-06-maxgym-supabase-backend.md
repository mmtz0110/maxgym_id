# MaxGym Supabase Backend Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace MaxGym's demo `localStorage` business data with a Supabase Auth/PostgreSQL backend and enforce member, Kasir, and Super Admin access without seeded demo data.

**Architecture:** Use Supabase Auth for identities, normalized public tables with RLS for application data, SQL RPCs for atomic business operations, and Supabase Edge Functions for privileged account provisioning. Keep the existing static Vanilla JS frontend and tariff presentation while routing its reads/writes through a shared Supabase client/data-access layer.

**Tech Stack:** PostgreSQL/Supabase migrations, Supabase Auth, PostgREST/RLS/RPC, Supabase Edge Functions (Deno/TypeScript), Supabase JS v2, HTML/CSS/Vanilla JS, Node.js built-in tests.

**Spec:** `docs/superpowers/specs/2026-12-06-maxgym-supabase-schema-design.md`

## Global Constraints

- **Use Supabase Auth; do not store application passwords.**
- **Do not seed demo users, operational records, or demo transactions.**
- **Role values are `member`, `kasir`, and `super_admin`; role changes require a trusted Super Admin path.**
- **Public self-registration is removed; Kasir creates active member accounts without creating a Gym membership.**
- **Kasir cannot manage employee records, staff accounts, or payroll, including through direct calls.**
- **RLS is enabled on all application tables accessible through Supabase client APIs.**
- **Multi-row transactions affecting memberships, attendance, or product stock use atomic database functions.**
- **Keep existing prices and calculations from `assets/js/tarif.js`; no new prices or promo discount behavior.**
- **All non-auth business data moves from `localStorage`; Supabase Auth may use browser storage for its session.**
- **The app remains full-width with no viewport-edge gaps on phone, tablet, and desktop.**
- **Never expose `service_role` or other secret keys in frontend files or git.**
- **The initial database and UI have empty states; tester data is created through the application or Supabase Auth.**

## Review Focus

- **Member can forge a role or access another member’s rows:** test direct RLS queries and attempted profile-role updates for member/Kasir/Super Admin.
- **Concurrent approvals or retries grant duplicate memberships/bonuses:** test transaction locking and uniqueness in approval RPCs.
- **Concurrent cashiers oversell a product:** test stock decrement and sale insertion in a single transaction.
- **Repeated or misordered attendance scans corrupt the day record:** test one local-date check-in/check-out, duplicates, and check-out-before-check-in.
- **Auth/API outages appear as empty data or successful writes:** test explicit error states and distinguish empty result from request failure.

---

### Task 1: Create empty normalized schema and RLS foundation

**Files:**
- Create: `supabase/migrations/20261206220000_initial_schema.sql`
- Create: `tests/supabase/schema.test.js`
- Create: `package.json` and `package-lock.json` with `@electric-sql/pglite` as a development test dependency
- Modify: `docs/superpowers/specs/2026-12-06-maxgym-supabase-schema-design.md` only if a verified schema detail needs clarification

**Interfaces:**
- Consumes: Supabase `auth.users`, design doc table/role/relationship decisions.
- Produces: tables `user_profiles`, `gym_memberships`, `pt_memberships`, `service_transactions`, `promotions`, `employees`, `staff_accounts`, `employee_attendance`, `member_attendance`, `guard_attendance`, `products`, `sales`, `sale_items`, `expenses`, `payroll`, `gym_settings`, `qr_codes`, and `payout_report_rows`.
- Produces helper functions `public.current_app_role()`, `public.has_app_role(text[])`, and `public.can_access_module(text)`.
- Primary keys are UUID; add a unique nullable `legacy_id` only where current QR/import mapping needs it. `user_profiles.id` references `auth.users.id`; no passwords or demo rows.

- [ ] **Step 1: Add failing schema contract tests**

Assert every required table and role exists; passwords do not exist in `user_profiles`; no `INSERT` seed statements exist; every client-accessible application table enables RLS; foreign keys and uniqueness constraints exist for memberships, attendance, products, staff identities, and QR categories.

- [ ] **Step 2: Run `node --test tests/supabase/schema.test.js` and confirm the schema tests fail because the migration is absent**

- [ ] **Step 3: Implement the migration**

Create enums/check constraints and tables for user profiles, a single current Gym membership per member, PT membership records, service transactions, informational promotions, employee/staff records, separate attendance types, inventory and sales, expenses, payroll, singleton Gym settings, stable QR records, and manual payout rows. Add foreign keys, checks, unique constraints, indexes, updated-at triggers where required, and no inserts.

- [ ] **Step 4: Add safe role helpers and least-privilege RLS policies**

Members may read permitted own records; Kasir may operate member registration, attendance, products/sales, expenses, QR/reports, and Gym settings; only Super Admin may manage employee/staff/payroll. Prevent a member changing their own role. Use `SECURITY DEFINER` helpers with a fixed safe `search_path`, and grant only needed function execution.

- [ ] **Step 5: Run schema tests and inspect migration for empty initial state**

Run: `node --test tests/supabase/schema.test.js`
Expected: all assertions pass; no `auth.users` account or demo business rows are created.

### Task 2: Add authoritative atomic business RPCs

**Files:**
- Create: `supabase/migrations/20261206221000_business_rpcs.sql`
- Create: `tests/supabase/rpcs.test.js`

**Interfaces:**
- Consumes: Task 1 tables, role helpers, RLS model; exact tariff rules from `assets/js/tarif.js`.
- Produces RPCs:
  - `public.create_service_transaction(p_kind text, p_duration_months integer, p_pt_package text, p_payment_method text, p_receipt_name text, p_member_id uuid default null) -> uuid`
  - `public.approve_service_transaction(p_transaction_id uuid) -> uuid`
  - `public.reject_service_transaction(p_transaction_id uuid) -> uuid`
  - `public.process_cashier_service_transaction(p_member_id uuid, p_duration_months integer, p_payment_method text) -> uuid`
  - `public.record_attendance(p_category text, p_record_id uuid, p_action text, p_attendance_type text default 'gym') -> jsonb`
  - `public.record_manual_attendance(p_category text, p_record_id uuid, p_status text, p_attendance_type text default 'gym') -> uuid`
  - `public.update_manual_attendance(p_attendance_id uuid, p_category text, p_status text) -> uuid`
  - `public.delete_attendance_record(p_attendance_id uuid, p_category text) -> void`
  - `public.checkout_product_sale(p_items jsonb, p_member_id uuid, p_payment_method text) -> uuid`
- `create_service_transaction` accepts an optional target member UUID: members may only target themselves, while Kasir must provide the selected member. `process_cashier_service_transaction` creates and approves a cashier Gym extension atomically. Attendance timestamps are server-generated; scanner/member records default to Gym, while manual member attendance can be classified as Gym or PT for the existing split reports. All functions derive the actor from `auth.uid()`; do not trust a client-supplied actor/admin ID or total.

- [ ] **Step 1: Add failing RPC contract tests**

Use PGlite PostgreSQL integration tests with an isolated `auth.users`/`auth.uid()` harness to verify exact existing Gym/PT price outcomes, reject PT without active Gym membership, approve only pending transactions, update Gym/PT membership only on approval, apply bonus once, process cashier extensions atomically, reject duplicate/out-of-order scan actions, and reject checkout atomically when stock is insufficient. Keep the Supabase-compatible SQL test cases executable through the repository's Node test runner because this environment has no Supabase CLI or Docker daemon.

- [ ] **Step 2: Run `node --test tests/supabase/rpcs.test.js` and confirm the RPC contract tests fail**

- [ ] **Step 3: Implement transaction creation and approval RPCs**

Mirror the current status machine (`menunggu`, `disetujui`, `ditolak`) and tariff rules. Lock the target transaction and membership rows with `FOR UPDATE`; create/update membership and PT records in the same transaction as the status change. Use database-generated UUIDs/codes without accepting amounts from the browser.

- [ ] **Step 4: Implement scanner/manual attendance and POS checkout RPCs**

Use the `Asia/Jakarta` business timezone specified in the design, unique person/date rows, and atomic product stock decrement with sale header/items. Generate manual-attendance dates/times on the server. Reject duplicates, invalid order, invalid category, inactive products, and insufficient stock with structured errors.

- [ ] **Step 5: Add read-only report views and grants**

Provide role-filtered views or query surfaces for nine reports; keep manual payout rows as their own table and do not duplicate operational data.

- [ ] **Step 6: Run RPC contract tests and SQL static checks**

Run: `node --test tests/supabase/rpcs.test.js tests/supabase/schema.test.js`
Expected: business and security assertions pass; no browser-supplied price is authoritative.

### Task 3: Add trusted account-provisioning Edge Functions

**Files:**
- Create: `supabase/migrations/20261206222000_staff_management.sql`
- Create: `supabase/functions/create-member/index.ts`
- Create: `supabase/functions/create-member/handler.mjs`
- Create: `supabase/functions/manage-staff/index.ts`
- Create: `supabase/functions/manage-staff/handler.mjs`
- Create: `supabase/functions/_shared/authz.mjs`
- Create: `tests/supabase/functions.test.js`

**Interfaces:**
- Consumes: Task 1 `user_profiles` and RLS role helper; Task 2 role model.
- Produces `POST /functions/v1/create-member` accepting member profile fields and password; authenticated Kasir/Super Admin only; creates confirmed Auth user plus an active `member` profile, returns only non-secret fields and an `id`.
- Produces `POST /functions/v1/manage-staff` for Super Admin to invite/create/update/deactivate a Kasir/Super Admin account and linked staff profile.
- `SUPABASE_SERVICE_ROLE_KEY` is read only from Edge Function secrets; no service key is returned or committed.

- [ ] **Step 1: Add failing function and staff-RPC integration tests**

Cover missing/invalid JWT, role lookup from the canonical profile rather than token metadata, member caller, Kasir creating a member, Kasir attempting staff role assignment, Super Admin invite/update/deactivation, duplicate email, failed-account rollback, no Gym membership creation, atomic staff/profile persistence, and protection of the last active Super Admin.

- [ ] **Step 2: Run focused function tests and confirm failures**

- [ ] **Step 3: Implement shared JWT/role authorization**

Validate bearer token against Supabase Auth and load the canonical role from `user_profiles`; do not trust user metadata for role.

- [ ] **Step 4: Implement the two account functions and staff profile RPC**

Validate required fields and email uniqueness, call Auth Admin only server-side, persist role/profile/staff rows through a service-role-only atomic RPC, and return consistent JSON errors. Roll back/delete an Auth account if the profile transaction fails.

- [ ] **Step 5: Run function tests and syntax checks**

Run `node --test tests/supabase/functions.test.js` and syntax-check the Edge Function entrypoints. Deno/Supabase CLI deployment checks are unavailable in this environment; expected unauthorized requests do not create Auth users or profiles.

### Task 4: Add Supabase browser client and remove demo/local storage data layer

**Files:**
- Create: `assets/js/supabase-config.js`
- Create: `assets/js/supabase-client.js`
- Create: `assets/js/data-access.js`
- Modify: `assets/js/app.js`
- Modify: `assets/js/admin.js`
- Modify: `tests/app.test.js`
- Modify: `tests/admin.test.js`
- Create: `tests/supabase/data-access.test.js`
- Modify: `index.html`, `dashboard.html`, `layanan.html`, `riwayat.html`, `profil.html`, `admin/index.html`, and `admin/dashboard.html` to load the pinned SDK before the client.

**Interfaces:**
- Consumes: Tasks 1–3 tables/RPC/Edge Function contracts.
- Produces `window.maxGymSupabase` and `window.MaxGymData` async operations with consistent `{ data, error }` handling.
- `supabase-config.js` contains explicit blank URL/publishable-key placeholders only; it must not contain secrets.
- Auth session is managed by Supabase JS; business collections are never read from/written to `localStorage`.

- [ ] **Step 1: Add failing data-access tests**

Test explicit “configuration missing” errors, API error vs empty result, no business-data localStorage access, authenticated profile/role lookup, and RPC forwarding without caller-supplied authoritative user IDs or prices.

- [ ] **Step 2: Create client/config and data-access module**

Load Supabase JS v2.120.0 through a pinned CDN UMD script, following the site's existing classic-script setup; initialize once; expose minimal contract-tested async data functions. Fail visibly when project URL/key are not configured.

- [ ] **Step 3: Replace seed initialization and demo auth**

Remove `DEMO_DATA`, demo credential shortcuts, and `initializeStore` data seeding. Replace login/logout/route guards with Supabase Auth and fetch the current profile role. Stop admin rendering from automatically seeding demo business data. Remove any fallback that converts missing backend errors into success or seeded data.

- [ ] **Step 4: Make app startup asynchronous and role-aware**

Wait for Supabase session/profile before protected pages render; login member and admin through the same Auth system while keeping separate entry pages. Route `/admin/` by `kasir`/`super_admin`; never reveal a demo account.

- [ ] **Step 5: Run data access and existing tariff tests**

Run: `node --test tests/supabase/data-access.test.js tests/app.test.js tests/tarif.test.js`
Expected: no demo users or business data are seeded; tariff function tests remain unchanged and passing.

### Task 5: Migrate member workflows to Supabase

**Files:**
- Modify: `assets/js/app.js`
- Modify: `assets/js/data-access.js`
- Modify: `index.html`
- Modify: `dashboard.html`
- Modify: `layanan.html`
- Modify: `riwayat.html`
- Modify: `profil.html`
- Modify: `tests/app.test.js`
- Modify: `tests/admin.test.js`
- Create: `tests/supabase/member-flow.test.js`

**Interfaces:**
- Consumes: Task 4 client/auth/data-access; Task 2 transaction RPCs; Task 3 cashier account function.
- Produces member workflows for profile read/update, Gym/PT status, transaction list/detail, service transaction creation using RPCs, and Gym footer settings from Supabase.
- RLS makes member read scopes server-enforced; client filters are UX only.

- [x] **Step 1: Add failing member flow tests**

Test empty member state, profile read/update with restricted columns, authenticated-member query scoping for memberships/PT/transactions, dashboard mapping and query failures, no public registration form, tariff behavior, and PT blocked without an active Gym membership.

- [x] **Step 2: Connect dashboard/profile/history data reads**

Replace local collections with async queries and distinguish empty state from request failure.

- [x] **Step 3: Connect Gym/PT transaction creation**

Call the server RPC for all authoritative validation and display returned pending transaction; keep `tarif.js` client calculator for display only.

- [x] **Step 4: Connect profile edits and remove local business-data access**

Update only allowed profile fields; route password change/reset through Supabase Auth. Keep the cashier-created signup path and no member self-registration.

- [x] **Step 5: Run focused member flow and tariff tests**

Run: `node --test tests/supabase/member-flow.test.js tests/supabase/data-access.test.js tests/app.test.js tests/tarif.test.js`
Expected: all member reads/writes use Supabase and pricing behavior remains consistent.

### Task 6: Migrate admin, cashier, attendance, QR, reports, and settings

**Files:**
- Modify: `assets/js/admin.js`
- Modify: `assets/js/data-access.js`
- Modify: `admin/index.html`
- Modify: `admin/dashboard.html`
- Modify: `assets/js/app.js`
- Modify: `tests/admin.test.js`
- Create: `tests/supabase/admin-flow.test.js`

**Interfaces:**
- Consumes: Task 1 RLS, Task 2 RPCs/views, Task 3 account Edge Functions, Task 4 data-access module.
- Produces async admin flows for cashier-created member registration, service-transaction approval, CRUD modules, POS/sales, attendance scanner and manual attendance, QR identity, reports, Gym settings/footer, expenses, payroll, and staff management.
- Module IDs/role matrix remain those in `assets/js/app.js`; actions enforce the role at both UI and backend.

- [ ] **Step 1: Add failing admin flow tests**

Cover Kasir vs Super Admin module visibility and direct actions, cashier member creation, transaction approval/rejection, attendance duplicate/order checks, concurrent stock failure, QR persistence, report empty state, Gym setting footer, and unauthorized payroll/staff calls.

- [ ] **Step 2: Migrate member registration and service-transaction approval UI**

Use `create-member` Edge Function for cashier registration; remove the obsolete public-member-registration approval queue and use transaction RPCs for service approval/rejection.

- [ ] **Step 3: Migrate employee, staff, payroll, product, and expense CRUD**

Use table APIs behind RLS. Keep employee/staff/payroll actions Super Admin-only. Keep inventory separate from tariff definitions.

- [ ] **Step 4: Migrate attendance scanner/manual attendance and QR**

Keep camera/USB/image decoding in the browser; send decoded category/ID/action to attendance RPC. Persist QR records in `qr_codes`, with stable payloads and server-enforced access.

- [ ] **Step 5: Migrate POS, reports, settings, and footers**

Use atomic checkout RPC. Build report outputs from SQL views and manual payout rows; read/write singleton Gym settings; preserve PDF/DOC/ZIP client-side export behavior and explicit dependency failures.

- [ ] **Step 6: Run focused admin and full domain test suites**

Run: `node --test tests/supabase/admin-flow.test.js tests/admin.test.js tests/app.test.js tests/tarif.test.js`
Expected: role permissions hold for direct database calls and UI; empty data renders without demo fallbacks.

### Task 7: Remove remaining demo surfaces and document Supabase setup

**Files:**
- Modify: all HTML pages that currently show demo account helpers or reference app state.
- Modify: `README.md`
- Modify: `orchestrator.md`
- Modify: `instruction.md` without replacing unrelated user content
- Create: `supabase/config.toml` if needed by function/Auth settings
- Create: `supabase/README.md`
- Test: `tests/*.test.js`

**Interfaces:**
- Consumes: completed migration, functions, client integration, and auth/RLS contracts.
- Produces local setup/deploy documentation for Supabase URL/publishable key, Auth redirect and disabled public signup, migrations, Edge Function secrets/deploy, first Super Admin bootstrap, and tester account/data setup.
- No secret keys or account data are committed.

- [ ] **Step 1: Search for and remove remaining demo credentials, hardcoded user samples, and localStorage business keys**

Keep only legitimate empty-state copy and non-sensitive configuration placeholders.

- [ ] **Step 2: Document local Supabase config and deploy sequence**

Explain which key is public, which is an Edge Function secret, how the first Super Admin is bootstrapped, and that testers create all data. Do not claim production-ready payment processing.

- [ ] **Step 3: Run all tests, SQL checks, syntax/type checks, and `git diff --check`**

Run `node --test tests/*.test.js` plus PGlite migration/RPC integration tests and available Edge Function checks. Record unavailable remote Supabase deployment checks as such; do not claim remote deployment.

- [ ] **Step 4: Run browser smoke at phone, tablet, and desktop widths**

Verify empty states, member login, `/admin/` role routing, cashier registration, transactions, admin permissions, attendance, POS stock, QR, reports, Gym footer settings, and no horizontal overflow/console errors.

- [ ] **Step 5: Provide bootstrap/setup requirements to the user**

Do not commit credentials. Ask for project URL/publishable key only if the user wants a live Supabase project smoke test; never request the service-role secret in chat.
