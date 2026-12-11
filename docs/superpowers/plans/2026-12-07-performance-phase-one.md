# Performance Phase One Implementation Plan

> **For agentic workers:** Native execution in the current session. Steps use checkbox syntax for tracking.

**Goal:** Improve initial admin feedback and reduce avoidable work while retaining the current Supabase-backed static app.

**Architecture:** Keep HTML/CSS/vanilla JavaScript and Supabase. Render only the active module, show an accessible loading placeholder during initial data fetch, debounce local table filtering, coalesce concurrent workspace loads, project only consumed database columns, and load optional vendor scripts on demand.

**Tech Stack:** HTML, CSS, browser JavaScript, Supabase JS, Node.js test runner, Vercel static headers.

**Spec:** [2026-12-07-performance-phase-one-design.md](../specs/2026-12-07-performance-phase-one-design.md)

## Global Constraints
- Supabase remains the source of truth; no operational data falls back to browser storage.
- Preserve RLS, existing API/RPC contracts, and admin role gates.
- Do not truncate results or add indexes without query-plan evidence.
- Keep optional vendor libraries available when their feature is invoked.

## Review Focus
- Slow or failed workspace request: loading state clears and the existing retry/error state remains visible.
- Concurrent refreshes: only one workspace request is in flight.
- Table search while typing: final filter result is correct after debounce.
- Optional vendor script load failure: feature reports an actionable error and can be retried.
- Database projection: every mapped field remains present; no query uses `select('*')` for the workspace.

---

### Task 1: Narrow Supabase Workspace Payload

**Files:** `assets/js/data-access.js`, `tests/supabase/admin-flow.test.js`

- [ ] Assert each workspace query uses its explicit consumed-column projection.
- [ ] Run `node --test tests/supabase/admin-flow.test.js` and confirm the projection assertion fails.
- [ ] Implement per-table column lists and keep all 15 independent reads in `Promise.all`.
- [ ] Run the focused test.

### Task 2: Responsive Admin Rendering

**Files:** `assets/js/admin.js`, `assets/css/admin.css`, `tests/admin.test.js`

- [ ] Test initial skeleton visibility before the delayed workspace promise resolves.
- [ ] Test hidden modules are not rendered during initial load and active module is rendered after load.
- [ ] Test concurrent workspace reloads share the same in-flight promise.
- [ ] Add skeleton/busy state, active-module rendering, reload coalescing, and debounced table filtering.
- [ ] Run focused admin tests.

### Task 3: Defer Optional Admin Libraries

**Files:** `admin/dashboard.html`, `admin/index.html`, `assets/js/admin.js`, `tests/admin.test.js`

- [ ] Test optional libraries are requested only when the matching feature is invoked.
- [ ] Load QR scanner, QR generator, and JSZip on demand with retryable failures.
- [ ] Run focused admin tests and verify login/dashboard HTML no longer eagerly references those libraries.

### Task 4: Static Asset Delivery

**Files:** `index.html`, `admin/index.html`, `admin/dashboard.html`, member page HTML files, `assets/css/style.css`, `vercel.json`, font assets/license, tests.

- [ ] Verify the chosen font assets and license before copying them locally.
- [ ] Replace remote font CSS with self-hosted WOFF2 files and add conservative cache headers for static assets.
- [ ] Re-run browser resource timing and the full test suite; report production-only items as unverified.
