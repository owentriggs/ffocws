#pragma once
#include <Arduino.h>

enum class Feedback : uint8_t { Buzzer = 0, Led = 1, Both = 2 };

namespace settings {
void begin();
Feedback feedback();
void setFeedback(Feedback f);
const char *feedbackName(Feedback f);
bool parseFeedback(const String &s, Feedback &out);

// Handles one config line ("feedback=led", "info", "help"), from serial or BLE.
// Returns the reply to send back.
String handleLine(String line);
String infoLine();
}  // namespace settings
