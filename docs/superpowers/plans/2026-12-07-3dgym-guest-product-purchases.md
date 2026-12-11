# 3DGYM Guest Product Purchases Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable guests to order active products with cash or cashier-verified QRIS, receive an emailed receipt after approval, and keep the member product experience and navigation aligned.

**Architecture:** Keep orders in `sales` and `sale_items`; add a narrowly scoped anonymous RPC and active-product read policy rather than public table writes. Route guest receipts through a cashier-authorized Vercel API endpoint that sends with Resend and records delivery state. Extend the existing product and cashier UI without changing member order semantics.

**Tech Stack:** Static HTML/CSS, browser JavaScript, Supabase JS/PostgreSQL migrations, Vercel Node.js API routes, Resend HTTP API, Node.js built-in test runner, PGlite SQL tests.

**Spec:** `docs/superpowers/specs/2026-12-07-3dgym-guest-product-purchases-design.md`

## Global Constraints

- Anonymous visitors may read only active product catalog fields. They cannot query sales, other orders, member profiles, or payment proofs.
- Guest order creation accepts product IDs and quantities only; never trust browser-supplied prices, names, totals, status, or cashier identity.
- Validate name length, email format/length, allowed payment methods, non-empty item list, quantity bounds, duplicate items, active product status, and current stock server-side/database-side.
- Use row locks in the database function so order creation cannot race against stock changes. Continue to decrement inventory only in cashier approval.
- Do not expose the Supabase secret key or Resend key to client code.
- Restrict email sending/retry to authenticated cashier or super-admin requests and approved guest sales. Do not let a public caller email arbitrary addresses.
- The approved design expects public guest order submissions. Add input bounds and a clear server/database error for invalid requests. Any future rate limit or CAPTCHA is a separate product/security decision, not a reason to grant broad table access.
- Maintain explicit errors for catalog, order, email, and retry failures. Never display a success state when an order or email operation failed.

## Review Focus

- Anonymous requests must not read inactive products or any sales or sale-item records; pin these restrictions in Task 1's RLS/schema tests.
- Guest-provided price, name, or total fields must not affect stored sales; pin server-derived price/name and validation in Task 1's RPC tests.
- Invalid email, empty/oversized carts, duplicate products, inactive products, and insufficient stock must fail without creating partial sales; cover each in Task 1's RPC tests.
- Resend failure or timeout must leave an approved sale approved, mark delivery failed, and permit retry without sending a second copy after an already successful send; cover API cases in Task 3.
- Guest data and submitted item names must be HTML-escaped in cashier and email output; cover both renderers in Tasks 3 and 4.

---

### Task 1: Add Public Catalog Access and Guest Order RPC

**Files:**
- Create: `supabase/migrations/20261207233000_guest_product_orders.sql`
- Modify: `tests/supabase/rpcs.test.js`
- Modify: `tests/supabase/schema.test.js`

**Interfaces:**
- Produces `public.create_guest_product_order(p_guest_name text, p_guest_email text, p_items jsonb, p_payment_method text) returns text`, returning the generated sale code for the guest confirmation.
- Adds `guest_name`, `guest_email`, and `receipt_email_status` to `public.sales`; valid receipt email states are `not_sent`, `sent`, and `failed`.
- Adds `qris` to the allowed `sales.payment_method` values.
- Grants anonymous SELECT only for the catalog columns needed by the product page and adds an RLS policy exposing only rows where `status = 'Aktif'`.
- Grants `anon` execution of the guest RPC only; do not grant anonymous SELECT/INSERT/UPDATE on `sales` or `sale_items`.

- [ ] **Step 1: Write failing PGlite tests for anonymous catalog policy and guest order creation**

Add focused subtests asserting that `anon` sees only active products, cannot select sales or sale items, and can call the guest RPC with cash or QRIS. Assert the RPC returns the generated sale code; `member_id` and `cashier_id` are null, guest name/email are stored, database prices/names are snapshotted, status is `menunggu`, and stock has not yet changed.

- [ ] **Step 2: Run the focused SQL tests and verify the new expectations fail**

Run: `node --test tests/supabase/schema.test.js tests/supabase/rpcs.test.js`
Expected: FAIL because the guest migration, policy, and RPC do not exist yet.

- [ ] **Step 3: Implement the forward-only guest order migration**

In the migration, add the guest and email-state columns with checks, extend payment methods with `qris`, add a narrowly scoped active-product policy/column grants for `anon`, and implement the RPC. Validate guest name (1–120 characters), email (valid format, at most 254 characters), payment method (`tunai` or `qris`), and 1–30 unique active items with quantities 1–99. Derive price/name from `products`, use row locks, create sale and items atomically, and leave inventory deduction to cashier approval.

- [ ] **Step 4: Add failing/successful approval and rejection assertions**

Assert a cashier can approve a guest sale and stock is deducted once; assert a second review of that sale fails. Also create and reject a separate guest order and assert rejection does not deduct stock. Assert invalid contact data, payment method, quantity, duplicate IDs, empty/oversized cart, inactive/missing product, and insufficient stock create no sale.

- [ ] **Step 5: Run SQL tests and verify they pass**

Run: `node --test tests/supabase/schema.test.js tests/supabase/rpcs.test.js`
Expected: PASS, including existing member-order tests unchanged.

### Task 2: Allow Guest Product Browsing and Checkout

**Files:**
- Modify: `produk.html`
- Modify: `assets/js/app.js`
- Modify: `assets/js/data-access.js`
- Modify: `assets/css/style.css`
- Modify: `tests/app.test.js`
- Modify: `tests/supabase/data-access.test.js`
- Modify: `tests/admin.test.js`

**Interfaces:**
- `MaxGymData.createGuestProductOrder({ guestName, guestEmail, items, paymentMethod })` maps `productId` and `quantity` to the RPC's snake-case JSON and returns its generated sale code/error.
- `MaxGymData.getMemberProducts()` remains the catalog query used by both member and guest views; it continues selecting only `id, name, category, unit_price, stock` and filtering `status = 'Aktif'`.
- `MaxGymApp.initProducts()` chooses member or guest checkout from `getSession()`; member transfer proof behavior stays unchanged.
- Guest payment methods are `tunai` and `qris`; member payment methods remain `tunai` and `transfer`.

- [ ] **Step 1: Add failing data-access tests for guest RPC argument mapping**

Assert `createGuestProductOrder` invokes `create_guest_product_order` with `p_guest_name`, `p_guest_email`, `p_items` containing only product IDs/quantities, and `p_payment_method`. Assert RPC errors are returned explicitly.

- [ ] **Step 2: Run the focused data-access tests and verify they fail**

Run: `node --test tests/supabase/data-access.test.js`
Expected: FAIL because the guest data-access method is not implemented.

- [ ] **Step 3: Implement guest data access and update `initProducts()` routing**

Keep the existing catalog query. Update `startApp()` so unauthenticated visitors on `produk` continue into the product page rather than redirecting to login; retain existing redirects on all other member pages and for staff accounts. Render the member checkout when a member session exists, otherwise render guest name/email fields and cash/QRIS payment choices. Guest submission sends no price, product name, status, or cashier fields. Show a confirmation with the returned order code/ID and pending cashier verification; keep catalog/order failures explicit.

- [ ] **Step 4: Add product-page assertions for guest identity, payment, and brand**

Assert the 3DGYM name is present in the page shell before app initialization, guest contact fields and QRIS option are available, the guest UI contains no proof-upload requirement, and the member transfer-proof control remains present. Assert member-only bottom navigation is hidden for a guest and remains available to a member.

- [ ] **Step 5: Fix mobile/tablet navigation and legacy visible copy**

Keep the five member destinations in one non-wrapping row below 1024px using shrinkable grid tracks and bounded labels; retain the desktop navigation rail at 1024px and wider. Replace remaining user-visible `MAXGYM` copy on member-facing pages, but preserve internal API/database identifiers and attendance QR payload compatibility.

- [ ] **Step 6: Run focused frontend tests**

Run: `node --test tests/app.test.js tests/supabase/data-access.test.js tests/admin.test.js`
Expected: PASS, including the five-destination navigation and visible-brand regressions.

### Task 3: Send Approved Guest Receipts Through Resend

**Files:**
- Create: `api/send-product-receipt.js`
- Create: `api/_shared/product-receipts.js`
- Modify: `.env.example`
- Modify: `README.md`
- Modify: `tests/api/routes.test.js`
- Modify: `tests/api/config.test.js`
- Create: `tests/api/product-receipts.test.js`

**Interfaces:**
- `createProductReceiptOperation({ createClient, env, fetchImpl })` returns a `sendProductReceipt(request)` operation for the existing Vercel API handler.
- `POST /api/send-product-receipt` accepts `{ saleId }` only and requires an active `kasir` or `super_admin` bearer session via `authorizeAdmin`.
- Success returns `{ data: { status: 'sent' } }`; non-success returns a meaningful `{ error }` response while retaining the approved sale.
- Server environment adds `RESEND_API_KEY` and `RECEIPT_EMAIL_FROM`; client bundles never receive either value.

- [ ] **Step 1: Write API tests for authorization, eligible sales, email rendering, and provider failures**

Use injected Supabase and `fetchImpl` fakes. Cover missing/invalid staff auth, missing Resend configuration, malformed sale IDs, non-guest/pending sales, successful delivery, HTML escaping of guest/product text, provider rejection/timeout, failed-state persistence, retry after failure with the same idempotency key, and no resend once `receipt_email_status` is `sent`.

- [ ] **Step 2: Run the focused API tests and verify they fail**

Run: `node --test tests/api/product-receipts.test.js tests/api/routes.test.js tests/api/config.test.js`
Expected: FAIL because the receipt route, operation, and configuration entries do not exist.

- [ ] **Step 3: Implement an authorized receipt operation and route**

Use existing `authorizeAdmin` and `createApiHandler` patterns. Fetch the sale and items with the server-only Supabase secret; send only if the sale is an approved guest order. Build the receipt from stored sale/item data, escape user/product text, call Resend with the server key and a stable per-sale idempotency key, then update email delivery state. Persist `failed` and return an explicit failure response for provider errors; do not change sale status or stock.

- [ ] **Step 4: Add server environment placeholders and deployment instructions**

Add `RESEND_API_KEY=replace_with_resend_api_key` and `RECEIPT_EMAIL_FROM=replace_with_receipt_email_from` to `.env.example`; update config tests to require placeholders and reject any secrets in browser config. Update README deployment/setup instructions to explain configuring both values in Vercel and configuring the real QRIS image before production.

- [ ] **Step 5: Run the focused API tests and verify they pass**

Run: `node --test tests/api/product-receipts.test.js tests/api/routes.test.js tests/api/config.test.js`
Expected: PASS without real provider credentials or network calls.

### Task 4: Integrate Guest Orders and Receipt Retry Into Cashier Operations

**Files:**
- Modify: `assets/js/data-access.js`
- Modify: `assets/js/admin.js`
- Modify: `tests/supabase/data-access.test.js`
- Modify: `tests/supabase/admin-flow.test.js`
- Modify: `tests/admin.test.js`

**Interfaces:**
- `MaxGymData.sendProductReceipt(saleId)` invokes `POST /api/send-product-receipt` using the existing authenticated API helper.
- Admin sales workspace reads guest name/email and receipt email status in addition to existing sale fields.
- Guest order rows are distinct from member orders and ordinary cashier sales; pending guest orders remain approvable/rejectable through `reviewProductOrder`.

- [ ] **Step 1: Add failing tests for admin data mapping and receipt API invocation**

Assert the admin workspace requests guest/email state columns, the data-access method sends only `{ saleId }` to the receipt API with the bearer token, and API errors remain explicit. Add renderer tests that guest rows show guest name/email and QRIS/cash method without exposing another order to member views; verify approved guest sales flow into existing transaction/revenue reports while pending ones remain excluded from recorded revenue.

- [ ] **Step 2: Run focused admin/data-access tests and verify they fail**

Run: `node --test tests/supabase/data-access.test.js tests/supabase/admin-flow.test.js tests/admin.test.js`
Expected: FAIL because guest metadata and receipt retry are not integrated.

- [ ] **Step 3: Map guest identity and email status into cashier transactions**

Update the sales workspace column list and `normalizeAdminWorkspace()` mapping to use `guest_name`/`guest_email` when `member_id` is null. Render a distinct guest order type, guest email, payment method, and receipt state. Preserve existing member, walk-in sale, sales report, receipt, and approval behavior.

- [ ] **Step 4: Trigger receipt delivery only after successful guest approval and expose retry**

After `reviewProductOrder(..., 'approve')` succeeds for a guest sale, call `sendProductReceipt(saleId)`. If email fails, communicate that the sale was approved but delivery failed, preserve the approved row, and show a retry action while state is `failed`. Never retry after state `sent`. Keep ordinary sales and member orders out of the guest email flow.

- [ ] **Step 5: Run focused tests and then the full suite**

Run: `node --test tests/supabase/data-access.test.js tests/supabase/admin-flow.test.js tests/admin.test.js`
Expected: PASS.

Run: `node --test`
Expected: PASS with no regressions in existing member purchases, cashier, reports, and receipts.

### Task 5: Verify the Rendered Guest and Responsive Experience

**Files:**
- Verify: `produk.html`, `assets/js/app.js`, `assets/css/style.css`, cashier transaction UI.

**Interfaces:**
- No new public interfaces; this task verifies the interfaces from Tasks 1–4 in a browser using the actual project page.

- [ ] **Step 1: Open the workspace product page and verify guest flow**

Using browser testing, open the local product page unauthenticated. Verify the 3DGYM header renders immediately, active products load, guest name/email are required, cash and QRIS choices render, the guest order confirmation is pending cashier verification, and no member profile navigation or proof upload is shown.

- [ ] **Step 2: Verify member and cashier behavior**

With an existing test member, verify the same catalog loads, member transfer still requires proof, and member navigation remains present. With a cashier test session, verify a guest order is identifiable, can be approved/rejected, QRIS requires cashier action, and receipt failure/retry states are visible.

- [ ] **Step 3: Verify responsive navigation and final diff hygiene**

At 390px and 768px viewport widths, verify all five member navigation destinations stay in one aligned row without overflow or wrapping; verify the desktop rail remains at 1024px. Run `git diff --check` and inspect the final changed-file list without staging or committing.
