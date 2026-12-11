# Vercel API Migration Design

## Intent

Replace the application's dependency on Supabase Edge Functions with same-repository Vercel Node.js Functions. The user wants a deployable Vercel application without placing Supabase secrets in browser code or relying on Edge Function deployments.

## Current state

- The application is static HTML/CSS/JavaScript served locally with Python's static HTTP server.
- Browser Supabase access uses the publishable key and Supabase RLS for workspace reads and ordinary table CRUD.
- Business operations such as transaction review, attendance, and product checkout already use database RPCs.
- Creating Auth accounts for members and staff, changing member status, and staff account administration currently invoke `create-member`, `manage-member`, and `manage-staff` Supabase Edge Functions.
- The browser publishable key currently needs to be verified/updated independently; this design does not put any secret in browser config.
- The browser config should contain only the public publishable key and project URL; server secrets remain exclusively in local ignored environment files and Vercel Environment Variables.

## Goals

- Provide the existing privileged account workflows through same-origin Vercel API routes.
- Keep all secret/service-role credentials exclusively in server-side environment variables.
- Keep direct browser CRUD subject to the existing role-aware RLS policies.
- Preserve request validation, role checks, rollback behavior, and existing UI behavior.
- Remove the application’s runtime dependency on Supabase Edge Functions after Vercel API parity is verified.
- Support local development through an ignored `.env.local` file and production configuration through Vercel Environment Variables.

## Non-goals

- Putting service-role/secret keys in JavaScript, HTML, a downloadable config, or any file served to a browser.
- Widening RLS or granting unrestricted access to every user or role.
- Replacing existing business RPCs with client-calculated writes.
- Changing the database schema unless implementation reveals a narrowly required incompatibility.
- Automatically deleting already-deployed remote Edge Functions before the Vercel routes have been deployed and verified.

## Approaches considered

1. **Vercel Functions in the same repository — selected.** Keep static pages and add same-origin `/api` handlers. Store secrets in Vercel Environment Variables and local `.env.local`. This matches the chosen Vercel deployment and avoids cross-origin API configuration.
2. **Separate Node.js backend.** Provides independent scaling and deployment but adds hosting, CORS, and operational configuration with no current requirement for a separate service.
3. **Browser-only with reduced account administration.** Avoids server deployment, but cannot safely preserve cashier-created Auth users or privileged staff account management. It does not satisfy the requested workflows.

## Proposed design

- Add Vercel Node.js Serverless Function routes in `/api` for member account creation, member status updates, and staff account management. Preserve the existing browser data-access method signatures where practical, and return explicit, useful errors.
- Each privileged route validates the caller's Supabase access token, loads the authoritative `user_profiles` role/status, checks the required role, validates the request body, and only then uses a server-created privileged Supabase client.
- Member creation retains Auth-user creation, profile insertion, and rollback if profile persistence fails. Staff operations retain their existing invite/create/update/deactivate rules and protections. Member status updates remain member-only.
- The browser continues to use the publishable key for authenticated CRUD under RLS, and existing RPCs continue to own atomic/business-critical operations. The browser never receives the service-role key.
- Use same-origin `/api/...` calls from the website. Do not configure permissive cross-origin access unless a later deployment topology requires it.
- Add root `.env.local` to `.gitignore` and provide a `.env.example` containing placeholders only. Use `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY` server-side. Production secrets are configured in Vercel project settings, not committed. The browser config may contain only the Supabase URL and publishable key.
- Add Supabase JS as a direct dependency if API routes import it; do not rely on a transitive package.
- Update setup documentation for Vercel deployment and local development. Remove frontend Edge Function invocations and Edge Function-specific deployment instructions only after parity tests pass.
- Do not delete remote Supabase Edge Functions as part of local implementation. After Vercel deployment is verified, provide explicit safe steps for retiring those deployed functions.

## Constraints and open implementation details

- Current local development instructions use a static server; local API routes need Vercel's local development runtime or an equivalent documented setup.
- Vercel account/project linkage and production environment variables are outside this workspace and must be completed by the user.
- Existing secret values previously exposed must be rotated in Supabase before production use.
- Implementation must preserve least privilege; a `.gitignore` rule protects Git history only, not a file delivered to browsers.

## Acceptance criteria

- No service-role/secret credential is present in any browser-delivered asset or committed sample.
- API routes reject missing/invalid tokens, inactive accounts, wrong roles, malformed requests, and invalid state transitions.
- Existing member/staff account workflows work through Vercel API routes with rollback and authorization behavior preserved.
- Ordinary admin CRUD and business RPCs still pass existing tests and remain governed by RLS.
- Tests cover API route validation/authorization and frontend request routing.
- Documentation clearly distinguishes local ignored secrets, Vercel production environment variables, and public browser config.
- No application code calls Supabase Edge Functions after migration; remote retirement remains a post-deploy user action.
