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
  'Which devices are offline right now?',
  'What is the current inside and outside temperature of each vessel?',
  'Give me min, max and average of Temp. Inside Vessel for the last 24 hours.',
  'Is any battery low or any signal weak?',
  'Compare Temp_Battery_node_1 and Temp_Battery_node_2.',
  'Summarize the last 7 days for Temp_Battery_node_1.',
  'When was the highest temperature recorded today?',
  'Are any readings outside the alert limits?',
];
const AI_ICON = {
  spark: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8L12 3zM19 15l.9 2.1 2.1.9-2.1.9L19 21l-.9-2.1-2.1-.9 2.1-.9L19 15z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  send: '<svg viewBox="0 0 24 24" width="18" height="18"><path d="M4 12l16-8-6 16-2.5-6.5L4 12z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>',
  tool: '<svg viewBox="0 0 24 24" width="13" height="13"><path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L4 17l3 3 5.2-5.2a4 4 0 0 0 5.3-5.3l-2.5 2.5-2.5-2.5 2.5-2.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  key: '<svg viewBox="0 0 24 24" width="16" height="16"><circle cx="8" cy="15" r="4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M11 12l8-8M16 7l2 2M14 9l2 2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
};

const AI = {
  get key() { try { return localStorage.getItem('vm.groqKey') || ''; } catch (e) { return ''; } },
  set key(v) { try { v ? localStorage.setItem('vm.groqKey', v) : localStorage.removeItem('vm.groqKey'); } catch (e) {} },
  get model() { try { return localStorage.getItem('vm.groqModel') || GROQ_MODELS[0][0]; } catch (e) { return GROQ_MODELS[0][0]; } },
  set model(v) { try { localStorage.setItem('vm.groqModel', v); } catch (e) {} },
  messages: [],   // OpenAI-format conversation (system prompt added per request)
  view: [],       // what is shown: {role:'user'|'assistant'|'error', text, tools:[]}
  busy: false,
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
];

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
  async get_alerts() {
    return {
      active_alerts: activeAlerts().map(a => ({ severity: a.sev === 'crit' ? 'critical' : 'warning', title: a.title, detail: a.desc, since_local: local(a.ts) })),
      limits: { delayed_after_minutes: S.rules.staleMin, offline_after_minutes: S.rules.offlineMin, fields: S.rules.fields },
    };
  },
};

function systemPrompt() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local time';
  return `You are the assistant inside "Kitchen Monitoring", a dashboard that monitors temperature sensors on kitchen cooking vessels.
Each device reports these fields: ${[...new Set(S.devices.flatMap(d => d.fields.map(f => f.name)))].join(', ')}.
Devices: ${S.devices.map(d => d.name).join(', ') || 'none'}.
The current time is ${fmtTime(Date.now())} (${tz}).

Rules:
- Always use the tools to get numbers. Never invent or estimate readings.
- Periods in tools end at each device's latest reading. If a device is offline, say when it last reported.
- Use device and field names exactly as written above, and always include units (°C, %, V, dBm).
- Be concise and practical: lead with the direct answer, then a short bullet list or a small table if helpful.
- RSSI: above -67 dBm is strong, -67 to -80 fair, below -80 weak. Battery below 20 % is low.
- Never say there are no alerts or that everything is normal without calling get_alerts first; mention weak signal and low battery when you see them.
- A temperature of exactly 0.00 °C while the other temperature on the same device is normal almost certainly means a disconnected or faulty probe, not a real reading — call it out as a likely sensor fault.
- Do not mention internal tool names, API keys, channel IDs or the data platform's name.
- If a question is unrelated to the kitchen sensors, answer briefly and steer back to the monitoring data.`;
}

/* ---------------- Groq chat loop ---------------- */
async function groqChat(messages) {
  const r = await fetch(GROQ_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${AI.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: AI.model, temperature: 0.2, max_tokens: 1200,
      messages: [{ role: 'system', content: systemPrompt() }, ...messages],
      tools: TOOL_DEFS.map(t => ({ type: 'function', function: t })), tool_choice: 'auto',
    }),
  });
  if (!r.ok) {
    let msg = `HTTP ${r.status}`;
    try { msg = (await r.json()).error?.message || msg; } catch (e) {}
    if (r.status === 401) msg = 'The Groq API key was rejected. Check it in the assistant settings.';
    if (r.status === 429) msg = 'Groq rate limit reached. Wait a moment and try again.';
    throw new Error(msg);
  }
  return (await r.json()).choices[0].message;
}

async function askAssistant(question) {
  if (AI.busy || !question.trim()) return;
  if (!AI.key) { toast('Add your Groq API key first'); return; }
  AI.busy = true;
  AI.messages.push({ role: 'user', content: question });
  AI.view.push({ role: 'user', text: question });
  const turn = { role: 'assistant', text: '', tools: [], pending: true };
  AI.view.push(turn);
  paintChat();
  try {
    for (let step = 0; step < 6; step++) {
      const msg = await groqChat(AI.messages);
      if (msg.tool_calls && msg.tool_calls.length) {
        AI.messages.push({ role: 'assistant', content: msg.content || '', tool_calls: msg.tool_calls });
        for (const tc of msg.tool_calls) {
          let args = {}; try { args = JSON.parse(tc.function.arguments || '{}'); } catch (e) {}
          turn.tools.push(toolLabel(tc.function.name, args)); paintChat();
          let result;
          try { result = TOOLS[tc.function.name] ? await TOOLS[tc.function.name](args) : { error: 'Unknown tool' }; }
          catch (e) { result = { error: e.message }; }
          AI.messages.push({ role: 'tool', tool_call_id: tc.id, content: JSON.stringify(result).slice(0, 12000) });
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
    AI.messages.pop(); // drop the unanswered user turn so the conversation stays valid
  }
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
  const hasKey = !!AI.key;
  const html = `
  <div class="page-head">
    <div class="dev-title"><span class="dev-ic big ai-ic">${AI_ICON.spark}</span><div><h1>Assistant</h1><div class="sub">Ask anything about your kitchen sensors — answers use live data</div></div></div>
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
        <ul><li>Device status and latest values</li><li>Min, max and average over any period</li><li>Readings over time</li><li>Device comparison</li><li>Active alerts and limits</li></ul>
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
    const body = m.role === 'error' ? `<div class="ai-err">${esc(m.text)}</div>` : m.pending ? `<div class="ai-typing"><i></i><i></i><i></i></div>` : `<div class="ai-md">${md(m.text)}</div>`;
    return `<div class="ai-row"><span class="ai-avatar">${AI_ICON.spark}</span><div class="ai-bubble">${tools}${body}</div></div>`;
  }).join('');
  box.scrollTop = box.scrollHeight;
  const send = document.getElementById('aiSend'); if (send) send.disabled = AI.busy || !AI.key;
}
