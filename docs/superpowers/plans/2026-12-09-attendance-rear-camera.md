# Attendance Rear Camera Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Prefer the device's rear camera for QR attendance scanning while retaining manual selection and an optional preview mirror.

**Architecture:** Reorder the enumerated cameras before building the existing camera dropdown. Match rear-facing hints from camera labels case-insensitively; retain current list order when no rear-facing label is available. A checkbox toggles a CSS mirror class on the preview only; scanner startup and QR decoding continue using the same camera stream and selected camera ID.

**Tech Stack:** Browser JavaScript, html5-qrcode (existing CDN dependency), Node.js built-in test runner.

**Spec:** [2026-12-09-attendance-rear-camera-design.md](../specs/2026-12-09-attendance-rear-camera-design.md)

## Global Constraints

- Do not add camera or scanner dependencies.
- Keep manual camera selection and all existing scan/attendance behavior.
- Mirror the preview only, with the toggle off initially; do not transform or replace the stream used by QR decoding.
- Retain the original first camera as fallback if no rear-facing label is recognized.
- Do not stage or commit changes because this checkout contains pre-existing user edits in overlapping files.

## Review Focus

- Rear-facing label detection must be case-insensitive and recognize `back`, `rear`, `environment`, and `belakang`; test varied casing and each hint.
- Front camera remains available after camera reordering; assert all devices remain represented in the dropdown.
- No rear-facing camera label must preserve the original first camera; test a front-only or generic-label list.
- Empty camera lists must keep the selector and start button disabled; test the no-camera state.
- Camera startup must still receive the selected camera ID, not a hard-coded rear label; retain/assert the existing `scanner.start()` test.
- Mirror toggling must only add/remove the preview class and leave the selected camera ID unchanged; test the initial off state and both toggle states.

---

### Task 1: Prioritizing rear-facing cameras

**Files:**
- Modify: `assets/js/admin.js` (`attendanceScannerMarkup`, `enumerateAttendanceCameras`, scanner event handling)
- Modify: `assets/css/admin.css` (preview mirror class)
- Test: `tests/admin.test.js`

**Interfaces:**
- Consumes: `Html5Qrcode.getCameras()` returns camera objects with `id` and `label`.
- Produces: the existing `[data-scanner-camera-select]` options ordered rear-facing first when labels identify one, otherwise in their original order; a visible mirror checkbox toggles only the preview class and defaults off; selected option remains the camera ID consumed by `startAttendanceCamera()`.

- [x] **Step 1: Write failing camera ordering and preview-mirror tests**

  Add a test that initializes the scanner module with a fake `Html5Qrcode.getCameras()` and a select stub that records appended options. Assert that camera labels containing `back`, `rear`, `environment`, or `belakang` (case-insensitive) become the first option, every camera remains selectable, and generic labels preserve original order. Test an empty list disables camera start. Test the checkbox is off initially and toggles only the preview mirror class on and off.

- [x] **Step 2: Run focused tests and verify failure**

  Run: `node --test --test-name-pattern='rear camera is prioritized|camera list without rear label|no cameras available|scanner preview mirror' tests/admin.test.js`
  Expected: FAIL because `enumerateAttendanceCameras()` currently appends devices in original order.

- [x] **Step 3: Prioritize rear-facing devices and add preview mirror toggle**

  In `enumerateAttendanceCameras()`, put labeled rear-facing cameras before other cameras, preserving relative order within both groups. If there are no matches, preserve the original list. Continue setting each option value to its device ID and preserve current empty-list/error behavior. Add a visible, keyboard-operable checkbox with an accessible label and default-off state. Toggle a class on `.admin-scanner-camera` and use CSS `transform: scaleX(-1)` on its displayed video only; leave `scanner.start()` and decoder callbacks untouched.

- [x] **Step 4: Run focused and complete tests**

  Run: `node --test --test-name-pattern='rear camera is prioritized|camera list without rear label|no cameras available|scanner preview mirror' tests/admin.test.js`
  Expected: PASS for camera priority, fallback ordering, empty-list controls, and preview toggle behavior.

  Run: `node --test`
  Expected: complete suite exits successfully, including the existing selected-camera startup test.

- [x] **Step 5: Verify the browser and document device limits**

  Verify the camera selector shows rear-facing options first while retaining all devices. If a physical camera or valid admin session is unavailable, state that actual QR decoding on device remains unverified; do not bypass authentication.
