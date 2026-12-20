import { useEffect, useState } from "react"

export function useClock(period = 1000, refreshToken?: unknown) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    let timer: number
    function tick() {
      window.clearTimeout(timer)
      if (document.hidden) return
      setNow(new Date())
      timer = window.setTimeout(tick, period - Date.now() % period)
    }
    tick()
    document.addEventListener("visibilitychange", tick)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener("visibilitychange", tick)
    }
  }, [period, refreshToken])
  return now
}
