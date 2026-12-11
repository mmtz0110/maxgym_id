# Gym Service Products Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Store Gym/PT services in `public.products` under `Layanan Gym`, manage them through a popup, and preserve the distinct service checkout behavior.

**Architecture:** Add typed service-product metadata to the shared products table and backfill the existing service catalog idempotently. Keep service sales on the service RPC and snapshot path, but have that path read the service product's stored data; F&B checkout remains limited to stocked physical products.

**Tech Stack:** PostgreSQL/Supabase migrations and RPCs, browser JavaScript, Node.js built-in test runner, PGlite schema/RPC tests.

**Spec:** [2026-12-09-gym-service-products-design.md](../specs/2026-12-09-gym-service-products-design.md)

## Global Constraints

- Keep physical products and Gym/PT services in one product catalog.
- Give service entries a clear type/category and retain their duration, membership effect, and PT bonus data.
- Use a popup for adding and editing service entries.
- Keep service checkout on its service-specific database path; do not require or decrement F&B stock.
- Preserve existing service-offering and service-sale history when migrating the catalog.
- Do not change the established color palette or admin navigation.
- Do not seed sample catalog or transaction data.

## Review Focus

- An empty catalog and a populated catalog must both survive migration; backfill can be run repeatedly without duplicate products.
- Existing service-sale history must remain readable after legacy offerings are retained and new sales use product IDs.
- A service row with zero stock must remain sellable through service checkout but must not be sellable through F&B checkout.
- Client-supplied prices, durations, kinds, or bonus values must not override values stored in Supabase.
- Mixed F&B/service carts must remain blocked and route to the correct checkout RPC.

---

### Task 1: Add typed service products and migrate service checkout

**Files:**
- Create: `supabase/migrations/20261210000000_service_products.sql`
- Modify: `tests/supabase/schema.test.js`
- Modify: `tests/supabase/rpcs.test.js`

**Interfaces:**
- Preserve the RPC signature `public.checkout_service_offerings(p_member_id uuid, p_items jsonb, p_payment_method text)`; each item now identifies a service with `{ "product_id": "<uuid>", "quantity": 1 }`.
- Add `products.product_type` with values `product` or `service`, defaulting existing rows to `product`.
- Add nullable service metadata columns: `service_kind`, `description`, `member_effect`, `duration_value`, and `duration_unit`; add `gym_bonus_months` defaulting to zero and `source_service_offering_id` as a unique link for backfilled catalog rows.
- Add nullable `service_sale_items.product_id` referencing `products`; retain `offering_id` for legacy sale rows.

- [ ] **Step 1: Write failing schema and RPC tests**
  - In `tests/supabase/schema.test.js`, verify the new columns and constraints, backfill a legacy offering with all service metadata, and run the migration twice without creating a duplicate product. Also verify the empty-catalog case.
  - In `tests/supabase/rpcs.test.js`, add service checkout cases that pass a product ID, trust stored price/duration, snapshot the product ID and service values, leave its stock unchanged, and reject that row from `checkout_product_sale`.

- [ ] **Step 2: Run focused tests and verify the expected failures**

Run: `node --test tests/supabase/schema.test.js tests/supabase/rpcs.test.js`

Expected: New assertions fail because the service-product columns/backfill and product-based checkout do not exist yet.

- [ ] **Step 3: Implement the migration and RPC changes**
  - Backfill `service_offerings` into `products` using the unique source-offering link; set category to `Layanan Gym`, product type to `service`, status from `is_active`, and stock to zero.
  - Keep old service rows and history intact. Change service checkout to lock and validate active service product rows, use only stored metadata and price, and write sale-item snapshots with `product_id`.
  - Restrict `checkout_product_sale` to active rows whose type is `product`.

- [ ] **Step 4: Run focused tests and verify they pass**

Run: `node --test tests/supabase/schema.test.js tests/supabase/rpcs.test.js`

Expected: Migration idempotency, legacy history compatibility, stored-value checkout, stock separation, and existing RPC tests pass.

### Task 2: Map the shared catalog through Supabase data access

**Files:**
- Modify: `assets/js/data-access.js`
- Modify: `tests/supabase/data-access.test.js`
- Modify: `tests/supabase/admin-flow.test.js`

**Interfaces:**
- Add `createServiceProduct(input)` and `updateServiceProduct(id, input)` that write service rows to `products` with category `Layanan Gym`, type `service`, and stock `0`.
- Preserve `checkoutServiceOfferings({ memberId, items, paymentMethod })`, but serialize each item as `{ product_id, quantity }`.
- Include the new product and sale-item columns in workspace queries; map service catalog entries from `products` rather than `service_offerings`.

- [ ] **Step 1: Write failing data-access tests**
  - Assert service creation/update call `products` with normalized service metadata and cannot set inventory stock.
  - Assert service checkout sends product IDs and quantities to the existing RPC.
  - Assert workspace selection requests service metadata from `products` and service-sale history includes its product link.

- [ ] **Step 2: Run focused tests and verify the expected failures**

Run: `node --test tests/supabase/data-access.test.js tests/supabase/admin-flow.test.js`

Expected: Tests fail because service CRUD and workspace mapping still use `service_offerings`.

- [ ] **Step 3: Implement shared-catalog mapping**

Implement the interfaces above, keeping returned database errors explicit and retaining legacy service-sale snapshots for history.

- [ ] **Step 4: Run focused tests and verify they pass**

Run: `node --test tests/supabase/data-access.test.js tests/supabase/admin-flow.test.js`

Expected: Service CRUD and checkout use products while the workspace retains its existing data shape for unrelated modules.

### Task 3: Add the service popup to Data Produk

**Files:**
- Modify: `assets/js/admin.js`
- Modify: `admin/dashboard.html` only if the existing modal shell needs a service-specific form target
- Modify: `tests/admin.test.js`

**Interfaces:**
- Reuse the existing admin modal open/close and focus-restoration behavior.
- Add a `Tambah Layanan Gym` action in Data Produk; render service rows from product records and preserve existing product edit/delete flows.
- The service form fields are name, kind (`gym_activation`, `gym_extension`, or `pt`), description, member effect, price, duration value/unit, PT bonus months, and status. Hide stock controls for service entries.

- [ ] **Step 1: Write failing UI tests**
  - Verify Data Produk shows a service-add action and does not render the service form inline.
  - Click the action and verify the existing modal opens with service fields and no stock field.
  - Submit a valid service and verify it calls service-product CRUD, then rerenders the service row from the returned workspace data.
  - Verify editing a service opens the same popup with its stored values.

- [ ] **Step 2: Run focused tests and verify the expected failures**

Run: `node --test tests/admin.test.js`

Expected: Popup and shared-products assertions fail because service management is still inline and backed by `service_offerings`.

- [ ] **Step 3: Implement the popup and service product form handling**

Add a service-specific modal form configuration to the existing modal flow; preserve modal keyboard, dismissal, accessibility, and focus-restoration behavior.

- [ ] **Step 4: Run focused tests and verify they pass**

Run: `node --test tests/admin.test.js`

Expected: Service add/edit uses the popup and persists to `products`; existing product form behavior remains unchanged.

### Task 4: Route cashier, history, and reports by product type

**Files:**
- Modify: `assets/js/admin.js`
- Modify: `assets/js/data-access.js` if cashier workspace selection needs further changes
- Modify: `tests/admin.test.js`
- Modify: `tests/supabase/rpcs.test.js` only if Task 1 did not cover mixed-checkout rejection

**Interfaces:**
- Cashier filters derive F&B items from active `product_type = product` rows with stock and services from active `product_type = service` rows.
- Service cart entries use product IDs and the service RPC; physical product entries use product IDs and the F&B RPC.
- Preserve the existing single-kind cart restriction and existing service transaction/report snapshots.

- [ ] **Step 1: Write failing cashier/history tests**
  - Verify service products are listed without stock and physical products still require available stock.
  - Verify service and F&B items cannot be mixed, each cart uses its correct checkout, and service history/revenue uses the stored sale snapshots.

- [ ] **Step 2: Run focused tests and verify the expected failures**

Run: `node --test tests/admin.test.js tests/supabase/rpcs.test.js`

Expected: Cashier still lists `service_offerings` separately and uses the legacy offering identifier.

- [ ] **Step 3: Implement product-type routing**

Route catalog rendering, cart validation, and checkout based on the stored product type; do not modify service revenue totals or membership rules.

- [ ] **Step 4: Run focused tests and verify they pass**

Run: `node --test tests/admin.test.js tests/supabase/rpcs.test.js`

Expected: Product-type routing, separate stock behavior, and historical service snapshots pass.

### Task 5: Validate the complete change and update the service-catalog notes

**Files:**
- Modify: `docs/superpowers/plans/2026-12-08-service-catalog-cashier.md`
- Modify: `docs/superpowers/specs/2026-12-09-gym-service-products-design.md` only if implementation decisions materially differ from this approved design

- [ ] **Step 1: Run the complete test suite**

Run: `node --test`

Expected: All tests pass; report any unrelated baseline failures by name rather than suppressing them.

- [ ] **Step 2: Check syntax and patch formatting**

Run: `git diff --check`

Expected: No whitespace errors; no unrelated files or data are changed.

- [ ] **Step 3: Update the existing service-catalog notes**

Record that the editable catalog now lives in `products`, the service checkout remains isolated from F&B stock, and legacy service rows are retained for history/compatibility.
