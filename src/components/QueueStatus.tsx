import { useEffect, useState } from "react"
import { flushPending } from "@/lib/api"
import { discard, revise, pending, type Submission } from "@/lib/outbox"
import { useI18n } from "@/lib/i18n"
import { Button } from "./ui/button"

export function QueueStatus({
  id,
  stamp,
  connected,
  timersOnly = false
}: {
  id: number
  stamp: string
  connected: boolean
  timersOnly?: boolean
}) {
  const { t, locale } = useI18n()
  const fr = locale === "fr"
  const [entries, setRows] = useState<Submission[]>([])
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!stamp || typeof indexedDB === "undefined") return
    let active = true
    const read = () =>
      pending(id, stamp)
        .then((entries) => {
          if (active) setRows(entries)
        })
        .catch(() => {
          if (active) setFailed(true)
        })
    const sync = () => {
      if (!connected || !navigator.onLine) return
      setBusy(true)
      flushPending(id, stamp)
        .then(() => {
          if (active) setFailed(false)
        })
        .catch(() => {
          if (active) setFailed(true)
        })
        .finally(() => {
          if (active) setBusy(false)
        })
    }
    void read()
    sync()
    const timer = setInterval(sync, 30000)
    window.addEventListener("babycare-queue", read)
    window.addEventListener("babycare-sync", sync)
    window.addEventListener("online", sync)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener("babycare-queue", read)
      window.removeEventListener("babycare-sync", sync)
      window.removeEventListener("online", sync)
    }
  }, [id, stamp, connected, retry])
  const rows = timersOnly ? entries.filter((row) => row.localTimer) : entries
  if (!rows.length) return null
  const review = rows.some((row) => row.conflict || row.localTimer)
  async function resolve(row: Submission, changes: Partial<Submission>) {
    try {
      await revise(row, changes)
      setRetry((r) => r + 1)
    } catch {
      setFailed(true)
    }
  }
  return (
    <details
      key={String(review)}
      open={review}
      className="mx-auto w-full max-w-6xl bg-amber-500/10 px-4 py-2 text-sm text-foreground"
    >
      <summary className="cursor-pointer py-2">
        {rows.length} {fr ? "en attente sur cet appareil" : "pending on this device"}{" "}
        {failed && (fr ? "· Synchronisation interrompue" : "· Sync interrupted")}
      </summary>
      {rows.map((row) => (
        <div key={row.id} className="flex flex-wrap items-center gap-2 border-t py-2">
          <p className="min-w-0 flex-auto break-words">
            {new Date(row.payload.started_at!).toLocaleString()} · {t.eventLabels[row.payload.type]}{" "}
            {row.payload.value_real ?? row.payload.value_text}
            {row.stop && (fr ? " · Arrêt en attente" : " · Stop pending")}
          </p>
          {row.localTimer && (
            <Button
              disabled={busy}
              onClick={() =>
                resolve(row, {
                  localTimer: false,
                  payload: { ...row.payload, ended_at: new Date().toISOString() }
                })
              }
            >
              {fr ? "Arrêter le chrono local" : "Stop local timer"}
            </Button>
          )}
          {row.conflict && (
            <div role="alert" className="w-full space-y-2">
              <p>
                {row.conflict === "possible_duplicate"
                  ? fr
                    ? "Doublon possible"
                    : "Possible duplicate"
                  : row.conflict === "timer_overlap" || row.conflict === "timer_already_completed"
                    ? fr
                      ? "Conflit de chronomètre"
                      : "Timer conflict"
                    : fr
                      ? "Saisie refusée"
                      : "Entry rejected"}{" "}
                · {fr ? "Vérifiez l’historique avant de continuer." : "Check the history before continuing."}
              </p>
              {row.conflict === "possible_duplicate" && row.payload.type !== "tooth" && !row.confirmed ? (
                <Button
                  disabled={busy}
                  variant="outline"
                  onClick={() => {
                    if (
                      confirm(
                        fr ? "Enregistrer une deuxième saisie distincte ?" : "Save a separate second entry?"
                      )
                    )
                      void resolve(row, { confirmed: true, conflict: undefined })
                  }}
                >
                  {fr ? "Conserver les deux" : "Keep both"}
                </Button>
              ) : (
                <Button
                  disabled={busy}
                  variant="outline"
                  onClick={() => resolve(row, { conflict: undefined })}
                >
                  {t.ux.retry}
                </Button>
              )}
            </div>
          )}
          <Button
            disabled={busy}
            variant="ghost"
            onClick={() => {
              if (confirm(fr ? "Retirer cet envoi de la file locale ?" : "Remove pending entry?"))
                void discard(row.id)
                  .then(() => {
                    if (row.stop)
                      window.dispatchEvent(
                        new CustomEvent("babycare-stop-discarded", { detail: row.stop.id })
                      )
                  })
                  .catch(() => setFailed(true))
            }}
          >
            {fr ? "Retirer" : "Discard"}
          </Button>
        </div>
      ))}
      <Button disabled={busy} onClick={() => setRetry((r) => r + 1)}>
        {t.ux.retry}
      </Button>
    </details>
  )
}
