# IoT based Smart Kitchen Monitoring

A free, live dashboard for a kitchen's IoT sensors: **cooking-vessel temperatures** and **LPG gas cylinders**. A **Temperature | Gas** switch at the top of the sidebar moves between the two sections, on both the admin dashboard and the client portal. There are no subscriptions or locked features.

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

## Gas section (LPG cylinders)
Each cylinder stands on a weighing platform that sends its gross weight every 20–30 s. The gas section was merged in from the separate LPG Monitoring app; its analysis code ([`gasdata.js`](gasdata.js)) is unchanged, and the views are in [`gas.js`](gas.js).
- **Gas overview** (`#/gas`): alerts (almost empty, running low, offline, fast weight drop, cylinder placed), totals (gas left, runs out first, used today, monthly cost), a card per cylinder with a fill graphic, insights, activity (refills, swaps, drops), gas-left-over-time chart with CSV, daily usage (kg or ₹, 7 or 30 days), usage by hour of day, and a cylinder list.
- **Cylinder page** (`#/gas/c/<id>`): the same for one cylinder, plus platform details and a cylinder-size picker (Auto / 21 kg / 19 kg / 14.2 kg).
- **Manage cylinders** (`#/gas/manage`, sign-in required): add or delete platforms, set name, location, size, tare and refill price, and the Low / Almost-empty alert levels.
- How it works: gas left = platform weight − tare (median of recent readings). Usage comes from hourly medians, with refills and cylinder moves left out. Days left weights the last 7 days at 80%. The size of a newly placed cylinder is recognised from its full weight. Past days are cached in the browser.
- The client portal shows the gas overview and cylinder pages without costs, setup or downloads.

## Client portal
`client.html` is a separate, read-only page for clients:
https://vraj0103patel-coder.github.io/Temperature-dashboard/client.html

- Has the same overview as the main dashboard (gauges, device cards, comparison chart, device list), plus each device's dashboard and data table.
- Opens **without sign-in** (anyone with the link can view it).
- Has the **Temperature | Gas** switch; the gas section shows cylinder levels, usage and safety steps.
- Has **no** AI Assistant, alerts or alert highlighting, Manage devices, add or delete device, data export or downloads.
- Probe-fault readings (exactly 0.00 °C while the other probe reads normally) are shown as "Reading unavailable" instead of a false temperature.
- It runs on the same code as the main dashboard (`window.VM_MODE = 'client'`), designed from the Stitch "Client Overview" screen (`research/stitch/client-preview.png`).

## Backend: Supabase
- **Database** (project `gplxueoolixxatyuuuac`):
  - `devices`: device ID, display name, read key and sort order.
  - `gas_devices`: weighing platforms: device ID, read key, name, location, size, tare, refill price and the admin-set cylinder size.
  - `settings`: alert rules and gas alert levels (`gas_settings`).
  - `server_secrets`: admin username, password hash and token-signing key.
  - Row Level Security is on, with no public access.
- **Edge Function `api`** ([supabase/functions/api/index.ts](supabase/functions/api/index.ts)) is the only way in:
  - **Public (read-only, used by the client portal):** device list and readings; gas platform list (`GET /gas/devices`) and batched readings (`POST /gas/feeds`). Sensor read keys are added on the server and never reach the browser.
  - **Sign-in:** `POST /login` checks the password hash on the server and returns a signed 12-hour token.
  - **Admin (token required):** CSV export, alert rules, add, test or delete devices, add, edit or delete gas platforms, gas alert levels, AI chat proxy. The chat proxy uses the `GROQ_API_KEY` function secret if one is set; otherwise the Assistant uses a key saved in the browser.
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
