# Admin Scanner jsQR Design

## Intent

Make the admin attendance camera decode QR codes with jsQR and pass the decoded text to the existing attendance flow. This follows the user's choice to use jsQR as the camera's only decoder.

## Goals

- Load jsQR 1.4.0 from jsDelivr before `assets/js/admin.js`.
- Render the active camera stream in the existing scanner preview and decode frames with a hidden in-memory canvas.
- Start the `requestAnimationFrame` loop when video playback has enough data.
- Stop the loop after a valid QR and cancel any pending frame when the camera is stopped.
- Preserve attendance actions, current scanner controls, and Bootstrap styling.

## Non-goals

- Changing attendance payload format or attendance business rules.
- Restyling Bootstrap or replacing the USB scanner.
- Removing the existing HTML5 QR image-upload behavior.

## Approaches

1. **Use jsQR for camera frames (selected):** use `getUserMedia` to render the selected camera into a video element, then feed canvas `ImageData` to jsQR. This avoids duplicate camera decoders and lets the app own stream and animation-frame cleanup.
2. **Keep Html5Qrcode:** preserve the existing library's camera decoder. This would not fulfill the explicit jsQR request and would make a second decoder loop redundant.

## Design and behavior

- Keep the existing scanner preview container and controls; create or attach the video element without changing Bootstrap styles.
- Enumerate available cameras through `navigator.mediaDevices`, request the selected device on start, and release its tracks on stop.
- Use a hidden canvas created in memory with a `2d` context configured with `willReadFrequently: true`.
- Each animation frame checks `video.readyState === video.HAVE_ENOUGH_DATA`, draws the video frame, and calls `jsQR(imageData.data, imageData.width, imageData.height, { inversionAttempts: "dontInvert" })`.
- On `code && code.data`, disarm further reads and pass the decoded text once into the existing attendance scan callback.
- Keep static QR image upload using its existing decoder.

## Constraints and calls

- Camera permission requires a secure browser context and an available camera.
- If jsQR fails to load, camera scanning reports an explicit error; the USB scanner remains usable.
- The frame loop is canceled and the media stream tracks are stopped through the camera stop lifecycle.
- Existing scanner layout and Bootstrap styles remain unchanged.
