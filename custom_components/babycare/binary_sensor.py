from homeassistant.components.binary_sensor import BinarySensorEntity

from . import BabyEntity


async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities([Sleeping(entry, "sleeping")])


class Sleeping(BabyEntity, BinarySensorEntity):
    @property
    def is_on(self):
        return self.coordinator.data["sleeping"]
