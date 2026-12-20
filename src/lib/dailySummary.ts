import { sleepSegments } from "./sleepSegments"
import { formatDuration, formatTime, groupEventsByDay } from "@/lib/dates"
import { getLocaleTag, messages, type SupportedLocale } from "@/lib/i18n"
import { EVENT_LABELS, type BabyEvent, type EventType } from "@/lib/types"

export function completedDays(events: BabyEvent[], from?: string, to?: string) {
  return groupEventsByDay(
    sleepSegments(events, from, to).filter(
      (event) => event.status === "completed" && Number.isFinite(Date.parse(event.started_at))
    )
  )
}

export function summaryDate(day: string, locale: SupportedLocale) {
  return new Date(day + "T12:00:00").toLocaleDateString(getLocaleTag(locale), { dateStyle: "long" })
}

function metric(type: EventType, entries: BabyEvent[], locale: SupportedLocale) {
  const t = messages[locale]
  const number = new Intl.NumberFormat(getLocaleTag(locale), { maximumFractionDigits: 3 })
  if (type === "diaper") {
    return (["urine", "stool", "mixed"] as const)
      .map((kind) => {
        const count = entries.filter((entry) => entry.metadata?.diaper_type === kind).length
        return count ? t.diaperTypes[kind] + " × " + count : ""
      })
      .filter(Boolean)
      .join(", ")
  }
  if (type === "nap" || type === "breast_left" || type === "breast_right") {
    if (
      entries.some(
        (entry) =>
          entry.duration_seconds == null ||
          !Number.isFinite(entry.duration_seconds) ||
          entry.duration_seconds < 0
      )
    )
      return ""
    return formatDuration(
      Math.round(entries.reduce((sum, entry) => sum + (entry.duration_seconds ?? 0), 0)),
      locale
    )
  }
  if (type === "bottle" || type === "pump_left" || type === "pump_right") {
    if (
      entries.some(
        (entry) => entry.value_real == null || !Number.isFinite(entry.value_real) || entry.value_real < 0
      )
    )
      return ""
    return number.format(entries.reduce((sum, entry) => sum + (entry.value_real ?? 0), 0)) + " ml"
  }
  if (type === "temperature" || type === "weight" || type === "height") {
    const value = entries[0].value_real
    const unit = { temperature: "°C", weight: "kg", height: "cm" }[type]
    if (value != null && Number.isFinite(value)) return number.format(value) + " " + unit
  }
  return ""
}

export function dailySummary(day: string, events: BabyEvent[], locale: SupportedLocale, filtered: boolean) {
  const t = messages[locale]
  const lines = [
    "BabyCare · " + summaryDate(day, locale),
    filtered ? t.history.filteredDay : t.history.completedDay
  ]
  const groups = new Map<EventType, BabyEvent[]>()
  for (const event of events) {
    if (!Object.prototype.hasOwnProperty.call(EVENT_LABELS, event.type)) continue
    const group = groups.get(event.type) ?? []
    group.push(event)
    groups.set(event.type, group)
  }
  for (const [type, entries] of groups) {
    entries.sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at))
    lines.push(
      [
        t.eventLabels[type] + " × " + entries.length,
        metric(type, entries, locale),
        t.history.lastStart + " " + formatTime(entries[0].started_at, locale)
      ]
        .filter(Boolean)
        .join(" · ")
    )
  }
  return lines.join("\n")
}
