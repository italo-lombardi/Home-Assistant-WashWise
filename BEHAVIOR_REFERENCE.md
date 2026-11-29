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
category's `days` preset, 0–7). `days = 0` (solar panels) means "current
conditions only, no forecast walk".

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

**Fire-on-change.** All five fire from one choke point (`_set_decision`), which
compares a *fingerprint* of the verdict — `(can_wash, reason, score,
days_until_wash, should_wash)` — against the previous one. Unchanged → silent.
`verdict_changed` fires on any fingerprint delta; the `can_wash_*` / `should_wash_*`
edge events fire only on their specific boolean flip, and can fire **in the same
poll** as `verdict_changed`.

**First decision is silent.** The very first verdict after load/reload
(`prev is None`) never fires any event — there is no prior verdict to have
changed from. `_last_decision` is **not** restored across restarts, so this
prevents every HA restart from re-firing edges (and double-triggering
automations) on an unchanged verdict.

> **Named triggers flatten the payload.** Consumed as a named trigger
> (`trigger.py` platform: `washwise.verdict_changed`, `washwise.can_wash_on`, …),
> the fields are at `trigger.can_wash`, `trigger.reason`, etc. Consumed as a raw
> event trigger (`platform: event`, `event_type: washwise_verdict_changed`), the
> same fields live under `trigger.event.data.*`. The automation examples use the
> raw-event path.

---

## 3. Decision & scoring lifecycle

Source of truth: `decision.py::compute` — a **pure** function (no HA imports, no
clock, no I/O), so the algorithm is fully deterministic and unit-testable.

### 3.1 The thresholds

`compute` reads a `thresholds` dict, built by the coordinator from the category
preset plus per-entry customize overrides. The preset supplies `days`,
`precip_threshold_mm`, `freeze_check`, `invert`, and `wind_threshold_kmh`; the
**weights** (`precip_weight` / `freeze_weight` / `condition_weight` /
`wind_weight`) and `bad_conditions` are **global defaults**, not per-category —
they reach `thresholds` only when the entry's customize flow overrides them (see
§9). Recognised keys and defaults:

| Key | Default | Meaning |
|---|---|---|
| `days` | 3 | Horizon length (forecast entries walked). 0 = current only. |
| `precip_threshold_mm` | 0.2 | A day's precipitation **above** this blocks. |
| `freeze_check` | True | Enable the freeze blocker. |
| `bad_conditions` | `BAD_CONDITIONS` | Override list of blocking condition codes. |
| `precip_weight` | 40 | Score penalty weight for precipitation. |
| `freeze_weight` | 30 | Score penalty weight for freezing. |
| `condition_weight` | 30 | Score penalty weight for bad conditions. |
| `wind_threshold_kmh` | (unset) | Opt-in: a day's wind above this blocks. Unset = disabled. |
| `wind_weight` | 30 | Score penalty weight for wind (only when threshold set). |

`BAD_CONDITIONS` = `lightning-rainy, rainy, pouring, snowy, snowy-rainy, hail,
exceptional`. Each has a `BAD_CONDITION_SEVERITY` (0..1) used in scoring:
`rainy` 0.5, `snowy` 0.7, `snowy-rainy` 0.8, and `pouring` / `hail` /
`lightning-rainy` / `exceptional` 1.0.

### 3.2 The algorithm (non-inverted)

```
compute(current, forecast, thresholds, invert=False):
  walked = forecast[:days]                 # days==0 → empty walk
  days_analyzed = len(walked)

  1. current condition bad?  ─────────────► can_wash=False, score=0,
     (and not inverted)                      reason=bad_current_condition
                                             days_until_wash = first non-blocked day

  2. walk each day; a day is BLOCKED if:
       precipitation_mm > precip_threshold_mm      → reason rain
       condition in bad_conditions                 → reason rain/snow/bad_condition
       freeze_check and temp crosses 0 °C          → reason freeze
       wind_threshold set and wind > threshold     → reason wind

  3. can_wash = (no blocking day) AND (days_analyzed > 0)
       all clear          → reason=clear
       days_analyzed == 0 → reason=no_data, can_wash=False  (never guess on no data)
       else               → reason = first blocker's reason

  4. score = 100 − clamp(weighted penalties), in [0,100]
  5. days_until_wash = (first non-blocking day − today).days, else None
```

**Freeze carry-forward.** The freeze check carries the previous day's
temperature forward as `temp_check` (using `temp_min` first, then `temp_max` for
the next iteration), so a transition **through 0 °C between two days** is caught
— not only days that are themselves sub-zero.

**no_data is not "clear".** `days_analyzed == 0` (no forecast survived, or
`days == 0` with nothing to walk) returns `reason=no_data` and
`can_wash=False` — WashWise never grants permission on absent data. (The `days==0`
solar case is handled by the inverted path below.)

### 3.3 Inverted logic (solar_panels, garden_irrigation)

Blockers become positive signals:

```
invert=True:
  current condition bad  ──► can_wash=True, score=100, reason=dirty_now,
                             days_until_wash=0      (dirty now = wash/irrigate now)
  rain in horizon        ──► can_wash=True, score = 100 − normal_score,
                             reason=rain, days_until_wash = first rainy day,
                             blocking_days = the rainy days (positive signals)
  no rain in horizon     ──► can_wash=False, score = 100 − normal_score,
                             reason = no_data if days_analyzed==0 else clear
```

Wind is **disabled** when inverted (`wind_raw = None if invert`) — a windy day
is neither a clean-signal nor a blocker, so it never contributes a bogus bonus.

### 3.4 Reasons

`clear, rain, freeze, snow, bad_condition, bad_current_condition, dirty_now,
no_data, wind`. These are i18n keys (see `REASON_*` in `decision.py`), surfaced
raw on the event payload and translated for display.

---

## 4. should_wash gate & wash log

`should_wash` sits on top of `can_wash` in the coordinator (not in the pure
`compute`), because it depends on persisted wash history:

```
should_wash = can_wash AND (days_since_last_wash >= should_wash_min_days)
```

- `should_wash_min_days` default `0` → gate is transparent (`should_wash ==
  can_wash`). Raise it to suppress "you should wash" while you washed recently.
- `days_since_last_wash` comes from the wash log (`mark_washed` button /
  service writes a timestamp to storage).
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
kept (no verdict churn on a transient all-down).

### 5.2 Forecast fetch → filter → cap (issue #57)

The forecast is handled in **three ordered steps**, and the order is
load-bearing:

```
1. FETCH   get_forecast(eid, type, horizon + _STALE_LEAD_BUFFER_DAYS)   # over-fetch
2. FILTER  keep only days with  fd.date >= today                        # drop stale
3. CAP     filtered[:horizon]                                           # then limit
```

- **Over-fetch** `horizon + _STALE_LEAD_BUFFER_DAYS` (7) entries, not `horizon`.
  Many providers prepend an already-elapsed day — e.g. **yesterday is still in
  the daily forecast just after local midnight**.
- **Filter** removes any day before the local date (`today = dt_util.now().date()`,
  HA-local timezone — the forecast carries local calendar dates, so the stale
  filter must anchor on the local date, not UTC).
- **Cap** to the configured horizon **last**.

**Why the order matters (the #57 bug).** Capping *before* filtering spent a
horizon slot on the stale leading day, which was then discarded — shrinking the
effective horizon by one (`days_analyzed = horizon − 1`, with the last real day
never fetched). Fetching generously, filtering stale, then capping guarantees
`days_analyzed == horizon` whenever the provider supplies enough future days.
`_STALE_LEAD_BUFFER_DAYS = 7` is generous headroom; a stale lead is realistically
at most ~1 calendar day.

**All-stale guard.** If *every* fetched day predates today (a provider whose
forecast starts tomorrow, or a far-past clock), the provider is marked
`stale_forecast` and the chain falls through — WashWise does not analyze a
forecast with zero in-window days.

### 5.3 Temperature units

`get_forecast` normalizes each provider row to °C. Unit resolution order: the
forecast row's own `temperature_unit` → the source entity's `temperature_unit`
attribute → the entry's configured fallback unit. Wind similarly normalized to
km/h.

---

## 6. Snooze lifecycle

<!-- TODO(peer home-assistant-washwise-01): snooze/clear_snooze services,
     snooze short-circuit in coordinator (can_wash forced False while snoozed,
     verdict_changed fires on enter/leave), snooze_remaining sensor, how the
     real weather verdict is cached and restored on clear. Source:
     coordinator.py _snoozed_decision / _restore / snooze service. -->

---

## 7. Services

<!-- TODO(peer): washwise.mark_washed (optional `timestamp`), washwise.snooze
     (optional `hours`, falls back to snooze_default_hours option/data),
     washwise.clear_snooze (target only), washwise.set_irrigation_switch
     (required `state` on|off). There is NO mark_irrigated service — that name
     is only the garden_irrigation relabel of the single mark_washed button
     (button.py:63 → async_mark_washed). Each service: call fields + effect +
     target (entry_id XOR entity_id). Source: services.py. Cross-link §4
     (mark_washed) and §6 (snooze). -->

---

## 8. Entity catalog

<!-- TODO(peer): every sensor / binary_sensor / button this integration
     creates, grouped by purpose, with the state it carries and — critically —
     WHEN each legitimately reads `unknown` (native_value None by design):
       - worst_condition / most_severe_forecast_condition → None when no bad
         condition in the analyzed forecast (benign sky)
       - days_until_possible_wash → None when washable now / no future day
       - maximum/minimum_forecast_temperature → nullable diagnostics
       - snooze_remaining → None/0 when not snoozed
       - days_since_last_wash / last_washed → None until first wash
     This section is the allowlist authority for the live smoke health check.
     Source: sensor.py, binary_sensor.py, button.py. -->

---

## 9. Configuration & category presets

<!-- TODO(peer): config flow (create + options + reconfigure), the customize
     path, and the full CATEGORY_PRESETS table. Preset keys are ONLY: days,
     precip_threshold_mm, freeze_check, invert, wind_threshold_kmh, icon, and
     (laundry only) forecast_type=hourly; everyone else inherits
     DEFAULT_FORECAST_TYPE="daily". There are NO per-category weights and NO
     per-category bad_conditions — scoring weights are GLOBAL defaults
     (DEFAULT_PRECIP_WEIGHT=40 / FREEZE=30 / CONDITION=30, const.py), overridable
     only via the customize flow (CONF_PRECIP_WEIGHT etc. in entry.options), not
     presets. invert categories: solar_panels (days:0) and garden_irrigation;
     both omit wind_threshold_kmh. wind_threshold is seeded into NEW entries
     only, never applied retroactively. CONF_CATEGORY lives in entry.data, never
     entry.options. Add a note that weights are global, not per-category (does
     not contradict §3, which already states weight defaults + customize
     overrides). Source: config_flow.py, const.py. -->

---

## 10. Storage & persistence

<!-- TODO(peer): what WashWiseStore persists (wash log, snooze_until, provider
     health, last real verdict), load/save timing, and what is NOT persisted
     (_last_decision — hence the silent-first-decision rule in §2). Note the
     provider-health flash-wear fix (no per-tick .storage writes). Source:
     storage.py, coordinator.py. -->
