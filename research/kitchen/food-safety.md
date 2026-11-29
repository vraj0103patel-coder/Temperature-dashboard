# Food-safety temperature monitoring: UI/UX research

Products: ComplianceMate, SafetyCulture sensors (now branded "Mitti (by SafetyCulture)"), Therma (now GlacierGrid; `hellotherma.com` and `dashboard.hellotherma.com` redirect there), and Zenput temperature monitoring (now "Crunchtime Ops Execution / Temp Monitoring"). I chose Zenput/Crunchtime over a separate Crunchtime product because its help center has the richest screenshots.

Screenshots are in `research/kitchen/food-safety/` (12 files, all checked with `file`). Most of the evidence comes from vendor help-center articles, which show real app screens. Marketing images were used only where they show actual UI.

---

## 1. Per product

### 1.1 ComplianceMate
Screens: `complianceMate-dashboard-sensor-grid.jpg`, `complianceMate-dashboard-sensor-list.jpg`, `complianceMate-mobile-alert-card-corrective-action.png`

**Key screens and flows**
- **Overview (Server App Dashboard):** sensors are the second section of the location dashboard, sitting above "Active Lists" (checklists). The section only appears when the workspace is a *location*. At a *group* level, sensors appear through Statistics reports instead.
  - **Grid/List toggle:** two buttons at the top right. An admin sets the default under Configurations > Location Dashboard Settings.
  - **Grid card:** shows "Name: Walk In Freezer" and "Template: Freezer", then a red **RESOLVE ALERT** link if an alert is open. Below that is a 24 h line chart with drag-to-zoom and a "Reset zoom" button. Under the chart are Device ID and Location (both links to the readings report), Min Temp / Max Temp (the acceptable range), and then three status icons: battery, signal bars and pause/resume.
  - **List banner:** one row per sensor with the columns Template | Sensor (device ID) | Chart (inline 24 h sparkline) | Min/Max | icons. A paused sensor gets a full-width strip above its row reading "Paused until: 01/22/24 5:37pm EST".
  - **Chart line colour encodes state:** an orange-red line means out of range or alerting, and green means OK.
- **Sensor detail / readings:** Statistics > Sensors > "Sensor Readings" report. Filters are Date Range, Groups, Locations, Device Templates and Sensors. Each sensor appears as the same card. A "Create Document" button **emails** a CSV or XLSX ("check your inbox after a few minutes"); there is no direct download.
- **Alert flow:** readings are taken every 10 min and uploaded every 20 min.
  - **Alert conditions:** *Average*, *Any* or *All* readings outside min/max over a window of 30 min, 1 h, 2 h or 3 h. A sensor can have several conditions, e.g. "Any" for a door left open plus "Average" for a slow drift. A separate "Inactive" alert fires when a sensor stops reporting.
  - **Notifications:** SMS, email, an automated **phone call tree** (each person can acknowledge or pass the call down) and tablet notifications. "Store alerting hours" limit when alerts fire.
  - **Auto-pause:** after notifying, the system pauses further notifications while the issue is resolved. Users can also pause alerts manually, e.g. during battery replacement.
- **Corrective action:**
  - **Where:** click **RESOLVE ALERT** on the card. This opens Notifications > Sensor Alerts > Triggered Alerts, filtered by default to "Corrective Action Needed".
  - **The form:** clicking **Add Corrective Action** opens the *Resolve Device Alert* form. "Resolved by" is prefilled, there is a free-text action field and a "Closed" checkbox.
  - **Bulk and edit:** an Actions menu offers Show All, Show Corrective Needed, Show All Active and Add Corrective to Multiple. Existing corrective actions can be edited, which re-stamps "Handled by".
- **Mobile v6:** the Sensors tab has four **count chips**: Alerts (2), Incidents last 24 hours (4), Paused (2) and Overview (3).
  - **Alert card header:** a red "CRITICAL" badge and "Triggered: 1 hour ago".
  - **Card body:** name, Device, Template, a battery icon and signal bars, and a mini chart with the out-of-range area tinted pink. Min and max temp sit beside the chart. Below are "Condition: Any value within 0.5 hour(s)" and the trigger timestamp.
  - **Card actions:** a corrective-action status line and two pill buttons, "Corrective action" and "Activate/Pause".
- **Reports:** Statistics reports (Sensor Readings, Daily Comparisons, Device Incidents), delivered by e-mail as CSV or XLSX.

**UI components:** card grid, list rows with sparklines, small coloured device icons (battery outline in green, yellow or red; 4-bar signal in green, yellow or red; a black pause glyph), red text-link CTA, count chips, badge "CRITICAL", breadcrumb of the org hierarchy (Corporate > NA-US > Reg 3-SE > GA > NEGA > Athens).

**Visual style:** older enterprise look on the web, with a green brand colour, grey page background, white cards, small 11–12 px text and dense tables. The mobile v6 app is newer, with a purple and navy palette, rounded pills and a bottom tab bar. Battery and signal states use a fixed three-level colour scale (green, yellow, red), and each state is documented in its own help article.

**Naming:** "Name" (friendly, e.g. "Walk In Freezer", "Room Air Temp", "Back Room Cooler") plus "Template" (an equipment-type preset that defines the range and alert rules, e.g. Freezer, Ambient, Cooler) plus a hex Device ID plus Location ("AGA02: Eastside Eatery", i.e. a store code and name).

**Freshness:** freshness is implicit, read from where the 24 h chart line ends. The mobile alert card shows a relative time ("Triggered: 1 hour ago"). The dashboard cards show no explicit "last reading" timestamp, which is a weakness.

### 1.2 SafetyCulture sensors (Mitti)
Screens: `safetyculture-sensors-mobile.png`, `safetyculture-sensor-csv-export.png`, `safetyculture-alert-history-web.png`, `safetyculture-alert-action-mobile.png`

**Key screens and flows**
- **Navigation:** the Sensors module has three tabs, **Sensors | Alert History | Archive**. Sensors are grouped by *location*, and on mobile each location is a collapsible group with a "Show" button.
- **Overview cards:** each card shows a big temperature (9.1 °C) with the sensor name under it ("Cool room", "Ambient"). A green status dot marks a healthy sensor. A card in alert gets a red border, a "Live alert" pink pill and a bell icon.
- **Sensor details:** the header has three small KPI tiles (latest temperature, humidity, signal).
  - **Chart:** a multi-series line chart with **checkbox toggles** for Temperature, Relative humidity and Signal strength. Signal is plotted in dBm on the same axis.
  - **Range picker:** Past 4 hours, Past 24 hours, Past 7 days, Past 28 days or Custom range. The 4 h and 24 h ranges show raw 10-minute points, and longer ranges are aggregated.
  - **Exports:** two outlined buttons above the chart, **CSV** and **Chart** (downloads the chart as an image). CSV columns are `ReadingTime, DeviceId, BatteryLevel (%), ReceivedSignalStrengthIndicator (dBm), Temperature (C), Temperature (F), RelativeHumidity (%)…`. The export uses the selected range, with Past 24 hours as the default.
  - **Side panel:** a right-hand "Alert configuration" panel summarises the active rules.
- **Alert setup:** per sensor, from the "Alert configuration" tab.
  - **Alert types:** Temperature (above or below a value *for a duration*), Relative humidity, **Disconnection** (default 12 h offline) and **Low battery**.
  - **Recipients and escalations:** each alert has its own recipients (users or groups). **Escalations** ("Time ongoing from previous alert", then "Then notify") can only be added after the first alert exists.
  - **Delivery:** push, email and SMS, following each user's notification settings. The push text is "[Sensor alert] Wind gust at Hurstville — … has been above 5.0 km/h for 30min."
- **Alert History table:** columns Sensor | Location | Alert type | Started | Status (outlined pill "Past Alert" / "Live alert") | Duration ("8 hrs 7 mins") | Action ("+ Create"). It has a date-range dropdown, "+ Add filter" and a "1–25 of 52 results" pager. On mobile the same rows become stacked label:value cards.
- **Corrective action:** "+ Create" makes an *Action* (task) with an auto title "[Sensor alert] Primary fridge at 72 Foveaux Street – 4 May 2022". It can be assigned and given a description, and only one action is linked per alert.
- **Archive:** retired sensors keep their history.

**UI components:** KPI tiles, multi-series line chart, checkbox legend toggles, dropdown preset range picker, outlined pills for status, tables with truncated cells and a kebab menu, "+ Add filter" chips, a mobile list grouped by location.

**Visual style:** clean SaaS look with white surfaces, an indigo/purple primary (#5E5CE6-ish), soft grey separators and rounded 8 px corners. The type is a large, friendly sans. Red is reserved for alerts, and green dots mark OK sensors. Density is low to medium.

**Naming:** a sensor has a friendly name and a Location (site/address). The default action title is the template "<sensor name> at <location name> – <date>". Device IDs are hidden except in the CSV export.

**Freshness:** alerts are timestamped "Started" with a "Duration". Notifications show "5m ago". Overview cards show the reading without a timestamp, and a sensor counts as stale only after the Disconnection alert (12 h default).

### 1.3 Therma (now GlacierGrid)
Screens: `therma-glaciergrid-equipment-list-dark.png`, `therma-glaciergrid-equipment-detail-dark.png`

**Key screens and flows**
- **Home screen = issues summary:** issue tables grouped by type: **Food Safety**, **Connectivity**, Comfort (HVAC), Energy and Mechanical. Each row shows Location, Number of issues and Duration, sorted by issue count and then duration. A category with no issues shows the empty state **"Relax, you're issue free!"**. Location and issue-type filters let users hide categories they don't use.
- **Equipment list:** a dark table with the columns Type (icon) | Name ("Dining", "KITCHEN", "Walk-In") | Location | Temp | HMD (humidity) | **Reading** (an absolute timestamp, e.g. "May 6, 2025, 1:50 PM"). The page also has search, Sort and Filters. An **orange dot** on a piece of equipment means it has an active issue. Note that the screenshot shows a Walk-In last read on "Mar 31, 2024" next to rows from May 2025, with no visual warning (see anti-patterns).
- **Equipment detail:**
  - **Header:** breadcrumb (All equipment > Location > equipment dropdown) plus EDIT.
  - **Chart controls:** range segmented control (**1H | 1D | 1W | 1M | Custom**), a date stepper ("< May 5 📅 May 6 >") and a metric dropdown (Temperature/Humidity).
  - **Chart:** a single-series line with horizontal set-point lines.
  - **Right rail:** a "latest reading" card with a timestamp ("May 6, 2025, 1:50 PM") and big "69.6 °F" and "53 %" values with thermometer and droplet icons. Below it are Equipment Details (type, set points), Issue Configurations (an accordion) and Associated devices (the device ID).
  - **Issue Log:** a table with search, Sort, Filters and pagination ("Show 10 Rows", "Showing 0 of 0 Rows"). It shows "No data found" when empty.
- **Location detail:** a multi-equipment chart whose legend items can be clicked to show or hide each line.
- **Alerts:** threshold alerts grouped into **Issues** ("freezer too warm"). Each Issue has a Past Alerts Log.
  - **Tiers:** alerts are **tiered (Tier 1/2/3)**, each with its own recipients. The documentation names *alert fatigue* explicitly: Tier 1 is someone on site, and the alert escalates if they are unavailable.
  - **Delivery and setup:** phone call, SMS, email and push. "Pre-built issue configs" are provided, and store hours/schedules suppress alerts.
- **Reports and export:** saved reports (temperature and humidity logbooks) can be edited from a row overflow menu. **Download** buttons on the Equipment, Locations and People tables produce CSV files (`equipment.csv`, `locations.csv`) after a confirm modal.
- **Theme:** a per-user **light/dark toggle**, saved automatically. The time format follows the device's 12 h or 24 h setting.

**UI components:** narrow icon-only left rail, segmented range control, date stepper, big-number reading card with icons, set-point reference lines, tables with search/sort/filter, empty states, an orange issue dot.

**Visual style:** the current app is dark-first, with a near-black (#141414) background, cyan/teal accents (#5BC8F0 buttons), thin white type (Montserrat-like) and low-contrast hairlines. Older Therma marketing shots show a light theme with navy and pink accents. Density is very low, and the screens look sparse with a lot of empty space.

**Naming:** "Equipment" (Walk-In, Dining, KITCHEN) belongs to a "Location" (restaurant) and has a Type icon (cooler vs HVAC). The physical sensor is just an "Associated device" ID shown on the detail page.

**Freshness:** an absolute timestamp in the "Reading" column and on the detail card. There is no relative "x min ago" and no stale styling, so an equipment row more than a year old looks just like a live one.

### 1.4 Zenput / Crunchtime Temp Monitoring
Screens: `zenput-crunchtime-sensors-list.png`, `zenput-crunchtime-sensor-detail-trigger-bands.png`, `zenput-crunchtime-mobile-sensors-sparklines.png`

**Key screens and flows**
- **Sensors page (web):**
  - **Filter bar:** Team, Nickname (text), Location, Device Type, and Status (a chip with a clear-x).
  - **Sortable table:** **Nickname | Placement | Location | Last Temperature | Status | Last Sync | History**. Status is shown as green text "Online". Last Sync is relative ("10 minutes ago"). History is an inline sparkline.
  - **Gateways and rows:** gateways are listed in the same table (Placement = "Gateway", temperature "N/A"). Each row has a kebab menu, and a page-size control offers 25, 50 or 100 rows.
  - **Header CTA:** "CREATE TRIGGER".
- **Mobile store view:** tabs Summary | Tasks | Activity | Recurring | Sensors. The Sensors card lists each sensor as "Walk-in Cooler", a sparkline and "1.6 °C / 6 minutes ago", with the value right-aligned and the age below it in grey. This is the best compact row pattern in the set.
- **Sensor detail card:**
  - **Header:** name ("Walk-in Cooler 1"), a green dot with "Online", and a battery icon with "100%".
  - **Identity lines:** a link icon with the placement path "Duke Broiler – Basement – Left Unit", then the equipment type ("Cooler").
  - **Reading:** a big "47.1 °F" with "Last Reading 9:35 AM pdt" under it.
  - **Chart:** range tabs **1D | 1W | 1M** (Year on some builds). The chart has **shaded trigger bands**: a green band labelled "Cooler trigger (43°–51°)" and an orange band labelled "Cooler out of range (50–54°)", each bounded by dashed lines and explained in a legend.
  - **Chart Settings:** a menu with "View in full screen" and an eye toggle per trigger, to show or hide each band.
  - **Fatigue hint:** an inline info banner, "If you're experiencing alert fatigue, consider adjusting your Trigger Settings".
- **Triggers (alert rules):** a table with Name ("Walk in Freezer greater than 45°") | Priority | Date Created | Status (green dot "Enabled") | Created By.
  - **Criteria builder:** Temperature (is, between, greater than…), Sensor Name contains, Placement, Date, Sensor Status = offline, Gateway Status = offline, and Battery ≤ 5 %.
  - **Trigger settings:** a **Critical** flag (with its own notification preference), an **Active Schedule** (which hours) and a **Threshold** (how long the condition must persist). Pre-built triggers with recommended defaults are included.
  - **Actions:** a trigger can create a **Task** (assignee and due time, i.e. a corrective action) and/or an **Alert** (frequency and recipients). Alerts go out by push and email.
- **Reports:** Reports > Create a Report > Sensors offers three reports:
  - **Sensor Health:** offline sensors and gateways and battery levels across locations, scheduled by email.
  - **Sensor Temperature Log:** an auditor-facing proof that readings stayed in range. Cells that triggered an alert are highlighted red.
  - **Sensor Trigger Report:** alerts and their completion rates.

  Reports are exported to email or saved and scheduled.
- **Forms integration:** sensor readings auto-fill checklist forms. Each value is tagged with its **source**: "48° F (Sensor)", "(Manual)" or "(BLE)" for a probe.

**UI components:** Material-style data grid, filter bar, sparklines, green "Online" text status, relative-time column, kebab menus, shaded threshold bands, legend, segmented range tabs, info banner, scheduled report dialogs.

**Visual style:** Material Design with a navy sidebar, red Zenput brand block and blue primary buttons (#1976D2 type). Roboto type on white with thin row dividers. Density is medium and the tables are readable.

**Naming:** two-level naming separates *what is monitored* from *the device*: **Nickname** (the sensor's name, e.g. "Office Minibar" or "RS1XX b687") plus **Placement** (company-defined spot, e.g. "Cooler", "Open Office", "No Placement") plus **Location** (store). The detail view adds a zone path ("Basement – Left Unit").

**Freshness:** the best of the four. The list has a dedicated "Last Sync" column with relative time, mobile rows show "6 minutes ago" under each value, and the detail view shows "Last Reading 9:35 AM pdt" with the timezone.

---

## 2. Pricing, paywall and upgrade patterns (for reference only; the target site will have no paywall)
- **GlacierGrid / Therma:** publishes a self-serve price of **$10 per sensor per month**, with a 2-sensor minimum. The hub is about $30, the 4G connection and hardware are included in the rental, and there is no contract. The app shows a **"+ BUY MORE"** button beside "+ ADD" on the Equipment page, and "Add-to-cart sensor" visuals appear on the marketing pages.
- **SafetyCulture / Mitti:** sensors are available on "Any Mitti Plan", but managing alerts requires a **"Full seat"** and the "Sensors: Manage" permission. Viewing works with any seat. The Sensors header in the mobile app has a purple **shopping-cart button** to buy hardware. The marketing site uses "Sign up for free" and "Talk to an expert" CTAs.
- **ComplianceMate:** temperature monitoring is an **add-on** module. The sensor dashboard section only appears "if your organization has implemented the Temperature Monitoring System", so the feature is hidden rather than shown locked. Pricing is quote-based.
- **Crunchtime / Zenput:** Temp Monitoring is a separately sold module. The help center says to "reach out to your Customer Success Manager" or email sales. There is no in-app upsell, and the Sensors menu item exists only when the module is purchased.
- **Shared pattern:** hardware purchase CTAs appear inside the app (cart or Buy More), and permission/seat gating hides controls rather than greying them out.

---

## 3. Cross-product patterns and what the best ones do differently
- **Same core information architecture everywhere:** an overview list or grid, a sensor detail page with a chart, alert rules, alert history/log and an export. Corrective action is attached to an alert, not to a reading.
- **Two-level naming:** every product separates *what is monitored* (Walk-in Cooler, Cool room, Freezer) from the hardware ID, which is shown small or only in the CSV. Zenput adds Placement and ComplianceMate adds Template (equipment type → default range).
- **The acceptable range is drawn on the chart.** Zenput shades the trigger bands with a legend, Therma draws set-point lines, and ComplianceMate prints min/max beside the sparkline and recolours the line. Showing the range makes an excursion obvious at a glance.
- **Freshness:** the best products show the reading age as relative time, right under the value (Zenput: "6 minutes ago", "Last Sync" column). The weakest shows only absolute dates with no stale styling (Therma), which lets a year-old reading look current.
- **Device health is part of the sensor, not a separate page.** ComplianceMate puts battery and signal icons with a green/yellow/red scale on every card and documents what each colour means. Zenput puts an "Online" dot and battery % in the detail header. SafetyCulture graphs signal strength (dBm) on the same chart. Zenput and Therma also list gateways or hubs alongside the sensors.
- **Offline and low battery are first-class alert types**, next to temperature: SafetyCulture has Disconnection (12 h default) and Low battery, Zenput has sensor/gateway offline and battery ≤ 5 %, and ComplianceMate has Inactive.
- **Duration-based thresholds:** every product fires on "above X *for* N minutes" (or average/any/all over a window), not on a single spike. This is the main defence against false alarms.
- **Alert-fatigue tools:** Therma uses tiers and escalation, ComplianceMate auto-pauses and offers manual pause with a "Paused until …" strip, Zenput shows an inline "alert fatigue" hint and Active Schedule hours, and SafetyCulture uses escalations.
- **Alert history table schema:** Sensor | Location | Type | Started | Status (Live/Past) | Duration | Action. SafetyCulture's version is the cleanest.
- **Time-range pickers use presets:** 4h/24h/7d/28d/Custom (SafetyCulture), 1H/1D/1W/1M/Custom (Therma) or 1D/1W/1M (Zenput). The CSV export follows the selected range (SafetyCulture).
- **Sparklines in list rows** (Zenput, ComplianceMate) let users scan 20+ sensors without opening each one.
- **Calm empty states:** Therma's "Relax, you're issue free!" and the Online/Enabled green dots are low-noise. Red appears only on what needs action.
- **Status colour is never the only signal.** Each colour comes with a text pill ("Live alert", "CRITICAL", "Online", "Paused until…").
- **Count chips for triage:** ComplianceMate mobile shows Alerts 2 / Incidents (24 h) 4 / Paused 2 / Overview 3.
- **Anti-patterns to avoid:**
  - Emailing exports instead of downloading them (ComplianceMate, Zenput reports).
  - Very dense, tiny type on old web UIs (ComplianceMate).
  - A low-contrast dark theme with huge empty areas (Therma).
  - Mixing purchase CTAs into operational screens.
  - Plotting signal dBm on the same y-axis as °C (SafetyCulture), which squashes the temperature line.

---

## 4. Recommendations for a clean, professional free dashboard (Kitchen Monitoring)
1. **Make each device card or row show the value with its age.** For example "4.2 °C" in large type with "Inside" and "Outside" labels, and "2 min ago" in muted text right below. Add a stale state, e.g. grey value plus an "Offline · last seen 3 h ago" pill when the age is more than 2–3× the expected report interval. This is the most valuable pattern (Zenput).
2. **Add a status pill with text and colour** (OK, Warning, Alert, Offline) and keep red for real excursions only. The default view should be calm, and an empty alert state should say something like "All vessels in range".
3. **Draw the acceptable range on every chart** as a shaded band, with dashed min/max lines and a one-line legend, e.g. "Safe 0–5 °C". Colour the excursion segments or points, not the whole line.
4. **Separate device-health readings from temperature.** Put Battery % (with voltage on hover or detail), RSSI as signal bars plus dBm, and gateway CPU temp in a small "Device health" strip or tooltip using a documented green/amber/red scale. Never plot them on the temperature axis. Use a separate small chart, or the existing chart with its own axis, if it is needed.
5. **Use two-level naming:** a friendly vessel or equipment name plus its location/placement ("Bain-marie 2 · Hot line"), with the ThingSpeak channel or device ID shown small and in exports.
6. **Use one shared time-range control with presets** (1H · 24H · 7D · 30D · Custom). The CSV export should use the selected range and download directly. Name the columns clearly, e.g. `timestamp_iso, device, temp_inside_c, temp_outside_c, battery_pct, battery_v, rssi_dbm`, and include the timezone.
7. **Make the device list a sortable table or compact cards** with these columns: Name | Location | Inside °C | Outside °C | Status | Last update | 24 h sparkline | Battery | Signal. Put a search or filter field and the summary counts (Total · In range · Alerts · Offline) above it as clickable chips.
8. **Show an alerts log with a simple schema:** Device | Type (High/Low/Offline/Low battery) | Started | Duration | Status (Active/Cleared). If thresholds are user-set, make them duration-based ("above 8 °C for 15 min") to avoid noisy alerts. An optional free-text "Action taken" note per alert is enough for corrective-action logging; don't add a task system.
9. **Keep the visual system restrained:** one neutral surface, one accent colour plus semantic green/amber/red, tabular numerals for readings, 14–16 px body text and large readings. Offer a light/dark toggle (Therma), but make sure dark mode keeps strong contrast.
10. **Avoid** the following:
    - Upsell, cart or "Buy more" buttons, and locked or greyed-out features.
    - Emailed exports.
    - Multiple metrics on one y-axis.
    - Gauges or donut charts for single temperatures (a big number plus a band reads better).
    - Absolute-only timestamps.
    - Hidden device IDs with no friendly names.
    - Dense, tiny tables.

---

## 5. Source URLs

**ComplianceMate (help center, read via its public Zendesk API)**
- https://help.compliancemate.com/hc/en-us/articles/17762609685523-Viewing-Sensor-Data-for-a-Location
- https://help.compliancemate.com/hc/en-us/articles/4407739036691-Understanding-Sensor-Alerts-and-Notifications
- https://help.compliancemate.com/hc/en-us/articles/4407753633299-Resolving-a-Sensor-Alert
- https://help.compliancemate.com/hc/en-us/articles/4407739031827-Viewing-Triggered-Sensor-Alerts
- https://help.compliancemate.com/hc/en-us/articles/51213762529043-Working-with-Sensors-on-the-Mobile-App-v6-Home-Screen
- https://help.compliancemate.com/hc/en-us/articles/4407753894035-Sensor-Readings
- https://help.compliancemate.com/hc/en-us/articles/22952919117459-Why-is-the-battery-icon-on-the-Dashboard-sensor-card-not-green
- https://help.compliancemate.com/hc/en-us/articles/22952931614611-Why-is-the-signal-bar-icon-on-the-Dashboard-sensor-card-not-green
- https://compliancemate.com/add-ons/

**SafetyCulture / Mitti**
- https://help.safetyculture.com/000068 (Set up sensor alerts)
- https://help.safetyculture.com/004113 (View sensor readings)
- https://help.safetyculture.com/000119 (Export sensor data, CSV columns)
- https://help.safetyculture.com/004312 (View sensor alert history)
- https://help.safetyculture.com/000010 (Create sensor alert actions)
- https://help.safetyculture.com/003295 (Supported sensors and gateways)
- https://safetyculture.com/monitoring/temperature-monitoring/

**Therma / GlacierGrid**
- https://www.glaciergrid.com/monitoring/automated-logging (Therma° product page and pricing)
- https://www.glaciergrid.com/helpcenter/your-dashboard
- https://www.glaciergrid.com/helpcenter/glaciergrid-dashboard-home-screen-on-the-web
- https://www.glaciergrid.com/helpcenter/where-can-i-see-my-equipments-temp-data-on-a-graph
- https://www.glaciergrid.com/helpcenter/temperature-alerts-how-do-they-work
- https://www.glaciergrid.com/helpcenter/what-are-issues
- https://www.glaciergrid.com/helpcenter/what-is-the-past-alerts-log
- https://www.glaciergrid.com/helpcenter/how-do-i-download-reports
- https://www.glaciergrid.com/helpcenter/download-tables-glaciergrid-dashboard
- https://www.glaciergrid.com/helpcenter/how-to-change-dashboard-theme-light-mode-and-dark-mode
- https://apps.apple.com/us/app/glaciergrid/id1491822471

**Zenput / Crunchtime**
- https://support.crunchtime.com/hc/en-us/articles/15644353457939-Sensors-Reporting-Web-App
- https://support.crunchtime.com/hc/en-us/articles/15643476492563-Sensors-detail-card-Special-Feature
- https://support.crunchtime.com/hc/en-us/articles/15644263303955-How-to-Set-up-and-manage-Temp-Monitoring-triggers
- https://support.crunchtime.com/hc/en-us/articles/18969890448275-How-To-View-Trigger-Temperature-Ranges
- https://support.crunchtime.com/hc/en-us/articles/15643167824147-Sensor-Health-Report
- https://support.crunchtime.com/hc/en-us/articles/15643167125523-Sensor-Temperature-Log
- https://support.crunchtime.com/hc/en-us/articles/15643158685971-Sensor-Trigger-Report
- https://support.crunchtime.com/hc/en-us/articles/15643328010515-Temperature-Monitoring-Overview
- https://www.crunchtime.com/operations-execution/temp-monitoring

## Downloaded screenshots (`research/kitchen/food-safety/`)
| File | Shows |
|---|---|
| complianceMate-dashboard-sensor-grid.jpg | Grid cards: 24 h chart, RESOLVE ALERT, min/max, battery/signal/pause icons |
| complianceMate-dashboard-sensor-list.jpg | List rows with sparklines, "Paused until" strip |
| complianceMate-mobile-alert-card-corrective-action.png | Mobile v6 count chips, CRITICAL alert card, corrective-action button |
| safetyculture-sensors-mobile.png | Mobile sensor cards, "Live alert" state |
| safetyculture-sensor-csv-export.png | Sensor detail chart, metric toggles, CSV/Chart export, range dropdown |
| safetyculture-alert-history-web.png | Alert History table (Started/Status/Duration/+Create) |
| safetyculture-alert-action-mobile.png | Mobile alert history, Live alert, + Create action, cart upsell button |
| therma-glaciergrid-equipment-list-dark.png | Dark equipment table with absolute "Reading" timestamps, BUY MORE |
| therma-glaciergrid-equipment-detail-dark.png | Detail: 1H/1D/1W/1M range, date stepper, latest-reading card, Issue Log |
| zenput-crunchtime-sensors-list.png | Filter bar plus table with Last Sync relative time and sparklines |
| zenput-crunchtime-sensor-detail-trigger-bands.png | Detail card: Online/battery, Last Reading, shaded trigger bands and legend |
| zenput-crunchtime-mobile-sensors-sparklines.png | Mobile rows: name, sparkline, value plus "6 minutes ago" |
