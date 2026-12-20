import { PeriodComparison } from "./PeriodComparison"
import {DayChart} from "./DayChart"
import { useMemo, useRef, useState } from "react"
import { ChevronLeft, ChevronRight, Download } from "lucide-react"
import { midnight, periodStats, sleepSpans, nextBottle } from "../../server/metrics.js"
import type { BabyEvent } from "@/lib/types"
import { useI18n } from "@/lib/i18n"
import { formatTime } from "@/lib/dates"
import { isDemoMode } from "@/lib/api"
import { Button } from "./ui/button"

const lanes = [
  ["nap"],
  ["bottle", "breast_left", "breast_right", "food", "pump_left", "pump_right"],
  ["diaper"],
  ["bath", "daily_care", "face_care", "cord_care", "face_cord_care", "eye_care", "nose_care", "clothes_change"],
  ["temperature", "weight", "height", "medication", "vitamin", "irritation", "regurgitation"]
]
const colors = ["#ae8bff", "#58afff", "#f4a959", "#45c794", "#f5768a"]
const duration = (s: number) => Math.floor(s / 3600) + " h " + String(Math.floor(s / 60) % 60).padStart(2, "0")

function stripe(events: BabyEvent[], day: Date, now: Date, lane: number) {
  const end = midnight(day, 1)
  const position = (t: number) => (100 * (t - Number(day))) / (+end - Number(day))
  if (!lane)
    return sleepSpans(events, day, end, now).map(([a, b]) => ({
      x: position(a),
      width: position(b) - position(a),
      time: new Date(a).toISOString()
    }))
  return events
    .filter(
      (e) =>
        lanes[lane].includes(e.type) &&
        Date.parse(e.started_at) >= +day &&
        Date.parse(e.started_at) < +end &&
        Date.parse(e.started_at) <= +now
    )
    .map((e) => ({ x: position(Date.parse(e.started_at)), width: 0, time: e.started_at }))
}

export function Trends({ events, now, babyId }: { events: BabyEvent[]; now: Date; babyId: number }) {
  const { locale, t, localeTag } = useI18n()
  const fr = locale === "fr"
  const [offset, setOffset] = useState(0)
  const [compare, setCompare] = useState(true)
  const [days, setDays] = useState(7)
  const touch = useRef<[number, number] | null>(null)
  const day = midnight(now, offset)
  const yesterday = midnight(day, -1)
  const date = (d: Date) => d.toLocaleDateString(localeTag, { day: "numeric", month: "short" })
  const labels = [t.ux.sleep, fr ? "Repas" : "Meals", t.tracking.diaper, t.tabs.care, fr ? "Santé" : "Health"]
  const nearby=useMemo(()=>{
    const from=+midnight(now,offset-1), end=+midnight(now,offset+1)
    return events.filter(event=>{
      const start=Date.parse(event.started_at)
      if(start>=end)return false
      if(start>=from)return true
      return event.type==="nap"&&(event.status==="running"||
        (event.ended_at? Date.parse(event.ended_at):start+(event.duration_seconds||0)*1000)>=from)
    })
  },[events, now, offset])
  const daily = periodStats(nearby, day, midnight(day, 1), now)
  const estimate = useMemo(()=>nextBottle(events, now),[events,now])
  const [current, previous] = useMemo(
    () =>
      [0, 1].map((n) => periodStats(events, midnight(now, 1 - days * (n + 1)), midnight(now, 1 - days * n), now)),
    [events, now, days]
  )
  function move(delta: number) {
    setOffset((value) => Math.max(-178, Math.min(0, value + delta)))
  }
  const numbers = (s: typeof current) =>
    [
      Math.round(s.volume / days) + " ml",
      s.avgBottle == null ? "—" : Math.round(s.avgBottle) + " ml",
      s.interval == null ? "—" : duration(s.interval / 1000),
      duration(s.sleep / days),
      duration(s.longest),
      s.bedtime === null ? "—" : Math.floor(s.bedtime / 60) + " h " + String(s.bedtime % 60).padStart(2, "0"),
      (s.wakes / days).toFixed(1),
      (s.diapers / days).toFixed(1)
    ].map((v) => (s.recorded ? v : "—"))
  const a = numbers(current),
    b = numbers(previous)
  const metrics = fr
    ? [
        "Lait / jour",
        "Par biberon",
        "Entre biberons",
        "Sommeil / jour",
        "Plus long sommeil",
        "Coucher (nuits)",
        "Réveils / jour",
        "Couches / jour"
      ]
    : [
        "Milk / day",
        "Per bottle",
        "Bottle interval",
        "Sleep / day",
        "Longest sleep",
        "Bedtime (nights)",
        "Wake-ups / day",
        "Diapers / day"
      ]
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <section
        className="touch-pan-y rounded-2xl border bg-card p-4"
        onTouchStart={(e) => {
          touch.current = [e.touches[0].clientX, e.touches[0].clientY]
        }}
        onTouchEnd={(e) => {
          if (!touch.current) return
          const dx = e.changedTouches[0].clientX - touch.current[0],
            dy = e.changedTouches[0].clientY - touch.current[1]
          if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) move(dx > 0 ? -1 : 1)
          touch.current = null
        }}
      >
        <div className="flex items-center justify-between">
          <Button
            size="icon"
            aria-label={fr ? "Jour précédent" : "Previous day"}
            variant="outline"
            onClick={() => move(-1)}
            disabled={offset <= -178}
          >
            <ChevronLeft />
          </Button>
          <button className="p-2 font-semibold" onClick={() => setOffset(0)}>
            {date(day)} · {(+midnight(day, 1) - Number(day)) / 3600000} h
          </button>
          <Button
            size="icon"
            aria-label={fr ? "Jour suivant" : "Next day"}
            variant="outline"
            onClick={() => move(1)}
            disabled={!offset}
          >
            <ChevronRight />
          </Button>
        </div>
        <div className="ml-20 mt-5 flex justify-between text-[10px] tabular-nums text-muted-foreground">
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i}>
              {i === 4
                ? "24"
                : new Date(+day + ((+midnight(day, 1) - Number(day)) * i) / 4).toLocaleTimeString("fr-FR", {
                    hour: "2-digit",
                    minute: "2-digit"
                  })}
            </span>
          ))}
        </div>
        {labels.map((label, i) => (
          <div key={label} className="grid grid-cols-[5rem_1fr] items-center py-2 text-xs">
            <span>{label}</span>
            <div
              className="relative overflow-hidden rounded-md bg-muted py-1.5"
              style={{
                backgroundImage: "linear-gradient(90deg, var(--border) 1px, transparent 1px)",
                backgroundSize: "25% 100%"
              }}
            >
              {(compare ? [day, yesterday] : [day]).map((d, j) => (
                <div key={j} className="relative h-3" style={{ opacity: j ? 0.42 : 1 }}>
                  {stripe(nearby, d, now, i).map((mark, k) => (
                    <span
                      key={k}
                      title={date(d) + " · " + formatTime(mark.time, locale)}
                      className="absolute top-px h-2.5 min-w-1 rounded-full"
                      style={{
                        backgroundColor: colors[i],
                        left: "min(calc(100% - 4px), " + mark.x + "%)",
                        width: mark.width + "%"
                      }}
                    />
                  ))}
                </div>
              ))}
            </div>
          </div>
        ))}
        <label className="flex min-h-11 items-center gap-2 text-xs text-muted-foreground">
          <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} />
          {fr ? "En dessous, en clair" : "Faded row below"} · {date(yesterday)}
        </label>
        <p className="border-t pt-4 text-sm tabular-nums">
          {duration(daily.sleep)} · {daily.wakes} {fr ? "réveils" : "wake-ups"} · {daily.volume} ml
        </p>
        <PeriodComparison events={events} now={now} offset={offset} />
        {estimate && (
          <div className="mt-4 rounded-xl bg-muted p-3 text-sm">
            {fr ? "Prochain biberon estimé" : "Estimated next bottle"} ·{" "}
            {estimate > now ? formatTime(estimate.toISOString(), locale) : "—"}
            <p className="mt-1 text-xs text-muted-foreground">
              {fr
                ? "Médiane des derniers intervalles sur 7 jours. Repère descriptif, sans consigne de repas."
                : "Median recent interval over 7 days. For context only."}
            </p>
          </div>
        )}
      </section>
      <section className="rounded-2xl border bg-card p-4">
        <div className="flex gap-2">
          {[7, 30, 90].map((d) => (
            <Button
              className="flex-1"
              key={d}
              variant={days === d ? "default" : "outline"}
              onClick={() => {setDays(d); if(offset<=-d)setOffset(0)}}
            >
              {d} {fr ? "j" : "d"}
            </Button>
          ))}
        </div>
        <DayChart events={events} days={days} now={now} offset={offset} select={setOffset}/>
        <table className="mt-4 w-full text-left text-xs tabular-nums sm:text-sm">
          <thead className="text-muted-foreground">
            <tr>
              <th>{fr ? "Période" : "Period"}</th>
              <th>{fr ? "Actuelle" : "Current"}</th>
              <th>{fr ? "Avant" : "Previous"}</th>
            </tr>
          </thead>
          <tbody>
            {metrics.map((m, i) => (
              <tr key={m} className="border-b">
                <td className="py-2.5">{m}</td>
                <td className="font-semibold">{a[i]}</td>
                <td className="text-muted-foreground">{b[i]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="my-3 text-xs text-muted-foreground">
          {date(midnight(now, 1 - days))} – {date(now)} ·{" "}
          {fr
            ? "La moyenne inclut la journée en cours et les jours sans saisie."
            : "Includes today and days without entries."}
        </p>
        {!isDemoMode && (
          <Button asChild variant="outline" className="min-h-11 w-full">
            <a download href={"/api/journal/report.pdf?baby_id=" + babyId + "&days=" + days + "&locale=" + locale}>
              <Download />
              {fr ? "Rapport pédiatre" : "Pediatric report"} · PDF
            </a>
          </Button>
        )}
      </section>
    </div>
  )
}
