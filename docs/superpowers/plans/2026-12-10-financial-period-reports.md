# Periode dan Laporan Keuangan Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add per-report daily/weekly/monthly filters to all ten report types and produce a printable financial statement matching the user's example.

**Architecture:** Keep `buildReport(type, filters, source)` as the report data entry point, adding a shared Jakarta-local period range and a financial statement payload. The report cards select period mode independently; preview and existing PDF/print, DOC, and CSV actions all consume the same filtered report.

**Tech Stack:** Browser JavaScript, existing admin CSS, Node.js built-in test runner.

**Spec:** `docs/superpowers/specs/2026-12-10-financial-period-reports-design.md`

## Global Constraints

- Each report card has its own harian, mingguan, or bulanan selection.
- Mingguan means Senin sampai Minggu, using the selected date as an anchor.
- Use `Asia/Jakarta` for business dates and printed timestamps.
- Only completed sales/services count as income.
- Daily/weekly payroll reports filter paid records by `paidAt`; monthly payroll reports filter by payroll period and include unpaid rows.
- Employee/member data reports filter by their join/creation date.
- Keep PDF/print, DOC, and CSV as separate actions, all using the selected period.
- Preserve existing behavior when callers omit the new period mode (`date` remains daily; `month` remains monthly).
- Preserve unrelated dirty worktree changes; do not stage or commit files.

## Review Focus

- A week crossing month/year boundaries must include the complete Monday-Sunday range and no adjacent dates; cover in Task 1.
- Employees and members without optional join-date fields must still use their normalized creation date rather than disappearing; cover in Task 1.
- Daily/weekly payroll must exclude unpaid records while monthly payroll retains them; cover in Task 1.
- Financial totals must not count pending/rejected sales or count paid payroll twice as both operations and salary; cover in Task 3.
- User-controlled descriptions, employee names, and gym settings must remain escaped in finance preview and printed/document output; cover in Task 3.

---

### Task 1: Shared Period Filtering for Every Report

**Files:**
- Modify: `assets/js/admin.js`
- Test: `tests/admin.test.js`

**Interfaces:**
- Consumes: `buildReport(type, filters, source)` and normalized admin workspace records.
- Produces: an internal period resolver returning `{ type, startDate, endDate, label }` for `daily`, `weekly`, or `monthly`; `buildReport` returns `periodType` and `periodLabel` alongside its existing `title`, `period`, `columns`, and `rows`.

- [ ] **Step 1: Add failing period-range tests**

Add tests that verify daily selection matches one Jakarta date; weekly selection covers Monday through Sunday across a month/year boundary; and monthly selection covers the selected calendar month. Use report types with dated rows, including `absen-pegawai`, `transaksi`, and `pencairan-akhir`.

- [ ] **Step 2: Run the focused tests and verify failure**

Run: `node --test tests/admin.test.js`
Expected: New assertions fail because report filters accept only one date or month.

- [ ] **Step 3: Add the shared period resolver**

In `assets/js/admin.js`, resolve `filters.periodType` plus `filters.date`/`filters.month` into `{ type, startDate, endDate, label }`. Keep existing callers compatible: a `month` filter with no mode resolves monthly; a `date` filter with no mode resolves daily. Format labels in Indonesian and calculate calendar boundaries from Jakarta business dates.

- [ ] **Step 4: Apply the period range to all ten report types**

Use the resolver for attendance, transaction, finance, payroll, payout, and overall-report activity rows. Filter employee/member snapshots by `joinDate` or their normalized `createdAt`/`created_at` value. For `gaji`, daily/weekly modes include only paid rows whose `paidAt` is in range; monthly mode filters `period` and retains paid and unpaid rows. Set `periodType` and `periodLabel` on each result while preserving its raw `period` value for compatibility.

- [ ] **Step 5: Add missing-date and payroll-boundary regression coverage**

Assert normalized creation-date fallback for employees/members with no explicit join date, plus paid/unpaid behavior in daily, weekly, and monthly salary reports.

- [ ] **Step 6: Run report tests**

Run: `node --test tests/admin.test.js`
Expected: PASS, including existing daily and monthly report tests.

### Task 2: Independent Period Controls on All Report Cards

**Files:**
- Modify: `assets/js/admin.js`
- Modify: `assets/css/admin.css`
- Test: `tests/admin.test.js`

**Interfaces:**
- Consumes: Task 1 period filtering through `buildReport`.
- Produces: each `[data-report-card]` has a `[data-report-period-type]` selector and `[data-report-date]` input. Report actions pass `{ periodType, date }` or `{ periodType, month }` to `buildReport`.

- [ ] **Step 1: Add failing report-card controls tests**

Extend the report-card test to assert all ten cards render harian/mingguan/bulanan choices and the date input mode corresponds to the selected period. Verify that each card's actions read that card's values independently.

- [ ] **Step 2: Run the focused UI tests and verify failure**

Run: `node --test tests/admin.test.js`
Expected: New assertions fail because the cards currently expose only a date input, or a month input for payroll.

- [ ] **Step 3: Render per-card period selectors and matching inputs**

Update `reportsMarkup` in `assets/js/admin.js`. Render a period-mode selector for every card; use a date input for daily/weekly and a month input for monthly. Default finance to monthly and other reports to daily. Keep payout record creation's own `type=date` field separate from the report filter so selecting a monthly report never submits a partial month as `payout_date`.

- [ ] **Step 4: Wire period changes and report actions**

Add a delegated change handler that switches the card's date/month input without changing other cards. Update preview, print, DOC, and CSV action handling to pass that card's period mode and value to `buildReport`; keep the payout form's manual record date independent.

- [ ] **Step 5: Style controls and narrow layouts**

Add minimal responsive styling for the added period selector and paired date/month control, following existing `.admin-report-card` and field styles.

- [ ] **Step 6: Verify independent controls and export filters**

Run: `node --test tests/admin.test.js`
Expected: PASS; every report card exposes all three modes, changing one card does not alter another, and report actions retain the selected card period.

### Task 3: Financial Statement Preview and Exports

**Files:**
- Modify: `assets/js/admin.js`
- Modify: `assets/css/admin.css`
- Test: `tests/admin.test.js`

**Interfaces:**
- Consumes: Task 1 period range and Task 2 per-card filters.
- Produces: `buildReport('keuangan', filters, source).finance` with gym name/address, localized print timestamp and admin identity, grouped paid income, dated expenses, paid payroll, tax/discount amount, and totals for income, expenses, payroll, and net profit. Existing `rows` remain a flat export dataset.

- [ ] **Step 1: Add failing financial statement tests**

Add report tests for grouped paid service/product income, zero tax/discount when no source field exists, expense columns (date, ID, description, category, amount), paid payroll and position, empty-section text, and summary totals. Include pending/rejected transactions and an unpaid payroll row to prove they are excluded from financial totals. Assert net profit equals income minus operational expenses minus paid payroll.

- [ ] **Step 2: Run the focused tests and verify failure**

Run: `node --test tests/admin.test.js`
Expected: New assertions fail because the current finance report returns a generic dated ledger without a statement payload.

- [ ] **Step 3: Build the finance statement payload**

In `buildReport`, return `finance` data for `keuangan`, using only completed service/product transactions and the selected period. Group income by service/product category; keep tax/discount at zero when absent. Include operational expenses with their IDs and categories. Include only paid payroll whose `paidAt` is inside the selected period, separate from operational expenses. Resolve gym name/address from settings and printed-by from the active admin identity; format a Jakarta-local print timestamp. Keep the report's flat `rows` suitable for CSV and include the summary totals.

- [ ] **Step 4: Render the statement in preview, print, and DOC**

Update `reportTable` (or its finance-specific renderer) to show the statement sections: branded header, period and printed metadata, `Pemasukan (Penjualan Lunas)`, `Pengeluaran Operasional`, `Gaji Pegawai`, and `Ringkasan`. Render “Tidak ada data” for empty detail sections and zero totals; show `LABA BERSIH` prominently. Keep the same renderer shared by in-page preview, PDF/print, and DOC.

- [ ] **Step 5: Style and escape the financial statement**

Add report-specific styles for the statement tables, totals, and print layout. Escape all business-provided labels and descriptions using existing `escapeHTML` before inserting markup.

- [ ] **Step 6: Verify financial statement and report exports**

Run: `node --test tests/admin.test.js`
Expected: PASS; preview/print/DOC use the branded statement, CSV includes selected-period details and totals, all empty sections show zeros, and existing report/export tests remain green.
