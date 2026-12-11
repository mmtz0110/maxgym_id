# Admin Cashier, Reports, and Member Tables Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add atomic mixed cashier checkout, wide report previews, horizontally scrollable admin tables, and private member photos while hiding IDs in the member-attendance table.

**Architecture:** Keep the existing admin shell and data model. Add a database RPC wrapper around the current product/service checkout RPCs, then wire one browser call and a combined receipt preview. Use an existing Bootstrap modal pattern for report previews, existing signed Storage URLs for member thumbnails, and CSS overflow wrappers for admin tables.

**Tech Stack:** Vanilla JavaScript, PostgreSQL/Supabase RPCs, Bootstrap 5, CSS, Node.js built-in test runner, PGlite RPC tests.

**Spec:** `docs/superpowers/specs/2026-12-11-admin-cashier-reports-members-design.md`

## Global Constraints

- Do not add package dependencies.
- Keep member photos private and use the existing short-lived signed URL method.
- Keep F&B and service records in their existing tables and preserve their existing validation rules.
- Preserve unrelated user changes and do not commit.

## Review Focus

- A valid F&B checkout followed by an invalid service item must roll back the product sale and stock decrement.
- A service item without an active member must fail without creating either sale type.
- Existing Gym activation/extension uniqueness and service validation must continue to be enforced by the existing RPC.
- Signed URL failures or missing photo paths must leave the member table usable and show the initials fallback.
- Member IDs must remain searchable and usable by handlers after the visible attendance column is removed.

---

### Task 1: Atomic mixed cashier RPC and data access

**Files:**
- Create: `supabase/migrations/20261211000000_mixed_cashier_checkout.sql`
- Modify: `assets/js/data-access.js`
- Test: `tests/supabase/rpcs.test.js`
- Test: `tests/supabase/data-access.test.js`

**Interfaces:**
- Produces `checkoutMixedCashierSale({ productItems, serviceItems, memberId, paymentMethod })` in the data-access object.
- The RPC is `checkout_mixed_cashier_sale(p_product_items jsonb, p_service_items jsonb, p_member_id uuid, p_payment_method text) RETURNS jsonb` and returns nullable `sale_id` and `service_sale_id` plus nullable `service_code`.

- [ ] Add a PGlite test proving mixed checkout writes both sale categories and decrements F&B stock once.
- [ ] Add a PGlite test proving a service validation failure rolls back the product sale and stock decrement; assert service-only checkout without a member fails.
- [ ] Run `node --test tests/supabase/rpcs.test.js` and confirm the new cases fail before the migration exists.
- [ ] Add the SECURITY DEFINER wrapper with role checks, reject both-empty baskets, conditionally call existing checkout RPCs, return both identifiers, and grant execution only to `authenticated`.
- [ ] Add a data-access test asserting the new method calls the RPC with product/service item arrays, member ID, and payment method.
- [ ] Run `node --test tests/supabase/rpcs.test.js tests/supabase/data-access.test.js`.

### Task 2: Mixed cashier basket and combined receipt

**Files:**
- Modify: `assets/js/admin.js`
- Test: `tests/admin.test.js`

**Interfaces:**
- Consumes `checkoutMixedCashierSale` from Task 1.
- Product and service items share `cashierCart`; service items still require a member before checkout.

- [ ] Update the cashier test to add one F&B item and one service item, verify both remain in the cart, and assert one combined checkout request.
- [ ] Run `node --test tests/admin.test.js` and confirm the mixed-basket assertion fails.
- [ ] Remove only the cross-category rejection checks, keep stock limits and the one-Gym-offer rule, submit both item arrays in one call, and render both returned sales in the receipt confirmation.
- [ ] Run `node --test tests/admin.test.js`.

### Task 3: Wide report preview dialog

**Files:**
- Modify: `admin/dashboard.html`
- Modify: `assets/js/admin.js`
- Modify: `assets/css/admin.css`
- Test: `tests/admin.test.js`

- [ ] Update report preview tests to assert the report is rendered inside the new dialog and that the dialog opens; retain assertions that preview does not invoke downloads or printing.
- [ ] Run the focused report preview tests and confirm they fail before implementation.
- [ ] Add an accessible Bootstrap XL report modal, move generated preview markup into its body on “Tampilkan laporan”, and open it through Bootstrap with a fallback consistent with existing modal behavior.
- [ ] Add dialog sizing and internal scrolling styles without changing export buttons or report period controls.
- [ ] Run `node --test tests/admin.test.js`.

### Task 4: Horizontal scrolling for admin tables

**Files:**
- Modify: `assets/css/admin.css`
- Test: `tests/admin.test.js`

- [ ] Add a focused assertion that admin, report, and financial table wrappers all receive horizontal overflow handling at desktop widths.
- [ ] Run the focused test and confirm it fails before the CSS change.
- [ ] Ensure all admin table/report wrappers constrain width and scroll horizontally when contents exceed it; preserve the existing mobile card layout for `.admin-table`.
- [ ] Run `node --test tests/admin.test.js`.

### Task 5: Member photo column and private ID handling

**Files:**
- Modify: `assets/js/admin.js`
- Modify: `assets/css/admin.css`
- Test: `tests/admin.test.js`

- [ ] Add tests for a photo column before the member name, initials fallback, signed-URL hydration, and an attendance row where the ID remains searchable but is absent from the visible cells/headers.
- [ ] Run the focused member/admin tests and confirm the new assertions fail.
- [ ] Render lazy member photo thumbnails and fallback initials, hydrate only rows with a photo path through `createMemberProfileImageUrl`, and ignore stale asynchronous responses after rerender.
- [ ] Remove the visible attendance ID header/cell and update the empty-row column span while keeping the ID in `data-search`.
- [ ] Add compact photo-thumbnail styles consistent with the existing admin design.
- [ ] Run `node --test tests/admin.test.js`.

### Final Verification

- [ ] Run `node --test` and report the full result.
- [ ] Inspect `git diff --check` and the scoped diff; do not revert or stage unrelated working-tree changes.