import { fireEvent, render, screen } from "@testing-library/react"
import { afterEach, expect, test, vi } from "vitest"
import { DailySummary } from "./DailySummary"
import type { BabyEvent } from "@/lib/types"

afterEach(() => vi.unstubAllGlobals())

test("copies only the preview of the selected day", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal("navigator", { clipboard: { writeText } })
  const events = [10, 11].map(
    (day) =>
      ({
        id: day,
        status: "completed",
        type: "bottle",
        started_at: `2026-09-${day}T08:00:00`,
        value_real: day * 10,
        value_text: null,
        metadata: null,
        notes: null,
        duration_seconds: null,
        ended_at: null,
        created_at: "",
        updated_at: ""
      }) satisfies BabyEvent
  )
  render(<DailySummary events={events} filtered={false} />)
  fireEvent.click(screen.getByText("Bilan quotidien"))
  const preview = await screen.findByLabelText<HTMLTextAreaElement>("Aperçu du bilan")
  expect(preview.value).toContain("110 ml")
  fireEvent.change(screen.getByLabelText("Jour du bilan"), { target: { value: "2026-09-10" } })
  expect(preview.value).toContain("100 ml")
  expect(preview.value).not.toContain("110 ml")
  expect(writeText).not.toHaveBeenCalled()
  fireEvent.click(screen.getByText("Copier le bilan"))
  expect(writeText).toHaveBeenCalledWith(preview.value)
  expect(screen.queryByText("Partager")).toBeNull()
})
