# FfocwsB-1 (Beta-1) firmware

ESP32 devboard + PN532 NFC module + buzzer and/or LED. Put the phone (with an NFC sticker on it or
its case) on the dock and the dock tells the phone app over BLE that a focus session started; lift it
and the session ends. Arduino framework (arduino-esp32 4.0) on PlatformIO, through the pinned
pioarduino platform. The BLE contract the Android app and API build to is
[`docs/ble-protocol.md`](../../docs/ble-protocol.md).

## Parts

- ESP32 DevKit (ESP32-WROOM-32, 30 or 38 pin)
- PN532 NFC module (the common red "PN532 NFC RFID V3" board, or Adafruit's)
- Piezo buzzer (passive or active) and/or an LED with a ~220 Ω resistor
- An NTAG213/215 NFC sticker (any ISO14443A tag works) for the back of the phone or its case

## Wiring

```
 ESP32 DevKit                       PN532 module (switches set to I2C: SEL0=ON/1, SEL1=OFF/0)
 ┌──────────────┐                   ┌──────────────┐
 │          3V3 ├───────────────────┤ VCC          │
 │          GND ├───────────────────┤ GND          │
 │      GPIO 21 ├───────────────────┤ SDA          │
 │      GPIO 22 ├───────────────────┤ SCL          │
 │       GPIO 4 ├───────────────────┤ IRQ          │  (optional, not used yet)
 │       GPIO 5 ├───────────────────┤ RSTO / RST   │
 │              │                   └──────────────┘
 │      GPIO 25 ├──────── buzzer + ;  buzzer − ── GND
 │      GPIO 26 ├── 220 Ω ── LED anode (long leg) ;  LED cathode ── GND
 └──────────────┘
```

| Part | Pin | ESP32 |
|---|---|---|
| PN532 (I2C mode) | VCC / GND | 3V3 / GND |
| | SDA | GPIO 21 |
| | SCL | GPIO 22 |
| | IRQ | GPIO 4 (optional) |
| | RSTO / RST | GPIO 5 |
| Buzzer | + / − | GPIO 25 / GND |
| LED | anode via 220 Ω / cathode | GPIO 26 / GND |

Wire IRQ and RST too: IRQ lets the firmware leave the bus alone while the PN532 works, RST lets it
reset a hung PN532. Keep the four I2C/power wires short (under ~15 cm). If the module has no I2C
pull-ups (cheap clones often leave them off; a multimeter from SDA to VCC shows ~4.7-10 kΩ if fitted), add 4.7 kΩ from SDA to 3V3 and from SCL to 3V3;
the ESP32's internal pull-ups are too weak for the PN532. A 10-100 µF capacitor across the PN532's
VCC/GND helps when BLE and the RF field draw current at the same time.

Pins are in [`include/config.h`](include/config.h). To use the DevKit's onboard LED instead of an
external one, set `PIN_LED` to `2`. Power the PN532 from 3V3, not 5V: the I2C lines are not level
shifted. On the red V3 board the I2C setting is printed next to the switches; if `info` shows
`nfc=missing`, check those switches first, then SDA/SCL swapped.

## Build and flash

Install PlatformIO once (VS Code + PlatformIO extension, or `pipx install platformio`); git must be on
your PATH for the libraries.

```sh
cd firmware/FfocwsB-1
pio run                    # build (first run downloads the toolchain, a few minutes)
pio run -t upload          # flash over USB (hold BOOT if it sits on "Connecting...")
pio device monitor         # serial at 115200; type commands and press Enter
```

`pio run` writes two images to `.pio/build/esp32dev/`:

- `firmware.factory.bin`: bootloader + partition table + app in one file, flashed at **0x0**. This is
  the one for admin's Web Serial flasher, or `esptool --chip esp32 write-flash 0x0 firmware.factory.bin`.
- `firmware.bin`: the app alone, at 0x10000 (for later OTA updates).

GitHub Actions builds the firmware on every change under `firmware/` and keeps both files as the
`FfocwsB-1-firmware` artifact of the run.

## Bringing up the first board

1. Wire it up as above, flash, open the monitor. You should see:
   ```
   FFOCWS FfocwsB-1 0.2.2 buzzer id=a1b2c3d4e5f6 paired=0
   PN532 found: chip PN532, firmware 1.6, IRQ in use
   BLE advertising as ffocws-E5F6, OPEN (no setup code set), 0 bond(s)
   READY (send help for commands)
   ```
   `id=` is the dock id the API and app use (the board's BLE address, without colons).
2. Hold the stickered phone on the dock: `STATE occupied tag=04a1b2c3d4e5f6` and a rising chirp.
   Lift it: `STATE empty ...` about 1.5 s later and two falling beeps.
3. Pick the feedback: `feedback=led`, `feedback=both`, `feedback=off` or `feedback=buzzer`. If the
   buzzer only clicks, it's an active buzzer: send `buzzer=active`.
4. Set the setup code (admin does this automatically when it registers the board):
   `pair=123456`. The board answers `OK pair`, reboots, and now shows `paired=1` and
   `passkey pairing required`. Write the code on the board's label.
5. Pair from the app (or nRF Connect to test): connect to `ffocws-XXXX`; the phone asks for a
   passkey; type the 6 digits. The dock plays a three-note chime when a new phone bonds.

## Commands (serial, and BLE Config where marked)

| Command | BLE | Reply |
|---|---|---|
| `info` | yes | `OK FfocwsB-1 <version> <feedback> id=<dockId> paired=<0\|1>` |
| `status` | yes | `OK state=occupied\|empty nfc=ok\|missing irq=yes\|no ble=<connections> bonds=<n> uptime=<s>s` |
| `help` | yes | the command list |
| `test` | yes | plays the feedback once: `OK test` |
| `feedback=buzzer\|led\|both\|off` | yes | `OK feedback=<mode>` (saved) |
| `buzzer=passive\|active` | yes | `OK buzzer=<type>` (saved) |
| `forget` | yes | `OK forget`: deletes every phone bond, drops connections |
| `pair=NNNNNN` | no | `OK pair`, then reboots: sets the setup code and clears bonds |
| `unpair` | no | `OK unpair`, then reboots: clears the code and bonds (open mode) |
| `restart` | no | `OK restart`, then reboots |

Anything else answers `ERR ...`. Serial also prints `STATE occupied tag=<uid>` / `STATE empty tag=<uid>`
on each change, and `BLE ...` lines for connections and pairing.

## How it works

- **PN532 driver** (`nfc.cpp`): our own small I2C driver rather than the Adafruit library, which
  blocked for seconds and flooded the bus with reads on the ESP32's I2C driver. Polls are a state
  machine run from `loop()`, so serial and BLE stay responsive; the IRQ pin says when an answer is
  ready (status-byte polling if IRQ isn't wired); a NACK on the first byte is retried as the PN532
  waking up; 3 failed polls in a row hard-reset the PN532 through RST and restart the bus.
- **Detection** (`presence.cpp`): polls the PN532 every 150 ms for any ISO14443A tag.
  Two reads in a row of any tag = placed (so a phone waved past doesn't start a session; any tag, because a phone's own NFC answers with a new random UID each time); no read for 1.5 s =
  lifted (so a flaky read or two doesn't end one). If the PN532 is missing at boot it retries
  every 5 s. Timings are in `config.h`.
- **Serial output** is only the protocol lines (banner, `OK`/`ERR`, `STATE`, `BLE`, `WARN`): the
  core's own logs are off in the normal build so they can't get in admin's way. `pio run -e
  esp32dev-debug -t upload` builds with them on. A steady `WARN PN532 i2c errors=...` means wiring.
- **BLE** (`ble_link.cpp`): advertises the dock service as `ffocws-XXXX` with the public address
  (= dock id). With a setup code set, State, Info and Config need an authenticated link: LE Secure
  Connections, bonding, MITM, the code as static passkey. The dock asks a connecting phone to pair
  straight away and drops connections that don't pair within 60 s. Several phones can bond.
  State notifications go only to paired phones. Without a code the dock is open (bench use only).
- **Feedback** (`feedback.cpp`): non-blocking patterns, so beeps never delay NFC polling. In LED
  modes the LED stays on while a phone is docked.
- **Settings** (`settings.cpp`): feedback mode, buzzer type and setup code live in NVS (namespace
  `ffocws`), so one image covers every board. The code can be set over serial only and is never
  read back.

## Must be checked on real hardware

The firmware compiles, but nothing here has run on a board yet. On the first one, check:

1. **PN532 over I2C**: `PN532 found` at boot with the switches on I2C; `status` keeps `nfc=ok`.
2. **Tag stays detected while the phone sits still**: hold the phone on for a minute; there must be
   no `STATE empty` until it's lifted. The PN532 has to re-detect the same tag on every poll; if it
   drops out every few seconds, raise `NFC_LIFT_GRACE_MS`, and tell me, because the fix is to change
   how the tag is re-polled.
3. **Read range through the phone and case**: the sticker must read with the phone lying on top of
   the module (thick cases and MagSafe rings can block it). Phones with their own NFC turned on can
   interfere; try with NFC off on the phone if reads are flaky.
4. **Timings feel right**: placed within ~0.5 s, lifted ~1.5 s after lifting (`config.h`).
5. **Buzzer type and pin**: passive buzzers play tones; active ones need `buzzer=active`. LED on
   GPIO 26 lights the right way round.
6. **Passkey pairing on Android**: after `pair=NNNNNN`, the phone prompts for a passkey, the right
   code bonds, a wrong one fails, a bonded phone reconnects without a prompt, State notifications
   arrive, and after `forget` the phone has to pair again (it may also need "Forget device" in
   Android's Bluetooth settings).
7. **Second phone**: a second phone can find and pair while the first is connected.
8. **Dock id = scanned address**: the address the phone shows for `ffocws-XXXX` equals `id=` from
   `info` (colons removed).

## Not in this version

- Accept only the owner's tag(s) (an allowlist set from the app); any ISO14443A tag counts for now.
- OTA updates over Wi-Fi; the partition table already has two app slots for it.
- The production board's Qi coil current sensing (INA219) instead of NFC.
