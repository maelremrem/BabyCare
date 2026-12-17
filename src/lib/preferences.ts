import { useEffect, useState } from "react"

export interface Preferences {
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

const defaults: Preferences = {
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

const key = (id: number) => "babycare.home." + id
export function preferences(id: number) {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(key(id)) || "{}") } as Preferences
  } catch {
    return defaults
  }
}

export function usePreferences(id = 0) {
  const [prefs, set] = useState(() => preferences(id))
  useEffect(() => {
    const read = () => set(preferences(id))
    read()
    window.addEventListener("babycare-home", read)
    window.addEventListener("storage", read)
    return () => {
      window.removeEventListener("babycare-home", read)
      window.removeEventListener("storage", read)
    }
  }, [id])
  function change(patch: Partial<Preferences>) {
    const next = { ...prefs, ...patch }
    set(next)
    try {
      localStorage.setItem(key(id), JSON.stringify(next))
      window.dispatchEvent(new Event("babycare-home"))
    } catch {
      /* Session only */
    }
  }
  return [prefs, change] as const
}

export function inNightMode(prefs: Preferences, now: Date) {
  const time = String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0")
  return (
    prefs.night &&
    (prefs.start < prefs.end ? time >= prefs.start && time < prefs.end : time >= prefs.start || time < prefs.end)
  )
}
