// GUI-side hit detector for the M1 raw stream (preview only).
// The firmware takes this over in M3/M4; parameters mirror the planned per-zone settings.
//
// Per zone:
//   baseline   slow average of the source channel while idle
//   threshold  counts above baseline that start a scan window (0..1023 scale -> ADC counts x4)
//   scanTime   ms after the first crossing during which peaks are collected
//   maskTime   ms after a hit during which this zone cannot retrigger
//   crosstalk  winner peak must exceed every other active zone's peak by this ratio
//   sensitivity  1..100; higher = less force for velocity 127 (span 4095*(110-s)/100 counts)
//   curve      linear | log | exp | max

export class Detector {
  constructor(getSettings) {
    this.getSettings = getSettings;
    this.zones = {};
    this.window = null;   // { t0, end, peaks: {zone: counts} }
  }

  _z(id) {
    if (!this.zones[id]) this.zones[id] = { baseline: null, maskUntil: -1 };
    return this.zones[id];
  }

  reset() {
    this.zones = {};
    this.window = null;
  }

  // t: ms, values: { g0: counts, ..., g12: 0|1 }
  feed(t, values) {
    const s = this.getSettings();
    const hits = [];

    for (const zs of s.zones) {
      const raw = values[zs.source];
      if (raw === undefined) continue;
      const st = this._z(zs.id);
      const digital = zs.source === 'g12';
      const v = digital ? raw * s.digitalLevel : raw;
      if (st.baseline === null) st.baseline = digital ? 0 : v;

      const excess = v - st.baseline;
      const thr = zs.threshold * 4;
      const active = excess > thr && t >= st.maskUntil;

      if (!active && !this.window && !digital) {
        st.baseline += (v - st.baseline) * 0.01;
      }

      if (active) {
        if (!this.window) {
          const scan = Math.max(...s.zones.map((z) => z.scanTime));
          this.window = { t0: t, end: t + scan, peaks: {} };
        }
        const prev = this.window.peaks[zs.id] || 0;
        if (excess > prev) this.window.peaks[zs.id] = excess;
      }
    }

    if (this.window && t >= this.window.end) {
      const w = this.window;
      this.window = null;
      const ranked = Object.entries(w.peaks).sort((a, b) => b[1] - a[1]);
      if (ranked.length) {
        const [winId, winPeak] = ranked[0];
        const zs = s.zones.find((z) => z.id === winId);
        const second = ranked[1] ? ranked[1][1] : 0;
        if (!second || winPeak >= second * zs.crosstalk) {
          hits.push({ zone: winId, velocity: this.velocity(zs, winPeak), peaks: w.peaks, t: w.t0 });
          this._z(winId).maskUntil = w.t0 + zs.maskTime;
        }
        // every sensor saw the strike: mask the others briefly to stop secondary windows
        for (const z of s.zones) {
          const st = this._z(z.id);
          st.maskUntil = Math.max(st.maskUntil, w.t0 + Math.min(z.maskTime, 30));
        }
      }
    }
    return hits;
  }

  velocity(zs, peakCounts) {
    const thr = zs.threshold * 4;
    const span = (4095 * (110 - zs.sensitivity)) / 100;
    let x = Math.max(0, Math.min(1, (peakCounts - thr) / span));
    switch (zs.curve) {
      case 'log': x = Math.log1p(9 * x) / Math.log(10); break;
      case 'exp': x = (Math.pow(10, x) - 1) / 9; break;
      case 'max': x = x > 0 ? 1 : 0; break;
      default: break;
    }
    return Math.max(1, Math.round(1 + 126 * x));
  }
}
