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
  - You enter your Groq API key once on the Assistant page. It is stored **in that browser only** and is never part of the website or this repo.
  - Get a free key at https://console.groq.com/keys.

## Devices
The default devices are listed in [`config.js`](config.js) (`id`, read-only `key`, display `name`).
Devices added or deleted on **Manage devices** are saved in that browser only. Use **Restore default devices** to return to the list in `config.js`.

## Sign-in
Manage devices is protected by a username and password checked in the browser (only a SHA-256 hash of the password is stored).
Because this is a static site, this keeps casual visitors out but is **not** server-grade security.

## Design
- The UI was designed in Google Stitch (see `research/stitch/`), based on research into kitchen and food-safety monitoring products (`research/kitchen/*.md`).
- Fonts: Sora for headings and numbers, Plus Jakarta Sans for body text.
- Logo: [`logo.svg`](logo.svg).

## Run locally
```
node scripts/dev-server.js   # http://localhost:3000
```

## Deploy
Push to `main`. GitHub Pages serves the repo root.
