import { useState, type FormEvent } from "react"
import { toast } from "sonner"
import { api } from "@/lib/api"
import { useI18n, localizedErrorMessage } from "@/lib/i18n"
import { showSaved } from "@/lib/saved"
import { inventory } from "../../server/metrics.js"
import type { BabyEvent, EventPayload } from "@/lib/types"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { Textarea } from "./ui/textarea"
import { TimeChoices } from "./TimeChoices"

type Entry = "handover" | "food" | "tooth" | "milestone" | "medication" | "stock" | "nap" | "reminder"
interface Props {
  type: Entry
  events: BabyEvent[]
  onChanged: () => Promise<void>
  onEdit: (event: BabyEvent) => void
}

function localTime(ms: number) {
  const d = new Date(ms)
  return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

export function FamilyEntry({ type, events, onChanged, onEdit }: Props) {
  const { locale, t } = useI18n()
  const fr = locale === "fr"
  const [limit] = useState(() => localTime(Date.now()))
  const [busy, setBusy] = useState(false)
  const [ago, setAgo] = useState(0)
  const [tooth, setTooth] = useState("")
  const [kind, setKind] = useState<"milk" | "diapers">("milk")
  const [time, setTime] = useState(() => localTime(Date.now() - 3600000))
  const [end, setEnd] = useState(() => localTime(Date.now()))
  const stock = inventory(events, kind)
  const usingTime = ["nap", "milestone", "tooth"].includes(type)
  const labels = {
    medication: fr ? "Nom du médicament" : "Medication name",
    food: fr ? "Aliment proposé" : "Food offered",
    milestone: fr ? "Un nouveau souvenir" : "New memory",
    handover: fr ? "Message pour le relais" : "Note for the next caregiver",
    reminder: fr ? "Objet du rappel" : "Reminder",
    nap: "",
    tooth: "",
    stock: ""
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const form = e.currentTarget
    const fields = new FormData(form)
    const get = (k: string) => String(fields.get(k) || "").trim()
    const meta: NonNullable<BabyEvent["metadata"]> = {}
    const payload: EventPayload = {
      type,
      value_text: get("title") || null,
      notes: get("notes") || null,
      metadata: meta
    }
    if (usingTime) payload.started_at = new Date(time).toISOString()
    else if (ago) payload.started_at = new Date(Date.now() - ago * 60000).toISOString()
    if (type === "nap") {
      payload.ended_at = new Date(end).toISOString()
      meta.sleep_kind = get("night") ? "night" : "nap"
    }
    if (type === "food") {
      meta.allergen = get("allergen")
      meta.reaction = get("reaction")
    }
    if (type === "medication") meta.dose = get("dose")
    if (type === "reminder") meta.due = new Date(get("due")).toISOString()
    if (type === "tooth") payload.value_text = tooth
    if (type === "stock") {
      payload.value_real = Number(get("amount"))
      payload.value_text = kind
    }
    setBusy(true)
    try {
      const saved = await api.createEvent(payload)
      form.reset()
      setAgo(0)
      setTooth("")
      showSaved(saved, t.eventLabels[type], fr, onChanged)
      if (!saved.queued) await onChanged().catch(() => toast.warning(t.ux.refreshError))
    } catch (error) {
      toast.error(localizedErrorMessage(error, t, t.common.actionImpossible))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="min-w-0 space-y-3 rounded-2xl border bg-card p-4 text-sm" onSubmit={save}>
      <h3 className="font-semibold">
        {type === "nap" ? (fr ? "Sommeil terminé" : "Past sleep") : t.eventLabels[type]}
      </h3>
      {labels[type] && (
        <label className="grid gap-1">
          {labels[type]}
          {type === "handover" ? (
            <Textarea required name="title" maxLength={1000} />
          ) : (
            <Input required name="title" maxLength={140} />
          )}
        </label>
      )}
      {type === "reminder" && (
        <label className="grid gap-1">
          {fr ? "Échéance" : "Due"}
          <Input name="due" required type="datetime-local" />
        </label>
      )}
      {type === "medication" && (
        <>
          <label className="grid gap-1">
            {fr ? "Dose administrée, unité comprise" : "Dose given, including unit"}
            <Input name="dose" required maxLength={100} />
          </label>
          <p className="text-xs text-muted-foreground">
            {fr
              ? "Vérifiez les dernières prises dans le journal partagé."
              : "Check the last entries in the shared log."}
          </p>
        </>
      )}
      {type === "food" && (
        <>
          <label className="grid gap-1">
            {fr ? "Allergènes indiqués" : "Labelled allergens"}
            <Input name="allergen" maxLength={200} />
          </label>
          <label className="grid gap-1">
            {fr ? "Réaction observée" : "Observed reaction"}
            <Input name="reaction" maxLength={500} />
          </label>
        </>
      )}
      {type === "stock" && (
        <>
          <div className="flex gap-2">
            {(["milk", "diapers"] as const).map((item) => (
              <Button
                type="button"
                className="flex-1"
                key={item}
                variant={kind === item ? "default" : "outline"}
                onClick={() => setKind(item)}
              >
                {item === "milk" ? (fr ? "Lait (ml)" : "Milk (ml)") : fr ? "Couches" : "Diapers"}
              </Button>
            ))}
          </div>
          {stock && (
            <p className={stock.low ? "text-amber-400" : "text-primary"}>
              {fr ? "Reste estimé" : "Estimated left"} · {stock.left} {kind === "milk" ? "ml" : ""}{" "}
              {stock.days !== null && "≈ " + stock.days.toFixed(1) + (fr ? " j" : " d")}
            </p>
          )}
          <label className="grid gap-1">
            {fr ? "Nouveau total disponible" : "New total on hand"}
            <Input key={kind} name="amount" required type="number" min={0} step={1} max={10000000} />
          </label>
          <p className="text-xs text-muted-foreground">
            {fr
              ? "Chaque biberon ou couche est déduit du dernier inventaire. Le lait est compté en ml prêts à boire. Estimation sur les jours renseignés de la semaine passée."
              : "Bottles and diapers count down from the latest inventory. Milk is in ready-to-drink ml. Days left use logged days in the past week."}
          </p>
        </>
      )}
      {type === "tooth" && (
        <div className="mx-auto max-w-sm py-2 text-center">
          {[
            [55, 54, 53, 52, 51, 61, 62, 63, 64, 65],
            [85, 84, 83, 82, 81, 71, 72, 73, 74, 75]
          ].map((jaw, j) => (
            <div key={j}>
              <div className="text-xs text-muted-foreground">{(fr ? ["Haut", "Bas"] : ["Upper", "Lower"])[j]}</div>
              <div className="grid h-20 grid-cols-10 items-center gap-0.5">
                {jaw.map((n, i) => {
                  const found = events.find((e) => e.type === "tooth" && e.value_text === String(n))
                  return (
                    <button
                      type="button"
                      key={n}
                      aria-label={t.eventLabels.tooth + " " + n}
                      aria-pressed={tooth === String(n)}
                      className={
                        "h-11 rounded-[45%] border text-[11px] " +
                        (found
                          ? "border-emerald-500 bg-emerald-500/20"
                          : tooth === String(n)
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted")
                      }
                      style={{
                        transform: "translateY(" + (j ? -1 : 1) * (Math.abs(i - 4.5) ** 2 * 1.3 - 13) + "px)"
                      }}
                      onClick={() => (found ? onEdit(found) : setTooth(String(n)))}
                    >
                      {n}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            {fr
              ? "Vue de face · Touchez une dent verte pour modifier sa date."
              : "Front view · Tap a green tooth to edit its date."}
          </p>
        </div>
      )}
      {usingTime && (
        <label className="grid min-w-0 gap-1">
          {type === "nap" ? (fr ? "Endormissement" : "Asleep") : t.eventEditor.dateTime}
          <Input
            type="datetime-local"
            required
            value={time}
            onChange={(e) => setTime(e.target.value)}
            max={type === "nap" ? end : limit}
          />
        </label>
      )}
      {type === "nap" && (
        <>
          <label className="grid min-w-0 gap-1">
            {fr ? "Réveil" : "Awake"}
            <Input
              type="datetime-local"
              required
              value={end}
              onChange={(e) => setEnd(e.target.value)}
              min={time}
              max={limit}
            />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="night" />
            {fr ? "Nuit" : "Night"}
          </label>
        </>
      )}
      {type !== "handover" && (
        <Textarea
          aria-label={t.common.observation}
          name="notes"
          placeholder={t.common.observation}
          maxLength={1000}
        />
      )}
      {["medication", "food"].includes(type) && <TimeChoices value={ago} set={setAgo} />}
      <Button className="h-12 w-full" disabled={busy || (type === "tooth" && !tooth)}>
        {busy ? t.ux.saving : t.common.save}
      </Button>
    </form>
  )
}
