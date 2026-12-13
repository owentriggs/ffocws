#include "settings.h"

#include <Preferences.h>

#include "config.h"

namespace {
Preferences prefs;
Feedback current = Feedback::Buzzer;
}  // namespace

namespace settings {

void begin() {
  prefs.begin("ffocws", false);
  current = static_cast<Feedback>(prefs.getUChar("feedback", static_cast<uint8_t>(Feedback::Buzzer)));
}

Feedback feedback() { return current; }

void setFeedback(Feedback f) {
  current = f;
  prefs.putUChar("feedback", static_cast<uint8_t>(f));
}

const char *feedbackName(Feedback f) {
  switch (f) {
    case Feedback::Led: return "led";
    case Feedback::Both: return "both";
    default: return "buzzer";
  }
}

bool parseFeedback(const String &s, Feedback &out) {
  if (s == "buzzer") { out = Feedback::Buzzer; return true; }
  if (s == "led") { out = Feedback::Led; return true; }
  if (s == "both") { out = Feedback::Both; return true; }
  return false;
}

String infoLine() {
  return String(FFOCWS_BOARD " " FFOCWS_FW_VERSION " ") + feedbackName(current);
}

String handleLine(String line) {
  line.trim();
  line.toLowerCase();
  if (line.isEmpty()) return "";
  if (line == "info") return "OK " + infoLine();
  if (line == "help") return "OK commands: info | feedback=buzzer|led|both";
  if (line.startsWith("feedback=")) {
    Feedback f;
    if (!parseFeedback(line.substring(9), f)) return "ERR feedback must be buzzer, led or both";
    setFeedback(f);
    return String("OK feedback=") + feedbackName(f);
  }
  // TODO: "pair=NNNNNN" saves the 6-digit pairing code that admin sets after flashing
  //       (see docs/ble-protocol.md); ble_link then uses it as the static passkey.
  return "ERR unknown command, try help";
}

}  // namespace settings
