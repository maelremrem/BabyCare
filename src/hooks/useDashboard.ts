import { currentParent } from "@/lib/identity"
import { useEffect, useState } from "react"
import { toast } from "sonner"
import { isDemoMode, journal } from "@/lib/api"
import { inNightMode, type Preferences } from "@/lib/preferences"
import { midnight } from "../../server/metrics.js"
import type { BabyEvent } from "@/lib/types"

export interface Dashboard {
  baby_id: number
  next_bottle: string | null
  milk_stock: { low: boolean; left: number } | null
  diaper_stock: { low: boolean; left: number } | null
  reminders: BabyEvent[]
}

export function useDashboard(id: number, refreshKey: number, prefs: Preferences, refresh: () => Promise<void>) {
  const [dashboard, setDashboard] = useState<Dashboard>()
  useEffect(() => {
    try {
      if (!currentParent && prefs.offline && id && !isDemoMode) sessionStorage.setItem("babycare-trusted", String(id))
      else if (id) {
        sessionStorage.removeItem("babycare-trusted")
        sessionStorage.removeItem("babycare-timer")
      }
    } catch {
      /* Offline collection requires storage */
    }
  }, [prefs.offline, id])
  useEffect(() => {
    if (!id || isDemoMode) return
    let active = true
    journal<Dashboard>("dashboard")
      .then((data) => {
        if (active) setDashboard(data)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [id, refreshKey])
  useEffect(() => {
    function tick() {
      const now = new Date()
      document.documentElement.classList.toggle("night-mode", inNightMode(prefs, now))
      if (dashboard?.baby_id !== id || !prefs.reminders) return
      for (const row of dashboard.reminders) {
        const key = "bc-notified-" + id + "-" + row.id + "-" + row.metadata?.due
        if (Date.parse(String(row.metadata?.due)) > +now) break
        try {
          if (localStorage.getItem(key)) continue
          localStorage.setItem(key, "1")
          toast(row.value_text)
        } catch {
          break
        }
      }
    }
    document.documentElement.dataset.display = prefs.wall ? "wall" : prefs.compact ? "compact" : "standard"
    document.addEventListener("visibilitychange", tick)
    tick()
    const timer = setInterval(tick, 30000)
    return () => {
      clearInterval(timer)
      document.removeEventListener("visibilitychange", tick)
      delete document.documentElement.dataset.display
      document.documentElement.classList.remove("night-mode")
    }
  }, [prefs, id, dashboard])
  useEffect(() => {
    let timer: number
    function schedule() {
      timer = window.setTimeout(
        () => {
          void refresh().catch(() => undefined)
          schedule()
        },
        +midnight(new Date(), 1) - Date.now() + 1000
      )
    }
    schedule()
    return () => clearTimeout(timer)
  }, [refresh])
  return dashboard?.baby_id === id ? dashboard : undefined
}
