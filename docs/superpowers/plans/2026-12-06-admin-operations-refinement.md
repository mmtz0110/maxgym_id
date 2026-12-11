# Admin Operations Refinement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Align the MaxGym admin dashboard with the supplied operational layouts, enforce Super Admin/Kasir permissions, and move new member registration to cashier-created accounts.

**Architecture:** Keep the existing single-page admin shell and localStorage model. Migrate demo roles idempotently, gate module navigation and actions by role, and implement workflows with Bootstrap modals and client-side camera/QR/report capabilities. Preserve the existing member login visual treatment while replacing public self-registration with the member price list.

**Tech Stack:** HTML5, CSS3, Vanilla JavaScript ES6+, Bootstrap 5 CDN, existing Node.js test runner, localStorage, browser camera/file APIs, HTML5 QR scanner, JSZip CDN, browser print/download.

**Spec:** `docs/superpowers/specs/2026-12-06-admin-operations-refinement-design.md`

## Global Constraints

- Continue HTML5, CSS3, Vanilla JavaScript, Bootstrap 5 CDN, and browser `localStorage`.
- Role values are `super_admin` and `kasir`; existing demo accounts migrate to those roles without resetting unrelated data.
- Super Admin can access all modules; Kasir cannot access Data Pegawai, Data Petugas, or Gaji Pegawai, including by direct module activation.
- New cashier-created members have an active account immediately but no invented Gym membership dates.
- Public self-registration is removed; member price information uses the existing tariff definitions without changing prices.
- Attendance timestamps are captured automatically and cannot be changed in add or edit forms.
- QR categories are Penjaga, Pegawai, and Member; QR values persist until an explicit edit or delete.
- The entire app remains full-width with no viewport-edge gaps on phone, tablet, and desktop.
- Preserve existing user changes; `instruction.md` and `layanan.html` currently contain uncommitted changes and must be inspected before editing.

## Review Focus

- **Existing localStorage from earlier demo versions:** migrations must be idempotent and preserve users/members/transactions; test repeated initialization and an existing edited profile.
- **Kasir direct-route/module access:** hidden menu items must also be rejected by handlers; test each forbidden module and mutating action.
- **Member creation vs membership:** immediate login must not fabricate a Gym membership; test role/status and unchanged `member_gym`.
- **Duplicate/misordered scans:** a second check-in or check-out without check-in must not create invalid attendance; test first scan, checkout, and duplicate cases.
- **Offline camera/QR/report CDN:** failures must be explicit, not success-shaped; test missing scanner/archive library and report/QR fallback messaging.

---

### Task 1: Migrate roles and enforce role-based admin access

**Files:**
- Modify: `assets/js/app.js`
- Modify: `assets/js/admin.js`
- Modify: `admin/dashboard.html`
- Modify: `tests/app.test.js`
- Modify: `tests/admin.test.js`

**Interfaces:**
- Consumes: `getSession(storage)`, `guardAdminRoute(session)`, existing demo identities `USR-004` and `USR-005`.
- Produces:
  - `normalizeAdminRole(role) -> "super_admin" | "kasir" | null`
  - `getAdminModules(role) -> string[]`
  - `canAccessAdminModule(role, moduleId) -> boolean`
  - `guardAdminRoute(session, allowedRoles = ["super_admin", "kasir"]) -> "index.html" | null`
  - `switchAdminModule(moduleId, { role, document, location }) -> boolean`
- Role map: `USR-004` / `admin@maxgym.id` => `super_admin`; `USR-005` / `kasir@maxgym.id` => `kasir`.
- Kasir module IDs: `dashboard`, `employee-attendance`, `member-attendance`, `scanner`, `members`, `products`, `cashier`, `transactions`, `qr`, `reports`, `expenses`, `settings`.
- `employees`, `payroll`, and `staff` are Super Admin-only.

- [ ] **Step 1: Add failing tests**

Add tests named `migrates demo roles idempotently`, `kasir cannot access restricted admin modules`, and `kasir cannot activate restricted modules by direct selection`. Assert the exact role strings and denial of `employees`, `payroll`, and `staff`.

- [ ] **Step 2: Run `node --test tests/app.test.js tests/admin.test.js` and confirm failures**

- [ ] **Step 3: Implement idempotent role migration in `initializeStore()` and role-aware admin authentication**

Do not overwrite existing non-demo user records. Map the two known demo accounts by stable ID/email only. Keep `overview` as a read-only alias for the old `#module=overview` fragment while rendering the module as `dashboard`.

- [ ] **Step 4: Add module/handler authorization to `assets/js/admin.js` and role-filter the sidebar in `admin/dashboard.html`**

Reject restricted module activation and restricted actions even if invoked without a visible menu control.

- [ ] **Step 5: Run `node --test tests/app.test.js tests/admin.test.js`**

Expected: all role/migration tests pass, existing member and admin flows remain green.

### Task 2: Replace public registration with cashier member creation and member price information

**Files:**
- Modify: `index.html`
- Modify: `assets/js/app.js`
- Modify: `assets/js/admin.js`
- Modify: `admin/dashboard.html`
- Modify: `layanan.html`
- Test: `tests/app.test.js`
- Test: `tests/admin.test.js`

**Interfaces:**
- Consumes: `MaxGymTarif.TARIF`, existing cashier member records, Task 1 role helpers.
- Produces: `createMemberByCashier(data, cashierSession, storage) -> member` where `member.role === "member"` and `member.status_akun === "aktif"`.
- A new account receives no `member_gym` record unless a separate existing cashier purchase flow creates one.

- [ ] **Step 1: Add failing tests**

Add `cashier-created member can login without a fabricated gym membership`, `public registration is not rendered`, and `member login initializes without a registration form`. Assert active member role, successful member login, and unchanged `member_gym`.

- [ ] **Step 2: Run focused app/admin tests and confirm failure**

- [ ] **Step 3: Implement cashier-only member creation**

Validate required identity fields and unique email. Enforce `canAccessAdminModule(role, "members")` in the creation handler.

- [ ] **Step 4: Remove the public Daftar tab/form and expose member-facing Gym/PT price information**

Read prices from `MaxGymTarif.TARIF` or its existing calculation functions; do not copy tariff numbers into a second source of truth. Keep the public login visual styling.

- [ ] **Step 5: Add the cashier “Daftarkan Member” action and account-creation form**

The action opens a modal, saves an immediately login-enabled account, and provides a visible success/error state. Existing pending approval records remain in their approval queue.

- [ ] **Step 6: Run `node --test tests/app.test.js tests/admin.test.js tests/tarif.test.js`**

### Task 3: Add dashboard KPIs and timestamp-locked attendance modals

**Files:**
- Modify: `assets/js/admin.js`
- Modify: `admin/dashboard.html`
- Modify: `assets/css/admin.css`
- Test: `tests/admin.test.js`

**Interfaces:**
- Consumes: Task 1 role data and Task 2 member records.
- Produces: `getDashboardCounts(storage) -> { petugas, pegawai, petugasAbsensi, member }`, `saveEmployeeAttendance(data, storage, now: Date)`, and `saveMemberAttendance(data, storage, now: Date)`.
- `petugas` counts `super_admin` + `kasir`; `petugasAbsensi` counts Kasir users; `pegawai` counts employee records; `member` counts member-role users.
- Attendance rows use `{ id, employeeId|memberId, date: "YYYY-MM-DD", time: "HH:mm", checkOutTime: "HH:mm" | null, status }`. Existing rows preserve their current date/status and retain `time` as check-in time.

- [ ] **Step 1: Add failing tests**

Add `dashboard keeps existing summary and adds the four operational counts`, `employee attendance captures immutable timestamp and job title`, and `manual member attendance captures immutable timestamp`.

- [ ] **Step 2: Run focused admin tests and confirm failure**

- [ ] **Step 3: Rename Overview to Dashboard and add the four KPI cards below Ringkasan Operasional**

Retain Total Member, Transaksi Hari Ini, Pendapatan Tercatat, and Ringkasan Operasional.

- [ ] **Step 4: Replace inline employee attendance form with “Tambah Absen” modal**

Keep the current employee/status fields. Status values are Hadir, Sakit, Izin, Alfa. Show Jabatan in the table from the employee record. For new records set local date/time on save; edits preserve original timestamp.

- [ ] **Step 5: Add manual member attendance modal and table actions**

Allow member lookup by name, ID, or phone. New records use status Hadir and capture local date/time; edits cannot modify timestamp.

- [ ] **Step 6: Run `node --test tests/admin.test.js`**

### Task 4: Add Scanner Absensi module with explicit check-in/check-out

**Files:**
- Modify: `admin/dashboard.html`
- Modify: `assets/js/admin.js`
- Modify: `assets/css/admin.css`
- Test: `tests/admin.test.js`

**Interfaces:**
- Consumes: Task 1 `canAccessAdminModule`, Task 3 attendance save/read helpers, and stable payload format `MAXGYM:<CATEGORY>:<RECORD_ID>`.
- Produces: `decodeAttendancePayload(payload) -> { category, recordId } | null`, `recordScanAction(decoded, action, storage, now) -> { ok, message }`.
- Valid actions: `check_in` and `check_out`; employee/member status rows remain linked to the existing attendance modules.
- Payload categories are lowercase `penjaga`, `pegawai`, and `member`; matching and stored attendance data use the decoded category and record ID.

- [ ] **Step 1: Add failing tests**

Add `scanner rejects unknown QR payloads`, `scan records only after explicit action`, and `duplicate or out-of-order scans show an error without adding a row`.

- [ ] **Step 2: Run focused tests and confirm failure**

- [ ] **Step 3: Add `scanner` to the module shell and render three columns**

Match the reference: scan tips, detected person/status panel, camera/scanner controls, and usage instructions.

- [ ] **Step 4: Implement USB QR input, camera enumeration/live scanning, and image upload decoding**

Use `html5-qrcode` from CDN for camera and image decoding. Show an explicit error if unavailable or camera permission is denied. A successful decode only displays identity; do not write attendance until Absen Masuk or Absen Pulang is explicitly pressed.

- [ ] **Step 5: Implement duplicate/order checks and connect writes to attendance data**

One check-in and one check-out per person per local day. A check-out without check-in and repeated actions return visible errors and do not mutate storage.

- [ ] **Step 6: Run `node --test tests/admin.test.js` and verify the script has no syntax error**

### Task 5: Convert admin create/edit forms to modals

**Files:**
- Modify: `assets/js/admin.js`
- Modify: `admin/dashboard.html`
- Modify: `assets/css/admin.css`
- Test: `tests/admin.test.js`

**Interfaces:**
- Consumes: Task 2 member-registration modal and Task 3 attendance modal patterns.
- Produces: shared `openAdminModal(moduleId, recordId?)` / `closeAdminModal()` behavior for create/edit forms.
- Cashier POS remains unchanged; settings remain a direct configuration surface rather than an “add record” form.

- [ ] **Step 1: Add failing tests**

Add `record module forms are hidden until add action`, `edit action opens modal with selected record`, and `product CRUD modal does not mutate membership tariffs`.

- [ ] **Step 2: Run focused admin tests and confirm expected failures**

- [ ] **Step 3: Convert employee, member, product, expense, payroll, staff, and manual attendance add/edit forms into Bootstrap modals**

Show one “Tambah [keperluan]” action in each relevant module. Preserve each module’s existing CRUD semantics and role guards.

- [ ] **Step 4: Keep Data Produk inventory separate from membership pricing**

Keep product add/edit in a modal. Do not copy or mutate Gym/PT tariff data from this module.

- [ ] **Step 5: Verify modal keyboard focus, escape/close behavior, validation, and responsive overflow**

- [ ] **Step 6: Run `node --test tests/admin.test.js tests/app.test.js tests/tarif.test.js`**

### Task 6: Persist QR records, add categorized reports, and make Gym settings drive footers

**Files:**
- Modify: `assets/js/admin.js`
- Modify: `assets/js/app.js`
- Modify: `admin/dashboard.html`
- Modify: `assets/css/admin.css`
- Modify: `dashboard.html`
- Modify: `layanan.html`
- Modify: `riwayat.html`
- Modify: `profil.html`
- Modify: `index.html`
- Modify: `admin/index.html`
- Test: `tests/admin.test.js`

**Interfaces:**
- Consumes: Task 1 role guards and Task 4 QR payload decoder.
- Produces:
  - `getQrRecords(category, storage) -> Array<{ id, category, recordId, name, payload, createdAt, updatedAt }>`
  - `generateQrForRecord(category, recordId, storage) -> qrRecord`
  - `downloadQrArchive(category, storage) -> Promise<void>`; throws/display an explicit error if JSZip is unavailable.
  - `buildReport(type, filters, storage) -> { title, period, columns, rows }`
  - `getGymSettings(storage) -> { gymName, address, phone, email, openingHours }`
- QR categories: `Penjaga`, `Pegawai`, `Member`.
- QR payload format: `MAXGYM:<CATEGORY>:<RECORD_ID>` with lowercase `penjaga`, `pegawai`, or `member`; unchanged records retain their payload across initialization and “Generate All.”
- Report types and labels: `absen-pegawai` / “Laporan Absen Pegawai”; `absen-member` / “Laporan Absen Member”; `absen-member-pt` / “Laporan Absen Member PT”; `data-pegawai` / “Laporan Data Pegawai”; `data-member` / “Laporan Data Member”; `transaksi` / “Laporan Transaksi”; `keuangan` / “Laporan Keuangan”; `keseluruhan` / “Laporan Keseluruhan”; `pencairan-akhir` / “Laporan Pencairan - Laporan Akhir”.

- [ ] **Step 1: Add failing tests**

Add `QR identity persists across initialization until explicitly deleted`, `QR download archive includes selected category`, `report cards expose all nine report types`, and `gym settings appear in public and admin footers`.

- [ ] **Step 2: Run focused admin tests and confirm failures**

- [ ] **Step 3: Implement stable QR records and category cards**

Support per-record generate/edit/delete; “Generate All” must not rotate unchanged codes. “Download All (.ZIP)” uses JSZip and shows explicit CDN-unavailable errors.

- [ ] **Step 4: Implement nine separate report cards**

Each card has its own date input and PDF/DOC actions. PDF opens browser print output; DOC downloads a Word-compatible document. Pencairan-Akhir allows manual name/amount rows and is included in both outputs.

- [ ] **Step 5: Implement Gym name/address/phone/email/opening-hours settings and shared footer rendering**

Use a safe default when settings are absent. Do not expose staff-account or payroll configuration to Kasir.

- [ ] **Step 6: Run `node --test tests/admin.test.js`**

### Task 7: Update workflow documentation and verify end-to-end behavior

**Files:**
- Modify: `README.md`
- Modify: `orchestrator.md`
- Modify: `instruction.md` (integrate current uncommitted content; do not replace it wholesale)
- Modify: `DESIGN.md` only if it exists and is tracked
- Test: `tests/*.test.js`

- [ ] **Step 1: Update documentation for role accounts, cashier-only member creation, public price list, modal forms, scanner, QR/report outputs, and localStorage limitations**

- [ ] **Step 2: Run `node --test tests/*.test.js`**

Expected: all tests pass, including the original tariff and member approval suites.

- [ ] **Step 3: Run `git diff --check` and inspect `git status --short`**

Confirm no unrelated edits were overwritten; specifically preserve the user’s existing `instruction.md` and `layanan.html` modifications.

- [ ] **Step 4: Run browser smoke at phone, tablet, and desktop widths**

Verify Super Admin and Kasir module visibility, cashier member creation/login, attendance modal timestamps, camera/USB/upload scan flow, QR persistence/download, report outputs, gym footer content, and no horizontal overflow or console errors.

- [ ] **Step 5: Do not commit or merge until the user chooses the requested integration path**
