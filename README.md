# WashWise for Home Assistant

<a href="https://github.com/italo-lombardi/Home-Assistant-WashWise/releases"><img src="https://img.shields.io/github/v/release/italo-lombardi/Home-Assistant-WashWise" alt="GitHub Release"></a>
<a href="https://www.home-assistant.io/integrations/#marketplace"><img src="https://img.shields.io/badge/Marketplace-Integration-41BDF5.svg" alt="Home Assistant Marketplace"></a>
<a href="https://github.com/italo-lombardi/Home-Assistant-WashWise"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fanalytics.home-assistant.io%2Fcustom_integrations.json&query=%24.washwise.total&label=installs&color=41BDF5" alt="HACS Installs"></a>
<a href="https://www.home-assistant.io/"><img src="https://img.shields.io/badge/Home%20Assistant-2025.11%2B-blue.svg" alt="Home Assistant"></a>
<a href="https://github.com/italo-lombardi/Home-Assistant-WashWise/blob/main/LICENSE"><img src="https://img.shields.io/github/license/italo-lombardi/Home-Assistant-WashWise?logo=gnu&logoColor=white" alt="License"></a>
<img src="https://img.shields.io/badge/coverage-100%25-brightgreen" alt="Test Coverage">
[![Buy Me A Coffee](https://img.shields.io/badge/Buy%20Me%20a%20Coffee-ffdd00?style=flat&logo=buy-me-a-coffee&logoColor=black)](https://buymeacoffee.com/italolombardi)
[![PayPal](https://img.shields.io/badge/PayPal-00457C?style=flat&logo=paypal&logoColor=white)](https://paypal.me/ItaloLombardi)

[![Open in Home Assistant](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=italo-lombardi&repository=Home-Assistant-WashWise&category=integration)
[![Add to Home Assistant](https://my.home-assistant.io/badges/config_flow_start.svg)](https://my.home-assistant.io/redirect/config_flow_start/?domain=washwise)

Decide whether to wash your car (or motorcycle, boat, solar panels, patio…) — or whether to skip garden irrigation — based on the weather forecast. WashWise reads any Home Assistant `weather` entity, walks an ordered fallback list of sources, and produces a verdict, a 0–100 score, a blocking reason, and per-day breakdown — all wrapped in a custom Lovelace card.

> ⭐ **If WashWise is useful to you, please [star the repo](https://github.com/italo-lombardi/Home-Assistant-WashWise)** — it helps others find it and motivates continued development.

---

## Screenshots

| Card — OK | Card — Snoozed |
|:---------:|:--------------:|
| ![Card OK](assets/screenshots/card-can-wash.png) | ![Card snoozed](assets/screenshots/card-snoozed.png) |

| Card — OK with diagnostics | Controls & Sensors |
|:--------------------------:|:-----------------:|
| ![Card OK with diagnostics](assets/screenshots/card-can-wash-diagnostics.png) | ![Controls and sensors](assets/screenshots/device-controls-sensors.png) |

| Diagnostics | Config flow — step 1 |
|:-----------:|:--------------------:|
| ![Diagnostics](assets/screenshots/device-diagnostics.png) | ![Config step 1](assets/screenshots/config-flow-step1.png) |

| Config flow — thresholds | Card editor |
|:------------------------:|:-----------:|
| ![Thresholds](assets/screenshots/config-flow-optional-thresholds.png) | ![Card editor](assets/screenshots/card-configuration.png) |

| Actions | Automation triggers |
|:-------:|:-------------------:|
| ![Actions](assets/screenshots/actions.png) | ![Automation triggers](assets/screenshots/automation-triggers.png) |

---

## Features

- **Generic weather model** -- any HA `weather` entity works, no per-provider code
- **Ordered fallback** -- list multiple weather sources; first available wins, failovers persisted
- **0–100 score** -- weighted sum of precipitation, freeze, bad-condition, and wind penalties
- **Eleven categories** -- Car, Motorcycle, Bicycle, Boat, RV, Windows, Laundry, Solar Panels, Patio, Garden Irrigation, Custom — each with sensible preset thresholds
- **Solar panel inversion** -- rain *helps* clean panels; verdict flips automatically
- **Garden irrigation** -- inverted-logic category; `can_wash = true` means rain is forecast so irrigation should be skipped; reacts instantly to weather and gauge changes, plus the regular 15-minute poll
- **Rain gauge / pluviometer** -- optional sensor entity; measured rain (mm, cm or in — converted automatically) suppresses irrigation when it meets a configurable mm threshold
- **Irrigation switch control** -- optional `switch` / `input_boolean` / `automation`; coordinator turns it off when irrigation is suppressed, on when conditions are dry, re-applied on every refresh so a manual toggle that disagrees is reverted (for an `automation`, "off" disables it and "on" enables it)
- **Smart auto-recalc** -- coordinator recomputes the moment the active (or primary) weather entity changes state
- **Snooze** -- pause the verdict for N hours via service call; the forecast keeps updating, the verdict returns exactly when the snooze ends; countdown sensor included
- **Wash log** -- mark washes manually; days-since and 30-day count tracked in persistent storage
- **Provider health** -- success/failure counters and uptime percentage per weather source
- **Custom Lovelace card** -- verdict, score, forecast strip, diagnostics panel, visual editor
- **Marketplace-installable**, 29 backend languages, 100% test coverage gate in CI

---

## Installation

### Marketplace (Recommended)

WashWise is in the official Home Assistant Marketplace — no need to add a repository URL.

1. Open **Settings → Marketplace** in Home Assistant.
2. Search for **WashWise** and click **Install**.
3. Restart Home Assistant.

> On Home Assistant older than 2026.11 (no built-in Marketplace), install via HACS instead — search for **WashWise** in HACS; it is a default repository, so no custom-repository URL is needed.

### Manual

1. Download the [latest release](https://github.com/italo-lombardi/Home-Assistant-WashWise/releases).
2. Copy the `custom_components/washwise/` folder into your `config/custom_components/` directory.
3. Restart Home Assistant.

---

## Configuration

This integration uses a config flow accessible from **Settings > Devices & Services > Add Integration > WashWise**.

### Step 1: Weather sources & basics

| Field | Description |
|-------|-------------|
| Weather entities | One or more HA `weather.*` entities in priority order. First available is used; rest are fallbacks. |
| Name | Optional friendly name (e.g. "Daily driver"). Entity IDs become `sensor.washwise_<name>_*`. |
| Category | One of eleven categories (see [Categories](#categories) below). Default: Car. |
| Minimum days since last wash | Gate for `should_wash` (0–365, default 0 = `should_wash` mirrors `can_wash`). |
| Customize thresholds | Toggle on to override the category preset in the next step. |

### Step 2 (optional): Thresholds

Visible only when **Customize thresholds** is on. Pre-filled from the selected category preset — or, when you reconfigure an entry whose category is unchanged, from its saved values.

| Field | Description |
|-------|-------------|
| Forecast type | `daily` or `hourly` (Laundry defaults to hourly). |
| Horizon (slots) | How many forecast entries (days, or hours for an hourly forecast) to analyse (0–7). 0 = current conditions only. |
| Precipitation cutoff (mm) | Any day above this value blocks the verdict. |
| Freeze check | Block a day that stays at or below 0 °C, or that thaws after a sub-zero day. |
| Wind cutoff (km/h) | Optional. Any day whose forecast wind speed exceeds this blocks the verdict (`wind` reason). New configs are pre-filled with the [category default](#categories); leave blank to disable. |
| Blocking weather conditions | Condition codes that block a day (and the current weather). Clearing every condition disables condition blockers. |
| Score weights | Independent weights for precipitation, freeze, and bad-condition penalties. The wind penalty is a fixed 30 per wind-blocked day. |

### Step 3 (optional): Garden irrigation

Visible only when **Garden Irrigation** category is selected.

| Field | Description |
|-------|-------------|
| Rain gauge entity | Optional `sensor` or `input_number` entity reporting precipitation depth (mm, cm or in; no unit is treated as mm). Use a resetting, period-based sensor (e.g. daily or last-24 h rain), not a cumulative lifetime total — a running total above the threshold would suppress irrigation permanently. |
| Threshold (mm) | Measured rain at or above this value suppresses irrigation (default 5 mm). A reading of 0 mm never suppresses. |
| Irrigation switch entity | Optional `switch`, `input_boolean` or `automation` to control automatically. For an `automation`, "off" disables it and "on" enables it. |

### Reconfigure & options

All settings can be edited after creation via **Settings > Devices & Services > WashWise > Configure**. In **Irrigation**, clear the rain gauge or irrigation switch field to remove it.

The **Advanced** step includes a **Temperature unit** setting. It is only a fallback for weather entities that don't declare a `temperature_unit`; a unit the entity declares always wins, so it cannot correct a provider that tags the wrong unit. Leave it on **Auto** (HA's system unit) unless your entity reports no unit.

Saving an options step reloads the entry.

---

## Categories

| Category | Horizon | Precip cutoff | Freeze check | Wind cutoff¹ | Inverted |
|----------|---------|---------------|--------------|--------------|----------|
| Car | 3 d | 0.2 mm | yes | 35 km/h | no |
| Motorcycle | 2 d | 0.5 mm | yes | 35 km/h | no |
| Bicycle | 2 d | 0.8 mm | no | 40 km/h | no |
| Boat | 5 d | 0.1 mm | yes | 35 km/h | no |
| RV / Camper | 5 d | 0.1 mm | yes | 35 km/h | no |
| House windows | 1 d | 1.0 mm | no | 25 km/h | no |
| Laundry | 7 h | 0.1 mm | yes | 50 km/h | no |
| Solar panels | 2 d | 0.0 mm | no | — | **yes** |
| Patio / deck | 2 d | 0.5 mm | no | 35 km/h | no |
| Garden irrigation | 1 d | 2.0 mm | no | — | **yes** |
| Custom | 3 d | 0.2 mm | yes | 30 km/h | no |

Solar panels and Garden irrigation invert the verdict — rain forecast means "self-cleaning expected" / "skip irrigation" rather than "wash now".

¹ **Wind cutoff applies to new configurations only.** The wind blocker is a per-entry
opt-in setting. Configurations **created from v0.2.7 on** are seeded with the per-category
default shown above (inverted categories omit it — wind is irrelevant to them). A day whose
forecast wind speed exceeds the cutoff blocks the verdict with a `wind` reason, like the
precipitation cutoff. **Configurations created before v0.2.7 keep the wind blocker off** and
are not changed on upgrade — to enable it, open **Configure → Thresholds** (or Reconfigure with
*Customize thresholds* on) and set a **Wind cutoff (km/h)** value by hand. Leaving the field
blank disables it.

---

## Entities created

All entities live under a single **WashWise \<name\>** device per config entry.

### Binary sensors

| Entity | Description |
|--------|-------------|
| `binary_sensor.washwise_<name>_can_wash` | Primary verdict. Attributes: `forecast_summary`, `decision_details`, `days_analyzed`, `score`, `reason`, `active_weather_entity`, `min_days`, `days_since_last_wash`. |
| `binary_sensor.washwise_<name>_should_wash` | Stricter verdict: ON when `can_wash` is ON **and** at least *Minimum days since last wash* have passed since the last recorded wash (0 = mirror `can_wash`; never-washed counts as overdue). Attributes: `can_wash`, `days_since_last_wash`, `min_days`, `reason`. |
| `binary_sensor.washwise_<name>_day_N_ok` | Per-day verdict for each day in the horizon (max 7). |
| `binary_sensor.washwise_<name>_freeze_risk_in_forecast` | Diagnostic: ON when any forecast day's temperature is at or below 0 °C (ignores the freeze check setting). |
| `binary_sensor.washwise_<name>_irrigation_suppressed` | *Garden irrigation only.* Primary: ON when irrigation should be skipped (rain now or forecast, or gauge threshold met). |
| `binary_sensor.washwise_<name>_forecast_blocks_irrigation` | *Garden irrigation only.* Diagnostic: ON when the weather forecast alone blocks irrigation. |
| `binary_sensor.washwise_<name>_irrigation_switch_state` | *Garden irrigation only.* Diagnostic: mirrors the state of the configured irrigation switch entity. |

### Sensors

| Entity | Description |
|--------|-------------|
| `sensor.washwise_<name>_wash_score` | 0–100 wash score. |
| `sensor.washwise_<name>_reason` | Reason key: `clear` / `rain` / `freeze` / `snow` / `wind` / `bad_condition` / `bad_current_condition` / `raining_now` / `no_data` / `snoozed`. |
| `sensor.washwise_<name>_wash_status` | Combined verdict + reason as one translated enum (e.g. *Yes — Clear*, *No — Rain*). Reflects `can_wash`. Never `unknown`. |
| `sensor.washwise_<name>_should_wash_status` | Like `wash_status` but for the recency-aware should-wash gate (e.g. *Wash now — clear & overdue*, *Not yet — washed recently*, *Hold off — rain coming, washed recently*). Attributes: `can_wash`, `days_since_last_wash`, `min_days`, `reason`. |
| `sensor.washwise_<name>_days_until_possible_wash` | Whole-day count to first clear window. `0` means today. |
| `sensor.washwise_<name>_days_since_last_wash` | Days since the last wash log entry. |
| `sensor.washwise_<name>_last_washed` | Timestamp of the most recent wash log entry. |
| `sensor.washwise_<name>_wash_count_30_days` | Wash log entries in the last 30 days. |
| `sensor.washwise_<name>_active_provider` | Friendly label of the active weather source. Attribute: `weather_entity_id`. |
| `sensor.washwise_<name>_last_update` | Timestamp of the last successful coordinator refresh. |
| `sensor.washwise_<name>_measured_rainfall` | *Garden irrigation only.* Live reading from the configured rain gauge. Attribute: `threshold_mm`. |
| `sensor.washwise_<name>_rain_gauge_threshold` | *Garden irrigation only.* Diagnostic: the configured suppression threshold in mm. |

### Diagnostic sensors

| Entity | Description |
|--------|-------------|
| `sensor.washwise_<name>_category` | Configured category key (e.g. `car`, `boat`). |
| `sensor.washwise_<name>_days_analyzed` | Forecast slots analysed (daily forecast). Shows unit `d`. |
| `sensor.washwise_<name>_hours_analyzed` | Forecast slots analysed (hourly forecast, e.g. Laundry). Shows unit `h`. |
| `sensor.washwise_<name>_forecast_rainfall_total` | Sum of precipitation across the analysed horizon. |
| `sensor.washwise_<name>_most_severe_forecast_condition` | Most adverse condition code seen in the horizon. |
| `sensor.washwise_<name>_minimum_forecast_temperature` | Minimum forecast temperature (°C). |
| `sensor.washwise_<name>_maximum_forecast_temperature` | Maximum forecast temperature (°C). |
| `sensor.washwise_<name>_primary_provider_uptime` | Success ratio of the primary weather source (%). |
| `sensor.washwise_<name>_snooze_remaining` | Minutes left on an active snooze, or Unknown when not snoozed. Updated on each coordinator refresh, so it is coarse between polls; WashWise refreshes at the exact end time, and the `snooze_until` attribute has it too. |
| `sensor.washwise_<name>_day_N_score` | Per-day score (0–100) for each horizon day. |

### Buttons

| Entity | Action |
|--------|--------|
| `button.washwise_<name>_mark_washed` | Append a manual entry to the wash log. For garden irrigation instances the button is **Mark irrigated** (`button.washwise_<name>_mark_irrigated`). |

---

## How the score is calculated

The score starts at 100 and subtracts points for each forecast day in the horizon:

```
for day in horizon:
    score -= precip_weight   × normalised_precip(day)
    score -= freeze_weight   × (1 if day is frozen or thaws else 0)
    score -= condition_weight × BAD_CONDITION_SEVERITY[condition]
    score -= wind_weight     × (1 if wind > wind cutoff else 0)   # wind_weight = 30
score = clamp(0, 100, score)
```

The `can_wash` verdict is independent — it goes **off** the moment any day breaches the precipitation threshold, freeze check, wind cutoff, or a blocking condition (or the current weather is a blocking condition). The score reflects *how confident* WashWise is in saying yes or no.

Penalties add up across the whole horizon (even small amounts of rain at or below the precipitation cutoff cost points) and the total is clamped at 0, so a multi-day forecast of light drizzle can show **Can wash** with a low score.

Default weights: precipitation 40, freeze 30, bad condition 30, wind 30. The first three are configurable in **Configure > Scoring weights**; the wind weight is fixed.

---

## Services

| Service | Description |
|---------|-------------|
| `washwise.mark_washed` | Append a wash entry. Optional `timestamp` (defaults to now; a time without a zone is read as HA local time). Timestamps more than 5 minutes in the future are rejected. |
| `washwise.snooze` | Pause the verdict for `hours` (integer, 1–720). Defaults to the configured snooze duration (**Configure > Advanced**), 24 h if unset. |
| `washwise.clear_snooze` | Cancel any active snooze. The card shows the last known verdict at once; the fresh verdict follows from a refresh. |
| `washwise.set_irrigation_switch` | *Garden irrigation only.* Turn the configured irrigation switch `on` or `off` directly. The change is reverted at the next refresh if it disagrees with the computed suppression. Errors if no switch is configured. |

Every service targets one WashWise configuration with **either** `entry_id` (the config entry, picked in Developer Tools → Actions) **or** `entity_id` (exactly one WashWise entity — the card uses this; a `target: {entity_id: …}` with one entity works too), never both.

---

## Automation triggers

WashWise surfaces its bus events as named triggers in the automation editor (**Settings → Automations → Create → Add trigger → WashWise**). Each has an optional **WashWise entry** field that scopes it to one config entry, or fires for every entry when left blank.

| Trigger | Fires when |
|---------|-----------|
| `washwise.can_wash_on` | The weather starts allowing a wash (`can_wash` → on). |
| `washwise.can_wash_off` | The weather stops allowing a wash (`can_wash` → off). |
| `washwise.should_wash_on` | Weather allows a wash **and** enough days have passed since the last one (`should_wash` → on). |
| `washwise.should_wash_off` | The `should_wash` recommendation clears. |
| `washwise.verdict_changed` | Any user-visible change: `can_wash`, `should_wash`, `score`, `reason`, or `days_until_wash`. |

The raw `washwise_*` bus events keep firing, so existing `platform: event` automations are unaffected. See **[docs/AUTOMATION_EXAMPLES.md](docs/AUTOMATION_EXAMPLES.md)** for ready-to-use automations.

---

## Lovelace card

The custom card auto-registers when the integration loads. Add it to a dashboard with:

```yaml
type: custom:washwise-card
entity: binary_sensor.washwise_daily_driver_can_wash
```

Full options:

```yaml
type: custom:washwise-card
entity: binary_sensor.washwise_daily_driver_can_wash
name: My Honda Civic          # optional title override
theme: auto                   # auto | light | dark
verdict_source: can_wash      # can_wash | should_wash — which verdict the badge follows
accent_color: "#2e7d32"
bad_color: "#c62828"
show_score_gauge: true
show_reason: true
show_forecast_strip: true
show_diagnostics: true
diagnostics_open: false       # start diagnostics section expanded
show_actions: false           # tappable Mark washed / Snooze / Clear snooze row
show_last_washed: false       # "Last washed: 3 days ago" below the reason
mode: wash                    # wash | irrigation — set irrigation for a Garden irrigation entry
rain_gauge_sensor: sensor.washwise_garden_measured_rainfall            # irrigation mode only; default derived from `entity`
irrigation_suppressed_sensor: binary_sensor.washwise_garden_irrigation_suppressed  # irrigation mode only; default derived from `entity`
compact_mode: false
```

All options except `rain_gauge_sensor` and `irrigation_suppressed_sensor` are configurable via the visual card editor; those two are YAML-only. The diagnostics panel
surfaces the verdict reason, score, days-until-wash, days-analysed, blocking-day
count, total precipitation, peak wind, freeze risk, worst condition, min/max
temperature, and the active weather source (whichever values are available). When
a *Minimum days since last wash* is set, it also shows that threshold and the days
since the last recorded wash.

Set `verdict_source: should_wash` to make the badge follow the stricter
*should wash* gate instead of *can wash*. In that mode the badge is three-way:
**Wash now** (weather allows it and it's been long enough), **Not yet** (weather
is fine but the surface was washed recently), or **No** (weather blocks it).

The card is translated into all the integration's languages and follows your Home
Assistant language and unit system (°C/°F, km/h/mph, mm/in). Hourly entries
(for example Laundry) label the forecast tiles by hour and say *Hours analyzed*.

---

## Adding a new weather provider

WashWise has no per-provider adapter. Anything that exposes a HA `weather` entity and serves `weather.get_forecasts` is supported automatically.

1. Install the provider in HA so a `weather.*` entity appears.
2. Verify `weather.get_forecasts` returns a non-empty `forecast` list (Developer Tools → Actions).
3. Add the entity to your WashWise config in **Settings > Devices & Services > WashWise > Configure > Providers**.

If the provider uses a precipitation or temperature key not in the built-in fallback list, [open an issue](https://github.com/italo-lombardi/Home-Assistant-WashWise/issues) with a sample payload — adding it is a one-line `const.py` edit.

---

## Troubleshooting

If a verdict looks wrong or an entity is misbehaving, use **Download diagnostics**:
**Settings → Devices & Services → WashWise → the entry's ⋮ menu → Download diagnostics**.
The JSON contains everything needed to debug (and to attach to a bug report):

- the fully-resolved config (thresholds, weights, wind cutoff, bad conditions — as the decision actually uses them; a setting left at its built-in default, such as the default bad-condition list, is omitted — plus the raw data/options),
- the live decision with its full per-day forecast and the aggregates (precip total, min/max temp, max wind, worst condition, freeze risk),
- coordinator state (enabled, active provider, last update, update count/interval; irrigation sub-state for garden-irrigation entries),
- a snapshot of **every configured weather provider's current state** (condition, temperature, wind + unit, availability) — the quickest way to spot a wrong, stale, or unavailable provider or a wind-unit mismatch,
- per-provider health + failover history, and the wash-log / snooze state.

Nothing is redacted — WashWise stores no secrets, tokens, or coordinates.

---

## FAQ

**Q: All sensors show `unavailable` right after install.**
A: The coordinator needs one successful update. Wait for your weather entity's next state change, or reload the integration from **Settings → Devices & Services → WashWise**. All WashWise entities also go `unavailable` while every configured weather provider is failing; they recover on the next successful update.

**Q: Min / max temperature shows values in °F.**
A: WashWise converts from the unit the weather entity declares in its `temperature_unit` attribute. If the entity declares no unit, open **Configure → Advanced** and set **Temperature unit** to Fahrenheit. If the entity declares the wrong unit, the setting cannot override it — report it to the weather provider integration.

**Q: Solar panels shows "No" when it's sunny.**
A: That is the inverted-logic category working as intended — for Solar panels and Garden irrigation, **yes** (`can_wash` on) means rain now or coming: the panels self-clean, or irrigation can be skipped. Clear weather means no rain to clean the panels, so the verdict is no. Switch to **Custom** if you want non-inverted behaviour.

**Q: `precip_total_mm` is always 0.**
A: The provider uses a precipitation key not in the fallback list. Open an issue with the `weather.get_forecasts` payload.

**Q: How do I monitor failovers?**
A: `sensor.washwise_<name>_active_provider` shows which source is active. `primary_provider_uptime` shows the health ratio.

---

## Contributing

Contributions are welcome! Please:

1. Fork the repository.
2. Create a feature branch (`git checkout -b feature/my-feature`).
3. Commit your changes with clear commit messages.
4. Open a Pull Request against `main`.

### Development Setup

```bash
git clone https://github.com/italo-lombardi/Home-Assistant-WashWise.git

python3.14 -m venv .venv
source .venv/bin/activate

pip install -r requirements_test.txt
```

### Running Tests

```bash
python -m pytest tests/ -v
```

### Guidelines

- Follow the [Home Assistant integration development guidelines](https://developers.home-assistant.io/).
- Add translations for any new user-facing strings.
- Write tests for new functionality.
- Keep PRs focused — one feature or fix per PR.

---

## Sibling integrations

Other Home Assistant integrations by the same author:

| Integration | Description |
|-------------|-------------|
| [Entity Availability](https://github.com/italo-lombardi/Home-Assistant-EntityAvailability) | Monitor entity availability by group — tracks offline entities, availability history, and degraded states with a custom dashboard card |
| [Entity Guard](https://github.com/italo-lombardi/Home-Assistant-EntityGuard) | Enforce entity state via declarative rules — replaces hand-written auto-off / auto-lock / kill-switch automations |
| [Entity Distance](https://github.com/italo-lombardi/Home-Assistant-EntityDistance) | Tracks distance between 2–5 HA entities (persons, devices, zones) — direction, closing speed, ETA, proximity, group sensors |
| [Entity State Tracker](https://github.com/italo-lombardi/Home-Assistant-EntityStateTracker) | Tracks time-in-state and transitions across time frames — per-state breakdowns and compliance scoring, with a custom card |
| [Fuel Compare](https://github.com/italo-lombardi/Home-Assistant-FuelCompare) | Live fuel prices from 36 providers across 30 countries |
| [DashSnap](https://github.com/italo-lombardi/DashSnap) | Record or screenshot any web page via headless Chromium — HA dashboards, Grafana, public pages; HA Add-on or Docker |
| [DashSnap Integration](https://github.com/italo-lombardi/DashSnap-Integration) | Trigger DashSnap recordings and screenshots from HA automations and scripts |

---

## License

MIT. See `LICENSE`.
