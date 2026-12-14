#include "presence.h"

#include "config.h"
#include "nfc.h"

namespace {
bool ok = false;
bool isOccupied = false;
uint8_t hits = 0;
uint8_t errorsInARow = 0;
String currentTag;
uint32_t lastPoll = 0;
uint32_t lastSeen = 0;
uint32_t lastInitTry = 0;
uint32_t lastErrorReport = 0;
presence::ChangeHandler handler = nullptr;

void set(bool now) {
  if (now == isOccupied) return;
  isOccupied = now;
  if (handler) handler(now);
}

void tryInit() {
  lastInitTry = millis();
  errorsInARow = 0;
  bool wasOk = ok;
  ok = nfc::begin();
  if (!ok && (wasOk || lastErrorReport == 0)) {
    Serial.println("ERR PN532 not found: check wiring and that the module is in I2C mode");
    lastErrorReport = millis();
  }
}

void tagSeen(const String &uid, uint32_t now) {
  lastSeen = now;
  if (isOccupied) return;
  // Count reads of any tag in a row before calling it placed. Not the same UID: a phone's own NFC
  // (card emulation) answers with a random UID (first byte 0x08) that changes every time, and with
  // several cards in the field anticollision can pick a different one on each poll.
  // The UID is kept only for the log.
  currentTag = uid;
  if (++hits >= NFC_PLACE_CONFIRM_READS) {
    hits = 0;
    Serial.printf("STATE occupied tag=%s\n", currentTag.c_str());
    set(true);
  }
}

void tagMissed(uint32_t now) {
  if (isOccupied) {
    if (now - lastSeen >= NFC_LIFT_GRACE_MS) {
      Serial.printf("STATE empty tag=%s\n", currentTag.c_str());
      currentTag = "";
      set(false);
    }
    return;
  }
  hits = 0;
  currentTag = "";
}
}  // namespace

namespace presence {

void begin() { tryInit(); }

void update() {
  const uint32_t now = millis();

  if (!ok) {
    // Keep checking "lifted" while the reader is down, so a session can still end.
    tagMissed(now);
    if (now - lastInitTry >= NFC_RETRY_INIT_MS) tryInit();
    return;
  }

  String uid;
  switch (nfc::service(uid)) {
    case nfc::Result::Found:
      errorsInARow = 0;
      tagSeen(uid, now);
      break;
    case nfc::Result::None:
      errorsInARow = 0;
      tagMissed(now);
      break;
    case nfc::Result::Error:
      tagMissed(now);
      if (++errorsInARow >= NFC_ERRORS_TO_RESET) {
        Serial.println("ERR PN532 stopped answering, resetting it");
        tryInit();
        return;
      }
      break;
    case nfc::Result::Busy:
      return;
    case nfc::Result::Idle:
      break;
  }

  if (now - lastPoll >= NFC_POLL_INTERVAL_MS) {
    lastPoll = now;
    if (!nfc::startPoll()) {
      tagMissed(now);
      if (++errorsInARow >= NFC_ERRORS_TO_RESET) {
        Serial.println("ERR PN532 stopped answering, resetting it");
        tryInit();
      }
    }
  }

  // A few I2C errors (the PN532 waking up) are normal; a steady stream points at wiring.
  if (now - lastErrorReport >= 10000) {
    lastErrorReport = now;
    uint32_t e = nfc::takeErrorCount();
    if (e > 20) Serial.printf("WARN PN532 i2c errors=%u in 10 s: check SDA/SCL wiring, pull-ups and power\n", (unsigned)e);
  }
}

bool occupied() { return isOccupied; }
bool readerOk() { return ok; }
const String &tag() { return currentTag; }
void onChange(ChangeHandler h) { handler = h; }

}  // namespace presence
