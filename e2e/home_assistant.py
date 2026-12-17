"""Run from the repository root with the isolated e2e/server.mjs fixture."""

import asyncio
from pathlib import Path
import shutil
import tempfile

import aiohttp
from homeassistant import bootstrap, config_entries, core, loader
from homeassistant.helpers.aiohttp_client import DATA_RESOLVER


async def run():
    with tempfile.TemporaryDirectory() as root:
        shutil.copytree("custom_components", Path(root) / "custom_components")
        hass = core.HomeAssistant(root)
        hass.config.skip_pip = True
        loader.async_setup(hass)
        hass.config_entries = config_entries.ConfigEntries(hass, {})
        await loader.async_get_custom_components(hass)
        await bootstrap.async_load_base_functionality(hass)
        hass.data[DATA_RESOLVER] = aiohttp.ThreadedResolver()
        url = "http://127.0.0.1:3217"
        headers = {"X-Baby-Id": "1", "X-BabyCare-Request": "1"}
        async with aiohttp.ClientSession(cookie_jar=aiohttp.CookieJar(unsafe=True), headers=headers) as client:
            response = await client.post(url+"/api/auth/session", json={"password": "testing-123"})
            response.raise_for_status()
            response = await client.post(url+"/api/journal/keys", json={"name": "Test", "control": True})
            response.raise_for_status()
            token = await response.json()

        result = await hass.config_entries.flow.async_init(
            "babycare", context={"source": "user"},
            data={"name": "BabyCare", "url": url, "token": token["key"]}
        )
        await hass.async_block_till_done()
        entry = result["result"]
        entities = [state for state in hass.states.async_all() if ".babycare_" in state.entity_id]
        assert len(entities) == 11
        assert hass.states.get("sensor.babycare_last_bottle").state != "unknown"
        for action, expected in [("start_sleep", True), ("stop_sleep", False)]:
            await hass.services.async_call(
                "button", "press", {"entity_id": "button.babycare_"+action}, blocking=True
            )
            assert entry.runtime_data.data["sleeping"] is expected
            assert hass.states.get("binary_sensor.babycare_sleeping").state == ("on" if expected else "off")
        await hass.config_entries.async_unload(entry.entry_id)
        await hass.async_stop(force=True)
        print("Home Assistant: 11 entities, both sleep buttons, state updates and unload passed")


if __name__ == "__main__":
    asyncio.run(run())
