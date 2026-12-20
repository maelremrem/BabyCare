import { useState, type FormEvent } from "react"
import { calendarLabels, categories, parseCalendarTime } from "@/lib/medicalCalendar"
import { messages } from "@/lib/i18n"
import { EVENT_LABELS, type EventPayload, type EventType } from "@/lib/types"
import { Input } from "./ui/input"
import { Button } from "./ui/button"

const ranges: Partial<Record<EventType, [number, number, string]>> = {
  temperature: [34, 44, "°C"],
  weight: [0.3, 30, "kg"],
  height: [20, 200, "cm"],
  bottle: [1, 1000, "ml"],
  pump_left: [1, 1000, "ml"],
  pump_right: [1, 1000, "ml"],
  stock: [0, 1e7, ""]
}

export function OfflineForm({
  fr,
  save
}: {
  fr: boolean
  save: (payload: EventPayload, timer?: boolean) => Promise<boolean>
}) {
  const labels = calendarLabels[fr ? "fr" : "en"]
  const t = messages[fr ? "fr" : "en"]
  const [type, setType] = useState<EventType>("temperature")
  const [error, setError] = useState(false)
  const [running, setRunning] = useState(false)
  const timer = ["nap", "breast_left", "breast_right"].includes(type)
  const range = ranges[type]
  const label = fr ? "Type de saisie" : "Entry type"
  const style = "block min-h-11 w-full min-w-0 rounded-lg border bg-background px-2"
  const choices: Record<string, string> | undefined =
    type === "daily_care"
      ? {
          eyes: t.eventLabels.eye_care,
          nose: t.eventLabels.nose_care,
          face: t.eventLabels.face_care,
          cord: t.eventLabels.cord_care
        }
      : type === "vitamin"
        ? t.vitamins
        : type === "irritation"
          ? t.irritationLocations
          : undefined
  const requiredText = ["food", "medication", "handover", "reminder", "milestone", "tooth"].includes(type)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const data = new FormData(form)
    const get = (name: string) => String(data.get(name) || "").trim()
    const meta: NonNullable<EventPayload["metadata"]> = {}
    const payload: EventPayload = { type, notes: get("notes") || null }
    const start = get("start") ? +new Date(get("start")) : Date.now()
    const end = +new Date(get("end"))
    if (
      !Number.isFinite(start) ||
      start > Date.now() ||
      (timer && !running && (!Number.isFinite(end) || end <= start || end > Date.now())) ||
      (choices && !data.getAll("choice").length) ||
      (requiredText && !get("text")) ||
      (type === "medication" && !get("dose")) ||
      (type === "observation" && !payload.notes)
    ) {
      setError(true)
      return
    }
    payload.started_at = new Date(start).toISOString()
    if (range) payload.value_real = Number(get("amount"))
    if (requiredText || type === "stock") payload.value_text = get("text")
    if (timer && !running) payload.ended_at = new Date(end).toISOString()
    if (type === "nap") meta.sleep_kind = get("night") ? "night" : "nap"
    if (type === "diaper") meta.diaper_type = get("kind")
    if (type === "regurgitation") meta.amount = get("kind")
    if (type === "reminder") {
      const due = parseCalendarTime(get("due"))
      if (!due) { setError(true); return }
      meta.due = due
      if (get("medical_kind")) meta.medical_kind = get("medical_kind")
    }
    if (type === "medication") meta.dose = get("dose")
    if (type === "food") {
      meta.allergen = get("allergen")
      meta.reaction = get("reaction")
    }
    if (choices)
      meta[type === "daily_care" ? "care_types" : type === "vitamin" ? "vitamins" : "locations"] = data
        .getAll("choice")
        .map(String)
    if (Object.keys(meta).length) payload.metadata = meta
    setError(false)
    if (await save(payload, timer && running)) {
      form.reset()
      setRunning(false)
    }
  }
  return (
    <details>
      <summary className="cursor-pointer py-3">{fr ? "Toutes les saisies" : "All entries"}</summary>
      <label>
        {label}
        <select
          className={style}
          value={type}
          onChange={(e) => {
            setType(e.target.value as EventType)
            setRunning(false)
            setError(false)
          }}
        >
          {(Object.keys(EVENT_LABELS) as EventType[]).map((key) => (
            <option key={key} value={key}>
              {t.eventLabels[key]}
            </option>
          ))}
        </select>
      </label>
      <form key={type} className="mt-3 grid min-w-0 gap-3" onSubmit={submit}>
        {range && (
          <label>
            {t.eventLabels[type]} {range[2]}
            <Input
              name="amount"
              required
              type="number"
              step={type === "stock" ? 1 : "any"}
              min={range[0]}
              max={range[1]}
            />
          </label>
        )}
        {requiredText && (
          <label>
            {t.eventLabels[type]} {type === "tooth" ? "(51–55, 61–65, 71–75, 81–85)" : ""}
            <Input
              required
              name="text"
              maxLength={10000}
              pattern={type === "tooth" ? "[5-8][1-5]" : undefined}
            />
          </label>
        )}
        {type === "stock" && (
          <select aria-label={t.eventLabels.stock} className={style} name="text">
            <option value="milk">{fr ? "Lait (ml)" : "Milk (ml)"}</option>
            <option value="diapers">{fr ? "Couches" : "Diapers"}</option>
          </select>
        )}
        {type === "medication" && (
          <label>
            Dose
            <Input name="dose" required />
          </label>
        )}
        {type === "food" && (
          <>
            <Input name="allergen" placeholder={fr ? "Allergène" : "Allergen"} />
            <Input name="reaction" placeholder={fr ? "Réaction" : "Reaction"} />
          </>
        )}
        {type === "reminder" && <label>{labels.category}
          <select className={style} name="medical_kind">
            <option value="">{t.eventLabels.reminder}</option>
            {categories.map(category => <option key={category} value={category}>{labels[category]}</option>)}
          </select>
        </label>}
        {type === "reminder" && (
          <label>
            {fr ? "Échéance" : "Due"}
            <Input type="datetime-local" name="due" required />
          </label>
        )}
        {["diaper", "regurgitation"].includes(type) && (
          <select aria-label={t.eventLabels[type]} name="kind" className={style}>
            {Object.entries(type === "diaper" ? t.diaperTypes : t.regurgitationAmounts).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        )}
        {choices && (
          <div className="flex flex-wrap gap-3">
            {Object.entries(choices).map(([k, v]) => (
              <label key={k}>
                <input type="checkbox" name="choice" value={k} /> {v}
              </label>
            ))}
          </div>
        )}
        {type === "nap" && (
          <label>
            <input type="checkbox" name="night" /> {fr ? "Nuit" : "Night"}
          </label>
        )}
        {timer && (
          <label>
            <input type="checkbox" checked={running} onChange={(e) => setRunning(e.target.checked)} />{" "}
            {fr ? "Démarrer un chrono local" : "Start local timer"}
          </label>
        )}
        <label>
          {fr ? "Début (vide = maintenant)" : "Start (blank = now)"}
          <Input name="start" type="datetime-local" required={timer && !running} />
        </label>
        {timer && !running && (
          <label>
            {fr ? "Fin" : "End"}
            <Input required name="end" type="datetime-local" />
          </label>
        )}
        <label>
          Notes
          <Input name="notes" maxLength={10000} required={type === "observation"} />
        </label>
        {error && (
          <p role="alert">
            {fr ? "Vérifiez les dates et les champs obligatoires." : "Check dates and required fields."}
          </p>
        )}
        <Button type="submit">{fr ? "Enregistrer hors ligne" : "Save offline"}</Button>
      </form>
    </details>
  )
}
