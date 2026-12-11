# Admin Operations Refinement Design

## Intent

Refine the existing MaxGym demo admin area to match the supplied 3D Gym layout references and the agreed cashier-led membership flow. The interface remains a local prototype; these changes improve the operational workflow without claiming production authentication, persistence, or payment processing.

## Goals

- Rename `Overview` to `Dashboard`, keep the current Total Member, Total Transaksi, Pendapatan Tercatat, and Ringkasan Operasional content, then add KPI cards for Jumlah Petugas, Jumlah Pegawai, Petugas Absensi, and Jumlah Member below the operational summary.
- Use two login roles: `super_admin` and `kasir`. Existing demo accounts map to these roles; `admin@maxgym.id` is Super Admin and `kasir@maxgym.id` is Kasir.
- Super Admin can access every admin module. Kasir can access Dashboard, employee/member attendance and scanner, member records and registration, products, cashier, transactions, QR generation, reports, expenses, and gym settings. Kasir cannot access Data Pegawai, Data Petugas, or payroll.
- Treat Kasir as the attendance operator. Dashboard counts Super Admin + Kasir as Petugas and Kasir accounts as Petugas Absensi.
- Move create/edit data forms in admin modules behind a single “Tambah …” action and modal; editing an existing record also opens the modal. Keep the existing cashier POS workflow intact.
- Add explicit “Tambah Absen” actions for employee and member attendance. Attendance timestamps are captured automatically and cannot be edited in the form. Employee attendance includes a Jabatan column.
- Add a separate Scanner Absensi module with camera selection/live QR scanning, USB scanner input, and manual QR image upload, plus detected identity/status details.
- A decoded scan only identifies the person; attendance is recorded after an explicit “Absen Masuk” or “Absen Pulang” action. Duplicate same-day actions must be handled visibly rather than silently inserted.
- Remove public self-registration. Public member pages show membership/Gym/PT price information. A person asks the cashier to create an account; the account is active for login immediately. Keep approval actions for registrations already in the existing pending queue.
- Add Gym membership pricing to the member-facing experience from the existing tariff source; do not duplicate or alter tariff rules.
- Use the supplied QR categories (Penjaga, Pegawai, Member). Generated QR identities persist and remain valid until edited or deleted.
- Split reports into separate report types with date input and PDF/DOC actions. Use browser print for PDF and a browser-downloadable Word-compatible document for DOC.
- Add Gym name/contact/address settings and display the configured public contact details in member/admin footers.
- Preserve the current edge-to-edge responsive layout on phone, tablet, and desktop.

## Non-goals

- No backend, remote database, production credential security, or payment gateway.
- No direct printer SDK or silent printing.
- No changes to the existing price formulas or membership/PT business rules.
- No fabricated photography or unrelated visual redesign of the member login.

## Anti-goals

- Do not allow the Kasir role to access employee records, staff-account administration, or payroll through hidden routes or direct module selection.
- Do not make membership validity implicit in account creation: cashier-created accounts are immediately login-enabled, while Gym membership status continues to be managed by the existing purchase/approval flows.
- Do not allow an attendance form to backdate or alter its captured timestamp.
- Do not change a QR identity silently; only explicit edit/regenerate or delete changes its persisted code.

## Approaches

1. **One role-aware admin dashboard (chosen):** Keep the current `/admin/` entry and shared sidebar/dashboard, render modules and actions by role, and use modal forms for add/edit. This reuses the already-built modules and avoids duplicating member/cashier behavior.
2. **Separate Super Admin and Kasir dashboards:** Strong separation, but duplicates navigation, responsive shell, and shared member/cashier workflows and creates extra synchronization points.
3. **Separate HTML page per module:** Closest to a traditional multi-page back office but creates more routes, state transitions, and permission guards than this local prototype needs.

The user selected approach 1 because the current modules should be retained and permissioned rather than rebuilt as separate applications.

## Role and access model

- `super_admin`: all modules and actions, including Data Pegawai, Data Petugas, payroll, QR, reports, expenses, and settings.
- `kasir`: Dashboard; Absensi Pegawai; Absensi Member; Scanner Absensi; Data Member and member registration; Data Produk; Kasir; Data Transaksi; Generate QR; Generate Laporan; Pengeluaran; Pengaturan.
- `kasir` cannot access Data Pegawai, Data Petugas, or Gaji Pegawai, including by direct module activation.
- The member login remains separate from `/admin/`; account creation for new members is cashier-only and creates an immediately login-enabled member account.
- Existing pending member registrations and approval actions remain supported.

## UI behavior

- Dashboard retains the existing four operational elements and adds the four requested KPI cards beneath Ringkasan Operasional.
- Employee attendance keeps date filtering and rows, adds role/job title, and opens an add/edit modal. The timestamp is read-only and assigned at save time.
- Employee attendance keeps the existing employee and status fields; valid statuses are Hadir, Sakit, Izin, and Alfa. The employee's Jabatan is displayed from the employee record. For a new row, date/time are captured from the local clock; when editing, those original values remain unchanged.
- Member attendance supports manual member lookup by name, ID, or phone in an add/edit modal. A new row is marked Hadir with date/time captured from the local clock. Editing does not permit changing the original timestamp.
- Data forms are not permanently expanded in module views. Add actions open modals; edits reuse the same modal form. Cashier POS remains unchanged unless a modal is intrinsic to an existing action.
- Scanner Absensi has three supported input modes: live camera, USB QR scanner, and QR image upload. Camera/upload scanning requires the browser's camera/file support and a reachable QR-decoding library.
- QR category cards show totals, generate stable individual codes, and support download-all archives. Changing/removing an identity invalidates its prior active code.
- QR categories are exactly Penjaga, Pegawai, and Member. Code payloads identify one record; role/category and record ID are persisted so a code remains valid until the record/code is explicitly edited or deleted.
- The member-facing price list reads from the existing tariff definitions so the displayed and calculated prices cannot drift.
- Gym profile settings expose only gym identity/contact/address values to the Kasir settings module; staff/account settings remain Super Admin-only.
- Public footers display the configured Gym contact details with safe defaults when none are configured.
- PDF uses the browser print dialog. DOC is downloaded as a Word-compatible document generated client-side; no server-side document generation is implied.
- Report types follow the supplied design: Absen Pegawai, Absen Member, Absen Member PT, Data Pegawai, Data Member, Transaksi, Keuangan, Keseluruhan, and Pencairan - Laporan Akhir (with manually addable rows).

## Data and migration

- Continue using `localStorage` and the existing demo collections.
- Migrate the current demo users idempotently: `USR-004` becomes `super_admin`; `USR-005` becomes `kasir`. Do not reset unrelated user/member/transaction data.
- Seed employee attendance, member attendance, staff, QR identity, and settings data only when absent.
- Use namespaced keys for newly introduced admin-only demo state.
- Preserve the existing tariff data and pending approval queue.
- New cashier-created members receive an active account status and member role immediately, but receive no invented Gym membership dates. Gym status changes only through existing validated transactions.

## Constraints

- Continue HTML5, CSS3, Vanilla JavaScript, Bootstrap 5 CDN, and browser `localStorage`.
- Use `role` checks in both module rendering and action handlers; hiding a menu item alone is insufficient.
- Existing user changes must not be overwritten. At design time, `instruction.md` and `layanan.html` have unrelated working-tree modifications; implementation must inspect and preserve them.
- Maintain full width (`100%`) and no viewport-edge gaps at all breakpoints.
- Keep accessible focus management, labels, dialog semantics, and keyboard dismissal for all modals.

## Builder decisions

- Use native Bootstrap modals already available in the project for CRUD forms and attendance forms.
- Use a client-side QR scanner library loaded via CDN, with explicit failure messages if it is unavailable; do not report a scan as successful without decoding a payload.
- For report downloads, use client-side print and document generation; clearly name outputs and include selected date ranges.
- Build the report list above as separate cards, each with its own date input and PDF/DOC actions. Pencairan - Laporan Akhir has month selection, manual Nama/Jumlah rows, and its own PDF/DOC actions.
- The plan should split the work into independently testable groups: roles/routing, cashier registration/member pricing, attendance/scanner, CRUD modals/dashboard, QR/reports/settings/footer, and verification.
