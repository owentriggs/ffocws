#pragma once
#include <Arduino.h>

// Low-level PN532 access (I2C). No debouncing here; see presence.h.
namespace nfc {
bool begin();     // (re)initialises the PN532; false if it doesn't answer
bool alive();     // true if the PN532 still answers a firmware-version request
// Looks for an ISO14443A tag once (blocks up to NFC_READ_TIMEOUT_MS). Fills uidHex when found.
bool poll(String &uidHex);
}  // namespace nfc
