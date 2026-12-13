# FfocwsB-1 (Beta-1) firmware

ESP32 devboard + PN532 NFC module + buzzer and/or LED. Arduino framework on PlatformIO
(arduino-esp32 3.x through the pioarduino platform). Arduino was picked over ESP-IDF for the
beta because the PN532 and BLE libraries are ready to use and it is quicker to change; ESP-IDF
stays an option for the production board.

## Wiring (ESP32 DevKit)

| Part | Pin | ESP32 |
|---|---|---|
| PN532 (I2C mode) | SDA | GPIO 21 |
| | SCL | GPIO 22 |
| | IRQ | GPIO 4 |
| | RSTO / RST | GPIO 5 |
| | VCC / GND | 3V3 / GND |
| Buzzer | + | GPIO 25 |
| LED (with ~220 Ω resistor) | anode | GPIO 26 |

Pins are in `include/config.h`. Set the PN532 module's mode switches to **I2C**.

## Build and flash

```sh
# Install PlatformIO once: VS Code + PlatformIO extension, or `pipx install platformio`
cd firmware/FfocwsB-1
pio run                 # build
pio run -t upload       # flash over USB
pio device monitor      # serial at 115200
```

## What it does now

- Prints a banner: `FFOCWS FfocwsB-1 0.1.0 buzzer`.
- Polls the PN532 every 200 ms. Any ISO14443A tag (an NFC sticker on the phone or case) counts as
  **occupied**; 5 missed reads in a row (about 1 s) counts as **empty**. Prints `STATE occupied tag=…`.
- Beeps and/or flashes on each change, depending on the saved feedback mode.
- Advertises over BLE as `ffocws-XXXX` and notifies the State characteristic (see `docs/ble-protocol.md`).
- Accepts config over serial or the BLE Config characteristic: `info`, `help`, `feedback=buzzer|led|both`.
  The choice is saved in NVS, so one firmware image covers both feedback types.

## TODO

- Accept only tags paired to this dock (allowlist in NVS).
- 6-digit pairing code set by admin after flashing, used as the BLE passkey (decided, see `docs/ble-protocol.md`).
- Merged `.bin` for admin flashing and CI upload to R2.
- Non-blocking feedback patterns.
- Later boards: Qi coil current from an INA219 instead of NFC; Wi-Fi + OTA.
