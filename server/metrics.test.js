import test from "node:test"
import assert from "node:assert/strict"
import { inventory, midnight, nextBottle, periodStats } from "./metrics.js"

process.env.TZ = "Europe/Paris"
test("civil days, DST, overlaps and midnight carry", () => {
  for (const [date, hours] of [
    ["2026-03-29", 23],
    ["2026-10-25", 25]
  ]) {
    const from = new Date(date + "T00:00:00")
    const to = midnight(from, 1)
    assert.equal((to - from) / 3600000, hours)
    const rows = [
      {
        type: "nap",
        started_at: midnight(from, -1).toISOString(),
        ended_at: to.toISOString(),
        status: "completed"
      },
      { type: "nap", started_at: from.toISOString(), status: "running" }
    ]
    assert.equal(periodStats(rows, from, to, to).sleep, hours * 3600)
    assert.equal(periodStats(rows, from, to, to).wakes, 0)
    assert.equal(periodStats(rows, to, midnight(to, 1), to).wakes, 1)
  }
})
test("median estimate, stock reconciliation and sparse data", () => {
  const now = new Date("2026-12-01T18:00:00Z")
  const rows = [1, 4, 7, 10].map((h) => ({
    type: "bottle",
    started_at: new Date(+now - h * 3600000).toISOString(),
    value_real: 120
  }))
  assert.equal(nextBottle(rows.slice(0, 3), now), null)
  assert.equal(+nextBottle(rows, now), +now + 7200000)
  const stock = {
    type: "stock",
    value_text: "milk",
    value_real: 500,
    started_at: new Date(+now - 6 * 3600000).toISOString()
  }
  assert.equal(inventory([...rows, stock], "milk", now).left, 260)
  assert.equal(inventory([...rows, stock], "diapers", now), null)
})
