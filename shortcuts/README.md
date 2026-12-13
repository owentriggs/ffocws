# iPhone: Apple Shortcuts instead of an iOS app

There is no native iOS app. iPhone users add a ffocws Shortcut from the website, then make a
personal automation that runs it. This folder holds the Shortcut's design and, once built, the
signed `.shortcut` export or iCloud link that the website serves at `/en/iphone/` and `/cy/iphone/`.

## How it would work

1. The user opens `/<lang>/iphone/` and taps "Add the Shortcut" (an iCloud share link, or a
   signed `.shortcut` file from `apps/web/public/shortcuts/`).
2. The Shortcut **ffocws: start** runs *Set Focus → Do Not Disturb → On* and tells ffocws a session
   started. **ffocws: stop** turns the Focus off and ends the session.
3. The user creates two personal automations in the Shortcuts app (Automation tab), set to
   *Run Immediately*:
   - *When iPhone is connected to power* → run **ffocws: start**
   - *When iPhone is disconnected from power* → run **ffocws: stop**
   The website page walks them through this with screenshots, in their language.

The charger trigger fits the product's decided presence detection (Qi charging), so the dock
itself never has to reach the phone.

## Limits to know about

| Limit | What it means for ffocws |
|---|---|
| Automations can't be shared or installed for the user | Only the Shortcut can be downloaded. The user has to create the automation by hand, so the setup page must be very clear. |
| Shortcuts have no Bluetooth actions | The Shortcut can't talk to the dock over BLE. It can only make web requests ("Get Contents of URL"). |
| "Connected to power" fires for any charger | A cable charger also starts a session. The Shortcut could check the dock over Wi-Fi or the API to confirm, which needs the dock on Wi-Fi. |
| No background app | No live timer or session history on the phone itself. Stats live on the website account pages, read from the API. |
| Shared `.shortcut` files must be signed | Files are signed when exported from a Mac (`shortcuts sign`) or shared through iCloud links. |
| NFC trigger (optional) | Shortcuts can also trigger when the iPhone touches an NFC tag. A tag in the dock could start a session, but it only fires on a tap, not while the phone rests there. |

## How the Shortcut talks to ffocws

- **Through the API (decided):** `POST https://api.<domain>/v1/sessions` with a personal token.
  The user signs in on the website, makes a token on their account page, and pastes it into the
  Shortcut's import question once. Tokens can be revoked (and remade) from the account page.
  Works anywhere, no local network.
- **Straight to the dock over Wi-Fi:** `http://ffocws-XXXX.local/...`. Only works on the same network,
  and FfocwsB-1 has no Wi-Fi code yet.

## To do

- [ ] Build **ffocws: start** and **ffocws: stop** in the Shortcuts app (one per language, so the
      prompts never mix languages).
- [ ] Account page: make, list and revoke personal tokens; API accepts them on `/v1/sessions`.
- [ ] Export, sign, and put the link or file on the website page.
