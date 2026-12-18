from datetime import timedelta
import logging

from aiohttp import ClientError
from homeassistant.const import Platform
from homeassistant.exceptions import ConfigEntryAuthFailed, HomeAssistantError
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.update_coordinator import CoordinatorEntity, DataUpdateCoordinator, UpdateFailed

DOMAIN = "babycare"
PLATFORMS = [Platform.SENSOR, Platform.BINARY_SENSOR, Platform.BUTTON]


async def request(hass, config, action="summary", payload=None):
    url = config["url"].rstrip("/") + "/api/v1/" + action
    headers = {"Authorization": "Bearer " + config["token"]}
    session = async_get_clientsession(hass)
    try:
        async with session.request(
            "GET" if payload is None else "POST", url, headers=headers,
            json=payload, timeout=10, allow_redirects=False
        ) as response:
            if response.status == 401:
                raise ConfigEntryAuthFailed("Invalid BabyCare key")
            if response.status == 403:
                raise HomeAssistantError("Read-only BabyCare key")
            if response.status == 409:
                raise HomeAssistantError("BabyCare timer state changed")
            if response.status != 200:
                raise UpdateFailed(f"BabyCare returned HTTP {response.status}")
            data = await response.json()
            if not isinstance(data, dict) or not isinstance(data.get("baby_id"), int) or "sleeping" not in data:
                raise UpdateFailed("Unexpected BabyCare response")
            return data
    except (TimeoutError, ClientError, ValueError) as error:
        raise UpdateFailed("Cannot reach BabyCare") from error


async def async_setup_entry(hass, entry):
    async def update():
        return await request(hass, entry.data)

    coordinator = DataUpdateCoordinator(
        hass, logging.getLogger(__name__), name=DOMAIN, config_entry=entry,
        update_method=update, update_interval=timedelta(seconds=30)
    )
    await coordinator.async_config_entry_first_refresh()
    entry.runtime_data = coordinator
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    return True


async def async_unload_entry(hass, entry):
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)


class BabyEntity(CoordinatorEntity):
    _attr_has_entity_name = True

    def __init__(self, entry, key):
        super().__init__(entry.runtime_data)
        self.entry = entry
        self.key = key
        self._attr_unique_id = f"{entry.entry_id}_{key}"
        self._attr_translation_key = key
        self._attr_device_info = {
            "identifiers": {(DOMAIN, entry.entry_id)}, "name": entry.title,
            "manufacturer": "BabyCare", "model": "BabyCare API v1"
        }
