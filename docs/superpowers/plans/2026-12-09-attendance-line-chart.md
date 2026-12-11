# Attendance Line Chart Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the admin dashboard's two attendance bar charts with responsive, accessible seven-day line charts.

**Architecture:** Reuse the existing `attendanceWeekSeries()` data and replace only `dashboardChartMarkup()` presentation. Use inline SVG for the line and points, with a responsive HTML grid for day/count labels so their text stays readable at mobile widths. Update chart-specific CSS while retaining existing theme tokens.

**Tech Stack:** Browser JavaScript, inline SVG, CSS, Node.js built-in test runner.

**Spec:** [2026-12-09-attendance-line-chart-design.md](../specs/2026-12-09-attendance-line-chart-design.md)

## Global Constraints

- Do not add a charting dependency.
- Preserve the existing seven-day series and summary total.
- Keep both attendance charts readable in light and dark themes and on mobile.
- Do not alter unrelated dashboard charts or data.
- Do not stage or commit changes because this checkout contains pre-existing user edits in overlapping files.

## Review Focus

- All-zero series must place all seven points on a valid baseline and avoid division by zero; test an empty attendance dataset.
- Equal nonzero daily counts must render valid, aligned points; test equal totals across seven days.
- The chart must show seven day labels and corresponding counts in a responsive HTML list with an accessible name and per-day labels.
- The chart must scale within its container on mobile without horizontal overflow; inspect the responsive SVG CSS.
- Theme-specific HTML labels and line colors must remain legible; inspect both light and dark selectors.

---

### Task 1: Rendering dashboard attendance as line charts

**Files:**
- Modify: `assets/js/admin.js` (`dashboardChartMarkup`)
- Modify: `assets/css/admin.css` (dashboard chart styles, responsive and dark theme selectors)
- Test: `tests/admin.test.js`

**Interfaces:**
- Consumes: `attendanceWeekSeries(rows, days)` returns seven `{ date, label, fullLabel, total }` points.
- Produces: `dashboardChartMarkup(rows, options)` returns a chart with one inline SVG, seven plotted points, seven aligned day/count labels in a responsive HTML list, and an accessible name/description.

- [x] **Step 1: Write failing chart tests**

  Add focused tests in `tests/admin.test.js` by rendering the dashboard with `renderAdminModule('overview', { data })`. Assert that each attendance chart contains an SVG line (`polyline` or equivalent), exactly seven data points, seven day labels/counts, and no `.admin-dash-bar` markup. Add cases for no attendance rows and equal daily totals.

- [x] **Step 2: Run focused tests and verify failure**

  Run: `node --test --test-name-pattern='attendance line chart' tests/admin.test.js`
  Expected: FAIL because the current chart renders `.admin-dash-bar` elements instead of SVG.

- [x] **Step 3: Replace chart markup and styles**

  Update `dashboardChartMarkup()` to derive stable SVG coordinates from the seven series values, guard the all-zero case, and emit the SVG plus aligned HTML day/count labels. Replace bar CSS with responsive SVG and label-grid styles and update dark-theme text/line colors; retain the existing orange identity accent and chart summary.

- [x] **Step 4: Run focused and complete tests**

  Run: `node --test --test-name-pattern='attendance line chart' tests/admin.test.js`
  Expected: PASS for zero values, equal values, seven points, and no bar markup.

  Run: `node --test`
  Expected: complete suite exits successfully.

- [x] **Step 5: Review chart rendering across breakpoints/themes**

  Verify the generated markup has one line series per attendance chart, labels remain legible and aligned in both theme styles, and the SVG viewBox fits mobile containers without forcing horizontal scrolling. Record any browser limitation; do not claim camera or unrelated interactions were tested.
