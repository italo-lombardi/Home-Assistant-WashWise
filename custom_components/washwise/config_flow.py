"""Config flow for the WashWise integration."""

from __future__ import annotations

import logging
from typing import Any

import voluptuous as vol
from homeassistant.config_entries import (
    SOURCE_RECONFIGURE,
    ConfigEntry,
    ConfigFlow,
    ConfigFlowResult,
    OptionsFlowWithReload,
)
from homeassistant.core import callback
from homeassistant.helpers import selector

from .const import (
    BAD_CONDITIONS,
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
    CONF_NAME,
    CONF_PRECIP_THRESHOLD,
    CONF_PRECIP_WEIGHT,
    CONF_RAIN_GAUGE_ENTITY,
    CONF_RAIN_GAUGE_THRESHOLD_MM,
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
    TEMPERATURE_UNIT_OPTIONS,
)

_LOGGER = logging.getLogger(__name__)


def _category_label(category: str) -> str:
    """Return a friendly fallback label for a category."""
    return category.replace("_", " ").title()


def _weather_entity_selector() -> selector.EntitySelector:
    """Build the (multi, ordered) weather entity selector."""
    return selector.EntitySelector(selector.EntitySelectorConfig(multiple=True, domain="weather"))


def _category_selector() -> selector.SelectSelector:
    """Build the category dropdown selector."""
    return selector.SelectSelector(
        selector.SelectSelectorConfig(
            options=list(CATEGORY_PRESETS.keys()),
            mode=selector.SelectSelectorMode.DROPDOWN,
            translation_key="category",
        )
    )


def _forecast_type_selector() -> selector.SelectSelector:
    """Build the forecast-type selector."""
    return selector.SelectSelector(
        selector.SelectSelectorConfig(
            options=["daily", "hourly"],
            mode=selector.SelectSelectorMode.DROPDOWN,
            translation_key="forecast_type",
        )
    )


def _bad_conditions_selector() -> selector.SelectSelector:
    """Build the bad-conditions multi-select."""
    return selector.SelectSelector(
        selector.SelectSelectorConfig(
            options=list(BAD_CONDITIONS),
            multiple=True,
            translation_key="bad_condition",
        )
    )


def _temperature_unit_selector() -> selector.SelectSelector:
    """Build the temperature-unit override dropdown.

    Default ``auto`` reads the unit from the source weather entity (or falls
    back to HA's system unit). The explicit options force a specific unit
    when a provider's ``temperature_unit`` attribute is wrong or missing.
    """
    return selector.SelectSelector(
        selector.SelectSelectorConfig(
            options=list(TEMPERATURE_UNIT_OPTIONS),
            mode=selector.SelectSelectorMode.DROPDOWN,
            translation_key="temperature_unit",
        )
    )


def _device_name_key(title: str) -> str:
    """Case-folded device name derived from an entry title.

    Mirrors :func:`device.device_info`: the device (and so every entity_id)
    is named ``"WashWise <title>"`` unless the title already starts with
    "washwise". Two entries are duplicates when these keys match, including
    unnamed entries (which fall back to the category label) and
    ``"Car"`` vs ``"WashWise Car"``.
    """
    raw = title.strip()
    return (raw if raw.casefold().startswith("washwise") else f"WashWise {raw}").casefold()


def _taken_device_names(hass, exclude_entry_id: str | None = None) -> set[str]:
    """Device-name keys of every other WashWise entry."""
    return {
        _device_name_key(entry.title or entry.data.get(CONF_NAME) or "WashWise")
        for entry in hass.config_entries.async_entries(DOMAIN)
        if entry.entry_id != exclude_entry_id
    }


# Option keys that reconfigure owns authoritatively. On every reconfigure
# save these are wiped from entry.options so the freshly-submitted
# entry.data values cannot be shadowed via _pick / OR-gate lookups in
# the coordinator. Covers the customize_thresholds gate plus every
# threshold/scoring/conditions/irrigation override the user can set
# through the options menu.
_RECONFIGURE_STRIPPED_OPTION_KEYS: tuple[str, ...] = (
    CONF_CUSTOMIZE_THRESHOLDS,
    CONF_DAYS,
    CONF_PRECIP_THRESHOLD,
    CONF_FREEZE_CHECK,
    CONF_FORECAST_TYPE,
    CONF_BAD_CONDITIONS,
    CONF_PRECIP_WEIGHT,
    CONF_FREEZE_WEIGHT,
    CONF_CONDITION_WEIGHT,
    CONF_WIND_THRESHOLD,
    CONF_RAIN_GAUGE_ENTITY,
    CONF_RAIN_GAUGE_THRESHOLD_MM,
    CONF_IRRIGATION_SWITCH_ENTITY,
    # NOTE: CONF_SHOULD_WASH_MIN_DAYS is deliberately NOT stripped. Unlike the
    # keys above (preset-shadowing thresholds that must fall back to the
    # category preset when customize is off), the should_wash gate is an
    # independent setting the coordinator reads unconditionally and has no
    # category preset. Stripping it on a non-customize reconfigure silently
    # reset a user's "wait N days" gate to 0 (gate disabled) on an unrelated
    # edit such as a rename, so it is preserved across reconfigure.
)


class WashWiseConfigFlow(ConfigFlow, domain=DOMAIN):
    """Handle a config flow for WashWise."""

    VERSION = 1

    def __init__(self) -> None:
        """Initialise the config flow."""
        self._data: dict[str, Any] = {}
        # Set when the reconfigure form submitted should_wash_min_days: the new
        # value lives in entry.data, so a stale options copy must not shadow it.
        self._min_days_submitted: bool = False

    def _reconfigure_saved(self, category: str) -> dict[str, Any]:
        """Saved entry values (data + options) to pre-fill a reconfigure step.

        Empty for a fresh setup, and when the category was changed in this
        reconfigure (the old category's overrides must not carry over).
        """
        if self.source != SOURCE_RECONFIGURE:
            return {}
        entry = self._get_reconfigure_entry()
        if entry.data.get(CONF_CATEGORY, DEFAULT_CATEGORY) != category:
            return {}
        return {**entry.data, **entry.options}

    def _reconfigure_options_without_weather(self, entry: ConfigEntry) -> dict[str, Any]:
        """Strip a stale ``weather_entities`` from options on reconfigure.

        Reconfigure writes the new provider list to ``entry.data``. Since
        the coordinator now merges options over data via ``_weather_ids``,
        a stale ``options[CONF_WEATHER_ENTITIES]`` left over from an
        earlier options-flow reorder would silently shadow the
        reconfigure value. Drop just that one key; preserve every other
        saved option (thresholds, scoring, advanced, irrigation).
        """
        options = entry.options or {}
        if CONF_WEATHER_ENTITIES not in options:
            return dict(options)
        return {k: v for k, v in options.items() if k != CONF_WEATHER_ENTITIES}

    def _reconfigure_clean_options(self, entry: ConfigEntry) -> dict[str, Any]:
        """Return the cleaned options dict for a reconfigure save.

        Always strips ``CONF_WEATHER_ENTITIES`` (reconfigure's new list
        lives in entry.data — see :meth:`_reconfigure_options_without_weather`).

        Always strips every key in :data:`_RECONFIGURE_STRIPPED_OPTION_KEYS`
        — the customize gate plus every threshold/scoring/conditions/
        irrigation override the user can set through the options menu.
        Reconfigure is the authoritative path: it re-asks for those
        values when relevant or doesn't need them otherwise. Either way
        ``entry.data`` carries the fresh truth post-reconfigure, so any
        leftover options key would only serve to shadow it via the
        OR-gate in :meth:`WashWiseCoordinator._resolve_thresholds` or
        the options-first ``_pick`` lookup. Symmetric strip closes both
        the ``customize=False`` and ``customize=True`` shadow bugs and
        the analogous irrigation reconfigure shadow.
        """
        cleaned = self._reconfigure_options_without_weather(entry)
        for key in _RECONFIGURE_STRIPPED_OPTION_KEYS:
            cleaned.pop(key, None)
        if self._min_days_submitted:
            cleaned.pop(CONF_SHOULD_WASH_MIN_DAYS, None)
        return cleaned

    # ---------------------------------------------------------------- user

    @staticmethod
    def _seed_default_wind(data: dict[str, Any], category: str) -> None:
        """Seed the category's default wind blocker into ``data`` in place.

        Called on the non-customize create path and the non-customize reconfigure
        path (neither shows the user a wind field). The preset carries a
        per-category default (``wind_threshold_kmh``); invert categories omit it.
        Writing it to ``entry.data`` makes new entries — and non-customize
        reconfigures of new-era entries — ship with the default. Pre-existing
        entries that never stored the key stay disabled: the coordinator reads
        the stored value, never the preset, so the default is not applied
        retroactively. An existing value is overwritten with the current
        category's default (category may have changed on reconfigure).
        """
        preset = CATEGORY_PRESETS.get(category, CATEGORY_PRESETS[DEFAULT_CATEGORY])
        default = preset.get("wind_threshold_kmh")
        if default is not None:
            data[CONF_WIND_THRESHOLD] = float(default)

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Step 1: weather sources, name, category, customise toggle."""
        errors: dict[str, str] = {}

        if user_input is not None:
            weather_entities = user_input.get(CONF_WEATHER_ENTITIES) or []
            name = (user_input.get(CONF_NAME) or "").strip()
            category = user_input.get(CONF_CATEGORY, DEFAULT_CATEGORY)

            if not weather_entities:
                errors[CONF_WEATHER_ENTITIES] = "no_weather_entity"
            elif _device_name_key(name or _category_label(category)) in _taken_device_names(
                self.hass
            ):
                errors[CONF_NAME] = "duplicate_name"
            else:
                self._data = {
                    CONF_WEATHER_ENTITIES: weather_entities,
                    CONF_NAME: name,
                    CONF_CATEGORY: category,
                    CONF_SHOULD_WASH_MIN_DAYS: int(
                        user_input.get(CONF_SHOULD_WASH_MIN_DAYS, DEFAULT_SHOULD_WASH_MIN_DAYS)
                    ),
                    CONF_CUSTOMIZE_THRESHOLDS: bool(
                        user_input.get(CONF_CUSTOMIZE_THRESHOLDS, False)
                    ),
                }
                if self._data[CONF_CUSTOMIZE_THRESHOLDS]:
                    return await self.async_step_thresholds()

                if category == "garden_irrigation":
                    return await self.async_step_irrigation()

                # Non-customize create: seed the per-category default wind
                # blocker into entry.data so new entries ship with it. Only when
                # the preset defines one (invert categories omit it). Existing
                # entries are untouched (coordinator reads stored value only).
                self._seed_default_wind(self._data, category)
                title = name or _category_label(category)
                return self.async_create_entry(title=title, data=self._data)

        data_schema = vol.Schema(
            {
                vol.Required(CONF_WEATHER_ENTITIES): _weather_entity_selector(),
                vol.Optional(CONF_NAME, default=""): selector.TextSelector(
                    selector.TextSelectorConfig()
                ),
                vol.Optional(CONF_CATEGORY, default=DEFAULT_CATEGORY): _category_selector(),
                vol.Optional(
                    CONF_SHOULD_WASH_MIN_DAYS, default=DEFAULT_SHOULD_WASH_MIN_DAYS
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=0,
                        max=365,
                        step=1,
                        mode=selector.NumberSelectorMode.BOX,
                        unit_of_measurement="days",
                    )
                ),
                vol.Optional(CONF_CUSTOMIZE_THRESHOLDS, default=False): selector.BooleanSelector(),
            }
        )

        return self.async_show_form(
            step_id="user",
            data_schema=data_schema,
            errors=errors,
        )

    # --------------------------------------------------------- thresholds

    async def async_step_thresholds(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Step 2 (optional): customise thresholds + scoring."""
        category = self._data.get(CONF_CATEGORY, DEFAULT_CATEGORY)
        preset = CATEGORY_PRESETS.get(category, CATEGORY_PRESETS[DEFAULT_CATEGORY])
        # On reconfigure the form shows the entry's saved values (data + options),
        # not the category preset, so a rename-only reconfigure keeps customizations.
        saved = self._reconfigure_saved(category)

        if user_input is not None:
            self._data.update(user_input)
            # Blank wind field means "disabled": voluptuous omits the key, so
            # a stale value already in _data (reconfigure of an entry that had
            # wind set) would otherwise survive. Store None explicitly, like
            # the options flow does.
            if CONF_WIND_THRESHOLD not in user_input:
                self._data[CONF_WIND_THRESHOLD] = None
            if category == "garden_irrigation":
                return await self.async_step_irrigation()
            title = (self._data.get(CONF_NAME) or "").strip() or _category_label(category)
            if self.source == SOURCE_RECONFIGURE:
                entry = self._get_reconfigure_entry()
                return self.async_update_reload_and_abort(
                    entry,
                    title=title,
                    data=self._data,
                    options=self._reconfigure_clean_options(entry),
                    reason="reconfigure_successful",
                )
            return self.async_create_entry(title=title, data=self._data)

        data_schema = vol.Schema(
            {
                vol.Required(
                    CONF_FORECAST_TYPE,
                    default=saved.get(
                        CONF_FORECAST_TYPE, preset.get("forecast_type", DEFAULT_FORECAST_TYPE)
                    ),
                ): _forecast_type_selector(),
                vol.Required(
                    CONF_DAYS, default=saved.get(CONF_DAYS, preset["days"])
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=0,
                        max=7,
                        step=1,
                        mode=selector.NumberSelectorMode.BOX,
                        unit_of_measurement="slots",
                    )
                ),
                vol.Required(
                    CONF_PRECIP_THRESHOLD,
                    default=saved.get(CONF_PRECIP_THRESHOLD, preset["precip_threshold_mm"]),
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=0,
                        max=50,
                        step=0.1,
                        mode=selector.NumberSelectorMode.BOX,
                        unit_of_measurement="mm",
                    )
                ),
                vol.Required(
                    CONF_FREEZE_CHECK, default=saved.get(CONF_FREEZE_CHECK, preset["freeze_check"])
                ): selector.BooleanSelector(),
                # suggested_value preserves a previously-set wind threshold on
                # reconfigure while still letting the user clear it to disable.
                # Otherwise suggest the category preset default (never the
                # create-time seed in self._data: after a category change it
                # still holds the OLD category's wind).
                vol.Optional(
                    CONF_WIND_THRESHOLD,
                    # Same-category reconfigure shows the effective saved value:
                    # the coordinator treats a missing key like None (disabled),
                    # so neither may resurrect the preset default. Fresh setup
                    # and category change (``saved`` empty) suggest the preset.
                    description={
                        "suggested_value": saved.get(CONF_WIND_THRESHOLD)
                        if saved
                        else preset.get("wind_threshold_kmh")
                    },
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=0,
                        max=200,
                        step=1,
                        mode=selector.NumberSelectorMode.BOX,
                        unit_of_measurement="km/h",
                    )
                ),
                vol.Required(
                    CONF_BAD_CONDITIONS,
                    default=saved.get(CONF_BAD_CONDITIONS, list(BAD_CONDITIONS)),
                ): _bad_conditions_selector(),
                vol.Required(
                    CONF_PRECIP_WEIGHT,
                    default=saved.get(CONF_PRECIP_WEIGHT, DEFAULT_PRECIP_WEIGHT),
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=0,
                        max=100,
                        step=1,
                        mode=selector.NumberSelectorMode.SLIDER,
                        unit_of_measurement="%",
                    )
                ),
                vol.Required(
                    CONF_FREEZE_WEIGHT,
                    default=saved.get(CONF_FREEZE_WEIGHT, DEFAULT_FREEZE_WEIGHT),
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=0,
                        max=100,
                        step=1,
                        mode=selector.NumberSelectorMode.SLIDER,
                        unit_of_measurement="%",
                    )
                ),
                vol.Required(
                    CONF_CONDITION_WEIGHT,
                    default=saved.get(CONF_CONDITION_WEIGHT, DEFAULT_CONDITION_WEIGHT),
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=0,
                        max=100,
                        step=1,
                        mode=selector.NumberSelectorMode.SLIDER,
                        unit_of_measurement="%",
                    )
                ),
            }
        )

        return self.async_show_form(step_id="thresholds", data_schema=data_schema)

    # ------------------------------------------------------ irrigation setup

    async def async_step_irrigation(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Step for garden_irrigation: configure rain gauge + switch entities."""
        category = self._data.get(CONF_CATEGORY, DEFAULT_CATEGORY)
        # Reconfigure pre-fills from the saved entry (the keys were already
        # stripped from self._data on the non-customize path).
        saved = self._reconfigure_saved(category)

        if user_input is not None:
            self._data.update(user_input)
            # A blank optional entity field is omitted by voluptuous; drop any
            # stale value so clearing the gauge/switch on reconfigure sticks.
            for key in (CONF_RAIN_GAUGE_ENTITY, CONF_IRRIGATION_SWITCH_ENTITY):
                if key not in user_input:
                    self._data.pop(key, None)
            title = (self._data.get(CONF_NAME) or "").strip() or _category_label(category)
            if self.source == SOURCE_RECONFIGURE:
                entry = self._get_reconfigure_entry()
                return self.async_update_reload_and_abort(
                    entry,
                    title=title,
                    data=self._data,
                    options=self._reconfigure_clean_options(entry),
                    reason="reconfigure_successful",
                )
            return self.async_create_entry(title=title, data=self._data)

        data_schema = vol.Schema(
            {
                vol.Optional(
                    CONF_RAIN_GAUGE_ENTITY,
                    description={"suggested_value": saved.get(CONF_RAIN_GAUGE_ENTITY)},
                ): selector.EntitySelector(
                    selector.EntitySelectorConfig(domain=["sensor", "input_number"])
                ),
                vol.Optional(
                    CONF_RAIN_GAUGE_THRESHOLD_MM,
                    default=saved.get(
                        CONF_RAIN_GAUGE_THRESHOLD_MM, DEFAULT_RAIN_GAUGE_THRESHOLD_MM
                    ),
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=0,
                        max=200,
                        step=0.5,
                        mode=selector.NumberSelectorMode.BOX,
                        unit_of_measurement="mm",
                    )
                ),
                vol.Optional(
                    CONF_IRRIGATION_SWITCH_ENTITY,
                    description={"suggested_value": saved.get(CONF_IRRIGATION_SWITCH_ENTITY)},
                ): selector.EntitySelector(
                    selector.EntitySelectorConfig(domain=["switch", "input_boolean", "automation"])
                ),
            }
        )

        return self.async_show_form(step_id="irrigation", data_schema=data_schema)

    # -------------------------------------------------------- reconfigure

    async def async_step_reconfigure(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Reconfigure an existing entry — same fields as the user step."""
        errors: dict[str, str] = {}
        entry = self._get_reconfigure_entry()
        current = {**entry.data, **entry.options}

        if user_input is not None:
            weather_entities = user_input.get(CONF_WEATHER_ENTITIES) or []
            name = (user_input.get(CONF_NAME) or "").strip()
            category = user_input.get(CONF_CATEGORY, DEFAULT_CATEGORY)

            if not weather_entities:
                errors[CONF_WEATHER_ENTITIES] = "no_weather_entity"
            else:
                # Duplicate-name check ignores the entry being reconfigured, and
                # is skipped when the name is unchanged so an entry that already
                # collides (allowed before the check existed) stays editable.
                new_key = _device_name_key(name or _category_label(category))
                if new_key != _device_name_key(entry.title) and new_key in _taken_device_names(
                    self.hass, entry.entry_id
                ):
                    errors[CONF_NAME] = "duplicate_name"
                else:
                    new_data = {
                        **entry.data,
                        CONF_WEATHER_ENTITIES: weather_entities,
                        CONF_NAME: name,
                        CONF_CATEGORY: category,
                        CONF_CUSTOMIZE_THRESHOLDS: bool(
                            user_input.get(CONF_CUSTOMIZE_THRESHOLDS, False)
                        ),
                    }
                    # should_wash_min_days is pre-filled via suggested_value (not
                    # a schema default), so an omitted field means "unchanged" —
                    # only overwrite when the user actually submitted it, leaving
                    # the inherited entry.data value otherwise (preserve on rename).
                    if CONF_SHOULD_WASH_MIN_DAYS in user_input:
                        new_data[CONF_SHOULD_WASH_MIN_DAYS] = int(
                            user_input[CONF_SHOULD_WASH_MIN_DAYS]
                        )
                        self._min_days_submitted = True
                    # Strip stale threshold keys when customize is off so coordinator
                    # falls through to the category preset. Safe to run before the
                    # customize/irrigation branches: customize=True will overwrite with
                    # fresh form values; garden_irrigation step does the same.
                    if not new_data[CONF_CUSTOMIZE_THRESHOLDS]:
                        # Re-seed the per-category wind default only when the
                        # entry's EFFECTIVE wind is currently set — i.e. a new-era
                        # entry that still wants the blocker. Read the merged
                        # data+options view, not raw data: the create-time seed
                        # lives in data, but an Options→Thresholds "clear" writes
                        # None to options only, leaving the stale seed in data. A
                        # raw-data check would therefore re-enable a blocker the
                        # user explicitly cleared on an unrelated rename. The
                        # effective view is None when cleared (→ stays off) and
                        # absent for pre-release entries (→ stays off); only a
                        # genuinely-active default re-seeds (picking up the new
                        # category if it changed).
                        had_wind = current.get(CONF_WIND_THRESHOLD) is not None
                        # Inverted categories never store a wind value (their
                        # preset has none), so leaving one for a normal category
                        # must seed the new default like a fresh entry would.
                        old_preset = CATEGORY_PRESETS.get(
                            entry.data.get(CONF_CATEGORY, DEFAULT_CATEGORY), {}
                        )
                        had_wind = had_wind or bool(old_preset.get("invert"))
                        for key in _RECONFIGURE_STRIPPED_OPTION_KEYS:
                            if key != CONF_CUSTOMIZE_THRESHOLDS:
                                new_data.pop(key, None)
                        if had_wind:
                            self._seed_default_wind(new_data, category)
                    title = name or _category_label(category)
                    if new_data[CONF_CUSTOMIZE_THRESHOLDS]:
                        self._data = new_data
                        return await self.async_step_thresholds()
                    if category == "garden_irrigation":
                        self._data = new_data
                        return await self.async_step_irrigation()
                    return self.async_update_reload_and_abort(
                        entry,
                        title=title,
                        data=new_data,
                        options=self._reconfigure_clean_options(entry),
                        reason="reconfigure_successful",
                    )

        data_schema = vol.Schema(
            {
                vol.Required(
                    CONF_WEATHER_ENTITIES,
                    default=current.get(CONF_WEATHER_ENTITIES, []),
                ): _weather_entity_selector(),
                vol.Optional(CONF_NAME, default=current.get(CONF_NAME, "")): selector.TextSelector(
                    selector.TextSelectorConfig()
                ),
                vol.Optional(
                    CONF_CATEGORY,
                    default=current.get(CONF_CATEGORY, DEFAULT_CATEGORY),
                ): _category_selector(),
                vol.Optional(
                    CONF_SHOULD_WASH_MIN_DAYS,
                    description={
                        "suggested_value": current.get(
                            CONF_SHOULD_WASH_MIN_DAYS, DEFAULT_SHOULD_WASH_MIN_DAYS
                        )
                    },
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=0,
                        max=365,
                        step=1,
                        mode=selector.NumberSelectorMode.BOX,
                        unit_of_measurement="days",
                    )
                ),
                vol.Optional(
                    CONF_CUSTOMIZE_THRESHOLDS,
                    default=current.get(CONF_CUSTOMIZE_THRESHOLDS, False),
                ): selector.BooleanSelector(),
            }
        )

        return self.async_show_form(
            step_id="reconfigure",
            data_schema=data_schema,
            errors=errors,
        )

    # ---------------------------------------------------- options factory

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> WashWiseOptionsFlow:
        """Return the options flow handler."""
        return WashWiseOptionsFlow()


class WashWiseOptionsFlow(OptionsFlowWithReload):
    """Handle the options flow for a WashWise config entry."""

    # ---------------------------------------------------------------- helpers

    def _current(self) -> dict[str, Any]:
        """Merged view of entry data + saved options."""
        return {**self.config_entry.data, **self.config_entry.options}

    def _save(self, updates: dict[str, Any]) -> ConfigFlowResult:
        """Persist a partial options update and finish this step."""
        merged = {**self.config_entry.options, **updates}
        return self.async_create_entry(title="", data=merged)

    # -------------------------------------------------------------------- init

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Top-level menu — pick which group of options to edit."""
        current = self._current()
        category = current.get(CONF_CATEGORY, DEFAULT_CATEGORY)
        menu_options = [
            "providers",
            "thresholds",
            "scoring",
            "conditions",
            "advanced",
        ]
        if category == "garden_irrigation":
            menu_options.append("irrigation")
        return self.async_show_menu(
            step_id="init",
            menu_options=menu_options,
        )

    # --------------------------------------------------------------- providers

    async def async_step_providers(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Edit the ordered list of weather providers."""
        errors: dict[str, str] = {}
        current = self._current()

        if user_input is not None:
            weather_entities = user_input.get(CONF_WEATHER_ENTITIES) or []
            if not weather_entities:
                errors[CONF_WEATHER_ENTITIES] = "no_weather_entity"
            else:
                return self._save({CONF_WEATHER_ENTITIES: weather_entities})

        data_schema = vol.Schema(
            {
                vol.Required(
                    CONF_WEATHER_ENTITIES,
                    default=current.get(CONF_WEATHER_ENTITIES, []),
                ): _weather_entity_selector(),
            }
        )

        return self.async_show_form(
            step_id="providers",
            data_schema=data_schema,
            errors=errors,
        )

    # -------------------------------------------------------------- thresholds

    async def async_step_thresholds(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Edit the thresholds (forecast horizon, precipitation, freeze)."""
        current = self._current()
        category = current.get(CONF_CATEGORY, DEFAULT_CATEGORY)
        preset = CATEGORY_PRESETS.get(category, CATEGORY_PRESETS[DEFAULT_CATEGORY])

        if user_input is not None:
            updates = {**user_input, CONF_CUSTOMIZE_THRESHOLDS: True}
            # A blank wind field means "disable the wind blocker". voluptuous
            # omits the key entirely when the optional NumberSelector is left
            # empty, and the _save merge would otherwise preserve a previously
            # saved value — so clear it explicitly here.
            if CONF_WIND_THRESHOLD not in user_input:
                updates[CONF_WIND_THRESHOLD] = None
            return self._save(updates)

        data_schema = vol.Schema(
            {
                vol.Required(
                    CONF_FORECAST_TYPE,
                    default=current.get(
                        CONF_FORECAST_TYPE, preset.get("forecast_type", DEFAULT_FORECAST_TYPE)
                    ),
                ): _forecast_type_selector(),
                vol.Required(
                    CONF_DAYS,
                    default=current.get(CONF_DAYS, preset["days"]),
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=0,
                        max=7,
                        step=1,
                        mode=selector.NumberSelectorMode.BOX,
                        unit_of_measurement="slots",
                    )
                ),
                vol.Optional(
                    CONF_SHOULD_WASH_MIN_DAYS,
                    default=current.get(CONF_SHOULD_WASH_MIN_DAYS, DEFAULT_SHOULD_WASH_MIN_DAYS),
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=0,
                        max=365,
                        step=1,
                        mode=selector.NumberSelectorMode.BOX,
                        unit_of_measurement="days",
                    )
                ),
                vol.Required(
                    CONF_PRECIP_THRESHOLD,
                    default=current.get(CONF_PRECIP_THRESHOLD, preset["precip_threshold_mm"]),
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=0,
                        max=50,
                        step=0.1,
                        mode=selector.NumberSelectorMode.BOX,
                        unit_of_measurement="mm",
                    )
                ),
                vol.Required(
                    CONF_FREEZE_CHECK,
                    default=current.get(CONF_FREEZE_CHECK, preset["freeze_check"]),
                ): selector.BooleanSelector(),
                # suggested_value (not default) pre-fills the current wind
                # threshold while still allowing the user to clear the box to
                # disable the blocker — a default would be re-injected on a
                # blank submit, making the setting impossible to turn off.
                vol.Optional(
                    CONF_WIND_THRESHOLD,
                    description={"suggested_value": current.get(CONF_WIND_THRESHOLD)},
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=0,
                        max=200,
                        step=1,
                        mode=selector.NumberSelectorMode.BOX,
                        unit_of_measurement="km/h",
                    )
                ),
            }
        )

        return self.async_show_form(step_id="thresholds", data_schema=data_schema)

    # ----------------------------------------------------------------- scoring

    async def async_step_scoring(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Edit the score weights."""
        current = self._current()

        if user_input is not None:
            return self._save({**user_input, CONF_CUSTOMIZE_THRESHOLDS: True})

        data_schema = vol.Schema(
            {
                vol.Required(
                    CONF_PRECIP_WEIGHT,
                    default=current.get(CONF_PRECIP_WEIGHT, DEFAULT_PRECIP_WEIGHT),
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=0,
                        max=100,
                        step=1,
                        mode=selector.NumberSelectorMode.SLIDER,
                        unit_of_measurement="%",
                    )
                ),
                vol.Required(
                    CONF_FREEZE_WEIGHT,
                    default=current.get(CONF_FREEZE_WEIGHT, DEFAULT_FREEZE_WEIGHT),
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=0,
                        max=100,
                        step=1,
                        mode=selector.NumberSelectorMode.SLIDER,
                        unit_of_measurement="%",
                    )
                ),
                vol.Required(
                    CONF_CONDITION_WEIGHT,
                    default=current.get(CONF_CONDITION_WEIGHT, DEFAULT_CONDITION_WEIGHT),
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=0,
                        max=100,
                        step=1,
                        mode=selector.NumberSelectorMode.SLIDER,
                        unit_of_measurement="%",
                    )
                ),
            }
        )

        return self.async_show_form(step_id="scoring", data_schema=data_schema)

    # -------------------------------------------------------------- conditions

    async def async_step_conditions(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Edit the set of weather condition codes that block washing."""
        current = self._current()

        if user_input is not None:
            return self._save({**user_input, CONF_CUSTOMIZE_THRESHOLDS: True})

        data_schema = vol.Schema(
            {
                vol.Required(
                    CONF_BAD_CONDITIONS,
                    default=current.get(CONF_BAD_CONDITIONS, list(BAD_CONDITIONS)),
                ): _bad_conditions_selector(),
            }
        )

        return self.async_show_form(step_id="conditions", data_schema=data_schema)

    # ---------------------------------------------------------------- advanced

    async def async_step_advanced(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Edit advanced runtime options (snooze defaults, temperature unit)."""
        current = self._current()

        if user_input is not None:
            return self._save(user_input)

        data_schema = vol.Schema(
            {
                vol.Required(
                    "snooze_default_hours",
                    default=current.get("snooze_default_hours", 24),
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=1,
                        max=720,
                        step=1,
                        mode=selector.NumberSelectorMode.BOX,
                        unit_of_measurement="hours",
                    )
                ),
                vol.Required(
                    CONF_TEMPERATURE_UNIT,
                    default=current.get(CONF_TEMPERATURE_UNIT, DEFAULT_TEMPERATURE_UNIT),
                ): _temperature_unit_selector(),
            }
        )

        return self.async_show_form(step_id="advanced", data_schema=data_schema)

    # --------------------------------------------------------------- irrigation

    async def async_step_irrigation(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Edit irrigation-specific options (rain gauge entity, threshold, switch)."""
        current = self._current()

        if user_input is not None:
            # A blank optional entity field is omitted by voluptuous. Write an
            # explicit None so it overrides the value still stored in entry.data
            # (the coordinator reads options first, key-by-key). Never for the
            # threshold: it always has a value.
            updates = dict(user_input)
            for key in (CONF_RAIN_GAUGE_ENTITY, CONF_IRRIGATION_SWITCH_ENTITY):
                if key not in user_input:
                    updates[key] = None
            return self._save(updates)

        # suggested_value (not default) pre-fills the saved entity while still
        # letting the user clear the field.
        gauge_key = vol.Optional(
            CONF_RAIN_GAUGE_ENTITY,
            description={"suggested_value": current.get(CONF_RAIN_GAUGE_ENTITY)},
        )
        switch_key = vol.Optional(
            CONF_IRRIGATION_SWITCH_ENTITY,
            description={"suggested_value": current.get(CONF_IRRIGATION_SWITCH_ENTITY)},
        )

        data_schema = vol.Schema(
            {
                gauge_key: selector.EntitySelector(
                    selector.EntitySelectorConfig(domain=["sensor", "input_number"])
                ),
                vol.Optional(
                    CONF_RAIN_GAUGE_THRESHOLD_MM,
                    default=current.get(
                        CONF_RAIN_GAUGE_THRESHOLD_MM, DEFAULT_RAIN_GAUGE_THRESHOLD_MM
                    ),
                ): selector.NumberSelector(
                    selector.NumberSelectorConfig(
                        min=0,
                        max=200,
                        step=0.5,
                        mode=selector.NumberSelectorMode.BOX,
                        unit_of_measurement="mm",
                    )
                ),
                switch_key: selector.EntitySelector(
                    selector.EntitySelectorConfig(domain=["switch", "input_boolean", "automation"])
                ),
            }
        )

        return self.async_show_form(step_id="irrigation", data_schema=data_schema)
