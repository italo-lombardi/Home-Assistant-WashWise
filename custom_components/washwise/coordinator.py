"""DataUpdateCoordinator for WashWise.

Drives the wash decision pipeline:

1. Walk the user's ordered ``weather_entities`` list.
2. Fetch current conditions + forecast from the active provider.
3. Honour persisted snooze: a live snooze short-circuits to ``can_wash=False``.
4. Otherwise call :func:`decision.compute` and return the resulting
   :class:`models.Decision`.
"""

from __future__ import annotations

import contextlib
import logging
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from typing import Any

from homeassistant.components.weather import WeatherEntityFeature
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import (
    ATTR_SUPPORTED_FEATURES,
    ATTR_UNIT_OF_MEASUREMENT,
    UnitOfPrecipitationDepth,
)
from homeassistant.core import CALLBACK_TYPE, CoreState, Event, HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.event import (
    async_track_entity_registry_updated_event,
    async_track_point_in_utc_time,
    async_track_state_change_event,
)
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed
from homeassistant.util import dt as dt_util
from homeassistant.util.unit_conversion import DistanceConverter

from . import decision as decision_module
from . import weather_source
from .const import (
    CATEGORY_PRESETS,
    CONF_BAD_CONDITIONS,
    CONF_CATEGORY,
    CONF_CONDITION_WEIGHT,
    CONF_CUSTOMIZE_THRESHOLDS,
    CONF_DAYS,
    CONF_FORECAST_TYPE,
    CONF_FREEZE_CHECK,
    CONF_FREEZE_WEIGHT,
    CONF_IRRIGATION_SWITCH_ENTITY,
    CONF_PRECIP_THRESHOLD,
    CONF_PRECIP_WEIGHT,
    CONF_RAIN_GAUGE_ENTITY,
    CONF_RAIN_GAUGE_THRESHOLD_MM,
    CONF_SCAN_INTERVAL_MINUTES,
    CONF_SHOULD_WASH_MIN_DAYS,
    CONF_TEMPERATURE_UNIT,
    CONF_WEATHER_ENTITIES,
    CONF_WIND_THRESHOLD,
    DEFAULT_CATEGORY,
    DEFAULT_CONDITION_WEIGHT,
    DEFAULT_FORECAST_TYPE,
    DEFAULT_FREEZE_WEIGHT,
    DEFAULT_PRECIP_WEIGHT,
    DEFAULT_RAIN_GAUGE_THRESHOLD_MM,
    DEFAULT_SHOULD_WASH_MIN_DAYS,
    DEFAULT_TEMPERATURE_UNIT,
    DOMAIN,
    EVENT_CAN_WASH_OFF,
    EVENT_CAN_WASH_ON,
    EVENT_SHOULD_WASH_OFF,
    EVENT_SHOULD_WASH_ON,
    EVENT_VERDICT_CHANGED,
    SCAN_INTERVAL,
    TEMPERATURE_UNIT_AUTO,
    TEMPERATURE_UNIT_CELSIUS,
    TEMPERATURE_UNIT_FAHRENHEIT,
    TEMPERATURE_UNIT_KELVIN,
)
from .models import Decision, WashEntry
from .storage import WashWiseStore

_LOGGER = logging.getLogger(__name__)

# Extra days to over-fetch beyond the configured horizon. Providers may prepend
# already-elapsed days (e.g. yesterday still present just after midnight); we
# filter those out and only then cap to the horizon, so the stale rows must not
# cost analysed days. Stale lead is at most ~1 day; 7 is generous headroom.
_STALE_LEAD_BUFFER_DAYS = 7


def _verdict_fingerprint(decision: Decision, should_wash: bool | None) -> tuple[Any, ...]:
    """The user-visible subset of a Decision used to detect a verdict flip.

    Deliberately NOT the full dataclass ``__eq__``: ``forecast_summary`` /
    ``blocking_days`` churn on every poll as dates roll forward, which would
    fire ``washwise_verdict_changed`` constantly. Only these fields are
    surfaced to users (card + sensors), so only they define a "change".
    ``should_wash`` is derived state (not on ``Decision``) but is user-visible
    via its binary sensor, so a flip in it alone is a real verdict change.
    """
    return (
        decision.can_wash,
        decision.reason,
        decision.score,
        decision.days_until_wash,
        should_wash,
    )


class WashWiseCoordinator(DataUpdateCoordinator[Decision]):
    """Coordinator that runs the WashWise decision pipeline."""

    config_entry: ConfigEntry

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        """Initialise the coordinator and persistent store."""
        category = entry.data.get(CONF_CATEGORY, DEFAULT_CATEGORY)
        # Every category polls: weather/gauge state-change triggers react
        # instantly, but a provider whose forecast changes without a state
        # change (and day rollover) is only picked up by the periodic tick.
        super().__init__(
            hass,
            _LOGGER,
            config_entry=entry,
            name=DOMAIN,
            update_interval=self._resolve_scan_interval(entry),
        )
        self.entry = entry
        self._store = WashWiseStore(hass, entry.entry_id)
        self._enabled: bool = True
        self._active_weather_entity: str | None = None
        self._last_decision: Decision | None = None
        # Derived ``should_wash`` gate (can_wash AND days-since >= min_days).
        # Not part of the Decision dataclass — it depends on the wash log.
        self._should_wash: bool | None = None
        # Last weather-derived (non-snoozed) verdict, used to restore the card
        # instantly on clear_snooze without waiting for a forecast fetch.
        self._last_real_decision: Decision | None = None
        # Bus events queued by _set_decision, fired after listeners (entities)
        # have written their new state, so automations see current state.
        self._pending_events: list[tuple[str, dict[str, Any]]] = []
        self._forecast_type: str | None = None
        self._unsub_registry: CALLBACK_TYPE | None = None
        self._unsub_state: CALLBACK_TYPE | None = None
        self._unsub_gauge: CALLBACK_TYPE | None = None
        # Fires a refresh exactly when a snooze expires, so the real verdict
        # returns on time rather than at the next poll.
        self._unsub_snooze: CALLBACK_TYPE | None = None
        self._snooze_timer_at: datetime | None = None
        self._measured_rain_mm: float | None = None
        self._irrigation_suppressed: bool = False
        self._rain_gauge_threshold_mm: float | None = None
        self._forecast_blocks_irrigation: bool = False
        self._update_count: int = 0
        # Seed ``last_update_success_time`` so the ``last_update`` sensor has
        # a real timestamp the moment the entry is created, rather than
        # ``Unknown`` until the first coordinator tick lands.
        seed_ts = getattr(entry, "created_at", None) or dt_util.utcnow()
        with contextlib.suppress(Exception):  # pragma: no cover - HA versions without setter
            self.last_update_success_time = seed_ts  # type: ignore[attr-defined]

        # React to weather-entity renames so we keep tracking the same
        # underlying provider when the user changes its entity_id.
        weather_ids = self._weather_ids()
        if weather_ids:
            self._unsub_registry = async_track_entity_registry_updated_event(
                hass,
                weather_ids,
                self._handle_registry_updated,
            )
            # Smart auto-recalc: react immediately when a relevant weather
            # entity's state changes. Cheaper and snappier than waiting for
            # the periodic SCAN_INTERVAL tick. Priority logic lives in
            # ``_handle_state_change``: only the active provider triggers an
            # unconditional refresh; later providers only matter when the
            # primary is currently unavailable.
            self._unsub_state = async_track_state_change_event(
                hass,
                weather_ids,
                self._handle_state_change,
            )

        # React immediately when the rain gauge sensor changes — no need to
        # wait for the periodic poll. Only wired when category is garden_irrigation.
        if category == "garden_irrigation":
            options = entry.options or {}
            gauge_entity: str | None = (
                options[CONF_RAIN_GAUGE_ENTITY]
                if CONF_RAIN_GAUGE_ENTITY in options
                else entry.data.get(CONF_RAIN_GAUGE_ENTITY)
            )
            if gauge_entity:
                self._unsub_gauge = async_track_state_change_event(
                    hass,
                    [gauge_entity],
                    self._handle_gauge_change,
                )

    # ------------------------------------------------------------------
    # Properties
    # ------------------------------------------------------------------

    @property
    def enabled(self) -> bool:
        """Return whether the coordinator is currently running updates."""
        return self._enabled

    @property
    def forecast_type(self) -> str | None:
        """Forecast type ("daily" / "hourly") used by the last provider walk."""
        return self._forecast_type

    @property
    def active_weather_entity(self) -> str | None:
        """Return the entity_id of the weather provider used for the last update."""
        return self._active_weather_entity

    @property
    def active_provider_label(self) -> str | None:
        """Return a human-friendly label for the active provider.

        Falls back to the entity's friendly_name attribute, then the
        entity_id itself.
        """
        eid = self._active_weather_entity
        if eid is None:
            return None
        state = self.hass.states.get(eid)
        if state is not None:
            friendly = state.attributes.get("friendly_name")
            if isinstance(friendly, str) and friendly.strip():
                return friendly
        return eid

    @property
    def measured_rain_mm(self) -> float | None:
        """Return the last read rain gauge value in mm, or None if not configured."""
        return self._measured_rain_mm

    @property
    def irrigation_suppressed(self) -> bool:
        """Return True when measured rain has exceeded the gauge threshold."""
        return self._irrigation_suppressed

    @property
    def rain_gauge_threshold_mm(self) -> float | None:
        """Return the configured rain gauge threshold in mm, or None if not irrigation category."""
        return self._rain_gauge_threshold_mm

    @property
    def forecast_blocks_irrigation(self) -> bool:
        """Return True when the forecast alone is blocking irrigation (rain expected)."""
        return self._forecast_blocks_irrigation

    @property
    def irrigation_switch_state(self) -> bool | None:
        """Return current ON/OFF state of the configured irrigation switch, or None if not set."""
        switch_entity = irrigation_switch_entity(self.entry)
        if not switch_entity:
            return None
        state = self.hass.states.get(switch_entity)
        if state is None or state.state in ("unavailable", "unknown"):
            return None
        return state.state not in ("off",)

    # ------------------------------------------------------------------
    # Mutators called from buttons / services
    # ------------------------------------------------------------------

    async def async_set_enabled(self, value: bool) -> None:
        """Enable or disable the coordinator.

        While disabled the coordinator returns the last successful decision
        (frozen) so the UI can surface "paused" without the entities going
        ``unavailable``.
        """
        self._enabled = bool(value)
        await self.async_request_refresh()

    async def async_mark_washed(self, timestamp: datetime | None = None) -> None:
        """Append a wash entry to the persisted log and refresh.

        ``timestamp`` defaults to ``utcnow``. The ``source`` field is set
        to ``"manual"`` -- the algorithm never appends "auto" entries
        itself.

        Marking washed does not change the weather-derived verdict — it only
        updates the wash log (and thus the ``last_washed`` / ``days_since``
        sensors, which read the store directly). So push the CURRENT decision to
        listeners synchronously instead of ``async_request_refresh`` — the latter
        re-fetches the forecast over the network, adding seconds of lag before
        the card reflects the tap. The store write above is already applied, so
        the sensors re-render immediately with the new timestamp.

        The ``should_wash`` gate, however, DOES depend on the wash log: a wash
        resets ``days_since_last_wash`` to 0, which can drop the gate below its
        ``should_wash_min_days`` threshold. So recompute the gate from the
        now-updated store and route through ``_set_decision`` — this re-renders
        the should_wash sensor immediately and fires the ``should_wash_off`` edge
        event, instead of leaving the gate stale until the next poll.
        """
        # Store UTC: a naive timestamp is HA-local, not UTC.
        ts = dt_util.as_utc(timestamp) if timestamp is not None else dt_util.utcnow()
        entry = WashEntry(timestamp=ts.isoformat(), source="manual")
        await self._store.append_wash(entry)
        if self.data is not None:
            stored = await self._store.load()
            self._set_decision(self.data, self._compute_should_wash(self.data, stored))
            self.async_set_updated_data(self.data)
        else:
            await self.async_request_refresh()

    def _snoozed_decision(self) -> Decision:
        """Build the snoozed verdict, preserving the last real forecast data.

        A snooze pauses the *recommendation*, not the weather — so carry the
        last real decision's ``forecast_summary`` / ``days_analyzed`` (and thus
        the card's forecast strip + diagnostics aggregates) through, while the
        verdict fields reflect the snooze. Past days are dropped so a long
        snooze doesn't surface a strip full of stale dates (mirrors the stale
        filter on the real path). Falls back to an empty forecast when no real
        decision has been computed yet (snoozed before first poll).
        """
        last = self._last_real_decision
        summary = _drop_past_days(last.forecast_summary) if last is not None else []
        return Decision(
            can_wash=False,
            score=0,
            reason="snoozed",
            days_until_wash=None,
            blocking_days=[],
            forecast_summary=summary,
            days_analyzed=len(summary),
        )

    async def async_snooze(self, duration: timedelta) -> None:
        """Snooze the wash advisor for ``duration`` from now.

        The snoozed verdict is deterministic and needs no forecast, so build and
        push it synchronously rather than triggering a network refresh.
        """
        until = dt_util.utcnow() + duration
        await self._store.set_snooze(until)
        self._arm_snooze_timer(until)
        snooze_decision = self._snoozed_decision()
        self._set_decision(snooze_decision, False)
        self.async_set_updated_data(snooze_decision)

    async def async_clear_snooze(self) -> None:
        """Clear any active snooze.

        Restoring the real verdict needs the forecast. Push the last cached
        non-snoozed decision (past days dropped) to the entities immediately so
        the card reacts instantly, but NOT through ``_set_decision``: the cache
        may be days old, so edge events must come only from the fresh
        recompute that the background refresh performs.
        """
        await self._store.set_snooze(None)
        self._cancel_snooze_timer()
        last = self._last_real_decision
        if last is not None:
            summary = _drop_past_days(last.forecast_summary)
            self.async_set_updated_data(
                replace(last, forecast_summary=summary, days_analyzed=len(summary))
            )
        await self.async_request_refresh()

    async def async_force_refresh(self) -> None:
        """Public alias for ``async_request_refresh``."""
        await self.async_request_refresh()

    async def async_shutdown(self) -> None:
        """Detach registry listener on unload."""
        if self._unsub_registry is not None:
            self._unsub_registry()
            self._unsub_registry = None
        if self._unsub_state is not None:
            self._unsub_state()
            self._unsub_state = None
        if self._unsub_gauge is not None:
            self._unsub_gauge()
            self._unsub_gauge = None
        self._cancel_snooze_timer()
        # Persist any provider-health counters accrued in memory since the last
        # transition/gc flush, so they survive a restart (WW-F1). Shutdown must
        # stay non-fatal, but leave a breadcrumb if the final flush fails rather
        # than dropping the counts silently.
        try:
            await self._store.flush_health()
        except Exception as err:  # shutdown must not raise
            _LOGGER.debug("WashWise: provider-health flush at shutdown failed: %s", err)
        await super().async_shutdown()

    # ------------------------------------------------------------------
    # Update pipeline
    # ------------------------------------------------------------------

    async def _async_update_data(self) -> Decision:
        """Run the decision pipeline once."""
        # Step 1: pause-mode check.
        if not self._enabled:
            if self._last_decision is not None:
                return self._last_decision
            raise UpdateFailed("disabled")

        # Step 2: load persisted state.
        data = await self._store.load()
        # HA-local, tz-aware: the forecast carries local calendar dates and the
        # stale-day filter below anchors on the local date, so compute() must
        # derive ``today`` from the same calendar (``now.date()``). Using UTC
        # here disagreed with the local stale filter near midnight in non-UTC
        # zones. ``dt_util.now()`` is tz-aware, so snooze comparisons below
        # (against a tz-aware ``snooze_until``) stay correct.
        now = dt_util.now()

        # Step 3: live snooze? The provider walk still runs (fresh forecast,
        # provider health, diagnostics) but the published verdict is the
        # snoozed one and the irrigation switch is left alone.
        snoozed = False
        if data.snooze_until:
            try:
                snooze_dt = datetime.fromisoformat(data.snooze_until)
                if snooze_dt.tzinfo is None:
                    snooze_dt = snooze_dt.replace(tzinfo=UTC)
            except (ValueError, TypeError):
                snooze_dt = None
            if snooze_dt is not None and snooze_dt > now:
                snoozed = True
                # Re-arm after a restart (timer lives in memory only).
                self._arm_snooze_timer(snooze_dt)

        # Step 4: walk the provider chain.
        weather_ids: list[str] = self._weather_ids()
        forecast_type = (self.entry.options or {}).get(CONF_FORECAST_TYPE) or self.entry.data.get(
            CONF_FORECAST_TYPE
        )
        if not forecast_type:
            category = (self.entry.options or {}).get(CONF_CATEGORY) or self.entry.data.get(
                CONF_CATEGORY, DEFAULT_CATEGORY
            )
            preset = CATEGORY_PRESETS.get(category, CATEGORY_PRESETS[DEFAULT_CATEGORY])
            forecast_type = preset.get("forecast_type", DEFAULT_FORECAST_TYPE)
        self._forecast_type = forecast_type
        thresholds, invert = self._resolve_thresholds()
        horizon = int(thresholds.get("days", 3))

        previous_active = self._active_weather_entity
        last_error: str | None = None
        today = dt_util.now().date()

        for eid in weather_ids:
            if not await weather_source.is_available(self.hass, eid):
                # While HA is still starting, weather entities are often just
                # not loaded yet; that is not a provider failure.
                if self.hass.state is CoreState.running:
                    await self._store.update_provider_health(eid, False, "unavailable")
                last_error = "unavailable"
                continue

            current = await weather_source.get_current(self.hass, eid)
            if current is None:
                await self._store.update_provider_health(eid, False, "no_current")
                last_error = "no_current"
                continue

            # Over-fetch: providers may prepend already-elapsed days (e.g.
            # yesterday still present just after midnight). We filter stale
            # entries below and only then cap to ``horizon`` -- slicing to
            # ``horizon`` here would spend a slot on a day we discard, shrinking
            # the effective horizon. See ``_STALE_LEAD_BUFFER_DAYS``.
            forecast = await weather_source.get_forecast(
                self.hass,
                eid,
                forecast_type,
                max(horizon, 1) + _STALE_LEAD_BUFFER_DAYS,
                fallback_unit=self._resolve_temperature_unit(),
            )
            if not forecast and horizon > 0:
                await self._store.update_provider_health(eid, False, "no_forecast")
                last_error = "no_forecast"
                continue

            if horizon > 0:
                filtered_forecast = [fd for fd in forecast if fd.date >= today]
                if not filtered_forecast and forecast:
                    _LOGGER.debug(
                        "WashWise: all forecast entries for %s predate today;"
                        " provider may start from tomorrow",
                        eid,
                    )
                    await self._store.update_provider_health(eid, False, "stale_forecast")
                    last_error = "stale_forecast"
                    continue
                # Some providers' daily forecast stops including today before
                # the day is over (e.g. Met Eireann). Judge today on the same
                # provider's remaining hourly slots instead of skipping it.
                if (
                    forecast_type == "daily"
                    and filtered_forecast
                    and filtered_forecast[0].date > today
                    and self._supports_hourly(eid)
                ):
                    today_row = weather_source.today_from_hourly(
                        await weather_source.get_forecast(
                            self.hass,
                            eid,
                            "hourly",
                            24,
                            fallback_unit=self._resolve_temperature_unit(),
                        ),
                        today,
                    )
                    if today_row is not None:
                        filtered_forecast.insert(0, today_row)
                # Cap to the configured horizon only after stale days are gone,
                # so a prepended elapsed day never costs an analysed day.
                forecast = filtered_forecast[:horizon]

            await self._store.update_provider_health(eid, True, None)
            if previous_active is not None and previous_active != eid:
                await self._store.record_failover(previous_active, eid)

            decision_obj = decision_module.compute(
                current=decision_module.CurrentWeather(
                    condition=current.condition,
                    temperature_c=current.temperature_c,
                    raw=dict(current.raw or {}),
                ),
                forecast=[
                    decision_module.ForecastDay(
                        date=fd.date,
                        condition=fd.condition,
                        precipitation_mm=fd.precipitation_mm,
                        temp_min_c=fd.temp_min_c,
                        temp_max_c=fd.temp_max_c,
                        wind_speed_kmh=fd.wind_speed_kmh,
                        raw=dict(fd.raw or {}),
                        start=fd.start,
                    )
                    for fd in forecast
                ],
                thresholds=thresholds,
                invert=invert,
                now=now,
            )

            decision = Decision(
                can_wash=decision_obj.can_wash,
                score=decision_obj.score,
                reason=decision_obj.reason,
                days_until_wash=decision_obj.days_until_wash,
                blocking_days=list(decision_obj.blocking_days),
                forecast_summary=list(decision_obj.forecast_summary),
                days_analyzed=decision_obj.days_analyzed,
            )

            self._active_weather_entity = eid
            # Remember the real (weather-derived) verdict so clear_snooze can
            # restore it instantly without re-fetching the forecast.
            self._last_real_decision = decision
            # Settle the irrigation switch BEFORE firing the verdict-changed
            # event, so an automation reacting to the event sees the updated
            # switch state rather than the previous tick's.
            await self._async_handle_irrigation(decision, actuate=not snoozed)
            if snoozed:
                decision = self._snoozed_decision()
                self._set_decision(decision, False)
            else:
                self._set_decision(decision, self._compute_should_wash(decision, data))
            self._update_count += 1
            if self._update_count % 50 == 0:
                await self._store.gc_stale_health()
            _LOGGER.debug(
                "WashWise update via %s: can_wash=%s reason=%s score=%s days_analyzed=%s",
                eid,
                decision.can_wash,
                decision.reason,
                decision.score,
                decision.days_analyzed,
            )
            return decision

        # Step 5: every provider failed. A snoozed verdict needs no forecast,
        # so keep publishing it (with the last known strip) instead of failing.
        if snoozed:
            decision = self._snoozed_decision()
            self._set_decision(decision, False)
            return decision
        raise UpdateFailed(last_error or "no available weather provider")

    # ------------------------------------------------------------------
    # Internals
    # ------------------------------------------------------------------

    def _supports_hourly(self, eid: str) -> bool:
        """Whether the weather entity offers an hourly forecast (no error spam)."""
        state = self.hass.states.get(eid)
        features = int(state.attributes.get(ATTR_SUPPORTED_FEATURES, 0)) if state else 0
        return bool(features & WeatherEntityFeature.FORECAST_HOURLY)

    @callback
    def _arm_snooze_timer(self, until: datetime) -> None:
        """Schedule a refresh at ``until`` (idempotent for the same instant)."""
        if self._unsub_snooze is not None and self._snooze_timer_at == until:
            return
        self._cancel_snooze_timer()
        self._snooze_timer_at = until
        self._unsub_snooze = async_track_point_in_utc_time(
            self.hass, self._handle_snooze_expired, until
        )

    @callback
    def _cancel_snooze_timer(self) -> None:
        if self._unsub_snooze is not None:
            self._unsub_snooze()
        self._unsub_snooze = None
        self._snooze_timer_at = None

    @callback
    def _handle_snooze_expired(self, _now: datetime) -> None:
        self._unsub_snooze = None
        self._snooze_timer_at = None
        self.hass.async_create_task(self.async_request_refresh())

    @callback
    def _queue_event(self, event_type: str, event_data: dict[str, Any]) -> None:
        self._pending_events.append((event_type, event_data))

    @callback
    def async_update_listeners(self) -> None:
        """Update entities first, then fire the events queued by _set_decision."""
        super().async_update_listeners()
        pending, self._pending_events = self._pending_events, []
        for event_type, event_data in pending:
            self.hass.bus.async_fire(event_type, event_data)

    @callback
    def _set_decision(self, decision: Decision, should_wash: bool | None) -> Decision:
        """Store the new decision and fire verdict/should_wash events on a flip.

        Called from every path that produces a verdict (snooze short-circuit
        and the normal provider walk). Fires ``washwise_verdict_changed`` on
        the HA bus only when the user-visible outcome actually changes —
        ``can_wash``, ``reason``, ``score``, ``days_until_wash``, or the derived
        ``should_wash`` gate. Entering/leaving snooze or a no-data state is a
        real change and fires; an idle re-poll with an identical verdict does
        not. On a ``should_wash`` edge specifically, also fires the dedicated
        ``washwise_should_wash_on`` / ``_off`` edge event.

        The FIRST decision after construction (``prev is None``) never fires:
        there is no prior verdict to have "changed" from, and ``_last_decision``
        is not restored across restarts, so firing on first-load would make
        every HA restart/reload re-fire the event (and double-trigger any
        listening automation) even when the verdict is unchanged.
        """
        prev = self._last_decision
        prev_should_wash = self._should_wash
        self._last_decision = decision
        self._should_wash = should_wash
        # Advance the last-update timestamp on every verdict. The base
        # DataUpdateCoordinator (unlike TimestampDataUpdateCoordinator) never
        # touches last_update_success_time, so without this it stays frozen at
        # the created_at seed forever and the last_update sensor can never detect
        # a stalled integration. _set_decision is the single choke point every
        # verdict path flows through (snooze short-circuit, provider walk, and
        # the synchronous mark_washed/snooze/clear pushes).
        with contextlib.suppress(Exception):  # pragma: no cover - HA without setter
            self.last_update_success_time = dt_util.utcnow()  # type: ignore[attr-defined]
        if prev is None:
            return decision
        changed = _verdict_fingerprint(prev, prev_should_wash) != _verdict_fingerprint(
            decision, should_wash
        )
        category = self.entry.data.get(CONF_CATEGORY, DEFAULT_CATEGORY)
        if changed:
            self._queue_event(
                EVENT_VERDICT_CHANGED,
                {
                    "entry_id": self.entry.entry_id,
                    "title": self.entry.title,
                    "category": category,
                    "can_wash": decision.can_wash,
                    "previous_can_wash": prev.can_wash,
                    "should_wash": should_wash,
                    "previous_should_wash": prev_should_wash,
                    "score": decision.score,
                    "reason": decision.reason,
                    "days_until_wash": decision.days_until_wash,
                },
            )
        # Fire the dedicated should_wash edge event on a gate flip.
        if should_wash is not None and should_wash != prev_should_wash:
            self._queue_event(
                EVENT_SHOULD_WASH_ON if should_wash else EVENT_SHOULD_WASH_OFF,
                {
                    "entry_id": self.entry.entry_id,
                    "title": self.entry.title,
                    "category": category,
                    "should_wash": should_wash,
                    "can_wash": decision.can_wash,
                    "days_since_last_wash": self._days_since_last_wash(),
                    "reason": decision.reason,
                },
            )
        # Fire the dedicated can_wash edge event on a can_wash flip.
        if decision.can_wash != prev.can_wash:
            self._queue_event(
                EVENT_CAN_WASH_ON if decision.can_wash else EVENT_CAN_WASH_OFF,
                {
                    "entry_id": self.entry.entry_id,
                    "title": self.entry.title,
                    "category": category,
                    "can_wash": decision.can_wash,
                    "previous_can_wash": prev.can_wash,
                    "score": decision.score,
                    "reason": decision.reason,
                    "days_until_wash": decision.days_until_wash,
                },
            )
        return decision

    async def _async_handle_irrigation(self, decision: Decision, *, actuate: bool = True) -> None:
        """Read rain gauge and toggle irrigation switch for garden_irrigation category.

        ``actuate=False`` (snooze) refreshes the gauge reading and suppression
        flag but never touches the switch.
        """
        category = self.entry.data.get(CONF_CATEGORY, DEFAULT_CATEGORY)
        if category != "garden_irrigation":
            self._measured_rain_mm = None
            self._irrigation_suppressed = False
            self._rain_gauge_threshold_mm = None
            self._forecast_blocks_irrigation = False
            return

        options = self.entry.options or {}
        data = self.entry.data or {}

        def _pick(key: str, default: Any) -> Any:
            if key in options:
                return options[key]
            if key in data:
                return data[key]
            return default

        gauge_entity: str | None = _pick(CONF_RAIN_GAUGE_ENTITY, None)
        threshold_mm: float = float(
            _pick(CONF_RAIN_GAUGE_THRESHOLD_MM, DEFAULT_RAIN_GAUGE_THRESHOLD_MM)
        )
        switch_entity: str | None = _pick(CONF_IRRIGATION_SWITCH_ENTITY, None)

        # Read gauge.
        measured: float | None = None
        if gauge_entity:
            gauge_state = self.hass.states.get(gauge_entity)
            if gauge_state is not None and gauge_state.state not in (
                "unavailable",
                "unknown",
                "",
                None,
            ):
                # Gauge without a unit is assumed to report millimetres.
                unit = gauge_state.attributes.get(ATTR_UNIT_OF_MEASUREMENT) or (
                    UnitOfPrecipitationDepth.MILLIMETERS
                )
                try:
                    measured = DistanceConverter.convert(
                        float(gauge_state.state),
                        unit,
                        UnitOfPrecipitationDepth.MILLIMETERS,
                    )
                except (TypeError, ValueError):
                    _LOGGER.warning(
                        "WashWise: rain gauge entity %s has non-numeric state %r",
                        gauge_entity,
                        gauge_state.state,
                    )
                except HomeAssistantError:
                    _LOGGER.warning(
                        "WashWise: rain gauge entity %s has unsupported unit %r; "
                        "expected a precipitation depth (mm, cm, in)",
                        gauge_entity,
                        unit,
                    )

        self._measured_rain_mm = measured
        self._rain_gauge_threshold_mm = threshold_mm

        # Suppress irrigation when: measured rain >= threshold OR forecast blocks irrigation.
        # garden_irrigation uses invert=True: can_wash=True means rain expected (skip irrigation).
        # A dry (0 mm) gauge never suppresses, even with a 0 mm threshold.
        gauge_suppressed = measured is not None and measured > 0 and measured >= threshold_mm
        forecast_suppressed = decision.can_wash
        self._forecast_blocks_irrigation = forecast_suppressed
        suppressed = gauge_suppressed or forecast_suppressed
        self._irrigation_suppressed = suppressed

        # Make the switch match the computed suppression on every refresh (not
        # only when suppression changes): a manual toggle that disagrees is
        # reverted here.
        if actuate and switch_entity and "." in switch_entity:
            current_switch_state = self.hass.states.get(switch_entity)
            if current_switch_state is not None:
                state_val = current_switch_state.state
                if state_val in ("unavailable", "unknown"):
                    return
                switch_on = state_val not in ("off",)
                if suppressed and switch_on:
                    domain, _ = switch_entity.split(".", 1)
                    await self.hass.services.async_call(
                        domain,
                        "turn_off",
                        {"entity_id": switch_entity},
                        blocking=False,
                    )
                elif not suppressed and not switch_on:
                    domain, _ = switch_entity.split(".", 1)
                    await self.hass.services.async_call(
                        domain,
                        "turn_on",
                        {"entity_id": switch_entity},
                        blocking=False,
                    )

    def _resolve_thresholds(self) -> tuple[dict[str, Any], bool]:
        """Return ``(thresholds, invert)`` based on entry data + options.

        When ``customize_thresholds`` is on, the options override the
        category preset; otherwise the preset wins. ``invert`` always comes
        from the category preset (solar panels flip).
        """
        category = self.entry.data.get(CONF_CATEGORY, DEFAULT_CATEGORY)
        preset = CATEGORY_PRESETS.get(category, CATEGORY_PRESETS[DEFAULT_CATEGORY])
        invert = bool(preset.get("invert", False))

        options = self.entry.options or {}
        customize = bool(
            options.get(CONF_CUSTOMIZE_THRESHOLDS, False)
            or self.entry.data.get(CONF_CUSTOMIZE_THRESHOLDS, False)
        )

        if customize:
            data = self.entry.data or {}

            # Customize values may live in entry.data (set by initial
            # config-flow thresholds step) or in entry.options (set by the
            # options flow). Options win when both are present.
            def _pick(key: str, default: Any) -> Any:
                if key in options:
                    return options[key]
                if key in data:
                    return data[key]
                return default

            thresholds: dict[str, Any] = {
                "days": int(_pick(CONF_DAYS, preset.get("days", 3))),
                "precip_threshold_mm": float(
                    _pick(CONF_PRECIP_THRESHOLD, preset.get("precip_threshold_mm", 0.2))
                ),
                "freeze_check": bool(_pick(CONF_FREEZE_CHECK, preset.get("freeze_check", True))),
                "precip_weight": float(_pick(CONF_PRECIP_WEIGHT, DEFAULT_PRECIP_WEIGHT)),
                "freeze_weight": float(_pick(CONF_FREEZE_WEIGHT, DEFAULT_FREEZE_WEIGHT)),
                "condition_weight": float(_pick(CONF_CONDITION_WEIGHT, DEFAULT_CONDITION_WEIGHT)),
            }
            bad_override = _pick(CONF_BAD_CONDITIONS, None)
            if bad_override is not None:
                thresholds["bad_conditions"] = list(bad_override)
            # Wind is seeded into entry.data at create time for new entries and
            # otherwise set explicitly by the user. Read only the stored value —
            # never fall back to the preset, so existing pre-0.2.7 entries that
            # never stored a wind key stay disabled rather than retroactively
            # inheriting the new per-category default. ``None`` / absent leaves
            # the decision engine's wind blocker disabled.
            wind_threshold = _pick(CONF_WIND_THRESHOLD, None)
            if wind_threshold is not None:
                thresholds["wind_threshold_kmh"] = float(wind_threshold)
        else:
            thresholds = {
                "days": int(preset.get("days", 3)),
                "precip_threshold_mm": float(preset.get("precip_threshold_mm", 0.2)),
                "freeze_check": bool(preset.get("freeze_check", True)),
                "precip_weight": float(DEFAULT_PRECIP_WEIGHT),
                "freeze_weight": float(DEFAULT_FREEZE_WEIGHT),
                "condition_weight": float(DEFAULT_CONDITION_WEIGHT),
            }
            # Wind default is seeded into entry.data at create time for NEW
            # entries (config_flow), so read the stored value — never the preset
            # directly. Existing pre-0.2.7 entries have no stored key and stay
            # disabled, exactly as before; only freshly-created entries carry the
            # per-category default. options win over data if somehow set.
            stored_wind = options.get(CONF_WIND_THRESHOLD, self.entry.data.get(CONF_WIND_THRESHOLD))
            if stored_wind is not None:
                thresholds["wind_threshold_kmh"] = float(stored_wind)

        return thresholds, invert

    @property
    def should_wash(self) -> bool | None:
        """Derived gate: ON when weather allows AND it's been long enough.

        ``None`` before the first verdict. Computed in ``_async_update_data``
        from ``can_wash`` and the days-since-last-wash gate; the binary sensor
        reads this.
        """
        return self._should_wash

    def _resolve_should_wash_min_days(self) -> int:
        """Minimum whole days since the last wash before ``should_wash`` fires.

        Options win over entry.data, mirroring ``_resolve_thresholds``. Default
        0 disables the gate so ``should_wash`` tracks ``can_wash``.
        """
        options = self.entry.options or {}
        data = self.entry.data or {}
        raw = options.get(
            CONF_SHOULD_WASH_MIN_DAYS,
            data.get(CONF_SHOULD_WASH_MIN_DAYS, DEFAULT_SHOULD_WASH_MIN_DAYS),
        )
        try:
            return max(0, int(raw))
        except (TypeError, ValueError):
            return DEFAULT_SHOULD_WASH_MIN_DAYS

    def _days_since_last_wash(self, stored: Any = None) -> int | None:
        """Whole days since the last recorded wash, or ``None`` if never washed.

        Reads the newest ``wash_log`` entry. ``stored`` defaults to the store's
        cached snapshot so the synchronous event-fire path can call it without
        awaiting.
        """
        if stored is None:
            stored = self._store.cached_data
        wash_log = getattr(stored, "wash_log", None) or []
        if not wash_log:
            return None
        try:
            ts = datetime.fromisoformat(wash_log[-1].timestamp)
        except (ValueError, TypeError, AttributeError):
            return None
        if ts.tzinfo is None:
            ts = ts.replace(tzinfo=UTC)
        return max(0, (datetime.now(UTC) - ts).days)

    def _compute_should_wash(self, decision: Decision, stored: Any) -> bool:
        """``can_wash`` AND (never-washed OR days-since >= configured minimum).

        Never-washed (empty log → days-since ``None``) counts as overdue → the
        days-side is True, so a fresh install with no wash history behaves like
        ``can_wash``.
        """
        if not decision.can_wash:
            return False
        min_days = self._resolve_should_wash_min_days()
        if min_days <= 0:
            return True
        days_since = self._days_since_last_wash(stored)
        return days_since is None or days_since >= min_days

    @staticmethod
    def _resolve_scan_interval(entry: ConfigEntry) -> timedelta:
        # CONF_SCAN_INTERVAL_MINUTES is no longer exposed in the options UI (removed in v0.2.0).
        # Retained here so existing entries that had it configured keep their setting without
        # a forced migration. New entries always get SCAN_INTERVAL.
        minutes = (entry.options or {}).get(CONF_SCAN_INTERVAL_MINUTES)
        if minutes is None:
            minutes = entry.data.get(CONF_SCAN_INTERVAL_MINUTES)
        if minutes is None:
            return SCAN_INTERVAL
        try:
            value = int(minutes)
        except (TypeError, ValueError):
            return SCAN_INTERVAL
        if value <= 0:
            return SCAN_INTERVAL
        return timedelta(minutes=value)

    def _resolve_temperature_unit(self) -> str | None:
        """Return the explicit fallback unit for forecast normalization.

        This is only a fallback: the weather adapter uses it for forecast rows
        when neither the row nor the source entity declares a
        ``temperature_unit``; a declared unit always wins. ``auto`` (the
        default) returns HA's system temperature unit (``None`` if unset); the
        explicit ``celsius`` / ``fahrenheit`` / ``kelvin`` values return that
        unit.
        """
        options = self.entry.options or {}
        choice = options.get(CONF_TEMPERATURE_UNIT)
        if choice is None:
            choice = self.entry.data.get(CONF_TEMPERATURE_UNIT, DEFAULT_TEMPERATURE_UNIT)
        if not isinstance(choice, str):
            choice = DEFAULT_TEMPERATURE_UNIT
        choice = choice.strip().lower()
        if choice == TEMPERATURE_UNIT_CELSIUS:
            return "°C"
        if choice == TEMPERATURE_UNIT_FAHRENHEIT:
            return "°F"
        if choice == TEMPERATURE_UNIT_KELVIN:
            return "K"
        # ``auto`` (or anything unrecognised) -> let the adapter decide.
        if choice != TEMPERATURE_UNIT_AUTO:
            return None
        # Fall back to HA's system temperature unit when set.
        sys_unit = getattr(self.hass.config.units, "temperature_unit", None)
        if isinstance(sys_unit, str) and sys_unit.strip():
            return sys_unit
        return None

    def _weather_ids(self) -> list[str]:
        """Merged ``weather_entities`` list — options win over data."""
        options = self.entry.options or {}
        data = self.entry.data or {}
        ids = options.get(CONF_WEATHER_ENTITIES)
        if ids is None:
            ids = data.get(CONF_WEATHER_ENTITIES)
        return list(ids or [])

    @callback
    def _handle_state_change(self, event: Event) -> None:
        """Smart auto-recalc on weather entity state change.

        Behaviour:
        * If the *active* (currently used) provider changes, refresh
          immediately -- the decision is built from this entity's data.
        * If the active provider has never been resolved yet (cold start),
          a state change on the configured *primary* (index 0) triggers a
          refresh.
        * Lower-priority providers only matter when the primary is
          ``unavailable`` / ``unknown``; in that case any state change in the
          chain may unstick the failover, so we refresh.
        * Otherwise (e.g. provider 3 ticks while provider 1 is healthy) we
          do nothing -- the periodic interval still picks it up if needed.
        """
        eid = event.data.get("entity_id")
        if not eid:
            return
        weather_ids = self._weather_ids()
        if eid not in weather_ids:
            return

        active = self._active_weather_entity
        primary = weather_ids[0] if weather_ids else None

        # Active provider tick -> always recompute. A primary tick also
        # recomputes: on cold start it yields the first decision, and while a
        # fallback is active it lets a recovered primary take over again.
        if eid in (active, primary):
            self.entry.async_create_background_task(
                self.hass, self.async_request_refresh(), "washwise_refresh"
            )
            return

        # Fallback path: primary is sick, anything in the chain may unstick it.
        if primary is not None:  # pragma: no branch  # eid in weather_ids implies primary set
            primary_state = self.hass.states.get(primary)
            primary_dead = primary_state is None or primary_state.state in (
                "unavailable",
                "unknown",
                "",
                None,
            )
            if primary_dead:
                self.entry.async_create_background_task(
                    self.hass, self.async_request_refresh(), "washwise_refresh"
                )

    @callback
    def _handle_gauge_change(self, event: Event) -> None:
        """Trigger immediate refresh when the rain gauge sensor value changes."""
        self.entry.async_create_background_task(
            self.hass, self.async_request_refresh(), "washwise_refresh"
        )

    @callback
    def _handle_registry_updated(self, event: Event) -> None:
        """Track weather-entity renames and removals.

        On ``update`` with an ``entity_id`` change, rewrite the stored
        ``weather_entities`` list with the new id and reload the entry so
        the registry listener re-binds to the new id.

        On ``remove``, drop the entity from the list and reload so the
        coordinator stops trying to read a non-existent entity.
        """
        action = event.data.get("action")
        if action not in ("update", "remove"):
            return

        event_entity_id = event.data.get("entity_id")
        if not event_entity_id:
            return

        weather_ids = self._weather_ids()
        new_ids: list[str] | None = None

        if action == "remove":
            if event_entity_id in weather_ids:
                new_ids = [eid for eid in weather_ids if eid != event_entity_id]
        else:  # update
            changes = event.data.get("changes") or {}
            if "entity_id" not in changes:
                return
            old_id = changes.get("entity_id")
            new_id = event_entity_id
            if old_id in weather_ids and old_id != new_id:
                new_ids = [new_id if eid == old_id else eid for eid in weather_ids]

        if new_ids is None:
            return
        if not new_ids:
            # Removing the only provider would leave the entry with no weather
            # source at all (endless setup retry). Keep the config; the entry
            # recovers if the entity comes back.
            _LOGGER.warning(
                "WashWise: weather entity %s was removed and is the only provider;"
                " keeping configuration unchanged",
                event_entity_id,
            )
            return

        new_data = {**self.entry.data, CONF_WEATHER_ENTITIES: new_ids}
        options = self.entry.options or {}
        if CONF_WEATHER_ENTITIES in options:
            new_options = {**options, CONF_WEATHER_ENTITIES: new_ids}
            self.hass.config_entries.async_update_entry(
                self.entry, data=new_data, options=new_options
            )
        else:
            self.hass.config_entries.async_update_entry(self.entry, data=new_data)
        # Reload re-runs setup, which re-instantiates the coordinator with
        # the updated weather_ids and re-attaches the registry listener.
        self.entry.async_create_background_task(
            self.hass,
            self.hass.config_entries.async_reload(self.entry.entry_id),
            "washwise_reload",
        )


def irrigation_switch_entity(entry: ConfigEntry) -> str | None:
    """Configured irrigation switch; an option cleared to None wins over data."""
    options = entry.options or {}
    if CONF_IRRIGATION_SWITCH_ENTITY in options:
        return options[CONF_IRRIGATION_SWITCH_ENTITY]
    return (entry.data or {}).get(CONF_IRRIGATION_SWITCH_ENTITY)


def _drop_past_days(summary: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Keep today-or-future forecast entries (ISO ``date`` strings).

    A missing date is kept (staleness can't be judged).
    """
    today = dt_util.now().date().isoformat()
    return [d for d in summary if (d.get("date") or today) >= today]


__all__ = ["WashWiseCoordinator", "irrigation_switch_entity"]
