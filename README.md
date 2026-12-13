# ffocws

ffocws ("focus" in Welsh) is a phone dock: put your phone down and Do Not Disturb turns on and a
focus session starts; lift it and the session is logged. Everything is bilingual, Welsh or English,
chosen once and never mixed.

This repo holds the whole product: Android app, iPhone Shortcuts, website, admin, API and firmware.

## Layout

```
apps/
  android/        Native Android app (Kotlin + Jetpack Compose). Opens in Android Studio.
  web/            Website (Astro), every page under /cy/ or /en/. Includes the iPhone Shortcut page.
  admin/          Admin (Vite + React + shadcn/ui on ffocws tokens). Flashes boards over Web Serial.
services/
  api/            API (Hono on a Cloudflare Worker) with D1 (database) and R2 (firmware files).
packages/
  tokens/         Design tokens (TS + CSS variables) from the ffocws design system.
  i18n/           All copy in English and Welsh. Also generates the Android strings.xml files.
  db/             D1 schema (Drizzle ORM), shared by the API.
firmware/
  FfocwsB-1/      Beta-1 board: ESP32 + PN532 NFC + buzzer/LED + BLE (PlatformIO, Arduino).
shortcuts/        Design and limits of the iPhone Shortcuts approach (no native iOS app).
docs/             BLE protocol between the dock and the phone.
```

**Monorepo tooling:** pnpm workspaces + Turborepo. pnpm links the shared packages into each app
and keeps dependencies strict; Turborepo runs `build`, `typecheck` and `dev` across them in the
right order and caches results. The Android app (Gradle) and the firmware (PlatformIO) have their
own build tools and sit outside the pnpm workspace; they share the BLE UUIDs (`docs/ble-protocol.md`)
and, for Android, the generated strings and mirrored tokens.

## Getting started

Needs Node 22+ and pnpm (`corepack enable` gives you the pinned pnpm version).

```sh
pnpm install
pnpm typecheck        # all TS packages and apps
pnpm test             # API tests (Vitest in the Workers runtime)
pnpm build            # web, admin and an API dry-run build
```

| Part | Run it | Address |
|---|---|---|
| API | `pnpm dev:api` (first time: `pnpm --filter @ffocws/api db:migrate:local`) | http://localhost:8787/health |
| Website | `pnpm dev:web` | http://localhost:4321 |
| Admin | `pnpm dev:admin` (use Chrome or Edge for flashing) | http://localhost:5173 |
| Android | Open `apps/android` in Android Studio and press Run | phone or emulator |
| Firmware | `cd firmware/FfocwsB-1 && pio run -t upload && pio device monitor` | USB serial, 115200 |

After changing copy in `packages/i18n`, run `pnpm --filter @ffocws/i18n android-strings` and commit
the regenerated Android `strings.xml` files.

After changing `packages/db/src/schema.ts`, run `pnpm --filter @ffocws/api db:generate`, then
`db:migrate:local` (and `db:migrate:remote` when deploying).

## Cloudflare setup (free plan)

Step-by-step guide: [`docs/deploy-cloudflare.md`](docs/deploy-cloudflare.md). Until the domain is bought,
the API runs on `ffocws-api.<subdomain>.workers.dev` and the website and admin on
`ffocws-web.pages.dev` and `ffocws-admin.pages.dev` (Cloudflare Pages). The website and admin reach the
API through their own `/api` path (a small Pages Function), set by `API_URL` in each app's `wrangler.jsonc`.
GitHub Actions checks every push and, once two repository secrets are set, deploys `main`.

Free-plan limits to keep in mind: 100,000 Worker requests a day, 10 ms CPU per request (why
passwords use PBKDF2, see `services/api/src/lib/password.ts`), D1 500 MB per database, R2 10 GB.

## Where things stand

| Part | State |
|---|---|
| Shared packages | Typecheck. Tokens copied from the design system; EN/CY strings for the first screens. |
| API | Typechecks, tested, runs locally. Accounts and sign-in done: email-link sign-up and sign-in, optional password with reset by email, personal tokens for the iPhone Shortcut, account states enforced, admin pause/suspend/resume/delete with audit log, daily cron removes deleted accounts after 30 days, focus-session sync (`POST /v1/sessions`). Admin routes need a staff sign-in (own login page, roles Owner/Admin/Support/Bench). See `services/api/README.md`. |
| Website | Builds. Language redirect, `/cy/` and `/en/` home pages, iPhone Shortcut page (no Shortcut yet). |
| Admin | Builds. Sidebar + tabs shell themed to ffocws; Flash a board → Connect reads chip and MAC over Web Serial. |
| Android | Skeleton written: language picker, DND access and toggle, BLE scan for the dock, wireless-charging check. Not built yet: the first Android Studio sync is its first build. |
| Firmware | Builds (`pio run`, also in CI). PN532 tag presence with place/lift debounce, BLE passkey pairing with the 6-digit setup code, State notify, serial/BLE config, buzzer/LED feedback saved in NVS, one flashable `firmware.factory.bin`. Not yet run on a board: see the hardware checklist in `firmware/FfocwsB-1/README.md`. |
| iPhone Shortcuts | Approach and limits written up in `shortcuts/README.md`; Shortcut not built. |

## Decisions

Made (reversible defaults are marked *default*; say if you want any changed):

1. **Devboard detection:** FfocwsB-1 uses a PN532 reading an NFC sticker on the phone or case. The product's detection is still Qi current via INA219 later.
2. **Buzzer or LED** (*default*): one firmware image; the choice is sent after flashing (serial or BLE) and saved on the board, so it can change without reflashing.
3. **Phone app:** native Android (Kotlin + Compose). No iOS app.
4. **iPhone:** an Apple Shortcut downloaded from the website plus a "when connected to power" automation that turns on a Focus. Limits are in `shortcuts/README.md`.
5. **Flashing** (*default*): in the browser from admin (Chrome or Edge, Web Serial). PlatformIO upload works too while admin is being built.
6. **Passwords** (*default*): email and password with PBKDF2 on the free plan. Accounts are created by an email link, so every address is proven; a password is optional and can be set later or with a reset link. Auth is our own small code rather than Better Auth, to keep the account-state rules and personal tokens simple (see `services/api/README.md`).
7. **Status colours in admin** (*default*): words (and icons) only, no extra colours.
8. **Firmware framework** (*default*): Arduino on PlatformIO (pioarduino platform for arduino-esp32 3.x), not ESP-IDF.
9. **Website fallback language** (*default*): Welsh if the browser lists Welsh at all, otherwise English.
10. **Account pause** (Owen, 13 Dec 2026): the customer can still sign in, but session syncing and the dock are off until the account is resumed; all data is kept. Suspend blocks sign-in and signs them out (admin only, reversible). Delete removes the account and its data after 30 days (or at once).
11. **Email** (Owen, 13 Dec 2026): Resend sends reset and welcome emails, in the customer's language. The domain will be registered and run on Cloudflare (DNS there, plus Resend's SPF/DKIM records).
12. **iPhone Shortcut sign-in** (Owen, 13 Dec 2026): the user signs in on the website, makes a personal token on their account page, and pastes it into the Shortcut once when adding it. Tokens can be revoked from the account page. See `shortcuts/README.md`.
13. **Dock pairing** (Owen, 13 Dec 2026): each board gets a 6-digit pairing code when it is flashed. Admin shows it once (to print or stick on the board) and the API keeps only a hash of it; the Android app asks for it to pair. See `docs/ble-protocol.md`.

Still open for Owen:

- **Domain name.** Not bought yet; testing runs on `*.pages.dev` and `*.workers.dev`. Placeholders to replace once it is: `site` in `apps/web/astro.config.mjs`, `API_URL` in `apps/web` and `apps/admin` `wrangler.jsonc`, and in `services/api/wrangler.jsonc` `CORS_ORIGINS`, `APP_URL` (where email links point) and `EMAIL_FROM` (the Resend sender).
- **Resend API key.** Make a Resend account, verify the domain there, then `pnpm exec wrangler secret put RESEND_API_KEY` in `services/api` and set `EMAIL_TRANSPORT` to `"resend"`. Until then email links are printed to the logs, both locally and on the deployed API (`EMAIL_TRANSPORT=console`).
- **Android application id.** The placeholder is `com.example.ffocws` (in `apps/android/app/build.gradle.kts`), which Google Play refuses on purpose. Choose the real id before the first Play upload: it can never change after that. A Google Play developer account costs $25 once. (The Kotlin package name inside the code, `cymru.ffocws.app`, is not visible to users and can be renamed any time in Android Studio.)
