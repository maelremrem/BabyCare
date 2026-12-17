from urllib.parse import urlsplit
import voluptuous as vol

from homeassistant import config_entries
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers import selector
from homeassistant.helpers.update_coordinator import UpdateFailed

from . import DOMAIN, request


class BabyCareFlow(config_entries.ConfigFlow, domain=DOMAIN):
    VERSION = 1

    async def async_step_user(self, user_input=None):
        errors = {}
        if user_input is not None:
            try:
                url = urlsplit(user_input["url"])
                if url.scheme not in ("http", "https") or not url.hostname or url.username or url.password or url.query or url.fragment:
                    raise ValueError()
                data = await request(self.hass, user_input)
            except ConfigEntryAuthFailed:
                errors["base"] = "invalid_auth"
            except (UpdateFailed, ValueError):
                errors["base"] = "cannot_connect"
            else:
                await self.async_set_unique_id(f"{user_input['url'].rstrip('/')}/{data['baby_id']}")
                self._abort_if_unique_id_configured()
                return self.async_create_entry(title=user_input["name"], data=user_input)
        return self.async_show_form(
            step_id="user", errors=errors,
            data_schema=vol.Schema({
                vol.Required("name", default="BabyCare"): str,
                vol.Required("url"): str,
                vol.Required("token"): selector.TextSelector(
                    selector.TextSelectorConfig(type=selector.TextSelectorType.PASSWORD)
                )
            })
        )

    async def async_step_reauth(self, entry_data):
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(self, user_input=None):
        entry = self._get_reauth_entry()
        errors = {}
        if user_input:
            try:
                config = {**entry.data, **user_input}
                data = await request(self.hass, config)
                if f"{config['url'].rstrip('/')}/{data['baby_id']}" == entry.unique_id:
                    return self.async_update_reload_and_abort(entry, data_updates=user_input)
                errors["base"] = "invalid_auth"
            except ConfigEntryAuthFailed:
                errors["base"] = "invalid_auth"
            except UpdateFailed:
                errors["base"] = "cannot_connect"
        return self.async_show_form(step_id="reauth_confirm", errors=errors, data_schema=vol.Schema({
            vol.Required("token"): selector.TextSelector(
                selector.TextSelectorConfig(type=selector.TextSelectorType.PASSWORD)
            )
        }))
