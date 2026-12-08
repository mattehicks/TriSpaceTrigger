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

// Threshold hit detector, run on every scan frame (full sample rate).
// Per ADC channel: slow baseline (EMA, ~100 ms, frozen during scan/mask). When the sample
// exceeds baseline + thr, a scan window of scan_frames starts and the peak is tracked; at the
// end of the window one Hit is queued, then the channel is masked for mask_frames.
// The digital probe pin produces a Hit on a rising edge (peak = 1) when dig_en is set.
constexpr uint8_t kDigitalSrc = 0xFE;   // Hit::src value for the digital probe pin

struct HitConfig {
  uint16_t thr[N];       // counts above baseline; 0 disables the channel
  bool dig_en;
  uint16_t scan_frames;
  uint16_t mask_frames;
};

struct Hit {
  uint32_t n;            // scan frame index of the threshold crossing
  uint8_t src;           // channel index 0..N-1, or kDigitalSrc
  uint16_t peak;         // max counts above baseline during the scan window
  uint16_t base;         // baseline at the crossing
  uint16_t win[N];       // max counts above baseline on every channel during the window
};

bool begin();
void takeStats(Stats &out);              // snapshot and reset
void setDecimation(uint16_t n);          // 0 disables the frame stream
bool popFrame(Frame &f, TickType_t wait);
// ADC attenuation in dB: 0 (~0-0.75 V), 2 (2.5 dB, ~0-1.05 V), 6 (~0-1.3 V), 12 (~0-2.5 V).
void setAtten(uint8_t db);
void setHitConfig(const HitConfig &c);
void setHitsEnabled(bool on);            // off: detector runs, nothing is queued
bool popHit(Hit &h);
uint32_t takeHitDrops();                 // hits lost because the hit queue was full

}  // namespace acq
