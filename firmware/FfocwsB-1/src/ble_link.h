#pragma once
#include <Arduino.h>

namespace ble_link {
void begin();
void setOccupied(bool occupied);  // updates the State characteristic and notifies
bool connected();
}  // namespace ble_link
