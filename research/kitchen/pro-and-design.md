# Pro temperature-monitoring products and dashboard design references

Research for the "Kitchen Monitoring" redesign: temperature inside and outside the vessel, battery %, battery V, RSSI, gateway CPU temp, device list, per-device dashboards, alerts, CSV export.
Screenshots are in `research/kitchen/pro-and-design/` (8 files, all checked with `file`).

**Access notes.** testo.com blocks automated clients (HTTP 429 and a Vercel checkpoint), so testo screens come from its App Store listing ("testo Saveris Food Solution"). Dribbble returned empty 202 responses and Behance returned 403, both through curl and WebFetch, so no Dribbble or Behance image could be downloaded. Those shots are described from their titles and indexed text only. As a substitute, a public, professionally designed IoT template (the ThingsBoard "Temperature & Humidity Sensors" solution template) was captured as the visual design reference.

---

## 1. Per product / design

### 1.1 testo Saveris (Saveris 2 Cloud, Saveris Cloud, Saveris Restaurant/Food)
Screenshots: `testo-saveris-food-ipad-1.jpg` (Dashboard), `testo-saveris-food-ipad-2.jpg` (HACCP open-controls list).

**Screens and flows**
- From the manual table of contents, the cloud dashboard has two parts: **Measuring points** (one tile per logger channel with its current value) and **Active alarms**. These are followed by Alarm list, Alarm settings, and System warnings (battery, radio, power).
- Alarm model: upper and lower **alarm** limits, plus upper and lower **warning** limits. That gives two severity bands, which is effectively a traffic light. Alarms go out by e-mail, SMS, or app push. On the hardware, the logger's LED flashes red, and a QR code on the logger opens its data in the cloud.
- Restaurant/Food app: the dashboard is organised **by shift** ("Day shift 06:00–14:00 · Current shift (03.01.2023)", with prev/next arrows and a calendar icon). Category cards (HACCP, Hygiene controls) carry a progress bar and an "N open" pill. Red "! 2 Overdue" and "! 2 Due Soon" badges sit at the top-left of each card.
- In the list view, each row has a coloured **left status strip** (green), a status pill (red "Overdue", slate "Paused 2 min ago"), and a chevron. The app bar has a bell with a red count bubble (22) and a filter icon.

**Components**: status pills with icons, count pills, progress bars, shift/date stepper, left-edge status strips, notification badge.

**Visual style**: light grey canvas (#EEF0F2-ish), white cards with soft shadows, a slate app bar (#56646C), and a single red for problems. Green and teal are used only for "done/OK" progress. Material-style outline icons, a heavy grotesque display face for headings, a neutral sans for UI, and generous 24px padding. Density is low. The look is calm and auditor-friendly.

**Brand idea for us**: testo's red-on-slate shows that a nearly monochrome UI plus one strong alert colour reads as "professional". The shift and date framing ("today, current shift") fits a kitchen very well.

### 1.2 Disruptive Technologies (DT) Studio
Screenshots: `dt-studio-device-view.webp`, `dt-studio-notification.webp`, `dt-studio-configuration.webp`.

**Screens and flows**
- Left nav: Sensors & Cloud Connectors, Project Dashboard, Notifications, File Export, Project Settings, API Integrations. The org and project switcher sits in a breadcrumb chip in the dark top bar, next to a QR-scan button (scan the sticker on the sensor to open its page).
- **Device list and detail split view.** On the left is a searchable list where each row has a square **type icon tile** (thermometer, door, proximity rings, "CO₂" text), a name, and an optional grey subtitle. The right pane has a hero strip with a device illustration, a **large reading "15.30°C"**, "Today at 14:37:28", and a **4-bar signal icon** at the far right. Below it are sensor ID with a copy button, "Battery Level (6 hours ago) 100%", a "Show More" button, and editable labels (Asset: Oven, Room: Tesla).
- **Historical Data** card: a single dark line on alternating light-grey horizontal bands (no heavy gridlines), a "No Filter" dropdown, a **range dropdown with a calendar icon (Week)**, and a range-slider navigator underneath.
- **Notifications** (alert rule builder): read as a sentence, "When [Temperature] is [Below] Lower (°C) [12]". It includes a **live Preview chart with the threshold drawn as a red line labelled "Lower Limit"**. The time chips are 5 min / Hour / Day / Week / Month, with the hint "Click and drag to zoom into an area". The rule has an Enabled toggle.
- Sensor Configuration: heartbeat and measurement interval selects with a **visual preview** (a dot timeline showing "transmitted every ~15 min / measured every ~1 min").
- Project Dashboard: you add cards. A single-sensor card shows **current, max, min, avg** for a time frame you choose at top-right. Multi-sensor cards overlay several lines.
- File Export is a top-level nav item: pick devices and a range, then download CSV.

**Visual style**: near-white canvas, charcoal top bar (#26323A), dark navy-grey text, one blue accent (#3F8CC0-ish) used for links, toggles, and the slider. Thin 1.5px outline icons, Open Sans/Nunito-like rounded sans, 8px radius cards, low density. The thermometer glyph is a slim outline with tick marks. Very restrained, and the data line itself is the hero.

**Brand idea**: the logo is a plain white rounded square with a red dot, which also matches the sensor sticker. A tiny mark echoing the physical device is a strong, cheap brand device.

### 1.3 Elitech iCold / ElitechLog cloud
Screenshot: `elitech-icold-app-device-realtime.webp`. Web platform: new.i-elitech.com. The web UI was not capturable (login only). Elitech's product-page images are feature icons, not UI.

**Screens and flows**
- App device page: an orange gradient header, and a "Real Time" card with a **big circular readout** in the centre (Temperature) flanked by setpoints "27.0 °C ON / 25.0 °C OFF". It has an online/offline label, a Wi-Fi icon, a power toggle, and the device model plus GUID in small grey text.
- "Common Operations": a 3×3 icon grid (Data List, Graph, Parameter, Alarm History, Device Details, Smart Analysis ("Release Soon"), User Manual, **Subscription**, More Functions).
- Device Information tabs: Push / Recharge / settings / energy / track. It has a **from–to datetime range bar with a "Search" button** above a map trace.
- Platform (from vendor copy): a dashboard of all devices' status at a glance, alarms by e-mail/SMS/app, alarm history, graphs, and history export (Excel/PDF). Higher tiers add multi-level alarms, early warning, and FDA 21 CFR Part 11 e-signature.

**Visual style**: saturated orange (#FF6A13) brand gradient, white cards, thin line icons, and stock-looking decorative blobs. It is busier and more consumer-like. Users rate the app 3.4/5 on iOS (Wi-Fi setup issues, "no longer supported" complaints).

**Brand idea**: the circular hero readout is eye-catching and simple. The icon-grid launcher and the gradient blobs are what make it look cheap. Avoid them.

### 1.4 Design reference: ThingsBoard "Temperature & Humidity Sensors" template (substitute for Dribbble/Behance)
Screenshots: `thingsboard-temp-humidity-overview.webp`, `thingsboard-threshold-edit-modal.webp`.

- Layout: two stacked cards on the left (**Sensors table** and **Alarms table**), with a large map on the right. The Sensors table columns are name, Active dot, Temperature, Humidity, plus row actions (trend-line icon to open the chart, pencil, trash). The card header has +, search, and an **export-file icon**.
- Alarms table: "Realtime – last 1 day" with a clock icon. Columns: Created time, Originator, Type ("High Temperature"), **Severity as coloured text (Critical red, Major orange)**, Status ("Active/Cleared · Unacknowledged"), with ack ✓ and clear ✕ actions per row.
- Edit modal: a toggle plus a threshold field per alarm ("High temperature threshold, °C: 30"). The header is a teal-green bar.
- Map pins are red teardrops with a thermometer glyph and a name label.
- Style: Material, Roboto, white cards on a light grey background, 12px radius. It is functional but plain, and the saturated red "active" dots overuse alarm red for a neutral state (a common mistake).

### 1.5 Dribbble / Behance shots (text-only review; images blocked)
- **"Intuitive IoT Monitoring Dashboard"** (Dribbble 25235346): real-time reading tiles plus historical charts. This is the typical Dribbble pattern: a hero KPI row, one large area chart with a gradient fill, and a device list with status pills.
- **"Dashboard detect and monitor room temperature in a hospital"** (Dribbble 24076524): a per-room temperature grid with out-of-range alarms and a central dashboard versus in-room displays. The room-card grid with colour-coded state is the closest analogue to a "vessel card" grid.
- **"Real-time Temperature Reading Dashboard Mobile app – IOTON"** (Behance 178120207) and **"Weather station dashboard"** (Behance 38046625): the weather station encodes temperature on a **blue→red** scale. That is a useful idea for a *value* tint (cold to hot), kept separate from *alarm* colours.
- **"ColdTrace – Cold Chain Logistics Dashboard"** (Nija Works) and Leverege's "Intelligent Cold Chain Monitoring" were seen in Dribbble collections.
- Common visual vocabulary in these galleries: a dark or off-white canvas, **one accent hue**, rounded 16–20px cards, big tabular numerals with small unit labels, sparkline under each KPI, pill status chips, Phosphor/Lucide-style 1.5px line icons, and a soft glow only on the alerting element.

---

## 2. Pricing / paywall patterns (note only; the target site will have no paywall)
- **testo Saveris 2**: a free *Basic* licence (15 min–24 h interval, 3-month storage, single-channel analysis, no SMS) and a paid *Advanced* licence (1 min interval, 2-year storage, automatic PDF/CSV reports, alarm delay, SMS (25 per logger per year), multi-channel analysis). It is priced by logger count. The paywall therefore gates **history length, report automation, and SMS**.
- **Elitech iCold**: per device per year. Basic is free for Wi-Fi with a **7-day query/export window**. Premium ($19.98 Wi-Fi / $45.98 4G) gives 3 years and 15 SMS. Exclusive ($39.98) gives 5 years, 50 SMS, early warning, and 21 CFR. "Subscription" sits right in the app's main icon grid.
- **DT Studio**: a subscription per sensor and per Cloud Connector, negotiated, with 30-day storage in the old model. The starter kit (about 649 USD) includes 1 year. "Billing" is a permanent nav item.
- Pattern: the free tier caps **history window**, **export**, and **SMS**. Since our site is free, show the full history range and CSV export prominently. That is a real differentiator, and a small "Free · no limits" line in the footer or about text is enough.

## 3. Cross-product patterns and what the best ones do differently
**Shared patterns**
1. **List and detail**: a device list (type icon, name, current value, status) next to a detail pane with a big current reading, a timestamp ("Today at 14:37"), then a history chart.
2. **Alarm = threshold line on the chart.** DT draws the limit as a labelled red line. The best products also shade the out-of-range band.
3. **Two-level severity** (warning vs alarm), shown as coloured pills and text, not whole coloured cards.
4. **Range control** = preset chips (Hour/Day/Week/Month), a calendar-icon dropdown for custom ranges, and drag-to-zoom.
5. **Export is a first-class action** (DT nav item, ThingsBoard header icon, testo auto-reports), usually a download-tray icon.
6. **Device health is secondary**: battery shows as "100% (6 h ago)" in small text and signal as a bars icon at the edge. They are not gauges.
7. **Time framing**: "last seen", relative time, and the current shift or day.

**What the best (DT, testo) do differently**
- **Monochrome UI plus a single accent; red is reserved for "something is wrong."** No decorative colour.
- **The number is the hero.** Large tabular numerals, small unit, muted label. Charts are thin single lines with no 3D, gloss, or gauges.
- **Sentence-style alert rules with a live preview** ("When Temperature is Above 75 °C") instead of forms.
- **Calm by default, loud only on exception.** OK state is quiet grey or green text, and an alarm gets colour plus position (it floats to the top).
- **Physical-to-digital link**: a QR code or sticker on the device that maps to the device page, and a logo that mirrors the hardware.
- They avoid launcher icon grids, dial gauges for every metric, and gradients behind data (Elitech does these and looks cheaper).

## 4. Recommendations (max 10)
1. **One icon family: Lucide** (MIT, 1.5–2px stroke, inline SVG). Use `thermometer`, `flame` (vessel/inside), `wind` or `cloud` (outside/ambient), `battery-full/medium/low/warning`, `zap` (voltage), `signal-high/medium/low` or `wifi` (RSSI), `cpu` (gateway), `clock` (last seen), `calendar-range` (date picker), `download` (CSV), `bell`/`bell-ring` (alerts), `chevron-right`. Phosphor (regular weight) is an equal alternative. Never mix families.
2. **Device cards like DT's hero strip**: a large "Inside 72.4 °C" in tabular numerals as the hero, "Outside 31.2 °C" as secondary, then a 24-hour sparkline, then a footer row of tiny icon+value chips (battery %, V, RSSI bars, "2 min ago"). Health metrics stay small and grey unless they breach a limit.
3. **Drop most gauges.** Keep at most one radial readout on the per-device page (Elitech-style circle around the inside temperature). Everything else should be numbers plus sparklines. Battery shows as a 4-segment bar icon, and RSSI as 4 signal bars (DT).
4. **Colour system**: neutral slate canvas (dark: #0F1419 / card #161C23; light: #F4F6F8 / #FFFFFF), **one brand accent: warm amber/copper (#F59E0B to #E8590C)**, which reads "kitchen/heat" and is distinct from the alarm red. Status colours: OK green #22C55E (text and dot only), Warning amber #F59E0B, Alarm red #EF4444 (the only saturated fill), Offline grey #6B7280. Optionally tint the temperature value along a cool→hot scale (Behance weather pattern), but never with alarm colours.
5. **Threshold bands on every chart**: draw warning and alarm limits as dashed lines with labels, and lightly shade the out-of-range zone (DT Notifications preview). Use preset chips 1h / 24h / 7d / 30d, plus a `calendar-range` button for custom ranges. Keep the existing drag-to-zoom and add the hint "Drag to zoom".
6. **Alerts page in testo style**: list rows with a left status strip, a severity pill ("! Alarm", "Warning", "Resolved"), the device name, "Inside temp 82 °C > 75 °C", and relative time. Add a bell with a count badge in the header. Phrase rules as sentences: "Alert when **Inside temp** is **above** **75 °C** for **5 min**".
7. **Make CSV export obvious and free**: a `download` icon button on every chart card and an Export page (device multi-select, date range, "Download CSV"). Show the row count and range before downloading.
8. **Logo concept, "Kitchen Monitoring"**: a rounded-square badge (amber→copper gradient, or flat #E8590C) holding a **white cooking-pot silhouette**: a wide rounded body, two small side handles, and a lid line. A **slim thermometer** rises out of the lid centre, and its bulb sits inside the pot as a small circle. Optionally add **two short signal arcs** at the top-right of the thermometer for "connected". It is about 6 SVG primitives (rect, path for the pot, line for the lid, rounded rect plus circle for the thermometer, two arcs) and works in one colour at 16px (drop the arcs below 24px). Wordmark: "Kitchen" in semibold and "Monitoring" in regular muted, set in Inter or Manrope. As a favicon, use the badge alone.
9. **Typography and spacing**: Inter (or Manrope) with `font-variant-numeric: tabular-nums` for readings, values at 32–48px with the unit at 40% size and muted, labels as 12px uppercase tracking. Use a 16–20px card radius, 24px padding, an 8-pt spacing grid, and 1px hairline borders instead of heavy shadows and glows. Keep a light glow only on an alarming card.
10. **What NOT to add**: no icon-grid launchers, no gauge for every metric, no 3D or gloss, no animated scanlines or "HUD" chrome, no decorative gradients behind charts, no rainbow chart palettes, no red for neutral "active" dots (ThingsBoard's mistake), no maps (fixed kitchen), no fake "Premium/Subscription" UI, and no more than one accent colour plus status colours.

## 5. Source URLs
- testo Saveris Cloud product page: https://www.testo.com/en-US/products/saveris-cloud (blocked to automated fetch; info via search snippets)
- testo Saveris 2 Cloud licences: https://testo.com/en-US/products/saveris-2-cloud , https://testo.com/en-UK/testo-saveris-2-advanced-cloud-licence-for-12-months/p/0526-0735
- testo Saveris 2 manual (TOC: Dashboard / Measuring points / Active alarms): https://instrumentchoice.com.au/cdn/shop/files/testo-Saveris-2-Instruction-manual.pdf
- testo Saveris Restaurant / Food: https://testo.com/en/solutions/saveris-restaurant , https://www.testo.com/en-ZA/solutions/saveris-restaurant-software
- testo Saveris Food Solution app (screenshots): https://apps.apple.com/us/app/id1436026886
- DT temperature sensor page (Studio screenshots): https://www.disruptive-technologies.com/sensors/temperature-sensor
- DT Studio Dashboards help: https://support.disruptive-technologies.com/hc/en-us/sections/17001735016476-Studio-Dashboards , https://support.disruptive-technologies.com/hc/en-us/articles/16421543117724-Displaying-temperature-readings
- DT subscription FAQ: https://support.disruptive-technologies.com/hc/en-us/articles/360011165419-Renewal-and-Subscription-FAQ
- DT developer docs: https://docs.developer.disruptive-technologies.com/
- Elitech iCold: https://www.elitechus.com/pages/elitech-icold ; app: https://apps.apple.com/us/app/elitech-icold/id1135776301 ; platform manual: https://cdn.shopify.com/s/files/1/0015/6958/7264/files/New_platform_operating_instructions.pdf
- ThingsBoard Temperature & Humidity template: https://thingsboard.io/docs/recipes/solution-templates/temperature-humidity-sensors/
- Dribbble: https://dribbble.com/shots/25235346-Intuitive-IoT-Monitoring-Dashboard , https://dribbble.com/shots/24076524-Dashboard-detect-and-monitor-room-temperature-in-a-hospital , https://dribbble.com/kbsmth/collections/7957079-IoT
- Behance: https://www.behance.net/gallery/178120207/Real-time-Temperature-Reading-Dashboard-Mobile-app , https://www.behance.net/gallery/38046625/Weather-station-dashboard
- Icon sets: https://lucide.dev , https://phosphoricons.com
