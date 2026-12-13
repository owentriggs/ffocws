#include "feedback.h"

#include <Arduino.h>

#include "config.h"
#include "settings.h"

namespace {
bool useBuzzer() { return settings::feedback() != Feedback::Led; }
bool useLed() { return settings::feedback() != Feedback::Buzzer; }

// TODO: make these non-blocking if they start to delay NFC polling.
void pulse(unsigned freq, unsigned ms) {
  if (useLed()) digitalWrite(PIN_LED, HIGH);
  if (useBuzzer()) tone(PIN_BUZZER, freq, ms);
  delay(ms);
  if (useLed()) digitalWrite(PIN_LED, LOW);
}
}  // namespace

namespace feedback {

void begin() {
  pinMode(PIN_LED, OUTPUT);
  digitalWrite(PIN_LED, LOW);
  pinMode(PIN_BUZZER, OUTPUT);
}

void placed() { pulse(2000, 80); }

void lifted() {
  pulse(1200, 60);
  delay(60);
  pulse(1200, 60);
}

void error() { pulse(400, 300); }

}  // namespace feedback
