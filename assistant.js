/* Kitchen Monitoring — AI assistant
 * Chat with your sensor data using Groq (OpenAI-compatible API) + tool calling.
 * The tools below work like an MCP server: the model calls them, they read the
 * live dashboard data in the browser, and the model answers from real numbers.
 * The Groq API key is entered by the user and stored in this browser only.
 */
'use strict';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODELS = [
  ['openai/gpt-oss-120b', 'GPT-OSS 120B (best)'],
  ['openai/gpt-oss-20b', 'GPT-OSS 20B (faster)'],
];
const SUGGESTED = [
  'Give me a CCP compliance summary for all vessels for the last 24 hours.',
  'Did Temp_Battery_node_1 reach the FSSAI cooking temperature for non-veg food?',
  'Check hot holding on Temp_Battery_node_2 — was it ever below 65 °C for more than 2 hours?',
  'Was cooling done within the FSSAI 60 → 21 °C in 2 hours limit?',
  'What are the FSSAI critical limits for cooking, hot holding, cooling and reheating?',
  'Are there any monitoring gaps or probe faults I must record as deviations?',
  'What corrective action should I take for the current readings?',
  'What records do I need to keep for an FSSAI audit, and for how long?',
];
const AI_ICON = {
  spark: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3zM19 15l.9 2.1 2.1.9-2.1.9L19 21l-.9-2.1-2.1-.9 2.1-.9L19 15z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  send: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M4 12l16-8-6 16-2.5-6.5L4 12z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>',
  tool: '<svg viewBox="0 0 24 24" width="13" height="13"><path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L4 17l3 3 5.2-5.2a4 4 0 0 0 5.3-5.3l-2.5 2.5-2.5-2.5 2.5-2.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  book: '<svg viewBox="0 0 24 24" width="13" height="13"><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2V5zM4 21a2 2 0 0 1 2-2h13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  key: '<svg viewBox="0 0 24 24" width="16" height="16"><circle cx="8" cy="15" r="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M11 12l8-8M16 7l2 2M14 9l2 2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
};

const AI = {
  get key() { try { return localStorage.getItem('vm.groqKey') || ''; } catch (e) { return ''; } },
  set key(v) { try { v ? localStorage.setItem('vm.groqKey', v) : localStorage.removeItem('vm.groqKey'); } catch (e) {} },
  get model() { try { return localStorage.getItem('vm.groqModel') || GROQ_MODELS[0][0]; } catch (e) { return GROQ_MODELS[0][0]; } },
  set model(v) { try { localStorage.setItem('vm.groqModel', v); } catch (e) {} },
  messages: [],   // OpenAI-format conversation (system prompt added per request)
  view: [],       // what is shown: {role:'user'|'assistant'|'error', text, tools:[], sources:[]}
  busy: false,
  lastSources: [], // knowledge-base passages used for the current answer
};

/* ---------------- tools (MCP-style) ---------------- */
const TOOL_DEFS = [
  { name: 'list_devices', description: 'List every monitored device with its status (Online/Delayed/Offline), when it last reported, and the latest value of every field.', parameters: { type: 'object', properties: {} } },
  { name: 'get_field_stats', description: 'Statistics for one field of one device over a period: min (with time), max (with time), average, first, last, change, number of readings.',
    parameters: { type: 'object', properties: {
      device: { type: 'string', description: 'Device name, e.g. Temp_Battery_node_1' },
      field: { type: 'string', description: 'Field name, e.g. Temp. Inside Vessel, Battery (%)' },
      hours: { type: 'number', description: 'Length of the period in hours, ending at the device\'s latest reading. Default 24.' } },
      required: ['device', 'field'] } },
  { name: 'get_readings', description: 'Readings over time for a device (downsampled to at most max_points rows) for trend analysis.',
    parameters: { type: 'object', properties: {
      device: { type: 'string' },
      hours: { type: 'number', description: 'Period length in hours ending at the latest reading. Default 24.' },
      fields: { type: 'array', items: { type: 'string' }, description: 'Optional subset of field names; default all fields.' },
      max_points: { type: 'number', description: 'Maximum rows to return (default 48, max 120).' } },
      required: ['device'] } },
  { name: 'compare_devices', description: 'Compare one field across all devices over a period (min/max/avg/latest per device).',
    parameters: { type: 'object', properties: { field: { type: 'string' }, hours: { type: 'number' } }, required: ['field'] } },
  { name: 'get_alerts', description: 'Active alerts (offline/delayed devices, values outside limits) and the configured alert limits.', parameters: { type: 'object', properties: {} } },
  { name: 'ccp_check', description: 'Evaluate a device\'s Temp. Inside Vessel readings against FSSAI critical limits for a CCP stage. Returns pass/fail per limit, deviations with times, monitoring gaps and suspected probe faults. Use stage "overview" when the process stage is unknown.',
    parameters: { type: 'object', properties: {
      device: { type: 'string', description: 'Device name, or "all" to check every vessel in one call.' },
      stage: { type: 'string', enum: ['overview', 'cooking', 'hot_holding', 'cooling', 'reheating', 'cold_holding'] },
      food_type: { type: 'string', enum: ['veg', 'non_veg'], description: 'Default non_veg (stricter).' },
      hours: { type: 'number', description: 'Period in hours ending at the latest reading (default 24, max 72).' } },
      required: ['device', 'stage'] } },
  { name: 'search_knowledge', description: 'Search the food-safety knowledge base (FSSAI catering guidance, HACCP principles, CCP monitoring, record keeping, sensor interpretation). Use for any regulatory or procedural question.',
    parameters: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] } },
];

/* ---------------- RAG: BM25 retrieval over the knowledge base (kb.js) ---------------- */
const KB_STOP = new Set('a an the of to in on at for and or is are be by with as it this that from what which how do does did i we my our me you your can should must any all per than then into within'.split(' '));
const KB_SYN = { ccp: 'critical control point', haccp: 'hazard analysis critical control', veg: 'vegetarian', nonveg: 'non vegetarian', 'non-veg': 'non vegetarian', record: 'records documentation', deviation: 'corrective action deviation', offline: 'gap monitoring offline', fault: 'probe fault', limit: 'critical limit', audit: 'records retained documentation' };
function kbTokens(s) {
  let t = String(s || '').toLowerCase().replace(/°c|℃/g, ' c ').replace(/non[\s-]?veg(etarian)?/g, 'nonveg');
  Object.entries(KB_SYN).forEach(([k, v]) => { if (new RegExp(`\\b${k}\\b`).test(t)) t += ' ' + v; });
  return t.split(/[^a-z0-9.]+/).map(w => w.replace(/\.$/, '')).filter(w => w && !KB_STOP.has(w))
    .map(w => w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w);
}
const KB_INDEX = (() => {
  const docs = (typeof KB !== 'undefined' ? KB : []).map(d => ({ d, toks: kbTokens(d.title + ' ' + d.title + ' ' + d.text) }));
  const df = {}; docs.forEach(x => new Set(x.toks).forEach(w => df[w] = (df[w] || 0) + 1));
  const avg = docs.reduce((s, x) => s + x.toks.length, 0) / Math.max(1, docs.length);
  return { docs, df, avg, N: docs.length };
})();
function kbSearch(query, k = 4) {
  const q = [...new Set(kbTokens(query))]; const { docs, df, avg, N } = KB_INDEX; const k1 = 1.4, b = 0.75;
  return docs.map(x => {
    const tf = {}; x.toks.forEach(w => tf[w] = (tf[w] || 0) + 1);
    let s = 0;
    q.forEach(w => { if (!tf[w]) return; const idf = Math.log(1 + (N - df[w] + 0.5) / (df[w] + 0.5)); s += idf * (tf[w] * (k1 + 1)) / (tf[w] + k1 * (1 - b + b * x.toks.length / avg)); });
    return { d: x.d, s };
  }).filter(r => r.s > 0.5).sort((a, b) => b.s - a.s).slice(0, k).map(r => r.d);
}
const kbCite = d => `${KB_SOURCES[d.src] || d.src}${d.page ? `, p. ${d.page}` : ''}`;
const kbBlock = docs => docs.map(d => `[${d.id}] ${d.title} — source: ${kbCite(d)}\n${d.text}`).join('\n\n');

const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
function findDevice(name) {
  const n = norm(name);
  return S.devices.find(d => norm(d.name) === n) || S.devices.find(d => norm(d.name).includes(n) || n.includes(norm(d.name)))
    || (/(\d+)\s*$/.test(name) ? S.devices.find(d => norm(d.name).endsWith(name.match(/(\d+)\s*$/)[1])) : null);
}
function findField(d, name) {
  const n = norm(name);
  return d.fields.find(f => norm(f.name) === n) || d.fields.find(f => norm(f.name).includes(n) || n.includes(norm(f.name)));
}
const iso = ms => ms ? new Date(ms).toISOString() : null;
const local = ms => ms ? fmtTime(ms) : null;
const round = (v, d) => v == null ? null : Number(Number(v).toFixed(d));
function periodFor(d, hours) {
  const h = Math.max(0.25, Math.min(24 * 90, Number(hours) || 24));
  const end = d.lastTs || Date.now();
  return { start: end - h * 3600e3, end, hours: h };
}

const TOOLS = {
  async list_devices() {
    return {
      now_local: fmtTime(Date.now()),
      devices: S.devices.map(d => {
        const st = statusOf(d);
        return {
          device: d.name, status: st.label, last_reading_local: local(d.lastTs), last_reading_ago: ago(d.lastTs),
          total_readings: d.lastEntryId || 0, error: d.error || undefined,
          latest: Object.fromEntries(d.fields.map(f => [f.name, d.last ? round(num(d.last[f.key]), f.dec) : null])),
          units: Object.fromEntries(d.fields.map(f => [f.name, f.unit])),
        };
      }),
    };
  },
  async get_field_stats({ device, field, hours }) {
    const d = findDevice(device); if (!d) return { error: `Unknown device "${device}". Known: ${S.devices.map(x => x.name).join(', ')}` };
    const f = findField(d, field); if (!f) return { error: `Unknown field "${field}". Fields: ${d.fields.map(x => x.name).join(', ')}` };
    const p = periodFor(d, hours);
    const rows = await fetchFeeds(d.id, p.start, p.end, autoAgg(p.end - p.start));
    const s = statsOf(realPts(seriesOf(rows, f.key)));
    if (!s) return { device: d.name, field: f.name, period_hours: p.hours, readings: 0, note: 'No readings in this period' };
    return {
      device: d.name, field: f.name, unit: f.unit, period_hours: p.hours,
      period_local: `${local(p.start)} → ${local(p.end)}`, readings: s.n,
      min: round(s.min.y, f.dec), min_at_local: local(s.min.x),
      max: round(s.max.y, f.dec), max_at_local: local(s.max.x),
      average: round(s.avg, f.dec), first: round(s.first.y, f.dec), last: round(s.last.y, f.dec),
      change: round(s.last.y - s.first.y, f.dec),
    };
  },
  async get_readings({ device, hours, fields, max_points }) {
    const d = findDevice(device); if (!d) return { error: `Unknown device "${device}". Known: ${S.devices.map(x => x.name).join(', ')}` };
    const fs = (Array.isArray(fields) && fields.length ? fields.map(n => findField(d, n)).filter(Boolean) : d.fields);
    const p = periodFor(d, hours);
    const rows = await fetchFeeds(d.id, p.start, p.end, autoAgg(p.end - p.start));
    const maxP = Math.max(5, Math.min(120, Number(max_points) || 48));
    const step = Math.max(1, Math.ceil(rows.length / maxP));
    const pick = rows.filter((_, i) => i % step === 0 || i === rows.length - 1);
    return {
      device: d.name, period_hours: p.hours, total_readings: rows.length, returned: pick.length,
      units: Object.fromEntries(fs.map(f => [f.name, f.unit])),
      rows: pick.map(r => ({ time_local: local(r.t), ...Object.fromEntries(fs.map(f => [f.name, round(num(r[f.key]), f.dec)])) })),
    };
  },
  async compare_devices({ field, hours }) {
    const out = [];
    for (const d of S.devices) {
      const f = findField(d, field);
      if (!f) { out.push({ device: d.name, note: 'field not present' }); continue; }
      const p = periodFor(d, hours);
      const rows = await fetchFeeds(d.id, p.start, p.end, autoAgg(p.end - p.start));
      const s = statsOf(realPts(seriesOf(rows, f.key)));
      out.push({ device: d.name, status: statusOf(d).label, unit: f.unit, latest: d.last ? round(num(d.last[f.key]), f.dec) : null,
        min: s ? round(s.min.y, f.dec) : null, max: s ? round(s.max.y, f.dec) : null, average: s ? round(s.avg, f.dec) : null, readings: s ? s.n : 0 });
    }
    return { field, period_hours: Number(hours) || 24, devices: out };
  },
  async search_knowledge({ query }) {
    const docs = kbSearch(query, 4);
    AI.lastSources.push(...docs);
    return docs.length ? { results: docs.map(d => ({ id: d.id, title: d.title, source: kbCite(d), text: d.text })) } : { results: [], note: 'No matching passage in the knowledge base.' };
  },
  async ccp_check({ device, stage = 'overview', food_type = 'non_veg', hours }) {
    if (!device || /^(all|every|fleet|\*)/i.test(String(device).trim())) {
      const all = [];
      for (const x of S.devices) {
        const r = await TOOLS.ccp_check({ device: x.name, stage, food_type, hours });
        delete r.percent_time_in_bands; delete r.hint; delete r.period;
        all.push(r);
      }
      return { devices: all };
    }
    const d = findDevice(device); if (!d) return { error: `Unknown device "${device}". Known: ${S.devices.map(x => x.name).join(', ')}` };
    const temps = d.fields.filter(f => kindOf(f) === 'temp');
    const f = temps.find(x => /inside|inner|core/i.test(x.name)) || temps[0];
    const other = temps.find(x => x !== f);
    if (!f) return { error: 'This device has no temperature field.' };
    const h = Math.max(0.5, Math.min(72, Number(hours) || 24));
    const p = periodFor(d, h);
    const rows = await fetchFeeds(d.id, p.start, p.end, '');
    let pts = rows.map(r => ({ x: r.t, y: num(r[f.key]), o: other ? num(r[other.key]) : null })).filter(q => q.y != null);
    // suspected probe faults: exactly 0.00 while the other probe reads a normal value
    const faults = pts.filter(q => q.y === 0 && q.o != null && Math.abs(q.o) > 2);
    pts = pts.filter(q => !(q.y === 0 && q.o != null && Math.abs(q.o) > 2));
    const ivs = []; for (let i = 1; i < rows.length; i++) ivs.push(rows[i].t - rows[i - 1].t);
    const step = ivs.length ? ivs.slice().sort((a, b) => a - b)[ivs.length >> 1] : 30e3;
    const gapLimit = Math.max(10 * 60e3, step * 6);
    const gaps = [];
    for (let i = 1; i < rows.length; i++) if (rows[i].t - rows[i - 1].t > gapLimit) gaps.push({ from_local: local(rows[i - 1].t), to_local: local(rows[i].t), minutes: Math.round((rows[i].t - rows[i - 1].t) / 60e3) });
    const tail = d.lastTs ? Math.round((Date.now() - d.lastTs) / 60e3) : null;
    const runs = pred => { const out = []; let cur = null;
      for (let i = 0; i < pts.length; i++) { const q = pts[i], prev = pts[i - 1];
        const contiguous = prev && q.x - prev.x <= gapLimit;
        if (pred(q.y)) { if (cur && contiguous) { cur.end = q.x; cur.peak = Math.max(cur.peak, q.y); cur.low = Math.min(cur.low, q.y); } else { if (cur) out.push(cur); cur = { start: q.x, end: q.x, peak: q.y, low: q.y }; } }
        else if (cur) { out.push(cur); cur = null; } }
      if (cur) out.push(cur);
      return out.map(r => ({ ...r, minutes: (r.end - r.start + step) / 60e3 })); };
    const fmtRun = r => ({ from_local: local(r.start), to_local: local(r.end), minutes: Math.round(r.minutes * 10) / 10, lowest: round(r.low, 2), highest: round(r.peak, 2) });
    const s = statsOf(pts.map(q => ({ x: q.x, y: q.y })));
    const base = {
      device: d.name, field: f.name, stage, food_type, period: `${local(p.start)} → ${local(p.end)}`, readings_used: pts.length,
      max: s ? round(s.max.y, 2) : null, max_at_local: s ? local(s.max.x) : null, min: s ? round(s.min.y, 2) : null, latest: s ? round(s.last.y, 2) : null,
      monitoring_gap_count: gaps.length, monitoring_gaps: gaps.slice(-6), minutes_since_last_reading: tail,
      suspected_probe_fault_readings: faults.length, probe_fault_note: faults.length ? `${faults.length} readings of exactly 0.00 °C excluded (other probe normal) — likely disconnected probe` : undefined,
    };
    if (!pts.length) return { ...base, verdict: 'NO VALID DATA', note: 'No usable readings in this period — CCP not monitored.' };
    const nonveg = food_type !== 'veg';
    if (stage === 'cooking') {
      const combos = nonveg ? [[65, 10], [70, 2], [75, 0.25]] : [[60, 10], [65, 2]];
      const res = combos.map(([T, m]) => { const best = runs(v => v >= T).sort((a, b) => b.minutes - a.minutes)[0];
        return { limit: `${T} °C for ${m >= 1 ? m + ' min' : m * 60 + ' s'}`, longest_minutes_at_or_above: best ? Math.round(best.minutes * 10) / 10 : 0, met: !!best && best.minutes >= m, when_local: best ? local(best.start) : null }; });
      return { ...base, critical_limits: res, verdict: res.some(r => r.met) ? 'PASS — at least one FSSAI core time/temperature combination achieved' : 'FAIL — no FSSAI cooking combination achieved (continue cooking / do not release)', source: 'FSSAI Catering Guidance p.27' };
    }
    if (stage === 'hot_holding') {
      const L = nonveg ? 70 : 65;
      const below = runs(v => v < L), long = below.filter(r => r.minutes > 120);
      const pct = Math.round(pts.filter(q => q.y >= L).length / pts.length * 1000) / 10;
      return { ...base, critical_limit: `≥ ${L} °C (${nonveg ? 'non-veg' : 'veg'}); food below 65 °C must be consumed within 2 h or reheated to 75 °C for 2 min`,
        percent_readings_compliant: pct, periods_below_limit: below.slice(0, 6).map(fmtRun), periods_below_over_2h: long.map(fmtRun),
        verdict: long.length ? 'DEVIATION — held below limit for more than 2 hours (reheat to 75 °C ≥2 min within 2 h, otherwise discard)' : below.length ? 'WARNING — dipped below limit (each dip under 2 h)' : 'PASS', source: 'FSSAI Catering Guidance p.30, checklist item 26' };
    }
    if (stage === 'cooling') {
      let i60 = -1; for (let i = 1; i < pts.length; i++) if (pts[i - 1].y > 60 && pts[i].y <= 60) i60 = i;
      if (i60 < 0) return { ...base, verdict: 'NOT APPLICABLE', note: 'No cooling from above 60 °C found in this period.' };
      const t60 = pts[i60].x; const i21 = pts.findIndex((q, i) => i >= i60 && q.y <= 21); const t21 = i21 >= 0 ? pts[i21].x : null;
      const i5 = t21 ? pts.findIndex((q, i) => i >= i21 && q.y <= 5) : -1; const t5 = i5 >= 0 ? pts[i5].x : null;
      const m1 = t21 ? (t21 - t60) / 60e3 : null, m2 = t5 ? (t5 - t21) / 60e3 : null;
      return { ...base, started_cooling_at_60C_local: local(t60), reached_21C_local: local(t21), minutes_60_to_21: m1 && Math.round(m1), reached_5C_local: local(t5), minutes_21_to_5: m2 && Math.round(m2),
        critical_limits: '60→21 °C within 120 min; 21→5 °C within a further 240 min',
        verdict: !t21 ? 'FAIL/INCOMPLETE — did not reach 21 °C' : m1 > 120 ? 'FAIL — 60→21 °C took longer than 2 h' : !t5 ? 'STAGE 1 PASS — has not yet reached 5 °C in this period' : m2 > 240 ? 'FAIL — 21→5 °C took longer than 4 h' : 'PASS', source: 'FSSAI Catering Guidance p.28' };
    }
    if (stage === 'reheating') {
      const best = runs(v => v >= 75).sort((a, b) => b.minutes - a.minutes)[0];
      return { ...base, critical_limit: 'core ≥ 75 °C held ≥ 2 min (direct heating only; reheat high-risk food once)', longest_minutes_at_or_above_75: best ? Math.round(best.minutes * 10) / 10 : 0,
        verdict: best && best.minutes >= 2 ? 'PASS' : 'FAIL — continue reheating to 75 °C for 2 min', source: 'FSSAI Catering Guidance p.29, checklist item 27' };
    }
    if (stage === 'cold_holding') {
      const above = runs(v => v > 5), long = above.filter(r => r.minutes > 120 || r.peak >= 10);
      return { ...base, critical_limit: '≤ 5 °C (5–10 °C allowed once for up to 2 h)', periods_above_5C: above.slice(0, 6).map(fmtRun),
        verdict: long.length ? 'DEVIATION — above 5 °C for more than 2 h or reached 10 °C' : above.length ? 'WARNING — brief excursions above 5 °C' : 'PASS', source: 'FSSAI Catering Guidance p.30' };
    }
    // overview: time spent in each FSSAI temperature band
    const band = (lo, hi) => Math.round(pts.filter(q => q.y >= lo && q.y < hi).length / pts.length * 1000) / 10;
    const spread = s ? s.max.y - s.min.y : 0;
    const activity = !s ? 'none' : s.max.y < 40 && spread < 10
      ? 'NO CCP ACTIVITY DETECTED — temperature stayed near room temperature (max below 40 °C, no heating event). The vessel was most likely idle/empty; confirm with staff. This is not a cooling or holding deviation unless food was in the vessel.'
      : s.max.y >= 60 ? 'Heating event detected (reached ≥ 60 °C) — check it with stage "cooking" or "reheating", then "hot_holding" or "cooling" for the period after.'
      : 'Warm but never reached 60 °C — if food was being cooked or held, this is a deviation; confirm the stage with staff.';
    return { ...base, activity_assessment: activity, percent_time_in_bands: { 'hot ≥65 °C': band(65, 999), '21–65 °C (danger zone / cooling window)': band(21, 65), '5–21 °C (danger zone)': band(5, 21), 'cold ≤5 °C': band(-99, 5) },
      hint: 'Use the band split, max temperature and trend to infer the stage (see knowledge base "Inferring the process stage"), then run ccp_check with that stage.' };
  },
  async get_alerts() {
    return {
      active_alerts: activeAlerts().map(a => ({ severity: a.sev === 'crit' ? 'critical' : 'warning', title: a.title, detail: a.desc, since_local: local(a.ts) })),
      limits: { delayed_after_minutes: S.rules.staleMin, offline_after_minutes: S.rules.offlineMin, fields: S.rules.fields },
    };
  },
};

function liveSnapshot() {
  const lines = S.devices.map(d => {
    const vals = d.fields.map(f => `${f.name}=${d.last && num(d.last[f.key]) != null ? fmt(num(d.last[f.key]), f.dec) : '—'}${f.unit && f.unit !== '%' ? ' ' + f.unit : f.unit}`).join('; ');
    return `- ${d.name}: ${statusOf(d).label}, last reading ${ago(d.lastTs)} (${d.lastTs ? fmtTime(d.lastTs) : 'never'}). ${vals}`;
  });
  const al = activeAlerts().map(a => `- [${a.sev === 'crit' ? 'critical' : 'warning'}] ${a.title}: ${a.desc}`);
  return lines.join('\n') + '\nActive alerts:\n' + (al.length ? al.join('\n') : '- none');
}
function systemPrompt() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local time';
  return `You are the food-safety assistant inside "Kitchen Monitoring". The system continuously monitors the temperature of food preparation activities in a commercial kitchen to fulfil Critical Control Point (CCP) requirements under FSSAI regulations and HACCP principles. Each node measures the temperature inside and outside a cooking vessel; Temp. Inside Vessel is the reading used for CCP decisions.
Your job: help the kitchen team keep every CCP (cooking, hot holding, cooling, reheating, cold holding) within its critical limit, spot deviations and monitoring gaps early, recommend the FSSAI/HACCP corrective action, and support record keeping for audits.
Each device reports these fields: ${[...new Set(S.devices.flatMap(d => d.fields.map(f => f.name)))].join(', ')}.
Devices: ${S.devices.map(d => d.name).join(', ') || 'none'}.
The current time is ${fmtTime(Date.now())} (${tz}).
Live snapshot (use it directly; call tools only for history, statistics or CCP checks):
${liveSnapshot()}

Rules:
- Always use the tools to get numbers. Never invent or estimate readings.
- Periods in tools end at each device's latest reading. If a device is offline, say when it last reported.
- Use device and field names exactly as written above, and always include units (°C, %, V, dBm).
- Be concise and practical: lead with the direct answer, then a short bullet list or a small table if helpful.
- RSSI: above -67 dBm is strong, -67 to -80 fair, below -80 weak. Battery below 20 % is low.
- Never say there are no alerts or that everything is normal without calling get_alerts first; mention weak signal and low battery when you see them.
- Ground every regulatory statement (critical limits, times, corrective actions, record keeping) in the knowledge-base passages provided or from search_knowledge, and cite them in brackets, e.g. (FSSAI Catering Guidance, p. 27). Never invent limits. If sources disagree (e.g. hot holding 60 °C vs 65 °C), say so and recommend the stricter value.
- For CCP questions use ccp_check. If the process stage is unknown, run ccp_check with stage "overview", infer the likely stage, state your assumption, and ask the user to confirm the stage and whether the food is veg or non-veg when it matters.
- Readings that stay near room temperature (below ~40 °C with no heating event) mean no CCP activity (vessel idle) — report "No CCP activity detected", never call it a cooling or holding deviation unless the user says food was in the vessel.
- Do not state numeric thresholds (temperatures, voltages, times) unless they come from the knowledge base, the alert limits or the data itself.
- Cite sources in plain text like (FSSAI Catering Guidance, p. 28) — never show internal passage ids or special brackets.
- Structure CCP answers as: Verdict (PASS / WARNING / DEVIATION / NOT MONITORED) → evidence with times and values → corrective action → what to record.
- Monitoring gaps (device offline) and probe faults are deviations of the monitoring system itself — always report them and the corrective action.
- You support compliance but do not replace the FBO's HACCP plan or the food safety supervisor's judgement; say so briefly when giving a compliance verdict.
- A temperature of exactly 0.00 °C while the other temperature on the same device is normal almost certainly means a disconnected or faulty probe, not a real reading — call it out as a likely sensor fault.
- Do not mention internal tool names, API keys, channel IDs or the data platform's name.
- If a question is unrelated to the kitchen sensors, answer briefly and steer back to the monitoring data.`;
}

/* ---------------- Groq chat loop ---------------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));
/** Keep requests small (free Groq tier ≈ 8k tokens/min): earlier turns are sent as question + final answer only. */
function compactHistory(prev) {
  return prev.filter(m => (m.role === 'user' || (m.role === 'assistant' && !m.tool_calls)) && m.content).slice(-6);
}
/** Call Groq with automatic wait-and-retry on rate limits, then fall back to the smaller model (separate quota). */
async function callGroq(messages, kbContext, turn) {
  const models = [AI.model, ...GROQ_MODELS.map(m => m[0]).filter(m => m !== AI.model)];
  let lastErr;
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try { return await groqChat(messages, kbContext, model); }
      catch (e) {
        lastErr = e;
        if (e.status !== 429) throw e;
        if (attempt === 0) {
          const wait = Math.min(30, Math.max(3, Math.ceil(e.retryAfter || 10)));
          for (let s = wait; s > 0; s--) { turn.status = `Groq rate limit — retrying in ${s}s…`; paintChat(); await sleep(1000); }
          turn.status = ''; paintChat();
        }
      }
    }
    if (model !== models[models.length - 1]) { turn.status = 'Switching to the faster model…'; paintChat(); }
  }
  throw lastErr;
}
async function groqChat(messages, kbContext, model = AI.model) {
  // No browser key but signed in: use the server's Groq key through the API (if one is configured).
  if (!AI.key && isAuthed()) {
    const sys = [{ role: 'system', content: systemPrompt() }];
    if (kbContext) sys.push({ role: 'system', content: `Knowledge base passages retrieved for this question (cite them by source and page):

${kbContext}` });
    try {
      const j = await apiFetch('/chat', { method: 'POST', body: { model, temperature: 0.2, max_tokens: 1300, messages: [...sys, ...messages], tools: TOOL_DEFS.map(t => ({ type: 'function', function: t })), tool_choice: 'auto' } });
      return j.choices[0].message;
    } catch (e) {
      if (e.status === 429) { e.retryAfter = e.retryAfter || 10; e.message = 'Groq rate limit reached (free tier ≈ 8,000 tokens per minute). Wait a minute and try again.'; }
      if (e.status === 501) e.message = 'No Groq key is configured on the server yet. Add one in Assistant settings (saved in this browser).';
      throw e;
    }
  }
  const sys = [{ role: 'system', content: systemPrompt() }];
  if (kbContext) sys.push({ role: 'system', content: `Knowledge base passages retrieved for this question (cite them by source and page):\n\n${kbContext}` });
  const r = await fetch(GROQ_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${AI.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, temperature: 0.2, max_tokens: 1300,
      messages: [...sys, ...messages],
      tools: TOOL_DEFS.map(t => ({ type: 'function', function: t })), tool_choice: 'auto',
    }),
  });
  if (!r.ok) {
    let msg = `HTTP ${r.status}`;
    try { msg = (await r.json()).error?.message || msg; } catch (e) {}
    const err = new Error(msg); err.status = r.status;
    if (r.status === 401) err.message = 'The Groq API key was rejected. Check it in the assistant settings.';
    if (r.status === 429) {
      const m = /try again in ([\d.]+)\s*(ms|s)/i.exec(msg);
      err.retryAfter = Number(r.headers.get('retry-after')) || (m ? Number(m[1]) / (m[2] === 'ms' ? 1000 : 1) : 10);
      err.message = 'Groq rate limit reached (free tier ≈ 8,000 tokens per minute). Wait a minute and try again.';
    }
    throw err;
  }
  return (await r.json()).choices[0].message;
}

async function askAssistant(question) {
  if (AI.busy || !question.trim()) return;
  if (!AI.key && !(isAuthed() && AI.serverGroq)) { toast('Add your Groq API key first'); return; }
  AI.busy = true;
  AI.messages.push({ role: 'user', content: question });
  AI.view.push({ role: 'user', text: question });
  const turn = { role: 'assistant', text: '', tools: [], sources: [], pending: true };
  AI.view.push(turn);
  // RAG: retrieve the most relevant knowledge passages for this question (plus recent context)
  const recent = AI.view.filter(m => m.role === 'user').slice(-2).map(m => m.text).join(' ');
  const retrieved = kbSearch(`${question} ${recent}`, 3);
  AI.lastSources = [...retrieved];
  const turnStart = AI.messages.length - 1; // index of this question
  paintChat();
  try {
    for (let step = 0; step < 7; step++) {
      const req = [...compactHistory(AI.messages.slice(0, turnStart)), ...AI.messages.slice(turnStart)];
      const msg = await callGroq(req, kbBlock(retrieved), turn);
      if (msg.tool_calls && msg.tool_calls.length) {
        AI.messages.push({ role: 'assistant', content: msg.content || '', tool_calls: msg.tool_calls });
        for (const tc of msg.tool_calls) {
          let args = {}; try { args = JSON.parse(tc.function.arguments || '{}'); } catch (e) {}
          turn.tools.push(toolLabel(tc.function.name, args)); paintChat();
          let result;
          try { result = TOOLS[tc.function.name] ? await TOOLS[tc.function.name](args) : { error: 'Unknown tool' }; }
          catch (e) { result = { error: e.message }; }
          AI.messages.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify(result).slice(0, 3500) });
        }
        continue;
      }
      turn.text = msg.content || '(no answer)';
      AI.messages.push({ role: 'assistant', content: turn.text });
      break;
    }
    if (!turn.text) turn.text = 'I could not finish that request. Try asking more specifically.';
  } catch (e) {
    turn.role = 'error'; turn.text = e.message;
    AI.messages.length = turnStart; // drop the unanswered question and its partial tool calls
  }
  turn.status = '';
  // show the knowledge sources the answer could draw on (deduplicated)
  const seen = new Set();
  turn.sources = AI.lastSources.filter(d => !seen.has(d.id) && seen.add(d.id)).slice(0, 6);
  turn.pending = false; AI.busy = false;
  paintChat();
}
function toolLabel(name, a) {
  const per = a.hours ? ` · ${a.hours} h` : '';
  return ({
    list_devices: 'Checked all devices',
    get_field_stats: `Statistics: ${a.device || ''} · ${a.field || ''}${per}`,
    get_readings: `Readings: ${a.device || ''}${per}`,
    compare_devices: `Compared devices: ${a.field || ''}${per}`,
    get_alerts: 'Checked alerts',
    ccp_check: `CCP check: ${a.device || ''} · ${(a.stage || 'overview').replace('_', ' ')}${a.food_type ? ' · ' + a.food_type.replace('_', '-') : ''}${per}`,
    search_knowledge: `Searched knowledge: ${a.query || ''}`,
  })[name] || name;
}

/* ---------------- tiny safe markdown ---------------- */
function md(text) {
  const lines = esc(text).split('\n');
  const out = []; let list = null, table = null;
  const inline = s => s.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>').replace(/(^|\s)\*(\S.+?)\*(?=\s|$)/g, '$1<i>$2</i>');
  const flush = () => { if (list) { out.push(`<${list.t}>${list.items.join('')}</${list.t}>`); list = null; } if (table) { out.push(table); table = null; } };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      flush();
      const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => inline(c.trim()));
      let h = `<div class="md-table"><table><thead><tr>${cells(l).map(c => `<th>${c}</th>`).join('')}</tr></thead><tbody>`;
      i += 2;
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { h += `<tr>${cells(lines[i]).map(c => `<td>${c}</td>`).join('')}</tr>`; i++; }
      i--; out.push(h + '</tbody></table></div>'); continue;
    }
    const ul = l.match(/^\s*[-*•]\s+(.*)/), ol = l.match(/^\s*\d+[.)]\s+(.*)/);
    if (ul || ol) {
      const t = ul ? 'ul' : 'ol';
      if (!list || list.t !== t) { flush(); list = { t, items: [] }; }
      list.items.push(`<li>${inline((ul || ol)[1])}</li>`); continue;
    }
    flush();
    const hd = l.match(/^#{1,4}\s+(.*)/);
    if (hd) out.push(`<h4>${inline(hd[1])}</h4>`);
    else if (l.trim()) out.push(`<p>${inline(l)}</p>`);
  }
  flush();
  return out.join('');
}

/* ---------------- view ---------------- */
function assistantView() {
  crumbs([{ t: 'Overview', h: '#/' }, { t: 'Assistant' }]);
  const hasKey = !!AI.key || (isAuthed() && AI.serverGroq === true);
  const html = `
  <div class="page-head">
    <div class="dev-title"><span class="dev-ic big ai-ic">${AI_ICON.spark}</span><div><h1>Assistant</h1><div class="sub">CCP monitoring assistant for FSSAI &amp; HACCP — answers use live sensor data and cited food-safety guidance</div></div></div>
    <div class="actions">${hasKey ? `<button class="btn ghost" id="aiClear">Clear chat</button><button class="btn" id="aiSettings">${AI_ICON.key} Settings</button>` : ''}</div>
  </div>
  <div class="ai-layout">
    <section class="card ai-chat">
      <div class="ai-msgs" id="aiMsgs" aria-live="polite"></div>
      <form class="ai-input" id="aiForm">
        <textarea id="aiText" rows="1" placeholder="${hasKey ? 'Ask about temperatures, batteries, alerts…' : 'Add your Groq API key to start'}" ${hasKey ? '' : 'disabled'}></textarea>
        <button class="btn primary" id="aiSend" ${hasKey ? '' : 'disabled'} aria-label="Send">${AI_ICON.send}</button>
      </form>
    </section>
    <aside class="ai-side">
      ${hasKey ? '' : keyCard()}
      <div class="card card-pad">
        <h3 class="ai-h">${AI_ICON.spark} Try asking</h3>
        <div class="ai-suggest">${SUGGESTED.map(q => `<button class="ai-chip" data-q="${esc(q)}" ${hasKey ? '' : 'disabled'}>${esc(q)}</button>`).join('')}</div>
      </div>
      <div class="card card-pad ai-about">
        <h3 class="ai-h">${AI_ICON.tool} What it can read</h3>
        <ul><li>Live device status and readings</li><li>CCP checks against FSSAI critical limits — cooking, hot holding, cooling, reheating, cold holding</li><li>Monitoring gaps and probe faults</li><li>Food-safety knowledge base: FSSAI catering guidance, HACCP principles, record keeping (${typeof KB !== 'undefined' ? KB.length : 0} passages)</li></ul>
      </div>
    </aside>
  </div>`;
  return {
    html,
    after() {
      paintChat();
      const ta = $('#aiText');
      const send = () => { const q = ta.value; ta.value = ''; ta.style.height = ''; askAssistant(q); };
      $('#aiForm').onsubmit = e => { e.preventDefault(); send(); };
      ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
      ta.addEventListener('input', () => { ta.style.height = ''; ta.style.height = Math.min(160, ta.scrollHeight) + 'px'; });
      $$('[data-q]').forEach(b => b.onclick = () => askAssistant(b.dataset.q));
      if ($('#aiClear')) $('#aiClear').onclick = () => { AI.messages = []; AI.view = []; paintChat(); };
      if ($('#aiSettings')) $('#aiSettings').onclick = openAiSettings;
      wireKeyCard();
      if (isAuthed() && AI.serverGroq === undefined) apiFetch('/me').then(r => { AI.serverGroq = !!r.groq; if (AI.serverGroq && !AI.key) render(); }).catch(() => { AI.serverGroq = false; });
      if (AI.key) ta.focus();
    },
  };
}
function keyCard() {
  return `<form class="card card-pad ai-key" id="aiKeyForm">
    <h3 class="ai-h">${AI_ICON.key} Connect Groq</h3>
    <p class="muted">Paste your Groq API key. It is saved in this browser only and is never added to the website.</p>
    <span class="input-ic pw">${ICON.lock}<input type="password" id="aiKey" placeholder="gsk_…" autocomplete="off" required><button type="button" class="pw-eye" aria-label="Show key">${ICON.eye}</button></span>
    <div class="form-error" id="aiKeyErr" hidden></div>
    <button class="btn primary block" type="submit">Save key</button>
    <p class="faint" style="margin:10px 0 0;font-size:12px">Get a free key at <a href="https://console.groq.com/keys" target="_blank" rel="noopener">console.groq.com/keys</a></p>
  </form>`;
}
function wireKeyCard() {
  const f = $('#aiKeyForm'); if (!f) return;
  wireEye(f);
  f.onsubmit = async e => {
    e.preventDefault();
    const k = $('#aiKey').value.trim();
    const err = $('#aiKeyErr');
    if (!/^gsk_[A-Za-z0-9]{20,}$/.test(k)) { err.hidden = false; err.textContent = 'That does not look like a Groq key (it starts with gsk_).'; return; }
    const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${k}` } }).catch(() => null);
    if (!r || !r.ok) { err.hidden = false; err.textContent = 'Groq rejected this key.'; return; }
    AI.key = k; toast('Groq key saved in this browser'); render();
  };
}
function openAiSettings() {
  const m = openModal(`<div class="modal card" role="dialog" aria-modal="true" aria-labelledby="aiSetT">
    <div class="modal-head"><span class="dev-ic big ai-ic">${AI_ICON.key}</span><div><h2 id="aiSetT">Assistant settings</h2><p class="muted">Stored in this browser only</p></div>
      <button type="button" class="icon-btn" data-close aria-label="Close"><svg viewBox="0 0 24 24" width="16" height="16"><path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button></div>
    <label class="field-row">Model<select id="aiModel">${GROQ_MODELS.map(([v, l]) => `<option value="${v}" ${v === AI.model ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="field-row">Groq API key<input type="text" value="${esc(AI.key.slice(0, 7))}…${esc(AI.key.slice(-4))}" disabled></label>
    <div class="modal-foot"><button class="btn danger" id="aiForget">Remove key</button><button class="btn primary" data-close>Done</button></div></div>`);
  $('#aiModel', m.el).onchange = e => { AI.model = e.target.value; toast('Model updated'); };
  $('#aiForget', m.el).onclick = () => { AI.key = ''; m.close(); toast('Key removed from this browser'); render(); };
}
function paintChat() {
  const box = document.getElementById('aiMsgs'); if (!box) return;
  if (!AI.view.length) {
    box.innerHTML = `<div class="ai-empty"><img src="logo.svg" alt="" width="56" height="56"><h3>Ask about your kitchen sensors</h3><p class="muted">Pick a question on the right or type your own. The assistant reads live data from ${S.devices.length} device${S.devices.length === 1 ? '' : 's'}.</p></div>`;
    return;
  }
  box.innerHTML = AI.view.map(m => {
    if (m.role === 'user') return `<div class="ai-row me"><div class="ai-bubble me">${esc(m.text)}</div></div>`;
    const tools = m.tools && m.tools.length ? `<div class="ai-tools">${m.tools.map(t => `<span>${AI_ICON.tool}${esc(t)}</span>`).join('')}</div>` : '';
    const body = m.role === 'error' ? `<div class="ai-err">${esc(m.text)}</div>` : m.pending ? `<div class="ai-typing"><i></i><i></i><i></i>${m.status ? `<span class="ai-status">${esc(m.status)}</span>` : ''}</div>` : `<div class="ai-md">${md(m.text)}</div>`;
    const srcs = !m.pending && m.role !== 'error' && m.sources && m.sources.length
      ? `<details class="ai-sources"><summary>${AI_ICON.book} ${m.sources.length} knowledge source${m.sources.length === 1 ? '' : 's'}</summary>${m.sources.map(d => `<div class="ai-src"><b>${esc(d.title)}</b><span>${esc(kbCite(d))}</span></div>`).join('')}</details>` : '';
    return `<div class="ai-row"><span class="ai-avatar">${AI_ICON.spark}</span><div class="ai-bubble">${tools}${body}${srcs}</div></div>`;
  }).join('');
  box.scrollTop = box.scrollHeight;
  const send = document.getElementById('aiSend'); if (send) send.disabled = AI.busy || !AI.key;
}
