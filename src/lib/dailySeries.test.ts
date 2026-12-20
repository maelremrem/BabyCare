import { test, expect } from "vitest"
import { dailySeries } from "./dailySeries"
import type { BabyEvent } from "./types"
test("groups intake and splits overlapping sleep at local midnight", () => {
  const events = [
    { type: "nap", started_at: "2026-02-02T23:15:00", ended_at: "2026-02-03T00:30:00" },
    { type: "nap", started_at: "2026-02-03T00:20:00", status: "running" },
    { type: "bottle", started_at: "2026-02-03T00:10:00", value_real: 110 },
    { type: "bottle", started_at: "2026-02-03T02:10:00", value_real: 130 },
    { type: "diaper", started_at: "2026-02-02T20:00:00" },
    { type: "breast_left", started_at: "2026-02-02T19:00:00" }
  ] as unknown as BabyEvent[]
  const values = dailySeries(events, new Date("2026-02-03T01:00:00"), 3)
  expect(values[0]).toMatchObject({ sleep: 0, volume: 0 })
  expect(values[1]).toMatchObject({ sleep: 2700, diapers: 1, breast: 1 })
  expect(values[2]).toMatchObject({ sleep: 3600, volume: 110, bottles: 1 })
})
