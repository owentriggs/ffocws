#include "nfc.h"

#include <Wire.h>

#include "config.h"

namespace {
constexpr uint8_t kAddr = 0x24;  // PN532 7-bit I2C address
constexpr uint8_t kHostToPn532 = 0xD4;
constexpr uint8_t kPn532ToHost = 0xD5;

constexpr uint8_t kCmdGetFirmwareVersion = 0x02;
constexpr uint8_t kCmdSamConfiguration = 0x14;
constexpr uint8_t kCmdRfConfiguration = 0x32;
constexpr uint8_t kCmdInListPassiveTarget = 0x4A;

constexpr uint32_t kAckTimeoutMs = 30;
constexpr uint32_t kStatusPollMs = 5;  // how often to read the status byte when IRQ isn't wired

enum class Op : uint8_t { Idle, WaitAck, WaitResponse };
Op op = Op::Idle;
uint32_t opStart = 0;
uint32_t lastStatusPoll = 0;
bool irqWorks = false;
uint32_t errors = 0;

// ---- Low level ---------------------------------------------------------------

bool irqLow() { return digitalRead(PIN_PN532_IRQ) == LOW; }

// Writes one command frame. The first transaction after the PN532 has been idle can be NACKed
// while it wakes up, so a NACK is retried a few times.
bool writeCommand(uint8_t cmd, const uint8_t *params, uint8_t n) {
  uint8_t frame[32];
  if (n > sizeof(frame) - 9) return false;
  const uint8_t len = n + 2;  // TFI + command + params
  uint8_t i = 0;
  frame[i++] = 0x00;  // preamble
  frame[i++] = 0x00;  // start code
  frame[i++] = 0xFF;
  frame[i++] = len;
  frame[i++] = static_cast<uint8_t>(0x100 - len);
  frame[i++] = kHostToPn532;
  frame[i++] = cmd;
  uint8_t sum = kHostToPn532 + cmd;
  for (uint8_t k = 0; k < n; k++) {
    frame[i++] = params[k];
    sum += params[k];
  }
  frame[i++] = static_cast<uint8_t>(0x100 - sum);
  frame[i++] = 0x00;  // postamble

  for (uint8_t attempt = 0; attempt < 4; attempt++) {
    Wire.beginTransmission(kAddr);
    Wire.write(frame, i);
    if (Wire.endTransmission() == 0) return true;
    errors++;
    delay(2);  // give it time to wake
  }
  return false;
}

// One read transaction. The PN532 always sends a status byte first: bit 0 set = data ready.
// Returns the number of bytes read into buf (status byte included), 0 on a bus error.
size_t readRaw(uint8_t *buf, size_t n) {
  size_t got = Wire.requestFrom(kAddr, n);
  if (got != n) {
    errors++;
    while (Wire.available()) Wire.read();
    return 0;
  }
  for (size_t k = 0; k < n; k++) buf[k] = Wire.read();
  return n;
}

// True when the PN532 has an ACK or response for us. With IRQ this doesn't touch the bus.
bool ready() {
  if (irqWorks) return irqLow();
  uint32_t now = millis();
  if (now - lastStatusPoll < kStatusPollMs) return false;
  lastStatusPoll = now;
  uint8_t status = 0;
  return readRaw(&status, 1) == 1 && (status & 0x01);
}

bool waitReady(uint32_t timeoutMs) {
  uint32_t start = millis();
  while (millis() - start < timeoutMs) {
    if (ready()) return true;
    delay(1);
  }
  return false;
}

bool readAck() {
  static const uint8_t kAck[] = {0x00, 0x00, 0xFF, 0x00, 0xFF, 0x00};
  uint8_t buf[7];
  if (!readRaw(buf, sizeof(buf)) || !(buf[0] & 0x01)) return false;
  if (memcmp(buf + 1, kAck, sizeof(kAck)) != 0) {
    errors++;
    return false;
  }
  return true;
}

// Reads a response frame to `cmd`. Copies the data after the response code into out
// and returns its length, or -1 on a bad frame.
int readResponse(uint8_t cmd, uint8_t *out, size_t outMax) {
  uint8_t buf[64];  // room for a tag that also sends an ATS (e.g. a phone's own NFC)
  if (!readRaw(buf, sizeof(buf)) || !(buf[0] & 0x01)) return -1;
  // Find the start code 00 FF after the status byte (the preamble is optional).
  size_t p = 1;
  while (p + 1 < sizeof(buf) && !(buf[p] == 0x00 && buf[p + 1] == 0xFF)) p++;
  p += 2;
  if (p + 2 >= sizeof(buf)) return errors++, -1;
  const uint8_t len = buf[p];
  if (static_cast<uint8_t>(len + buf[p + 1]) != 0 || len < 2 || p + 2 + len + 1 > sizeof(buf)) return errors++, -1;
  const uint8_t *body = buf + p + 2;  // TFI, response code, data
  uint8_t sum = 0;
  for (uint8_t k = 0; k <= len; k++) sum += body[k];  // includes DCS
  if (sum != 0 || body[0] != kPn532ToHost || body[1] != cmd + 1) return errors++, -1;
  const size_t n = len - 2;
  if (n > outMax) return errors++, -1;
  memcpy(out, body + 2, n);
  return static_cast<int>(n);
}

// A whole command, blocking up to timeoutMs. Used only at init.
int command(uint8_t cmd, const uint8_t *params, uint8_t n, uint8_t *out, size_t outMax, uint32_t timeoutMs) {
  if (!writeCommand(cmd, params, n)) return -1;
  if (!waitReady(kAckTimeoutMs) || !readAck()) return -1;
  if (!waitReady(timeoutMs)) return -1;
  return readResponse(cmd, out, outMax);
}

void hardReset() {
  pinMode(PIN_PN532_RST, OUTPUT);
  digitalWrite(PIN_PN532_RST, LOW);
  delay(20);
  digitalWrite(PIN_PN532_RST, HIGH);
  delay(60);  // PN532 start-up
}

bool busStarted = false;

void startBus() {
  if (busStarted) Wire.end();  // re-init: release a bus a hung PN532 may be holding
  busStarted = true;
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL, PN532_I2C_HZ);
  Wire.setTimeOut(25);
}
}  // namespace

namespace nfc {

bool begin() {
  op = Op::Idle;
  pinMode(PIN_PN532_IRQ, INPUT_PULLUP);
  startBus();
  hardReset();

  // Learn whether IRQ is wired: poll the status byte for this first command and see if IRQ
  // went low with it.
  irqWorks = false;
  uint8_t fw[4];
  bool irqSeen = false;
  int n = -1;
  if (writeCommand(kCmdGetFirmwareVersion, nullptr, 0) && waitReady(kAckTimeoutMs) && readAck()) {
    uint32_t start = millis();
    while (millis() - start < 100) {
      if (irqLow()) irqSeen = true;
      if (ready()) {
        if (irqLow()) irqSeen = true;
        n = readResponse(kCmdGetFirmwareVersion, fw, sizeof(fw));
        break;
      }
      delay(1);
    }
  }
  if (n != 4) return false;
  irqWorks = irqSeen;
  Serial.printf("PN532 found: chip PN5%02X, firmware %u.%u, IRQ %s\n", fw[0], fw[1], fw[2],
                irqWorks ? "in use" : "not seen (polling status instead)");

  uint8_t out[8];
  // Normal mode, 1 s virtual-card timeout, use IRQ.
  const uint8_t sam[] = {0x01, 0x14, 0x01};
  if (command(kCmdSamConfiguration, sam, sizeof(sam), out, sizeof(out), 100) < 0) return false;
  // Try to activate a tag once per poll so "no tag" comes back in a few ms
  // (MxRtyATR, MxRtyPSL, MxRtyPassiveActivation).
  const uint8_t retries[] = {0x05, 0xFF, 0x01, 0x01};
  if (command(kCmdRfConfiguration, retries, sizeof(retries), out, sizeof(out), 100) < 0) return false;
  return true;
}

bool startPoll() {
  if (op != Op::Idle) return false;
  const uint8_t params[] = {0x01, 0x00};  // max 1 target, 106 kbps type A
  if (!writeCommand(kCmdInListPassiveTarget, params, sizeof(params))) return false;
  op = Op::WaitAck;
  opStart = millis();
  return true;
}

Result service(String &uidHex) {
  if (op == Op::Idle) return Result::Idle;
  const uint32_t timeout = op == Op::WaitAck ? kAckTimeoutMs : NFC_READ_TIMEOUT_MS;
  if (!ready()) {
    if (millis() - opStart < timeout) return Result::Busy;
    errors++;
    op = Op::Idle;
    return Result::Error;
  }

  if (op == Op::WaitAck) {
    if (!readAck()) {
      op = Op::Idle;
      return Result::Error;
    }
    op = Op::WaitResponse;
    opStart = millis();
    return Result::Busy;
  }

  op = Op::Idle;
  uint8_t d[56];
  int n = readResponse(kCmdInListPassiveTarget, d, sizeof(d));
  if (n < 1) return Result::Error;
  if (d[0] == 0) return Result::None;  // NbTg = 0
  // Tg, SENS_RES (2), SEL_RES, NFCIDLength, NFCID...
  if (n < 6) return Result::Error;
  const uint8_t idLen = d[5];
  if (idLen == 0 || idLen > 10 || 6 + idLen > n) return Result::Error;
  uidHex = "";
  for (uint8_t k = 0; k < idLen; k++) {
    char hex[3];
    snprintf(hex, sizeof(hex), "%02x", d[6 + k]);
    uidHex += hex;
  }
  return Result::Found;
}

bool irqInUse() { return irqWorks; }

uint32_t takeErrorCount() {
  uint32_t e = errors;
  errors = 0;
  return e;
}

}  // namespace nfc
