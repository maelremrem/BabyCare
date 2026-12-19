import { useMemo, useState } from "react"
import { dailySeries } from "@/lib/dailySeries"
import { useI18n } from "@/lib/i18n"
import type { BabyEvent } from "@/lib/types"

export function DayChart({
  events,
  now,
  days,
  offset,
  select
}: {
  events: BabyEvent[]
  now: Date
  days: number
  offset: number
  select: (offset: number) => void
}) {
  const { locale, localeTag, t } = useI18n()
  const fr = locale === "fr"
  const [metric, setMetric] = useState<"volume" | "sleep" | "diapers" | "breast" | "bottles">("volume")
  const labels = {
    volume: fr ? "Lait au biberon" : "Bottle volume",
    sleep: t.ux.sleep,
    diapers: fr ? "Couches" : "Diapers",
    breast: fr ? "Tétées" : "Nursing",
    bottles: fr ? "Biberons" : "Bottles"
  }
  const series = useMemo(() => dailySeries(events, now, days), [events, now, days])
  const values = series.map((day) => day[metric])
  const peak = Math.max(...values)
  const total = values.reduce((a, b) => a + b, 0)
  const index = days - 1 + offset
  const date = (i: number) => series[i].date.toLocaleDateString(localeTag, { day: "numeric", month: "short" })
  const format = (n: number) =>
    metric === "sleep"
      ? Math.floor(n / 3600) + " h " + String(Math.floor(n / 60) % 60).padStart(2, "0")
      : Math.round(n) + (metric === "volume" ? " ml" : "")
  const selected = index >= 0 && index < days
  const width = 100 / days
  return (
    <div className="my-4 space-y-3 rounded-xl bg-muted/50 p-3 text-xs tabular-nums">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <select
          aria-label={fr ? "Indicateur" : "Metric"}
          value={metric}
          onChange={(e) => setMetric(e.target.value as typeof metric)}
          className="min-h-10 rounded-lg border bg-card px-2 text-sm"
        >
          {Object.entries(labels).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
        <output className="font-semibold">
          {selected ? date(index) + " · " + format(values[index]) : fr ? "Hors période" : "Outside range"}
        </output>
      </div>
      <div className="relative rounded-md focus-within:ring-2 focus-within:ring-primary">
        <svg viewBox="0 0 100 48" preserveAspectRatio="none" className="h-32 w-full" aria-hidden="true">
          {[3, 24, 45].map((y) => (
            <path key={y} d={"M0 " + y + " H100"} stroke="currentColor" opacity=".13" strokeWidth=".35" />
          ))}
          {values.map((v, i) => {
            const height = peak ? (42 * v) / peak : 0
            return (
              <rect
                key={i}
                x={width * (i + 0.1)}
                y={45 - height}
                width={width * 0.8}
                height={height || 0.6}
                rx={Math.min(1, width / 4)}
                fill="currentColor"
                className="text-primary"
                opacity={index === i ? 1 : 0.45}
              />
            )
          })}
          {selected && (
            <path d={"M" + width * (index + 0.5) + " 0 V48"} stroke="currentColor" strokeWidth=".45" />
          )}
        </svg>
        <input
          type="range"
          min="0"
          max={days - 1}
          value={Math.max(0, index)}
          aria-label={fr ? "Jour du graphique" : "Chart day"}
          aria-valuetext={selected ? date(index) + " · " + format(values[index]) : undefined}
          onChange={(e) => select(Number(e.target.value) - days + 1)}
          className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
        />
      </div>
      <div className="flex justify-between text-muted-foreground">
        <span>{date(0)}</span>
        <span>{date(days - 1)}</span>
      </div>
      <p>
        {peak
          ? "Total " +
            format(total) +
            " · " +
            (fr ? "Maximum " : "Peak ") +
            format(peak) +
            " (" +
            date(values.indexOf(peak)) +
            ")"
          : fr
            ? "Aucune saisie sur cette période"
            : "No entries for this period"}
      </p>
      <p className="text-muted-foreground">
        {fr
          ? "Fais glisser pour afficher la journée dans la frise. Les jours sans saisie comptent pour zéro."
          : "Slide to inspect a day on the timeline. Missing days count as zero."}
      </p>
    </div>
  )
}
