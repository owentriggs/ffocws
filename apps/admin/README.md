# @ffocws/admin

Staff tool: customers (search, pause, suspend, resume, delete, password help), boards, firmware
releases and flashing over USB. React + Vite + the ffocws-styled shadcn components, on Cloudflare Pages.

```sh
pnpm dev         # http://localhost:5173, /api/* proxied to the API at http://localhost:8787
pnpm typecheck
pnpm build
```

## Signing in

The admin has its own sign-in page (`src/pages/SignInPage.tsx`); there is no Cloudflare Access.
Staff accounts are separate from customer accounts and live in the API's D1 database.

- **Sign in** with your staff email and password. The API sets an HttpOnly, `SameSite=Strict`
  cookie (`ffocws_staff`) on this site's own origin, because the browser only ever calls
  `/api/...` here and the Pages Function (`functions/api/[[path]].ts`) forwards it to the API.
  Sessions end after 12 hours idle and 7 days at most. Five wrong passwords lock the account for
  15 minutes.
- **First owner**: while no staff account exists, the page shows **Set up the first owner** instead.
  It needs the setup code from the API's `STAFF_SETUP_TOKEN` secret (see `docs/deploy-cloudflare.md`,
  step 7). Setup closes for good once there's one staff account.
- **Roles**: Owner, Admin, Support and Bench. The sidebar and the customer actions only show what
  your role can do, and the API checks every call again (`services/api/src/lib/staff.ts`).
  Owners add staff, change roles, reset passwords and remove access under **Settings → Staff and
  roles**. Everyone changes their own password under **Settings → Your account**.
- **Local dev**: run the API with `pnpm dev:api`, then `pnpm dev` here. For the first owner locally,
  put `STAFF_SETUP_TOKEN=<any code>` in `services/api/.dev.vars` and apply migrations with
  `pnpm --filter @ffocws/api db:migrate:local`. To point local admin at the deployed API instead,
  set `ADMIN_API_URL=https://ffocws-api.<subdomain>.workers.dev` in `.env.local`.
