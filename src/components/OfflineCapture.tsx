import { useState } from "react"
import { enqueue, requestId } from "@/lib/outbox"
import { preferences } from "@/lib/preferences"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import type { EventPayload } from "@/lib/types"

function offlineProfile() {
  try {
    const { id, stamp, until } = JSON.parse(sessionStorage.getItem("babycare-session") || "{}")
    if (
      stamp &&
      until > Date.now() &&
      preferences(id).offline &&
      String(id) === sessionStorage.getItem("babycare-trusted")
    )
      return { id: Number(id), stamp: String(stamp) }
  } catch {
    return null
  }
  return null
}

export function OfflineCapture({ fr }: { fr: boolean }) {
  const [profile] = useState(offlineProfile)
  const [amount, setAmount] = useState("150")
  const [message, setMessage] = useState("")
  const [busy, setBusy] = useState(false)
  if (!profile) return null
  async function save(payload: EventPayload) {
    const session = offlineProfile()
    if (busy || !session || session.stamp !== profile?.stamp || session.id !== profile.id) return
    setBusy(true)
    try {
      const created = Date.now()
      await enqueue({
        id: requestId(),
        babyId: session.id,
        stamp: session.stamp,
        caregiver: preferences(session.id).name,
        created,
        payload: { ...payload, started_at: new Date(created).toISOString() }
      })
      setMessage(
        (fr ? "En attente sur cet appareil" : "Pending on this device") +
          " · " +
          new Date(created).toLocaleTimeString()
      )
    } catch {
      setMessage(fr ? "Échec du stockage" : "Storage failure")
    } finally {
      setBusy(false)
    }
  }
  return (
    <fieldset disabled={busy} className="space-y-3 rounded-xl border p-3 text-sm">
      <legend>
        {fr ? "Saisie hors ligne · profil" : "Offline entry · profile"} #{profile.id}
      </legend>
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
      <p role="status">{message}</p>
    </fieldset>
  )
}
