#pragma once
// Runtime settings and the USB serial command line.
// M1: RAM only. NVS storage and trigger/zone/MIDI settings come in M6.

#include <stdint.h>

namespace cfg {

enum class Mode : uint8_t { Off, Stats, Stream };

struct Settings {
  Mode mode = Mode::Stats;
  uint16_t decim = 10;      // stream: one line per N scan frames (per-channel max over the block)
  uint16_t stats_ms = 250;  // stats: report period
};

Settings &get();
void apply();       // push settings to the acquisition module
void poll();        // read and execute serial commands
void printHelp();

}  // namespace cfg
