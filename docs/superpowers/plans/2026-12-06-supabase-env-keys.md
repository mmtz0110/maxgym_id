# Supabase Environment Keys Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a safe, complete environment-variable template for local Supabase Edge Functions.

**Architecture:** Keep browser configuration limited to the project URL and publishable key. Commit a placeholder-only env template for local use, ignore the private local copy, and leave hosted secrets in Supabase Function Secrets.

**Tech Stack:** Supabase Edge Functions, Deno environment variables, Node.js built-in tests.

**Spec:** `docs/superpowers/specs/2026-12-06-supabase-env-keys-design.md`

## Global Constraints

- Never put `SUPABASE_SECRET_KEY` or a service-role key in browser code or a committed file.
- `supabase/.env.example` is a template; hosted function secrets are configured in the Supabase Dashboard.
- Do not install `@supabase/server`; existing Edge Functions use `@supabase/supabase-js`.
- Do not change runtime dependencies or deploy configuration.

## Review Focus

- A local file containing secrets is accidentally tracked: verify the exact `.gitignore` rule and that the template remains trackable.
- The env file uses variable names the functions do not recognize: test the current key names and legacy aliases against the shared config resolver.
- The secret is mistaken for a frontend key: verify frontend configuration continues to use only URL and publishable key.
- A blank or placeholder secret is treated as usable: ensure documentation says the developer must replace it privately before local function execution.
- Hosted secrets are assumed to come from the committed template: state clearly that Dashboard Function Secrets remain separate.

---

### Task 1: Add a Supabase Edge Function env template

**Files:**
- Create: `supabase/.env.example`
- Modify: `.gitignore`
- Modify: `supabase/functions/_shared/config.mjs`
- Test: `tests/supabase/functions.test.js`
- Reference: `supabase/functions/_shared/config.mjs`

**Interfaces:**
- Consumes: `readSupabaseFunctionConfig(getEnv)` maps `SUPABASE_PUBLISHABLE_KEY` to `SUPABASE_ANON_KEY` and `SUPABASE_SECRET_KEY` to `SUPABASE_SERVICE_ROLE_KEY`, with legacy-name fallbacks.
- Produces: a trackable four-variable template and an ignored `supabase/.env.local` path.

- [ ] **Step 1: Test the env template contract**

Add a test that parses `supabase/.env.example` and verifies it defines `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, and `SUPABASE_JWKS_URL`; verify the secret value remains a placeholder rather than a real key.

- [ ] **Step 2: Run the focused test and confirm it fails**

Run: `node --test tests/supabase/functions.test.js`
Expected: the new test fails because `supabase/.env.example` does not exist. The existing legacy-key test also currently fails because the resolver does not read the environment variable names.

- [ ] **Step 3: Add the env template and ignore its local copy**

Create the four variables in `supabase/.env.example`, using the project URL and publishable key provided by the user, a clear placeholder for `SUPABASE_SECRET_KEY`, and the project's JWKS URL. Add `supabase/.env.local` to `.gitignore` without ignoring `.env.example`.

Update `readSupabaseFunctionConfig(getEnv)` in `supabase/functions/_shared/config.mjs` to read `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and `SUPABASE_SECRET_KEY` from `getEnv`, retaining `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` as fallbacks. Do not embed any key values in the resolver.

- [ ] **Step 4: Verify the env contract and key aliases**

Run: `node --test tests/supabase/functions.test.js`
Expected: all function tests pass, including template parsing and current/legacy key mapping.

- [ ] **Step 5: Check patch hygiene**

Run: `git check-ignore supabase/.env.local` and `git check-ignore supabase/.env.example`
Expected: `.env.local` is ignored and `.env.example` is not ignored.

- [ ] **Step 6: Keep task changes uncommitted in the shared dirty checkout**

Do not stage or commit from the current `main` checkout: the resolver and test paths were already untracked alongside other local Supabase work, so committing them here could include changes outside this task. Leave the verified task changes in the working tree for a later isolated commit.
