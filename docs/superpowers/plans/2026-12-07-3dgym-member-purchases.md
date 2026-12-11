# 3DGYM Member Purchases and Receipts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver 3DGYM branding, member product ordering with private payment proof and cashier approval, consistent digital/58 mm receipts, and on-page transaction, finance, and payroll reports.

**Architecture:** Keep the existing browser JavaScript and Supabase architecture. Extend `sales`/`sale_items` for pending member orders with server-side approval and stock deduction; use a private Supabase Storage bucket for non-cash proof; share receipt data while rendering separate responsive member and 58 mm staff layouts; extend existing report generation to preview rows in-page before export.

**Tech Stack:** Static HTML/CSS, browser JavaScript, Supabase JS v2, PostgreSQL migrations/RPCs, Supabase Storage, Node.js built-in test runner, PGlite integration tests.

**Spec:** `docs/superpowers/specs/2026-12-07-3dgym-receipts-reports-design.md`

**Baseline note:** Removed the obsolete `tests/supabase/functions.test.js`, which imported Supabase Edge Function code removed by the Vercel API migration. `tests/api/no-edge-dependency.test.js` already asserts that Edge Functions stay removed; the current full suite passes 164/164 tests.

## Global Constraints

- Replace visible MAXGYM/MaxGym brand text in public and admin pages, dynamic interface copy, and receipt defaults with `3DGYM`; keep internal API names, database identifiers, email addresses, and existing QR attendance payloads unchanged.
- Product orders are for pickup at the gym and require cashier approval; inventory is decremented only on approval.
- Member product payment methods are cash at the gym and bank transfer. Transfer displays the static QR asset and requires uploading payment proof.
- Non-cash membership/PT payments follow the same QR and private-proof upload flow as product orders.
- Product and sale data are protected by Supabase RLS. Members must never see another member's orders, proof files, or sale items.
- Proof storage is private. A member can upload only to their own path; staff with `kasir` or `super_admin` role can verify proofs. Rejected product-order proof is deleted, with a staff retry path if deletion fails.
- Digital receipts are responsive to member screen width and shown only for approved non-cash transactions. Staff can print any successful cash or non-cash service/product transaction on a 58 mm roll.
- Show generated reports in the website before offering PDF/print, DOC, or CSV exports.
- Transaction reports use one row per item, with item subtotal in `total`; include all statuses. Finance income includes completed transactions only.
- Finance reports use Jakarta-local daily dates; approved service/member orders are recognized on their review date, cashier sales on creation date, and paid payroll on `paid_at`. Monthly payroll filters by payroll period.
- Preserve pre-existing worktree changes. The user authorized implementation in the current dirty checkout; do not stage or commit files.

## Review Focus

- Concurrent approval of two orders for the last unit must not oversell stock; test row locking/atomicity in `tests/supabase/rpcs.test.js`.
- A member must not browse inactive products, create orders for another member, or read another member's proof; test RLS and authenticated member data in `tests/supabase/member-flow.test.js` and `tests/supabase/schema.test.js`.
- A failed upload/order creation or rejected-order proof deletion must not silently report success or expose a public proof URL; test failure propagation and retry in `tests/supabase/data-access.test.js` and `tests/admin.test.js`.
- An approved non-cash member transaction gets a responsive digital receipt but no print action; a pending/cash member transaction does not; a successful staff cash/non-cash sale or service does print at 58 mm. Test eligibility in `tests/app.test.js` and `tests/admin.test.js`.
- Multi-item sales must appear as one transaction-report row per item without repeating full sale totals, while finance counts completed sales once and only on the correct business date. Test line subtotals and date/status handling in `tests/admin.test.js`.

---

### Task 1: Updating Visible Brand and Adding the Member Entry Point

**Files:**
- Modify: `index.html`, `dashboard.html`, `layanan.html`, `profil.html`, `riwayat.html`, `admin.html`, `admin/index.html`, `admin/dashboard.html`
- Modify: `assets/js/app.js`, `assets/js/admin.js`
- Create: `assets/images/3dgym-payment-qr-placeholder.svg`
- Create: `produk.html`
- Test: `tests/app.test.js`, `tests/admin.test.js`

**Interfaces:**
- Consumes: Existing page/navigation and dynamic footer/settings rendering.
- Produces: Visible branding `3DGYM`, a replaceable static payment QR asset referenced by member checkout, and a navigation entry to the dedicated `produk.html` page. Internal `MaxGymApp`/`MaxGymData` names, payloads, and emails stay unchanged.

- [ ] **Step 1: Add failing branding and navigation assertions**

Add a test for all existing member/admin browser pages and the new `produk.html`, plus dynamic member/admin branding, that checks visible copy uses `3DGYM` while QR payload and contact-email values remain unchanged. Assert a reachable member Products entry is present.

- [ ] **Step 2: Run the focused tests and confirm they fail**

Run: `node --test tests/app.test.js tests/admin.test.js`
Expected: FAIL on legacy visible brand text and missing Products navigation.

- [ ] **Step 3: Replace visible legacy brand text and add the QR placeholder**

Update visible HTML and dynamic copy/defaults only; preserve internal API/QR formats. Add a clearly labeled neutral SVG placeholder at `assets/images/3dgym-payment-qr-placeholder.svg` that the operator can replace with the gym QR image.

- [ ] **Step 4: Add the member Products page entry point**

Add a Products link to member navigation and dashboard quick actions without removing existing links. Create the page shell `produk.html` using the existing member page shell and script load order; catalog behavior is implemented in Task 4.

- [ ] **Step 5: Run branding and navigation tests**

Run: `node --test tests/app.test.js tests/admin.test.js`
Expected: PASS for visible copy and navigation assertions; QR format and email assertions remain unchanged.

### Task 2: Enabling Member Product Orders and Stock-Safe Approval

**Files:**
- Create: `supabase/migrations/20261207230000_member_product_orders.sql`
- Modify: `assets/js/data-access.js`
- Test: `tests/supabase/rpcs.test.js`, `tests/supabase/schema.test.js`, `tests/supabase/data-access.test.js`

**Interfaces:**
- Consumes: Existing `products`, `sales`, `sale_items`, `checkout_product_sale`, and RLS roles.
- Produces: Data-access methods `getMemberProducts()`, `createMemberProductOrder({items, paymentMethod, receiptPath})`, `reviewProductOrder(orderId, decision)`, and `clearRejectedOrderProof(orderId)`. New member orders use `sales`/`sale_items`, status `menunggu`; approval sets `Selesai`, review date/actor, and decrements stock atomically; rejection sets `ditolak` without stock changes. Existing cashier sales remain `Selesai`.

- [ ] **Step 1: Add failing schema and RPC tests**

Test that active products can be read by members, inactive products cannot; only a member may create an order for their own account; member orders snapshot server-side price/name without changing stock while pending; cashier approval decrements stock exactly once; rejection leaves stock unchanged; and concurrent/insufficient-stock approval cannot oversell.

- [ ] **Step 2: Run PGlite tests and confirm they fail**

Run: `node --test tests/supabase/rpcs.test.js tests/supabase/schema.test.js`
Expected: FAIL because member product ordering and stock-safe review RPCs do not exist.

- [ ] **Step 3: Add product-read RLS and extend sales review schema**

Add a member-only SELECT policy for active products while preserving staff CRUD. Extend sales with review actor/time and proof-path fields; permit legacy `Selesai` plus member order statuses `menunggu` and `ditolak`.

- [ ] **Step 4: Implement member order, approval, and rejection RPCs**

Implement a member-only order RPC that validates unique product IDs and positive quantities, reads current product prices/names, confirms active products and available stock, verifies any transfer proof path belongs to the authenticated member and an uploaded object, creates pending sales/items, and does not decrement stock. Implement cashier/super-admin approval with ordered row locks, current-stock revalidation, atomic stock decrement, and `Selesai`; reject only pending orders and leave stock unchanged. `clearRejectedOrderProof(orderId)` is staff-only and clears a rejected order's path after storage deletion.

- [ ] **Step 5: Add data-access calls and test member scoping**

Implement the three interfaces above in `assets/js/data-access.js`. `getMemberProducts()` returns active products only; order creation omits caller-supplied prices/IDs beyond the requested product and quantity list, and API errors remain explicit.

- [ ] **Step 6: Run backend and data-access tests**

Run: `node --test tests/supabase/rpcs.test.js tests/supabase/schema.test.js tests/supabase/data-access.test.js`
Expected: PASS, including unchanged legacy cashier checkout behavior.

### Task 3: Securing Non-Cash Payment Proof Uploads

**Files:**
- Create: `supabase/migrations/20261207231000_private_payment_proofs.sql`
- Create: `supabase/migrations/20261207232000_service_payment_proofs.sql`
- Modify: `assets/js/data-access.js`, `assets/js/app.js`, `assets/js/admin.js`, `layanan.html`
- Test: `tests/supabase/data-access.test.js`, `tests/supabase/member-flow.test.js`, `tests/admin.test.js`

**Interfaces:**
- Consumes: Task 2 order/review methods and existing `createServiceTransaction()` RPC.
- Produces: `uploadPaymentProof(file) -> {data: {path}, error}`, `createPaymentProofUrl(path) -> {data: {url}, error}`, and `removePaymentProof(path) -> {data, error}`. The private bucket accepts JPEG, PNG, WebP, or PDF up to 5 MB; keys are generated under the authenticated member ID. Service transaction creation accepts `receiptPath`; a transfer requires a successfully uploaded proof.

- [ ] **Step 1: Add failing upload, signed-access, and cleanup tests**

Test accepted/rejected file metadata, private path ownership, short-lived signed URL creation only after auth, explicit upload failure, cleanup after service/order creation failure, and storage deletion failure returned as an error rather than success.

- [ ] **Step 2: Run focused data-access tests and confirm they fail**

Run: `node --test tests/supabase/data-access.test.js tests/supabase/member-flow.test.js`
Expected: FAIL because proof storage methods and receipt-path persistence are not implemented.

- [ ] **Step 3: Create the private proof bucket and role-aware object policies**

Create a non-public bucket with a 5 MB size limit and MIME allowlist `image/jpeg`, `image/png`, `image/webp`, `application/pdf`. Permit authenticated members to insert only under their own UID folder and read their own proofs; permit staff (`kasir`/`super_admin`) to read/delete for verification and rejection cleanup. Allow owner deletion only for unreferenced upload objects so failed order creation can clean up without letting members remove proofs linked to pending orders. No public access.

- [ ] **Step 4: Implement private proof upload and signed reads**

Add the three data-access methods. Use an unguessable object key within the authenticated user's folder and create short-lived signed URLs only after checking the current user/role. Reject unsupported type/oversize files and preserve storage errors; treat deleting an already-missing object as idempotent success so rejected-order cleanup can retry clearing the database path.

- [ ] **Step 5: Integrate transfer proof with member service checkout**

Add the static QR and required proof upload to transfer checkout in `layanan.html` and `initServices()`. Upload before calling `createServiceTransaction`; pass the path, and remove the uploaded object if transaction creation fails. Keep cash checkout free of QR/proof requirements. In `20261207232000_service_payment_proofs.sql`, add a service proof path and replace the old RPC signature with a defaulted proof-path parameter so existing non-transfer calls remain compatible; retain transaction pricing and approval behavior. Staff proof links for service transactions are added in Task 5.

- [ ] **Step 6: Verify proof behavior and service compatibility**

Run: `node --test tests/supabase/data-access.test.js tests/supabase/member-flow.test.js tests/supabase/rpcs.test.js`
Expected: PASS; transfer creates a private proof reference, cash does not require one, existing service approvals and errors are unchanged, and upload failures are visible.

### Task 4: Building the Member Products Catalog and Checkout

**Files:**
- Modify: `produk.html`, `assets/js/app.js`, `assets/js/data-access.js`, `assets/css/style.css`
- Test: `tests/app.test.js`, `tests/supabase/member-flow.test.js`, `tests/supabase/data-access.test.js`

**Interfaces:**
- Consumes: `getMemberProducts()`, `createMemberProductOrder()`, Task 3 proof methods, static QR asset, and member dashboard session.
- Produces: `initProducts()` for `data-page="produk"`; active product cards with current stock/prices, a quantity cart, and cash/transfer checkout. Transfer shows QR and requires private proof upload; successful submission creates a pending `sales` order for pickup, without decrementing stock.

- [ ] **Step 1: Add failing member catalog and checkout tests**

Test rendering active products and available stock, empty catalog/error states, cart quantity/total behavior, cash submission without proof, and transfer submission only after QR display and proof upload. Assert order data does not contain a client price and that checkout reports pending cashier approval.

- [ ] **Step 2: Run focused tests and confirm they fail**

Run: `node --test tests/app.test.js tests/supabase/member-flow.test.js tests/supabase/data-access.test.js`
Expected: FAIL because `produk.html` and member product initialization are not implemented.

- [ ] **Step 3: Implement catalog, cart, and checkout UI**

Build `initProducts()` to load products through authenticated data access, render stock/price, and keep quantity changes within currently displayed availability. Submit product IDs/quantities only; use `createMemberProductOrder()`. Upload non-cash proof first and delete the object if order creation fails; if cleanup fails, expose both errors and keep the object private for staff cleanup.

- [ ] **Step 4: Wire page initialization and mobile layout**

Dispatch `data-page="produk"` to `initProducts()` in `app.js`; style catalog/cart/QR proof states for mobile and desktop, with accessible loading, empty, unavailable, and error states.

- [ ] **Step 5: Run catalog and purchase tests**

Run: `node --test tests/app.test.js tests/supabase/member-flow.test.js tests/supabase/data-access.test.js`
Expected: PASS; member can order cash or transfer for pickup, transfer includes QR/proof, and product stock remains unchanged until approval.

### Task 5: Reviewing Orders and Managing Proof Deletion

**Files:**
- Modify: `assets/js/admin.js`, `assets/js/data-access.js`
- Test: `tests/admin.test.js`, `tests/supabase/admin-flow.test.js`, `tests/supabase/rpcs.test.js`

**Interfaces:**
- Consumes: `reviewProductOrder()`, private proof access/removal methods, mapped `sales`/`sale_items`, and existing service review UI.
- Produces: Pending member product orders and non-cash service transactions in the staff transaction area with buyer, items/quantity or service description, payment method, and a signed proof link for transfer; staff can approve/reject through existing role-aware actions. Product rejection commits first, then deletes proof; deletion failure is visible and renders a staff-only retry action. On successful deletion, call `clearRejectedOrderProof(orderId)`. Legacy cashier sales remain completed.

- [ ] **Step 1: Add failing admin workflow tests**

Test pending product/service rendering, transfer proof signed-link access, approve/reject calls, no stock change on product reject, and a clear retry affordance when product proof deletion fails after rejection.

- [ ] **Step 2: Run focused tests and confirm they fail**

Run: `node --test tests/admin.test.js tests/supabase/admin-flow.test.js tests/supabase/rpcs.test.js`
Expected: FAIL because staff UI and data access do not expose product order review or proof cleanup.

- [ ] **Step 3: Add staff review actions and safe proof handling**

Render member orders distinctly from completed cashier transactions, and add proof links to pending transfer-based membership/PT transactions. Open proof through a short-lived signed URL; never include public storage URLs. After product-order rejection, delete the private object and call `clearRejectedOrderProof(orderId)` only on successful deletion. On failure, show an alert and keep a retry action that can delete the exact recorded object.

- [ ] **Step 4: Verify staff workflow and preservation of cashier sales**

Run: `node --test tests/admin.test.js tests/supabase/admin-flow.test.js tests/supabase/rpcs.test.js`
Expected: PASS; cashiers/super-admins can review orders, unauthorized roles cannot, failed proof deletion is explicit/retryable, and existing sales remain immediately complete.

### Task 6: Showing Digital Receipts to Members and Printing Staff Receipts

**Files:**
- Modify: `assets/js/app.js`, `assets/js/admin.js`, `assets/css/style.css`, `assets/css/admin.css`, `riwayat.html`
- Test: `tests/app.test.js`, `tests/admin.test.js`, `tests/supabase/member-flow.test.js`

**Interfaces:**
- Consumes: Member dashboard service transactions and sales/items, staff workspace transaction data, and proof-backed payment method/status.
- Produces: `MaxGymApp.buildReceiptMarkup(transaction, details = {}, mode = 'digital')`; digital mode renders responsive member receipt details; print mode is staff-only, constrained to 58 mm. Member history supports service and product rows but displays a digital receipt only for approved non-cash rows and never offers printing.

- [x] **Step 1: Add failing receipt eligibility and rendering tests**

Test responsive digital receipt data, 58 mm print CSS, service and product line details, approved-only eligibility, cash receipt visibility rules, and absence of print controls in member history. Test staff print actions for approved services and completed cashier/member product sales.

- [x] **Step 2: Run focused tests and confirm they fail**

Run: `node --test tests/app.test.js tests/admin.test.js tests/supabase/member-flow.test.js`
Expected: FAIL because only cashier product receipts exist today; membership/PT print receipts and member sales receipt details are absent.

- [x] **Step 3: Normalize member sales and service history**

Extend `getMemberDashboard()` to load the authenticated member's own sales and sale items and map them into history-compatible records with item names, quantities, subtotals, payment method, date, and status. Preserve query errors and member scoping.

- [x] **Step 4: Implement responsive digital and 58 mm print receipt layouts**

Create one receipt data/escaping path with mode-specific layout. Use responsive width in digital mode and a 58 mm `@page`/receipt width only in print mode. Include 3DGYM, code, date, buyer, items, payment method, and total.

- [x] **Step 5: Gate member visibility and enable staff print actions**

Render approved non-cash receipts inside member history details only; keep cash and pending/rejected receipts hidden and omit print controls there. Add staff print actions for approved service transactions and `Selesai` product sales, including cash.

- [x] **Step 6: Run receipt tests**

Run: `node --test tests/app.test.js tests/admin.test.js tests/supabase/member-flow.test.js`
Expected: PASS; digital receipts are mobile-width, staff prints are 58 mm, only member-owned successful non-cash records show digital receipts, and staff can print all successful methods.

### Task 7: Previewing Transaction, Finance, and Payroll Reports

**Files:**
- Modify: `assets/js/admin.js`, `assets/js/data-access.js`
- Test: `tests/admin.test.js`, `tests/supabase/admin-flow.test.js`

**Interfaces:**
- Consumes: Existing `buildReport(type, filters, source)`, mapped service/sales/items/expenses/payroll, and report export handlers.
- Produces: In-page report previews for every report type; transaction columns `Kode`, `Jenis`, `Pembeli`, `Tanggal`, `Item`, `Quantity`, `Total`, `Status`, one row per product item; daily `keuangan` with successful income, dated expenses, and paid payroll by actual date; monthly `gaji` filtered by payroll period. Explicit PDF/print, DOC, and per-report CSV actions remain.

- [x] **Step 1: Add failing report preview and row-shape tests**

Test that clicking preview renders a table without downloading/printing; transaction reports create one row per product item with item subtotal and one row per service; all transaction statuses appear; finance counts successful sale totals once on correct dates and excludes pending/rejected sales; monthly payroll uses period and contains paid/unpaid records.

- [x] **Step 2: Run focused report tests and confirm they fail**

Run: `node --test tests/admin.test.js tests/supabase/admin-flow.test.js`
Expected: FAIL because report cards currently print/download immediately, transaction reports lack item/quantity columns, and monthly payroll report is absent.

- [x] **Step 3: Extend report mapping and builders**

Map service review timestamps, product items, and payroll `paid_at`. Expand transaction rows per item with item subtotal and quantity; keep cashier sales and pending/rejected orders in transaction reports. Include only completed sales/services in finance, recognizing approved services/member orders on review date, cashier sales on creation date, expenses on expense date, and paid payroll on `paid_at`.

- [x] **Step 4: Add monthly payroll and report preview UI**

Add a `gaji` report type filtered by selected `YYYY-MM` payroll period with employee, period, base, bonus, total, and status columns. Add “Tampilkan laporan” to every card and render a scrollable accessible table in that card; keep Jakarta-local date inputs for daily reports.

- [x] **Step 5: Keep exports separate from preview**

Add explicit per-report PDF/print, DOC, and CSV actions that use the current filters. Previewing a report must not create a download or open the print dialog; existing summary CSV behavior can remain.

- [x] **Step 6: Run report tests**

Run: `node --test tests/admin.test.js tests/supabase/admin-flow.test.js`
Expected: PASS; previews render in-page, exports remain available separately, item totals are not duplicated, and payroll/finance date rules match the spec.

### Final Verification

- [x] Run focused suite: `node --test tests/app.test.js tests/admin.test.js tests/supabase/member-flow.test.js tests/supabase/data-access.test.js tests/supabase/admin-flow.test.js tests/supabase/rpcs.test.js tests/supabase/schema.test.js`
- [x] Run full suite: `node --test`; 164 tests pass with no missing Edge Function test imports.
- [ ] Validate browser behavior for Products, transfer QR/proof, responsive digital receipts, staff 58 mm print CSS, report previews, and export actions.
- [ ] Inspect changes against the approved spec and preserve pre-existing local changes.
