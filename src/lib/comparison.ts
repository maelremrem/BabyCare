import { midnight, periodStats } from "../../server/metrics.js"
import type { BabyEvent } from "./types"

export function comparison(events: BabyEvent[], day: Date, count: number, now: Date) {
  function range(offset: number) {
    const first = midnight(day, 1 - count + offset)
    const last = midnight(day, offset)
    const end = midnight(last, 1)
    if (+midnight(day) === +midnight(now)) {
      end.setDate(end.getDate() - 1)
      end.setHours(now.getHours(), now.getMinutes(), now.getSeconds(), now.getMilliseconds())
      if (!offset) end.setTime(+now)
    }
    const stats = periodStats(events, first, end, now)
    const volumes = events
      .filter(
        (e) =>
          e.type === "bottle" &&
          Date.parse(e.started_at) >= +first &&
          Date.parse(e.started_at) < +end &&
          e.value_real != null
      )
      .map((e) => e.value_real!)
      .sort((a, b) => a - b)
    const mid = Math.floor(volumes.length / 2)
    const median = volumes.length ? (volumes[mid] + volumes[Math.floor((volumes.length - 1) / 2)]) / 2 : null
    return { ...stats, first, last, median }
  }
  return [range(0), range(-count)]
}
