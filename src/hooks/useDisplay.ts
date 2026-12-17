import { useState } from "react"
import { useScreenWakeLock } from "./useScreenWakeLock"

const SCREEN_AWAKE_PREFERENCES_STORAGE_KEY = "babycare-screen-awake-preferences"

interface ScreenAwakePreferences {
  enabled: boolean
  videoFallback: boolean
}

function readScreenAwakePreferences(): ScreenAwakePreferences {
  try {
    const stored = window.localStorage.getItem(SCREEN_AWAKE_PREFERENCES_STORAGE_KEY)
    if (!stored) return { enabled: true, videoFallback: false }
    const parsed = JSON.parse(stored) as Partial<ScreenAwakePreferences>
    return {
      enabled: parsed.enabled !== false,
      videoFallback: parsed.videoFallback === true
    }
  } catch {
    return { enabled: true, videoFallback: false }
  }
}

function saveScreenAwakePreferences(preferences: ScreenAwakePreferences) {
  try {
    window.localStorage.setItem(SCREEN_AWAKE_PREFERENCES_STORAGE_KEY, JSON.stringify(preferences))
  } catch {
    // The preference remains active for this session if storage is unavailable.
  }
}

export function useDisplay(hasTimer: boolean, wall: boolean) {
  const [prefs, setPrefs] = useState(readScreenAwakePreferences)
  const preventSleep = wall || (prefs.enabled && hasTimer)
  const { activateVideoFallback, deactivateVideoFallback } = useScreenWakeLock(
    preventSleep,
    prefs.enabled && prefs.videoFallback
  )
  function change(patch: Partial<ScreenAwakePreferences>) {
    const next = { ...prefs, ...patch }
    setPrefs(next)
    saveScreenAwakePreferences(next)
  }
  return {
    activateVideoFallback,
    deactivateVideoFallback,
    controls: {
      preventSleepDuringTimer: prefs.enabled,
      wakeLockVideoFallback: prefs.videoFallback,
      onPreventSleepDuringTimerChange: (enabled: boolean) => {
        if (!enabled) deactivateVideoFallback()
        change({ enabled })
      },
      onWakeLockVideoFallbackChange: (videoFallback: boolean) => {
        if (videoFallback && preventSleep) activateVideoFallback(true)
        change({ videoFallback })
      }
    }
  }
}
