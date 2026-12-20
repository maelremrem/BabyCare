import { useEffect, useMemo, useRef, useState, type FormEvent } from "react"
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from "lucide-react"
import { toast } from "sonner"
import { useClock } from "@/hooks/useClock"
import { api } from "@/lib/api"
import { dateKey, formatTime } from "@/lib/dates"
import { fetchAllEvents } from "@/lib/eventPages"
import { useI18n, localizedErrorMessage } from "@/lib/i18n"
import {
  calendarItems,
  calendarLabels,
  categories,
  monthGrid,
  parseCalendarTime,
  type Category
} from "@/lib/medicalCalendar"
import { showSaved } from "@/lib/saved"
import type { BabyEvent } from "@/lib/types"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { Textarea } from "./ui/textarea"

type Props = { refreshKey: number; onChanged: () => Promise<void>; onEdit: (event: BabyEvent) => void }
const colors = { appointment: "bg-blue-500", vaccine: "bg-violet-500", treatment: "bg-emerald-500" }
const selectStyle = "min-h-11 w-full min-w-0 rounded-lg border bg-background px-2 text-sm"

export function MedicalCalendar(props: Props) {
  const { locale } = useI18n()
  const labels = calendarLabels[locale]
  const [open, setOpen] = useState(false)
  return (
    <section aria-label={labels.title} className="rounded-2xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold">
          <CalendarDays className="size-5 text-primary" />
          {labels.title}
        </h3>
        <Button className="min-h-11" variant="outline" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? labels.hide : labels.show}
        </Button>
      </div>
      {open && <CalendarBody {...props} />}
    </section>
  )
}

function CalendarBody({ refreshKey, onChanged, onEdit }: Props) {
  const { locale, localeTag, t } = useI18n()
  const labels = calendarLabels[locale]
  const now = useClock(60000)
  const [day, setDay] = useState(() => new Date())
  const [filter, setFilter] = useState<Category | "all">("all")
  const [kind, setKind] = useState<Category>("appointment")
  const [given, setGiven] = useState(false)
  const [adding, setAdding] = useState(false)
  const [events, setEvents] = useState<BabyEvent[]>([])
  const [retry, setRetry] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const lock = useRef(false)
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError(false)
    fetchAllEvents(new URLSearchParams({ types: "reminder,medication" }), controller.signal)
      .then((rows) => {
        if (!controller.signal.aborted) setEvents(rows)
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [refreshKey, retry])
  const entries = useMemo(() => calendarItems(events, filter), [events, filter])
  const selected = dateKey(day.toISOString())
  const today = dateKey(now.toISOString())
  const full = (d: Date) => d.toLocaleDateString(localeTag, { dateStyle: "full" })
  const days = monthGrid(day)
  const byDay = new Map<string, typeof entries>()
  for (const item of entries) {
    const group = byDay.get(item.day) ?? []
    group.push(item)
    byDay.set(item.day, group)
  }
  const rows = byDay.get(selected) ?? []
  const pending = entries.filter((item) => item.event.type === "reminder" && !item.closed)
  const overdue = pending.filter((item) => item.at < +now)
  const next = pending.find((item) => item.at >= +now)
  function move(months: number) {
    setDay(new Date(day.getFullYear(), day.getMonth() + months, 1, 12))
  }
  async function change(work: () => Promise<BabyEvent>) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    try {
      const saved = await work()
      if (!saved.queued) {
        setRetry((r) => r + 1)
        await onChanged().catch(() => toast.warning(t.ux.refreshError))
      }
      return saved
    } catch (cause) {
      toast.error(localizedErrorMessage(cause, t, t.common.actionImpossible))
      setRetry((r) => r + 1)
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const field = (key: string) => String(form.get(key) || "").trim()
    const due = parseCalendarTime(field("due"))
    const title = field("title")
    if (!due || !title) {
      toast.error(labels.invalid)
      return
    }
    if (given && Date.parse(due) > Date.now()) {
      toast.error(labels.pastOnly)
      return
    }
    const saved = await change(() =>
      api.createEvent({
        type: "reminder",
        value_text: title,
        notes: field("notes") || null,
        metadata: {
          medical_kind: kind,
          medical_detail: field("detail"),
          due,
          ...(given ? { vaccinated: "yes", done: "yes" } : {})
        }
      })
    )
    if (saved) {
      setDay(new Date(due))
      setFilter("all")
      setAdding(false)
      showSaved(saved, given ? labels.vaccinated : labels.saved, locale === "fr", onChanged)
    }
  }
  return (
    <div className="mt-4 grid min-w-0 gap-4 lg:grid-cols-2">
      <div className="min-w-0 space-y-3">
        <select
          aria-label={labels.all}
          className={selectStyle}
          value={filter}
          onChange={(e) => setFilter(e.target.value as typeof filter)}
        >
          <option value="all">{labels.all}</option>
          {categories.map((k) => (
            <option key={k} value={k}>
              {labels[k]}
            </option>
          ))}
        </select>
        <div className="flex items-center justify-between">
          <Button
            size="icon"
            className="size-11"
            variant="ghost"
            aria-label={labels.prev}
            onClick={() => move(-1)}
          >
            <ChevronLeft />
          </Button>
          <span aria-live="polite" className="text-sm font-semibold first-letter:uppercase">
            {day.toLocaleDateString(localeTag, { month: "long", year: "numeric" })}
          </span>
          <Button
            size="icon"
            className="size-11"
            variant="ghost"
            aria-label={labels.next}
            onClick={() => move(1)}
          >
            <ChevronRight />
          </Button>
        </div>
        <div className="grid grid-cols-7 gap-y-1 text-center text-sm">
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i} className="text-xs text-muted-foreground">
              {new Date(2024, 0, 1 + i).toLocaleDateString(localeTag, { weekday: "short" })}
            </span>
          ))}
          {days.map((d, i) => {
            if (!d) return <span key={i} />
            const key = dateKey(d.toISOString())
            const marks = byDay.get(key) ?? []
            return (
              <button
                key={key}
                aria-label={full(d) + " · " + marks.length}
                aria-pressed={key === selected}
                aria-current={key === today ? "date" : undefined}
                onClick={() => setDay(d)}
                className={
                  "flex min-h-11 flex-col items-center justify-center rounded-lg " +
                  (key === selected
                    ? "bg-primary text-primary-foreground"
                    : key === today
                      ? "ring-1 ring-inset ring-primary"
                      : "hover:bg-muted")
                }
              >
                {d.getDate()}
                <span className="flex h-2 gap-0.5">
                  {categories
                    .filter((k) => marks.some((m) => m.category === k))
                    .map((k) => (
                      <span key={k} className={"size-1.5 rounded-full " + colors[k]} />
                    ))}
                </span>
              </button>
            )
          })}
        </div>
        <div className="flex flex-wrap gap-3 text-xs">
          {categories.map((k) => (
            <span key={k} className="flex items-center gap-1">
              <span className={"size-2 rounded-full " + colors[k]} />
              {labels[k]}
            </span>
          ))}
        </div>
        <Button variant="outline" className="h-11 w-full" onClick={() => setDay(now)}>
          {labels.today}
        </Button>
      </div>
      <div className="min-w-0 space-y-3">
        {error ? (
          <Button variant="outline" onClick={() => setRetry((r) => r + 1)}>
            {labels.refresh}
          </Button>
        ) : loading ? (
          <p role="status">{t.history.loading}</p>
        ) : (
          <>
            {overdue.length > 0 && (
              <button
                className="min-h-11 w-full rounded-lg border border-amber-500 p-2 text-left text-sm"
                onClick={() => setDay(new Date(overdue[0].at))}
              >
                {labels.pending} · {overdue.length}
              </button>
            )}
            {next && (
              <button
                className="w-full break-words rounded-lg bg-muted p-3 text-left text-sm"
                onClick={() => setDay(new Date(next.at))}
              >
                {labels.upcoming} ·{" "}
                {new Date(next.at).toLocaleString(localeTag, { dateStyle: "short", timeStyle: "short" })}
                <strong className="block">{next.event.value_text}</strong>
              </button>
            )}
            <h4 className="text-sm font-semibold first-letter:uppercase">{full(day)}</h4>
            {!rows.length && <p className="text-sm text-muted-foreground">{labels.empty}</p>}
            {rows.map(({ event, category, time, at, closed }) => {
              const recorded = event.type === "medication"
              const vaccinated = category === "vaccine" && event.metadata?.vaccinated === "yes"
              const detail = recorded ? event.metadata?.dose : event.metadata?.medical_detail
              return (
                <article key={event.id} className="space-y-1 break-words rounded-xl border p-3 text-sm">
                  <p className="text-xs text-muted-foreground">
                    {formatTime(time, locale)} · {labels[category]} ·{" "}
                    {vaccinated
                      ? labels.vaccinated
                      : recorded
                        ? labels.recorded
                        : closed
                          ? labels.done
                          : at < +now
                            ? labels.overdue
                            : labels.planned}
                  </p>
                  <strong>{event.value_text}</strong>
                  {detail && <p>{detail}</p>}
                  {event.notes && <p className="whitespace-pre-wrap">{event.notes}</p>}
                  <div className="flex flex-wrap gap-1">
                    <Button variant="ghost" className="min-h-11" onClick={() => onEdit(event)}>
                      {labels.edit}
                    </Button>
                    {!recorded && !vaccinated && (
                      <Button
                        disabled={busy}
                        className="min-h-11"
                        variant="outline"
                        onClick={() =>
                          change(() =>
                            api.updateEvent(
                              event.id,
                              { metadata: { ...event.metadata, done: closed ? "no" : "yes" } },
                              event.updated_at
                            )
                          )
                        }
                      >
                        {closed ? labels.reopen : labels.close}
                      </Button>
                    )}
                  </div>
                </article>
              )
            })}
          </>
        )}
        <Button
          aria-expanded={adding}
          className="min-h-11 w-full"
          onClick={() => {
            setGiven(false)
            setKind(filter === "all" ? "appointment" : filter)
            setAdding(!adding)
          }}
        >
          <Plus />
          {labels.add}
        </Button>
        {adding && (
          <form onSubmit={add} className="grid min-w-0 gap-3 text-sm">
            <label>
              {labels.category}
              <select
                className={selectStyle}
                value={kind}
                onChange={(e) => {
                  setGiven(false)
                  setKind(e.target.value as Category)
                }}
              >
                {categories.map((k) => (
                  <option key={k} value={k}>
                    {labels[k]}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {labels.name}
              <Input name="title" required maxLength={160} />
            </label>
            <label>
              {labels.due}
              <Input
                key={selected}
                name="due"
                required
                type="datetime-local"
                defaultValue={selected + "T09:00"}
              />
            </label>
            <label>
              {labels[`${kind}Detail`]}
              <Input key={kind} name="detail" maxLength={500} />
            </label>
            <label>
              Notes
              <Textarea name="notes" maxLength={10000} />
            </label>
            {kind === "vaccine" && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={given} onChange={(e) => setGiven(e.target.checked)} />
                {labels.vaccinated}
              </label>
            )}
            <Button disabled={busy} className="min-h-11">
              {given ? labels.saveVaccine : labels.save}
            </Button>
          </form>
        )}
        <p className="text-xs text-muted-foreground">{labels.hint}</p>
      </div>
    </div>
  )
}
