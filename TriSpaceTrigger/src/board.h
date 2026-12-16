#pragma once
// Pin and acquisition constants for the TriSpace prototype on a LuatOS CORE-ESP32-C3.
// Pin assignments of the sensor wires are not yet confirmed; M1 scans every ADC1 pin.

#include <stdint.h>

namespace board {

// ADC1 channels in the DMA scan pattern. On the ESP32-C3, ADC1_CHn is GPIOn for n = 0..4.
// GPIO5 (ADC2) is excluded: ADC2 is not usable in DMA mode on the C3.
constexpr uint8_t kAdcChannels[] = {0, 1, 2, 3, 4};
constexpr int kNumAdc = sizeof(kAdcChannels) / sizeof(kAdcChannels[0]);

// Per-channel sample rate. Total ADC rate = kSampleHzPerCh * kNumAdc (C3 max 83333 Hz).
constexpr uint32_t kSampleHzPerCh = 10000;

// ADC attenuation, set once at boot. ADC_ATTEN_DB_0 = ~0-0.75 V full scale (most
// sensitive), _2_5 = ~1.05 V, _6 = ~1.3 V, _12 = ~2.5 V.
constexpr int kAdcAtten = 0;  // adc_atten_t value: 0=0dB 1=2.5dB 2=6dB 3=12dB

// One sensor wire appears to land on GPIO12 (no ADC on that pin; also drives LED D4).
// Read as digital so a strike on that zone is still visible in M1.
constexpr int kDigitalProbePin = 12;

constexpr int kLedPin = 13;     // LED D5, active high
constexpr int kTimingPin = -1;  // set to a free GPIO (e.g. 7) to toggle once per DMA block

}  // namespace board
