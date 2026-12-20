import { dateKey } from "./dates"
import type { BabyEvent } from "./types"

export const categories = ["appointment", "vaccine", "treatment"] as const
export type Category = (typeof categories)[number]

export const calendarLabels = {
  fr: {
    title: "Calendrier médical",
    appointment: "Rendez-vous",
    vaccine: "Vaccin",
    treatment: "Traitement",
    recorded: "Prise enregistrée",
    vaccinated: "Vaccination effectuée",
    saveVaccine: "Enregistrer la vaccination",
    pastOnly: "Une vaccination effectuée doit être datée dans le passé.",
    planned: "Prévu",
    done: "Clôturé",
    overdue: "Échéance passée",
    close: "Clôturer le rappel",
    reopen: "Rouvrir",
    today: "Aujourd’hui",
    next: "Mois suivant",
    prev: "Mois précédent",
    add: "Ajouter au calendrier",
    category: "Catégorie",
    name: "Intitulé",
    due: "Date et heure",
    save: "Enregistrer le rappel",
    empty: "Aucune entrée ce jour.",
    upcoming: "Prochain rappel",
    all: "Toutes les catégories",
    appointmentDetail: "Lieu ou praticien",
    vaccineDetail: "Dose ou numéro de lot",
    treatmentDetail: "Consignes de l’ordonnance",
    hint: "Clôturer un rappel ne déclare aucune prise. Enregistrez les médicaments pris dans Famille → Journal.",
    saved: "Rappel enregistré",
    invalid: "Vérifiez l’intitulé et la date.",
    refresh: "Actualiser le calendrier",
    edit: "Modifier",
    pending: "Rappels à vérifier",
    show: "Afficher le calendrier",
    hide: "Masquer le calendrier"
  },
  en: {
    title: "Medical calendar",
    appointment: "Appointment",
    vaccine: "Vaccine",
    treatment: "Treatment",
    recorded: "Recorded dose",
    vaccinated: "Vaccination given",
    saveVaccine: "Record vaccination",
    pastOnly: "A completed vaccination must be dated in the past.",
    planned: "Planned",
    done: "Closed",
    overdue: "Past due",
    close: "Close reminder",
    reopen: "Reopen",
    today: "Today",
    next: "Next month",
    prev: "Previous month",
    add: "Add to calendar",
    category: "Category",
    name: "Title",
    due: "Date and time",
    save: "Save reminder",
    empty: "No entries on this day.",
    upcoming: "Next reminder",
    all: "All categories",
    appointmentDetail: "Location or practitioner",
    vaccineDetail: "Dose or lot number",
    treatmentDetail: "Prescription instructions",
    hint: "Closing a reminder does not log a dose. Record medication taken in Family → Journal.",
    saved: "Reminder saved",
    invalid: "Check the title and date.",
    refresh: "Refresh calendar",
    edit: "Edit",
    pending: "Reminders to review",
    show: "Show calendar",
    hide: "Hide calendar"
  }
}

export function medicalCategory(event: BabyEvent): Category | null {
  if (event.type === "medication") return "treatment"
  if (event.type !== "reminder") return null
  return categories.find((k) => event.metadata?.medical_kind === k) ?? null
}

export function monthGrid(selected: Date) {
  const first = new Date(selected.getFullYear(), selected.getMonth(), 1, 12)
  const offset = (first.getDay() + 6) % 7
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  return Array.from({ length: Math.ceil((offset + days) / 7) * 7 }, (_, i) =>
    i < offset || i >= days + offset
      ? null
      : new Date(first.getFullYear(), first.getMonth(), i - offset + 1, 12)
  )
}

export function calendarItems(events: BabyEvent[], filter: Category | "all") {
  return events
    .flatMap((event) => {
      const category = medicalCategory(event)
      if (!category || (filter !== "all" && category !== filter)) return []
      const time = event.type === "medication" ? event.started_at : event.metadata?.due
      if (typeof time !== "string" || !Number.isFinite(Date.parse(time))) return []
      return [
        {
          event,
          category,
          time,
          day: dateKey(time),
          at: Date.parse(time),
          closed: event.metadata?.done === "yes"
        }
      ]
    })
    .sort((a, b) => a.at - b.at || a.event.id - b.event.id)
}

export function parseCalendarTime(local: string) {
  const date = new Date(local)
  if (!Number.isFinite(+date)) return null
  const roundTrip = new Date(+date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
  return local === roundTrip ? date.toISOString() : null
}
