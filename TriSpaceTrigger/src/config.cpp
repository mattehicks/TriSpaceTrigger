#include "config.h"

#include <Arduino.h>

#include "acquisition.h"
#include "board.h"

namespace cfg {
namespace {

Settings s_settings;
char s_line[64];
uint8_t s_len = 0;

const char *modeName(Mode m) {
  switch (m) {
    case Mode::Off: return "off";
    case Mode::Stats: return "stats";
    case Mode::Stream: return "stream";
    case Mode::Hits: return "hits";
  }
  return "?";
}

// "g3" -> channel index of GPIO3 in the scan, kNumAdc for the digital probe, -1 if unknown.
int parseSrc(const char *s) {
  if (!s || (s[0] != 'g' && s[0] != 'G')) return -1;
  const long pin = atol(s + 1);
  for (int i = 0; i < acq::N; i++)
    if (board::kAdcChannels[i] == pin) return i;
  if (pin == board::kDigitalProbePin) return acq::N;
  return -1;
}

void printHitInfo() {
  Serial.print("# hits thr:");
  for (int i = 0; i < acq::N; i++)
    Serial.printf(" g%u=%u", board::kAdcChannels[i], s_settings.thr[i]);
  Serial.printf(" g%d=%s scan=%ums mask=%ums\n", board::kDigitalProbePin,
                s_settings.dig_en ? "on" : "off", s_settings.scan_ms, s_settings.mask_ms);
}

void printStreamHeader() {
  Serial.print("# n");
  for (int i = 0; i < acq::N; i++) {
    Serial.print(",g");
    Serial.print(board::kAdcChannels[i]);
  }
  Serial.print(",g");
  Serial.println(board::kDigitalProbePin);
}

void printInfo() {
  Serial.printf("# mode=%s decim=%u period=%ums rate=%lu Hz/ch adc=", modeName(s_settings.mode),
                s_settings.decim, s_settings.stats_ms, (unsigned long)board::kSampleHzPerCh);
  for (int i = 0; i < acq::N; i++) Serial.printf("%sGPIO%u", i ? "," : "", board::kAdcChannels[i]);
  Serial.printf(" digital=GPIO%d atten=%udB\n", board::kDigitalProbePin, s_settings.atten_db);
  printHitInfo();
}

void execute(char *line) {
  char *cmd = strtok(line, " \t");
  if (!cmd) return;
  char *arg = strtok(nullptr, " \t");

  if (!strcmp(cmd, "help") || !strcmp(cmd, "?")) {
    printHelp();
  } else if (!strcmp(cmd, "info")) {
    printInfo();
  } else if (!strcmp(cmd, "mode") && arg) {
    if (!strcmp(arg, "off")) s_settings.mode = Mode::Off;
    else if (!strcmp(arg, "stats")) s_settings.mode = Mode::Stats;
    else if (!strcmp(arg, "stream")) s_settings.mode = Mode::Stream;
    else if (!strcmp(arg, "hits")) s_settings.mode = Mode::Hits;
    else { Serial.println("# ERR mode off|stats|stream|hits"); return; }
    apply();
    printInfo();
    if (s_settings.mode == Mode::Stream) printStreamHeader();
  } else if (!strcmp(cmd, "decim") && arg) {
    long v = atol(arg);
    if (v < 1 || v > 1000) { Serial.println("# ERR decim 1..1000"); return; }
    s_settings.decim = (uint16_t)v;
    apply();
    printInfo();
  } else if (!strcmp(cmd, "period") && arg) {
    long v = atol(arg);
    if (v < 50 || v > 5000) { Serial.println("# ERR period 50..5000"); return; }
    s_settings.stats_ms = (uint16_t)v;
    printInfo();
  } else if (!strcmp(cmd, "thr") && arg) {
    // thr N (all ADC channels) | thr gX N | thr g12 on|off
    char *arg2 = strtok(nullptr, " \t");
    if (!arg2) {
      long v = atol(arg);
      if (v < 0 || v > 4095) { Serial.println("# ERR thr 0..4095"); return; }
      for (int i = 0; i < acq::N; i++) s_settings.thr[i] = (uint16_t)v;
    } else {
      const int src = parseSrc(arg);
      if (src < 0) { Serial.println("# ERR thr: unknown input"); return; }
      if (src == acq::N) {
        s_settings.dig_en = strcmp(arg2, "off") && strcmp(arg2, "0");
      } else {
        long v = atol(arg2);
        if (v < 0 || v > 4095) { Serial.println("# ERR thr 0..4095"); return; }
        s_settings.thr[src] = (uint16_t)v;
      }
    }
    apply();
    printHitInfo();
  } else if (!strcmp(cmd, "atten") && arg) {
    long v = atol(arg);
    if (v != 0 && v != 2 && v != 6 && v != 12) { Serial.println("# ERR atten 0|2|6|12"); return; }
    s_settings.atten_db = (uint8_t)v;
    apply();
    printInfo();
  } else if (!strcmp(cmd, "scan") && arg) {
    long v = atol(arg);
    if (v < 1 || v > 50) { Serial.println("# ERR scan 1..50"); return; }
    s_settings.scan_ms = (uint16_t)v;
    apply();
    printHitInfo();
  } else if (!strcmp(cmd, "mask") && arg) {
    long v = atol(arg);
    if (v < 0 || v > 2000) { Serial.println("# ERR mask 0..2000"); return; }
    s_settings.mask_ms = (uint16_t)v;
    apply();
    printHitInfo();
  } else {
    Serial.println("# ERR unknown command, type help");
  }
}

}  // namespace

Settings &get() { return s_settings; }

void printSettings() { printInfo(); }

void apply() {
  acq::setDecimation(s_settings.mode == Mode::Stream ? s_settings.decim : 0);

  constexpr uint32_t kFramesPerMs = board::kSampleHzPerCh / 1000;
  acq::HitConfig hc;
  for (int i = 0; i < acq::N; i++) hc.thr[i] = s_settings.thr[i];
  hc.dig_en = s_settings.dig_en;
  hc.scan_frames = (uint16_t)(s_settings.scan_ms * kFramesPerMs);
  hc.mask_frames = (uint16_t)(s_settings.mask_ms * kFramesPerMs);
  acq::setHitConfig(hc);
  acq::setAtten(s_settings.atten_db);
  acq::setHitsEnabled(s_settings.mode == Mode::Hits);
}

void printHelp() {
  Serial.println("# commands:");
  Serial.println("#   mode off|stats|stream|hits");
  Serial.println("#                           stats: per-channel min/max/avg and measured rate");
  Serial.println("#                           stream: CSV n,g0..g4,g12 (max over each block)");
  Serial.println("#                           hits: one T line per detected hit (default)");
  Serial.println("#   decim N                 stream block size in scan frames (1..1000)");
  Serial.println("#   period MS               stats report period (50..5000)");
  Serial.println("#   atten 0|2|6|12          ADC range ~0.75/1.05/1.3/2.5 V (default 0)");
  Serial.println("#   thr N | thr gX N      hit threshold, counts above baseline (0 = off)");
  Serial.println("#   thr g12 on|off          digital probe rising-edge hits");
  Serial.println("#   scan MS                 peak window after threshold crossing (1..50)");
  Serial.println("#   mask MS                 retrigger lockout per input (0..2000)");
  Serial.println("#   info                    show settings");
}

void poll() {
  while (Serial.available()) {
    int c = Serial.read();
    if (c < 0) break;
    if (c == '\r' || c == '\n') {
      if (s_len) {
        s_line[s_len] = 0;
        execute(s_line);
        s_len = 0;
      }
    } else if (s_len < sizeof(s_line) - 1) {
      s_line[s_len++] = (char)c;
    }
  }
}

}  // namespace cfg
