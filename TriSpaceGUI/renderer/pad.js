// Pad rendering: truncated equilateral triangle (red rim, black rubber surface)
// with three piezo sensors. Geometry measured from the open-top prototype photo
// (20261207_183718.jpg): corner cut, sensor centres and disc size are expressed
// relative to the full (untruncated) triangle so they scale with SIDE.

const NS = 'http://www.w3.org/2000/svg';

const VIEW_W = 1000;
const VIEW_H = 900;
const SIDE = 960;       // full (untruncated) triangle side, viewBox units
const CUT = 0.245;      // corner cut as a fraction of SIDE (measured 0.240-0.248)
const RIM = 24;         // rim width
const CORNER_R = 30;    // corner rounding radius
const PIEZO_R = 0.0576 * SIDE;  // sensor disc radius (measured)

// Sensor centres as barycentric weights on the full triangle vertices
// A = top, B = bottom right, C = bottom left.
// top: measured height, centred horizontally. left: measured from the prototype photo.
// right: exact mirror of left across the vertical axis (swap B and C weights).
const SENSOR_BARY = {
  top:  { A: 0.5978, B: 0.2011, C: 0.2011 },  // centred: equal B and C weights
  left: { A: 0.2092, B: 0.1968, C: 0.5940 },
};
SENSOR_BARY.right = { A: SENSOR_BARY.left.A, B: SENSOR_BARY.left.C, C: SENSOR_BARY.left.B };

export const ZONES = [
  { id: 'top', label: 'TOP', key: '1' },
  { id: 'left', label: 'LEFT', key: '2' },
  { id: 'right', label: 'RIGHT', key: '3' },
];

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
const mul = (a, k) => ({ x: a.x * k, y: a.y * k });
const len = (a) => Math.hypot(a.x, a.y);
const norm = (a) => mul(a, 1 / len(a));
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

function geometry() {
  const h = (SIDE * Math.sqrt(3)) / 2;
  const top = (VIEW_H - h) / 2 + 10;
  const A = { x: VIEW_W / 2, y: top };             // top vertex
  const B = { x: VIEW_W / 2 + SIDE / 2, y: top + h }; // bottom right
  const C = { x: VIEW_W / 2 - SIDE / 2, y: top + h }; // bottom left
  const G = { x: VIEW_W / 2, y: top + (2 * h) / 3 };  // centroid
  const pts = [
    lerp(A, B, CUT), lerp(A, B, 1 - CUT),
    lerp(B, C, CUT), lerp(B, C, 1 - CUT),
    lerp(C, A, CUT), lerp(C, A, 1 - CUT),
  ];
  return { A, B, C, G, pts };
}

// Offset a convex polygon inward by w (works for either winding).
function inset(pts, w) {
  const n = pts.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    area += p.x * q.y - q.x * p.y;
  }
  const s = area > 0 ? 1 : -1;
  const lines = pts.map((p, i) => {
    const q = pts[(i + 1) % n];
    const d = norm(sub(q, p));
    const nrm = { x: -d.y * s, y: d.x * s }; // inward normal
    return { p: add(p, mul(nrm, w)), d };
  });
  return lines.map((L1, i) => {
    const L0 = lines[(i - 1 + n) % n];
    const den = L0.d.x * L1.d.y - L0.d.y * L1.d.x;
    const t = ((L1.p.x - L0.p.x) * L1.d.y - (L1.p.y - L0.p.y) * L1.d.x) / den;
    return add(L0.p, mul(L0.d, t));
  });
}

function roundedPath(pts, r) {
  const n = pts.length;
  let d = '';
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n];
    const a = add(p1, mul(norm(sub(p0, p1)), r));
    const b = add(p1, mul(norm(sub(p2, p1)), r));
    d += `${i ? 'L' : 'M'}${a.x.toFixed(2)},${a.y.toFixed(2)} Q${p1.x.toFixed(2)},${p1.y.toFixed(2)} ${b.x.toFixed(2)},${b.y.toFixed(2)} `;
  }
  return d + 'Z';
}

function hitColor(v) {
  // v: 0..1  dim amber -> bright warm white
  const h = 32 + 18 * v;
  const l = 48 + 40 * v;
  return `hsl(${h.toFixed(0)}, 100%, ${l.toFixed(0)}%)`;
}

export class Pad extends EventTarget {
  constructor(svg) {
    super();
    this.svg = svg;
    this.zones = {};
    this.ripples = [];
    this.dots = [];
    this.surface = { level: 0 };
    this.selected = null;
    this._build();
    this._frame = this._frame.bind(this);
    requestAnimationFrame(this._frame);
  }

  _build() {
    const svg = this.svg;
    svg.innerHTML = '';
    const g = geometry();
    this.geom = g;

    // Fit the viewBox to the pad outline so it fills the stage.
    const m = 16;
    const xs = g.pts.map((p) => p.x), ys = g.pts.map((p) => p.y);
    const minX = Math.min(...xs) - m, minY = Math.min(...ys) - m;
    svg.setAttribute('viewBox', `${minX} ${minY} ${Math.max(...xs) - minX + m} ${Math.max(...ys) - minY + m}`);

    const defs = el('defs', {}, svg);
    const grad = el('radialGradient', { id: 'rubber', cx: '50%', cy: '55%', r: '60%' }, defs);
    el('stop', { offset: '0%', 'stop-color': '#1c1e21' }, grad);
    el('stop', { offset: '100%', 'stop-color': '#111214' }, grad);
    const glow = el('filter', { id: 'glow', x: '-50%', y: '-50%', width: '200%', height: '200%' }, defs);
    el('feGaussianBlur', { stdDeviation: '14', result: 'b' }, glow);
    const merge = el('feMerge', {}, glow);
    el('feMergeNode', { in: 'b' }, merge);
    el('feMergeNode', { in: 'SourceGraphic' }, merge);

    const innerPts = inset(g.pts, RIM);
    const innerD = roundedPath(innerPts, Math.max(4, CORNER_R - RIM * 0.6));
    el('clipPath', { id: 'surfaceClip' }, defs).appendChild(el('path', { d: innerD }));

    el('path', { class: 'pad-rim', d: roundedPath(g.pts, CORNER_R) }, svg);
    this.surfaceEl = el('path', { class: 'pad-surface', d: innerD }, svg);

    const content = el('g', { 'clip-path': 'url(#surfaceClip)' }, svg);
    this.surfaceFlash = el('path', { class: 'surface-flash', d: innerD }, content);
    this.rippleLayer = el('g', {}, content);

    for (const z of ZONES) {
      const w = SENSOR_BARY[z.id];
      const c = {
        x: g.A.x * w.A + g.B.x * w.B + g.C.x * w.C,
        y: g.A.y * w.A + g.B.y * w.B + g.C.y * w.C,
      };

      const grp = el('g', { class: 'zone', 'data-zone': z.id }, content);
      el('circle', { class: 'zone-hit', cx: c.x, cy: c.y, r: PIEZO_R * 2 }, grp);
      el('circle', { class: 'piezo', cx: c.x, cy: c.y, r: PIEZO_R }, grp);
      for (let k = 0; k < 4; k++) {
        const a = (k * Math.PI) / 4 + Math.PI / 8;
        const dx = Math.cos(a) * PIEZO_R * 0.5, dy = Math.sin(a) * PIEZO_R * 0.5;
        el('line', { class: 'piezo-cut', x1: c.x - dx, y1: c.y - dy, x2: c.x + dx, y2: c.y + dy }, grp);
      }
      const glowRect = el('circle', { class: 'zone-glow', cx: c.x, cy: c.y, r: PIEZO_R * 1.08, filter: 'url(#glow)' }, grp);
      const lp = add(c, mul(norm(sub(g.G, c)), PIEZO_R + 34));
      const label = el('text', { class: 'zone-label', x: lp.x, y: lp.y + 8 }, grp);
      label.textContent = z.label;
      const vel = el('text', { class: 'zone-vel', x: c.x, y: c.y }, grp);

      grp.addEventListener('pointerdown', (ev) => {
        ev.stopPropagation();
        const p = this.toView(ev);
        this.dispatchEvent(new CustomEvent('zoneclick', { detail: { zone: z.id, point: p, center: c } }));
      });

      this.zones[z.id] = { ...z, center: c, grp, glowRect, vel, level: 0, color: hitColor(0), velTimer: 0 };
    }

    this.dotLayer = el('g', {}, content);

    this.surfaceEl.addEventListener('pointerdown', (ev) => {
      const p = this.toView(ev);
      this.dispatchEvent(new CustomEvent('surfaceclick', { detail: { point: p } }));
    });
  }

  toView(ev) {
    const pt = this.svg.createSVGPoint();
    pt.x = ev.clientX; pt.y = ev.clientY;
    const m = this.svg.getScreenCTM().inverse();
    const r = pt.matrixTransform(m);
    return { x: r.x, y: r.y };
  }

  nearestZone(p) {
    let best = null, bd = Infinity;
    for (const z of Object.values(this.zones)) {
      const d = len(sub(p, z.center));
      if (d < bd) { bd = d; best = z.id; }
    }
    return { zone: best, dist: bd };
  }

  // Weighted centroid of zone centres; weights = per-zone peaks (any units).
  estimatePoint(weights) {
    let sx = 0, sy = 0, sw = 0;
    for (const z of Object.values(this.zones)) {
      const w = Math.max(0, weights[z.id] || 0);
      sx += z.center.x * w; sy += z.center.y * w; sw += w;
    }
    return sw > 0 ? { x: sx / sw, y: sy / sw } : null;
  }

  select(zoneId) {
    this.selected = zoneId;
    for (const z of Object.values(this.zones)) z.grp.classList.toggle('selected', z.id === zoneId);
  }

  // velocity: 0..127. point: optional estimated strike position.
  hit(zoneId, velocity, point) {
    const z = this.zones[zoneId];
    if (!z) return;
    const v = Math.max(0, Math.min(127, velocity)) / 127;
    z.level = Math.max(z.level, 0.35 + 0.65 * v);
    z.color = hitColor(v);
    z.glowRect.style.fill = z.color;
    z.vel.textContent = String(Math.round(velocity));
    z.velTimer = 1;
    this.surface.level = Math.max(this.surface.level, 0.06 + 0.12 * v);

    const origin = point || z.center;
    const ring = el('circle', { class: 'ripple', cx: origin.x, cy: origin.y, r: 10 }, this.rippleLayer);
    ring.style.stroke = z.color;
    this.ripples.push({ el: ring, t: 0, max: 110 + 200 * v, w: 3 + 8 * v });
    if (this.ripples.length > 24) this.ripples.shift().el.remove();

    if (point) {
      const dot = el('circle', { class: 'strike-dot', cx: point.x, cy: point.y, r: 9 }, this.dotLayer);
      this.dots.push({ el: dot, t: 0 });
      if (this.dots.length > 16) this.dots.shift().el.remove();
    }
  }

  clear() {
    for (const r of this.ripples) r.el.remove();
    for (const d of this.dots) d.el.remove();
    this.ripples = []; this.dots = [];
    for (const z of Object.values(this.zones)) { z.level = 0; z.velTimer = 0; }
    this.surface.level = 0;
  }

  _frame(ts) {
    const dt = this._last ? Math.min(0.1, (ts - this._last) / 1000) : 0;
    this._last = ts;

    for (const z of Object.values(this.zones)) {
      z.level *= Math.exp(-dt / 0.16);
      if (z.level < 0.003) z.level = 0;
      z.glowRect.style.opacity = z.level.toFixed(3);
      z.velTimer = Math.max(0, z.velTimer - dt / 0.7);
      z.vel.style.opacity = Math.min(1, z.velTimer * 1.6).toFixed(3);
    }

    this.surface.level *= Math.exp(-dt / 0.12);
    this.surfaceFlash.style.opacity = this.surface.level.toFixed(3);

    this.ripples = this.ripples.filter((r) => {
      r.t += dt / 0.55;
      if (r.t >= 1) { r.el.remove(); return false; }
      const e = 1 - Math.pow(1 - r.t, 3);
      r.el.setAttribute('r', (10 + e * r.max).toFixed(1));
      r.el.style.opacity = (1 - r.t).toFixed(3);
      r.el.style.strokeWidth = (r.w * (1 - r.t) + 1).toFixed(2);
      return true;
    });

    this.dots = this.dots.filter((d) => {
      d.t += dt / 1.5;
      if (d.t >= 1) { d.el.remove(); return false; }
      d.el.style.opacity = (1 - d.t).toFixed(3);
      return true;
    });

    requestAnimationFrame(this._frame);
  }
}
