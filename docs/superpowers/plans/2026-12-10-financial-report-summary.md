# Financial Report Summary Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add period-aware financial performance metrics and payment-method totals to the existing financial statement and its exports.

**Architecture:** Extend the existing `buildReport('keuangan', ...)` finance payload with transaction and expense summary metrics. Render one additional summary block from that payload for preview, print, DOC, and CSV, preserving the existing detailed tables and profit calculation.

**Tech Stack:** JavaScript, Node.js built-in test runner, existing admin CSS and browser print/DOC/CSV export helpers.

**Spec:** `docs/superpowers/specs/2026-12-10-financial-report-summary-design.md`

## Global Constraints

- Keep the existing detailed financial statement and report period controls.
- Count unique transactions, not individual transaction items.
- Keep Tunai, Kartu, Transfer, QRIS, and Gesek Tunai as separate payment-method rows.
- Calculate net profit as income minus operating expenses and paid payroll.
- Do not add a database table or column.
- Keep preview and exports safe for text from gym settings and transaction data.

## Review Focus

- A transaction with multiple item rows must count once and its full revenue must contribute to the method total; test in Task 1.
- Empty periods must show zero counts and averages without division errors; test in Task 1.
- Rejected/pending transactions and unpaid payroll must not affect summary totals; test in Task 1.
- Payment methods with missing or unrecognized values must not silently inflate a named method; test in Task 1.
- The chosen period and method/payment summary must match across preview, print/DOC, and CSV; test in Task 1.

---

### Task 1: Adding Period Performance Summary

**Files:**
- Modify: `assets/js/admin.js` (`buildReport`, `financialStatementMarkup`, report CSV/print/DOC helpers)
- Modify: `assets/css/admin.css` (financial summary layout)
- Test: `tests/admin.test.js`
- Update: `docs/superpowers/specs/2026-12-10-financial-report-summary-design.md` only if an implementation detail changes an approved decision

**Interfaces:**
- Consumes: `buildReport(type, filters, source)` and its existing `finance` payload, plus normalized `serviceTransactions`, `serviceSales`, and `sales` records.
- Produces: `report.finance.performance` containing `transactionCount`, `averageTransaction`, `paymentMethods` (`[{ method, count, amount }]`), `expenseCount`, and `averageExpense`. Extend the payload with period-specific statement title text; retain the existing `finance.totals` and `finance.csvRows` contracts.

- [x] **Step 1: Write failing tests** in `tests/admin.test.js` for unique-transaction counts with multi-item sales, each separate payment method, period filtering, expense averages, excluded pending/rejected/unpaid records, and zero-value empty periods. Add renderer/export assertions for the new summary block and the period-specific heading.

- [x] **Step 2: Run focused tests and verify failure.**

Run: `node --test --test-name-pattern='financial report|finance statement|finance performance summary' tests/admin.test.js`
Expected: FAIL because the performance metrics and summary renderer are not present.

- [x] **Step 3: Extend the finance payload and statement renderer** in `assets/js/admin.js`. Derive distinct transaction counts from parent transaction records in the selected business-date range, aggregate count and amount by the stored payment method, calculate expense count/average using operating-expense records only, and use zero for averages when the denominator is zero. Keep paid payroll excluded from the operating-expense average and included in existing net-profit arithmetic.

- [x] **Step 4: Add the summary block styling** in `assets/css/admin.css`. Keep wide tables contained in their own horizontal scroller on mobile; the page itself must not overflow.

- [x] **Step 5: Use the shared summary renderer and payload in preview, print, DOC, and CSV.** Add assertions that the same selected period, payment totals, and profit summary appear in every export without changing existing report formats for other report types.

- [x] **Step 6: Run tests and browser validation.**

Run: `node --test tests/admin.test.js tests/supabase/admin-flow.test.js`
Expected: all tests pass. Verify the finance preview and exports at daily, weekly, and monthly periods, with desktop and 375px mobile layouts and no console errors.
