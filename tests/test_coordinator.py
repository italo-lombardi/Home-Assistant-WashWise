"""Tests for the WashWise coordinator.

Covers the full update pipeline:

* Provider chain walk + ordered fallback.
* Failover persistence (``last_failover_to`` / ``last_failover_from``).
* All-providers-dead → :class:`UpdateFailed`.
* Snooze short-circuit.
* Disabled switch behaviour (frozen verdict / ``UpdateFailed`` when no prior).
* Provider health counters (success / failure increments + last_error / ts).
* :func:`WashWiseStore.gc_stale_health` dropping old records past TTL.
* Solar-panels category inversion.
* Mutator helpers: ``async_mark_washed``, ``async_snooze``, ``async_clear_snooze``.

Time is controlled via :mod:`freezegun` so ISO-string assertions and TTL
windows are deterministic.
"""

from __future__ import annotations

import contextlib
from dataclasses import replace
from datetime import UTC, datetime, timedelta, timezone
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from freezegun import freeze_time
from homeassistant.core import HomeAssistant
from homeassistant.helpers.update_coordinator import UpdateFailed
from pytest_homeassistant.common import (
    MockConfigEntry,
    async_fire_time_changed,
    async_mock_service,
)

from custom_components.washwise.const import (
    CONF_BAD_CONDITIONS,
    CONF_CATEGORY,
    CONF_CUSTOMIZE_THRESHOLDS,
    CONF_DAYS,
    CONF_FORECAST_TYPE,
    CONF_IRRIGATION_SWITCH_ENTITY,
    CONF_NAME,
    CONF_SCAN_INTERVAL_MINUTES,
    CONF_SHOULD_WASH_MIN_DAYS,
    CONF_WEATHER_ENTITIES,
    CONF_WIND_THRESHOLD,
    DEFAULT_CATEGORY,
    DEFAULT_FORECAST_TYPE,
    DOMAIN,
    EVENT_CAN_WASH_OFF,
    EVENT_CAN_WASH_ON,
    EVENT_SHOULD_WASH_OFF,
    EVENT_SHOULD_WASH_ON,
    EVENT_VERDICT_CHANGED,
    SCAN_INTERVAL,
    STALE_PROVIDER_TTL_DAYS,
)
from custom_components.washwise.coordinator import WashWiseCoordinator
from custom_components.washwise.models import (
    CurrentWeather,
    Decision,
    ForecastDay,
    ProviderHealth,
    StoredData,
    WashEntry,
)

# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


FROZEN_NOW = datetime(2026, 6, 11, 12, 0, 0, tzinfo=UTC)


def _make_entry(
    weather_entities: list[str],
    *,
    category: str = DEFAULT_CATEGORY,
    customize: bool = False,
    options: dict[str, Any] | None = None,
    entry_id: str = "test_entry_id",
) -> MockConfigEntry:
    """Build a MockConfigEntry with the given provider list and category."""
    return MockConfigEntry(
        version=1,
        domain=DOMAIN,
        title="Test Wash",
        data={
            CONF_NAME: "Test Wash",
            CONF_WEATHER_ENTITIES: list(weather_entities),
            CONF_CATEGORY: category,
            CONF_CUSTOMIZE_THRESHOLDS: customize,
            CONF_FORECAST_TYPE: DEFAULT_FORECAST_TYPE,
        },
        options=options or {},
        entry_id=entry_id,
        unique_id=f"{DOMAIN}_{entry_id}",
    )


def _sunny_current() -> CurrentWeather:
    """Return a clear-sky current snapshot."""
    return CurrentWeather(condition="sunny", temperature_c=20.0, raw={})


def _rainy_current() -> CurrentWeather:
    """Return a rainy current snapshot (forecast horizon irrelevant)."""
    return CurrentWeather(condition="rainy", temperature_c=10.0, raw={})


def _clear_forecast(days: int = 3) -> list[ForecastDay]:
    """Return a list of dry, mild forecast days starting today."""
    base = FROZEN_NOW.date()
    return [
        ForecastDay(
            date=base + timedelta(days=i),
            condition="sunny",
            precipitation_mm=0.0,
            temp_min_c=10.0,
            temp_max_c=20.0,
            raw={},
        )
        for i in range(days)
    ]


def _rainy_forecast(days: int = 3) -> list[ForecastDay]:
    """Return a list of rainy forecast days (used for the solar invert path)."""
    base = FROZEN_NOW.date()
    return [
        ForecastDay(
            date=base + timedelta(days=i),
            condition="rainy",
            precipitation_mm=5.0,
            temp_min_c=10.0,
            temp_max_c=15.0,
            raw={},
        )
        for i in range(days)
    ]


class _StubStore:
    """In-memory replacement for WashWiseStore.

    The real store goes through HA's ``Store`` (disk I/O), which we don't want
    in unit tests. This stub reimplements the public surface used by the
    coordinator + the asserts in this file.
    """

    def __init__(self) -> None:
        self.data: StoredData = StoredData.empty()
        self.health_calls: list[tuple[str, bool, str | None]] = []
        self.failover_calls: list[tuple[str | None, str]] = []

    @property
    def cached_data(self) -> StoredData:
        """Mirror the real store's public cached snapshot accessor."""
        return self.data

    async def load(self) -> StoredData:
        return self.data

    async def save(self, data: StoredData) -> None:
        self.data = data

    async def remove(self) -> None:  # pragma: no cover - not exercised here
        self.data = StoredData.empty()

    async def append_wash(self, entry: WashEntry) -> None:
        self.data = StoredData(
            wash_log=[*self.data.wash_log, entry],
            snooze_until=self.data.snooze_until,
            last_failover_ts=self.data.last_failover_ts,
            last_failover_from=self.data.last_failover_from,
            last_failover_to=self.data.last_failover_to,
            provider_health=dict(self.data.provider_health),
        )

    async def set_snooze(self, until: datetime | None) -> None:
        self.data = StoredData(
            wash_log=list(self.data.wash_log),
            snooze_until=until.isoformat() if until is not None else None,
            last_failover_ts=self.data.last_failover_ts,
            last_failover_from=self.data.last_failover_from,
            last_failover_to=self.data.last_failover_to,
            provider_health=dict(self.data.provider_health),
        )

    async def record_failover(self, frm: str | None, to: str) -> None:
        self.failover_calls.append((frm, to))
        now_iso = datetime.now(UTC).isoformat()
        self.data = StoredData(
            wash_log=list(self.data.wash_log),
            snooze_until=self.data.snooze_until,
            last_failover_ts=now_iso,
            last_failover_from=frm,
            last_failover_to=to,
            provider_health=dict(self.data.provider_health),
        )

    async def update_provider_health(self, entity_id: str, ok: bool, error: str | None) -> None:
        self.health_calls.append((entity_id, ok, error))
        now_iso = datetime.now(UTC).isoformat()
        existing = self.data.provider_health.get(entity_id)
        if existing is None:
            new_health = ProviderHealth(
                entity_id=entity_id,
                success_count=1 if ok else 0,
                failure_count=0 if ok else 1,
                last_success_ts=now_iso if ok else None,
                last_failure_ts=None if ok else now_iso,
                last_error=None if ok else error,
                last_seen_ts=now_iso,
            )
        else:
            new_health = ProviderHealth(
                entity_id=entity_id,
                success_count=existing.success_count + (1 if ok else 0),
                failure_count=existing.failure_count + (0 if ok else 1),
                last_success_ts=now_iso if ok else existing.last_success_ts,
                last_failure_ts=existing.last_failure_ts if ok else now_iso,
                last_error=existing.last_error if ok else error,
                last_seen_ts=now_iso,
            )
        new_health_map = dict(self.data.provider_health)
        new_health_map[entity_id] = new_health
        self.data = StoredData(
            wash_log=list(self.data.wash_log),
            snooze_until=self.data.snooze_until,
            last_failover_ts=self.data.last_failover_ts,
            last_failover_from=self.data.last_failover_from,
            last_failover_to=self.data.last_failover_to,
            provider_health=new_health_map,
        )


_BUILT: list[WashWiseCoordinator] = []


@pytest.fixture(autouse=True)
def _cancel_snooze_timers():
    """Cancel snooze-expiry timers armed by coordinators built in a test."""
    yield
    while _BUILT:
        _BUILT.pop()._cancel_snooze_timer()


def _build_coordinator(
    hass: HomeAssistant, entry: MockConfigEntry
) -> tuple[WashWiseCoordinator, _StubStore]:
    """Construct a coordinator with the in-memory ``_StubStore`` swapped in."""
    coord = WashWiseCoordinator(hass, entry)
    _BUILT.append(coord)
    stub = _StubStore()
    coord._store = stub  # type: ignore[assignment]
    # async_request_refresh is a no-op in tests; we drive _async_update_data
    # directly. Avoid scheduling refreshes on mutator calls.
    coord.async_request_refresh = AsyncMock()  # type: ignore[assignment]
    return coord, stub


# ---------------------------------------------------------------------------
# Provider chain
# ---------------------------------------------------------------------------


@freeze_time(FROZEN_NOW)
async def test_first_provider_available_used(hass: HomeAssistant) -> None:
    """The first available provider is used and a Decision is returned."""
    entry = _make_entry(["weather.primary", "weather.backup"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)

    with (
        patch(
            "custom_components.washwise.coordinator.weather_source.is_available",
            new=AsyncMock(return_value=True),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_current",
            new=AsyncMock(return_value=_sunny_current()),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_forecast",
            new=AsyncMock(return_value=_clear_forecast(3)),
        ),
    ):
        decision = await coord._async_update_data()

    assert decision.can_wash is True
    assert decision.score > 0
    assert coord.active_weather_entity == "weather.primary"
    # Health updated for the primary, never for the backup.
    primary_calls = [c for c in stub.health_calls if c[0] == "weather.primary"]
    backup_calls = [c for c in stub.health_calls if c[0] == "weather.backup"]
    assert primary_calls == [("weather.primary", True, None)]
    assert backup_calls == []


@freeze_time(FROZEN_NOW)
async def test_options_weather_entities_override_data_in_update(
    hass: HomeAssistant,
) -> None:
    """Options-saved provider list wins over entry.data in the update walk.

    Mirrors the headline fix: a user reorders providers via Options →
    Providers (which lands in entry.options); the update pipeline must
    walk that list, not the original entry.data list.
    """
    entry = _make_entry(
        ["weather.primary", "weather.backup"],
        options={CONF_WEATHER_ENTITIES: ["weather.backup", "weather.primary"]},
    )
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)

    with (
        patch(
            "custom_components.washwise.coordinator.weather_source.is_available",
            new=AsyncMock(return_value=True),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_current",
            new=AsyncMock(return_value=_sunny_current()),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_forecast",
            new=AsyncMock(return_value=_clear_forecast(3)),
        ),
    ):
        decision = await coord._async_update_data()

    assert decision.can_wash is True
    # The options list put backup first → it should be the active provider.
    assert coord.active_weather_entity == "weather.backup"
    backup_calls = [c for c in stub.health_calls if c[0] == "weather.backup"]
    primary_calls = [c for c in stub.health_calls if c[0] == "weather.primary"]
    assert backup_calls == [("weather.backup", True, None)]
    assert primary_calls == []


@freeze_time(FROZEN_NOW)
async def test_first_dead_second_available_records_failover(
    hass: HomeAssistant,
) -> None:
    """First provider dead → coordinator falls over and records the failover."""
    entry = _make_entry(["weather.primary", "weather.backup"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)
    # Pretend a previous successful run picked weather.primary.
    coord._active_weather_entity = "weather.primary"

    async def fake_is_available(_hass, eid):
        return eid == "weather.backup"

    with (
        patch(
            "custom_components.washwise.coordinator.weather_source.is_available",
            new=AsyncMock(side_effect=fake_is_available),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_current",
            new=AsyncMock(return_value=_sunny_current()),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_forecast",
            new=AsyncMock(return_value=_clear_forecast(3)),
        ),
    ):
        decision = await coord._async_update_data()

    assert decision.can_wash is True
    assert coord.active_weather_entity == "weather.backup"
    # Failover recorded with the previous active as ``frm``.
    assert stub.failover_calls == [("weather.primary", "weather.backup")]
    assert stub.data.last_failover_from == "weather.primary"
    assert stub.data.last_failover_to == "weather.backup"
    assert stub.data.last_failover_ts is not None


@freeze_time(FROZEN_NOW)
async def test_all_providers_dead_raises_update_failed(
    hass: HomeAssistant,
) -> None:
    """Every provider unavailable → coordinator raises UpdateFailed."""
    entry = _make_entry(["weather.primary", "weather.backup"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)

    with (
        patch(
            "custom_components.washwise.coordinator.weather_source.is_available",
            new=AsyncMock(return_value=False),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_current",
            new=AsyncMock(return_value=None),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_forecast",
            new=AsyncMock(return_value=[]),
        ),
        pytest.raises(UpdateFailed),
    ):
        await coord._async_update_data()

    # Both providers were marked unhealthy.
    assert ("weather.primary", False, "unavailable") in stub.health_calls
    assert ("weather.backup", False, "unavailable") in stub.health_calls


# ---------------------------------------------------------------------------
# Snooze / override short-circuits
# ---------------------------------------------------------------------------


@freeze_time(FROZEN_NOW)
async def test_snooze_active_returns_snoozed_decision(
    hass: HomeAssistant,
) -> None:
    """An active snooze publishes ``can_wash=False, reason='snoozed'``."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)

    until = FROZEN_NOW + timedelta(hours=1)
    stub.data = StoredData(
        wash_log=[],
        snooze_until=until.isoformat(),
        last_failover_ts=None,
        last_failover_from=None,
        last_failover_to=None,
        provider_health={},
    )

    with patch(
        "custom_components.washwise.coordinator.weather_source.is_available",
        new=AsyncMock(return_value=True),
    ) as mock_avail:
        decision = await coord._async_update_data()

    assert decision.can_wash is False
    assert decision.reason == "snoozed"
    # The provider walk keeps running while snoozed (diagnostics stay live);
    # here it fails, and the deterministic snoozed verdict is still published.
    mock_avail.assert_called()


# ---------------------------------------------------------------------------
# Disabled switch
# ---------------------------------------------------------------------------


@freeze_time(FROZEN_NOW)
async def test_disabled_returns_last_decision_when_present(
    hass: HomeAssistant,
) -> None:
    """When disabled and a prior decision exists, the prior decision is returned."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    # Run once with the provider available to seed _last_decision.
    with (
        patch(
            "custom_components.washwise.coordinator.weather_source.is_available",
            new=AsyncMock(return_value=True),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_current",
            new=AsyncMock(return_value=_sunny_current()),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_forecast",
            new=AsyncMock(return_value=_clear_forecast(3)),
        ),
    ):
        first = await coord._async_update_data()

    coord._enabled = False
    second = await coord._async_update_data()
    # Implementation freezes the previous Decision when disabled.
    assert second is first


@freeze_time(FROZEN_NOW)
async def test_disabled_without_prior_raises_update_failed(
    hass: HomeAssistant,
) -> None:
    """When disabled with no prior decision, UpdateFailed surfaces 'disabled'."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    coord._enabled = False

    with pytest.raises(UpdateFailed):
        await coord._async_update_data()


# ---------------------------------------------------------------------------
# Provider health updates
# ---------------------------------------------------------------------------


@freeze_time(FROZEN_NOW)
async def test_provider_health_success_increments_counters(
    hass: HomeAssistant,
) -> None:
    """A successful read bumps ``success_count`` + ``last_success_ts``."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)

    with (
        patch(
            "custom_components.washwise.coordinator.weather_source.is_available",
            new=AsyncMock(return_value=True),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_current",
            new=AsyncMock(return_value=_sunny_current()),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_forecast",
            new=AsyncMock(return_value=_clear_forecast(3)),
        ),
    ):
        await coord._async_update_data()

    health = stub.data.provider_health["weather.primary"]
    assert health.success_count == 1
    assert health.failure_count == 0
    assert health.last_success_ts is not None
    assert health.last_error is None


@freeze_time(FROZEN_NOW)
async def test_provider_health_failure_increments_counters(
    hass: HomeAssistant,
) -> None:
    """A failed read bumps ``failure_count`` + records ``last_error``."""
    entry = _make_entry(["weather.primary", "weather.backup"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)

    async def fake_is_available(_hass, eid):
        return eid == "weather.backup"

    with (
        patch(
            "custom_components.washwise.coordinator.weather_source.is_available",
            new=AsyncMock(side_effect=fake_is_available),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_current",
            new=AsyncMock(return_value=_sunny_current()),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_forecast",
            new=AsyncMock(return_value=_clear_forecast(3)),
        ),
    ):
        await coord._async_update_data()

    primary_health = stub.data.provider_health["weather.primary"]
    assert primary_health.failure_count == 1
    assert primary_health.success_count == 0
    assert primary_health.last_error == "unavailable"
    assert primary_health.last_failure_ts is not None


# ---------------------------------------------------------------------------
# Storage GC
# ---------------------------------------------------------------------------


async def test_gc_stale_health_drops_old_records(hass: HomeAssistant) -> None:
    """``gc_stale_health`` removes records older than ``STALE_PROVIDER_TTL_DAYS``."""
    from custom_components.washwise.storage import WashWiseStore

    base = datetime(2026, 6, 11, 12, 0, 0, tzinfo=UTC)
    fresh_ts = (base - timedelta(days=1)).isoformat()
    stale_ts = (base - timedelta(days=STALE_PROVIDER_TTL_DAYS + 1)).isoformat()

    seeded = StoredData(
        wash_log=[],
        snooze_until=None,
        last_failover_ts=None,
        last_failover_from=None,
        last_failover_to=None,
        provider_health={
            "weather.fresh": ProviderHealth(
                entity_id="weather.fresh",
                success_count=2,
                failure_count=0,
                last_success_ts=fresh_ts,
                last_failure_ts=None,
                last_error=None,
                last_seen_ts=fresh_ts,
            ),
            "weather.stale": ProviderHealth(
                entity_id="weather.stale",
                success_count=1,
                failure_count=5,
                last_success_ts=None,
                last_failure_ts=stale_ts,
                last_error="boom",
                last_seen_ts=stale_ts,
            ),
        },
    )

    store = WashWiseStore(hass, "gc_entry")
    store._store.async_load = AsyncMock(return_value=seeded.to_dict())  # type: ignore[attr-defined]
    saved: dict[str, Any] = {}

    async def fake_save(payload):
        saved.update(payload)

    store._store.async_save = AsyncMock(side_effect=fake_save)  # type: ignore[attr-defined]

    with freeze_time(base):
        await store.gc_stale_health()

    # Only the fresh record survives.
    assert "weather.fresh" in saved["provider_health"]
    assert "weather.stale" not in saved["provider_health"]


# ---------------------------------------------------------------------------
# Solar inversion
# ---------------------------------------------------------------------------


@freeze_time(FROZEN_NOW)
async def test_solar_panels_category_inverts_verdict(
    hass: HomeAssistant,
) -> None:
    """Solar panels: rainy forecast → ``can_wash=True`` (self-cleaning)."""
    entry = _make_entry(["weather.primary"], category="solar_panels")
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    # ``solar_panels`` preset has days=0; force horizon to >0 via customize so
    # the rainy forecast is actually walked. We use entry options for that.
    coord.entry = MockConfigEntry(
        version=1,
        domain=DOMAIN,
        title="Solar",
        data={
            CONF_NAME: "Solar",
            CONF_WEATHER_ENTITIES: ["weather.primary"],
            CONF_CATEGORY: "solar_panels",
            CONF_CUSTOMIZE_THRESHOLDS: True,
            CONF_FORECAST_TYPE: DEFAULT_FORECAST_TYPE,
        },
        options={"days": 3, "freeze_check": False, "precip_threshold_mm": 0.0},
        entry_id="solar_entry",
        unique_id=f"{DOMAIN}_solar",
    )

    with (
        patch(
            "custom_components.washwise.coordinator.weather_source.is_available",
            new=AsyncMock(return_value=True),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_current",
            new=AsyncMock(return_value=_rainy_current()),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_forecast",
            new=AsyncMock(return_value=_rainy_forecast(3)),
        ),
    ):
        decision = await coord._async_update_data()

    # Inverted: rain → wash verdict True.
    assert decision.can_wash is True


# ---------------------------------------------------------------------------
# Mutators
# ---------------------------------------------------------------------------


@freeze_time(FROZEN_NOW)
async def test_async_mark_washed_appends_entry(hass: HomeAssistant) -> None:
    """``async_mark_washed`` appends a ``WashEntry`` to the persisted log."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)

    await coord.async_mark_washed()

    assert len(stub.data.wash_log) == 1
    appended = stub.data.wash_log[0]
    assert appended.source == "manual"
    # Timestamp should be FROZEN_NOW iso (utcnow under freezegun).
    assert appended.timestamp.startswith("2026-06-11")


@freeze_time(FROZEN_NOW)
async def test_async_snooze_sets_snooze_until(hass: HomeAssistant) -> None:
    """``async_snooze`` writes ``snooze_until = now + duration``."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)

    await coord.async_snooze(timedelta(hours=2))

    assert stub.data.snooze_until is not None
    parsed = datetime.fromisoformat(stub.data.snooze_until)
    assert parsed == FROZEN_NOW + timedelta(hours=2)


@freeze_time(FROZEN_NOW)
async def test_async_clear_snooze_clears_snooze(hass: HomeAssistant) -> None:
    """``async_clear_snooze`` wipes the snooze_until value."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)

    # Pre-seed snooze.
    stub.data = StoredData(
        wash_log=[],
        snooze_until=(FROZEN_NOW + timedelta(hours=1)).isoformat(),
        last_failover_ts=None,
        last_failover_from=None,
        last_failover_to=None,
        provider_health={},
    )

    await coord.async_clear_snooze()

    assert stub.data.snooze_until is None


@freeze_time(FROZEN_NOW)
async def test_mark_washed_pushes_current_data_without_fetch(hass: HomeAssistant) -> None:
    """mark_washed pushes the current decision synchronously (no forecast fetch).

    The fast path avoids ``async_request_refresh`` (which re-fetches weather and
    adds seconds of lag) when a decision is already cached — it calls
    ``async_set_updated_data`` with the existing data instead.
    """
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    current = _decision(True, "clear", 90)
    coord.data = current
    coord.async_set_updated_data = MagicMock()  # type: ignore[assignment]

    await coord.async_mark_washed()

    coord.async_set_updated_data.assert_called_once_with(current)
    coord.async_request_refresh.assert_not_awaited()  # type: ignore[attr-defined]


@freeze_time(FROZEN_NOW)
async def test_mark_washed_falls_back_to_refresh_when_no_data(hass: HomeAssistant) -> None:
    """With no cached decision yet, mark_washed must fall back to a full refresh."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    coord.data = None
    coord.async_set_updated_data = MagicMock()  # type: ignore[assignment]

    await coord.async_mark_washed()

    coord.async_set_updated_data.assert_not_called()
    coord.async_request_refresh.assert_awaited()  # type: ignore[attr-defined]


@freeze_time(FROZEN_NOW)
async def test_mark_washed_recomputes_should_wash_gate(hass: HomeAssistant) -> None:
    """mark_washed drops the should_wash gate (days_since resets to 0 < min_days).

    Regression: the synchronous mark_washed push used to re-emit the cached
    decision verbatim without recomputing ``should_wash``, so after washing a
    surface whose gate was ON (overdue), the gate stayed stale ON until the next
    poll and the ``should_wash_off`` edge event never fired. Marking washed must
    recompute the gate from the now-updated wash log and fire the off edge.
    """
    off_events: list[Any] = []
    hass.bus.async_listen(EVENT_SHOULD_WASH_OFF, off_events.append)

    entry = _make_entry(
        ["weather.primary"],
        customize=True,
        options={CONF_SHOULD_WASH_MIN_DAYS: 7},
    )
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)
    _seed_wash(stub, days_ago=10)  # overdue → gate ON

    with contextlib.ExitStack() as stack:
        for p in _sunny_patch():
            stack.enter_context(p)
        decision = await coord._async_update_data()
    coord.async_set_updated_data(decision)
    await hass.async_block_till_done()
    assert coord.should_wash is True

    # Washing now resets days_since to 0 (< 7) → gate must flip OFF.
    await coord.async_mark_washed()
    await hass.async_block_till_done()

    assert coord.should_wash is False
    assert len(off_events) == 1
    assert off_events[0].data["should_wash"] is False
    assert off_events[0].data["entry_id"] == entry.entry_id


@freeze_time(FROZEN_NOW)
async def test_snooze_pushes_snoozed_decision_without_fetch(hass: HomeAssistant) -> None:
    """snooze builds and pushes the snoozed verdict synchronously."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    pushed: list = []
    coord.async_set_updated_data = MagicMock(side_effect=lambda d: pushed.append(d))  # type: ignore[assignment]

    await coord.async_snooze(timedelta(hours=2))

    assert len(pushed) == 1
    assert pushed[0].reason == "snoozed"
    assert pushed[0].can_wash is False


@freeze_time(FROZEN_NOW)
async def test_snooze_preserves_last_real_forecast_for_diagnostics(hass: HomeAssistant) -> None:
    """A snooze keeps the last real forecast so the card's diagnostics/strip
    stay populated — snooze pauses the recommendation, not the weather."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    # Seed a real decision with today-or-future forecast data.
    today = FROZEN_NOW.date()
    summary = [
        {"date": today.isoformat(), "condition": "sunny", "precipitation_mm": 0.0},
        {
            "date": (today + timedelta(days=1)).isoformat(),
            "condition": "cloudy",
            "precipitation_mm": 0.0,
        },
        {
            "date": (today + timedelta(days=2)).isoformat(),
            "condition": "rainy",
            "precipitation_mm": 3.0,
        },
    ]
    real = Decision(
        can_wash=True,
        score=90,
        reason="clear",
        days_until_wash=0,
        blocking_days=[],
        forecast_summary=summary,
        days_analyzed=3,
    )
    coord._last_real_decision = real

    await coord.async_snooze(timedelta(hours=2))

    snoozed = coord.data
    assert snoozed.reason == "snoozed"
    assert snoozed.can_wash is False
    # All three future days carried through for the strip + aggregates.
    assert snoozed.forecast_summary == summary
    assert snoozed.days_analyzed == 3


@freeze_time(FROZEN_NOW)
async def test_snooze_drops_stale_forecast_days(hass: HomeAssistant) -> None:
    """Past days are filtered from the carried forecast so a long snooze does
    not show a strip full of stale dates."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    today = FROZEN_NOW.date()
    real = Decision(
        can_wash=True,
        score=80,
        reason="clear",
        days_until_wash=0,
        blocking_days=[],
        forecast_summary=[
            {"date": (today - timedelta(days=2)).isoformat(), "condition": "rainy"},
            {"date": (today - timedelta(days=1)).isoformat(), "condition": "sunny"},
            {"date": today.isoformat(), "condition": "sunny"},
            {"date": (today + timedelta(days=1)).isoformat(), "condition": "cloudy"},
        ],
        days_analyzed=4,
    )
    coord._last_real_decision = real
    await coord.async_snooze(timedelta(days=14))
    snoozed = coord.data
    dates = [d["date"] for d in snoozed.forecast_summary]
    assert dates == [today.isoformat(), (today + timedelta(days=1)).isoformat()]
    assert snoozed.days_analyzed == 2


@freeze_time(FROZEN_NOW)
async def test_snooze_without_prior_decision_has_empty_forecast(hass: HomeAssistant) -> None:
    """Snoozed before any real poll → empty forecast (graceful fallback)."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    assert coord._last_real_decision is None
    await coord.async_snooze(timedelta(hours=1))
    assert coord.data.forecast_summary == []
    assert coord.data.days_analyzed == 0


@freeze_time(FROZEN_NOW)
async def test_clear_snooze_restores_cached_real_decision(hass: HomeAssistant) -> None:
    """clear_snooze pushes the last real decision instantly, then refreshes."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)
    real = _decision(True, "clear", 88)
    coord._last_real_decision = real
    stub.data = StoredData(
        wash_log=[],
        snooze_until=(FROZEN_NOW + timedelta(hours=1)).isoformat(),
        last_failover_ts=None,
        last_failover_from=None,
        last_failover_to=None,
        provider_health={},
    )
    pushed: list = []
    coord.async_set_updated_data = MagicMock(side_effect=lambda d: pushed.append(d))  # type: ignore[assignment]

    await coord.async_clear_snooze()

    assert stub.data.snooze_until is None
    assert len(pushed) == 1, "cached real verdict pushed instantly"
    assert (pushed[0].can_wash, pushed[0].reason, pushed[0].score) == (True, "clear", 88)
    coord.async_request_refresh.assert_awaited()  # type: ignore[attr-defined] # background correct


@freeze_time(FROZEN_NOW)
async def test_set_decision_advances_last_update_timestamp(hass: HomeAssistant) -> None:
    """Every verdict advances last_update_success_time (base coordinator doesn't).

    Regression: WashWiseCoordinator extends the base DataUpdateCoordinator, which
    never updates last_update_success_time — it was seeded once from created_at
    and frozen forever, so the last_update sensor could never detect a stall.
    _set_decision must move it to now.
    """
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    # Pin it to an obviously-stale value, as the created_at seed would.
    stale = datetime(2026, 1, 1, 0, 0, 0, tzinfo=UTC)
    coord.last_update_success_time = stale

    coord._set_decision(_decision(True, "clear", 90), True)

    assert coord.last_update_success_time == FROZEN_NOW, "last_update must advance to now"
    assert coord.last_update_success_time != stale


async def test_enabled_property_returns_internal_flag(hass: HomeAssistant) -> None:
    """``enabled`` returns the internal _enabled flag."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    assert coord.enabled is True
    coord._enabled = False
    assert coord.enabled is False


async def test_active_provider_label_none_when_no_active(hass: HomeAssistant) -> None:
    """``active_provider_label`` returns None when no active entity."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    assert coord.active_provider_label is None


async def test_active_provider_label_uses_friendly_name(hass: HomeAssistant) -> None:
    """``active_provider_label`` returns the friendly_name attribute when set."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    coord._active_weather_entity = "weather.primary"

    hass.states.async_set("weather.primary", "sunny", {"friendly_name": "Met Office"})
    assert coord.active_provider_label == "Met Office"


async def test_active_provider_label_falls_back_to_eid(hass: HomeAssistant) -> None:
    """``active_provider_label`` falls back to entity_id when friendly_name missing."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    coord._active_weather_entity = "weather.primary"

    # No state at all → fall back to eid.
    assert coord.active_provider_label == "weather.primary"

    # State with empty friendly_name → still falls back.
    hass.states.async_set("weather.primary", "sunny", {"friendly_name": "   "})
    assert coord.active_provider_label == "weather.primary"

    # State with non-string friendly_name → falls back too.
    hass.states.async_set("weather.primary", "sunny", {"friendly_name": 42})
    assert coord.active_provider_label == "weather.primary"


# ---------------------------------------------------------------------------
# Mutators (pause + force-refresh + shutdown)
# ---------------------------------------------------------------------------


async def test_async_set_enabled_toggles_flag(hass: HomeAssistant) -> None:
    """``async_set_enabled`` writes the bool flag and requests refresh."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    await coord.async_set_enabled(False)
    assert coord._enabled is False
    coord.async_request_refresh.assert_awaited()  # type: ignore[attr-defined]

    await coord.async_set_enabled(True)
    assert coord._enabled is True


async def test_async_force_refresh_delegates(hass: HomeAssistant) -> None:
    """``async_force_refresh`` is a thin alias for async_request_refresh."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    await coord.async_force_refresh()
    coord.async_request_refresh.assert_awaited()  # type: ignore[attr-defined]


async def test_async_shutdown_detaches_registry_listener(hass: HomeAssistant) -> None:
    """``async_shutdown`` calls the registry-unsub once and clears it."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    calls: list[str] = []

    def fake_unsub() -> None:
        calls.append("unsub")

    coord._unsub_registry = fake_unsub
    await coord.async_shutdown()
    assert calls == ["unsub"]
    assert coord._unsub_registry is None

    # Calling again is a no-op (the if-guard skips the unsub branch).
    await coord.async_shutdown()
    assert calls == ["unsub"]


async def test_async_shutdown_flush_failure_is_non_fatal(hass: HomeAssistant) -> None:
    """A failing provider-health flush at shutdown is logged, not raised."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    coord._store.flush_health = AsyncMock(side_effect=OSError("disk gone"))  # type: ignore[method-assign]
    # Must not raise despite the flush error.
    await coord.async_shutdown()
    coord._store.flush_health.assert_awaited_once()


async def test_init_without_weather_entities_skips_registry_listener(
    hass: HomeAssistant,
) -> None:
    """When no weather_entities configured, no registry listener is attached."""
    entry = _make_entry([])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    assert coord._unsub_registry is None


# ---------------------------------------------------------------------------
# Snooze / override ISO parse error paths
# ---------------------------------------------------------------------------


@freeze_time(FROZEN_NOW)
async def test_snooze_invalid_iso_string_falls_through(hass: HomeAssistant) -> None:
    """A malformed snooze_until value is ignored (parse fails → fall through)."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)

    stub.data = StoredData(
        wash_log=[],
        snooze_until="not-a-real-iso",
        last_failover_ts=None,
        last_failover_from=None,
        last_failover_to=None,
        provider_health={},
    )

    with (
        patch(
            "custom_components.washwise.coordinator.weather_source.is_available",
            new=AsyncMock(return_value=True),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_current",
            new=AsyncMock(return_value=_sunny_current()),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_forecast",
            new=AsyncMock(return_value=_clear_forecast(3)),
        ),
    ):
        decision = await coord._async_update_data()

    # Parse failed → snooze branch skipped → real decision computed.
    assert decision.reason != "snoozed"


# ---------------------------------------------------------------------------
# Provider chain edge cases
# ---------------------------------------------------------------------------


@freeze_time(FROZEN_NOW)
async def test_provider_no_current_marks_no_current_and_falls_through(
    hass: HomeAssistant,
) -> None:
    """get_current returning None → record 'no_current' and try next provider."""
    entry = _make_entry(["weather.primary", "weather.backup"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)

    async def fake_get_current(_hass, eid):
        if eid == "weather.primary":
            return None
        return _sunny_current()

    with (
        patch(
            "custom_components.washwise.coordinator.weather_source.is_available",
            new=AsyncMock(return_value=True),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_current",
            new=AsyncMock(side_effect=fake_get_current),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_forecast",
            new=AsyncMock(return_value=_clear_forecast(3)),
        ),
    ):
        decision = await coord._async_update_data()

    assert coord.active_weather_entity == "weather.backup"
    assert ("weather.primary", False, "no_current") in stub.health_calls
    assert decision.can_wash is True


@freeze_time(FROZEN_NOW)
async def test_provider_no_forecast_marks_no_forecast_and_falls_through(
    hass: HomeAssistant,
) -> None:
    """Empty forecast (with horizon>0) → record 'no_forecast' and continue."""
    entry = _make_entry(["weather.primary", "weather.backup"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)

    async def fake_get_forecast(_hass, eid, _ftype, _horizon, **_kwargs):
        if eid == "weather.primary":
            return []
        return _clear_forecast(3)

    with (
        patch(
            "custom_components.washwise.coordinator.weather_source.is_available",
            new=AsyncMock(return_value=True),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_current",
            new=AsyncMock(return_value=_sunny_current()),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_forecast",
            new=AsyncMock(side_effect=fake_get_forecast),
        ),
    ):
        decision = await coord._async_update_data()

    assert coord.active_weather_entity == "weather.backup"
    assert ("weather.primary", False, "no_forecast") in stub.health_calls
    assert decision.can_wash is True


@freeze_time(FROZEN_NOW)
async def test_stale_leading_day_does_not_shrink_horizon(hass: HomeAssistant) -> None:
    """Issue #57: a provider that prepends yesterday must not cost an analysed day.

    The provider returns [yesterday, today, +1, +2, +3, ...] and honours the
    ``days`` slice it is asked for -- exactly like weather_source.get_forecast.
    With the stale day at index 0, slicing to the 3-day horizon *before*
    filtering would leave only today + tomorrow (days_analyzed == 2). The fix
    over-fetches, filters the stale day, then caps -> a full 3-day horizon.
    """
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    base = FROZEN_NOW.date()
    full = [
        ForecastDay(
            date=base + timedelta(days=offset),
            condition="sunny",
            precipitation_mm=0.0,
            temp_min_c=10.0,
            temp_max_c=20.0,
            raw={},
        )
        for offset in range(-1, 6)  # yesterday .. +5
    ]

    async def fake_get_forecast(_hass, _eid, _ftype, days, **_kwargs):
        return full[:days]

    with (
        patch(
            "custom_components.washwise.coordinator.weather_source.is_available",
            new=AsyncMock(return_value=True),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_current",
            new=AsyncMock(return_value=_sunny_current()),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_forecast",
            new=AsyncMock(side_effect=fake_get_forecast),
        ),
    ):
        decision = await coord._async_update_data()

    assert decision.days_analyzed == 3
    dates = [d["date"] for d in decision.forecast_summary]
    assert dates == [
        (base + timedelta(days=0)).isoformat(),
        (base + timedelta(days=1)).isoformat(),
        (base + timedelta(days=2)).isoformat(),
    ]


# ---------------------------------------------------------------------------
# Customize: bad_conditions override
# ---------------------------------------------------------------------------


@freeze_time(FROZEN_NOW)
async def test_resolve_thresholds_bad_conditions_override(hass: HomeAssistant) -> None:
    """When customize is on and bad_conditions option is set, it lands in thresholds."""
    entry = MockConfigEntry(
        version=1,
        domain=DOMAIN,
        title="Custom",
        data={
            CONF_NAME: "Custom",
            CONF_WEATHER_ENTITIES: ["weather.primary"],
            CONF_CATEGORY: DEFAULT_CATEGORY,
            CONF_CUSTOMIZE_THRESHOLDS: True,
            CONF_FORECAST_TYPE: DEFAULT_FORECAST_TYPE,
        },
        options={CONF_BAD_CONDITIONS: ["fog", "snowy"]},
        entry_id="custom_bad",
        unique_id=f"{DOMAIN}_custom_bad",
    )
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    thresholds, invert = coord._resolve_thresholds()
    assert thresholds["bad_conditions"] == ["fog", "snowy"]
    assert invert is False


@freeze_time(FROZEN_NOW)
async def test_resolve_thresholds_wind_included_when_set(hass: HomeAssistant) -> None:
    """A configured wind threshold lands in thresholds as a float."""
    entry = MockConfigEntry(
        version=1,
        domain=DOMAIN,
        title="Windy",
        data={
            CONF_NAME: "Windy",
            CONF_WEATHER_ENTITIES: ["weather.primary"],
            CONF_CATEGORY: DEFAULT_CATEGORY,
            CONF_CUSTOMIZE_THRESHOLDS: True,
            CONF_FORECAST_TYPE: DEFAULT_FORECAST_TYPE,
        },
        options={CONF_WIND_THRESHOLD: 45},
        entry_id="wind_on",
        unique_id=f"{DOMAIN}_wind_on",
    )
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    thresholds, _invert = coord._resolve_thresholds()
    assert thresholds["wind_threshold_kmh"] == 45.0


@freeze_time(FROZEN_NOW)
async def test_resolve_thresholds_wind_absent_when_unset(hass: HomeAssistant) -> None:
    """With no wind threshold configured the key is omitted (blocker disabled)."""
    entry = MockConfigEntry(
        version=1,
        domain=DOMAIN,
        title="NoWind",
        data={
            CONF_NAME: "NoWind",
            CONF_WEATHER_ENTITIES: ["weather.primary"],
            CONF_CATEGORY: DEFAULT_CATEGORY,
            CONF_CUSTOMIZE_THRESHOLDS: True,
            CONF_FORECAST_TYPE: DEFAULT_FORECAST_TYPE,
        },
        options={},
        entry_id="wind_off",
        unique_id=f"{DOMAIN}_wind_off",
    )
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    thresholds, _invert = coord._resolve_thresholds()
    assert "wind_threshold_kmh" not in thresholds


@freeze_time(FROZEN_NOW)
async def test_resolve_thresholds_wind_seeded_in_data_noncustomize(hass: HomeAssistant) -> None:
    """A non-customize entry with a seeded wind value in data applies it.

    New entries (v0.2.7+) ship the per-category default seeded into entry.data.
    The non-customize path must read that stored value — not the preset — so the
    seeded default takes effect.
    """
    entry = MockConfigEntry(
        version=1,
        domain=DOMAIN,
        title="SeededWind",
        data={
            CONF_NAME: "SeededWind",
            CONF_WEATHER_ENTITIES: ["weather.primary"],
            CONF_CATEGORY: DEFAULT_CATEGORY,
            CONF_CUSTOMIZE_THRESHOLDS: False,
            CONF_WIND_THRESHOLD: 35,
        },
        options={},
        entry_id="wind_seed",
        unique_id=f"{DOMAIN}_wind_seed",
    )
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    thresholds, _invert = coord._resolve_thresholds()
    assert thresholds["wind_threshold_kmh"] == 35.0


@freeze_time(FROZEN_NOW)
async def test_resolve_thresholds_wind_not_retroactive_noncustomize(hass: HomeAssistant) -> None:
    """A pre-0.2.7 non-customize entry (no stored wind key) stays disabled.

    The per-category preset now defines wind_threshold_kmh, but it must NOT be
    applied retroactively: an entry that never stored the key keeps the blocker
    off, so existing users see no behavior change on upgrade.
    """
    entry = MockConfigEntry(
        version=1,
        domain=DOMAIN,
        title="LegacyNoWind",
        data={
            CONF_NAME: "LegacyNoWind",
            CONF_WEATHER_ENTITIES: ["weather.primary"],
            CONF_CATEGORY: DEFAULT_CATEGORY,
            CONF_CUSTOMIZE_THRESHOLDS: False,
        },
        options={},
        entry_id="wind_legacy",
        unique_id=f"{DOMAIN}_wind_legacy",
    )
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    thresholds, _invert = coord._resolve_thresholds()
    assert "wind_threshold_kmh" not in thresholds


def _decision(can_wash: bool, reason: str, score: int) -> Decision:
    return Decision(
        can_wash=can_wash,
        score=score,
        reason=reason,
        days_until_wash=0 if can_wash else None,
        blocking_days=[],
        forecast_summary=[],
        days_analyzed=1,
    )


async def test_set_decision_fires_event_on_flip(hass: HomeAssistant) -> None:
    """``_set_decision`` fires the bus event only when the verdict changes."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    events: list[Any] = []
    hass.bus.async_listen(EVENT_VERDICT_CHANGED, events.append)

    # First decision does NOT fire: no prior verdict to have changed from, and
    # _last_decision is not restored across restarts, so first-fire would make
    # every HA restart re-fire even on an unchanged verdict.
    coord._set_decision(_decision(True, "clear", 100), True)
    coord.async_update_listeners()
    await hass.async_block_till_done()
    assert len(events) == 0

    # Identical verdict -> still no event.
    coord._set_decision(_decision(True, "clear", 100), True)
    coord.async_update_listeners()
    await hass.async_block_till_done()
    assert len(events) == 0

    # Flip to can_wash=False -> fires with previous_can_wash=True.
    coord._set_decision(_decision(False, "rain", 20), False)
    coord.async_update_listeners()
    await hass.async_block_till_done()
    assert len(events) == 1
    assert events[0].data["can_wash"] is False
    assert events[0].data["previous_can_wash"] is True
    assert events[0].data["should_wash"] is False
    assert events[0].data["previous_should_wash"] is True
    assert events[0].data["reason"] == "rain"
    assert events[0].data["entry_id"] == entry.entry_id

    # Same verdict, score-only change -> still fires (score is user-visible).
    coord._set_decision(_decision(False, "rain", 35), False)
    coord.async_update_listeners()
    await hass.async_block_till_done()
    assert len(events) == 2


# ---------------------------------------------------------------------------
# Scan interval resolution
# ---------------------------------------------------------------------------


def test_resolve_scan_interval_default_when_unset(hass: HomeAssistant) -> None:
    """No scan_interval_minutes anywhere → default SCAN_INTERVAL."""
    entry = _make_entry(["weather.primary"])
    assert WashWiseCoordinator._resolve_scan_interval(entry) == SCAN_INTERVAL


# ---------------------------------------------------------------------------
# Snooze with naive ISO string (coordinator.py:280)
# ---------------------------------------------------------------------------


@freeze_time(FROZEN_NOW)
async def test_snooze_naive_iso_string_treated_as_utc(hass: HomeAssistant) -> None:
    """A naive (no tzinfo) snooze_until string is treated as UTC and still snoozes."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)

    # Store a naive ISO string (no +00:00) for a time well in the future.
    naive_future = (FROZEN_NOW + timedelta(hours=1)).replace(tzinfo=None).isoformat()
    stub.data = StoredData(
        wash_log=[],
        snooze_until=naive_future,
        last_failover_ts=None,
        last_failover_from=None,
        last_failover_to=None,
        provider_health={},
    )

    with patch(
        "custom_components.washwise.coordinator.weather_source.is_available",
        new=AsyncMock(return_value=True),
    ) as mock_avail:
        decision = await coord._async_update_data()

    assert decision.can_wash is False
    assert decision.reason == "snoozed"
    mock_avail.assert_called()
    assert coord._snooze_timer_at == FROZEN_NOW + timedelta(hours=1)


# ---------------------------------------------------------------------------
# gc_stale_health every 50 updates (coordinator.py:370)
# ---------------------------------------------------------------------------


@freeze_time(FROZEN_NOW)
async def test_gc_stale_health_called_at_50th_update(hass: HomeAssistant) -> None:
    """gc_stale_health is called when _update_count reaches a multiple of 50."""
    from unittest.mock import AsyncMock as _AsyncMock

    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)

    gc_mock = _AsyncMock()
    stub.gc_stale_health = gc_mock

    # Run 49 updates — gc must NOT be called.
    with (
        patch(
            "custom_components.washwise.coordinator.weather_source.is_available",
            new=AsyncMock(return_value=True),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_current",
            new=AsyncMock(return_value=_sunny_current()),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_forecast",
            new=AsyncMock(return_value=_clear_forecast(3)),
        ),
    ):
        for _ in range(49):
            await coord._async_update_data()

    gc_mock.assert_not_called()
    assert coord._update_count == 49

    # 50th update triggers gc.
    with (
        patch(
            "custom_components.washwise.coordinator.weather_source.is_available",
            new=AsyncMock(return_value=True),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_current",
            new=AsyncMock(return_value=_sunny_current()),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_forecast",
            new=AsyncMock(return_value=_clear_forecast(3)),
        ),
    ):
        await coord._async_update_data()

    gc_mock.assert_awaited_once()
    assert coord._update_count == 50


# ---------------------------------------------------------------------------
# Stale-forecast filter
# ---------------------------------------------------------------------------


@freeze_time(FROZEN_NOW)
async def test_stale_forecast_entries_are_dropped(hass: HomeAssistant) -> None:
    """Forecast entries predating today are filtered out before compute."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    today = FROZEN_NOW.date()

    def _fd(dt):
        return ForecastDay(
            date=dt,
            condition="sunny",
            precipitation_mm=0.0,
            temp_min_c=10.0,
            temp_max_c=20.0,
            raw={},
        )

    # Two stale entries (yesterday, day before) + two valid entries (today, tomorrow).
    mixed_forecast = [
        _fd(today - timedelta(days=2)),
        _fd(today - timedelta(days=1)),
        _fd(today),
        _fd(today + timedelta(days=1)),
    ]

    with (
        patch(
            "custom_components.washwise.coordinator.weather_source.is_available",
            new=AsyncMock(return_value=True),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_current",
            new=AsyncMock(return_value=_sunny_current()),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_forecast",
            new=AsyncMock(return_value=mixed_forecast),
        ),
    ):
        decision = await coord._async_update_data()

    # Only today + tomorrow passed to compute → days_analyzed == 2, not 4.
    assert decision.days_analyzed == 2
    stale_dates = {(today - timedelta(days=2)).isoformat(), (today - timedelta(days=1)).isoformat()}
    summary_dates = {s["date"] for s in decision.forecast_summary}
    assert stale_dates.isdisjoint(summary_dates)


@freeze_time(FROZEN_NOW)
async def test_provider_returns_only_stale_entries_fails_over(hass: HomeAssistant) -> None:
    """When provider only returns stale (past) entries, it is skipped → UpdateFailed."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)

    today = FROZEN_NOW.date()
    stale_only = [
        ForecastDay(
            date=today - timedelta(days=1),
            condition="sunny",
            precipitation_mm=0.0,
            temp_min_c=10.0,
            temp_max_c=20.0,
            raw={},
        ),
    ]

    with (
        patch(
            "custom_components.washwise.coordinator.weather_source.is_available",
            new=AsyncMock(return_value=True),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_current",
            new=AsyncMock(return_value=_sunny_current()),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_forecast",
            new=AsyncMock(return_value=stale_only),
        ),
        pytest.raises(UpdateFailed),
    ):
        await coord._async_update_data()

    primary_calls = [c for c in stub.health_calls if c[0] == "weather.primary"]
    assert primary_calls == [("weather.primary", False, "stale_forecast")]


@freeze_time(FROZEN_NOW)
async def test_stale_provider_fails_over_to_valid_provider(hass: HomeAssistant) -> None:
    """Provider 1 returns all-stale forecast → skipped; provider 2 returns valid → used."""
    entry = _make_entry(["weather.stale", "weather.valid"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)

    today = FROZEN_NOW.date()
    stale_forecast = [
        ForecastDay(
            date=today - timedelta(days=1),
            condition="sunny",
            precipitation_mm=0.0,
            temp_min_c=10.0,
            temp_max_c=20.0,
            raw={},
        ),
    ]

    async def fake_get_forecast(_hass, eid, *args, **kwargs):
        if eid == "weather.stale":
            return stale_forecast
        return _clear_forecast(3)

    with (
        patch(
            "custom_components.washwise.coordinator.weather_source.is_available",
            new=AsyncMock(return_value=True),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_current",
            new=AsyncMock(return_value=_sunny_current()),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_forecast",
            new=AsyncMock(side_effect=fake_get_forecast),
        ),
    ):
        decision = await coord._async_update_data()

    assert decision.can_wash is True
    assert coord.active_weather_entity == "weather.valid"
    stale_calls = [c for c in stub.health_calls if c[0] == "weather.stale"]
    assert stale_calls == [("weather.stale", False, "stale_forecast")]


def test_resolve_scan_interval_from_options(hass: HomeAssistant) -> None:
    """Options value wins and produces a timedelta."""
    entry = MockConfigEntry(
        version=1,
        domain=DOMAIN,
        title="X",
        data={
            CONF_NAME: "X",
            CONF_WEATHER_ENTITIES: ["weather.primary"],
            CONF_CATEGORY: DEFAULT_CATEGORY,
            CONF_CUSTOMIZE_THRESHOLDS: False,
            CONF_FORECAST_TYPE: DEFAULT_FORECAST_TYPE,
        },
        options={CONF_SCAN_INTERVAL_MINUTES: 7},
        entry_id="si_opt",
        unique_id=f"{DOMAIN}_si_opt",
    )
    assert WashWiseCoordinator._resolve_scan_interval(entry) == timedelta(minutes=7)


def test_resolve_scan_interval_from_data_when_options_missing(
    hass: HomeAssistant,
) -> None:
    """Data value used when options has no scan_interval_minutes."""
    entry = MockConfigEntry(
        version=1,
        domain=DOMAIN,
        title="X",
        data={
            CONF_NAME: "X",
            CONF_WEATHER_ENTITIES: ["weather.primary"],
            CONF_CATEGORY: DEFAULT_CATEGORY,
            CONF_CUSTOMIZE_THRESHOLDS: False,
            CONF_FORECAST_TYPE: DEFAULT_FORECAST_TYPE,
            CONF_SCAN_INTERVAL_MINUTES: 12,
        },
        options={},
        entry_id="si_data",
        unique_id=f"{DOMAIN}_si_data",
    )
    assert WashWiseCoordinator._resolve_scan_interval(entry) == timedelta(minutes=12)


def test_resolve_scan_interval_invalid_value_falls_back(hass: HomeAssistant) -> None:
    """Non-int / non-coercible value → fall back to default."""
    entry = MockConfigEntry(
        version=1,
        domain=DOMAIN,
        title="X",
        data={
            CONF_NAME: "X",
            CONF_WEATHER_ENTITIES: ["weather.primary"],
            CONF_CATEGORY: DEFAULT_CATEGORY,
            CONF_CUSTOMIZE_THRESHOLDS: False,
            CONF_FORECAST_TYPE: DEFAULT_FORECAST_TYPE,
        },
        options={CONF_SCAN_INTERVAL_MINUTES: "not-a-number"},
        entry_id="si_bad",
        unique_id=f"{DOMAIN}_si_bad",
    )
    assert WashWiseCoordinator._resolve_scan_interval(entry) == SCAN_INTERVAL


def test_resolve_scan_interval_zero_or_negative_falls_back(
    hass: HomeAssistant,
) -> None:
    """Zero / negative minutes are nonsensical → fall back to default."""
    entry = MockConfigEntry(
        version=1,
        domain=DOMAIN,
        title="X",
        data={
            CONF_NAME: "X",
            CONF_WEATHER_ENTITIES: ["weather.primary"],
            CONF_CATEGORY: DEFAULT_CATEGORY,
            CONF_CUSTOMIZE_THRESHOLDS: False,
            CONF_FORECAST_TYPE: DEFAULT_FORECAST_TYPE,
        },
        options={CONF_SCAN_INTERVAL_MINUTES: 0},
        entry_id="si_zero",
        unique_id=f"{DOMAIN}_si_zero",
    )
    assert WashWiseCoordinator._resolve_scan_interval(entry) == SCAN_INTERVAL


# ---------------------------------------------------------------------------
# Registry-rename listener
# ---------------------------------------------------------------------------


async def test_handle_registry_updated_ignores_unknown_action(
    hass: HomeAssistant,
) -> None:
    """Unknown actions (e.g. ``create``) → callback is a no-op."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    fake_event = type("E", (), {"data": {"action": "create", "entity_id": "weather.primary"}})()
    with patch.object(hass.config_entries, "async_update_entry") as mock_update:
        coord._handle_registry_updated(fake_event)  # type: ignore[arg-type]
    mock_update.assert_not_called()


async def test_handle_registry_updated_ignores_non_entity_id_change(
    hass: HomeAssistant,
) -> None:
    """Update without ``entity_id`` in changes → callback is a no-op."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    fake_event = type(
        "E",
        (),
        {
            "data": {
                "action": "update",
                "entity_id": "weather.primary",
                "changes": {"name": "renamed"},
            }
        },
    )()
    with patch.object(hass.config_entries, "async_update_entry") as mock_update:
        coord._handle_registry_updated(fake_event)  # type: ignore[arg-type]
    mock_update.assert_not_called()


async def test_handle_registry_updated_entity_id_rename_rewrites_and_reloads(
    hass: HomeAssistant,
) -> None:
    """Rename rewrites ``weather_entities`` and schedules a reload."""
    entry = _make_entry(["weather.primary", "weather.backup"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    scheduled: list[Any] = []

    def fake_create_background_task(_hass, coro, *_a, **_kw):
        with contextlib.suppress(Exception):
            coro.close()
        scheduled.append(coro)
        return None

    with (
        patch.object(hass.config_entries, "async_update_entry") as mock_update,
        patch.object(hass.config_entries, "async_reload", new=AsyncMock()) as mock_reload,
        patch.object(
            entry, "async_create_background_task", side_effect=fake_create_background_task
        ),
    ):
        fake_event = type(
            "E",
            (),
            {
                "data": {
                    "action": "update",
                    "entity_id": "weather.primary_renamed",
                    "changes": {"entity_id": "weather.primary"},
                }
            },
        )()
        coord._handle_registry_updated(fake_event)  # type: ignore[arg-type]

    mock_update.assert_called_once()
    _args, kwargs = mock_update.call_args
    assert kwargs["data"][CONF_WEATHER_ENTITIES] == [
        "weather.primary_renamed",
        "weather.backup",
    ]
    # Reload coroutine scheduled (closed by fake_create_background_task to suppress warning).
    assert len(scheduled) == 1
    mock_reload.assert_called_once()


async def test_handle_registry_updated_remove_drops_entity_and_reloads(
    hass: HomeAssistant,
) -> None:
    """Remove drops the entity from ``weather_entities`` and reloads."""
    entry = _make_entry(["weather.primary", "weather.backup"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    scheduled: list[Any] = []

    def fake_create_background_task(_hass, coro, *_a, **_kw):
        with contextlib.suppress(Exception):
            coro.close()
        scheduled.append(coro)
        return None

    with (
        patch.object(hass.config_entries, "async_update_entry") as mock_update,
        patch.object(hass.config_entries, "async_reload", new=AsyncMock()),
        patch.object(
            entry, "async_create_background_task", side_effect=fake_create_background_task
        ),
    ):
        fake_event = type(
            "E",
            (),
            {"data": {"action": "remove", "entity_id": "weather.primary"}},
        )()
        coord._handle_registry_updated(fake_event)  # type: ignore[arg-type]

    mock_update.assert_called_once()
    _args, kwargs = mock_update.call_args
    assert kwargs["data"][CONF_WEATHER_ENTITIES] == ["weather.backup"]
    assert len(scheduled) == 1


async def test_handle_registry_updated_writes_options_when_entities_in_options(
    hass: HomeAssistant,
) -> None:
    """When weather_entities lives in options (set via the providers options
    step), the rename writeback updates options too — not just data."""
    entry = _make_entry(
        ["weather.primary", "weather.backup"],
        options={CONF_WEATHER_ENTITIES: ["weather.primary", "weather.backup"]},
    )
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    scheduled: list[Any] = []

    def fake_create_background_task(_hass, coro, *_a, **_kw):
        with contextlib.suppress(Exception):
            coro.close()
        scheduled.append(coro)
        return None

    with (
        patch.object(hass.config_entries, "async_update_entry") as mock_update,
        patch.object(hass.config_entries, "async_reload", new=AsyncMock()),
        patch.object(
            entry, "async_create_background_task", side_effect=fake_create_background_task
        ),
    ):
        fake_event = type(
            "E",
            (),
            {
                "data": {
                    "action": "update",
                    "entity_id": "weather.primary_renamed",
                    "changes": {"entity_id": "weather.primary"},
                }
            },
        )()
        coord._handle_registry_updated(fake_event)  # type: ignore[arg-type]

    mock_update.assert_called_once()
    _args, kwargs = mock_update.call_args
    assert kwargs["data"][CONF_WEATHER_ENTITIES] == [
        "weather.primary_renamed",
        "weather.backup",
    ]
    assert kwargs["options"][CONF_WEATHER_ENTITIES] == [
        "weather.primary_renamed",
        "weather.backup",
    ]
    assert len(scheduled) == 1


async def test_handle_registry_updated_remove_unknown_entity_noop(
    hass: HomeAssistant,
) -> None:
    """Remove for an entity not in ``weather_entities`` → no-op."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    with patch.object(hass.config_entries, "async_update_entry") as mock_update:
        fake_event = type("E", (), {"data": {"action": "remove", "entity_id": "weather.unknown"}})()
        coord._handle_registry_updated(fake_event)  # type: ignore[arg-type]
    mock_update.assert_not_called()


async def test_handle_registry_updated_missing_entity_id_noop(
    hass: HomeAssistant,
) -> None:
    """Event without ``entity_id`` payload → no-op."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    with patch.object(hass.config_entries, "async_update_entry") as mock_update:
        fake_event = type("E", (), {"data": {"action": "update"}})()
        coord._handle_registry_updated(fake_event)  # type: ignore[arg-type]
    mock_update.assert_not_called()


async def test_handle_registry_updated_rename_to_same_id_noop(
    hass: HomeAssistant,
) -> None:
    """Rename whose old==new id → no-op (defensive)."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    fake_event = type(
        "E",
        (),
        {
            "data": {
                "action": "update",
                "entity_id": "weather.primary",
                "changes": {"entity_id": "weather.primary"},
            }
        },
    )()
    with patch.object(hass.config_entries, "async_update_entry") as mock_update:
        coord._handle_registry_updated(fake_event)  # type: ignore[arg-type]
    mock_update.assert_not_called()


@freeze_time(FROZEN_NOW)
async def test_stale_filter_skipped_for_horizon_zero(hass: HomeAssistant) -> None:
    """horizon=0 (current-only) bypasses stale filter — forecast passed as-is to compute."""
    entry = _make_entry(
        ["weather.primary"], category="solar_panels", customize=True, options={CONF_DAYS: 0}
    )
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)

    today = FROZEN_NOW.date()
    # Stale entry — would be filtered for horizon>0 but must pass through for solar_panels.
    stale = [
        ForecastDay(
            date=today - timedelta(days=1),
            condition="sunny",
            precipitation_mm=0.0,
            temp_min_c=10.0,
            temp_max_c=20.0,
            raw={},
        ),
    ]

    with (
        patch(
            "custom_components.washwise.coordinator.weather_source.is_available",
            new=AsyncMock(return_value=True),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_current",
            new=AsyncMock(return_value=_sunny_current()),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_forecast",
            new=AsyncMock(return_value=stale),
        ),
    ):
        await coord._async_update_data()

    # solar_panels with horizon=0 → compute sees empty walked list (horizon clips it),
    # not a stale_forecast failure. Provider should be marked healthy.
    healthy_calls = [c for c in stub.health_calls if c[0] == "weather.primary" and c[1] is True]
    assert healthy_calls, "solar_panels provider should be marked healthy"
    assert "stale_forecast" not in [c[2] for c in stub.health_calls]


# ---------------------------------------------------------------------------
# should_wash gate
# ---------------------------------------------------------------------------


def _sunny_patch():
    """Context managers that make the provider return clear weather (can_wash)."""
    return (
        patch(
            "custom_components.washwise.coordinator.weather_source.is_available",
            new=AsyncMock(return_value=True),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_current",
            new=AsyncMock(return_value=_sunny_current()),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_forecast",
            new=AsyncMock(return_value=_clear_forecast(3)),
        ),
    )


def _rainy_patch():
    """Context managers that make the provider return rain now (can_wash False)."""
    return (
        patch(
            "custom_components.washwise.coordinator.weather_source.is_available",
            new=AsyncMock(return_value=True),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_current",
            new=AsyncMock(return_value=_rainy_current()),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_forecast",
            new=AsyncMock(return_value=_rainy_forecast(3)),
        ),
    )


def _seed_wash(stub: _StubStore, days_ago: int) -> None:
    """Seed the stub store with a single wash entry ``days_ago`` days back."""
    ts = (FROZEN_NOW - timedelta(days=days_ago)).isoformat()
    stub.data = StoredData(wash_log=[WashEntry(timestamp=ts, source="manual")])


async def test_update_passes_local_now_to_compute(hass: HomeAssistant) -> None:
    """``_async_update_data`` must pass HA-LOCAL now to ``decision.compute``.

    Regression guard for the UTC/local day-boundary bug: the stale-day filter
    anchors on ``dt_util.now().date()`` (local), so the decision engine's
    ``today = now.date()`` must use the same local calendar. If the coordinator
    reverted to ``dt_util.utcnow()``, ``now`` would carry a different date near
    midnight in a non-UTC zone. Make local and UTC deliberately disagree and
    assert the LOCAL value is what reaches ``compute``.
    """
    local_now = datetime(2026, 6, 11, 23, 30, tzinfo=timezone(timedelta(hours=-5)))
    utc_now = datetime(2026, 6, 12, 4, 30, tzinfo=UTC)  # same instant, NEXT day in UTC
    captured: dict[str, Any] = {}

    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    import custom_components.washwise.coordinator as coord_mod

    real_compute = coord_mod.decision_module.compute

    def _spy(*args, **kwargs):
        captured["now"] = kwargs.get("now")
        return real_compute(*args, **kwargs)

    with contextlib.ExitStack() as stack:
        for p in _sunny_patch():
            stack.enter_context(p)
        stack.enter_context(
            patch("custom_components.washwise.coordinator.dt_util.now", return_value=local_now)
        )
        stack.enter_context(
            patch("custom_components.washwise.coordinator.dt_util.utcnow", return_value=utc_now)
        )
        stack.enter_context(patch.object(coord_mod.decision_module, "compute", side_effect=_spy))
        await coord._async_update_data()

    assert captured["now"] is not None
    assert captured["now"].date() == local_now.date()  # local 11th, not UTC 12th
    assert captured["now"].date() != utc_now.date()


@freeze_time(FROZEN_NOW)
async def test_should_wash_mirrors_can_wash_when_min_days_zero(hass: HomeAssistant) -> None:
    """Default min_days=0 → should_wash tracks can_wash exactly."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    with contextlib.ExitStack() as stack:
        for p in _sunny_patch():
            stack.enter_context(p)
        decision = await coord._async_update_data()
    assert decision.can_wash is True
    assert coord.should_wash is True


@freeze_time(FROZEN_NOW)
async def test_should_wash_false_when_cannot_wash(hass: HomeAssistant) -> None:
    """can_wash False → should_wash False regardless of min_days."""
    entry = _make_entry(
        ["weather.primary"],
        customize=True,
        options={CONF_SHOULD_WASH_MIN_DAYS: 7},
    )
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)
    _seed_wash(stub, days_ago=30)
    with contextlib.ExitStack() as stack:
        for p in _rainy_patch():
            stack.enter_context(p)
        decision = await coord._async_update_data()
    assert decision.can_wash is False
    assert coord.should_wash is False


@freeze_time(FROZEN_NOW)
async def test_should_wash_blocked_when_recently_washed(hass: HomeAssistant) -> None:
    """can_wash True but washed 2 days ago, min_days=7 → should_wash False."""
    entry = _make_entry(
        ["weather.primary"],
        customize=True,
        options={CONF_SHOULD_WASH_MIN_DAYS: 7},
    )
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)
    _seed_wash(stub, days_ago=2)
    with contextlib.ExitStack() as stack:
        for p in _sunny_patch():
            stack.enter_context(p)
        decision = await coord._async_update_data()
    assert decision.can_wash is True
    assert coord.should_wash is False


@freeze_time(FROZEN_NOW)
async def test_should_wash_true_when_overdue(hass: HomeAssistant) -> None:
    """can_wash True and washed 10 days ago, min_days=7 → should_wash True."""
    entry = _make_entry(
        ["weather.primary"],
        customize=True,
        options={CONF_SHOULD_WASH_MIN_DAYS: 7},
    )
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)
    _seed_wash(stub, days_ago=10)
    with contextlib.ExitStack() as stack:
        for p in _sunny_patch():
            stack.enter_context(p)
        await coord._async_update_data()
    assert coord.should_wash is True


@freeze_time(FROZEN_NOW)
async def test_should_wash_true_when_never_washed(hass: HomeAssistant) -> None:
    """Empty wash log counts as overdue → should_wash True when can_wash True."""
    entry = _make_entry(
        ["weather.primary"],
        customize=True,
        options={CONF_SHOULD_WASH_MIN_DAYS: 7},
    )
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    with contextlib.ExitStack() as stack:
        for p in _sunny_patch():
            stack.enter_context(p)
        await coord._async_update_data()
    assert coord.should_wash is True


@freeze_time(FROZEN_NOW)
async def test_should_wash_false_when_snoozed(hass: HomeAssistant) -> None:
    """An active snooze forces should_wash False."""
    until = FROZEN_NOW + timedelta(hours=1)
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)
    await stub.set_snooze(until)
    decision = await coord._async_update_data()
    assert decision.reason == "snoozed"
    assert coord.should_wash is False


@freeze_time(FROZEN_NOW)
async def test_should_wash_edge_events_fire(hass: HomeAssistant) -> None:
    """should_wash_on / _off fire on the gate's edges, not on the first verdict."""
    on_events: list[Any] = []
    off_events: list[Any] = []
    hass.bus.async_listen(EVENT_SHOULD_WASH_ON, on_events.append)
    hass.bus.async_listen(EVENT_SHOULD_WASH_OFF, off_events.append)

    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    # First verdict: should_wash True, but prev is None → no event.
    with contextlib.ExitStack() as stack:
        for p in _sunny_patch():
            stack.enter_context(p)
        await coord.async_refresh()
    await hass.async_block_till_done()
    assert on_events == []
    assert off_events == []

    # Flip to can_wash False → should_wash False → off event fires.
    with contextlib.ExitStack() as stack:
        for p in _rainy_patch():
            stack.enter_context(p)
        await coord.async_refresh()
    await hass.async_block_till_done()
    assert len(off_events) == 1
    assert off_events[0].data["should_wash"] is False
    assert off_events[0].data["can_wash"] is False
    assert off_events[0].data["entry_id"] == entry.entry_id

    # Flip back to clear → on event fires.
    with contextlib.ExitStack() as stack:
        for p in _sunny_patch():
            stack.enter_context(p)
        await coord.async_refresh()
    await hass.async_block_till_done()
    assert len(on_events) == 1
    assert on_events[0].data["should_wash"] is True


@freeze_time(FROZEN_NOW)
async def test_can_wash_edge_events_fire(hass: HomeAssistant) -> None:
    """can_wash_on / _off fire on the can_wash edge, not on the first verdict."""
    on_events: list[Any] = []
    off_events: list[Any] = []
    hass.bus.async_listen(EVENT_CAN_WASH_ON, on_events.append)
    hass.bus.async_listen(EVENT_CAN_WASH_OFF, off_events.append)

    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    # First verdict: can_wash True, but prev is None → no event.
    with contextlib.ExitStack() as stack:
        for p in _sunny_patch():
            stack.enter_context(p)
        await coord.async_refresh()
    await hass.async_block_till_done()
    assert on_events == []
    assert off_events == []

    # Flip to can_wash False → off event fires.
    with contextlib.ExitStack() as stack:
        for p in _rainy_patch():
            stack.enter_context(p)
        await coord.async_refresh()
    await hass.async_block_till_done()
    assert len(off_events) == 1
    assert off_events[0].data["can_wash"] is False
    assert off_events[0].data["previous_can_wash"] is True
    assert off_events[0].data["entry_id"] == entry.entry_id

    # Flip back to clear → on event fires.
    with contextlib.ExitStack() as stack:
        for p in _sunny_patch():
            stack.enter_context(p)
        await coord.async_refresh()
    await hass.async_block_till_done()
    assert len(on_events) == 1
    assert on_events[0].data["can_wash"] is True
    assert on_events[0].data["previous_can_wash"] is False


@freeze_time(FROZEN_NOW)
async def test_resolve_min_days_invalid_falls_back_to_default(hass: HomeAssistant) -> None:
    """A non-numeric min_days option degrades to the default (0)."""
    entry = _make_entry(["weather.primary"], options={CONF_SHOULD_WASH_MIN_DAYS: "not-a-number"})
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    assert coord._resolve_should_wash_min_days() == 0


@freeze_time(FROZEN_NOW)
async def test_days_since_handles_garbage_timestamp(hass: HomeAssistant) -> None:
    """A malformed wash-log timestamp yields None rather than raising."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)
    stub.data = StoredData(wash_log=[WashEntry(timestamp="garbage", source="manual")])
    assert coord._days_since_last_wash(stub.data) is None


@freeze_time(FROZEN_NOW)
async def test_days_since_treats_naive_timestamp_as_utc(hass: HomeAssistant) -> None:
    """A naive (tz-less) ISO timestamp is interpreted as UTC, not rejected."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)
    naive = (FROZEN_NOW - timedelta(days=4)).replace(tzinfo=None).isoformat()
    stub.data = StoredData(wash_log=[WashEntry(timestamp=naive, source="manual")])
    assert coord._days_since_last_wash(stub.data) == 4


async def test_edge_events_fire_after_entities_update(hass: HomeAssistant) -> None:
    """Automations triggered by the event must see the already-updated state."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    order: list[str] = []
    coord.async_add_listener(lambda: order.append("entity"))
    hass.bus.async_listen(EVENT_VERDICT_CHANGED, lambda _e: order.append("event"))

    coord._set_decision(_decision(True, "clear", 100), True)
    coord.async_set_updated_data(coord._last_decision)
    order.clear()
    coord._set_decision(_decision(False, "rain", 20), False)
    assert order == [], "nothing fires before listeners run"
    coord.async_set_updated_data(coord._last_decision)
    await hass.async_block_till_done()
    assert order == ["entity", "event"]


@freeze_time(FROZEN_NOW)
async def test_clear_snooze_fires_no_events_from_cache(hass: HomeAssistant) -> None:
    """The instant restore is display-only; edges come from the fresh refresh."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    coord._last_real_decision = _decision(True, "clear", 90)
    await coord.async_snooze(timedelta(hours=1))
    events: list[Any] = []
    hass.bus.async_listen(EVENT_VERDICT_CHANGED, events.append)

    await coord.async_clear_snooze()
    await hass.async_block_till_done()

    assert events == []
    assert coord.data.reason == "clear"


async def test_primary_recovery_while_on_fallback_triggers_refresh(hass: HomeAssistant) -> None:
    """A primary state change refreshes even while a fallback is active."""
    entry = _make_entry(["weather.primary", "weather.backup"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    coord._active_weather_entity = "weather.backup"
    hass.states.async_set("weather.primary", "sunny")
    event = type("E", (), {"data": {"entity_id": "weather.primary"}})()

    coord._handle_state_change(event)  # type: ignore[arg-type]
    await hass.async_block_till_done()

    coord.async_request_refresh.assert_awaited()  # type: ignore[attr-defined]


async def test_registry_remove_of_only_provider_keeps_config(hass: HomeAssistant) -> None:
    """Removing the sole provider must not persist an empty provider list."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    event = type("E", (), {"data": {"action": "remove", "entity_id": "weather.primary"}})()

    with patch.object(hass.config_entries, "async_update_entry") as mock_update:
        coord._handle_registry_updated(event)  # type: ignore[arg-type]

    mock_update.assert_not_called()


async def test_mark_washed_stores_naive_timestamp_as_local(hass: HomeAssistant) -> None:
    """A naive (UI selector) timestamp is HA-local, stored as UTC."""
    from homeassistant.util import dt as dt_util

    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)
    original = dt_util.DEFAULT_TIME_ZONE
    try:
        dt_util.set_default_time_zone(dt_util.get_time_zone("Europe/Berlin"))  # UTC+2 in June
        await coord.async_mark_washed(datetime(2026, 6, 11, 10, 0))
    finally:
        dt_util.set_default_time_zone(original)
    assert stub.data.wash_log[-1].timestamp == "2026-06-11T08:00:00+00:00"


def test_resolve_thresholds_keeps_explicit_empty_bad_conditions(hass: HomeAssistant) -> None:
    """A customized entry storing bad_conditions=[] passes [] through, not defaults."""
    entry = _make_entry(["weather.primary"], customize=True, options={CONF_BAD_CONDITIONS: []})
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    thresholds, _invert = coord._resolve_thresholds()

    assert thresholds["bad_conditions"] == []


@freeze_time(FROZEN_NOW)
async def test_forecast_type_exposed_after_walk(hass: HomeAssistant) -> None:
    """The coordinator reports the forecast type it fetched with."""
    entry = _make_entry(
        ["weather.primary"],
        category="laundry",
        customize=True,
        options={CONF_FORECAST_TYPE: "hourly"},
    )
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    assert coord.forecast_type is None
    with contextlib.ExitStack() as stack:
        for p in _sunny_patch():
            stack.enter_context(p)
        await coord._async_update_data()
    assert coord.forecast_type == "hourly"


# ---------------------------------------------------------------------------
# Snooze: live walk + exact expiry timer; garden polling
# ---------------------------------------------------------------------------


def _snoozed_store(stub: _StubStore, until: datetime) -> None:
    stub.data = StoredData(
        wash_log=[],
        snooze_until=until.isoformat(),
        last_failover_ts=None,
        last_failover_from=None,
        last_failover_to=None,
        provider_health={},
    )


@freeze_time(FROZEN_NOW)
async def test_snooze_keeps_provider_walk_live(hass: HomeAssistant) -> None:
    """While snoozed the forecast strip, provider and health stay fresh."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)
    _snoozed_store(stub, FROZEN_NOW + timedelta(hours=1))

    with contextlib.ExitStack() as stack:
        for p in _sunny_patch():
            stack.enter_context(p)
        decision = await coord._async_update_data()

    assert decision.reason == "snoozed"
    assert decision.can_wash is False
    assert coord.should_wash is False
    # Fresh strip even though no real verdict existed before (e.g. after restart).
    assert decision.days_analyzed == 3
    assert len(decision.forecast_summary) == 3
    assert coord.active_weather_entity == "weather.primary"
    assert stub.health_calls[-1] == ("weather.primary", True, None)
    # Real verdict cached so clear_snooze restores it instantly.
    assert coord._last_real_decision is not None
    assert coord._last_real_decision.can_wash is True


@freeze_time(FROZEN_NOW)
async def test_snooze_expiry_timer_refreshes_exactly_on_time(hass: HomeAssistant) -> None:
    """async_snooze arms a timer that refreshes at snooze_until, not at the next poll."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    await coord.async_snooze(timedelta(minutes=7))
    coord.async_request_refresh.reset_mock()

    async_fire_time_changed(hass, FROZEN_NOW + timedelta(minutes=6))
    await hass.async_block_till_done()
    coord.async_request_refresh.assert_not_called()

    async_fire_time_changed(hass, FROZEN_NOW + timedelta(minutes=7))
    await hass.async_block_till_done()
    coord.async_request_refresh.assert_awaited_once()
    assert coord._unsub_snooze is None


@freeze_time(FROZEN_NOW)
async def test_snooze_timer_rearmed_from_store_after_restart(hass: HomeAssistant) -> None:
    """A persisted snooze re-arms the expiry timer on the first refresh."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)
    until = FROZEN_NOW + timedelta(minutes=30)
    _snoozed_store(stub, until)

    with contextlib.ExitStack() as stack:
        for p in _sunny_patch():
            stack.enter_context(p)
        await coord._async_update_data()
        timer = coord._unsub_snooze
        # Same instant on the next tick: idempotent, no re-arm.
        await coord._async_update_data()
    assert coord._unsub_snooze is timer

    async_fire_time_changed(hass, until)
    await hass.async_block_till_done()
    coord.async_request_refresh.assert_awaited_once()


@freeze_time(FROZEN_NOW)
async def test_resnooze_replaces_timer(hass: HomeAssistant) -> None:
    """A second snooze replaces the first timer; the old instant no longer fires."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    await coord.async_snooze(timedelta(minutes=10))
    await coord.async_snooze(timedelta(minutes=20))
    coord.async_request_refresh.reset_mock()

    async_fire_time_changed(hass, FROZEN_NOW + timedelta(minutes=10))
    await hass.async_block_till_done()
    coord.async_request_refresh.assert_not_called()
    assert coord._snooze_timer_at == FROZEN_NOW + timedelta(minutes=20)


@freeze_time(FROZEN_NOW)
@pytest.mark.parametrize("action", ["clear", "shutdown"])
async def test_snooze_timer_cancelled(hass: HomeAssistant, action: str) -> None:
    """clear_snooze and shutdown cancel the pending expiry timer."""
    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)

    await coord.async_snooze(timedelta(minutes=10))
    if action == "clear":
        await coord.async_clear_snooze()
    else:
        await coord.async_shutdown()
    assert coord._unsub_snooze is None
    coord.async_request_refresh.reset_mock()

    async_fire_time_changed(hass, FROZEN_NOW + timedelta(minutes=10))
    await hass.async_block_till_done()
    coord.async_request_refresh.assert_not_called()


async def test_garden_irrigation_polls_like_other_categories(hass: HomeAssistant) -> None:
    """garden_irrigation polls on SCAN_INTERVAL (state triggers alone miss forecast updates)."""
    entry = _make_entry(["weather.primary"], category="garden_irrigation")
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    assert coord.update_interval == SCAN_INTERVAL
    await coord.async_shutdown()


@freeze_time(FROZEN_NOW)
async def test_snooze_does_not_actuate_irrigation_switch(hass: HomeAssistant) -> None:
    """Snooze pauses switch actuation but the gauge/suppression diagnostics stay live."""
    entry = _make_entry(
        ["weather.primary"],
        category="garden_irrigation",
        options={CONF_IRRIGATION_SWITCH_ENTITY: "switch.valve"},
    )
    entry.add_to_hass(hass)
    hass.states.async_set("switch.valve", "off")
    turn_on = async_mock_service(hass, "switch", "turn_on")
    turn_off = async_mock_service(hass, "switch", "turn_off")
    coord, stub = _build_coordinator(hass, entry)
    _snoozed_store(stub, FROZEN_NOW + timedelta(hours=1))

    with contextlib.ExitStack() as stack:
        for p in _sunny_patch():
            stack.enter_context(p)
        decision = await coord._async_update_data()
        await hass.async_block_till_done()
        assert decision.reason == "snoozed"
        # Dry forecast: unsnoozed, the valve would be turned on.
        assert coord.irrigation_suppressed is False
        assert turn_on == [] and turn_off == []

        stub.data = replace(stub.data, snooze_until=None)
        await coord._async_update_data()
        await hass.async_block_till_done()
    assert len(turn_on) == 1
    await coord.async_shutdown()


# ---------------------------------------------------------------------------
# Daily forecast that starts tomorrow: today judged on hourly slots
# ---------------------------------------------------------------------------


def _from_tomorrow(days: int) -> list[ForecastDay]:
    return [replace(fd, date=fd.date + timedelta(days=1)) for fd in _clear_forecast(days)]


def _today_hours(precip: float, cond: str = "cloudy") -> list[ForecastDay]:
    base = FROZEN_NOW.date()
    return [
        ForecastDay(
            date=base,
            condition=cond,
            precipitation_mm=precip,
            temp_min_c=None,
            temp_max_c=12.0,
            raw={},
            start=FROZEN_NOW + timedelta(hours=h),
        )
        for h in range(1, 4)
    ] + [
        ForecastDay(
            date=base + timedelta(days=1),
            condition="pouring",
            precipitation_mm=9.0,
            temp_min_c=None,
            temp_max_c=12.0,
            raw={},
        )
    ]


def _patch_forecasts(daily: list[ForecastDay], hourly: list[ForecastDay]):
    async def _get(_hass, _eid, mode, _count, **_kw):
        return list(daily if mode == "daily" else hourly)

    return (
        patch(
            "custom_components.washwise.coordinator.weather_source.is_available",
            new=AsyncMock(return_value=True),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_current",
            new=AsyncMock(return_value=_sunny_current()),
        ),
        patch(
            "custom_components.washwise.coordinator.weather_source.get_forecast",
            new=AsyncMock(side_effect=_get),
        ),
    )


async def _walk(hass: HomeAssistant, daily, hourly, *, options=None, features=3):
    # supported_features: 1 = daily, 2 = hourly (WeatherEntityFeature).
    hass.states.async_set("weather.primary", "sunny", {"supported_features": features})
    entry = _make_entry(
        ["weather.primary"],
        category="car",
        customize=True,
        options={CONF_DAYS: 2, CONF_FORECAST_TYPE: "daily", **(options or {})},
    )
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    with contextlib.ExitStack() as stack:
        for p in _patch_forecasts(daily, hourly):
            stack.enter_context(p)
        return await coord._async_update_data()


@freeze_time(FROZEN_NOW)
async def test_daily_forecast_starting_tomorrow_fills_today_from_hourly(
    hass: HomeAssistant,
) -> None:
    """Today is analysed from the remaining hourly slots; rain today blocks today."""
    decision = await _walk(hass, _from_tomorrow(3), _today_hours(precip=0.5, cond="rainy"))

    dates = [d["date"] for d in decision.forecast_summary]
    today = FROZEN_NOW.date()
    assert dates == [today.isoformat(), (today + timedelta(days=1)).isoformat()]
    assert decision.days_analyzed == 2
    assert decision.can_wash is False
    assert decision.blocking_days == [today]
    # Only today's hours were folded in (tomorrow's 9 mm hour ignored).
    assert decision.forecast_summary[0]["precipitation"] == pytest.approx(1.5)
    assert decision.days_until_wash == 1


@freeze_time(FROZEN_NOW)
async def test_daily_forecast_starting_tomorrow_dry_today_reads_zero(
    hass: HomeAssistant,
) -> None:
    """A dry today from hourly makes 'days until wash' 0, matching can_wash on."""
    decision = await _walk(hass, _from_tomorrow(3), _today_hours(precip=0.0))
    assert decision.can_wash is True
    assert decision.days_until_wash == 0
    assert decision.forecast_summary[0]["date"] == FROZEN_NOW.date().isoformat()


@freeze_time(FROZEN_NOW)
async def test_daily_from_tomorrow_without_hourly_keeps_provider_rows(
    hass: HomeAssistant,
) -> None:
    """No hourly slot for today (or no hourly support): the daily rows are used as-is."""
    decision = await _walk(hass, _from_tomorrow(3), [])
    today = FROZEN_NOW.date()
    assert [d["date"] for d in decision.forecast_summary] == [
        (today + timedelta(days=1)).isoformat(),
        (today + timedelta(days=2)).isoformat(),
    ]


@freeze_time(FROZEN_NOW)
async def test_daily_from_tomorrow_hourly_from_next_midnight_keeps_today(
    hass: HomeAssistant,
) -> None:
    """Late night: hourly starts tomorrow, so today stays as a dry row and the window does not slide."""
    today = FROZEN_NOW.date()
    tomorrow_hours = [h for h in _today_hours(precip=0.0) if h.date > today]
    decision = await _walk(hass, _from_tomorrow(3), tomorrow_hours)
    assert [d["date"] for d in decision.forecast_summary] == [
        today.isoformat(),
        (today + timedelta(days=1)).isoformat(),
    ]
    assert decision.forecast_summary[0]["blocked"] is False
    assert decision.days_until_wash == 0


@freeze_time(FROZEN_NOW)
async def test_daily_forecast_including_today_does_not_fetch_hourly(
    hass: HomeAssistant,
) -> None:
    """A provider whose daily forecast includes today costs no extra hourly fetch."""
    entry = _make_entry(
        ["weather.primary"],
        category="car",
        customize=True,
        options={CONF_DAYS: 2, CONF_FORECAST_TYPE: "daily"},
    )
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    with contextlib.ExitStack() as stack:
        mocks = [stack.enter_context(p) for p in _patch_forecasts(_clear_forecast(3), [])]
        await coord._async_update_data()
    assert [c.args[2] for c in mocks[2].await_args_list] == ["daily"]


async def test_unavailable_provider_during_startup_is_not_a_health_failure(
    hass: HomeAssistant,
) -> None:
    """While HA is starting, a not-yet-loaded weather entity is not counted as a failure."""
    from homeassistant.core import CoreState

    entry = _make_entry(["weather.primary"])
    entry.add_to_hass(hass)
    coord, stub = _build_coordinator(hass, entry)
    with patch(
        "custom_components.washwise.coordinator.weather_source.is_available",
        new=AsyncMock(return_value=False),
    ):
        hass.set_state(CoreState.starting)
        try:
            with pytest.raises(UpdateFailed):
                await coord._async_update_data()
        finally:
            hass.set_state(CoreState.running)
        assert stub.health_calls == []
        with pytest.raises(UpdateFailed):
            await coord._async_update_data()
    assert stub.health_calls == [("weather.primary", False, "unavailable")]


@freeze_time(FROZEN_NOW)
async def test_daily_only_provider_is_not_asked_for_hourly(hass: HomeAssistant) -> None:
    """A provider without hourly support is never asked for it (HA would raise and log)."""
    hass.states.async_set("weather.primary", "sunny", {"supported_features": 1})
    entry = _make_entry(
        ["weather.primary"],
        category="car",
        customize=True,
        options={CONF_DAYS: 2, CONF_FORECAST_TYPE: "daily"},
    )
    entry.add_to_hass(hass)
    coord, _stub = _build_coordinator(hass, entry)
    with contextlib.ExitStack() as stack:
        mocks = [
            stack.enter_context(p)
            for p in _patch_forecasts(_from_tomorrow(3), _today_hours(precip=5.0, cond="rainy"))
        ]
        decision = await coord._async_update_data()
    assert [c.args[2] for c in mocks[2].await_args_list] == ["daily"]
    tomorrow = (FROZEN_NOW.date() + timedelta(days=1)).isoformat()
    assert decision.forecast_summary[0]["date"] == tomorrow
