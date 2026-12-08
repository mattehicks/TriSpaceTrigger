#pragma once
// Runtime settings and the USB serial command line.
// M1: RAM only. NVS storage and trigger/zone/MIDI settings come in M6.

#include <stdint.h>

#include "board.h"

namespace cfg {

enum class Mode : uint8_t { Off, Stats, Stream, Hits };

struct Settings {
  Mode mode = Mode::Hits;
  uint16_t decim = 10;      // stream: one line per N scan frames (per-channel max over the block)
  uint16_t stats_ms = 250;  // stats: report period
  uint8_t atten_db = 0;     // ADC attenuation 0|2|6|12; 0 dB = ~0-0.75 V full scale
  // hits: per-channel threshold in counts above baseline (0 = off), digital probe enable,
  // scan window and mask time in ms.
  // GPIO0 starts off: on the prototype it is an open line with ~1100 counts of 60 Hz hum
  // (2026-12-07) and would report a hit every mask period. Enable with "thr g0 200".
  uint16_t thr[board::kNumAdc] = {0, 200, 200, 200, 200};
  bool dig_en = true;
  uint16_t scan_ms = 3;
  uint16_t mask_ms = 60;
};

Settings &get();
void apply();       // push settings to the acquisition module
void poll();        // read and execute serial commands
void printHelp();
void printSettings();

}  // namespace cfg
