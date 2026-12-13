# FfocwsB-1 dock protocol (v1)

The single contract between the dock firmware (`firmware/FfocwsB-1`), the admin flashing page
(`apps/admin`), the Android app (`apps/android`) and the API (`services/api`). If code and this
document disagree, the code is wrong. Change this document first, then all sides.

Words used below: **dock** is one FfocwsB-1 board. **dockId** is its permanent id. **Setup code**
is the 6-digit number printed for the customer. **Owner** is the ffocws account it is paired to.

## 1. Identity

- **dockId** is the dock's Bluetooth MAC address (ESP32 `ESP_MAC_BT`) written as **12 lowercase
  hex characters, no separators**, e.g. `a1b2c3d4e5f6`. It never changes.
- The dock advertises with its **public** address (no random or private-resolvable address), so
  the address Android sees in a scan is the dockId: remove the colons and lower-case it
  (`A1:B2:C3:D4:E5:F6` → `a1b2c3d4e5f6`).
- This is **not** the MAC that esptool prints while flashing (that is the base/Wi-Fi MAC, which is
  2 lower on ESP32). Admin always takes the dockId from the firmware's `info` line (section 4).
- The API accepts a dockId with or without colons or dashes, in any case, and always answers
  with the 12-hex form. Admin shows it as `A1:B2:C3:D4:E5:F6`.
- BLE device name: `ffocws-XXXX`, where `XXXX` is the last 2 bytes of the dockId in upper case
  (`ffocws-E5F6`). It is only for people; apps match on the service UUID and the address.

## 2. GATT

The UUIDs are also in `firmware/FfocwsB-1/include/config.h` and
`apps/android/app/src/main/java/cymru/ffocws/app/ble/DockProtocol.kt`.

| Name | UUID | Properties | Payload |
|---|---|---|---|
| Dock service | `6c439e11-e436-4b4d-894d-e6616bc3a921` | (advertised) | |
| State | `d2691195-bafe-4e47-806f-3ba2b4737e7b` | read, notify | 1 byte: `0` empty, `1` occupied |
| Config | `3fd6fadc-2934-4c92-bcf8-f409c7c5625c` | write | one UTF-8 command line (section 3) |
| Info | `7f242452-7b0b-4a19-8bc0-7fbf725d8a8d` | read | UTF-8 info line (below) |

**Info line** (BLE Info, serial `info`, and the serial boot banner after `FFOCWS `):

```
FfocwsB-1 <version> <feedback> id=<dockId> paired=<0|1>
```

e.g. `FfocwsB-1 0.1.0 buzzer id=a1b2c3d4e5f6 paired=1`. Fields are separated by one space and
new `key=value` fields may be added at the end later, so parsers must ignore keys they don't know.
`<feedback>` is `buzzer`, `led`, `both` or `off`. `paired=1` means a setup code is set on the dock; it
says nothing about which account owns it (only the API knows that).

**Security.** Once a setup code is set (`paired=1`), State, Config and Info all require an
**encrypted, authenticated** link: LE Secure Connections, bonding, MITM protection. The dock's IO
capability is *DisplayOnly* with the setup code as its **static passkey**, so the phone's OS asks
the user for the 6 digits the first time. The dock keeps several bonds, so one owner can use more
than one phone. With no code set (fresh from the factory, dev boards) the dock is in **open mode**:
no encryption required. Open mode is for development only; every shipped dock has a code.
Once a code is set, State notifications go only to authenticated links, and a connection that has
not completed passkey pairing within 60 s is dropped.

## 3. Commands

One command per line, lower case, answered with one line starting `OK` or `ERR`.

| Command | Serial (USB) | BLE Config | Effect |
|---|---|---|---|
| `info` | yes | yes | `OK <info line>` |
| `help` | yes | yes | `OK commands: …` |
| `status` | yes | yes | `OK state=<0\|1> nfc=ok\|missing ble=<connections> bonds=<n> uptime=<s>s` |
| `test` | yes | yes | plays the feedback once; `OK test` |
| `feedback=buzzer\|led\|both\|off` | yes | yes | saves the feedback mode in NVS; `OK feedback=<mode>` |
| `buzzer=passive\|active` | yes | yes | the kind of piezo fitted; `OK buzzer=<kind>` |
| `pair=NNNNNN` | yes | **no** | saves the setup code in NVS (the passkey from now on) and clears all bonds; `OK pair`, then **reboots** |
| `unpair` | yes | **no** | clears the setup code **and all bonds** (back to open mode); `OK unpair`, then **reboots** |
| `forget` | yes | yes | clears all bonds, keeps the setup code; `OK forget` |
| `restart` | yes | **no** | reboots |

BLE security is set at boot, so after `pair=` and `unpair` the board reboots about 0.5 s after its
`OK`. Wait for the `FFOCWS …` banner before sending anything else.

The setup code can never be read back over serial or BLE; only `paired=1` shows that one is set.
BLE `info` replies are not sent back over BLE (Config is write-only): the app reads Info instead.

## 4. Admin: flash and register a dock

Done on the admin site's Flash page over USB (Web Serial), signed in through Cloudflare Access.

1. **Flash** the chosen firmware release with esptool-js.
2. **Read the dockId.** Open the serial port at 115200, send `info`, and parse `id=` from the
   `OK FfocwsB-1 …` reply (or from the `FFOCWS …` boot banner).
3. **Register** it: `POST /admin/devices`
   `{ "deviceId": "<dockId>", "feedback": "buzzer|led|both|off", "firmwareVersion": "<version>", "board": "FfocwsB-1" }`.
   The answer is `{ device, setupCode }`: `201` for a new dock, `200` for a dock that was
   registered before (re-flash), which keeps its owner and history. **Every** registration makes a
   new random setup code and the old one stops working. The API stores only a hash of it, so this
   answer is the only time it is shown.
4. **Write it to the dock**: send `pair=<setupCode>`, wait for `OK pair`, then wait for the
   `FFOCWS …` banner (the board reboots), then send `feedback=<mode>` and wait for
   `OK feedback=<mode>`.
5. **Verify**: send `info` and check that `paired=1`, the version and the feedback match.
6. **Print** the setup code (and the `ffocws-XXXX` name) on the sticker/card for the box.

If step 4 or 5 fails, run steps 3–5 again: registering again just issues another code.
A lost sticker: `POST /admin/devices/:id/setup-code` makes a new code (shown once); the dock
must then be connected over USB to receive it with `pair=`. Admin can release a dock from its
owner with `POST /admin/devices/:id/unpair` (e.g. a returned or resold dock); a refurbished dock
should also get `unpair` over serial and a fresh registration.

## 5. App: pair a dock to an account

The user must be signed in on the Android app (a session token, not a personal access token).

1. **Scan** for the Dock service UUID. Show each dock by its name `ffocws-XXXX`.
2. The user picks one; the app takes the **dockId from its address** (section 1).
3. The app asks the user for the **6-digit setup code** on the app's own screen.
4. **Claim it with the API first**: `POST /v1/devices/pair` `{ "deviceId": "<dockId>", "setupCode": "123456" }`.
   The API checks the code against its hash and ties the dock to the account. Spaces and dashes in
   the code are accepted. Answers:

   | Status | `error` | Meaning / what the app does |
   |---|---|---|
   | 201 | | Paired to this account now. Go on to step 5. |
   | 200 | | Already paired to this account (safe to retry). Go on to step 5. |
   | 400 | `invalid_setup_code` | Wrong code, or no such dock (same answer on purpose). Ask again. |
   | 400 | `invalid_device_id` | The address isn't a dockId; a bug. |
   | 429 | `too_many_attempts` | 5 wrong codes in a row: pairing this dock is locked for 15 minutes. |
   | 409 | `device_already_paired` | Another account owns it. Its owner must unpair it in their app (or ask support). |
   | 409 | `too_many_devices` | This account already has 10 docks. |
   | 403 | `account_paused` | The account is paused; docks are off. |
   | 403 | `session_required` | Called with a personal access token; sign in properly. |

5. **Bond over BLE.** Connect and start bonding. The OS shows its passkey prompt; the app may
   fill it in with the code the user already typed (`BluetoothDevice.setPin`) where Android allows,
   otherwise it shows the code so the user can type it again.
6. **Read Info** (now encrypted), check `id=` equals the dockId, then report it to the API:
   `PATCH /v1/devices/:dockId` `{ "firmwareVersion": "<version>", "feedback": "buzzer|led|both|off", "name"?: "Desk" }`.
   Do this after every connection; it also records when the dock was last seen.

Pairing is claimed at the API **before** bonding so that a wrong code or someone else's dock fails
straight away, without leaving a half-made bond. If bonding fails after a successful claim, retry
bonding; the claim is idempotent (`200`).

**Ownership rules.** A dock has at most one owner. The owner keeps it until they unpair it, admin
releases it, or the owner's account is removed (then it is released automatically; its focus
sessions are removed with the account). Re-registering or a new setup code does **not** change the
owner. Pausing an account keeps its docks; the owner can still unpair while paused.

**Unpair / give away.** In the app: connect, write `forget` to Config (so the old phones can no
longer connect), then `DELETE /v1/devices/:dockId` (`204`). The next person pairs with the same
setup code on the sticker. If the dock is out of reach, call DELETE anyway; the new owner's phone
still bonds with the setup code, and the dock keeps the old bonds until `forget` or `unpair`.

**Other customer routes:** `GET /v1/devices` (my docks), `GET /v1/devices/:dockId`. A dock that
belongs to someone else answers `404`, like one that doesn't exist.

## 6. Focus sessions

The dock only reports presence; **the phone owns sessions** and their timestamps.

- **Start.** When State becomes `1` (phone placed), or the app connects and reads `1` with no open
  session, the app makes a new session id (UUID v4) and posts
  `POST /v1/sessions` `{ "sessions": [{ "id": "<uuid>", "startedAt": "<ISO 8601 or ms>", "deviceId": "<dockId>" }] }`.
- **End.** When State becomes `0` (the dock sends it after a short grace, about 1.5 s without the
  phone; `1` needs two reads in a row, about 150 ms apart), the app
  posts the **same id** with `endedAt` and `endReason: "lifted"`. Other reasons: `signal_lost`
  (the BLE link dropped and did not come back within 30 s; `endedAt` is when it dropped) and
  `manual` (the user ended it in the app). If the link comes back within 30 s and State is still
  `1`, the session simply continues.
- **Upsert.** Sessions are upserted by id, so retries are safe. Once a session has an `endedAt`, a
  late retry of its start does not reopen it. `durationSeconds` is worked out by the API.
- **Offline.** The app queues posts and sends them in order when it is online again, at most 100
  sessions per request. `deviceId` must be a dock paired to the account at the time of posting;
  any other dockId is stored as no dock rather than refused, so a queue never gets stuck.
- **Paused accounts.** `GET /v1/me` has `features.dock` and `features.sync`. While they are
  `false` the app does not record sessions, and `POST /v1/sessions` answers `403 account_paused`
  (drop those queued posts).
- **iPhone** (Shortcut with a personal access token) posts the same way, without `deviceId`.
- **History.** `GET /v1/sessions?limit=50&before=<ISO>` returns `{ sessions, nextBefore }`,
  newest first; pass `nextBefore` as `before` for the next page.
