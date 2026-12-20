import { currentParent } from "./identity"
import { useEffect, useState } from "react"

export interface Preferences {
  tiles: string[]
  visible: number
  compact: boolean
  nightOverride?: { enabled: boolean; until: number }
  sync?: { stamp: string; revision: number; baseline: string }
  name: string
  favorites: string
  night: boolean
  start: string
  end: string
  wall: boolean
  hidden: string[]
  wide: string[]
  order: string[]
  reminders: boolean
  offline: boolean
}

export const defaults: Preferences = {
  compact: false,
  tiles: [],
  visible: 0,
  name: "",
  favorites: "90, 120, 150, 180",
  night: false,
  start: "21:00",
  end: "07:00",
  wall: false,
  hidden: [],
  wide: ["bottle"],
  order: ["breast", "bottle", "diaper", "sleep", "day", "next"],
  reminders: true,
  offline: false
}

const key = (id: number) => "babycare.home." + id + (currentParent ? ".parent." + currentParent.id : "")
export type SharedDisplay = Pick<
  Preferences,
  "order" | "hidden" | "wide" | "tiles" | "visible" | "favorites" | "night" | "start" | "end"
>
export function sharedDisplay({
  order,
  hidden,
  wide,
  tiles,
  visible,
  favorites,
  night,
  start,
  end
}: SharedDisplay): SharedDisplay {
  return { order, hidden, wide, tiles, visible, favorites, night, start, end }
}

function legacyTiles() {
  try {
    const saved = JSON.parse(localStorage.getItem("babycare.action-tile-order.v1") || "[]")
    return Array.isArray(saved) ? [...new Set(saved.filter((k): k is string => typeof k === "string"))] : []
  } catch {
    return []
  }
}

export function savePreferences(id: number, patch: Partial<Preferences>) {
  const next = { ...preferences(id), ...patch }
  localStorage.setItem(key(id), JSON.stringify(next))
  window.dispatchEvent(new CustomEvent("babycare-home", { detail: key(id) }))
  return next
}

export function preferences(id: number) {
  try {
    const stored = JSON.parse(localStorage.getItem(key(id)) || "{}")
    const prefs = { ...defaults, tiles: legacyTiles(), ...stored } as Preferences
    if (!Array.isArray(prefs.tiles)) prefs.tiles = []
    return prefs
  } catch {
    return defaults
  }
}

export function usePreferences(id = 0) {
  const [prefs, set] = useState(() => preferences(id))
  useEffect(() => {
    const read = (event?: Event) => {
      if (event instanceof StorageEvent && event.key && event.key !== key(id)) return
      if (event instanceof CustomEvent && event.detail && event.detail !== key(id)) return
      set(preferences(id))
    }
    read()
    window.addEventListener("babycare-home", read)
    window.addEventListener("storage", read)
    return () => {
      window.removeEventListener("babycare-home", read)
      window.removeEventListener("storage", read)
    }
  }, [id])
  function change(patch: Partial<Preferences>) {
    try {
      savePreferences(id, patch)
      return true
    } catch {
      set({ ...prefs, ...patch })
      return false
    }
  }
  return [prefs, change] as const
}

export function inNightMode(prefs: Preferences, now: Date) {
  if (prefs.nightOverride && prefs.nightOverride.until > +now) return prefs.nightOverride.enabled
  if (!prefs.start || !prefs.end || prefs.start === prefs.end) return false
  const time = String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0")
  return (
    prefs.night &&
    (prefs.start < prefs.end
      ? time >= prefs.start && time < prefs.end
      : time >= prefs.start || time < prefs.end)
  )
}
