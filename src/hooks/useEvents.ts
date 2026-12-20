import { useCallback, useEffect, useRef, useState } from "react"
import { api } from "@/lib/api"
import { dateKey } from "@/lib/dates"
import type { BabyEvent } from "@/lib/types"

export function useEvents() {
  const generation = useRef(0)
  const [events, setEvents] = useState<BabyEvent[]>([])
  const [running, setRunning] = useState<BabyEvent[]>([])
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    const current = ++generation.current
    const history = await api.events(new URLSearchParams({ running: "1" }))
    const active = history.running ?? await api.running()
    if (current !== generation.current) return
    const cutoff = dateKey(new Date(Date.now()-86400000).toISOString())
    const rows = [...history.events]
    let page = history
    while (page.events.length && rows.length < page.total && dateKey(page.events[page.events.length - 1].started_at) >= cutoff) {
      page = await api.events(new URLSearchParams({ limit: "100", offset: String(rows.length) }))
      if (current !== generation.current) return
      rows.push(...page.events)
    }
    setEvents([...rows,...active.filter(timer=>!rows.some(row=>row.id===timer.id))])
    setRunning(active)
    setLoading(false)
  }, [])

  useEffect(() => {
    refresh().catch(() => setLoading(false))
    return () => { generation.current += 1 }
  }, [refresh])

  return { events, running, loading, refresh }
}
