# IoT monitoring dashboards: competitive UI/UX research

Research for the Vessel Monitor dashboard (ThingSpeak temperature/battery nodes). Gathered 30 Nov 2026.
Screenshots are in [`screens/`](screens/).

## Products reviewed

| Product | Positioning | What we looked at |
|---|---|---|
| **Datacake** | No-code IoT platform, strong on LoRaWAN sensors | Device dashboard, climate fleet dashboard, rule engine, mobile app (light and dark), pricing |
| **Ubidots** | Industrial IoT apps, white-label | Real-time dashboards, widgets, data aggregation, pricing |
| **Blynk** | Device makers, mobile-first app builder | Web console, fleet management, pricing tiers |
| **ThingsBoard** | Open-source, enterprise/SCADA | Dashboards, alarm cards, SCADA symbols |
| **TagoIO** | Dashboard design best-practice article with before/after screens | 5-step dashboard redesign |
| **Grafana** | General observability, de-facto chart standard | Panel types, dashboard gallery |
| **ThingSpeak** | Our data source (MathWorks) | Licensing and REST read/export API |

## Key screens and flows

1. **Fleet overview** (Datacake "Climate Test", Azure IoT Central): online/offline counts ("14 online · 0 offline"), a Period picker plus an aggregation Mode, KPI cards with a range bar, trend charts, and a device-list tab.
2. **Device dashboard** (Datacake device view): the device name, then tabs *Dashboard · History · Configuration · Rules*, a **"Live data"** indicator, and widgets that each say how fresh they are ("3 minutes ago"). Each chart has its own **range bar (Default/1H/1D/1W/1M/Custom) and a download icon**.
3. **Readings table**: timestamped rows with status chips ("15.04 °C (Moderate)"), paginated with « ‹ 1 ›.
4. **Alerts**: TagoIO shows *severity counters* (with an icon, not colour alone) plus a sortable alert log (Sensor, Severity, Message, Source, Seen, Date). ThingsBoard alarm cards show severity, source, timestamp and acknowledge state, and have an explicit "No alarms" empty state.
5. **Export**: Datacake offers scheduled CSV/JSON exports. ThingSpeak exposes `feeds.csv/json` and `fields/N.csv` with `start`, `end`, `timezone`, `average`/`median`/`sum`, and a hard cap of 8,000 rows per request.

## Patterns that recur everywhere

- **Summary first, details on demand.** KPIs and status come first, charts second, raw table last (TagoIO's main lesson; Datacake follows it).
- **Status is always visible**: a coloured dot plus a text label (Online/Offline), never colour alone.
- **Freshness on every value**: "x minutes ago" next to readings, and a "Live" badge.
- **A single, global time-range control**: presets plus Custom, applied to every chart on the page.
- **Stats under each chart**: Datacake's footer shows *Average · Min at (time) · Max at (time) · Trend*.
- **Consistent colour per metric** across tiles, charts and legends.
- **Download is one click away** on every chart and table, not hidden in settings.
- **Threshold lines on charts** (Datacake's dashed Min/Max lines) plus value colouring when a reading is out of range.
- **Dark mode** (Datacake's mobile app ships both).

## What the best ones do differently

| Best-in-class move | Who | Applied in our build |
|---|---|---|
| Stats footer under each chart (avg, min at time, max at time, trend) | Datacake | Yes, on every chart |
| Range bar and download button **on the chart itself** | Datacake | Yes: global range bar, plus a download icon per chart |
| Fleet header with online/offline counts | Datacake | Yes: KPI row and banner |
| History behind a button or tab so the main view stays clean | TagoIO | Yes: Dashboard / Data table / Export tabs |
| Severity icon and label on alerts, "all clear" empty state | TagoIO, ThingsBoard | Yes |
| Thresholds drawn on charts | Datacake | Yes, from the alert rules |
| Device estimator on the pricing page | Datacake | n/a (see below) |

## Paywall and upgrade patterns (observed, not used)

- **Datacake**: monthly/yearly toggle (yearly = 11× monthly), a **device-count slider that recommends a plan**, a "Popular" badge on *Light*, and the trust line "First 5 devices free · No credit card required".
- **Blynk**: Free (5 devices), Starter $29, Prototype $99, Production $199–1099 with a "Popular" badge, a feature comparison table, and the "Start Free" call to action.
- **Ubidots**: Professional $99/mo (50 devices, +$2/device), a 30-day free trial as the main call to action, and capacity/features/add-on tables.
- **ThingSpeak**: annual licence units (33M messages per unit); free for non-commercial use under 3M messages/year.
- None of these vendor pages showed an in-app "limit reached" paywall. Their upgrade prompts live on the pricing page.

**Decision:** this is an internal monitoring tool for our own devices, so it has **no paywall**. ThingSpeak's own message and licence limits apply upstream. If this ever becomes a product, copy Datacake's device-slider pricing page.

## Sources
- https://datacake.co/ and https://datacake.co/pricing
- https://ubidots.com/ and https://ubidots.com/pricing
- https://blynk.io/ and https://blynk.io/pricing
- https://thingsboard.io/
- https://tago.io/blog/best-practices-for-designing-dashboards
- https://grafana.com/grafana/dashboards/
- https://thingspeak.mathworks.com/prices
- https://www.mathworks.com/help/thingspeak/readdata.html and https://www.mathworks.com/help/thingspeak/readfield.html
