#pragma once
#include <Arduino.h>

// The dock's BLE GATT server. Contract: docs/ble-protocol.md.
namespace ble_link {
void begin();
void update();                    // call from loop(): pairing timeouts, pairing chime
void setOccupied(bool occupied);  // updates State and notifies subscribed (paired) phones
void refreshInfo();               // after a config change
void forgetAll();                 // delete every bond and drop connections (not from a BLE callback)
size_t connectedCount();
size_t bondCount();
}  // namespace ble_link
