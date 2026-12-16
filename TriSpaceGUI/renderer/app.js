// TriSpace GUI - renderer entry.

import { Pad, ZONES } from './pad.js';
import { SerialLink } from './serial.js';
import { Detector } from './detector.js';
import { locate, synth, inside } from './locate.js';
import { loadSettings, saveSettings, buildSidebar, CHANNELS } from './settings.js';

const $ = (id) => document.getElementById(id);

const settings = loadSettings();
const pad = new Pad($('pad'));
const link = new SerialLink();
const detector = new Detector(() => settings);

const state = {
  columns: ['n', 'g0', 'g1', 'g2', 'g3', 'g4', 'g12'],
  levels: Object.fromEntries(CHANNELS.map((c) => [c.id, 0])),
  hits: 0,
  demo: false,
  demoTimer: 0,
  lastFrameN: -1,
};

/* ---------- sidebar ---------- */

const ui = buildSidebar($('sidebar'), settings, {
  onConnect: toggleConnect,
  onSelectZone: selectZone,
  onChange: () => {},
  onDeviceSetting: (key, value) => {
    if (!link.connected) return;
    if (key === 'mode') link.send(`mode ${value}`);
    if (key === 'decim') link.send(`decim ${value}`);
  },
});

function selectZone(id) {
  settings.ui.selectedZone = id;
  saveSettings(settings);
  pad.select(id);
  ui.refreshZone();
}
// No pad outline at startup: it appears once a zone tab is clicked in the sidebar.

/* ---------- log ---------- */

function log(msg) {
  const line = document.createElement('div');
  const t = new Date();
  line.textContent = `${t.toTimeString().slice(0, 8)} ${msg}`;
  ui.log.append(line);
  while (ui.log.childElementCount > 300) ui.log.firstElementChild.remove();
  ui.log.scrollTop = ui.log.scrollHeight;
}

/* ---------- toolbar / layout ---------- */

function applyLayout() {
  document.body.classList.toggle('toolbar-hidden', settings.ui.toolbarHidden);
  document.body.classList.toggle('sidebar-hidden', settings.ui.sidebarHidden);
  $('tb-sidebar').setAttribute('aria-pressed', String(!settings.ui.sidebarHidden));
}
function toggleToolbar() { settings.ui.toolbarHidden = !settings.ui.toolbarHidden; saveSettings(settings); applyLayout(); }
function toggleSidebar() { settings.ui.sidebarHidden = !settings.ui.sidebarHidden; saveSettings(settings); applyLayout(); }
applyLayout();

$('tb-hide').addEventListener('click', toggleToolbar);
$('toolbar-reveal').addEventListener('click', toggleToolbar);
$('tb-sidebar').addEventListener('click', toggleSidebar);
$('tb-connect').addEventListener('click', toggleConnect);
$('tb-demo').addEventListener('click', () => setDemo(!state.demo));
$('tb-clear').addEventListener('click', () => {
  pad.clear();
  state.hits = 0;
  $('sb-hits').textContent = 'hits 0';
  $('sb-last').textContent = 'last --';
});

window.addEventListener('keydown', (ev) => {
  if (ev.target instanceof HTMLInputElement || ev.target instanceof HTMLSelectElement) return;
  if (ev.ctrlKey && ev.key.toLowerCase() === 't') { ev.preventDefault(); toggleToolbar(); return; }
  if (ev.ctrlKey && ev.key.toLowerCase() === 'b') { ev.preventDefault(); toggleSidebar(); return; }
  const z = ZONES.find((q) => q.key === ev.key);
  if (z && !ev.repeat) simulateStrike(CENTERS[z.id], 60 + Math.random() * 67, 'key');
});

/* ---------- hits ---------- */

// One strike gives one reading per sensor. The strike position and strength are worked
// out from the three readings (locate.js). Velocity uses that strength; the strongest
// sensor supplies the note and the velocity settings.
const CENTERS = Object.fromEntries(ZONES.map((z) => [z.id, pad.zones[z.id].center]));
const CLICK_VELOCITY = 100;
const T_GROUP_MS = 15;  // firmware prints one T line per input that crossed; merge them

function padHit(readings, source) {
  const r = locate(readings, CENTERS, settings.position, pad.surfacePts);
  if (!r) return;
  const zs = settings.zones.find((z) => z.id === r.zone);
  const velocity = detector.velocity(zs, r.strength);
  pad.strike(r.point, velocity, readings);
  state.hits++;
  const pct = ZONES.map((z) => `${z.label[0]} ${Math.round((100 * (readings[z.id] || 0)) / r.total)}%`).join(' ');
  $('sb-hits').textContent = `hits ${state.hits}`;
  $('sb-last').textContent = `last v${velocity} n${zs.note} | ${pct}`;
  if (source === 'device') {
    log(`hit v${velocity} ${ZONES.map((z) => `${z.id}=${Math.round(readings[z.id] || 0)}`).join(' ')}`);
  }
}

// Test input (click, keys, demo): the readings the position model expects for a strike at `point`.
function simulateStrike(point, velocity, source) {
  const unit = synth(point, CENTERS, settings.position, 1);
  const zone = ZONES.reduce((best, z) => (unit[z.id] > unit[best] ? z.id : best), ZONES[0].id);
  const strength = detector.counts(settings.zones.find((z) => z.id === zone), velocity);
  padHit(Object.fromEntries(ZONES.map((z) => [z.id, unit[z.id] * strength])), source);
}

function randomSurfacePoint() {
  const xs = pad.surfacePts.map((p) => p.x), ys = pad.surfacePts.map((p) => p.y);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), w = Math.max(...xs) - x0, h = Math.max(...ys) - y0;
  for (;;) {
    const p = { x: x0 + Math.random() * w, y: y0 + Math.random() * h };
    if (inside(pad.surfacePts, p)) return p;
  }
}

// Firmware hits mode: the T lines of one strike arrive within a few ms; keep the largest
// reading per sensor and report one hit.
let pendingT = null;
function deviceReadings(readings) {
  if (!pendingT) {
    pendingT = { readings: {} };
    setTimeout(() => {
      const r = pendingT.readings;
      pendingT = null;
      padHit(r, 'device');
    }, T_GROUP_MS);
  }
  for (const [id, v] of Object.entries(readings)) {
    if (v > (pendingT.readings[id] || 0)) pendingT.readings[id] = v;
  }
}

pad.addEventListener('zoneclick', (ev) => simulateStrike(ev.detail.point, CLICK_VELOCITY, 'click'));
pad.addEventListener('surfaceclick', (ev) => simulateStrike(ev.detail.point, CLICK_VELOCITY, 'click'));

// Click on the stage outside the playing surface: hide the pad outline.
$('stage').addEventListener('pointerdown', (ev) => {
  if (!ev.target.closest('.surface-hit, .zone-hit')) pad.select(null);
});

function setDemo(on) {
  state.demo = on;
  $('tb-demo').setAttribute('aria-pressed', String(on));
  clearTimeout(state.demoTimer);
  if (on) {
    const step = () => {
      simulateStrike(randomSurfacePoint(), 25 + Math.random() * 102, 'demo');
      state.demoTimer = setTimeout(step, 180 + Math.random() * 520);
    };
    step();
  }
  updateConnUI();
}

/* ---------- serial ---------- */

async function toggleConnect() {
  if (link.connected) {
    await link.disconnect();
    return;
  }
  try {
    await link.connect(settings.device.baud);
  } catch (err) {
    log(`connect failed: ${err.message || err}`);
  }
}

link.addEventListener('open', async (ev) => {
  const info = ev.detail || {};
  const vid = info.usbVendorId !== undefined ? info.usbVendorId.toString(16).padStart(4, '0') : '----';
  const pid = info.usbProductId !== undefined ? info.usbProductId.toString(16).padStart(4, '0') : '----';
  ui.portInfo.textContent = `USB ${vid}:${pid} @ ${settings.device.baud}`;
  log(`connected ${vid}:${pid}`);
  detector.reset();
  state.lastFrameN = -1;
  updateConnUI();
  await link.send(`decim ${settings.device.decim}`);
  await link.send(`mode ${settings.device.fwMode}`);
});

link.addEventListener('close', () => {
  log('disconnected');
  ui.portInfo.textContent = 'No port';
  updateConnUI();
});

link.addEventListener('error', (ev) => log(`serial error: ${ev.detail?.message || ev.detail}`));

link.addEventListener('line', (ev) => handleLine(ev.detail));

const RE_STATS = /^S\s+([\d.]+)Hz\s+bad=(\d+)\s+ovf=(\d+)\s+qd=(\d+)/;
const RE_STATS_CH = /g(\d+)\s+(\d+)\/\s*(\d+)\/\s*(\d+)/g;
const RE_STATS_DIG = /g(\d+)\s+lvl=(\d)\s+rise=(\d+)/;

function handleLine(line) {
  const c0 = line.charCodeAt(0);

  if (c0 >= 48 && c0 <= 57) { // digit: CSV frame
    const parts = line.split(',');
    if (parts.length !== state.columns.length) return;
    const values = {};
    for (let i = 1; i < parts.length; i++) values[state.columns[i]] = Number(parts[i]);
    const n = Number(parts[0]);
    for (const [k, v] of Object.entries(values)) {
      const lv = k === 'g12' ? v * 4095 : v;
      if (lv > state.levels[k]) state.levels[k] = lv;
    }
    const t = (n / settings.device.sampleHz) * 1000;
    if (n < state.lastFrameN) detector.reset(); // device restarted
    state.lastFrameN = n;
    for (const hit of detector.feed(t, values)) padHit(hit.peaks, 'device');
    return;
  }

  if (line.startsWith('S ')) {
    const m = RE_STATS.exec(line);
    if (m) {
      $('sb-rate').textContent = `rate ${Number(m[1]).toFixed(0)} Hz/ch`;
      $('sb-err').textContent = `bad ${m[2]} ovf ${m[3]} qd ${m[4]}`;
    }
    RE_STATS_CH.lastIndex = 0;
    let cm;
    while ((cm = RE_STATS_CH.exec(line))) {
      const id = `g${cm[1]}`;
      const max = Number(cm[4]);
      if (id in state.levels && max > state.levels[id]) state.levels[id] = max;
    }
    const dm = RE_STATS_DIG.exec(line);
    if (dm) state.levels[`g${dm[1]}`] = Number(dm[3]) > 0 || dm[2] === '1' ? 4095 : 0;
    return;
  }

  if (line.startsWith('T ')) { // firmware threshold hit: "T g1 peak=812 base=34 t=12.3456 | g0=.. ..."
    log(line);
    const src = line.split(/\s+/)[1];
    const zs = settings.zones.find((z) => z.source === src);
    if (zs) {
      const readings = {};
      for (const m of line.matchAll(/(g\d+)=(\d+)/g)) {
        const z = settings.zones.find((zz) => zz.source === m[1]);
        if (z) readings[z.id] = Number(m[2]);
      }
      if (src === 'g12') readings[zs.id] = settings.digitalLevel;  // digital probe: no amplitude
      deviceReadings(readings);
    }
    return;
  }

  if (line.startsWith('H ')) { // reserved: firmware hit event "H <zone> <velocity>"
    const [, zone, vel] = line.split(/\s+/);
    if (pad.zones[zone]) simulateStrike(CENTERS[zone], Number(vel), 'device');
    return;
  }

  if (line.startsWith('# n,')) {
    state.columns = line.slice(2).split(',');
    log(`stream columns: ${state.columns.join(',')}`);
    return;
  }

  if (line.startsWith('#')) log(line.slice(1).trim());
}

/* ---------- status / meters ---------- */

function updateConnUI() {
  const on = link.connected;
  $('sb-dot').className = `dot ${on ? 'on' : state.demo ? 'demo' : ''}`;
  $('sb-conn').textContent = on ? 'Connected' : state.demo ? 'Demo' : 'Disconnected';
  $('tb-connect').textContent = on ? 'Disconnect' : 'Connect';
  ui.connectBtn.textContent = on ? 'Disconnect' : 'Connect';
  $('sb-source').textContent = `source: ${on ? 'device' : state.demo ? 'demo' : 'none'}`;
}
updateConnUI();

function renderMeters() {
  const thrBy = {};
  for (const z of settings.zones) thrBy[z.source] = Math.max(thrBy[z.source] || 0, z.threshold * 4);
  for (const c of CHANNELS) {
    const m = ui.meters[c.id];
    const v = state.levels[c.id];
    const pct = Math.min(100, (v / 4095) * 100);
    m.fill.style.width = `${pct.toFixed(1)}%`;
    m.fill.classList.toggle('hot', thrBy[c.id] !== undefined && v > thrBy[c.id]);
    m.num.textContent = link.connected ? String(Math.round(v)) : '--';
    if (thrBy[c.id] !== undefined && c.id !== 'g12') {
      m.thr.style.display = '';
      m.thr.style.left = `${Math.min(100, (thrBy[c.id] / 4095) * 100).toFixed(1)}%`;
    } else {
      m.thr.style.display = 'none';
    }
    state.levels[c.id] = v * 0.85; // peak-hold decay per frame
  }
  requestAnimationFrame(renderMeters);
}
requestAnimationFrame(renderMeters);

log('ready');
if (!link.available) log('Web Serial not available: demo and click input only');
