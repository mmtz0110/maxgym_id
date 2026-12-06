# Admin Separation and Full-Width Responsive Layout Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Separate member and admin entry points, add the PDF-based admin workspace, and remove viewport shell gaps across devices.

**Architecture:** Preserve the HTML/Bootstrap/Vanilla JavaScript architecture and `localStorage` demo data. Add dedicated `admin/` pages with independent routing, a sidebar-driven module shell, and small standalone admin scripts/styles. Keep existing member page behavior and the existing approval functions.

**Tech Stack:** HTML5, CSS3, Bootstrap 5 CDN, Bootstrap Icons, Vanilla JavaScript ES6+, `localStorage`, Node test runner, browser print dialog.

**Spec:** `docs/superpowers/specs/2026-12-06-admin-separation-design.md`

## Global Constraints

- Tech stack remains HTML5, CSS3, Vanilla JavaScript ES6+, and Bootstrap 5 CDN; no React, Vue, Tailwind, or server backend.
- Demo data remains in `localStorage`; no real credentials, database, or payment processing.
- The member login must not show an admin button or admin demo account.
- Admin routes must be `/admin/` and `/admin/dashboard.html`; members and guests cannot open the admin dashboard.
- All phone, tablet, and desktop pages must use `width: 100%`, with no gap between page chrome and viewport edges.
- Existing brand colors remain orange `#F97316` and navy `#111827`; the logo uses a white `MG` initial ring.
- Existing gym/PT tariff rules and member transaction approval behavior remain unchanged.
- Printer support uses the browser print dialog; no claim of direct device or silent printing.

## Review Focus

- Guest, member, and admin sessions must be tested at the route boundary; test `guardAdminRoute()`.
- Removing the admin demo account must not remove or break existing member demo accounts.
- Full-width CSS must cover `320px`, tablet, and desktop widths without horizontal overflow.
- Employee QR payload changes must remain scannable and invalid/empty values must be rejected.
- Receipt printing must open only for a valid transaction and include all key totals.

---

### Task 1: Add route/auth tests and seed two admin accounts

**Files:**
- Modify: `tests/app.test.js`
- Modify: `assets/js/app.js`
- Modify: `index.html`

**Interfaces:**
- Consumes: existing `initializeStore`, `login`, `guardRoute`, `logout`, and demo `users`.
- Produces: `guardAdminRoute(session, pageRole = "admin") -> "admin/index.html" | null`.
- The demo `users` array will contain five users: three existing members, plus `admin@maxgym.id` and `kasir@maxgym.id`.

- [ ] **Step 1: Add failing tests for private admin routing and two admin accounts**

```javascript
test("store seeds five accounts with two admin users", () => {
  initializeStore(storage);
  assert.equal(users.length, 5);
  assert.equal(adminUsers.length, 2);
});

test("admin route guard allows admins and rejects guests or members", () => {
  assert.equal(guardAdminRoute(null), "../index.html");
  assert.equal(guardAdminRoute({ role: "member" }), "../index.html");
  assert.equal(guardAdminRoute({ role: "admin" }), null);
});
```

- [ ] **Step 2: Run `node --test tests/app.test.js` and confirm it fails for missing two-admin/account guard behavior**

Run: `node --test tests/app.test.js`

- [ ] **Step 3: Add the second demo admin `kasir@maxgym.id` / `kasir123` and one private admin route guard**

- Add `USR-005` with role `admin`, active status, and name `Kasir MaxGym`.
- Export `guardAdminRoute(session)`.
- Keep the old `admin@maxgym.id` account as `Admin MaxGym`.

- [ ] **Step 4: Remove the admin demo-fill button from `index.html` and change the login intro to member-only copy**

- Remove every demo button whose email is `admin@maxgym.id`.
- Remove `Masuk sebagai member atau admin`; use `Masuk ke akun member MaxGym`.

- [ ] **Step 5: Run `node --test tests/app.test.js` and confirm all tests pass**

Run: `node --test tests/app.test.js`

### Task 2: Create dedicated admin login and compatibility redirect

**Files:**
- Create: `admin/index.html`
- Create: `assets/js/admin.js`
- Modify: `admin.html`

**Interfaces:**
- Consumes: existing `MaxGymApp.login`, `MaxGymApp.getSession`, `MaxGymApp.logout`.
- Produces: admin login submission to `dashboard.html` only for role `admin`.
- Admin login displays only MaxGym branding and the two admin demo-fill controls.

- [ ] **Step 1: Write failing DOM-independent tests for admin login role dispatch**

```javascript
test("admin login dispatch rejects member credentials", () => {
  assert.equal(resolveAdminDestination({ role: "member" }), null);
});

test("admin login dispatch sends admins to dashboard", () => {
  assert.equal(resolveAdminDestination({ role: "admin" }), "dashboard.html");
});
```

- [ ] **Step 2: Add tests and run `node --test tests/admin.test.js`; confirm they fail because the API is missing**

- [ ] **Step 3: Implement `resolveAdminDestination(session)`, `loginAdmin(email, password)`, and `initAdminLogin()` in `assets/js/admin.js`**

- On success only, redirect an admin session to `dashboard.html`.
- On member success or wrong credentials, show a local error and do not create or forward a member session.
- Seed demo fills for only `admin@maxgym.id` and `kasir@maxgym.id`.

- [ ] **Step 4: Create `admin/index.html` with private logo, full-viewport login, and no public member registration tab**

- Use the orange circular ring mark and white `MG` initials.
- Add one email field and one password field.

- [ ] **Step 5: Replace `admin.html` with a compatibility redirect to `/admin/`**

- Preserve the existing file so old bookmarks do not show a broken page.

- [ ] **Step 6: Run admin tests and existing app tests**

Run: `node --test tests/admin.test.js tests/app.test.js`

### Task 3: Build the full-width admin shell and PDF module navigation

**Files:**
- Create: `admin/dashboard.html`
- Create: `assets/css/admin.css`
- Modify: `assets/js/admin.js`
- Modify: `assets/css/style.css`

**Interfaces:**
- Consumes: `guardAdminRoute(getSession())`, admin module IDs.
- Produces: `initAdminShell()`, `switchAdminModule(moduleId)`, and a sidebar navigation DOM.
- Module IDs: `overview`, `employee-attendance`, `member-attendance`, `employees`, `members`, `products`, `cashier`, `transactions`, `expenses`, `payroll`, `qr`, `reports`, `staff`, `settings`.

- [ ] **Step 1: Add failing tests for module ID validation and route shell state**

```javascript
test("switchAdminModule rejects unknown modules", () => {
  assert.equal(isValidAdminModule("unknown"), false);
});

test("full-width admin layout CSS includes no shell max-width", () => {
  assert.match(css, /width:\s*100%/);
});
```

- [ ] **Step 2: Run tests and confirm expected failures**

Run: `node --test tests/admin.test.js`

- [ ] **Step 3: Create `admin/dashboard.html` with sidebar, topbar, main content, and module containers**

- Include Overview, Absensi Pegawai, Absensi Member, Data Pegawai, Data Member, Data Produk, Kasir, Data Transaksi, Pengeluaran, Gaji Pegawai, Generate QR, Generate Laporan, Data Petugas, and Pengaturan.
- Include a logout button.

- [ ] **Step 4: Implement `assets/css/admin.css` and `switchAdminModule()`**

- Full viewport width with sidebar fixed at desktop and no page/canvas gap.
- At tablet and mobile, provide an accessible collapsed menu or horizontal top navigation.
- Use white content surfaces over a light navy/gray canvas and orange active states.

- [ ] **Step 5: Remove old shell width constraints in `assets/css/style.css` for member pages**

- Set `.app-shell` and auth shell to `width: 100%`, `max-width: none`, and `min-height: 100vh`.
- Remove body padding and shell border radius/gaps across media queries.
- Keep form and content components responsive rather than restoring a 480px centered container.

- [ ] **Step 6: Run tests and a static server smoke check**

Run: `node --test tests/*.test.js && python3 -m http.server 8000`

Expected: `/admin/` opens private login and `/admin/dashboard.html` is protected.

### Task 4: Implement admin demo modules, QR, attendance, and existing approval

**Files:**
- Modify: `assets/js/admin.js`
- Modify: `admin/dashboard.html`
- Modify: `tests/admin.test.js`

**Interfaces:**
- Consumes: existing `users`, `member_gym`, `transaksi`, `promo`, and approval APIs.
- Produces: `buildDummyAdminData(storage)`, `renderAdminModule(moduleId)`, `createEmployeeQrPayload(employee)`, `printReceipt(transactionId)`.

- [ ] **Step 1: Add failing tests for dummy data, employee QR payload, static member attendance, and approved registration queue**

```javascript
test("buildDummyAdminData seeds employee and member attendance tables", () => {
  assert.equal(data.employees.length >= 4, true);
  assert.equal(data.memberAttendance.length >= 4, true);
});

test("employee QR payload refreshes while remaining parseable", () => {
  assert.match(createEmployeeQrPayload(employee), /^MAXGYM:EMP:/);
});
```

- [ ] **Step 2: Run tests and confirm failures**

Run: `node --test tests/admin.test.js`

- [ ] **Step 3: Seed admin-only dummy structures in `localStorage` keys `admin_employees`, `admin_member_attendance`, `admin_products`, `admin_expenses`, `admin_payroll`, `admin_transactions`, `admin_settings`**

- Add four dummy employees and static member-attendance rows.
- Keep the existing approval queue and transaction queue sourced from existing `users` and `transaksi`.

- [ ] **Step 4: Render tables/cards/forms for every module**

- Overview shows counts and shortcuts.
- Attendance employee supports date, add/edit/delete, and QR refresh.
- Attendance member is static with search and filter.
- Staff/member/product tables support add/edit/delete in demo state.
- Cashier combines catalog and receipt/cart state.
- Transactions/expenses/payroll/reports/staff/settings use dummy CRUD or read-only views where described by the PDF.

- [ ] **Step 5: Keep `approveRegistration`, `approveTransaction`, `rejectRegistration`, and `rejectTransaction` wired to the existing admin queue**

- Do not duplicate or replace those functions.

- [ ] **Step 6: Run app/admin tests**

Run: `node --test tests/*.test.js`

### Task 5: Implement dynamic employee QR and browser receipt printing

**Files:**
- Modify: `assets/js/admin.js`
- Modify: `admin/dashboard.html`
- Modify: `assets/css/admin.css`
- Add: `tests/admin.test.js`

**Interfaces:**
- Consumes: `createEmployeeQrPayload(employee)`, transaction records, print CSS.
- Produces: `refreshEmployeeQr(employeeId) -> payload`, `printReceipt(transactionId) -> void`.

- [ ] **Step 1: Add failing tests for valid QR refresh and receipt data**

```javascript
test("receipt builder rejects unknown transactions", () => {
  assert.equal(buildReceipt("missing"), null);
});

test("receipt builder includes total and payment method", () => {
  assert.match(receipt, /Rp200\.000/);
  assert.match(receipt, /Tunai|Transfer|Kartu/);
});
```

- [ ] **Step 2: Run tests and confirm failures**

Run: `node --test tests/admin.test.js`

- [ ] **Step 3: Implement employee QR refresh**

- Generate `MAXGYM:EMP:<id>:<timestamp>` payloads and render with a scannable QR library loaded by CDN.
- If the CDN QR library is unavailable, show an explicit fallback message rather than a fake barcode.
- Preserve employee identity and make old QR payload invalid after refresh.

- [ ] **Step 4: Implement `buildReceipt(transaction)` and `printReceipt(transactionId)`**

- Build a print-only DOM containing store name, transaction code, date, member, items/tariff summary, payment method, and total.
- Call `window.print()` only after the receipt DOM is mounted.
- Include `@media print` rules to hide app chrome and print only the receipt.

- [ ] **Step 5: Run complete tests and browser smoke checks**

Run: `node --test tests/*.test.js`

- Open `/admin/`, log in with both admin accounts, open all module entries, refresh a QR, and invoke print preview for an approved/dummy receipt.

### Task 6: Final responsive verification and documentation

**Files:**
- Modify: `README.md`
- Modify: `orchestrator.md`
- Modify: `instruction.md` only if conflicting shell routing rules are still active
- Modify: `DESIGN.md`

- [ ] **Step 1: Update README demo accounts and routes**

- Document public member login at `index.html` and private admin login at `/admin/`.
- Document the two demo admin accounts.
- State that receipt printing uses browser print dialog and requires printer/browser support.

- [ ] **Step 2: Run the complete test suite**

Run: `node --test tests/*.test.js`

- [ ] **Step 3: Run a browser smoke pass at mobile, tablet, and desktop widths**

- Verify no horizontal scroll and no top/bottom side gaps.
- Verify member login, member dashboard, admin login, and admin modules.
- Verify no console errors.

- [ ] **Step 4: Commit only after verification**

Use repository-standard git status/diff review and create a focused commit with the required co-author trailer.
