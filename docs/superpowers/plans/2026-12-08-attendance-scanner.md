# Automatic Attendance Scanner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the admin scanner automatically record the correct check-in/check-out action from live attendance state while preserving the sidebar and existing palette.

**Architecture:** Use a server-side toggle RPC to read and write a scan atomically using Asia/Jakarta business dates. Keep the existing QR formats and camera/image/USB paths, but disarm the camera after one successful result to prevent repeated callbacks from toggling twice.

**Tech Stack:** PostgreSQL migrations, browser JavaScript, HTML/CSS, html5-qrcode, Node.js built-in test runner, PGlite.

**Spec:** `docs/superpowers/specs/2026-12-08-admin-scanner-services-members-design.md`

**Prerequisite:** `docs/superpowers/plans/2026-12-08-member-import-qr.md` (member IDs resolve through the unified registry).

## Global Constraints

- A new scan with no current-day row records check-in; an open row records check-out; a completed row is a no-op.
- The authoritative day boundary is Asia/Jakarta.
- Preserve `MAXGYM:<category>:<recordId>` QR payloads and default member attendance type `gym`.
- Camera callbacks process one successful scan per camera start; a restart is explicit.
- Scanner errors remain visible; no invalid identity is recorded.
- Keep the dashboard sidebar and current color palette.

## Review Focus

- Repeated html5-qrcode callbacks for one QR do not immediately check the person back out; test multiple callbacks from one start.
- Two scanners acting concurrently cannot create duplicate or contradictory attendance; test concurrent RPC calls.
- A completed record remains complete on rescan; test no-op result.
- A non-login imported member is recognized through the registry but an inactive/nonexistent record is rejected; test both RPC cases.
- A USB scanner payload ending in Enter is submitted once; test suffix and cleared/refocused input.

---

### Task 1: Add the Atomic Attendance Scan RPC

**Files:**
- Create: `supabase/migrations/20261208001000_atomic_attendance_scan.sql`
- Modify: `tests/supabase/rpcs.test.js`
- Modify: `tests/supabase/schema.test.js`

**Interfaces:**
- Produces `public.scan_attendance(p_category text, p_record_id uuid, p_attendance_type text DEFAULT 'gym') RETURNS jsonb`.
- Returns the selected `action`, record ID, status, attendance date, check-in/check-out times, and timestamp.

- [ ] **Step 1: Add failing RPC tests for check-in, checkout, completion, and access**

Cover employee, member registry, and guard identities; assert no row → check-in, open row → check-out, and complete row → no mutation. Assert unauthorized actors and inactive/missing identities fail.

- [ ] **Step 2: Run focused SQL tests and verify they fail**

Run: `node --test tests/supabase/rpcs.test.js tests/supabase/schema.test.js`
Expected: FAIL because the atomic scan RPC does not exist.

- [ ] **Step 3: Implement the forward-only atomic scan RPC**

Use the Jakarta business date and a per-identity lock in the transaction. Preserve current status transitions and return an explicit no-op for a completed attendance.

- [ ] **Step 4: Run focused SQL tests and verify they pass**

Run: `node --test tests/supabase/rpcs.test.js tests/supabase/schema.test.js`
Expected: PASS, including concurrent and repeated scan cases.

### Task 2: Connect Scanner Actions to the RPC

**Files:**
- Modify: `assets/js/data-access.js`
- Modify: `tests/supabase/data-access.test.js`
- Modify: `assets/js/admin.js`
- Modify: `tests/admin.test.js`

**Interfaces:**
- `MaxGymData.scanAttendance({ category, recordId, attendanceType = 'gym' })` calls `scan_attendance`; actor identity is never accepted from the browser.
- Scanner result handling separates payload/identity validation from asynchronous attendance recording and notice rendering.

- [ ] **Step 1: Add failing data-access and scanner action tests**

Assert exact RPC argument mapping and test each server outcome plus explicit errors; assert camera callback repetition cannot submit twice while a scan is in flight.

- [ ] **Step 2: Run focused tests and verify they fail**

Run: `node --test tests/supabase/data-access.test.js tests/admin.test.js`
Expected: FAIL because the client method and automatic UI behavior do not exist.

- [ ] **Step 3: Implement RPC wiring and one-result camera disarming**

Trigger one RPC per accepted scan. Stop/disarm the active camera after a successful identity result, refresh admin data from the system, and allow another scan only after explicit restart or a separate USB submit.

- [ ] **Step 4: Run focused tests and verify they pass**

Run: `node --test tests/supabase/data-access.test.js tests/admin.test.js`
Expected: PASS, including invalid QR and completed-record no-op cases.

### Task 3: Redesign Scanner Layout and Handheld Input

**Files:**
- Modify: `assets/js/admin.js`
- Modify: `assets/css/admin.css`
- Modify: `tests/admin.test.js`
- Verify: `admin/dashboard.html`

- [x] **Step 1: Add failing layout and HID-scanner tests**

Assert the scanner keeps its admin module shell, camera/upload/USB controls and feedback, includes a recent real attendance list, and submits a keyboard-emulated payload once when Enter is received.

- [x] **Step 2: Implement the responsive three-zone scanner markup**

Keep the palette and sidebar. Make the camera/identity area dominant, keep guidance/recent activity and scan controls available, and stack the regions at mobile widths.

- [x] **Step 3: Implement HID input focus and rescan guidance**

Explain the Enter suffix, focus the scanner input when appropriate, clear/refocus it after a result, and show camera start/stop and error states accessibly.

- [ ] **Step 4: Run scanner tests and verify desktop/mobile in a browser**

Run: `node --test tests/admin.test.js`
Expected: PASS; visually verify webcam, HID/manual input, upload, recent activity, and sidebar at desktop and phone widths.

- [ ] **Step 5: Commit the scanner RPC and UI changes**
