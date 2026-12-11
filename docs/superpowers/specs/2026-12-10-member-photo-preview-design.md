# Member Photo Selection Preview

## Intent

Let staff confirm a selected member photo before saving a new member or replacing a photo from the member edit form.

## Design

Show an accessible preview of the newly selected file in both the **Daftarkan Member** and **Ubah Member** forms. The preview is local and temporary; upload/conversion still begins only when the form is submitted. If no replacement file is selected in edit, preserve the current stored photo. When the file changes, form resets, or the edit modal closes, release the previous object URL and hide/clear the preview.

Use `URL.createObjectURL()` for the preview and `URL.revokeObjectURL()` when its lifecycle ends. This avoids base64 memory overhead from a data URL. Keep the existing WebP conversion and upload behavior unchanged.

## Constraints and non-goals

- Preview only image files selected for this member form; do not upload automatically on file selection.
- Do not alter registration/edit photo persistence behavior or show public URLs.
- Keep accessible text and image alternatives; handle cleared or invalid selections without retaining a stale preview.

## Verification

- Test that file selection shows the chosen preview on both forms and that clearing/replacing/resetting selection removes the old preview URL.
- Test that opening/closing forms cleans up object URLs and that submitting with no file preserves the existing edit behavior.
- Run focused member photo tests, the complete `node --test` suite, and `git diff --check`.
