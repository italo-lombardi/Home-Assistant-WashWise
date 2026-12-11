"""Pure decision algorithm for WashWise.

This module is intentionally free of any Home Assistant imports so the
algorithm can be unit-tested with deterministic inputs and reused from
non-HA contexts (CLI, notebooks, scripts).

The algorithm is documented in ``BEHAVIOR_REFERENCE.md`` section 3. Summary:

1. Walk the next ``thresholds['days']`` forecast entries and check each for
   blocking precipitation, blocking conditions, (optionally) freezing
   temperatures and (optionally) wind above ``wind_threshold_kmh``. The
   freeze check carries the previous day's temperature forward as
   ``temp_check`` (using ``temp_max`` first, then ``temp_min`` for the next
   iteration) so that a transition through 0 °C between two days is caught.
2. If the current weather condition is "bad" (rain, snow, hail, ...), the
   verdict is negative (``bad_current_condition``), or positive
   (``raining_now``) for inverted entries.
3. Inverted logic (solar panels, garden irrigation): blockers become positive
   signals -- forecasted rain means the panels will self-clean / irrigation
   can be skipped, so the verdict is positive when at least one rainy day is
   in the horizon. Wind is disabled when inverted.
4. Score 0..100 is derived from weighted penalties (precip / freeze /
   condition / wind), clamped to the [0, 100] range.

The module deliberately exposes only frozen, JSON-serialisable shapes so
that tests can drive it deterministically -- no randomness, no clocks,
no I/O.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------
#
# These mirror the values that will be re-exported from ``const.py`` once that
# module lands (see plan §5). They are duplicated here so that ``decision.py``
# remains a self-contained pure module: a future refactor can either keep
# them in sync or delete them in favour of importing from ``.const`` -- the
# public API of ``compute`` will not change either way.

BAD_CONDITIONS: tuple[str, ...] = (
    "lightning-rainy",
    "rainy",
    "pouring",
    "snowy",
    "snowy-rainy",
    "hail",
    "exceptional",
)

BAD_CONDITION_SEVERITY: dict[str, float] = {
    "rainy": 0.5,
    "pouring": 1.0,
    "snowy": 0.7,
    "snowy-rainy": 0.8,
    "hail": 1.0,
    "lightning-rainy": 1.0,
    "exceptional": 1.0,
}

# Default weights (sum to 100). Can be overridden via ``thresholds``.
_DEFAULT_PRECIP_WEIGHT = 40.0
_DEFAULT_FREEZE_WEIGHT = 30.0
_DEFAULT_CONDITION_WEIGHT = 30.0
# Wind penalty weight. Only applied when a wind threshold is configured.
_DEFAULT_WIND_WEIGHT = 30.0

# Reason i18n keys (kept as constants so callers / tests can reference them
# without hard-coding strings).
REASON_CLEAR = "clear"
REASON_RAIN = "rain"
REASON_FREEZE = "freeze"
REASON_SNOW = "snow"
REASON_BAD_CONDITION = "bad_condition"
REASON_BAD_CURRENT_CONDITION = "bad_current_condition"
REASON_RAINING_NOW = "raining_now"
REASON_NO_DATA = "no_data"
REASON_WIND = "wind"

_SNOW_CONDITIONS = frozenset({"snowy", "snowy-rainy"})


# ---------------------------------------------------------------------------
# Dataclasses
# ---------------------------------------------------------------------------
#
# These mirror the shapes that will be exported from ``models.py`` (plan §5).
# They are defined inline here so this module has no internal dependencies.


@dataclass(frozen=True, slots=True)
class ForecastDay:
    """A single forecast day, normalised to SI / Celsius."""

    date: date
    condition: str | None
    precipitation_mm: float | None
    temp_min_c: float | None
    temp_max_c: float | None
    wind_speed_kmh: float | None = None
    raw: dict[str, Any] = field(default_factory=dict)
    # Slot start (HA-local, aware) for hourly rows; None for daily rows.
    start: datetime | None = None


@dataclass(frozen=True, slots=True)
class CurrentWeather:
    """Current weather snapshot."""

    condition: str | None
    temperature_c: float | None
    raw: dict[str, Any] = field(default_factory=dict)


@dataclass(frozen=True, slots=True)
class Decision:
    """Result of running ``compute`` on a weather snapshot + forecast."""

    can_wash: bool
    score: int
    reason: str
    days_until_wash: int | None
    blocking_days: list[date]
    forecast_summary: list[dict[str, Any]]
    days_analyzed: int


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------


def compute(
    current: CurrentWeather,
    forecast: list[ForecastDay],
    thresholds: dict[str, Any],
    *,
    invert: bool,
    now: datetime,
) -> Decision:
    """Run the WashWise decision algorithm.

    Parameters
    ----------
    current:
        Current weather snapshot. ``condition`` is checked against
        ``BAD_CONDITIONS`` for the short-circuit step; ``temperature_c`` is
        used as the seed for the freeze-check carry-forward.
    forecast:
        Ordered list of forecast days. The first ``thresholds['days']``
        entries are walked.
    thresholds:
        Algorithm tuning knobs. Recognised keys:

        * ``days`` (int): horizon length. Default ``3``.
        * ``precip_threshold_mm`` (float): rain mm > this is a blocker.
          Default ``0.2``.
        * ``freeze_check`` (bool): enable the freeze blocker. Default
          ``True``.
        * ``bad_conditions`` (Iterable[str] | None): override list of bad
          conditions. ``None``/missing falls back to ``BAD_CONDITIONS``; an
          empty list disables condition blockers.
        * ``precip_weight`` (float): scoring weight. Default ``40``.
        * ``freeze_weight`` (float): scoring weight. Default ``30``.
        * ``condition_weight`` (float): scoring weight. Default ``30``.
        * ``wind_threshold_kmh`` (float | None): wind above this blocks a
          day. ``None``/missing disables the wind blocker.
        * ``wind_weight`` (float): flat penalty per wind-blocked day.
          Default ``30``.
    invert:
        Flip the verdict semantics (solar panels). When ``True``, blockers
        become positive: forecasted rain means "wash" verdict True.
    now:
        Reference timestamp used to compute ``days_until_wash``. Tests pass
        an explicit ``datetime`` so output is fully deterministic.

    Returns
    -------
    Decision
        Frozen result object suitable for direct attribute exposure on the
        coordinator-driven entities.
    """

    horizon: int = int(thresholds.get("days", 3))
    precip_threshold: float = float(thresholds.get("precip_threshold_mm", 0.2))
    freeze_check_enabled: bool = bool(thresholds.get("freeze_check", True))
    bad_conditions_override = thresholds.get("bad_conditions")
    bad_conditions: tuple[str, ...] = (
        tuple(bad_conditions_override) if bad_conditions_override is not None else BAD_CONDITIONS
    )

    precip_weight = float(thresholds.get("precip_weight", _DEFAULT_PRECIP_WEIGHT))
    freeze_weight = float(thresholds.get("freeze_weight", _DEFAULT_FREEZE_WEIGHT))
    condition_weight = float(thresholds.get("condition_weight", _DEFAULT_CONDITION_WEIGHT))
    # Wind is opt-in: a threshold of ``None``/absent disables the blocker and
    # its penalty entirely, so existing entries behave exactly as before.
    # Wind is a plain "bad for washing" blocker and has no coherent meaning in
    # inverted (solar/irrigation) mode — rain is the positive signal there, and
    # a windy day is neither a clean-signal nor a blocker — so it is disabled
    # when ``invert`` is set rather than flipping into a bogus score bonus.
    wind_raw = None if invert else thresholds.get("wind_threshold_kmh")
    wind_threshold: float | None = float(wind_raw) if wind_raw is not None else None
    wind_weight = float(thresholds.get("wind_weight", _DEFAULT_WIND_WEIGHT))

    today: date = now.date()

    walked: list[ForecastDay] = list(forecast[:horizon]) if horizon > 0 else []
    days_analyzed = len(walked)

    # ------------------------------------------------------------------
    # Walk the forecast horizon. Always runs so per-day diagnostic sensors
    # (Day N OK, Day N score, forecast rainfall total, min/max temp, worst
    # condition) keep rendering values even when the current weather short-
    # circuits the verdict below.
    # ------------------------------------------------------------------
    (
        forecast_summary,
        forecast_blocking_days,
        walked_score,
        rainy_days,
        first_blocker_reason,
    ) = _walk_forecast(
        walked,
        current_temperature_c=current.temperature_c,
        precip_threshold=precip_threshold,
        freeze_check_enabled=freeze_check_enabled,
        bad_conditions=bad_conditions,
        precip_weight=precip_weight,
        freeze_weight=freeze_weight,
        condition_weight=condition_weight,
        wind_threshold=wind_threshold,
        wind_weight=wind_weight,
    )
    score_int = round(walked_score)  # already clamped by _walk_forecast

    # ------------------------------------------------------------------
    # Invert short-circuit on current condition: it is raining (or another
    # bad condition) right now, so the surface is being cleaned / watered
    # now. Runs after the walk so the per-day diagnostics stay populated.
    # ------------------------------------------------------------------
    if invert and current.condition is not None and current.condition in bad_conditions:
        return Decision(
            can_wash=True,
            score=100,
            reason=REASON_RAINING_NOW,
            days_until_wash=0,
            blocking_days=[],
            forecast_summary=forecast_summary,
            days_analyzed=days_analyzed,
        )

    # ------------------------------------------------------------------
    # Non-inverted bad-current short-circuit. Verdict is locked to False
    # because it's raining/snowing now — washing is pointless regardless
    # of the forecast. blocking_days is left empty: the per-day blockers
    # are visible via forecast_summary[i]["blocked"], and mixing forecast
    # dates into blocking_days alongside a current-weather reason would be
    # semantically misleading. days_until_wash is still computed so the
    # "Days until possible wash" sensor can show a useful value.
    # ------------------------------------------------------------------
    if current.condition is not None and current.condition in bad_conditions:
        return Decision(
            can_wash=False,
            score=0,
            reason=REASON_BAD_CURRENT_CONDITION,
            days_until_wash=_first_clear_offset(walked, forecast_summary, today),
            blocking_days=[],
            forecast_summary=forecast_summary,
            days_analyzed=days_analyzed,
        )

    # ------------------------------------------------------------------
    # Determine verdict + next wash window.
    # ------------------------------------------------------------------
    if invert:
        # Solar mode: rain expected = clean panels = wash verdict True.
        if rainy_days:
            days_until_wash: int | None = (rainy_days[0] - today).days
            can_wash = True
            # Inverted scoring: invert the score so "lots of rain" = high.
            score_int = 100 - score_int
            reason = first_blocker_reason or REASON_RAIN
            # When inverted, "blocking_days" semantics flip: the rainy days
            # are positive signals, not blockers.
            inverted_blocking_days = list(rainy_days)
            return Decision(
                can_wash=can_wash,
                score=score_int,
                reason=reason,
                days_until_wash=days_until_wash,
                blocking_days=inverted_blocking_days,
                forecast_summary=forecast_summary,
                days_analyzed=days_analyzed,
            )
        # No rain in horizon -> panels stay dirty; invert score for consistency.
        # Zero analyzed days is "no data" only when days were requested: a
        # horizon of 0 means "current conditions only", and the current
        # condition was already checked above.
        return Decision(
            can_wash=False,
            score=100 - score_int,
            reason=REASON_NO_DATA if days_analyzed == 0 and horizon > 0 else REASON_CLEAR,
            days_until_wash=None,
            blocking_days=[],
            forecast_summary=forecast_summary,
            days_analyzed=days_analyzed,
        )

    # Non-inverted mode: find the first non-blocking day.
    days_until_wash = _first_clear_offset(walked, forecast_summary, today)

    # horizon == 0 means "current conditions only" (already checked above).
    can_wash = not forecast_blocking_days and (days_analyzed > 0 or horizon == 0)
    if can_wash:
        reason = REASON_CLEAR
        if horizon == 0:
            # Current conditions only and they are fine: washable today.
            days_until_wash = 0
    elif days_analyzed == 0:
        reason = REASON_NO_DATA
        # No forecast data — do not grant permission; treat as unavailable.
        can_wash = False
    else:
        reason = first_blocker_reason or REASON_BAD_CONDITION

    return Decision(
        can_wash=can_wash,
        score=score_int,
        reason=reason,
        days_until_wash=days_until_wash,
        # Hourly slots share a date; dedupe while keeping order.
        blocking_days=list(dict.fromkeys(forecast_blocking_days)),
        forecast_summary=forecast_summary,
        days_analyzed=days_analyzed,
    )


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _first_clear_offset(
    walked: list[ForecastDay], forecast_summary: list[dict[str, Any]], today: date
) -> int | None:
    """Days from ``today`` to the first unblocked forecast slot, or ``None``.

    Keyed on each slot's own ``blocked`` flag, not on date membership: hourly
    slots share a date, so one blocked hour must not block the whole date.
    """
    for day, summary in zip(walked, forecast_summary, strict=True):
        if not summary["blocked"]:
            return (day.date - today).days
    return None


def _walk_forecast(
    walked: list[ForecastDay],
    *,
    current_temperature_c: float | None,
    precip_threshold: float,
    freeze_check_enabled: bool,
    bad_conditions: tuple[str, ...],
    precip_weight: float,
    freeze_weight: float,
    condition_weight: float,
    wind_threshold: float | None,
    wind_weight: float,
) -> tuple[list[dict[str, Any]], list[date], float, list[date], str | None]:
    """Walk the forecast horizon and build per-day diagnostics.

    Returns ``(forecast_summary, blocking_days, score, rainy_days,
    first_blocker_reason)``. Pulled out of ``compute`` so the bad-current
    short-circuit can still produce a populated ``forecast_summary`` for
    diagnostic sensors instead of an empty list.

    Mirrors plan §2 steps 2-4: precipitation / condition / freeze blockers
    with temperature carry-forward, score penalties accumulated against a
    100.0 baseline.
    """
    forecast_summary: list[dict[str, Any]] = []
    blocking_days: list[date] = []
    rainy_days: list[date] = []
    score = 100.0
    first_blocker_reason: str | None = None

    # Carry-forward temperature seed for freeze check.
    temp_check: float | None = current_temperature_c

    for day in walked:
        day_blockers: list[str] = []

        precip = day.precipitation_mm
        cond = day.condition
        tmin = day.temp_min_c
        tmax = day.temp_max_c
        wind = day.wind_speed_kmh

        # Precipitation blocker.
        if precip is not None and precip > precip_threshold:
            day_blockers.append("precip")

        # Condition blocker.
        if cond is not None and cond in bad_conditions:
            day_blockers.append("condition")

        # Wind blocker (opt-in). Only active when a threshold is configured.
        wind_blocker = wind_threshold is not None and wind is not None and wind > wind_threshold
        if wind_blocker:
            day_blockers.append("wind")

        # Freeze blocker, two cases:
        # * frozen slot: the high stays at or below 0 °C, so water left on
        #   the surface freezes (for hourly rows "high" is the hour's temp);
        # * thaw: the previous checkpoint (current temp, then the previous
        #   slot's high) was below 0 °C and this slot reaches 0 °C or more,
        #   so ice/slush melts back onto the surface.
        # A frosty night with a mild day (low < 0 < high) is not blocked on
        # its own: washing in the afternoon is fine.
        frozen_slot = tmax is not None and tmax <= 0
        thaw = temp_check is not None and (
            (tmin is not None and temp_check < 0 <= tmin)
            or (tmax is not None and temp_check < 0 <= tmax)
        )
        freeze_blocker = freeze_check_enabled and (frozen_slot or thaw)
        if freeze_blocker:
            day_blockers.append("freeze")

        # Update temp_check for the *next* iteration: carry the highest
        # available temperature (prefer tmax) so a day that thawed via tmax
        # does not re-trigger a freeze blocker on the next iteration.
        if tmax is not None:
            temp_check = tmax
        elif tmin is not None:
            temp_check = tmin
        # else: leave temp_check unchanged so we keep the last known value.

        is_blocked = bool(day_blockers)
        if is_blocked:
            blocking_days.append(day.date)
            if first_blocker_reason is None:
                first_blocker_reason = _reason_from_blockers(day_blockers, cond)

        # Track rainy/wet days: the positive signal for invert mode (rain or a
        # wet bad-condition cleans panels / waters the garden). Freeze is NOT a
        # wet signal — a dry sub-zero day must not enable the inverted verdict,
        # so it is deliberately excluded here (it still penalises the score and
        # blocks the non-inverted verdict via day_blockers above).
        if (precip is not None and precip > precip_threshold) or (
            cond is not None and cond in bad_conditions
        ):
            rainy_days.append(day.date)

        # Score penalties (plan §2 step 4).
        day_score_penalty = 0.0
        if precip is not None and precip > 0:
            day_score_penalty += precip_weight * min(1.0, precip / max(0.1, precip_threshold))
        if freeze_blocker:
            day_score_penalty += freeze_weight
        if cond is not None and cond in bad_conditions:
            severity = BAD_CONDITION_SEVERITY.get(cond, 0.5)
            day_score_penalty += condition_weight * severity
        if wind_blocker:
            # Effectively a flat ``wind_weight``: the blocker only fires when
            # wind > threshold, so the ratio is always > 1 and min() caps it.
            assert wind is not None and wind_threshold is not None  # for type-checkers
            day_score_penalty += wind_weight * min(1.0, wind / max(0.1, wind_threshold))
        score -= day_score_penalty

        forecast_summary.append(
            {
                "date": day.date.isoformat() if day.date is not None else None,
                "datetime": day.start.isoformat() if day.start is not None else None,
                "condition": cond,
                "precipitation": precip,
                "temp_min": tmin,
                "temp_max": tmax,
                "wind_speed": wind,
                "blocked": is_blocked,
                "blockers": day_blockers,
                "day_score": max(0, round(100 - day_score_penalty)),
            }
        )

    # Clamp here so callers receive a value in [0.0, 100.0] without needing
    # to remember to do it themselves.
    score = max(0.0, min(100.0, score))
    return forecast_summary, blocking_days, score, rainy_days, first_blocker_reason


def _reason_from_blockers(blockers: list[str], condition: str | None) -> str:
    """Map an ordered list of blocker tags to the canonical i18n reason key."""
    if "freeze" in blockers:
        return REASON_FREEZE
    if condition is not None and condition in _SNOW_CONDITIONS:
        return REASON_SNOW
    if "precip" in blockers:
        return REASON_RAIN
    # Wind outranks the condition-string rain fallthrough: a day blocked only
    # by wind should report "wind", not be masked as "rain" by its condition.
    if "wind" in blockers:
        return REASON_WIND
    if condition == "rainy" or condition == "pouring":
        return REASON_RAIN
    return REASON_BAD_CONDITION


__all__ = [
    "BAD_CONDITIONS",
    "BAD_CONDITION_SEVERITY",
    "REASON_BAD_CONDITION",
    "REASON_BAD_CURRENT_CONDITION",
    "REASON_CLEAR",
    "REASON_FREEZE",
    "REASON_NO_DATA",
    "REASON_RAIN",
    "REASON_RAINING_NOW",
    "REASON_SNOW",
    "REASON_WIND",
    "CurrentWeather",
    "Decision",
    "ForecastDay",
    "compute",
]
