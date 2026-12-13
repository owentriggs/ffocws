# @ffocws/admin

Staff tool: customers (search, pause, suspend, resume, delete, password help), boards, firmware
releases and flashing over USB. React + Vite + the ffocws-styled shadcn components, on Cloudflare Pages.

```sh
pnpm dev         # http://localhost:5173, /api/* proxied to the API at http://localhost:8787
pnpm typecheck
pnpm build
```

## How admin calls are authenticated

The browser only calls `/api/admin/...` on the admin site's own origin (`src/lib/api.ts`).

- **Deployed** (`ffocws-admin.pages.dev`): Cloudflare Access protects the whole site. Once you've
  signed in, Access adds a signed `Cf-Access-Jwt-Assertion` header to every request, the Pages
  Function (`functions/api/[[path]].ts`) forwards it to the API Worker, and the API checks it
  against `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD` (see `docs/deploy-cloudflare.md`, step 7). There
  is nothing to configure in the admin app. If the Access session expires, the API answers
  `admin_access_required` and the page asks you to reload.
- **Local dev**: there is no Access in front of `localhost`, so the Vite dev proxy adds the header
  for you from `ADMIN_ACCESS_JWT`. The local API still verifies it for real, so:
  1. In `services/api/.dev.vars`, set the same values as production:
     ```
     ACCESS_TEAM_DOMAIN=https://<team>.cloudflareaccess.com
     ACCESS_AUD=<the admin application's AUD tag>
     ```
  2. Get a token for the admin application with
     [`cloudflared`](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/):
     ```sh
     cloudflared access login https://ffocws-admin.pages.dev
     cloudflared access token -app=https://ffocws-admin.pages.dev
     ```
  3. Put it in `apps/admin/.env.local` (git-ignored), then restart `pnpm dev`:
     ```
     ADMIN_ACCESS_JWT=eyJ...
     ```
     The token lasts as long as the Access application's session duration (24 hours by default);
     repeat step 2 when calls start failing with "Admin sign-in is missing or has expired".

  To point local admin at the deployed API instead of `wrangler dev`, also set
  `ADMIN_API_URL=https://ffocws-api.<subdomain>.workers.dev` in `.env.local`.

Never commit a token: `.env.local` is covered by `.gitignore` (`*.local`, `.env.*`).

## Flashing a board (Flash a board page)

Chrome or Edge on a computer, board on USB. The page follows `docs/ble-protocol.md` section 4:

1. **Connect**: reads the chip and, if FfocwsB-1 firmware is already running, its info line.
2. **Firmware**: a release from the API, or a local `.bin`. Use `firmware.factory.bin` (written at
   0x0) for a new board; `firmware.bin` (app only, 0x10000) only re-flashes a board that already
   runs FfocwsB-1. Downloading release binaries needs `GET /admin/firmware/:id/image` in the API,
   which doesn't exist yet, so use a local file for now.
3. **Settings**: feedback mode and buzzer kind, saved on the board.
4. **Flash and register**: write, MD5 read-back, read the dock id from `info`, `POST /admin/devices`
   for a setup code, `pair=` and `feedback=`, then check `info` shows `paired=1`.
5. **Print label**: the setup code is shown once; print it for the box.
