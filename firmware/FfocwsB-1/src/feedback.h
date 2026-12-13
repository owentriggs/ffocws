#pragma once

// Buzzer and/or LED feedback, per the saved mode (settings::feedback()). Non-blocking:
// calls only queue a pattern, update() plays it. Safe to call from BLE callbacks.
namespace feedback {
void begin();
void update();     // call from loop()
void placed();     // phone put on the dock: rising chirp; LED blinks, then stays on
void lifted();     // phone taken off: two falling beeps; LED blinks, then off
void paired();     // a phone finished pairing
void test();       // short confirmation after a config change
void error();      // long low beep, LED slow blink
}  // namespace feedback
