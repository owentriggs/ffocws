# FfocwsB-1 BLE protocol (draft v0)

The dock advertises as `ffocws-XXXX` (last 2 bytes of its MAC, hex) with the service below.
The Android app and any future client must use these exact UUIDs. They are also defined in
`firmware/FfocwsB-1/include/config.h` and `apps/android/app/src/main/java/cymru/ffocws/app/ble/DockProtocol.kt`.

| Name | UUID | Properties | Payload |
|---|---|---|---|
| Dock service | `6c439e11-e436-4b4d-894d-e6616bc3a921` | | |
| State | `d2691195-bafe-4e47-806f-3ba2b4737e7b` | read, notify | 1 byte: `0` empty, `1` occupied (phone detected) |
| Config | `3fd6fadc-2934-4c92-bcf8-f409c7c5625c` | write | UTF-8 line, same format as serial: `feedback=buzzer\|led\|both` |
| Info | `7f242452-7b0b-4a19-8bc0-7fbf725d8a8d` | read | UTF-8 `FfocwsB-1 <version> <feedback>` |

## Pairing (decided, not built yet)
- Each board gets a random 6-digit pairing code when admin flashes it. Admin sends it over serial
  after flashing (planned command `pair=123456`), the board saves it in NVS, and admin shows it to
  print or stick on the board and stores it in D1 with the device record.
- The board uses the code as its BLE static passkey (bonding with MITM protection), so the Android
  app asks the user to type the 6 digits the first time it pairs.
- v0 firmware is still open (no bonding) until this lands.

## Open points
- On iPhone there is no ffocws app, so the iOS Shortcut cannot hold a BLE connection. See `shortcuts/README.md`.
