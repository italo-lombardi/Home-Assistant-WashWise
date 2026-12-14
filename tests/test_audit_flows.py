"""Regression tests for the audit batch touching config/options flows and entity setup.

One test per behaviour. Findings are referenced as F-NNN in the docstrings.
"""

from __future__ import annotations

from typing import Any
from unittest.mock import AsyncMock, patch

import voluptuous as vol
from homeassistant.core import HomeAssistant
from homeassistant.data_entry_flow import FlowResultType
from homeassistant.helpers import entity_registry as er
from pytest_homeassistant.common import MockConfigEntry

from custom_components.washwise.const import (
    CATEGORY_PRESETS,
    CONF_BAD_CONDITIONS,
    CONF_CATEGORY,
    CONF_CONDITION_WEIGHT,
    CONF_CUSTOMIZE_THRESHOLDS,
    CONF_DAYS,
    CONF_FORECAST_TYPE,
    CONF_FREEZE_CHECK,
    CONF_IRRIGATION_SWITCH_ENTITY,
    CONF_NAME,
    CONF_PRECIP_THRESHOLD,
    CONF_PRECIP_WEIGHT,
    CONF_RAIN_GAUGE_ENTITY,
    CONF_RAIN_GAUGE_THRESHOLD_MM,
    CONF_SHOULD_WASH_MIN_DAYS,
    CONF_WEATHER_ENTITIES,
    CONF_WIND_THRESHOLD,
    DOMAIN,
)
from custom_components.washwise.coordinator import WashWiseCoordinator
from custom_components.washwise.device import async_prune_entities, preset_icon


def _defaults(schema) -> dict[str, Any]:
    """Defaults of every schema field that has one."""
    out: dict[str, Any] = {}
    for marker in schema.schema:
        if marker.default is not vol.UNDEFINED:
            out[str(marker)] = marker.default()
    return out


def _suggested(schema) -> dict[str, Any]:
    """``suggested_value`` of every schema field."""
    return {str(m): (m.description or {}).get("suggested_value") for m in schema.schema}


def _entry(**kw: Any) -> MockConfigEntry:
    data = {
        CONF_NAME: "Test Wash",
        CONF_WEATHER_ENTITIES: ["weather.home"],
        CONF_CATEGORY: "car",
        CONF_CUSTOMIZE_THRESHOLDS: False,
    }
    data.update(kw.pop("data", {}))
    return MockConfigEntry(
        version=1,
        domain=DOMAIN,
        title=kw.pop("title", data[CONF_NAME] or "Car"),
        data=data,
        options=kw.pop("options", {}),
        entry_id=kw.pop("entry_id", "audit_entry"),
        unique_id=kw.pop("unique_id", None),
    )


async def _reconfigure(hass: HomeAssistant, entry: MockConfigEntry, user_input: dict[str, Any]):
    result = await entry.start_reconfigure_flow(hass)
    return result, await hass.config_entries.flow.async_configure(result["flow_id"], user_input)


_PATCH_SETUP = patch("custom_components.washwise.async_setup_entry", return_value=True)
_PATCH_UNLOAD = patch("custom_components.washwise.async_unload_entry", return_value=True)
# Full platform setup without a live weather provider: skip the first refresh and card install.
_PATCH_FIRST_REFRESH = patch.object(
    WashWiseCoordinator, "async_config_entry_first_refresh", new_callable=AsyncMock
)
_PATCH_CARD = patch("custom_components.washwise._async_install_card", new_callable=AsyncMock)


# ---------------------------------------------------------------------------
# F-003 reconfigure keeps saved customizations
# ---------------------------------------------------------------------------


async def test_reconfigure_customized_entry_prefills_saved_values(hass: HomeAssistant) -> None:
    """F-003: the thresholds step shows data+options values, wind cleared stays cleared."""
    entry = _entry(
        data={
            CONF_CUSTOMIZE_THRESHOLDS: True,
            CONF_DAYS: 4,
            CONF_WIND_THRESHOLD: 35.0,
        },
        options={
            CONF_DAYS: 6,
            CONF_PRECIP_WEIGHT: 80,
            CONF_BAD_CONDITIONS: ["rainy"],
            CONF_FORECAST_TYPE: "hourly",
            CONF_WIND_THRESHOLD: None,
        },
    )
    entry.add_to_hass(hass)
    with _PATCH_SETUP, _PATCH_UNLOAD:
        _, result = await _reconfigure(
            hass,
            entry,
            {
                CONF_WEATHER_ENTITIES: ["weather.home"],
                CONF_NAME: "Renamed",
                CONF_CATEGORY: "car",
                CONF_CUSTOMIZE_THRESHOLDS: True,
            },
        )
        assert result["step_id"] == "thresholds"
        defaults = _defaults(result["data_schema"])
        assert defaults[CONF_DAYS] == 6  # options beat data
        assert defaults[CONF_PRECIP_WEIGHT] == 80
        assert defaults[CONF_BAD_CONDITIONS] == ["rainy"]
        assert defaults[CONF_FORECAST_TYPE] == "hourly"
        assert _suggested(result["data_schema"])[CONF_WIND_THRESHOLD] is None

        # Submitting the pre-filled form (a pure rename) keeps every value.
        result = await hass.config_entries.flow.async_configure(result["flow_id"], defaults)
        await hass.async_block_till_done()

    assert result["type"] == FlowResultType.ABORT
    assert entry.data[CONF_DAYS] == 6
    assert entry.data[CONF_PRECIP_WEIGHT] == 80
    assert entry.data.get(CONF_WIND_THRESHOLD) is None
    assert CONF_DAYS not in entry.options


async def test_create_blank_wind_stays_disabled_after_rename_reconfigure(
    hass: HomeAssistant,
) -> None:
    """Wind left blank at customize-create is stored None and a rename keeps it off."""
    with _PATCH_SETUP, _PATCH_UNLOAD:
        result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
        result = await hass.config_entries.flow.async_configure(
            result["flow_id"],
            {
                CONF_WEATHER_ENTITIES: ["weather.home"],
                CONF_NAME: "No Wind",
                CONF_CATEGORY: "custom",
                CONF_CUSTOMIZE_THRESHOLDS: True,
            },
        )
        assert result["step_id"] == "thresholds"
        # Fresh setup suggests the preset wind; the user clears it.
        assert (
            _suggested(result["data_schema"])[CONF_WIND_THRESHOLD]
            == (CATEGORY_PRESETS["custom"]["wind_threshold_kmh"])
        )
        form = {
            k: v for k, v in _defaults(result["data_schema"]).items() if k != CONF_WIND_THRESHOLD
        }
        result = await hass.config_entries.flow.async_configure(result["flow_id"], form)
        assert result["type"] == FlowResultType.CREATE_ENTRY
        entry = result["result"]
        assert CONF_WIND_THRESHOLD in entry.data
        assert entry.data[CONF_WIND_THRESHOLD] is None

        result = await hass.config_entries.flow.async_init(
            DOMAIN, context={"source": "reconfigure", "entry_id": entry.entry_id}
        )
        result = await hass.config_entries.flow.async_configure(
            result["flow_id"],
            {
                CONF_WEATHER_ENTITIES: ["weather.home"],
                CONF_NAME: "No Wind Renamed",
                CONF_CATEGORY: "custom",
                CONF_CUSTOMIZE_THRESHOLDS: True,
            },
        )
        assert _suggested(result["data_schema"])[CONF_WIND_THRESHOLD] is None
        form = {
            k: v for k, v in _defaults(result["data_schema"]).items() if k != CONF_WIND_THRESHOLD
        }
        result = await hass.config_entries.flow.async_configure(result["flow_id"], form)
        await hass.async_block_till_done()

    assert result["type"] == FlowResultType.ABORT
    assert entry.data[CONF_WIND_THRESHOLD] is None


async def test_reconfigure_legacy_entry_without_wind_key_suggests_disabled(
    hass: HomeAssistant,
) -> None:
    """No stored wind key means wind off, so reconfigure must not suggest the preset."""
    entry = _entry(data={CONF_CUSTOMIZE_THRESHOLDS: True, CONF_DAYS: 3})
    assert CONF_WIND_THRESHOLD not in entry.data
    entry.add_to_hass(hass)
    with _PATCH_SETUP, _PATCH_UNLOAD:
        _, result = await _reconfigure(
            hass,
            entry,
            {
                CONF_WEATHER_ENTITIES: ["weather.home"],
                CONF_NAME: "Car",
                CONF_CATEGORY: "car",
                CONF_CUSTOMIZE_THRESHOLDS: True,
            },
        )
    assert result["step_id"] == "thresholds"
    assert _suggested(result["data_schema"])[CONF_WIND_THRESHOLD] is None


async def test_reconfigure_changed_category_uses_new_preset_defaults(hass: HomeAssistant) -> None:
    """F-003: overrides saved for the old category do not carry into the new one."""
    entry = _entry(
        data={
            CONF_CUSTOMIZE_THRESHOLDS: True,
            CONF_DAYS: 6,
            CONF_PRECIP_THRESHOLD: 3.0,
            CONF_WIND_THRESHOLD: 35.0,
        },
    )
    entry.add_to_hass(hass)
    with _PATCH_SETUP, _PATCH_UNLOAD:
        _, result = await _reconfigure(
            hass,
            entry,
            {
                CONF_WEATHER_ENTITIES: ["weather.home"],
                CONF_NAME: "Test Wash",
                CONF_CATEGORY: "windows_house",
                CONF_CUSTOMIZE_THRESHOLDS: True,
            },
        )
    defaults = _defaults(result["data_schema"])
    assert defaults[CONF_DAYS] == CATEGORY_PRESETS["windows_house"]["days"]
    assert (
        defaults[CONF_PRECIP_THRESHOLD] == CATEGORY_PRESETS["windows_house"]["precip_threshold_mm"]
    )
    assert defaults[CONF_FREEZE_CHECK] == CATEGORY_PRESETS["windows_house"]["freeze_check"]
    assert defaults[CONF_CONDITION_WEIGHT] == 30
    assert _suggested(result["data_schema"])[CONF_WIND_THRESHOLD] == 25


# ---------------------------------------------------------------------------
# F-004 options thresholds keep the preset forecast type
# ---------------------------------------------------------------------------


async def test_options_thresholds_default_forecast_type_follows_preset(
    hass: HomeAssistant,
) -> None:
    """F-004: a laundry entry with no saved forecast_type defaults to hourly, not daily."""
    entry = _entry(data={CONF_CATEGORY: "laundry"})
    entry.add_to_hass(hass)
    result = await hass.config_entries.options.async_init(entry.entry_id)
    result = await hass.config_entries.options.async_configure(
        result["flow_id"], {"next_step_id": "thresholds"}
    )
    assert _defaults(result["data_schema"])[CONF_FORECAST_TYPE] == "hourly"


# ---------------------------------------------------------------------------
# F-014 / F-015 irrigation reconfigure + options
# ---------------------------------------------------------------------------


def _garden(**data: Any) -> MockConfigEntry:
    return _entry(
        data={
            CONF_NAME: "Garden",
            CONF_CATEGORY: "garden_irrigation",
            CONF_RAIN_GAUGE_ENTITY: "sensor.rain",
            CONF_RAIN_GAUGE_THRESHOLD_MM: 3.0,
            CONF_IRRIGATION_SWITCH_ENTITY: "switch.valve",
            **data,
        },
        entry_id="garden_entry",
    )


async def test_reconfigure_irrigation_prefills_saved_gauge_and_switch(
    hass: HomeAssistant,
) -> None:
    """F-014: a rename-only reconfigure shows and keeps gauge, threshold and switch."""
    entry = _garden()
    entry.add_to_hass(hass)
    with _PATCH_SETUP, _PATCH_UNLOAD:
        _, result = await _reconfigure(
            hass,
            entry,
            {
                CONF_WEATHER_ENTITIES: ["weather.home"],
                CONF_NAME: "Garden 2",
                CONF_CATEGORY: "garden_irrigation",
                CONF_CUSTOMIZE_THRESHOLDS: False,
            },
        )
        assert result["step_id"] == "irrigation"
        suggested = _suggested(result["data_schema"])
        assert suggested[CONF_RAIN_GAUGE_ENTITY] == "sensor.rain"
        assert suggested[CONF_IRRIGATION_SWITCH_ENTITY] == "switch.valve"
        assert _defaults(result["data_schema"])[CONF_RAIN_GAUGE_THRESHOLD_MM] == 3.0
        result = await hass.config_entries.flow.async_configure(
            result["flow_id"],
            {
                CONF_RAIN_GAUGE_ENTITY: "sensor.rain",
                CONF_RAIN_GAUGE_THRESHOLD_MM: 3.0,
                CONF_IRRIGATION_SWITCH_ENTITY: "switch.valve",
            },
        )
        await hass.async_block_till_done()
    assert result["type"] == FlowResultType.ABORT
    assert entry.data[CONF_RAIN_GAUGE_ENTITY] == "sensor.rain"
    assert entry.data[CONF_RAIN_GAUGE_THRESHOLD_MM] == 3.0


async def test_reconfigure_irrigation_blank_fields_clear_stale_entities(
    hass: HomeAssistant,
) -> None:
    """F-014: leaving the gauge/switch blank on the customize path removes the stale values."""
    entry = _garden(**{CONF_CUSTOMIZE_THRESHOLDS: True})
    entry.add_to_hass(hass)
    with _PATCH_SETUP, _PATCH_UNLOAD:
        _, result = await _reconfigure(
            hass,
            entry,
            {
                CONF_WEATHER_ENTITIES: ["weather.home"],
                CONF_NAME: "Garden",
                CONF_CATEGORY: "garden_irrigation",
                CONF_CUSTOMIZE_THRESHOLDS: True,
            },
        )
        result = await hass.config_entries.flow.async_configure(
            result["flow_id"], _defaults(result["data_schema"])
        )
        assert result["step_id"] == "irrigation"
        result = await hass.config_entries.flow.async_configure(
            result["flow_id"], {CONF_RAIN_GAUGE_THRESHOLD_MM: 3.0}
        )
        await hass.async_block_till_done()
    assert result["type"] == FlowResultType.ABORT
    assert CONF_RAIN_GAUGE_ENTITY not in entry.data
    assert CONF_IRRIGATION_SWITCH_ENTITY not in entry.data


async def test_options_irrigation_can_clear_gauge_and_switch(hass: HomeAssistant) -> None:
    """F-015: blank gauge/switch in Options write an explicit None, the threshold stays."""
    entry = _garden()
    entry.add_to_hass(hass)
    result = await hass.config_entries.options.async_init(entry.entry_id)
    result = await hass.config_entries.options.async_configure(
        result["flow_id"], {"next_step_id": "irrigation"}
    )
    result = await hass.config_entries.options.async_configure(
        result["flow_id"], {CONF_RAIN_GAUGE_THRESHOLD_MM: 4.0}
    )
    assert result["type"] == FlowResultType.CREATE_ENTRY
    assert entry.options[CONF_RAIN_GAUGE_ENTITY] is None
    assert entry.options[CONF_IRRIGATION_SWITCH_ENTITY] is None
    assert entry.options[CONF_RAIN_GAUGE_THRESHOLD_MM] == 4.0


async def test_options_irrigation_keeps_submitted_gauge(hass: HomeAssistant) -> None:
    """F-015: an entity that is still submitted is saved as-is, only blank ones become None."""
    entry = _garden()
    entry.add_to_hass(hass)
    result = await hass.config_entries.options.async_init(entry.entry_id)
    result = await hass.config_entries.options.async_configure(
        result["flow_id"], {"next_step_id": "irrigation"}
    )
    suggested = _suggested(result["data_schema"])
    assert suggested[CONF_RAIN_GAUGE_ENTITY] == "sensor.rain"
    assert suggested[CONF_IRRIGATION_SWITCH_ENTITY] == "switch.valve"
    await hass.config_entries.options.async_configure(
        result["flow_id"],
        {CONF_RAIN_GAUGE_ENTITY: "sensor.rain2", CONF_RAIN_GAUGE_THRESHOLD_MM: 3.0},
    )
    assert entry.options[CONF_RAIN_GAUGE_ENTITY] == "sensor.rain2"
    assert entry.options[CONF_IRRIGATION_SWITCH_ENTITY] is None


# ---------------------------------------------------------------------------
# F-024 reconfigure min_days beats a stale options value
# ---------------------------------------------------------------------------


async def test_reconfigure_min_days_overrides_stale_option(hass: HomeAssistant) -> None:
    """F-024: a value submitted in reconfigure wins over options[should_wash_min_days]."""
    entry = _entry(options={CONF_SHOULD_WASH_MIN_DAYS: 5})
    entry.add_to_hass(hass)
    with _PATCH_SETUP, _PATCH_UNLOAD:
        _, result = await _reconfigure(
            hass,
            entry,
            {
                CONF_WEATHER_ENTITIES: ["weather.home"],
                CONF_NAME: "Test Wash",
                CONF_CATEGORY: "car",
                CONF_SHOULD_WASH_MIN_DAYS: 2,
                CONF_CUSTOMIZE_THRESHOLDS: False,
            },
        )
        await hass.async_block_till_done()
    assert result["type"] == FlowResultType.ABORT
    assert CONF_SHOULD_WASH_MIN_DAYS not in entry.options
    assert WashWiseCoordinator(hass, entry)._resolve_should_wash_min_days() == 2


# ---------------------------------------------------------------------------
# F-025 duplicate names
# ---------------------------------------------------------------------------


async def _user_flow(hass: HomeAssistant, user_input: dict[str, Any]):
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": "user"})
    return await hass.config_entries.flow.async_configure(result["flow_id"], user_input)


async def test_user_step_rejects_second_unnamed_entry_of_same_category(
    hass: HomeAssistant,
) -> None:
    """F-025: two blank-name car entries would share a device name, so the second is rejected."""
    _entry(data={CONF_NAME: ""}, title="Car", entry_id="first").add_to_hass(hass)
    result = await _user_flow(
        hass,
        {
            CONF_WEATHER_ENTITIES: ["weather.home"],
            CONF_NAME: "",
            CONF_CATEGORY: "car",
            CONF_CUSTOMIZE_THRESHOLDS: False,
        },
    )
    assert result["errors"] == {CONF_NAME: "duplicate_name"}


async def test_reconfigure_keeps_already_colliding_entry_editable(hass: HomeAssistant) -> None:
    """Two unnamed car entries (allowed before v0.3.4) can still be reconfigured unrenamed."""
    _entry(data={CONF_NAME: ""}, title="Car", entry_id="first").add_to_hass(hass)
    second = _entry(data={CONF_NAME: ""}, title="Car", entry_id="second")
    second.add_to_hass(hass)
    with _PATCH_SETUP, _PATCH_UNLOAD:
        _, result = await _reconfigure(
            hass,
            second,
            {
                CONF_WEATHER_ENTITIES: ["weather.other"],
                CONF_NAME: "",
                CONF_CATEGORY: "car",
                CONF_CUSTOMIZE_THRESHOLDS: False,
            },
        )
    assert result["type"] == "abort"
    assert result["reason"] == "reconfigure_successful"


async def test_user_step_rejects_washwise_prefixed_duplicate(hass: HomeAssistant) -> None:
    """F-025: 'Car' and 'WashWise Car' resolve to the same device name."""
    _entry(data={CONF_NAME: "Car"}, title="Car", entry_id="first").add_to_hass(hass)
    result = await _user_flow(
        hass,
        {
            CONF_WEATHER_ENTITIES: ["weather.home"],
            CONF_NAME: "WashWise Car",
            CONF_CATEGORY: "car",
            CONF_CUSTOMIZE_THRESHOLDS: False,
        },
    )
    assert result["errors"] == {CONF_NAME: "duplicate_name"}


# ---------------------------------------------------------------------------
# F-084 inverted -> normal category reconfigure seeds wind
# ---------------------------------------------------------------------------


async def test_reconfigure_from_inverted_category_seeds_default_wind(
    hass: HomeAssistant,
) -> None:
    """F-084: solar -> car (customize off) gets the car wind default like a fresh entry."""
    entry = _entry(data={CONF_CATEGORY: "solar_panels"})
    entry.add_to_hass(hass)
    assert CONF_WIND_THRESHOLD not in entry.data
    with _PATCH_SETUP, _PATCH_UNLOAD:
        _, result = await _reconfigure(
            hass,
            entry,
            {
                CONF_WEATHER_ENTITIES: ["weather.home"],
                CONF_NAME: "Test Wash",
                CONF_CATEGORY: "car",
                CONF_CUSTOMIZE_THRESHOLDS: False,
            },
        )
        await hass.async_block_till_done()
    assert result["type"] == FlowResultType.ABORT
    assert entry.data[CONF_WIND_THRESHOLD] == float(CATEGORY_PRESETS["car"]["wind_threshold_kmh"])


# ---------------------------------------------------------------------------
# F-036 orphan entity cleanup, F-068 preset icon
# ---------------------------------------------------------------------------


async def test_prune_entities_removes_only_unlisted_entries_of_that_domain(
    hass: HomeAssistant,
) -> None:
    """F-036: entries of the pruned domain not in the new set are removed; others stay."""
    entry = _entry()
    entry.add_to_hass(hass)
    registry = er.async_get(hass)
    for domain, uid in (("sensor", "keep"), ("sensor", "orphan"), ("binary_sensor", "other")):
        registry.async_get_or_create(domain, DOMAIN, uid, config_entry=entry)

    class _E:
        unique_id = "keep"

    async_prune_entities(hass, entry, "sensor", [_E()])

    ids = {e.unique_id for e in er.async_entries_for_config_entry(registry, entry.entry_id)}
    assert ids == {"keep", "other"}


async def test_shrinking_horizon_removes_orphaned_day_entities(hass: HomeAssistant) -> None:
    """F-036: lowering the horizon on reload drops the now-unused day_N entities."""
    hass.states.async_set("weather.home", "sunny", {"temperature": 20})
    entry = _entry(data={CONF_CUSTOMIZE_THRESHOLDS: True, CONF_DAYS: 3})
    entry.add_to_hass(hass)
    with _PATCH_FIRST_REFRESH, _PATCH_CARD:
        assert await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
        registry = er.async_get(hass)

        def uids() -> set[str]:
            return {
                e.unique_id for e in er.async_entries_for_config_entry(registry, entry.entry_id)
            }

        assert f"{entry.entry_id}_day_3_ok" in uids()
        hass.config_entries.async_update_entry(entry, data={**entry.data, CONF_DAYS: 1})
        assert await hass.config_entries.async_reload(entry.entry_id)
        await hass.async_block_till_done()
    assert f"{entry.entry_id}_day_1_ok" in uids()
    assert not any(
        u.endswith(("_day_2_ok", "_day_3_ok", "_day_2_score", "_day_3_score")) for u in uids()
    )


async def test_verdict_entities_use_category_preset_icon(hass: HomeAssistant) -> None:
    """F-068: a laundry entry's verdict entities use the preset icon, not the car-wash one."""
    hass.states.async_set("weather.home", "sunny", {"temperature": 20})
    entry = _entry(data={CONF_CATEGORY: "laundry"})
    entry.add_to_hass(hass)
    with _PATCH_FIRST_REFRESH, _PATCH_CARD:
        assert await hass.config_entries.async_setup(entry.entry_id)
        await hass.async_block_till_done()
    expected = CATEGORY_PRESETS["laundry"]["icon"]
    assert preset_icon(entry) == expected != "mdi:car-wash"
    registry = er.async_get(hass)
    for uid, domain in (
        ("can_wash", "binary_sensor"),
        ("wash_status", "sensor"),
        ("should_wash_status", "sensor"),
        ("last_washed", "sensor"),
    ):
        entity_id = registry.async_get_entity_id(domain, DOMAIN, f"{entry.entry_id}_{uid}")
        assert hass.states.get(entity_id).attributes["icon"] == expected, uid


# Every ``mdi:`` name the package ships, checked against the official MDI
# meta.json (Templarian/MaterialDesign-SVG, 7.4.47). An unknown name renders
# as a blank icon in the frontend, so a new icon must be verified there and
# added here.
_VERIFIED_MDI_ICONS = frozenset(
    {
        "balcony",
        "bicycle",
        "calendar-arrow-left",
        "calendar-arrow-right",
        "calendar-clock",
        "calendar-search",
        "calendar-today",
        "car",
        "car-off",
        "car-wash",
        "check-network-outline",
        "cloud-alert",
        "counter",
        "gauge",
        "information-outline",
        "motorbike",
        "rv-truck",
        "sail-boat",
        "shape-outline",
        "snowflake",
        "solar-panel",
        "sprinkler",
        "sprinkler-variant",
        "swap-horizontal",
        "thermometer-high",
        "thermometer-low",
        "timer-sand",
        "toggle-switch",
        "tshirt-crew",
        "update",
        "water",
        "water-alert",
        "water-check",
        "water-off",
        "water-plus",
        "weather-cloudy-clock",
        "weather-lightning-rainy",
        "weather-partly-cloudy",
        "weather-pouring",
        "window-closed-variant",
    }
)


def test_all_shipped_mdi_icons_exist() -> None:
    """Every shipped mdi: name is on the list verified against MDI (mdi:deck rendered blank)."""
    import re
    from pathlib import Path

    root = Path(__file__).parent.parent / "custom_components" / "washwise"
    used = {
        m
        for f in root.rglob("*")
        if f.suffix in {".py", ".json", ".js", ".yaml"}
        for m in re.findall(r"mdi:([a-z0-9-]+)", f.read_text(encoding="utf-8"))
    }
    assert used, "icon scan found nothing"
    assert used - _VERIFIED_MDI_ICONS == set()
