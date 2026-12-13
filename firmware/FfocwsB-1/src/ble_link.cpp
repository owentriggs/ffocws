#include "ble_link.h"

#include <BLE.h>

#include "config.h"
#include "feedback.h"
#include "settings.h"

namespace {
BLEServer server;
BLECharacteristic stateChr;
BLECharacteristic infoChr;
BLECharacteristic configChr;
BLESecurity security;
bool secure = false;  // a setup code is set: pairing with the passkey is required

// Connections waiting to finish pairing, so strangers can be dropped after BLE_AUTH_TIMEOUT_MS.
struct Pending {
  uint16_t handle;
  uint32_t since;
  bool used;
};
Pending pending[CONFIG_BT_ACL_CONNECTIONS];
portMUX_TYPE pendingLock = portMUX_INITIALIZER_UNLOCKED;

volatile bool authSucceeded = false;
size_t knownBonds = 0;

void addPending(uint16_t handle) {
  portENTER_CRITICAL(&pendingLock);
  for (auto &p : pending) {
    if (!p.used) {
      p = {handle, millis(), true};
      break;
    }
  }
  portEXIT_CRITICAL(&pendingLock);
}

void removePending(uint16_t handle) {
  portENTER_CRITICAL(&pendingLock);
  for (auto &p : pending)
    if (p.used && p.handle == handle) p.used = false;
  portEXIT_CRITICAL(&pendingLock);
}

String advertisedName() {
  // Last 2 bytes of the dock id (BT MAC), e.g. "ffocws-E5F6".
  String tail = settings::dockId().substring(8);
  tail.toUpperCase();
  return BLE_NAME_PREFIX + tail;
}

void startAdvertising() {
  if (server.getConnectedCount() >= CONFIG_BT_ACL_CONNECTIONS) return;
  BLE.startAdvertising();
}
}  // namespace

namespace ble_link {

void begin() {
  secure = settings::paired();
  const String name = advertisedName();

  BTStatus status = BLE.begin(name);
  if (!status) {
    Serial.printf("ERR BLE init failed (%s)\n", status.toString());
    return;
  }

  security = BLE.getSecurity();
  if (secure) {
    // The phone shows a passkey prompt; the user types the 6-digit setup code from the dock's
    // label. The dock "displays" it in the BLE sense (it already knows it), so DisplayOnly.
    security.setStaticPassKey(settings::setupCode());
    security.setIOCapability(BLEIOCapability::DisplayOnly);
    security.setAuthenticationMode(true, true, true);  // bonding, MITM, LE Secure Connections
    security.onAuthenticationComplete([](const BLEConnInfo &conn, bool success) {
      Serial.printf("BLE pairing %s with %s\n", success ? "ok" : "FAILED", conn.getAddress().toString().c_str());
      if (success) {
        removePending(conn.getHandle());
        authSucceeded = true;
      }
    });
  } else {
    // Open mode (no setup code yet): for bench testing only. Admin sets a code with pair=NNNNNN.
    security.setIOCapability(BLEIOCapability::NoInputNoOutput);
    security.setAuthenticationMode(false, false, true);
  }
  knownBonds = security.getBondedDevices().size();

  server = BLE.createServer();
  server.onConnect([](BLEServer &, const BLEConnInfo &conn) {
    Serial.printf("BLE connected: %s\n", conn.getAddress().toString().c_str());
    if (secure && !conn.isAuthenticated()) {
      addPending(conn.getHandle());
      // Ask the phone to pair (or, if already bonded, to encrypt with the stored keys) right away,
      // rather than waiting for its first protected read.
      security.startSecurity(conn);
    }
    startAdvertising();  // a second phone (e.g. the owner's other phone) can still find the dock
  });
  server.onDisconnect([](BLEServer &, const BLEConnInfo &conn, uint8_t reason) {
    Serial.printf("BLE disconnected: %s (0x%02X)\n", conn.getAddress().toString().c_str(), reason);
    removePending(conn.getHandle());
  });
  server.advertiseOnDisconnect(true);

  // Once a code is set, everything except the CCCD needs an authenticated (passkey) link.
  const BLEPermission readPerm = secure ? BLEPermission::ReadAuthenticated : BLEPermission::ReadOpen;
  const BLEPermission writePerm = secure ? BLEPermission::WriteAuthenticated : BLEPermission::WriteOpen;

  BLEService service = server.createService(BLEUUID(BLE_SERVICE_UUID));

  stateChr = service.createCharacteristic(BLEUUID(BLE_STATE_UUID), BLEProperty::Read | BLEProperty::Notify, readPerm);
  uint8_t empty = 0;
  stateChr.setValue(&empty, 1);

  configChr = service.createCharacteristic(BLEUUID(BLE_CONFIG_UUID), BLEProperty::Write, writePerm);
  configChr.onWrite([](BLECharacteristic &chr, const BLEConnInfo &conn) {
    String reply = settings::handleLine(chr.getStringValue(), Source::Ble);
    Serial.printf("BLE config from %s: %s\n", conn.getAddress().toString().c_str(), reply.c_str());
  });

  infoChr = service.createCharacteristic(BLEUUID(BLE_INFO_UUID), BLEProperty::Read, readPerm);
  infoChr.setValue(settings::infoLine());

  status = server.start();
  if (!status) {
    Serial.printf("ERR BLE server start failed (%s)\n", status.toString());
    return;
  }

  BLEAdvertising adv = BLE.getAdvertising();
  adv.addServiceUUID(BLEUUID(BLE_SERVICE_UUID));
  adv.setScanResponse(true);  // the name goes in the scan response; the 128-bit UUID fills the advert
  adv.start();
  Serial.printf("BLE advertising as %s, %s, %u bond(s)\n", name.c_str(),
                secure ? "passkey pairing required" : "OPEN (no setup code set)", (unsigned)knownBonds);
}

void update() {
  if (authSucceeded) {
    authSucceeded = false;
    size_t bonds = security.getBondedDevices().size();
    if (bonds > knownBonds) feedback::paired();  // a new phone, not a bonded one reconnecting
    knownBonds = bonds;
  }

  if (!secure) return;
  uint16_t drop[CONFIG_BT_ACL_CONNECTIONS];
  size_t n = 0;
  portENTER_CRITICAL(&pendingLock);
  for (auto &p : pending) {
    if (p.used && millis() - p.since >= BLE_AUTH_TIMEOUT_MS) {
      drop[n++] = p.handle;
      p.used = false;
    }
  }
  portEXIT_CRITICAL(&pendingLock);
  for (size_t i = 0; i < n; i++) {
    Serial.println("BLE dropping a connection that didn't pair in time");
    server.disconnect(drop[i]);
  }
}

void setOccupied(bool occupied) {
  if (!stateChr) return;
  uint8_t v = occupied ? 1 : 0;
  stateChr.setValue(&v, 1);
  // Notify each subscribed phone, but only over a paired link once a setup code is set.
  for (uint16_t handle : stateChr.getSubscribedConnections()) {
    if (secure && !server.getConnInfo(handle).isAuthenticated()) continue;
    stateChr.notify(handle, &v, 1);
  }
}

void refreshInfo() {
  if (infoChr) infoChr.setValue(settings::infoLine());
}

void forgetAll() {
  if (!server) return;
  for (const BLEConnInfo &c : server.getConnections()) server.disconnect(c.getHandle());
  BTStatus s = security.deleteAllBonds();
  knownBonds = 0;
  Serial.printf("BLE bonds deleted (%s)\n", s.toString());
}

size_t connectedCount() { return server ? server.getConnectedCount() : 0; }
size_t bondCount() { return security ? security.getBondedDevices().size() : 0; }

}  // namespace ble_link
