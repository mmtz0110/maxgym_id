# Supabase Environment Keys Design

## Intent

Provide one safe template listing the Supabase environment variables required by the Edge Functions so a developer can prepare local function configuration without putting a secret in browser code or Git.

## Approaches

- **One local env file for both browser and server:** rejected because the static browser application must never receive the Supabase secret key.
- **Committed env template plus ignored local copy:** selected because it lists every required variable, can be shared safely, and leaves secret values in local/server-only configuration.
- **One browser JavaScript configuration file:** rejected for server secrets; frontend config may contain only the project URL and publishable key.

## Design

- Add `supabase/.env.example` with `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, and `SUPABASE_JWKS_URL`.
- Use the project URL and publishable key already provided. Keep the secret value as an explicit placeholder because the complete secret was not provided and must not be committed.
- Ignore `supabase/.env.local`, which is the developer's private copy. Local Edge Functions can load it with `supabase functions serve --env-file supabase/.env.local`.
- Hosted Edge Functions continue to receive their environment from Supabase Function Secrets. The template is not uploaded and does not replace setting hosted secrets in the Dashboard.
- Keep the browser configured separately through `assets/js/supabase-config.js`, which may contain the URL and publishable key only.
- Do not add `@supabase/server`; existing Edge Functions import `@supabase/supabase-js` directly.

## Goals and non-goals

- Goal: make required key names and their local/hosted boundaries easy to identify.
- Non-goal: write, copy, or deploy the secret key; install Supabase CLI; change runtime dependency manifests.
- Anti-goal: expose `SUPABASE_SECRET_KEY` or the legacy service-role key to browser code or a committed file.
