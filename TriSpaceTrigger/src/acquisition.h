#pragma once
// ADC acquisition: ADC1 continuous (DMA) scan of board::kAdcChannels plus a digital
// read of board::kDigitalProbePin once per scan frame.

#include <Arduino.h>
#include "board.h"

namespace acq {

constexpr int N = board::kNumAdc;

// One decimated frame: per-channel maximum over the decimation block.
struct Frame {
  uint32_t n;          // index of the first scan frame in the block
  uint16_t a[N];       // raw 12-bit ADC counts
  uint8_t d;           // digital probe pin, 1 if high at any frame in the block
};

// Counters accumulated since the previous takeStats() call.
struct Stats {
  uint32_t frames;     // complete scan frames
  uint32_t elapsed_us; // wall time covered
  uint16_t min[N];
  uint16_t max[N];
  uint64_t sum[N];
  uint32_t d_edges;    // rising edges on the digital probe pin
  uint8_t d_level;     // last level
  uint32_t bad;        // samples with unexpected unit/channel or incomplete frames
  uint32_t dma_ovf;    // driver pool overflows (samples lost)
  uint32_t q_drop;     // decimated frames dropped because the output queue was full
};

bool begin();
void takeStats(Stats &out);              // snapshot and reset
void setDecimation(uint16_t n);          // 0 disables the frame stream
bool popFrame(Frame &f, TickType_t wait);

}  // namespace acq
