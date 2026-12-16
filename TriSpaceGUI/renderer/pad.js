// Pad rendering: truncated equilateral triangle (red molded rim, black rubber surface)
// with three piezo sensors. Static art (lighting, bevels, texture, shadows) is built once
// as an SVG image so the SVG filters are rasterised once; hit effects animate on top. Geometry measured from the open-top prototype photo
// (20261207_183718.jpg): corner cut, sensor centres and disc size are expressed
// relative to the full (untruncated) triangle so they scale with SIDE.

const NS = 'http://www.w3.org/2000/svg';

const VIEW_W = 1000;
const VIEW_H = 900;
const SIDE = 960;       // full (untruncated) triangle side, viewBox units
const CUT = 0.245;      // corner cut as a fraction of SIDE (measured 0.240-0.248)
const RIM = 30;         // rim width
const CORNER_R = 30;    // corner rounding radius
const PIEZO_R = 0.0576 * SIDE;  // sensor disc radius (measured)
const ZONE_R = PIEZO_R * 1.25;   // zone overlay radius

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
  // v: 0..1  deep amber -> hot white-gold
  const h = 18 + 22 * v;
  const l = 50 + 16 * v;
  return `hsl(${h.toFixed(0)}, 100%, ${l.toFixed(0)}%)`;
}

const f = (n) => n.toFixed(2);

// Static art: drop shadow, lit red rim with bevel and specular, recessed rubber surface
// with grain (featureless playing surface), rim bumpers. Zone markings are overlays, drawn live.
function staticArt(g, vb, innerD, outerD, sensors) {
  const [vx, vy, vw, vh] = vb;
  // Three rubber bumpers on the rim, centred on the long sides (as on the prototype).
  const P = g.pts;
  const bumpers = [[0, 1], [2, 3], [4, 5]].map(([i, j]) => {
    const a = P[i], b = P[j];
    const m = lerp(a, b, 0.5);
    const ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    const w = 120, h = RIM - 6;
    return `<g transform="translate(${f(m.x)} ${f(m.y)}) rotate(${f(ang)})">
      <rect x="${-w / 2}" y="${f(-h / 2 + 2)}" width="${w}" height="${f(h)}" rx="${f(h / 2)}" fill="#000" opacity="0.5" filter="url(#soft3)"/>
      <rect x="${-w / 2}" y="${f(-h / 2)}" width="${w}" height="${f(h)}" rx="${f(h / 2)}" fill="url(#bumper)" filter="url(#puckBevel)"/>
    </g>`;
  }).join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx} ${vy} ${vw} ${vh}" width="${vw * 2}" height="${vh * 2}">
  <defs>
    <linearGradient id="rimBase" x1="0" y1="0" x2="0.25" y2="1">
      <stop offset="0" stop-color="#e5454b"/><stop offset="0.45" stop-color="#c3232c"/><stop offset="1" stop-color="#78101a"/>
    </linearGradient>
    <radialGradient id="rubber" cx="0.42" cy="0.32" r="0.85">
      <stop offset="0" stop-color="#2b2e33"/><stop offset="0.55" stop-color="#1b1d21"/><stop offset="1" stop-color="#101114"/>
    </radialGradient>
    <radialGradient id="puck" cx="0.38" cy="0.3" r="0.85">
      <stop offset="0" stop-color="#34373d"/><stop offset="0.6" stop-color="#1d1f23"/><stop offset="1" stop-color="#121316"/>
    </radialGradient>
    <linearGradient id="bumper" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#3a3d42"/><stop offset="1" stop-color="#121315"/>
    </linearGradient>
    <radialGradient id="sheen" cx="0.3" cy="0.18" r="0.55">
      <stop offset="0" stop-color="#fff" stop-opacity="0.10"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
    </radialGradient>
    <filter color-interpolation-filters="sRGB" id="soft3" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="3"/></filter>
    <filter color-interpolation-filters="sRGB" id="soft6" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="6"/></filter>
    <filter color-interpolation-filters="sRGB" id="ground" x="-30%" y="-30%" width="160%" height="170%">
      <feGaussianBlur in="SourceAlpha" stdDeviation="22"/><feOffset dy="34" result="b"/>
      <feFlood flood-color="#000" flood-opacity="0.75"/><feComposite in2="b" operator="in"/>
    </filter>
    <filter color-interpolation-filters="sRGB" id="rimBevel" x="-5%" y="-5%" width="110%" height="110%">
      <feGaussianBlur in="SourceAlpha" stdDeviation="7" result="bl"/>
      <feDiffuseLighting in="bl" surfaceScale="7" diffuseConstant="1.05" lighting-color="#fff" result="diff">
        <feDistantLight azimuth="235" elevation="48"/>
      </feDiffuseLighting>
      <feComposite in="SourceGraphic" in2="diff" operator="arithmetic" k1="1.1" result="lit"/>
      <feSpecularLighting in="bl" surfaceScale="7" specularConstant="0.85" specularExponent="26" lighting-color="#ffe9e4" result="spec">
        <feDistantLight azimuth="235" elevation="48"/>
      </feSpecularLighting>
      <feComposite in="spec" in2="SourceAlpha" operator="in" result="specIn"/>
      <feComposite in="lit" in2="specIn" operator="arithmetic" k2="1" k3="0.9"/>
    </filter>
    <filter color-interpolation-filters="sRGB" id="puckBevel" x="-10%" y="-10%" width="120%" height="120%">
      <feGaussianBlur in="SourceAlpha" stdDeviation="4" result="bl"/>
      <feSpecularLighting in="bl" surfaceScale="4" specularConstant="0.55" specularExponent="18" lighting-color="#cfd6e0" result="spec">
        <feDistantLight azimuth="235" elevation="50"/>
      </feSpecularLighting>
      <feComposite in="spec" in2="SourceAlpha" operator="in" result="specIn"/>
      <feComposite in="SourceGraphic" in2="specIn" operator="arithmetic" k2="1" k3="0.6"/>
    </filter>
    <filter color-interpolation-filters="sRGB" id="grain" x="0" y="0" width="100%" height="100%">
      <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" result="n"/>
      <feColorMatrix in="n" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.09 0" result="nw"/>
      <feComposite in="nw" in2="SourceAlpha" operator="in" result="nIn"/>
      <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="nIn"/></feMerge>
    </filter>
    <filter color-interpolation-filters="sRGB" id="recess" x="-5%" y="-5%" width="110%" height="110%">
      <feFlood flood-color="#000" result="k"/>
      <feComposite in="k" in2="SourceAlpha" operator="out" result="inv"/>
      <feGaussianBlur in="inv" stdDeviation="9"/><feOffset dx="5" dy="9" result="sh"/>
      <feComposite in="sh" in2="SourceAlpha" operator="in" result="shIn"/>
      <feComponentTransfer in="shIn" result="shA"><feFuncA type="linear" slope="0.95"/></feComponentTransfer>
      <feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="shA"/></feMerge>
    </filter>
  </defs>
  <path d="${outerD}" fill="#000" filter="url(#ground)"/>
  <path d="${outerD}" fill="url(#rimBase)" filter="url(#rimBevel)"/>
  ${bumpers}
  <g filter="url(#recess)">
    <path d="${innerD}" fill="url(#rubber)" filter="url(#grain)"/>
  </g>
  <path d="${innerD}" fill="url(#sheen)"/>
</svg>`;
}

export class Pad extends EventTarget {
  constructor(svg) {
    super();
    this.svg = svg;
    this.zones = {};
    this.ripples = [];
    this.dots = [];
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

    // Fit the viewBox to the pad outline plus room for the ground shadow.
    const m = 16;
    const xs = g.pts.map((p) => p.x), ys = g.pts.map((p) => p.y);
    const minX = Math.min(...xs) - m, minY = Math.min(...ys) - m;
    const vb = [minX, minY, Math.max(...xs) - minX + m, Math.max(...ys) - minY + m + 50];
    svg.setAttribute('viewBox', vb.join(' '));

    const innerPts = inset(g.pts, RIM);
    this.surfacePts = innerPts;
    const innerD = roundedPath(innerPts, Math.max(4, CORNER_R - RIM * 0.6));
    const outerD = roundedPath(g.pts, CORNER_R);

    const sensors = ZONES.map((z) => {
      const w = SENSOR_BARY[z.id];
      const c = { x: g.A.x * w.A + g.B.x * w.B + g.C.x * w.C, y: g.A.y * w.A + g.B.y * w.B + g.C.y * w.C };
      const label = add(c, mul(norm(sub(g.G, c)), ZONE_R + (z.id === 'top' ? 30 : 44)));
      return { id: z.id, c, label, text: z.label };
    });

    const svgText = staticArt(g, vb, innerD, outerD, sensors);
    el('image', {
      href: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`,
      x: vb[0], y: vb[1], width: vb[2], height: vb[3], preserveAspectRatio: 'none', 'pointer-events': 'none',
    }, svg);

    const defs = el('defs', {}, svg);
    const glow = el('filter', { id: 'glow', x: '-60%', y: '-60%', width: '220%', height: '220%' }, defs);
    el('feGaussianBlur', { stdDeviation: '22', result: 'b' }, glow);
    const merge = el('feMerge', {}, glow);
    el('feMergeNode', { in: 'b' }, merge);
    el('feMergeNode', { in: 'SourceGraphic' }, merge);
    el('clipPath', { id: 'surfaceClip' }, defs).appendChild(el('path', { d: innerD }));

    // Surface click target (transparent, on top of the art).
    this.surfaceEl = el('path', { class: 'surface-hit', d: innerD }, svg);

    const fx = el('g', { 'clip-path': 'url(#surfaceClip)', class: 'fx' }, svg);
    this.spillLayer = el('g', {}, fx);
    this.rippleLayer = el('g', {}, fx);
    const markLayer = el('g', {}, svg);
    const discLayer = el('g', {}, svg);
    this.dotLayer = el('g', {}, fx);
    const topLayer = el('g', {}, svg);

    for (const s of sensors) {
      const z = ZONES.find((q) => q.id === s.id);
      const c = s.c;

      const spillGrad = el('radialGradient', { id: `spill-${z.id}` }, defs);
      const sp0 = el('stop', { offset: '0', 'stop-color': hitColor(0.5), 'stop-opacity': '0.55' }, spillGrad);
      el('stop', { offset: '1', 'stop-color': hitColor(0.5), 'stop-opacity': '0' }, spillGrad);
      const spill = el('circle', { class: 'spill', cx: c.x, cy: c.y, r: PIEZO_R * 4.2, fill: `url(#spill-${z.id})` }, this.spillLayer);

      const discGrad = el('radialGradient', { id: `disc-${z.id}`, cx: '0.42', cy: '0.38', r: '0.65' }, defs);
      el('stop', { offset: '0', 'stop-color': '#ffe2a8' }, discGrad);
      const dg1 = el('stop', { offset: '0.45', 'stop-color': hitColor(0.6) }, discGrad);
      const dg2 = el('stop', { offset: '1', 'stop-color': hitColor(0.2), 'stop-opacity': '0.85' }, discGrad);
      const glowDisc = el('circle', { class: 'zone-glow', cx: c.x, cy: c.y, r: ZONE_R * 0.8, fill: `url(#disc-${z.id})`, filter: 'url(#glow)' }, discLayer);

      el('circle', { class: 'zone-mark', cx: c.x, cy: c.y, r: ZONE_R }, markLayer);
      el('circle', { class: 'zone-dot', cx: c.x, cy: c.y, r: 3 }, markLayer);
      const lbl = el('text', { class: 'zone-label', x: s.label.x, y: s.label.y + 8 }, markLayer);
      lbl.textContent = z.label;
      const ring = el('circle', { class: 'select-ring', cx: c.x, cy: c.y, r: ZONE_R + 8 }, topLayer);
      const vel = el('text', { class: 'zone-vel', x: c.x, y: c.y }, topLayer);
      const hitArea = el('circle', { class: 'zone-hit', cx: c.x, cy: c.y, r: ZONE_R * 1.6 }, topLayer);
      hitArea.addEventListener('pointerdown', (ev) => {
        ev.stopPropagation();
        const p = this.toView(ev);
        this.dispatchEvent(new CustomEvent('zoneclick', { detail: { zone: z.id, point: p, center: c } }));
      });

      this.zones[z.id] = { ...z, center: c, ring, glowDisc, spill, stops: [sp0, spillGrad.lastChild, dg1, dg2],
        vel, level: 0, spillLevel: 0, color: hitColor(0), velTimer: 0 };
    }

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

  select(zoneId) {
    this.selected = zoneId;
    for (const z of Object.values(this.zones)) z.ring.classList.toggle('on', z.id === zoneId);
  }

  // One strike. point: inferred strike position. velocity: 0..127.
  // readings: { zoneId: counts }. Every sensor lights in proportion to its own reading
  // and shows it; the strike mark links the point to the sensors (line weight = share).
  strike(point, velocity, readings) {
    const v = Math.max(0, Math.min(127, velocity)) / 127;
    const zones = Object.values(this.zones);
    const val = (z) => Math.max(0, readings[z.id] || 0);
    const max = Math.max(...zones.map(val));
    const total = zones.reduce((sum, z) => sum + val(z), 0);
    if (!(max > 0)) return;

    const mark = el('g', {}, this.dotLayer);
    for (const z of zones) {
      const r = val(z);
      if (r <= 0) continue;
      const rel = r / max;
      z.level = Math.max(z.level, (0.35 + 0.65 * v) * rel);
      z.spillLevel = Math.max(z.spillLevel, (0.25 + 0.75 * v) * rel);
      z.color = hitColor(v * rel);
      const [s0, s1, d1, d2] = z.stops;
      s0.setAttribute('stop-color', z.color); s1.setAttribute('stop-color', z.color);
      d1.setAttribute('stop-color', z.color); d2.setAttribute('stop-color', hitColor(v * rel * 0.4));
      z.spill.setAttribute('r', (PIEZO_R * (2.8 + 2.4 * v * rel)).toFixed(1));
      z.vel.textContent = String(Math.round(r));
      z.velTimer = 1;
      const share = r / total;
      el('line', {
        class: 'strike-link', x1: z.center.x, y1: z.center.y, x2: point.x, y2: point.y,
        'stroke-width': (1 + 5 * share).toFixed(2), 'stroke-opacity': (0.2 + 0.8 * share).toFixed(2),
      }, mark);
    }

    const color = hitColor(v);
    const ring = el('circle', { class: 'ripple', cx: point.x, cy: point.y, r: 10 }, this.rippleLayer);
    ring.style.stroke = color;
    this.ripples.push({ el: ring, t: 0, max: 120 + 220 * v, w: 2 + 7 * v });
    if (this.ripples.length > 24) this.ripples.shift().el.remove();

    el('circle', { class: 'strike-dot', cx: point.x, cy: point.y, r: 7 }, mark);
    const label = el('text', { class: 'strike-vel', x: point.x, y: point.y - 16 }, mark);
    label.textContent = String(Math.round(velocity));
    this.dots.push({ el: mark, t: 0 });
    if (this.dots.length > 16) this.dots.shift().el.remove();
  }

  clear() {
    for (const r of this.ripples) r.el.remove();
    for (const d of this.dots) d.el.remove();
    this.ripples = []; this.dots = [];
    for (const z of Object.values(this.zones)) { z.level = 0; z.spillLevel = 0; z.velTimer = 0; }
  }

  _frame(ts) {
    const dt = this._last ? Math.min(0.1, (ts - this._last) / 1000) : 0;
    this._last = ts;

    for (const z of Object.values(this.zones)) {
      z.level *= Math.exp(-dt / 0.16);
      if (z.level < 0.003) z.level = 0;
      z.spillLevel *= Math.exp(-dt / 0.28);
      if (z.spillLevel < 0.003) z.spillLevel = 0;
      z.glowDisc.style.opacity = z.level.toFixed(3);
      z.spill.style.opacity = z.spillLevel.toFixed(3);
      z.velTimer = Math.max(0, z.velTimer - dt / 0.7);
      z.vel.style.opacity = Math.min(1, z.velTimer * 1.6).toFixed(3);
    }

    this.ripples = this.ripples.filter((r) => {
      r.t += dt / 0.6;
      if (r.t >= 1) { r.el.remove(); return false; }
      const e = 1 - Math.pow(1 - r.t, 3);
      r.el.setAttribute('r', (10 + e * r.max).toFixed(1));
      r.el.style.opacity = (0.9 * (1 - r.t)).toFixed(3);
      r.el.style.strokeWidth = (r.w * (1 - r.t) + 0.8).toFixed(2);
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
