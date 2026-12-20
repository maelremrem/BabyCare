import test from "node:test"
import assert from "node:assert/strict"
import { accepts, validFilter } from "./notice-filter.js"
import { validateWebhook } from "./notifications.js"

test("quiet hours wrap midnight, the end is inclusive for delivery", () => {
  const filter = { muted: ["sleep"], quiet: true, from: "22:00", to: "07:00" }
  const at = (h) => new Date(2026, 1, 1, h)
  assert.equal(accepts(filter, "nap", at(12)), false)
  assert.equal(accepts(filter, "diaper", at(22)), false)
  assert.equal(accepts(filter, "bottle", at(6)), false)
  assert.equal(accepts(filter, "bottle", at(7)), true)
  assert.equal(accepts({ ...filter, from: "06:00" }, "bottle", at(6)), false)
  assert.equal(accepts(undefined, "nap", at(3)), true)
  assert.equal(validFilter({ ...filter, to: "24:59" }), false)
  assert.throws(() =>
    validateWebhook({ enabled: false, provider: "json", url: "", filter: { ...filter, muted: ["unknown"] } })
  )
})
