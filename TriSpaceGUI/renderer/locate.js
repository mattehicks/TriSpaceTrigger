// Strike position from the three sensor readings.
//
// Model: a strike of strength A at distance d from a sensor reads A * exp(-d / L).
// Every strike therefore reads on all three sensors, wherever it lands. The two nearer
// sensors place it between them; the reading of the third, farthest sensor fixes how far
// out it is, so positions are not limited to the triangle between the sensors.
//
// locate(): the point on the playing surface whose three distances fit the three readings,
//   plus the strike strength A at that point.
// synth(): the forward model. The three readings for a strike of strength A at a point
//   (used by click, key and demo input so they take the same path as device hits).
//
// Three readings do not always give one answer. Close to a sensor two points fit the same
// readings: one just inside the sensor and one beyond it, toward the corner of the pad
// (the strike strength is unknown, so "near and soft" and "far and hard" look alike there).
// locate() takes the one nearer the centre of the pad, so a strike in a corner beyond a
// sensor is reported at that sensor.
//
// L is `falloff` x the sensor spacing. The default (0.5) and the exponential shape are
// placeholders until strike captures give the real falloff.

const IDS = ['top', 'left', 'right'];
const FLOOR = 1;  // counts: a sensor that reads nothing is treated as 1 count
const TIE = 0.002; // fits this close (about 3% on the readings) count as equally good

const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

// Mean distance between the sensor centres.
export function spacing(c) {
  return (dist(c.top, c.left) + dist(c.left, c.right) + dist(c.right, c.top)) / 3;
}

// Point-in-convex-polygon, either winding.
export function inside(pts, p) {
  let sign = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
    if (cross !== 0) {
      if (sign && Math.sign(cross) !== sign) return false;
      sign = Math.sign(cross);
    }
  }
  return true;
}

// ln(reading) + d/L is the same for all three sensors at the true strike point (= ln A).
// Returns the spread of that value over the sensors (0 = exact fit) and its mean.
function fit(p, c, lnr, L) {
  let mean = 0;
  const e = [];
  for (let i = 0; i < IDS.length; i++) {
    e[i] = lnr[i] + dist(p, c[IDS[i]]) / L;
    mean += e[i] / IDS.length;
  }
  let err = 0;
  for (const v of e) err += (v - mean) * (v - mean);
  return { err, mean };
}

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

// readings: { top, left, right } counts above baseline. c: sensor centres { top: {x, y}, ... }.
// surface: playing-surface polygon (convex) the result is confined to.
// Returns { point, strength, total, zone } (zone = strongest sensor), or null when all
// readings are 0.
export function locate(readings, c, { falloff = 0.5 } = {}, surface) {
  const lnr = [];
  let total = 0, zone = null, best = 0;
  IDS.forEach((id, i) => {
    const r = Math.max(0, readings[id] || 0);
    total += r;
    if (r > best) { best = r; zone = id; }
    lnr[i] = Math.log(Math.max(FLOOR, r));
  });
  if (!(best > 0)) return null;
  const L = falloff * spacing(c);

  // coarse grid over the surface
  const xs = surface.map((p) => p.x), ys = surface.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const nx = 64, step = (x1 - x0) / nx, ny = Math.ceil((y1 - y0) / step);
  const E = new Float64Array((nx + 1) * (ny + 1)).fill(Infinity);
  const at = (ix, iy) => ({ x: x0 + ix * step, y: y0 + iy * step });
  for (let iy = 0; iy <= ny; iy++) {
    for (let ix = 0; ix <= nx; ix++) {
      const q = at(ix, iy);
      if (inside(surface, q)) E[iy * (nx + 1) + ix] = fit(q, c, lnr, L).err;
    }
  }

  // starting points: the best local minima of the grid, plus two points at the strongest sensor
  let seeds = [];
  for (let iy = 0; iy <= ny; iy++) {
    for (let ix = 0; ix <= nx; ix++) {
      const e = E[iy * (nx + 1) + ix];
      if (e === Infinity) continue;
      let low = true;
      for (const [dx, dy] of DIRS) {
        const jx = ix + dx, jy = iy + dy;
        if (jx < 0 || jy < 0 || jx > nx || jy > ny) continue;
        if (E[jy * (nx + 1) + jx] < e) { low = false; break; }
      }
      if (low) seeds.push({ p: at(ix, iy), err: e });
    }
  }
  seeds = seeds.sort((a, b) => a.err - b.err).slice(0, 6).map((s) => s.p);
  const g = { x: (c.top.x + c.left.x + c.right.x) / 3, y: (c.top.y + c.left.y + c.right.y) / 3 };
  const s0 = c[zone];
  seeds.push(s0, { x: s0.x + (g.x - s0.x) * 0.08, y: s0.y + (g.y - s0.y) * 0.08 });

  // refine each start; of the equally good fits take the one nearest the pad centre
  const found = seeds.filter((p) => inside(surface, p)).map((p0) => {
    let p = p0, f = fit(p, c, lnr, L), h = step;
    for (let n = 0; n < 2000 && h > 0.01; n++) {
      let moved = false;
      for (const [dx, dy] of DIRS) {
        const q = { x: p.x + dx * h, y: p.y + dy * h };
        if (!inside(surface, q)) continue;
        const t = fit(q, c, lnr, L);
        if (t.err < f.err) { p = q; f = t; moved = true; }
      }
      if (!moved) h /= 2;
    }
    return { p, f };
  });
  const bestErr = Math.min(...found.map((r) => r.f.err));
  let pick = null;
  for (const r of found) {
    if (r.f.err > bestErr + TIE) continue;
    if (!pick || dist(r.p, g) < dist(pick.p, g)) pick = r;
  }
  return { point: pick.p, strength: Math.exp(pick.f.mean), total, zone };
}

// Readings for a strike of `strength` at `point`.
export function synth(point, c, { falloff = 0.5 } = {}, strength = 1) {
  const L = falloff * spacing(c);
  const out = {};
  for (const id of IDS) out[id] = strength * Math.exp(-dist(point, c[id]) / L);
  return out;
}
