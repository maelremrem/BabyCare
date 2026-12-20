import { midnight, sleepSpans } from "../../server/metrics.js"
import type { BabyEvent } from "./types"

export function sleepSegments(events: BabyEvent[], from?: string, to?: string, hourly = false) {
  const valid = events.filter(
    (e) =>
      e.status === "completed" &&
      e.type === "nap" &&
      Number.isFinite(Date.parse(e.started_at)) &&
      (e.ended_at ? Number.isFinite(Date.parse(e.ended_at)) : Number.isFinite(e.duration_seconds))
  )
  const result = events.filter((e) => e.type !== "nap" || (e.duration_seconds === 0 && !e.ended_at))
  if (!valid.length) return result
  const start = from ? new Date(from + "T00:00:00") : new Date(-8640000000000000)
  const end = to ? midnight(new Date(to + "T00:00:00"), 1) : new Date(8640000000000000)
  const spans = sleepSpans(valid, start, end, end)
  for (const [a, b] of spans) {
    let cursor = a
    while (cursor < b) {
      const day = midnight(new Date(cursor))
      const next = hourly ? +day + (Math.floor((cursor - +day) / 3600000) + 1) * 3600000 : +midnight(day, 1)
      const stop = Math.min(next, b, +midnight(day, 1))
      if (!(stop > cursor)) break
      result.push({
        ...valid[0],
        started_at: new Date(cursor).toISOString(),
        ended_at: new Date(stop).toISOString(),
        duration_seconds: (stop - cursor) / 1000
      })
      cursor = stop
    }
  }
  return result
}
