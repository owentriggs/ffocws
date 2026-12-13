/*
 * FfocwsB-1 (Beta-1) firmware skeleton.
 *
 * - Reads an NFC sticker on the phone/case with a PN532 (I2C) to tell "occupied" from "empty".
 *   (The product's decided detection is Qi charger current via INA219; NFC is for early testing.)
 * - Gives feedback on a buzzer, an LED or both, chosen in admin and saved in NVS.
 * - Advertises over BLE and notifies the phone app when the state changes.
 * - Takes config lines over serial (from admin after flashing) or BLE: "info", "feedback=led", "help".
 */
#include <Arduino.h>

#include "ble_link.h"
#include "config.h"
#include "feedback.h"
#include "nfc.h"
#include "settings.h"

namespace {
bool nfcOk = false;
bool occupied = false;
uint8_t misses = 0;
String currentTag;
uint32_t lastPoll = 0;
String serialLine;

void readSerial() {
  while (Serial.available()) {
    char c = static_cast<char>(Serial.read());
    if (c == '\n' || c == '\r') {
      String reply = settings::handleLine(serialLine);
      if (!reply.isEmpty()) Serial.println(reply);
      serialLine = "";
    } else if (serialLine.length() < 64) {
      serialLine += c;
    }
  }
}

void setOccupied(bool now, const String &tag) {
  if (now == occupied) return;
  occupied = now;
  Serial.printf("STATE %s%s%s\n", now ? "occupied" : "empty", now ? " tag=" : "", now ? tag.c_str() : "");
  ble_link::setOccupied(now);
  if (now) feedback::placed(); else feedback::lifted();
}

void pollNfc() {
  String uid;
  if (nfc::poll(uid)) {
    misses = 0;
    // TODO: only accept tags paired to this dock (allowlist in NVS, set from the app).
    currentTag = uid;
    setOccupied(true, uid);
  } else if (occupied && ++misses >= NFC_MISSES_TO_EMPTY) {
    // Debounce: a single missed read doesn't count as "lifted".
    setOccupied(false, currentTag);
  }
}
}  // namespace

void setup() {
  Serial.begin(115200);
  delay(200);
  settings::begin();
  // Version banner: admin reads this line after flashing to verify the board.
  Serial.printf("FFOCWS %s\n", settings::infoLine().c_str());

  feedback::begin();
  nfcOk = nfc::begin();
  if (!nfcOk) {
    Serial.println("ERR PN532 not found: check wiring and that the module is in I2C mode");
    feedback::error();
  }
  ble_link::begin();
}

void loop() {
  readSerial();
  if (nfcOk && millis() - lastPoll >= NFC_POLL_INTERVAL_MS) {
    lastPoll = millis();
    pollNfc();
  }
  // TODO: later iterations read Qi coil current from an INA219 instead of NFC.
}
