from homeassistant.components.sensor import SensorDeviceClass, SensorEntity
from homeassistant.util.dt import parse_datetime

from . import BabyEntity

SENSORS = {
    "last_bottle": (SensorDeviceClass.TIMESTAMP, None),
    "last_diaper": (SensorDeviceClass.TIMESTAMP, None),
    "next_bottle": (SensorDeviceClass.TIMESTAMP, None),
    "daily_milk": (SensorDeviceClass.VOLUME, "mL"),
    "daily_diapers": (None, None),
    "sleep_today": (SensorDeviceClass.DURATION, "s"),
    "milk_stock": (SensorDeviceClass.VOLUME, "mL"),
    "diaper_stock": (None, None),
}


async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities(BabySensor(entry, key) for key in SENSORS)


class BabySensor(BabyEntity, SensorEntity):
    def __init__(self, entry, key):
        super().__init__(entry, key)
        self._attr_device_class, self._attr_native_unit_of_measurement = SENSORS[key]

    @property
    def native_value(self):
        value = self.coordinator.data.get(self.key)
        if value is not None and self.device_class == SensorDeviceClass.TIMESTAMP:
            return parse_datetime(value)
        if isinstance(value, dict):
            return value["left"]
        return value

    @property
    def extra_state_attributes(self):
        value = self.coordinator.data.get(self.key)
        if isinstance(value, dict):
            return {"low": value["low"], "days_left": value["days"]}
        return None
