/* Kitchen Monitoring — client portal navigation (loaded only by client.html).
 * Read-only, temperatures only: no alerts, no AI assistant, no exports, no device management.
 * The overview and vessel pages are shared with the admin dashboard (app.js, CLIENT mode).
 */
'use strict';

function renderClientNav(route) {
  const devLinks = S.devices.map(d => {
    const active = route.page === 'device' && route.id === d.id;
    return `<a href="#/device/${d.id}" class="${active ? 'active' : ''}" title="${esc(d.name)} — updated ${ago(d.lastTs)}"><span class="dot ${statusOf(d).k}"></span>${esc(d.name)}</a>`;
  }).join('');
  $('#nav').innerHTML = `<a href="#/" class="${route.page === 'overview' ? 'active' : ''}">Overview</a>${devLinks}`;
  $('#topExtra').innerHTML = livePill();
  $('#topUser').innerHTML = signOutHtml();
}
