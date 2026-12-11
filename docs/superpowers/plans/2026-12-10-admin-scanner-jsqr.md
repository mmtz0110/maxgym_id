# Admin Scanner jsQR Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Decode admin attendance camera frames with jsQR and send one QR payload into the existing attendance flow.

**Architecture:** Load jsQR 1.4.0 before the admin entry script. Use `getUserMedia` for the camera stream, a runtime video element in the existing preview, and an in-memory canvas for jsQR frame decoding. Preserve the attendance controls and keep the existing HTML5 QR image-upload flow.

**Tech Stack:** HTML, CSS, Vanilla JavaScript, Bootstrap, jsQR 1.4.0 CDN, Node.js tests.

**Spec:** [2026-12-10-admin-scanner-jsqr-design.md](../specs/2026-12-10-admin-scanner-jsqr-design.md)

## Global Constraints

- Load jsQR 1.4.0 from jsDelivr before `assets/js/admin.js`.
- Render the active camera stream in the existing scanner preview and decode frames with a hidden in-memory canvas.
- Start the `requestAnimationFrame` loop when video playback has enough data.
- Stop the loop after a valid QR and cancel any pending frame when the camera is stopped.
- Preserve attendance actions, current scanner controls, and Bootstrap styling.
- Keep static QR image upload using its existing decoder.
- If jsQR fails to load, camera scanning reports an explicit error; the USB scanner remains usable.

## Review Focus

- jsQR CDN failure must leave USB scanning usable and report camera failure; test missing `jsQR`.
- Permission denial or an invalid camera selection must not leave a stream or frame loop running; test camera-start failures.
- Frames must not be decoded before `HAVE_ENOUGH_DATA`, and the loop must resume after video readiness; test ready-state gating.
- A QR visible across multiple frames must invoke attendance once; test the lock behavior.
- Stop and restart must cancel the prior animation frame and stop the old stream; test cleanup and restart.

---

### Task 1: Decode camera frames with jsQR

**Files:**
- Modify: `admin/dashboard.html`
- Modify: `assets/js/admin.js`
- Test: `tests/admin.test.js`

**Interfaces:**
- `enumerateAttendanceCameras(container)` lists `videoinput` devices using `navigator.mediaDevices.enumerateDevices()`.
- `startAttendanceCamera(container, onScan)` requests the selected device with `getUserMedia`, starts video playback, and schedules frame reading.
- `stopActiveAttendanceCamera(container)` cancels the pending animation frame, stops every stream track, clears the video stream, and restores the existing controls.
- The frame reader uses a hidden canvas 2D context with `{ willReadFrequently: true }`, gates on `video.readyState === video.HAVE_ENOUGH_DATA`, and calls `root.jsQR(data, width, height, { inversionAttempts: "dontInvert" })`.
- On `code && code.data`, set `isScanning = false` and call `onScan(container, code.data, { fromCamera: true })` once.

- [x] **Step 1: Write failing camera-decoding tests**

Add tests that verify the jsQR script is ordered before `assets/js/admin.js`; camera enumeration uses media devices; frames are gated on video readiness; canvas pixel data and the exact `dontInvert` option are passed to jsQR; a valid QR is forwarded only once; missing jsQR and camera permission errors show explicit feedback; and camera stop cancels RAF and stops tracks.

- [x] **Step 2: Run focused tests and verify failure**

Run: `node --test tests/admin.test.js`

Expected: FAIL because the page and scanner still rely on `Html5Qrcode` for live camera frames.

- [x] **Step 3: Implement jsQR camera decoding**

Add the requested deferred jsQR CDN script before the deferred admin entry script. Preserve the scanner preview and controls, create a video element at runtime, enumerate cameras through `navigator.mediaDevices`, and use `getUserMedia` for the selected camera. Create the hidden canvas and context in memory. Start a single RAF loop when video playback has enough data; forward one valid payload to the existing attendance callback and disarm the loop. On stop, cancel RAF, stop stream tracks, and clear the video source. Keep `Html5Qrcode` available only for image-file QR upload.

- [x] **Step 4: Run focused tests and verify success**

Run: `node --test tests/admin.test.js`

Expected: PASS for script order, readiness gating, decode options, one-shot scans, error states, stop cleanup, and unchanged USB/image-upload behavior.

- [ ] **Step 5: Verify the browser flow**

  Real camera/browser verification is unavailable in this environment. Focused tests cover the scanner behavior; real device permission, CDN availability, and QR scanning remain unverified.

Run the app and exercise camera list, camera start, successful QR scan, camera stop, restart, permission or missing-library error, USB scanning, and image QR upload. Verify camera video remains inside the existing preview, no Bootstrap styles change, and no console errors occur.

- [x] **Step 6: Check the final diff**

Run: `git diff --check`

Expected: no whitespace errors or unrelated edits.
