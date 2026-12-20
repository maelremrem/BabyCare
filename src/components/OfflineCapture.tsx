import { useState } from "react"
import { OfflineForm } from "./OfflineForm"
import { QueueStatus } from "./QueueStatus"
import { cacheTimer, cachedTimer, enqueue, requestId, offlineProfile, type Submission } from "@/lib/outbox"
import { preferences } from "@/lib/preferences"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import type { EventPayload } from "@/lib/types"

export function OfflineCapture({ fr }: { fr: boolean }) {
  const [timer, setTimer] = useState(cachedTimer)
  const [profile] = useState(offlineProfile)
  const [amount, setAmount] = useState("150")
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)
  if (!profile || !preferences(profile.id).offline) return null
  async function save(payload: EventPayload, localTimer = false, stop?: Submission["stop"]) {
    const session = offlineProfile()
    if (
      busy ||
      !session ||
      session.stamp !== profile?.stamp ||
      session.id !== profile.id ||
      !preferences(session.id).offline
    )
      return false
    setBusy(true)
    try {
      const created = Date.now()
      await enqueue({
        id: requestId(),
        babyId: session.id,
        stamp: session.stamp,
        caregiver: preferences(session.id).name,
        created,
        localTimer,
        stop,
        payload: { started_at: new Date(created).toISOString(), ...payload }
      })
      if (stop) {
        cacheTimer(session.id, session.stamp)
        setTimer(null)
      }
      setMessage(
        (fr ? "En attente sur cet appareil" : "Pending on this device") +
          " · " +
          new Date(created).toLocaleTimeString()
      )
      return true
    } catch {
      setMessage(fr ? "Échec du stockage" : "Storage failure")
      return false
    } finally {
      setBusy(false)
    }
  }
  return (
    <fieldset disabled={busy} className="min-w-0 space-y-3 rounded-xl border p-3 text-sm">
      <legend>
        {fr ? "Saisie hors ligne · profil" : "Offline entry · profile"} #{profile.id}
      </legend>
      {timer && (
        <Button
          variant="outline"
          onClick={() =>
            save(
              { type: timer.type, started_at: timer.started_at, ended_at: new Date().toISOString() },
              false,
              { id: timer.id, expected: timer.updated_at }
            )
          }
        >
          {fr ? "Arrêter le chrono en cours" : "Stop active timer"} ·{" "}
          {new Date(timer.started_at).toLocaleTimeString()}
        </Button>
      )}
      <div className="flex items-center gap-2">
        <Input
          aria-label="ml"
          type="number"
          min={1}
          max={1000}
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
        <Button
          disabled={!(Number(amount) >= 1 && Number(amount) <= 1000)}
          onClick={() => save({ type: "bottle", value_real: Number(amount) })}
        >
          {fr ? "Biberon" : "Bottle"} · ml
        </Button>
      </div>
      <div className="flex flex-wrap gap-2">
        {["urine", "stool", "mixed"].map((kind, i) => (
          <Button
            key={kind}
            variant="outline"
            onClick={() => save({ type: "diaper", metadata: { diaper_type: kind } })}
          >
            {(fr ? ["Urine", "Selles", "Mixte"] : ["Wet", "Stool", "Mixed"])[i]}
          </Button>
        ))}
      </div>
      <OfflineForm fr={fr} save={save} />
      <QueueStatus id={profile.id} stamp={profile.stamp} connected={false} timersOnly />
      <p role="status">{message}</p>
    </fieldset>
  )
}
