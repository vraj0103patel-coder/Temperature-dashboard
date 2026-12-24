/* Kitchen Monitoring dashboard
 * Reads sensor data in the browser using the devices listed in config.js.
 * Field names are shown exactly as configured on the data source; device names can be overridden in config.js.
 */
'use strict';

/* ================= constants ================= */
const REFRESH_MS = 30000;
// Client portal (client.html) sets window.VM_MODE = 'client': temperatures only, no alerts/admin/AI.
const CLIENT = window.VM_MODE === 'client';
const PAGE_SIZE = 50;
const RANGES = [
  { k: '6h', label: '6H', t: '6 hours', h: 6 },
  { k: '1d', label: '1D', t: '1 day', h: 24 },
  { k: '2d', label: '2D', t: '2 days', h: 48 },
  { k: '3d', label: '3D', t: '3 days', h: 72 },
  { k: '4d', label: '4D', t: '4 days', h: 96 },
  { k: '5d', label: '5D', t: '5 days', h: 120 },
  { k: '7d', label: '7D', t: '7 days', h: 168 },
  { k: '10d', label: '10D', t: '10 days', h: 240 },
  { k: '30d', label: '30D', t: '30 days', h: 720 },
  { k: 'custom', label: 'Custom' },
];
const DEFAULT_RANGE = '1d';
const HOT_HOLD = 65;   // °C — FSSAI hot-holding critical limit (see kb.js)
const AGG_OPTIONS = [
  ['', 'Raw (every reading)'], ['10', '10 minutes'], ['15', '15 minutes'], ['30', '30 minutes'],
  ['60', '1 hour'], ['240', '4 hours'], ['720', '12 hours'], ['1440', '1 day'],
];
// Categorical palette (validated order) — light / dark steps
const PAL_L = ['#0891b2', '#d97706', '#059669', '#7c3aed', '#db2777', '#2563eb', '#dc2626', '#65a30d'];  // outside=cyan, inside=amber, …
const PAL_D = ['#22d3ee', '#f59e0b', '#34d399', '#a78bfa', '#f472b6', '#60a5fa', '#f87171', '#a3e635'];
const DEFAULT_RULES = {
  staleMin: 5,
  offlineMin: 60,
  fields: { 'Battery (%)': { min: 20, max: null }, 'RSSI (dBm)': { min: -90, max: null } },
};

/* ================= state ================= */
const S = {
  devices: [],
  loaded: false,
  loadError: null,
  range: RANGES.some(r => r.k === lsGet('vm.range', '')) ? lsGet('vm.range', '') : DEFAULT_RANGE,
  custom: lsGet('vm.custom', null),
  rules: structuredClone(DEFAULT_RULES),
  charts: [],
  cache: new Map(),
  tablePage: 0,
  compareField: lsGet('vm.compareField', null),
  lastCheck: null,
};

/* ================= utils ================= */
function lsGet(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => (v == null || v === '' || isNaN(Number(v))) ? null : Number(v);
// dark is the default look; light only when chosen with the toggle
const isDark = () => document.documentElement.dataset.theme !== 'light';
const hexA = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };

/* ---------- field kinds, icons, gauges ---------- */
function kindOf(f) {
  const n = f.name.toLowerCase();
  if (/^temp/.test(n)) return 'temp';
  if (/cpu/.test(n)) return 'cpu';
  if (f.unit === 'dBm' || /rssi|signal/.test(n)) return 'signal';
  if (f.unit === 'V' || /volt/.test(n)) return 'volt';
  if (/batt/.test(n)) return 'battery';
  return 'other';
}
function kindIcon(f, v) {
  const k = kindOf(f);
  if (k === 'battery') {
    const p = Math.max(0, Math.min(100, v ?? 0));
    return `<svg viewBox="0 0 24 24" width="20" height="20"><rect x="2.5" y="7" width="17" height="10" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><rect x="20" y="10" width="2" height="4" rx="1" fill="currentColor"/><rect x="4.5" y="9" width="${(13 * p / 100).toFixed(1)}" height="6" rx="1.2" fill="currentColor"/></svg>`;
  }
  if (k === 'signal') {
    const bars = v == null ? 0 : v > -55 ? 4 : v > -67 ? 3 : v > -80 ? 2 : v > -90 ? 1 : 0;
    return `<svg viewBox="0 0 24 24" width="20" height="20">${[0, 1, 2, 3].map(i => `<rect x="${3 + i * 5}" y="${16 - i * 4}" width="3.4" height="${5 + i * 4}" rx="1" fill="currentColor" opacity="${i < bars ? 1 : 0.25}"/>`).join('')}</svg>`;
  }
  if (k === 'volt') return '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" fill="currentColor"/></svg>';
  if (k === 'cpu') return ICON.chip;
  if (k === 'temp') return '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M12 3a2.5 2.5 0 0 0-2.5 2.5v8.3a4.5 4.5 0 1 0 5 0V5.5A2.5 2.5 0 0 0 12 3z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="17.5" r="2" fill="currentColor"/><path d="M12 9v7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  return ICON.wave;
}
const KIND_COLOR = { temp: '#FF9933', battery: '#34d399', signal: '#a78bfa', volt: '#f472b6', cpu: '#60a5fa', other: '#22d3ee' };
let artSeq = 0;
/** Cooking-vessel illustration: saffron fill = inside temperature on a 0–100 °C scale, dashed line = hot-holding limit. */
function vesselArt(v) {
  const id = 'va' + (++artSeq);
  const p = v == null ? 0 : Math.max(0, Math.min(1, v / 100));
  const top = 44, h = 96, y = top + h * (1 - p), ly = top + h * (1 - HOT_HOLD / 100);
  const hot = v != null && v >= 60;
  return `<svg class="vessel-svg" viewBox="0 0 120 150" role="img" aria-label="Inside temperature ${v == null ? 'no data' : fmt(v, 1) + ' °C'}">
    <defs><linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFB766"/><stop offset="1" stop-color="#E8650A"/></linearGradient>
    <clipPath id="${id}c"><rect x="22" y="${top}" width="76" height="${h}" rx="14"/></clipPath></defs>
    ${hot ? `<g class="steam" stroke="var(--text-tertiary)" stroke-width="2.4" fill="none" stroke-linecap="round"><path d="M46 20c-4 4 4 6 0 10"/><path d="M60 16c-4 4 4 6 0 10"/><path d="M74 20c-4 4 4 6 0 10"/></g>` : ''}
    <rect x="54" y="30" width="12" height="7" rx="3" fill="var(--border-strong)"/>
    <rect x="28" y="36" width="64" height="6" rx="3" fill="var(--border-strong)"/>
    <rect x="6" y="58" width="18" height="8" rx="4" fill="var(--border-strong)"/><rect x="96" y="58" width="18" height="8" rx="4" fill="var(--border-strong)"/>
    <rect x="22" y="${top}" width="76" height="${h}" rx="14" fill="var(--surface-2)" stroke="var(--border-strong)" stroke-width="2"/>
    <rect x="22" y="${y.toFixed(1)}" width="76" height="${(top + h - y).toFixed(1)}" fill="url(#${id}g)" clip-path="url(#${id}c)" opacity=".95"/>
    <line x1="24" x2="96" y1="${ly}" y2="${ly}" stroke="var(--text-primary)" stroke-opacity=".55" stroke-width="1.2" stroke-dasharray="3 3"/>
    <text x="101" y="${ly + 3}" class="art-tick">${HOT_HOLD}°</text>
  </svg>`;
}
const palette = i => (isDark() ? PAL_D : PAL_L)[i % 8];
/* Temperature colours go by the field's NAME, not its position: the vessels list their
 * inside/outside probes in different field slots. Inside = saffron, outside = blue. */
const isInside = f => /inside|inner|core/i.test(f.name);
const isOutside = f => /outside|outer|ambient/i.test(f.name);
const C_IN = () => isDark() ? '#FF9933' : '#EA7C12';
const C_OUT = () => isDark() ? '#4D94F2' : '#2F80ED';
const C_DIFF = () => isDark() ? '#A78BFA' : '#7C3AED';
function fcolor(f) {
  if (kindOf(f) === 'temp') { if (isInside(f)) return C_IN(); if (isOutside(f)) return C_OUT(); }
  return palette(f.ci);
}
/** Inside / outside temperature fields of a device (either may be missing). */
function tempPair(d) {
  const t = d.fields.filter(f => kindOf(f) === 'temp');
  const inside = t.find(isInside) || null, outside = t.find(isOutside) || null;
  return { inside, outside, temps: t };
}
const shortName = f => f.name.replace(/^temp\.?\s*/i, '').replace(/\s*\(([^)]+)\)\s*$/, ' $1');
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const tsUtc = ms => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');

function unitOf(name) {
  const m = String(name).match(/\(([^)]+)\)\s*$/);
  if (m) return m[1];
  if (/temp/i.test(name)) return '°C';
  return '';
}
function decimalsOf(unit) {
  if (unit === '%' || unit === 'dBm') return 0;
  if (unit === 'V') return 2;
  if (unit === '°C') return 2;
  return 2;
}
function fmt(v, d = 2) {
  if (v == null || isNaN(v)) return '—';
  return Number(v).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
}
function fmtVal(v, f) { return v == null ? '—' : `${fmt(v, f.dec)}${f.unit ? `<small>${esc(f.unit)}</small>` : ''}`; }
function fmtValText(v, f) { return v == null ? '—' : `${fmt(v, f.dec)}${f.unit ? (f.unit === '%' ? '%' : ' ' + f.unit) : ''}`; }
function ago(ts) {
  if (!ts) return 'never';
  const s = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60); if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60); if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
}
const fmtTime = ms => new Date(ms).toLocaleString([], { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();
const fmtClock = ms => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const fmtShort = ms => new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
function fmtTz(ms, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(ms).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
}
function toast(msg) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 3200);
}
function slug(s) { return String(s).replace(/[^\w\-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, ''); }

const ICON = {
  grid: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  bell: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  download: '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  chip: '<svg viewBox="0 0 24 24" width="18" height="18"><rect x="6" y="6" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  ext: '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  warn: '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M12 3 2 20h20L12 3zM12 10v4M12 17h.01" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  crit: '<svg viewBox="0 0 24 24" width="16" height="16"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7v6M12 16.5h.01" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  ok: '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M5 12.5 10 17l9-10" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  clock: '<svg viewBox="0 0 24 24" width="16" height="16"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 7v5l3 2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  wave: '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M3 12h4l2-6 4 12 2-6h6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  table: '<svg viewBox="0 0 24 24" width="16" height="16"><rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 10h18M9 10v10" stroke="currentColor" stroke-width="2"/></svg>',
  gear: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><circle cx="16" cy="7" r="2.2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="10" cy="17" r="2.2" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  lock: '<svg viewBox="0 0 24 24" width="14" height="14"><rect x="5" y="11" width="14" height="9" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  user: '<svg viewBox="0 0 24 24" width="18" height="18"><circle cx="12" cy="8" r="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M4 20c1.5-4 4.5-6 8-6s6.5 2 8 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  pot: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M9 3.5c-.8 1 .8 1.8 0 2.8M12 3c-.8 1 .8 1.8 0 2.8M15 3.5c-.8 1 .8 1.8 0 2.8" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M3.5 9.5h17M5 9.5v6a4 4 0 0 0 4 4h6a4 4 0 0 0 4-4v-6M2 11.5h3M19 11.5h3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" width="16" height="16"><rect x="3.5" y="5" width="17" height="15" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.5 10h17M8 3v4M16 3v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="15" height="15"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  eye: '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  logout: '<svg viewBox="0 0 24 24" width="15" height="15"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="15" height="15"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M8 12.5l3 3 5-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  trend: '<svg viewBox="0 0 24 24" width="15" height="15"><path d="M3 17l6-6 4 4 8-8M15 7h6v6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  sun: '<svg viewBox="0 0 24 24" width="17" height="17"><circle cx="12" cy="12" r="4" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
  moon: '<svg viewBox="0 0 24 24" width="17" height="17"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>',
  wifi: '<svg viewBox="0 0 24 24" width="13" height="13"><path d="M2.5 9a14 14 0 0 1 19 0M5.8 12.5a9 9 0 0 1 12.4 0M9.2 16a4 4 0 0 1 5.6 0" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="19.3" r="1.4" fill="currentColor"/></svg>',
  wifiOff: '<svg viewBox="0 0 24 24" width="13" height="13"><path d="M2.5 9a14 14 0 0 1 19 0M5.8 12.5a9 9 0 0 1 12.4 0M9.2 16a4 4 0 0 1 5.6 0M3 3l18 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
  flame: '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2.2 1-3.6 2.2-4.8.3 1.6 1 2.6 2.3 3.1C11 9 11 6 12 3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  chart: '<svg viewBox="0 0 24 24" width="15" height="15"><path d="M4 4v16h16M8 15l3-4 3 2 5-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  devices: '<svg viewBox="0 0 24 24" width="15" height="15"><rect x="3" y="4" width="11" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="1.9"/><rect x="16" y="9" width="5" height="11" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M7 16h3" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
  back: '<svg viewBox="0 0 24 24" width="15" height="15"><path d="M19 12H5M11 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  thermo: '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M12 3a2.5 2.5 0 0 0-2.5 2.5v8.3a4.5 4.5 0 1 0 5 0V5.5A2.5 2.5 0 0 0 12 3z" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="17.5" r="2" fill="currentColor"/><path d="M12 9v7" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  delta: '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M12 4 3 20h18L12 4z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>',
};
const fmtLong = ms => new Date(ms).toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/* ================= data ================= */
/** Client portal: a temperature of exactly 0.00 while the other probe reads normally is a probe fault, not food temperature — hide it. */
function cleanForClient(r, fields) {
  if (!CLIENT || !r) return r;
  const t = fields.filter(f => kindOf(f) === 'temp');
  if (t.length < 2) return r;
  const out = { ...r };
  t.forEach(f => { const v = num(r[f.key]); const others = t.filter(o => o !== f).map(o => num(r[o.key])); if (v === 0 && others.some(o => o != null && Math.abs(o) > 2)) out[f.key] = null; });
  return out;
}
function normDevice(d) {
  if (d.error || !d.channel) return { id: String(d.id), name: displayName(d.id, ''), error: d.error || 'Unavailable', fields: [], last: null, lastTs: null };
  const ch = d.channel;
  const fields = [];
  for (let n = 1; n <= 8; n++) {
    const name = ch['field' + n];
    if (name) { const unit = unitOf(name); fields.push({ n, key: 'field' + n, name, unit, dec: decimalsOf(unit) }); }
  }
  fields.forEach((f, i) => { f.ci = i; });
  const last = d.feeds.length ? cleanForClient(d.feeds[d.feeds.length - 1], fields) : null;
  return {
    id: String(ch.id), name: displayName(ch.id, ch.name), description: ch.description || '',
    fields, last, lastTs: last ? Date.parse(last.created_at) : null,
    lastEntryId: ch.last_entry_id, created: ch.created_at,
  };
}
/* Data comes from the Kitchen Monitoring API (Supabase Edge Function "api").
 * The sensor read keys live in the database and never reach the browser. */
const API = ((window.VM_CONFIG && window.VM_CONFIG.api) || '').replace(/\/$/, '');
let CHANNELS = [];   // [{ id, name }] — filled from the server
let rulesLoaded = false;

/* ---------- sign-in (checked by the server; a signed 12-hour token is kept for this tab) ---------- */
const AUTH_USER = 'vraj';
// Which roles may open this page: the admin dashboard needs 'admin'; the client portal accepts 'client' or 'admin'.
const ROLES_OK = CLIENT ? ['client', 'admin'] : ['admin'];
function authInfo() { try { const t = JSON.parse(localStorage.getItem('vm.auth') || 'null'); return t && t.exp > Date.now() ? t : null; } catch (e) { return null; } }
function authToken() { const a = authInfo(); return a ? a.token : null; }
const hasAccess = () => { const a = authInfo(); return !!a && ROLES_OK.includes(a.role); };
const isAuthed = () => { const a = authInfo(); return !!a && a.role === 'admin'; };
function setAuthed(on, tok) { try { on ? localStorage.setItem('vm.auth', JSON.stringify({ token: tok.token, exp: tok.exp, role: tok.role, user: tok.user })) : localStorage.removeItem('vm.auth'); } catch (e) {} }

/* ---------- full-page sign-in gate: nothing is shown or fetched until signed in ---------- */
function showGate(msg) {
  clearTimeout(timer);
  document.body.classList.add('locked');
  let g = document.getElementById('gate');
  if (!g) { document.body.insertAdjacentHTML('afterbegin', '<div id="gate" class="gate"></div>'); g = document.getElementById('gate'); }
  g.innerHTML = `
  <form class="card signin gate-card" id="gateForm" autocomplete="on">
    <img src="logo.svg" alt="" width="64" height="64" class="signin-logo">
    <h1>Kitchen Monitoring</h1>
    <p class="muted">${CLIENT ? 'Sign in to view your kitchen temperature records.' : 'Admin sign-in'}</p>
    <label class="field-row">Username<span class="input-ic">${ICON.user}<input type="text" id="gUser" autocomplete="username" required></span></label>
    <label class="field-row">Password<span class="input-ic pw">${ICON.lock}<input type="password" id="gPass" autocomplete="current-password" required><button type="button" class="pw-eye" aria-label="Show password">${ICON.eye}</button></span></label>
    <div class="form-error" id="gErr" role="alert" ${msg ? '' : 'hidden'}>${msg ? esc(msg) : ''}</div>
    <button class="btn primary block" type="submit">Sign in</button>
    <p class="gate-note">${ICON.lock} Private site · sessions last 12 hours</p>
  </form>`;
  wireEye(g);
  setTimeout(() => { const u = document.getElementById('gUser'); if (u) u.focus(); }, 30);
  document.getElementById('gateForm').onsubmit = async e => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type="submit"]'), er = document.getElementById('gErr');
    btn.disabled = true; er.hidden = true;
    try {
      const r = await apiFetch('/login', { method: 'POST', body: { username: document.getElementById('gUser').value, password: document.getElementById('gPass').value } });
      if (!ROLES_OK.includes(r.role)) {
        btn.disabled = false; er.hidden = false;
        er.innerHTML = 'This account can only open the <a href="client.html">client portal</a>.';
        return;
      }
      setAuthed(true, r);
      document.body.classList.remove('locked');
      S.loaded = false; S.cache.clear();
      render(); await refreshNow(true);
    } catch (err) {
      btn.disabled = false; er.hidden = false;
      er.textContent = err.status === 401 ? 'Incorrect username or password.' : 'Could not sign in: ' + err.message;
      document.getElementById('gPass').select();
    }
  };
}
function signOutAll() {
  setAuthed(false);
  S.loaded = false; S.devices = []; S.cache.clear(); CHANNELS = [];
  destroyCharts(); $('#view').innerHTML = '';
  showGate();
}
document.addEventListener('click', e => { if (e.target.closest('#signOutAll')) signOutAll(); });
const signOutHtml = () => { const a = authInfo(); return a ? `<button class="btn sm compact" id="signOutAll" title="Sign out (${esc(a.user)})">${ICON.logout}<span class="lbl">Sign out</span></button>` : ''; };
/** LPG-style "LIVE" indicator in the top bar: green while at least one vessel is online. */
function livePill() {
  const on = S.devices.some(d => statusOf(d).k === 'live');
  return `<span class="live-pill ${on ? '' : 'off'}" title="${S.lastCheck ? 'Checked ' + new Date(S.lastCheck).toLocaleTimeString() : ''}"><span class="dot ${on ? 'live' : 'off'}"></span>${on ? 'LIVE' : 'OFFLINE'}</span>`;
}

async function apiFetch(path, { method = 'GET', body, params } = {}) {
  if (!API) throw new Error('API address missing in config.js');
  const u = new URL(API + path);
  if (params) for (const [k, v] of Object.entries(params)) if (v != null && v !== '') u.searchParams.set(k, v);
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const t = authToken(); if (t) headers['x-admin-token'] = t;
  const r = await fetch(u, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, cache: 'no-store' });
  const txt = await r.text(); let j = txt; try { j = JSON.parse(txt); } catch (e) {}
  if (!r.ok) {
    if (r.status === 401 && t) { setAuthed(false); if (path !== '/login') setTimeout(() => showGate('Your session has ended. Please sign in again.'), 0); }
    const msg = j && j.error ? (typeof j.error === 'string' ? j.error : j.error.message) : '';
    const err = new Error(msg || `Server returned HTTP ${r.status}`);
    err.status = r.status; err.retryAfter = Number(r.headers.get('retry-after')) || 0; err.body = j;
    throw err;
  }
  return j;
}
const displayName = (id, fallback) => (CHANNELS.find(c => c.id === String(id)) || {}).name || fallback || 'Device';
function feedsUrl(id, params = {}) {
  const u = new URL(API + '/feeds'); u.searchParams.set('channel', id);
  for (const [k, v] of Object.entries(params)) if (v != null && v !== '') u.searchParams.set(k, v);
  return u.toString();
}
async function tsGet(id, path, params) {
  const j = await apiFetch('/feeds', { params: { channel: id, ...params } });
  if (j === -1 || !j || !j.channel) throw new Error('Device data not accessible');
  return j;
}
async function loadDevices() {
  const j = await apiFetch('/devices');
  CHANNELS = j.devices.map(d => ({ id: String(d.id), name: d.name }));
  if (!rulesLoaded) {
    try { const r = await apiFetch('/settings/alert_rules'); if (r && r.value) S.rules = r.value; } catch (e) {}
    rulesLoaded = true;
  }
  const list = j.devices;
  if (list.length && list.every(d => d.error)) throw new Error(list[0].error);
  S.devices = list.map(normDevice);
  S.loaded = true; S.loadError = null; S.lastCheck = Date.now();
}
const deviceById = id => S.devices.find(d => d.id === String(id));

/** Fetch feeds for [start,end] (ms). Pages back through ThingSpeak's 8000-row limit for raw data. */
async function fetchFeeds(id, start, end, agg = '', method = 'average') {
  const key = [id, start, end, agg, method].join('|');
  const hit = S.cache.get(key);
  if (hit && Date.now() - hit.t < 25000) return hit.v;
  let feeds = [];
  let curEnd = end;
  for (let page = 0; page < 30; page++) {
    const p = { start: tsUtc(start), end: tsUtc(curEnd) };
    if (agg) p[method] = agg; else p.results = 8000;
    const j = await tsGet(id, 'feeds.json', p);
    const f = j.feeds || [];
    feeds = f.concat(feeds);
    if (agg || f.length < 8000) break;
    curEnd = Date.parse(f[0].created_at) - 1000;
    if (curEnd <= start) break;
  }
  const dv = CLIENT ? deviceById(id) : null;
  const v = feeds.map(r => ({ ...(dv ? cleanForClient(r, dv.fields) : r), t: Date.parse(r.created_at) }));
  S.cache.set(key, { t: Date.now(), v });
  return v;
}
function autoAgg(spanMs) {
  const h = spanMs / 3600e3;
  if (h <= 72) return '';      // up to 3 days: every reading
  if (h <= 250) return '10';   // 4–10 days: 10-minute averages
  if (h <= 1100) return '60';  // up to ~45 days: hourly averages
  return '1440';
}
function aggLabel(a) { const o = AGG_OPTIONS.find(x => x[0] === a); return a ? `${o ? o[1] : a + ' min'} averages` : 'raw readings'; }

/** Window for charts: presets end at the device's latest reading (so offline devices still show their last data). */
function windowFor(anchorTs) {
  if (S.range === 'custom' && S.custom) return { start: S.custom.start, end: S.custom.end, custom: true };
  const r = RANGES.find(x => x.k === S.range && x.h) || RANGES.find(x => x.k === DEFAULT_RANGE);
  const end = anchorTs || Date.now();
  return { start: end - r.h * 3600e3, end };
}
function rangeText(w) {
  const r = RANGES.find(x => x.k === S.range && x.h) || RANGES.find(x => x.k === DEFAULT_RANGE);
  if (w.custom) return `${fmtShort(w.start)} → ${fmtShort(w.end)}`;
  const near = Math.abs(Date.now() - w.end) < 5 * 60e3;
  return `Last ${r.t}${near ? '' : ` up to last reading (${fmtShort(w.end)})`}`;
}
/** Time-range selector (6H … 30D, Custom) with a calendar icon; shown on the overview and vessel pages. */
function rangeBar() {
  const toLocal = ms => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const c = S.custom || { start: Date.now() - 86400e3, end: Date.now() };
  return `<div class="range-wrap"><span class="range-ic" title="Time range">${ICON.calendar}</span>
    <div class="seg" role="group" aria-label="Time range">${RANGES.map(r => `<button data-range="${r.k}" aria-pressed="${S.range === r.k}" title="${r.t ? 'Last ' + r.t : 'Pick dates'}">${r.label}</button>`).join('')}</div></div>
    ${S.range === 'custom' ? `<div class="custom-range"><span class="range-ic">${ICON.calendar}</span><label>From <input type="datetime-local" id="customStart" value="${toLocal(c.start)}"></label><label>To <input type="datetime-local" id="customEnd" value="${toLocal(c.end)}"></label><button class="btn primary sm" id="customApply">Apply</button></div>` : ''}`;
}

/* ================= status & alerts ================= */
function statusOf(d) {
  if (d.error) return { k: 'off', label: 'Error' };
  if (!d.lastTs) return { k: 'off', label: 'No data' };
  const m = (Date.now() - d.lastTs) / 60000;
  if (m <= S.rules.staleMin) return { k: 'live', label: 'Online' };
  if (m <= S.rules.offlineMin) return { k: 'stale', label: 'Delayed' };
  return { k: 'off', label: 'Offline' };
}
function pill(st) { return `<span class="pill ${st.k}">${st.k === 'off' ? ICON.wifiOff : ICON.wifi}${esc(st.label)}</span>`; }
function ruleFor(f) { return S.rules.fields[f.name] || null; }
function breach(f, v) {
  if (CLIENT) return null;
  const r = ruleFor(f); if (!r || v == null) return null;
  if (r.min != null && r.min !== '' && v < Number(r.min)) return { dir: 'below', lim: Number(r.min) };
  if (r.max != null && r.max !== '' && v > Number(r.max)) return { dir: 'above', lim: Number(r.max) };
  return null;
}
function activeAlerts() {
  if (CLIENT) return [];
  const out = [];
  for (const d of S.devices) {
    const st = statusOf(d);
    if (d.error) out.push({ sev: 'crit', d, title: `${d.name}: cannot read device data`, desc: d.error, ts: Date.now() });
    else if (st.k === 'off') out.push({ sev: 'warn', d, title: `${d.name} is offline`, desc: d.lastTs ? `No reading for ${ago(d.lastTs).replace(' ago', '')} (limit ${S.rules.offlineMin} min).` : 'Device has no readings yet.', ts: d.lastTs });
    else if (st.k === 'stale') out.push({ sev: 'warn', d, title: `${d.name} is delayed`, desc: `Last reading ${ago(d.lastTs)} (expected within ${S.rules.staleMin} min).`, ts: d.lastTs });
    if (!d.last) continue;
    for (const f of d.fields) {
      const v = num(d.last[f.key]); const b = breach(f, v);
      if (b) out.push({ sev: 'warn', d, f, title: `${d.name} · ${f.name} ${b.dir} limit`, desc: `Current ${fmtValText(v, f)} — limit ${b.dir === 'below' ? 'min' : 'max'} ${fmtValText(b.lim, f)}.`, ts: d.lastTs });
    }
  }
  return out.sort((a, b) => (a.sev === b.sev ? 0 : a.sev === 'crit' ? -1 : 1));
}

/* ================= charts ================= */
const crosshairPlugin = {
  id: 'crosshair',
  afterDatasetsDraw(chart) {
    const a = chart.tooltip?.getActiveElements?.();
    if (!a || !a.length) return;
    const x = a[0].element.x, { top, bottom } = chart.chartArea, ctx = chart.ctx;
    ctx.save(); ctx.strokeStyle = css('--text-tertiary'); ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
    ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, bottom); ctx.stroke(); ctx.restore();
  },
};
const thresholdPlugin = {
  id: 'thresholds',
  afterDraw(chart, _a, opts) {
    const lines = opts?.lines || [];
    if (!lines.length) return;
    const { ctx, chartArea: { left, right, top, bottom }, scales: { y } } = chart;
    const col = css('--safe');
    ctx.save();
    // shade the safe band when both limits are set and at least one of them is on screen
    const onScreen = l => { const py = y.getPixelForValue(l.y); return py >= top - 1 && py <= bottom + 1; };
    if (lines.length === 2 && lines.some(onScreen)) {
      const a = Math.max(top, Math.min(bottom, y.getPixelForValue(lines[0].y)));
      const b = Math.max(top, Math.min(bottom, y.getPixelForValue(lines[1].y)));
      ctx.fillStyle = hexA(col.length === 7 ? col : '#5de6ff', 0.06);
      ctx.fillRect(left, Math.min(a, b), right - left, Math.abs(a - b));
    }
    for (const l of lines) {
      const py = y.getPixelForValue(l.y);
      if (py < top - 1 || py > bottom + 1) continue;
      ctx.strokeStyle = col; ctx.globalAlpha = 0.8; ctx.lineWidth = 1; ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(left, py); ctx.lineTo(right, py); ctx.stroke();
      ctx.globalAlpha = 1; ctx.setLineDash([]); ctx.fillStyle = col; ctx.font = '600 10.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'left'; ctx.fillText(l.label.toUpperCase(), left + 6, py - 5);
    }
    ctx.restore();
  },
};
function tickLabel(ms, spanH) {
  const d = new Date(ms);
  if (spanH > 30) return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + (spanH <= 200 ? ' ' + d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}
/**
 * series: [{label, color, data:[{x,y}]}]
 */
if (window.Chart) { Chart.defaults.font.family = 'Inter, system-ui, sans-serif'; }
function lineChart(canvas, { series, unit = '', dec = 2, spanH = 24, compact = false, thresholds = [], xmin, xmax, area = true, fillTo = 'start', signed = false }) {
  const tc = css('--text-secondary'), grid = css('--grid'), surf = css('--surface-1');
  const ch = new Chart(canvas, {
    type: 'line',
    data: {
      datasets: series.map(s => ({
        label: s.label, data: s.data, borderColor: s.color,
        // soft gradient fill under each line
        fill: area ? fillTo : false,
        backgroundColor: ctx => {
          const a = ctx.chart.chartArea; if (!a) return 'transparent';
          const g = ctx.chart.ctx.createLinearGradient(0, a.top, 0, a.bottom);
          const top = series.length > 1 ? 0.16 : 0.28;
          g.addColorStop(0, hexA(s.color, compact ? top * 0.8 : top)); g.addColorStop(1, hexA(s.color, 0));
          return g;
        },
        borderWidth: compact ? 1.5 : 2, pointRadius: 0, pointHoverRadius: compact ? 3 : 5,
        pointHoverBackgroundColor: s.color, pointHoverBorderColor: surf, pointHoverBorderWidth: 2,
        tension: 0.25, spanGaps: false,
      })),
    },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false, parsing: false, normalized: true,
      interaction: { mode: 'index', intersect: false },
      layout: { padding: compact ? 2 : { top: 6, right: 6 } },
      plugins: {
        legend: { display: false },
        thresholds: { lines: thresholds },
        zoom: compact ? false : {
          // drag a box with the mouse to zoom into that area; pinch on touch screens
          zoom: {
            drag: { enabled: true, threshold: 8, backgroundColor: 'rgba(34,211,238,0.10)', borderColor: css('--accent'), borderWidth: 1 },
            pinch: { enabled: true },
            mode: 'xy',
            onZoomComplete: ({ chart }) => zoomUi(chart),
          },
          pan: { enabled: true, mode: 'xy', modifierKey: 'shift', onPanComplete: ({ chart }) => zoomUi(chart) },
        },
        tooltip: {
          backgroundColor: surf, titleColor: css('--text-primary'), bodyColor: css('--text-primary'),
          borderColor: css('--border'), borderWidth: 1, padding: 10, boxPadding: 4, usePointStyle: true,
          callbacks: {
            title: items => items.length ? fmtTime(items[0].parsed.x) : '',
            label: it => ` ${it.dataset.label}: ${signed && it.parsed.y > 0 ? '+' : ''}${fmt(it.parsed.y, dec)}${unit ? (unit === '%' ? '%' : ' ' + unit) : ''}`,
          },
        },
      },
      scales: {
        x: {
          type: 'linear', display: !compact, min: xmin, max: xmax,
          grid: { display: false }, border: { display: false },
          ticks: { color: tc, maxTicksLimit: 6, maxRotation: 0, font: { size: 11 }, callback(v) { const s = (this.max - this.min) / 3600e3; return tickLabel(v, isFinite(s) && s > 0 ? s : spanH); } },
        },
        y: {
          display: !compact, grace: '8%', ...(fillTo === 'origin' ? { suggestedMin: 0, suggestedMax: 0 } : {}),
          grid: { color: grid, drawTicks: false }, border: { display: false },
          ticks: { color: tc, padding: 6, maxTicksLimit: 6, font: { size: 11 }, callback: v => `${signed && v > 0 ? '+' : ''}${Number(v).toLocaleString(undefined, { maximumFractionDigits: dec })}${unit === '°C' ? '°' : ''}` },
        },
      },
    },
    plugins: [crosshairPlugin, thresholdPlugin],
  });
  if (!compact) {
    canvas.title = 'Drag to zoom · Shift+drag to pan · Double-click to reset';
    canvas.addEventListener('dblclick', () => { ch.resetZoom(); zoomUi(ch); });
  }
  S.charts.push(ch);
  return ch;
}
/** Shows a "Reset zoom" button on a chart while it is zoomed. */
function zoomUi(chart) {
  const box = chart.canvas.parentElement;
  let btn = box.querySelector('.zoom-reset');
  const zoomed = chart.isZoomedOrPanned && chart.isZoomedOrPanned();
  if (zoomed && !btn) {
    btn = document.createElement('button');
    btn.className = 'btn sm zoom-reset';
    btn.textContent = 'Reset zoom';
    btn.onclick = () => { chart.resetZoom(); zoomUi(chart); };
    box.appendChild(btn);
  } else if (!zoomed && btn) btn.remove();
}
const anyZoomed = () => S.charts.some(c => c.isZoomedOrPanned && c.isZoomedOrPanned());
function destroyCharts() { S.charts.forEach(c => c.destroy()); S.charts = []; }
/** Points for one field; inserts a null where the device stopped reporting so lines don't bridge the gap. */
function seriesOf(rows, key) {
  const pts = rows.filter(r => num(r[key]) != null).map(r => ({ x: r.t, y: num(r[key]) }));
  if (pts.length < 3) return pts;
  const gaps = []; for (let i = 1; i < pts.length; i++) gaps.push(pts[i].x - pts[i - 1].x);
  const med = gaps.slice().sort((a, b) => a - b)[gaps.length >> 1];
  const limit = Math.max(med * 6, 10 * 60e3);
  const out = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].x - pts[i - 1].x > limit) out.push({ x: pts[i - 1].x + 1, y: null });
    out.push(pts[i]);
  }
  return out;
}
const unitTag = f => f.unit && !f.name.includes(`(${f.unit})`) ? ` <span class="faint">(${esc(f.unit)})</span>` : '';
const realPts = pts => pts.filter(p => p.y != null);
function statsOf(points) {
  if (!points.length) return null;
  let min = points[0], max = points[0], sum = 0;
  for (const p of points) { if (p.y < min.y) min = p; if (p.y > max.y) max = p; sum += p.y; }
  return { min, max, avg: sum / points.length, first: points[0], last: points[points.length - 1], n: points.length };
}
function thresholdLines(f) {
  if (CLIENT || !f) return [];   // alert limits are an admin tool
  const r = ruleFor(f); const out = [];
  if (r?.min != null && r.min !== '') out.push({ y: Number(r.min), label: `Safe min ${r.min}` });
  if (r?.max != null && r.max !== '') out.push({ y: Number(r.max), label: `Safe max ${r.max}` });
  return out;
}

/* ================= CSV / downloads ================= */
function csvCell(v) { if (v == null) return ''; const s = String(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }
function toCSV(header, rows) { return '﻿' + [header, ...rows].map(r => r.map(csvCell).join(',')).join('\r\n'); }
function saveFile(name, text, type) {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function buildRows(d, feeds, fields, tz) {
  const header = ['Device', 'created_at (UTC)', `Local time (${tz})`, 'entry_id', ...fields.map(f => f.name)];
  const rows = feeds.map(r => [d.name, new Date(r.t).toISOString(), fmtTz(r.t, tz), r.entry_id ?? '', ...fields.map(f => r[f.key] ?? '')]);
  return { header, rows };
}
async function quickDownload(id, fieldKeys, w, fmtType = 'csv', label = '') {
  const d = deviceById(id); if (!d) return;
  const fields = fieldKeys ? d.fields.filter(f => fieldKeys.includes(f.key)) : d.fields;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  try {
    toast('Preparing download…');
    const feeds = await fetchFeeds(d.id, w.start, w.end, w.agg || '');
    const base = `${slug(d.name)}${label ? '_' + slug(label) : ''}_${new Date(w.start).toISOString().slice(0, 10)}_to_${new Date(w.end).toISOString().slice(0, 10)}`;
    if (fmtType === 'json') {
      saveFile(base + '.json', JSON.stringify({ device: d.name, fields: Object.fromEntries(fields.map(f => [f.key, f.name])), feeds: feeds.map(r => ({ created_at: r.created_at, entry_id: r.entry_id, ...Object.fromEntries(fields.map(f => [f.name, num(r[f.key])])) })) }, null, 2), 'application/json');
    } else {
      const { header, rows } = buildRows(d, feeds, fields, tz);
      saveFile(base + '.csv', toCSV(header, rows), 'text/csv;charset=utf-8');
    }
    toast(`Downloaded ${feeds.length.toLocaleString()} rows from ${d.name}`);
  } catch (e) { toast('Download failed: ' + e.message); }
}

/* ================= shell ================= */
function renderNav(route) {
  if (CLIENT) return renderClientNav(route);
  const alerts = activeAlerts();
  const crit = alerts.filter(a => a.sev === 'crit').length;
  const devLinks = S.devices.map(d => {
    const st = statusOf(d);
    const active = route.page === 'device' && route.id === d.id;
    return `<a href="#/device/${d.id}" class="${active ? 'active' : ''}" title="${esc(d.name)} — ${st.label}"><span class="dot ${st.k}"></span>${esc(d.name)}</a>`;
  }).join('');
  $('#nav').innerHTML = `
    <a href="#/" class="${route.page === 'overview' ? 'active' : ''}">Overview</a>
    ${devLinks}
    <a href="#/assistant" class="${route.page === 'assistant' ? 'active' : ''}">Assistant<span class="nav-new">AI</span></a>
    <a href="#/alerts" class="${route.page === 'alerts' ? 'active' : ''}">Alerts${alerts.length ? `<span class="badge ${crit ? '' : 'warn'}">${alerts.length}</span>` : ''}</a>`;
  $('#topExtra').innerHTML = `${livePill()}
    <a class="btn sm compact" href="client.html" target="_blank" rel="noopener" title="Open the read-only client portal">${ICON.eye}<span class="lbl">Client view</span></a>
    <a class="btn sm ${route.page === 'export' ? 'on' : ''}" href="#/export" title="Export data">${ICON.download}<span class="lbl">Export</span></a>`;
  $('#topUser').innerHTML = `<a class="btn sm ${route.page === 'manage' ? 'on' : ''}" href="#/manage" title="Add or remove devices">${ICON.devices}<span class="lbl">Devices</span></a>${signOutHtml()}`;
}
/** Page title in the browser tab (the top bar replaces the old breadcrumbs). */
function crumbs(parts) {
  const last = parts[parts.length - 1];
  document.title = `${last && last.t !== 'Overview' ? last.t + ' · ' : ''}Kitchen Monitoring${CLIENT ? ' · Client portal' : ''}`;
}

/* ================= routing ================= */
function parseRoute() {
  const p = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (p[0] === 'device' && p[1]) return { page: 'device', id: p[1], tab: p[2] || 'dashboard' };
  if (CLIENT) return { page: 'overview' };
  if (['alerts', 'export', 'manage', 'assistant'].includes(p[0])) return { page: p[0] };
  return { page: 'overview' };
}
let renderSeq = 0;
async function render({ soft = false } = {}) {
  const route = parseRoute();
  const seq = ++renderSeq;
  renderNav(route);
  $('#themeBtn').innerHTML = isDark() ? ICON.sun : ICON.moon;
  const view = $('#view');
  const scroll = window.scrollY;
  if (!S.loaded) {
    view.innerHTML = S.loadError ? errorBlock(S.loadError) : skeleton();
    return;
  }
  try {
    let html;
    if (route.page === 'device') html = await deviceView(route, seq);
    else if (route.page === 'alerts') html = alertsView();
    else if (route.page === 'export') html = exportView();
    else if (route.page === 'manage') html = manageView();
    else if (route.page === 'assistant') html = assistantView();
    else html = await overviewView(seq);
    if (seq !== renderSeq) return; // superseded
    destroyCharts();
    view.classList.toggle('anim', !soft);
    view.innerHTML = html.html ?? html;
    html.after?.();
    tickClock();
    if (soft) window.scrollTo(0, scroll);
  } catch (e) {
    if (seq !== renderSeq) return;
    view.innerHTML = errorBlock(e.message);
  }
}
function skeleton() {
  return `<div class="skeleton" style="height:34px;width:240px;margin:6px 0 26px"></div>
  <div class="ktiles">${'<div class="card ktile"><div class="skeleton" style="height:12px;width:50%"></div><div class="skeleton" style="height:30px;width:40%;margin-top:12px"></div></div>'.repeat(4)}</div>
  <div class="grid devices" style="margin-top:18px">${'<div class="card" style="height:380px;padding:18px"><div class="skeleton" style="height:100%"></div></div>'.repeat(2)}</div>`;
}
function errorBlock(msg) {
  return `<div class="card"><div class="empty"><div class="big">Couldn't load sensor data</div><div>${esc(msg)}</div><div style="margin-top:12px"><button class="btn" onclick="refreshNow()">Try again</button></div></div></div>`;
}

/* ================= views: overview ================= */
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const clampPct = x => Math.max(0, Math.min(100, x || 0)).toFixed(1);
/** LPG-style KPI tile: mono label, big mono value, short note, thin progress bar. */
function ktile(label, value, unit, sub, pct, color, cls = '') {
  return `<div class="card ktile ${cls}"><div class="k-lbl">${label}</div><div class="k-val">${value}${unit ? `<small>${unit}</small>` : ''}</div><div class="k-sub">${sub}</div><div class="k-bar"><i style="width:${clampPct(pct)}%;background:${color}"></i></div></div>`;
}
/** Plain-language observations for the Insights panel. */
function insightsFor(devs, byId, w) {
  const out = [];
  const r = RANGES.find(x => x.k === S.range && x.h);
  const per = w.custom || !r ? 'the selected period' : `the last ${r.t}`;
  for (const d of devs) {
    if (d.error) continue;
    const st = statusOf(d);
    if (st.k === 'off' && d.lastTs) { out.push({ ic: ICON.wifiOff, cls: 'warn', t: `<b>${esc(d.name)}</b> has not reported for ${ago(d.lastTs).replace(' ago', '')} — check its power and Wi-Fi.` }); continue; }
    const { inside, outside } = tempPair(d);
    const vi = inside && d.last ? num(d.last[inside.key]) : null, vo = outside && d.last ? num(d.last[outside.key]) : null;
    if (vi != null && vo != null) out.push({ ic: ICON.thermo, t: `<b>${esc(d.name)}</b> is ${fmt(vi, 1)} °C inside — <b>${vi - vo >= 0 ? '+' : '−'}${fmt(Math.abs(vi - vo), 1)} °C</b> compared with outside.` });
    else if (inside && d.last && vi == null) out.push({ ic: ICON.warn, cls: 'warn', t: `<b>${esc(d.name)}</b>: the inside probe sent no value in the latest reading — check the probe.` });
    const pts = inside ? realPts(seriesOf(byId[d.id] || [], inside.key)) : [];
    const s = statsOf(pts);
    if (s && s.max.y >= 60) {
      const hot = pts.filter(p => p.y >= HOT_HOLD).length / pts.length * 100;
      out.push({ ic: ICON.flame, t: `<b>${esc(d.name)}</b> peaked at <b>${fmt(s.max.y, 1)} °C</b> inside (${fmtShort(s.max.x)}); ${Math.round(hot)}% of readings in ${per} were at or above ${HOT_HOLD} °C.` });
    } else if (s) out.push({ ic: ICON.trend, t: `<b>${esc(d.name)}</b> stayed between ${fmt(s.min.y, 1)} and ${fmt(s.max.y, 1)} °C inside over ${per} — no cooking or hot-holding seen.` });
  }
  const bats = devs.map(d => { const f = d.fields.find(x => kindOf(x) === 'battery'); return f && d.last && num(d.last[f.key]) != null ? { d, f, v: num(d.last[f.key]) } : null; }).filter(Boolean);
  if (bats.length) {
    const lo = bats.sort((a, b) => a.v - b.v)[0];
    out.push({ ic: kindIcon(lo.f, lo.v), cls: lo.v < 20 ? 'warn' : '', t: lo.v < 20 ? `<b>${esc(lo.d.name)}</b> battery is at <b>${fmt(lo.v, 0)}%</b> — charge or replace it soon.` : `Lowest battery: <b>${esc(lo.d.name)}</b> at ${fmt(lo.v, 0)}%.` });
  }
  return out.slice(0, 6);
}

async function overviewView(seq) {
  crumbs([{ t: 'Overview' }]);
  const devs = S.devices;
  const counts = { live: 0, stale: 0, off: 0 };
  devs.forEach(d => counts[statusOf(d).k]++);
  const alerts = activeAlerts();
  const newest = Math.max(0, ...devs.map(d => d.lastTs || 0));
  const totalEntries = devs.reduce((s, d) => s + (d.lastEntryId || 0), 0);
  const w = windowFor(newest || Date.now());
  const agg = autoAgg(w.end - w.start);

  // fetch range data for all devices in parallel
  const data = await Promise.all(devs.map(d => d.error ? [] : fetchFeeds(d.id, windowFor(d.lastTs).start, windowFor(d.lastTs).end, agg).catch(() => [])));
  if (seq !== renderSeq) return '';
  const byId = Object.fromEntries(devs.map((d, i) => [d.id, data[i]]));

  // all field names across devices (verbatim), in channel order
  const allFields = [];
  devs.forEach(d => d.fields.forEach(f => { if (!allFields.find(x => x.name === f.name)) allFields.push(f); }));
  if (!S.compareField || !allFields.find(f => f.name === S.compareField)) S.compareField = (allFields.find(isInside) || allFields[0])?.name || null;
  const cmpField = allFields.find(f => f.name === S.compareField);

  // ---- KPI tiles + insights ----
  const now = devs.map(d => { const { inside, outside } = tempPair(d); const vi = inside && d.last ? num(d.last[inside.key]) : null, vo = outside && d.last ? num(d.last[outside.key]) : null; return { d, vi, diff: vi != null && vo != null ? vi - vo : null }; });
  const hottest = now.filter(x => x.vi != null).sort((a, b) => b.vi - a.vi)[0];
  const widest = now.filter(x => x.diff != null).sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))[0];
  const crit = alerts.some(a => a.sev === 'crit');
  const tiles = `<div class="ktiles">
    ${ktile('Vessels online', counts.live, `/ ${devs.length}`, `${counts.stale} delayed · ${counts.off} offline`, devs.length ? counts.live / devs.length * 100 : 0, 'var(--good)')}
    ${ktile('Hottest inside', hottest ? fmt(hottest.vi, 1) : '—', hottest ? '°C' : '', hottest ? `${esc(hottest.d.name)} · ${ago(hottest.d.lastTs)}` : 'No inside reading yet', hottest ? hottest.vi : 0, C_IN())}
    ${ktile('Largest difference', widest ? `${widest.diff >= 0 ? '+' : '−'}${fmt(Math.abs(widest.diff), 1)}` : '—', widest ? '°C' : '', widest ? `${esc(widest.d.name)} · inside − outside` : 'Needs both probes reading', widest ? Math.abs(widest.diff) / 60 * 100 : 0, C_DIFF())}
    ${CLIENT ? ktile('Readings logged', totalEntries.toLocaleString(), '', 'About every 30 seconds', 100, C_OUT())
      : ktile('Active alerts', alerts.length, '', alerts.length ? '<a href="#/alerts">Review alerts →</a>' : 'All readings within limits', alerts.length ? 100 : 0, crit ? 'var(--crit)' : 'var(--warn)', alerts.length ? 'attn' : '')}
  </div>`;
  const ins = insightsFor(devs, byId, w);
  const insights = `<div class="card insights"><h3>Insights</h3>${ins.length ? ins.map(i => `<div class="insight ${i.cls || ''}"><span class="ic">${i.ic}</span><span>${i.t}</span></div>`).join('') : '<div class="faint" style="padding:8px 2px">Insights appear once readings arrive.</div>'}</div>`;

  const banners = CLIENT ? '' : alerts.slice(0, 6).map(a => `<div class="abanner ${a.sev}">${a.sev === 'crit' ? ICON.crit : ICON.warn}<span class="grow"><b>${esc(a.title)}</b> — ${esc(a.desc)}</span><a class="btn sm" href="#/device/${a.d.id}">Open vessel</a></div>`).join('')
    + (alerts.length > 6 ? `<a class="more-alerts" href="#/alerts">+ ${alerts.length - 6} more alerts</a>` : '');

  const cards = devs.map(d => deviceCard(d, byId[d.id])).join('');

  const cmpSelect = `<select id="cmpField" aria-label="Reading to compare">${allFields.map(f => `<option ${f.name === S.compareField ? 'selected' : ''}>${esc(f.name)}</option>`).join('')}</select>`;
  const compare = cmpField ? `
  <div class="card chart-card" style="margin-top:22px">
    <div class="card-head"><div><h3>${ICON.chart} Compare vessels</h3><div class="meta">${esc(cmpField.name)} · ${ICON.calendar} ${esc(rangeText(w))} · ${aggLabel(agg)}</div></div>
      <div class="tools">${cmpSelect}${CLIENT ? '' : `<button class="btn sm" id="cmpDl" title="Download this comparison as CSV">${ICON.download} CSV</button>`}</div></div>
    <div class="legend">${devs.map((d, i) => `<span><i style="background:${palette(i)}"></i>${esc(d.name)}</span>`).join('')}</div>
    <div class="chart-box"><canvas id="cmpChart" role="img" aria-label="Comparison of ${esc(cmpField.name)} across vessels"></canvas></div>
  </div>` : '';

  const table = `
  <div class="section-title"><h2>Vessel list</h2><span class="faint">Latest value of every reading</span></div>
  <div class="card"><div class="table-wrap"><table>
    <thead><tr><th>Vessel</th><th class="l">Status</th><th class="l">Last seen</th>${allFields.map(f => `<th>${esc(f.name)}</th>`).join('')}<th></th></tr></thead>
    <tbody>${devs.map(d => {
      const st = statusOf(d);
      return `<tr><td><a href="#/device/${d.id}"><b>${esc(d.name)}</b></a></td>
        <td class="l">${pill(st)}</td><td class="l" title="${d.lastTs ? fmtTime(d.lastTs) : ''}">${ago(d.lastTs)}</td>
        ${allFields.map(af => { const f = d.fields.find(x => x.name === af.name); const v = f && d.last ? num(d.last[f.key]) : null; const b = f && breach(f, v); return `<td>${b ? `<span class="cell-alert" title="Outside limit">${fmtValText(v, f)}</span>` : (f ? fmtValText(v, f) : '<span class="faint">n/a</span>')}</td>`; }).join('')}
        <td><a class="btn sm" href="#/device/${d.id}">Open</a></td></tr>`;
    }).join('')}</tbody></table></div></div>`;

  const html = `
  <section class="greet">
    <div>
      <div class="eyebrow">Overview</div>
      <h1>${greeting()}</h1>
      <div class="greet-sub">${ICON.clock}<span>Last reading ${newest ? `${ago(newest)} (${fmtLong(newest)})` : '—'} · checks every 30 s</span></div>
    </div>
    ${CLIENT ? '' : `<button class="btn" id="ovAdd">${ICON.plus} Add device</button>`}
  </section>
  <div class="toolbar">
    <div class="summary"><b>${devs.length} vessel${devs.length === 1 ? '' : 's'}</b> · <span class="ok">${counts.live} online</span>${counts.stale ? ` · ${counts.stale} delayed` : ''}${counts.off ? ` · ${counts.off} offline` : ''}${CLIENT ? '' : ` · ${alerts.length ? `<a class="warn" href="#/alerts">${alerts.length} alert${alerts.length === 1 ? '' : 's'}</a>` : '0 alerts'}`}</div>
    ${rangeBar()}
  </div>
  <div class="ov-top">${tiles}${insights}</div>
  ${banners ? `<div class="banners">${banners}</div>` : ''}
  ${devs.length ? `<div class="grid devices">${cards}</div>` : `<div class="card"><div class="empty"><div class="big">${ICON.pot} No vessels yet</div><div>Add a device to start monitoring.</div></div></div>`}
  ${compare}
  ${table}`;

  return {
    html,
    after() {
      devs.forEach(d => {
        const rows = byId[d.id] || [];
        const cv = $(`#spark-${d.id}`); if (!cv) return;
        const tf = sparkFields(d);
        if (!rows.length) { cv.parentElement.innerHTML = `<div class="empty-chart">No readings in this period</div>`; return; }
        const w2 = windowFor(d.lastTs);
        lineChart(cv, { series: tf.map(f => ({ label: f.name, color: fcolor(f), data: seriesOf(rows, f.key) })), unit: tf[0]?.unit, dec: tf[0]?.dec, spanH: (w2.end - w2.start) / 3600e3, xmin: w2.start, xmax: w2.end, compact: true });
      });
      if (cmpField) {
        const series = devs.map((d, i) => { const f = d.fields.find(x => x.name === cmpField.name); return { label: d.name, color: palette(i), data: f ? seriesOf(byId[d.id] || [], f.key) : [] }; });
        const cv = $('#cmpChart');
        if (series.every(s => !s.data.length)) cv.parentElement.innerHTML = `<div class="empty-chart">No readings in this period</div>`;
        else lineChart(cv, { series, unit: cmpField.unit, dec: cmpField.dec, spanH: (w.end - w.start) / 3600e3, thresholds: thresholdLines(cmpField), area: false });
        $('#cmpField').onchange = e => { S.compareField = e.target.value; lsSet('vm.compareField', S.compareField); render({ soft: true }); };
        if ($('#cmpDl')) $('#cmpDl').onclick = () => {
          const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
          const rows = [];
          devs.forEach(d => { const f = d.fields.find(x => x.name === cmpField.name); if (!f) return; (byId[d.id] || []).forEach(r => rows.push([d.name, new Date(r.t).toISOString(), fmtTz(r.t, tz), r[f.key] ?? ''])); });
          saveFile(`compare_${slug(cmpField.name)}.csv`, toCSV(['Device', 'created_at (UTC)', `Local time (${tz})`, cmpField.name], rows), 'text/csv;charset=utf-8');
        };
      }
      $$('[data-dl]').forEach(b => b.onclick = () => { const d = deviceById(b.dataset.dl); const w2 = windowFor(d.lastTs); quickDownload(d.id, null, { ...w2, agg: autoAgg(w2.end - w2.start) }); });
      if ($('#ovAdd')) $('#ovAdd').onclick = () => openAddDevice();
    },
  };
}
function sparkFields(d) {
  // inside + outside temperature (inside first); fall back to the first field
  const { inside, outside, temps } = tempPair(d);
  if (inside && outside) return [inside, outside];
  return temps.length ? temps : d.fields.slice(0, 1);
}
/** Vessel card (LPG cylinder-card layout): vessel graphic + inside temperature, six reading tiles, mini trend. */
function deviceCard(d, rows) {
  const st = statusOf(d);
  if (d.error) return `<article class="card vcard"><div class="vc-head"><div><h3>${esc(d.name)}</h3><div class="vc-sub">Data unavailable</div></div>${pill(st)}</div><div class="empty">${esc(d.error)}</div></article>`;
  const val = f => f && d.last ? num(d.last[f.key]) : null;
  const { inside, outside, temps } = tempPair(d);
  const main = inside || temps[0] || null;
  const vi = val(main), vo = outside && outside !== main ? val(outside) : null;
  const diff = inside && outside && val(inside) != null && val(outside) != null ? val(inside) - val(outside) : null;
  const others = d.fields.filter(f => kindOf(f) !== 'temp');
  const sig = others.find(f => kindOf(f) === 'signal'), bat = others.find(f => kindOf(f) === 'battery');
  const breaches = d.fields.filter(f => breach(f, val(f)));
  const bits = [st.k === 'live' ? 'sending data' : d.lastTs ? `last data ${ago(d.lastTs)}` : 'no data yet'];
  if (sig && val(sig) != null) bits.push(`Wi-Fi ${fmt(val(sig), 0)} dBm`);
  if (bat && val(bat) != null) bits.push(`battery ${fmt(val(bat), 0)}%`);
  const hcls = st.k !== 'live' ? 'muted' : breaches.length ? 'warn' : 'good';
  const lead = st.k === 'off' ? 'Vessel offline' : st.k === 'stale' ? 'Vessel delayed' : breaches.length ? `Check ${breaches.map(shortName).join(', ')}` : 'Vessel healthy';
  const mini = (label, v, color, dec, f, signed = false) => {
    const b = f && breach(f, v);
    return `<div class="mini ${b ? 'alert' : ''}" ${color ? `style="--c:${color}"` : ''}><b>${v == null ? '—' : (signed ? (v >= 0 ? '+' : '−') + fmt(Math.abs(v), dec) : fmt(v, dec))}</b><span>${esc(label)}</span></div>`;
  };
  const minis = [];
  if (outside && outside !== main) minis.push(mini('Outside °C', vo, C_OUT(), 1, outside));
  if (inside && outside) minis.push(mini('Difference °C', diff, C_DIFF(), 1, null, true));
  temps.filter(f => f !== main && f !== outside).forEach(f => minis.push(mini(shortName(f), val(f), fcolor(f), 1, f)));
  others.forEach(f => minis.push(mini(shortName(f), val(f), '', f.dec, f)));
  const tf = sparkFields(d);
  return `
  <article class="card vcard ${st.k === 'off' ? 'is-off' : ''} ${breaches.length ? 'attn' : ''}">
    <div class="vc-head">
      <div><h3><a href="#/device/${d.id}">${esc(d.name)}</a></h3><div class="vc-sub">Kitchen vessel · ${d.fields.length} sensors · ${(d.lastEntryId || 0).toLocaleString()} readings</div></div>
      <div class="vc-tags">${breaches.length ? `<span class="pill stale">${ICON.warn}Check</span>` : ''}${pill(st)}</div>
    </div>
    <div class="vc-health ${hcls}">${esc(lead)} · ${bits.join(' · ')}</div>
    <div class="vc-body">
      <div class="vessel-box">${vesselArt(vi)}</div>
      <div class="vc-main">
        <div class="vc-lbl">${main ? esc(main.name) : 'Temperature'}</div>
        <div class="vc-big" style="--c:${main ? fcolor(main) : 'inherit'}">${vi == null ? '<span class="na">No reading</span>' : `${fmt(vi, 1)}<small>°C</small>`}${vo != null ? `<span class="of">/ outside ${fmt(vo, 1)} °C</span>` : ''}</div>
        <div class="k-bar"><i style="width:${clampPct(vi)}%;background:${C_IN()}"></i></div>
        <div class="minis">${minis.join('')}</div>
      </div>
    </div>
    <div class="vc-spark">
      <div class="legend">${tf.map(f => `<span><i style="background:${fcolor(f)}"></i>${esc(f.name)}</span>`).join('')}</div>
      <div class="spark"><canvas id="spark-${d.id}" role="img" aria-label="${esc(d.name)} temperature trend"></canvas></div>
    </div>
    <div class="vc-foot">
      <span class="btns"><a class="btn sm" href="#/device/${d.id}">${ICON.chart} Open vessel</a>${CLIENT ? '' : `<button class="btn sm" data-dl="${d.id}">${ICON.download} CSV</button>`}</span>
      <span class="faint inline-ic" title="${d.lastTs ? fmtTime(d.lastTs) : ''}">${ICON.clock}Updated ${ago(d.lastTs)}</span>
    </div>
  </article>`;
}

/* ================= views: device ================= */
async function deviceView(route, seq) {
  const d = deviceById(route.id);
  if (!d) { crumbs([{ t: 'Not found' }]); return `<div class="card"><div class="empty"><div class="big">Vessel not found</div><a href="#/">Back to overview</a></div></div>`; }
  crumbs([{ t: 'Overview', h: '#/' }, { t: d.name }]);
  const st = statusOf(d);
  const tab = (CLIENT ? ['dashboard', 'data'] : ['dashboard', 'data', 'export']).includes(route.tab) ? route.tab : 'dashboard';
  const head = `
  <div class="page-head">
    <div>
      <a class="back-link" href="#/">${ICON.back} Overview</a>
      <h1>${esc(d.name)}</h1>
      <div class="sub">${CLIENT ? '' : pill(st)}<span class="inline-ic" title="${d.lastTs ? fmtTime(d.lastTs) : ''}">${ICON.clock}Updated ${ago(d.lastTs)}</span><span class="inline-ic">${ICON.calendar}${d.lastTs ? fmtLong(d.lastTs) : '—'}</span><span class="inline-ic">${ICON.wave}${(d.lastEntryId || 0).toLocaleString()} readings</span></div>
      ${d.description ? `<div class="muted" style="margin-top:6px;font-size:13px">${esc(d.description)}</div>` : ''}
    </div>
    <div class="actions">
      ${CLIENT ? '' : `<button class="btn" id="dlCsv">${ICON.download} Download CSV</button>
      <button class="btn" id="dlJson">${ICON.download} JSON</button>`}
    </div>
  </div>
  <div class="toolbar">
    <nav class="tabs">
      <a href="#/device/${d.id}" class="${tab === 'dashboard' ? 'active' : ''}">Dashboard</a>
      <a href="#/device/${d.id}/data" class="${tab === 'data' ? 'active' : ''}">Data table</a>
      ${CLIENT ? '' : `<a href="#/device/${d.id}/export" class="${tab === 'export' ? 'active' : ''}">Export</a>`}
    </nav>
    ${tab === 'export' ? '' : rangeBar()}
  </div>`;
  if (d.error) return head + `<div class="card"><div class="empty">${esc(d.error)}</div></div>`;

  const w = windowFor(d.lastTs);
  const agg = autoAgg(w.end - w.start);
  const wireHead = () => {
    if (CLIENT) return;
    $('#dlCsv').onclick = () => quickDownload(d.id, null, { ...w, agg });
    $('#dlJson').onclick = () => quickDownload(d.id, null, { ...w, agg }, 'json');
  };

  if (tab === 'export') {
    const ex = exportView(d.id, true);
    return { html: head + ex.html, after() { wireHead(); ex.after(); } };
  }

  const rows = await fetchFeeds(d.id, w.start, w.end, agg);
  if (seq !== renderSeq) return '';
  const spanH = (w.end - w.start) / 3600e3;

  if (tab === 'data') return { html: head + dataTable(d, rows, w, agg), after() { wireHead(); wireTable(d, rows, w, agg); } };

  // ---- dashboard tab ----
  const staleBanner = !CLIENT && st.k !== 'live' && d.lastTs ? `<div class="abanner warn">${ICON.warn}<span class="grow">${esc(d.name)} has not reported since <b>${fmtTime(d.lastTs)}</b> (${ago(d.lastTs)}). Values below are the last known readings.</span></div>` : '';
  const valOf = f => f && d.last ? num(d.last[f.key]) : null;
  const { inside, outside, temps } = tempPair(d);
  const pair = inside && outside;
  const tempFs = pair ? [inside, outside] : temps;
  const health = d.fields.filter(f => kindOf(f) !== 'temp');
  const vi = valOf(inside), vo = valOf(outside);
  const diff = vi != null && vo != null ? vi - vo : null;

  // three equal boxes: inside · outside · difference
  const ttile = f => {
    const v = valOf(f), b = breach(f, v);
    return `<div class="card ttile ${b ? 'alert' : ''}" style="--c:${fcolor(f)}">
      <div class="t-lbl"><span class="t-ic">${ICON.thermo}</span>${esc(f.name)}</div>
      <div class="t-val">${v == null ? '<span class="na">No reading</span>' : `${fmt(v, f.dec)}<small>${esc(f.unit)}</small>`}</div>
      <div class="t-sub ${b ? 'crit' : ''}">${b ? `${ICON.warn}${b.dir === 'below' ? 'Below' : 'Above'} limit ${fmt(b.lim, 1)} ${esc(f.unit)}` : `${ICON.clock}Updated ${ago(d.lastTs)}`}</div>
      <div class="k-bar"><i style="width:${clampPct(v)}%"></i></div>
    </div>`;
  };
  const dtile = `<div class="card ttile" style="--c:${C_DIFF()}">
      <div class="t-lbl"><span class="t-ic">${ICON.delta}</span>Temp. difference</div>
      <div class="t-val">${diff == null ? '<span class="na">Needs both probes</span>' : `${diff >= 0 ? '+' : '−'}${fmt(Math.abs(diff), 2)}<small>°C</small>`}</div>
      <div class="t-sub">${ICON.thermo}Inside − outside</div>
      <div class="k-bar"><i style="width:${diff == null ? 0 : clampPct(Math.abs(diff) / 60 * 100)}%"></i></div>
    </div>`;
  const tempTiles = tempFs.length ? `<div class="temp3">${tempFs.map(ttile).join('')}${pair ? dtile : ''}</div>` : '';

  const meta = `${ICON.calendar} ${esc(rangeText(w))} · ${aggLabel(agg)}`;
  const trendCard = tempFs.length ? `
  <div class="card chart-card">
    <div class="card-head"><div><h3>${ICON.chart} Temperature trend</h3><div class="meta">${pair ? 'Inside and outside vessel temperature' : tempFs.map(f => esc(f.name)).join(' · ')} · ${meta} · drag to zoom</div></div>
      <div class="tools">${CLIENT ? '' : `<button class="btn sm" data-gdl="${tempFs.map(f => f.key).join(',')}" data-glabel="temperature" title="Download temperatures as CSV">${ICON.download} CSV</button>`}</div></div>
    <div class="legend">${tempFs.map(f => `<span><i style="background:${fcolor(f)}"></i>${esc(f.name)}</span>`).join('')}</div>
    <div class="chart-box xl"><canvas id="trendChart" role="img" aria-label="Temperature trend"></canvas></div>
  </div>` : '';
  const diffCard = pair ? `
  <div class="card chart-card">
    <div class="card-head"><div><h3>${ICON.delta} Temperature difference</h3><div class="meta">${esc(inside.name)} − ${esc(outside.name)} · ${meta}</div></div></div>
    <div class="legend"><span><i style="background:${C_DIFF()}"></i>Inside − outside (°C)</span></div>
    <div class="chart-box md"><canvas id="diffChart" role="img" aria-label="Temperature difference, inside minus outside"></canvas></div>
  </div>` : '';
  const healthHtml = health.length ? `
  <div class="section-title"><h2>Device health</h2><span class="faint inline-ic">${ICON.clock}Latest reading · ${ago(d.lastTs)}</span></div>
  <div class="health4">${health.map(f => {
    const v = valOf(f), b = breach(f, v), k = kindOf(f);
    return `<div class="card htile ${b ? 'alert' : ''}" style="--c:${KIND_COLOR[k]}" title="${esc(f.name)}${b ? ' — outside limit' : ''}"><span class="ic">${kindIcon(f, v)}</span><div class="tx"><div class="h-val">${fmtVal(v, f)}</div><div class="h-lbl">${esc(f.name)}</div></div></div>`;
  }).join('')}</div>` : '';

  const html = head + staleBanner + tempTiles
    + (rows.length ? `<div class="chart-stack">${trendCard}${diffCard}</div>` : `<div class="card"><div class="empty"><div class="big">No readings in this period</div>Try a longer range, e.g. <button class="btn sm" onclick="setRange('7d')">7D</button></div></div>`)
    + healthHtml;

  return {
    html,
    after() {
      wireHead();
      if ($('#trendChart')) lineChart($('#trendChart'), {
        series: tempFs.map(f => ({ label: f.name, color: fcolor(f), data: seriesOf(rows, f.key) })),
        unit: '°C', dec: 2, spanH, xmin: w.start, xmax: w.end, thresholds: thresholdLines(inside || tempFs[0]),
      });
      if ($('#diffChart')) {
        const dRows = rows.map(r => { const a = num(r[inside.key]), b = num(r[outside.key]); return { t: r.t, dd: a != null && b != null ? a - b : null }; });
        lineChart($('#diffChart'), { series: [{ label: 'Inside − outside', color: C_DIFF(), data: seriesOf(dRows, 'dd') }], unit: '°C', dec: 2, spanH, xmin: w.start, xmax: w.end, fillTo: 'origin', signed: true });
      }
      $$('[data-gdl]').forEach(b => b.onclick = () => quickDownload(d.id, b.dataset.gdl.split(','), { ...w, agg }, 'csv', b.dataset.glabel));
    },
  };
}

function dataTable(d, rows, w, agg) {
  const total = rows.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  if (S.tablePage >= pages) S.tablePage = 0;
  const sorted = rows.slice().reverse();
  const slice = sorted.slice(S.tablePage * PAGE_SIZE, (S.tablePage + 1) * PAGE_SIZE);
  return `
  <div class="card">
    <div class="card-head" style="padding-bottom:12px"><div><h3>All readings</h3><div class="meta">${esc(rangeText(w))} · ${aggLabel(agg)} · ${total.toLocaleString()} rows · newest first</div></div>
      <div class="tools">${CLIENT ? '' : `<button class="btn sm" id="tblCsv">${ICON.download} CSV</button><button class="btn sm" id="tblJson">${ICON.download} JSON</button>`}</div></div>
    <div class="table-wrap" style="max-height:620px;border-radius:0">
      <table>
        <thead><tr><th>Time</th><th>Entry ID</th>${d.fields.map(f => `<th title="${esc(f.key)}">${esc(f.name)}</th>`).join('')}</tr></thead>
        <tbody>${slice.length ? slice.map(r => `<tr><td>${fmtTime(r.t)}</td><td class="faint">${r.entry_id ?? '—'}</td>${d.fields.map(f => { const v = num(r[f.key]); const b = breach(f, v); return `<td>${b ? `<span class="cell-alert">${fmt(v, f.dec)}</span>` : fmt(v, f.dec)}</td>`; }).join('')}</tr>`).join('') : `<tr><td colspan="${d.fields.length + 2}" class="l"><div class="empty">No readings in this period</div></td></tr>`}</tbody>
      </table>
    </div>
    <div class="pager"><span>Rows ${total ? S.tablePage * PAGE_SIZE + 1 : 0}–${Math.min(total, (S.tablePage + 1) * PAGE_SIZE)} of ${total.toLocaleString()}</span>
      <span class="btns"><button class="btn sm" data-pg="first" ${S.tablePage === 0 ? 'disabled' : ''}>«</button><button class="btn sm" data-pg="prev" ${S.tablePage === 0 ? 'disabled' : ''}>‹ Prev</button><span style="padding:5px 8px">Page ${S.tablePage + 1} / ${pages}</span><button class="btn sm" data-pg="next" ${S.tablePage >= pages - 1 ? 'disabled' : ''}>Next ›</button><button class="btn sm" data-pg="last" ${S.tablePage >= pages - 1 ? 'disabled' : ''}>»</button></span></div>
  </div>`;
}
function wireTable(d, rows, w, agg) {
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  $$('[data-pg]').forEach(b => b.onclick = () => {
    const a = b.dataset.pg;
    S.tablePage = a === 'first' ? 0 : a === 'last' ? pages - 1 : a === 'prev' ? Math.max(0, S.tablePage - 1) : Math.min(pages - 1, S.tablePage + 1);
    render({ soft: true });
  });
  if (CLIENT) return;
  $('#tblCsv').onclick = () => quickDownload(d.id, null, { ...w, agg });
  $('#tblJson').onclick = () => quickDownload(d.id, null, { ...w, agg }, 'json');
}

/* ================= views: alerts ================= */
function alertsView() {
  crumbs([{ t: 'Overview', h: '#/' }, { t: 'Alerts' }]);
  const alerts = activeAlerts();
  const allFields = [];
  S.devices.forEach(d => d.fields.forEach(f => { if (!allFields.find(x => x.name === f.name)) allFields.push(f); }));
  const list = alerts.length ? alerts.map(a => `
    <div class="alert-row">
      <span class="ico ${a.sev}">${a.sev === 'crit' ? ICON.crit : ICON.warn}</span>
      <div class="body"><div class="title">${esc(a.title)}</div><div class="desc">${esc(a.desc)}</div></div>
      <div style="text-align:right"><div class="when">${a.ts ? ago(a.ts) : ''}</div><a class="btn sm" style="margin-top:6px" href="#/device/${a.d.id}">Open device</a></div>
    </div>`).join('') : `<div class="empty"><div class="big">${ICON.ok} All clear</div>Every device is reporting and every field is within its limits.</div>`;

  const html = `
  <div class="page-head"><div><h1>Alerts</h1><div class="sub">${alerts.length} active · evaluated on the latest reading of each device</div></div></div>
  <div class="card">${list}</div>
  <div class="section-title"><h2>Alert rules</h2><span class="faint" style="font-size:12.5px">Saved in this browser · apply to every device with that field</span></div>
  <div class="card">
    <div class="card-pad" style="display:flex;flex-wrap:wrap;gap:16px;align-items:flex-end;border-bottom:1px solid var(--border)">
      <label class="field-row" style="margin:0"><span>Mark device <b>delayed</b> after (minutes)</span><input type="number" min="1" id="rStale" value="${S.rules.staleMin}"></label>
      <label class="field-row" style="margin:0"><span>Mark device <b>offline</b> after (minutes)</span><input type="number" min="1" id="rOff" value="${S.rules.offlineMin}"></label>
    </div>
    <div class="table-wrap"><table class="rules">
      <thead><tr><th>Field</th><th>Unit</th><th>Alert below</th><th>Alert above</th></tr></thead>
      <tbody>${allFields.map(f => { const r = S.rules.fields[f.name] || {}; return `<tr><td>${esc(f.name)}</td><td class="faint">${esc(f.unit || '—')}</td><td><input type="number" step="any" data-rmin="${esc(f.name)}" value="${r.min ?? ''}" placeholder="—"></td><td><input type="number" step="any" data-rmax="${esc(f.name)}" value="${r.max ?? ''}" placeholder="—"></td></tr>`; }).join('')}</tbody>
    </table></div>
    <div class="pager"><span>Leave a box empty for no limit.</span><span class="btns"><button class="btn sm ghost" id="rReset">Reset defaults</button><button class="btn sm primary" id="rSave">Save rules</button></span></div>
  </div>`;
  return {
    html,
    after() {
      $('#rSave').onclick = () => {
        const fields = {};
        $$('[data-rmin]').forEach(i => { const name = i.dataset.rmin; const mx = $$('[data-rmax]').find(x => x.dataset.rmax === name); const min = i.value === '' ? null : Number(i.value); const max = mx.value === '' ? null : Number(mx.value); if (min != null || max != null) fields[name] = { min, max }; });
        S.rules = { staleMin: Math.max(1, Number($('#rStale').value) || 5), offlineMin: Math.max(1, Number($('#rOff').value) || 60), fields };
        saveRules();
      };
      $('#rReset').onclick = () => { S.rules = structuredClone(DEFAULT_RULES); saveRules(); };
    },
  };
}

async function saveRules() {
  if (!isAuthed()) { toast('Sign in on Manage devices to save alert rules'); return; }
  try { await apiFetch('/settings/alert_rules', { method: 'PUT', body: S.rules }); toast('Alert rules saved for everyone'); }
  catch (e) { toast('Could not save: ' + e.message); }
  render({ soft: true });
}

/* ================= views: export ================= */
function exportView(onlyId, embedded = false) {
  if (!embedded) crumbs([{ t: 'Overview', h: '#/' }, { t: 'Export data' }]);
  const devs = S.devices.filter(d => !d.error);
  const allFields = [];
  devs.forEach(d => d.fields.forEach(f => { if (!allFields.find(x => x.name === f.name)) allFields.push(f); }));
  const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const tzs = [...new Set([localTz, 'UTC', 'Asia/Kolkata', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'Asia/Singapore', 'Asia/Dubai', 'Australia/Sydney'])];
  const toLocal = ms => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const anchor = Math.max(0, ...devs.map(d => d.lastTs || 0)) || Date.now();

  const html = `
  ${embedded ? '' : `<div class="page-head"><div><h1>Export data</h1><div class="sub">Download sensor readings as CSV or JSON</div></div></div>`}
  <div class="section-title" style="margin-top:0"><h2>Quick downloads</h2><span class="faint" style="font-size:12.5px">All fields · periods end at the device's last reading</span></div>
  <div class="quick">${(onlyId ? devs.filter(d => d.id === onlyId) : devs).map(d => `
    <div class="card"><div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(d.name)}</b>${pill(statusOf(d))}</div>
      <div class="faint" style="font-size:12px">${d.fields.length} fields · ${(d.lastEntryId || 0).toLocaleString()} readings</div>
      <div class="row">
        <button class="btn sm" data-q="${d.id}" data-h="24">${ICON.download} Last 24 h</button>
        <button class="btn sm" data-q="${d.id}" data-h="168">${ICON.download} Last 7 days</button>
        <button class="btn sm" data-q="${d.id}" data-h="720">${ICON.download} Last 30 days</button>
        ${CLIENT ? '' : `<button class="btn sm ghost" data-raw="${d.id}" title="Original format, last 8,000 readings">Raw CSV</button>`}
      </div></div>`).join('')}
  </div>

  <div class="section-title"><h2>Custom export</h2></div>
  <form class="card card-pad" id="exForm" onsubmit="return false">
    <div class="form-grid">
      <fieldset><legend>Devices</legend><div class="checks">
        <div class="mini-actions"><button type="button" data-all="dev">Select all</button><button type="button" data-none="dev">None</button></div>
        ${devs.map(d => `<label><input type="checkbox" name="dev" value="${d.id}" ${!onlyId || onlyId === d.id ? 'checked' : ''}> ${esc(d.name)}</label>`).join('')}
      </div></fieldset>
      <fieldset><legend>Fields</legend><div class="checks">
        <div class="mini-actions"><button type="button" data-all="fld">Select all</button><button type="button" data-none="fld">None</button></div>
        ${allFields.map(f => `<label><input type="checkbox" name="fld" value="${esc(f.name)}" checked> <span class="swatch" style="background:${fcolor(f)}"></span>${esc(f.name)}</label>`).join('')}
      </div></fieldset>
      <fieldset><legend>Period</legend>
        <label class="field-row">Range<select id="exRange">
          <option value="24">Last 24 hours</option><option value="168">Last 7 days</option><option value="720">Last 30 days</option><option value="2160">Last 90 days</option><option value="custom">Custom…</option></select></label>
        <label class="field-row">From<input type="datetime-local" id="exStart" value="${toLocal(anchor - 86400e3)}" disabled></label>
        <label class="field-row">To<input type="datetime-local" id="exEnd" value="${toLocal(anchor)}" disabled></label>
        <div class="faint" style="font-size:12px;margin-top:6px">Presets end at the newest reading (${fmtShort(anchor)}).</div>
      </fieldset>
      <fieldset><legend>Options</legend>
        <label class="field-row">Resolution<select id="exAgg">${AGG_OPTIONS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
        <label class="field-row">Aggregation method<select id="exMethod" disabled><option value="average">Average</option><option value="median">Median</option><option value="sum">Sum</option></select></label>
        <label class="field-row">Time zone for local time column<select id="exTz">${tzs.map(t => `<option ${t === localTz ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
        <div class="field-row">Format<div class="radio-row"><label><input type="radio" name="exFmt" value="csv" checked> CSV (Excel)</label><label><input type="radio" name="exFmt" value="json"> JSON</label></div></div>
        <div class="field-row">Files<div class="radio-row"><label><input type="radio" name="exFiles" value="each" checked> One per device</label><label><input type="radio" name="exFiles" value="one"> Single combined file</label></div></div>
      </fieldset>
    </div>
    <div class="export-bar card" style="box-shadow:none;background:var(--surface-2);border:0">
      <span class="muted" id="exSummary" style="font-size:13px"></span>
      <button class="btn primary" id="exGo">${ICON.download} Download</button>
    </div>
    <p class="note" style="margin:12px 0 0">Large raw exports are fetched in batches automatically (8,000 readings per request). Averaged exports count missing values as 0.</p>
  </form>`;

  return {
    html,
    after() {
      $$('[data-q]').forEach(b => b.onclick = () => {
        const d = deviceById(b.dataset.q); const h = Number(b.dataset.h);
        const end = d.lastTs || Date.now(); const start = end - h * 3600e3;
        quickDownload(d.id, null, { start, end, agg: h > 24 * 10 ? '30' : '' }, 'csv', `last_${b.dataset.h}h`);
      });
      $$('[data-raw]').forEach(b => b.onclick = async () => {
        const d = deviceById(b.dataset.raw);
        try {
          toast('Preparing download…');
          const r = await fetch(feedsUrl(d.id, { format: 'csv', results: 8000 }), { cache: 'no-store', headers: { 'x-admin-token': authToken() || '' } });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          saveFile(`${slug(d.name)}_raw.csv`, await r.text(), 'text/csv;charset=utf-8');
          toast(`Downloaded raw CSV for ${d.name}`);
        } catch (e) { toast('Download failed: ' + e.message); }
      });
      const form = $('#exForm');
      $$('[data-all]', form).forEach(b => b.onclick = () => { $$(`input[name="${b.dataset.all}"]`, form).forEach(i => i.checked = true); summary(); });
      $$('[data-none]', form).forEach(b => b.onclick = () => { $$(`input[name="${b.dataset.none}"]`, form).forEach(i => i.checked = false); summary(); });
      const getWin = () => {
        const r = $('#exRange').value;
        if (r === 'custom') return { start: new Date($('#exStart').value).getTime(), end: new Date($('#exEnd').value).getTime() };
        return { start: anchor - Number(r) * 3600e3, end: anchor };
      };
      function summary() {
        const nd = $$('input[name="dev"]:checked', form).length, nf = $$('input[name="fld"]:checked', form).length;
        const w = getWin(); const agg = $('#exAgg').value;
        const valid = w.end > w.start;
        const estPer = agg ? Math.ceil((w.end - w.start) / (Number(agg) * 60e3)) : Math.ceil((w.end - w.start) / 30e3);
        $('#exSummary').innerHTML = valid ? `${nd} device${nd === 1 ? '' : 's'} · ${nf} field${nf === 1 ? '' : 's'} · ${fmtShort(w.start)} → ${fmtShort(w.end)} · up to ~${(estPer * nd).toLocaleString()} rows` : '<span style="color:var(--crit)">End must be after start</span>';
        $('#exGo').disabled = !valid || !nd || !nf;
      }
      $('#exRange').onchange = () => { const c = $('#exRange').value === 'custom'; $('#exStart').disabled = !c; $('#exEnd').disabled = !c; summary(); };
      $('#exAgg').onchange = () => { $('#exMethod').disabled = !$('#exAgg').value; summary(); };
      form.addEventListener('change', summary);
      summary();
      $('#exGo').onclick = async () => {
        const ids = $$('input[name="dev"]:checked', form).map(i => i.value);
        const names = $$('input[name="fld"]:checked', form).map(i => i.value);
        const w = getWin(); const agg = $('#exAgg').value; const method = $('#exMethod').value; const tz = $('#exTz').value;
        const fmtType = $('input[name="exFmt"]:checked', form).value; const files = $('input[name="exFiles"]:checked', form).value;
        const btn = $('#exGo'); btn.disabled = true; btn.innerHTML = 'Preparing…';
        try {
          const parts = [];
          for (const id of ids) {
            const d = deviceById(id); const fields = d.fields.filter(f => names.includes(f.name));
            const feeds = await fetchFeeds(id, w.start, w.end, agg, method);
            parts.push({ d, fields, feeds });
          }
          const stamp = `${new Date(w.start).toISOString().slice(0, 10)}_to_${new Date(w.end).toISOString().slice(0, 10)}`;
          let rowsTotal = 0;
          if (fmtType === 'json') {
            const obj = parts.map(({ d, fields, feeds }) => { rowsTotal += feeds.length; return { device: d.name, resolution: agg ? `${method} ${agg} min` : 'raw', timezone: tz, feeds: feeds.map(r => ({ created_at: r.created_at, local_time: fmtTz(r.t, tz), entry_id: r.entry_id, ...Object.fromEntries(fields.map(f => [f.name, num(r[f.key])])) })) }; });
            if (files === 'one') saveFile(`kitchen_monitoring_export_${stamp}.json`, JSON.stringify(obj, null, 2), 'application/json');
            else obj.forEach((o, i) => saveFile(`${slug(parts[i].d.name)}_${parts[i].d.id}_${stamp}.json`, JSON.stringify(o, null, 2), 'application/json'));
          } else if (files === 'one') {
            const header = ['Device', 'created_at (UTC)', `Local time (${tz})`, 'entry_id', ...names];
            const rows = [];
            parts.forEach(({ d, feeds }) => feeds.forEach(r => rows.push([d.name, new Date(r.t).toISOString(), fmtTz(r.t, tz), r.entry_id ?? '', ...names.map(n => { const f = d.fields.find(x => x.name === n); return f ? (r[f.key] ?? '') : ''; })])));
            rowsTotal = rows.length;
            saveFile(`kitchen_monitoring_export_${stamp}.csv`, toCSV(header, rows), 'text/csv;charset=utf-8');
          } else {
            for (const { d, fields, feeds } of parts) {
              const { header, rows } = buildRows(d, feeds, fields, tz); rowsTotal += rows.length;
              saveFile(`${slug(d.name)}_${stamp}.csv`, toCSV(header, rows), 'text/csv;charset=utf-8');
              await new Promise(r => setTimeout(r, 400));
            }
          }
          toast(`Exported ${rowsTotal.toLocaleString()} rows from ${parts.length} device${parts.length === 1 ? '' : 's'}`);
        } catch (e) { toast('Export failed: ' + e.message); }
        btn.disabled = false; btn.innerHTML = `${ICON.download} Download`;
      };
    },
  };
}

/* ================= views: manage devices (sign-in required) ================= */
function wireEye(root) {
  $$('.pw-eye', root).forEach(b => b.onclick = () => {
    const i = b.parentElement.querySelector('input');
    i.type = i.type === 'password' ? 'text' : 'password';
    b.setAttribute('aria-pressed', String(i.type === 'text'));
  });
}
function signInView() {
  return {
    html: `
    <div class="signin-wrap">
      <form class="card signin" id="signinForm" autocomplete="on">
        <img src="logo.svg" alt="" width="60" height="60" class="signin-logo">
        <h1>Sign in to manage devices</h1>
        <p class="muted">Admin access is needed to add or remove devices.</p>
        <label class="field-row">Username<span class="input-ic">${ICON.user}<input type="text" id="siUser" autocomplete="username" required></span></label>
        <label class="field-row">Password<span class="input-ic pw">${ICON.lock}<input type="password" id="siPass" autocomplete="current-password" required><button type="button" class="pw-eye" aria-label="Show password">${ICON.eye}</button></span></label>
        <div class="form-error" id="siErr" role="alert" hidden></div>
        <button class="btn primary block" type="submit">Sign in</button>
      </form>
    </div>`,
    after() {
      const f = $('#signinForm');
      wireEye(f);
      $('#siUser').focus();
      f.onsubmit = async e => {
        e.preventDefault();
        const btn = f.querySelector('button[type="submit"]'); btn.disabled = true;
        try {
          const r = await apiFetch('/login', { method: 'POST', body: { username: $('#siUser').value, password: $('#siPass').value } });
          setAuthed(true, r);
        } catch (err) {
          btn.disabled = false;
          const er = $('#siErr'); er.hidden = false; er.textContent = err.status === 401 ? 'Incorrect username or password.' : 'Could not sign in: ' + err.message; $('#siPass').select(); return;
        }
        toast('Signed in as vraj');
        await render();
        if (S.pendingAdd) { S.pendingAdd = false; openAddDevice(); }
      };
    },
  };
}
function manageView() {
  crumbs([{ t: 'Overview', h: '#/' }, { t: 'Manage devices' }]);
  if (!isAuthed()) return signInView();
  const rows = CHANNELS.map(c => {
    const d = deviceById(c.id) || { name: c.name || 'Device', fields: [], lastTs: null };
    return `<tr>
      <td><div class="dev-cell"><span class="dev-ic">${ICON.pot}</span><div><b>${esc(d.name)}</b></div></div></td>
      <td class="l">${pill(statusOf(d))}</td>
      <td class="l"><span class="inline-ic">${ICON.clock}${ago(d.lastTs)}</span></td>
      <td class="l">${d.fields.length ? `${d.fields.length} fields` : '—'}</td>
      <td><button class="btn sm danger" data-del="${esc(c.id)}">${ICON.trash} Delete</button></td></tr>`;
  }).join('');
  const html = `
  <div class="page-head">
    <div><h1>Manage devices</h1><div class="sub">Add or remove the devices shown on the dashboard</div></div>
    <div class="actions">
      <span class="signed-as"><span class="avatar sm">V</span>Signed in as <b>vraj</b></span>
      <button class="btn ghost" id="signOut">${ICON.logout} Sign out</button>
      <button class="btn primary" id="addDev">${ICON.plus} Add device</button>
    </div>
  </div>
  <div class="card">
    <div class="card-head" style="padding-bottom:14px"><div><h3>Devices (${CHANNELS.length})</h3><div class="meta">Shown on the overview, in alerts and in exports</div></div></div>
    ${CHANNELS.length ? `<div class="table-wrap" style="border-radius:0"><table>
      <thead><tr><th>Device</th><th class="l">Status</th><th class="l">Last update</th><th class="l">Fields</th><th>Actions</th></tr></thead>
      <tbody>${rows}</tbody></table></div>`
      : `<div class="empty"><div class="big">${ICON.pot} No devices yet</div><div>Add your first device to start monitoring.</div></div>`}
    <div class="pager"><span>${ICON.lock} Devices are stored securely on the server; read keys are never shown on the website.</span></div>
  </div>`;
  return {
    html,
    after() {
      $('#addDev').onclick = () => openAddDevice();
      $('#signOut').onclick = () => signOutAll();
      $$('[data-del]').forEach(b => b.onclick = async () => {
        const c = CHANNELS.find(x => x.id === b.dataset.del); if (!c) return;
        const name = (deviceById(c.id) || {}).name || c.name || 'this device';
        if (!await confirmModal(`Delete ${name}?`, 'It will be removed from the dashboard. Its recorded sensor data is not deleted, and you can add it again later.', 'Delete', true)) return;
        try { await apiFetch(`/devices/${encodeURIComponent(c.id)}`, { method: 'DELETE' }); }
        catch (e) { toast('Delete failed: ' + e.message); if (e.status === 401) render(); return; }
        S.cache.clear(); toast(`${name} deleted`); await refreshNow(true);
      });
    },
  };
}
function openModal(inner) {
  const back = document.createElement('div');
  back.className = 'modal-back';
  back.innerHTML = inner;
  document.body.appendChild(back);
  const close = () => { back.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  back.addEventListener('mousedown', e => { if (e.target === back) close(); });
  $$('[data-close]', back).forEach(b => b.onclick = close);
  return { el: back, close };
}
function confirmModal(title, body, okLabel = 'OK', danger = false) {
  return new Promise(resolve => {
    const m = openModal(`<div class="modal card" role="dialog" aria-modal="true" aria-labelledby="cmT">
      <h2 id="cmT">${esc(title)}</h2><p class="muted">${esc(body)}</p>
      <div class="modal-foot"><button class="btn ghost" data-close>Cancel</button><button class="btn ${danger ? 'danger solid' : 'primary'}" id="cmOk">${esc(okLabel)}</button></div></div>`);
    const done = v => { m.close(); resolve(v); };
    $$('[data-close]', m.el).forEach(b => b.onclick = () => done(false));
    $('#cmOk', m.el).onclick = () => done(true);
    $('#cmOk', m.el).focus();
  });
}
async function testDevice(id, key) {
  return apiFetch('/devices/test', { method: 'POST', body: { channel_id: id, read_key: key } });
}
function openAddDevice() {
  if (!isAuthed()) { S.pendingAdd = true; location.hash = '#/manage'; return; }
  const m = openModal(`<form class="modal card" id="addForm" role="dialog" aria-modal="true" aria-labelledby="adT" novalidate>
    <div class="modal-head"><span class="dev-ic big">${ICON.pot}</span><div><h2 id="adT">Add device</h2><p class="muted">Connect a new temperature sensor</p></div>
      <button type="button" class="icon-btn" data-close aria-label="Close"><svg viewBox="0 0 24 24" width="16" height="16"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></div>
    <label class="field-row">Device name<input type="text" id="adName" placeholder="e.g. Fryer_vessel_3" maxlength="60"><small class="help">Label shown on the dashboard</small></label>
    <label class="field-row">Device ID<input type="text" id="adId" inputmode="numeric" placeholder="e.g. 2489104" required><small class="help">Numeric ID of the sensor's data feed</small></label>
    <label class="field-row">Read key<span class="input-ic pw">${ICON.lock}<input type="password" id="adKey" placeholder="Leave empty if the data is public" autocomplete="off"><button type="button" class="pw-eye" aria-label="Show key">${ICON.eye}</button></span><small class="help">Optional if the feed is public</small></label>
    <div class="test-row"><button type="button" class="btn sm" id="adTest">${ICON.wave} Test connection</button><span id="adStatus" class="test-status" role="status"></span></div>
    <div class="modal-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button type="submit" class="btn primary" id="adSubmit">${ICON.plus} Add device</button></div>
  </form>`);
  const f = $('#addForm', m.el);
  wireEye(f);
  $('#adName', f).focus();
  const status = (cls, html) => { const s = $('#adStatus', f); s.className = 'test-status ' + cls; s.innerHTML = html; };
  let tested = null;
  const runTest = async () => {
    const id = $('#adId', f).value.trim(), key = $('#adKey', f).value.trim();
    if (!/^\d{1,10}$/.test(id)) { status('bad', 'Enter a numeric device ID'); return null; }
    status('busy', 'Testing…');
    try { const t = await testDevice(id, key); tested = { id, key, ...t }; status('ok', `${ICON.check} Connected · ${t.fields.length} fields found`); return tested; }
    catch (e) { tested = null; status('bad', esc(e.message)); return null; }
  };
  $('#adTest', f).onclick = runTest;
  ['adId', 'adKey'].forEach(i => $('#' + i, f).addEventListener('input', () => { tested = null; status('', ''); }));
  f.onsubmit = async e => {
    e.preventDefault();
    const id = $('#adId', f).value.trim();
    if (CHANNELS.some(c => c.id === id)) { status('bad', 'This device is already on the dashboard'); return; }
    const btn = $('#adSubmit', f); btn.disabled = true;
    const t = tested && tested.id === id ? tested : await runTest();
    btn.disabled = false;
    if (!t) return;
    btn.disabled = true;
    try {
      const r = await apiFetch('/devices', { method: 'POST', body: { channel_id: id, read_key: t.key, name: $('#adName', f).value.trim() } });
      m.close(); toast(`${r.name} added`); S.cache.clear(); await refreshNow(true);
    } catch (err) { btn.disabled = false; status('bad', esc(err.message)); }
  };
}

/* ================= controls & boot ================= */
function tickClock() {
  const el = document.getElementById('heroClock'); if (!el) return;
  const n = new Date();
  el.innerHTML = `${n.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}<small>${n.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}</small>`;
}
setInterval(tickClock, 1000);
function setRange(k) {
  S.range = k; lsSet('vm.range', k); S.tablePage = 0;
  if (k === 'custom' && !S.custom) {
    const end = Math.max(0, ...S.devices.map(d => d.lastTs || 0)) || Date.now();
    S.custom = { start: end - 86400e3, end };
  }
  render();
}
window.setRange = setRange;
// the range bar is drawn inside each page, so listen at the document level
document.addEventListener('click', e => {
  const b = e.target.closest('button[data-range]');
  if (b) { setRange(b.dataset.range); return; }
  if (e.target.closest('#customApply')) {
    const s = new Date($('#customStart').value).getTime(), en = new Date($('#customEnd').value).getTime();
    if (!(en > s)) return toast('End must be after start');
    S.custom = { start: s, end: en }; lsSet('vm.custom', S.custom); render();
  }
});

let timer;
async function refreshNow(manual = false) {
  if (!hasAccess()) { showGate(); return; }
  clearTimeout(timer);
  const btn = $('#refreshBtn'); btn.classList.add('spin');
  if (manual) S.cache.clear();
  const firstLoad = !S.loaded;
  try { await loadDevices(); } catch (e) { if (!S.loaded) S.loadError = e.message; else toast('Refresh failed: ' + e.message); }
  btn.classList.remove('spin');
  const busy = document.activeElement && $('#view').contains(document.activeElement) && /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
  const page = parseRoute().page;
  // don't redraw (and lose the user's zoom) while a chart is zoomed in
  if (manual || firstLoad || (!busy && page !== 'export' && page !== 'assistant' && !anyZoomed())) await render({ soft: true });
  else renderNav(parseRoute());
  timer = setTimeout(() => refreshNow(false), REFRESH_MS);
}
window.refreshNow = refreshNow;
$('#refreshBtn').onclick = () => refreshNow(true);
$('#themeBtn').onclick = () => {
  const next = isDark() ? 'light' : 'dark';
  document.documentElement.dataset.theme = next; lsSet('vm.theme', next);
  try { localStorage.setItem('vm.theme', next); } catch (e) {}
  render({ soft: true });
};
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => render({ soft: true }));
window.addEventListener('hashchange', () => { S.tablePage = 0; render(); $('#view').focus({ preventScroll: true }); window.scrollTo(0, 0); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshNow(false); });

$('#themeBtn').innerHTML = isDark() ? ICON.sun : ICON.moon;
if (hasAccess()) { render(); refreshNow(false); } else showGate();
