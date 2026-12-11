# Admin Cashier, Reports, and Member Tables Design

## Intent

Make cashier checkout support F&B and gym services in one basket, let staff inspect generated reports in a wide popup, and make admin tables easier to scan on smaller laptop screens while protecting member identifiers and private photos.

## Goals

- Add F&B products and gym services to one cashier basket and submit them through one atomic database operation.
- Preserve existing rules: service purchases require an active member, F&B may be sold to a guest, and a basket cannot contain more than one Gym activation/extension offer.
- Show successful mixed checkout items together in its receipt confirmation while keeping F&B and service sales in their existing data tables.
- Open report previews in a wide, scrollable dialog without changing report calculations or export behavior.
- Give all admin tables horizontal scrolling when their content exceeds the available width.
- Show registered member photos before member names using short-lived signed URLs from the existing private Storage bucket; show initials when no image is available.
- Hide the Member ID column in the member-attendance table while retaining IDs in row search data and attendance operations.

## Approaches

1. **Atomic database wrapper (selected):** add one SECURITY DEFINER RPC that calls the existing product and service checkout RPCs within the same database transaction. This reuses their validation and keeps stock, memberships, and both sale records all-or-nothing.
2. **Two browser requests:** call product and service checkout separately. This can leave a partial sale if the second request fails, so it is not selected.

## Design and Behavior

- Mixed checkout sends product and service item arrays, member ID, and payment method to a new `checkout_mixed_cashier_sale` RPC. Empty categories are allowed, but both cannot be empty. Existing RPCs remain authoritative for validation and mutation.
- When the combined call succeeds, the cashier receipt dialog shows the F&B and service sale details together. The underlying sales remain in `sales` and `service_sales` for compatibility with existing history and reports.
- The report preview action places the selected report title, period, and table in a Bootstrap XL dialog. Dialog content scrolls vertically when needed; individual wide tables scroll horizontally.
- Admin table wrappers expose horizontal scrolling and preserve the existing compact mobile row layout.
- Member rows include a photo column before the name. The browser requests signed URLs only for members with a stored photo path. Missing or failed photos leave a neutral initials fallback and do not block the table.
- The member-attendance table does not render the ID column, but its ID remains in searchable row metadata and is used by attendance handlers.

## Constraints

- Keep the existing vanilla JavaScript, Bootstrap 5, Supabase, and Node test conventions; add no package dependency.
- Keep profile images private and use the existing signed-URL data-access method.
- Preserve unrelated working-tree changes and do not commit changes.