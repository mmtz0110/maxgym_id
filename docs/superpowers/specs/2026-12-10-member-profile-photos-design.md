# Member Profile Photos Design

## Intent

Let a cashier or administrator attach a member photo during registration, convert it to WebP before upload to the existing `profile_images` Supabase Storage bucket, and show it when that member is scanned for attendance. The photo helps staff confirm the scanned member's identity.

## Goals

- Accept an optional image during the shared member-registration flow.
- Convert browser-decodable image files to WebP before uploading.
- Store only the Storage object path with the member record.
- Keep profile photos private and create a short-lived URL only for the scanned member.
- Show a clear no-photo state and explicit upload failures.

## Non-goals

- Editing or replacing photos after registration.
- Photos for employees, guards, imported members, or member-facing profile pages.
- Server-side conversion or support for formats the browser cannot decode.

## Approaches

1. **Browser conversion (selected):** decode the selected image and create a WebP blob before uploading it to Supabase Storage. This fits the existing authenticated browser-to-Storage pattern and avoids adding an image-processing service. Unsupported browser image formats fail with a visible message.
2. **Server conversion:** upload the original and convert it in a server/API function. This can support more codecs consistently but adds processing infrastructure and dependencies for this single registration flow.

## Design and behavior

- Add an optional photo picker to the existing member-registration modal used by staff.
- Convert the selected file to WebP in the browser, then register the member, upload under a member-specific path in `profile_images`, and save that path in the unified `members` record.
- Keep the bucket private. Restrict uploads and reads to authenticated staff; use a short-lived signed URL for the member currently shown by the attendance scanner.
- Show the member photo beside the scan identity. If the member has no photo, keep the identity details visible with a neutral no-photo state.
- If upload or path-saving fails after member creation, report that the member exists but its photo was not saved; do not report the registration as fully successful.
- No new artwork or branding is introduced. Use the existing modal and scanner identity panel so photo and identity details remain one confirmation surface.

## Constraints and calls

- Browser conversion can accept only formats the active browser can decode. The file control accepts image types, while conversion errors must remain visible and cannot fall back to storing the original.
- The photo is optional so staff can complete registration if a member has no image available.
- Existing member accounts and records without a stored photo continue to scan normally.
- Migration and Storage policies must be safe to apply when the bucket already exists.
