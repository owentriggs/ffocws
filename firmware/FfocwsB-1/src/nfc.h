#pragma once
#include <Arduino.h>

namespace nfc {
bool begin();  // false if the PN532 doesn't answer
// Looks for a tag once (blocks up to NFC_READ_TIMEOUT_MS). Fills uidHex when found.
bool poll(String &uidHex);
}  // namespace nfc
