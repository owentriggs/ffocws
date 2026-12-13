# @ffocws/api

Hono on a Cloudflare Worker, with D1 (database) and R2 (firmware files).

```sh
cp .dev.vars.example .dev.vars      # EMAIL_TRANSPORT=console: email links are printed in the terminal
pnpm db:migrate:local               # first time, and after each new migration
pnpm dev                            # http://localhost:8787/health
pnpm test                           # Vitest inside the Workers runtime, with a real local D1
pnpm typecheck
```

## Accounts and sign-in

Our own small auth, no auth library: four tables in `packages/db/src/schema.ts` (`users`,
`auth_sessions`, `personal_access_tokens`, `email_tokens`). Every token is random (256 bits) and
stored only as a SHA-256 hash. Passwords use PBKDF2-SHA256 through Web Crypto (`src/lib/password.ts`)
to stay inside the free plan's 10 ms CPU limit.

- **Accounts are made by email link.** `POST /auth/email/start` sends a welcome link to a new
  address, or a sign-in link to a known one. Opening it creates or signs in the account, so
  every account has a proven email address.
- **Passwords are optional.** A customer can set one from their account (`PUT /v1/me/password`)
  or with a reset link, then sign in with email and password. "Forgot password" emails a
  one-time reset link (60 minutes); sign-in links last 15 minutes.
- **Emails** go through Resend in the account's language (or the request's, or Accept-Language,
  Welsh if listed at all for a new address). Copy lives in `packages/i18n` under `email`.
  Links point at the website: `APP_URL/<lang>/sign-in/verify#token=…` and
  `APP_URL/<lang>/reset-password#token=…`. The token sits after `#`, so it never reaches server logs.
  Those two website pages read it and POST it to the API. *(Website pages not built yet.)*
- **Sessions** last 30 days and slide forward while used. The website signs in with
  `mode: "cookie"` (HttpOnly cookie, and changing requests must come from a `CORS_ORIGINS` site);
  the Android app uses the default `mode: "token"` and sends `Authorization: Bearer fss_…`.
- **Personal access tokens** (`fpat_…`) are for the iPhone Shortcut. Made, listed and revoked from
  the account page; the full token is shown once. They can only read `/v1/me` and post
  `/v1/sessions`; everything else needs a real sign-in.
- Unknown addresses get the same answers as known ones, and each address gets at most one
  email a minute and five an hour.

| Route | Auth | |
|---|---|---|
| `POST /auth/email/start` `{ email, language? }` | none | 202, emails a link |
| `POST /auth/email/verify` `{ token, mode? }` | none | session |
| `POST /auth/password/sign-in` `{ email, password, mode? }` | none | session |
| `POST /auth/password/forgot` `{ email }` | none | 202, emails a reset link |
| `POST /auth/password/reset` `{ token, password, mode? }` | none | session; signs out everywhere else |
| `POST /auth/sign-out` | session | 204 |
| `GET /v1/me` | session or token | the account, with `features.sync` / `features.dock` |
| `PATCH /v1/me` `{ language }` | session | |
| `PUT /v1/me/password` `{ currentPassword?, newPassword }` | session | signs out other sessions |
| `GET /v1/me/tokens`, `POST /v1/me/tokens` `{ name }`, `DELETE /v1/me/tokens/:id` | session | |
| `POST /v1/sessions` `{ sessions: [{ id, startedAt, endedAt?, endReason? }] }` | session or token | focus sessions, upsert by id |

Errors are `{ "error": "<code>" }` with a stable code (`invalid_credentials`, `account_paused`,
`account_suspended`, `account_pending_deletion`, `session_required`, …); the apps show their own copy.

## Account states

| State | Sign in | Sync + dock | Data | Set by |
|---|---|---|---|---|
| `active` | yes | on | kept | default, `resume` |
| `paused` | yes | off (`403 account_paused`) | kept | admin `pause` |
| `suspended` | no, and every session is signed out | off | kept | admin `suspend` |
| `pending_deletion` | no, and every session is signed out | off | removed after 30 days by the daily cron | admin `delete` |

Personal tokens survive suspend and delete but are refused while the state lasts, so `resume`
brings the iPhone Shortcut back as it was. `delete` with `immediate: true` removes the account and
all its data at once (docks, focus sessions, tokens and sessions go by `ON DELETE CASCADE`).

## Admin

`/admin/*` needs a Cloudflare Access JWT (`Cf-Access-Jwt-Assertion`), verified against
`ACCESS_TEAM_DOMAIN`'s public keys and `ACCESS_AUD`. Every change is written to `admin_audit_log`.

| Route | |
|---|---|
| `GET /admin/users?q=&status=&limit=` | search by email, filter by state |
| `GET /admin/users/:id` | account plus token and focus-session counts |
| `POST /admin/users/:id/pause` `{ reason? }` | from active |
| `POST /admin/users/:id/suspend` `{ reason? }` | from active or paused |
| `POST /admin/users/:id/resume` | from paused, suspended or pending deletion |
| `POST /admin/users/:id/delete` `{ reason?, immediate? }` | 30-day grace, or now |
| `POST /admin/users/:id/password-help` | emails the customer a reset link in their language |

## Settings

| Name | Where | |
|---|---|---|
| `APP_URL` | `wrangler.jsonc` | Website base for email links. Placeholder `http://localhost:4321` until the domain is bought. |
| `EMAIL_FROM` | `wrangler.jsonc` | Placeholder `onboarding@resend.dev` (Resend's test sender, which only delivers to your own Resend login address). Change to `hello@<domain>` once the domain is verified in Resend. |
| `EMAIL_TRANSPORT` | `wrangler.jsonc` / `.dev.vars` | `resend` (default) or `console` (local). |
| `RESEND_API_KEY` | secret | `npx wrangler secret put RESEND_API_KEY`; locally in `.dev.vars`. |
