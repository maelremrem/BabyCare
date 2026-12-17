export function midnight(date, offset = 0) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset)
}

const start = (e) => Date.parse(e.started_at)
const end = (e, now) =>
  e.status === "running" ? +now : e.ended_at ? Date.parse(e.ended_at) : start(e) + (e.duration_seconds || 0) * 1000
const mean = (values) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null)

export function sleepSpans(events, from, until, now) {
  const ranges = events
    .filter((e) => e.type === "nap")
    .map((e) => [Math.max(+from, start(e)), Math.min(+until, end(e, now), +now)])
    .filter(([a, b]) => a < b)
    .sort(([a], [b]) => a - b)
  const merged = []
  for (const [a, b] of ranges) {
    const last = merged[merged.length - 1]
    if (last && last[1] >= a) last[1] = Math.max(last[1], b)
    else merged.push([a, b])
  }
  return merged
}

export function periodStats(events, from, until, now = new Date()) {
  const rows = events.filter((e) => start(e) >= +from && start(e) < +until && start(e) <= +now)
  const bottles = rows.filter((e) => e.type === "bottle").sort((a, b) => start(a) - start(b))
  const intervals = bottles.slice(1).map((e, i) => start(e) - start(bottles[i]))
  const sleep = sleepSpans(events, from, until, now).map(([a, b]) => (b - a) / 1000)
  const nights = rows
    .filter((e) => e.type === "nap" && e.metadata?.sleep_kind === "night")
    .map((e) => {
      const t = new Date(e.started_at)
      return (t.getHours() * 60 + t.getMinutes() + 720) % 1440
    })
  const volume = bottles.reduce((total, e) => total + (e.value_real || 0), 0)
  return {
    volume,
    bottles: bottles.length,
    avgBottle: bottles.length ? volume / bottles.length : null,
    interval: mean(intervals),
    diapers: rows.filter((e) => e.type === "diaper").length,
    sleep: sleep.reduce((a, b) => a + b, 0),
    longest: Math.max(0, ...sleep),
    wakes: events.filter(
      (e) =>
        e.type === "nap" &&
        e.status === "completed" &&
        e.ended_at &&
        end(e, now) >= +from &&
        end(e, now) < +until &&
        end(e, now) <= +now
    ).length,
    bedtime: nights.length ? (Math.round(mean(nights)) + 720) % 1440 : null,
    recorded: rows.length > 0 || sleep.length > 0
  }
}

export function nextBottle(events, now = new Date()) {
  const bottles = events
    .filter((e) => e.type === "bottle" && start(e) <= +now && start(e) >= +midnight(now, -6))
    .sort((a, b) => start(b) - start(a))
    .slice(0, 15)
  const gaps = bottles
    .slice(1)
    .map((e, i) => start(bottles[i]) - start(e))
    .filter((g) => g > 0 && g < 86400000)
    .sort((a, b) => a - b)
  if (gaps.length < 3) return null
  const gap = (gaps[Math.floor(gaps.length / 2)] + gaps[Math.floor((gaps.length - 1) / 2)]) / 2
  return new Date(start(bottles[0]) + gap)
}

export function inventory(events, kind, now = new Date()) {
  const stock = events
    .filter((e) => e.type === "stock" && e.value_text === kind && start(e) <= +now)
    .sort((a, b) => start(b) - start(a) || b.id - a.id)[0]
  if (!stock) return null
  const milk = kind === "milk"
  const used = events.filter((e) => e.type === (milk ? "bottle" : "diaper") && start(e) <= +now)
  const sum = (rows) => rows.reduce((total, e) => total + (milk ? e.value_real || 0 : 1), 0)
  const left = Math.max(
    0,
    stock.value_real -
      sum(used.filter((e) => start(e) > start(stock) || (start(e) === start(stock) && e.id > stock.id)))
  )
  const recent = used.filter((e) => start(e) >= +midnight(now, -7) && start(e) < +midnight(now))
  const days = new Set(recent.map((e) => new Date(e.started_at).toDateString())).size
  const rate = days ? sum(recent) / days : 0
  return { left, days: rate ? left / rate : null, low: left === 0 || (rate > 0 && left <= rate * 2) }
}
