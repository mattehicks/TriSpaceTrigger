#include "pinscan.h"

#include <Arduino.h>

namespace pinscan {
namespace {

volatile uint32_t s_count[kNumPins];

template <int I>
void IRAM_ATTR onEdge() {
  s_count[I] = s_count[I] + 1;
}

using Isr = void (*)();
const Isr kIsr[kNumPins] = {onEdge<0>, onEdge<1>, onEdge<2>, onEdge<3>,
                            onEdge<4>, onEdge<5>, onEdge<6>, onEdge<7>};
static_assert(kNumPins == 8, "update kIsr when changing kPins");

}  // namespace

void begin() {
  for (int i = 0; i < kNumPins; i++) {
    pinMode(kPins[i], INPUT_PULLDOWN);
    attachInterrupt(digitalPinToInterrupt(kPins[i]), kIsr[i], RISING);
  }
}

void take(uint32_t out[kNumPins]) {
  noInterrupts();
  for (int i = 0; i < kNumPins; i++) {
    out[i] = s_count[i];
    s_count[i] = 0;
  }
  interrupts();
}

}  // namespace pinscan
