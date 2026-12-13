#include "nfc.h"

#include <Adafruit_PN532.h>
#include <Wire.h>

#include "config.h"

namespace {
Adafruit_PN532 pn532(PIN_PN532_IRQ, PIN_PN532_RST, &Wire);
}

namespace nfc {

bool begin() {
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  if (!pn532.begin()) return false;
  uint32_t version = pn532.getFirmwareVersion();
  if (!version) return false;
  Serial.printf("PN532 found, chip PN5%02X, firmware %u.%u\n", (unsigned)((version >> 24) & 0xFF),
                (unsigned)((version >> 16) & 0xFF), (unsigned)((version >> 8) & 0xFF));
  pn532.SAMConfig();
  return true;
}

bool poll(String &uidHex) {
  uint8_t uid[7] = {0};
  uint8_t uidLength = 0;
  if (!pn532.readPassiveTargetID(PN532_MIFARE_ISO14443A, uid, &uidLength, NFC_READ_TIMEOUT_MS)) return false;
  uidHex = "";
  for (uint8_t i = 0; i < uidLength; i++) {
    if (uid[i] < 0x10) uidHex += '0';
    uidHex += String(uid[i], HEX);
  }
  return true;
}

}  // namespace nfc
