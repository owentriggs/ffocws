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
| `PATCH /v1/me` `{ name?, language? }` | session | `name` null or "" clears it |
| `PUT /v1/me/password` `{ currentPassword?, newPassword }` | session | signs out other sessions |
| `GET /v1/me/tokens`, `POST /v1/me/tokens` `{ name }`, `DELETE /v1/me/tokens/:id` | session | |
| `GET /v1/devices`, `GET /v1/devices/:id` | session | my docks |
| `POST /v1/devices/pair` `{ deviceId, setupCode }` | session | 201 paired, 200 already mine; see below |
| `PATCH /v1/devices/:id` `{ name?, feedback?, firmwareVersion? }` | session | what the app read from the dock; marks it seen |
| `DELETE /v1/devices/:id` | session | unpair (works while paused) |
| `GET /v1/sessions?limit=&before=` | session | focus history, newest first, `{ sessions, nextBefore }` |
| `POST /v1/sessions` `{ sessions: [{ id, startedAt, endedAt?, endReason?, deviceId? }] }` | session or token | start, then end with the same id; upsert by id |

Errors are `{ "error": "<code>" }` with a stable code (`invalid_credentials`, `account_paused`,
`account_suspended`, `account_pending_deletion`, `session_required`, …); the apps show their own copy.

## Docks and pairing

The full contract (firmware, admin flashing, app, sessions) is [`docs/ble-protocol.md`](../../docs/ble-protocol.md).
Code: `src/lib/devices.ts`, `src/lib/sessions.ts`.

- A dock's id is its Bluetooth MAC as 12 lowercase hex characters (`a1b2c3d4e5f6`), the `id=` the
  firmware prints. One `devices` row per board, from admin registration onwards; `user_id` is its
  owner (null until paired, and again after unpairing or if the owner's account is removed).
- **Setup code**: 6 random digits made by `POST /admin/devices` (and `…/setup-code`), shown that
  once, stored as SHA-256 of `<dockId>:<code>`. Admin writes it to the board (`pair=`), where it is
  also the BLE passkey.
- **Pairing** (`POST /v1/devices/pair`): wrong code or unknown dock → `400 invalid_setup_code`;
  5 wrong in a row → `429 too_many_attempts` for 15 minutes; someone else's →
  `409 device_already_paired`; more than 10 → `409 too_many_devices`; paused → `403 account_paused`.
- **Focus sessions** link to a dock with `deviceId` only if the caller owns it (otherwise stored
  as null). A late start retry never reopens an ended session.

A 6-digit code has only a million values, so its hash is no secret if the database leaks; what
protects it is the online lock above and the sticker being in the customer's hands.

## Account states

| State | Sign in | Sync + dock | Data | Set by |
|---|---|---|---|---|
| `active` | yes | on | kept | default, `resume` |
| `paused` | yes | off (`403 account_paused`) | kept | admin `pause` |
| `suspended` | no, and every session is signed out | off | kept | admin `suspend` |
| `pending_deletion` | no, and every session is signed out | off | removed after 30 days by the daily cron | admin `delete` |

Personal tokens survive suspend and delete but are refused while the state lasts, so `resume`
brings the iPhone Shortcut back as it was. `delete` with `immediate: true` removes the account and
all its data at once (focus sessions, tokens and sessions go by `ON DELETE CASCADE`; its docks are
released for someone else to pair).

## Admin

`/admin/*` needs a staff sign-in: the HttpOnly `ffocws_staff` cookie set by `POST /staff/sign-in`
(staff accounts are separate from customers). Each route also checks the staff member's role.
Every change is written to `admin_audit_log`.

### Staff sign-in

| Route | |
|---|---|
| `GET /staff/setup` | `{ needed, enabled }`: whether the first owner still needs making |
| `POST /staff/setup` `{ setupToken, name, email, password }` | first owner, only while there are no staff; needs the `STAFF_SETUP_TOKEN` secret |
| `POST /staff/sign-in` `{ email, password }` | sets the cookie; `invalid_credentials`, or `too_many_attempts` (5 wrong in a row locks for 15 minutes) |
| `POST /staff/sign-out` | |
| `GET /staff/me` | `{ staff, permissions }` |
| `POST /staff/me/password` `{ currentPassword, newPassword }` | signs out other sessions |

Staff passwords are at least 12 characters, hashed with PBKDF2. Sessions end after 12 hours idle
and after 7 days at most. Changing requests must come from an address in `CORS_ORIGINS`.

### Roles

| | Owner | Admin | Support | Bench |
|---|---|---|---|---|
| View customers | yes | yes | yes | |
| Pause, resume a pause, send reset links | yes | yes | yes | |
| Suspend, resume a suspension | yes | yes | | |
| Delete after 30 days, cancel it | yes | yes | | |
| Delete now | yes | | | |
| Devices: view, register flashed boards, new setup codes | yes | yes | | yes |
| Unpair a dock from its customer | yes | yes | | |
| Firmware releases | yes | yes | | yes |
| Manage staff | yes | | | |

The table is `ROLE_PERMISSIONS` in `src/lib/staff.ts`. Nobody can demote or disable the last
enabled owner, or disable themselves.

### Routes

| Route | |
|---|---|
| `GET /admin/users?q=&status=&limit=` | search by email or name, filter by state; `statusCounts` (follow `q`, not `status`) for the tabs |
| `GET /admin/users/:id` | account, counts (tokens, focus sessions, docks), focus totals, docks, 20 latest sessions |
| `GET /admin/users/:id/sessions?limit=&before=` | focus history, `{ sessions, nextBefore }` |
| `POST /admin/users/:id/pause` `{ reason? }` | from active |
| `POST /admin/users/:id/suspend` `{ reason? }` | from active or paused |
| `POST /admin/users/:id/resume` | from paused, suspended or pending deletion |
| `POST /admin/users/:id/delete` `{ reason?, immediate? }` | 30-day grace, or now |
| `POST /admin/users/:id/password-help` | emails the customer a reset link in their language |
| `GET /admin/devices?q=&paired=true\|false&limit=` | docks with owners, newest flashed first; `counts` `{ all, paired, unpaired }` |
| `POST /admin/devices` `{ deviceId, feedback, firmwareVersion, board? }` | register after flashing; `{ device, setupCode }`, 201 new / 200 re-flash |
| `GET /admin/devices/:id` | dock, owner, focus totals, 20 latest sessions |
| `POST /admin/devices/:id/setup-code` | new setup code, shown once |
| `POST /admin/devices/:id/unpair` `{ reason? }` | release from its owner |
| `GET /admin/staff` | owners only, as are the rest |
| `POST /admin/staff` `{ email, name, role, password }` | add someone with a temporary password |
| `POST /admin/staff/:id` `{ name?, role? }` | |
| `POST /admin/staff/:id/disable` / `enable` | disable signs them out everywhere |
| `POST /admin/staff/:id/password` `{ password }` | reset; signs them out everywhere |

## Settings

| Name | Where | |
|---|---|---|
| `APP_URL` | `wrangler.jsonc` | Website base for email links. Placeholder `http://localhost:4321` until the domain is bought. |
| `EMAIL_FROM` | `wrangler.jsonc` | Placeholder `onboarding@resend.dev` (Resend's test sender, which only delivers to your own Resend login address). Change to `hello@<domain>` once the domain is verified in Resend. |
| `EMAIL_TRANSPORT` | `wrangler.jsonc` / `.dev.vars` | `resend` (default) or `console` (local). |
| `RESEND_API_KEY` | secret | `npx wrangler secret put RESEND_API_KEY`; locally in `.dev.vars`. |
