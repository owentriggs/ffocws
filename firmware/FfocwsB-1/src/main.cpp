/*
 * FfocwsB-1 (Beta-1) firmware.
 *
 * - Reads an NFC sticker on the phone/case with a PN532 (I2C): placed = session start,
 *   lifted (after a short grace) = session end. The product's decided detection is Qi charger
 *   current via an INA219; NFC is for early testing.
 * - Gives feedback on a buzzer, an LED, both or neither, saved in NVS (one firmware image).
 * - BLE GATT server (docs/ble-protocol.md): State notify, Config write, Info read. Once admin has set
 *   the 6-digit setup code (serial "pair=NNNNNN"), phones must pair with it as the BLE passkey.
 * - Config lines over serial (admin, after flashing) or BLE: see settings.h, or send "help".
 */
#include <Arduino.h>

#include "ble_link.h"
#include "config.h"
#include "feedback.h"
#include "presence.h"
#include "settings.h"

namespace {
String serialLine;

void readSerial() {
  while (Serial.available()) {
    char c = static_cast<char>(Serial.read());
    if (c == '\n' || c == '\r') {
      String reply = settings::handleLine(serialLine, Source::Serial);
      if (!reply.isEmpty()) Serial.println(reply);
      serialLine = "";
    } else if (serialLine.length() < 64) {
      serialLine += c;
    }
  }
}

void onPresence(bool occupied) {
  ble_link::setOccupied(occupied);
  if (occupied) feedback::placed();
  else feedback::lifted();
}
}  // namespace

void setup() {
  Serial.begin(115200);
  delay(200);
  settings::begin();
  // Version banner: admin reads this line after flashing to verify the board and get its id.
  Serial.printf("FFOCWS %s\n", settings::infoLine().c_str());

  feedback::begin();
  presence::onChange(onPresence);
  presence::begin();
  if (!presence::readerOk()) feedback::error();
  ble_link::begin();
  Serial.println("READY (send help for commands)");
}

void loop() {
  readSerial();
  presence::update();
  feedback::update();
  ble_link::update();
  settings::service();
  delay(5);
}
