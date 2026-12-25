// Data layer: weighing-platform readings (through the Kitchen Monitoring API) + consumption analytics.
// No DOM code here. Read keys never reach the browser.
(function () {
  const C = () => window.LPGMON_CONFIG;

  // Two channel layouts exist. Gross weight is field1 in both.
  //   old firmware: 1 weight · 2 raw · 3 temperature
  //   new firmware: 1 gross · 2 gas left · 3 raw · 4 temperature · 5 platform status · 6 Wi-Fi signal
  // Each entry is read by its own shape (new firmware fills fields 4–6), so history recorded with
  // the old firmware stays correct after the switch.
  const has = (v) => v !== null && v !== undefined && v !== "";
  function readEntry(e) {
    const isNew = has(e.field4) || has(e.field5) || has(e.field6);
    return {
      t: new Date(e.created_at),
      w: parseFloat(e.field1),
      raw: parseFloat(isNew ? e.field3 : e.field2),
      temp: parseFloat(isNew ? e.field4 : e.field3),
      status: isNew && has(e.field5) ? String(e.field5) : null,
      rssi: isNew && has(e.field6) ? parseFloat(e.field6) : null
    };
  }
  async function fetchFeeds(cyl, params) {
    const json = await window.Cloud.fetchFeed(cyl.id, params);
    const points = (json.feeds || []).map(readEntry).filter((p) => Number.isFinite(p.w));
    return { channel: json.channel, points };
  }

  // ThingSpeak aggregates (median=…) only cover the newest 8000 raw entries of a request
  // (~44 h at 20 s cadence). For longer ranges we request one UTC day at a time and cache
  // completed days in localStorage — past days never change.
  const ts = (d) => d.toISOString().slice(0, 19).replace("T", " ");
  async function pool(tasks, n = 6) {
    const out = new Array(tasks.length);
    let i = 0;
    await Promise.all(Array.from({ length: Math.min(n, tasks.length) }, async () => {
      while (i < tasks.length) { const k = i++; out[k] = await tasks[k](); }
    }));
    return out;
  }
  // Medians between two dates, fetched one UTC day per request. Completed days at hourly or
  // coarser resolution are cached (finer resolutions would fill localStorage).
  async function fetchBetween(cyl, from, to, med, onProgress) {
    const today = new Date(); today.setUTCHours(0, 0, 0, 0);
    const first = new Date(from); first.setUTCHours(0, 0, 0, 0);
    const tasks = [];
    let done = 0;
    for (let start = first; start <= to; start = new Date(+start + 864e5)) {
      const s = start, end = new Date(+s + 864e5 - 1000);
      const past = end < today;
      const cache = past && med >= 60;
      const key = `lpgmon:h:${cyl.channelId}:${med}:${s.toISOString().slice(0, 10)}`;
      tasks.push(async () => {
        let points = null;
        if (cache) {
          const hit = localStorage.getItem(key);
          if (hit) points = JSON.parse(hit).map(([t, w, temp]) => ({ t: new Date(t), w, temp }));
        }
        if (!points) {
          try {
            points = (await fetchFeeds(cyl, { start: ts(s), end: ts(end), timezone: "Etc/UTC", median: med })).points;
            if (cache) { try { localStorage.setItem(key, JSON.stringify(points.map((p) => [+p.t, p.w, p.temp]))); } catch (e) { /* storage full */ } }
          } catch (e) { points = []; }
        }
        onProgress && onProgress(++done, tasks.length);
        return points;
      });
    }
    const chunks = await pool(tasks);
    return chunks.flat().filter((p) => p.t >= from && p.t <= to).sort((a, b) => a.t - b.t);
  }
  const fetchRange = (cyl, days, med) => fetchBetween(cyl, new Date(Date.now() - days * 864e5), new Date(), med);

  const median = (arr) => {
    if (!arr.length) return NaN;
    const s = [...arr].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };

  // Settings live on the device record (loaded from Supabase by cloud.js), falling back to presets.
  function getSettings(cyl) {
    const type = cyl.type;
    const p = C().presets[type] || C().presets.domestic14;
    return {
      type,
      name: cyl.name,
      location: cyl.location || "",
      capacity: Number(cyl.capacity ?? p.capacity),
      tare: Number(cyl.tare ?? p.tare),
      price: Number(cyl.price ?? p.price)
    };
  }
  // Updates the shared record for everyone (owner only — the database refuses anyone else).
  async function saveSettings(cyl, s) {
    const before = { ...cyl };
    Object.assign(cyl, s);
    try { await window.Cloud.saveDevice(cyl); }
    catch (e) { Object.assign(cyl, before); throw e; }
  }

  // Usage is grouped by the viewer's LOCAL calendar day (midnight to midnight), so "today"
  // and the date labels on the Daily usage chart match the clock.
  const pad2 = (n) => String(n).padStart(2, "0");
  const dayKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

  // Walk an hourly median series and split it into real usage vs refills/removals.
  function analyseHourly(points) {
    const cfg = C();
    const usageByDay = new Map(); // yyyy-mm-dd -> kg used
    const usageByHour = new Array(24).fill(0);
    const coverage = new Map(); // yyyy-mm-dd -> hours with a cylinder on the scale
    const events = [];
    let used = 0;
    // Hourly medians smear one swap across 2 buckets: merge same-kind events within 3 h.
    const push = (e) => {
      const prev = events[events.length - 1];
      if (prev && prev.kind === e.kind && e.t - prev.t <= 3 * 36e5 && e.delta != null) {
        prev.delta += e.delta; prev.t = e.t; prev.w = e.w;
      } else events.push(e);
    };
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i];
      if (a.w < cfg.noCylinderBelowKg || b.w < cfg.noCylinderBelowKg) {
        if ((a.w < cfg.noCylinderBelowKg) !== (b.w < cfg.noCylinderBelowKg))
          events.push({ t: b.t, kind: b.w < cfg.noCylinderBelowKg ? "removed" : "placed", w: b.w });
        continue;
      }
      const hours = Math.max((b.t - a.t) / 36e5, 1e-6);
      const d = b.w - a.w;
      const key = dayKey(b.t);
      coverage.set(key, (coverage.get(key) || 0) + 1);
      if (d > cfg.refillJumpKg) { push({ t: b.t, kind: "refill", w: b.w, delta: d }); continue; }
      if (-d > cfg.maxBurnKgPerHour * hours) { push({ t: b.t, kind: "drop", w: b.w, delta: d }); continue; }
      // Net change: drops add usage, small rises (sensor drift / someone leaning on the
      // cylinder) cancel it, so load-cell noise doesn't inflate consumption.
      usageByDay.set(key, (usageByDay.get(key) || 0) - d);
      usageByHour[b.t.getHours()] -= d;
    }
    for (const [k, v] of usageByDay) { const kg = Math.max(0, v); usageByDay.set(k, kg); used += kg; }
    for (let h = 0; h < 24; h++) usageByHour[h] = Math.max(0, usageByHour[h]);
    return { used, usageByDay, usageByHour, events, coverage };
  }

  // Build a complete per-day array (zero-filled) for the last N days. `covered` marks days
  // with at least 6 hours of readings while a cylinder was on the scale.
  function dailySeries(usageByDay, coverage, days) {
    const out = [];
    const today = new Date(); today.setHours(0, 0, 0, 0);
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const key = dayKey(d);
      out.push({ date: d, kg: usageByDay.get(key) || 0, covered: (coverage.get(key) || 0) >= 6 });
    }
    return out;
  }

  // ---------------- Cylinder size auto-detection ----------------
  // When a cylinder is placed, the first steady reading (gross weight) tells us which size it is:
  // a full cylinder weighs tare + nett. Profiles live in config.js (cylinderProfiles).
  //   • matches a full profile within tolerance -> that profile, "full"
  //   • assumeFullCylinders (only full ones are ever placed): anything else -> "unknown"
  //     (owner picks the size; until then the setup size is used)
  //   • otherwise: only profiles with the SAME tare fit -> that tare, "part-used"; else "unknown"
  function classifyWeight(w) {
    const cfg = C();
    const P = cfg.cylinderProfiles || [];
    const tol = cfg.fullToleranceKg ?? 1;
    const full = (p) => p.tare + p.capacity;
    const best = [...P].sort((a, b) => Math.abs(w - full(a)) - Math.abs(w - full(b)))[0];
    if (best && Math.abs(w - full(best)) <= tol) return { profile: best, state: "full", shortKg: Math.max(0, full(best) - w) };
    if (cfg.assumeFullCylinders) return { profile: null, state: "unknown", nearest: best, offKg: best ? w - full(best) : null };
    const possible = P.filter((p) => w >= p.tare - 0.4 && w <= full(p) + tol);
    if (!possible.length) return { profile: null, state: "unknown" };
    const sameTare = possible.every((p) => Math.abs(p.tare - possible[0].tare) <= 0.3);
    if (!sameTare) return { profile: null, state: "unknown", candidates: possible };
    const pick = possible.filter((p) => full(p) >= w - tol).sort((a, b) => a.capacity - b.capacity)[0] || possible[0];
    return { profile: pick, state: "partial", candidates: possible };
  }

  // Find the last time a cylinder was put on the platform in a run of raw readings (oldest first).
  // A placement = reading jumps from empty (< noCylinderBelowKg) or rises by > 5 kg. The placed
  // weight is the median of the readings 20 s – 3 min after, once they're steady.
  function findPlacement(pts) {
    const cfg = C();
    const empty = cfg.noCylinderBelowKg;
    for (let j = pts.length - 1; j >= 1; j--) {
      const a = pts[j - 1], b = pts[j];
      if (!(b.w >= empty && (a.w < empty || b.w - a.w > 5))) continue;
      const after = pts.slice(j + 1, j + 10).filter((p) => p.w >= empty);
      if (after.length < 3) continue; // not settled yet
      const vals = after.map((p) => p.w);
      if (Math.max(...vals) - Math.min(...vals) > 1.2) continue; // someone still handling it
      const w = median(vals);
      // The cylinder that was there before (if it was lifted and put straight back, it's the same one).
      const before = pts.slice(Math.max(0, j - 12), j).filter((p) => p.w >= empty).slice(-6).map((p) => p.w);
      const prevW = before.length >= 2 ? median(before) : null;
      if (prevW != null && Math.abs(prevW - w) < 0.6) continue; // same cylinder put back: look earlier
      return { t: b.t, w, prevW };
    }
    return null;
  }

  async function placementWindow(cyl, at) {
    const from = new Date(+at - 150 * 6e4), to = new Date(+at + 90 * 6e4);
    const key = `lpgmon:place:${cyl.id}:${+at}`;
    const done = to < Date.now() - 5 * 6e4;
    if (done) {
      const hit = localStorage.getItem(key);
      if (hit) return JSON.parse(hit).map(([t, w]) => ({ t: new Date(t), w }));
    }
    const { points } = await fetchFeeds(cyl, { start: ts(from), end: ts(to), timezone: "Etc/UTC", results: 8000 });
    if (done) { try { localStorage.setItem(key, JSON.stringify(points.map((p) => [+p.t, p.w]))); } catch (e) { /* full */ } }
    return points;
  }

  // Which cylinder is on the platform now? Looks at the live hour first, then up to 3 recent
  // placement events from the hourly analysis. Skips "lifted and put back" moments.
  async function detectCylinder(cyl, livePoints, events) {
    try {
      const tries = [() => livePoints];
      events.filter((e) => e.kind === "placed" || e.kind === "refill").slice(-3).reverse()
        .forEach((e) => tries.push(() => placementWindow(cyl, e.t)));
      for (const get of tries) {
        const pts = await get();
        const p = findPlacement(pts);
        if (!p) continue;
        return { at: p.t, w: p.w, ...classifyWeight(p.w) };
      }
    } catch (e) { console.warn("detect", cyl.id, e); }
    return null;
  }

  // Readings that describe the weight on the platform right now. Scales post every 20–60 s, so
  // this is time-based (the 2.5 min before the newest reading, at most 9 readings), and it keeps
  // only readings within 1.5 kg of the newest — when a cylinder is placed or removed the new
  // weight shows at the next reading instead of waiting for a median of old readings to flip.
  // A lone new reading lighter than any empty cylinder (but not an empty scale) was taken while
  // the cylinder was being put down: keep showing the previous weight for that one reading.
  function currentWindow(points) {
    const upTo = (n) => {
      const last = points[n];
      return points.slice(0, n + 1).filter((p) => last.t - p.t <= 150e3 && Math.abs(p.w - last.w) <= 1.5).slice(-9);
    };
    const n = points.length - 1;
    if (n < 0) return [];
    const win = upTo(n);
    const tares = (C().cylinderProfiles || []).map((p) => p.tare);
    if (win.length === 1 && n > 0 && tares.length) {
      const w = win[0].w;
      if (w >= C().noCylinderBelowKg && w < Math.min(...tares) - 0.5) return upTo(n - 1);
    }
    return win;
  }

  function summarise(cyl, live, hourly, detected) {
    const cfg = C();
    const s = getSettings(cyl);
    s.typeLabel = cfg.presets[s.type]?.label || `${s.capacity} kg`;
    s.detected = detected || null;
    // Owner's size pick applies to the cylinder that was on the platform when it was set;
    // the next detected placement after that goes back to auto-detection.
    const picked = cyl.sizeOverride && (cfg.cylinderProfiles || []).find((p) => p.id === cyl.sizeOverride);
    const pickStillValid = picked && (!detected || !cyl.sizeSetAt || +detected.at <= +cyl.sizeSetAt + 5 * 6e4);
    s.sizeSource = pickStillValid ? "owner" : detected && detected.profile ? "auto" : "setup";
    const use = pickStillValid ? picked : detected && detected.profile ? detected.profile : null;
    if (use) {
      s.capacity = use.capacity;
      s.tare = use.tare;
      s.typeLabel = `${use.label} cylinder`;
      s.profileId = use.id;
    }
    const recent = currentWindow(live.points);
    const gross = median(recent.map((p) => p.w));
    const temp = median(recent.map((p) => p.temp).filter(Number.isFinite));
    const lastWith = (k) => { for (let i = live.points.length - 1; i >= 0; i--) if (live.points[i][k] != null && !Number.isNaN(live.points[i][k])) return live.points[i][k]; return null; };
    const platformStatus = lastWith("status");
    const rssi = lastWith("rssi");
    const last = live.points[live.points.length - 1];
    const lastSeen = last ? last.t : null;
    const ageMin = lastSeen ? (Date.now() - lastSeen) / 6e4 : Infinity;
    // 20 s cadence: >3 min without data = stale, >15 min = offline.
    const status = !lastSeen ? "nodata" : ageMin > 15 ? "offline" : ageMin > 3 ? "stale" : "live";
    const present = Number.isFinite(gross) && gross >= cfg.noCylinderBelowKg;
    const net = present ? Math.max(0, Math.min(s.capacity, gross - s.tare)) : 0;
    const pct = present ? (net / s.capacity) * 100 : 0;

    const a = analyseHourly(hourly.points);
    const last7 = dailySeries(a.usageByDay, a.coverage, 7);
    const last30 = dailySeries(a.usageByDay, a.coverage, 30);
    // Weighted burn rate (Anova-style): 80% last 7 days, 20% the 23 days before.
    // Only days with real readings count — a sensor that was off isn't "zero usage".
    const avgOf = (arr) => { const c = arr.filter((d) => d.covered); return c.length ? c.reduce((x, d) => x + d.kg, 0) / c.length : 0; };
    const avg7 = avgOf(last7);
    const avgPrior = avgOf(last30.slice(0, 23));
    const avgDaily = avg7 > 0 && avgPrior > 0 ? 0.8 * avg7 + 0.2 * avgPrior : avg7 || avgPrior;
    const daysLeft = avgDaily > 0.01 && present ? net / avgDaily : null;
    const lowKg = (cfg.thresholds.low / 100) * s.capacity;
    const daysToLow = daysLeft != null ? Math.max(0, (net - lowKg) / avgDaily) : null;
    const today = last7[last7.length - 1].kg;
    const yesterday = last7[last7.length - 2].kg;
    const pricePerKg = s.price / s.capacity;
    const level = !present ? "empty" : pct <= cfg.thresholds.critical ? "critical" : pct <= cfg.thresholds.low ? "low" : "ok";

    return {
      cyl, settings: s, gross, net, pct, temp, lastSeen, ageMin, status, present, level, platformStatus, rssi,
      online: status === "live",
      avgDaily, avg7, daysLeft, daysToLow, today, yesterday, pricePerKg,
      costToday: today * pricePerKg, costMonth: avgDaily * 30 * pricePerKg,
      valueLeft: net * pricePerKg,
      runOutDate: daysLeft != null ? new Date(Date.now() + daysLeft * 864e5) : null,
      last7, last30, usageByHour: a.usageByHour, events: a.events.slice(-12).reverse(),
      livePoints: live.points, hourlyPoints: hourly.points
    };
  }

  async function load(cyl, historyDays = 30) {
    const [live, hourlyPts] = await Promise.all([
      fetchFeeds(cyl, { results: 180 }),           // last ~1 h of raw readings
      fetchRange(cyl, historyDays, 60)             // hourly medians, day by day
    ]);
    const detected = await detectCylinder(cyl, live.points, analyseHourly(hourlyPts).events);
    return { ...summarise(cyl, live, { points: hourlyPts }, detected), createdAt: live.channel && live.channel.created_at ? new Date(live.channel.created_at) : null };
  }

  // Series for the history chart at a resolution suited to the range.
  async function history(cyl, rangeDays) {
    if (rangeDays <= 1) {
      const { points } = await fetchFeeds(cyl, { start: ts(new Date(Date.now() - 864e5)), timezone: "Etc/UTC", median: 10 });
      return points;
    }
    return fetchRange(cyl, rangeDays, rangeDays <= 7 ? 60 : rangeDays <= 30 ? 240 : 1440);
  }

  window.GasData = { load, history, fetchBetween, getSettings, saveSettings, fetchFeeds, median, classifyWeight, findPlacement };
})();
