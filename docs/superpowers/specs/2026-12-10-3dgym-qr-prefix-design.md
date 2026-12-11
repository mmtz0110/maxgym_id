# 3DGYM QR Prefix Design

## Intent

Use the current `3DGYM` brand in generated QR payloads across member, employee, and staff QR codes, while keeping already printed `MAXGYM` QR codes usable for attendance.

## Approaches

1. **All QR categories, preserve legacy scans (recommended):** generate and store `3DGYM:<category>:<id>` for all categories; accept both `3DGYM` and `MAXGYM` while scanning; add an idempotent database migration to update existing stored QR payload prefixes without changing QR records or IDs. This gives a consistent display and avoids invalidating printed QR labels.
2. **Members only:** change the prefix only for member QR records while employee and staff codes keep `MAXGYM`; accept both prefixes for scanning. This is narrower but leaves visible QR formats inconsistent.

## Selected scope

The user selected all categories. Generate `3DGYM` payloads for all newly created QR records, preserve old `MAXGYM` parsing for existing printed labels, and update the prefix of existing stored `qr_codes.payload` values in a forward migration.

## Constraints and non-goals

- Keep the payload shape `<BRAND>:<category>:<record ID>` and preserve category names and IDs.
- Do not change attendance business rules, QR identity relationships, or QR rendering.
- Do not delete/recreate QR records or make old printed QR codes stop working.

## Verification

- Tests cover generated payloads for all categories, acceptance of both prefixes, rejection of unrelated prefixes, and the migration's safe prefix-only update.
- Run focused QR/admin and database schema tests, the full `node --test` suite, and `git diff --check`.
