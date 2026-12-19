import { act, renderHook } from "@testing-library/react"
import { expect, vi, test } from "vitest"
import { useClock } from "./useClock"

test("dashboard clock pauses while hidden and catches up on return", () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date("2026-01-01T10:00:00Z"))
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false)
  const { result, unmount } = renderHook(() => useClock(30000))
  try {
    const initial = result.current
    act(() => vi.advanceTimersByTime(29000))
    expect(result.current).toBe(initial)
    hidden.mockReturnValue(true)
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"))
      vi.advanceTimersByTime(60000)
    })
    expect(result.current).toBe(initial)
    hidden.mockReturnValue(false)
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"))
    })
    expect(+result.current).toBe(Date.now())
  } finally {
    unmount()
    hidden.mockRestore()
    vi.useRealTimers()
  }
})
