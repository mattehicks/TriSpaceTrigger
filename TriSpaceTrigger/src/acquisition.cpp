#include "acquisition.h"

#include <string.h>

#include "driver/gpio.h"
#include "esp_adc/adc_continuous.h"
#include "freertos/FreeRTOS.h"
#include "freertos/queue.h"
#include "freertos/task.h"

namespace acq {
namespace {

constexpr uint32_t kFramesPerBlock = 20;  // 2 ms of data per DMA callback at 10 kHz
constexpr uint32_t kBlockBytes = N * SOC_ADC_DIGI_RESULT_BYTES * kFramesPerBlock;
constexpr uint32_t kQueueLen = 512;
constexpr uint8_t kNoIdx = 0xFF;

adc_continuous_handle_t s_adc = nullptr;
TaskHandle_t s_task = nullptr;
QueueHandle_t s_queue = nullptr;
portMUX_TYPE s_mux = portMUX_INITIALIZER_UNLOCKED;

uint8_t s_ch_to_idx[8];
volatile uint16_t s_decim = 0;
volatile uint32_t s_dma_ovf = 0;

Stats s_stats;           // guarded by s_mux
uint32_t s_stats_t0 = 0; // guarded by s_mux

volatile int s_atten_req = -1;  // adc_atten_t to apply from acqTask, -1 = none
adc_atten_t s_atten = ADC_ATTEN_DB_12;

bool configAdc(adc_atten_t atten) {
  adc_digi_pattern_config_t pattern[N] = {};
  for (int i = 0; i < N; i++) {
    pattern[i].atten = atten;
    pattern[i].channel = board::kAdcChannels[i];
    pattern[i].unit = ADC_UNIT_1;
    pattern[i].bit_width = SOC_ADC_DIGI_MAX_BITWIDTH;
  }
  adc_continuous_config_t cfg = {};
  cfg.pattern_num = N;
  cfg.adc_pattern = pattern;
  cfg.sample_freq_hz = board::kSampleHzPerCh * N;
  cfg.conv_mode = ADC_CONV_SINGLE_UNIT_1;  // output format is fixed (TYPE2) on the C3
  return adc_continuous_config(s_adc, &cfg) == ESP_OK;
}

QueueHandle_t s_hitq = nullptr;
HitConfig s_hitcfg;      // guarded by s_mux
volatile bool s_hits_on = false;
volatile uint32_t s_hit_drop = 0;

void clearStats(Stats &s) {
  memset(&s, 0, sizeof(s));
  for (int i = 0; i < N; i++) s.min[i] = 0xFFFF;
}

// ---- hit detector (runs in acqTask only) ----

constexpr int kBaseShift = 10;   // EMA alpha 1/1024: ~100 ms at 10 kHz
constexpr int kBaseFrac = 4;     // baseline fixed point: counts << 4
constexpr int kNumSrc = N + 1;   // ADC channels + digital probe

enum class Phase : uint8_t { Idle, Scan, Mask };

struct SrcState {
  Phase phase = Phase::Idle;
  uint16_t count = 0;
  Hit hit;
};

int32_t s_base[N];       // fixed point, -1 = not initialised
SrcState s_src[kNumSrc];

void hitReset() {
  for (int c = 0; c < N; c++) s_base[c] = -1;
  for (auto &s : s_src) s = SrcState{};
}

void hitFrame(const HitConfig &cfg, const uint16_t *v, uint8_t d, uint8_t d_prev, uint32_t n) {
  uint16_t ex[N];
  for (int c = 0; c < N; c++) {
    if (s_base[c] < 0) s_base[c] = (int32_t)v[c] << kBaseFrac;
    const int32_t b = s_base[c] >> kBaseFrac;
    ex[c] = v[c] > b ? (uint16_t)(v[c] - b) : 0;
  }

  for (int s = 0; s < kNumSrc; s++) {
    SrcState &st = s_src[s];
    const bool dig = (s == N);
    switch (st.phase) {
      case Phase::Idle: {
        bool trig;
        if (dig) trig = cfg.dig_en && d && !d_prev;
        else trig = cfg.thr[s] && ex[s] > cfg.thr[s];
        if (trig) {
          st.phase = Phase::Scan;
          st.count = cfg.scan_frames ? cfg.scan_frames : 1;
          st.hit.n = n;
          st.hit.src = dig ? kDigitalSrc : (uint8_t)s;
          st.hit.peak = dig ? 1 : ex[s];
          st.hit.base = dig ? 0 : (uint16_t)(s_base[s] >> kBaseFrac);
          memcpy(st.hit.win, ex, sizeof(ex));
        } else if (!dig) {
          s_base[s] += (((int32_t)v[s] << kBaseFrac) - s_base[s]) >> kBaseShift;
        }
        break;
      }
      case Phase::Scan:
        for (int c = 0; c < N; c++)
          if (ex[c] > st.hit.win[c]) st.hit.win[c] = ex[c];
        if (!dig && ex[s] > st.hit.peak) st.hit.peak = ex[s];
        if (--st.count == 0) {
          if (s_hits_on && xQueueSend(s_hitq, &st.hit, 0) != pdTRUE) s_hit_drop = s_hit_drop + 1;
          st.phase = Phase::Mask;
          st.count = cfg.mask_frames;
          if (st.count == 0) st.phase = Phase::Idle;
        }
        break;
      case Phase::Mask:
        if (--st.count == 0) st.phase = Phase::Idle;
        break;
    }
  }
}

bool IRAM_ATTR onConvDone(adc_continuous_handle_t, const adc_continuous_evt_data_t *, void *) {
  BaseType_t woken = pdFALSE;
  vTaskNotifyGiveFromISR(s_task, &woken);
  return woken == pdTRUE;
}

bool IRAM_ATTR onPoolOvf(adc_continuous_handle_t, const adc_continuous_evt_data_t *, void *) {
  s_dma_ovf = s_dma_ovf + 1;
  return false;
}

void acqTask(void *) {
  static uint8_t buf[kBlockBytes];
  uint16_t cur[N] = {0};
  uint32_t seen = 0;
  const uint32_t all = (1u << N) - 1;
  uint32_t frame_n = 0;
  uint8_t d_prev = 0;

  Frame dec;
  uint16_t dec_count = 0;
  bool tlevel = false;

  for (;;) {
    ulTaskNotifyTake(pdTRUE, portMAX_DELAY);

    for (;;) {
      uint32_t len = 0;
      if (adc_continuous_read(s_adc, buf, kBlockBytes, &len, 0) != ESP_OK) break;

      if (board::kTimingPin >= 0) {
        tlevel = !tlevel;
        gpio_set_level((gpio_num_t)board::kTimingPin, tlevel);
      }

      Stats blk;
      clearStats(blk);
      const uint16_t decim = s_decim;
      HitConfig hcfg;
      portENTER_CRITICAL(&s_mux);
      hcfg = s_hitcfg;
      portEXIT_CRITICAL(&s_mux);

      for (uint32_t i = 0; i + SOC_ADC_DIGI_RESULT_BYTES <= len; i += SOC_ADC_DIGI_RESULT_BYTES) {
        const adc_digi_output_data_t *p = reinterpret_cast<const adc_digi_output_data_t *>(&buf[i]);
        const uint32_t ch = p->type2.channel;
        const uint32_t unit = p->type2.unit;
        const uint8_t idx = (ch < 8) ? s_ch_to_idx[ch] : kNoIdx;
        if (unit != 0 || idx == kNoIdx) {
          blk.bad++;
          continue;
        }
        cur[idx] = p->type2.data;
        seen |= 1u << idx;
        if (idx != N - 1) continue;

        // Last channel of the pattern: frame complete.
        if (seen != all) blk.bad++;
        seen = 0;
        const uint8_t d = (uint8_t)gpio_get_level((gpio_num_t)board::kDigitalProbePin);
        if (d && !d_prev) blk.d_edges++;
        hitFrame(hcfg, cur, d, d_prev, frame_n);
        d_prev = d;

        blk.frames++;
        for (int c = 0; c < N; c++) {
          const uint16_t v = cur[c];
          if (v < blk.min[c]) blk.min[c] = v;
          if (v > blk.max[c]) blk.max[c] = v;
          blk.sum[c] += v;
        }

        if (decim) {
          if (dec_count == 0) {
            dec.n = frame_n;
            for (int c = 0; c < N; c++) dec.a[c] = cur[c];
            dec.d = d;
          } else {
            for (int c = 0; c < N; c++)
              if (cur[c] > dec.a[c]) dec.a[c] = cur[c];
            dec.d |= d;
          }
          if (++dec_count >= decim) {
            dec_count = 0;
            if (xQueueSend(s_queue, &dec, 0) != pdTRUE) blk.q_drop++;
          }
        } else {
          dec_count = 0;
        }
        frame_n++;
      }

      portENTER_CRITICAL(&s_mux);
      s_stats.frames += blk.frames;
      for (int c = 0; c < N; c++) {
        if (blk.min[c] < s_stats.min[c]) s_stats.min[c] = blk.min[c];
        if (blk.max[c] > s_stats.max[c]) s_stats.max[c] = blk.max[c];
        s_stats.sum[c] += blk.sum[c];
      }
      s_stats.d_edges += blk.d_edges;
      s_stats.d_level = d_prev;
      s_stats.bad += blk.bad;
      s_stats.q_drop += blk.q_drop;
      portEXIT_CRITICAL(&s_mux);
    }

    // Attenuation change: the driver must be stopped to reconfigure.
    const int req = s_atten_req;
    if (req >= 0) {
      s_atten_req = -1;
      adc_continuous_stop(s_adc);
      s_atten = (adc_atten_t)req;
      configAdc(s_atten);
      hitReset();  // baselines are in counts, which just changed scale
      seen = 0;
      adc_continuous_start(s_adc);
    }
  }
}

}  // namespace

bool begin() {
  memset(s_ch_to_idx, kNoIdx, sizeof(s_ch_to_idx));
  for (int i = 0; i < N; i++) s_ch_to_idx[board::kAdcChannels[i]] = (uint8_t)i;

  gpio_reset_pin((gpio_num_t)board::kDigitalProbePin);
  gpio_set_direction((gpio_num_t)board::kDigitalProbePin, GPIO_MODE_INPUT);
  gpio_set_pull_mode((gpio_num_t)board::kDigitalProbePin, GPIO_FLOATING);
  if (board::kTimingPin >= 0) {
    gpio_reset_pin((gpio_num_t)board::kTimingPin);
    gpio_set_direction((gpio_num_t)board::kTimingPin, GPIO_MODE_OUTPUT);
  }

  clearStats(s_stats);
  s_stats_t0 = micros();

  s_queue = xQueueCreate(kQueueLen, sizeof(Frame));
  if (!s_queue) return false;
  s_hitq = xQueueCreate(32, sizeof(Hit));
  if (!s_hitq) return false;
  hitReset();

  adc_continuous_handle_cfg_t hcfg = {};
  hcfg.max_store_buf_size = kBlockBytes * 8;
  hcfg.conv_frame_size = kBlockBytes;
  if (adc_continuous_new_handle(&hcfg, &s_adc) != ESP_OK) return false;

  if (!configAdc(s_atten)) return false;

  if (xTaskCreate(acqTask, "acq", 4096, nullptr, configMAX_PRIORITIES - 2, &s_task) != pdPASS)
    return false;

  adc_continuous_evt_cbs_t cbs = {};
  cbs.on_conv_done = onConvDone;
  cbs.on_pool_ovf = onPoolOvf;
  if (adc_continuous_register_event_callbacks(s_adc, &cbs, nullptr) != ESP_OK) return false;

  return adc_continuous_start(s_adc) == ESP_OK;
}

void takeStats(Stats &out) {
  const uint32_t now = micros();
  portENTER_CRITICAL(&s_mux);
  out = s_stats;
  out.elapsed_us = now - s_stats_t0;
  const uint8_t lvl = s_stats.d_level;
  clearStats(s_stats);
  s_stats.d_level = lvl;
  s_stats_t0 = now;
  portEXIT_CRITICAL(&s_mux);
  const uint32_t ovf = s_dma_ovf;
  s_dma_ovf = 0;
  out.dma_ovf = ovf;
}

void setDecimation(uint16_t n) {
  s_decim = n;
  if (n == 0 && s_queue) xQueueReset(s_queue);
}

bool popFrame(Frame &f, TickType_t wait) {
  return s_queue && xQueueReceive(s_queue, &f, wait) == pdTRUE;
}

void setAtten(uint8_t db) {
  adc_atten_t a;
  switch (db) {
    case 0: a = ADC_ATTEN_DB_0; break;
    case 2: a = ADC_ATTEN_DB_2_5; break;
    case 6: a = ADC_ATTEN_DB_6; break;
    default: a = ADC_ATTEN_DB_12; break;
  }
  if (a != s_atten) s_atten_req = (int)a;
}

void setHitConfig(const HitConfig &c) {
  portENTER_CRITICAL(&s_mux);
  s_hitcfg = c;
  portEXIT_CRITICAL(&s_mux);
}

void setHitsEnabled(bool on) {
  s_hits_on = on;
  if (!on && s_hitq) xQueueReset(s_hitq);
}

bool popHit(Hit &h) {
  return s_hitq && xQueueReceive(s_hitq, &h, 0) == pdTRUE;
}

uint32_t takeHitDrops() {
  const uint32_t n = s_hit_drop;
  s_hit_drop = 0;
  return n;
}

}  // namespace acq
