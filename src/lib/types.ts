export const EVENT_LABELS = {
  temperature: "Température",
  weight: "Poids",
  height: "Taille",
  diaper: "Couche",
  breast_left: "Sein gauche",
  breast_right: "Sein droit",
  pump_left: "Tire-lait · Sein gauche",
  pump_right: "Tire-lait · Sein droit",
  bottle: "Biberon",
  nap: "Sieste",
  medication: "Médicament",
  food: "Aliment",
  tooth: "Dent",
  milestone: "Première fois",
  handover: "Transmission",
  stock: "Inventaire",
  reminder: "Rappel",
  bath: "Bain",
  face_care: "Visage",
  cord_care: "Cordon",
  face_cord_care: "Visage et cordon",
  clothes_change: "Vêtements",
  irritation: "Irritation",
  regurgitation: "Régurgitation",
  vitamin: "Vitamine",
  observation: "Observation",
  daily_care: "Soins quotidiens",
  eye_care: "Yeux",
  nose_care: "Nez"
} as const

export type EventType = keyof typeof EVENT_LABELS

export const IRRITATION_LOCATIONS = ["face", "neck", "chest", "back", "arms", "legs", "bottom", "other"] as const
export type IrritationLocation = typeof IRRITATION_LOCATIONS[number]

export const REGURGITATION_AMOUNTS = ["little", "medium", "large"] as const
export type RegurgitationAmount = typeof REGURGITATION_AMOUNTS[number]

export const BABY_VITAMINS = ["vitamin_d", "vitamin_k", "vitamin_a", "vitamin_b1", "vitamin_b2", "vitamin_b3", "vitamin_b5", "vitamin_b6", "vitamin_b7", "vitamin_b9", "vitamin_b12", "vitamin_c", "vitamin_e", "multivitamins"] as const
export type BabyVitamin = typeof BABY_VITAMINS[number]

const LEGACY_IRRITATION_LOCATIONS: Record<string, IrritationLocation> = {
  visage: "face",
  cou: "neck",
  torse: "chest",
  dos: "back",
  bras: "arms",
  jambes: "legs",
  fesses: "bottom",
  autre: "other"
}

export function normalizeIrritationLocation(value: string) {
  if ((IRRITATION_LOCATIONS as readonly string[]).includes(value)) return value as IrritationLocation
  return LEGACY_IRRITATION_LOCATIONS[value] || value
}

export const ACCENT_OPTIONS = [
  { id: "orange", label: "Orange", value: "#FD6D01" },
  { id: "blue", label: "Bleu", value: "#2F80ED" },
  { id: "green", label: "Vert", value: "#34C759" },
  { id: "pink", label: "Rose", value: "#FF2D92" },
  { id: "purple", label: "Violet", value: "#AF52DE" }
] as const

export type AccentColor = typeof ACCENT_OPTIONS[number]["id"]
export type BabySex = "" | "girl" | "boy"
export type FeedingType = "breast" | "bottle" | "mixed"

export function hasBreastFeeding(feedingType: FeedingType) {
  return feedingType === "breast" || feedingType === "mixed"
}

export function hasBottleFeeding(feedingType: FeedingType) {
  return feedingType === "bottle" || feedingType === "mixed"
}

export interface BabyProfile {
  id: number
  name: string
  birth_date: string
  baby_sex: BabySex
  feeding_type?: FeedingType
  accent_color: AccentColor
}

export interface AppSettings {
  profile_stamp?: string
  active_baby_id: number
  babies: BabyProfile[]
  accent_color: AccentColor
  baby_name: string
  birth_date: string
  baby_sex: BabySex
  feeding_type?: FeedingType
  language_preference: "system" | "fr" | "en"
}

export interface BabyEvent {
  caregiver?: string | null
  queued?: string
  id: number
  type: EventType
  status: "running" | "completed"
  started_at: string
  ended_at: string | null
  duration_seconds: number | null
  value_real: number | null
  value_text: string | null
  notes: string | null
  metadata: Record<string, string | string[]> | null
  created_at: string
  updated_at: string
}

export interface DailyCare {
  id: number
  date: string
  care_type: "eyes" | "nose" | "cord" | "face"
  completed: 0 | 1
  completed_at: string | null
  validated_at: string | null
}

export interface StoolAlert {
  overdue: boolean
  last_stool_at: string | null
  hours_since: number | null
  threshold_hours: number
}

export type UpdateState = "idle" | "queued" | "downloading" | "verifying" | "extracting" | "installing" | "restarting" | "checking" | "complete" | "error"

export interface UpdateStatus {
  state: UpdateState
  progress: number
  command: string
  message: string
  targetVersion: string | null
  updatedAt: string | null
  canRollback: boolean
  rollbackVersion: string | null
  active: boolean
}

export interface VersionInfo {
  currentVersion: string
  enabled: boolean
  runtime?: "systemd" | "docker"
  updateAvailable: boolean
  availableVersion: string | null
  releaseUrl: string | null
  publishedAt?: string | null
  supported: boolean
  checkError?: string
  status: UpdateStatus
}

export interface EventList {
  running?: BabyEvent[]
  authors?: { name: string; count: number }[]
  events: BabyEvent[]
  total: number
  limit: number
  offset: number
}

export type EventPayload = Partial<Pick<BabyEvent,
  "type" | "started_at" | "ended_at" | "duration_seconds" | "value_real" | "value_text" | "notes" | "metadata"
>> & { type: EventType }
