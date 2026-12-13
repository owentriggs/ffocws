# Deploying ffocws to Cloudflare (free plan, no domain yet)

Until the domain is bought, everything runs on Cloudflare's free test addresses:

| Part | Runs as | Address |
|---|---|---|
| API (`services/api`) | Worker, with D1 (database) and R2 (firmware files) | `https://ffocws-api.<your-subdomain>.workers.dev` |
| Website (`apps/web`) | Pages project | `https://ffocws-web.pages.dev` |
| Admin (`apps/admin`) | Pages project, with its own staff sign-in | `https://ffocws-admin.pages.dev` |

The website and admin never call the `workers.dev` address from the browser. Each has a small Pages
Function (`functions/api/[[path]].ts`) that forwards `/api/*` to the API. That keeps sign-in cookies
first-party (the admin's staff sign-in cookie belongs to the admin site only). The API address is set
once, in `API_URL` in each app's `wrangler.jsonc`.

**How deploys work.** First deploys are run from your PC with Wrangler (direct upload). After that,
GitHub Actions (`.github/workflows/ci-deploy.yml`) checks every push and, once you add two repository
secrets, deploys `main` to Cloudflare by itself. We don't use the Cloudflare Pages "Connect to Git"
button: it handles this pnpm monorepo and the Pages Functions less predictably, and a Pages project
made that way can't switch to direct upload later.

Commands below are for PowerShell in the repo folder (`C:\Users\owent\Documents\dev\ffocws`).
Use `pnpm run deploy`, never `pnpm deploy` (that is a different, built-in pnpm command).

---

## 1. Tools (once)

1. Install Node 22 or newer if `node -v` shows an older one.
2. Install pnpm: `npm install -g pnpm@10.28.0` (or `corepack enable` from an Administrator PowerShell).
3. In the repo: `pnpm install`.

## 2. Cloudflare account and Wrangler sign-in (once)

1. Make a free account at https://dash.cloudflare.com/sign-up and verify your email.
2. `cd services/api` then `pnpm exec wrangler login`. A browser opens; click **Allow**.
3. Check with `pnpm exec wrangler whoami`. Note the **Account ID** it prints (needed for step 8).

## 3. Database (D1) and firmware storage (R2)

Still in `services/api`:

1. `pnpm exec wrangler d1 create ffocws-db`
   Copy the `database_id` it prints into `services/api/wrangler.jsonc` in place of
   `00000000-0000-0000-0000-000000000000`. (If Wrangler offers to add it to the config for you, say yes
   and check it landed in the existing `ffocws-db` entry rather than a second one.)
2. `pnpm run db:migrate:remote` creates the tables. Answer **y**.
3. R2: in the dashboard open **R2 Object Storage** once and accept the terms. Cloudflare may ask for a
   payment method to turn R2 on, even on the free tier (10 GB free; nothing is charged under the limits).
   Then: `pnpm exec wrangler r2 bucket create ffocws-firmware`.
   *If you'd rather not add a card yet:* delete the `"r2_buckets"` line in `wrangler.jsonc` for now.
   Everything except firmware uploads works without it.

## 4. Deploy the API (Worker)

1. `pnpm run deploy` (still in `services/api`).
   The first time, Wrangler asks you to pick a `workers.dev` subdomain (e.g. `owen`). Pick any.
2. It prints the address, e.g. `https://ffocws-api.owen.workers.dev`. Check it:
   `Invoke-RestMethod https://ffocws-api.<subdomain>.workers.dev/health` should return `ok : True`.
3. Paste that address (no trailing slash) into `"API_URL"` in **both** `apps/web/wrangler.jsonc`
   and `apps/admin/wrangler.jsonc`, then commit: `git commit -am "Point web and admin at the API"`.

## 5. Deploy the website and admin (Pages)

1. Create the two projects (once):
   ```
   cd ..\..\apps\web
   pnpm exec wrangler pages project create ffocws-web --production-branch main
   cd ..\admin
   pnpm exec wrangler pages project create ffocws-admin --production-branch main
   ```
2. Deploy each (from its folder): `pnpm run deploy` in `apps\web`, then in `apps\admin`.
3. Open `https://ffocws-web.pages.dev` and `https://ffocws-admin.pages.dev`.
   Check the proxy: `https://ffocws-web.pages.dev/api/health` should show `{"ok":true}`.
4. **If Cloudflare gave a project a different address** (it adds a suffix when a name is taken),
   put the real addresses in `CORS_ORIGINS` and `APP_URL` in `services/api/wrangler.jsonc` and run
   `pnpm run deploy` in `services/api` again.

## 6. Try sign-in (email links go to the logs for now)

No email is sent yet: `EMAIL_TRANSPORT` is `"console"`, so links are printed in the API's logs.

1. In one window: `cd services/api` then `pnpm exec wrangler tail`.
2. In another:
   ```
   Invoke-RestMethod -Method Post -Uri https://ffocws-web.pages.dev/api/auth/email/start `
     -ContentType 'application/json' -Body '{"email":"you@example.com","language":"en"}'
   ```
3. The tail window shows `[email:console] ... link=https://ffocws-web.pages.dev/en/sign-in/verify#token=…`.
   (The website's sign-in pages aren't built yet, so the link itself opens a 404 for now.)
   You can also see logs in the dashboard: **Workers & Pages → ffocws-api → Logs**.

## 7. Make the first admin owner

The admin has its own sign-in page (no Cloudflare Access needed). Staff accounts live in D1, with
the roles Owner, Admin, Support and Bench. Until an owner exists, nobody can sign in and every
API `/admin/*` route answers `401`. The first owner is made once, on the admin sign-in page, with a
one-time setup code that only you know:

1. Make a long random code:
   ```
   node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
   ```
2. In `services/api`, store it as a secret (paste the code when asked):
   ```
   pnpm exec wrangler secret put STAFF_SETUP_TOKEN
   ```
3. Open `https://ffocws-admin.pages.dev`. It shows **Set up the first owner**: enter the setup code,
   your name, email and a password of at least 12 characters. You're signed in as Owner.
4. Setup closes for good once one staff account exists. You can delete the secret afterwards
   (`pnpm exec wrangler secret delete STAFF_SETUP_TOKEN`); it's harmless if left.
5. Add other staff under **Settings → Staff and roles**, each with a temporary password that you
   pass on to them; they change it from the same page after signing in.

## 8. Let GitHub deploy for you (optional, after the first manual deploy)

1. Dashboard → your profile → **API Tokens → Create Token → Edit Cloudflare Workers** template.
   Add permissions: **Account · D1 · Edit** and **Account · Cloudflare Pages · Edit**.
   Account resources: your account. Create, then copy the token (shown once).
2. GitHub → the `ffocws` repo → **Settings → Secrets and variables → Actions → New repository secret**:
   - `CLOUDFLARE_API_TOKEN` = the token
   - `CLOUDFLARE_ACCOUNT_ID` = the Account ID from `wrangler whoami`
3. From then on every push to `main` runs typecheck, tests and builds, applies new D1 migrations,
   and deploys the API, website and admin. Without the secrets the deploy step is skipped, not failed.

## Later, once the domain is bought

- Add the domain to Cloudflare (DNS there). Attach custom domains: root and `www` to the
  `ffocws-web` Pages project, `admin.` to `ffocws-admin`, and `api.` to the `ffocws-api` Worker.
- Update: `site` in `apps/web/astro.config.mjs`; `API_URL` in both apps' `wrangler.jsonc`;
  `CORS_ORIGINS`, `APP_URL` and `EMAIL_FROM` in `services/api/wrangler.jsonc`.
- Email: verify the domain in Resend (SPF/DKIM records in Cloudflare DNS), then in `services/api`
  run `pnpm exec wrangler secret put RESEND_API_KEY`, set `"EMAIL_TRANSPORT": "resend"` and deploy.
  The key only ever goes in as a Wrangler secret, never in a file in the repo.
