"""Shared :class:`DeviceInfo` helper for the WashWise integration.

All platforms (binary_sensor, sensor, button) anchor their entities to the same
device entry by passing identical ``DeviceInfo`` payloads. Centralising the
construction here prevents drift in ``model`` / ``entry_type`` / ``manufacturer``
between platforms — Home Assistant merges device records by ``identifiers`` and
the last-registered platform wins, so divergent payloads produce flaky UI.
"""

from __future__ import annotations

from collections.abc import Iterable

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import entity_registry as er
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.entity import Entity

from .const import CATEGORY_PRESETS, CONF_CATEGORY, DEFAULT_CATEGORY, DOMAIN


def device_info(entry: ConfigEntry) -> DeviceInfo:
    """Return the canonical :class:`DeviceInfo` for ``entry``.

    The device name is always prefixed with ``"WashWise "`` so the entities
    HA generates from ``has_entity_name=True`` slugify to ``washwise_<title>``.
    Without the prefix the user-supplied title (``"Kia XCeed"``) would
    collide with entities from other integrations of the same device.
    """
    raw_name = entry.title or entry.data.get("name") or "WashWise"
    name = raw_name if raw_name.lower().startswith("washwise") else f"WashWise {raw_name}"
    category = entry.data.get(CONF_CATEGORY, DEFAULT_CATEGORY)
    return DeviceInfo(
        identifiers={(DOMAIN, entry.entry_id)},
        name=name,
        manufacturer="WashWise",
        model=category,
        entry_type=DeviceEntryType.SERVICE,
    )


def preset_icon(entry: ConfigEntry) -> str:
    """Return the category preset's icon (car fallback for unknown categories)."""
    category = entry.data.get(CONF_CATEGORY, DEFAULT_CATEGORY)
    preset = CATEGORY_PRESETS.get(category, CATEGORY_PRESETS[DEFAULT_CATEGORY])
    return str(preset["icon"])


@callback
def async_prune_entities(
    hass: HomeAssistant, entry: ConfigEntry, domain: str, entities: Iterable[Entity]
) -> None:
    """Remove this entry's ``domain`` registry entries a platform no longer provides.

    Per-day sensors depend on the forecast horizon and the irrigation entities on
    the category, so shrinking the horizon or changing category would otherwise
    leave orphaned, permanently unavailable registry entries. Call right before
    ``async_add_entities`` with the full entity set the platform is about to add.
    """
    keep = {entity.unique_id for entity in entities}
    registry = er.async_get(hass)
    for reg in er.async_entries_for_config_entry(registry, entry.entry_id):
        if reg.domain == domain and reg.unique_id not in keep:
            registry.async_remove(reg.entity_id)


__all__ = ["async_prune_entities", "device_info", "preset_icon"]
