"""Services for WashWise."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any

import voluptuous as vol
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers import entity_registry as er
from homeassistant.util import dt as dt_util

from .const import CONF_IRRIGATION_SWITCH_ENTITY, DOMAIN
from .coordinator import WashWiseCoordinator

SERVICE_MARK_WASHED = "mark_washed"
SERVICE_SNOOZE = "snooze"
SERVICE_CLEAR_SNOOZE = "clear_snooze"
SERVICE_SET_IRRIGATION_SWITCH = "set_irrigation_switch"

ATTR_ENTRY_ID = "entry_id"
ATTR_ENTITY_ID = "entity_id"
ATTR_TIMESTAMP = "timestamp"
ATTR_HOURS = "hours"
ATTR_STATE = "state"

_SERVICES_REGISTERED_FLAG = "_services_registered"

# Each service targets a WashWise instance by ``entry_id``. The Lovelace card,
# however, only reliably knows the entity_id it was configured with — the
# frontend ``hass.entities`` registry (which carries config_entry_id) is not
# always populated for a custom card, so the card cannot depend on resolving the
# entry itself. Accept ``entity_id`` as an alternative target and resolve the
# owning entry server-side from the entity registry. ``vol.Exclusive`` forbids
# supplying BOTH; it permits neither, so the "one is required" half is enforced
# at runtime by ``_resolve_entry_id`` (raises if both are absent).
_TARGET = vol.Schema(
    {
        vol.Exclusive(ATTR_ENTRY_ID, "target"): cv.string,
        # HA passes ``target: {entity_id: x}`` as a one-element list; accept
        # that and a plain string, then unwrap to the single id.
        vol.Exclusive(ATTR_ENTITY_ID, "target"): vol.All(
            cv.entity_ids, vol.Length(min=1, max=1), lambda ids: ids[0]
        ),
    }
)

MARK_WASHED_SCHEMA = _TARGET.extend(
    {
        vol.Optional(ATTR_TIMESTAMP): cv.datetime,
    }
)

SNOOZE_SCHEMA = _TARGET.extend(
    {
        vol.Optional(ATTR_HOURS): vol.All(vol.Coerce(int), vol.Range(min=1, max=720)),
    }
)

CLEAR_SNOOZE_SCHEMA = _TARGET.extend({})

SET_IRRIGATION_SWITCH_SCHEMA = _TARGET.extend(
    {
        vol.Required(ATTR_STATE): vol.In(["on", "off"]),
    }
)


def _resolve_entry_id(hass: HomeAssistant, call: ServiceCall) -> str:
    """Return the target entry_id, resolving from entity_id when needed."""
    entry_id = call.data.get(ATTR_ENTRY_ID)
    if entry_id:
        return entry_id
    entity_id = call.data.get(ATTR_ENTITY_ID)
    if not entity_id:
        raise HomeAssistantError("Provide either 'entry_id' or 'entity_id'.")
    entity = er.async_get(hass).async_get(entity_id)
    if entity is None or entity.config_entry_id is None:
        raise HomeAssistantError(f"Entity '{entity_id}' is not a registered WashWise entity.")
    return entity.config_entry_id


def _resolve_coordinator(hass: HomeAssistant, call: ServiceCall) -> WashWiseCoordinator:
    entry_id = _resolve_entry_id(hass, call)
    domain_data = hass.data.get(DOMAIN, {})
    coord = domain_data.get(entry_id)
    if not isinstance(coord, WashWiseCoordinator):
        raise HomeAssistantError(f"No WashWise instance found for entry_id '{entry_id}'.")
    return coord


def _entry_value(coord: WashWiseCoordinator, key: str) -> Any:
    """Options-first by key: an option explicitly cleared to None wins over data."""
    options = coord.entry.options or {}
    return options[key] if key in options else coord.entry.data.get(key)


async def _handle_mark_washed(hass: HomeAssistant, call: ServiceCall) -> None:
    timestamp: datetime | None = call.data.get(ATTR_TIMESTAMP)
    if timestamp is not None:
        # The UI datetime selector sends a naive local time: as_utc reads a
        # naive value in HA's configured zone, not as UTC.
        timestamp = dt_util.as_utc(timestamp)
        # A small allowance for clock skew; a real future date would stay the
        # newest log entry and pin last_washed until it passes.
        if timestamp > dt_util.utcnow() + timedelta(minutes=5):
            raise ServiceValidationError(
                translation_domain=DOMAIN, translation_key="timestamp_in_future"
            )
    await _resolve_coordinator(hass, call).async_mark_washed(timestamp)


async def _handle_snooze(hass: HomeAssistant, call: ServiceCall) -> None:
    coord = _resolve_coordinator(hass, call)
    hours: int | None = call.data.get(ATTR_HOURS)
    if hours is None:
        hours = int(_entry_value(coord, "snooze_default_hours") or 24)
    await coord.async_snooze(timedelta(hours=hours))


async def _handle_clear_snooze(hass: HomeAssistant, call: ServiceCall) -> None:
    await _resolve_coordinator(hass, call).async_clear_snooze()


async def _handle_set_irrigation_switch(hass: HomeAssistant, call: ServiceCall) -> None:
    """Manually override the irrigation switch state.

    Note: this override is transient. The coordinator's automatic suppression
    logic (_async_handle_irrigation) re-evaluates on every gauge or weather
    state change and will override the manual state if suppression conditions
    are (or are not) met. Use this service for one-off manual adjustments, not
    as a persistent lock.
    """
    coord = _resolve_coordinator(hass, call)
    state: str = call.data[ATTR_STATE]
    switch_entity: str | None = _entry_value(coord, CONF_IRRIGATION_SWITCH_ENTITY)
    if not switch_entity:
        raise HomeAssistantError(
            "No irrigation switch entity configured for this WashWise instance."
        )
    if "." not in switch_entity:
        raise HomeAssistantError(
            f"Invalid irrigation switch entity ID '{switch_entity}'"
            " — expected 'domain.object_id' format."
        )
    domain, _ = switch_entity.split(".", 1)
    service = "turn_on" if state == "on" else "turn_off"
    await hass.services.async_call(domain, service, {"entity_id": switch_entity}, blocking=True)


async def async_register_services(hass: HomeAssistant) -> None:
    domain_data = hass.data.setdefault(DOMAIN, {})
    if domain_data.get(_SERVICES_REGISTERED_FLAG):
        return

    async def mark_washed(call: ServiceCall) -> None:
        await _handle_mark_washed(hass, call)

    async def snooze(call: ServiceCall) -> None:
        await _handle_snooze(hass, call)

    async def clear_snooze(call: ServiceCall) -> None:
        await _handle_clear_snooze(hass, call)

    async def set_irrigation_switch(call: ServiceCall) -> None:
        await _handle_set_irrigation_switch(hass, call)

    hass.services.async_register(
        DOMAIN, SERVICE_MARK_WASHED, mark_washed, schema=MARK_WASHED_SCHEMA
    )
    hass.services.async_register(DOMAIN, SERVICE_SNOOZE, snooze, schema=SNOOZE_SCHEMA)
    hass.services.async_register(
        DOMAIN, SERVICE_CLEAR_SNOOZE, clear_snooze, schema=CLEAR_SNOOZE_SCHEMA
    )
    hass.services.async_register(
        DOMAIN,
        SERVICE_SET_IRRIGATION_SWITCH,
        set_irrigation_switch,
        schema=SET_IRRIGATION_SWITCH_SCHEMA,
    )

    domain_data[_SERVICES_REGISTERED_FLAG] = True


__all__ = [
    "SERVICE_CLEAR_SNOOZE",
    "SERVICE_MARK_WASHED",
    "SERVICE_SET_IRRIGATION_SWITCH",
    "SERVICE_SNOOZE",
    "async_register_services",
]
