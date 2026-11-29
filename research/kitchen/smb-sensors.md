# SMB wireless temperature sensor dashboards: UI/UX research

Scope: Temp Stick, SensorPush (app + Gateway Cloud browser dashboard), Monnit iMonnit, and Govee Home. I chose Govee over YoLink because YoLink had no usable public help or UI material. Govee's public material is also mostly marketing.
Purpose: to inform the redesign of the free "Kitchen Monitoring" dashboard. It covers vessel inside/outside temperatures, battery % and V, RSSI, gateway CPU temperature, a device list, per-device dashboards, alerts and CSV export.
Screenshots are in `research/kitchen/smb-sensors/`. Each file is listed inline where it is relevant.

---

## 1. Per product

### 1.1 Temp Stick (Ideal Sciences), a WiFi sensor with no gateway
Screens: `tempstick-dashboard-all-devices.jpg` (web on desktop, laptop, tablet and phone) and `tempstick-mobile-dashboard.jpg`.

**Key screens and flows**
- **Navigation:** On the web this is a dark left sidebar with Dashboard, Alerts, Sensors, Contacts and Account (plus a few more items). In the mobile app it is a top tab strip of 5 icon+label tabs: DASH, ALERTS, SENSORS, CONTACTS, ACCOUNT. There is also a bell icon with a red unread badge ("9+").
- **Dashboard (one sensor at a time):** Two dropdowns sit at the top: **Sensor:** [Living Room] and **Date Range:** [Today]. Below them, one block per metric:
  - A coloured header bar: red for TEMPERATURE with a thermometer icon, and blue for HUMIDITY with a droplet icon.
  - A dark-grey body showing **LAST READING 71.9°F** in large type, with the date and time to its right (Nov 15, 2022 9:57 am).
  - A row of **HIGH / LOW / AVERAGE** for the selected range.
  - Then an area chart per metric (red fill for temperature, blue for humidity) with circle markers on each point. The chart carries a date-range caption ("11/15/22 – 11/15/22").
- **Right column on the web (all sensors):** A stacked list of every sensor. Each entry shows the name, an **Online** status, the last reading time, temperature, humidity, battery, signal bars and the check-in interval. You can monitor the fleet at a glance while the main pane shows one sensor in depth.
- **Sensors section:** Per-sensor settings. You can set the report interval separately for normal and alert conditions, apply a calibration offset, and switch °C/°F (an account setting).
- **Alerts:** Multiple triggers per sensor. Multi-stage alerts send different people different thresholds. Alerts can be scheduled (arm/disarm on a timetable). There are Battery Low and **Connection lost/found** alerts. Messages are customisable (up to 140 characters, mixing fixed text with live values).
- **Contacts:** Up to 10 alert contacts, with per-alert routing. There is user management with permissions and an alert/change history audit.
- **Reports:** Automated email reports, daily, weekly or monthly.
- **Export:** CSV export of historical data. The public pages describe no date-range UI.

**Visual style:** High-contrast and somewhat dated. It uses saturated red and blue headers on dark-grey stat panels over a light-grey page, a dark sidebar, and sans-serif type with ALL-CAPS labels. Density is medium. The KPI blocks are strong; the charts are busy because of the point markers.
**Freshness and offline:** "LAST READING" plus an absolute timestamp sits on every metric block. The list shows Online/Offline text. Connection-lost alerts are pushed. Reviewers report the battery % sitting at 100% until the device suddenly died, so the battery % is unreliable.
**Export:** CSV, plus scheduled emailed reports.

### 1.2 SensorPush (BLE sensors + G1 WiFi gateway, phone app + Gateway Cloud browser dashboard)
Screens: `sensorpush-devices-list.webp` (Devices list) and `sensorpush-sensor-detail-graph.webp` (sensor detail).

**Key screens and flows**
- **Devices list ("CURRENT CONDITIONS"):** The top bar reads Settings | **Devices** | Add Device. Each sensor is a full-width card containing:
  - The name in bold (Basement, Freezer).
  - **LAST READING: 11:42 AM** on the left and **DAILY AVG: 74°F / 48%** on the right.
  - The value in a very large *thin-weight* numeral (74.4°F, 51.7%).
  - **A horizontal mini range track** to the right. A dot shows the current value inside the alert band, and the region outside the band is hatched. A label reads "RISING >" or "< FALLING".
  
  There is a separate **GATEWAYS** section header below the sensors. Each gateway shows its name and **ONLINE/OFFLINE**.
- **Sensor detail:** The header reads Back | Freezer | Configure. Below it is a **segmented control: HOUR · DAY · WEEK · MONTH · YEAR**, then the exact window ("Jun 7 @ 11:45 AM → Jun 8 @ 11:45 AM"). Each metric gets its own thin-line chart. **MAX, AVG (dashed reference line) and MIN are labelled directly on the chart**. You drag left or right to pan through time. Readings beyond the alert limits are drawn red. A **SUMMARY** section follows with the samples saved, "Collected via Gateway", the last signal strength (dBm) and battery voltage.
- **Problem states:** A red "LAST READING" timestamp in the list means the data is stale. Low battery shows as a red warning in the device list. A gateway shows "OFFLINE" in the list.
- **Alerts ("Configure"):** Upper and lower temperature and humidity limits per sensor. The same limits are shaded on the list card's range track and coloured on the chart. Alerts go out by push or email.
- **Browser dashboard (dashboard.sensorpush.com):** A gateway is required. It has graphs plus a **CSV Export tool**: you select the sensors with checkboxes, then pick a date range from a **calendar or presets such as "Last 7 Days"**, then submit. The CSV is **emailed**: first a confirmation, then a download link. The vendor recommends no more than about one month per export. The phone app can also export a sensor's full history.

**Visual style:** Calm and premium. Slate-blue chrome (#5a7088-ish), light-grey cards, navy text, a single green accent for data, and thin, light numerals. The labels are small uppercase and letter-spaced. Density is low and the layout has lots of air. It is the most "designed" of the group.
**Freshness and offline:** Clock time ("LAST READING: 11:42 AM") in every card header, turning red when stale. Gateway ONLINE/OFFLINE.
**Export:** CSV. On the web it is multi-sensor, uses a calendar with presets and is delivered by email link. In the app it is per-sensor full history.

### 1.3 Monnit iMonnit (Basic free / Premiere paid; also the iMonnit Express on-premise variant)
Screens: `imonnit-main-dashboard.png`, `imonnit-status-green.png`, `imonnit-status-gray-offline.png`, `imonnit-readings-tab.png`, `imonnit-chart-under-7-days.png`, `imonnit-chart-over-7-days-minmaxavg.png` and `imonnit-express-export.png`.

**Key screens and flows**
- **Main dashboard (2023 redesign):** A grid of **reorderable cards**. On mobile the cards collapse and expand.
  - Sensors card: a donut chart of Active / Alerting / Warning / Offline counts.
  - Gateways card: the same donut.
  - Rules Triggered card: acknowledged vs unacknowledged, with colour-coded rows.
  - Recent Reports card.
  - Sensor List card: name plus status.
  - Favorites card.
  - Account card.
  
  There is a dark navy left sidebar (Overview with Sensors, Gateways, Actions, Maps, Reports, and so on) and a white top bar with the logo and a user icon.
- **Sensor list rows/cards:** A **coloured vertical bar on the left edge** carries the status. Each row has a type icon (thermometer), the reading ("71.6° F"), a **pill-shaped timestamp chip** ("11/13/2023 10:17 AM" or "6 minutes ago"), **signal bars** and a **battery icon** at the right, and a kebab menu.
- **Status colour logic (documented):**
  - **Green:** OK.
  - **Yellow:** warning, meaning battery below 10%, no probe detected, or a hardware error.
  - **Red:** the latest reading triggered a rule.
  - **Grey:** **inactive or offline**, which means 2 missed heartbeats plus 2 hours, or never reported.
  
  The battery icon is "as of the timestamp", not now.
- **Sensor detail:** A top segmented nav with icons for Overview, **Details** (chart) and List (readings). An overview panel shows the sensor name, gateway, network link, a status icon with a coloured dot, the state text, **"Last Message: 0 Minutes ago"** in a grey pill and **"Next Check-in: 08/22/2022 12:04:47"**, plus signal bars and battery at the top right.
- **Readings list:** Each row shows the value, a clock-icon timestamp chip, and icons for gateway (fingerprint), signal and battery. Hovering reveals the gateway ID, the **signal %**, and the **battery % and voltage**.
- **Readings chart:** A card titled "Readings Chart". At the top right is a **from–to date text pair plus a calendar icon**, and a small download icon. There are dual Y axes (humidity on the left, temperature on the right) and a legend at the top. Below the chart is a **range-slider navigator (brush) with a mini overview**. For ranges under 7 days it plots raw points. For **7 days or more it switches automatically to Max/Min/Avg lines** (six series), which becomes very noisy.
- **Rules (alerts):** A wizard-style rule creation. Triggered rules need **acknowledgement**. There are also inactivity rules for offline detection.
- **Export:** A **cloud-download icon** on the sensor's readings card produces a CSV of the selected range, capped at 5,000 records. iMonnit Express exports the last 100 days. "Reports" provides scheduled exports and a one-off "Sensor Export: By Date Range" (up to 70k points, past year, one sensor per report, generated asynchronously within about 60 minutes and kept for 30 days).

**Visual style:** Enterprise and utilitarian. Navy sidebar, white cards on a light grey (#eceef2) page, blue (#1a73c8-ish) primary buttons and a teal "← Sensors" back button. Status uses traffic-light colours. Charts use a default-library look. Density is high and iconography is mixed.
**Freshness and offline:** It is the most explicit of the group. It shows relative time ("6 minutes ago"), absolute time, **the next expected check-in**, and a grey state with a defined offline rule (missed heartbeats).
**Export:** CSV. You get an instant per-sensor download (record-capped) or asynchronous reports.

### 1.4 Govee Home (consumer BLE/WiFi thermo-hygrometers)
Screen: `govee-alert-push-notification.jpg`. The marketing image shows a push alert reading "Relative humidity alarm … The current RH is 74.9%, it's over the setting RH". Behind it is an infographic line that is red when in "Alarm" and blue when "Appropriate".
- **Screens:** A device list of tiles with a live temperature and humidity plus a connection icon. The device page has a large current value, min/max, and a history chart with a day/week/month/year switcher. On some models the device page also has a comfort indicator. Set-range alerts are push only.
- **Export:** The "Export Data" item in the device page leads to a form. You enter an **email address and time period**, then tap Export at the top right, and you get a **CSV by email**. The units follow the app setting, and data is retained for up to 2 years. Some older models have no export.
- **Freshness and offline:** BLE models only update when the phone is nearby. The UI shows a connection icon or "offline" on the tile, and the freshness model is weak. This is a cautionary example.
- **Style:** Consumer app look: white cards, rounded corners, an orange or teal accent, playful icons, low density.

---

## 2. Pricing, paywalls and upgrade patterns (noted only; the target site has none)
- **Temp Stick:** Hardware only (~$149). There is no subscription, and unlimited history, alerts, users and reports are positioned as *free for life*. The marketing turns "no monthly fees" into the main selling point.
- **SensorPush:** Hardware only. The cloud and browser dashboard is free but **requires buying the G1 gateway**, so the paywall is in hardware. The export size limits (about one month per request) work as soft friction.
- **iMonnit:** A freemium SaaS model.
  - **Basic (free):** a 120-minute minimum heartbeat, 90 days of history, 1 user and 1 network.
  - **Premiere (~$39–79/yr per tier, priced by sensor count):** a 10-minute heartbeat, 1 year of history, multiple users and advanced settings.
  
  The account card on the dashboard shows the subscription and credit warnings. Paid **custom reports** start at $50 for large or old exports. When Premiere lapses, the sensors silently drop back to Basic intervals.
- **Govee:** Hardware only. Free app and export, with retention limited by the device or cloud.
- **Takeaway:** Free-for-life history, alerts and export is the strongest trust signal. Do not imitate record caps, "upgrade to see more history" or export limits.

---

## 3. Cross-product patterns and what the best ones do differently

**Common patterns**
- A fleet list or overview, then a per-sensor detail page with charts, then settings ("Configure" / "Sensor Edit").
- Each sensor card holds the name, the big current value, a last-reading timestamp, and battery and signal icons.
- Detail charts have range presets (Hour/Day/Week/Month/Year or "Today/Last 7 days") plus a custom calendar range.
- Min/Max/Avg for the selected range is shown as stat tiles (Temp Stick) or chart annotations (SensorPush).
- A status colour language: green OK, amber warning (battery or hardware), red alerting, **grey offline/stale**.
- CSV is the universal export format. It is often **emailed** asynchronously (SensorPush web, Govee, iMonnit reports). Only iMonnit offers an instant download icon.
- Gateways are listed separately from sensors, with their own ONLINE/OFFLINE state (SensorPush, iMonnit).

**What the best ones do differently**
- **SensorPush:**
  - It shows the **alert band in the list card itself**: a mini range track with the current-value dot and a hatched out-of-range zone. You see "how close to limit" without opening anything.
  - It shows the **trend word** (RISING / FALLING) next to the value. For cooking vessels this is more useful than the number alone.
  - It labels **MAX / AVG / MIN directly on the chart**, with AVG as a dashed line, instead of using a legend and tooltip hunt.
  - A **single segmented control** chooses the time range, with the exact resolved window printed under it ("Jun 7 @ 11:45 → Jun 8 @ 11:45").
  - Restraint: one accent colour, thin large numerals and lots of whitespace. Red appears only when something is wrong (a stale timestamp, low battery, or out-of-limit chart segments).
- **iMonnit:**
  - It has a **defined offline rule** (N missed check-ins means grey) and shows **"Next check-in"** as well as "Last message X min ago". The user knows when to start worrying.
  - A left-edge status stripe on each row is scannable even in a dense list.
  - **Hover details** on the battery icon (% *and* V) and the signal icon (%) keep the rows clean while exposing the raw values.
  - A chart **brush/navigator** under the main chart allows zooming within the chosen range.
  - A **fleet summary card** (Active/Alerting/Warning/Offline counts) sits at the top of the dashboard.
  - Alerts require **acknowledgement**, with acknowledged and unacknowledged rules separated.
- **Temp Stick:**
  - **Last reading, high, low and average** for the selected range sit in one KPI block above the chart. Instant answer to "what's the peak today?".
  - **Connection-lost/found alerts** are treated as first-class alerts, not just a list state.
  - **Sensor and range selectors are pinned at the top**, so switching sensors keeps the same range.
- **Where they fall short (avoid):**
  - iMonnit's automatic switch to 6-line Min/Max/Avg at 7 days or more, and its dual Y axes, are hard to read.
  - Temp Stick's circle markers on every point and its saturated header bars look dated.
  - Govee shows freshness weakly.
  - Battery % that stays at 100% until death (Temp Stick reviews). Showing the **voltage** too avoids false confidence.
  - Emailed exports add friction. A free direct download is strictly better at this scale.

---

## 4. Recommendations for a clean, professional, free dashboard (10)
1. **Device cards that show state at a glance.** Each card shows the name and location, a big Inside and Outside temperature with a **trend arrow or word** (Δ over the last 15–30 min), a **mini range bar** with the alert band shaded and a current-value dot (SensorPush style), and a footer row with the battery % (V on hover), RSSI bars (dBm on hover) and "Updated 3 min ago".
2. **A defined freshness and offline rule.** Mark a device **Stale** (amber) after more than 2 expected intervals and **Offline** (grey, values dimmed) after N intervals. Show "Last seen 14:02 · next expected ~14:17" on the detail page. Never leave an old value looking live.
3. **One status language with four states:** OK (neutral/green), Warning (amber: low battery, weak RSSI, stale), Alert (red: out of limit), Offline (grey). Show it as a **left stripe or dot** on cards and rows. Use red only for real problems.
4. **A fleet summary strip** at the top: counts of Online / Alerting / Low battery / Offline, plus the gateway status and CPU temperature as a single compact "Gateway" tile, kept separate from the vessels. Each count is clickable and filters the list.
5. **Detail-page chart controls:** A segmented control **1H · 6H · 24H · 7D · 30D · Custom**. Print the resolved window ("29 Nov 14:00 → 30 Nov 14:00") under it. Keep the existing drag-to-zoom and add a reset. Plot inside and outside as two clearly coloured lines on **one** axis (same unit). Shade the alert limits as a band, and turn out-of-limit segments red.
6. **A KPI row above the chart** for the selected range: Current, Min, Max, Avg (Temp Stick style), with **MIN, MAX and AVG annotated on the chart** (dashed AVG line). Put battery and RSSI in their own small secondary charts, or in a collapsible "Health" section, so they don't clutter the temperature view.
7. **Instant, free CSV export with no email step.** Use an Export button on the device page and on the list (multi-select devices). The same preset/custom range picker is pre-filled with the chart's current range. Offer column choice (temperature in/out, battery %, V, RSSI) and a unit toggle. Use ISO timestamps and include the device name and ID in the filename and a column. No record caps.
8. **Alerts as a first-class, simple flow.** Per device, set low and high limits for inside and outside, plus "offline for more than X min" and "battery below Y%". Show an **alert log with acknowledge**, separating unacknowledged from acknowledged. Put a bell with an unread count in the header.
9. **Visual restraint (SensorPush, not iMonnit):**
   - One neutral surface and a single accent colour, with status colours reserved for state.
   - Large tabular numerals for values, small uppercase letter-spaced labels and generous spacing.
   - No point markers on dense lines, no dual Y axes and no auto-switching to six aggregate lines.
   - Hover tooltips for the raw details (V, dBm, exact timestamp).
10. **Avoid:**
    - Any upgrade prompts, history or export caps, or "premium" badges.
    - Pie or donut charts for status counts (use number chips instead).
    - Percent-only battery (always offer the voltage).
    - Relative time without an absolute time on hover.
    - Burying offline state in a settings page.
    - Hiding the gateway: when the gateway is down, show one banner ("Gateway offline since 13:40, readings paused") rather than every card going stale silently.

---

## 5. Source URLs
- Temp Stick home and features: https://tempstick.com/
- Temp Stick common questions (alerts, intervals, CSV, reports, users, calibration): https://tempstick.com/common-questions/
- Temp Stick troubleshooting: https://tempstick.com/help/
- Temp Stick web login: https://mytempstick.com/
- Temp Stick apps: https://apps.apple.com/us/app/temp-stick/id1137756208 and https://play.google.com/store/apps/details?id=com.tempstick
- Temp Stick review (graph ranges, battery behaviour): https://theweatherstationexperts.com/temp-stick-review/
- Temp Stick screenshots: https://tempstick.com/wp-content/themes/tempstick/assets/images/temp-stick/temp-stick-dashboard-all-devices-wht-bg.jpg and https://tempstick.com/wp-content/themes/tempstick/assets/images/temp-stick/hand-holding-iphone-dashboard-gry-bg-01.jpg
- SensorPush home (screenshot source): https://www.sensorpush.com/
- SensorPush CSV export in the browser dashboard: https://support.sensorpush.com/hc/en-us/articles/6825994502679-How-do-I-use-the-CSV-Export-tool-in-the-Gateway-Cloud-Browser-Dashboard
- SensorPush troubleshooting (last reading red, battery, offline gateway): https://support.sensorpush.com/hc/en-us/articles/4404725469463-My-sensor-isn-t-working-Help
- SensorPush FAQs: https://support.sensorpush.com/hc/en-us/categories/115000852787-FAQs
- SensorPush API: https://sensorpush.com/api-information
- SensorPush app (hour/day/week/month/year, red alert limits): https://apps.apple.com/app/id1079618265
- SensorPush HT1 manual (third-party mirror): https://www.hydroexperts.com.au/assets/files/ht1-manual.pdf
- iMonnit status colours: https://support.monnit.com/article/411-sensor-status-colors
- iMonnit sensor details (hover signal and battery %/V): https://support.monnit.com/article/247-displaying-sensor-application-id-and-other-sensor-details-in-imonnit
- iMonnit charts Min/Max/Avg: https://support.monnit.com/article/325-charts-in-imonnit-and-min-max-average-display
- iMonnit reports and historical data: https://support.monnit.com/article/344-reports-and-historical-sensor-data
- iMonnit Express CSV: https://support.monnit.com/article/311-imonnit-express-downloading-sensor-data-to-csv
- iMonnit heartbeats and aware states: https://support.monnit.com/article/347-understand-sensor-heartbeats-aware-states-assessments-and-rearm
- New iMonnit dashboard (2023): https://www.monnit.com/blog/the-new-imonnit-more-functionality-control-growth
- iMonnit Premiere features: https://support.monnit.com/article/217-premiere-features-missing
- iMonnit software comparison and pricing: https://www.monnit.com/software-comparison
- iMonnit user guide PDF: https://assets.omega.com/manuals/iMonnit_User_Guide.pdf
- Govee H5075 product and app features: https://us.govee.com/collections/thermo-hydrometer/products/govee-bluetooth-hygrometer-thermometer-h5075
- Govee export via email (manuals): https://www.manualslib.com/manual/2935388/Govee-H5074.html and https://manuals.plus/asin/B0C39TSV2W
- Govee export news: https://www.notebookcheck.net/Govee-Smart-Thermo-Hygrometer-2s-Lite-with-data-export-feature-now-available.970074.0.html
