import { HistoryStatistics } from "@/components/HistoryStatistics"
import { DailySummary } from "@/components/DailySummary"
import { HistoryPresets } from "@/components/HistoryPresets"
import { currentParent } from "@/lib/identity"
import { fetchAllEvents } from "@/lib/eventPages"
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react"
import { ChartNoAxesCombined, ChevronDown, Download, Milk, Search } from "lucide-react"
import { toast } from "sonner"
import { EventRow } from "@/components/EventRow"
import { ContentLoading } from "@/components/ContentLoading"
import { HistoryChart } from "@/components/HistoryChart"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Separator } from "@/components/ui/separator"
import { api, isDemoMode } from "@/lib/api"
import { dayHeading, groupEventsByDay } from "@/lib/dates"
import { calculateHistoryStatistics } from "@/lib/historyStatistics"
import { buildHistoryChart, historyChartUnit } from "@/lib/historyChart"
import { interpolate, localizedErrorMessage, useI18n } from "@/lib/i18n"
import { EVENT_LABELS, type BabyEvent, type EventType, type FeedingType } from "@/lib/types"

interface HistoryPageProps {
  babyId?: number
  refreshKey: number
  feedingType?: FeedingType
  onEdit: (event: BabyEvent) => void
}

function isoDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
}

function periodParams(period: string, customFrom: string, customTo: string) {
  const params = new URLSearchParams()
  const today = new Date()
  if (period === "today") {
    params.set("from", isoDate(today))
    params.set("to", isoDate(today))
  }
  if (period === "custom") {
    params.set("from", customFrom)
    params.set("to", customTo)
  }
  if (period === "yesterday") {
    const yesterday = new Date(today)
    yesterday.setDate(today.getDate() - 1)
    params.set("from", isoDate(yesterday))
    params.set("to", isoDate(yesterday))
  }
  if (period === "7" || period === "30") {
    const from = new Date(today)
    from.setDate(today.getDate() - Number(period) + 1)
    params.set("from", isoDate(from))
    params.set("to", isoDate(today))
  }
  return params
}

export function HistoryPage({ babyId, refreshKey, feedingType = "breast", onEdit }: HistoryPageProps) {
  const generation = useRef(0)
  const chartId = useId()
  const { locale, t } = useI18n()
  const [events, setEvents] = useState<BabyEvent[]>([])
  const moreBusy = useRef(false)
  const pending = useRef<AbortController | null>(null)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loadError, setLoadError] = useState("")
  const [total, setTotal] = useState(0)
  const swipe = useRef<[number,number] | null>(null)
  const [period, setPeriod] = useState("today")
  const [customFrom, setCustomFrom] = useState(() => isoDate(new Date()))
  const [customTo, setCustomTo] = useState(() => isoDate(new Date()))
  const [selectedTypes, setSelectedTypes] = useState<EventType[]>([])
  const storageKey = `bc.history.${isDemoMode ? "demo" : "local"}.${babyId}.${currentParent?.id ?? "family"}`
  const [authors, setAuthors] = useState<{ name: string; count: number }[]>([])
  const [caregiver, setCaregiver] = useState("all")
  const [search, setSearch] = useState("")
  const [loading, setLoading] = useState(true)
  const [statisticsEvents, setStatisticsEvents] = useState<BabyEvent[]>([])
  const [statisticsLoading, setStatisticsLoading] = useState(true)
  const [statisticsError, setStatisticsError] = useState("")
  const [statisticsRetry, setStatisticsRetry] = useState(0)
  const [showChart, setShowChart] = useState(false)
  const rangeError = period !== "custom" ? "" : !customFrom || !customTo
    ? t.history.incompleteRange
    : customFrom > customTo ? t.history.invalidRange : ""

  const params = useMemo(() => {
    const next = periodParams(period, customFrom, customTo)
    const olderWebKit = /OS 15[_\d]* like Mac OS X|Version\/15\..*Safari/.test(navigator.userAgent)
    next.set("limit", olderWebKit ? "30" : "100")
    if (babyId) next.set("baby_id", String(babyId))
    if (selectedTypes.length === 1) next.set("type", selectedTypes[0])
    if (selectedTypes.length > 1) next.set("types", selectedTypes.join(","))
    if (caregiver !== "all") next.set("caregiver", caregiver.slice(5))
    if (search.trim()) next.set("search", search.trim())
    return next
  }, [period, customFrom, customTo, selectedTypes, search, babyId, caregiver])

  const load = useCallback(async () => {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    const current = ++generation.current
    setLoading(true)
    setEvents([])
    setTotal(0)
    setLoadError("")
    setLoadingMore(false)
    moreBusy.current = false
    if (rangeError) { setLoading(false); return }
    try {
      const query = new URLSearchParams(params)
      query.set("authors", "1")
      const result = await api.events(query, controller.signal)
      if (current !== generation.current) return
      setAuthors(result.authors ?? [])
      setEvents(result.events)
      setTotal(result.total)
    } catch (error) {
      if (current === generation.current && !(error instanceof DOMException && error.name === "AbortError")) setLoadError(localizedErrorMessage(error, t, t.history.unavailable))
    } finally {
      if (current === generation.current) setLoading(false)
    }
  }, [params, rangeError, t])

  const loadMore = async () => {
    if (moreBusy.current || loading) return
    moreBusy.current = true
    setLoadingMore(true)
    setLoadError("")
    const current = generation.current
    const next = new URLSearchParams(params)
    next.set("offset", String(events.length))
    try {
      const result = await api.events(next, pending.current?.signal)
      if (current !== generation.current) return
      setEvents(previous => {
        const ids = new Set(previous.map(event => event.id))
        return [...previous, ...result.events.filter(event => !ids.has(event.id))]
      })
      setTotal(result.total)
    } catch (error) {
      if (current === generation.current) setLoadError(localizedErrorMessage(error, t, t.history.unavailable))
    } finally {
      if (current === generation.current) { moreBusy.current = false; setLoadingMore(false) }
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(load, search ? 250 : 0)
    return () => { window.clearTimeout(timer); pending.current?.abort(); generation.current += 1 }
  }, [load, search, refreshKey])

  useEffect(() => {
    let active = true
    const controller = new AbortController()
    setStatisticsLoading(true)
    setStatisticsEvents([])
    setStatisticsError("")
    if (rangeError) { setStatisticsLoading(false); return }
    const statsParams = new URLSearchParams(params)
    statsParams.set("sleep_overlap", "1")
    const timer = window.setTimeout(() => {
      fetchAllEvents(statsParams, controller.signal)
      .then((filteredEvents) => {
        if (active) setStatisticsEvents(filteredEvents)
      })
      .catch((error) => {
        if (active && !(error instanceof DOMException && error.name === "AbortError")) setStatisticsError(localizedErrorMessage(error, t, t.history.unavailable))
      })
      .finally(() => {
        if (active) setStatisticsLoading(false)
      })
    }, search ? 250 : 0)
    return () => { window.clearTimeout(timer); active = false; controller.abort() }
  }, [params, rangeError, refreshKey, statisticsRetry, t, search])

  const groups = useMemo(() => groupEventsByDay(events), [events])
  const statistics = useMemo(() => calculateHistoryStatistics(statisticsEvents), [statisticsEvents])
  const chart = useMemo(() => showChart && !rangeError && !statisticsLoading && !statisticsError
    ? buildHistoryChart(statisticsEvents, selectedTypes, params.get("from") ?? undefined, params.get("to") ?? undefined)
    : null, [showChart, rangeError, statisticsLoading, statisticsError, statisticsEvents, selectedTypes, params])
  const exportParams = new URLSearchParams(params)
  exportParams.delete("limit")
  exportParams.set("locale", locale)
  if (babyId) exportParams.set("baby_id", String(babyId))

  const exportDemoCsv = async () => {
    const allEvents = await fetchAllEvents(exportParams)
    const header = ["started_at", "type", "value_real", "value_text", "notes", "caregiver"]
    const rows = allEvents.map((event) => header.map((key) => {
      const raw = String(event[key as keyof BabyEvent] ?? "")
      const value = /^\s*[=+@-]/.test(raw) ? "'" + raw : raw
      return `"${value.split("\"").join("\"\"")}"`
    }).join(","))
    const blob = new Blob([[header.join(","), ...rows].join("\n")], { type: "text/csv;charset=utf-8" })
    const link = document.createElement("a")
    link.href = URL.createObjectURL(blob)
    link.download = "BabyCare_demo_export.csv"
    link.click()
    URL.revokeObjectURL(link.href)
  }

  return (
    <div className="space-y-5" onTouchStart={e=>{
      swipe.current=(e.target as HTMLElement).closest("input,select,[role=slider]")?null:[e.touches[0].clientX,e.touches[0].clientY]
    }} onTouchEnd={e=>{
      if(!swipe.current || !(period==="today" || period==="yesterday" || (period==="custom" && customFrom===customTo && customFrom))) return
      const dx=e.changedTouches[0].clientX-swipe.current[0],dy=e.changedTouches[0].clientY-swipe.current[1]
      swipe.current=null
      if(Math.abs(dx)<70 || Math.abs(dy)*1.5>Math.abs(dx))return
      const day=period==="custom"?new Date(customFrom+"T12:00:00"):new Date()
      day.setDate(day.getDate()+(dx>0?-1:1)-(period==="yesterday"?1:0))
      if(isoDate(day)>isoDate(new Date()))return
      setPeriod("custom");setCustomFrom(isoDate(day));setCustomTo(isoDate(day))
    }}>
      <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight">{t.history.title}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{total} {total > 1 ? t.history.matchingPlural : t.history.matchingSingular}</p>
        </div>
        {rangeError ? <Button className="h-11" disabled><Download /> {isDemoMode ? t.ux.exportCsv : t.history.exportExcel}</Button> : isDemoMode ? (
          <Button className="h-11" onClick={() => exportDemoCsv().catch((error) => toast.error(localizedErrorMessage(error, t, t.history.unavailable)))}>
            <Download /> {t.ux.exportCsv}
          </Button>
        ) : (
          <Button className="h-11" asChild>
            <a href={`/api/export/xlsx?${exportParams}`} download><Download /> {t.history.exportExcel}</a>
          </Button>
        )}
      </div>

      <Card>
        <CardContent className="grid gap-3 p-4 md:grid-cols-[12rem_14rem_1fr]">
          <Select value={period} onValueChange={setPeriod}>
            <SelectTrigger aria-label={t.ux.period} className="h-12 w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="today">{t.history.periods.today}</SelectItem>
              <SelectItem value="yesterday">{t.history.periods.yesterday}</SelectItem>
              <SelectItem value="7">{t.history.periods.seven}</SelectItem>
              <SelectItem value="30">{t.history.periods.thirty}</SelectItem>
              <SelectItem value="custom">{t.history.periods.custom}</SelectItem>
              <SelectItem value="all">{t.history.periods.all}</SelectItem>
            </SelectContent>
          </Select>
          <Popover>
            <PopoverTrigger asChild>
              <Button aria-label={t.history.dataTypes} variant="outline" className="h-12 w-full justify-between">
                <span className="truncate">{selectedTypes.length ? selectedTypes.map((value) => t.eventLabels[value]).join(", ") : t.history.allTypes}</span>
                <ChevronDown className="size-4 shrink-0" aria-hidden="true" />
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] p-3">
              <fieldset>
                <legend className="px-2 text-sm font-semibold">{t.history.dataTypes}</legend>
                <p className="px-2 py-2 text-xs text-muted-foreground">{t.history.mixTypesHint}</p>
                <Button variant="outline" className="mb-2 min-h-11 w-full" aria-pressed={!selectedTypes.length} onClick={() => setSelectedTypes([])}>{t.history.allTypes}</Button>
                <div className="max-h-72 overflow-y-auto">
                  {(Object.keys(EVENT_LABELS) as EventType[]).map((value) => (
                    <label key={value} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm hover:bg-muted">
                      <input type="checkbox" className="size-4 accent-primary" checked={selectedTypes.includes(value)} onChange={() => setSelectedTypes((previous) => previous.includes(value) ? previous.filter((item) => item !== value) : [...previous, value])} />
                      {t.eventLabels[value]}
                    </label>
                  ))}
                </div>
              </fieldset>
            </PopoverContent>
          </Popover>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input aria-label={t.history.searchPlaceholder} className="h-12 pl-9" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t.history.searchPlaceholder} />
          </div>
          <select aria-label={t.history.author} value={caregiver} onChange={event => setCaregiver(event.target.value)}
            className="h-12 w-full min-w-0 rounded-lg border bg-background px-3 text-sm md:col-span-2">
            <option value="all">{t.history.allAuthors}</option>
            {authors.map(({ name, count }) => (
              <option key={name} value={"name:" + name}>{name || t.history.unsigned} ({count})</option>
            ))}
            {caregiver !== "all" && !authors.some(item => "name:" + item.name === caregiver) && (
              <option value={caregiver}>{caregiver.slice(5) || t.history.unsigned} (0)</option>
            )}
          </select>
          <Button className="h-12" variant="outline" onClick={() => {
            setPeriod("today")
            setSelectedTypes([])
            setSearch("")
            setCaregiver("all")
            setCustomFrom(isoDate(new Date()))
            setCustomTo(isoDate(new Date()))
          }}>{t.history.resetFilters}</Button>
          {period === "custom" ? <div className="grid grid-cols-2 gap-3 md:col-span-3">
            <label className="space-y-1 text-sm"><span>{t.history.fromDate}</span><Input type="date" className="h-12" value={customFrom} max={customTo || undefined} aria-invalid={Boolean(rangeError)} onChange={(event) => setCustomFrom(event.target.value)} /></label>
            <label className="space-y-1 text-sm"><span>{t.history.toDate}</span><Input type="date" className="h-12" value={customTo} min={customFrom || undefined} aria-invalid={Boolean(rangeError)} onChange={(event) => setCustomTo(event.target.value)} /></label>
          </div> : null}
          {rangeError ? <p role="alert" className="text-sm text-destructive md:col-span-3">{rangeError}</p> : null}
          <HistoryPresets key={storageKey} storageKey={storageKey} invalid={Boolean(rangeError)}
            filters={{ period, customFrom, customTo, selectedTypes, search, caregiver }}
            onApply={item => {
              setPeriod(item.period)
              setCustomFrom(item.customFrom)
              setCustomTo(item.customTo)
              setSelectedTypes(item.selectedTypes)
              setSearch(item.search)
              setCaregiver(item.caregiver)
            }} />
          <p className="text-xs text-muted-foreground md:col-span-3">{t.history.sharedFilters}</p>
        </CardContent>
      </Card>

      <section aria-label={t.history.milkConsumed} className="rounded-2xl border bg-card p-5">
        <div className="flex items-center gap-3">
          <Milk className="size-6 text-chart-2" aria-hidden="true" />
          <h3 className="text-base font-semibold">{t.history.milkConsumed}</h3>
        </div>
        <p className="mt-3 text-3xl font-semibold tabular-nums">{statisticsLoading || statisticsError || rangeError ? "—" : `${new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-US", { maximumFractionDigits: 1 }).format(statistics.bottle.totalQuantityMl)} ml`}</p>
        <p className="mt-2 text-sm text-muted-foreground">{t.history.milkVolumeHint}</p>
        {statisticsError ? <div role="alert" className="mt-3 text-sm"><p>{statisticsError}</p><Button className="mt-2 min-h-11" variant="outline" onClick={() => setStatisticsRetry((value) => value + 1)}>{t.ux.retry}</Button></div> : null}
      </section>

      {!rangeError && !statisticsError && !statisticsLoading && (
        <DailySummary from={params.get("from") ?? undefined} to={params.get("to") ?? undefined} events={statisticsEvents} filtered={selectedTypes.length > 0 || caregiver !== "all" || Boolean(search.trim())} />
      )}

      <section aria-label={t.history.chartTitle} className="rounded-2xl border bg-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-base font-semibold"><ChartNoAxesCombined className="size-5 text-primary" aria-hidden="true" />{t.history.chartTitle}</h3>
          <Button variant="outline" className="min-h-11" aria-expanded={showChart} aria-controls={chartId} onClick={() => setShowChart((value) => !value)}>{showChart ? t.history.hideChart : t.history.showChart}</Button>
        </div>
        {showChart ? <div id={chartId} className="mt-4 space-y-4">
          <p className="text-sm text-muted-foreground">{t.history.chartHint}</p>
          {rangeError ? <p className="text-sm text-muted-foreground">{rangeError}</p> : statisticsLoading
            ? <ContentLoading label={t.history.loading} /> : statisticsError
              ? <p className="text-sm text-muted-foreground">{statisticsError}</p> : chart
                ? <HistoryChart buckets={chart.buckets} granularity={chart.granularity} series={chart.types.map((type) => ({ type, unit: historyChartUnit(type) }))} /> : null}
        </div> : null}
      </section>

      {!rangeError && !statisticsError ? <HistoryStatistics statistics={statistics} statisticsLoading={statisticsLoading} feedingType={feedingType} /> : null}


      {loadError ? <div role="alert" className="rounded-xl border border-destructive/40 p-3 text-sm"><p>{loadError}</p><Button className="mt-2 min-h-11" variant="outline" onClick={() => void (events.length ? loadMore() : load())}>{t.ux.retry}</Button></div> : null}
      <p role="status" className="text-sm text-muted-foreground">{loading ? t.history.loading : interpolate(t.ux.showing, { count: events.length, total })}</p>
      <Card>
        <CardContent className="p-3 sm:p-5">
          {loading ? (
            <ContentLoading label={t.history.loading} />
          ) : events.length === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">{t.history.empty}</p>
          ) : Object.entries(groups).map(([key, dayEvents], groupIndex) => (
            <div key={key}>
              {groupIndex > 0 && <Separator className="my-4" />}
              <h3 className="px-2 py-2 text-xs font-semibold tracking-[.14em] text-muted-foreground">{dayHeading(key, locale)}</h3>
              {dayEvents?.map((event) => <EventRow key={event.id} event={event} onClick={() => onEdit(event)} />)}
            </div>
          ))}
        </CardContent>
      </Card>
      {!loading && events.length < total ? <Button className="min-h-12 w-full" variant="outline" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? t.history.loading : t.ux.loadMore}</Button> : null}
    </div>
  )
}
