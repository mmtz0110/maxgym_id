# 3DGYM Member Purchases, Receipts, and Reports

## Intent

Rename the website's visible brand to 3DGYM and support a complete member purchase and payment-verification flow for gym services and products sold at the gym. Give staff consistent 58 mm receipts and let users inspect generated reports in the website before choosing an export.

## Goals

- Replace visible MAXGYM/MaxGym brand text in public and admin pages, dynamic interface copy, and receipt defaults with `3DGYM`. Keep internal API names, database identifiers, email addresses, and existing QR attendance payloads unchanged.
- Show products created by staff in a member-facing Products page, including price and available stock.
- Allow members to order products for pickup at the gym. Product orders use the existing `sales`/`sale_items` records, wait for cashier approval, and decrement inventory only when approved. Rejecting an order does not change stock.
- Support cash paid at the gym and transfer by QR for member purchases. Non-cash member purchases (products, membership, and PT) show a manually replaceable static QR asset and require a real payment-proof upload that authorized staff can view.
- Keep the proof in private storage. A member can upload only to their own storage path; staff can access proofs for verification. Do not treat an uploaded filename as a viewable proof.
- Only successful transactions have receipts. Members can see responsive, mobile-width digital receipts in transaction history only for their non-cash service/product purchases, without a print action. Staff can print separate 58 mm receipts for all successful cash and non-cash service and product transactions.
- Show generated reports in the website rather than starting a download/print immediately. Keep PDF/print, DOC, and CSV as separate, explicit export actions.
- Include service and cashier product transactions in the transaction report with columns: code, type, buyer, date, item, quantity, total, status. Use one row per item; each product row's total is the item subtotal, and each service row is one service item.
- Keep finance reports daily with approved service income, approved product-sale income, dated expenses, and salary expenses on their actual paid date. Add an exportable monthly payroll report containing all records in the chosen month, with paid/unpaid status, base, bonus, and total.

## Non-goals

- No online delivery, shipping, or address collection; products are ordered online for pickup at the gym.
- No payment-provider integration, automated payment confirmation, or automatic QRIS/bank reconciliation. Cashier approval remains the confirmation step.
- No admin UI for changing the payment QR; the QR is a static asset the operator replaces manually.
- No changes to payroll entry, existing staff product catalog management, or attendance QR format.

## Constraints

- Existing member service payments are transfer or cash; product checkout uses the same methods.
- Existing service transaction status values are `menunggu`, `disetujui`, and `ditolak`; cashier product sales are currently immediately `Selesai`. The implementation must preserve old completed sales while supporting pending/reviewed member orders.
- Product and sale data are protected by Supabase RLS. Members must never see another member's orders, proof files, or sale items.
- Storage for transfer proof must be private and use authenticated, role-aware policies; do not make proofs publicly readable.
- Product availability is checked and inventory is decremented under a database transaction/row lock at approval, so concurrent approvals cannot oversell stock.
- The worktree contains pre-existing user changes. Preserve them; do not stage or commit changes without a separate request.

## Approaches

### Member product placement

1. **Separate Products page (selected):** Add a dedicated member page and a way to reach it from the member navigation/home. It gives catalog, cart, payment, and pickup messaging a clear space separate from Gym/PT subscriptions.
2. **Products tab within Services:** Keeps current navigation unchanged, but mixes product checkout with service-duration and PT flows.

### Product order records

1. **Extend existing `sales` (selected):** Use `sales` and `sale_items` for both cashier sales and pending member orders, with clear status/review/proof fields and approval/rejection RPCs. This keeps reports, member history, and receipts on one source of truth.
2. **Create a separate orders table:** Convert an order into a sale after approval. This isolates the pending process but requires moving/mapping data and handling duplicates between order and sale records.

### Receipts and report interaction

1. **Shared receipt data and in-page report preview (selected):** Use the same receipt data for responsive digital and 58 mm print layouts across service/product types. Render report results in-page and provide separate export controls. This avoids inconsistent receipt content and surprise downloads.
2. **Independent receipt/report paths:** Keep service/product receipts and report exports separate. This does not meet the need for a consistent receipt and in-page review.

## Decisions

- Product orders are for pickup at the gym and require cashier approval.
- Product inventory is deducted only when cashier approval succeeds. If current stock is insufficient at approval, approval fails explicitly and the cashier must reject or resolve the order.
- Member product payment methods are cash at the gym and bank transfer. Transfer displays the static QR asset and requires uploading payment proof.
- The static payment QR asset is a clearly identified placeholder file that the operator can replace without changing code.
- Non-cash membership/PT payments follow the same QR and private-proof upload flow as product orders.
- If a product-transfer order is rejected, delete that order's uploaded proof object from private storage.
- If rejection succeeds in the database but storage deletion fails, keep the order rejected, report the deletion failure clearly, and provide a staff-only retry action. The proof stays private until deletion succeeds.
- Upload proof before creating its transaction. If transaction creation fails, attempt to delete the just-uploaded object; surface both the transaction and cleanup failure if cleanup also fails. Once submitted, a proof cannot be replaced in place; a rejected order requires a new order and new proof.
- Member history may show a digital receipt only for approved non-cash service and product purchases; no print action appears there. Cash member transactions do not show digital receipts to the member.
- Digital receipts use a responsive screen layout that fills the member's available mobile content width, similar to e-wallet/banking transaction details; they are not constrained to 58 mm. Printed receipts use a separate 58 mm print layout.
- Staff receipt actions cover both service transactions and product sales once successful, regardless of payment method.
- Transaction-report product rows contain item-level subtotal in `total`, avoiding repeated full-sale totals. `quantity` is the item's quantity. Service transactions each produce one row with quantity 1 and the service price.
- Every report type is previewed on the page first; PDF/print, DOC, and CSV remain separate actions.
- Finance reports remain daily. Approved service transactions and member orders are recognized on their review/approval date; immediate cashier sales use their creation date; paid payroll is recorded as a daily expense by `paid_at`. The monthly payroll report filters by payroll period.
- Daily report dates use the existing Jakarta-local date convention. The transaction report keeps the existing selected-date filtering by creation date and includes all statuses; only completed transactions count as finance income.
- Approved product orders use the existing cashier-sale success status `Selesai`; pending and rejected product orders use `menunggu` and `ditolak`. Finance and staff receipts treat approved services (`disetujui`) and successful product sales (`Selesai`) as completed.

## Implementation calls

- Add a secure member-visible active-products query without allowing member writes to the product catalog.
- Add a member product order RPC and cashier approve/reject paths using the existing `sales` and `sale_items` tables. Keep price, product name snapshot, status, and inventory decisions server-derived.
- Add database migrations for sale review/proof metadata, review status, stock-safe order/approval functions, and private payment-proof storage policies.
- Upload non-cash proof to private Supabase Storage under a member-owned path, persist the path with the transaction, and provide short-lived signed access only to the member who owns the transaction or authorized staff.
- Ensure rejected-order storage deletion is retryable without changing the already-recorded rejection. Failed create-order cleanup reports the error and does not create a success-shaped order.
- Reuse receipt transaction data across separate responsive digital and 58 mm print layouts.
- Update report data mapping and report controls to support in-page previews, per-item transaction rows, daily paid payroll expenses, and a monthly payroll filter.
- Add tests for branding, RLS/data scoping, stock and approval behavior, proof storage authorization and failure handling, receipt eligibility, item-level reports, in-page previews, and payroll date/month boundaries.
- Appropriate secure-upload limits and accepted file types may be selected during implementation, following existing UI conventions and documenting them next to the upload control.
- Existing code resolves staff permissions through `kasir` and `super_admin` roles; approval and proof access follow those roles and existing Jakarta-local dates.
- When approval fails because stock is no longer available, leave the order pending and display the error so the cashier can reject it explicitly.
