# Performance Phase One Design

## Intent
Improve perceived responsiveness and reduce unnecessary transfer/query payloads in the existing vanilla HTML/CSS/JavaScript app backed by Supabase.

## Goals
- Show an accessible loading state while the admin workspace waits for Supabase.
- Avoid rendering hidden admin modules until they are opened; debounce table filtering and coalesce concurrent workspace reloads.
- Request only the columns consumed by admin mapping, and load scanner, QR, and ZIP libraries only when their features are used.
- Self-host the existing open-license fonts and set conservative browser caching for static assets on Vercel.
- Keep Supabase as the source of truth; preserve RLS, API/RPC behavior, and existing workflows.

## Non-goals
- No framework/build migration, SSR, or page-bundle rebuild.
- No AI streaming; this app has no AI response path.
- No Redis, load balancer, background jobs, database pooler, or region change without deployment/traffic evidence.
- No speculative indexes or API pagination/virtualization that could truncate reports or alter workflow behavior.
- No claim that production p75 LCP meets 2.5 seconds; production RUM is not configured.

## Approaches
- Incremental changes in the current static app: selected because it keeps the deployed architecture and can be verified against existing Node tests and browser timings.
- Migrate to a build/SSR framework: enables route bundles and server rendering but is a larger architecture/deployment change.
- Add backend scaling/observability infrastructure: appropriate after query plans and production traffic identify a bottleneck; not supported by current workspace configuration.

## Measurement
Use the local browser for render/resource timing and the existing Node test suite for query and workflow contracts. Verify production LCP and RUM separately after deployment.
