import { test, expect } from "vitest"
import { comparison } from "./comparison"
import type { BabyEvent } from "./types"

test("compares the same elapsed time and excludes later entries from yesterday", () => {
  const now = new Date("2026-03-30T12:00:00")
  const events = ["30T09", "30T10", "29T10", "29T15"].map((time, i) => ({
    type: "bottle",
    value_real: 100 + i * 10,
    started_at: "2026-03-" + time + ":00:00"
  })) as BabyEvent[]
  const [a, b] = comparison(events, now, 1, now)
  expect([a.volume, a.median, b.volume]).toEqual([210, 105, 120])
  const [week, prior] = comparison(events, new Date("2026-03-29T00:00:00"), 7, now)
  expect(week.volume).toBe(250)
  expect(prior.recorded).toBe(false)
})
