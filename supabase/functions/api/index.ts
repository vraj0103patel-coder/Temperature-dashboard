// Kitchen Monitoring API — Supabase Edge Function "api"
// Open:    POST /api/login              {username,password} -> {token, exp, role}
//          GET  /api/devices            device list (no keys) + latest readings   (client portal, no sign-in)
//          GET  /api/feeds?channel=…    readings proxy, JSON only (read key added server-side)
//          GET  /api/gas/devices        LPG cylinders (no keys) + gas alert levels
//          POST /api/gas/feeds          {batch:[{device_id, ...query}]} LPG readings proxy (read keys added server-side)
// Signed in (header x-admin-token):
//          GET  /api/feeds?format=csv   raw CSV export
//          GET  /api/settings/alert_rules
//          GET  /api/me
// Admin role only:
//          POST   /api/devices          {channel_id, name, read_key}
//          DELETE /api/devices/:channel_id
//          POST   /api/devices/test     {channel_id, read_key}
//          PUT    /api/settings/alert_rules | /api/settings/gas_settings
//          POST   /api/gas/devices      {channel_id, read_key, name, location, type}
//          PUT    /api/gas/devices/:id  cylinder setup (name, location, size, tare, price, size override)
//          DELETE /api/gas/devices/:id
//          POST   /api/chat             Groq chat-completions proxy (needs GROQ_API_KEY)
import postgres from "npm:postgres@3.4.4";

const TS = "https://api.thingspeak.com";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "content-type, x-admin-token, authorization, apikey, x-client-info",
  "Access-Control-Expose-Headers": "retry-after",
};
// Direct database connection (built into every Edge Function); bypasses RLS, which blocks all other clients.
const sql = postgres(Deno.env.get("SUPABASE_DB_URL")!, { prepare: false, max: 3, idle_timeout: 20 });

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json; charset=utf-8", ...extra } });

/* ---------- secrets & tokens ---------- */
// Cached for 60 s so password changes in the database take effect within a minute.
let secretCache: Record<string, string> | null = null;
let secretAt = 0;
async function secrets() {
  if (secretCache && Date.now() - secretAt < 60_000) return secretCache;
  const rows = await sql`select key, value from public.server_secrets`;
  secretCache = Object.fromEntries(rows.map((r) => [r.key, r.value]));
  secretAt = Date.now();
  return secretCache;
}
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const sha256 = async (t: string) => hex(await crypto.subtle.digest("SHA-256", enc.encode(t)));
async function hmac(msg: string) {
  const k = await crypto.subtle.importKey("raw", enc.encode((await secrets()).token_secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", k, enc.encode(msg)));
}
function safeEq(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0; for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
async function issueToken(user: string, role: string) {
  const exp = Date.now() + 12 * 3600e3;
  const payload = `${user}.${role}.${exp}`;
  return { token: `${btoa(payload)}.${await hmac(payload)}`, exp, role, user };
}
async function checkToken(req: Request) {
  const t = req.headers.get("x-admin-token") || "";
  const [p, sig] = t.split(".");
  if (!p || !sig) return null;
  let payload = ""; try { payload = atob(p); } catch { return null; }
  if (!safeEq(sig, await hmac(payload))) return null;
  const [user, role, exp] = payload.split(".");
  return Number(exp) > Date.now() && (role === "admin" || role === "client") ? { user, role } : null;
}

/* ---------- ThingSpeak helpers ---------- */
async function deviceRows() {
  return await sql`select channel_id, name, read_key, sort_order from public.devices order by sort_order, id`;
}
async function tsJson(channel: string, key: string, path: string, params: URLSearchParams) {
  if (key) params.set("api_key", key);
  const r = await fetch(`${TS}/channels/${channel}/${path}?${params}`);
  if (!r.ok) throw new Error(`Data server returned HTTP ${r.status}`);
  const j = await r.json();
  if (j === -1 || !j?.channel) throw new Error("Device data not accessible (check the read key)");
  return j;
}
const AGG = /^(10|15|20|30|60|240|720|1440|daily)$/;
const DT = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}$/;
const PARAMS: Record<string, RegExp> = {
  results: /^\d{1,4}$/, days: /^\d{1,3}$/, minutes: /^\d{1,6}$/, start: DT, end: DT,
  timezone: /^[A-Za-z_\/+\-]{1,40}$/, average: AGG, median: AGG, sum: AGG, timescale: AGG, round: /^\d$/,
};

/* ---------- LPG cylinders ---------- */
const GAS_PRESETS: Record<string, { capacity: number; tare: number; price: number }> = {
  commercial21: { capacity: 21, tare: 19.35, price: 3117 }, commercial19: { capacity: 19, tare: 19.35, price: 2820 },
  domestic14: { capacity: 14.2, tare: 17.6, price: 942 }, domestic5: { capacity: 5, tare: 6.5, price: 500 }, custom: { capacity: 14.2, tare: 15.3, price: 942 },
};
const GAS_ID = /^[\w-]{1,64}$/;
const MAX_BATCH = 30;
// light per-visitor limit, counted in reads (a cold load of 5 cylinders with 30 days of history is ~200 reads)
const hits = new Map<string, { n: number; t: number }>();
function limited(ip: string, n: number) {
  const now = Date.now(); const h = hits.get(ip);
  if (!h || now - h.t > 60_000) { hits.set(ip, { n, t: now }); return n > 3000; }
  h.n += n; if (hits.size > 5000) hits.clear();
  return h.n > 3000;
}
async function gasFeed(channel: string, key: string, q: Record<string, unknown>) {
  const up = new URLSearchParams();
  for (const [k, re] of Object.entries(PARAMS)) {
    const v = q[k]; if (v == null || v === "") continue;
    if (!re.test(String(v))) return { status: 400, error: `Invalid ${k}` };
    up.set(k, String(v));
  }
  if (key) up.set("api_key", key);
  try {
    const r = await fetch(`${TS}/channels/${channel}/feeds.json?${up}`);
    if (!r.ok) return { status: 502, error: `Data server returned HTTP ${r.status}` };
    const j = await r.json();
    if (j === -1 || !j?.channel) return { status: 502, error: "Device data not accessible" };
    delete j.channel.api_keys;
    return { status: 200, data: j };
  } catch { return { status: 502, error: "Data server unreachable" }; }
}
const num = (v: unknown) => (v === null || v === undefined || v === "" || !isFinite(Number(v)) ? null : Number(v));

/* ---------- routes ---------- */
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const url = new URL(req.url);
  const path = url.pathname.replace(/^.*\/api/, "").replace(/\/+$/, "") || "/";
  const m = req.method;
  try {
    // ---- open: sign-in ----
    if (m === "POST" && path === "/login") {
      const b = await req.json().catch(() => ({}));
      const s = await secrets();
      const u = String(b.username || "").trim().toLowerCase(), h = await sha256(String(b.password || ""));
      const role = u === s.admin_user && safeEq(h, s.admin_password_sha256) ? "admin"
        : s.client_user && u === s.client_user && safeEq(h, s.client_password_sha256 || "") ? "client" : null;
      if (!role) { await new Promise((r) => setTimeout(r, 800)); return json({ error: "Incorrect username or password." }, 401); }
      return json(await issueToken(u, role));
    }


    // ---- read-only vessel data is open (the client portal has no login); everything else needs a sign-in ----
    const auth = await checkToken(req);
    const openRead = (m === "GET" && (path === "/devices" || path === "/gas/devices" || (path === "/feeds" && url.searchParams.get("format") !== "csv")))
      || (m === "POST" && path === "/gas/feeds");
    if (!auth && !openRead) return json({ error: "Sign-in required" }, 401);
    if (m === "GET" && path === "/me" && auth) return json({ user: auth.user, role: auth.role, groq: auth.role === "admin" && !!Deno.env.get("GROQ_API_KEY") });

    if (m === "GET" && path === "/devices") {
      const rows = await deviceRows();
      const devices = await Promise.all(rows.map(async (d) => {
        try {
          const j = await tsJson(d.channel_id, d.read_key, "feeds.json", new URLSearchParams({ results: "2" }));
          j.channel.name = d.name;                    // dashboard display name
          delete j.channel.api_keys;
          return { id: d.channel_id, name: d.name, channel: j.channel, feeds: j.feeds ?? [] };
        } catch (e) { return { id: d.channel_id, name: d.name, error: (e as Error).message }; }
      }));
      return json({ devices, serverTime: new Date().toISOString() }, 200, { "Cache-Control": "no-store" });
    }
    if (m === "GET" && path === "/feeds") {
      const ch = url.searchParams.get("channel") || "";
      const d = (await deviceRows()).find((x) => x.channel_id === ch);
      if (!d) return json({ error: "Unknown device" }, 404);
      const fmt = url.searchParams.get("format") === "csv" ? "csv" : "json";
      const up = new URLSearchParams();
      for (const [k, re] of Object.entries(PARAMS)) {
        const v = url.searchParams.get(k); if (v == null || v === "") continue;
        if (!re.test(v)) return json({ error: `Invalid ${k}` }, 400);
        up.set(k, v);
      }
      if (d.read_key) up.set("api_key", d.read_key);
      const r = await fetch(`${TS}/channels/${ch}/feeds.${fmt}?${up}`);
      return new Response(await r.text(), { status: r.status, headers: { ...CORS, "Content-Type": fmt === "csv" ? "text/csv; charset=utf-8" : "application/json; charset=utf-8", "Cache-Control": "no-store" } });
    }
    if (m === "GET" && path === "/gas/devices") {
      const rows = await sql`select id, sort_order, name, location, channel_id, type, capacity, tare, price, size_override, size_set_at
                             from public.gas_devices order by sort_order, id`;
      const [st] = await sql`select value from public.settings where key = 'gas_settings'`;
      return json({ devices: rows, thresholds: st?.value ?? null }, 200, { "Cache-Control": "no-store" });
    }
    if (m === "POST" && path === "/gas/feeds") {
      const b = await req.json().catch(() => null);
      const items = Array.isArray(b?.batch) ? b.batch : null;
      if (!items || !items.length || items.length > MAX_BATCH || items.some((it: unknown) => !it || typeof it !== "object")) return json({ error: "Bad batch" }, 400);
      const ids = items.map((it: Record<string, unknown>) => String(it.device_id ?? ""));
      if (ids.some((id: string) => !GAS_ID.test(id))) return json({ error: "Bad device" }, 400);
      const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
      if (limited(ip, items.length)) return json({ error: "Too many requests" }, 429, { "retry-after": "60" });
      const devs = await sql`select id, channel_id, read_key from public.gas_devices where id = any(${sql.array([...new Set(ids)])})`;
      const byId = new Map(devs.map((d) => [d.id as string, d]));
      const out: unknown[] = new Array(items.length);
      let next = 0;
      await Promise.all(Array.from({ length: Math.min(8, items.length) }, async () => {
        while (next < items.length) {
          const i = next++; const d = byId.get(ids[i]);
          out[i] = d ? await gasFeed(d.channel_id, d.read_key, items[i]) : { status: 404, error: "Unknown device" };
        }
      }));
      return json({ results: out }, 200, { "Cache-Control": "no-store" });
    }
    if (m === "GET" && path === "/settings/alert_rules") {
      const [row] = await sql`select value from public.settings where key = 'alert_rules'`;
      return json({ value: row?.value ?? null });
    }
    // ---- admin role only ----
    if (!auth || auth.role !== "admin") return json({ error: "Admin access required" }, 403);
    if (m === "POST" && path === "/devices/test") {
      const b = await req.json().catch(() => ({}));
      const ch = String(b.channel_id || "").trim();
      if (!/^\d{1,10}$/.test(ch)) return json({ error: "Enter a numeric device ID" }, 400);
      const j = await tsJson(ch, String(b.read_key || "").trim(), "feeds.json", new URLSearchParams({ results: "1" }));
      const fields = []; for (let n = 1; n <= 8; n++) if (j.channel["field" + n]) fields.push(j.channel["field" + n]);
      return json({ name: j.channel.name || "", fields });
    }
    if (m === "POST" && path === "/devices") {
      const b = await req.json().catch(() => ({}));
      const ch = String(b.channel_id || "").trim(), key = String(b.read_key || "").trim();
      if (!/^\d{1,10}$/.test(ch)) return json({ error: "Enter a numeric device ID" }, 400);
      const j = await tsJson(ch, key, "feeds.json", new URLSearchParams({ results: "1" }));   // verify before saving
      const name = String(b.name || "").trim().slice(0, 60) || j.channel.name || `Device ${ch}`;
      try {
        await sql`insert into public.devices (channel_id, name, read_key, sort_order)
                  values (${ch}, ${name}, ${key}, coalesce((select max(sort_order) from public.devices), 0) + 1)`;
      } catch (e) {
        return json({ error: (e as { code?: string }).code === "23505" ? "This device is already on the dashboard" : "Could not save the device" }, 400);
      }
      return json({ ok: true, name });
    }
    const del = path.match(/^\/devices\/(\d{1,10})$/);
    if (m === "DELETE" && del) {
      const r = await sql`delete from public.devices where channel_id = ${del[1]}`;
      return json({ ok: true, deleted: r.count });
    }
    const setKey = path.match(/^\/settings\/(alert_rules|gas_settings)$/);
    if (m === "PUT" && setKey) {
      let b = await req.json().catch(() => null);
      if (!b || typeof b !== "object" || JSON.stringify(b).length > 20000) return json({ error: "Invalid settings" }, 400);
      if (setKey[1] === "gas_settings") {
        const low = num(b.low), crit = num(b.critical);
        if (low == null || crit == null || !(crit >= 1 && low > crit && low <= 90)) return json({ error: "Low must be above critical (1–90 %)" }, 400);
        b = { low, critical: crit };
      }
      await sql`insert into public.settings (key, value, updated_at) values (${setKey[1]}, ${sql.json(b)}, now())
                on conflict (key) do update set value = excluded.value, updated_at = now()`;
      return json({ ok: true });
    }
    if (m === "POST" && path === "/gas/devices") {
      const b = await req.json().catch(() => ({}));
      const ch = String(b.channel_id || "").trim(), key = String(b.read_key || "").trim();
      if (!/^\d{1,10}$/.test(ch)) return json({ error: "Enter a numeric device ID" }, 400);
      const type = GAS_PRESETS[b.type] ? b.type : "commercial21";
      const t = await gasFeed(ch, key, { results: "1" });
      if (t.status !== 200) return json({ error: "Device not found, or the read key is wrong" }, 400);
      const p = GAS_PRESETS[type];
      const name = String(b.name || "").trim().slice(0, 60) || `Cylinder ${ch}`;
      try {
        await sql`insert into public.gas_devices (id, sort_order, name, location, channel_id, read_key, type, capacity, tare, price)
                  values (${"dev-" + ch}, coalesce((select max(sort_order) from public.gas_devices), 0) + 1, ${name},
                          ${String(b.location || "").trim().slice(0, 60)}, ${ch}, ${key}, ${type}, ${p.capacity}, ${p.tare}, ${p.price})`;
      } catch (e) {
        return json({ error: (e as { code?: string }).code === "23505" ? "This device is already on the dashboard" : "Could not save the cylinder" }, 400);
      }
      return json({ ok: true, name });
    }
    const gasOne = path.match(/^\/gas\/devices\/([\w-]{1,64})$/);
    if (m === "PUT" && gasOne) {
      const b = await req.json().catch(() => ({}));
      const [cur] = await sql`select * from public.gas_devices where id = ${gasOne[1]}`;
      if (!cur) return json({ error: "Unknown cylinder" }, 404);
      const has = (k: string) => Object.prototype.hasOwnProperty.call(b, k);
      const v = {
        name: has("name") ? (String(b.name || "").trim().slice(0, 60) || cur.name) : cur.name,
        location: has("location") ? String(b.location || "").trim().slice(0, 60) : cur.location,
        type: has("type") && GAS_PRESETS[b.type] ? b.type : cur.type,
        capacity: has("capacity") ? num(b.capacity) : num(cur.capacity),
        tare: has("tare") ? num(b.tare) : num(cur.tare),
        price: has("price") ? num(b.price) : num(cur.price),
        size_override: has("size_override") ? (b.size_override && GAS_PRESETS[b.size_override] ? b.size_override : null) : cur.size_override,
        size_set_at: has("size_set_at") ? (b.size_set_at && !isNaN(Date.parse(b.size_set_at)) ? new Date(b.size_set_at) : null) : cur.size_set_at,
      };
      if (!(v.capacity! > 0 && v.capacity! <= 100) || !(v.tare! >= 0 && v.tare! <= 100) || !(v.price! >= 0 && v.price! <= 100000)) return json({ error: "Check capacity, tare and price" }, 400);
      await sql`update public.gas_devices set name = ${v.name}, location = ${v.location}, type = ${v.type}, capacity = ${v.capacity},
                tare = ${v.tare}, price = ${v.price}, size_override = ${v.size_override}, size_set_at = ${v.size_set_at}, updated_at = now()
                where id = ${gasOne[1]}`;
      return json({ ok: true });
    }
    if (m === "DELETE" && gasOne) {
      const r = await sql`delete from public.gas_devices where id = ${gasOne[1]}`;
      return json({ ok: true, deleted: r.count });
    }
    if (m === "POST" && path === "/chat") {
      const groq = Deno.env.get("GROQ_API_KEY");
      if (!groq) return json({ error: "No server Groq key configured" }, 501);
      const b = await req.json().catch(() => ({}));
      const allowed = ["openai/gpt-oss-120b", "openai/gpt-oss-20b"];
      const body = { model: allowed.includes(b.model) ? b.model : allowed[0], messages: b.messages, tools: b.tools, tool_choice: b.tool_choice ?? "auto", temperature: b.temperature ?? 0.2, max_tokens: Math.min(Number(b.max_tokens) || 1300, 2000) };
      const r = await fetch("https://api.groq.com/openai/v1/chat/completions", { method: "POST", headers: { Authorization: `Bearer ${groq}`, "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const h: Record<string, string> = { ...CORS, "Content-Type": "application/json" };
      const ra = r.headers.get("retry-after"); if (ra) h["retry-after"] = ra;
      return new Response(await r.text(), { status: r.status, headers: h });
    }
    return json({ error: "Not found" }, 404);
  } catch (e) {
    // database errors carry a code: don't expose their internals
    return json({ error: (e as { code?: string }).code ? "Server error" : (e as Error).message }, 502);
  }
});
