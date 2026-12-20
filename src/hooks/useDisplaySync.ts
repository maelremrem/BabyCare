import { useEffect, useState } from "react"
import { ApiError, displayRequest, isDemoMode, type DisplayRecord } from "@/lib/api"
import { currentParent } from "@/lib/identity"
import { preferences, savePreferences, sharedDisplay, type Preferences } from "@/lib/preferences"

export function reconcile(local: Preferences, remote: DisplayRecord) {
  const current = JSON.stringify(sharedDisplay(local))
  const baseline = local.sync?.baseline
  if (!remote.data) return baseline ? "conflict" : "upload"
  const incoming = JSON.stringify(sharedDisplay(remote.data))
  if (current === incoming) return "same"
  if (current === baseline) return "download"
  if (incoming === baseline) return "upload"
  return "conflict"
}

export function useDisplaySync(id: number, stamp: string, prefs: Preferences) {
  const [status, setStatus] = useState<"waiting" | "ready" | "offline" | "invalid" | "conflict">("waiting")
  const [retry, setRetry] = useState(0)
  const scope = [id, stamp, currentParent?.id ?? 0].join("/")
  const [pending, setConflict] = useState<{ scope: string; record: DisplayRecord } | null>(null)
  const conflict = pending?.scope === scope ? pending.record : null
  const enabled = !!stamp && stamp === prefs.sync?.stamp && !isDemoMode
  const owner = currentParent?.id ?? 0
  useEffect(() => {
    if (!id || !enabled) return
    let active = true
    let busy = false
    const relevant = () =>
      active && (currentParent?.id ?? 0) === owner && preferences(id).sync?.stamp === stamp
    async function sync() {
      if (busy || document.hidden || !relevant()) return
      busy = true
      try {
        let record = await displayRequest(id, stamp, owner)
        if (!relevant()) return
        const local = preferences(id)
        const decision = reconcile(local, record)
        if (decision === "conflict") {
          setConflict({ scope, record })
          setStatus("conflict")
          return
        }
        if (decision === "upload") {
          record = await displayRequest(id, stamp, owner, {
            revision: record.revision,
            data: sharedDisplay(local)
          })
          if (!relevant()) return
        }
        const data = sharedDisplay(record.data!)
        const baseline = JSON.stringify(data)
        if (
          decision === "download" ||
          local.sync?.revision !== record.revision ||
          local.sync?.baseline !== baseline
        ) {
          savePreferences(id, {
            ...(decision === "download" ? data : {}),
            sync: { stamp, revision: record.revision, baseline }
          })
        }
        setConflict(null)
        setStatus("ready")
      } catch (error) {
        if (!active) return
        if (error instanceof ApiError && error.code === "display_conflict") setRetry((r) => r + 1)
        else setStatus(error instanceof ApiError && error.status === 400 ? "invalid" : "offline")
      } finally {
        busy = false
      }
    }
    const start = setTimeout(sync, 550)
    const timer = setInterval(sync, 30000)
    window.addEventListener("online", sync)
    document.addEventListener("visibilitychange", sync)
    return () => {
      active = false
      clearTimeout(start)
      clearInterval(timer)
      window.removeEventListener("online", sync)
      document.removeEventListener("visibilitychange", sync)
    }
  }, [id, stamp, owner, enabled, prefs, retry, scope])
  function toggle(on: boolean) {
    savePreferences(id, { sync: on ? { stamp, revision: 0, baseline: "" } : undefined })
    setConflict(null)
    setStatus("waiting")
  }
  function resolve(local: boolean) {
    if (!enabled || !conflict) return
    const data = conflict.data ? sharedDisplay(conflict.data) : null
    savePreferences(id, {
      ...(!local && data ? data : {}),
      sync: { stamp, revision: conflict.revision, baseline: data ? JSON.stringify(data) : "" }
    })
    setConflict(null)
    setStatus("waiting")
  }
  return {
    enabled,
    status: status === "conflict" && !conflict ? ("waiting" as const) : status,
    toggle,
    resolve,
    canDownload: !!conflict?.data,
    retry: () => setRetry((r) => r + 1)
  }
}
export type DisplaySync = ReturnType<typeof useDisplaySync>
