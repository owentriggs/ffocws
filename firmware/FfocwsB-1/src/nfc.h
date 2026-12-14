#pragma once
#include <Arduino.h>

// Minimal PN532 driver over I2C, written for the ESP32's I2C driver:
// - never blocks for long: tag polls run as a small state machine driven from loop()
// - every timeout is real time (millis), not a count of attempts
// - uses the IRQ pin to know when the PN532 has an answer, so the bus is left alone while the
//   PN532 is busy (it NACKs or stretches the clock then); falls back to polling the status byte
//   if IRQ isn't wired
// - a NACK on the first byte is treated as the PN532 waking up and retried
// - recovers a hung chip or bus with a hardware reset on RST
// No debouncing here; see presence.h.
namespace nfc {

enum class Result : uint8_t {
  Idle,   // nothing in flight
  Busy,   // poll in flight, no answer yet
  Found,  // a tag answered; uid filled
  None,   // the PN532 answered: no tag in the field
  Error,  // no or bad answer from the PN532
};

// Resets and initialises the PN532 (blocks up to ~1 s). False if it doesn't answer.
bool begin();
// Starts one tag poll (InListPassiveTarget, ISO14443A). False if the command couldn't be sent.
bool startPoll();
// Drives the poll in flight. Call often; returns Found/None/Error once, then Idle.
Result service(String &uidHex);

bool irqInUse();
// I2C errors since the last call (NACKs, timeouts, bad frames). For diagnostics.
uint32_t takeErrorCount();

}  // namespace nfc
