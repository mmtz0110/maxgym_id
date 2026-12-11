# 3DGYM Guest Product Purchases Design

## Intent

Let visitors who do not have a 3DGYM account browse active products and place pickup orders, while keeping the existing member and cashier product flows intact. Keep the product page branded and usable on phones and tablets, and send a receipt to the guest's email after the cashier confirms payment.

## Why

The current product catalog already reads active products from Supabase, but the application startup redirects every unauthenticated visitor before rendering the page. The current product order RPC and payment-proof storage are member-authenticated. Guests therefore need a deliberately scoped public catalog and guest-order path rather than bypassing member authorization.

## Goals

- Make the Products page available to both authenticated members and unauthenticated visitors.
- Read available products from `public.products`; show only products with status `Aktif`.
- Keep member purchases and their private proof flow unchanged.
- Let a guest submit name, email, product IDs, quantities, and either cash or QRIS payment.
- Store guest orders in the existing `sales` and `sale_items` tables. Keep orders pending for cashier review and decrement stock only when approval succeeds.
- Show QRIS for guest QRIS purchases. A cashier confirms payment against the merchant's QRIS records before approving the order. The guest flow does not accept or store an anonymous proof upload.
- Show guest name, email, payment method, order code, and item details in the existing cashier transaction queue.
- Send a receipt email to the guest after the cashier approves the order. Use Resend from a server-side API route; keep API keys and sender configuration in server environment variables, never in browser code.
- Give a clear cashier-visible retry path if receipt delivery fails after the order is approved. A mail failure must not undo the payment approval or inventory update.
- Keep the product page identity visible before asynchronous initialization completes. Use the existing 3DGYM text brand, not a new logo asset.
- Keep all five member bottom-navigation actions in one aligned row at phone and tablet widths. Guest visitors do not see member-only navigation destinations.
- Remove remaining user-visible `MAXGYM` copy on member pages while preserving internal JavaScript API names, database names, and legacy QR attendance payloads.

## Non-goals

- No delivery, shipping, or address collection; guest orders are collected at the gym.
- No automatic QRIS/bank reconciliation. Cashier approval remains the confirmation step.
- No guest payment-proof upload. Cashiers use merchant records to verify QRIS payments.
- No guest account creation, guest order history, or public lookup of an order by email.
- No replacement of the existing cashier product catalog or member ordering/review flow.
- No new logo, illustration, or other visual asset.

## Approaches

### Guest order storage

1. **Extend existing `sales` (selected by the user):** Add guest name/email and receipt-delivery state to sales. Add a narrowly scoped guest-order RPC that accepts only contact details, product IDs, quantities, and an allowed payment method. Reuse cashier review, stock deduction, receipts, and reports.
2. **Create guest-specific order tables:** Isolate anonymous submissions, but duplicate review, stock, report, and receipt paths or add a conversion step to create a sale.

### Guest access and submission

1. **Public read policy plus a constrained database RPC (selected design):** Allow anonymous and authenticated visitors to read only active product fields. Allow anonymous callers to execute a `SECURITY DEFINER` RPC that validates input, loads prices and names from the database, checks stock, and creates a pending sale atomically. Do not grant anonymous table insert/select access to `sales` or `sale_items`.
2. **Server-only checkout API:** Keep all guest submission behind a server endpoint using the Supabase secret key. This avoids an anonymous database RPC but adds a privileged API layer and duplicates transaction validation unless the endpoint calls a database function anyway.

### Receipt email

1. **Resend transactional email from a server route (selected design):** Use a server-only API key and verified sender address. Authenticate cashier-triggered delivery/retry calls, verify the sale is approved, and record delivery state.
2. **Record email without sending it:** Avoids an email provider, but does not fulfill the guest's stated expectation of receiving a receipt.

## Decisions

- The user selected extending existing `sales` rather than creating a separate guest order system.
- Guests may browse without authentication; existing logged-in member behavior and the member bottom navigation remain available to members.
- A guest QRIS order remains pending until staff confirms its payment in the merchant account and approves the order.
- Cash orders remain pending until the cashier confirms payment at pickup and approves the order.
- No anonymous receipt/proof file is uploaded. Only the guest contact email and order details are retained in the sale record.
- Receipt email is sent after cashier approval. The order remains approved if email delivery fails; staff receives an explicit failure state and can retry.
- Resend was proposed because no email sender exists in the project; the user confirmed there is no existing email provider. The project still requires a Resend API key and verified sender configured in server environment before email delivery can work.
- The database remains the source of truth for catalog price, product name, stock, order status, and item subtotals.
- User-visible brand references change to 3DGYM; existing `MAXGYM` attendance QR payload compatibility and internal API identifiers remain unchanged.

## Constraints and Safety

- Anonymous visitors may read only active product catalog fields. They cannot query sales, other orders, member profiles, or payment proofs.
- Guest order creation accepts product IDs and quantities only; never trust browser-supplied prices, names, totals, status, or cashier identity.
- Validate name length, email format/length, allowed payment methods, non-empty item list, quantity bounds, duplicate items, active product status, and current stock server-side/database-side.
- Use row locks in the database function so order creation cannot race against stock changes. Continue to decrement inventory only in cashier approval.
- Do not expose the Supabase secret key or Resend key to client code.
- Restrict email sending/retry to authenticated cashier or super-admin requests and approved guest sales. Do not let a public caller email arbitrary addresses.
- The approved design expects public guest order submissions. Add input bounds and a clear server/database error for invalid requests. Any future rate limit or CAPTCHA is a separate product/security decision, not a reason to grant broad table access.
- Maintain explicit errors for catalog, order, email, and retry failures. Never display a success state when an order or email operation failed.

## Product Experience

- Header: existing 3DGYM text mark and name render directly in the page shell. Member sessions additionally show the profile action.
- Member view: active database catalog, stock-bounded quantity controls, existing member name/session, cash or transfer flow, current member proof upload where applicable, and five aligned navigation links.
- Guest view: same active catalog and cart, followed by visible name/email fields, cash or QRIS choices, and an order-submit action. QRIS reveals the configured QR image and explains that the cashier confirms payment. No member-only profile/navigation links appear.
- Confirmation: show order code, contact email, payment method, and that pickup/payment confirmation is pending. Do not show guest private order data on a later public page.
- Cashier view: distinguish guest orders from member orders and ordinary cashier sales. Show guest name/email, method, code, item quantities, total, pending state, and approve/reject actions. For approved guest orders, show receipt email status and a retry action only when needed.
- Visual direction follows `DESIGN.md`: fixed orange/navy brand palette, Barlow Condensed headings, DM Sans body, ENERGY 2 / RHYTHM 2 / MOTION 1. The navigation fix uses a compact five-column grid with shrinkable tracks and no wrapping; no new visual system or decorative asset is introduced.

## Implementation Boundaries

- Frontend: `produk.html`, `assets/js/app.js`, `assets/js/data-access.js`, and `assets/css/style.css`.
- Staff transaction review and email retry state: `assets/js/admin.js` and `assets/css/admin.css`.
- Database: a new forward-only migration for guest contact/email state and guest order creation; preserve the existing member order RPC and roles.
- Email: a server-only Resend integration under `api/`, using environment variables documented in `.env.example` without committing credentials.
- Tests: app startup/guest route and product UI; Supabase anonymous catalog/RPC and cashier review/RLS; API validation/authorization/email retry; responsive navigation; and visible brand regression tests.
- No dependency or secret will be introduced into frontend code.

## Open Configuration Before Production

- Configure the Resend API key and a verified sender address in the deployment environment.
- Replace the existing placeholder payment QR image with the actual 3DGYM QRIS image before accepting QRIS payment.
- Apply the new database migration after the existing Supabase migrations.
