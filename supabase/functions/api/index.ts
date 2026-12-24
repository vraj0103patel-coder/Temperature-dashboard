// Kitchen Monitoring API — Supabase Edge Function "api"
// Open:    POST /api/login              {username,password} -> {token, exp, role}
//          GET  /api/devices            device list (no keys) + latest readings   (client portal, no sign-in)
//          GET  /api/feeds?channel=…    readings proxy, JSON only (read key added server-side)
// Signed in (header x-admin-token):
//          GET  /api/feeds?format=csv   raw CSV export
//          GET  /api/settings/alert_rules
//          GET  /api/me
// Admin role only:
//          POST   /api/devices          {channel_id, name, read_key}
//          DELETE /api/devices/:channel_id
//          POST   /api/devices/test     {channel_id, read_key}
//          PUT    /api/settings/alert_rules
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
    const openRead = m === "GET" && (path === "/devices" || (path === "/feeds" && url.searchParams.get("format") !== "csv"));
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
    if (m === "PUT" && path === "/settings/alert_rules") {
      const b = await req.json().catch(() => null);
      if (!b || typeof b !== "object" || JSON.stringify(b).length > 20000) return json({ error: "Invalid rules" }, 400);
      await sql`insert into public.settings (key, value, updated_at) values ('alert_rules', ${sql.json(b)}, now())
                on conflict (key) do update set value = excluded.value, updated_at = now()`;
      return json({ ok: true });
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
