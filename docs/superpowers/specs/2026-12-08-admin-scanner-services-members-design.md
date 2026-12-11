# Admin Scanner, Service Catalog, and Member Operations Design

## Intent

Improve the admin attendance workflow, let staff manage and sell custom Gym/PT services alongside F&B, and allow importing members who do not have portal credentials. Keep Supabase as the data source, retain the current admin palette and sidebar, and keep every operational result tied to real stored data.

## Goals

- Automatically check members, employees, and guards in or out using the current Jakarta business-day record.
- Support webcam QR scanning and handheld QR scanners that emulate a keyboard.
- Keep QR creation recoverable when automatic generation fails.
- Import CSV rows as either login-enabled members or operational members without login credentials.
- Let cashiers configure Gym activation, Gym extension, and PT offers with custom prices and day- or month-based durations.
- Filter the cashier catalog by all items, Gym services, and F&B.
- Persist cashier payment methods as Tunai, QRIS, or Gesek Tunai and show the method and line item in transaction reports.
- Remove backend-provider naming from website copy and use truthful system-oriented success/error messages.

## Non-goals

- No generated email/password values for rows without credentials.
- No member portal login for operational-only records until an account is explicitly linked.
- No automatic discount or arbitrary membership effects from free-form text.
- No single checkout mixing F&B stock items and Gym/PT entitlements.
- No changes to the existing member self-service payment choices or existing QR payload format.
- No palette redesign, fabricated operational data, or unrelated member UX changes.

## Approaches

### Member identity for CSV imports

1. **Add a unified member registry (selected):** Link existing account-backed members to registry records and allow new records with no login profile. Point operational relationships at the stable registry ID. This allows imported records to participate in QR, attendance, memberships, and cashier workflows without inventing credentials.
2. **Require login credentials for every imported row:** This preserves the current Auth/profile model but rejects the requested no-email/no-password case.

### Service catalog and checkout

1. **Keep Gym/PT offers separate from stock products (selected):** Store offers separately and render them with F&B in one filtered cashier catalog. Each category uses its own transaction path, avoiding stock and entitlement mutations in one partial-success checkout.
2. **Unify products and services in `products` and one checkout:** This would simplify catalog storage but would mix inventory and membership effects and expand existing member/guest product-order behavior.

### Attendance scanning

1. **Resolve and record the attendance toggle in one database RPC (selected):** The database reads the Jakarta-day state and writes check-in or check-out atomically.
2. **Read attendance in the browser, then call the existing action RPC:** This uses the current APIs but can act on stale state or race with another scanner.

## Decisions

- Existing account-backed members retain their member IDs when backfilled into the registry; their Auth profile remains linked.
- CSV requires a member name, phone, and birth date. Email and password must either both be supplied or both be empty. A row with neither creates an operational-only member; a row with exactly one credential is rejected with a row-level explanation.
- CSV import previews data and reports per-row outcomes. Successful members receive a QR automatically; a visible create/show action retries QR creation idempotently if needed.
- The scanner handles a camera result once per camera start and then requires an explicit restart. This prevents a repeated camera callback from immediately toggling the same person twice. Handheld scanners submit the scanned payload once when their configured Enter suffix arrives.
- Attendance decisions use Asia/Jakarta. A new Gym membership starts today. An extension starts on the existing expiration date when it is later than today, otherwise today. PT starts today; its Gym bonus follows the current `greatest(expiration_date, today)` rule.
- Offer durations are explicitly stored as a value plus `days` or `months`; existing month-based transactions keep their current meaning.
- Gym/PT checkouts require an active member. PT also requires an active, unexpired Gym membership. Paid cashier service transactions apply their entitlements immediately; member-submitted pending transactions retain their existing approval flow.
- Member-effect text is informational. Structured offer type/duration values determine the actual membership or PT change.
- A cashier checkout contains only F&B items or only service offers. It cannot mix the two transaction paths.
- Cashier methods are exactly Tunai, QRIS, and Gesek Tunai. `gesek_tunai` is stored distinctly. Existing stored payment methods remain valid.
- User-facing success text says “sudah tersimpan di sistem”. Failure messages stay truthful and must not expose the database provider name.
- The current admin palette and persistent sidebar remain unchanged. The scanner layout adapts the supplied reference around that shell.

## Constraints

- The current `user_profiles` table requires an `auth.users` identity and email. Supporting operational-only members therefore needs a separate member record linked optionally to a login profile.
- Existing member IDs, QR payloads, and transaction history must remain valid during migration.
- Membership dates and attendance dates must continue to use Jakarta business time.
- Server/database validation remains authoritative for member eligibility, offer price/duration, attendance state, and payment method.
- CSV passwords, when present, are only used to create the requested login account; they must not be stored in browser persistence or logs.
- Camera, invalid QR, stale member, inactive offer, and partial CSV failures need explicit user-visible outcomes.

## Experience

- Admin keeps the existing sidebar and colors.
- Scanner shows current-day activity, identity/status, webcam preview, USB scanner input, and image upload. Successful scans clearly announce the selected action and resulting time.
- Member import provides a downloadable/header example, preview, row errors, and a final summary. Missing credentials never generate fake values.
- Member rows expose a clear “Buat/Tampilkan QR” action. It creates a missing QR or opens the existing QR for download.
- Product management separates stock-based F&B records and non-stock Gym/PT offers while presenting the requested description/effect information.
- Cashier filters “Semua”, “Layanan Gym”, and “F&B”. Service purchase requires a member; payment selection shows Tunai, QRIS, and Gesek Tunai.
- Transaction history and Laporan Transaksi include the selected method and the actual service/product line.

## Validation

- Migration tests preserve member IDs and existing relationships while allowing a member without a login profile.
- RPC tests cover concurrent/repeated attendance scans, day/month entitlement arithmetic, eligibility, allowed payment methods, and atomic rollback.
- UI/API tests cover webcam duplicate callbacks, HID submission, CSV quoting and credential-pair validation, row-level failures, and retryable QR generation.
- Rendered website copy does not expose backend-provider terminology and never reports a failed operation as saved.
- Run the existing Node test suite and inspect the scanner, catalog, and import UI in a real browser at desktop and mobile widths.
