# 3DGYM QR Prefix Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Use `3DGYM:<category>:<id>` for all current QR records while continuing to scan existing `MAXGYM` QR codes.

**Architecture:** Centralize the QR brand prefix in the admin QR payload generation and decoding paths. Add a forward SQL migration to update persisted `qr_codes.payload` values from `MAXGYM:` to `3DGYM:` without changing QR IDs, categories, or linked records.

**Tech Stack:** Vanilla JavaScript, Node.js built-in test runner, Supabase PostgreSQL migrations.

**Spec:** `docs/superpowers/specs/2026-12-10-3dgym-qr-prefix-design.md`

## Global Constraints

- Keep the payload shape `<BRAND>:<category>:<record ID>` and preserve category names and IDs.
- Do not change attendance business rules, QR identity relationships, or QR rendering.
- Do not delete/recreate QR records or make old printed QR codes stop working.

## Review Focus

- Legacy and current payloads have identical category/ID interpretation: test both `MAXGYM:member:<id>` and `3DGYM:member:<id>` scan paths.
- Unrelated brands must not become valid: assert decoder rejects `OTHER:member:<id>`.
- Prefix-only database migration must leave category, linked identity, record ID, and other payload text unchanged: add schema assertions.
- Malformed payloads must remain rejected: retain/add checks for missing category or ID and extra segments.
- All QR categories must use the current prefix: assert generated member, employee, and staff payloads use `3DGYM`.

---

### Task 1: Update QR generation and legacy-compatible scanning

**Files:**
- Modify: `assets/js/admin.js`
- Test: `tests/admin.test.js`

**Interfaces:**
- QR creation paths include `createEmployeeQrPayload(employee)`, `ensureQrRecord(category, source, session)`, and `makeQrRecord(category, source)`.
- `decodeAttendancePayload(payload)` continues returning `{ category, recordId }` for valid supported payloads and `null` for invalid payloads.

- [x] **Step 1: Write failing tests**

Add assertions that all three generated QR categories use `3DGYM`, both `MAXGYM` and `3DGYM` decode to the same category and ID, and unrelated or malformed payloads remain rejected.

- [x] **Step 2: Run focused tests and verify failure**

Run: `node --test tests/admin.test.js`

Expected: FAIL because QR generation and decoding still use only `MAXGYM`.

- [x] **Step 3: Implement prefix generation and dual-prefix parsing**

Change all payload creation paths to use `3DGYM`; allow `decodeAttendancePayload()` to accept exactly `3DGYM` or legacy `MAXGYM`, preserving all existing category and payload-shape validation.

- [x] **Step 4: Run focused tests**

Run: `node --test tests/admin.test.js`

Expected: PASS for QR payload generation and scanning compatibility.

### Task 2: Migrate persisted QR payloads

**Files:**
- Create: `supabase/migrations/20261210006000_3dgym_qr_prefix.sql`
- Test: `tests/supabase/schema.test.js`

**Interfaces:**
- Consumes: `qr_codes.payload` values with the legacy `MAXGYM:` prefix.
- Produces: the same records with only the initial brand prefix replaced by `3DGYM:`.

- [x] **Step 1: Write a failing migration test**

Assert the migration changes `MAXGYM:member:<id>` to `3DGYM:member:<id>`, preserves nonlegacy rows unchanged, and preserves each row's ID, category, and member/employee/staff relation. Run the migration twice to prove idempotency.

- [x] **Step 2: Run the focused schema test and verify failure**

Run: `node --test tests/supabase/schema.test.js`

Expected: FAIL because the forward migration does not exist.

- [x] **Step 3: Add the forward data migration**

Update only rows whose `payload` starts with `MAXGYM:`; replace the leading prefix with `3DGYM:` and leave all other fields untouched.

- [x] **Step 4: Run schema and full test suites**

Run: `node --test tests/supabase/schema.test.js`

Expected: PASS, including idempotency and record-preservation assertions.

Run: `node --test`

Expected: all tests pass.

- [x] **Step 5: Check patch formatting**

Run: `git diff --check`

Expected: no whitespace errors.
