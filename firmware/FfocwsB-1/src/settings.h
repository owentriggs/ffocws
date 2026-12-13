#pragma once
#include <Arduino.h>

enum class Feedback : uint8_t { Buzzer = 0, Led = 1, Both = 2, Off = 3 };
enum class BuzzerType : uint8_t { Passive = 0, Active = 1 };
// Where a config line came from. Some commands are serial only (admin at the bench).
enum class Source : uint8_t { Serial, Ble };

namespace settings {
void begin();

Feedback feedback();
BuzzerType buzzerType();

// 6-digit setup code used as the BLE static passkey. 0 = none set (open, dev only).
uint32_t setupCode();
bool paired();

// Dock id: BT MAC as 12 lowercase hex chars. Equals the BLE public address the phone scans.
const String &dockId();

// "FfocwsB-1 <version> <feedback> id=<dockId> paired=<0|1>"
String infoLine();

// Handles one config line and returns the reply ("OK ..." or "ERR ...").
//   info | help | status | test
//   feedback=buzzer|led|both|off      buzzer=passive|active
//   forget                            delete all phone bonds
//   pair=NNNNNN   (serial only)       set the setup code, then reboots
//   unpair        (serial only)       clear the code and all bonds, then reboots
//   restart       (serial only)
String handleLine(String line, Source from);

// Work that must not run inside a BLE callback (bond deletion, reboot). Call from loop().
void service();
}  // namespace settings
