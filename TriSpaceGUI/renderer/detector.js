// GUI-side hit detector for the M1 raw stream (preview only).
// The firmware takes this over in M3/M4.
//
// The pad is one instrument with three sensors. A strike excites all three, so one strike
// gives one hit carrying three readings; the strike position is worked out from them
// (locate.js). Readings on the other sensors are part of the measurement, not crosstalk.
//
// Per sensor (zone) settings:
//   baseline   slow average of the source channel while idle
//   threshold  counts above baseline that start a scan window (0..1023 scale -> ADC counts x4)
//   scanTime   ms after the first crossing during which every sensor's peak is collected
//   maskTime   ms after a hit during which the pad cannot retrigger (strongest sensor's value)
//   sensitivity  1..100; higher = less force for velocity 127 (span 4095*(110-s)/100 counts)
//   curve      linear | log | exp | max

export class Detector {
  constructor(getSettings) {
    this.getSettings = getSettings;
    this.zones = {};
    this.window = null;   // { t0, end, peaks: {zone: counts above baseline} }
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
  // Returns [{ peaks: { top, left, right }, t }], one entry per strike.
  feed(t, values) {
    const s = this.getSettings();
    const hits = [];
    const excess = {};
    let trigger = false;

    for (const zs of s.zones) {
      const raw = values[zs.source];
      if (raw === undefined) continue;
      const st = this._z(zs.id);
      const digital = zs.source === 'g12';
      const v = digital ? raw * s.digitalLevel : raw;
      if (st.baseline === null) st.baseline = digital ? 0 : v;

      const ex = v - st.baseline;
      excess[zs.id] = Math.max(0, ex);
      if (ex > zs.threshold * 4 && t >= st.maskUntil) trigger = true;
      else if (!this.window && !digital) st.baseline += (v - st.baseline) * 0.01;
    }

    if (trigger && !this.window) {
      const scan = Math.max(...s.zones.map((z) => z.scanTime));
      this.window = { t0: t, end: t + scan, peaks: {} };
    }

    if (this.window) {
      const w = this.window;
      // every sensor is recorded during the window, including those below their threshold
      for (const [id, ex] of Object.entries(excess)) {
        if (ex > (w.peaks[id] || 0)) w.peaks[id] = ex;
      }
      if (t >= w.end) {
        this.window = null;
        const ranked = Object.entries(w.peaks).sort((a, b) => b[1] - a[1]);
        if (ranked.length) {
          const mask = s.zones.find((z) => z.id === ranked[0][0]).maskTime;
          for (const z of s.zones) this._z(z.id).maskUntil = w.t0 + mask;
          hits.push({ peaks: w.peaks, t: w.t0 });
        }
      }
    }
    return hits;
  }

  velocity(zs, counts) {
    const thr = zs.threshold * 4;
    const span = (4095 * (110 - zs.sensitivity)) / 100;
    let x = Math.max(0, Math.min(1, (counts - thr) / span));
    switch (zs.curve) {
      case 'log': x = Math.log1p(9 * x) / Math.log(10); break;
      case 'exp': x = (Math.pow(10, x) - 1) / 9; break;
      case 'max': x = x > 0 ? 1 : 0; break;
      default: break;
    }
    return Math.max(1, Math.round(1 + 126 * x));
  }

  // Counts that give `velocity` on the linear curve (for simulated strikes).
  counts(zs, velocity) {
    const thr = zs.threshold * 4;
    const span = (4095 * (110 - zs.sensitivity)) / 100;
    const v = Math.max(1, Math.min(127, velocity));
    return Math.max(1, thr + (span * (v - 1)) / 126);
  }
}
