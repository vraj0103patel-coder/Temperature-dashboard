/* Smart Kitchen Monitoring — LPG gas section.
 * Each cylinder stands on a weighing platform that reports its gross weight every 20–30 s.
 * The gas maths (gas left, usage, days left, refills, cylinder-size detection) is in gasdata.js,
 * taken unchanged from the LPG Monitoring app. Readings come through the Kitchen Monitoring API
 * (/gas/feeds), which adds the read keys on the server, so no key ever reaches the browser.
 *
 * Loaded before app.js. Nothing here runs at load time except plain setup: the views use
 * app.js helpers (S, ICON, apiFetch, lineChart, openModal, …) only when they are called.
 */
'use strict';

window.LPGMON_CONFIG = {
  pollSeconds: 30,
  currency: '₹',
  cylinders: [], // filled from the API
  // Indian cylinder presets. Tare = empty-cylinder weight (stamped "TW" on the collar).
  presets: {
    commercial21: { label: '21 kg', capacity: 21, tare: 19.35, price: 3117 },
    commercial19: { label: '19 kg', capacity: 19, tare: 19.35, price: 2820 },
    domestic14: { label: '14.2 kg', capacity: 14.2, tare: 17.6, price: 942 },
    domestic5: { label: 'FTL 5 kg', capacity: 5, tare: 6.5, price: 500 },
    custom: { label: 'Custom', capacity: 14.2, tare: 15.3, price: 942 },
  },
  // Sizes in the cylinder bank, used to recognise which one was put on a platform (full = tare + capacity).
  cylinderProfiles: [
    { id: 'commercial21', label: '21 kg', capacity: 21, tare: 19.35 },
    { id: 'commercial19', label: '19 kg', capacity: 19, tare: 19.35 },
    { id: 'domestic14', label: '14.2 kg', capacity: 14.2, tare: 17.6 },
  ],
  fullToleranceKg: 1.0,
  assumeFullCylinders: true,
  thresholds: { low: 25, critical: 10 }, // % left; the live values come from the API
  noCylinderBelowKg: 3,
  maxBurnKgPerHour: 2.5,
  refillJumpKg: 2,
};
const GCFG = window.LPGMON_CONFIG;

/* ---------- data access used by gasdata.js ---------- */
// Reads made within a few ms of each other go to the API together (up to 25 per call, 4 calls at a time).
window.Cloud = (() => {
  const queue = [];
  let timer = null, busy = 0;
  function pump() {
    while (queue.length && busy < 4) {
      const items = queue.splice(0, 25);
      busy++;
      send(items).finally(() => { busy--; pump(); });
    }
  }
  async function send(items) {
    try {
      const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('The server took too long to answer')), 30000));
      const j = await Promise.race([apiFetch('/gas/feeds', { method: 'POST', body: { batch: items.map(i => i.req) } }), timeout]);
      const res = (j && j.results) || [];
      items.forEach((it, k) => { const r = res[k]; if (r && r.status === 200) it.resolve(r.data); else it.reject(new Error((r && r.error) || "Couldn't load readings")); });
    } catch (e) { items.forEach(i => i.reject(e)); }
  }
  const put = (c, body) => apiFetch(`/gas/devices/${encodeURIComponent(c.id)}`, { method: 'PUT', body });
  return {
    fetchFeed(deviceId, params) {
      return new Promise((resolve, reject) => {
        queue.push({ req: { device_id: deviceId, ...params }, resolve, reject });
        if (!timer) timer = setTimeout(() => { timer = null; pump(); }, 15);
      });
    },
    saveDevice: c => put(c, { name: c.name, location: c.location, type: c.type, capacity: c.capacity, tare: c.tare, price: c.price }),
    // Admin: set (or clear with null) the size of the cylinder that is on the platform now.
    async setSize(c, profileId, placedAt) {
      const at = profileId ? (placedAt || new Date()) : null;
      await put(c, { size_override: profileId, size_set_at: at ? at.toISOString() : null });
      c.sizeOverride = profileId; c.sizeSetAt = at;
    },
  };
})();

/* ---------- state ---------- */
const G = { loaded: false, error: null, loading: null, sums: [], failed: [], hist: null, histKey: '', histAt: 0, lastCheck: null,
  usageDays: 7, unit: 'kg' };

const gNum = v => (v === null || v === undefined || v === '' || !isFinite(Number(v)) ? undefined : Number(v));
async function gasLoadDevices() {
  const j = await apiFetch('/gas/devices');
  GCFG.cylinders = (j.devices || []).map(r => ({
    id: r.id, name: r.name, location: r.location || '', channelId: Number(r.channel_id), type: r.type,
    capacity: gNum(r.capacity), tare: gNum(r.tare), price: gNum(r.price),
    sizeOverride: r.size_override || null, sizeSetAt: r.size_set_at ? new Date(r.size_set_at) : null,
  }));
  const t = j.thresholds;
  if (t && Number(t.low) > Number(t.critical)) GCFG.thresholds = { low: Number(t.low), critical: Number(t.critical) };
}
/** Loads the cylinder list and every cylinder's live + 30-day summary. Past days are cached in this browser. */
function gasRefresh() {
  if (G.loading) return G.loading;
  G.loading = (async () => {
    try {
      await gasLoadDevices();
      const res = await Promise.all(GCFG.cylinders.map(c => GasData.load(c, 30).catch(e => { console.warn(c.name, e); return null; })));
      G.sums = res.filter(Boolean);
      G.failed = GCFG.cylinders.filter((_, k) => !res[k]);
      if (GCFG.cylinders.length && !G.sums.length) throw new Error("Couldn't load the cylinder readings");
      G.loaded = true; G.error = null; G.lastCheck = Date.now();
    } catch (e) {
      if (!G.loaded) G.error = e.message; else toast('Gas refresh failed: ' + e.message);
    } finally { G.loading = null; }
  })();
  return G.loading;
}

/** Chart window from the time-range buttons in the top bar. */
function gasWin() {
  if (S.range === 'custom' && S.custom) {
    const to = new Date(Math.min(S.custom.end, Date.now()));
    return { from: new Date(S.custom.start), to, label: `${fmtShort(S.custom.start)} – ${fmtShort(+to)}` };
  }
  const r = RANGES.find(x => x.k === S.range && x.h) || RANGES.find(x => x.k === DEFAULT_RANGE);
  const to = new Date();
  return { from: new Date(+to - r.h * 3600e3), to, label: `Last ${r.t}` };
}
const gasMed = h => (h <= 48 ? 10 : h <= 240 ? 60 : 240);
const gasMedLabel = m => ({ 10: '10-minute medians', 60: 'hourly medians', 240: '4-hour medians' }[m] || `${m}-minute medians`);
async function gasHistory(ids) {
  const key = `${S.range}|${S.custom ? S.custom.start + '-' + S.custom.end : ''}`;
  if (!(G.hist && G.histKey === key && Date.now() - G.histAt < 5 * 60e3)) {
    const w = gasWin();
    G.hist = { w, med: gasMed((w.to - w.from) / 3600e3), data: new Map() };
    G.histKey = key; G.histAt = Date.now();
  }
  const h = G.hist;
  const need = GCFG.cylinders.filter(c => ids.includes(c.id) && !h.data.has(c.id));
  const got = await Promise.all(need.map(c => GasData.fetchBetween(c, h.w.from, h.w.to, h.med).catch(() => [])));
  need.forEach((c, k) => h.data.set(c.id, got[k]));
  return h;
}

/* ---------- formatting & small helpers ---------- */
const gk = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '--');
const gpct = v => (Number.isFinite(v) ? Math.round(v) + '%' : '--');
const gmoney = v => (Number.isFinite(v) ? '₹' + Math.round(v).toLocaleString('en-IN') : '--');
const gdays = v => (v == null || !Number.isFinite(v) ? '--' : v >= 100 ? '99+' : v < 1 ? '<1' : String(Math.round(v)));
const gDayWord = v => (v != null && Number.isFinite(v) && v >= 0.5 && v < 1.5 ? 'day' : 'days');
const gdate = d => (d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '--');
const gwhen = d => new Date(d).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const gSum = id => G.sums.find(s => s.cyl.id === id);
const gColor = id => palette(Math.max(0, GCFG.cylinders.findIndex(c => c.id === id)));
const gSize = st => st.typeLabel.replace(' cylinder', '');
const gIsOff = s => s.status === 'offline' || s.status === 'nodata';
function gasPill(s) {
  if (!s) return { k: 'off', label: 'No data' };
  return s.status === 'live' ? { k: 'live', label: 'Online' } : s.status === 'stale' ? { k: 'stale', label: 'Delayed' } : { k: 'off', label: 'Offline' };
}
const gi = (p, w = 16) => `<svg viewBox="0 0 24 24" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
const G_ICON = {
  flame: gi('<path d="M12 2.5c1 3.4 5 5.9 5 10.3a5 5 0 0 1-10 0c0-3 2-4.5 2-7.4 1.5 1 2.5 2.4 3 3.9.5-2.4 0-4.9 0-6.8z"/>', 18),
  thermo: gi('<path d="M14 14.8V4.5a2 2 0 0 0-4 0v10.3a4 4 0 1 0 4 0z"/><path d="M12 17.5V11"/>', 16),
  scale: gi('<path d="M12 3v18M5 21h14M5 7h14M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z"/>', 18),
  wifi: gi('<path d="M5 12.6a10 10 0 0 1 14 0M8.5 16.1a5 5 0 0 1 7 0M2 8.8a15 15 0 0 1 20 0M12 20h.01"/>'),
  swap: gi('<path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>'),
  shield: gi('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M12 8v5M12 16h.01"/>'),
  phone: gi('<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>'),
  rupee: gi('<path d="M6 3h12M6 8h12M6 13l8.5 8M6 13h3a5 5 0 0 0 0-10"/>', 18),
  bulb: gi('<path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/>'),
  chart: gi('<path d="M3 3v18h18"/><path d="m7 15 4-4 3 3 5-6"/>', 18),
  cal: gi('<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>', 18),
  x: gi('<path d="M6 6l12 12M18 6 6 18"/>'),
};
const G_CLOSE = `<button type="button" class="icon-btn" data-close aria-label="Close">${G_ICON.x}</button>`;

/* ---------- cylinder graphic (fill height = % gas left, dashed line at the low level) ---------- */
let gClip = 0;
function gasDefs() {
  if (document.getElementById('gp-defs')) return;
  document.body.insertAdjacentHTML('afterbegin', `<svg id="gp-defs" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
    <linearGradient id="gp-ok" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7dd3fc"/><stop offset=".35" stop-color="#1aa3d6"/><stop offset="1" stop-color="#0053db"/></linearGradient>
    <linearGradient id="gp-low" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fde68a"/><stop offset=".4" stop-color="#f59e0b"/><stop offset="1" stop-color="#b45309"/></linearGradient>
    <linearGradient id="gp-crit" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fecdd3"/><stop offset=".35" stop-color="#f43f5e"/><stop offset="1" stop-color="#9f1239"/></linearGradient>
  </defs></svg>`);
}
function cylinderSVG(pct, level, th = GCFG.thresholds) {
  gasDefs();
  const H = 150, top = 22, bodyH = 118, x = 14, w = 72;
  const p = Math.max(0, Math.min(100, pct || 0));
  const gh = (bodyH - 8) * (p / 100), gy = top + bodyH - 4 - gh;
  const tickY = t => top + bodyH - 4 - (bodyH - 8) * (t / 100);
  const id = 'gclip' + (++gClip);
  const lv = level === 'low' || level === 'critical' ? level : 'ok';
  return `<svg class="cyl-svg" viewBox="0 0 112 ${H}" role="img" aria-label="${Math.round(p)} percent gas left">
    <rect class="collar" x="36" y="4" width="28" height="14" rx="4"/>
    <rect class="shell" x="${x}" y="${top}" width="${w}" height="${bodyH}" rx="22"/>
    <clipPath id="${id}"><rect x="${x + 4}" y="${top + 4}" width="${w - 8}" height="${bodyH - 8}" rx="18"/></clipPath>
    <rect class="gas ${lv}" clip-path="url(#${id})" x="${x + 4}" y="${gy}" width="${w - 8}" height="${gh}"/>
    ${gh > 4 ? `<rect class="surface" clip-path="url(#${id})" x="${x + 4}" y="${gy}" width="${w - 8}" height="3"/>` : ''}
    <line class="tick" x1="${x + 4}" x2="${x + w - 4}" y1="${tickY(th.low)}" y2="${tickY(th.low)}"/>
    <text class="tick-label" x="${x + w + 2}" y="${tickY(th.low) + 3}">${th.low}%</text>
  </svg>`;
}

/* ---------- sidebar ---------- */
function gasIssues() {
  if (!G.loaded) return 0;
  return G.sums.filter(s => gIsOff(s) || (s.present && (s.level === 'low' || s.level === 'critical'))).length + G.failed.length;
}
/** Temperature | Gas switch at the top of the sidebar (admin and client). */
function moduleSwitch(route) {
  const gas = route.page.startsWith('gas');
  const n = CLIENT ? 0 : gasIssues();
  return `<div class="mod-switch" role="tablist" aria-label="Monitoring section">
    <a href="#/" role="tab" aria-selected="${!gas}" class="${gas ? '' : 'on'}">${G_ICON.thermo}<span>Temperature</span></a>
    <a href="#/gas" role="tab" aria-selected="${gas}" class="gas ${gas ? 'on' : ''}">${G_ICON.flame}<span>Gas</span>${n && !gas ? `<span class="badge warn" title="${n} cylinder${n > 1 ? 's' : ''} need attention">${n}</span>` : ''}</a>
  </div>`;
}
function gasNav(route) {
  const links = GCFG.cylinders.map(c => {
    const s = gSum(c.id), st = gasPill(s);
    const active = route.page === 'gascyl' && route.id === c.id;
    return `<a href="#/gas/c/${encodeURIComponent(c.id)}" class="${active ? 'active' : ''}" title="${esc(c.name)} — ${st.label}"><span class="dot ${st.k}"></span><span class="grow">${esc(c.name)}</span>${s && s.present ? `<span class="nav-val">${gpct(s.pct)}</span>` : ''}</a>`;
  }).join('');
  $('#nav').innerHTML = moduleSwitch(route) + `
    <a href="#/gas" class="${route.page === 'gas' ? 'active' : ''}">${ICON.grid}<span class="grow">Gas overview</span></a>
    ${CLIENT ? '' : `<a href="#/gas/manage" class="${route.page === 'gasmanage' ? 'active' : ''}">${ICON.gear}<span class="grow">Manage cylinders</span></a>`}
    <div class="nav-label">Cylinders (${GCFG.cylinders.length})</div>
    ${links || `<div class="faint" style="padding:6px 12px;font-size:12.5px">${G.loaded ? 'No cylinders yet' : 'Loading…'}</div>`}`;
  $('#sidebarFoot').innerHTML = signOutHtml() + `<span>${ICON.clock}</span><span>${CLIENT ? 'Updates' : 'Auto-refresh'} every 30 s${G.lastCheck ? `<br><small>Checked ${new Date(G.lastCheck).toLocaleTimeString()}</small>` : ''}</span>`;
}

/* ---------- alerts shown at the top of the gas pages ---------- */
function gasBanners(sums, failed = []) {
  const out = [];
  const recent = d => d && Date.now() - d < 48 * 36e5;
  const daysTxt = s => (!CLIENT && s.daysLeft != null ? `, about ${gdays(s.daysLeft)} ${gDayWord(s.daysLeft)}` : '');
  const nm = s => esc(s.settings.name);
  const crit = sums.filter(s => s.present && s.level === 'critical');
  if (crit.length === 1) out.push(['crit', ICON.crit, `<b>${nm(crit[0])} is almost empty</b> — ${gk(crit[0].net)} kg left${daysTxt(crit[0])}.`]);
  else if (crit.length) out.push(['crit', ICON.crit, `<b>${crit.length} cylinders are almost empty:</b> ${crit.map(s => `${nm(s)} (${gk(s.net)} kg${daysTxt(s)})`).join(' · ')}.`]);
  const low = sums.filter(s => s.present && s.level === 'low');
  if (low.length === 1) out.push(['warn', ICON.warn, `<b>${nm(low[0])} is running low</b> — ${gpct(low[0].pct)} left${daysTxt(low[0])}.`]);
  else if (low.length) out.push(['warn', ICON.warn, `<b>${low.length} cylinders are running low:</b> ${low.map(s => `${nm(s)} (${gpct(s.pct)}${daysTxt(s)})`).join(' · ')}.`]);
  const off = sums.filter(gIsOff);
  if (off.length === 1) out.push(['offline', ICON.warn, `<b>${nm(off[0])} is offline.</b> ${off[0].lastSeen ? `Last reading ${ago(off[0].lastSeen)} (${gwhen(off[0].lastSeen)}). Its numbers are from that reading.` : 'No readings yet.'}${CLIENT ? '' : " Check the platform's power and Wi-Fi."}`]);
  else if (off.length) out.push(['offline', ICON.warn, `<b>${off.length} platforms are offline:</b> ${off.map(s => `${nm(s)} (${s.lastSeen ? 'last reading ' + ago(s.lastSeen) : 'no readings yet'})`).join(' · ')}.${CLIENT ? '' : " Check the platforms' power and Wi-Fi."}`]);
  failed.forEach(c => out.push(['offline', ICON.warn, `<b>Couldn't load readings for ${esc(c.name)}.</b> The dashboard tries again every 30 s.`]));
  const placed = [];
  for (const s of sums) {
    const drop = s.events.find(e => e.kind === 'drop' && recent(e.t));
    if (drop) out.push(['warn', G_ICON.shield, `<b>Fast weight drop on ${nm(s)}:</b> ${gk(-drop.delta)} kg in under an hour around ${gwhen(drop.t)}. That's faster than a normal burner — check whether the cylinder was moved, or for a leak.`, true]);
    const d = s.settings.detected;
    if (CLIENT || !d || !recent(d.at)) continue;
    const at = `at ${gwhen(d.at)}`;
    let msg;
    if (d.state === 'full') {
      const full = d.profile.tare + d.profile.capacity;
      msg = `<b>Full ${d.profile.label} cylinder placed on ${nm(s)}</b> ${at} (${gk(d.w, 2)} kg on the platform).` + (d.shortKg > 0.3 ? ` That's ${gk(d.shortKg, 2)} kg under a full one (${gk(full, 2)} kg) — worth checking with the distributor.` : '');
    } else if (d.state === 'partial') {
      msg = `<b>Part-used cylinder placed on ${nm(s)}</b> ${at} (${gk(d.w, 2)} kg).`;
    } else if (s.settings.sizeSource === 'owner') {
      msg = `<b>Cylinder placed on ${nm(s)}</b> ${at} (${gk(d.w, 2)} kg). You set it as ${gSize(s.settings)}.`;
    } else {
      msg = `<b>Cylinder placed on ${nm(s)}</b> ${at} weighs ${gk(d.w, 2)} kg, which doesn't match a full ${GCFG.cylinderProfiles.map(p => p.label).join(' / ')} cylinder. Using ${gSize(s.settings)} for now — <a href="#/gas/c/${encodeURIComponent(s.cyl.id)}">pick the right size</a>.`;
    }
    placed.push({ msg, short: `${nm(s)}: ${d.state === 'full' ? 'full ' + d.profile.label : d.state === 'partial' ? 'part-used' : 'size not confirmed'}` });
  }
  if (placed.length > 2) out.push(['offline', G_ICON.swap, `<b>${placed.length} cylinders placed in the last 48 h</b> — ${placed.map(p => p.short).join(' · ')}.`]);
  else placed.forEach(p => out.push(['offline', G_ICON.swap, p.msg]));
  return out.map(([k, ic, html, safety]) => `<div class="banner ${k}">${ic}<span class="grow">${html}</span>${safety ? '<button class="btn sm" data-gsafety>Safety steps</button>' : ''}</div>`).join('');
}

/* ---------- cylinder card ---------- */
const G_LEVEL_WORD = { ok: '', low: 'Low', critical: 'Almost empty', empty: '' };
function gasSizePicker(s) {
  const st = s.settings, owner = st.sizeSource === 'owner';
  const btn = (id, label, on) => `<button type="button" data-gsize="${id}" data-gcyl="${esc(s.cyl.id)}" aria-pressed="${on}">${label}</button>`;
  const hint = owner ? 'Set by you for this cylinder' : st.sizeSource === 'auto' ? `Auto: ${gSize(st)} from its full weight` : 'Not detected — pick the size';
  return `<div class="size-pick"><span class="faint">Size on platform</span>
    <div class="seg" role="group" aria-label="Cylinder size on ${esc(st.name)}">${btn('', 'Auto', !owner)}${GCFG.cylinderProfiles.map(p => btn(p.id, p.label, owner && st.profileId === p.id)).join('')}</div>
    <span class="${st.sizeSource === 'setup' && st.detected ? 'warn-tx' : 'faint'}">${hint}</span></div>`;
}
function gasCard(s, { detail = false } = {}) {
  const st = s.settings, p = gasPill(s), id = esc(s.cyl.id), href = `#/gas/c/${encodeURIComponent(s.cyl.id)}`;
  const d = st.detected;
  const unsure = st.sizeSource === 'setup' && d && d.state === 'unknown';
  const sub = [st.location, gSize(st) + (st.sizeSource === 'auto' ? ' · auto-detected' : '')].filter(Boolean).map(esc).join(' · ');
  const head = `<div class="head">
      <div class="dev-title"><span class="dev-ic gas ${s.present ? s.level : ''}">${G_ICON.flame}</span><div><h3>${detail ? esc(st.name) : `<a href="${href}">${esc(st.name)}</a>`}</h3><div class="meta">${sub}${!CLIENT && unsure ? ' · <span class="warn-tx">size not confirmed</span>' : ''}</div></div></div>
      ${pill(p)}</div>`;
  const offLine = gIsOff(s) ? `<div class="gc-health bad">${G_ICON.wifi}Platform not sending data · ${s.lastSeen ? 'last reading ' + ago(s.lastSeen) : 'no readings yet'}</div>` : '';
  const fresh = s.lastSeen ? `${s.status === 'live' ? 'Updated' : 'Last reading'} ${ago(s.lastSeen)}` : 'No readings yet';
  const foot = `<div class="foot"><span class="faint inline-ic" style="font-size:12px" title="${s.lastSeen ? fmtTime(s.lastSeen) : ''}">${ICON.clock}${fresh}</span>
      <span style="display:flex;gap:6px">${CLIENT ? '' : `<button class="btn sm" data-gsetup="${id}">${ICON.gear} Setup</button>`}${detail ? '' : `<a class="btn sm primary" href="${href}">Open</a>`}</span></div>`;
  if (!s.present) {
    return `<article class="card dcard gcard">${head}${offLine}
      <div class="gc-empty">${G_ICON.scale}<div><b>No cylinder on the platform</b><div class="faint">The platform reads ${gk(s.gross, 2)} kg. Place a cylinder and it shows up here automatically.</div></div></div>${foot}</article>`;
  }
  const stats = CLIENT ? '' : `<div class="gc-stats">
      <div><b>${gdays(s.daysLeft)}</b><span>${s.daysLeft == null ? 'learning' : gDayWord(s.daysLeft) + ' left'}</span></div>
      <div><b>${s.runOutDate ? gdate(s.runOutDate) : '--'}</b><span>runs out</span></div>
      <div><b>${gk(s.avgDaily, 2)}</b><span>kg / day</span></div>
    </div>`;
  const word = G_LEVEL_WORD[s.level];
  return `<article class="card dcard gcard lvl-${s.level}" aria-label="${esc(st.name)}">${head}${offLine}
    <div class="gc-body">
      <div class="gc-tank">${cylinderSVG(s.pct, s.level)}</div>
      <div class="gc-main">
        <div class="gc-read">
          <div><div class="gc-lbl">Gas left</div><div class="gc-kg">${gk(s.net)}<small>kg</small><span class="gc-cap">/ ${st.capacity} kg</span></div></div>
          <div class="gc-level"><div class="gc-lbl">Level</div><b>${gpct(s.pct)}</b>${word ? `<div class="gc-word">${word}</div>` : ''}</div>
        </div>
        <div class="meter ${s.level}"><i style="width:${Math.max(0, Math.min(100, s.pct))}%"></i></div>
        ${stats}
      </div>
    </div>
    ${!CLIENT && (detail || unsure) ? gasSizePicker(s) : ''}
    ${foot}</article>`;
}

/* ---------- charts ---------- */
function gasBar(canvas, { labels, datasets, yfmt, stacked = false, titles }) {
  const tc = css('--text-secondary'), surf = css('--surface-1');
  const ch = new Chart(canvas, {
    type: 'bar',
    data: { labels, datasets: datasets.map(d => ({ borderRadius: stacked ? 0 : { topLeft: 5, topRight: 5 }, borderSkipped: 'start', maxBarThickness: 28, categoryPercentage: 0.7, barPercentage: 0.88, ...d })) },
    options: {
      responsive: true, maintainAspectRatio: false, animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false }, zoom: false,
        tooltip: {
          backgroundColor: surf, titleColor: css('--text-primary'), bodyColor: css('--text-primary'), borderColor: css('--border'), borderWidth: 1, padding: 10, boxPadding: 4, usePointStyle: true,
          callbacks: { title: it => (it.length ? (titles ? titles[it[0].dataIndex] : it[0].label) : ''), label: it => ` ${it.dataset.label}: ${yfmt(it.parsed.y)}` },
        },
      },
      scales: {
        x: { stacked, grid: { display: false }, border: { display: false }, ticks: { color: tc, maxRotation: 0, autoSkipPadding: 10, font: { size: 11 } } },
        y: { stacked, beginAtZero: true, grid: { color: css('--grid'), drawTicks: false }, border: { display: false }, ticks: { color: tc, padding: 6, maxTicksLimit: 6, font: { size: 11 }, callback: v => yfmt(v) } },
      },
    },
  });
  S.charts.push(ch);
  return ch;
}
const gEmpty = (cv, msg) => { if (cv) cv.parentElement.innerHTML = `<div class="empty-chart">${msg}</div>`; };
function drawGasLine(cv, list, hist) {
  if (!cv) return;
  const series = list.map(s => {
    const st = s.settings;
    return { label: st.name, color: gColor(s.cyl.id), data: (hist.data.get(s.cyl.id) || []).map(p => ({ x: +p.t, y: p.w < GCFG.noCylinderBelowKg ? null : Math.max(0, Math.min(st.capacity, p.w - st.tare)) })) };
  });
  if (series.every(x => !x.data.length)) return gEmpty(cv, 'No readings in this period');
  const ch = lineChart(cv, { series, unit: 'kg', dec: 1, spanH: (hist.w.to - hist.w.from) / 3600e3, xmin: +hist.w.from, xmax: +hist.w.to, area: list.length <= 2 });
  if (ch && ch.options) { ch.options.scales.y.min = 0; ch.update('none'); } // gas left is never below 0
}
function drawGasUsage(cv, list) {
  if (!cv) return;
  const key = G.usageDays === 30 ? 'last30' : 'last7', inr = !CLIENT && G.unit === 'inr';
  const days = (list[0] && list[0][key].map(d => d.date)) || [];
  if (!days.length) return gEmpty(cv, 'No usage yet');
  const val = (s, j) => { const d = s[key][j]; return d ? (inr ? d.kg * s.pricePerKg : d.kg) : 0; };
  gasBar(cv, {
    labels: days.map(d => d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })),
    titles: days.map(d => d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })),
    datasets: list.map(s => ({ label: s.settings.name, backgroundColor: gColor(s.cyl.id), data: days.map((_, j) => val(s, j)) })),
    yfmt: inr ? v => gmoney(v) : v => `${(+v).toFixed(2)} kg`,
    stacked: list.length > 3,
  });
}
function drawGasHour(cv, list) {
  if (!cv) return;
  const hours = new Array(24).fill(0);
  list.forEach(s => s.usageByHour.forEach((v, h) => (hours[h] += v)));
  if (!hours.some(v => v > 0)) return gEmpty(cv, 'No gas use recorded in the last 30 days');
  const full = hours.map((_, h) => new Date(2000, 0, 1, h).toLocaleTimeString('en-IN', { hour: 'numeric' }));
  gasBar(cv, { labels: full.map((l, h) => (h % 3 === 0 ? l : '')), titles: full, datasets: [{ label: 'Gas used', backgroundColor: css('--accent'), data: hours, maxBarThickness: 16 }], yfmt: v => `${(+v).toFixed(2)} kg` });
}
const gHasTemp = list => list.some(s => s.livePoints.some(p => Number.isFinite(p.temp)));
function drawGasTemp(cv, list) {
  if (!cv) return;
  const series = list.map(s => ({ label: s.settings.name, color: gColor(s.cyl.id), data: s.livePoints.filter(p => Number.isFinite(p.temp)).map(p => ({ x: +p.t, y: p.temp })) }));
  lineChart(cv, { series, unit: '°C', dec: 1, spanH: 1, area: false });
}
const gLegend = list => `<div class="legend">${list.map(s => `<span><i style="background:${gColor(s.cyl.id)}"></i>${esc(s.settings.name)}</span>`).join('')}</div>`;
function gasCsv(list, hist) {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const rows = [];
  list.forEach(s => {
    const st = s.settings;
    (hist.data.get(s.cyl.id) || []).forEach(p => {
      const on = p.w >= GCFG.noCylinderBelowKg;
      const gas = on ? Math.max(0, Math.min(st.capacity, p.w - st.tare)) : null;
      rows.push([st.name, new Date(p.t).toISOString(), fmtTz(+p.t, tz), p.w.toFixed(3), gas == null ? '' : gas.toFixed(3), gas == null ? '' : ((gas / st.capacity) * 100).toFixed(1), Number.isFinite(p.temp) ? p.temp.toFixed(1) : '']);
    });
  });
  rows.sort((a, b) => (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  if (!rows.length) return toast('No readings in this period');
  saveFile(`gas_${list.length === 1 ? slug(list[0].settings.name) : 'all-cylinders'}_${new Date().toISOString().slice(0, 10)}.csv`,
    toCSV(['Cylinder', 'created_at (UTC)', `Local time (${tz})`, 'Platform weight (kg)', 'Gas left (kg)', 'Level (%)', 'Temperature (°C)'], rows), 'text/csv;charset=utf-8');
  toast(`Downloaded ${rows.length.toLocaleString()} rows`);
}

/* ---------- shared blocks ---------- */
function gasInsights(sums) {
  const items = [];
  const today = sums.reduce((x, s) => x + s.today, 0), avg7 = sums.reduce((x, s) => x + s.avg7, 0);
  if (avg7 > 0.02) {
    const d = Math.round(((today - avg7) / avg7) * 100);
    items.push([G_ICON.chart, d > 5 ? `Today you've used <b>${d}% more</b> than the 7-day average (${gk(today, 2)} vs ${gk(avg7, 2)} kg).` : d < -5 ? `Today you've used <b>${-d}% less</b> than the 7-day average so far.` : `Today is in line with the 7-day average of ${gk(avg7, 2)} kg.`]);
  }
  const hours = new Array(24).fill(0);
  sums.forEach(s => s.usageByHour.forEach((v, h) => (hours[h] += v)));
  const totalH = hours.reduce((a, b) => a + b, 0);
  if (totalH > 0.05) {
    const peak = hours.indexOf(Math.max(...hours));
    items.push([G_ICON.flame, `The busiest hour is around <b>${new Date(2000, 0, 1, peak).toLocaleTimeString('en-IN', { hour: 'numeric' })}</b> — ${Math.round((hours[peak] / totalH) * 100)}% of all gas used.`]);
    const night = [23, 0, 1, 2, 3, 4].reduce((x, h) => x + hours[h], 0);
    if (night / totalH > 0.08) items.push([ICON.warn, `<b>${Math.round((night / totalH) * 100)}% of gas</b> was used between 11 PM and 5 AM. If nobody cooks then, check for a burner left on or a leak.`]);
  }
  const first = sums.filter(s => s.daysToLow != null).sort((a, b) => a.daysToLow - b.daysToLow)[0];
  if (first) items.push([G_ICON.cal, first.daysToLow < 1 ? `<b>${esc(first.settings.name)}</b> is at or below the ${GCFG.thresholds.low}% alert level — arrange a refill.` : `<b>${esc(first.settings.name)}</b> will reach ${GCFG.thresholds.low}% around <b>${gdate(Date.now() + first.daysToLow * 864e5)}</b>.`]);
  const perKg = (sums.find(s => s.present) || {}).pricePerKg;
  if (perKg) items.push([G_ICON.rupee, `Gas costs <b>${gmoney(perKg)} per kg</b> at the refill price.`]);
  if (!items.length) items.push([G_ICON.bulb, 'Insights appear after the platforms have seen a day of cooking.']);
  return items.map(([ic, h]) => `<div class="g-insight">${ic}<div>${h}</div></div>`).join('');
}
function gasEvents(sums, max = 10) {
  const evs = sums.flatMap(s => s.events.map(e => ({ ...e, name: s.settings.name }))).sort((a, b) => b.t - a.t).slice(0, max);
  const meta = {
    refill: ['good', G_ICON.swap, 'New cylinder placed', e => `+${gk(e.delta)} kg`],
    drop: ['warn', ICON.warn, 'Fast weight drop', e => `${gk(e.delta)} kg`],
    removed: ['neutral', G_ICON.scale, 'Cylinder removed', () => ''],
    placed: ['neutral', G_ICON.scale, 'Cylinder placed', e => `${gk(e.w)} kg`],
  };
  if (!evs.length) return `<div class="empty" style="padding:28px 16px">No refills or unusual drops in the last 30 days.</div>`;
  return evs.map(e => { const [k, ic, t, v] = meta[e.kind]; return `<div class="alert-row"><span class="ico ${k}">${ic}</span><div class="body"><div class="title">${t}</div><div class="desc">${esc(e.name)} · ${gwhen(e.t)}</div></div><span class="when num">${v(e)}</span></div>`; }).join('');
}
function gasUsageCard(list, single) {
  const segDays = `<div class="seg" role="group" aria-label="Days">${[7, 30].map(n => `<button data-gdays="${n}" aria-pressed="${G.usageDays === n}">${n}D</button>`).join('')}</div>`;
  const segUnit = CLIENT ? '' : `<div class="seg" role="group" aria-label="Unit">${[['kg', 'kg'], ['inr', '₹']].map(([k, l]) => `<button data-gunit="${k}" aria-pressed="${G.unit === k}">${l}</button>`).join('')}</div>`;
  return `<div class="card chart-card">
    <div class="card-head"><div><h3>${G_ICON.chart} Daily usage</h3><div class="meta">Gas burned per day${single ? '' : ', by cylinder'}. Refills and cylinder moves are left out.</div></div><div class="tools">${segUnit}${segDays}</div></div>
    ${single ? '' : gLegend(list)}
    <div class="chart-box"><canvas id="gUse" role="img" aria-label="Daily gas usage"></canvas></div></div>`;
}
function gasLineCard(list, hist, single) {
  return `<div class="card chart-card">
    <div class="card-head"><div><h3>${G_ICON.flame} Gas left over time <span class="faint">(kg)</span></h3>
      <div class="meta"><span class="inline-ic">${ICON.calendar}${esc(hist.w.label)}</span> · ${gasMedLabel(hist.med)} · gaps mean no cylinder on the platform · drag to zoom</div></div>
      <div class="tools">${CLIENT ? '' : `<button class="btn sm ghost" id="gCsv" title="Download these readings as CSV">${ICON.download} CSV</button>`}</div></div>
    ${single ? '' : gLegend(list)}
    <div class="chart-box xl"><canvas id="gLine" role="img" aria-label="Gas left over time"></canvas></div></div>`;
}
/** Event wiring shared by the gas pages. `list` = cylinders on the page. */
function wireGas(list, hist) {
  $$('[data-gdays]').forEach(b => b.onclick = () => { G.usageDays = +b.dataset.gdays; render({ soft: true }); });
  $$('[data-gunit]').forEach(b => b.onclick = () => { G.unit = b.dataset.gunit; render({ soft: true }); });
  $$('[data-gsetup]').forEach(b => b.onclick = () => openGasSetup(b.dataset.gsetup));
  $$('[data-gsize]').forEach(b => b.onclick = () => { if (b.getAttribute('aria-pressed') !== 'true') gasSetSize(b.dataset.gcyl, b.dataset.gsize || null); });
  if ($('#gCsv')) $('#gCsv').onclick = () => gasCsv(list, hist);
  if ($('#gAdd')) $('#gAdd').onclick = () => openGasAdd();
}
async function gasAfterChange(msg) {
  if (msg) toast(msg);
  G.hist = null;
  await gasRefresh();
  render({ soft: true });
}

/* ---------- views ---------- */
function gasNotReady() {
  return G.error
    ? `<div class="card"><div class="empty"><div class="big">Couldn't load gas data</div><div>${esc(G.error)}</div><div style="margin-top:12px"><button class="btn" onclick="refreshNow(true)">Try again</button></div></div></div>`
    : skeleton();
}
async function gasOverviewView(seq) {
  crumbs([{ t: 'Gas overview' }]);
  const sums = G.sums, list = sums;
  const hist = await gasHistory(list.map(s => s.cyl.id));
  if (seq !== renderSeq) return '';
  const newest = Math.max(0, ...sums.map(s => +s.lastSeen || 0));
  const online = sums.filter(s => s.online).length;
  const present = sums.filter(s => s.present);
  const today = sums.reduce((x, s) => x + s.today, 0), avgDaily = sums.reduce((x, s) => x + s.avgDaily, 0);

  let kpis;
  if (CLIENT) {
    kpis = `<div class="grid kpis">
      <div class="card kpi"><div class="label"><span class="kpi-icon">${G_ICON.wifi}</span>Platforms online</div><div class="value num">${online}<small>/ ${sums.length}</small></div><div class="foot">${sums.length - online ? `${sums.length - online} not sending data` : 'All sending data'}</div></div>
      <div class="card kpi"><div class="label"><span class="kpi-icon">${G_ICON.flame}</span>Used today</div><div class="value num">${gk(today, 2)}<small>kg</small></div><div class="foot">Since midnight, all cylinders</div></div>
      <div class="card kpi"><div class="label"><span class="kpi-icon">${G_ICON.chart}</span>Average per day</div><div class="value num">${gk(avgDaily, 2)}<small>kg</small></div><div class="foot">Based on recent days</div></div>
      <div class="card kpi"><div class="label"><span class="kpi-icon">${ICON.clock}</span>Last update</div><div class="value num">${newest ? ago(newest) : '—'}</div><div class="foot">${newest ? fmtTime(newest) : 'Waiting for data'}</div></div>
    </div>`;
  } else {
    const total = present.reduce((x, s) => x + s.net, 0), value = present.reduce((x, s) => x + s.valueLeft, 0);
    const cap = sums.reduce((x, s) => x + s.settings.capacity, 0);
    const first = present.filter(s => s.daysLeft != null).sort((a, b) => a.daysLeft - b.daysLeft)[0];
    const avg7 = sums.reduce((x, s) => x + s.avg7, 0), costToday = sums.reduce((x, s) => x + s.costToday, 0);
    const month = sums.reduce((x, s) => x + s.costMonth, 0);
    let todaySub = `${gmoney(costToday)} so far today`, tcls = '';
    if (avg7 > 0.02) { const dd = ((today - avg7) / avg7) * 100; if (Math.abs(dd) >= 5) { todaySub = `${dd > 0 ? '▲' : '▼'} ${Math.abs(Math.round(dd))}% vs 7-day average · ${gmoney(costToday)}`; tcls = dd > 0 ? 'warn' : 'good'; } }
    const lowN = present.filter(s => s.level === 'low' || s.level === 'critical').length;
    kpis = `<div class="grid kpis">
      <div class="card kpi ${lowN ? 'warn' : ''}"><div class="label"><span class="kpi-icon ${lowN ? 'warn' : 'good'}">${G_ICON.flame}</span>Total gas left</div>
        <div class="value num">${gk(total)}<small>kg</small></div>
        <div class="kpi-meter"><i style="width:${cap ? Math.min(100, (total / cap) * 100) : 0}%"></i></div>
        <div class="foot">${gmoney(value)} of gas · ${present.length} of ${sums.length} platforms in use</div></div>
      <div class="card kpi"><div class="label"><span class="kpi-icon">${G_ICON.cal}</span>Runs out first</div>
        <div class="value num">${first ? `${gdays(first.daysLeft)}<small>${gDayWord(first.daysLeft)}</small>` : '—'}</div>
        <div class="foot">${first ? `${esc(first.settings.name)} · around ${gdate(first.runOutDate)}` : 'Learning the usage — needs a day of readings'}</div></div>
      <div class="card kpi ${tcls}"><div class="label"><span class="kpi-icon">${G_ICON.chart}</span>Used today</div>
        <div class="value num">${gk(today, 2)}<small>kg</small></div><div class="foot">${todaySub}</div></div>
      <div class="card kpi"><div class="label"><span class="kpi-icon">${G_ICON.rupee}</span>Est. monthly gas cost</div>
        <div class="value num">${gmoney(month)}</div><div class="foot">At ${gk(avgDaily, 2)} kg/day · refill prices</div></div>
    </div>`;
  }

  const table = CLIENT ? '' : `
  <div class="section-title"><h2>Cylinder list</h2><span class="faint" style="font-size:12.5px">Latest reading of every platform</span></div>
  <div class="card"><div class="table-wrap"><table>
    <thead><tr><th>Cylinder</th><th class="l">Status</th><th class="l">Last seen</th><th class="l">Size</th><th>Gas left</th><th>Level</th><th>Days left</th><th>Runs out</th><th>Used today</th><th>kg / day</th><th>Wi-Fi</th></tr></thead>
    <tbody>${sums.map(s => `<tr>
      <td><a href="#/gas/c/${encodeURIComponent(s.cyl.id)}"><b>${esc(s.settings.name)}</b></a></td>
      <td class="l">${pill(gasPill(s))}</td><td class="l" title="${s.lastSeen ? fmtTime(s.lastSeen) : ''}">${ago(s.lastSeen)}</td><td class="l">${esc(gSize(s.settings))}</td>
      <td>${s.present ? gk(s.net) + ' kg' : '<span class="faint">empty</span>'}</td>
      <td>${s.present ? (s.level === 'ok' ? gpct(s.pct) : `<span class="cell-alert">${gpct(s.pct)}</span>`) : '—'}</td>
      <td>${s.present ? gdays(s.daysLeft) : '—'}</td><td>${s.present && s.runOutDate ? gdate(s.runOutDate) : '—'}</td>
      <td>${gk(s.today, 2)} kg</td><td>${gk(s.avgDaily, 2)}</td><td>${s.rssi != null ? Math.round(s.rssi) + ' dBm' : '—'}</td></tr>`).join('')}</tbody></table></div></div>`;

  const html = `
  <section class="hero">
    <div>
      <div class="eyebrow">${CLIENT ? 'Live gas monitoring' : 'Gas overview'}</div>
      <h1>LPG cylinders</h1>
      <div class="sub"><span class="inline-ic">${G_ICON.flame}${sums.length + G.failed.length} cylinders</span><span class="inline-ic">${ICON.clock}${newest ? 'Last reading ' + ago(newest) : 'No readings yet'}</span><span class="inline-ic">${ICON.calendar}${esc(hist.w.label)}</span></div>
      <div class="hero-actions">
        ${CLIENT ? '' : `<a class="btn primary" href="#/gas/manage">${ICON.gear} Manage cylinders</a><a class="btn ghost" href="client.html#/gas" target="_blank" rel="noopener" title="Open the read-only client portal">${ICON.ext} Client view</a>`}
        <button class="btn danger" data-gsafety>${G_ICON.shield} Smell gas?</button>
      </div>
    </div>
    <div class="clock-card"><div class="clock" id="heroClock" aria-live="off">--:--:--<small>--</small></div></div>
  </section>
  ${gasBanners(sums, CLIENT ? [] : G.failed)}${kpis}
  <div class="section-title"><h2>Cylinders</h2>${CLIENT ? '' : `<button class="btn sm" id="gAdd">${ICON.plus} Add cylinder</button>`}</div>
  ${sums.length ? `<div class="grid gas-grid">${sums.map(s => gasCard(s)).join('')}</div>` : `<div class="card"><div class="empty"><div class="big">${G_ICON.flame} No cylinders yet</div>${CLIENT ? '' : '<div>Add a weighing platform to start monitoring.</div>'}</div></div>`}
  ${CLIENT ? '' : `<div class="grid charts" style="margin-top:18px">
    <div class="card"><div class="card-head"><div><h3>${G_ICON.bulb} Insights</h3><div class="meta">From the last 30 days of readings</div></div></div><div class="g-list">${gasInsights(sums)}</div></div>
    <div class="card"><div class="card-head" style="padding-bottom:8px"><div><h3>${G_ICON.swap} Activity</h3><div class="meta">Refills, cylinder swaps and unusual drops, found from the weight</div></div></div>${gasEvents(sums)}</div>
  </div>`}
  <div class="section-title"><h2>Trends</h2></div>
  <div class="chart-stack">
    ${gasLineCard(list, hist, false)}
    <div class="grid charts">
      ${gasUsageCard(list, false)}
      ${CLIENT ? '' : `<div class="card chart-card"><div class="card-head"><div><h3>${ICON.clock} When the kitchen cooks</h3><div class="meta">Gas used by hour of day, last 30 days, all cylinders</div></div></div><div class="chart-box"><canvas id="gHour" role="img" aria-label="Gas used by hour of day"></canvas></div></div>`}
    </div>
    ${!CLIENT && gHasTemp(list) ? `<div class="card chart-card"><div class="card-head"><div><h3>${G_ICON.thermo} Cylinder temperature <span class="faint">(°C)</span></h3><div class="meta">Last hour of readings. Keep cylinders out of direct sun and away from heat.</div></div></div>${gLegend(list)}<div class="chart-box sm"><canvas id="gTemp"></canvas></div></div>` : ''}
  </div>
  ${table}
  ${CLIENT ? `<div class="card c-audit" style="margin-top:22px"><span class="c-audit-ic" style="color:var(--crit)">${G_ICON.shield}</span><div class="grow"><b>Smell gas?</b><span>Put out flames, don't touch switches, turn the regulator off, open windows and call the LPG emergency number <a href="tel:1906"><b>1906</b></a>.</span></div><button class="btn sm danger" data-gsafety>Safety steps</button></div>` : ''}`;

  return {
    html,
    after() {
      drawGasLine($('#gLine'), list, hist);
      drawGasUsage($('#gUse'), list);
      drawGasHour($('#gHour'), list);
      drawGasTemp($('#gTemp'), list);
      wireGas(list, hist);
    },
  };
}

async function gasCylView(route, seq) {
  const c = GCFG.cylinders.find(x => x.id === route.id);
  const s = c && gSum(c.id);
  if (!c) { crumbs([{ t: 'Gas overview', h: '#/gas' }, { t: 'Not found' }]); return `<div class="card"><div class="empty"><div class="big">Cylinder not found</div><a href="#/gas">Back to the gas overview</a></div></div>`; }
  crumbs([{ t: 'Gas overview', h: '#/gas' }, { t: c.name }]);
  if (!s) return `<div class="card"><div class="empty"><div class="big">${esc(c.name)}</div><div>Couldn't load readings for this cylinder. The dashboard tries again every 30 s.</div></div></div>`;
  const list = [s];
  const hist = await gasHistory([c.id]);
  if (seq !== renderSeq) return '';
  const st = s.settings, d = st.detected;
  const chip = (ic, color, name, val, title = '') => `<div class="chip" style="--c:${color}" title="${esc(title)}"><span class="ic">${ic}</span><div class="tx"><div class="nm">${name}</div><div class="vl">${val}</div></div></div>`;
  const chips = [
    chip(G_ICON.scale, 'var(--cool)', 'Platform reading', `${gk(s.gross, 2)}<small>kg</small>`, 'Cylinder + gas, as weighed now'),
    chip(G_ICON.scale, 'var(--text-secondary)', 'Empty cylinder (tare)', `${gk(st.tare, 2)}<small>kg</small>`),
    chip(G_ICON.chart, 'var(--accent)', 'Average use', `${gk(s.avgDaily, 2)}<small>kg / day</small>`),
    chip(G_ICON.flame, 'var(--accent)', 'Used today', `${gk(s.today, 2)}<small>kg</small>`),
    CLIENT ? '' : chip(G_ICON.rupee, 'var(--good)', 'Gas value left', gmoney(s.valueLeft)),
    CLIENT ? '' : chip(G_ICON.cal, 'var(--warn)', `Reaches ${GCFG.thresholds.low}%`, s.daysToLow != null && s.present ? (s.daysToLow < 1 ? 'Now' : `~${gdays(s.daysToLow)}<small>${gDayWord(s.daysToLow)}</small>`) : '--'),
    Number.isFinite(s.temp) ? chip(G_ICON.thermo, '#f472b6', 'Temperature', `${s.temp.toFixed(1)}<small>°C</small>`) : '',
    chip(G_ICON.wifi, '#a78bfa', 'Wi-Fi signal', s.rssi != null ? `${Math.round(s.rssi)}<small>dBm</small>` : '--'),
  ].join('');
  const placedNote = !CLIENT && d ? `<div class="note" style="margin-top:14px">${G_ICON.swap} Cylinder placed ${gwhen(d.at)} at ${gk(d.w, 2)} kg → ${d.state === 'full' ? `matches a full ${d.profile.label} cylinder` : d.state === 'partial' ? `part-used ${d.candidates.map(p => p.label).join(' / ')} (same tare)` : `doesn't match a full cylinder${d.nearest ? ` (${gk(Math.abs(d.offKg), 1)} kg ${d.offKg < 0 ? 'under' : 'over'} a full ${d.nearest.label})` : ''}`}.</div>` : '';
  const html = `
  <div class="page-head">
    <div><div class="dev-title"><span class="dev-ic big gas ${s.present ? s.level : ''}">${G_ICON.flame}</span><div>
      <h1>${esc(st.name)}</h1>
      <div class="sub">${pill(gasPill(s))}<span class="inline-ic" title="${s.lastSeen ? fmtTime(s.lastSeen) : ''}">${ICON.clock}${s.lastSeen ? 'Updated ' + ago(s.lastSeen) : 'No readings yet'}</span>${s.lastSeen ? `<span class="inline-ic">${ICON.calendar}${fmtTime(s.lastSeen)}</span>` : ''}${st.location ? `<span>·</span><span>${esc(st.location)}</span>` : ''}</div>
    </div></div></div>
    <div class="actions">${CLIENT ? `<button class="btn danger" data-gsafety>${G_ICON.shield} Smell gas?</button>` : `<button class="btn" data-gsetup="${esc(c.id)}">${ICON.gear} Setup &amp; tare</button><button class="btn danger" data-gsafety>${G_ICON.shield} Smell gas?</button>`}</div>
  </div>
  ${gasBanners(list)}
  <div class="grid g-detail">
    ${gasCard(s, { detail: true })}
    <div class="card"><div class="card-head" style="padding-bottom:4px"><div><h3>${G_ICON.scale} Platform details</h3><div class="meta">${esc(gSize(st))} cylinder · ${st.sizeSource === 'owner' ? 'size set by the admin' : st.sizeSource === 'auto' ? 'size detected from its full weight' : 'size from setup'}</div></div></div>
      <div class="chips" style="padding-bottom:18px">${chips}</div>${placedNote ? `<div style="padding:0 18px 18px">${placedNote}</div>` : ''}</div>
  </div>
  <div class="section-title"><h2>Trends</h2></div>
  <div class="chart-stack">
    ${gasLineCard(list, hist, true)}
    <div class="grid charts">
      ${gasUsageCard(list, true)}
      ${CLIENT ? '' : `<div class="card chart-card"><div class="card-head"><div><h3>${ICON.clock} When it's used</h3><div class="meta">Gas used by hour of day, last 30 days</div></div></div><div class="chart-box"><canvas id="gHour" role="img" aria-label="Gas used by hour of day"></canvas></div></div>`}
    </div>
    ${!CLIENT && gHasTemp(list) ? `<div class="card chart-card"><div class="card-head"><div><h3>${G_ICON.thermo} Cylinder temperature <span class="faint">(°C)</span></h3><div class="meta">Last hour of readings</div></div></div><div class="chart-box sm"><canvas id="gTemp"></canvas></div></div>` : ''}
    ${CLIENT ? '' : `<div class="card"><div class="card-head" style="padding-bottom:8px"><div><h3>${G_ICON.swap} Activity</h3><div class="meta">Refills, cylinder swaps and unusual drops in the last 30 days</div></div></div>${gasEvents(list, 15)}</div>`}
  </div>`;
  return {
    html,
    after() {
      drawGasLine($('#gLine'), list, hist);
      drawGasUsage($('#gUse'), list);
      drawGasHour($('#gHour'), list);
      drawGasTemp($('#gTemp'), list);
      wireGas(list, hist);
    },
  };
}

function gasManageView() {
  crumbs([{ t: 'Gas overview', h: '#/gas' }, { t: 'Manage cylinders' }]);
  if (!isAuthed()) return signInView();
  const th = GCFG.thresholds;
  const rows = GCFG.cylinders.map(c => {
    const s = gSum(c.id), set = GasData.getSettings(c);
    return `<tr>
      <td><div class="dev-cell"><span class="dev-ic gas">${G_ICON.flame}</span><div><b>${esc(set.name)}</b></div></div></td>
      <td class="l">${esc(set.location) || '<span class="faint">—</span>'}</td>
      <td class="l">${esc((GCFG.presets[set.type] || {}).label || set.capacity + ' kg')}</td>
      <td class="l">${pill(gasPill(s))}</td>
      <td class="l"><span class="inline-ic">${ICON.clock}${s ? ago(s.lastSeen) : '—'}</span></td>
      <td><span style="display:inline-flex;gap:6px"><button class="btn sm" data-gsetup="${esc(c.id)}">${ICON.gear} Setup</button><button class="btn sm danger" data-gdel="${esc(c.id)}">${ICON.trash} Delete</button></span></td></tr>`;
  }).join('');
  const html = `
  <div class="page-head">
    <div><h1>Manage cylinders</h1><div class="sub">Add or remove the weighing platforms shown in the gas section</div></div>
    <div class="actions">
      <span class="signed-as"><span class="avatar sm">A</span>Signed in as <b>admin</b></span>
      <button class="btn primary" id="gAdd">${ICON.plus} Add cylinder</button>
    </div>
  </div>
  <div class="card">
    <div class="card-head" style="padding-bottom:14px"><div><h3>Weighing platforms (${GCFG.cylinders.length})</h3><div class="meta">Shown on the gas overview and in the client portal</div></div></div>
    ${GCFG.cylinders.length ? `<div class="table-wrap" style="border-radius:0"><table>
      <thead><tr><th>Cylinder</th><th class="l">Location</th><th class="l">Size (setup)</th><th class="l">Status</th><th class="l">Last update</th><th>Actions</th></tr></thead>
      <tbody>${rows}</tbody></table></div>`
      : `<div class="empty"><div class="big">${G_ICON.flame} No cylinders yet</div><div>Add your first weighing platform.</div></div>`}
    <div class="pager"><span>${ICON.lock} Platforms are stored securely on the server; read keys are never shown on the website.</span></div>
  </div>
  <form class="card card-pad" id="gThForm" style="margin-top:18px">
    <h3 style="font-size:15.5px">Gas alert levels</h3>
    <p class="muted" style="margin:4px 0 0;font-size:13px">A cylinder shows <b>Low</b> at or below the first level and <b>Almost empty</b> at or below the second. Used on the overview, the cylinder pages and the client portal.</p>
    <div class="form-grid" style="margin-top:6px;max-width:620px">
      <label class="field-row">Low (% left)<input type="number" id="gThLow" min="2" max="90" step="1" value="${th.low}" required></label>
      <label class="field-row">Almost empty (% left)<input type="number" id="gThCrit" min="1" max="89" step="1" value="${th.critical}" required></label>
    </div>
    <div class="form-error" id="gThErr" hidden></div>
    <div style="margin-top:14px"><button class="btn primary" type="submit">Save levels</button></div>
  </form>`;
  return {
    html,
    after() {
      wireGas([], null);
      $$('[data-gdel]').forEach(b => b.onclick = async () => {
        const c = GCFG.cylinders.find(x => x.id === b.dataset.gdel); if (!c) return;
        if (!await confirmModal(`Delete ${c.name}?`, 'It will be removed from the gas section. Its recorded readings are not deleted, and you can add it again later.', 'Delete', true)) return;
        try { await apiFetch(`/gas/devices/${encodeURIComponent(c.id)}`, { method: 'DELETE' }); }
        catch (e) { toast('Delete failed: ' + e.message); return; }
        gasAfterChange(`${c.name} deleted`);
      });
      $('#gThForm').onsubmit = async e => {
        e.preventDefault();
        const low = +$('#gThLow').value, critical = +$('#gThCrit').value, er = $('#gThErr');
        if (!(critical >= 1 && low > critical && low <= 90)) { er.hidden = false; er.textContent = 'The Low level must be above the Almost-empty level (1–90 %).'; return; }
        try { await apiFetch('/settings/gas_settings', { method: 'PUT', body: { low, critical } }); }
        catch (err) { er.hidden = false; er.textContent = 'Could not save: ' + err.message; return; }
        GCFG.thresholds = { low, critical };
        gasAfterChange('Gas alert levels saved');
      };
    },
  };
}

/* ---------- dialogs ---------- */
function openGasSafety() {
  openModal(`<div class="modal card" role="dialog" aria-modal="true" aria-labelledby="gsfT">
    <div class="modal-head"><span class="dev-ic big crit">${G_ICON.shield}</span><div><h2 id="gsfT">If you smell gas</h2><p class="muted">Do this straight away</p></div>${G_CLOSE}</div>
    <ol class="g-steps">
      <li>Put out any flame. Don't light matches or lighters.</li>
      <li>Don't touch electrical switches or plugs.</li>
      <li>Turn the regulator off and close all burner knobs.</li>
      <li>Open doors and windows.</li>
      <li>Leave the area and call for help.</li>
    </ol>
    <p class="muted">The platforms can warn about unusual weight drops, but they are not a certified gas detector. Always trust the smell.</p>
    <div class="modal-foot"><button type="button" class="btn ghost" data-close>Close</button><a class="btn danger solid" href="tel:1906">${G_ICON.phone} Call LPG emergency 1906</a></div>
  </div>`);
}
document.addEventListener('click', e => { if (e.target.closest('[data-gsafety]')) openGasSafety(); });

const gPresetOptions = sel => Object.entries(GCFG.presets).map(([k, p]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${esc(p.label)}</option>`).join('');
function openGasSetup(id) {
  const c = GCFG.cylinders.find(x => x.id === id); if (!c) return;
  const s0 = GasData.getSettings(c), sum = gSum(id);
  const m = openModal(`<form class="modal card" id="gsForm" role="dialog" aria-modal="true" aria-labelledby="gsT" novalidate>
    <div class="modal-head"><span class="dev-ic big gas">${G_ICON.flame}</span><div><h2 id="gsT">Cylinder setup</h2><p class="muted">${esc(s0.name)}</p></div>${G_CLOSE}</div>
    <label class="field-row">Name<input type="text" id="gsName" maxlength="60" value="${esc(s0.name)}"></label>
    <label class="field-row">Location<input type="text" id="gsLoc" maxlength="60" value="${esc(s0.location)}" placeholder="e.g. Cylinder Bay Area"></label>
    <label class="field-row">Cylinder size<select id="gsType">${gPresetOptions(s0.type)}</select><small class="help">Used when the size can't be detected from the weight</small></label>
    <div class="form-grid g3">
      <label class="field-row">Gas capacity (kg)<input type="number" step="0.1" min="1" max="100" id="gsCap" value="${s0.capacity}"></label>
      <label class="field-row">Tare (kg)<input type="number" step="0.01" min="0" max="100" id="gsTare" value="${s0.tare}"></label>
      <label class="field-row">Refill price (₹)<input type="number" step="1" min="0" id="gsPrice" value="${s0.price}"></label>
    </div>
    <small class="help" style="display:block;margin-top:6px">Tare = empty-cylinder weight, the "TW" number stamped on the collar. LPG prices change on the 1st of each month.</small>
    <div class="note" id="gsPrev" style="margin-top:12px"></div>
    <div class="form-error" id="gsErr" hidden></div>
    <div class="modal-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary" type="submit">Save</button></div>
  </form>`);
  const f = $('#gsForm', m.el);
  const preview = () => {
    const cap = +$('#gsCap', f).value, tare = +$('#gsTare', f).value;
    const el = $('#gsPrev', f);
    if (!sum) { el.textContent = 'Waiting for a reading…'; return; }
    if (!sum.present) { el.innerHTML = `The platform reads <b>${gk(sum.gross, 2)} kg</b> — no cylinder on it.`; return; }
    const net = Math.max(0, sum.gross - tare);
    const warn = net > cap + 0.3 ? ' <span class="warn-tx">Check the tare — more gas than the capacity.</span>' : tare < 4 || tare > 25 ? ' <span class="warn-tx">That tare looks unusual.</span>' : '';
    el.innerHTML = `The platform reads <b>${gk(sum.gross, 2)} kg</b> → <b>${gk(Math.min(net, cap), 2)} kg gas</b> (${gpct((Math.min(net, cap) / cap) * 100)}).${warn}`;
  };
  $('#gsType', f).onchange = () => { const p = GCFG.presets[$('#gsType', f).value]; $('#gsCap', f).value = p.capacity; $('#gsTare', f).value = p.tare; $('#gsPrice', f).value = p.price; preview(); };
  ['#gsCap', '#gsTare'].forEach(sel => $(sel, f).addEventListener('input', preview));
  preview();
  f.onsubmit = async e => {
    e.preventDefault();
    const v = { name: $('#gsName', f).value.trim() || c.name, location: $('#gsLoc', f).value.trim(), type: $('#gsType', f).value, capacity: +$('#gsCap', f).value, tare: +$('#gsTare', f).value, price: +$('#gsPrice', f).value };
    const er = $('#gsErr', f);
    if (!(v.capacity > 0 && v.capacity <= 100) || !(v.tare >= 0 && v.tare <= 100) || !(v.price >= 0)) { er.hidden = false; er.textContent = 'Check the capacity, tare and price.'; return; }
    const btn = f.querySelector('button[type="submit"]'); btn.disabled = true;
    try { await GasData.saveSettings(c, v); }
    catch (err) { btn.disabled = false; er.hidden = false; er.textContent = 'Could not save: ' + err.message; return; }
    m.close();
    gasAfterChange(`${v.name} saved`);
  };
}
async function gasSetSize(id, profileId) {
  const c = GCFG.cylinders.find(x => x.id === id), s = gSum(id); if (!c) return;
  $$(`[data-gcyl="${CSS.escape(id)}"]`).forEach(b => (b.disabled = true));
  try {
    await window.Cloud.setSize(c, profileId, s && s.settings.detected ? s.settings.detected.at : null);
    const p = GCFG.cylinderProfiles.find(x => x.id === profileId);
    gasAfterChange(p ? `${c.name} set to ${p.label}` : `${c.name} back to auto-detect`);
  } catch (e) {
    toast('Could not save: ' + e.message);
    $$(`[data-gcyl="${CSS.escape(id)}"]`).forEach(b => (b.disabled = false));
  }
}
function openGasAdd() {
  if (!isAuthed()) { location.hash = '#/gas/manage'; return; }
  const m = openModal(`<form class="modal card" id="gaForm" role="dialog" aria-modal="true" aria-labelledby="gaT" novalidate>
    <div class="modal-head"><span class="dev-ic big gas">${G_ICON.flame}</span><div><h2 id="gaT">Add cylinder</h2><p class="muted">Connect a new weighing platform</p></div>${G_CLOSE}</div>
    <label class="field-row">Name<input type="text" id="gaName" maxlength="60" placeholder="e.g. Platform - 6"></label>
    <label class="field-row">Location<input type="text" id="gaLoc" maxlength="60" placeholder="e.g. Cylinder Bay Area"></label>
    <label class="field-row">Device ID<input type="text" id="gaId" inputmode="numeric" placeholder="e.g. 3603869" required><small class="help">Numeric ID of the platform's data feed</small></label>
    <label class="field-row">Read key<input type="text" id="gaKey" autocomplete="off" spellcheck="false" placeholder="Leave empty if the feed is public"><small class="help">Stored on the server only — never shown on the website</small></label>
    <label class="field-row">Cylinder size<select id="gaType">${gPresetOptions('commercial21')}</select></label>
    <div class="form-error" id="gaErr" hidden></div>
    <div class="modal-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary" type="submit">${ICON.plus} Check &amp; add</button></div>
  </form>`);
  const f = $('#gaForm', m.el);
  $('#gaName', f).focus();
  f.onsubmit = async e => {
    e.preventDefault();
    const er = $('#gaErr', f), id = $('#gaId', f).value.trim();
    if (!/^\d{1,10}$/.test(id)) { er.hidden = false; er.textContent = 'Enter the numeric device ID.'; return; }
    const btn = f.querySelector('button[type="submit"]'); btn.disabled = true; er.hidden = true;
    try {
      const r = await apiFetch('/gas/devices', { method: 'POST', body: { channel_id: id, read_key: $('#gaKey', f).value.trim(), name: $('#gaName', f).value.trim(), location: $('#gaLoc', f).value.trim(), type: $('#gaType', f).value } });
      m.close();
      gasAfterChange(`${r.name} added`);
    } catch (err) { btn.disabled = false; er.hidden = false; er.textContent = err.message; }
  };
}
