#pragma once
#include <Arduino.h>

// Turns raw NFC reads into "placed" / "lifted" with debounce.
//   placed: NFC_PLACE_CONFIRM_READS reads in a row
//   lifted: no read for NFC_LIFT_GRACE_MS (a missed read or two doesn't end the session)
namespace presence {
void begin();
void update();  // call from loop(); polls on its own schedule
bool occupied();
bool readerOk();
const String &tag();  // UID of the tag that started the current session, "" when empty

using ChangeHandler = void (*)(bool occupied);
void onChange(ChangeHandler handler);
}  // namespace presence
