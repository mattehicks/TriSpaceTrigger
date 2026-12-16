// Settings model, persistence and the sidebar UI.

import { ZONES } from './pad.js';

const STORE_KEY = 'trispace.settings.v1';

export const CHANNELS = [
  { id: 'g0', label: 'GPIO0 (ADC)' },
  { id: 'g1', label: 'GPIO1 (ADC)' },
  { id: 'g2', label: 'GPIO2 (ADC)' },
  { id: 'g3', label: 'GPIO3 (ADC)' },
  { id: 'g4', label: 'GPIO4 (ADC)' },
  { id: 'g12', label: 'GPIO12 (digital)' },
];

const CURVES = [
  { id: 'linear', label: 'Linear' },
  { id: 'log', label: 'Log (soft)' },
  { id: 'exp', label: 'Exp (hard)' },
  { id: 'max', label: 'Fixed 127' },
];

function zoneDefaults(id, source, note) {
  return {
    id, source, note,
    threshold: 30,      // 0..1023
    sensitivity: 60,    // 1..100
    scanTime: 3,        // ms
    maskTime: 60,       // ms
    curve: 'linear',
  };
}

export function defaultSettings() {
  return {
    device: { baud: 921600, fwMode: 'stream', decim: 10, sampleHz: 10000 },
    digitalLevel: 3000,
    position: { falloff: 0.5 },  // strike position model, see locate.js
    zones: [
      zoneDefaults('top', 'g0', 38),
      zoneDefaults('left', 'g1', 45),
      zoneDefaults('right', 'g12', 51),
    ],
    output: { transport: 'ble', channel: 10 },
    ui: { selectedZone: 'top', toolbarHidden: false, sidebarHidden: false, open: {} },
  };
}

export function loadSettings() {
  const d = defaultSettings();
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return d;
    const s = JSON.parse(raw);
    return {
      ...d, ...s,
      device: { ...d.device, ...s.device },
      output: { ...d.output, ...s.output },
      position: { ...d.position, ...s.position },
      ui: { ...d.ui, ...s.ui },
      zones: d.zones.map((z) => ({ ...z, ...(s.zones || []).find((q) => q.id === z.id) })),
    };
  } catch {
    return d;
  }
}

let saveTimer = 0;
export function saveSettings(s) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch { /* storage unavailable */ }
  }, 200);
}

/* ---------- small DOM helpers ---------- */

function h(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v === true) e.setAttribute(k, '');
    else if (v !== false && v !== null && v !== undefined) e.setAttribute(k, v);
  }
  for (const c of children) if (c !== null && c !== undefined) e.append(c);
  return e;
}

function section(id, title, s, ...children) {
  const open = s.ui.open[id] !== false;
  const d = h('details', { class: 'section', open }, h('summary', {}, title), h('div', { class: 'section-body' }, ...children));
  d.addEventListener('toggle', () => { s.ui.open[id] = d.open; saveSettings(s); });
  return d;
}

function slider(label, { min, max, step = 1, get, set, fmt = (v) => v, disabled = false }) {
  const val = h('span', { class: 'val' }, String(fmt(get())));
  const input = h('input', { type: 'range', min, max, step, value: get(), disabled });
  input.addEventListener('input', () => {
    const v = Number(input.value);
    set(v);
    val.textContent = String(fmt(v));
  });
  const row = h('div', { class: 'row' }, h('label', { title: label }, label), input, val);
  row.refresh = () => { input.value = get(); val.textContent = String(fmt(get())); };
  return row;
}

function select(label, { options, get, set, disabled = false }) {
  const sel = h('select', { disabled }, ...options.map((o) => h('option', { value: o.id }, o.label)));
  sel.value = get();
  sel.addEventListener('change', () => set(sel.value));
  const row = h('div', { class: 'row two' }, h('label', { title: label }, label), sel);
  row.refresh = () => { sel.value = get(); };
  return row;
}

function number(label, { min, max, get, set, disabled = false }) {
  const input = h('input', { type: 'number', min, max, value: get(), disabled });
  input.addEventListener('change', () => {
    const v = Math.max(min, Math.min(max, Math.round(Number(input.value) || 0)));
    input.value = v;
    set(v);
  });
  const row = h('div', { class: 'row two' }, h('label', { title: label }, label), input);
  row.refresh = () => { input.value = get(); };
  return row;
}

/* ---------- sidebar ---------- */

export function buildSidebar(root, s, hooks) {
  root.innerHTML = '';
  const changed = () => { saveSettings(s); hooks.onChange?.(); };
  const ui = {};

  // Device
  ui.connectBtn = h('button', { class: 'btn primary', onclick: () => hooks.onConnect() }, 'Connect');
  ui.portInfo = h('div', { class: 'note mono' }, 'No port');
  const fwMode = select('Firmware mode', {
    options: [
      { id: 'stream', label: 'Stream (hit preview)' },
      { id: 'hits', label: 'Hits (firmware threshold)' },
      { id: 'stats', label: 'Stats' },
      { id: 'off', label: 'Off' },
    ],
    get: () => s.device.fwMode,
    set: (v) => { s.device.fwMode = v; changed(); hooks.onDeviceSetting?.('mode', v); },
  });
  const decim = slider('Stream decim', {
    min: 1, max: 50, get: () => s.device.decim,
    set: (v) => { s.device.decim = v; changed(); hooks.onDeviceSetting?.('decim', v); },
    fmt: (v) => `${v}`,
  });
  root.append(section('device', 'Device', s,
    h('div', { class: 'btn-row' }, ui.connectBtn),
    ui.portInfo,
    fwMode, decim,
    h('div', { class: 'note' }, 'Hit preview runs in this app on the stream data until the firmware detector (M3/M4) exists.'),
  ));

  // Zones
  const zoneRows = [];
  const zone = () => s.zones.find((z) => z.id === s.ui.selectedZone) || s.zones[0];
  const zs = (key) => ({ get: () => zone()[key], set: (v) => { zone()[key] = v; changed(); } });

  const tabs = h('div', { class: 'tabs' }, ...ZONES.map((z) =>
    h('button', { class: 'tab', 'data-zone': z.id, onclick: () => hooks.onSelectZone(z.id) }, z.label)));

  zoneRows.push(
    select('Source', { options: CHANNELS, ...zs('source') }),
    number('MIDI note', { min: 0, max: 127, ...zs('note') }),
    slider('Threshold', { min: 0, max: 1023, ...zs('threshold') }),
    slider('Sensitivity', { min: 1, max: 100, ...zs('sensitivity') }),
    slider('Scan time', { min: 1, max: 10, step: 0.5, ...zs('scanTime'), fmt: (v) => `${v} ms` }),
    slider('Mask time', { min: 10, max: 250, step: 5, ...zs('maskTime'), fmt: (v) => `${v} ms` }),
    select('Curve', { options: CURVES, ...zs('curve') }),
  );
  const copyAll = h('button', {
    class: 'btn',
    onclick: () => {
      const src = zone();
      for (const z of s.zones) {
        if (z === src) continue;
        Object.assign(z, { threshold: src.threshold, sensitivity: src.sensitivity, scanTime: src.scanTime,
          maskTime: src.maskTime, curve: src.curve });
      }
      changed();
    },
  }, 'Copy to all zones');
  root.append(section('zones', 'Zones', s, tabs, ...zoneRows, h('div', { class: 'btn-row' }, copyAll)));

  // Position
  root.append(section('position', 'Position', s,
    slider('Falloff', {
      min: 0.15, max: 2, step: 0.05, get: () => s.position.falloff,
      set: (v) => { s.position.falloff = v; changed(); }, fmt: (v) => Number(v).toFixed(2),
    }),
    h('div', { class: 'note' }, 'Each sensor is modelled as reading strength x exp(-distance / falloff), with falloff '
      + 'in units of the sensor spacing. The strike is placed where the three distances fit the three readings, '
      + 'anywhere on the surface. Velocity uses the strength worked out at that point.'),
  ));

  ui.refreshZone = () => {
    for (const t of tabs.children) t.classList.toggle('active', t.dataset.zone === s.ui.selectedZone);
    for (const r of zoneRows) r.refresh();
  };
  ui.refreshZone();

  // Signals
  ui.meters = {};
  const meterRows = CHANNELS.map((c) => {
    const fill = h('div', { class: 'fill' });
    const thr = h('div', { class: 'thr' });
    const num = h('span', { class: 'num' }, '--');
    ui.meters[c.id] = { fill, thr, num };
    return h('div', { class: 'meter' }, h('span', { class: 'name' }, c.id), h('div', { class: 'bar' }, fill, thr), num);
  });
  root.append(section('signals', 'Signals', s, ...meterRows,
    h('div', { class: 'note' }, 'Bar: block peak (0-4095). Red mark: threshold of the zone mapped to that input.')));

  // Output (placeholder)
  root.append(section('output', 'Output', s,
    select('Transport', {
      options: [
        { id: 'ble', label: 'BLE-MIDI' },
        { id: 'serial', label: 'Serial MIDI (host bridge)' },
        { id: 'usb', label: 'USB-MIDI (ESP32-S3 only)' },
      ],
      get: () => s.output.transport, set: (v) => { s.output.transport = v; changed(); }, disabled: true,
    }),
    number('MIDI channel', { min: 1, max: 16, get: () => s.output.channel, set: (v) => { s.output.channel = v; changed(); }, disabled: true }),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn', disabled: true }, 'Read from device'),
      h('button', { class: 'btn', disabled: true }, 'Write to device')),
    h('div', { class: 'note' }, 'Placeholder. Device-side settings storage arrives with firmware M6.'),
  ));

  // Log
  ui.log = h('div', { class: 'log mono' });
  root.append(section('log', 'Log', s, ui.log));

  return ui;
}
