import { expect, test } from "vitest"
import { calendarItems, monthGrid, parseCalendarTime } from "./medicalCalendar"
import type { BabyEvent } from "./types"

test("the grid starts on Monday and includes leap day and six-week months", () => {
  const feb = monthGrid(new Date(2024, 1, 1))
  expect(feb.slice(0, 3)).toEqual([null, null, null])
  expect(feb.filter(Boolean)).toHaveLength(29)
  expect(monthGrid(new Date(2026, 2, 1))).toHaveLength(42)
})

test("calendar dates round-trip through local time without accepting normalized dates", () => {
  expect(parseCalendarTime("2026-02-29T10:30")).toBeNull()
  expect(parseCalendarTime("2026-02-28T10:30")).toBe(new Date(2026, 1, 28, 10, 30).toISOString())
  expect(parseCalendarTime("")).toBeNull()
})

test("planned entries use their due date, doses use their actual time, unrelated reminders are excluded", () => {
  const source: (Partial<BabyEvent> & Pick<BabyEvent, "id" | "type">)[] = [
    {
      type: "reminder",
      id: 1,
      metadata: { medical_kind: "vaccine", due: "2026-05-01T10:00:00", done: "yes" }
    },
    { type: "reminder", id: 2, metadata: { due: "2026-05-01T09:00:00" } },
    { type: "medication", id: 3, started_at: "2026-04-30T23:59:00" },
    { type: "reminder", id: 4, metadata: { medical_kind: "treatment", due: "2026-05-01T08:30:00" } },
    { type: "reminder", id: 5, metadata: { medical_kind: "appointment", due: "invalid" } }
  ]
  const rows: BabyEvent[] = source.map((row) => ({
    status: "completed",
    started_at: "2026-03-01T10:00:00",
    ended_at: null,
    duration_seconds: null,
    value_real: null,
    value_text: "Test",
    notes: null,
    metadata: null,
    created_at: "",
    updated_at: "",
    ...row
  }))
  expect(calendarItems(rows, "all").map((item) => item.event.id)).toEqual([3, 4, 1])
  expect(calendarItems(rows, "treatment").map((item) => item.day)).toEqual(["2026-04-30", "2026-05-01"])
  expect(calendarItems(rows, "vaccine")[0].closed).toBe(true)
})
