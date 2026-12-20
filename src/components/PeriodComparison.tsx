import { useMemo, useState } from "react"
import { comparison } from "@/lib/comparison"
import { useI18n } from "@/lib/i18n"
import { midnight } from "../../server/metrics.js"
import type { BabyEvent } from "@/lib/types"
import { Button } from "./ui/button"

export function PeriodComparison({
  events,
  now,
  offset
}: {
  events: BabyEvent[]
  now: Date
  offset: number
}) {
  const { locale, localeTag } = useI18n()
  const fr = locale === "fr"
  const [week, setWeek] = useState(false)
  const [a, b] = useMemo(
    () => comparison(events, midnight(now, offset), week ? 7 : 1, now),
    [events, now, week, offset]
  )
  const date = (d: Date) => d.toLocaleDateString(localeTag, { day: "numeric", month: "short" })
  const range = (r: typeof a) => (week ? date(r.first) + " – " + date(r.last) : date(r.last))
  const items = [
    [fr ? "Lait (ml)" : "Milk (ml)", a.volume, b.volume],
    [fr ? "Biberons" : "Bottles", a.bottles, b.bottles],
    [fr ? "Médiane (ml)" : "Median (ml)", a.median, b.median],
    [fr ? "Sommeil (min)" : "Sleep (min)", a.sleep / 60, b.sleep / 60],
    [fr ? "Plus long (min)" : "Longest (min)", a.longest / 60, b.longest / 60],
    [fr ? "Réveils" : "Wake-ups", a.wakes, b.wakes],
    [fr ? "Couches" : "Diapers", a.diapers, b.diapers]
  ] as const
  const fmt = (n: number | null) => (n == null ? "—" : Math.round(n).toLocaleString(localeTag))
  return (
    <section className="mt-4 border-t pt-4">
      <h3 className="text-sm font-semibold">{fr ? "Comparer les saisies" : "Compare entries"}</h3>
      <div className="my-3 flex gap-2">
        {[false, true].map((value) => (
          <Button
            key={String(value)}
            className="h-11 flex-1"
            variant={week === value ? "default" : "outline"}
            aria-pressed={week === value}
            onClick={() => setWeek(value)}
          >
            {value ? (fr ? "Semaine" : "Week") : fr ? "Journée" : "Day"}
          </Button>
        ))}
      </div>
      <table className="w-full table-fixed text-right text-xs tabular-nums">
        <thead>
          <tr>
            <th className="w-[32%] text-left">{fr ? "Mesure" : "Metric"}</th>
            <th>{range(a)}</th>
            <th>{range(b)}</th>
            <th>{fr ? "Écart" : "Change"}</th>
          </tr>
        </thead>
        <tbody>
          {items.map(([label, left, right]) => {
            const diff =
              a.recorded && b.recorded && left != null && right != null
                ? Math.round(left) - Math.round(right)
                : null
            return (
              <tr key={label} className="border-b">
                <th className="py-2 text-left font-normal">{label}</th>
                <td>{a.recorded ? fmt(left) : "—"}</td>
                <td>{b.recorded ? fmt(right) : "—"}</td>
                <td className="font-semibold">
                  {diff != null && diff > 0 ? "+" : ""}
                  {fmt(diff)}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-muted-foreground">
        {fr
          ? "La période se termine au jour sélectionné. Aujourd’hui, les deux périodes s’arrêtent à la même heure. — indique une donnée absente."
          : "Periods end on the selected day. For today both stop at the same local time. — means unavailable."}
      </p>
    </section>
  )
}
