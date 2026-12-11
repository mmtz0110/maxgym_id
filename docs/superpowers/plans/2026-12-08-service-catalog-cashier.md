# Gym Service Catalog and Cashier Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let staff manage Gym/PT services in the shared product catalog and sell them beside F&B with correct membership effects, payment methods, and transaction reporting.

**Architecture:** Store stock-managed F&B and non-stock Gym/PT services in `products` with distinct product types. Render both in one cashier with category filters, but keep checkout paths separate and validate prices, eligibility, duration, and payment in database RPCs.

**Tech Stack:** PostgreSQL migrations, Supabase JS, browser JavaScript, Node.js built-in test runner, PGlite.

**Spec:** `docs/superpowers/specs/2026-12-08-admin-scanner-services-members-design.md`

**Prerequisite:** `docs/superpowers/plans/2026-12-08-member-import-qr.md`

## Current implementation note (2026-12-09)

The later approved [Gym service products design](../specs/2026-12-09-gym-service-products-design.md) supersedes this plan's original separate-catalog approach. The editable service catalog now uses `products` rows with `product_type = 'service'`, category `Layanan Gym`, and stock `0`; the Data Produk editor uses the shared admin popup. Service checkout still uses its dedicated RPC with product IDs and stored service metadata, while F&B checkout remains limited to physical products and stock. The legacy `service_offerings` rows and `offering_id` sale snapshots remain available for history and compatibility.

## Global Constraints

- Service offers share the `products` table but are not F&B inventory.
- The database is authoritative for offer price, duration, member eligibility, payment method, and entitlement effects.
- Keep legacy service-offering rows and sale snapshots for history and compatibility.
- Duration is a positive value with a per-offer unit of `days` or `months`; existing month-based records retain their meaning.
- Gym offers support activation or extension; PT requires an active, unexpired Gym membership.
- `member_effect` is descriptive only; structured offer fields control entitlements.
- Cashier options are exactly Tunai, QRIS, Gesek Tunai; persist Gesek Tunai as `gesek_tunai`.
- One checkout cannot mix services and F&B. Preserve member self-service product/payment behavior.

## Review Focus

- Day/month offers produce exact expiration dates around month ends and leap days; test both units and legacy month transactions.
- Inactive offers, non-member purchasers, and expired Gym membership for PT fail without partial transactions or entitlement changes; test RPC rollback.
- Client-supplied price/duration cannot override stored offer data; test database-derived values.
- QRIS and Gesek Tunai survive create, workspace load, history, and report mapping; test each path.
- Switching cashier filters cannot silently mix service and stock items or clear an unsaved basket; test filter/cart interaction.

---

### Task 1: Add Service Offers, Duration Units, and Cashier RPCs

**Files:**
- Create: `supabase/migrations/20261208002000_service_offerings.sql`
- Modify: `tests/supabase/schema.test.js`
- Modify: `tests/supabase/rpcs.test.js`
- Modify: `tests/supabase/member-flow.test.js`

**Interfaces:**
- Produces `public.service_offerings` with name, kind, description, member effect, price, duration value/unit, optional PT Gym-bonus months, and active status.
- Produces `public.service_sales`, `public.service_sale_items`, duration value/unit snapshots on membership records, and `public.checkout_service_offerings(p_member_id uuid, p_items jsonb, p_payment_method text) RETURNS jsonb`.
- `p_items` contains `{ offering_id: uuid, quantity: integer }`; the RPC returns the created `service_sale_id` and database-derived `total_amount`.
- Service sale items snapshot the selected offer name/effect and exact duration; linked service transactions preserve member-history compatibility; paid cashier checkouts apply entitlements atomically.
- `public.checkout_product_sale` accepts the new cashier payment values while retaining existing historical payment methods.

- [x] **Step 1: Add failing SQL tests for CRUD visibility and service checkout**

Test offer validation, active/disabled offers, Gym activation/extension date rules, PT eligibility and optional Gym bonus, day/month duration boundaries, custom prices, allowed payment methods, and atomic failure. Test F&B stock sales with each of the three cashier payment methods.

- [x] **Step 2: Run focused SQL tests and verify they fail**

Run: `node --test tests/supabase/schema.test.js tests/supabase/rpcs.test.js tests/supabase/member-flow.test.js`
Expected: FAIL because service offers and custom checkout do not exist.

- [x] **Step 3: Implement the forward-only catalog and transaction migration**

Add service offering fields/table and duration value/unit snapshots while preserving legacy month values. Add RLS for authorized staff, constrain valid offer kinds and units, and update the cashier RPCs and payment checks. The database, not submitted cart totals, determines item prices and entitlements.

- [x] **Step 4: Run focused SQL tests and verify they pass**

Run: `node --test tests/supabase/schema.test.js tests/supabase/rpcs.test.js tests/supabase/member-flow.test.js`
Expected: PASS with legacy approval/member transaction behavior unchanged.

### Task 2: Load and Save Service Catalog Data

**Files:**
- Modify: `assets/js/data-access.js`
- Modify: `assets/js/admin.js`
- Modify: `tests/supabase/data-access.test.js`
- Modify: `tests/supabase/admin-flow.test.js`

**Interfaces:**
- `getAdminWorkspace()` returns `service_offerings` alongside `products`.
- Add admin data-access methods to insert/update/delete service offers and call `checkout_service_offerings` without client-supplied totals.

- [x] **Step 1: Add failing data-access mapping and CRUD tests**

Assert selected columns, snake/camel-case offer mapping, server RPC arguments, and explicit error returns.

- [x] **Step 2: Implement service-offer data access**

Keep F&B product methods unchanged. Add explicit table allowlisting and service-offer methods using the repository's existing result/error contract.

- [x] **Step 3: Run focused data-access tests**

Run: `node --test tests/supabase/data-access.test.js tests/supabase/admin-flow.test.js`
Expected: PASS for service and existing product paths.

### Task 3: Add Service Management, Cashier Filters, and Reports

**Files:**
- Modify: `assets/js/admin.js`
- Modify: `assets/css/admin.css`
- Modify: `admin/dashboard.html`
- Modify: `tests/admin.test.js`

- [x] **Step 1: Add failing admin tests for offers, filters, payment labels, and reports**

Assert the service editor includes the selected fields/placeholders, inactive offers cannot be sold, cashier filters show correct categories, mixed-category baskets are rejected visibly, and report rows contain payment method and actual offer/product names.

- [x] **Step 2: Implement the admin service offer table and edit form**

Add a separate non-stock offers section alongside existing F&B product management. Keep effects as display text and use the exact structured offer fields for checkout.

- [x] **Step 3: Implement cashier filters and separate category checkout**

Render “Semua / Layanan Gym / F&B”, require a member for services, use only Tunai/QRIS/Gesek Tunai, and prevent mixed-category baskets without dropping the current cart silently.

- [x] **Step 4: Add payment and item columns to transaction history and Laporan Transaksi**

Map the distinct persisted method code to “Gesek Tunai” and retain existing method display for historical rows.

- [x] **Step 5a: Run admin and Supabase data-access regression tests**

Run: `node --test tests/admin.test.js tests/supabase/data-access.test.js tests/supabase/admin-flow.test.js`
Expected: PASS; completed with 110 tests passing.

- [ ] **Step 5b: Verify the browser UI at desktop and mobile widths**

Desktop verification after the user applied the updated full migration: dashboard and cashier load data from Supabase without the prior schema-cache/table errors; the Data Produk page shows the separate Gym/PT offering editor; cashier shows the category filters and the existing F&B item. The Gym/PT catalog is currently empty, so no service item appears in the cashier; no service or transaction data was created. Mobile-width verification remains outstanding.

- [ ] **Step 6: Commit the service catalog, cashier, and report changes (deferred per the user's explicit no-commit/push instruction)**
