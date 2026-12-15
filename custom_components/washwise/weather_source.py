"""Generic Home Assistant ``weather`` entity adapter for WashWise.

Reads any HA weather entity (no per-provider Python class) and normalizes its
current state and forecast payload into the integration's typed models.

Robustness rules:
- ``is_available`` returns ``False`` if the state is missing,
  ``unavailable`` or ``unknown``.
- ``get_current`` / ``get_forecast`` swallow exceptions and return ``None`` /
  ``[]`` respectively. The caller is expected to fall over to the next
  configured weather entity.
- ``_normalize`` returns ``None`` on any error so the caller can filter out
  malformed forecast entries without crashing the coordinator update.
"""

from __future__ import annotations

import logging
from datetime import UTC, date, datetime, time, timedelta
from typing import Any

from homeassistant.const import (
    STATE_UNAVAILABLE,
    STATE_UNKNOWN,
    UnitOfSpeed,
    UnitOfTemperature,
)
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
from homeassistant.util.unit_conversion import (
    DistanceConverter,
    SpeedConverter,
    TemperatureConverter,
)

from .const import BAD_CONDITION_SEVERITY, PRECIP_KEYS, TIME_KEYS, TMAX_KEYS, TMIN_KEYS, WIND_KEYS
from .models import CurrentWeather, ForecastDay

_LOGGER = logging.getLogger(__name__)

# Map common HA / provider unit strings to ``UnitOfTemperature`` values.
_TEMP_UNIT_MAP: dict[str, str] = {
    "°C": UnitOfTemperature.CELSIUS,
    "C": UnitOfTemperature.CELSIUS,
    "celsius": UnitOfTemperature.CELSIUS,
    UnitOfTemperature.CELSIUS: UnitOfTemperature.CELSIUS,
    "°F": UnitOfTemperature.FAHRENHEIT,
    "F": UnitOfTemperature.FAHRENHEIT,
    "fahrenheit": UnitOfTemperature.FAHRENHEIT,
    UnitOfTemperature.FAHRENHEIT: UnitOfTemperature.FAHRENHEIT,
    "K": UnitOfTemperature.KELVIN,
    "kelvin": UnitOfTemperature.KELVIN,
    UnitOfTemperature.KELVIN: UnitOfTemperature.KELVIN,
}


async def is_available(hass: HomeAssistant, entity_id: str) -> bool:
    """Return ``True`` if the weather entity exists and has a usable state."""
    state = hass.states.get(entity_id)
    if state is None:
        return False
    return state.state not in (STATE_UNAVAILABLE, STATE_UNKNOWN, None, "")


async def get_current(hass: HomeAssistant, entity_id: str) -> CurrentWeather | None:
    """Read the current weather snapshot from the entity state.

    Returns ``None`` when the entity is unavailable or the state cannot be
    read for any reason.
    """
    try:
        if not await is_available(hass, entity_id):
            return None
        state = hass.states.get(entity_id)
        if state is None:  # pragma: no cover - defensive
            return None
        attrs: dict[str, Any] = dict(state.attributes)
        unit = attrs.get("temperature_unit")
        temp_raw = attrs.get("temperature")
        temperature_c = _to_celsius(temp_raw, unit)
        return CurrentWeather(
            condition=state.state,
            temperature_c=temperature_c,
            raw=attrs,
        )
    except Exception:
        _LOGGER.exception("Failed to read current weather for %s", entity_id)
        return None


async def get_forecast(
    hass: HomeAssistant,
    entity_id: str,
    mode: str,
    days: int,
    fallback_unit: str | None = None,
) -> list[ForecastDay]:
    """Fetch ``days`` worth of forecast entries via ``weather.get_forecasts``.

    ``mode`` is forwarded as the service ``type`` parameter (``"daily"`` or
    ``"hourly"``). The first ``days`` raw entries from the response are
    normalized; entries that fail to normalize are silently skipped.

    ``fallback_unit`` lets the caller supply the temperature unit to use when
    the forecast frame itself omits ``temperature_unit`` -- many providers
    only set it on the parent state, not on each forecast row.
    """
    if days <= 0:
        return []
    try:
        response = await hass.services.async_call(
            "weather",
            "get_forecasts",
            {"entity_id": entity_id, "type": mode},
            blocking=True,
            return_response=True,
        )
    except Exception:
        _LOGGER.exception("Failed to call weather.get_forecasts for %s", entity_id)
        return []

    if not response or not isinstance(response, dict):
        return []

    payload = response.get(entity_id)
    if not isinstance(payload, dict):
        return []

    raw_forecast = payload.get("forecast")
    if not isinstance(raw_forecast, list):
        return []

    # Resolve the units reported on the source entity once -- forecast rows
    # rarely carry their own ``temperature_unit`` / ``wind_speed_unit``.
    state = hass.states.get(entity_id)
    entity_unit: str | None = None
    entity_wind_unit: str | None = None
    entity_precip_unit: str | None = None
    if state is not None:
        attr_unit = state.attributes.get("temperature_unit")
        if isinstance(attr_unit, str) and attr_unit.strip():
            entity_unit = attr_unit
        attr_wind_unit = state.attributes.get("wind_speed_unit")
        if isinstance(attr_wind_unit, str) and attr_wind_unit.strip():
            entity_wind_unit = attr_wind_unit
        attr_precip_unit = state.attributes.get("precipitation_unit")
        if isinstance(attr_precip_unit, str) and attr_precip_unit.strip():
            entity_precip_unit = attr_precip_unit

    # Entity's own temperature_unit attribute wins — it knows what unit its
    # forecast frames use. The fallback_unit (from coordinator config) is only
    # used when the entity doesn't declare a unit at all.
    effective_unit = entity_unit or fallback_unit

    sliced = raw_forecast[:days]
    out: list[ForecastDay] = []
    for raw in sliced:
        if not isinstance(raw, dict):
            continue
        normalized = _normalize(
            raw,
            fallback_unit=effective_unit,
            fallback_wind_unit=entity_wind_unit,
            fallback_precip_unit=entity_precip_unit,
            daily=mode == "daily",
        )
        if normalized is not None:
            out.append(normalized)
    return out


def today_from_hourly(hourly: list[ForecastDay], today: date) -> ForecastDay | None:
    """Collapse today's remaining hourly slots into one daily row.

    Used when a provider's daily forecast stops including today before the
    day is over, so today is still judged on its forecast: precipitation is
    summed, the condition is the worst hour (by ``BAD_CONDITION_SEVERITY``,
    else the first hour's), the temperature range spans every hour and wind
    is the strongest hour.
    When no slot falls on ``today`` but one is after it (late at night the
    provider's hourly forecast starts at the next local midnight; stale slots
    before ``today`` are ignored), nothing is
    forecast for the rest of today: a dry, empty row keeps today in the
    window, so the horizon does not slide a day forward before midnight.
    Returns ``None`` when no hourly slot is on or after ``today``.
    """
    hours = [h for h in hourly if h.date == today]
    if not hours:
        if any(h.date > today for h in hourly):
            return ForecastDay(
                date=today,
                condition=None,
                precipitation_mm=0.0,
                temp_min_c=None,
                temp_max_c=None,
                wind_speed_kmh=None,
                raw={"source": "hourly", "hours": 0},
            )
        return None
    precips = [h.precipitation_mm for h in hours if h.precipitation_mm is not None]
    worst = max(hours, key=lambda h: BAD_CONDITION_SEVERITY.get(h.condition or "", 0.0))
    if BAD_CONDITION_SEVERITY.get(worst.condition or "", 0.0) == 0.0:
        worst = hours[0]
    lows = [t for h in hours for t in (h.temp_min_c, h.temp_max_c) if t is not None]
    highs = [h.temp_max_c for h in hours if h.temp_max_c is not None] or lows
    winds = [h.wind_speed_kmh for h in hours if h.wind_speed_kmh is not None]
    return ForecastDay(
        date=today,
        condition=worst.condition,
        precipitation_mm=round(sum(precips), 2) if precips else None,
        temp_min_c=min(lows) if lows else None,
        temp_max_c=max(highs) if highs else None,
        wind_speed_kmh=max(winds) if winds else None,
        raw={"source": "hourly", "hours": len(hours)},
    )


def _normalize(
    raw: dict[str, Any],
    fallback_unit: str | None = None,
    fallback_wind_unit: str | None = None,
    fallback_precip_unit: str | None = None,
    daily: bool = False,
) -> ForecastDay | None:
    """Convert a provider-specific forecast entry to a ``ForecastDay``.

    Any exception or unparseable date returns ``None`` so the caller can
    skip the entry without aborting the whole forecast. ``fallback_unit`` and
    ``fallback_wind_unit`` / ``fallback_precip_unit`` supply the temperature /
    wind-speed / precipitation unit when the entry itself does not carry its
    own. ``daily`` enables the midnight-UTC calendar-date rule in
    :func:`_parse_time`.
    """
    try:
        time_value = _resolve_key(raw, TIME_KEYS)
        fc_date = _parse_time(time_value, daily=daily)
        if fc_date is None:
            return None
        start = None if daily else _parse_start(time_value)

        condition = raw.get("condition")
        if condition is not None and not isinstance(condition, str):
            condition = str(condition)

        precip_mm = _to_mm(
            _resolve_key(raw, PRECIP_KEYS),
            raw.get("precipitation_unit") or fallback_precip_unit,
        )

        unit = raw.get("temperature_unit") or fallback_unit
        tmin_raw = _resolve_key(raw, TMIN_KEYS)
        tmax_raw = _resolve_key(raw, TMAX_KEYS)
        tmin_c = _to_celsius(tmin_raw, unit)
        tmax_c = _to_celsius(tmax_raw, unit)

        wind_raw = _resolve_key(raw, WIND_KEYS)
        wind_kmh = _to_kmh(wind_raw, raw.get("wind_speed_unit") or fallback_wind_unit)

        return ForecastDay(
            date=fc_date,
            condition=condition,
            precipitation_mm=precip_mm,
            temp_min_c=tmin_c,
            temp_max_c=tmax_c,
            wind_speed_kmh=wind_kmh,
            raw=dict(raw),
            start=start,
        )
    except Exception:
        _LOGGER.debug("Failed to normalize forecast entry: %r", raw, exc_info=True)
        return None


def _to_celsius(value: Any, unit: Any) -> float | None:
    """Convert ``value`` from ``unit`` to °C using HA's ``TemperatureConverter``.

    Accepts °C / °F / K (and common aliases). Returns ``None`` for missing or
    unparseable values so callers can rely on a clean ``float | None`` shape.
    """
    if value is None:
        return None
    try:
        numeric = float(value)
    except (TypeError, ValueError):
        return None

    target = UnitOfTemperature.CELSIUS
    if unit is None:
        return numeric

    if isinstance(unit, str):
        mapped = _TEMP_UNIT_MAP.get(unit) or _TEMP_UNIT_MAP.get(unit.strip())
        if mapped is None:
            mapped = _TEMP_UNIT_MAP.get(unit.strip().lower())
        if mapped is None:
            # Unknown unit — fall back to the raw numeric value.
            return numeric
        source = mapped
    else:
        return numeric

    if source == target:
        return numeric
    try:
        return TemperatureConverter.convert(numeric, source, target)
    except Exception:
        _LOGGER.debug(
            "TemperatureConverter failed for value=%r unit=%r",
            value,
            unit,
            exc_info=True,
        )
        return None


def _to_mm(value: Any, unit: Any) -> float | None:
    """Convert a precipitation ``value`` from ``unit`` (mm / cm / in) to mm.

    Missing or unrecognised units fall back to the raw numeric value
    (assume mm), mirroring :func:`_to_kmh`.
    """
    if value is None:
        return None
    try:
        numeric = float(value)
    except (TypeError, ValueError):
        return None
    if not isinstance(unit, str) or unit.strip() not in DistanceConverter.VALID_UNITS:
        return numeric
    return DistanceConverter.convert(numeric, unit.strip(), "mm")


# Map common HA / provider wind-speed unit strings to ``UnitOfSpeed``.
_SPEED_UNIT_MAP: dict[str, str] = {
    "km/h": UnitOfSpeed.KILOMETERS_PER_HOUR,
    "kmh": UnitOfSpeed.KILOMETERS_PER_HOUR,
    "kph": UnitOfSpeed.KILOMETERS_PER_HOUR,
    UnitOfSpeed.KILOMETERS_PER_HOUR: UnitOfSpeed.KILOMETERS_PER_HOUR,
    "m/s": UnitOfSpeed.METERS_PER_SECOND,
    "mps": UnitOfSpeed.METERS_PER_SECOND,
    UnitOfSpeed.METERS_PER_SECOND: UnitOfSpeed.METERS_PER_SECOND,
    "mph": UnitOfSpeed.MILES_PER_HOUR,
    UnitOfSpeed.MILES_PER_HOUR: UnitOfSpeed.MILES_PER_HOUR,
    "kn": UnitOfSpeed.KNOTS,
    "kt": UnitOfSpeed.KNOTS,
    "knot": UnitOfSpeed.KNOTS,
    "knots": UnitOfSpeed.KNOTS,
    UnitOfSpeed.KNOTS: UnitOfSpeed.KNOTS,
}


def _to_kmh(value: Any, unit: Any) -> float | None:
    """Convert a wind speed ``value`` from ``unit`` to km/h.

    Mirrors :func:`_to_celsius`: returns ``None`` for missing/unparseable
    values, and falls back to the raw numeric value when the unit is missing
    or unrecognised (so an unknown unit degrades to "assume km/h" rather than
    dropping the reading).
    """
    if value is None:
        return None
    try:
        numeric = float(value)
    except (TypeError, ValueError):
        return None

    target = UnitOfSpeed.KILOMETERS_PER_HOUR
    if not isinstance(unit, str):
        return numeric
    mapped = (
        _SPEED_UNIT_MAP.get(unit)
        or _SPEED_UNIT_MAP.get(unit.strip())
        or _SPEED_UNIT_MAP.get(unit.strip().lower())
        # Any other HA-native speed unit (Beaufort, ft/s, m/min, ...).
        or (unit.strip() if unit.strip() in SpeedConverter.VALID_UNITS else None)
    )
    if mapped is None or mapped == target:
        return numeric
    try:
        return SpeedConverter.convert(numeric, mapped, target)
    except Exception:
        _LOGGER.debug("SpeedConverter failed for value=%r unit=%r", value, unit, exc_info=True)
        return None


def _resolve_key(d: dict[str, Any], keys: tuple[str, ...]) -> Any:
    """Return the first non-``None`` value in ``d`` for any key in ``keys``."""
    if not isinstance(d, dict):
        return None
    for key in keys:
        if key in d:
            value = d[key]
            if value is not None and value != "null":
                return value
    return None


def _to_local_date(value: datetime, daily: bool) -> date:
    """Return the HA-local calendar date of ``value``.

    Daily rows stamped exactly ``00:00`` UTC (e.g. Open-Meteo) denote a
    calendar date, not an instant: converting them to local time would move
    them one day back in negative-offset zones, so their date is kept as-is.
    """
    if daily and value.utcoffset() == timedelta(0) and value.time() == time(0):
        return value.date()
    return dt_util.as_local(value).date()


def _parse_start(value: Any) -> datetime | None:
    """Parse an hourly slot timestamp into an aware HA-local ``datetime``.

    Same inputs as :func:`_parse_time`; date-only values and failures give
    ``None``. A naive value is assumed already local (HA convention).
    """
    if isinstance(value, datetime):
        return dt_util.as_local(value)
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        secs = float(value) / 1000 if abs(float(value)) >= 1e11 else float(value)
        try:
            return dt_util.as_local(datetime.fromtimestamp(secs, tz=UTC))
        except (OverflowError, OSError, ValueError):
            return None
    if isinstance(value, str) and "T" in value:
        text = value.strip()
        if text.endswith("Z"):
            text = text[:-1] + "+00:00"
        try:
            return dt_util.as_local(datetime.fromisoformat(text))
        except ValueError:
            return None
    return None


def _parse_time(value: Any, daily: bool = False) -> date | None:
    """Parse a forecast timestamp into a ``date``.

    Accepts:
    - ISO-8601 strings (``"2026-06-11"``, ``"2026-06-11T12:00:00+00:00"``);
    - integer / float epoch milliseconds;
    - ``datetime`` instances (``date`` extracted).

    Returns ``None`` for unsupported types or parse failures.
    """
    if value is None:
        return None
    if isinstance(value, datetime):
        # Normalize to HA-local before taking the date: the coordinator's
        # stale-day filter compares against the local date, so an aware
        # timestamp in another tz (or UTC) must be converted, not read as-is.
        # A naive datetime is assumed already local (HA convention).
        return _to_local_date(value, daily)
    if isinstance(value, date):
        return value
    if isinstance(value, bool):  # bool is an int subclass; reject early
        return None
    if isinstance(value, (int, float)):
        try:
            secs = float(value)
            # Heuristic: epoch values with magnitude >= 1e11 are milliseconds
            # (year ~5138 in seconds — never a real forecast date), so scale
            # them down; smaller values are already seconds. Fixes epoch-seconds
            # timestamps previously misread 1000x into the future.
            if abs(secs) >= 1e11:
                secs /= 1000
            # Epoch is a UTC instant; convert to local before taking the date
            # so it matches the coordinator's local-date filter.
            return _to_local_date(datetime.fromtimestamp(secs, tz=UTC), daily)
        except (OverflowError, OSError, ValueError):
            return None
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return None
        # ``fromisoformat`` accepts trailing ``Z`` only on Python 3.11+; be safe.
        if text.endswith("Z"):
            text = text[:-1] + "+00:00"
        try:
            parsed = datetime.fromisoformat(text)
        except ValueError:
            try:
                return date.fromisoformat(text)
            except ValueError:
                return None
        # Normalize to local before taking the date: aware → convert, naive →
        # assume local (HA convention). A date-only string like "2026-06-11"
        # parses here as naive midnight, so as_local leaves its date unchanged;
        # the date.fromisoformat fallback above only catches strings datetime
        # cannot parse at all.
        return _to_local_date(parsed, daily)
    return None
