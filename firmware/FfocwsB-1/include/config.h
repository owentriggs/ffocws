#pragma once

// ---- Identity ----------------------------------------------------------------
#define FFOCWS_BOARD "FfocwsB-1"
#ifndef FFOCWS_FW_VERSION
#define FFOCWS_FW_VERSION "0.0.0-dev"
#endif

// ---- Pins (ESP32 DevKit) -----------------------------------------------------
// PN532 in I2C mode (set the module's switches/jumpers to I2C).
#define PIN_I2C_SDA 21
#define PIN_I2C_SCL 22
#define PIN_PN532_IRQ 4
#define PIN_PN532_RST 5
// Feedback outputs. Which ones are used is chosen in admin and saved in NVS.
#define PIN_BUZZER 25  // active or passive piezo; passive gets a tone
#define PIN_LED 26     // LED + resistor to GND

// ---- Detection ---------------------------------------------------------------
#define NFC_POLL_INTERVAL_MS 200  // how often to look for a tag
#define NFC_READ_TIMEOUT_MS 50    // how long one look may block
#define NFC_MISSES_TO_EMPTY 5     // consecutive misses before "lifted" (~1 s)

// ---- BLE (must match docs/ble-protocol.md and the Android app) ---------------
#define BLE_NAME_PREFIX "ffocws-"
#define BLE_SERVICE_UUID "6c439e11-e436-4b4d-894d-e6616bc3a921"
#define BLE_STATE_UUID "d2691195-bafe-4e47-806f-3ba2b4737e7b"   // read, notify: 0 empty, 1 occupied
#define BLE_CONFIG_UUID "3fd6fadc-2934-4c92-bcf8-f409c7c5625c"  // write: "feedback=buzzer|led|both"
#define BLE_INFO_UUID "7f242452-7b0b-4a19-8bc0-7fbf725d8a8d"    // read: "FfocwsB-1 <version> <feedback>"
