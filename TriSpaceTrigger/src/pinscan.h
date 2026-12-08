#pragma once
// Pin scan (diagnostic): counts rising edges on every free digital GPIO that is not
// in the ADC scan. Used to find which pins the sensor wires are actually soldered to.
// Pins get the internal pull-down so unconnected pins stay quiet.

#include <stdint.h>

namespace pinscan {

constexpr uint8_t kPins[] = {5, 6, 7, 8, 10, 12, 20, 21};
constexpr int kNumPins = sizeof(kPins) / sizeof(kPins[0]);

void begin();
void take(uint32_t out[kNumPins]);  // snapshot and reset counters

}  // namespace pinscan
