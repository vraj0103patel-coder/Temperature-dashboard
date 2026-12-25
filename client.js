/* Kitchen Monitoring — client portal views (loaded only by client.html).
 * Read-only, temperatures only: no alerts, no AI assistant, no device management.
 * Design: Google Stitch "Client Overview" screen (research/stitch/client-preview.png).
 */
'use strict';

const C_ICON = {
  shield: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M12 3l8 3v6c0 5-3.5 8.5-8 9-4.5-.5-8-4-8-9V6l8-3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M8.5 12.2l2.4 2.4 4.6-5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M5 12h14M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  readings: '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M4 19h16M6 16l4-5 3 3 5-7" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

function renderClientNav(route) {
  const devLinks = S.devices.map(d => {
    const active = route.page === 'device' && route.id === d.id;
    return `<a href="#/device/${d.id}" class="${active ? 'active' : ''}" title="${esc(d.name)} — updated ${ago(d.lastTs)}"><span class="dot neutral"></span><span class="grow">${esc(d.name)}</span></a>`;
  }).join('');
  $('#nav').innerHTML = moduleSwitch(route) + `
    <a href="#/" class="${route.page === 'overview' ? 'active' : ''}">${ICON.grid}<span class="grow">Overview</span></a>
    <div class="nav-label">Vessels (${S.devices.length})</div>
    ${devLinks || `<div class="faint" style="padding:6px 12px;font-size:12.5px">${S.loaded ? 'No vessels' : 'Loading…'}</div>`}`;
  $('#sidebarFoot').innerHTML = signOutHtml() + `<span>${ICON.clock}</span><span>Updates every 30 s${S.lastCheck ? `<br><small>Checked ${new Date(S.lastCheck).toLocaleTimeString()}</small>` : ''}</span>`;
}

function clientCard(d, rows) {
  if (d.error) return `<div class="card dcard"><div class="head"><div class="dev-title"><span class="dev-ic">${ICON.pot}</span><div><h3>${esc(d.name)}</h3></div></div></div><div class="empty">Data temporarily unavailable</div></div>`;
  const temps = d.fields;
  const val = f => d.last ? num(d.last[f.key]) : null;
  const readout = f => {
    const s = statsOf(realPts(seriesOf(rows || [], f.key)));
    const cool = /outside|outer|ambient/i.test(f.name);
    return `<div class="c-read ${cool ? 'cool' : 'warm'}">
      <div class="c-read-head"><span>${esc(f.name)}</span><i></i></div>
      <div class="c-read-val">${val(f) == null ? '—' : fmt(val(f), f.dec)}<span>${esc(f.unit)}</span></div>
      <div class="c-read-mm">${val(f) == null && d.last ? 'Reading unavailable' : s ? `Min ${fmt(s.min.y, f.dec)} ${esc(f.unit)} · Max ${fmt(s.max.y, f.dec)} ${esc(f.unit)}` : 'No readings in this period'}</div>
    </div>`;
  };
  // inside first (the CCP reading), then outside
  const ordered = temps.slice().sort((a, b) => (/inside|inner|core/i.test(b.name) ? 1 : 0) - (/inside|inner|core/i.test(a.name) ? 1 : 0));
  return `
  <article class="card dcard c-card">
    <div class="head">
      <div class="dev-title"><span class="dev-ic">${ICON.pot}</span><div><h3><a href="#/device/${d.id}">${esc(d.name)}</a></h3></div></div>
      <span class="pill neutral">${ICON.clock} Updated ${ago(d.lastTs)}</span>
    </div>
    <div class="c-reads">${ordered.map(readout).join('')}</div>
    <div class="spark-wrap">
      <div class="c-trend-head"><span>Temperature trend</span><div class="legend">${ordered.map(f => `<span><i style="background:${fcolor(f)}"></i>${/outside/i.test(f.name) ? 'Outside' : /inside/i.test(f.name) ? 'Inside' : esc(f.name)}</span>`).join('')}</div></div>
      <div class="spark"><canvas id="spark-${d.id}" role="img" aria-label="${esc(d.name)} temperature trend"></canvas></div>
    </div>
    <div class="foot" style="justify-content:flex-end">
      <a class="btn sm primary" href="#/device/${d.id}">View details ${C_ICON.arrow}</a>
    </div>
  </article>`;
}

async function clientOverviewView(seq) {
  crumbs([{ t: 'Client portal', h: '#/' }, { t: 'Overview' }]);
  const devs = S.devices;
  const newest = Math.max(0, ...devs.map(d => d.lastTs || 0));
  const total = devs.reduce((s, d) => s + (d.lastEntryId || 0), 0);
  const w = windowFor(newest || Date.now());
  const agg = autoAgg(w.end - w.start);
  const data = await Promise.all(devs.map(d => d.error ? [] : fetchFeeds(d.id, windowFor(d.lastTs).start, windowFor(d.lastTs).end, agg).catch(() => [])));
  if (seq !== renderSeq) return '';
  const byId = Object.fromEntries(devs.map((d, i) => [d.id, data[i]]));

  const html = `
  <section class="hero">
    <div>
      <div class="eyebrow"><span class="dot live" style="display:inline-block;margin-right:8px;vertical-align:middle"></span>Live temperature monitoring</div>
      <h1>Smart Kitchen Monitoring</h1>
      <p class="c-hero-text">Continuous temperature records of food preparation vessels, supporting FSSAI &amp; HACCP critical control point monitoring.</p>
      <div class="sub"><span class="inline-ic">${ICON.calendar}${esc(rangeText(w))}</span></div>
    </div>
    <div class="clock-card"><div class="clock" id="heroClock" aria-live="off">--:--:--<small>--</small></div></div>
  </section>
  <div class="grid c-tiles">
    <div class="card kpi"><div class="label"><span class="kpi-icon">${ICON.pot}</span>Vessels monitored</div><div class="value num">${devs.length}</div><div class="foot">Inside &amp; outside temperature</div></div>
    <div class="card kpi"><div class="label"><span class="kpi-icon" style="color:var(--cool)">${C_ICON.readings}</span>Readings recorded</div><div class="value num">${total.toLocaleString()}</div><div class="foot">Logged about every 30 seconds</div></div>
    <div class="card kpi"><div class="label"><span class="kpi-icon">${ICON.clock}</span>Last update</div><div class="value num">${newest ? ago(newest) : '—'}</div><div class="foot">${newest ? fmtTime(newest) : 'Waiting for data'}</div></div>
  </div>
  <div class="section-title"><h2>Monitored vessels</h2></div>
  ${devs.length ? `<div class="grid devices">${devs.map(d => clientCard(d, byId[d.id])).join('')}</div>` : `<div class="card"><div class="empty"><div class="big">${ICON.pot} No vessels yet</div></div></div>`}
  <div class="card c-audit">
    <span class="c-audit-ic">${C_ICON.shield}</span>
    <div class="grow"><b>Temperature audit record</b><span>Every reading is recorded with its time, about every 30 seconds, as part of FSSAI / HACCP critical control point monitoring.</span></div>
  </div>`;

  return {
    html,
    after() {
      devs.forEach(d => {
        const rows = byId[d.id] || [];
        const cv = $(`#spark-${d.id}`); if (!cv) return;
        if (!rows.length) { cv.parentElement.innerHTML = `<div class="empty-chart">No readings in this period</div>`; return; }
        const w2 = windowFor(d.lastTs);
        lineChart(cv, { series: d.fields.map(f => ({ label: f.name, color: fcolor(f), data: seriesOf(rows, f.key) })), unit: d.fields[0]?.unit, dec: d.fields[0]?.dec, spanH: (w2.end - w2.start) / 3600e3, xmin: w2.start, xmax: w2.end });
      });
    },
  };
}
