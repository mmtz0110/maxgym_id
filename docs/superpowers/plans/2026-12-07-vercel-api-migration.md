# Vercel API Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace Supabase Edge Function account workflows with same-origin Vercel API routes while keeping Supabase secrets server-side and ordinary table CRUD protected by RLS.

**Architecture:** Vercel Node.js functions under `/api` handle member creation/status and staff account administration. The API validates the caller's Supabase session and role before privileged Supabase Auth/database calls; browser CRUD and existing business RPCs continue through the public Supabase client and RLS.

**Tech Stack:** Vercel Node.js Functions, Node.js, `@supabase/supabase-js` 2.x, Supabase Auth/Postgres RLS/RPC, Node test runner.

**Spec:** [2026-12-07-vercel-api-migration-design.md](../specs/2026-12-07-vercel-api-migration-design.md)

## Global Constraints

- Keep all secret/service-role credentials exclusively in server-side environment variables.
- Keep direct browser CRUD subject to the existing role-aware RLS policies.
- Preserve request validation, role checks, rollback behavior, and existing UI behavior.
- Remove the application's runtime dependency on Supabase Edge Functions only after Vercel API parity is verified.
- Do not automatically delete already-deployed remote Edge Functions before Vercel routes have been deployed and verified.
- Browser config may contain only the Supabase URL and publishable key.
- Previously exposed Supabase secrets must be rotated before production use.

## Review Focus

- **Missing, expired, malformed, or forged bearer token:** API must reject the request before any privileged database/Auth call. Test in Task 2.
- **Active user with wrong role or inactive profile:** API must enforce DB-backed role/status and reject. Test in Task 2.
- **Duplicate email, invalid birth date, malformed IDs, and unsupported staff actions:** API must return explicit client errors without partial accounts. Tests in Task 2.
- **Profile/RPC failure after Auth account creation or staff email update:** API must roll back Auth changes and report rollback failure distinctly. Tests in Task 2.
- **Vercel request body variants and upstream failure response:** routes must produce valid JSON/status and frontend must display the useful error. Tests in Tasks 3–4.

---

### Task 1: Secure Local and Vercel Environment Configuration

**Files:**
- Modify: `.gitignore`
- Create: `.env.example`
- Modify: `supabase/.env.example` (replace any actual secret value with a placeholder before any later removal)
- Modify: `package.json`
- Modify: `package-lock.json`
- Test: `tests/api/config.test.js`

**Interfaces:**
- Server variables: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`.
- Browser config remains separate and public: URL plus publishable key only.

- [ ] **Step 1: Write failing environment safety tests**

Add tests that parse the environment examples and assert the server secret value is a placeholder, that the browser config does not define or export a secret/service-role key, and that `.gitignore` excludes root `.env.local`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/api/config.test.js`
Expected: FAIL because root environment configuration/dependency are not in place and the Supabase example currently contains a non-placeholder secret.

- [ ] **Step 3: Implement safe environment setup**

Add root `.env.local` to `.gitignore`; add a root `.env.example` with placeholders only; replace the exposed value in `supabase/.env.example` with a placeholder (or remove that file when Task 5 removes Edge-specific setup); add `@supabase/supabase-js` as a direct dependency at the version already used by the app/Edge handlers; remove `@supabase/server` if unused.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/api/config.test.js`
Expected: PASS; no actual secret values appear in examples or browser configuration.

- [ ] **Step 5: Commit**

```bash
git add .gitignore .env.example supabase/.env.example package.json package-lock.json tests/api/config.test.js
git commit -m "chore: secure Vercel environment configuration"
```

### Task 2: Port Privileged Account Operations to Server-Side API Services

**Files:**
- Create: `api/_shared/authz.js`
- Create: `api/_shared/account-operations.js`
- Test: `tests/api/account-operations.test.js`
- Reference behavior: `supabase/functions/_shared/authz.mjs`, `supabase/functions/create-member/handler.mjs`, `supabase/functions/manage-member/handler.mjs`, `supabase/functions/manage-staff/handler.mjs`

**Interfaces:**
- `createAccountOperations({ createClient, env })` returns async `createMember(request)`, `manageMember(request)`, and `manageStaff(request)` operations.
- Operations receive an HTTP request-like object and return `{ status, body }`; no operation trusts caller-supplied role, actor ID, or privileged key.
- `authorizeAdmin(request, dependencies, allowedRoles)` verifies the bearer token and authoritative active `user_profiles` row before returning a server-side admin client.

- [ ] **Step 1: Write failing account-operation tests**

Cover auth rejection before privileged calls; allowed cashier/super-admin member creation; member-only status updates; super-admin-only staff create/invite/update/deactivate; invalid input and duplicate email; Auth/profile rollback; staff email rollback; and protection of the last active Super Admin through `save_staff_account`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/api/account-operations.test.js`
Expected: FAIL because the Vercel API service modules do not exist.

- [ ] **Step 3: Implement the operations by porting existing behavior**

Move the request validation and Auth/database orchestration from the existing Edge handlers into API-owned modules. Preserve exact role gates, field allowlists, error status semantics, rollback logic, and server-side `save_staff_account` RPC usage. Keep CORS out of the same-origin API design.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/api/account-operations.test.js`
Expected: PASS for authorization, validation, success, and rollback cases.

- [ ] **Step 5: Commit**

```bash
git add api/_shared/authz.js api/_shared/account-operations.js tests/api/account-operations.test.js
git commit -m "feat: add privileged account operations for Vercel API"
```

### Task 3: Add Vercel API Routes and HTTP Adaptation

**Files:**
- Create: `api/_shared/http.js`
- Create: `api/create-member.js`
- Create: `api/manage-member.js`
- Create: `api/manage-staff.js`
- Test: `tests/api/routes.test.js`

**Interfaces:**
- Each API file exports a Vercel Node handler `(req, res)`.
- Routes call the account operations from Task 2 using environment variables from Task 1.
- `handleApiRequest(req, res, operation)` reads Vercel's parsed JSON body (or raw JSON stream), calls the operation, and writes its `{ status, body }` as JSON.

- [ ] **Step 1: Write failing route tests**

Use Node request/response stubs to verify the three paths dispatch to the correct operation, POST succeeds, unsupported methods return 405, malformed JSON returns 400, and API errors retain their status/message.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/api/routes.test.js`
Expected: FAIL because Vercel routes and HTTP adapter do not exist.

- [ ] **Step 3: Implement route adapters and route entry points**

Create the Node-compatible Vercel handlers. Normalize method, headers, URL, and request body without adding permissive CORS. Construct Supabase clients only on the server and fail explicitly when required environment variables are missing.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/api/routes.test.js`
Expected: PASS with correct status codes, JSON bodies, and route dispatch.

- [ ] **Step 5: Commit**

```bash
git add api/create-member.js api/manage-member.js api/manage-staff.js api/_shared/http.js tests/api/routes.test.js
git commit -m "feat: expose account operations through Vercel API routes"
```

### Task 4: Route Browser Account Calls Through Same-Origin API

**Files:**
- Modify: `assets/js/data-access.js`
- Modify: `tests/supabase/admin-flow.test.js`
- Test: `tests/api/browser-client.test.js`

**Interfaces:**
- `createCashierMember(input)` POSTs allowlisted profile fields to `/api/create-member`.
- `setMemberStatus(input)` POSTs member ID and status to `/api/manage-member`.
- `saveStaffAccount(input)` POSTs its existing action payload to `/api/manage-staff`.
- A shared browser API helper obtains the current Supabase access token, sends it as `Authorization: Bearer ...`, parses JSON responses, and returns the existing `{ data, error }` shape.

- [ ] **Step 1: Write failing browser data-access tests**

Assert same-origin route paths, bearer token forwarding, request body allowlists (never role/actor spoof fields), successful `{ data, error: null }` mapping, and surfaced non-2xx/error messages. Assert these methods do not call `client.functions.invoke`.

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test tests/api/browser-client.test.js tests/supabase/admin-flow.test.js`
Expected: FAIL because account methods currently use Supabase Edge Function invocation.

- [ ] **Step 3: Implement same-origin API invocation**

Replace only the account-operation Edge invocations with the shared `/api` helper. Keep ordinary CRUD, `create_service_transaction`, attendance, checkout, and review RPC behavior unchanged.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test tests/api/browser-client.test.js tests/supabase/admin-flow.test.js`
Expected: PASS; no `client.functions.invoke` call is made for account flows.

- [ ] **Step 5: Commit**

```bash
git add assets/js/data-access.js tests/api/browser-client.test.js tests/supabase/admin-flow.test.js
git commit -m "refactor: route account workflows through Vercel API"
```

### Task 5: Remove Edge-Function Runtime and Update Deployment Documentation

**Files:**
- Delete: `supabase/functions/`
- Delete: `supabase/.env.example`
- Modify: `README.md`
- Modify: `instruction.md`
- Modify: `orchestrator.md`
- Modify: Supabase API tests under `tests/supabase/`
- Create: `vercel.json` only if required by the existing root static-file layout

**Interfaces:**
- Local development uses `npx vercel dev`; production API routes are `/api/*`.
- Supabase migrations and SQL RPCs remain in `supabase/migrations/`.
- Remote Supabase functions are not deleted automatically; removal is a separate user action after Vercel deployment verification.

- [ ] **Step 1: Write failing no-Edge-runtime regression tests**

Add tests asserting the browser data layer has no Edge Function invocation, setup docs have no Edge deployment instructions, and account routes exist. Preserve existing database schema/RPC coverage in `tests/supabase/`; replace tests that specifically require Deno entrypoints/config with API route coverage from Tasks 2–4.

- [ ] **Step 2: Run the regression tests to verify they fail**

Run: `node --test tests/api/no-edge-dependency.test.js`
Expected: FAIL while Edge transport or deployment instructions remain.

- [ ] **Step 3: Remove local Edge Function implementation and update docs**

Delete the local Edge Function code only after Tasks 2–4 tests pass. Update setup instructions for Vercel local development, local `.env.local`, Vercel Environment Variables, migrations, public browser key, secret rotation, and post-deploy optional retirement of old remote functions. Keep the setup precise about role-aware RLS instead of promising unrestricted access.

- [ ] **Step 4: Run focused and full test suites**

Run: `node --test tests/api/*.test.js tests/supabase/*.test.js && npm test && git diff --check`
Expected: all tests pass, static checks find no Edge transport/deployment dependency, database/RPC coverage remains, and diff check is clean.

- [ ] **Step 5: Commit**

```bash
git add README.md instruction.md orchestrator.md supabase tests
git add -u
git commit -m "docs: migrate local setup from Edge Functions to Vercel API"
```

## Deployment Verification (User Environment)

- [ ] Add `SUPABASE_URL`, current `SUPABASE_PUBLISHABLE_KEY`, and rotated `SUPABASE_SECRET_KEY` in Vercel project Environment Variables; set local equivalents in ignored `.env.local`.
- [ ] Run `npx vercel dev` and verify member creation, member status, and staff account workflows locally with existing test accounts.
- [ ] Deploy to Vercel and verify API routes and frontend workflows against the configured Supabase project.
- [ ] Only after successful Vercel verification, retire old Supabase Edge Functions from the Supabase dashboard/CLI if desired.
