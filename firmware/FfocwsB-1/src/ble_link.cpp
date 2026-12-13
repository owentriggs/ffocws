#include "ble_link.h"

#include <BLE2902.h>
#include <BLEDevice.h>
#include <BLEServer.h>
#include <BLEUtils.h>
#include <esp_mac.h>

#include "config.h"
#include "settings.h"

namespace {
BLEServer *server = nullptr;
BLECharacteristic *stateChar = nullptr;
BLECharacteristic *infoChar = nullptr;
bool isConnected = false;

class ServerCallbacks : public BLEServerCallbacks {
  void onConnect(BLEServer *) override { isConnected = true; }
  void onDisconnect(BLEServer *) override {
    isConnected = false;
    BLEDevice::startAdvertising();  // let the phone reconnect
  }
};

// Config writes use the same line format as serial.
class ConfigCallbacks : public BLECharacteristicCallbacks {
  void onWrite(BLECharacteristic *c) override {
    String reply = settings::handleLine(String(c->getValue().c_str()));
    Serial.printf("BLE config: %s\n", reply.c_str());
    infoChar->setValue(settings::infoLine().c_str());
  }
};

String deviceName() {
  uint8_t mac[6];
  esp_read_mac(mac, ESP_MAC_BT);
  char name[16];
  snprintf(name, sizeof(name), BLE_NAME_PREFIX "%02X%02X", mac[4], mac[5]);
  return String(name);
}
}  // namespace

namespace ble_link {

void begin() {
  String name = deviceName();
  BLEDevice::init(name.c_str());
  server = BLEDevice::createServer();
  server->setCallbacks(new ServerCallbacks());

  BLEService *service = server->createService(BLE_SERVICE_UUID);

  stateChar = service->createCharacteristic(
      BLE_STATE_UUID, BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_NOTIFY);
  stateChar->addDescriptor(new BLE2902());
  uint8_t empty = 0;
  stateChar->setValue(&empty, 1);

  BLECharacteristic *configChar = service->createCharacteristic(BLE_CONFIG_UUID, BLECharacteristic::PROPERTY_WRITE);
  configChar->setCallbacks(new ConfigCallbacks());

  infoChar = service->createCharacteristic(BLE_INFO_UUID, BLECharacteristic::PROPERTY_READ);
  infoChar->setValue(settings::infoLine().c_str());

  service->start();

  BLEAdvertising *adv = BLEDevice::getAdvertising();
  adv->addServiceUUID(BLE_SERVICE_UUID);
  adv->setScanResponse(true);
  BLEDevice::startAdvertising();
  Serial.printf("BLE advertising as %s\n", name.c_str());

  // TODO: pairing / bonding with a code before release (v0 is open, see docs/ble-protocol.md).
}

void setOccupied(bool occupied) {
  if (!stateChar) return;
  uint8_t v = occupied ? 1 : 0;
  stateChar->setValue(&v, 1);
  if (isConnected) stateChar->notify();
}

bool connected() { return isConnected; }

}  // namespace ble_link
