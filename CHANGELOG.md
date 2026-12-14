# Changelog

All notable changes to this project will be documented in this file.

## [0.3.5] - 2026-12-14

### Fixed
- **Verdicts no longer jump to tomorrow shortly before midnight.** For providers whose daily forecast starts tomorrow (e.g. Met Éireann), the hourly list late at night has no slot left for today, so today was dropped and the window slid a day early, firing `should_wash` events up to an hour before midnight. Today now stays in the window as a dry day.
- **Invalid icons:** Patio / deck now uses `mdi:balcony` and Motorbike uses `mdi:motorbike`; both showed blank icons before.
- **Rain totals no longer show floating-point noise** (e.g. `0.6000000000000001`) in attributes.

## [0.3.4] - 2026-12-11

### Breaking
- **Reason key `dirty_now` is renamed to `raining_now`** (and the `wash_status` / `should_wash_status` state `ok_dirty_now` to `ok_raining_now`). It is reported by solar panels and garden irrigation when it is raining (or another bad condition) right now. If an automation or template checks `dirty_now` / `ok_dirty_now`, change it to `raining_now` / `ok_raining_now`.
- **Freeze check also blocks days that stay frozen all day** (high at or below 0 °C), not only days that thaw after a sub-zero day. Entries with *Freeze check* on (car, motorcycle, boat, RV, laundry, custom by default) now say "no" through a cold spell.
- **Solar panels look two days ahead (today + tomorrow)** instead of only the current weather: rain coming tomorrow means the panels will be rinsed anyway, so the verdict says so. A horizon of 0 still means "current conditions only", and now reads *clear* instead of *no data* for non-inverted categories.
- **Rainfall sensors report as precipitation** (`measured_rainfall`, `forecast_rainfall_total`, `rain_gauge_threshold`), so Home Assistant shows them in your unit system. Home Assistant may ask you to fix the long-term statistics of these sensors once (Developer tools → Statistics), because their unit/device class changed.

### Fixed
- **US / imperial installs: rain amounts are converted to mm.** Forecast precipitation reported in inches (or cm) was read as mm, so rain counted about 25× too low against the thresholds. Wind speeds in Beaufort, ft/s and other Home Assistant units are now converted too, instead of being read as km/h.
- **Daily forecasts no longer shift one day early west of UTC.** Providers such as Open-Meteo stamp each daily row at midnight UTC; in the Americas that was converted to the previous local evening, so today's verdict used tomorrow's weather. Daily midnight-UTC rows now keep their calendar date; hourly rows still convert to local time.
- **Laundry (hourly): one rainy hour no longer blocks the whole day.** "Days until wash" now finds the first clear slot, and blocking days are listed once.
- **Reconfigure keeps your saved settings.** With *Customize thresholds* on, the form now starts from your saved values instead of the preset, so a rename no longer wipes custom thresholds or brings back a cleared wind limit. Garden irrigation keeps its gauge, switch and threshold on reconfigure, and a changed *Minimum days since last wash* takes effect. Changing category starts from the new category's preset (including wind).
- **Options → Thresholds no longer switches laundry to daily forecasts** on save.
- **Options → Irrigation can clear the rain gauge and the irrigation switch.**
- **Mark as washed:** a time picked in the UI is read as your local time (it was read as UTC), a backdated wash no longer replaces the latest one, and timestamps in the future are rejected.
- **Automations see the updated state.** WashWise events and triggers now fire after the entities update, so conditions on WashWise entities no longer read the previous value.
- **Clearing a snooze no longer fires automation events from an old cached verdict;** events come from the fresh refresh.
- **Services accept the standard `target: entity_id:` syntax,** are available while an entry is still setting up, and limit snooze to 1–720 hours.
- **Deselecting every bad condition now disables condition blocking** instead of silently reverting to the defaults.
- **Solar panels / garden:** the per-day forecast details stay filled in while it is raining now, and the "raining now" reason (now `raining_now`, see Breaking) reads *Raining now — natural cleaning* instead of *Surface dirty — wash now*.
- **Garden irrigation:** a dry (0 mm) gauge never suppresses irrigation, even with a 0 mm threshold. A gauge reporting inches or centimetres is converted to mm before it is compared with the threshold; a rate sensor (mm/h) is ignored with a warning.
- **Garden irrigation polls every 15 minutes like the other categories,** so a forecast that changes without the weather entity's state changing (and the new day at midnight) is picked up.
- **Snooze:** the verdict comes back exactly when the snooze ends instead of at the next poll, the forecast strip and provider diagnostics keep updating during a snooze (they stayed empty after a restart), a snooze no longer turns the entities unavailable when every weather provider is down, and the irrigation switch is left alone while snoozed.
- **Weather providers:** a recovered primary provider takes over again from a fallback, and removing the only weather entity no longer empties the configuration.
- **Reconfigure reloads once** (it reloaded twice and logged a Home Assistant warning), and provider-health counters are saved when Home Assistant stops.
- **Entities left over after a horizon or category change are removed,** entity icons follow the category, and duplicate device names are detected more reliably (existing entries stay editable).
- **Card:** follows the Home Assistant theme in auto mode, shows the rain-gauge row by default in irrigation mode, and keeps "Last washed … ago" up to date.
- **Card is translated and unit-aware.** All card text and the visual editor follow your Home Assistant language (all 28 translated languages), reason and weather-condition names come from Home Assistant's own translations, temperatures, wind and rain follow your unit system (°C/°F, km/h/mph, mm/in), and the title no longer keeps a localized "can wash" suffix. "Last washed … ago" uses your language's date formatting.
- **Card (irrigation mode):** the reason reads *Raining now — skip* instead of wash wording, and the diagnostics score is coloured by the badge verdict instead of the inverted raw score.
- **Card (irrigation mode):** the badge and its colour follow *Irrigation suppressed* (forecast **or** rain gauge) instead of the forecast alone, and a gauge-driven skip reads *Measured rain above threshold — skip* instead of *No rain forecast — irrigate*. Hourly forecast tile labels no longer wrap.
- **Hourly entries (Laundry):** the card's forecast tiles are labelled by hour instead of repeating one weekday, and the diagnostics say *Hours analyzed*.
- **Most severe forecast condition** is a translated enum sensor instead of showing the raw weather condition key.

- **Today is judged on its forecast when a provider's daily forecast starts tomorrow** (e.g. Met Éireann in the evening): WashWise fills today from the same provider's hourly forecast, so rain later today blocks and "days until wash" reads 0 on a good day.
- **Rainfall sensors show one decimal** again (0.4 mm no longer displays as "0 mm"); snooze remaining shows whole minutes.
- **Restarts no longer count as weather-provider failures** in provider health, and a setup retry no longer leaks event listeners.

### Changed
- **Translations:** service fields (including the Entity target), snooze defaults, the temperature-unit help text and a new error message are translated in every language.
- **Card bumped to v0.3.4.** Its reason row now shows the same short label as the Reason sensor (for example *Rain*) instead of a longer card-only phrase.
- **Docs:** README, automation examples and BEHAVIOR_REFERENCE.md synced with the current behavior.

## [0.3.3] - 2026-11-30

### Fixed
- **Full forecast horizon is analyzed again when the provider includes an already-elapsed day.** Just after local midnight some weather providers still list *yesterday* in their daily forecast. WashWise trimmed the forecast to the configured number of days *before* discarding past days, so that elapsed day used up a slot and the horizon came up one day short (e.g. a 3-day car wash entry analyzed only 2 days, and the last day's sensors read *unknown*). The order is now fetch → drop past days → trim, so the configured number of future days is always analyzed when the provider supplies them.
- **Forecast day dates are matched against your local calendar day.** Forecast timestamps are now converted to Home Assistant's local timezone before their date is compared to "today". Previously a provider timestamp in UTC (or another timezone) could, near local midnight in a non-UTC timezone, drop the genuine first local day or keep a stale one — the same horizon-shrink symptom in a different guise. This matters most for users several hours off UTC.

## [0.3.2] - 2026-11-13

### Fixed
- **No more constant disk writes for provider health.** The integration persisted its provider-health record (success/failure counters, last-seen timestamp) to disk on *every* coordinator update — including the normal healthy case — so a working install rewrote its storage file every poll (~every 15 min per entry, more often when a weather entity changes state). On SD-card / eMMC-backed Home Assistant hosts that is needless flash wear just to save an incrementing counter. The counters now accrue in memory and are written to disk only when something meaningful changes (a provider goes down or recovers, or its error changes) and are flushed on a periodic cadence and at shutdown, so they still survive a restart. Values are unchanged; only the redundant writes are gone.
- **No more coordinator deprecation warning on HA 2026.8+.** The data coordinator is now constructed with the `config_entry` argument Home Assistant expects, silencing the deprecation warning and the removed-in-a-future-release implicit fallback.

## [0.3.1] - 2026-11-06

### Added
- **`should_wash_status` sensor** — a combined enum sensor mirroring `wash_status` but for the recency-aware should-wash gate. It merges the verdict and reason into one translated string (e.g. *Wash now — clear & overdue*, *Not yet — washed recently*, *Hold off — rain coming*), distinct from `wash_status` which only reflects `can_wash`. When the weather blocks a wash **and** the surface was also washed too recently, the state carries both facts (e.g. *Hold off — rain coming, washed recently*). Fully translated across all 29 locales.
- **Recency attributes on `should_wash_status`** — `can_wash`, `days_since_last_wash`, `min_days`, and `reason` are exposed as attributes so the recency gate is visible in every state, not only the `not_due_yet` one (mirrors the `should_wash` binary sensor).

### Fixed
- **`wash_status` never shows "unknown"** — the combined wash-status sensor now resolves every reachable verdict/reason combination to a real state (falling back to *No forecast data*) instead of occasionally rendering Home Assistant's reserved `unknown` state.
- **`unknown_clear` state retexted** — the inverted-mode (solar/garden) "clear but no rain coming" state now reads *No — No rain in forecast* / *Not needed — no rain in forecast* instead of the misleading literal "Unknown".
- **Card "Not yet" no longer contradicts the reason** — in `verdict_source: should_wash`, a *Not yet* badge now shows *Reason: Washed too recently* instead of the weather reason (e.g. "clear"); a weather-blocked state that was also washed recently shows both (e.g. *Rain · washed recently*).

### Changed
- **Card bumped to v0.3.1** — carries the should-wash reason fix above.

## [0.3.0] - 2026-11-05

### Added
- **`should_wash` binary sensor** — ON when the weather allows a wash **and** at least *Minimum days since last wash* have passed since the last wash. The **Minimum days since last wash** field sits on the main setup screen (and reconfigure), just before *Customize thresholds*; it defaults to **0** (disabled → mirrors `can_wash`), so existing setups are unchanged.
- **Named automation triggers** — `should_wash` on/off, `can_wash` on/off, and `verdict changed`, discoverable in the automation editor with an optional per-entry scope. See [docs/AUTOMATION_EXAMPLES.md](docs/AUTOMATION_EXAMPLES.md).
- **Card `verdict_source` option** — set to `should_wash` for a three-way badge (Wash now / Not yet / No) plus washing-days diagnostics. Defaults to `can_wash`.
- **Card snooze display** — a snoozed entry shows a dedicated *Snoozed* badge (both modes) with a live "Resumes" countdown that ticks on its own.

### Fixed
- **Card no longer flashes "Entity not found" while loading** — a missing entity during Home Assistant's state-restore now keeps showing the loading animation until the entity appears (or a grace window elapses), instead of briefly showing an error.
- **Snooze no longer hides the diagnostics section** — the diagnostics block now follows only its own `show_diagnostics` toggle, independent of snooze state.
- **Diagnostics stay populated while snoozed** — a snooze now carries the last real forecast, so the diagnostics block and forecast strip keep showing weather data instead of truncating to a near-empty section.
- **Solar-panel / garden-irrigation Wash Status no longer shows "unknown"** — for these inverted categories a positive verdict (rain/snow expected) now renders a proper *Yes — …* state instead of an empty "unknown".
- **Dry freezing day no longer triggers a solar/irrigation "wash now"** — a cold, dry day is no longer treated as a cleaning/watering signal for inverted categories.
- **Reconfigure no longer resets *Minimum days since last wash*** — the should-wash gate is now preserved across a non-customize reconfigure (e.g. a rename) instead of silently resetting to 0.
- **Forecast-strip weekday is correct in all timezones** — the day label is now built from the local date, fixing an off-by-one for users in negative-UTC offsets.
- **Card follows the should_wash sensor live** — in `verdict_source: should_wash`, a should_wash-only change now re-renders the card immediately instead of waiting for another change.
- **Verdict uses one consistent calendar** — the forecast staleness filter and the decision engine now both anchor on Home Assistant's local date, avoiding a near-midnight day-boundary disagreement.
- **Epoch-seconds forecast timestamps parsed correctly** — numeric timestamps in seconds are no longer misread as milliseconds.
- **Minor robustness** — freeze-risk tolerates a malformed forecast day, diagnostics never carry an invalid blocking-day, and the score gauge reports "Unknown" to screen readers for a null score instead of a misleading "0".

### Changed
- **Minimum Home Assistant version raised to 2025.11.0** — required by the named-trigger platform.

## [0.2.7] - 2026-10-27

### Added
- **Download Diagnostics** — WashWise now supports Home Assistant's *Download diagnostics* (entry ⋮ menu). The export is comprehensive, to make debugging a confusing verdict or a bug report self-contained: the fully-resolved config (thresholds/weights/wind/bad-conditions as the decision actually uses them, plus raw data/options), the live decision with its full per-day `forecast_summary` and aggregates, coordinator state (`enabled`, active provider, `last_update`, update count/interval, irrigation sub-state), a snapshot of every configured weather provider's current state (condition/temp/wind + availability — surfaces a wrong/stale/unavailable provider or a unit mismatch at a glance), per-provider health + failover history, and the wash-log/snooze state. Nothing is redacted — WashWise stores no secrets, tokens, or coordinates.
- **`washwise_verdict_changed` event** — the coordinator fires this event on the HA bus whenever a verdict flips (any change to `can_wash`, `reason`, `score`, or `days_until_wash`), carrying `entry_id`, `title`, `category`, `can_wash`, `previous_can_wash`, `score`, `reason`, and `days_until_wash`. Lets automations react to "it just became washable" (or stopped being) without hand-rolling template triggers. Entering/leaving snooze or a no-data state counts as a flip; an idle re-poll with an identical verdict does not. Does not fire on the first decision after a restart (so a reload cannot re-trigger listening automations on an unchanged verdict).
- **Optional wind blocker/penalty** — a per-entry `wind_threshold_kmh` threshold. **New configurations** created from this release on are seeded with a sensible per-category default (car / motorcycle / boat / rv_camper / patio_deck **35**, bicycle **40**, windows_house **25**, laundry **50**, custom **30** km/h; solar-panels and garden-irrigation omit it because wind is irrelevant to their inverted logic). The defaults scale with the forecast horizon so long-horizon categories do not over-block. **Existing configurations created before this release are NOT changed** — they keep the wind blocker **off**. To opt in, an existing user must open the entry's *Options → Thresholds* (or Reconfigure with "customize" ticked) and enter a `wind_threshold_kmh` value manually; it stays disabled until they do. When set, a forecast day whose wind speed exceeds the threshold blocks washing with a new `wind` reason and a scaled score penalty, mirroring the precipitation blocker. Provider wind values are normalised to km/h from m/s, mph, and knots (resolving the unit from the entity's `wind_speed_unit` attribute). Exposed in the config-flow and options-flow Thresholds step, and clearable.
- **Tappable card action row** — an opt-in action row on the Lovelace card (Mark washed / Snooze / Clear snooze) wired to the existing services, context-aware (offers Clear snooze while snoozed), with a confirmation prompt on the destructive Mark washed and all buttons disabled when the entity is unavailable. Hidden for garden-irrigation entries. Enabled via a `show_actions` editor toggle (default off).
- **Card last-washed row** — an opt-in row (shown directly below the verdict reason) showing how long ago the surface was last marked washed (e.g. "3 days ago"), with the absolute timestamp as a tooltip. Reads the integration's existing `last_washed` sensor; hidden until the first wash is recorded. Enabled via a `show_last_washed` editor toggle (default off).
- **Richer card diagnostics** — the card's Diagnostics block now shows the verdict reason, score, days-until-wash, days-analysed, blocking-day count, total precipitation, peak wind, freeze risk, worst condition, min/max temperature, and the active weather source (rendered as the provider's friendly name and clickable to open its more-info dialog). The `can_wash` binary sensor exposes new aggregate attributes (`precip_total_mm`, `min_temp`, `max_temp`, `max_wind_kmh`, `worst_condition`, `freeze_risk`, `days_until_wash`) derived from the forecast summary. (Fixes a pre-existing bug where the diagnostics block read attribute names the integration never published, so it showed only "Days analyzed".)
- **18 new translation locales** — zh-Hans, zh-Hant, ru, ja, ko, uk, cs, sk, hu, ro, bg, hr, fi, el, tr, lt, lv, ca. Backend language count: 11 → 29.

### Fixed
- **`last_update` sensor no longer frozen** — the Last update sensor was seeded once from the config entry's creation time and then never advanced, because `WashWiseCoordinator` extends the base `DataUpdateCoordinator` (which, unlike `TimestampDataUpdateCoordinator`, never touches `last_update_success_time`). The sensor therefore reported each entry's *creation* time forever — defeating its purpose of spotting a stalled integration. It now advances to the current time on every verdict (the coordinator updates `last_update_success_time` in its single verdict choke point, covering the provider walk, the snooze short-circuit, and the synchronous card-action pushes).
- **`most_severe_forecast_condition` no longer reports a benign sky as "most severe"** — the Worst condition sensor latched the *first* forecast day regardless of severity (because the running max started at `None`), so an all-clear forecast surfaced e.g. `partlycloudy` as the most severe condition — contradicting the card's `worst_condition` attribute, which correctly reported none. The sensor now only considers conditions that carry a severity (i.e. are in `BAD_CONDITION_SEVERITY`) and returns `None` when the forecast holds nothing bad, matching the card's aggregate.
- **Customize-create pre-fills the wind cutoff with the category default** — when adding a new configuration with "Customize thresholds" ticked, the *Wind cutoff (km/h)* field rendered empty instead of showing the category's default (e.g. car → 35), so a user who customized got no wind blocker unless they typed one. The config-flow thresholds step now falls back to the category preset for the wind `suggested_value` on a fresh create (the per-category seed only ran the non-customize path). The options flow is unchanged: it stays user-value-only so an entry whose wind was explicitly cleared is not re-seeded on an unrelated edit.
- **Instant card response to Mark washed / Snooze / Clear snooze** — these actions previously called a full coordinator refresh, which re-fetches the weather forecast over the network, so the card took several seconds to reflect a tap. They now push the updated state synchronously: Mark washed re-renders the wash-log sensors against the current verdict (the weather-derived verdict is unchanged by a wash), Snooze pushes the deterministic snoozed verdict, and Clear snooze restores the last cached verdict immediately while a background refresh recomputes against current weather. No forecast fetch blocks the UI update.
- **Card action row no longer silently hidden** — enabling the `show_actions` toggle previously appeared to do nothing in the card-editor preview pane and during early page load, because the row was gated on the entity-registry `config_entry_id`, which is absent there. The row now renders whenever `show_actions` is on (wash mode); the config entry is resolved lazily when a button is tapped, and a tap before the registry hydrates harmlessly no-ops. Buttons remain disabled while the entity is unavailable.
- **Honest verdict when no forecast data** — when every forecast entry is missing (`days_analyzed == 0`), the reason is now `no_data` instead of the misleading `clear`. The verdict was already `can_wash == False`; the card and `reason`/`wash_status` sensors now say *why* rather than reporting a confident-looking "clear".
- **Card reason labels** — the card now renders friendly text for every decision reason (including the new `wind` / `no_data` plus the previously-unmapped `raining_now` / `bad_current_condition`) instead of leaking the raw reason key onto the dashboard. A regression test walks the full reason enum so a future reason can't silently render raw.

## [0.2.6] - 2026-07-03

### Added
- **Laundry category** — new `laundry` preset tuned for hang-drying: 7-hour hourly horizon, 0.1 mm precipitation cutoff, freeze check enabled. Uses hourly forecast by default so the question "is it safe to hang washing out now?" is answered on a drying-window timescale rather than a whole-day basis. Addresses [#18](https://github.com/italo-lombardi/Home-Assistant-WashWise/issues/18).
- **`Days analyzed` sensor adapts to forecast type** — shows "Hours analyzed" with unit `h` for hourly entries, "Days analyzed" with unit `d` for daily. Sensor unique_id unchanged; existing history and automations unaffected.

### Fixed
- **Stale forecast entries filtered before decision** — forecast entries with a date earlier than today are now dropped before being passed to `decision.compute()`. Providers that return yesterday's data (stale cache) no longer inflate `days_analyzed` or influence the verdict.
- **All-stale provider correctly fails over** — when every forecast entry from a provider is stale, the provider is marked unhealthy (`stale_forecast`) and the coordinator walks to the next provider in the chain, mirroring the existing `no_forecast` guard.
- **Stale filter skipped for `horizon=0` categories** — the solar-panels preset uses `days=0` (forecast irrelevant). The stale filter previously fired on the dummy forecast slice fetched for that path; it now mirrors the `no_forecast` guard's `horizon > 0` condition.
- **Stale filter date anchor uses HA local time** — `today` is now derived from `dt_util.now().date()` (HA's configured timezone) rather than UTC, so forecast entries dated "today" in the user's local timezone are not incorrectly filtered for users in UTC+ zones late in the day.
- **Category preset seeds `forecast_type`** — when a category preset includes a `forecast_type` key (e.g. `laundry` → `hourly`), the initial config-flow thresholds step now pre-fills that value instead of always defaulting to `daily`. Existing entries are unaffected; users can override via Options flow.
- **Coordinator `forecast_type` resolution falls back to category preset** — entries created without custom thresholds (e.g. new laundry entry with defaults) now correctly use the preset's `forecast_type` via the resolution chain `options → data → preset → default`. Previously the fallback stopped at `default` ("daily"), causing laundry entries without customisation to use daily forecast instead of hourly.
- **Reconfigure unticking `customize_thresholds` now strips stale threshold keys from `entry.data`** — previously, reconfiguring with `customize_thresholds=False` left old threshold values (including `forecast_type`, `days`, `precip_threshold_mm`) in `entry.data` because they were inherited via `{**entry.data, ...}`. These stale values silently overrode the category preset until the user explicitly re-customised. Now stripped on reconfigure for both standard and `garden_irrigation` categories.

## [0.2.5] - 2026-06-21

### Performance
- **`StoredData` cached in memory; reload only on write (WW-3).** The coordinator's per-tick health-update path was issuing multiple `Store.async_load()` calls per coordinator tick (every provider walked, plus the initial snooze read), driving redundant disk I/O on idle Pi 5 NVMe setups. The store now keeps a single in-memory copy of `StoredData`, populated once on first access and refreshed in-memory on every `save()`. Concurrent first-readers funnel through an `asyncio.Lock` for single-flight load. Disk reads per coordinator tick: **N → 0** on idle (one read per integration lifetime; writes still flush via the existing `Store` mechanism). `decision.compute()` remains a pure function — unchanged.

### Added
- `WashWiseStore.disk_read_count` diagnostic counter — counts actual `Store.async_load()` calls (not cache hits) so users can verify the drop on idle.
- Debug log on every disk read: `WashWise storage read for <entry_id>: <reason> (total reads=<n>)`.

## [0.2.4] - 2026-06-20

### Added
- **`sensor.<name>_wash_status`** — single-state enum sensor that merges `can_wash` + `reason` into one translated string ("Yes — clear", "No — rain expected", …). Lets dashboards and automations branch on a single value without composing two entities. Translations shipped for all 11 supported locales.

### Maintenance
- Bump `pytest-homeassistant-custom-component` to `>=0.13.339,<0.13.340` to track HA core 2026.6.3 (dependabot #13).
- Bump `actions/checkout` from v6 to v7 in `validate.yml` and `release.yml` — picks up the fork-PR safety fix and ESM toolchain upgrade (dependabot #12).
- Note: dependabot #14 (`pytest>=9.1.1`) conflicts with `pytest-homeassistant-custom-component==0.13.339` which pins `pytest==9.0.3`; deferred until upstream relaxes the pin.
- **100% branch coverage** — enabled `--cov-branch` in `pytest.ini`, added 12 targeted tests covering remaining partial branches across `__init__.py`, `binary_sensor.py`, `config_flow.py`, `coordinator.py`, `decision.py`, `services.py`, `weather_source.py`. Two unreachable branches marked `# pragma: no branch` (loop over a 2-tuple in `sensor._resolve_horizon`; `primary is not None` in `coordinator._handle_state_change` after a `eid in weather_ids` guard).

## [0.2.3] - 2026-06-19

### Fixed
- **Options-flow provider list ignored after save** — reordering or replacing weather sources via Settings → Options → Providers landed in `entry.options` but the coordinator only read `entry.data`, so sensors kept using the old provider chain even after a manual reload. The coordinator now merges `options` over `data` for `weather_entities` (active provider lookup, registry/state listeners, registry rename writeback) so reordering takes effect immediately.
- **`forecast_type` change ignored after save** — switching between `daily` and `hourly` in Options → Thresholds saved to `entry.options` but the coordinator read `entry.data` only. Now reads options first.
- **Threshold/scoring/conditions edits silently ignored when `customize_thresholds` was off** — saving any field under Options → Thresholds, Scoring, or Conditions now auto-flips `customize_thresholds=True` so the user's edits actually take effect. The toggle stays exposed in the initial setup and reconfigure flows for users who deliberately want preset behaviour.
- **`PrimaryProviderUptimeSensor` pinned to original config-flow primary** — same root cause as the coordinator fix; the diagnostic uptime sensor read `entry.data` only, so an Options → Providers reorder left the uptime % attributed to the old primary. Now routes through the coordinator's `_weather_ids()` helper.
- **Reconfigure shadowed by stale options after an options-flow save** — if the user reordered providers via the options flow first and later ran Reconfigure with a different list, the reconfigure write to `entry.data` was silently shadowed by the leftover `entry.options[weather_entities]`. Reconfigure now strips `weather_entities` from options on every save so `entry.data` becomes the authoritative source.
- **Reconfigure values for thresholds/scoring/conditions shadowed by stale options** — symmetric bug: an earlier options-flow save (auto-flipped `customize_thresholds=True` plus override values) survived a subsequent reconfigure. Reconfigure now also strips the customize gate plus every threshold/scoring/conditions key from `entry.options` on every save, so reconfigure values always win — whether the user ticks the toggle (overrides freshly captured in data) or unticks it (category preset takes effect).
- **Reconfigure irrigation values shadowed by stale options** — same shadow class for `garden_irrigation`: rain gauge entity, threshold, and switch entity edited via Options → Irrigation landed in `entry.options` and silently overrode any subsequent reconfigure of the same fields. Reconfigure now also strips `CONF_RAIN_GAUGE_ENTITY`, `CONF_RAIN_GAUGE_THRESHOLD_MM`, and `CONF_IRRIGATION_SWITCH_ENTITY` from options on every save.

## [0.2.2] - 2026-06-18

### Fixed
- **Forecast diagnostics frozen at "Unknown" when current weather is bad** — the bad-current-condition short-circuit returned an empty `forecast_summary`, causing Day 1/2/3 OK, per-day score, forecast rainfall total, min/max temp, and worst-condition sensors to render `Unknown` whenever it was raining at the time of the update. The horizon is now walked and these diagnostics populate even while the verdict stays `can_wash=False, reason=bad_current_condition`.
- **`days_until_wash` sensor stuck at "Unknown" under bad current weather** — now resolves to the first unblocked forecast day even when the current condition short-circuits the verdict.
- **`blocking_days` attribute on `can_wash` binary sensor mixed forecast dates with a current-weather reason** — `blocking_days` is now `[]` when reason is `bad_current_condition`; per-day blocked state is still visible via `forecast_summary[i]["blocked"]`. The top-level `blocking_days` attribute (duplicate of `decision_details.blocking_days`) was also removed from `extra_state_attributes`.

### Changed
- **Coordinator emits a debug log on every successful update** (active provider, can_wash, reason, score, days_analyzed). Lets users running `logger: custom_components.washwise: debug` confirm the integration is ticking even when nothing is wrong.

## [0.2.1] - 2026-06-15

### Fixed
- **Score sensor state class restored** — `ScoreSensor` and `DayScoreSensor` had `MEASUREMENT` state class removed in v0.2.0, causing HA to warn that long-term statistics can no longer be tracked. State class restored: 0-100 score values fluctuate over time and are useful as historical trends.

## [0.2.0] - 2026-06-15

### Added
- **Garden irrigation** category (`garden_irrigation`) — inverted logic where `can_wash=True` means rain is forecast, so irrigation should be skipped.
- Rain gauge support: configure a `sensor` or `input_number` entity; measured rain suppresses irrigation when it meets or exceeds a configurable mm threshold (default 5 mm).
- Irrigation switch control: configure an `input_boolean` or `switch` entity; coordinator turns it off when irrigation is suppressed and on when conditions are dry.
- Event-driven updates for `garden_irrigation`: `update_interval=None`, state-change events on rain gauge entity for instant updates.
- New binary sensors (garden irrigation): `irrigation_suppressed`, `forecast_blocks_irrigation`, `irrigation_switch_state`.
- New sensors (garden irrigation): `measured_rain_mm`, `rain_gauge_threshold_mm`.
- `set_irrigation_switch` service: manually override the irrigation switch via `entry_id` + `state`.
- `mark_irrigated` button translation key for garden irrigation instances.
- `REASON_RAINING_NOW = "raining_now"` reason key for inverted short-circuit path ("Surface dirty — wash now").
- `docs/TESTING_DOCKER.md` — live integration testing guide for HA Docker dev container.
- Translations updated for all 11 languages: new irrigation step, entity names, `garden_irrigation` category label, `set_irrigation_switch` service.

### Fixed
- **Invert-mode bad-current-condition short-circuit** — `solar_panels` / `garden_irrigation` silently fell through on bad weather (e.g. `exceptional`); now returns `can_wash=True, reason=raining_now` immediately.
- **Score sensor float rendering** — `ScoreSensor` / `DayScoreSensor` had `MEASUREMENT` state class, storing scores as float in long-term statistics. State class removed (point-in-time verdict, not time-series).
- **Coordinator crash on naive snooze timestamp** — `fromisoformat()` could return naive `datetime` from legacy data; now always promoted to UTC before comparison.
- **Spurious double-freeze blocker** — carry-forward temperature used `tmin` even when freeze triggered by `tmax`; now prefers `tmax`.
- **Empty forecast granted wash permission** — `days_analyzed == 0` returned `can_wash=True`; now returns `can_wash=False` to block on weather-source outages.
- **`datetime.date` in binary-sensor attributes caused recorder crash** — `forecast_summary` dicts contained raw `date` objects (not JSON-serialisable); now serialised to ISO strings.
- **`gc_stale_health` crash on mixed-timezone data** — `_parse_ts` returned naive `datetime` for timestamps without UTC offset; now always tz-aware.
- **`gc_stale_health` kept unparseable records indefinitely** — unparseable timestamps now treated as stale and removed.
- **`last_error` not cleared on provider recovery** — stale error message now cleared on first successful update.
- **`gc_stale_health` was never called** — wired into coordinator update pipeline; runs every 50 updates.
- **Reconfigure flow skipped `async_step_thresholds`** — entries with `customize_thresholds=True` now mirror the initial user step.
- **`async_step_thresholds` created duplicate entry on reconfigure** — now calls `async_update_reload_and_abort` on reconfigure path.
- **Services unregistered even when platform unload failed** — `async_unregister_services` now inside `if unload_ok:` guard.
- **Deprecated `OptionsFlow.__init__` pattern** — `WashWiseOptionsFlow` constructor removed; uses `self.config_entry` directly.
- **Options flow irrigation fields blank on edit** — `CONF_RAIN_GAUGE_ENTITY` and `CONF_IRRIGATION_SWITCH_ENTITY` selectors now include `default=` to pre-populate saved values.
- **Freeze-blocked days not counted in invert mode** — freeze now suppresses irrigation/solar signals in the inverted-logic path.
- **Score inconsistency in invert mode no-rain branch** — score now consistently inverted in both invert-mode branches.
- **Card JS version mismatch** — `washwise-card.js` redeployed as v0.2.0; Lovelace resource URL updated to bust browser cache.

### Changed
- **Advanced options step**: removed `scan_interval_minutes` — garden irrigation is event-driven; other categories use a fixed default.
- **Thresholds options step**: removed redundant `customize_thresholds` toggle.
- Category selector order: `garden_irrigation` inserted before `custom`.

## [0.1.0] - 2026-06-12

### Added
- Initial release — decides whether to wash a surface (car, motorcycle, bicycle, boat, RV, windows, solar panels, patio/deck, or custom) based on HA weather forecast data.
- Rule-based decision engine: walks forecast horizon, blocks on bad conditions / precipitation / freeze crossings, emits 0–100 score, blocking reason, and per-day breakdown.
- 9 category presets with sensible defaults; optional inverted logic for `solar_panels`.
- Multi-provider weather source: any HA `weather` entity; ordered fallback list; unit conversions; daily and hourly forecast modes.
- Failover tracking and `primary_provider_uptime` diagnostic sensor.
- Persistence layer (`storage.py`): wash log, snooze-until, provider health — survives restarts; stale records GC after 30 days.
- Config flow, reconfigure flow, full options flow.
- Binary sensors: `can_wash`, `freeze_risk`, per-day `day_N_ok`.
- Sensors: `score`, `reason`, `days_until_wash`, `days_since_wash`, `last_washed`, `wash_count_30d`, `active_provider`, `last_update`, diagnostics, `snooze_remaining`, per-day scores.
- Services: `mark_washed`, `snooze`, `clear_snooze`. Button: `mark_washed`.
- Custom Lovelace card: theme (auto/light/dark), score gauge, compact mode, section toggles, visual editor, collapsible diagnostics.
- Frontend resource auto-registration.
- Multi-instance support.
- Backend translations for 11 languages.
- HACS support via `hacs.json`.
- 100% test coverage gate; CI: ruff + pytest + hassfest + HACS validate + tag-driven release.
