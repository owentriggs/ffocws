#include "feedback.h"

#include <Arduino.h>

#include "config.h"
#include "settings.h"

namespace {
// One step: buzzer frequency (0 = silent) and LED on/off for `ms`.
struct Step {
  uint16_t freq;
  bool led;
  uint16_t ms;
};
struct Pattern {
  const Step *steps;
  uint8_t count;
};

const Step kPlaced[] = {{1800, true, 70}, {0, false, 40}, {2400, true, 90}};
const Step kLifted[] = {{1400, true, 70}, {0, false, 60}, {1000, true, 70}};
const Step kPaired[] = {{1600, true, 60}, {0, false, 40}, {2000, true, 60}, {0, false, 40}, {2600, true, 90}};
const Step kTest[] = {{2000, true, 120}};
const Step kError[] = {{400, true, 400}, {0, false, 200}, {400, true, 400}};

const Pattern P_PLACED = {kPlaced, 3};
const Pattern P_LIFTED = {kLifted, 3};
const Pattern P_PAIRED = {kPaired, 5};
const Pattern P_TEST = {kTest, 1};
const Pattern P_ERROR = {kError, 3};

volatile const Pattern *requested = nullptr;  // set from any task, taken in update()
const Pattern *playing = nullptr;
uint8_t stepIndex = 0;
uint32_t stepStart = 0;
bool ledIdle = false;  // LED state between patterns: on while a phone is docked
bool buzzerPwm = false;  // buzzer pin currently driven by LEDC (passive) rather than GPIO (active)

// Matches the buzzer pin's driver to the saved buzzer type (it can change at runtime).
void setupBuzzerPin() {
  const bool wantPwm = settings::buzzerType() == BuzzerType::Passive;
  if (wantPwm == buzzerPwm) return;
  if (wantPwm) {
    ledcAttach(PIN_BUZZER, 2000, 8);
    ledcWriteTone(PIN_BUZZER, 0);
  } else {
    ledcDetach(PIN_BUZZER);
    pinMode(PIN_BUZZER, OUTPUT);
    digitalWrite(PIN_BUZZER, LOW);
  }
  buzzerPwm = wantPwm;
}

bool useBuzzer() {
  Feedback f = settings::feedback();
  return f == Feedback::Buzzer || f == Feedback::Both;
}
bool useLed() {
  Feedback f = settings::feedback();
  return f == Feedback::Led || f == Feedback::Both;
}

void led(bool on) { digitalWrite(PIN_LED, (on == (LED_ACTIVE_HIGH == 1)) ? HIGH : LOW); }

void buzz(uint16_t freq) {
  if (settings::buzzerType() == BuzzerType::Active) {
    // Active buzzers make their own tone: just switch them.
    digitalWrite(PIN_BUZZER, freq ? HIGH : LOW);
  } else {
    ledcWriteTone(PIN_BUZZER, freq);  // 0 = silent
  }
}

void applyStep(const Step &s) {
  buzz(useBuzzer() ? s.freq : 0);
  led(useLed() && s.led);
}

void finish() {
  buzz(0);
  led(useLed() && ledIdle);
  playing = nullptr;
}

void request(const Pattern &p) { requested = &p; }
}  // namespace

namespace feedback {

void begin() {
  pinMode(PIN_LED, OUTPUT);
  led(false);
  pinMode(PIN_BUZZER, OUTPUT);
  digitalWrite(PIN_BUZZER, LOW);
  setupBuzzerPin();
}

void update() {
  const Pattern *next = const_cast<const Pattern *>(requested);
  if (next) {
    requested = nullptr;
    // In LED modes the LED stays on while a phone is docked.
    if (next == &P_PLACED) ledIdle = true;
    if (next == &P_LIFTED) ledIdle = false;
    playing = next;
    stepIndex = 0;
    stepStart = millis();
    setupBuzzerPin();
    applyStep(playing->steps[0]);
    return;
  }
  if (!playing) return;
  if (millis() - stepStart < playing->steps[stepIndex].ms) return;
  if (++stepIndex >= playing->count) {
    finish();
    return;
  }
  stepStart = millis();
  applyStep(playing->steps[stepIndex]);
}

void placed() { request(P_PLACED); }
void lifted() { request(P_LIFTED); }
void paired() { request(P_PAIRED); }
void test() { request(P_TEST); }
void error() { request(P_ERROR); }

}  // namespace feedback
