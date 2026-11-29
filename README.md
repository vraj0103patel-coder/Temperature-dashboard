# Temperature Dashboard

A live dashboard for ThingSpeak temperature and battery nodes, hosted on GitHub Pages.
Device and field names are read from each ThingSpeak channel exactly as configured there.

## Pages
- **Overview**: online/offline status, alert count, a card per device with every field, a device comparison chart, and a device list.
- **Device**: a tile for every field (value, min, average, max), trend charts with stats, a paginated data table, and export.
- **Alerts**: offline and delayed detection, plus per-field min/max limits (saved in your browser).
- **Export data**: CSV or JSON, any devices, fields and period, raw or averaged, choice of time zone, one file per device or a single combined file.

## Add or change devices
Edit [`config.js`](config.js):

```js
channels: [
  { id: '3597538', key: 'READ_API_KEY' },
  { id: '3597539', key: 'READ_API_KEY' },
]
```

Use **Read** API keys only. They are visible to anyone who opens the site. If a channel is set to Public in ThingSpeak, use `key: ''`.

## Run locally
```
node scripts/dev-server.js   # http://localhost:3000
```

## Deploy
Push to `main`. GitHub Pages serves the repo root (Settings → Pages → Deploy from a branch → `main` / root).

Research notes: [research/RESEARCH.md](research/RESEARCH.md)
