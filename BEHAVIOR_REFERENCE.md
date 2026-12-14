# WashWise — Behavior Reference

How WashWise turns a weather forecast into a wash-day verdict — which provider
it reads, how the decision and 0–100 score are computed, when a snooze or a
stale forecast changes the answer, and exactly when each of the five bus events
fires, with what payload. This is the runtime truth behind the events in the
trigger picker and the status shown on the card. For ready-made automations that
consume these events see [`docs/AUTOMATION_EXAMPLES.md`](docs/AUTOMATION_EXAMPLES.md).

Source of truth: `custom_components/washwise/decision.py` (the pure scoring
algorithm), `coordinator.py` (provider chain, forecast handling, snooze, event
firing), and `const.py` (event names, category presets, thresholds). Entities
live in `sensor.py` / `binary_sensor.py` / `button.py`; services in
`services.py`; named triggers in `trigger.py`.

---

## 1. What an entry does

A WashWise **entry** watches one or more weather providers and answers one
question for a single activity (wash the car, dry laundry, run irrigation):
**is now — or a day soon — good for it?** It reports along two verdicts and a
score:

- **can_wash** — the weather-derived verdict. `True` when the current condition
  is not "bad" **and** no day in the configured horizon is blocked by
  precipitation, a bad condition, freezing, or wind. This is the raw answer.
- **should_wash** — a derived *gate* on top of `can_wash`: `can_wash` **and**
  it has been at least `should_wash_min_days` since the last recorded wash.
  `should_wash` answers "*should* I, given I washed recently?" — it is `False`
  while `can_wash` is `True` if you washed too recently. Default `min_days` is
  `0`, so by default `should_wash == can_wash`.
- **score** — 0–100, higher = better wash day, from weighted penalties
  (precip / freeze / condition / wind). See §3.

**The horizon.** Each verdict looks `days` forecast entries ahead (the
category's `days` preset, 0–7). `days = 0` means "current conditions only, no
forecast walk".

**Inverted categories.** `solar_panels` and `garden_irrigation` run **inverted
logic**: rain is a *positive* signal (rain cleans panels / waters the garden),
so a wet forecast flips to a `True` verdict and a *high* score. Inverted entries
disable the wind and (effectively) the blocker semantics — see §3.

**Membership / providers.** An entry lists one or more weather entities in
priority order. Each poll walks them until one is healthy (§5). A
`garden_irrigation` entry can additionally drive a physical irrigation switch
and read a rain gauge.

Every event carries the entry's `entry_id` (HA's stable per-entry id, unchanged
across renames), `title` (display name), and `category`. An automation matches
on `entry_id` to react to one entry.

---

## 2. The five events

All payloads carry `entry_id`, `title`, and `category`. Beyond those, each event
carries the fields in the table. Events fire **only on a verdict flip** — an
idle re-poll that produces the identical verdict fires nothing (see
"Fire-on-change", below).

| Event | Fires when | Extra payload fields |
|---|---|---|
| **washwise_verdict_changed** | Any user-visible part of the verdict changes: `can_wash`, `reason`, `score`, `days_until_wash`, or the derived `should_wash` gate. Entering/leaving snooze or a no-data state is a real change and fires. | `can_wash`, `previous_can_wash`, `should_wash`, `previous_should_wash`, `score`, `reason`, `days_until_wash` |
| **washwise_can_wash_on** | `can_wash` flips `False → True`. | `can_wash` (`True`), `previous_can_wash`, `score`, `reason`, `days_until_wash` |
| **washwise_can_wash_off** | `can_wash` flips `True → False`. | `can_wash` (`False`), `previous_can_wash`, `score`, `reason`, `days_until_wash` |
| **washwise_should_wash_on** | The `should_wash` gate flips `→ True` (can_wash true **and** days-since-wash ≥ `min_days`). | `should_wash` (`True`), `can_wash`, `days_since_last_wash`, `reason` |
| **washwise_should_wash_off** | The `should_wash` gate flips `→ False` (verdict dropped, or a fresh wash reset days-since below `min_days`). | `should_wash` (`False`), `can_wash`, `days_since_last_wash`, `reason` |

**Fire-on-change.** All five are decided at one choke point (`_set_decision`), which
compares a *fingerprint* of the verdict — `(can_wash, reason, score,
days_until_wash, should_wash)` — against the previous one. Unchanged → silent.
`verdict_changed` fires on any fingerprint delta; the `can_wash_*` / `should_wash_*`
edge events fire only on their specific boolean flip, and can fire **in the same
poll** as `verdict_changed`.

**Events fire after entity state.** `_set_decision` only *queues* the events. They
are fired from the coordinator's `async_update_listeners`, after every entity has
written its new state, so an automation triggered by an event that checks a
WashWise entity in a condition sees the new state, not the previous one. A queued
event therefore fires on the next listener update (the end of the refresh, or the
synchronous push in `mark_washed` / `snooze`).

**First decision is silent.** The very first verdict after load/reload
(`prev is None`) never fires any event — there is no prior verdict to have
changed from. `_last_decision` is **not** restored across restarts, so this
prevents every HA restart from re-firing edges (and double-triggering
automations) on an unchanged verdict. A changed option also reloads the entry,
so it too starts with a silent first decision (e.g. lowering `min_days` to `0`
flips `should_wash` to on without firing `should_wash_on`).

> **Named triggers flatten the payload.** Consumed as a named trigger
> (`trigger.py` platform: `washwise.verdict_changed`, `washwise.can_wash_on`, …),
> the fields are at `trigger.can_wash`, `trigger.reason`, etc. Consumed as a raw
> event trigger (`platform: event`, `event_type: washwise_verdict_changed`), the
> same fields live under `trigger.event.data.*`. The automation examples use
> named triggers, so they read `trigger.<field>`.

---

## 3. Decision & scoring lifecycle

Source of truth: `decision.py::compute` — a **pure** function (no HA imports, no
clock, no I/O), so the algorithm is fully deterministic and unit-testable.

### 3.1 The thresholds

`compute` reads a `thresholds` dict, built by the coordinator
(`_resolve_thresholds`) from the category preset plus per-entry customize
overrides:

- `days`, `precip_threshold_mm` and `freeze_check` come from the preset, or from
  the entry's stored values when customize is on. `invert` always comes from the
  preset.
- `precip_weight`, `freeze_weight` and `condition_weight` are always present,
  set to the global defaults unless customize overrides them.
- `wind_threshold_kmh` is **never read from the preset at runtime**. The preset's
  value is copied into `entry.data` when the entry is created (and re-seeded on a
  category reconfigure, see §9.1); only that stored value (options win over data)
  is read. An entry with no stored wind value has the wind blocker disabled.
- `bad_conditions` is passed only when customize is on and a list is stored.
  `None` / absent means the default `BAD_CONDITIONS`; an explicit **empty list**
  disables condition blockers, including the bad-current-condition check.
- `wind_weight` is never passed: it is a fixed internal default of 30 that
  customize cannot change.

Recognised keys and defaults:

| Key | Default | Meaning |
|---|---|---|
| `days` | 3 | Horizon length (forecast entries walked). 0 = current only. |
| `precip_threshold_mm` | 0.2 | A day's precipitation **above** this blocks. |
| `freeze_check` | True | Enable the freeze blocker. |
| `bad_conditions` | `BAD_CONDITIONS` | Override list of blocking condition codes. Empty list = no condition blockers. |
| `precip_weight` | 40 | Score penalty weight for precipitation. |
| `freeze_weight` | 30 | Score penalty weight for freezing. |
| `condition_weight` | 30 | Score penalty weight for bad conditions. |
| `wind_threshold_kmh` | (unset) | Opt-in: a day's wind above this blocks. Unset = disabled. |
| `wind_weight` | 30 | Flat score penalty per wind-blocked day (only when threshold set). Not configurable. |

`BAD_CONDITIONS` = `lightning-rainy, rainy, pouring, snowy, snowy-rainy, hail,
exceptional`. Each has a `BAD_CONDITION_SEVERITY` (0..1) used in scoring:
`rainy` 0.5, `snowy` 0.7, `snowy-rainy` 0.8, and `pouring` / `hail` /
`lightning-rainy` / `exceptional` 1.0.

### 3.2 The algorithm (non-inverted)

```
compute(current, forecast, thresholds, invert=False):
  walked = forecast[:days]                 # days==0 → empty walk
  days_analyzed = len(walked)

  1. walk each day (always, so forecast_summary is populated); a day is BLOCKED if:
       precipitation_mm > precip_threshold_mm      → reason rain
       condition in bad_conditions                 → reason rain/snow/bad_condition
       freeze_check and (temp_max <= 0 °C           → reason freeze
                         or thaw from < 0 °C)
       wind_threshold set and wind > threshold     → reason wind

  2. current condition in bad_conditions? ──► can_wash=False, score=0,
                                              reason=bad_current_condition,
                                              blocking_days=[]
                                              days_until_wash = first non-blocked slot

  3. can_wash = (no blocking day) AND (days_analyzed > 0 OR days == 0)
       all clear          → reason=clear
       days == 0          → reason=clear (current conditions only, step 2 decided)
       days_analyzed == 0 → reason=no_data, can_wash=False  (never guess on no data)
       else               → reason = first blocker's reason

  4. score = 100 − clamp(weighted penalties), in [0,100]
  5. days_until_wash = (first non-blocked slot's date − today).days, else None
       (days == 0 and can_wash → 0: washable now)
```

**Slots, not dates.** `days_until_wash` is keyed on each slot's own `blocked`
flag, not on its date. Hourly slots share a date, so one blocked hour does not
block the whole date: the first unblocked hour of today gives `0`.
`blocking_days` lists each blocked date once (deduplicated, in order).

**Wind penalty.** A wind-blocked day costs a flat `wind_weight` (30); how far the
wind exceeds the threshold does not change the penalty.

**Score vs verdict.** Penalties are summed across the whole horizon and the
total is clamped at 0. Any precipitation above 0 costs
`precip_weight × min(1, precip / precip_threshold)` for its day — even when the
amount stays at or below the cutoff and does not block — so several days of
small amounts can read `can_wash=True` / `clear` with a low (even 0) score. The
score is diagnostic; `can_wash` never depends on it.

**Frozen days.** With `freeze_check` on, a day blocks with `reason=freeze` when
its `temp_max` is at or below 0 °C (frozen all day), or when it thaws: the
carried temperature (below) is under 0 °C and the day's `temp_min` or
`temp_max` is at or above 0 °C. A day that is mild after a mild day never
blocks on freeze, whatever its own min/max spread.

**Freeze carry-forward.** The freeze check carries the previous day's
temperature forward as `temp_check` for the next iteration, **preferring
`temp_max`** and falling back to `temp_min` (so a day that thawed via its high
does not re-trigger a freeze blocker the next day; the last known value is kept
if both are missing). This catches a transition **through 0 °C between two
days** — not only days that are themselves sub-zero.

**no_data is not "clear".** With `days > 0`, `days_analyzed == 0` (no forecast
survived) returns `reason=no_data` and `can_wash=False` — WashWise never grants
permission on absent data. `days == 0` is different: the user asked for current
conditions only, so a good current condition reads `clear`.

### 3.3 Inverted logic (solar_panels, garden_irrigation)

Blockers become positive signals:

```
invert=True:
  current condition bad  ──► can_wash=True, score=100, reason=raining_now,
                             days_until_wash=0      (rain now: panels self-clean /
                                                     skip irrigation)
  rain in horizon        ──► can_wash=True, score = 100 − normal_score,
                             reason = first blocked day's reason (rain, snow or
                             bad_condition; freeze if freeze_check is on),
                             fallback rain,
                             days_until_wash = first rainy day,
                             blocking_days = the rainy days (positive signals)
  no rain in horizon     ──► can_wash=False, score = 100 − normal_score,
                             reason = no_data if days_analyzed==0 and days>0
                                      else clear
```

For inverted categories `can_wash=True` means rain now or coming: the panels
self-clean, or irrigation should be skipped. `raining_now` is the reason key for
"bad weather now" (any condition in `bad_conditions`, not only rain). The forecast walk runs before the
`raining_now` short-circuit, so `forecast_summary` and `days_analyzed` stay
populated. "Rainy" days are days with precipitation above the threshold or a
condition in `bad_conditions`; a freeze-only day is not rainy.

Wind is **disabled** when inverted (`wind_raw = None if invert`) — a windy day
is neither a clean-signal nor a blocker, so it never contributes a bogus bonus.

### 3.4 Reasons

`clear, rain, freeze, snow, bad_condition, bad_current_condition, raining_now,
no_data, wind` come from `compute` (see `REASON_*` in `decision.py`). The
coordinator adds `snoozed` while a snooze is active (§6). These are i18n keys,
surfaced raw on the event payload and translated for display.

---

## 4. should_wash gate & wash log

`should_wash` sits on top of `can_wash` in the coordinator (not in the pure
`compute`), because it depends on persisted wash history:

```
should_wash = can_wash AND (
    min_days <= 0                      # gate transparent
    OR days_since_last_wash is None    # never washed → treated as overdue
    OR days_since_last_wash >= min_days
)
```

- `should_wash_min_days` default `0` → gate is transparent (`should_wash ==
  can_wash`). Raise it to suppress "you should wash" while you washed recently.
- **Never washed** (empty log → `days_since_last_wash` is `None`) counts as
  overdue — the days-side is True and `min_days` is ignored, so for an item
  that was never washed `should_wash == can_wash` whatever `min_days` is set to.
- `days_since_last_wash` comes from the newest wash-log entry (`mark_washed`
  button / service writes a timestamp to storage; the log is kept sorted by
  timestamp, so a backfilled past wash never displaces a newer one). It counts whole **elapsed 24-hour
  periods** since the last recorded wash (timezone-independent), not calendar
  days — with `min_days = 1` the gate opens 24 h after the wash, at the same
  time of day. `days_until_wash`, by contrast, counts local calendar dates.
- Pressing **mark_washed** does **not** change the weather verdict (`can_wash`),
  but it **does** recompute `should_wash` immediately and fires
  `washwise_should_wash_off` if the fresh wash pushes days-since below
  `min_days`. The gate is recomputed synchronously on the mark, not only on the
  next poll.

---

## 5. Provider chain & forecast lifecycle

Source of truth: `coordinator.py::_async_update_data`. Default poll interval
`SCAN_INTERVAL = 15 min`.

### 5.1 Walk the chain

Each poll, the entry's weather entities are tried in listed order. For each:

```
for eid in weather_ids:
  not available?                → health(eid, False, "unavailable");  next
  no current weather?           → health(eid, False, "no_current");   next
  forecast fetch empty (h>0)?   → health(eid, False, "no_forecast");  next
  all forecast days stale?      → health(eid, False, "stale_forecast"); next
  else                          → health(eid, True); USE THIS PROVIDER; stop
```

The first healthy provider wins; a change of active provider records a failover.
If every provider fails, the last error is surfaced and the prior decision is
kept internally (no verdict churn, no events on a transient all-down). The
refresh still counts as failed, so **every WashWise entity reads `unavailable`**
(standard coordinator-entity availability) until a provider recovers — except
while snoozed, when the snoozed verdict is published instead (§6.2). A
`mark_washed` or `snooze` call during the outage pushes data and brings the
entities back until the next failed poll.

**What triggers a refresh.** Besides the poll interval (every category,
including `garden_irrigation`), a state change of the active
provider **or of the primary** (first listed) provider refreshes immediately —
so a recovered primary takes over again while a fallback is active. A state
change of any other provider refreshes only while the primary is `unavailable` /
`unknown`. For `garden_irrigation`, a rain-gauge state change also refreshes. A live
snooze also schedules a refresh at the exact `snooze_until` instant (§6).

**Provider renames and removals.** A registry rename of a configured weather
entity rewrites the list and reloads the entry; a removal drops it and reloads.
If a removal would leave **zero** providers, the configuration is kept unchanged
(a warning is logged), so the entry recovers if the entity comes back.

### 5.2 Forecast fetch → filter → cap

The forecast is handled in **three ordered steps**, and the order is
load-bearing:

```
1. FETCH   get_forecast(eid, type, horizon + _STALE_LEAD_BUFFER_DAYS)   # over-fetch
2. FILTER  keep only days with  fd.date >= today                        # drop stale
2b. TODAY  daily and first kept day > today → prepend a today row built
           from the same provider's hourly slots for today (if any)
3. CAP     filtered[:horizon]                                           # then limit
```

- **Over-fetch** `horizon + _STALE_LEAD_BUFFER_DAYS` (7) entries, not `horizon`.
  Many providers prepend an already-elapsed day — e.g. **yesterday is still in
  the daily forecast just after local midnight**.
- **Filter** removes any day before the local date (`today = dt_util.now().date()`,
  HA-local timezone). Forecast timestamps are converted to the HA-local date when
  parsed (`weather_source._to_local_date`), so the stale filter can anchor on the
  local date rather than the provider's or UTC. One exception: a **daily** row
  stamped exactly `00:00` UTC denotes a calendar date, not an instant, and keeps
  its date unchanged (converting it would move it one day back in negative-offset
  zones). Hourly rows, and daily rows with any other time or offset, are converted.
  A naive timestamp or a date-only string is read as already local.
- **Today from hourly.** Some providers' daily forecast starts at tomorrow right
  after local midnight (e.g. Met Éireann). Then today would only be judged on the current
  condition, and `days_until_wash` would read 1 next to `can_wash = True`. So the
  same provider's hourly forecast is fetched and today's remaining slots are
  collapsed into one row (`weather_source.today_from_hourly`): precipitation
  summed (rounded to 2 decimals), condition = the worst hour by `BAD_CONDITION_SEVERITY` (else the first
  hour's), temperature range over all hours, strongest wind. Its `raw` is
  `{"source": "hourly", "hours": n}`. When no hourly slot falls on today but at
  least one is after today (late at night the list starts at the next local
  midnight; stale slots before today are ignored),
  nothing is forecast for the rest of today: a dry empty row (precipitation `0.0`,
  no condition, no temperatures or wind, `raw` `{"source": "hourly", "hours": 0}`)
  keeps today in the window, so the horizon does not slide a day forward before
  midnight. No hourly data at all (or no hourly support) leaves the daily rows as
  they are; a provider without
  `FORECAST_HOURLY` in `supported_features` is never asked. A daily forecast that
  includes today costs no extra fetch.
- **Cap** to the configured horizon **last**.

**Why the order is load-bearing.** Capping *before* filtering would spend a
horizon slot on a stale leading day that is then discarded, shrinking the
effective horizon by one (`days_analyzed = horizon − 1`): the cap would have
already dropped the last in-window day before the stale one was filtered out, so
nothing backfills the freed slot. Fetching generously, filtering stale, then
capping guarantees `days_analyzed == horizon` whenever the provider supplies
enough future days. `_STALE_LEAD_BUFFER_DAYS = 7` is generous headroom; a stale
lead is realistically at most ~1 calendar day.

**All-stale guard.** If *every* fetched day predates today (a provider whose
forecast starts tomorrow, or a far-past clock), the provider is marked
`stale_forecast` and the chain falls through — WashWise does not analyze a
forecast with zero in-window days.

### 5.3 Units

`get_forecast` normalizes each provider row to °C, mm and km/h. For each
quantity the unit is resolved as: the forecast row's own unit → the source
entity's unit attribute → (temperature only) the entry's configured fallback.

- **Temperature** (`temperature_unit`): °C / °F / K via `TemperatureConverter`.
  The configured *Temperature unit* option is only a fallback for an entity that
  declares no `temperature_unit`; it does not override a declared unit. `auto`
  falls back to HA's system unit. The current temperature (the freeze-check seed)
  uses the entity's `temperature_unit` attribute only.
- **Precipitation** (`precipitation_unit`): mm / cm / in via `DistanceConverter`.
- **Wind** (`wind_speed_unit`): the alias map (`km/h`, `kmh`, `kph`, `m/s`, `mps`,
  `mph`, `kn`, `kt`, `knot(s)`) plus any unit HA's `SpeedConverter` accepts
  (Beaufort, ft/s, …).

A missing or unrecognised unit leaves the raw number as-is (assumed °C / mm /
km/h).

### 5.4 Irrigation control (garden_irrigation)

On every decision the coordinator reads the rain gauge and settles the switch
before the events are queued:

```
gauge_suppressed    = measured > 0 and measured >= threshold_mm
forecast_suppressed = can_wash          # inverted: rain now or coming
suppressed          = gauge_suppressed or forecast_suppressed
```

- The gauge reading is converted to mm from its `unit_of_measurement` (`in`,
  `cm`, `mm`; no unit = mm). A unit that is not a depth (e.g. `mm/h`) counts as
  no reading and logs a warning.
- A gauge reading of 0 mm never suppresses, even with a 0 mm threshold. An
  unavailable, unknown or non-numeric gauge counts as no reading (the forecast
  alone decides). The gauge should be a resetting, period-based sensor (daily or
  last-24 h rain), not a cumulative lifetime total: the absolute value is
  compared, so a running total above the threshold suppresses irrigation
  permanently.
- The configured switch is **made to match the computed suppression on every
  refresh** (`turn_off` when suppressed and on, `turn_on` when not suppressed and
  off), not only when suppression changes. A manual toggle or a
  `set_irrigation_switch` call that disagrees with the computed suppression is
  reverted at the next refresh. An `unavailable` / `unknown` switch is left
  alone. For an `automation`, off disables it and on enables it.
- While a snooze is live (§6) the gauge reading and suppression flag stay
  current, but the switch is **not** actuated.
- The gauge, threshold and switch are read options-first **by key**: an option
  cleared to `None` (Options → Irrigation) wins over the value still in
  `entry.data`. The threshold defaults to 5 mm.

---

## 6. Snooze lifecycle

**Source of truth:** `coordinator.py` (`async_snooze`, `async_clear_snooze`, `_snoozed_decision`, snooze handling and expiry timer in `_async_update_data`), `storage.py` (`set_snooze`).

A snooze pauses the *recommendation*, not the weather. While a snooze is live the integration reports `can_wash = False` with `reason = "snoozed"`, but the provider walk keeps running every update, so the forecast strip, aggregates, active provider and provider health stay current (also right after a restart). The irrigation switch is not actuated while snoozed (§5.4).

### 6.1 Setting a snooze (`async_snooze`)

1. `until = now + duration` is persisted via `store.set_snooze(until)`.
2. A snoozed `Decision` is built by `_snoozed_decision()` — deterministic, needs **no** forecast fetch:
   - `can_wash = False`, `reason = "snoozed"`.
   - Forecast fields carry forward the last real decision's data (so the card still shows the strip), with **past days dropped** (a long snooze won't surface a strip full of stale dates — mirrors the stale-day filter in §5).
   - If no real decision is cached (snoozed before the first poll, or after a restart/reload), the snoozed verdict stands alone with an empty forecast.
3. `_set_decision(snooze_decision, should_wash=False)` then `async_set_updated_data(...)` pushes it immediately — no await on weather. Any edge events fire on that push.
4. A timer is armed for `until`; when it fires, the coordinator refreshes, so the real verdict returns at the exact expiry instead of at the next poll. A new snooze replaces the timer; clearing the snooze or unloading the entry cancels it.

### 6.2 Snooze on every update tick

In `_async_update_data`, **Step 3** checks `data.snooze_until`: parsed tz-aware (naive ISO is coerced to UTC), compared against `dt_util.now()` (tz-aware). If it is a future instant:

- The expiry timer is (re-)armed for that instant — it lives in memory only, so this is what restores it after a restart. Re-arming for the same instant is a no-op.
- The provider chain is walked as usual (§5.1). The real verdict is computed and cached as `_last_real_decision`, the gauge is read, but the published verdict is `_snoozed_decision()` built from that fresh forecast, with `should_wash = False`.
- If every provider fails, the snoozed verdict (with the last known forecast, or empty) is still published — it needs no forecast, so a snooze never turns the entities `unavailable`.

An expired or unparseable `snooze_until` runs the normal pipeline.

### 6.3 Clearing a snooze (`async_clear_snooze`)

1. `store.set_snooze(None)`.
2. **Display-only restore:** if `_last_real_decision` is cached in memory, it is pushed to the entities immediately (`async_set_updated_data`), with past forecast days dropped, so the card reacts without waiting for a fetch. This push does **not** go through `_set_decision`: no events fire, and `should_wash` is not recomputed (it keeps its snoozed value, `False`). The cache may be days old, so it must not produce edges.
3. Then `async_request_refresh()` recomputes against current weather. That refresh produces the real verdict, recomputes `should_wash`, and fires any edge events (compared against the snoozed verdict).

`clear_snooze` shows the cached verdict immediately, but edge events fire only from the fresh recompute; if that refresh fails, `should_wash` stays as it was during the snooze.

> **Two distinct in-memory fields** (neither persisted — see §10):
> - `_last_decision` — last verdict passed to `_set_decision` (may be a snoozed one); the baseline for event comparisons.
> - `_last_real_decision` — last **non-snoozed** verdict, used for the forecast data of a snoozed verdict and the display-only restore on clear.

### 6.4 `snooze_remaining` sensor

Remaining minutes, recomputed only when the coordinator updates (each poll, provider state change, service call, or the expiry timer), so the value is coarse between polls; at expiry the timer refresh clears it on time. For a precise countdown, use the sensor's `snooze_until` attribute (ISO timestamp). Returns `unknown` when no snooze is active, when `snooze_until` fails to parse, or when remaining ≤ 0.

---

## 7. Services

**Source of truth:** `services.py`. All four services share the `_TARGET` schema: exactly one of `entry_id` **XOR** `entity_id` (`vol.Exclusive`). `entity_id` must be exactly one entity: a string, or the one-element list that HA's `target: {entity_id: …}` produces; a multi-entity target is rejected by the schema. An `entity_id` is resolved to its owning entry via the entity registry; an unregistered entity, a missing target, or an entry that is not loaded raises `HomeAssistantError`.

> ⚠️ There is **no** `mark_irrigated` service. (`mark_irrigated` is a **button** translation_key, not a service — see §8.) The irrigation service is `set_irrigation_switch`.

| Service | Extra fields | Effect |
|---|---|---|
| `washwise.mark_washed` | `timestamp` (datetime, optional — defaults to now) | Appends a wash-log entry at `timestamp`. A naive timestamp is read as HA-local time; it is stored as UTC. A timestamp more than 5 minutes in the future (beyond a clock-skew allowance) is rejected with `ServiceValidationError` (translation key `timestamp_in_future`). The log stays sorted by timestamp, so a backfilled past wash updates `wash_count_30d` but does not change `last_washed` / `days_since_wash` unless it is the newest. Recomputes `should_wash` immediately (§4). |
| `washwise.snooze` | `hours` (int 1–720, optional) | Snoozes for `hours`. If omitted, uses `snooze_default_hours` (options first, then entry data), else 24. See §6.1. |
| `washwise.clear_snooze` | — (target only) | Clears the active snooze, shows the cached verdict and refreshes. See §6.3. |
| `washwise.set_irrigation_switch` | `state` ∈ {`"on"`, `"off"`} (**required**) | Calls `turn_on` / `turn_off` on the configured irrigation switch directly (blocking). Transient: reverted at the next refresh if it disagrees with the computed suppression (§5.4). Raises `HomeAssistantError` if no switch is configured (or the id is malformed). |

Services are registered once, in the integration's `async_setup` (`async_register_services`), so they exist even while an entry is in setup retry; a call targeting an entry that is not loaded raises. They are never unregistered.

---

## 8. Entity catalog

**Source of truth:** `sensor.py`, `binary_sensor.py`, `button.py`.

This section is the **authoritative allowlist** for the smoke health check: an entity reading `unknown` is a problem **only if it is not listed here as legitimately nullable**. "Nullable (by design)" = there exists a valid runtime state in which the entity correctly reads `unknown`.

> **Key vs entity_id suffix.** The smoke check matches on the live **`entity_id` suffix** (slugified display name), **not** the internal translation_key. The two differ for many sensors — the "entity_id suffix" column gives the live suffix wherever it differs from the key; a blank cell means suffix = key.

### 8.1 Sensors

| Entity key | entity_id suffix (if different) | Type | Reads `unknown` when… | Nullable by design? |
|---|---|---|---|---|
| `score` | `wash_score` | int (%) | decision is None | pre-first-decision only |
| `reason` | | str (enum) | decision is None | pre-first-decision only |
| `wash_status` | | str (enum) | — (falls back to `no_data`) | **never None** |
| `should_wash_status` | | str (enum) | — (falls back to `no_data`) | **never None** |
| `days_until_wash` | `days_until_possible_wash` | int (days) | decision is None, **or** `decision.days_until_wash` is None (no wash window: snoozed, every analyzed day blocked, or inverted with no rain). A day that is washable today reads `0`, not unknown | ✅ **nullable** |
| `days_since_wash` | `days_since_last_wash` | int (days) | **no wash ever logged** | ✅ **nullable** |
| `last_washed` | | datetime | **wash log empty / no timestamp** | ✅ **nullable** |
| `wash_count_30d` | `wash_count_30_days` | int | store not ready | pre-ready only |
| `active_provider` | | str | `active_provider_label` is None | transient |
| `last_update` | | datetime | `last_update_success_time` is None — never once entities exist: the first verdict stamps it, and a failed first refresh creates no entities | effectively never |
| `days_analyzed` / `hours_analyzed` | | int | decision is None | pre-first-decision only |
| `precip_total_mm` | `forecast_rainfall_total` | float (mm, `precipitation` device class: HA shows it in the user's unit system) | decision None **or no precip values** in horizon | ✅ **nullable** |
| `worst_condition` | `most_severe_forecast_condition` | str (`enum`: one of the `BAD_CONDITION_SEVERITY` keys; states translated) | decision None **or no bad-severity condition** in horizon (benign forecast) | ✅ **nullable** |
| `min_temp` | `minimum_forecast_temperature` | float (°C) | decision None **or no valid `temp_min`** in horizon | ✅ **nullable** |
| `max_temp` | `maximum_forecast_temperature` | float (°C) | decision None **or no valid `temp_max`** in horizon | ✅ **nullable** |
| `primary_provider_uptime` | | float (%) | no weather ids, store/health None, or 0 total samples | ✅ **nullable** |
| `snooze_remaining` | | int (min) | no active snooze / parse fail / remaining ≤ 0 | ✅ **nullable** |
| `category` | | str | `CONF_CATEGORY` absent from `entry.data` | effectively never (always set) |
| `day_{i+1}_score` | (placeholder resolves to `day_1_score`, …) | int (%) | decision None **or day index ≥ horizon length** | ✅ **nullable** (short horizon) |
| `measured_rain_mm` | `measured_rainfall` | float (mm, `precipitation` device class; the `threshold_mm` attribute is always mm) | `coordinator.measured_rain_mm` is None (no rain gauge) | ✅ **nullable** |
| `rain_gauge_threshold_mm` | `rain_gauge_threshold` | float (mm, `precipitation` device class) | `coordinator.rain_gauge_threshold_mm` is None — only before the first decision (garden entries always have a threshold: the configured value or the 5 mm default; the gauge itself is optional) | pre-first-decision only |


### 8.2 Binary sensors

| Entity key | Reads `unknown` when… | Nullable by design? |
|---|---|---|
| `can_wash` | decision is None | pre-first-decision only |
| `should_wash` | `coordinator.should_wash` is None | pre-first-decision only |
| `day_{i+1}_ok` | decision None, day index ≥ horizon length, entry not dict, or `blocked` key absent | ✅ **nullable** (short horizon) |
| `freeze_risk` | decision is None. Otherwise ON when any analysed day's `temp_min` (or `temp_max` when no min) is at or below 0 °C; ignores `freeze_check` | pre-first-decision only |
| `irrigation_suppressed` | `coordinator.data` is None | pre-first-decision only |
| `forecast_blocks_irrigation` | `coordinator.data` is None | pre-first-decision only |
| `irrigation_switch_state` | `coordinator.irrigation_switch_state` is None (switch never set) | ✅ **nullable** |

Entity_id suffixes: `can_wash`, `should_wash`, `irrigation_suppressed`, `forecast_blocks_irrigation`, `irrigation_switch_state` match their keys; `freeze_risk` → `freeze_risk_in_forecast`; `day_{i+1}_ok` resolves to `day_1_ok`, `day_2_ok`, … (placeholder).

The `can_wash` sensor's aggregate attribute `freeze_risk` has a different rule: it is `True` when a freeze **blocker** fired on some analysed day (a crossing through 0 °C with `freeze_check` on). A sustained freeze can therefore show the `freeze_risk_in_forecast` entity ON while the attribute is `False`.

The `can_wash` sensor also exposes `forecast_type` (`daily` / `hourly`, the type used by the last provider walk; `null` before the first one). Each `forecast_summary` entry carries `datetime`: the slot's local start time (ISO 8601) for hourly forecasts, `null` for daily ones, so hourly slots that share a date can be told apart.

### 8.3 Buttons

| Entity key | Notes |
|---|---|
| `mark_washed` / `mark_irrigated` | State is the last-press timestamp (`unknown` until first pressed). Press triggers the corresponding coordinator action. Entity_id suffix `mark_washed`, or `mark_irrigated` for `garden_irrigation`. NB: `mark_irrigated` exists as a **button key** only — there is no service of that name (§7). |

> **Smoke-check rule of thumb** (entity_id **suffix** forms — the live match target): the ✅-nullable set — `days_since_last_wash`, `last_washed`, `forecast_rainfall_total`, `most_severe_forecast_condition`, `minimum_forecast_temperature`, `maximum_forecast_temperature`, `primary_provider_uptime`, `snooze_remaining`, `days_until_possible_wash`, `day_*_score`, `day_*_ok`, `measured_rainfall`, `irrigation_switch_state`, `mark_washed`, `mark_irrigated` — may read `unknown` in a healthy install. Everything else reading `unknown` after the first successful poll is a fault.

### 8.4 Lovelace card

**Source of truth:** `frontend/washwise-card.js`.

- **Language.** The card text follows `hass.locale.language` (fallback `hass.language`). The card bundles one dictionary per integration locale (`I18N`; `en` plus the 28 translated locales). Regional tags map onto a bundled locale (`pt-BR` → `pt`, `zh-CN` → `zh-Hans`, `zh-TW`/`zh-HK` → `zh-Hant`, `no`/`nn` → `nb`); an unknown language falls back to English. The card-editor text is translated the same way.
- **Backend-translated text.** The reason label (and the worst-condition name) come from `hass.localize` (`component.washwise.entity.sensor.reason.state.*`, `component.weather.entity_component._.state.*`), so the card reads exactly like the entities. The card asks HA to load those translations once per language (`hass.loadBackendTranslation`). Until they arrive it shows the bundled copy of the reason text (the `reason_*` keys, kept equal to the integration's translation files by a test).
- **Irrigation wording.** In `mode: irrigation` the reason is phrased for "irrigate or skip" (`irr_*` keys, for example *Rain in forecast — skip*). The diagnostics *Score* is coloured by the verdict the badge shows, not by the raw score, which is inverted for this mode (high score = rain expected = skip). The number itself still equals the `score` attribute.
- **Irrigation badge follows suppression.** In `mode: irrigation` the badge (Irrigate / Skip) and its colour follow the `irrigation_suppressed` sensor, which is on when the forecast blocks **or** the rain gauge is at/above its threshold, not `can_wash` alone. When it is on while the forecast is clear (`can_wash` off) the reason reads *Measured rain above threshold — skip* (`irr_gauge`); forecast-driven skips keep the `irr_*` forecast wording. If the `irrigation_suppressed` sensor is missing or unavailable, the card falls back to `can_wash`.
- **Units.** The backend attributes are °C, km/h and mm. The card converts them to `hass.config.unit_system` (°F, mph, in). The rain-gauge sensor has the `precipitation` device class, so HA may report its state in inches; the card reads the sensor's `unit_of_measurement` and normalises back to mm before converting to the display unit.
- **Title.** The device name from the registry (`hass.entities` → `hass.devices`); if that is not available, the localized `can_wash` entity name is stripped from the entity's friendly name.
- **Hourly forecasts.** When the `can_wash` attribute `forecast_type` is `hourly`, forecast tiles are labelled by hour (12/24 h per the user's profile, in the HA time zone), with the weekday added on the first tile of each day, and the diagnostics row reads *Hours analyzed*. Older backends without `forecast_type` / `datetime` keep the weekday labels.
- **Relative time.** "Last washed … ago" uses `Intl.RelativeTimeFormat` in the user's language.

---

## 9. Config & CATEGORY_PRESETS

**Source of truth:** `const.py` (`CATEGORY_PRESETS`, `DEFAULT_*`), `config_flow.py`.

A category seeds thresholds at setup; the user may then override individual values. **Scoring weights are global, not per-category** (`DEFAULT_PRECIP_WEIGHT = 40`, `DEFAULT_FREEZE_WEIGHT = 30`, `DEFAULT_CONDITION_WEIGHT = 30`). Presets carry **no** `weights` and **no** `bad_conditions` key — those are not per-category.

Preset keys actually present per category: `days`, `precip_threshold_mm`, `freeze_check`, `invert`, `wind_threshold_kmh` (absent on inverted categories), `icon`, and `forecast_type` (only where overridden).

| Category | days | precip_mm | freeze_check | invert | wind_kmh | forecast_type |
|---|---|---|---|---|---|---|
| `car` (default) | 3 | 0.2 | ✓ | — | 35 | daily |
| `motorcycle` | 2 | 0.5 | ✓ | — | 35 | daily |
| `bicycle` | 2 | 0.8 | — | — | 40 | daily |
| `boat` | 5 | 0.1 | ✓ | — | 35 | daily |
| `rv_camper` | 5 | 0.1 | ✓ | — | 35 | daily |
| `windows_house` | 1 | 1.0 | — | — | 25 | daily |
| `laundry` | 7 | 0.1 | ✓ | — | 50 | **hourly** |
| `patio_deck` | 2 | 0.5 | — | — | 35 | daily |
| `solar_panels` | 2 | 0.0 | — | **✓ inverted** | — | daily |
| `garden_irrigation` | 1 | 2.0 | — | **✓ inverted** | — | daily |
| `custom` | 3 | 0.2 | ✓ | — | 30 | daily |

- **Defaults:** `DEFAULT_CATEGORY = "car"`, `DEFAULT_FORECAST_TYPE = "daily"`, `DEFAULT_FREEZE_TEMP_C = 0.0`.
- **Inverted categories** (`invert: True`) — `solar_panels`, `garden_irrigation` — flip the verdict: rain is *wanted*, so "don't wash" logic becomes "don't irrigate / rain is coming" (cross-ref §3 inverted logic).
- `solar_panels` looks at today + tomorrow: rain coming within that window means the panels will self-clean, so cleaning now is pointless.
- `days: 0` (custom) evaluates current conditions only (no forecast walk).
- Only `laundry` uses `hourly` forecast; every other category inherits `daily`.

### 9.1 Config-flow semantics

- **Reconfigure pre-fills from the saved entry.** With customize on, the thresholds
  step (and, for garden irrigation, the rain-gauge / threshold / switch step) shows
  the entry's saved values (`entry.data` overlaid by `entry.options`), so a rename
  keeps customizations. Changing the category starts from the new category's preset
  instead. A cleared wind threshold stays cleared, whether it was left blank at
  setup (stored as `None`), cleared in Options, or never stored (all mean wind off).
- **Reloads.** Saving any options step reloads the entry (`OptionsFlowWithReload`);
  a reconfigure saves and reloads via `async_update_reload_and_abort`. There is no
  update listener, so each save reloads exactly once.
- **Reconfigure is authoritative.** Its result lands in `entry.data` and the
  threshold / scoring / condition / irrigation overrides are removed from
  `entry.options`. `should_wash_min_days` survives in options unless the reconfigure
  form submitted a value, in which case the submitted value wins.
- **Wind on a non-customize reconfigure** re-seeds the new category's default when
  the entry's effective wind is set, or when the previous category was inverted (an
  inverted preset carries no wind, so there was nothing to preserve).
- **Options → Irrigation** can clear the rain gauge and the irrigation switch. A
  blank field is stored as an explicit `None` in `entry.options`, which overrides
  the value still in `entry.data`.
- **Options → Thresholds** defaults `forecast_type` to the category preset (laundry
  stays `hourly`).
- **Duplicate names** are detected on the effective device name — the title (or the
  category label when blank) with the `WashWise ` prefix added — so two unnamed
  entries of one category, or `Car` and `WashWise Car`, are rejected.
- **Entity set follows the config.** On setup each platform removes this entry's
  registry entries it no longer provides (`day_N` beyond the horizon, irrigation
  entities after a category change).
- **Verdict icons** (`can_wash`, `wash_status`, `should_wash_status`, `last_washed`)
  use the category preset's `icon`.

---

## 10. Storage & persistence

**Source of truth:** `storage.py`, `coordinator.py` (`async_shutdown`).

Backed by HA `Store` (`STORAGE_VERSION = 1`, key `washwise.{entry_id}`). A single in-memory cache fronts every read; mutators route through it so redundant `Store.async_load()` calls are avoided.

### 10.1 Persisted (survives restart)

`StoredData`: `wash_log`, `snooze_until`, `last_failover_{ts,from,to}`, `provider_health` (per-entity success/failure counts, last success/failure ts, last error, last seen).

The wash log is kept sorted by timestamp (unparseable timestamps sort first), so the last entry is always the newest wash and the 365-entry cap drops the oldest, even after a past date is backfilled.

Mutators: `append_wash`, `set_snooze`, `record_failover`, `update_provider_health`, `gc_stale_health`, `flush_health`.

### 10.2 NOT persisted (in-memory only)

`_last_decision` and `_last_real_decision` (§6) live only in the coordinator. On restart there is no cached verdict → the first decision after boot is "silent" (fires no change event — cross-ref §2 silent-first-decision).

### 10.3 Provider-health write policy (flash-wear avoidance)

Provider health is **not** written every poll — a per-tick write would wear
SD/flash storage. Writes are gated:

- While HA is still **starting** (`CoreState` not `running`), an `unavailable`
  weather entity is usually just not loaded yet, so it is **not** recorded as a
  failure (no boot-time noise in the counters or `primary_provider_uptime`).

- A **transition** = an ok↔fail flip, **or** a change in the error string (a
  provider's first sighting also counts). Transitions are written to disk
  immediately.
- A **counter-only bump** (same outcome, same error) accrues **in memory**
  (`_health_dirty = True`) with **no disk write**.
- In-memory counters are flushed to disk on the periodic GC cadence (every 50th
  successful update) and at **shutdown** (`flush_health` in `async_shutdown`,
  non-fatal on error). `async_shutdown` runs on entry unload and also on
  `EVENT_HOMEASSISTANT_STOP` (HA stop does not unload entries), so counters
  accrued since the last write survive a restart.
- Contract pinned by assert: *every failure must carry a non-None error string*
  — otherwise a later call mis-infers `was_ok` and skips a real fail→fail flush.
  All coordinator call sites honour it.
- `gc_stale_health` drops any provider-health record not seen for
  `STALE_PROVIDER_TTL_DAYS = 30`, with no check against the configured list. That
  covers removed providers and also configured backups never reached because the
  primary stayed healthy; such a record is recreated as a first sighting the next
  time the walk reaches that provider.

