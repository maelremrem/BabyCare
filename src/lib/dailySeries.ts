import { midnight, sleepSpans } from "../../server/metrics.js"
import type { BabyEvent } from "./types"

export function dailySeries(events: BabyEvent[], now: Date, days: number) {
  const start = midnight(now, 1 - days)
  const series = Array.from({ length: days }, (_, i) => ({
    date: midnight(start, i),
    volume: 0,
    bottles: 0,
    diapers: 0,
    sleep: 0,
    breast: 0
  }))
  const index = new Map(series.map((d) => [+d.date, d]))
  const end = midnight(now, 1)
  for (const event of events) {
    const at = new Date(event.started_at)
    if (at < start || at > now) continue
    const d = index.get(+midnight(at))
    if (!d) continue
    if (event.type === "bottle") {
      d.volume += event.value_real ?? 0
      d.bottles++
    }
    if (event.type === "diaper") d.diapers++
    if (event.type === "breast_left" || event.type === "breast_right") d.breast++
  }
  for (const [a, b] of sleepSpans(events, start, end, now)) {
    let cursor = a
    while (cursor < b) {
      const day = midnight(new Date(cursor))
      const until = Math.min(+midnight(day, 1), b)
      const d = index.get(+day)
      if (d) d.sleep += (until - cursor) / 1000
      cursor = until
    }
  }
  return series
}
