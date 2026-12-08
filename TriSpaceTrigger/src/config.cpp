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
  }
  return "?";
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
  Serial.printf(" digital=GPIO%d\n", board::kDigitalProbePin);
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
    else { Serial.println("# ERR mode off|stats|stream"); return; }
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
  } else {
    Serial.println("# ERR unknown command, type help");
  }
}

}  // namespace

Settings &get() { return s_settings; }

void apply() {
  acq::setDecimation(s_settings.mode == Mode::Stream ? s_settings.decim : 0);
}

void printHelp() {
  Serial.println("# commands:");
  Serial.println("#   mode off|stats|stream   stats: per-channel min/max/avg and measured rate");
  Serial.println("#                           stream: CSV n,g0..g4,g12 (max over each block)");
  Serial.println("#   decim N                 stream block size in scan frames (1..1000)");
  Serial.println("#   period MS               stats report period (50..5000)");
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
