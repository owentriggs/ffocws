#include "presence.h"

#include "config.h"
#include "nfc.h"

namespace {
bool ok = false;
bool isOccupied = false;
uint8_t hits = 0;
String currentTag;
uint32_t lastPoll = 0;
uint32_t lastSeen = 0;
uint32_t lastInitTry = 0;
uint32_t lastHealthCheck = 0;
presence::ChangeHandler handler = nullptr;

void set(bool now) {
  if (now == isOccupied) return;
  isOccupied = now;
  if (handler) handler(now);
}

void tryInit() {
  lastInitTry = millis();
  ok = nfc::begin();
  if (!ok) Serial.println("ERR PN532 not found: check wiring and that the module is in I2C mode");
}
}  // namespace

namespace presence {

void begin() { tryInit(); }

void update() {
  const uint32_t now = millis();

  if (!ok) {
    if (now - lastInitTry >= NFC_RETRY_INIT_MS) tryInit();
    return;
  }
  if (now - lastPoll < NFC_POLL_INTERVAL_MS) return;
  lastPoll = now;

  String uid;
  if (nfc::poll(uid)) {
    lastSeen = now;
    if (!isOccupied) {
      // Count reads of the same tag in a row before calling it placed.
      if (uid != currentTag) {
        currentTag = uid;
        hits = 0;
      }
      if (++hits >= NFC_PLACE_CONFIRM_READS) {
        hits = 0;
        Serial.printf("STATE occupied tag=%s\n", currentTag.c_str());
        set(true);
      }
    }
    return;
  }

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
  // While empty, make sure the reader hasn't dropped off the bus (loose wire, brown-out).
  if (now - lastHealthCheck >= NFC_HEALTH_CHECK_MS) {
    lastHealthCheck = now;
    if (!nfc::alive()) {
      Serial.println("ERR PN532 stopped answering, reinitialising");
      tryInit();
    }
  }
}

bool occupied() { return isOccupied; }
bool readerOk() { return ok; }
const String &tag() { return currentTag; }
void onChange(ChangeHandler h) { handler = h; }

}  // namespace presence
