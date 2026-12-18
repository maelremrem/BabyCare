from homeassistant.components.button import ButtonEntity
from homeassistant.exceptions import HomeAssistantError

from . import BabyEntity, request


async def async_setup_entry(hass, entry, async_add_entities):
    async_add_entities(SleepButton(entry, key) for key in ("start_sleep", "stop_sleep"))


class SleepButton(BabyEntity, ButtonEntity):
    @property
    def available(self):
        return super().available and self.coordinator.data.get("can_control", False)

    async def async_press(self):
        start = self.key == "start_sleep"
        timer = self.coordinator.data["timer"]
        if not start and (not timer or timer["type"] != "nap"):
            raise HomeAssistantError("No current sleep timer")
        data = await request(self.hass, self.entry.data, "sleep/start" if start else "sleep/stop",
                             {} if start else {"id": timer["id"]})
        self.coordinator.async_set_updated_data(data)
