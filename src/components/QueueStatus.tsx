import { useEffect, useState } from "react"
import { flushPending } from "@/lib/api"
import { discard, pending, type Submission } from "@/lib/outbox"
import { useI18n } from "@/lib/i18n"
import { Button } from "./ui/button"

export function QueueStatus({ id, stamp, connected }: { id: number; stamp: string; connected: boolean }) {
  const { t, locale } = useI18n()
  const fr = locale === "fr"
  const [rows, setRows] = useState<Submission[]>([])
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
      flushPending(id, stamp)
        .then(() => {
          if (active) setFailed(false)
        })
        .catch(() => {
          if (active) setFailed(true)
        })
    }
    void read()
    sync()
    const timer = setInterval(sync, 30000)
    window.addEventListener("babycare-queue", read)
    window.addEventListener("online", sync)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener("babycare-queue", read)
      window.removeEventListener("online", sync)
    }
  }, [id, stamp, connected, retry])
  if (!rows.length) return null
  return (
    <details className="mx-auto w-full max-w-6xl bg-amber-500/10 px-4 py-2 text-sm text-amber-300">
      <summary className="cursor-pointer">
        {rows.length} {fr ? "en attente sur cet appareil" : "pending on this device"}{" "}
        {failed && (fr ? "· Vérifier l’historique" : "· Check history")}
      </summary>
      {rows.map((row) => (
        <div key={row.id} className="flex items-center justify-between gap-2">
          {new Date(row.payload.started_at!).toLocaleString()} · {t.eventLabels[row.payload.type]}{" "}
          {row.payload.value_real ?? row.payload.value_text}
          <Button
            variant="ghost"
            onClick={() => {
              if (confirm(fr ? "Retirer cet envoi de la file locale ?" : "Remove pending entry?"))
                void discard(row.id)
            }}
          >
            {fr ? "Retirer" : "Discard"}
          </Button>
        </div>
      ))}
      <Button onClick={() => setRetry((r) => r + 1)}>{t.ux.retry}</Button>
    </details>
  )
}
