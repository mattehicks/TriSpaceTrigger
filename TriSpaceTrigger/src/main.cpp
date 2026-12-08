// TriSpace Trigger firmware - M1: raw acquisition, serial streaming and per-input
// threshold hit reports. No zone resolution, velocity curve or MIDI yet (M4-M5).

#include <Arduino.h>

#include "acquisition.h"
#include "board.h"
#include "config.h"
#include "pinscan.h"

namespace {

bool s_acq_ok = false;
uint32_t s_last_stats_ms = 0;
uint32_t s_last_led_ms = 0;

void printStats() {
  acq::Stats s;
  acq::takeStats(s);
  const float rate = s.elapsed_us ? (float)s.frames * 1e6f / (float)s.elapsed_us : 0.0f;
  Serial.printf("S %7.1fHz bad=%lu ovf=%lu qd=%lu |", rate, (unsigned long)s.bad,
                (unsigned long)s.dma_ovf, (unsigned long)s.q_drop);
  for (int c = 0; c < acq::N; c++) {
    const unsigned avg = s.frames ? (unsigned)(s.sum[c] / s.frames) : 0;
    const unsigned mn = s.frames ? s.min[c] : 0;
    Serial.printf(" g%u %4u/%4u/%4u |", board::kAdcChannels[c], mn, avg, (unsigned)s.max[c]);
  }
  Serial.printf(" g%d lvl=%u rise=%lu\n", board::kDigitalProbePin, s.d_level,
                (unsigned long)s.d_edges);

  uint32_t edges[pinscan::kNumPins];
  pinscan::take(edges);
  Serial.print("P");
  for (int i = 0; i < pinscan::kNumPins; i++)
    Serial.printf(" %u:%lu", pinscan::kPins[i], (unsigned long)edges[i]);
  Serial.println();
}

void drainStream() {
  acq::Frame f;
  int budget = 64;  // keep the command line responsive
  while (budget-- && acq::popFrame(f, 0)) {
    Serial.printf("%lu", (unsigned long)f.n);
    for (int c = 0; c < acq::N; c++) Serial.printf(",%u", f.a[c]);
    Serial.printf(",%u\n", f.d);
  }
}

// T <src> peak=<counts> base=<counts> t=<s> | g0=.. g1=.. ... (window max on every channel)
void drainHits() {
  acq::Hit h;
  int budget = 8;
  while (budget-- && acq::popHit(h)) {
    const float t = (float)h.n / (float)board::kSampleHzPerCh;
    if (h.src == acq::kDigitalSrc)
      Serial.printf("T g%d edge t=%.4f |", board::kDigitalProbePin, t);
    else
      Serial.printf("T g%u peak=%u base=%u t=%.4f |", board::kAdcChannels[h.src], h.peak, h.base, t);
    for (int c = 0; c < acq::N; c++) Serial.printf(" g%u=%u", board::kAdcChannels[c], h.win[c]);
    Serial.println();
  }
  const uint32_t lost = acq::takeHitDrops();
  if (lost) Serial.printf("# WARN %lu hits dropped (queue full)\n", (unsigned long)lost);
}

}  // namespace

void setup() {
  Serial.begin(921600);
#if ARDUINO_USB_CDC_ON_BOOT
  Serial.setTxTimeoutMs(0);  // do not block when no host is reading
#endif
  pinMode(board::kLedPin, OUTPUT);
  delay(1500);  // time for the host to open the port

  Serial.println("# TriSpace Trigger M1 (raw acquisition)");
  s_acq_ok = acq::begin();
  pinscan::begin();
  if (!s_acq_ok) Serial.println("# ERR ADC continuous init failed");
  cfg::apply();
  cfg::printHelp();
  cfg::printSettings();
}

void loop() {
  const uint32_t now = millis();
  cfg::poll();

  if (s_acq_ok) {
    const cfg::Settings &st = cfg::get();
    if (st.mode == cfg::Mode::Stats && now - s_last_stats_ms >= st.stats_ms) {
      s_last_stats_ms = now;
      printStats();
    } else if (st.mode == cfg::Mode::Stream) {
      drainStream();
    } else if (st.mode == cfg::Mode::Hits) {
      drainHits();
    }
  }

  // D5: 1 Hz heartbeat when acquisition runs, fast blink on init failure.
  const uint32_t half = s_acq_ok ? 500 : 100;
  if (now - s_last_led_ms >= half) {
    s_last_led_ms = now;
    digitalWrite(board::kLedPin, !digitalRead(board::kLedPin));
  }

  delay(1);
}
