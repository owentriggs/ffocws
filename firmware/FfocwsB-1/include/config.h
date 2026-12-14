#pragma once

// ---- Identity ----------------------------------------------------------------
#define FFOCWS_BOARD "FfocwsB-1"
#ifndef FFOCWS_FW_VERSION
#define FFOCWS_FW_VERSION "0.0.0-dev"
#endif

// ---- Pins (ESP32 DevKit, ESP32-WROOM-32) -------------------------------------
// VERIFY ON HARDWARE: these match the wiring table in README.md.
// PN532 in I2C mode (set the module's mode switches/jumpers to I2C).
#define PIN_I2C_SDA 21
#define PIN_I2C_SCL 22
#define PIN_PN532_IRQ 4   // recommended: tells us when the PN532 has an answer. Works without it (slower, more bus traffic)
#define PIN_PN532_RST 5   // needed: the firmware hard-resets a hung PN532
#define PN532_I2C_HZ 100000  // the PN532 is happiest at 100 kHz on long or unshielded wires
// Feedback outputs. Which ones are used is chosen over serial/BLE and saved in NVS.
#define PIN_BUZZER 25  // piezo + to GPIO 25, - to GND (active or passive, see "buzzer=")
#define PIN_LED 26     // LED anode via ~220 ohm to GPIO 26, cathode to GND. 2 = DevKit onboard LED.
#define LED_ACTIVE_HIGH 1

// ---- Detection (VERIFY ON HARDWARE: tune with the real phone + sticker) -------
#define NFC_POLL_INTERVAL_MS 150    // how often to look for the tag
#define NFC_READ_TIMEOUT_MS 100     // longest wait for the PN532's answer to one look (never blocks)
#define NFC_PLACE_CONFIRM_READS 2   // consecutive reads before "placed" (ignores a phone waved past)
#define NFC_LIFT_GRACE_MS 1500      // no read for this long = "lifted" (rides out flaky reads)
#define NFC_RETRY_INIT_MS 5000      // if the PN532 is missing or stops answering, retry this often
#define NFC_ERRORS_TO_RESET 3       // failed looks in a row before the PN532 is hard-reset

// ---- BLE (must match docs/ble-protocol.md and the Android app) ---------------
#define BLE_NAME_PREFIX "ffocws-"
#define BLE_SERVICE_UUID "6c439e11-e436-4b4d-894d-e6616bc3a921"
#define BLE_STATE_UUID "d2691195-bafe-4e47-806f-3ba2b4737e7b"   // read, notify: 0 empty, 1 occupied
#define BLE_CONFIG_UUID "3fd6fadc-2934-4c92-bcf8-f409c7c5625c"  // write: config line, see settings.h
#define BLE_INFO_UUID "7f242452-7b0b-4a19-8bc0-7fbf725d8a8d"    // read: settings::infoLine()
// A connection that hasn't finished pairing (passkey entry) by then is dropped, so a stranger
// can't hold the dock's only connection. Only applies once a setup code is set.
#define BLE_AUTH_TIMEOUT_MS 60000
