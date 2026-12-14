#include "settings.h"

#include <Preferences.h>
#include <esp_mac.h>

#include "ble_link.h"
#include "config.h"
#include "feedback.h"
#include "nfc.h"
#include "presence.h"

namespace {
Preferences prefs;
Feedback currentFeedback = Feedback::Buzzer;
BuzzerType currentBuzzer = BuzzerType::Passive;
uint32_t currentCode = 0;
String id;

// Deferred work, done in service() from loop().
volatile bool pendingForget = false;
volatile uint32_t restartAt = 0;  // millis() to reboot at, 0 = no reboot pending

const char *feedbackName(Feedback f) {
  switch (f) {
    case Feedback::Led: return "led";
    case Feedback::Both: return "both";
    case Feedback::Off: return "off";
    default: return "buzzer";
  }
}

bool parseFeedback(const String &s, Feedback &out) {
  if (s == "buzzer") out = Feedback::Buzzer;
  else if (s == "led") out = Feedback::Led;
  else if (s == "both") out = Feedback::Both;
  else if (s == "off") out = Feedback::Off;
  else return false;
  return true;
}

// Exactly 6 ASCII digits. Leading zeros are allowed ("004211").
bool parseCode(const String &s, uint32_t &out) {
  if (s.length() != 6) return false;
  for (size_t i = 0; i < 6; i++)
    if (!isDigit(s[i])) return false;
  out = static_cast<uint32_t>(s.toInt());
  return true;
}

void scheduleRestart() { restartAt = millis() + 500; }
}  // namespace

namespace settings {

void begin() {
  prefs.begin("ffocws", false);
  uint8_t f = prefs.getUChar("feedback", static_cast<uint8_t>(Feedback::Buzzer));
  currentFeedback = f <= static_cast<uint8_t>(Feedback::Off) ? static_cast<Feedback>(f) : Feedback::Buzzer;
  currentBuzzer = prefs.getUChar("buzzer", 0) == 1 ? BuzzerType::Active : BuzzerType::Passive;
  currentCode = prefs.getULong("code", 0);
  if (currentCode > 999999) currentCode = 0;

  // The ESP32's BLE public address is its BT MAC (base MAC + 2), which is what a phone sees
  // when it scans. Using it as the dock id lets the app identify the dock without reading Info.
  uint8_t mac[6];
  esp_read_mac(mac, ESP_MAC_BT);
  char buf[13];
  snprintf(buf, sizeof(buf), "%02x%02x%02x%02x%02x%02x", mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
  id = buf;
}

Feedback feedback() { return currentFeedback; }
BuzzerType buzzerType() { return currentBuzzer; }
uint32_t setupCode() { return currentCode; }
bool paired() { return currentCode != 0; }
const String &dockId() { return id; }

String infoLine() {
  return String(FFOCWS_BOARD " " FFOCWS_FW_VERSION " ") + feedbackName(currentFeedback) + " id=" + id +
         " paired=" + (paired() ? "1" : "0");
}

String handleLine(String line, Source from) {
  line.trim();
  line.toLowerCase();
  if (line.isEmpty()) return "";
  const bool serial = from == Source::Serial;

  if (line == "info") return "OK " + infoLine();

  if (line == "help") {
    String h = "OK commands: info | status | test | feedback=buzzer|led|both|off | buzzer=passive|active | forget";
    if (serial) h += " | pair=NNNNNN | unpair | restart";
    return h;
  }

  if (line == "status") {
    return String("OK state=") + (presence::occupied() ? "occupied" : "empty") +
           " nfc=" + (presence::readerOk() ? "ok" : "missing") + " irq=" + (nfc::irqInUse() ? "yes" : "no") + " ble=" + ble_link::connectedCount() +
           " bonds=" + ble_link::bondCount() + " uptime=" + (millis() / 1000) + "s";
  }

  if (line == "test") {
    feedback::test();
    return "OK test";
  }

  if (line.startsWith("feedback=")) {
    Feedback f;
    if (!parseFeedback(line.substring(9), f)) return "ERR feedback must be buzzer, led, both or off";
    currentFeedback = f;
    prefs.putUChar("feedback", static_cast<uint8_t>(f));
    ble_link::refreshInfo();
    feedback::test();
    return String("OK feedback=") + feedbackName(f);
  }

  if (line.startsWith("buzzer=")) {
    String t = line.substring(7);
    if (t != "passive" && t != "active") return "ERR buzzer must be passive or active";
    currentBuzzer = t == "active" ? BuzzerType::Active : BuzzerType::Passive;
    prefs.putUChar("buzzer", static_cast<uint8_t>(currentBuzzer));
    feedback::test();
    return "OK buzzer=" + t;
  }

  if (line == "forget") {
    pendingForget = true;  // connected phones are dropped, so do it after the reply
    return "OK forget";
  }

  // Admin-only from here: the setup code must never be settable or readable over the air.
  if (line.startsWith("pair=") || line == "unpair" || line == "restart") {
    if (!serial) return "ERR serial only";
  }

  if (line.startsWith("pair=")) {
    uint32_t code;
    if (!parseCode(line.substring(5), code)) return "ERR pair needs exactly 6 digits";
    if (code == 0) return "ERR 000000 is not allowed";
    prefs.putULong("code", code);
    currentCode = code;
    // Bonds made under an older code (or none) must not survive a new code.
    pendingForget = true;
    scheduleRestart();  // BLE security and characteristic permissions are set up at boot
    return "OK pair";  // then reboots
  }

  if (line == "unpair") {
    prefs.remove("code");
    currentCode = 0;
    pendingForget = true;
    scheduleRestart();
    return "OK unpair";  // then reboots
  }

  if (line == "restart") {
    scheduleRestart();
    return "OK restart";
  }

  return "ERR unknown command, try help";
}

void service() {
  if (pendingForget) {
    pendingForget = false;
    ble_link::forgetAll();
  }
  if (restartAt && static_cast<int32_t>(millis() - restartAt) >= 0) {
    Serial.flush();
    ESP.restart();
  }
}

}  // namespace settings
