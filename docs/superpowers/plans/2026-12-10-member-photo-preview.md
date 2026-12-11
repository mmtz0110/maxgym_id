# Member Photo Preview Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Preview a selected member photo in both registration and edit forms before it is uploaded.

**Architecture:** Add an accessible preview image next to each member photo picker and a shared admin helper that creates object URLs on selection and revokes them when replaced, cleared, reset, or the modal closes. Keep image conversion and upload in the existing form-submit handlers.

**Tech Stack:** HTML, Vanilla JavaScript, Node.js built-in test runner.

**Spec:** `docs/superpowers/specs/2026-12-10-member-photo-preview-design.md`

## Global Constraints

- Preview only image files selected for this member form; do not upload automatically on file selection.
- Do not alter registration/edit photo persistence behavior or show public URLs.
- Keep accessible text and image alternatives; handle cleared or invalid selections without retaining a stale preview.

## Review Focus

- Replacing or clearing a selected file must revoke the previous URL and never leave a stale image visible; test changes and clearing.
- Resetting or closing either form must revoke the active URL and clear preview state; test both registration and edit lifecycle.
- A failed/invalid selection must not show the previous file's preview; test invalid file selection after a valid selection.
- Preview must not upload early or alter form submission payloads; assert upload calls remain tied to submit.
- The image is meaningful content and needs alt text; assert accessible preview markup on both forms.

---

### Task 1: Add member photo previews

**Files:**
- Modify: `admin/dashboard.html`
- Modify: `assets/js/admin.js`
- Test: `tests/admin.test.js`

**Interfaces:**
- Registration picker: `#create-member-profile-image`.
- Edit picker: `#edit-member-profile-image`, rendered only in the member edit modal.
- Add one shared preview lifecycle helper in `assets/js/admin.js`; it creates a preview for a selected image and releases its active object URL on replace, clear, reset, or modal close.

- [x] **Step 1: Write failing preview tests**

Test that both forms render an initially hidden accessible image preview, selection displays an object URL, replacing/clearing selection revokes the prior URL and updates visibility, and reset/close releases any active URL. Assert that selecting a file alone does not call upload.

- [x] **Step 2: Run focused tests and verify failure**

Run: `node --test tests/admin.test.js`

Expected: FAIL because the member forms currently have no preview element or selection lifecycle.

- [x] **Step 3: Implement shared preview lifecycle**

Use `URL.createObjectURL(file)` when an image is selected. Revoke the prior URL before replacing it and revoke the current URL on clear, form reset, or modal close. Clear the preview before validating each new selection so a rejected selection cannot leave a stale image visible.

- [x] **Step 4: Add accessible preview elements to both forms**

Add a hidden `<img>` with descriptive `alt` text beside the registration picker in `admin/dashboard.html` and to the member edit picker markup in `assets/js/admin.js`. Bind both to the shared selection lifecycle without changing submit/upload behavior.

- [x] **Step 5: Run focused and complete tests**

Run: `node --test tests/admin.test.js`

Expected: PASS for registration/edit preview and cleanup behavior.

Run: `node --test`

Expected: all tests pass.

- [x] **Step 6: Check patch formatting**

Run: `git diff --check`

Expected: no whitespace errors.
