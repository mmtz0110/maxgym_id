# 3DGYM Receipts and Reports Implementation Plan

> Superseded by [`2026-12-07-3dgym-member-purchases.md`](./2026-12-07-3dgym-member-purchases.md) after the approved scope expanded to member product ordering, private payment proofs, responsive digital receipts, and in-page report previews. Do not execute this plan.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace visible MAXGYM branding with 3DGYM, provide consistent 58 mm receipts for successful transactions, and complete daily financial and monthly payroll reporting.

**Architecture:** Keep the existing browser-loaded `assets/js/app.js`, `assets/js/admin.js`, and Supabase data-access paths. Put a shared receipt-markup builder in the app API so member history and staff printing use identical content; extend the existing admin report builder for daily finance and monthly payroll exports.

**Tech Stack:** Static HTML, CSS, browser JavaScript, Supabase JS, Node.js built-in test runner.

**Spec:** `docs/superpowers/specs/2026-12-07-3dgym-receipts-reports-design.md`

## Global Constraints

- Replace visible brand copy, page titles, and receipt defaults with 3DGYM without changing internal identifiers or existing QR payloads.
- Use one receipt layout sized for a 58 mm thermal printer for membership, personal trainer, and product sales.
- Pending and rejected transactions do not receive receipts.
- Member history displays receipt details only; printing remains a staff action.
- Daily finance reports include completed service transactions, completed product sales, dated expense records, and payroll marked paid on its `paid_at` date.
- The monthly payroll report includes all salary records for the selected month, their paid/unpaid status, base amount, bonus, and total.
- Do not change database schema, QR payload format, transaction approval, payment, stock, or payroll entry workflows.
- Preserve pre-existing worktree changes; do not stage or commit files because the worktree is already dirty.

## Review Focus

- A 58 mm roll must not render a wider receipt or clip the item, total, or payment fields. Test the print rule and receipt output in `tests/admin.test.js`.
- A pending or rejected service transaction must never be treated as a paid receipt. Test staff receipt actions in `tests/admin.test.js` and the member-history status behavior in `tests/app.test.js`.
- A member must see only their own product sales and sale items, and query failures must remain visible. Test user scoping and error propagation in `tests/supabase/member-flow.test.js`.
- Product sales must remain included in the transaction report and daily income only once, while pending services stay out of income. Test report rows and totals in `tests/admin.test.js`.
- A monthly payroll report must filter by month, while daily payroll expense rows use the actual `paid_at` date and exclude unpaid payroll. Test both boundaries in `tests/admin.test.js`.

---

### Task 1: Replacing Visible MAXGYM Branding

**Files:**
- Modify: `index.html`, `dashboard.html`, `layanan.html`, `profil.html`, `riwayat.html`, `admin.html`, `admin/index.html`, `admin/dashboard.html`
- Modify: `assets/js/app.js`, `assets/js/admin.js`
- Test: `tests/app.test.js`, `tests/admin.test.js`

**Interfaces:**
- Consumes: Existing page markup, `renderGymFooters()`, admin settings, and receipt defaults.
- Produces: Customer-facing and admin-facing branding that displays `3DGYM`; internal API names, QR formats, and contact email values remain unchanged.

- [ ] **Step 1: Add a regression test for visible branding**

Add a test that checks all eight browser pages and dynamic member/admin brand copy for `3DGYM`, and verifies an old configured gym name is presented with `3DGYM` while the configured email is unchanged.

- [ ] **Step 2: Run the focused branding test and confirm it fails**

Run: `node --test tests/app.test.js tests/admin.test.js`
Expected: The new branding assertions fail on existing MAXGYM visible copy.

- [ ] **Step 3: Replace visible legacy brand copy**

Update the listed HTML pages and dynamic strings/defaults in `assets/js/app.js` and `assets/js/admin.js`. Convert legacy `MaxGym` text only in displayed brand-name values; preserve QR prefixes, JS API names, filenames used internally, and contact details.

- [ ] **Step 4: Run focused branding tests**

Run: `node --test tests/app.test.js tests/admin.test.js`
Expected: PASS with no visible legacy brand copy in the covered pages or dynamic branding.

### Task 2: Sharing 58 mm Receipts Across Member and Staff Views

**Files:**
- Modify: `assets/js/app.js`, `assets/js/admin.js`, `assets/js/data-access.js`
- Modify: `assets/css/style.css`, `assets/css/admin.css`
- Test: `tests/app.test.js`, `tests/admin.test.js`, `tests/supabase/member-flow.test.js`

**Interfaces:**
- Consumes: Existing `service_transactions`, member-scoped `sales`/`sale_items` access policies, `printReceipt()`, and transaction history modal.
- Produces: `MaxGymApp.buildReceiptMarkup(transaction, details = {})`, returning safe receipt HTML or `null`; member dashboard transactions include normalized product sales with `items`; staff receipt printing accepts approved services and completed sales only.

- [ ] **Step 1: Add failing receipt and member-sales tests**

Test receipt output for membership, PT, and product line items; verify print CSS specifies 58 mm; verify pending/rejected service transactions are not printable; and assert member history includes completed product sales as receipt details with no print control.

- [ ] **Step 2: Run the focused tests and confirm they fail**

Run: `node --test tests/app.test.js tests/admin.test.js tests/supabase/member-flow.test.js`
Expected: FAIL because receipt markup is not shared, service receipts/status gating and member sales history are missing, and print width is not 58 mm.

- [ ] **Step 3: Load and normalize member product sales**

In `assets/js/data-access.js`, have `getMemberDashboard()` fetch the signed-in member's `sales` and associated `sale_items`; map sales to the existing transaction-history shape with type `produk`, code, date, total, method, status, and item details. Include these queries in existing failure propagation.

- [ ] **Step 4: Add shared receipt markup and read-only member history**

Implement `MaxGymApp.buildReceiptMarkup(transaction, details = {})` in `assets/js/app.js`. Reuse it from `assets/js/admin.js` for staff printing and from the member history detail view. Add successful product/service receipt details to member history and keep print controls out of that view. Preserve existing Gym/PT filters for service rows.

- [ ] **Step 5: Gate staff printing and size the print layout**

Show staff receipt actions for completed product sales and approved service transactions only. Make `printReceipt()` reject other statuses. Style the shared receipt in `assets/css/style.css` and constrain the print page and receipt width to `58mm` in `assets/css/admin.css`.

- [ ] **Step 6: Run receipt and member-data tests**

Run: `node --test tests/app.test.js tests/admin.test.js tests/supabase/member-flow.test.js`
Expected: PASS; query failures remain errors, members see their own successful sales and service receipts, no member print action is present, and only successful staff receipts can print.

### Task 3: Completing Daily Finance and Monthly Payroll Reports

**Files:**
- Modify: `assets/js/admin.js`
- Test: `tests/admin.test.js`

**Interfaces:**
- Consumes: Existing `buildReport(type, filters, source)`, admin workspace mapping, expense entries, service transactions, product sales, and payroll rows.
- Produces: Daily `keuangan` rows including completed service/product income, dated expenses, and paid payroll by `paid_at`; a new `gaji` report filtered by `filters.month` (`YYYY-MM`) with all salary rows for that month.

- [ ] **Step 1: Add failing report coverage**

Add tests that assert `transaksi` includes both service and cashier sales; `keuangan` includes only completed service/product income, dated expenses, and payroll paid on the selected date; and `gaji` includes paid and unpaid salary records only for the selected month with employee, period, base, bonus, total, and status columns. The transaction report already maps cashier sales; preserve that behavior with an explicit regression assertion.

- [ ] **Step 2: Run the focused report tests and confirm they fail**

Run: `node --test tests/admin.test.js`
Expected: FAIL because payroll `paid_at` is not loaded, daily finance omits salary payments, and no monthly payroll report exists; the cashier-sales assertion may already pass.

- [ ] **Step 3: Load paid-at timestamps for finance reports**

Add `paid_at` to `adminWorkspaceColumns.payroll`; map it to `paidAt` in `mapAdminWorkspace()`. Include only `status === 'Dibayar'` payroll records as daily expenses, matched against the `paidAt` date.

- [ ] **Step 4: Add the monthly payroll report**

Add a `gaji` report definition with columns `Pegawai`, `Periode`, `Gaji Pokok`, `Bonus`, `Total`, and `Status`, filtered by `filters.month` (`YYYY-MM`). Render the current month in `<input type="month" data-report-month="gaji">`; update the export action handler to pass that value as `month` while preserving date inputs for daily reports. Use the existing PDF/print, DOC, and CSV export paths.

- [ ] **Step 5: Run report and regression tests**

Run: `node --test tests/admin.test.js`
Expected: PASS; transaction and financial reports include cashier product sales, daily finance includes paid payroll on its actual date, unpaid payroll is excluded from daily outflows, and monthly salary output includes all records for the selected month.

### Final Verification

- [ ] Run: `node --test tests/app.test.js tests/admin.test.js tests/supabase/member-flow.test.js tests/supabase/data-access.test.js`
- [ ] Inspect browser-loaded HTML and CSS for visible old branding, receipt width rules, and the member no-print constraint.
- [ ] Review the task's own edits against the approved spec and preserve all pre-existing worktree changes.
