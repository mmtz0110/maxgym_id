# Design: Gym services in the product catalog

## Intent

Let staff add and edit Gym/PT services in a popup like other admin forms, and store those service records in the same `public.products` catalog as F&B with a distinct `Layanan Gym` category.

## Goals

- Keep physical products and Gym/PT services in one product catalog.
- Give service entries a clear type/category and retain their duration, membership effect, and PT bonus data.
- Use a popup for adding and editing service entries.
- Keep service checkout on its service-specific database path; do not require or decrement F&B stock.
- Preserve existing service-offering and service-sale history when migrating the catalog.

## Non-goals

- Change the established color palette or admin navigation.
- Change payment methods or membership entitlement rules.
- Seed sample catalog or transaction data.

## Approaches

1. Keep `service_offerings` as the editable catalog and only move its editor into a popup. This is the least invasive option, but does not meet the request to store services in `products`.
2. Store services as typed rows in `products` with category `Layanan Gym`, retain service-specific metadata, and keep the service checkout RPC separate from F&B stock checkout. **Selected**, because it gives the requested shared catalog without treating services as inventory.

## Design

- Extend `products` with an item type and nullable service metadata (service kind, duration value/unit, member effect, and PT Gym-bonus months). Existing F&B rows default to physical products and keep their current stock behavior.
- Add an idempotent migration that backfills existing `service_offerings` into product rows, records a unique source-offering link to prevent duplicate imports, and leaves the old rows/tables available to existing `service_sales` references.
- Add a service-product checkout path that receives product IDs, validates active service entries and stored prices/durations in the database, and applies the existing membership entitlement rules without changing stock. Snapshot service details to `service_sale_items` so historical sales remain stable.
- In Data Produk, show both physical products and service products from `products`. Provide a dedicated “Tambah Layanan Gym” action that opens a modal in the existing admin modal style; support editing and status changes there. Keep stock fields hidden for services and service fields hidden for F&B products.
- Update Supabase workspace mapping, cashier filters/cart routing, transaction history, reports, and dashboard revenue to consume the shared product catalog while retaining legacy service records.
- Do not delete the old service tables or historical sales in this change.

## Constraints and open implementation details

- Product checkout must continue to reject insufficient stock and only accept physical product rows.
- Service checkout must continue to enforce an active member, the existing service payment methods, and current Gym/PT entitlement rules.
- Migration/backfill must be safe to run against databases where the service catalog is empty or already populated.
- Preserve current database records; no operational data is created by the application change.

## Approval

Approved by the user before creating the implementation plan or changing application code.
