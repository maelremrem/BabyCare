import { expect, test } from "vitest"
import { completedDays, dailySummary } from "./dailySummary"
import type { BabyEvent } from "./types"

const bottle: BabyEvent = {
  id: 1,
  type: "bottle",
  status: "completed",
  started_at: "2026-03-28T15:00:00",
  ended_at: null,
  duration_seconds: null,
  value_real: 110,
  value_text: "private detail",
  notes: "private note",
  caregiver: "private name",
  metadata: { comment: "private comment" },
  created_at: "",
  updated_at: ""
}

test("summary groups local start days and excludes running timers and invalid dates", () => {
  const groups = completedDays([
    bottle,
    {
      ...bottle,
      type: "nap",
      started_at: "2026-03-28T23:30:00",
      ended_at: "2026-03-29T01:00:00",
      duration_seconds: 5400
    },
    { ...bottle, started_at: "2026-03-29T00:00:00" },
    { ...bottle, status: "running" },
    { ...bottle, started_at: "invalid" }
  ])
  expect(groups["2026-03-29"]).toHaveLength(2)
  expect(groups["2026-03-28"]).toHaveLength(2)
  expect(dailySummary("2026-03-28", groups["2026-03-28"], "fr", false)).toContain("30 min")
  expect(dailySummary("2026-03-29", groups["2026-03-29"], "fr", false)).toContain("1 h 00 min")
})

test("summary marks filtered results and never includes free text", () => {
  const text = dailySummary(
    "2026-03-28",
    [
      bottle,
      { ...bottle, value_real: 140 },
      { ...bottle, type: "diaper", metadata: { diaper_type: "mixed" } },
      { ...bottle, type: "observation" }
    ],
    "fr",
    true
  )
  expect(text).toContain("Sélection filtrée")
  expect(text).toContain("Biberon × 2 · 250 ml")
  expect(text).toContain("Urine + Selles × 1")
  expect(text).not.toContain("private")
})

test("latest measurement wins and incomplete volumes do not produce partial totals", () => {
  const text = dailySummary(
    "2026-03-28",
    [
      bottle,
      { ...bottle, value_real: null },
      { ...bottle, type: "temperature", value_real: 37.2 },
      { ...bottle, type: "temperature", value_real: 36.8, started_at: "2026-03-28T17:00:00" }
    ],
    "en",
    false
  )
  expect(text).toContain("36.8 °C")
  expect(text).not.toMatch(/37.2|Filtered|110 ml/)
})
