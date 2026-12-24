# Kitchen Monitoring

A free, live dashboard for kitchen-vessel temperature sensors, hosted on GitHub Pages. There are no subscriptions or locked features.

**Live site:** https://vraj0103patel-coder.github.io/Temperature-dashboard/

## Pages
- **Overview:** a live clock, a fleet status summary, a card for each device (temperature gauges, battery, signal, gateway CPU and a trend chart), a device comparison chart and a device list.
- **Device:** large inside and outside temperature readouts with min, average and max, a device-health strip, a zoomable trend chart (drag a box to zoom), compact health charts, a data table and export.
- **Alerts:** detects offline and delayed devices; you can set min/max limits per field. Limits show as a shaded safe range on the charts.
- **Export data:** CSV or JSON for any devices, fields and period, raw or averaged, in any time zone.
- **Manage devices** (sign-in required): add a device (with a connection test) or delete one.
- **Assistant (AI):** chat about your sensors in plain English, or tap a suggested question. It uses Groq (`openai/gpt-oss-120b`) with tool calling, MCP-style. The model calls tools (`list_devices`, `get_field_stats`, `get_readings`, `compare_devices`, `get_alerts`) that read the live dashboard data, so its answers are based on real numbers.
  - **RAG for CCP / FSSAI / HACCP:** [`kb.js`](kb.js) is a knowledge base of short passages with sources and page numbers: FSSAI Catering Guidance 2018 limits for cooking, hot holding, cooling, reheating, cold holding and thawing; the HACCP 12 steps and 7 principles; monitoring, corrective action, verification and record keeping; and how to read this system's inside/outside vessel data.
    - For each question, the most relevant passages are retrieved in the browser (BM25 ranking), added to the prompt and listed under the answer as sources.
    - The `ccp_check` tool tests the actual readings against FSSAI critical limits for each process stage. It also reports monitoring gaps and probe faults, and detects an idle vessel.
    - Edit `kb.js` to add your own HACCP plan details, SOPs or limits.
  - You enter your Groq API key once on the Assistant page. It is stored **in that browser only** and is never part of the website or this repo.
  - Get a free key at https://console.groq.com/keys.

## Client portal
`client.html` is a separate, read-only page for clients:
https://vraj0103patel-coder.github.io/Temperature-dashboard/client.html

- Has the same overview as the main dashboard (gauges, device cards, comparison chart, device list), plus each device's dashboard and data table.
- Opens **without sign-in** (anyone with the link can view it).
- Has **no** AI Assistant, alerts or alert highlighting, Manage devices, add or delete device, data export or downloads.
- Probe-fault readings (exactly 0.00 °C while the other probe reads normally) are shown as "Reading unavailable" instead of a false temperature.
- It runs on the same code as the main dashboard (`window.VM_MODE = 'client'`), designed from the Stitch "Client Overview" screen (`research/stitch/client-preview.png`).

## Backend: Supabase
- **Database** (project `gplxueoolixxatyuuuac`):
  - `devices`: device ID, display name, read key and sort order.
  - `settings`: alert rules.
  - `server_secrets`: admin username, password hash and token-signing key.
  - Row Level Security is on, with no public access.
- **Edge Function `api`** ([supabase/functions/api/index.ts](supabase/functions/api/index.ts)) is the only way in:
  - **Public (read-only, used by the client portal):** device list and readings. Sensor read keys are added on the server and never reach the browser.
  - **Sign-in:** `POST /login` checks the password hash on the server and returns a signed 12-hour token.
  - **Admin (token required):** CSV export, alert rules, add, test or delete devices, AI chat proxy. The chat proxy uses the `GROQ_API_KEY` function secret if one is set; otherwise the Assistant uses a key saved in the browser.
- `config.js` holds only the API address. Manage devices on the **Manage devices** page; changes are shared by everyone.

## Sign-in
The admin dashboard (`index.html`) requires signing in as `admin`. The check runs on the server. The client portal needs no sign-in.
To change the password, update `admin_password_sha256` in `server_secrets` (SHA-256 of the new password).

## Design
- The UI was designed in Google Stitch (see `research/stitch/`), based on research into kitchen and food-safety monitoring products (`research/kitchen/*.md`).
- Fonts: Sora for headings and numbers, Plus Jakarta Sans for body text.
- Logo: [`logo.svg`](logo.svg).

## Run locally
```
node scripts/dev-server.js   # http://localhost:3000
```

## Deploy
Hosted on **Vercel**, connected to this GitHub repo: every push to `main` deploys automatically. GitHub Pages also still serves the site.
