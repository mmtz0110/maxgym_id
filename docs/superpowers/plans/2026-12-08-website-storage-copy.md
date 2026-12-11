# Website Storage Copy Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Remove database-provider names from user-visible website text and use consistent, truthful system-storage messages.

**Architecture:** Update only rendered copy and user-facing error formatting; keep internal SDK identifiers, filenames, URLs, and technical configuration unchanged. Success messages say “sudah tersimpan di sistem”; failures remain explicit and never reuse success copy.

**Tech Stack:** Browser JavaScript, HTML, Node.js built-in test runner.

**Spec:** `docs/superpowers/specs/2026-12-08-admin-scanner-services-members-design.md`

**Prerequisite:** Run after the member-import, scanner, and service-catalog plans so the final copy sweep includes all new screens.

## Global Constraints

- No user-visible website text contains the database-provider name.
- Successful persistence messages use “sudah tersimpan di sistem”.
- Failed operations never show a success-shaped message.
- Internal code, configuration, migration, and documentation identifiers are not renamed.

## Review Focus

- Initial load/configuration errors do not expose provider names; test admin and member entry screens.
- Backend errors containing provider names are sanitized without hiding the failure; test representative error messages.
- Save, import, attendance, QR, checkout, and report success strings use truthful system wording; test rendered notices.
- Failure strings never contain “sudah tersimpan”; assert on error branches.
- Existing internal SDK/config names still work; run browser-client and API config tests.

---

### Task 1: Normalize User-Visible Storage Messages

**Files:**
- Modify: `assets/js/admin.js`
- Modify: `assets/js/app.js`
- Modify: `assets/js/supabase-client.js`
- Modify: `tests/admin.test.js`
- Modify: `tests/app.test.js`
- Modify: `tests/api/browser-client.test.js`

- [ ] **Step 1: Add failing rendered-copy and error-sanitization tests**

Assert user-visible success copy uses “sudah tersimpan di sistem”, provider-named backend errors are replaced with a truthful generic system label, and failure messages do not imply success.

- [ ] **Step 2: Run focused tests and verify they fail**

Run: `node --test tests/admin.test.js tests/app.test.js tests/api/browser-client.test.js`
Expected: FAIL on current provider-named user messages.

- [ ] **Step 3: Update user-facing success and failure copy**

Use a shared/small helper where existing patterns allow. Do not blanket-convert failures to success or expose raw provider-specific initialization errors. Do not rename internal globals or script paths.

- [ ] **Step 4: Audit rendered website copy and run focused tests**

Run: `node --test tests/admin.test.js tests/app.test.js tests/api/browser-client.test.js`
Expected: PASS; no provider terminology appears in website-visible labels, notices, or errors.

- [ ] **Step 5: Commit the user-facing copy change**
